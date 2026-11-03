"""Start Relay's local hub and opt-in desktop agent from one terminal."""
import argparse, json, os, subprocess, sys, time
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request,urlopen
from agent import Agent
ROOT=Path(__file__).resolve().parent

def request(origin,path,body=None,cookie=''):
    headers={'Content-Type':'application/json','X-Relay-Request':'1','User-Agent':'Relay/0.6.2'}
    if cookie: headers['Cookie']=cookie
    req=Request(origin+path,data=json.dumps(body).encode() if body is not None else None,headers=headers)
    with urlopen(req,timeout=3) as response:
        return json.load(response),response.headers

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hub',default='http://127.0.0.1:8787')
    parser.add_argument('--hub-state',default=str(ROOT/'work'/'preview-state'))
    parser.add_argument('--agent-state',default=str(ROOT/'work'/'preview-agent.json'))
    parser.add_argument('--root',action='append',default=None)
    parser.add_argument('--coding-only',action='store_true',help='Enable coding tools without desktop capture or control.')
    parser.add_argument('--allow-coding',action='store_true')
    parser.add_argument('--allow-shell',action='store_true')
    parser.add_argument('--pair',help='Single-use code for a new remote hub; already paired PCs need no code.')
    args=parser.parse_args()
    # Agent validates remote HTTPS and the state file's hub before any connection.
    agent=Agent(args.hub,args.agent_state,args.root or [str(ROOT.parent)],shell=args.allow_shell,allow_desktop=not args.coding_only,allow_coding=args.allow_coding)
    origin=agent.hub;parsed=urlparse(origin)
    local=parsed.scheme=='http' and parsed.hostname in ('127.0.0.1','localhost')
    owned_hub=None
    try:
        if local:
            try: request(origin,'/health')
            except OSError:
                flags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0
                owned_hub=subprocess.Popen([sys.executable,str(ROOT/'hub.py'),'--state',str(Path(args.hub_state).resolve()),'--port',str(parsed.port or 80)],cwd=ROOT,creationflags=flags)
                for _ in range(40):
                    if owned_hub.poll() is not None: raise RuntimeError('Relay hub could not start. Check the port and hub state.')
                    try: request(origin,'/health');break
                    except OSError: time.sleep(.2)
                else: raise RuntimeError('Relay hub did not become ready.')
        if not agent.credentials.get('token'):
            if args.pair: agent.pair(args.pair,os.environ.get('COMPUTERNAME','My PC'))
            elif local:
                token=os.getenv('RELAY_OWNER_TOKEN') or (Path(args.hub_state)/'owner-token').read_text(encoding='utf-8').strip()
                _,headers=request(origin,'/api/login',{'token':token})
                cookie=headers['Set-Cookie'].split(';')[0]
                try:
                    pair,_=request(origin,'/api/pair-code',{},cookie)
                    agent.pair(pair['code'],os.environ.get('COMPUTERNAME','My PC'))
                finally: request(origin,'/api/logout',{},cookie)
            else: raise RuntimeError('Pair this PC to the remote hub first: use --pair with its one-time code.')
        print('Relay: '+origin+('/#ai' if args.coding_only else '/#desktop'),flush=True)
        print('Keep this terminal open. Ctrl+C stops the agent.',flush=True)
        if not args.coding_only:print('Ctrl+Alt+F12 disables desktop control.',flush=True)
        if local: print('Owner token: python hub.py --state "'+str(Path(args.hub_state))+'" --show-token',flush=True)
        agent.run()
    except KeyboardInterrupt: pass
    finally:
        agent.stopped.set()
        if owned_hub:
            owned_hub.terminate()
            try: owned_hub.wait(timeout=5)
            except subprocess.TimeoutExpired: owned_hub.kill();owned_hub.wait()
if __name__=='__main__':
    try: main()
    except Exception as exc:
        print('Relay did not start: '+str(exc),file=sys.stderr)
        sys.exit(1)
