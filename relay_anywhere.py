"""Temporary authenticated Relay hub through an owned Cloudflare Quick Tunnel."""
import argparse, contextlib, hashlib, json, os, queue, re, shutil, subprocess, sys, threading, time
from pathlib import Path
from urllib.request import urlopen
from hub import Hub, Server
from agent import Agent
from desktop_launcher import request
ROOT=Path(__file__).resolve().parent
URL_PATTERN=re.compile(r'https://[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com(?![a-zA-Z0-9.:-])')

class StopRequested(Exception): pass

def tunnel_url(line):
    match=URL_PATTERN.search(line)
    return match.group(0) if match else None

def verified_binary(executable=None):
    executable=Path(executable or ROOT/'tools/cloudflared/cloudflared.exe').resolve(strict=True)
    metadata=json.loads((executable.parent/'verified-release.json').read_text(encoding='utf-8-sig'))
    with executable.open('rb') as stream: actual=hashlib.file_digest(stream,'sha256').hexdigest()
    if actual!=metadata['sha256']:raise RuntimeError('cloudflared checksum changed. Reinstall from the official release.')
    return executable

def write_json(path,value):
    temporary=path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value,indent=2),encoding='utf-8');temporary.replace(path)

def protect_state(state):
    """Fail closed unless only the owner, launcher, SYSTEM and admins can read state."""
    if state.is_symlink() or (hasattr(state,'is_junction') and state.is_junction()):
        raise RuntimeError('Runtime state must not be a symbolic link or junction.')
    state.mkdir(parents=True,exist_ok=True)
    if os.name!='nt':state.chmod(0o700);return
    powershell=shutil.which('pwsh') or shutil.which('powershell')
    if not powershell:raise RuntimeError('PowerShell is required to protect the private state directory.')
    script=r'''
$ErrorActionPreference='Stop'
$state=Get-Item -LiteralPath $env:RELAY_PRIVATE_STATE -Force
if($state.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'State must not be a reparse point'}
$items=@($state)+@(Get-ChildItem -LiteralPath $state.FullName -Force -Recurse)
if(@($items | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count){throw 'State contains a reparse point'}
$current=[Security.Principal.WindowsIdentity]::GetCurrent().User
$owner=(Get-Acl -LiteralPath $env:RELAY_CODE_ROOT).GetOwner([Security.Principal.SecurityIdentifier])
$sids=@($current,$owner,[Security.Principal.SecurityIdentifier]::new('S-1-5-18'),[Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')) | Select-Object -Unique
foreach($item in $items){
  $before=Get-Acl -LiteralPath $item.FullName
  $unexpected=@($before.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]) | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -notin @($sids | ForEach-Object {$_.Value}) })
  # Preserve already-private ACLs; rewriting protected credential files can require
  # privileges that are unnecessary for ordinary reads and writes.
  if(($item.FullName -ne $state.FullName -or $before.AreAccessRulesProtected) -and !$unexpected.Count){continue}
  if($item.PSIsContainer){$acl=[Security.AccessControl.DirectorySecurity]::new();$inherit=[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'}
  else{$acl=[Security.AccessControl.FileSecurity]::new();$inherit=[Security.AccessControl.InheritanceFlags]::None}
  $acl.SetAccessRuleProtection($true,$false)
  foreach($sid in $sids){$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::FullControl,$inherit,[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow))}
  Set-Acl -LiteralPath $item.FullName -AclObject $acl
  $actual=Get-Acl -LiteralPath $item.FullName
  if(!$actual.AreAccessRulesProtected){throw 'State permissions are still inherited'}
  foreach($rule in $actual.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
    if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin @($sids | ForEach-Object {$_.Value})){throw 'Unexpected state access permission'}
  }
}
'''
    env=dict(os.environ,RELAY_PRIVATE_STATE=str(state),RELAY_CODE_ROOT=str(ROOT))
    result=subprocess.run([powershell,'-NoProfile','-NonInteractive','-Command',script],env=env,capture_output=True,text=True,timeout=30,creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:raise RuntimeError('Could not establish private Windows permissions for runtime state. No hub was started.')

@contextlib.contextmanager
def state_lock(state):
    handle=(state/'launcher.lock').open('a+b')
    try:
        handle.seek(0,2)
        if handle.tell()==0:handle.write(b'0');handle.flush()
        handle.seek(0)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError:raise RuntimeError('Relay Anywhere is already running with this state directory.') from None
        yield
    finally:handle.close()

def check_running(stop_file,tunnel,agent=None):
    if stop_file.exists():raise StopRequested()
    if tunnel.poll() is not None:raise RuntimeError('Cloudflare tunnel ended. Check tunnel.log and restart for a new address.')
    if agent is not None and agent.stopped.is_set():raise RuntimeError('Laptop agent stopped. Check the launcher log.')

def wait_url(found,stop_file,tunnel,timeout=90):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        check_running(stop_file,tunnel)
        try:return found.get(timeout=.25)
        except queue.Empty:pass
    raise RuntimeError('Cloudflare did not provide an HTTPS address within 90 seconds.')

def wait_ready(hub,agent,url,stop_file,tunnel,started,timeout=120):
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        check_running(stop_file,tunnel,agent)
        # Pairing sets seen too; only a heartbeat supplies roots and coding_tools.
        with hub.lock:
            device=hub.state['devices'].get(agent.credentials.get('id'),{})
            online=device.get('seen',0)>=started and bool(device.get('roots')) and 'coding_tools' in device
        if online:
            try:
                with urlopen(url+'/health',timeout=3) as response:
                    if response.status==200 and json.load(response).get('ok') is True:return
            except (OSError,ValueError):pass
        time.sleep(.5)
    raise RuntimeError('Tunnel or laptop heartbeat was not ready within two minutes. Check tunnel.log.')

def cleanup(agent,tunnel,job,worker,server,hub):
    """Attempt every cleanup even if an optional desktop backend fails."""
    failures=[]
    def attempt(label,operation):
        try:operation()
        except Exception:failures.append(label)
    if agent is not None:
        attempt('agent stop',agent.stopped.set);attempt('desktop stop',agent.native_desktop.stop_video)
    if job is not None:attempt('tunnel job close',lambda:job[0].CloseHandle(job[1]))
    if tunnel is not None:
        def stop_tunnel():
            if tunnel.poll() is None:tunnel.terminate()
            try:tunnel.wait(timeout=8)
            except subprocess.TimeoutExpired:tunnel.kill();tunnel.wait(timeout=3)
        attempt('tunnel stop',stop_tunnel)
    if worker is not None:attempt('agent join',lambda:worker.join(timeout=5))
    if server is not None:
        attempt('hub shutdown',server.shutdown);attempt('hub close',server.server_close)
    if hub is not None:attempt('database close',hub.db.close)
    if failures:print('Cleanup needs attention: '+', '.join(failures),file=sys.stderr,flush=True)
    return failures

def run(args,roots,executable,state):
    stop_file,status_file=state/'stop.request',state/'status.json'
    codex=Path(os.environ.get('LOCALAPPDATA',''))/'Programs/OpenAI/Codex/bin'
    if codex.is_dir():os.environ['PATH']=str(codex)+os.pathsep+os.environ.get('PATH','')
    origin=f'http://127.0.0.1:{args.port}'
    hub=server=tunnel=job=agent=worker=None;url='';error=None
    old_public=os.environ.pop('RELAY_PUBLIC_URL',None)
    stop_file.unlink(missing_ok=True)
    try:
        write_json(status_file,dict(status='starting',pid=os.getpid(),port=args.port))
        # The caller holds the state lock before Hub can read or modify its database.
        hub=Hub(state/'hub');server=Server(('127.0.0.1',args.port),hub)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        tunnel=subprocess.Popen([str(executable),'tunnel','--no-autoupdate','--protocol','http2','--url',origin],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf-8',errors='replace',cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
        job=Agent.attach_job(tunnel)
        if os.name=='nt' and job is None:raise RuntimeError('Could not attach tunnel to its Windows lifetime guard. No public session was started.')
        found=queue.Queue()
        def read_tunnel():
            with (state/'tunnel.log').open('w',encoding='utf-8') as log:
                for line in tunnel.stdout:
                    log.write(line);log.flush()
                    address=tunnel_url(line)
                    if address:found.put(address)
        threading.Thread(target=read_tunnel,daemon=True).start()
        url=wait_url(found,stop_file,tunnel);os.environ['RELAY_PUBLIC_URL']=url
        agent=Agent(origin,state/'agent.json',roots,shell=args.allow_shell,allow_desktop=args.allow_desktop,allow_coding=args.allow_coding)
        if not agent.credentials.get('token'):
            token=(state/'hub/owner-token').read_text(encoding='utf-8').strip()
            _,headers=request(origin,'/api/login',{'token':token});cookie=headers['Set-Cookie'].split(';')[0]
            try:
                code=request(origin,'/api/pair-code',{},cookie)[0]['code'];agent.pair(code,os.environ.get('COMPUTERNAME','My laptop'))
            finally:request(origin,'/api/logout',{},cookie)
        def run_agent():
            try:agent.run()
            except Exception:
                print('Laptop agent stopped unexpectedly.',file=sys.stderr,flush=True);agent.stopped.set()
        started=time.time();worker=threading.Thread(target=run_agent,daemon=True);worker.start()
        wait_ready(hub,agent,url,stop_file,tunnel,started)
        token=(state/'hub/owner-token').read_text(encoding='utf-8').strip();handoff=state/'PHONE-CONNECTION.txt'
        handoff.write_text('RELAY PHONE CONNECTION - PRIVATE\n\nHub address: '+url+'\n\nOwner token: '+token+'\n\nAndroid: enter the hub address, Connect to hub, then paste the owner token.\nKeep this file private. Do not upload it to GitHub.\nKeep this laptop awake. Restarting the tunnel changes the address.\nTo stop access, run Stop-RelayAnywhere.ps1 with the same state directory.\n',encoding='utf-8')
        write_json(status_file,dict(status='running',pid=os.getpid(),tunnel_pid=tunnel.pid,url=url,port=args.port,roots=roots,desktop=args.allow_desktop,coding=args.allow_coding,shell=args.allow_shell,started=started))
        print('RELAY_ANYWHERE_URL '+url,flush=True);print('Private phone connection details: '+str(handoff),flush=True)
        print('Use Stop-RelayAnywhere.ps1 to stop access. Ctrl+Alt+F12 disables desktop input.',flush=True)
        while True:check_running(stop_file,tunnel,agent);agent.stopped.wait(.5)
    except (KeyboardInterrupt,StopRequested):pass
    except Exception as exc:error=exc;raise
    finally:
        failures=cleanup(agent,tunnel,job,worker,server,hub)
        if old_public is None:os.environ.pop('RELAY_PUBLIC_URL',None)
        else:os.environ['RELAY_PUBLIC_URL']=old_public
        write_json(status_file,dict(status='failed' if error or failures else 'stopped',pid=os.getpid(),url=url,stopped=time.time(),cleanup_errors=failures))

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root',action='append');parser.add_argument('--state',type=Path,default=ROOT/'.state/anywhere')
    parser.add_argument('--cloudflared',type=Path);parser.add_argument('--port',type=int,default=8790)
    parser.add_argument('--allow-desktop',action='store_true');parser.add_argument('--allow-coding',action='store_true')
    parser.add_argument('--allow-shell',action='store_true');parser.add_argument('--check',action='store_true')
    args=parser.parse_args();roots=[str(Path(p).resolve(strict=True)) for p in args.root or [r'D:\Project']]
    if any(not Path(p).is_dir() for p in roots):raise ValueError('Project roots must be directories.')
    if not 1024<=args.port<=65535:raise ValueError('Choose a local port from 1024 to 65535.')
    executable=verified_binary(args.cloudflared)
    if args.check:print('Official tunnel binary verified; project roots exist. No network access started.');return
    state=args.state.absolute();protect_state(state)
    with state_lock(state):run(args,roots,executable,state)

if __name__=='__main__':
    try:main()
    except Exception as exc:print('Relay Anywhere could not run: '+str(exc),file=sys.stderr,flush=True);sys.exit(1)
