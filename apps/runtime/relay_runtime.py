"""Packaged Relay hub/PC agent entry point; private configuration arrives on stdin."""
import sys, json, os, threading, time
from pathlib import Path

def main():
    if '--claude-worker' in sys.argv:
        import coding_claude
        return coding_claude.main()
    if '--self-test' in sys.argv:
        import hub, agent, coding, coding_claude, aiortc, av, claude_agent_sdk
        assert (Path(hub.__file__).parent/'web'/'index.html').is_file()
        assert (Path(claude_agent_sdk.__file__).parent/'_bundled'/'claude.exe').is_file()
        assert coding.executable('claude')
        print('Runtime imports, web assets, video codecs and Claude CLI verified.',flush=True)
        return
    from hub import Hub, Server
    from agent import Agent
    from desktop_launcher import request
    cfg=json.loads(sys.stdin.readline(32000))
    state=Path(cfg['state']).resolve();state.mkdir(parents=True,exist_ok=True)
    origin=cfg['origin'];local=bool(cfg.get('local'))
    import hashlib
    identity=hashlib.sha256(origin.encode()).hexdigest()[:24]
    agent=Agent(origin,state/('agent-'+identity+'.json'),[cfg['root']],shell=bool(cfg.get('shell')),allow_desktop=bool(cfg.get('desktop')),allow_coding=bool(cfg.get('coding')))
    server=None;cookie=''
    try:
        if local:
            if origin!='http://127.0.0.1:8788':raise ValueError('Invalid local hub address.')
            # Bind before producing any credentials. Never auto-pair to another process.
            server=Server(('127.0.0.1',8788),Hub(state/'hub'))
            threading.Thread(target=server.serve_forever,daemon=True).start()
            token=(state/'hub'/'owner-token').read_text(encoding='utf-8').strip()
            _,headers=request(origin,'/api/login',{'token':token})
            cookie=headers['Set-Cookie'].split(';')[0]
        if not agent.credentials.get('token'):
            code=cfg.get('pair','').strip()
            if local:code=request(origin,'/api/pair-code',{},cookie)[0]['code']
            if not code:raise ValueError('Enter a one-time pairing code from your remote hub.')
            agent.pair(code,os.environ.get('COMPUTERNAME','My PC'))
        def control():
            sys.stdin.readline()  # Stop request or parent pipe EOF, including a parent crash.
            agent.stopped.set()
        threading.Thread(target=control,daemon=True).start()
        ready=False
        def connection(connected,message):
            nonlocal ready
            if connected and not ready:
                ready=True
                print('RELAY_READY '+json.dumps({'origin':origin,'cookie':cookie}),flush=True)
            print('RELAY_CONNECTION '+json.dumps({'connected':connected,'message':message}),flush=True)
        agent.on_connection=connection
        agent.run()
    finally:
        agent.stopped.set()
        if server:server.shutdown();server.server_close()

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('RELAY_ERROR '+str(exc),flush=True)
        sys.exit(1)
