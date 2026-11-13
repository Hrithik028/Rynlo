"""Local coding-tool adapters. No shell interpolation and no automatic tool approvals."""
from __future__ import annotations
import importlib.util, json, os, queue, re, shutil, subprocess, sys, threading, time
from pathlib import Path
from coding_projects import project_metadata, chat_project

TOOLS=('codex','claude')
SESSION=re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$')

def executable(tool):
    """Resolve native programs or the official npm JS entry point, never a cmd shell."""
    if tool=='claude':return ([sys.executable,'--claude-worker'] if getattr(sys,'frozen',False) else [sys.executable,str(Path(__file__).with_name('coding_claude.py'))]) if importlib.util.find_spec('claude_agent_sdk') else None
    path=shutil.which(tool)
    if not path: return None
    if Path(path).suffix.lower() not in ('.cmd','.bat','.ps1'): return [path]
    package='@openai/codex/bin/codex.js'
    script=Path(path).parent/'node_modules'/package
    node=shutil.which('node')
    return [node,str(script)] if node and script.is_file() else None

def capabilities(enabled):
    return {tool:bool(enabled and executable(tool)) for tool in TOOLS}

def allowed_cwd(value, roots):
    cwd=Path(value).resolve(strict=True)
    if not cwd.is_dir() or not any(cwd==r or r in cwd.parents for r in roots):
        raise ValueError('Coding workspace is outside this agent’s selected roots.')
    return cwd

class RPC:
    """One private stdio app-server per job; bounded queues and deterministic cleanup."""
    def __init__(self, args, cwd):
        self.process=subprocess.Popen(args,cwd=cwd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW if os.name=='nt' else 0,start_new_session=os.name!='nt')
        self.messages=queue.Queue(maxsize=512); self.sequence=0; self.closed=False; self.deferred=[]
        self.reader=threading.Thread(target=self._read,daemon=True);self.reader.start()
    def _read(self):
        try:
            while not self.closed:
                line=self.process.stdout.readline(4_000_001)
                if not line: break
                if len(line)>4_000_000: raise ValueError('Coding protocol message exceeded its limit.')
                try: value=json.loads(line)
                except (ValueError,UnicodeError): continue
                if isinstance(value,dict): self.messages.put(value,timeout=5)
        except (OSError,ValueError,queue.Full): pass
        finally:
            try:self.messages.put_nowait({'transport_closed':True})
            except queue.Full:pass
    def send(self, value):
        self.process.stdin.write((json.dumps(value)+'\n').encode());self.process.stdin.flush()
    def receive(self, timeout=1, raw=False):
        if not raw and self.deferred:return self.deferred.pop(0)
        try: value=self.messages.get(timeout=timeout)
        except queue.Empty:
            if self.process.poll() is not None: raise RuntimeError('Coding tool exited. Check its local sign-in and version.')
            return None
        if value.get('transport_closed'):raise RuntimeError('Coding tool disconnected. Check its local sign-in and version.')
        return value
    def call(self,method,params,timeout=30):
        self.sequence+=1;identity=self.sequence
        self.send(dict(id=identity,method=method,params=params));deadline=time.monotonic()+timeout
        while time.monotonic()<deadline:
            msg=self.receive(raw=True)
            if not msg:continue
            if msg.get('id')==identity and 'method' not in msg:
                if 'error' in msg:raise RuntimeError(str(msg['error'].get('message','Coding tool rejected request.'))[:1200])
                return msg.get('result',{})
            if method=='turn/start' or ('method' in msg and 'id' not in msg):
                if len(self.deferred)>=512:raise RuntimeError('Coding notification buffer exceeded its limit.')
                self.deferred.append(msg)
            elif 'id' in msg and 'method' in msg:
                self.send(dict(id=msg['id'],error={'code':-32601,'message':'This request is unavailable outside a Relay turn.'}))
        raise TimeoutError('Coding tool did not respond in time.')
    def close(self):
        self.closed=True
        if self.process.poll() is None:
            self.process.terminate()
            try:self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
        self.reader.join(timeout=2)
        for pipe in (self.process.stdin,self.process.stdout):
            if pipe:pipe.close()
    def __enter__(self):return self
    def __exit__(self,*args):self.close()

