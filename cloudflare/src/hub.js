import { CursorAccess } from './cursor.js';
import { Workspace } from './workspace.js';
import { Connections } from './connections.js';
import { timingSafeEqual } from 'node:crypto';
import { Problem, require, digest, uid, token, now } from './utils.js';
import { RemoteSessions, report as remote_report } from './remote.js';
import { profile, sanitize_report, peer_id, gateway_url } from './desktop.js';

export const PROVIDERS={
  openai:['OpenAI','AI','OPENAI_API_KEY','OPENAI_MODEL'],
  anthropic:['Anthropic','AI','ANTHROPIC_API_KEY','ANTHROPIC_MODEL'],
  github:['GitHub','Development','GITHUB_TOKEN',null],
  render:['Render','Cloud','RENDER_API_KEY',null],
};
const own=(object,key)=>typeof key==='string' && Object.hasOwn(object,key) ? object[key] : undefined;
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const text=(value,fallback='')=>value==null ? fallback : String(value);
const integer=(value,fallback)=>{const result=Number(value??fallback);require(Number.isFinite(result)&&Number.isInteger(result),'Enter a whole number.');return result;};
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function ownerSecret(env){
  const value=env.RELAY_OWNER_TOKEN;
  require(typeof value==='string' && /^[A-Za-z0-9_-]{43,256}$/.test(value) && new Set(value).size>=12,
    'Configure a strong RELAY_OWNER_TOKEN secret before using this hub.',503);
  return value;
}
export function sessionToken(cookie){
  const entry=(cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('relay_session='));
  if(!entry)return '';
  const value=entry.slice(14);
  return /^[A-Za-z0-9_-]{20,256}$/.test(value)?value:'';
}

