'use strict';
let codingChat=null;
const codingChatPending=t=>t&&['pending','queued','running'].includes(t.status);
function codingChatReset(){codingChat=null;}
function codingChatBubble(message){
 const role=message.role==='user'?'user':message.role==='assistant'?'assistant':'notice';
 return '<article class="chat-bubble chat-'+role+'"><span class="chat-author">'+(role==='user'?'You':role==='assistant'?'Codex':'Chat history')+'</span><div class="chat-text">'+escape(message.text||'')+'</div>'+(message.truncated?'<small>Long message shortened. Open Codex for the full text.</small>':'')+'</article>';
}
function codingChatMerge(existing,page,older=false){
 const result=new Map();for(const message of older?[...page,...existing]:[...existing,...page])result.set(message.id,message);return [...result.values()];
}
function codingChatOpen(project,session,cwd='',allLocal=false){
 const p=state.projects.find(p=>p.id===project),pc=device(p?.device_id);
 if(!p||!pc?.online)return toast('Connect this computer to open its chat.');
 if(!pc.coding_tools?.codex_resume)return openModal('Update your PC connection','<p>Restart the updated coding agent to use chat.</p>','CODEX');
 const saved=state.tasks.flatMap(t=>t.coding_result?.sessions||[]).find(t=>t.id===session);
 const active=state.tasks.find(t=>t.kind==='coding'&&t.device_id===pc.id&&t.payload.provider==='codex'&&t.payload.operation==='run'&&t.payload.continuation==='resume'&&t.payload.session_id===session&&codingChatPending(t));
 openModal(saved?.title||'Codex chat','<div class="chat-context"><span class="chat-identity">'+uiIcon('code')+' Original Codex conversation</span><details><summary>Project details</summary><p id="codex-chat-folder"></p></details></div><div id="codex-chat-history" class="chat-history" role="log" aria-label="Conversation"></div><div id="codex-chat-feedback" class="chat-feedback" role="status"></div><div id="codex-chat-permissions"></div><form id="codex-chat-form" class="chat-composer"><label class="chat-input-label" for="codex-chat-message">Message Codex</label><div class="chat-input-row"><textarea id="codex-chat-message" aria-label="Message Codex" placeholder="Message Codex…" rows="2" maxlength="16000" required></textarea><button id="codex-chat-send" type="submit" class="primary">Send '+uiIcon('arrow')+'</button></div><div class="chat-composer-footer"><span>Enter to send · Shift+Enter for a new line</span><span>Tool permissions appear here.</span></div></form>','CODEX');
 $('#modal').classList.add('coding-chat-modal');
 codingChat={project,session,cwd:cwd||p.path,scope:allLocal?'all':'project',messages:[],turns:active?[active.id]:[],runId:active?.id||'',absorbed:new Set(),historyTask:null,historyRequest:false,ready:false,cursor:'',error:'',sending:false,signature:''};
 codingChatRender();void codingChatLoad(codingChat);
}
async function codingChatLoad(chat,older=false,absorb=''){
 if(codingChat!==chat||chat.historyRequest||chat.historyTask)return;
 chat.historyRequest=true;chat.error='';codingChatRender();
 try{
  const t=await api('/api/tasks',{kind:'coding',provider:'codex',operation:'read',project_id:chat.project,session_id:chat.session,scope:chat.scope,cursor:older?chat.cursor:'',timeout:60});
  if(codingChat!==chat)return;
  chat.historyTask={id:t.id,older,absorb};await refresh();
 }catch(error){if(codingChat===chat)chat.error='Could not load history: '+error.message;}
 finally{if(codingChat===chat){chat.historyRequest=false;codingChatSync();}}
}
function codingChatSync(){
 const chat=codingChat;if(!chat||!$('#modal').open)return;
 if(chat.historyTask){
  const request=chat.historyTask,t=state.tasks.find(t=>t.id===request.id);
  if(t&&!codingChatPending(t)){
   chat.historyTask=null;
   if(t.status==='succeeded'){
    const page=t.coding_result?.messages||[{id:'legacy-history-'+t.id,role:'notice',text:t.output||'No saved messages.'}];
    chat.messages=codingChatMerge(chat.messages,page,request.older);chat.cwd=t.coding_result?.cwd||chat.cwd;
    if(request.older||!chat.ready)chat.cursor=t.coding_result?.next_cursor||'';
    if(request.absorb)chat.absorbed.add(request.absorb);
    chat.ready=true;chat.error='';
   }else chat.error='History could not load. '+(t.output||t.status);
  }
 }
 const run=state.tasks.find(t=>t.id===chat.runId);
 if(run?.status==='succeeded'&&!chat.absorbed.has(run.id)&&!chat.historyTask&&!chat.historyRequest&&!chat.error)void codingChatLoad(chat,false,run.id);
 codingChatRender();
}
function codingChatRender(){
 const chat=codingChat;if(!chat||!$('#modal').open)return;
 const run=state.tasks.find(t=>t.id===chat.runId),pending=codingChatPending(run),pc=device(state.projects.find(p=>p.id===chat.project)?.device_id);
 const turns=chat.turns.filter(id=>!chat.absorbed.has(id)).map(id=>state.tasks.find(t=>t.id===id)).filter(Boolean);
 const signature=JSON.stringify([chat.messages,chat.cursor,chat.historyTask,chat.historyRequest,chat.ready,turns]);
 const history=$('#codex-chat-history');
 if(signature!==chat.signature){
  const scroll=history.scrollTop,stick=history.scrollHeight-scroll-history.clientHeight<90,wasEmpty=!chat.signature;
  let html=chat.cursor?'<div class="chat-history-tools"><button type="button" class="secondary" data-action="coding-chat-older" '+(chat.historyTask||chat.historyRequest?'disabled':'')+'>Load earlier messages</button></div>':'';
  html+=chat.messages.map(codingChatBubble).join('');
  for(const t of turns){
   html+=codingChatBubble({role:'user',text:t.payload.prompt});
   const output=(t.output||'').replace(/^Codex session: [^\n]+\s*/,'');
   html+=codingChatBubble({role:'assistant',text:output||({pending:'Waiting to send…',queued:'Waiting for your computer…',running:'Thinking…',succeeded:'Reply completed.'}[t.status]||'This message '+t.status+'.')});
  }
  if(!chat.ready&&!chat.messages.length)html+='<p class="chat-empty">'+(chat.error?'History is unavailable.': 'Loading your conversation…')+'</p>';
  if(chat.ready&&!chat.messages.length&&!turns.length)html+='<p class="chat-empty">Start with a message below.</p>';
  history.innerHTML=html;chat.signature=signature;
  history.scrollTop=wasEmpty||stick?history.scrollHeight:scroll;
 }
 $('#codex-chat-folder').textContent=chat.cwd||'Original project';
 const offline=!connected||!pc?.online;
 const feedback=$('#codex-chat-feedback');feedback.textContent=chat.error||(offline?'Your computer is offline. Your draft will stay here.':pending?'Codex is working in this conversation.':'');
 if(chat.error)feedback.innerHTML=escape(chat.error)+' <button type="button" class="secondary" data-action="coding-chat-reload">Reload history</button>';
 const permission=run?codingApproval(run):'';
 const controls=run?.status==='pending'?'<div class="chat-run-actions"><span>Your message has not started.</span>'+action('coding-chat-approve','Send message',run.id,'primary')+action('coding-chat-discard','Discard',run.id)+'</div>':pending?'<div class="chat-run-actions">'+action('coding-chat-stop',run.cancel_requested?'Stopping…':'Stop response',run.id)+'</div>':'';
 const permissionHtml=permission+controls;if($('#codex-chat-permissions').innerHTML!==permissionHtml)$('#codex-chat-permissions').innerHTML=permissionHtml;
 $('#codex-chat-send').disabled=chat.sending||Boolean(pending)||!chat.ready||offline;
}
async function codingChatSend(){
 const chat=codingChat,field=$('#codex-chat-message');
 if(!chat||chat.sending||!chat.ready||!connected||codingChatPending(state.tasks.find(t=>t.id===chat.runId)))return;
 const project=state.projects.find(p=>p.id===chat.project),pc=device(project?.device_id);if(!pc?.online)return;
 const prompt=field.value.trim();if(!prompt)return;
 chat.sending=true;chat.error='';codingChatRender();
 try{
  const t=await api('/api/tasks',{kind:'coding',provider:'codex',operation:'run',continuation:'resume',project_id:chat.project,session_id:chat.session,session_cwd:chat.cwd,fork_local_chat:chat.scope==='all'&&codingPath(chat.cwd)!==codingPath(project.path),prompt,timeout:600});
  chat.runId=t.id;chat.turns.push(t.id);state.tasks=[t,...state.tasks.filter(row=>row.id!==t.id)];
  if(codingChat===chat&&field.value.trim()===prompt)field.value='';
  // Send is the owner's explicit decision for this new message only. Tool approvals remain separate.
  await api('/api/tasks/'+t.id+'/approve',{});await refresh();
 }catch(error){if(codingChat===chat)chat.error='Message could not be sent: '+error.message;}
 finally{chat.sending=false;if(codingChat===chat)codingChatRender();}
}
async function codingChatAction(name,id){
 const chat=codingChat;if(!chat)return;
 if(name==='coding-chat-older')return codingChatLoad(chat,true);
 if(name==='coding-chat-reload')return codingChatLoad(chat,false,chat.runId);
 if(id!==chat.runId)return;
 const operation={'coding-chat-approve':'approve','coding-chat-discard':'reject','coding-chat-stop':'cancel'}[name];
 if(operation){await api('/api/tasks/'+id+'/'+operation,{});chat.error='';await refresh();}
}
document.addEventListener('submit',event=>{if(event.target.id==='codex-chat-form'){event.preventDefault();void codingChatSend();}});
document.addEventListener('keydown',event=>{if(event.target.id==='codex-chat-message'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();void codingChatSend();}});