class CodingWorker:
    def __init__(self,agent,enabled=False,all_codex_chats=False):self.agent=agent;self.enabled=enabled;self.all_codex_chats=all_codex_chats
    def report(self):
        tools=capabilities(self.enabled)
        return dict(tools,codex_all_chats=bool(tools['codex'] and self.all_codex_chats),codex_resume=bool(tools['codex']))
    def run(self,task):
        p=task['payload'];tool=p['provider'];args=executable(tool)
        if not self.enabled or tool not in TOOLS or not args:raise ValueError('Enable coding tools on this PC and install the selected CLI first.')
        scope=p.get('scope','project')
        if scope not in ('project','all') or (scope=='all' and (tool!='codex' or p['operation'] not in ('list','read') or not self.all_codex_chats)):
            raise ValueError('All-local Codex chat access is read-only and must be enabled on the PC.')
        if p.get('fork_local_chat') and (tool!='codex' or p['operation']!='run' or not p.get('session_id') or not self.all_codex_chats):
            raise ValueError('Continuing a local chat in another project requires local chat access and a source session.')
        try:cwd=allowed_cwd(p['cwd'],self.agent.roots)
        except (ValueError,OSError) as error:
            if p.get('continuation')=='resume':raise ValueError('Enable this chat\'s original project folder in the PC connection to continue it. Rynlo will not move the chat to a different folder.') from error
            raise
        if p.get('session_id') and not SESSION.fullmatch(p['session_id']):raise ValueError('Invalid session ID.')
        self.agent.credentials['active']={'id':task['id'],'lease':task['lease']};self.agent.save()
        output,result,code=self.codex(task,args,cwd) if tool=='codex' else self.claude(task,args,cwd)
        return dict(id=task['id'],lease=task['lease'],done=True,exit_code=code,output=output,coding_result=result)
    def progress(self,task,output,approval=None):
        response=self.agent.post('/api/agent/progress',dict(id=task['id'],lease=task['lease'],output=output[-90000:],coding_approval=approval))
        if response.get('cancel') or self.agent.stopped.is_set():raise InterruptedError('Coding task cancelled.')
        return response.get('coding_answer')
    def codex(self,task,args,cwd):
        p=task['payload'];operation=p['operation'];session=p.get('session_id','')
        all_chats=p.get('scope')=='all'
        if all_chats and (not self.all_codex_chats or operation not in ('list','read')):raise ValueError('All-local chat access is read-only and must be enabled on the PC.')
        fork_local=p.get('fork_local_chat') is True
        continuation=p.get('continuation','fork')
        if continuation not in ('resume','fork'):raise ValueError('Invalid chat continuation mode.')
        if continuation=='resume' and (operation!='run' or not session):raise ValueError('Choose a saved chat to continue.')
        if fork_local and (not self.all_codex_chats or operation!='run' or not session):raise ValueError('Local chat continuation is not enabled.')
        with RPC(args+['app-server','--listen','stdio://'],cwd) as rpc:
            rpc.process.relay_job=self.agent.attach_job(rpc.process)
            try:
                rpc.call('initialize',{'clientInfo':{'name':'relay','title':'Relay','version':'0.5.0'},'capabilities':{'experimentalApi':False}})
                rpc.send({'method':'initialized','params':{}})
                if operation=='list':
                    params={'limit':25,'sortKey':'updated_at','modelProviders':[], 'sourceKinds':['cli','vscode','exec','appServer','subAgent','subAgentReview','subAgentCompact','subAgentThreadSpawn','subAgentOther','unknown'],'useStateDbOnly':True,'archived':p.get('archived') is True}
                    if not all_chats:params['cwd']=str(cwd)
                    if p.get('cursor'):params['cursor']=p['cursor']
                    metadata=project_metadata()
                    while True:
                        result=rpc.call('thread/list',params)
                        rows=[dict(id=t['id'],title=str(t.get('name') or t.get('preview') or t['id'])[:200],cwd=str(t.get('cwd') or '')[:1000],project=chat_project(t,metadata),updated=t.get('updatedAt'),status=t.get('status',{}).get('type','unknown')) for t in result.get('data',[]) if all_chats or Path(t.get('cwd','')).resolve()==cwd]
                        page={'sessions':rows,'next_cursor':result.get('nextCursor') or ''}
                        if len(json.dumps(page))<=55000 or params['limit']==1:break
                        # Retry the same cursor with a smaller page, preserving every chat.
                        params['limit']=max(1,params['limit']//2)
                    return f'{len(rows)} Codex chats in this page.',page,0
                if session:
                    thread=rpc.call('thread/read',{'threadId':session})['thread']
                    if (continuation=='resume' or (not all_chats and not fork_local)) and Path(thread.get('cwd','')).resolve()!=cwd:raise ValueError('The chat belongs to a different folder. Refresh its history and continue in its original project.')
                    if operation=='read':
                        params={'threadId':session,'limit':20,'sortDirection':'desc'}
                        if p.get('cursor'):params['cursor']=p['cursor']
                        history=rpc.call('thread/items/list',params)
                        parts=[];messages=[]
                        for entry in reversed(history.get('data',[])):
                            item=entry.get('item',{})
                            if item.get('type')=='agentMessage':
                                text=item.get('text','');parts.append('Codex: '+text);role='assistant'
                            elif item.get('type')=='userMessage':
                                text='\n'.join(c.get('text','') for c in item.get('content',[]) if c.get('type')=='text');parts.append('You: '+text);role='user'
                            else:continue
                            messages.append({'id':str(item.get('id') or entry.get('turnId','')+':'+str(len(messages)))[:200],'role':role,'text':text,'truncated':False})
                        # Keep structured bubbles within the hub's result budget, including escaped Unicode.
                        while len(json.dumps(messages))>36000:
                            longest=max(messages,key=lambda message:len(message['text']))
                            longest['text']=longest['text'][:len(longest['text'])//2];longest['truncated']=True
                        output='\n\n'.join(parts);truncated=len(output)>88000
                        note='Chat text from this page, oldest first. Tool events and attachments are omitted.'
                        if truncated:note+=' Long text has been shortened; open Codex for the complete message.'
                        return note+'\n\n'+(output[-88000:] or 'No chat text in this page. Load older history.'),{'session_id':session,'cwd':str(thread.get('cwd') or '')[:2000],'messages':messages,'next_cursor':history.get('nextCursor') or '','truncated':truncated},0
                    if thread.get('status',{}).get('type')=='active':raise ValueError('Session is active in another client. Wait for it to finish.')
                    # New clients request resume explicitly. Keep old queued requests' fork semantics.
                    params={'threadId':session,'cwd':str(cwd),'sandbox':'workspace-write','approvalPolicy':'on-request'}
                    if p.get('model'):params['model']=p['model']
                    if continuation=='resume':params['excludeTurns']=True
                    response=rpc.call('thread/resume' if continuation=='resume' else 'thread/fork',params)
                    if continuation=='resume' and response['thread']['id']!=session:raise ValueError('Codex returned a different chat; no message was sent.')
                    if response['thread'].get('status',{}).get('type')=='active':raise ValueError('This chat is already responding. Wait for it to finish.')
                else:
                    params={'cwd':str(cwd),'sandbox':'workspace-write','approvalPolicy':'on-request'}
                    if p.get('model'):params['model']=p['model']
                    response=rpc.call('thread/start',params)
                session=response['thread']['id'];parts=['Codex session: '+session+'\n\n'];items={}
                turn=rpc.call('turn/start',{'threadId':session,'input':[{'type':'text','text':p['prompt']}]})['turn']['id']
                deadline=time.monotonic()+p['timeout'];last=0;pending=[];current=None
                try:
                    while time.monotonic()<deadline:
                        msg=rpc.receive(.2)
                        if msg:
                            method=msg.get('method','');params=msg.get('params',{})
                            if params.get('threadId') not in (None,session):continue
                            if 'id' in msg and method:
                                if method in ('item/commandExecution/requestApproval','item/fileChange/requestApproval'):
                                    detail=dict(params)
                                    if params.get('itemId') in items:detail['proposedItem']=items[params['itemId']]
                                    # Never present a truncated approval as complete.
                                    if len(json.dumps(detail))>48000:
                                        rpc.send({'id':msg['id'],'result':{'decision':'decline'}});parts.append('A large approval was declined. Review it on the PC.')
                                    else:pending.append({'id':str(msg['id']),'rpc_id':msg['id'],'method':method,'details':detail})
                                elif method=='item/permissions/requestApproval':
                                    rpc.send({'id':msg['id'],'result':{'permissions':{},'scope':'turn'}});parts.append('Additional permissions were not granted. Review this request on the PC.')
                                else:
                                    rpc.send({'id':msg['id'],'error':{'code':-32601,'message':'Relay does not support this interactive request. Use the PC client.'}})
                                    parts.append('An interactive request requires the PC client: '+method)
                            elif method=='item/started':
                                item=params.get('item',{});items[item.get('id')]=item
                            elif method=='item/agentMessage/delta':parts.append(params.get('delta',''))
                            elif method=='item/completed':
                                item=params.get('item',{});items.pop(item.get('id'),None)
                                if item.get('type')=='commandExecution':parts.append('\nCommand: '+str(item.get('command',''))+'\n'+str(item.get('aggregatedOutput',''))[-12000:]+'\n')
                            elif method=='turn/completed' and params.get('turn',{}).get('id')==turn:
                                status=params['turn'].get('status');error=params['turn'].get('error')
                                if error:parts.append('\n'+str(error.get('message','Turn failed.')))
                                return ''.join(parts)[-90000:],{'session_id':session},0 if status=='completed' else 1
                        if current is None and pending:current=pending.pop(0)
                        if time.monotonic()-last>=1:
                            public={k:v for k,v in current.items() if k!='rpc_id'} if current else None
                            answer=self.progress(task,''.join(parts),public);last=time.monotonic()
                            if current and answer and answer.get('request_id')==current['id']:
                                rpc.send({'id':current['rpc_id'],'result':{'decision':answer['decision']}});current=None
                        if sum(map(len,parts))>100000:parts=[''.join(parts)[-90000:]]
                    raise TimeoutError('Coding task reached its time limit.')
                except (InterruptedError,TimeoutError,OSError):
                    try:rpc.call('turn/interrupt',{'threadId':session,'turnId':turn},timeout=5)
                    except Exception:pass
                    raise
            finally:
                # Terminate the owned child tree before releasing its Windows job handle.
                self.agent.kill_tree(rpc.process)
                job=getattr(rpc.process,'relay_job',None)
                if job:job[0].CloseHandle(job[1])
    def claude(self,task,args,cwd):
        from claude_agent_sdk import list_sessions,get_session_info,get_session_messages
        p=task['payload'];operation=p['operation'];session=p.get('session_id','')
        if operation=='list':
            sessions=list_sessions(directory=str(cwd),limit=100,include_worktrees=False)
            rows=[dict(id=t.session_id,title=str(t.custom_title or t.summary or t.session_id)[:200],updated=t.last_modified/1000,status='saved') for t in sessions if t.cwd and Path(t.cwd).resolve()==cwd]
            return f'{len(rows)} Claude Code sessions found for this project. Latest 100 shown.',{'sessions':rows},0
        if session:
            info=get_session_info(session,directory=str(cwd))
            if not info or not info.cwd or Path(info.cwd).resolve()!=cwd:raise ValueError('Session belongs to a different project or is unavailable.')
        if operation=='read':
            messages=get_session_messages(session,directory=str(cwd),limit=100)
            parts=['First 100 stored messages.']
            for m in messages:
                content=m.message.get('content',[]) if isinstance(m.message,dict) else str(m.message)
                text=content if isinstance(content,str) else '\n'.join(b.get('text','') for b in content if isinstance(b,dict) and b.get('type')=='text')
                if text:parts.append(m.type+': '+text)
            return '\n\n'.join(parts)[-90000:],{'session_id':session},0
        with RPC(args,cwd) as rpc:
            rpc.process.relay_job=self.agent.attach_job(rpc.process)
            try:
                rpc.send({'params':dict(p,cwd=str(cwd))});parts=[];current=None;last=0;deadline=time.monotonic()+p['timeout'];session_id=''
                while time.monotonic()<deadline:
                    msg=rpc.receive(.2)
                    if msg:
                        method=msg.get('method');params=msg.get('params',{})
                        if method=='output':parts.append(params.get('text','')+'\n')
                        elif method=='session':session_id=params.get('session_id','')
                        elif method=='complete':
                            session_id=params.get('session_id',session_id)
                            if params.get('text') and not parts:parts.append(params['text'])
                            return ''.join(parts)[-90000:],{'session_id':session_id},1 if params.get('failed') else 0
                        elif method=='failed':raise RuntimeError(params.get('message','Claude Code failed.'))
                        elif method=='claude/canUseTool':current={'id':str(msg['id']),'method':method,'details':params}
                    if time.monotonic()-last>=1:
                        answer=self.progress(task,''.join(parts),current);last=time.monotonic()
                        if current and answer and answer.get('request_id')==current['id']:
                            rpc.send({'id':current['id'],'result':{'decision':answer['decision']}});current=None
                    if sum(map(len,parts))>100000:parts=[''.join(parts)[-90000:]]
                raise TimeoutError('Claude task reached its time limit.')
            finally:
                self.agent.kill_tree(rpc.process)
                if rpc.process.relay_job:rpc.process.relay_job[0].CloseHandle(rpc.process.relay_job[1])
