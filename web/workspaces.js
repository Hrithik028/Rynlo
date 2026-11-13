'use strict';
const aiRoutes={openai:'openai',claude:'anthropic'};
const providerRoutes={openai:'openai',anthropic:'claude'};
Object.assign(labels,{ai:'Workspaces',codex:'Codex',openai:'OpenAI API',claude:'Claude',commands:'PC commands',workspace:'Workspace',tasks:'All activity',providers:'Connections'});
Object.assign(descriptions,{
 ai:['Your work. Within reach.','Pick up a project, continue a session, or review the next step.'],
 codex:['Codex workspace','Your Codex sessions, instructions, and results.'],
 openai:['OpenAI API workspace','Your OpenAI API requests and results.'],
 claude:['Claude workspace','Your Claude Code sessions, instructions, and results.'],
 commands:['PC commands','Run approved commands on your paired computers.'],
 workspace:['Your shared workspace','Projects, approvals, activity, and service connections.'],
 tasks:['All activity','A shared record of AI requests, PC commands, and deployments.'],
 providers:['Service connections','Connect repositories and hosting services. AI connections live in AI workspaces.']
});
const aiPages=['ai','codex','openai','claude'];
const pcPages=['desktop','machines','commands'];
function sectionTabs(items,current,label){return '<nav class="section-tabs" aria-label="'+label+'">'+items.map(([id,name])=>'<a href="#'+id+'" '+(current===id?'class="selected" aria-current="page"':'')+'>'+name+'</a>').join('')+'</nav>';}
function aiTabs(){return sectionTabs([['ai','All AI'],['codex','Codex'],['claude','Claude'],['cursor','Cursor'],['bots','Bots & automations']],page(),'AI workspaces');}
function pcTabs(){return sectionTabs([['desktop','Desktop'],['machines','Computers'],['commands','Commands']],page(),'PC access');}
function useCaseCards(){return '<div class="use-case-grid"><a class="use-case-card ai-use-case" href="#ai"><span class="use-case-symbol">'+uiIcon('code')+'</span><div><small>CODEX & CLAUDE</small><h3>Your workspaces</h3><p>Continue a session. Review the next step.</p></div>'+uiIcon('arrow')+'</a><a class="use-case-card pc-use-case" href="#desktop"><span class="use-case-symbol">'+uiIcon('monitor')+'</span><div><small>PC ACCESS</small><h3>Your desktop</h3><p>Your apps and screen, wherever you are.</p></div>'+uiIcon('arrow')+'</a></div>';}
function aiPage(){
 const cards=['codex','claude'].map(provider=>{const tasks=state.tasks.filter(t=>t.kind==='coding'&&t.payload.provider===provider),pending=tasks.filter(needsDecision).length,count=state.devices.filter(d=>d.online&&d.coding_tools?.[provider]).length;
 return '<article class="assistant-card tone-'+provider+'"><div class="assistant-top"><span class="assistant-icon">'+uiIcon(provider==='codex'?'code':'spark')+'</span>'+badge(count?'online':'offline')+'</div><span class="eyebrow">'+(provider==='codex'?'CODEX':'CLAUDE CODE')+'</span><h2>'+(provider==='codex'?'Build the next thing.':'Keep the idea moving.')+'</h2><p>Sessions, instructions, and results from your computer.</p><div class="assistant-facts"><span><strong>'+count+'</strong> connected PC'+(count===1?'':'s')+'</span><span><strong>'+pending+'</strong> to review</span></div><a class="primary" href="#'+provider+'">Open '+(provider==='codex'?'Codex':'Claude')+uiIcon('arrow')+'</a></article>';}).join('');
 return '<div class="assistant-grid">'+cards+'</div><div class="section-heading"><h3>Project workspaces <small>'+state.projects.length+'</small></h3><a class="text-button" href="#projects">View all '+uiIcon('arrow')+'</a></div>'+projectGrid(state.projects.slice(0,6))+'<div class="quiet-link"><span>'+uiIcon('link')+' Need a direct API request?</span><a href="#openai">OpenAI API</a><a href="#claude">Claude workspace</a></div>';
}

