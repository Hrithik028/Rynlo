'use strict';
const $ = (s) => document.querySelector(s);
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels = {overview:'Overview',projects:'Projects',machines:'Computers',tasks:'Tasks & terminal',decisions:'Decisions',providers:'Providers'};
const descriptions = {
 overview:['Your control room',"A little distance shouldn't slow down a good idea."],
 projects:['Everything you’re building','Projects discovered on your paired computers.'],
 machines:['Your computers, connected','Reach your workspace, wherever you happen to be.'],
 tasks:['Keep the work moving','Commands, provider requests, and their results.'],
 decisions:['A moment for your judgment','Review the details. You decide what happens next.'],
 providers:['Connect your toolkit','Your AI, development, and cloud services in one place.']
};
let state = {devices:[],projects:[],tasks:[],events:[],providers:[]}, connected=false, query='', filter='all', modalTask=null, busy=false;
const page = () => Object.hasOwn(labels,location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
const relative = (value) => {
 if(!value) return 'Not synced';
 const seconds=Math.max(0,Math.round(Date.now()/1000-value));
 return seconds<10?'Just now':seconds<60?seconds+'s ago':seconds<3600?Math.floor(seconds/60)+'m ago':seconds<86400?Math.floor(seconds/3600)+'h ago':Math.floor(seconds/86400)+'d ago';
};
const date = (v) => new Date(v*1000).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
const device = (id) => state.devices.find(d=>d.id===id);
const badge = (status) => '<span class="badge '+escape(status)+'">'+(status==='online'?'<i class="dot"></i>':'')+escape(status.replaceAll('_',' '))+'</span>';
const action = (name,text,id='',cls='secondary') => '<button class="'+cls+'" data-action="'+name+'" data-id="'+escape(id)+'">'+text+'</button>';
function empty(icon,title,text,button=''){
 return '<div class="empty"><div class="empty-icon">'+icon+'</div><h3>'+title+'</h3><p>'+text+'</p>'+button+'</div>';
}
async function api(path,body){
 const response=await fetch(path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-Relay-Request':'1',...(window.rynloAccountMode?{'X-Rynlo-Workspace':window.rynloActiveWorkspace||''}:{})},body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin'});
 const data=await response.json();
 if(!response.ok){
  if(response.status===401 && path!='/api/login'){if(window.rynloAccountMode)window.resetRynloAccount();showLogin();}
  throw new Error(data.error||'The request did not complete.');
 }
 return data;
}
function toast(text){
 $('#toast').textContent=text; $('#toast').classList.remove('hidden');
 clearTimeout(toast.timer); toast.timer=setTimeout(()=>$('#toast').classList.add('hidden'),4200);
}
function showLogin(){ connected=false; $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); window.renderRynloAccountEntry?.(); }
function showApp(){ $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); }
async function refresh(){
 try{
  await window.rynloAccountReady;
  if(window.rynloAccountMode&&!window.rynloWorkspaceReady){showLogin();return;}
  const epoch=window.rynloAccountEpoch;const nextState=await api('/api/state');
  if(epoch!==window.rynloAccountEpoch)return;
  state=nextState;await window.syncRynloAccount?.(state); connected=true; showApp();
  $('#connection').innerHTML='<i></i>'+ (state.account_mode?'Workspace connected':'Hub connected'); $('#connection').classList.remove('offline');
  $('#project-count').textContent=state.projects.length;
  $('#decision-count').textContent=state.tasks.filter(t=>t.status==='pending'||t.status==='running'&&t.coding_approval&&!t.coding_answer).length;
  $('#footer-mode').textContent=state.account_mode?'Account preview · local only':state.public_url?'Private remote hub':'Local preview · remote access not configured';
  const editing=$('#view').contains(document.activeElement) && ['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName);
  if(!editing) render();
  if(modalTask) renderTaskBody(modalTask);
  if(typeof codingChatSync==='function')codingChatSync();
 }catch(error){
  console.error('Rynlo refresh failed:',error.message);
  $('#connection').innerHTML='<i></i>Hub unreachable'; $('#connection').classList.add('offline');
  connected=false;
  if(typeof codingChatRender==='function')codingChatRender();
 }
}
function projectsList(projects){
 return projects.map(p=>{
  const d=device(p.device_id);
  return '<div class="project-row"><div class="project-avatar">'+escape(p.name.slice(0,1).toUpperCase())+'</div><div class="project-info"><div class="project-name" title="'+escape(p.path)+'">'+escape(p.name)+'</div><div class="project-meta"><span>▣ '+escape(d?.name||'Computer')+'</span><span>'+(p.branch?'⎇ '+escape(p.branch):'Local project')+'</span><span>'+escape(p.changed===null?'No Git metadata':p.changed+' changes')+'</span></div></div>'+badge(d?.online?'online':'offline')+action('project','↗',p.id,'tiny-button')+'</div>';
 }).join('');
}
function taskRows(tasks){
 return tasks.map(t=>'<div class="task-row"><div class="project-avatar">'+(t.kind==='shell'?'⌘':t.kind==='ai'?'✳':'↗')+'</div><div class="task-main"><div class="task-title">'+escape(t.title)+'</div><div class="project-meta"><span>'+escape(t.kind==='shell'?(device(t.device_id)?.name||'Computer'):t.payload.provider||'Render')+'</span><span>'+relative(t.created)+'</span></div></div>'+badge(t.status)+'<div class="row-actions">'+action('task','View details',t.id,'tiny-button')+'</div></div>').join('');
}
function overview(){
 const online=state.devices.filter(d=>d.online).length,pending=state.tasks.filter(t=>t.status==='pending'||t.status==='running'&&t.coding_approval&&!t.coding_answer).length;
 const running=state.tasks.filter(t=>t.status==='running').length;
 const cards=[['▱','Projects',state.projects.length,'Across your paired computers'],['▣','Computers online',online,state.devices.length+' paired to this workspace'],['⌘','Running tasks',running,'Commands and provider requests'],['◇','Need your decision',pending,pending?'Ready for your review':'You’re all caught up']];
 return '<div class="phone-connect-banner"><div><span class="eyebrow">TAKE RYNLO WITH YOU</span><strong>Your phone. Your workspace.</strong><p>Scan to get the Android app and connect to this hub.</p></div>'+action('connect-phone','Connect phone →','','primary')+'</div>'+useCaseCards()+'<div class="hero"><div><span class="eyebrow">A WORKSPACE WITHOUT BORDERS</span><h2>Your workspace. Anywhere..</h2><p>Check in on your projects. Unblock the next step.<br>Pick up right where you left off.</p></div><div class="hero-art" aria-hidden="true"><div class="mini-computer">⌘</div><span class="mini-spark">✳</span><div class="hero-status">● '+(online?online+' computer'+(online===1?'':'s')+' online':'Ready when you are')+'</div></div></div><div class="stats">'+cards.map(c=>'<div class="stat"><div class="stat-top">'+c[1]+'<span class="stat-icon">'+c[0]+'</span></div><strong>'+c[2]+'</strong><small>'+c[3]+'</small></div>').join('')+'</div><div class="two-col"><section><div class="section-heading"><h3>Your projects <small> / '+state.projects.length+'</small></h3><a class="text-button" href="#projects">View all →</a></div><div class="panel">'+(state.projects.length?projectsList(state.projects.slice(0,5)):empty('▱','A home for everything you’re building','Pair a computer to discover projects from the folders you choose.',action('pair','Pair your first computer')))+'</div><div class="quick-actions"><div><strong>'+(pending?'A decision can make the difference.':'Have something in mind?')+'</strong><p>'+(pending?pending+' task'+(pending===1?' is':'s are')+' waiting for your review.':'Send a command or ask one of your AI providers.')+'</p></div>'+(pending?'<a class="secondary" href="#decisions">Review decisions →</a>':action('new','Create a task →'))+'</div></section><section><div class="section-heading"><h3>Recent activity</h3><small>Workspace feed</small></div><div class="panel activity">'+(state.events.length?state.events.slice(0,6).map(v=>'<div class="activity-row"><span class="activity-icon">↗</span><div><strong>'+escape(v.title)+'</strong><p>'+escape(v.detail)+'</p><small>'+relative(v.time)+'</small></div></div>').join(''):empty('⌁','A fresh start','Your computer connections, decisions, and completed tasks will appear here.'))+'</div></section></div><div class="providers-strip"><small>YOUR TOOLKIT</small>'+state.providers.filter(p=>p.id!=='gemini').map(p=>'<a href="#'+(providerRoutes[p.id]||'providers')+'" class="provider-chip '+(p.configured?'configured':'')+'"><i class="dot"></i>'+escape(p.name)+'</a>').join('')+'<a class="text-button" href="#providers">Manage →</a></div>';
}
function projectsPage(){
 const counts={all:state.projects.length,online:state.projects.filter(p=>device(p.device_id)?.online).length,review:state.projects.filter(p=>state.tasks.some(t=>t.project_id===p.id&&needsDecision(t))).length};
 const list=state.projects.filter(p=>(p.name+' '+(device(p.device_id)?.name||'')+' '+(p.branch||'')).toLowerCase().includes(query.toLowerCase())&&(projectScope==='all'||projectScope==='online'&&device(p.device_id)?.online||projectScope==='review'&&state.tasks.some(t=>t.project_id===p.id&&needsDecision(t))));
 return '<div class="project-toolbar"><div class="project-filters" role="group" aria-label="Filter projects">'+[['all','All projects'],['online','Online'],['review','To review']].map(([id,title])=>'<button class="filter-chip '+(projectScope===id?'selected':'')+'" data-action="project-filter" data-id="'+id+'" aria-pressed="'+(projectScope===id)+'">'+title+'<span>'+counts[id]+'</span></button>').join('')+'</div><div class="project-search">'+uiIcon('search')+'<input id="project-search" type="search" aria-label="Search projects" placeholder="Find a project…" value="'+escape(query)+'"></div></div>'+(list.length?projectGrid(list):state.projects.length?'<div class="panel">'+empty(uiIcon('search'),'No projects in this view.','Try another search or choose All projects.',action('project-reset','Clear filters'))+'</div>':projectGrid([]));
}

function machinesPage(){
 return '<div class="notice">The agent connects outward to your hub. Both devices need internet; they can be on completely different networks. A sleeping or powered-off computer appears offline.</div><div class="section-heading"><h3>Paired computers <small>/ '+state.devices.length+'</small></h3>'+action('pair','＋ Pair a computer')+'</div>'+(state.devices.length?'<div class="cards">'+state.devices.map(d=>'<div class="machine-card"><div class="machine-head"><div class="provider-logo">▣</div>'+badge(d.online?'online':'offline')+'</div><h3>'+escape(d.name)+'</h3><p>'+escape(d.platform)+' · Last seen '+relative(d.seen)+'</p><pre>'+d.roots.map(escape).join('\n')+'</pre><p>Shell commands '+(d.shell_enabled?'enabled':'disabled')+'</p><div class="row-actions">'+action('machine','Manage',d.id)+'<a class="secondary" href="#desktop">Desktop →</a>'+'</div></div>').join('')+'</div>':'<div class="panel">'+empty('▣','Bring your computer along','Pair your laptop or desktop to discover projects and receive approved commands.',action('pair','Pair your first computer'))+'</div>')+'<div class="quick-actions"><div><strong>Need the entire desktop?</strong><p>'+(state.desktop_url?'Your desktop bridge is configured. Its own authentication still applies.':'Use Rynlo desktop to control this computer in your browser.')+'</p></div>'+action('desktop','Desktop setup ↗')+'</div>';
}
function tasksPage(){
 const tasks=state.tasks.filter(t=>(filter==='all'||t.status===filter)&&(t.title.toLowerCase().includes(query.toLowerCase())));
 return '<div class="search-row"><input id="task-search" type="search" aria-label="Search tasks" placeholder="Search commands and requests…" value="'+escape(query)+'"><select id="task-filter" aria-label="Filter task status">'+['all','pending','queued','running','succeeded','failed','cancelled','rejected','expired','interrupted'].map(s=>'<option value="'+s+'" '+(filter===s?'selected':'')+'>'+s[0].toUpperCase()+s.slice(1)+'</option>').join('')+'</select></div><div class="panel">'+(tasks.length?taskRows(tasks):empty('⌘','A clear task list','Create a command or provider request. You’ll review its details before it runs.',action('new','Create a task')))+'</div>';
}
function decisionsPage(){
 const toolApprovals=state.tasks.filter(t=>t.status==='running'&&t.coding_approval&&!t.coding_answer).map(t=>'<div class="decision-card"><h3>'+escape(t.title)+'</h3>'+codingApproval(t)+'</div>').join('');
 const tasks=state.tasks.filter(t=>t.status==='pending');
 return toolApprovals+'<div class="notice">Every instruction needs your approval. Commands run with the computer agent’s OS account. Review the exact command, folder, provider, and model before approving. Decisions expire after 15 minutes.</div>'+(tasks.length?tasks.map(t=>'<div class="decision-card"><div class="decision-top"><h3>'+escape(t.kind==='shell'?'Run a command':t.kind==='ai'?'Send an AI request':t.kind==='coding'?'Run a coding instruction':'Trigger a deployment')+'</h3>'+badge('pending')+'</div><p>'+escape(t.kind==='shell'?(device(t.device_id)?.name||'Computer')+' · '+t.payload.cwd:['ai','coding'].includes(t.kind)?t.payload.provider+' · '+(t.payload.cwd||t.payload.model):'Render · '+t.payload.service_id)+' · Expires '+date(t.expires)+'</p><pre>'+escape(t.payload.command||t.payload.prompt||t.title)+'</pre><div class="row-actions">'+action('reject','Reject',t.id,'secondary')+action('approve','Approve & run →',t.id,'primary')+'</div></div>').join(''):'<div class="panel">'+empty('◇','Nothing waiting on you','When a command, AI request, or deployment needs a decision, you’ll find the exact details here.')+'</div>');
}
function providersPage(){
 const symbols={openai:'◎',anthropic:'✳',gemini:'✦',github:'⌘',render:'▰'};
 return '<div class="notice">Manage your repository and hosting accounts here. AI provider connections and their request histories are in AI workspaces.</div><div class="cards">'+state.providers.filter(p=>p.category!=='AI').map(p=>'<div class="provider-card"><div class="provider-logo">'+symbols[p.id]+'</div><h3>'+escape(p.name)+'</h3><p>'+escape(p.category)+' · '+(p.category==='AI'?'Text requests with your selected model':p.id==='github'?'Repository inventory and links':'Service inventory and deploy requests')+'</p>'+badge(p.verified?'online':p.configured?'configured':'not configured')+action('provider',p.configured?'Manage connection →':'Set up connection →',p.id)+'</div>').join('')+'</div><div class="quick-actions"><div><strong>Built to grow with your toolkit.</strong><p>Provider adapters live in hub.py. Add another service through its documented API.</p></div>'+action('architecture','How it connects')+'</div>';
}
function render(){
 const view=page(),cursorExpanded=document.querySelector('.cursor-sync')?.open;
 document.querySelectorAll('.main-nav a').forEach(a=>{const active=a.dataset.view===view||(a.dataset.view==='ai'&&aiPages.includes(view));a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
 updateSectionContext(view);
 document.querySelector('.page-heading').hidden=['overview','ai'].includes(view);
 $('#breadcrumb').textContent=labels[view]; $('#page-title').textContent=descriptions[view][0]; $('#page-description').textContent=descriptions[view][1];
 $('#today').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'}).toUpperCase();
 $('#view').innerHTML=(pcPages.includes(view)?pcTabs():'')+({overview:simpleHome,cursor:cursorPage,bots:botsPage,projects:projectsPage,machines:machinesPage,tasks:tasksPage,decisions:decisionsPage,providers:providersPage,desktop:desktopPage,ai:simpleHome,codex:codexPage,openai:()=>aiProviderPage('openai'),claude:()=>codingPage('claude'),commands:commandsPage,workspace:workspacePage})[view]();
 if(cursorExpanded&&document.querySelector('.cursor-sync'))document.querySelector('.cursor-sync').open=true;
}
function openModal(title,body,eyebrow='WORKSPACE'){
 if(typeof codingChatReset==='function')codingChatReset();
 modalTask=null; $('#modal-title').textContent=title; $('#modal-eyebrow').textContent=eyebrow; $('#modal-body').innerHTML=body; $('#modal').classList.remove('task-review','phone-connect-modal','coding-chat-modal'); delete $('#modal-body').dataset.taskSignature;
 if(!$('#modal').open) $('#modal').showModal();
}
function closeModal(){ $('#modal').close(); modalTask=null; }
function newTask(selectedProject='',kind='shell',providerId=''){
 const title=kind==='ai'?'New AI request':kind==='shell'?'New PC command':'New cloud deployment';
 openModal(title,'<p>'+ (kind==='ai'?'Send an instruction to your selected AI provider.':kind==='shell'?'Run a command in a project folder on your computer.':'Request a deployment of a configured cloud service.')+' You’ll review it before it runs.</p><form id="new-task-form"><input id="task-kind" type="hidden" name="kind" value="'+kind+'"><div id="task-fields"></div><div class="form-error" role="alert" id="task-error"></div><div class="form-actions"><button type="button" class="secondary" data-action="close">Cancel</button><button type="submit" class="primary">Send for review →</button></div></form>',kind==='ai'?'AI WORKSPACE':kind==='shell'?'PC ACCESS':'CLOUD SERVICE');
 taskFields(kind,selectedProject);
 if(kind==='ai'&&providerId){$('#task-provider').value=providerId;updateModel();const p=state.providers.find(p=>p.id===providerId);$('#task-provider').outerHTML='<input id="task-provider" name="provider" type="hidden" value="'+escape(providerId)+'"><div class="code-box">'+escape(p?.name||providerId)+'</div>';}
}
function taskFields(kind,selectedProject=''){
 if(kind==='shell') $('#task-fields').innerHTML='<label for="task-project">Project</label><select id="task-project" name="project_id" required><option value="">Choose a discovered project</option>'+state.projects.filter(p=>device(p.device_id)?.shell_enabled).map(p=>'<option value="'+p.id+'" '+(p.id===selectedProject?'selected':'')+'>'+escape(p.name)+' — '+escape(device(p.device_id)?.name)+'</option>').join('')+'</select><label for="task-command">PowerShell / shell command</label><textarea id="task-command" name="command" required maxlength="8000" placeholder="git status --short"></textarea><label for="task-timeout">Timeout in seconds</label><input id="task-timeout" name="timeout" type="number" min="10" max="600" value="120"><p class="field-help">Runs in the selected project folder after approval. This is a command runner, not an interactive terminal session.</p>';
 if(kind==='ai'){
  $('#task-fields').innerHTML='<label for="task-provider">Provider</label><select id="task-provider" name="provider">'+state.providers.filter(p=>p.category==='AI'&&p.id!=='gemini').map(p=>'<option value="'+p.id+'" '+(!p.configured?'disabled':'')+'>'+escape(p.name)+(p.configured?'':' — key not configured')+'</option>').join('')+'</select><label for="task-model">Model ID</label><input id="task-model" name="model" required placeholder="Model ID from your provider account"><label for="task-prompt">Your instruction</label><textarea id="task-prompt" name="prompt" maxlength="16000" required placeholder="What would you like help with?"></textarea><p class="field-help">Sends this text to the selected API. Provider usage may be billed. Responses are stored in task history; no files are attached automatically.</p>';
  updateModel();
 }
 if(kind==='deploy') $('#task-fields').innerHTML='<label for="task-service">Render service</label><select id="task-service" name="service_id" required><option value="">Choose a service</option>'+(state.providers.find(p=>p.id==='render')?.resources||[]).filter(r=>r.deployable).map(r=>'<option value="'+escape(r.id)+'">'+escape(r.name)+'</option>').join('')+'</select><p class="field-help">Refresh Render in Connections first. Approval triggers a deployment of the service’s configured branch or image. Check Render for deployment health.</p>';
}
function updateModel(){ const p=state.providers.find(p=>p.id===$('#task-provider')?.value); if($('#task-model')) $('#task-model').value=p?.model||''; }
async function pairComputer(){
 const result=await api('/api/pair-code',{});
 const hub=state.public_url||location.origin;
 const command="python agent.py --hub '"+hub+"' --pair '"+result.code+"' --root 'D:\\Project' --allow-shell";
 openModal('Bring a computer online','<p>Run this from the Rynlo folder on the computer you want to connect. Change the project root to the folders you want to discover.</p><pre class="code-box" id="pair-command">'+escape(command)+'</pre>'+action('copy-pair','Copy command')+'<label>One-time pairing code</label><div class="code-box">'+escape(result.code)+'</div><p class="field-help">Expires in 10 minutes and works once. Device credentials are saved locally by the agent. Omit --allow-shell for monitoring only.</p><div class="notice">'+(state.public_url?'Use this HTTPS hub address on any internet connection.':'This is a local hub address. Access from a different network still requires a private HTTPS hub or authenticated tunnel. See README.md for setup.')+'</div>','CONNECT A COMPUTER');
}
function renderTaskBody(id){
 const t=state.tasks.find(t=>t.id===id);if(!t)return;
 const body=$('#modal-body'),payload=t.payload,project=state.projects.find(p=>p.id===t.project_id),d=device(t.device_id);
 const signature=JSON.stringify([t,d?.online]);if(body.dataset.taskSignature===signature)return;
 const outputScroll=body.querySelector('.terminal-output')?.scrollTop||0,modalScroll=$('#modal').scrollTop,rawOpen=body.querySelector('.approval-raw')?.open;
 body.dataset.taskSignature=signature;$('#modal').classList.add('task-review');
 const provider=payload.provider==='claude'?'claude':payload.provider==='codex'?'codex':'pc';
 const name=provider==='codex'?'Codex':provider==='claude'?'Claude Code':t.kind==='shell'?'PC command':payload.provider||'Deployment';
 $('#modal-title').textContent=t.kind==='coding'?name+' request':t.title;$('#modal-eyebrow').textContent=project?.name||'REQUEST DETAILS';
 body.innerHTML='<div class="review-header tone-'+provider+'"><span class="assistant-icon">'+uiIcon(provider==='pc'?'terminal':provider==='codex'?'code':'spark')+'</span><div><strong>'+escape(name)+'</strong><p>'+escape(payload.operation==='read'&&t.coding_result?.cwd?t.coding_result.cwd:project?.name||payload.cwd||'Your workspace')+'</p></div>'+badge(t.status)+'</div>'+(t.device_id&&!d?.online?'<div class="notice">This computer is offline. Its last reported task state may be stale.</div>':'')+'<div class="review-layout"><div class="review-main"><section class="review-section"><div class="section-heading"><h3>'+uiIcon('review')+' '+(payload.operation==='read'?'Session history request':'Instruction')+'</h3></div><pre class="instruction-copy">'+escape(payload.command||payload.prompt||payload.service_id||payload.operation||'')+'</pre></section><section class="review-section"><div class="section-heading"><h3>'+uiIcon('terminal')+' Output</h3><small>'+(t.status==='running'?'Updates while this window is open':'Reported by your computer or provider')+'</small></div><pre class="terminal-output" tabindex="0" aria-label="Task output">'+codePreview(t.output||({'pending':'Waiting for your decision.','queued':'Approved. Waiting for the computer or provider.','running':'Task started. Waiting for output.'}[t.status]||'No output recorded.'))+'</pre>'+codingHistoryNavigation(t)+'</section>'+codingApproval(t)+'</div><aside class="review-context"><span class="eyebrow">REQUEST CONTEXT</span><dl><dt>Computer</dt><dd>'+escape(d?.name||'Hub provider')+'</dd><dt>Created</dt><dd>'+date(t.created)+'</dd><dt>Folder</dt><dd>'+escape(payload.operation==='read'&&t.coding_result?.cwd?t.coding_result.cwd:payload.cwd||project?.path||'Not applicable')+'</dd><dt>Model</dt><dd>'+escape(payload.model||'Tool default')+'</dd><dt>Exit code</dt><dd>'+escape(t.exit_code??'Not reported')+'</dd>'+(payload.session_id?'<dt>Source session</dt><dd>'+escape(payload.session_id)+'</dd>':'')+'</dl><p>Only reported output is shown here. Review each permission request before allowing it.</p></aside></div><div class="review-actions">'+(t.status==='pending'?'<span>Review the instruction before it runs.</span>'+action('reject','Reject',t.id)+action('approve','Approve & run '+uiIcon('arrow'),t.id,'primary'):['queued','running'].includes(t.status)&&!(!['shell','coding'].includes(t.kind)&&t.status==='running')?'<span>'+escape(t.cancel_requested?'Cancellation requested.':'You can stop this request.')+'</span>'+(t.cancel_requested?'':action('cancel','Cancel task',t.id,'danger')):'<span>'+escape(t.status==='succeeded'?'Request completed.':'This request is '+t.status+'.')+'</span>'+action('close','Done'))+'</div>';
 const output=body.querySelector('.terminal-output');if(output)output.scrollTop=outputScroll;
 const raw=body.querySelector('.approval-raw');if(raw&&rawOpen!==undefined)raw.open=rawOpen;
 $('#modal').scrollTop=modalScroll;
}

function viewTask(id){ const task=state.tasks.find(t=>t.id===id); if(!task) return; openModal('Task details','',task.kind.toUpperCase()); modalTask=id; renderTaskBody(id); }
function providerModal(id){
 const p=state.providers.find(p=>p.id===id);
 if(!p) return;
 const env=p.key_env+'=<your-private-api-key>'+(p.model_env?'\n'+p.model_env+'=<your-model-id>':'');
 openModal(p.name,'<p>Set these environment variables on the hub computer, then restart the hub. Keys never need to be saved in this browser.</p><pre class="code-box">'+escape(env)+'</pre><p class="field-help">For local PowerShell: $env:'+escape(p.key_env)+' = \'your-key\'. For a hosted hub, use your host’s secrets settings. API credentials are separate from desktop app sessions.</p>'+(p.category==='AI'?'<div class="form-actions">'+(p.configured?action('new-ai','Create an AI request →',p.id,'primary'):'')+'</div>':'<div class="section-heading"><h3>Your resources</h3>'+action('sync-provider','Refresh from '+escape(p.name),p.id)+'</div><div id="resources">'+resources(p)+'</div>')+'<p id="provider-error" class="form-error" role="alert"></p>','PROVIDER CONNECTION');
}
function resources(p){
 return p.resources.length?p.resources.map(r=>{
  const safeUrl=/^https:\/\//.test(r.url)?r.url:'#';
  return '<div class="resource"><a href="'+escape(safeUrl)+'" target="_blank" rel="noopener noreferrer">'+escape(r.name)+' ↗<small>'+escape(r.detail)+'</small></a>'+(r.deployable?action('deploy','Request deploy',r.id):'')+'</div>';
 }).join(''):'<p class="field-help">No resources loaded. Configure the key and refresh to read your account.</p>';
}
async function handleAction(button){
 const name=button.dataset.action,id=button.dataset.id;
 if(name.startsWith('simple-'))return handleSimpleAction(button);
 if(name==='connect-phone'||name==='install-relay')return installRelay();
 if(name.startsWith('phone-'))return handlePhoneAction(name);
 if(name.startsWith('remote-'))return handleRemoteAction(button);
 if(name==='desktop'||name.startsWith('desktop-'))return handleDesktopAction(button);
 if(name==='close') return closeModal();
 if(name.startsWith('coding-'))return handleCodingAction(button);
 if(name==='new') return contextTask();
 if(name==='new-command')return newTask('','shell');
 if(name==='new-deployment')return newTask('','deploy');
 if(name==='codex-details')return codexDetails();
 if(name==='pair') return pairComputer();
 if(name==='project-filter'){projectScope=id;render();return;}
 if(name==='project-reset'){projectScope='all';query='';render();return;}
 if(name==='project-workspace'){const p=state.projects.find(p=>p.id===id),provider=button.dataset.provider,d=p&&device(p.device_id);if(!p||!d?.online||!['codex','claude'].includes(provider)||!d.coding_tools?.[provider])return toast('This workspace is unavailable. Reconnect the computer and try again.');codingSelection[provider]=id;location.hash=provider;return;}
 if(name==='project'){
  const p=state.projects.find(p=>p.id===id);if(!p)return;
  openModal(p.name,'<p>Discovered by '+escape(device(p.device_id)?.name||'your computer')+'.</p><pre class="code-box">'+escape(p.path)+'</pre><p>Branch: '+escape(p.branch||'No Git branch')+'<br>Last discovered: '+date(p.synced)+'</p><div class="form-actions">'+(device(p.device_id)?.online&&device(p.device_id)?.shell_enabled?action('command-project','Run a command →',id,'primary'):'<p class="field-help">'+(device(p.device_id)?.online?'Enable shell access on this computer to run commands.':'Reconnect this computer to continue working.')+'</p>')+'</div>','PROJECT');
  return;
 }
 if(name==='command-project') return newTask(id);
 if(name==='task') return viewTask(id);
 if(['approve','reject','cancel'].includes(name)){
  await api('/api/tasks/'+id+'/'+name,{});
  toast(name==='approve'?'Approved. The task is queued.':name==='reject'?'Task rejected.':'Cancellation requested.');
  await refresh(); return;
 }
 if(name==='provider') return providerModal(id);
 if(name==='sync-provider'){
  button.disabled=true; button.textContent='Refreshing…';
  try { await api('/api/providers/'+id+'/refresh',{}); await refresh(); providerModal(id); toast('Resources refreshed.'); }
  catch(error){ $('#provider-error').textContent=error.message; button.disabled=false; button.textContent='Try refresh again'; }
  return;
 }
 if(name==='new-ai')return openAIRequest(id);
 if(name==='deploy'){newTask('','deploy');$('#task-service').value=id;return;}
 if(name==='machine'){
  const d=device(id);
  openModal(d.name,'<p>'+escape(d.platform)+' · Last seen '+relative(d.seen)+'</p><pre class="code-box">'+d.roots.map(escape).join('\n')+'</pre><p class="field-help">Commands are '+(d.shell_enabled?'enabled':'disabled')+'. Stop or restart the agent on this computer to change its permissions.</p><div class="danger-zone"><h3>Revoke this computer</h3><p>Disconnect its credentials and cancel waiting tasks. Finish any running task first. Pair again to reconnect.</p>'+action('revoke','Revoke computer',id,'danger')+'</div>','COMPUTER');
  return;
 }
 if(name==='revoke'){ await api('/api/devices/'+id+'/revoke',{}); closeModal(); await refresh(); toast('Computer access revoked.'); return; }
 if(name==='copy-pair'){ await navigator.clipboard.writeText($('#pair-command').textContent); toast('Pairing command copied.'); return; }
 if(name==='architecture'){
  openModal('One hub. Many connections.','<pre class="code-box">Phone / tablet / browser\n          ↕ HTTPS\n      Your private hub\n       ↙         ↘\nComputer agent   Provider APIs\n      ↓          ↓\nLocal projects   AI · GitHub · Render</pre><p>The computer agent polls outward over HTTPS. Only approved jobs are claimed. Provider keys remain on the hub, while device credentials remain on the computer. Your computer and phone can use different networks.</p><p>Currently available: project discovery, approved shell jobs, live output, AI text requests, GitHub inventory, and Render deploy requests. AI requests live in AI workspaces. Built-in desktop control and computer commands live in PC access.</p>','HOW RYNLO WORKS'); return;
 }
 if(name==='logout'){ await api('/api/logout',{}); closeModal(); if(window.rynloAccountMode)window.resetRynloAccount(); showLogin(); $('#owner-token').value=''; }
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action]');
 if(!button) return;
 if(busy && !['close','task'].includes(button.dataset.action)) return;
 busy=true;
 try{ await handleAction(button); }catch(error){toast(error.message);}finally{busy=false;}
});
document.addEventListener('input',event=>{
 if(['project-search','task-search'].includes(event.target.id) && !event.isComposing){
  query=event.target.value;
  const start=event.target.selectionStart,id=event.target.id;
  render(); $('#'+id).focus(); $('#'+id).setSelectionRange(start,start);
 }
});
document.addEventListener('change',event=>{
 if(event.target.id==='task-kind') taskFields(event.target.value);
 if(event.target.id==='task-provider') updateModel();
 if(event.target.id==='task-filter'){ filter=event.target.value; render(); }
});
document.addEventListener('submit',async event=>{
 if(event.target.id!=='new-task-form') return;
 event.preventDefault(); const button=event.target.querySelector('[type=submit]'); button.disabled=true;
 try{
  const body=Object.fromEntries(new FormData(event.target));
  await api('/api/tasks',body); closeModal(); location.hash=body.kind==='coding'?body.provider:body.kind==='ai'?(providerRoutes[body.provider]||'ai'):body.kind==='shell'?'commands':'tasks'; await refresh(); toast('Task ready for your review.');
 }catch(error){ $('#task-error').textContent=error.message; button.disabled=false; }
});
$('#login-form').addEventListener('submit',async event=>{
 event.preventDefault();const button=event.target.querySelector('button');button.disabled=true;
 try{await api('/api/login',{token:$('#owner-token').value.trim()});$('#owner-token').value='';$('#login-error').textContent='';await refresh();}
 catch(error){$('#login-error').textContent=error.message;}finally{button.disabled=false;}
});
$('#modal').addEventListener('close',()=>{modalTask=null;if(typeof codingChatReset==='function')codingChatReset();});
$('#refresh').addEventListener('click',()=>refresh());
addEventListener('hashchange',()=>{query='';filter='all';projectScope='all';if(connected)render();});
document.addEventListener('DOMContentLoaded',()=>{refresh();setInterval(()=>{if(!document.hidden)refresh();},4000);});
addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