export class Hub {
  constructor(storage,env,ctx){
    this.storage=storage;this.env=env;this.ctx=ctx;this.tail=Promise.resolve();
    this.storage.sql.exec('CREATE TABLE IF NOT EXISTS relay_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.saved=new Map([...this.storage.sql.exec('SELECT key, value FROM relay_state')].map(r=>[r.key,r.value]));
    const metadata=JSON.parse(this.saved.get('meta')||'{}');
    this.state={devices:{},projects:{},tasks:{},events:metadata.events||[],pairs:metadata.pairs||{}};
    for(const [key,value] of this.saved){const [kind,id]=key.split(':');if(['devices','projects','tasks'].includes(kind)&&id)this.state[kind][id]=JSON.parse(value);}
    this.sessions=metadata.sessions||{};this.attempts=metadata.attempts||{};this.cache=metadata.cache||{};
    for(const [key,value] of this.saved){const [kind,id]=key.split(':');if(['sessions','attempts','cache'].includes(kind)&&id)this[kind][id]=JSON.parse(value);}
    this.owner_hash=digest(ownerSecret(env));
    if(metadata.owner_hash!==this.owner_hash){this.sessions={};this.state.pairs={};}
    this.workspace=new Workspace(this,metadata.owner_hash===this.owner_hash?metadata.workspace:{links:metadata.workspace?.links||[]});
    this.connections=new Connections(this,metadata.owner_hash===this.owner_hash?metadata.connections:{});
    this.cursor=new CursorAccess(this,metadata.owner_hash===this.owner_hash?metadata.cursor:{});
    this.remote=new RemoteSessions(this,env);
    for(const device of Object.values(this.state.devices))delete device.remote_report;
    for(const task of Object.values(this.state.tasks)){
      if(['queued','running'].includes(task.status)&&!['shell','coding'].includes(task.kind)){
        task.status='interrupted';task.output='Hub restarted during this provider request. Inspect the provider before submitting again.';task.finished=now();
      }
    }
    this.save();
  }
  serial(operation){const result=this.tail.then(operation);this.tail=result.catch(()=>{});return result;}
  save(){
    const records=new Map([['meta',JSON.stringify({events:this.state.events,pairs:this.state.pairs,owner_hash:this.owner_hash,cursor:this.cursor.saved,workspace:{links:this.workspace.links,joins:this.workspace.joins},connections:{requests:this.connections.requests,rates:this.connections.rates}})]]);
    for(const kind of ['devices','projects','tasks'])for(const [id,value] of Object.entries(this.state[kind]))records.set(kind+':'+id,JSON.stringify(value));
    for(const kind of ['sessions','attempts','cache'])for(const [id,value] of Object.entries(this[kind]))records.set(kind+':'+id,JSON.stringify(value));
    const write=()=>{
      for(const key of this.saved.keys())if(!records.has(key))this.storage.sql.exec('DELETE FROM relay_state WHERE key = ?',key);
      for(const [key,value] of records)if(this.saved.get(key)!==value)this.storage.sql.exec('INSERT INTO relay_state (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,value);
    };
    if(this.storage.transactionSync)this.storage.transactionSync(write);else write();
    this.saved=records;
  }
  event(title,detail=''){this.state.events.unshift({id:uid(),title:text(title).slice(0,200),detail:text(detail).slice(0,2000),time:now()});this.state.events=this.state.events.slice(0,150);}
  login(value,ip){
    const stamp=now();
    this.attempts=Object.fromEntries(Object.entries(this.attempts).map(([key,items])=>[key,items.filter(t=>stamp-t<60)]).filter(([,items])=>items.length));
    const key=digest(text(ip,'unknown'));const attempts=this.attempts[key]||[];
    require(attempts.length<8,'Too many attempts. Try again in one minute.',429);
    // Bound persistent rate-limit memory even when many clients send bad credentials.
    require(Object.keys(this.attempts).length<4096||own(this.attempts,key),'Hub sign-in is busy. Try again in one minute.',429);
    attempts.push(stamp);this.attempts[key]=attempts;this.save();
    require(same(digest(text(value)),this.owner_hash),'That owner token is not valid.',401);
    const session=token(40);this.sessions=Object.fromEntries(Object.entries(this.sessions).filter(([,expiry])=>expiry>stamp));
    this.sessions[digest(session)]=stamp+43200;this.save();return session;
  }
  owner(cookie){const value=sessionToken(cookie);return Boolean(value&&own(this.sessions,digest(value))>now());}
  agent(authorization){
    const value=text(authorization).startsWith('Bearer ')?authorization.slice(7):'';
    require(value.length>=20&&value.length<=256,'Device authentication failed.',401);
    const hash=digest(value);
    for(const device of Object.values(this.state.devices))if(!device.revoked&&same(device.token_hash,hash))return device;
    throw new Problem('Device authentication failed.',401);
  }
  snapshot(){
    const stamp=now();for(const task of Object.values(this.state.tasks))if(['pending','queued'].includes(task.status)&&task.expires<stamp)task.status='expired';this.save();
    const devices=Object.values(this.state.devices).filter(d=>!d.revoked).map(d=>{
      const {token_hash,desktop_config,desktop_report,remote_report,...safe}=d;
      return {...safe,online:stamp-(d.seen||0)<40,desktop:profile(d,this.env.RELAY_DESKTOP_URL||''),remote:{...(d.remote_report||{}),enabled:this.remote.available(d,stamp)}};
    });
    return {workspace_links:this.workspace.links,cursor_connected:this.cursor.status().connected,cursor_connection:this.cursor.status(),phone_pairing:true,devices,projects:Object.values(this.state.projects),tasks:Object.values(this.state.tasks).sort((a,b)=>b.created-a.created).slice(0,200),events:this.state.events,providers:this.providers(),desktop_url:gateway_url(this.env.RELAY_DESKTOP_URL||'')?this.env.RELAY_DESKTOP_URL:'',public_url:this.env.RELAY_PUBLIC_URL||'',version:'0.6.2-cloudflare'};
  }
  providers(){return Object.entries(PROVIDERS).map(([id,[name,category,key_env,model_env]])=>({id,name,category,key_env,model_env,configured:Boolean(this.env[key_env]),model:model_env?this.env[model_env]||'':'',verified:Boolean(this.cache[id]),last_sync:this.cache[id]?.time??null,resources:this.cache[id]?.resources||[]}));}
  pair_code(){const value=token(18);this.state.pairs=Object.fromEntries(Object.entries(this.state.pairs).filter(([,expiry])=>expiry>now()));this.state.pairs[digest(value)]=now()+600;this.save();return {code:value,expires_in:600};}
  pair(data){
    const key=digest(text(data.code));require(own(this.state.pairs,key)>now(),'Pairing code expired or already used.',401);delete this.state.pairs[key];
    const value=token(40),id=uid();this.state.devices[id]={id,name:text(data.name,'Computer').slice(0,80),platform:text(data.platform,'Unknown').slice(0,80),token_hash:digest(value),seen:now(),shell_enabled:false,roots:[],revoked:false};
    this.event('Computer paired',this.state.devices[id].name);this.save();return {id,token:value};
  }
  heartbeat(device,data){
    const roots=data.roots??[],projects=data.projects??[];
    require(Array.isArray(roots)&&Array.isArray(projects)&&projects.every(object),'Invalid project inventory.');
    // Prepare the complete update before changing capabilities or ending a viewer.
    const stamp=now(),update={seen:stamp,shell_enabled:Boolean(data.shell_enabled),coding_tools:Object.fromEntries(['codex','claude','codex_all_chats','codex_resume'].map(p=>[p,data.coding_tools?.[p]===true])),roots:roots.slice(0,20).map(p=>text(p).slice(0,2000))};
    if('desktop' in data)update.desktop_report=sanitize_report(data.desktop);
    if('native_desktop' in data)update.remote_report=remote_report(data.native_desktop);
    const inventory={};for(const project of projects.slice(0,300)){
      const path=text(project.path).slice(0,2000),id=digest(device.id+path).slice(0,24);
      inventory[id]={id,device_id:device.id,name:text(project.name,'Project').slice(0,120),path,branch:text(project.branch).slice(0,120),changed:typeof project.changed==='number'?project.changed:null,synced:stamp,source:'Local agent'};
    }
    const retained=Object.fromEntries(Object.entries(this.state.projects).filter(([,p])=>p.device_id!==device.id));
    Object.assign(device,update);this.state.projects={...retained,...inventory};
    if(update.remote_report&&!update.remote_report.enabled)this.remote.end_device(device.id);
    this.save();return {ok:true};
  }
  configure_desktop(id,data){
    const device=own(this.state.devices,id);require(device&&!device.revoked,'Computer not found.',404);
    require(Object.keys(data).every(k=>['provider','enabled','peer_id','gateway_url'].includes(k)),'Only desktop connection settings are accepted. Never send a desktop password to Relay.');
    require(typeof data.enabled==='boolean','Choose whether desktop connections are enabled.');require(['rustdesk','gateway'].includes(data.provider),'Choose RustDesk or an HTTPS gateway.');
    const identity=text(data.peer_id).trim(),gateway=text(data.gateway_url).trim();
    if(data.provider==='rustdesk'){
      require(!identity||peer_id(identity),'Enter a valid RustDesk ID, without a password or URL.');require(!gateway,'RustDesk connections use a device ID, not a gateway URL.');
      require(!data.enabled||peer_id(identity||device.desktop_report?.peer_id),'Start RustDesk on the computer or enter its device ID first.');
    }else{require(!identity,'Gateway connections do not use a RustDesk ID.');require(!gateway||gateway_url(gateway),'Use an HTTPS gateway URL without credentials, query, or fragment.');require(!data.enabled||gateway_url(gateway),'Enter the authenticated HTTPS gateway URL.');}
    device.desktop_config={provider:data.provider,enabled:data.enabled,peer_id:identity,gateway_url:gateway};this.event('Desktop connection settings updated',device.name);this.save();return profile(device);
  }
  desktop_connection(id){const device=own(this.state.devices,id);require(device&&!device.revoked,'Computer not found.',404);const settings=profile(device,this.env.RELAY_DESKTOP_URL||'');require(settings.configured,'Configure and enable this computer’s desktop connection first.',409);this.event('Desktop client launch requested',device.name);this.save();return {url:settings.connection_url,provider:settings.provider};}
  create_task(data){
    const kind=data.kind;let device_id=null,payload,title;require(['shell','ai','deploy','coding'].includes(kind),'Choose a supported task type.');
    if(kind==='shell'||kind==='coding'){
      const project=own(this.state.projects,data.project_id);require(project,'Choose a discovered project.');device_id=project.device_id;const device=own(this.state.devices,device_id)||{};
      if(kind==='shell'){
        require(device.shell_enabled&&!device.revoked,'Enable shell commands on this computer first.');const command=text(data.command).trim();require(command&&command.length<=8000,'Enter a command, up to 8,000 characters.');
        payload={command,cwd:project.path,timeout:Math.min(600,Math.max(10,integer(data.timeout,120)))};title=command.slice(0,90);
      }else{
        const provider=data.provider,operation=data.operation||'run',session=text(data.session_id),prompt=text(data.prompt).trim(),model=text(data.model).trim();
        require(['codex','claude'].includes(provider),'Choose Codex or Claude Code.');require(device.coding_tools?.[provider]&&!device.revoked,'Enable coding access and install this CLI on the computer first.');require(now()-(device.seen||0)<40,'This computer is offline.',409);
        require(['list','read','run'].includes(operation),'Unsupported coding action.');require(!session||/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/.test(session),'Invalid session ID.');require(operation!=='read'||session,'Choose a session to read.');require(operation!=='run'||(prompt&&prompt.length<=16000),'Enter an instruction, up to 16,000 characters.');require(model.length<=150,'Model ID is too long.');
        const scope=data.scope??'project',cursor=data.cursor??'',archived=data.archived??false;
        require(['project','all'].includes(scope),'Invalid chat scope.');
        require(scope!=='all'||(provider==='codex'&&operation!=='run'&&device.coding_tools.codex_all_chats),'Enable all-local Codex chat reading on this PC. It does not allow running outside selected projects.');
        require(typeof cursor==='string'&&cursor.length<=4000&&typeof archived==='boolean','Invalid chat page.');
        require((!cursor||(provider==='codex'&&['list','read'].includes(operation)))&&(!archived||(provider==='codex'&&operation==='list')),'Chat filters apply only to Codex browsing.');
        const forkLocal=data.fork_local_chat===true||data.fork_local_chat==='true';
        require(!forkLocal||(provider==='codex'&&operation==='run'&&scope==='project'&&session&&device.coding_tools.codex_all_chats),'Choose a local Codex chat and an allowed destination project.');
        const continuation=data.continuation??'fork';
        require(['fork','resume'].includes(continuation),'Invalid chat continuation mode.');
        require(continuation!=='resume'||(provider==='codex'&&operation==='run'&&session&&device.coding_tools.codex_resume),'Update the coding agent on this PC to continue the same chat.');
        const sessionCwd=data.session_cwd??'';
        require(typeof sessionCwd==='string'&&sessionCwd.length<=4000&&!sessionCwd.includes('\0'),'Invalid original chat folder.');
        require(!sessionCwd||continuation==='resume','Original chat folder applies only to same-chat replies.');
        payload={provider,operation,session_id:session,prompt,model,cwd:project.path,timeout:Math.min(1800,Math.max(30,integer(data.timeout,600)))};title=(provider[0].toUpperCase()+provider.slice(1)+' · '+(operation==='run'?prompt:operation+' sessions')).slice(0,120);
        if(sessionCwd)payload.cwd=sessionCwd;
        Object.assign(payload,{scope,cursor,archived,fork_local_chat:forkLocal,continuation});
      }
    }else if(kind==='ai'){
      const provider=data.provider;require(['openai','anthropic'].includes(provider),'Choose an AI provider.');require(this.env[PROVIDERS[provider][2]],'Configure the provider key on the hub first.');
      const model=text(data.model).trim()||this.env[PROVIDERS[provider][3]]||'',prompt=text(data.prompt).trim();require(model&&model.length<150,'Enter a model ID available in your account.');require(prompt&&prompt.length<=16000,'Enter a prompt, up to 16,000 characters.');payload={provider,model,prompt};title=prompt.slice(0,90);
    }else{
      require(this.env.RENDER_API_KEY,'Configure RENDER_API_KEY on the hub first.');const service=text(data.service_id);require(/^srv-[a-zA-Z0-9]+$/.test(service),'Choose a valid Render service.');const row=this.cache.render?.resources.find(r=>r.id===service&&r.deployable);require(row,'Refresh Render and select a deployable service first.');payload={service_id:service};title='Deploy '+row.name;
    }
    const id=uid(),task={id,title,kind,device_id,payload,status:kind==='coding'&&payload.operation!=='run'?'queued':'pending',created:now(),expires:now()+900,output:'',cancel_requested:false,project_id:data.project_id??null,exit_code:null};this.state.tasks[id]=task;this.event('Decision requested',title);this.save();return task;
  }
  decide(id,action){
    const task=own(this.state.tasks,id);require(task,'Task not found.',404);
    if(['approve','reject'].includes(action)){
      require(task.status==='pending','This decision has already been handled.',409);require(task.expires>now(),'This decision expired. Submit a new task.',409);task.status=action==='approve'?'queued':'rejected';this.event(action==='approve'?'Task approved':'Task rejected',task.title);this.save();
      if(action==='approve'&&!['shell','coding'].includes(task.kind))this.ctx.waitUntil(this.execute_provider(id));
    }else if(action==='cancel'){
      require(['pending','queued','running'].includes(task.status),'Task already finished.',409);require(['shell','coding'].includes(task.kind)||task.status!=='running','Provider request already sent. It cannot be recalled.',409);task.cancel_requested=true;if(task.status!=='running')task.status='cancelled';this.event('Cancellation requested',task.title);this.save();
    }else throw new Problem('Unknown decision.');return {task};
  }
  claim(device){
    const active=Object.values(this.state.tasks).find(t=>t.device_id===device.id&&t.status==='running');if(active)return {task:null,active:{id:active.id,lease:active.lease}};
    for(const task of Object.values(this.state.tasks))if(task.device_id===device.id&&task.status==='queued'){
      if(task.expires<now()){task.status='expired';continue;}
      const enabled=task.kind==='coding'?device.coding_tools?.[task.payload.provider]&&(!(task.payload.scope==='all'||task.payload.fork_local_chat)||device.coding_tools?.codex_all_chats)&&(task.payload.continuation!=='resume'||device.coding_tools?.codex_resume):device.shell_enabled;
      if(!enabled){Object.assign(task,{status:'failed',exit_code:-1,finished:now(),output:'The computer disabled this capability before execution.'});this.event('Task refused',task.title);continue;}
      Object.assign(task,{status:'running',started:now(),lease:uid()});this.event('Command started',task.title);this.save();return {task};
    }
    this.save();return {task:null};
  }
  progress(device,data){
    const task=own(this.state.tasks,data.id);require(task&&task.device_id===device.id,'Task not assigned to this computer.',403);require(task.lease===data.lease&&task.status==='running','Task lease no longer valid.',409);
    const approval=data.coding_approval,result=data.coding_result;
    // Invalid result/exit fields must not consume an existing approval answer.
    if(task.kind==='coding'){
      if(approval!=null)require(object(approval)&&typeof approval.id==='string'&&approval.id.length<=120&&['item/commandExecution/requestApproval','item/fileChange/requestApproval','claude/canUseTool'].includes(approval.method)&&JSON.stringify(approval).length<=50000,'Invalid coding approval.');
      if(result!=null)require(object(result)&&JSON.stringify(result).length<=60000,'Coding result too large.');
    }
    const code=data.done?integer(data.exit_code,-1):null,output=text(data.output).slice(-100000);
    if(task.kind==='coding'){
      if(approval!=null){if(!task.coding_approval||task.coding_approval.id!==approval.id)task.coding_answer=null;task.coding_approval=approval;}
      else{task.coding_approval=null;task.coding_answer=null;}
      if(result!=null)task.coding_result=result;
    }
    task.output=output;
    if(data.done){Object.assign(task,{status:task.cancel_requested?'cancelled':code===0?'succeeded':'failed',exit_code:code,finished:now()});delete task.coding_approval;delete task.coding_answer;this.event('Task '+task.status,task.title);}
    this.save();return {cancel:task.cancel_requested,coding_answer:task.coding_answer??null};
  }
  answer_coding(id,data){const task=own(this.state.tasks,id);require(task&&task.kind==='coding'&&task.status==='running'&&!task.cancel_requested,'Coding task is no longer awaiting a decision.',409);const approval=task.coding_approval;require(approval&&approval.id===data.request_id,'This approval is no longer current.',409);require(!task.coding_answer,'This approval has already been answered.',409);require(['accept','decline'].includes(data.decision),'Choose approve once or decline.');task.coding_answer={request_id:approval.id,decision:data.decision};this.event('Coding tool decision',data.decision+' · '+task.title);this.save();return {ok:true};}
  revoke(id){const device=own(this.state.devices,id);require(device,'Computer not found.',404);require(!Object.values(this.state.tasks).some(t=>t.device_id===id&&t.status==='running'),'Cancel and finish the running command before revoking this computer.',409);device.revoked=true;this.remote.end_device(id);for(const task of Object.values(this.state.tasks))if(task.device_id===id&&['queued','pending'].includes(task.status))task.status='cancelled';this.state.projects=Object.fromEntries(Object.entries(this.state.projects).filter(([,p])=>p.device_id!==id));this.event('Computer revoked',device.name);this.save();return {ok:true};}
  async upstream(url,keyName,method='GET',body=null,extra={}){
    const key=this.env[keyName];require(key,`Set ${keyName} on the hub.`);const headers={'Authorization':'Bearer '+key,'Content-Type':'application/json','User-Agent':'Relay/0.6.2',...extra};
    if(keyName==='ANTHROPIC_API_KEY'){delete headers.Authorization;headers['x-api-key']=key;}
    try{
      const response=await fetch(url,{method,headers,body:body===null?undefined:JSON.stringify(body),signal:AbortSignal.timeout(90000),redirect:'error'});
      require(response.ok,`Provider returned HTTP ${response.status}. Check key permissions, model ID, and account limits.`,502);
      const reader=response.body?.getReader();if(!reader)return {};let length=0;const chunks=[];
      while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>4000000){await reader.cancel();throw new Problem('Provider response exceeded the hub limit.',502);}chunks.push(value);}
      return length?JSON.parse(Buffer.concat(chunks).toString('utf8')):{};
    }catch(error){if(error instanceof Problem)throw error;throw new Problem('Provider could not be reached or returned invalid data.',502);}
  }
  async refresh(provider){
    require(['github','render'].includes(provider),'Refresh is available for GitHub and Render.');const resources=[];let cursor='';
    for(let page=1;page<=20;page++){
      const rows=provider==='github'?await this.upstream(`https://api.github.com/user/repos?sort=updated&per_page=100&page=${page}`,'GITHUB_TOKEN','GET',null,{Accept:'application/vnd.github+json'}):await this.upstream('https://api.render.com/v1/services?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''),'RENDER_API_KEY');
      require(Array.isArray(rows),'Provider returned invalid inventory.',502);
      for(const row of rows){if(provider==='github')resources.push({id:text(row.id),name:row.full_name,url:row.html_url,detail:row.private?'Private repository':'Public repository'});else{const s=row.service;resources.push({id:s.id,name:s.name,url:'https://dashboard.render.com/'+s.id,detail:s.type||'service',deployable:['web_service','static_site','private_service','background_worker'].includes(s.type)});}}
      if(rows.length<100)break;if(provider==='render'){const next=rows.at(-1)?.cursor;if(!next||next===cursor)break;cursor=next;}
    }
    await this.serial(()=>{this.cache[provider]={time:now(),resources};this.event(PROVIDERS[provider][0]+' refreshed',resources.length+' resources');this.save();});return {resources};
  }
  async execute_provider(id){
    const task=own(this.state.tasks,id);if(!task||task.status!=='queued'||task.cancel_requested)return;
    Object.assign(task,{status:'running',started:now()});const payload={...task.payload};this.save();
    try{
      let result,output;
      if(task.kind==='deploy'){result=await this.upstream('https://api.render.com/v1/services/'+payload.service_id+'/deploys','RENDER_API_KEY','POST',{clearCache:'do_not_clear'});output='Deploy accepted by Render. This records acceptance, not deployment health.\n'+JSON.stringify(result,null,2);}
      else if(payload.provider==='openai'){result=await this.upstream('https://api.openai.com/v1/responses','OPENAI_API_KEY','POST',{model:payload.model,input:payload.prompt,max_output_tokens:2048,store:false});output=(result.output||[]).flatMap(i=>i.content||[]).filter(c=>c.type==='output_text').map(c=>c.text).join('\n');}
      else if(payload.provider==='anthropic'){result=await this.upstream('https://api.anthropic.com/v1/messages','ANTHROPIC_API_KEY','POST',{model:payload.model,max_tokens:2048,messages:[{role:'user',content:payload.prompt}]},{'anthropic-version':'2023-06-01'});output=(result.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n');}
      else throw new Problem('Unsupported provider.');
      await this.serial(()=>{Object.assign(task,{status:'succeeded',output:(output||'No text returned. The response may have been filtered or limited.').slice(-100000),finished:now()});if(task.kind==='ai')this.cache[payload.provider]={time:now(),resources:[]};this.event('Provider task finished',task.title);this.save();});
    }catch(error){await this.serial(()=>{Object.assign(task,{status:'failed',output:error instanceof Problem?error.message:'Provider task failed. Check hub configuration.',finished:now()});this.event('Provider task failed',task.title);this.save();});}
  }
}
