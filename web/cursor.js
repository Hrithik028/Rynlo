// Cursor stays a separate workspace. Provider responses are rendered as text.
let cursorSection='chats',cursorDraft=null,cursorGeneration=0,cursorListGeneration=0,cursorListBusy=false;
function cursorChatId(value){
 try{const url=new URL(value);if(url.protocol!=='https:'||url.hostname!=='cursor.com'||url.port||url.username||url.password||url.hash)return '';
  const match=url.pathname.match(/^\/agents\/([A-Za-z0-9_-]{1,150})\/?$/);
  if(match&&!url.search)return match[1];
  if(/^\/agents\/?$/.test(url.pathname)&&[...url.searchParams.keys()].length===1&&/^[A-Za-z0-9_-]{1,150}$/.test(url.searchParams.get('id')||''))return url.searchParams.get('id');
 }catch{}return '';
}
function cursorOpenLink(){cursorGeneration++;cursorDraft=null;openModal('Open a Cursor cloud chat','<form id="cursor-open-chat-form"><label>Cursor chat link<input name="url" type="url" placeholder="https://cursor.com/agents/…" required></label><p class="field-help">Paste an existing cloud agent page link from your connected Cursor account. Local editor chats cannot be opened here.</p><p id="cursor-link-error" role="alert"></p><button class="primary" type="submit">Read chat</button></form>','CURSOR');}
function cursorPage(){
 const connected=state.cursor_connected===true;
 if(!connected){cursorAgents=[];cursorNext='';cursorLoaded=false;}
 const links=(state.workspace_links||[]).filter(v=>v.provider==='cursor'&&v.kind==='automation'&&(!selectedWorkspace||!v.project_id||v.project_id===selectedWorkspace));
 const controls=connected?action('simple-cursor-connect','Connection settings'):'<div class="cursor-connect-card"><div><strong>Bring your Cursor chats here.</strong><p>Connect once to read cloud conversations and send follow-ups from your paired devices.</p></div>'+action('simple-cursor-connect','Connect Cursor','','primary')+'</div>';
 const chats='<div class="section-heading"><h3>Cloud chats</h3>'+(connected?action('simple-cursor-open-link','Open chat by link')+action('simple-cursor-sync',cursorListBusy?'Loading…':cursorLoaded?'Refresh chats':'Load my chats','','primary'):'')+'</div><p class="field-help">Cloud agents in your Cursor account. Chats stored only in the laptop editor are not included.</p><div id="cursor-agent-list">'+cursorRows()+'</div>';
 const automations='<div class="section-heading"><h3>Your automations</h3>'+action('simple-cursor-add-automation','＋ Add existing automation')+'</div><p class="field-help">Paste an individual automation link from Cursor to keep it here. Read its status, triggers and instructions; run or edit it on Cursor.</p>'+workspacePicker()+'<div class="saved-grid">'+links.map(v=>'<article class="saved-card"><span class="eyebrow">CURSOR AUTOMATION</span><h3>'+escape(v.name)+'</h3><div class="saved-actions">'+(connected?action('simple-cursor-automation','View details',v.id):'')+externalLink(v.url,'Open on Cursor')+action('simple-remove','Remove link',v.id)+'</div></article>').join('')+'</div>'+(!links.length?'<div class="simple-empty"><strong>No automations added yet.</strong><p>Use “Open Cursor automations” below, copy an automation’s page link, then add it here.</p></div>':'');
 return '<div class="cursor-entry"><span class="tool-symbol">'+uiIcon('arrow')+'</span><div><h2>Your Cursor workspace</h2><p>Cloud conversations and automations, in their own place.</p></div></div>'+controls+'<div class="cursor-switch" role="group" aria-label="Cursor sections"><button data-action="simple-cursor-chats" aria-pressed="'+(cursorSection==='chats')+'">Chats</button><button data-action="simple-cursor-automations" aria-pressed="'+(cursorSection==='automations')+'">Automations</button></div>'+(cursorSection==='chats'?chats:automations)+'<div class="simple-bottom">'+externalLink('https://cursor.com/agents','Open Cursor agents')+externalLink('https://cursor.com/automations','Open Cursor automations')+'</div><details><summary>Saved Cursor links</summary>'+savedCards('cursor')+'</details>';
}
function cursorRows(){return cursorAgents.map(a=>'<article class="task-row"><div class="task-main"><strong>'+escape(a.name)+'</strong><p>'+escape(a.status)+'</p></div><div class="saved-actions">'+action('simple-cursor-chat','Read chat',a.id)+externalLink(a.url,'Open on Cursor')+'</div></article>').join('')+(cursorLoaded&&!cursorAgents.length?'<div class="simple-empty"><strong>No cloud chats found.</strong><p>Check that you connected the same Cursor account that owns your cloud agents.</p></div>':'')+(cursorNext?action('simple-cursor-more','Load more'):'');}
function cursorConnection(){
 cursorGeneration++;cursorDraft=null;
 openModal('Connect Cursor','<p>Use a Cursor user API key from your Cursor dashboard. Your website login stays with Cursor.</p>'+externalLink('https://cursor.com/dashboard/api','Open Cursor API key settings')+'<form id="cursor-connect-form"><label>Cursor API key<input name="key" type="password" autocomplete="off" spellcheck="false" minlength="16" maxlength="4096" placeholder="Paste your Cursor API key" required></label><p class="field-help">The key is verified with Cursor, then stored encrypted on this hub. Everyone paired with this Rynlo workspace can use this connection. It is never saved in browser storage or returned to your phone.</p><p id="cursor-connect-error" role="alert"></p><button class="primary" type="submit">Connect Cursor</button></form>'+(state.cursor_connected?'<hr><p>Cursor is connected. Disconnecting removes Rynlo’s access; it does not stop your Cursor agents or schedules.</p>'+action('simple-cursor-disconnect','Disconnect Cursor'):'') ,'CURSOR CONNECTION');
}
async function cursorRead(identity){
 const generation=++cursorGeneration;cursorDraft=null;
 openModal('Cursor chat','<p role="status">Loading conversation…</p>','CURSOR');
 try {
  const chat=await api('/api/cursor/conversation',{id:identity});
  if(generation!==cursorGeneration||!$('#modal').open)return;
  const name=cursorAgents.find(v=>v.id===identity)?.name||'Cursor chat';
  $('#modal-title').textContent=name;
  $('#modal-body').innerHTML='<div class="cursor-chat">'+(chat.truncated?'<p class="notice">Showing the latest available text. Open Cursor for the complete conversation and attachments.</p>':'')+(chat.messages.length?chat.messages.map(m=>'<article class="cursor-message"><strong>'+escape(m.role)+'</strong><pre>'+escape(m.text)+'</pre></article>').join(''):'<p>No text messages returned. Open Cursor to view this chat.</p>')+'</div>'+externalLink(chat.url,'Open full chat on Cursor')+'<form id="cursor-followup-form" data-id="'+escape(identity)+'"><label>Continue this chat<textarea name="prompt" rows="4" maxlength="12000" placeholder="What should Cursor do next?" required></textarea></label><p class="field-help">This continues the cloud agent in its existing workspace. It can change files and use your Cursor allowance.</p><button class="primary" type="submit">Review instruction</button></form>';
 }catch(e){if(generation===cursorGeneration&&$('#modal').open)$('#modal-body').innerHTML='<p role="alert">'+escape(e.message)+'</p>';}
}
async function handleCursorAction(button){
 const name=button.dataset.action,id=button.dataset.id;
 if(name==='simple-cursor-chats'||name==='simple-cursor-automations'){cursorSection=name.endsWith('automations')?'automations':'chats';render();return;}
 if(name==='simple-cursor-connect')return cursorConnection();
 if(name==='simple-cursor-open-link')return cursorOpenLink();
 if(name==='simple-cursor-add-automation')return addWorkspaceLink('cursor','automation');
 if(name==='simple-cursor-chat')return cursorRead(id);
 if(name==='simple-cursor-disconnect'){await api('/api/cursor/disconnect',{});cursorGeneration++;cursorListGeneration++;cursorListBusy=false;cursorDraft=null;cursorAgents=[];cursorNext='';cursorLoaded=false;closeModal();await refresh();return;}
 if(name==='simple-cursor-sync'||name==='simple-cursor-more'){
  if(cursorListBusy)return;cursorListBusy=true;const generation=++cursorListGeneration;button.disabled=true;
  try {const result=await api('/api/cursor/agents',{cursor:name.endsWith('more')?cursorNext:''});if(generation!==cursorListGeneration||!state.cursor_connected)return;cursorAgents=name.endsWith('more')?[...new Map([...cursorAgents,...result.items].map(v=>[v.id,v])).values()]:result.items;cursorNext=result.nextCursor;cursorLoaded=true;}
  finally{if(generation===cursorListGeneration){cursorListBusy=false;if(page()==='cursor')render();}button.disabled=false;}return;
 }
 if(name==='simple-cursor-send'){
  if(!cursorDraft)return;const draft=cursorDraft,generation=cursorGeneration;cursorDraft=null;button.disabled=true;
  try {await api('/api/cursor/followup',{...draft,confirmed:true});if(button.isConnected===false||generation!==cursorGeneration||!$('#modal').open)return toast('Cursor instruction sent.');$('#modal-body').innerHTML='<p role="status">Instruction sent. Cursor is continuing this chat.</p>'+action('simple-cursor-chat','Reload conversation',draft.id);}
  catch(e){if(button.isConnected===false||generation!==cursorGeneration||!$('#modal').open)return toast(e.message);$('#modal-body').innerHTML='<p role="alert">'+escape(e.message)+'</p><p>Check the chat on Cursor before sending again.</p><pre class="code-box">'+escape(draft.prompt)+'</pre>'+externalLink('https://cursor.com/agents/'+encodeURIComponent(draft.id),'Check Cursor');}return;
 }
 if(name==='simple-cursor-automation'){
  const generation=++cursorGeneration;openModal('Cursor automation','<p role="status">Loading automation…</p>','AUTOMATIONS');
  try {const a=await api('/api/cursor/automation',{id});if(generation!==cursorGeneration||!$('#modal').open)return;
   $('#modal-title').textContent=a.name;$('#modal-body').innerHTML='<p class="eyebrow">'+(a.enabled?'ENABLED ON CURSOR':'DISABLED ON CURSOR')+'</p><p>'+escape(a.description)+'</p><h3>Triggers</h3>'+a.triggers.map(t=>'<p>'+escape(t.type)+(t.schedule?' · <code>'+escape(t.schedule)+'</code>':'')+'</p>').join('')+'<h3>Instructions</h3>'+a.prompts.map(p=>'<pre class="code-box">'+escape(p)+'</pre>').join('')+'<p>Runs, schedule changes and editing are available on Cursor.</p>'+externalLink(a.url,'Open automation on Cursor','primary');
  }catch(e){if(generation===cursorGeneration&&$('#modal').open)$('#modal-body').innerHTML='<p role="alert">'+escape(e.message)+'</p>';}return;
 }
}
document.addEventListener('submit',async e=>{
 if(e.target.id==='cursor-open-chat-form'){
  e.preventDefault();const id=cursorChatId(e.target.elements.url.value.trim());if(!id){$('#cursor-link-error').textContent='Use an individual https://cursor.com/agents/… page link without credentials or extra parameters.';return;}await cursorRead(id);
 }
 if(e.target.id==='cursor-connect-form'){
  e.preventDefault();const generation=cursorGeneration,input=e.target.elements.key,button=e.target.querySelector('button[type="submit"]'),key=input.value;input.value='';button.disabled=true;
  try{await api('/api/cursor/connect',{key});cursorListGeneration++;cursorListBusy=false;cursorAgents=[];cursorNext='';cursorLoaded=false;if(generation===cursorGeneration&&button.isConnected!==false)closeModal();await refresh();toast('Cursor connected. You can load your cloud chats.');}
  catch(error){const target=$('#cursor-connect-error');if(target&&generation===cursorGeneration&&button.isConnected!==false)target.textContent=error.message;button.disabled=false;}
 }
 if(e.target.id==='cursor-followup-form'){
  e.preventDefault();const prompt=e.target.elements.prompt.value.trim();if(!prompt)return;
  cursorDraft={id:e.target.dataset.id,prompt};openModal('Review Cursor instruction','<p>This will continue the selected cloud chat and may change its repository. Cursor usage applies.</p><pre class="code-box">'+escape(prompt)+'</pre>'+action('simple-cursor-send','Send to Cursor','','primary'),'CURSOR');
 }
});

document.addEventListener('DOMContentLoaded',()=>$('#modal').addEventListener('close',()=>{cursorGeneration++;cursorDraft=null;}));
