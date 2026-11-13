'use strict';
const codingSelection={codex:'',claude:''};
const codingReads=new Set();
function codingProjects(provider){return state.projects.filter(p=>device(p.device_id)?.coding_tools?.[provider]&&device(p.device_id)?.online);}
function codingSetup(){openModal('Connect your coding tools','<p>Run this on your PC from the Rynlo folder. It enables coding sessions separately from desktop access.</p><pre class="code-box">.\\Setup-Coding.ps1\n.\\Start-Coding.ps1</pre><p>Sign in locally to the coding tool you want to use. Codex and Claude Code connect independently. Your credentials remain on this computer. Running instructions is limited to projects inside the roots you select. The optional --allow-all-codex-chats agent flag also permits reading chats from other local projects.</p><p>To enable both coding and desktop in one agent, use <code>.\\Start-Desktop.ps1 -AllowCoding</code>. Stop an existing agent before changing its permissions.</p><p>Remote instructions can read files and make changes using your tool account. Requests require your approval, and tool permission prompts appear in task details. Read-only session listings and history load without running a model.</p>','CODING CONNECTION');}
let codexChatScope='all',codexChatArchived=false;
const codingTreeOpen=new Set();
function codingListState(provider,chosen){
 const scope=provider==='codex'?codexChatScope:'project',archived=provider==='codex'&&codexChatArchived;
 const tasks=state.tasks.filter(t=>t.kind==='coding'&&t.project_id===chosen&&t.payload.provider===provider&&t.payload.operation==='list'&&(t.payload.scope||'project')===scope&&Boolean(t.payload.archived)===archived);
 const base=tasks.find(t=>t.status==='succeeded'&&!t.payload.cursor),rows=new Map();let tail=base;
 if(base){for(const row of base.coding_result?.sessions||[])rows.set(row.id,row);const visited=new Set([base.id]);
  while(tail.coding_result?.next_cursor){const next=tasks.find(t=>t.status==='succeeded'&&t.created>=base.created&&t.payload.cursor===tail.coding_result.next_cursor&&!visited.has(t.id));if(!next)break;for(const row of next.coding_result?.sessions||[])rows.set(row.id,row);visited.add(next.id);tail=next;}
 }
 return {latest:tasks[0],base,sessions:[...rows.values()],next:tail?.coding_result?.next_cursor||'',scope,archived};
}
function codingPath(value){const p=String(value||'').replaceAll('\\','/').replace(/\/$/,'');return /^[a-z]:\//i.test(p)||p.startsWith('//')?p.toLowerCase():p;}
function codingSessionTree(provider,chosen,sessions,scope){
 const computer=state.projects.find(p=>p.id===chosen)?.device_id,groups=new Map();
 for(const chat of sessions){const assigned=Object.hasOwn(chat,'project')?chat.project:(chat.cwd?{id:'folder:'+codingPath(chat.cwd),name:chat.cwd.split(/[\\/]/).filter(Boolean).at(-1),path:chat.cwd}:null);const key=assigned?.id||'unassigned';if(!groups.has(key))groups.set(key,{folder:assigned?.path||'',name:assigned?.name||'Unassigned chats',unassigned:!assigned,chats:[]});groups.get(key).chats.push(chat);}
 const button=(actionName,label,chat,project,readScope='project')=>'<button class="secondary" data-action="coding-'+actionName+'" data-provider="'+provider+'" data-project="'+escape(project)+'" data-session="'+escape(chat.id)+'" data-cwd="'+escape(chat.cwd||'')+'" data-scope="'+readScope+'">'+label+'</button>';
 return '<div class="coding-tree">'+[...groups].sort((a,b)=>Number(a[1].unassigned)-Number(b[1].unassigned)||a[1].name.localeCompare(b[1].name)).map(([folderKey,g])=>{
  const key=JSON.stringify([provider,computer,folderKey]),name=g.name;
  return '<details class="coding-project-node'+(g.unassigned?' coding-unassigned':'')+'" data-tree-key="'+escape(key)+'" '+(codingTreeOpen.has(key)?'open':'')+'><summary><span class="coding-tree-folder">'+uiIcon('folder')+'<strong>'+escape(name)+'</strong><small>'+g.chats.length+' chat'+(g.chats.length===1?'':'s')+'</small></span><span class="coding-tree-path">'+escape(g.unassigned?'Chats without a known project':g.folder)+'</span></summary><div class="coding-tree-chats">'+g.chats.map(chat=>{
   const project=scope==='all'?state.projects.find(p=>p.device_id===computer&&codingPath(p.path)===codingPath(chat.cwd))?.id:chosen;
   return '<article class="coding-chat-node"><div class="task-main"><strong>'+escape(chat.title||chat.id)+'</strong><p>'+escape(({notLoaded:'Saved',idle:'Ready',active:'Running',systemError:'Needs attention'})[chat.status]||chat.status||'Saved')+' · '+(chat.updated?relative(chat.updated):'Saved chat')+'</p></div><div class="row-actions">'+button('read','Read history',chat,chosen,scope)+(project?button('continue',provider==='codex'?'Continue chat':'Continue in new branch',chat,project):(provider==='codex'&&device(computer)?.coding_tools?.codex_all_chats?button('continue-any','Continue chat',chat,chosen):'<span class="field-help">Enable local chat access on this PC to continue.</span>'))+'</div></article>';
  }).join('')+'</div></details>';
 }).join('')+'</div>';
}
function codingPage(provider){
 const name=provider==='codex'?'Codex':'Claude Code',projects=codingProjects(provider);
 if(!projects.some(p=>p.id===codingSelection[provider]))codingSelection[provider]=projects[0]?.id||'';
 const chosen=codingSelection[provider],computer=device(state.projects.find(p=>p.id===chosen)?.device_id),allEnabled=provider==='codex'&&computer?.coding_tools?.codex_all_chats;
 if(provider==='codex'&&!allEnabled)codexChatScope='project';
 const tasks=state.tasks.filter(t=>t.kind==='coding'&&t.payload.provider===provider),list=codingListState(provider,chosen),scanning=list.latest&&['queued','running'].includes(list.latest.status);
 const scanFailed=list.latest&&['failed','cancelled','expired','interrupted'].includes(list.latest.status);
 const scanNotice=scanning?'<p role="status">Loading saved sessions from your computer…</p>':scanFailed?'<p role="alert">The latest session refresh did not finish. '+escape(list.latest.output||list.latest.status)+'</p>':'';
 const filters=provider==='codex'?'<div class="coding-chat-filters"><label for="coding-chat-scope">Chats to show<select id="coding-chat-scope"><option value="project" '+(codexChatScope==='project'?'selected':'')+'>Selected project</option>'+(allEnabled?'<option value="all" '+(codexChatScope==='all'?'selected':'')+'>All projects on this computer</option>':'')+'</select></label><label for="coding-chat-archive">Chat status<select id="coding-chat-archive"><option value="active" '+(!codexChatArchived?'selected':'')+'>Current chats</option><option value="archived" '+(codexChatArchived?'selected':'')+'>Archived chats</option></select></label></div>':'';
 return aiTabs()+'<div class="coding-banner tone-'+provider+'"><span class="assistant-icon">'+uiIcon(provider==='codex'?'code':'spark')+'</span><div><span class="eyebrow">'+name.toUpperCase()+' WORKSPACE</span><h2>Pick up where you left off.</h2><p>Saved chats, grouped by their project folders.</p></div>'+action('coding-setup','Connection setup')+'</div>'+
 (!projects.length?'<div class="panel">'+empty('⌘','Connect '+name+' on your PC','Start a coding-enabled agent with '+name+' available, then choose a discovered project.',action('coding-setup','Set up coding access','','primary'))+'</div>':'<div class="coding-project"><label for="coding-project">Project & computer</label><select id="coding-project" data-provider="'+provider+'">'+projects.map(p=>'<option value="'+escape(p.id)+'" '+(p.id===chosen?'selected':'')+'>'+escape(p.name+' — '+(device(p.device_id)?.name||'Computer'))+'</option>').join('')+'</select><div class="row-actions">'+action('coding-list',scanning?'Loading sessions…':'Refresh sessions',provider)+action('coding-new','New instruction',provider,'primary')+'</div></div>'+filters+'<div class="section-heading"><h3>Saved chats <small>/ '+list.sessions.length+' loaded</small></h3><span class="field-help">'+(list.base?'Read '+relative(list.base.finished):'Refresh to load saved chats')+'</span></div>'+scanNotice+(list.sessions.length?codingSessionTree(provider,chosen,list.sessions,list.scope):'<div class="panel">'+empty('⌁',scanning?'Loading sessions…':list.base?'No saved sessions yet':'No sessions loaded',list.base?'Choose another project or check archived chats.':'Use Refresh sessions to read saved chats.')+'</div>')+(list.next?action('coding-more',scanning?'Loading…':'Load more chats',provider):'')+'<p class="field-help">Open a project label to see its chats. Codex replies stay in the same chat. Let any reply running in another client finish before sending.'+(list.scope==='all'?' Browsing covers this local Codex profile; running still requires an allowed project.':'')+'</p>')+
 '<div class="section-heading coding-history"><h3>Rynlo requests & results <small>/ '+tasks.length+'</small></h3></div><div class="panel">'+(tasks.length?taskRows(tasks):empty('✳','No coding requests yet','Instructions and results for '+name+' will appear here.'))+'</div>'+(provider==='claude'?'<details class="coding-api"><summary>Claude API requests</summary>'+aiProviderPage('claude').replace(aiTabs(),'')+'</details>':'');
}
function codingNew(provider,project='',session='',forkLocal=false,sessionCwd=''){
 if(provider==='codex'&&session)return codingChatOpen(project||codingSelection.codex,session,sessionCwd,forkLocal);
 const sourceComputer=state.projects.find(p=>p.id===(project||codingSelection[provider]))?.device_id;
 const projects=codingProjects(provider).filter(p=>!forkLocal||p.device_id===sourceComputer);project=project||codingSelection[provider];
 const resume=provider==='codex'&&Boolean(session);sessionCwd=sessionCwd||state.projects.find(p=>p.id===project)?.path||'';
 if(!projects.length)return codingSetup();
 if(provider==='codex'&&session&&!device(sourceComputer)?.coding_tools?.codex_resume)return openModal('Update your PC connection','<p>Restart your PC connection with the updated coding agent to reply in the same chat.</p>','CODEX');
 openModal((session?'Continue ':'New ')+(provider==='codex'?'Codex':'Claude Code')+(session?' chat':' instruction'),'<p>'+ (resume?'Your message and reply will be added to the original chat in Codex, with its existing history and project folder.':session?'Create a new branch from this saved chat.':'Start a new coding session in the selected project.')+' Review the instruction before it runs. Tool usage may be billed by your provider.</p><form id="new-task-form"><input type="hidden" name="kind" value="coding"><input type="hidden" name="operation" value="run"><input type="hidden" name="provider" value="'+provider+'"><input type="hidden" name="session_id" value="'+escape(session)+'">'+(provider==='codex'&&session?'<input type="hidden" name="continuation" value="resume">':'')+(forkLocal?'<input type="hidden" name="fork_local_chat" value="true">':'')+(resume?'<input type="hidden" name="project_id" value="'+escape(project)+'"><input type="hidden" name="session_cwd" value="'+escape(sessionCwd)+'"><p class="field-help">Original project folder</p><p class="code-box">'+escape(sessionCwd)+'</p><p class="field-help">This folder must be enabled in your PC connection. The chat will stay in its original project.</p>':'<label for="coding-target">'+(forkLocal?'Project folder for this continuation':'Project')+'</label><select id="coding-target" name="project_id" required '+(session&&!forkLocal?'disabled':'')+'>'+(forkLocal?'<option value="" selected>Choose a project folder…</option>':'')+projects.map(p=>'<option value="'+escape(p.id)+'" '+(p.id===project?'selected':'')+'>'+escape(p.name+' — '+device(p.device_id)?.name)+'</option>').join('')+'</select>'+(session&&!forkLocal?'<input type="hidden" name="project_id" value="'+escape(project)+'"><p class="field-help">From session '+escape(session)+'</p>':''))+'<label for="coding-instruction">'+(session?'Message':'Instruction')+'</label><textarea id="coding-instruction" name="prompt" required maxlength="16000" placeholder="What should we work on next?"></textarea><label for="coding-model">Model ID (optional)</label><input id="coding-model" name="model" maxlength="150" placeholder="Use the tool’s configured model"><label for="coding-timeout">Time limit (seconds)</label><input id="coding-timeout" name="timeout" type="number" min="30" max="1800" value="600"><p class="field-help">Codex uses workspace-write with permission prompts. Claude uses its default permission mode. Your tool’s existing policies still apply.</p><div id="task-error" class="form-error" role="alert"></div><div class="form-actions"><button type="button" class="secondary" data-action="close">Cancel</button><button type="submit" class="primary">Send for review →</button></div></form>','AI WORKSPACE');
}
async function codingRead(provider,project,session='',operation='list',options={}){
 const scope=options.scope||'project',cursor=options.cursor||'',archived=options.archived===true;
 const key=JSON.stringify([provider,project,session,operation,scope,cursor,archived]);
 if(codingReads.has(key)||state.tasks.some(t=>t.kind==='coding'&&t.project_id===project&&t.payload.provider===provider&&t.payload.operation===operation&&(t.payload.session_id||'')===session&&(t.payload.scope||'project')===scope&&(t.payload.cursor||'')===cursor&&Boolean(t.payload.archived)===archived&&['queued','running'].includes(t.status)))return toast('This request is already loading.');
 codingReads.add(key);
 try{const t=await api('/api/tasks',{kind:'coding',provider,project_id:project,operation,session_id:session,scope,cursor,archived,timeout:60});await refresh();if(operation==='read')viewTask(t.id);}
 finally{codingReads.delete(key);}
}
function codingApproval(t){
 if(!t.coding_approval||t.status!=='running'||t.cancel_requested)return '';
 const a=t.coding_approval;
 return '<section class="coding-approval"><h3>Tool permission needs your decision</h3><p>Review the exact request below. Approval applies once to this request.</p><details class="approval-raw" open><summary>Exact tool request</summary><pre class="code-box">'+escape(JSON.stringify(a.details,null,2))+'</pre></details>'+(t.coding_answer?'<p>Decision sent. Waiting for the computer.</p>':'<div class="row-actions"><button class="secondary" data-action="coding-decline" data-id="'+escape(t.id)+'" data-request="'+escape(a.id)+'">Decline</button><button class="primary" data-action="coding-accept" data-id="'+escape(t.id)+'" data-request="'+escape(a.id)+'">Approve once</button></div>')+'</section>';
}
function codingHistoryNavigation(t){
 if(t.kind!=='coding'||t.payload.provider!=='codex'||t.status!=='succeeded')return '';
 const older=t.payload.operation==='read'&&t.coding_result?.next_cursor?action('coding-older','Load older history',t.id):'';
 const project=state.projects.find(p=>p.id===t.project_id),session=t.coding_result?.session_id;
 const needsLocal=t.payload.operation==='read'&&codingPath(t.coding_result?.cwd)!==codingPath(project?.path);
 const continueChat=project&&session&&(!needsLocal||device(project.device_id)?.coding_tools?.codex_all_chats)&&codingProjects('codex').some(p=>p.id===project.id)?action('coding-reply','Continue chat',t.id):'';
 return older+continueChat;
}
async function handleCodingAction(b){
 const name=b.dataset.action,provider=b.dataset.provider||b.dataset.id;
 if(name.startsWith('coding-chat-'))return codingChatAction(name,b.dataset.id);
 if(name==='coding-setup')return codingSetup();
 if(name==='coding-reply'){const t=state.tasks.find(t=>t.id===b.dataset.id),project=state.projects.find(p=>p.id===t?.project_id);if(t?.coding_result?.session_id&&project)return codingNew('codex',project.id,t.coding_result.session_id,codingPath(t.coding_result.cwd||t.payload.cwd)!==codingPath(project.path),t.coding_result.cwd||t.payload.cwd);return;}
 if(name==='coding-older'){const t=state.tasks.find(t=>t.id===b.dataset.id);if(t?.coding_result?.next_cursor)return codingRead('codex',t.project_id,t.payload.session_id,'read',{scope:t.payload.scope||'project',cursor:t.coding_result.next_cursor});return;}
 if(name==='coding-new')return codingNew(provider);
 if(name==='coding-list'||name==='coding-more'){const list=codingListState(provider,codingSelection[provider]);return codingRead(provider,codingSelection[provider],'','list',{scope:list.scope,archived:list.archived,cursor:name==='coding-more'?list.next:''});}
 if(name==='coding-read'&&provider==='codex')return codingChatOpen(b.dataset.project,b.dataset.session,b.dataset.cwd,b.dataset.scope==='all');
 if(name==='coding-read')return codingRead(provider,b.dataset.project,b.dataset.session,'read',{scope:b.dataset.scope||'project'});
 if(name==='coding-continue')return codingNew(provider,b.dataset.project,b.dataset.session,false,b.dataset.cwd);
 if(name==='coding-continue-any')return codingNew(provider,b.dataset.project,b.dataset.session,true,b.dataset.cwd);
 if(name==='coding-accept'||name==='coding-decline'){await api('/api/tasks/'+b.dataset.id+'/answer',{request_id:b.dataset.request,decision:name==='coding-accept'?'accept':'decline'});await refresh();}
}
document.addEventListener('change',e=>{if(e.target.id==='coding-project'){codingSelection[e.target.dataset.provider]=e.target.value;render();}});

document.addEventListener('toggle',e=>{if(e.target.matches?.('.coding-project-node')){const key=e.target.dataset.treeKey;if(e.target.open)codingTreeOpen.add(key);else codingTreeOpen.delete(key);}},true);
document.addEventListener('change',e=>{if(e.target.id==='coding-chat-scope'||e.target.id==='coding-chat-archive'){if(e.target.id==='coding-chat-scope')codexChatScope=e.target.value;else codexChatArchived=e.target.value==='archived';render();}});
