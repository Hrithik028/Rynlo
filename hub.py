"""Relay control hub. Python 3.11+; no third-party dependencies."""
from __future__ import annotations
import argparse, hashlib, hmac, http.cookies, json, os, re, secrets, sqlite3, threading, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, quote
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from remote import RemoteSessions, RemoteError, report as remote_report
from desktop import profile as desktop_profile, sanitize_report, peer_id as valid_peer_id, gateway_url as valid_gateway_url

ROOT = Path(__file__).resolve().parent
PROVIDERS = {
    'openai': ('OpenAI', 'AI', 'OPENAI_API_KEY', 'OPENAI_MODEL'),
    'anthropic': ('Anthropic', 'AI', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'),
    'gemini': ('Google Gemini', 'AI', 'GEMINI_API_KEY', 'GEMINI_MODEL'),
    'github': ('GitHub', 'Development', 'GITHUB_TOKEN', None),
    'render': ('Render', 'Cloud', 'RENDER_API_KEY', None),
}
def digest(value): return hashlib.sha256(value.encode()).hexdigest()
def uid(): return secrets.token_hex(12)
class Problem(Exception):
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code
def require(value, message, code=400):
    if not value: raise Problem(message, code)

class Hub:
    def __init__(self, directory, token=None):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(self.directory / 'relay.db', check_same_thread=False)
        self.db.execute('CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
        row = self.db.execute('SELECT data FROM state WHERE id=1').fetchone()
        self.state = json.loads(row[0]) if row else dict(devices={}, projects={}, tasks={}, events=[], pairs={})
        token_path = self.directory / 'owner-token'
        if token is None:
            if not token_path.exists():
                token_path.write_text(secrets.token_urlsafe(40), encoding='utf-8')
                try: token_path.chmod(0o600)
                except OSError: pass
            token = token_path.read_text(encoding='utf-8').strip()
        self.owner_hash = digest(token)
        self.sessions, self.attempts, self.cache = {}, {}, {}
        self.remote = RemoteSessions(self)
        for device in self.state['devices'].values(): device.pop('remote_report',None)
        for task in self.state['tasks'].values():
            if task['status'] == 'running' and task['kind'] not in ('shell','coding'):
                task.update(status='interrupted', output='Hub restarted. Check the provider before submitting again.')
        self.save()

    def save(self):
        self.db.execute('INSERT OR REPLACE INTO state VALUES (1, ?)', (json.dumps(self.state),))
        self.db.commit()

    def event(self, title, detail=''):
        self.state['events'].insert(0, dict(id=uid(), title=title, detail=detail, time=time.time()))
        self.state['events'] = self.state['events'][:150]

    def login(self, token, ip):
        with self.lock:
            now = time.time()
            attempts = [t for t in self.attempts.get(ip, []) if now-t < 60]
            self.attempts[ip] = attempts
            require(len(attempts) < 8, 'Too many attempts. Try again in one minute.', 429)
            attempts.append(now)
            require(hmac.compare_digest(digest(token), self.owner_hash), 'That owner token is not valid.', 401)
            session = secrets.token_urlsafe(40)
            self.sessions = {k:v for k,v in self.sessions.items() if v > now}
            self.sessions[digest(session)] = now + 43200
            return session

    def owner(self, cookie):
        try:
            token = http.cookies.SimpleCookie(cookie or '')['relay_session'].value
            return self.sessions.get(digest(token), 0) > time.time()
        except (KeyError, http.cookies.CookieError): return False

    def agent(self, authorization):
        token = (authorization or '').removeprefix('Bearer ')
        with self.lock:
            for device in self.state['devices'].values():
                if not device.get('revoked') and hmac.compare_digest(device['token_hash'], digest(token)):
                    return device
        raise Problem('Device authentication failed.', 401)

    def snapshot(self):
        with self.lock:
            now = time.time()
            for task in self.state['tasks'].values():
                if task['status'] in ('pending','queued') and task['expires'] < now:
                    task['status'] = 'expired'
            self.save()
            devices = [{k:v for k,v in d.items() if k not in ('token_hash','desktop_config','desktop_report','remote_report')}
                       | {'online': now-d.get('seen',0)<40,
                          'desktop': desktop_profile(d, os.getenv('RELAY_DESKTOP_URL','')),
                          'remote': dict(d.get('remote_report',{}),enabled=self.remote.available(d,now))}
                       for d in self.state['devices'].values() if not d.get('revoked')]
            desktop = os.getenv('RELAY_DESKTOP_URL','')
            return dict(devices=devices, projects=list(self.state['projects'].values()),
                        tasks=sorted(self.state['tasks'].values(), key=lambda x:x['created'], reverse=True)[:200],
                        events=self.state['events'], providers=self.providers(),
                        desktop_url=desktop if urlparse(desktop).scheme=='https' else '',
                        public_url=os.getenv('RELAY_PUBLIC_URL',''), version='0.5.0')

    def providers(self):
        return [dict(id=k, name=name, category=category, key_env=env, model_env=model_env,
                     configured=bool(os.getenv(env)), model=os.getenv(model_env,'') if model_env else '',
                     verified=bool(self.cache.get(k)), last_sync=self.cache.get(k,{}).get('time'),
                     resources=self.cache.get(k,{}).get('resources',[]))
                for k,(name,category,env,model_env) in PROVIDERS.items()]

    def pair_code(self):
        with self.lock:
            code = secrets.token_urlsafe(18)
            self.state['pairs'] = {k:v for k,v in self.state['pairs'].items() if v>time.time()}
            self.state['pairs'][digest(code)] = time.time()+600
            self.save()
            return dict(code=code, expires_in=600)

    def pair(self, data):
        with self.lock:
            key = digest(str(data.get('code','')))
            require(self.state['pairs'].get(key,0)>time.time(), 'Pairing code expired or already used.',401)
            del self.state['pairs'][key]
            token, identity = secrets.token_urlsafe(40), uid()
            self.state['devices'][identity] = dict(id=identity, name=str(data.get('name','Computer'))[:80],
                platform=str(data.get('platform','Unknown'))[:80], token_hash=digest(token), seen=time.time(),
                shell_enabled=False, roots=[], revoked=False)
            self.event('Computer paired',self.state['devices'][identity]['name'])
            self.save()
            return dict(id=identity,token=token)

    def heartbeat(self, device, data):
        with self.lock:
            device.update(seen=time.time(),shell_enabled=bool(data.get('shell_enabled')),coding_tools={tool: data.get('coding_tools',{}).get(tool) is True for tool in ('codex','claude','codex_all_chats','codex_resume')},roots=data.get('roots',[])[:20])
            if 'desktop' in data:
                device['desktop_report'] = sanitize_report(data['desktop'])
            if 'native_desktop' in data:
                device['remote_report'] = remote_report(data['native_desktop'])
                if not device['remote_report']['enabled']: self.remote.end_device(device['id'])
            ids = set()
            for project in data.get('projects',[])[:300]:
                path = str(project.get('path',''))[:2000]
                identity = digest(device['id']+path)[:24]
                ids.add(identity)
                self.state['projects'][identity] = dict(id=identity, device_id=device['id'],
                    name=str(project.get('name','Project'))[:120], path=path,
                    branch=str(project.get('branch',''))[:120], changed=project.get('changed'),
                    synced=time.time(),source='Local agent')
            self.state['projects'] = {k:v for k,v in self.state['projects'].items()
                                      if v['device_id']!=device['id'] or k in ids}
            self.save()
            return dict(ok=True)

    def configure_desktop(self, identity, data):
        with self.lock:
            device = self.state['devices'].get(identity)
            require(device and not device.get('revoked'), 'Computer not found.', 404)
            require(set(data) <= {'provider','enabled','peer_id','gateway_url'},
                    'Only desktop connection settings are accepted. Never send a desktop password to Relay.')
            require(type(data.get('enabled')) is bool, 'Choose whether desktop connections are enabled.')
            provider = data.get('provider')
            require(provider in ('rustdesk','gateway'), 'Choose RustDesk or an HTTPS gateway.')
            identity_value = str(data.get('peer_id','')).strip()
            gateway = str(data.get('gateway_url','')).strip()
            if provider == 'rustdesk':
                require(not identity_value or valid_peer_id(identity_value), 'Enter a valid RustDesk ID, without a password or URL.')
                require(not gateway, 'RustDesk connections use a device ID, not a gateway URL.')
                require(not data['enabled'] or valid_peer_id(identity_value or device.get('desktop_report',{}).get('peer_id')),
                        'Start RustDesk on the computer or enter its device ID first.')
            else:
                require(not identity_value, 'Gateway connections do not use a RustDesk ID.')
                require(not gateway or valid_gateway_url(gateway), 'Use an HTTPS gateway URL without credentials, query, or fragment.')
                require(not data['enabled'] or valid_gateway_url(gateway), 'Enter the authenticated HTTPS gateway URL.')
            device['desktop_config'] = dict(provider=provider, enabled=data['enabled'],
                                            peer_id=identity_value, gateway_url=gateway)
            self.event('Desktop connection settings updated', device['name'])
            self.save()
            return desktop_profile(device)

    def desktop_connection(self, identity):
        with self.lock:
            device = self.state['devices'].get(identity)
            require(device and not device.get('revoked'), 'Computer not found.', 404)
            settings = desktop_profile(device, os.getenv('RELAY_DESKTOP_URL',''))
            require(settings['configured'], 'Configure and enable this computer’s desktop connection first.', 409)
            self.event('Desktop client launch requested', device['name'])
            self.save()
            # This is a handoff to RustDesk/gateway authentication, not an authenticated desktop session.
            return dict(url=settings['connection_url'], provider=settings['provider'])

    def create_task(self, data):
        with self.lock:
            kind,device_id = data.get('kind'),None
            require(kind in ('shell','ai','deploy','coding'),'Choose a supported task type.')
            if kind=='shell':
                project = self.state['projects'].get(data.get('project_id'))
                require(project,'Choose a discovered project.')
                device_id = project['device_id']
                device = self.state['devices'].get(device_id,{})
                require(device.get('shell_enabled') and not device.get('revoked'),'Enable shell commands on this computer first.')
                command = str(data.get('command','')).strip()
                require(command and len(command)<=8000,'Enter a command, up to 8,000 characters.')
                payload = dict(command=command,cwd=project['path'],timeout=min(600,max(10,int(data.get('timeout',120)))))
                title = command[:90]
            elif kind=='coding':
                project=self.state['projects'].get(data.get('project_id'))
                require(project,'Choose a discovered project.')
                device_id=project['device_id'];device=self.state['devices'].get(device_id,{})
                provider=data.get('provider');operation=data.get('operation','run')
                require(provider in ('codex','claude'),'Choose Codex or Claude Code.')
                require(device.get('coding_tools',{}).get(provider) and not device.get('revoked'),'Enable coding access and install this CLI on the computer first.')
                require(time.time()-device.get('seen',0)<40,'This computer is offline.',409)
                require(operation in ('list','read','run'),'Unsupported coding action.')
                session=str(data.get('session_id',''))
                require(not session or re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}',session),'Invalid session ID.')
                require(operation!='read' or (session and provider in ('codex','claude')),'Choose a Codex session to read.')
                prompt=str(data.get('prompt','')).strip();model=str(data.get('model','')).strip()
                require(operation!='run' or (prompt and len(prompt)<=16000),'Enter an instruction, up to 16,000 characters.')
                require(len(model)<=150,'Model ID is too long.')
                scope=data.get('scope','project');cursor=data.get('cursor','');archived=data.get('archived',False)
                require(scope in ('project','all'),'Invalid chat scope.')
                require(scope!='all' or (provider=='codex' and operation!='run' and device.get('coding_tools',{}).get('codex_all_chats')),'Enable all-local Codex chat reading on this PC. It does not allow running outside selected projects.')
                require(isinstance(cursor,str) and len(cursor)<=4000 and isinstance(archived,bool),'Invalid chat page.')
                require((not cursor or (provider=='codex' and operation in ('list','read'))) and (not archived or (provider=='codex' and operation=='list')),'Chat filters apply only to Codex browsing.')
                fork_local=data.get('fork_local_chat') is True or data.get('fork_local_chat')=='true'
                require(not fork_local or (provider=='codex' and operation=='run' and scope=='project' and session and device.get('coding_tools',{}).get('codex_all_chats')),'Choose a local Codex chat and an allowed destination project.')
                continuation=data.get('continuation','fork')
                require(continuation in ('fork','resume'),'Invalid chat continuation mode.')
                require(continuation!='resume' or (provider=='codex' and operation=='run' and session and device.get('coding_tools',{}).get('codex_resume')),'Update the coding agent on this PC to continue the same chat.')
                session_cwd=data.get('session_cwd','')
                require(isinstance(session_cwd,str) and len(session_cwd)<=4000 and '\x00' not in session_cwd,'Invalid original chat folder.')
                require(not session_cwd or continuation=='resume','Original chat folder applies only to same-chat replies.')
                payload=dict(provider=provider,operation=operation,session_id=session,prompt=prompt,model=model,cwd=project['path'],timeout=min(1800,max(30,int(data.get('timeout',600)))))
                if session_cwd:payload['cwd']=session_cwd
                payload.update(scope=scope,cursor=cursor,archived=archived,fork_local_chat=fork_local,continuation=continuation)
                title=(provider.title()+' · '+(prompt if operation=='run' else operation+' sessions'))[:120]
            elif kind=='ai':
                provider = data.get('provider')
                require(provider in ('openai','anthropic','gemini'),'Choose an AI provider.')
                require(os.getenv(PROVIDERS[provider][2]),'Configure the provider key on the hub first.')
                model = str(data.get('model','')).strip() or os.getenv(PROVIDERS[provider][3],'')
                require(model and len(model)<150,'Enter a model ID available in your account.')
                prompt = str(data.get('prompt','')).strip()
                require(prompt and len(prompt)<=16000,'Enter a prompt, up to 16,000 characters.')
                payload,title = dict(provider=provider,model=model,prompt=prompt),prompt[:90]
            else:
                require(os.getenv('RENDER_API_KEY'),'Configure RENDER_API_KEY on the hub first.')
                service = str(data.get('service_id',''))
                require(re.fullmatch(r'srv-[a-zA-Z0-9]+',service),'Choose a valid Render service.')
                known = self.cache.get('render',{}).get('resources',[])
                row = next((r for r in known if r['id']==service and r.get('deployable')),None)
                require(row,'Refresh Render and select a deployable service first.')
                payload,title = dict(service_id=service),'Deploy '+row['name']
            identity = uid()
            task = dict(id=identity,title=title,kind=kind,device_id=device_id,payload=payload,
                        status='queued' if kind=='coding' and payload['operation']!='run' else 'pending',created=time.time(),expires=time.time()+900,output='',
                        cancel_requested=False,project_id=data.get('project_id'),exit_code=None)
            self.state['tasks'][identity] = task
            self.event('Decision requested',title)
            self.save()
            return task

    def decide(self, identity, action):
        with self.lock:
            task = self.state['tasks'].get(identity)
            require(task,'Task not found.',404)
            if action in ('approve','reject'):
                require(task['status']=='pending','This decision has already been handled.',409)
                require(task['expires']>time.time(),'This decision expired. Submit a new task.',409)
                task['status'] = 'queued' if action=='approve' else 'rejected'
                self.event('Task approved' if action=='approve' else 'Task rejected',task['title'])
                self.save()
                if action=='approve' and task['kind'] not in ('shell','coding'):
                    threading.Thread(target=self.execute_provider,args=(identity,),daemon=True).start()
            elif action=='cancel':
                require(task['status'] in ('pending','queued','running'),'Task already finished.',409)
                require(task['kind'] in ('shell','coding') or task['status']!='running',
                        'Provider request already sent. It cannot be recalled.',409)
                task['cancel_requested']=True
                if task['status']!='running': task['status']='cancelled'
                self.event('Cancellation requested',task['title'])
                self.save()
            else: raise Problem('Unknown decision.')
            return dict(task=task)

    def claim(self, device):
        with self.lock:
            active = [t for t in self.state['tasks'].values()
                      if t['device_id']==device['id'] and t['status']=='running']
            if active: return dict(task=None,active={'id':active[0]['id'],'lease':active[0]['lease']})
            for task in self.state['tasks'].values():
                if task['device_id']==device['id'] and task['status']=='queued':
                    if task['expires']<time.time():
                        task['status']='expired'
                        continue
                    enabled=device.get('coding_tools',{}).get(task['payload']['provider']) if task['kind']=='coding' else device.get('shell_enabled')
                    if task['kind']=='coding' and (task['payload'].get('scope')=='all' or task['payload'].get('fork_local_chat')):enabled=enabled and device.get('coding_tools',{}).get('codex_all_chats')
                    if task['kind']=='coding' and task['payload'].get('continuation')=='resume':enabled=enabled and device.get('coding_tools',{}).get('codex_resume')
                    if not enabled:
                        task.update(status='failed',exit_code=-1,finished=time.time(),output='The computer disabled this capability before execution.')
                        self.event('Task refused',task['title'])
                        continue
                    task.update(status='running',started=time.time(),lease=uid())
                    self.event('Command started',task['title'])
                    self.save()
                    return dict(task=task)
            self.save()
            return dict(task=None)

    def progress(self, device, data):
        with self.lock:
            task = self.state['tasks'].get(data.get('id'))
            require(task and task['device_id']==device['id'],'Task not assigned to this computer.',403)
            require(task.get('lease')==data.get('lease') and task['status']=='running','Task lease no longer valid.',409)
            task['output'] = str(data.get('output',''))[-100000:]
            if task['kind']=='coding':
                approval=data.get('coding_approval')
                if approval is not None:
                    require(isinstance(approval,dict) and isinstance(approval.get('id'),str) and len(approval['id'])<=120 and approval.get('method') in ('item/commandExecution/requestApproval','item/fileChange/requestApproval','claude/canUseTool') and len(json.dumps(approval))<=50000,'Invalid coding approval.')
                    old=task.get('coding_approval')
                    if not old or old['id']!=approval['id']:
                        task['coding_answer']=None
                    # Answers remain available on repeated polls until the agent clears this request.
                    task['coding_approval']=approval
                else:
                    task['coding_approval']=None;task['coding_answer']=None
                result=data.get('coding_result')
                if result is not None:
                    require(isinstance(result,dict) and len(json.dumps(result))<=60000,'Coding result too large.')
                    task['coding_result']=result
            if data.get('done'):
                code = int(data.get('exit_code',-1))
                task.update(status='cancelled' if task['cancel_requested'] else ('succeeded' if code==0 else 'failed'),
                            exit_code=code,finished=time.time())
                task.pop('coding_approval',None);task.pop('coding_answer',None)
                self.event('Task '+task['status'],task['title'])
            self.save()
            return dict(cancel=task['cancel_requested'],coding_answer=task.get('coding_answer'))

    def answer_coding(self,identity,data):
        with self.lock:
            task=self.state['tasks'].get(identity)
            require(task and task['kind']=='coding' and task['status']=='running' and not task['cancel_requested'],'Coding task is no longer awaiting a decision.',409)
            approval=task.get('coding_approval')
            require(approval and approval['id']==data.get('request_id'),'This approval is no longer current.',409)
            require(not task.get('coding_answer'),'This approval has already been answered.',409)
            require(data.get('decision') in ('accept','decline'),'Choose approve once or decline.')
            task['coding_answer']=dict(request_id=approval['id'],decision=data['decision'])
            self.event('Coding tool decision',data['decision']+' · '+task['title']);self.save()
            return dict(ok=True)

    def revoke(self, identity):
        with self.lock:
            device=self.state['devices'].get(identity)
            require(device,'Computer not found.',404)
            require(not any(t['device_id']==identity and t['status']=='running' for t in self.state['tasks'].values()),
                    'Cancel and finish the running command before revoking this computer.',409)
            device['revoked']=True
            self.remote.end_device(identity)
            for task in self.state['tasks'].values():
                if task['device_id']==identity and task['status'] in ('queued','pending'): task['status']='cancelled'
            self.state['projects']={k:v for k,v in self.state['projects'].items() if v['device_id']!=identity}
            self.event('Computer revoked',device['name'])
            self.save()
            return dict(ok=True)

    def upstream(self,url,env,method='GET',body=None,extra=None):
        key=os.getenv(env)
        require(key,f'Set {env} on the hub and restart it.')
        headers={'Authorization':'Bearer '+key,'Content-Type':'application/json','User-Agent':'Relay/0.1'}
        headers.update(extra or {})
        if env=='GEMINI_API_KEY':
            headers.pop('Authorization')
            headers['x-goog-api-key']=key
        request=Request(url,data=json.dumps(body).encode() if body is not None else None,headers=headers,method=method)
        try:
            with urlopen(request,timeout=90) as response:
                raw=response.read(4_000_000)
                return json.loads(raw) if raw else {}
        except HTTPError as exc:
            raise Problem(f'Provider returned HTTP {exc.code}. Check key permissions, model ID, and account limits.',502) from None
        except (OSError,ValueError):
            raise Problem('Provider could not be reached or returned invalid data.',502) from None

    def refresh(self,provider):
        require(provider in ('github','render'),'Refresh is available for GitHub and Render.')
        resources=[]
        if provider=='github':
            for page in range(1,21):
                rows=self.upstream(f'https://api.github.com/user/repos?sort=updated&per_page=100&page={page}','GITHUB_TOKEN',
                                   extra={'Accept':'application/vnd.github+json'})
                for row in rows:
                    resources.append(dict(id=str(row['id']),name=row['full_name'],url=row['html_url'],
                                          detail='Private repository' if row['private'] else 'Public repository'))
                if len(rows)<100: break
        else:
            cursor=''
            for _ in range(20):
                rows=self.upstream('https://api.render.com/v1/services?limit=100'+('&cursor='+quote(cursor) if cursor else ''),'RENDER_API_KEY')
                for row in rows:
                    service=row['service']
                    resources.append(dict(id=service['id'],name=service['name'],
                        url='https://dashboard.render.com/'+service['id'],detail=service.get('type','service'),
                        deployable=service.get('type') in ('web_service','static_site','private_service','background_worker')))
                if len(rows)<100 or not rows[-1].get('cursor') or rows[-1]['cursor']==cursor: break
                cursor=rows[-1]['cursor']
        with self.lock:
            self.cache[provider]=dict(time=time.time(),resources=resources)
            self.event(PROVIDERS[provider][0]+' refreshed',f'{len(resources)} resources')
            self.save()
        return dict(resources=resources)

    def execute_provider(self,identity):
        with self.lock:
            task=self.state['tasks'][identity]
            if task['status']!='queued' or task['cancel_requested']: return
            task.update(status='running',started=time.time())
            payload=dict(task['payload'])
            self.save()
        try:
            if task['kind']=='deploy':
                result=self.upstream('https://api.render.com/v1/services/'+payload['service_id']+'/deploys','RENDER_API_KEY',
                                     'POST',{'clearCache':'do_not_clear'})
                output='Deploy accepted by Render. This records acceptance, not deployment health.\n'+json.dumps(result,indent=2)
            elif payload['provider']=='openai':
                result=self.upstream('https://api.openai.com/v1/responses','OPENAI_API_KEY','POST',
                    {'model':payload['model'],'input':payload['prompt'],'max_output_tokens':2048,'store':False})
                output='\n'.join(c['text'] for item in result.get('output',[]) for c in item.get('content',[]) if c.get('type')=='output_text')
            elif payload['provider']=='anthropic':
                result=self.upstream('https://api.anthropic.com/v1/messages','ANTHROPIC_API_KEY','POST',
                    {'model':payload['model'],'max_tokens':2048,'messages':[{'role':'user','content':payload['prompt']}]},
                    {'anthropic-version':'2023-06-01'})
                output='\n'.join(c['text'] for c in result.get('content',[]) if c.get('type')=='text')
            else:
                model=quote(payload['model'].removeprefix('models/'),safe='')
                result=self.upstream('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',
                    'GEMINI_API_KEY','POST',{'contents':[{'parts':[{'text':payload['prompt']}]}],'generationConfig':{'maxOutputTokens':2048}})
                output='\n'.join(p.get('text','') for c in result.get('candidates',[]) for p in c.get('content',{}).get('parts',[]))
            with self.lock:
                task.update(status='succeeded',output=(output or 'No text returned. The response may have been filtered or limited.')[-100000:],finished=time.time())
                if task['kind']=='ai':
                    self.cache[payload['provider']]=dict(time=time.time(),resources=[])
                self.event('Provider task finished',task['title'])
                self.save()
        except Exception as exc:
            with self.lock:
                task.update(status='failed',output=str(exc) if isinstance(exc,Problem) else 'Provider task failed. Check hub configuration.',finished=time.time())
                self.event('Provider task failed',task['title'])
                self.save()

class Server(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,address,hub):
        self.hub=hub
        super().__init__(address,Handler)

    def service_actions(self):
        self.hub.remote.prune()

class Handler(BaseHTTPRequestHandler):
    server_version='Relay'
    def setup(self):
        super().setup()
        self.connection.settimeout(20)
    def log_message(self,fmt,*args): pass
    def send(self,status,data,headers=None,content_type='application/json'):
        body=json.dumps(data).encode() if content_type=='application/json' else data
        self.send_response(status)
        self.send_header('Content-Type',content_type)
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        for key,value in (headers or {}).items(): self.send_header(key,value)
        self.end_headers()
        self.wfile.write(body)
    def do_GET(self): self.handle_request(False)
    def do_POST(self): self.handle_request(True)
    def handle_request(self,post):
        try: self.route(post)
        except (Problem,RemoteError) as exc: self.send(exc.code,dict(error=str(exc)))
        except (ValueError,TypeError,KeyError): self.send(400,dict(error='Invalid request. Check the fields and try again.'))
        except (BrokenPipeError,ConnectionResetError): pass
        except Exception: self.send(500,dict(error='Internal error. No action was retried.'))
    def route(self,post):
        hub=self.server.hub
        host=self.headers.get('Host','')
        public=urlparse(os.getenv('RELAY_PUBLIC_URL',''))
        port=self.server.server_address[1]
        require(host and host in {f'localhost:{port}',f'127.0.0.1:{port}',public.netloc},
                'Host not allowed. Set RELAY_PUBLIC_URL for your private hostname.',403)
        origin=self.headers.get('Origin')
        allowed={f'http://localhost:{port}',f'http://127.0.0.1:{port}'}
        if public.netloc: allowed.add(public.scheme+'://'+public.netloc)
        if origin: require(origin in allowed,'Origin not allowed.',403)
        path=urlparse(self.path).path
        data={}
        if post:
            length=int(self.headers.get('Content-Length',0))
            limit=300000
            if path=='/api/agent/remote-frame':
                hub.agent(self.headers.get('Authorization'))
                limit=1410000
            require(0<=length<=limit,'Request too large.',413)
            require(self.headers.get('Content-Type','').split(';')[0]=='application/json','JSON required.',415)
            data=json.loads(self.rfile.read(length) or b'{}')
            require(isinstance(data,dict),'JSON object required.')
        if path=='/health' and not post: return self.send(200,dict(ok=True))
        if path=='/api/login' and post:
            require(self.headers.get('X-Relay-Request')=='1','Request header required.',403)
            session=hub.login(str(data.get('token','')),self.client_address[0])
            secure='; Secure' if public.scheme=='https' else ''
            return self.send(200,dict(ok=True),{'Set-Cookie':f'relay_session={session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200{secure}'})
        if path=='/api/pair' and post: return self.send(200,hub.pair(data))
        if path.startswith('/api/agent/'):
            require(post,'POST required.',405)
            device=hub.agent(self.headers.get('Authorization'))
            action=path.rsplit('/',1)[1]
            if action=='heartbeat': result=hub.heartbeat(device,data)
            elif action=='claim': result=hub.claim(device)
            elif action=='progress': result=hub.progress(device,data)
            elif action=='remote-poll': result=hub.remote.agent_poll(device)
            elif action=='remote-frame': result=hub.remote.agent_frame(device,data)
            elif action=='remote-answer': result=hub.remote.agent_answer(device,data)
            elif action=='remote-video': result=hub.remote.agent_video(device,data)
            else: raise Problem('Not found.',404)
            return self.send(200,result)
        if path.startswith('/api/'):
            require(hub.owner(self.headers.get('Cookie')),'Sign in with your owner token.',401)
            if post: require(self.headers.get('X-Relay-Request')=='1','Request header required.',403)
            owner=digest(http.cookies.SimpleCookie(self.headers.get('Cookie'))['relay_session'].value)
            if path=='/api/remote/start' and post: return self.send(201,hub.remote.start(owner,data.get('device_id')))
            match=re.fullmatch(r'/api/remote/([a-f0-9]{48})/(poll|input|stop|signal)',path)
            if match and post:
                identity,action=match.groups()
                result=getattr(hub.remote,action)(owner,identity,data) if action in ('input','signal') else getattr(hub.remote,action)(owner,identity)
                return self.send(200,result)
            if path=='/api/state' and not post: return self.send(200,hub.snapshot())
            if path=='/api/logout' and post:
                parsed=http.cookies.SimpleCookie(self.headers.get('Cookie'))
                hub.sessions.pop(digest(parsed['relay_session'].value),None)
                hub.remote.end_owner(owner)
                return self.send(200,dict(ok=True),{'Set-Cookie':'relay_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'})
            if path=='/api/pair-code' and post: return self.send(200,hub.pair_code())
            if path=='/api/tasks' and post: return self.send(201,hub.create_task(data))
            match=re.fullmatch(r'/api/tasks/([a-f0-9]+)/([a-z]+)',path)
            if match and post:
                if match[2]=='answer':return self.send(200,hub.answer_coding(match[1],data))
                return self.send(200,hub.decide(*match.groups()))
            match=re.fullmatch(r'/api/devices/([a-f0-9]+)/desktop',path)
            if match and post: return self.send(200,hub.configure_desktop(match[1],data))
            match=re.fullmatch(r'/api/devices/([a-f0-9]+)/desktop/connect',path)
            if match and post: return self.send(200,hub.desktop_connection(match[1]))
            match=re.fullmatch(r'/api/devices/([a-f0-9]+)/revoke',path)
            if match and post: return self.send(200,hub.revoke(match[1]))
            match=re.fullmatch(r'/api/providers/([a-z]+)/refresh',path)
            if match and post: return self.send(200,hub.refresh(match[1]))
            raise Problem('Not found.',404)
        require(not post,'Not found.',404)
        assets={'/':('index.html','text/html; charset=utf-8'),'/app.js':('app.js','text/javascript'),
                '/simple.js':('simple.js','text/javascript'),'/device-login.js':('device-login.js','text/javascript'),'/accounts.js':('accounts.js','text/javascript'),'/coding.js':('coding.js','text/javascript'),'/coding-chat.js':('coding-chat.js','text/javascript'),'/updates.js':('updates.js','text/javascript'),'/release.json':('release.json','application/json'),'/workspaces.js':('workspaces.js','text/javascript'),'/remote.js':('remote.js','text/javascript'),'/install.js':('install.js','text/javascript'),
                '/sw.js':('sw.js','text/javascript'),'/icon-192.png':('icon-192.png','image/png'),'/icon-512.png':('icon-512.png','image/png'),'/style.css':('style.css','text/css'),'/desktop.js':('desktop.js','text/javascript'),'/manifest.webmanifest':('manifest.webmanifest','application/manifest+json'),
                '/icon.svg':('icon.svg','image/svg+xml'),'/vendor/qrcode.js':('vendor/qrcode.js','text/javascript'),'/vendor/QR-LICENSE.txt':('vendor/QR-LICENSE.txt','text/plain'),'/downloads/android-release.json':('downloads/android-release.json','application/json'),'/downloads/rynlo-android-0.7.1.apk':('downloads/rynlo-android-0.7.1.apk','application/vnd.android.package-archive'),'/downloads/rynlo-android-0.7.2.apk':('downloads/rynlo-android-0.7.2.apk','application/vnd.android.package-archive'),
                '/downloads/rynlo-android-0.7.3.apk':('downloads/rynlo-android-0.7.3.apk','application/vnd.android.package-archive'),'/downloads/relay-android-0.7.0.apk':('downloads/relay-android-0.7.0.apk','application/vnd.android.package-archive'),'/downloads/relay-android-0.6.2.apk':('downloads/relay-android-0.6.2.apk','application/vnd.android.package-archive')}
        require(path in assets,'Not found.',404)
        name,content_type=assets[path]
        self.send(200,(ROOT/'web'/name).read_bytes(),content_type=content_type)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',type=int,default=8787)
    parser.add_argument('--host',default='127.0.0.1')
    parser.add_argument('--state',default=str(ROOT/'.state'))
    parser.add_argument('--show-token',action='store_true',help='Print your owner token locally, then exit.')
    args=parser.parse_args()
    hub=Hub(args.state,os.getenv('RELAY_OWNER_TOKEN'))
    if args.show_token:
        print(os.getenv('RELAY_OWNER_TOKEN') or (Path(args.state)/'owner-token').read_text(encoding='utf-8'))
        return
    require(args.host in ('127.0.0.1','localhost') or urlparse(os.getenv('RELAY_PUBLIC_URL','')).scheme=='https',
            'Set an HTTPS RELAY_PUBLIC_URL before binding beyond localhost.')
    server=Server((args.host,args.port),hub)
    print(f'Relay listening at http://localhost:{server.server_address[1]}',flush=True)
    print('Retrieve the local sign-in token using --show-token with the same --state directory.',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()
if __name__=='__main__': main()