function codexPage(){return codingPage('codex');}
function codexDetails(){return codingSetup();}
function aiProviderPage(route){
 const id=aiRoutes[route],p=state.providers.find(p=>p.id===id),tasks=state.tasks.filter(t=>t.kind==='ai'&&t.payload.provider===id),name=labels[route];
 if(!p)return aiTabs()+'<div class="notice">This provider is not available from the hub.</div>';
 return aiTabs()+'<div class="workspace-provider-bar"><div><span class="eyebrow">'+escape(name.toUpperCase())+'</span><h2>'+escape(name)+' requests</h2><p>'+escape(p.configured?'API key configured'+(p.model?' · '+p.model:' · Choose a model when creating a request'):'Connect your API account to send a request.')+'</p></div><div class="row-actions">'+action('provider','Connection settings',id)+(p.configured?action('new-ai','New '+escape(name)+' request',id,'primary'):'')+'</div></div><div class="section-heading"><h3>Requests & results <small>/ '+tasks.length+'</small></h3><span class="field-help">'+tasks.filter(t=>t.status==='pending').length+' awaiting approval</span></div><div class="panel">'+(tasks.length?taskRows(tasks):empty('✳','No '+name+' requests yet','Requests and their results will appear here.',p.configured?action('new-ai','Create a request',id,'primary'):action('provider','Set up '+name,id,'primary')))+'</div><p class="field-help">These are API requests created in Rynlo. Existing provider-app chats are not imported. Open a pending request to approve or reject it.</p>';
}
function commandsPage(){const tasks=state.tasks.filter(t=>t.kind==='shell');return '<div class="workspace-provider-bar"><div><span class="eyebrow">PC COMMANDS</span><h2>Run work on your computer.</h2><p>Choose a project folder, review the command, then approve it.</p></div>'+action('new-command','New PC command','','primary')+'</div><div class="panel">'+(tasks.length?taskRows(tasks):empty('⌘','No PC commands yet','Commands run on a paired computer with shell access enabled.',action('new-command','Create a PC command')))+'</div>';}
function workspacePage(){return '<div class="shared-links">'+[['machines','Computers','Pair or manage a computer.'],['commands','PC commands','Run a command on your computer.'],['projects','Projects','Browse projects discovered on your computers.'],['decisions','Approvals','Review pending requests across the workspace.'],['tasks','All activity','Find AI requests, PC commands, and deployment history.'],['providers','Connections','Manage GitHub and cloud services.']].map(([route,title,detail])=>'<a class="panel shared-link" href="#'+route+'"><h3>'+title+' →</h3><p>'+detail+'</p></a>').join('')+'</div>';}
function openAIRequest(id=''){
 if(id){const p=state.providers.find(p=>p.id===id);if(!p||!p.configured)return providerModal(id);return newTask('','ai',id);}
 openModal('Choose an AI workspace','<p>Create the request in the workspace you want to use.</p><div class="workspace-picker">'+state.providers.filter(p=>p.category==='AI'&&p.id!=='gemini').map(p=>action(p.configured?'new-ai':'provider',escape(p.name)+(p.configured?' →':' · Set up'),p.id)).join('')+'</div>','AI REQUEST');
}
function contextTask(){const view=page();if(view==='ai')return openModal('Choose your coding tool','<div class="workspace-picker">'+action('coding-new','Codex →','codex')+action('coding-new','Claude Code →','claude')+'</div>','AI WORKSPACE');if(['codex','claude'].includes(view))return codingNew(view);if(aiPages.includes(view))return openAIRequest(aiRoutes[view]);if(pcPages.includes(view))return newTask('','shell');openModal('Choose where to work','<div class="workspace-picker">'+action('new-ai','AI request →')+action('new-command','PC command →')+action('new-deployment','Cloud deployment →')+'</div>','NEW TASK');}
function updateSectionContext(view){
 const group=aiPages.includes(view)?'ai':pcPages.includes(view)?'pc':'workspace';
 document.querySelectorAll('.mobile-nav a').forEach(a=>{const active=a.dataset.section===group&&(group!=='workspace'||(view==='overview'?a.dataset.view==='overview':a.dataset.view==='workspace'));a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
 const mainButton=document.getElementById('context-action');mainButton.hidden=['overview','ai','cursor','bots'].includes(view);mainButton.textContent=group==='ai'?(['ai','codex','claude'].includes(view)?'＋ New instruction':'＋ New AI request'):group==='pc'?'＋ New PC command':'＋ New task';
 document.getElementById('breadcrumb-section').textContent=group==='ai'?'AI workspaces':group==='pc'?'PC access':'Workspace';
}

function uiIcon(name){
 const paths={code:'<path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/>',monitor:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',branch:'<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10m12-9c0 6-12 1-12 7"/>',check:'<path d="m5 12 4 4L19 6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',review:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',terminal:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',link:'<path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0)"/>',moon:'<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',refresh:'<path d="M20 8a8 8 0 1 0 0 8m0-13v5h-5"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',phone:'<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/>',hub:'<path d="m12 2 9 5v10l-9 5-9-5V7Z"/>'};
 return '<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||paths.folder)+'</svg>';
}
function needsDecision(t){return t.status==='pending'||t.status==='running'&&t.coding_approval&&!t.coding_answer&&!t.cancel_requested;}
let projectScope='all';
function projectTone(p){let n=0;for(const c of String(p.id||p.name))n=(n*31+c.charCodeAt(0))>>>0;return ['iris','mint','amber','rose'][n%4];}
function projectGrid(projects){return projects.length?'<div class="project-grid">'+projects.map(projectCard).join('')+'</div>':'<div class="panel">'+empty(uiIcon('folder'),'Your next chapter starts here.','Pair your computer to see projects from the folders you choose.',action('pair','Pair a computer','','primary'))+'</div>';}
function projectCard(p){
 const d=device(p.device_id),tasks=state.tasks.filter(t=>t.project_id===p.id),pending=tasks.filter(needsDecision).length,tools=['codex','claude'].filter(provider=>d?.online&&d?.coding_tools?.[provider]);
 return '<article class="project-tile tone-'+projectTone(p)+'"><div class="project-tile-head"><span class="project-tile-icon">'+uiIcon('folder')+'</span>'+badge(d?.online?'online':'offline')+'</div><button class="project-title-button" data-action="project" data-id="'+escape(p.id)+'">'+escape(p.name)+'</button><p class="project-computer">'+uiIcon('monitor')+escape(d?.name||'Computer')+'</p><div class="project-metadata"><span>'+uiIcon('branch')+escape(p.branch||'Local folder')+'</span><span>'+uiIcon(p.changed?'review':'check')+escape(p.changed==null?'No Git metadata':p.changed+' working-tree changes')+'</span></div>'+(pending?'<a class="review-notice" href="#decisions">'+uiIcon('review')+pending+' request'+(pending===1?'':'s')+' to review '+uiIcon('arrow')+'</a>':'<p class="project-sync">Discovered '+relative(p.synced)+'</p>')+'<div class="project-entry-actions">'+(tools.length?tools.map(provider=>'<button class="secondary provider-entry '+provider+'" data-action="project-workspace" data-id="'+escape(p.id)+'" data-provider="'+provider+'">'+uiIcon(provider==='codex'?'code':'spark')+(provider==='codex'?'Codex':'Claude')+uiIcon('arrow')+'</button>').join(''):action('project','View project '+uiIcon('arrow'),p.id))+'</div></article>';
}
function codePreview(value){return String(value||'').split('\n').map(line=>'<span class="code-line '+(line.startsWith('@@')?'diff-hunk':line.startsWith('+')&&!line.startsWith('+++')?'diff-add':line.startsWith('-')&&!line.startsWith('---')?'diff-remove':'')+'">'+(escape(line)||' ')+'</span>').join('');}
let appearanceOverride='';
function applyAppearance(){
 let preferred='';try{preferred=localStorage.getItem('relay-appearance')||'';}catch{}
 preferred=appearanceOverride||preferred;
 const dark=preferred?preferred==='dark':matchMedia('(prefers-color-scheme: dark)').matches;document.documentElement.dataset.theme=dark?'dark':'light';
 const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=dark?'#10141d':'#f5f6fa';
 const b=document.getElementById('appearance');if(b){b.innerHTML=uiIcon(dark?'sun':'moon');b.setAttribute('aria-label',dark?'Use light appearance':'Use dark appearance');b.title=dark?'Light appearance':'Dark appearance';}
}
document.addEventListener('DOMContentLoaded',()=>{
 const icons={overview:'grid',projects:'folder',decisions:'review',tasks:'clock',ai:'code',desktop:'monitor',machines:'monitor',commands:'terminal',providers:'link',workspace:'more'};
 document.querySelectorAll('nav a[data-view]').forEach(a=>{const span=a.querySelector('span');if(span)span.innerHTML=uiIcon(icons[a.dataset.view]);});
 document.querySelectorAll('.brandmark').forEach(mark=>mark.innerHTML='<svg viewBox="24 24 80 80" fill="none" aria-hidden="true"><path d="M37 91V36H65C86 36 86 65 65 65H51M64 65L88 91" stroke="currentColor" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><circle cx="88" cy="91" r="6" fill="currentColor"/></svg>');
 document.getElementById('refresh').innerHTML=uiIcon('refresh');applyAppearance();
 document.getElementById('appearance').addEventListener('click',()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';appearanceOverride=theme;try{localStorage.setItem('relay-appearance',theme);}catch{}document.documentElement.dataset.theme=theme;applyAppearance();});
 matchMedia('(prefers-color-scheme: dark)').addEventListener('change',applyAppearance);
});
