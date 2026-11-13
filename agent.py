"""Outbound Relay computer agent. Pair once, then reconnect using local device credentials."""
from __future__ import annotations
import argparse, contextlib, json, os, platform, shutil, signal, subprocess, threading, time
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from coding import CodingWorker
from desktop import DesktopProbe
from native_desktop import NativeDesktopWorker

SKIP = {'.git','node_modules','.venv','venv','__pycache__','.state','work','dist','build','.next','.ollama','blobs','manifests'}
MARKERS = {'.git','package.json','pyproject.toml','requirements.txt','Cargo.toml','go.mod','hub.py'}
class APIError(Exception):
    def __init__(self, code):
        self.code=code
        super().__init__(f'Hub returned HTTP {code}')

class Agent:
    def __init__(self, hub, state_path, roots, shell=False, desktop_executable=None, allow_desktop=False, allow_coding=False, allow_all_codex_chats=False):
        parsed=urlparse(hub)
        if parsed.scheme!='https' and not (parsed.scheme=='http' and parsed.hostname in ('127.0.0.1','localhost')):
            raise ValueError('Remote hubs require HTTPS. Localhost HTTP is allowed for development.')
        if parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path not in ('','/'):
            raise ValueError('Use only the hub origin, such as https://relay.example.com')
        self.hub=hub.rstrip('/')
        self.state_path=Path(state_path).resolve()
        self.roots=[Path(p).resolve(strict=True) for p in roots]
        if not self.roots or any(not p.is_dir() for p in self.roots): raise ValueError('Choose at least one project directory.')
        self.shell=shell
        self.coding=CodingWorker(self,allow_coding,allow_all_codex_chats)
        self.desktop=DesktopProbe(desktop_executable)
        self.stopped=threading.Event()
        self.connection_status=None
        self.on_connection=None
        self.native_desktop=NativeDesktopWorker(self,enabled=allow_desktop)
        self.credentials={}
        if self.state_path.exists():
            self.credentials=json.loads(self.state_path.read_text(encoding='utf-8'))
            if self.credentials.get('hub')!=self.hub: raise ValueError('Use a different state file when pairing with another hub.')

    def save(self):
        self.state_path.parent.mkdir(parents=True,exist_ok=True)
        temporary=self.state_path.with_suffix('.tmp')
        temporary.write_text(json.dumps(self.credentials),encoding='utf-8')
        temporary.replace(self.state_path)
        try: self.state_path.chmod(0o600)
        except OSError: pass

    def post(self, path, body):
        headers={'Content-Type':'application/json','User-Agent':'Relay/0.6.2'}
        if self.credentials.get('token'): headers['Authorization']='Bearer '+self.credentials['token']
        request=Request(self.hub+path,data=json.dumps(body).encode(),headers=headers,method='POST')
        try:
            with urlopen(request,timeout=15) as response: return json.load(response)
        except HTTPError as exc: raise APIError(exc.code) from None

    def pair(self, code, name):
        self.credentials=self.post('/api/pair',dict(code=code,name=name,platform=platform.system()))
        self.credentials['hub']=self.hub
        self.save()

    def discover(self):
        projects=[]
        seen=set()
        for root in self.roots:
            queue=[(root,0)]
            while queue and len(seen)<2500 and len(projects)<300:
                folder,depth=queue.pop(0)
                try:
                    folder=folder.resolve(strict=True)
                    if folder in seen or not any(folder==r or r in folder.parents for r in self.roots): continue
                    seen.add(folder)
                    children=list(folder.iterdir())
                    names={c.name for c in children}
                    if names & MARKERS:
                        branch,changed='',None
                        if '.git' in names and shutil.which('git'):
                            def git(*args):
                                # The Windows app keeps stdin open as its stop channel.
                                # Git must not inherit that channel and wait for its EOF.
                                try:
                                    result=subprocess.run(['git','-C',str(folder),*args],stdin=subprocess.DEVNULL,capture_output=True,text=True,timeout=8,
                                                          creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0)
                                except (OSError,subprocess.TimeoutExpired):
                                    return None  # Keep the project even if Git metadata is unavailable.
                                return result.stdout.strip() if result.returncode==0 else None
                            branch=git('branch','--show-current') or ''
                            status=git('status','--porcelain')
                            changed=len(status.splitlines()) if status is not None else None
                        projects.append(dict(name=folder.name,path=str(folder),branch=branch,changed=changed))
                        continue
                    if depth<2:
                        queue.extend((c,depth+1) for c in children if c.is_dir() and c.name not in SKIP and not c.is_symlink())
                except (OSError,subprocess.TimeoutExpired): continue
        return projects

    def heartbeat(self):
        inventory={'projects':[]}
        def scan():
            while not self.stopped.is_set():
                try: inventory['projects']=self.discover()
                except (OSError,ValueError): pass
                self.stopped.wait(60)
        threading.Thread(target=scan,daemon=True).start()
        while not self.stopped.is_set():
            try:
                self.post('/api/agent/heartbeat',dict(roots=[str(p) for p in self.roots],shell_enabled=self.shell,projects=inventory['projects'],desktop=self.desktop.read(),native_desktop=self.native_desktop.report(),coding_tools=self.coding.report()))
                self.connection(True)
            except APIError as exc:
                self.connection(False,'The hub rejected the PC connection (HTTP '+str(exc.code)+').')
                if exc.code==401:
                    print('Device revoked or credentials no longer valid. Pair again.',flush=True)
                    self.stopped.set()
            except (OSError,ValueError):
                self.connection(False,'The PC cannot reach the hub. Retrying…')
            self.stopped.wait(8)

    def connection(self,connected,message=''):
        status=(connected,message)
        if self.connection_status!=status:
            self.connection_status=status
            if self.on_connection:self.on_connection(connected,message)

    @staticmethod
    def attach_job(process):
        if os.name != 'nt': return None
        import ctypes
        from ctypes import wintypes as w
        class Limits(ctypes.Structure):
            _fields_=[('user',ctypes.c_longlong),('job_user',ctypes.c_longlong),('flags',w.DWORD),
                ('min_work',ctypes.c_size_t),('max_work',ctypes.c_size_t),('active',w.DWORD),
                ('affinity',ctypes.c_size_t),('priority',w.DWORD),('scheduling',w.DWORD)]
        class IO(ctypes.Structure):
            _fields_=[(name,ctypes.c_ulonglong) for name in ('read_ops','write_ops','other_ops','read_bytes','write_bytes','other_bytes')]
        class Extended(ctypes.Structure):
            _fields_=[('basic',Limits),('io',IO),('process_memory',ctypes.c_size_t),('job_memory',ctypes.c_size_t),
                      ('peak_process',ctypes.c_size_t),('peak_job',ctypes.c_size_t)]
        api=ctypes.WinDLL('kernel32',use_last_error=True)
        api.CreateJobObjectW.argtypes=[ctypes.c_void_p,w.LPCWSTR]
        api.CreateJobObjectW.restype=w.HANDLE
        api.SetInformationJobObject.argtypes=[w.HANDLE,ctypes.c_int,ctypes.c_void_p,w.DWORD]
        api.AssignProcessToJobObject.argtypes=[w.HANDLE,w.HANDLE]
        api.TerminateJobObject.argtypes=[w.HANDLE,w.UINT]
        api.CloseHandle.argtypes=[w.HANDLE]
        handle=api.CreateJobObjectW(None,None)
        if not handle: return None
        info=Extended()
        info.basic.flags=0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not api.SetInformationJobObject(handle,9,ctypes.byref(info),ctypes.sizeof(info)) or not api.AssignProcessToJobObject(handle,int(process._handle)):
            api.CloseHandle(handle)
            return None
        return (api,handle)

    @staticmethod
    def kill_tree(process):
        if process.poll() is not None: return
        if os.name=='nt':
            job=getattr(process,'relay_job',None)
            if job: job[0].TerminateJobObject(job[1],1)
            else: process.terminate()
        else:
            try: os.killpg(process.pid,signal.SIGKILL)
            except ProcessLookupError: pass

    def run_task(self,task):
        if task.get('kind')=='coding':return self.coding.run(task)
        payload=task['payload']
        cwd=Path(payload['cwd']).resolve(strict=True)
        if not self.shell or not any(cwd==root or root in cwd.parents for root in self.roots):
            return dict(id=task['id'],lease=task['lease'],done=True,exit_code=-1,output='Command refused: shell disabled or working directory outside selected roots.')
        # Persist ownership before starting. Never automatically replay after a crash.
        self.credentials['active']=dict(id=task['id'],lease=task['lease'])
        self.save()
        command=payload['command']
        if os.name=='nt':
            shell=shutil.which('pwsh') or shutil.which('powershell')
            if not shell: raise ValueError('PowerShell is unavailable.')
            args=[shell,'-NoLogo','-NoProfile','-NonInteractive','-Command',command]
        else: args=['/bin/sh','-c',command]
        process=subprocess.Popen(args,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,
                                 creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0,start_new_session=os.name!='nt')
        process.relay_job=self.attach_job(process)
        chunks,lock=[],threading.Lock()
        def read_output():
            while True:
                chunk=process.stdout.read1(4096)
                if not chunk: break
                with lock:
                    chunks.append(chunk)
                    while sum(map(len,chunks))>90000: chunks.pop(0)
        reader=threading.Thread(target=read_output,daemon=True)
        reader.start()
        started=time.monotonic()
        interrupted=''
        while process.poll() is None:
            with lock: output=b''.join(chunks).decode('utf-8',errors='replace')
            try:
                response=self.post('/api/agent/progress',dict(id=task['id'],lease=task['lease'],output=output))
                if response.get('cancel'):
                    interrupted='\nCancelled by owner.'
                    self.kill_tree(process)
            except APIError as exc:
                if exc.code in (401,403,409):
                    interrupted='\nHub no longer authorizes this task.'
                    self.kill_tree(process)
            except OSError: pass
            if self.stopped.is_set() or time.monotonic()-started>payload.get('timeout',120):
                interrupted='\nStopped: agent shutdown or command timeout.'
                self.kill_tree(process)
            self.stopped.wait(1)
        reader.join(timeout=3)
        process.stdout.close()
        if process.relay_job: process.relay_job[0].CloseHandle(process.relay_job[1])
        with lock: output=b''.join(chunks).decode('utf-8',errors='replace')+interrupted
        return dict(id=task['id'],lease=task['lease'],done=True,exit_code=process.returncode,output=output)

    def finish(self,result):
        # Retain final output locally until acknowledged; network loss does not replay commands.
        self.credentials['active']=result
        self.save()
        while not self.stopped.is_set():
            try:
                self.post('/api/agent/progress',result)
                break
            except APIError as exc:
                if exc.code in (401,403,409): break
            except OSError: pass
            self.stopped.wait(3)
        if not self.stopped.is_set():
            self.credentials.pop('active',None)
            self.save()

    @contextlib.contextmanager
    def instance_lock(self):
        self.state_path.parent.mkdir(parents=True,exist_ok=True)
        handle=open(str(self.state_path)+'.lock','a+b')
        handle.seek(0,2)
        if handle.tell()==0:
            handle.write(b'0')
            handle.flush()
        handle.seek(0)
        try:
            if os.name=='nt':
                import msvcrt
                msvcrt.locking(handle.fileno(),msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(handle,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError:
            handle.close()
            raise ValueError('An agent is already running with this state file.') from None
        try:
            yield
        finally:
            handle.close()

    def run(self):
        with self.instance_lock():
            self.run_loop()

    def run_loop(self):
        if not self.credentials.get('token'): raise ValueError('Pair this computer first using --pair CODE.')
        print('Relay agent starting. Waiting for a hub heartbeat.',flush=True)
        threading.Thread(target=self.heartbeat,daemon=True).start()
        if self.native_desktop.report()['enabled']:
            threading.Thread(target=self.native_desktop.run,daemon=True).start()
        active=self.credentials.get('active')
        if active:
            if not active.get('done'):
                active.update(done=True,exit_code=-1,output='Agent restarted during this task. Execution outcome is unknown; inspect the computer before resubmitting.')
            self.finish(active)
        while not self.stopped.is_set():
            try:
                result=self.post('/api/agent/claim',{})
                task=result.get('task')
                if task:
                    try: final=self.run_task(task)
                    except Exception as exc:
                        final=dict(id=task['id'],lease=task['lease'],done=True,exit_code=-1,output=('Coding task stopped: '+str(exc)[:1200]) if task['kind']=='coding' else 'Agent could not start the command. Check the selected root and shell.')
                    self.finish(final)
                elif result.get('active'):
                    # A claim response may have been lost. Acknowledge an unknown outcome, never execute again.
                    active=result['active']
                    self.finish(dict(id=active['id'],lease=active['lease'],done=True,exit_code=-1,
                                     output='Task claim was interrupted. Outcome is unknown; inspect the computer before resubmitting.'))
            except APIError as exc:
                if exc.code==401: self.stopped.set()
            except (OSError,ValueError): pass
            self.stopped.wait(3)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hub',required=True)
    parser.add_argument('--root',action='append',required=True,help='Project root to discover. Repeat for more roots.')
    parser.add_argument('--state',default=str(Path(__file__).resolve().parent/'.state'/'agent.json'))
    parser.add_argument('--pair')
    parser.add_argument('--allow-desktop',action='store_true',help='Allow this owner to view and control the unlocked Windows desktop. Ctrl+Alt+F12 stops desktop access locally.')
    parser.add_argument('--rustdesk-exe',help='Optional path to your RustDesk executable; reports its ID, never its password.')
    parser.add_argument('--name',default=platform.node())
    parser.add_argument('--allow-coding',action='store_true',help='Allow project-scoped Codex/Claude session access and owner-approved coding requests.')
    parser.add_argument('--allow-all-codex-chats',action='store_true',help='Also allow reading saved Codex chats across this local user profile. Does not expand execution roots.')
    parser.add_argument('--allow-shell',action='store_true',help='Allow owner-approved PowerShell/shell jobs using this OS account.')
    args=parser.parse_args()
    agent=Agent(args.hub,args.state,args.root,args.allow_shell,args.rustdesk_exe,args.allow_desktop,args.allow_coding,args.allow_all_codex_chats)
    if args.pair: agent.pair(args.pair,args.name)
    try: agent.run()
    except KeyboardInterrupt: agent.stopped.set()
if __name__=='__main__': main()
