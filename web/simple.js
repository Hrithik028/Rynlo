'use strict';
Object.assign(labels,{cursor:'Cursor',bots:'Bots & automations'});
Object.assign(descriptions,{overview:['Pick up where you left off.','Choose your workspace, then open the tool you need.'],ai:['Your workspaces','One place for your projects, chats, bots, and automations.'],cursor:['Cursor','Your cloud agents and existing automations.'],bots:['Bots & automations','Keep your existing assistants together, across providers.']});
aiPages.push('cursor','bots');
let selectedWorkspace='', cursorAgents=[], cursorNext='', cursorLoaded=false;
const providerNames={cursor:'Cursor',chatgpt:'ChatGPT',claude:'Claude',github:'GitHub',other:'Other provider'};
function externalLink(url,label,cls='secondary'){return '<a class="'+cls+'" href="'+escape(url)+'" target="_blank" rel="noopener noreferrer">'+escape(label)+' ↗</a>';}
function workspacePicker(){
 if(selectedWorkspace&&!state.projects.some(p=>p.id===selectedWorkspace))selectedWorkspace='';
 return '<div class="simple-workspace"><label for="simple-workspace">Workspace</label><select id="simple-workspace"><option value="">All workspaces</option>'+state.projects.map(p=>'<option value="'+escape(p.id)+'" '+(p.id===selectedWorkspace?'selected':'')+'>'+escape(p.name)+' · '+escape(device(p.device_id)?.name||'Computer')+'</option>').join('')+'</select><span class="field-help">Choose a project, or keep everything together.</span></div>';
}
function savedCards(provider=''){
 const links=(state.workspace_links||[]).filter(v=>(!provider||v.provider===provider)&&(!selectedWorkspace||!v.project_id||v.project_id===selectedWorkspace));
 return links.length?'<div class="saved-grid">'+links.map(v=>'<article class="saved-card"><span class="eyebrow">'+escape(providerNames[v.provider]||v.provider)+' · '+escape(v.kind)+'</span><h3>'+escape(v.name)+'</h3><small>'+escape(v.project_id?state.projects.find(p=>p.id===v.project_id)?.name||'Saved workspace':'All workspaces')+'</small><div class="saved-actions">'+externalLink(v.url,'Open')+'<button class="text-button" data-action="simple-remove" data-id="'+escape(v.id)+'" aria-label="Remove '+escape(v.name)+' from Rynlo">Remove</button></div></article>').join('')+'</div>':'<div class="simple-empty"><strong>No saved links yet.</strong><p>Add the link to a bot, chat, or automation you already use. It will be here on your phone too.</p>'+action('simple-add','＋ Add a link',provider)+'</div>';
}
function simpleHome(){
 const pending=state.tasks.filter(needsDecision).length;
 const p=state.projects.find(v=>v.id===selectedWorkspace), d=p&&device(p.device_id);
 const tool=(id,name,detail)=>'<button class="tool-tile" data-action="simple-tool" data-id="'+id+'"><span class="tool-symbol">'+uiIcon(id==='claude'?'spark':id==='cursor'?'arrow':'code')+'</span><h2>'+name+'</h2><p>'+detail+'</p><span class="tool-open">Open workspace →</span></button>';
 return '<div class="simple-start"><div><span class="eyebrow">YOUR PERSONAL WORKSPACE</span><h2>Your workspace. Anywhere.</h2><p>Connect once. Come back to the work that matters.</p></div>'+action('connect-phone','Connect a phone '+uiIcon('phone'),'','primary')+'</div>'+workspacePicker()+'<div class="tool-grid">'+tool('codex','Codex',p?(d?.online&&d.coding_tools?.codex?'Continue chats in '+escape(p.name):'Reconnect your computer to continue.'):'Your existing coding sessions.')+tool('claude','Claude',p?(d?.online&&d.coding_tools?.claude?'Continue chats in '+escape(p.name):'Reconnect your computer to continue.'):'Your Claude Code sessions.')+tool('cursor','Cursor','Cloud agents and automations.')+'</div>'+(pending?'<a class="simple-review" href="#decisions">'+pending+' request'+(pending===1?'':'s')+' waiting for your approval →</a>':'')+'<div class="section-heading"><h3>Your bots & automations</h3>'+action('simple-add','＋ Add a link')+'</div>'+savedCards()+'<div class="simple-bottom"><a href="#desktop">'+uiIcon('monitor')+' Open PC access →</a><a href="#workspace">Computers, activity & settings →</a></div>';
}
function botsPage(){return workspacePicker()+'<div class="section-heading"><h3>Your saved assistants</h3>'+action('simple-add','＋ Add a link')+'</div>'+savedCards()+'<p class="field-help">Links open in the provider’s website. Use your existing account there. Saving a link does not import chats or run an automation.</p>';}
function cursorPage(){
 return '<div class="cursor-entry"><span class="tool-symbol">'+uiIcon('arrow')+'</span><div><h2>Your existing Cursor work</h2><p>Open your cloud agents or manage automations with your Cursor account.</p></div></div><div class="cursor-doors"><article class="panel"><h3>Cloud agents</h3><p>Continue a conversation, check a run, or review a result.</p>'+externalLink('https://cursor.com/agents','Open Cursor agents','primary')+'</article><article class="panel"><h3>Automations</h3><p>Your scheduled workflows and provider-managed bots.</p>'+externalLink('https://cursor.com/automations','Open Cursor automations','primary')+'</article></div>'+workspacePicker()+'<div class="section-heading"><h3>Saved Cursor links</h3>'+action('simple-add','＋ Add an agent or automation','cursor')+'</div>'+savedCards('cursor')+'<details class="cursor-sync"><summary>Show cloud agents inside Rynlo</summary><p>Optional: configure CURSOR_API_KEY as a secret on your hub to list your agents here. Your key stays on the hub. Automations open on Cursor.</p>'+(state.cursor_connected?action('simple-cursor-sync',cursorLoaded?'Refresh agents':'Load agents','','primary'):'<p class="field-help">Not connected for sync. The buttons above work with your existing Cursor website sign-in.</p>')+'<div id="cursor-agent-list">'+cursorRows()+'</div></details>';
}
function cursorRows(){return cursorAgents.map(a=>'<div class="task-row"><div class="task-main"><strong>'+escape(a.name)+'</strong><p>'+escape(a.status)+'</p></div>'+externalLink(a.url,'Open')+'</div>').join('')+(cursorLoaded&&!cursorAgents.length?'<p>No cloud agents found in this account.</p>':'')+(cursorNext?action('simple-cursor-more','Load more'):'');}
function addWorkspaceLink(provider=''){
 if(!state.phone_pairing)return toast('Saved links are available on your hosted Rynlo hub.');
 openModal('Add something you already use','<form id="workspace-link-form"><label>Name<input name="name" maxlength="100" placeholder="My code reviewer" required></label><label>Provider<select name="provider">'+Object.entries(providerNames).map(([id,name])=>'<option value="'+id+'" '+(id===provider?'selected':'')+'>'+name+'</option>').join('')+'</select></label><label>Type<select name="kind"><option value="bot">Bot / agent</option><option value="automation">Automation</option><option value="chat">Chat / project</option></select></label><label>Page link<input name="url" type="url" placeholder="https://cursor.com/agents/…" required></label><p class="field-help">Copy the page address from your provider. Use a page link without query parameters, access tokens, or webhook secrets.</p><label>Workspace<select name="project_id"><option value="">All workspaces</option>'+state.projects.map(p=>'<option value="'+escape(p.id)+'" '+(p.id===selectedWorkspace?'selected':'')+'>'+escape(p.name)+'</option>').join('')+'</select></label><p id="link-error" role="alert"></p><button class="primary" type="submit">Save to Rynlo</button></form>','BOTS & AUTOMATIONS');
}
async function handleSimpleAction(button){
 const id=button.dataset.id, name=button.dataset.action;
 if(name==='simple-add')return addWorkspaceLink(id);
 if(name==='simple-tool'){
  if(['codex','claude'].includes(id)&&selectedWorkspace){if(!codingProjects(id).some(p=>p.id===selectedWorkspace))return toast('This workspace is offline or the coding tool is not connected. Open PC access to check your computer.');codingSelection[id]=selectedWorkspace;}
  location.hash=id;return;
 }
 if(name==='simple-remove'){
  const link=state.workspace_links.find(v=>v.id===id);if(!link)return;
  openModal('Remove saved link?','<p>Remove '+escape(link.name)+' from Rynlo? The original bot or automation stays in your provider.</p>'+action('simple-remove-confirm','Remove link',id,'danger'));return;
 }
 if(name==='simple-remove-confirm'){await api('/api/workspace-links/remove',{id});closeModal();await refresh();}
 if(name==='simple-cursor-sync'||name==='simple-cursor-more'){
  button.disabled=true;
  try {const result=await api('/api/cursor/agents',{cursor:name==='simple-cursor-more'?cursorNext:''});cursorAgents=name==='simple-cursor-more'?[...cursorAgents,...result.items]:result.items;cursorNext=result.nextCursor;cursorLoaded=true;$('#cursor-agent-list').innerHTML=cursorRows();}
  finally {button.disabled=false;}
 }
 if(name==='simple-phone-approve'||name==='simple-phone-reject'){
  await api('/api/phone/decide',{id,code:button.dataset.code,decision:name==='simple-phone-approve'?'approve':'reject'});await pollPhoneRequests();toast(name==='simple-phone-approve'?'Phone approved. It can now open Rynlo.':'Connection declined.');
 }
 if(name==='simple-phone-new')return installRelay();
 if(name==='simple-phone-browser')return startPhoneJoin();
}

let phoneJoin=null, phoneJoinTimer=null, phoneRequestsBusy=false;
function capturePhoneJoin(){
 const match=location.hash.match(/^#connect=([a-f0-9]{24})\.([A-Za-z0-9_-]{43})(?:&app=1)?$/);
 if(!match)return;
 const native=location.hash.endsWith('&app=1');
 phoneJoin={id:match[1],ticket:match[2],client:Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')};
 history.replaceState(null,'',location.pathname+location.search+'#overview');
 $('#login-form').hidden=true;
 const panel=document.createElement('div');panel.id='phone-join';panel.className='phone-join';
 const appLink='relay://connect?hub='+encodeURIComponent(location.origin)+'&id='+phoneJoin.id+'&ticket='+phoneJoin.ticket;
 panel.innerHTML='<span class="eyebrow">CONNECT TO RYNLO</span><h2>Your workspace is one step away.</h2><p>Request access, then approve the matching code on your computer.</p>'+(!native?'<a class="primary wide" href="'+escape(appLink)+'">Open in Rynlo Android app</a><p class="field-help">Install the latest Android app first.</p>':'')+action('simple-phone-browser',native?'Connect this phone':'Continue in this browser','','secondary')+'<p id="phone-join-status" role="status" aria-live="polite"></p>';
 document.querySelector('.login-panel').append(panel);
}
async function startPhoneJoin(){
 if(!phoneJoin)return;
 clearTimeout(phoneJoinTimer);
 const el=$('#phone-join-status');
 const button=document.querySelector('[data-action="simple-phone-browser"]');if(button)button.disabled=true;
 try {
  const res=await fetch('/api/phone/join',{method:'POST',headers:{'Content-Type':'application/json','X-Relay-Request':'1'},credentials:'same-origin',body:JSON.stringify(phoneJoin)}),data=await res.json();
  if(!res.ok)throw Error(data.error||'Could not connect. Scan a new code.');
  if(data.status==='connected'){phoneJoin=null;$('#phone-join').remove();$('#login-form').hidden=false;location.hash='overview';await refresh();return;}
  el.innerHTML='<span class="pair-match">'+escape(data.code)+'</span>Check this code on your computer and tap Approve phone. This connection has the same access as your owner account.';
  phoneJoinTimer=setTimeout(startPhoneJoin,2000);
 } catch(e){el.textContent=e.message;if(button)button.disabled=false;}
}
async function pollPhoneRequests(){
 if(!connected||!state.phone_pairing||phoneRequestsBusy||document.hidden)return;
 phoneRequestsBusy=true;
 try {
  const {requests}=await api('/api/phone/pending');
  const html=requests.map(r=>'<div class="phone-request"><div><strong>Approve this phone?</strong><p>Match <b>'+escape(r.code)+'</b> with the code on your phone. This grants owner access.</p></div><div><button class="primary" data-action="simple-phone-approve" data-id="'+escape(r.id)+'" data-code="'+escape(r.code)+'">Approve phone</button> '+action('simple-phone-reject','Decline',r.id)+'</div></div>').join('');
  for(const id of ['phone-requests','phone-modal-requests']){const el=document.getElementById(id);if(el&&el.innerHTML!==html)el.innerHTML=html;}
 }catch{}finally{phoneRequestsBusy=false;}
}
const oldInstallRelay=installRelay;
installRelay=async function(){
 if(!state.phone_pairing)return oldInstallRelay();
 const urls=phoneConnectionUrls();if(!urls)return oldInstallRelay();
 const invite=await api('/api/phone/invite',{}),link=urls.hub+'#connect='+invite.id+'.'+invite.ticket;
 openModal('Scan. Approve. You’re connected.','<p>Use your phone camera to scan this code. Then approve the matching number here.</p><div id="phone-modal-requests" aria-live="polite"></div><div class="scan-connect"><div class="phone-qr">'+phoneQrSvg(link,'phone-join-qr','Scan to request a connection to Rynlo')+'</div><div><span class="eyebrow">CONNECT YOUR PHONE</span><h3>No owner token to copy.</h3><ol><li>Scan with your phone camera.</li><li>Open in the Rynlo app or continue in your browser.</li><li>Approve the matching code on this computer.</li></ol><p>Expires in 5 minutes. One phone per code. Sessions last 12 hours.</p>'+action('simple-phone-new','Generate a new code')+'</div></div><details class="phone-web-install"><summary>Need the Android app first?</summary><div class="phone-qr download-qr">'+phoneQrSvg(urls.app,'phone-download','Download Rynlo Android')+'</div>'+externalLink(urls.app,'Download Android app')+'<p>Install the app, then scan the connection code above. Or use Rynlo in your phone browser.</p></details>','CONNECT A DEVICE');
 $('#modal').classList.add('phone-connect-modal');await pollPhoneRequests();
};
document.addEventListener('change',e=>{if(e.target.id==='simple-workspace'){selectedWorkspace=e.target.value;render();}});
document.addEventListener('submit',async e=>{
 if(e.target.id!=='workspace-link-form')return;e.preventDefault();const button=e.target.querySelector('button[type="submit"]');button.disabled=true;
 try{await api('/api/workspace-links',Object.fromEntries(new FormData(e.target)));closeModal();await refresh();toast('Saved. This link is available on your other devices.');}
 catch(error){$('#link-error').textContent=error.message;button.disabled=false;}
});
document.addEventListener('DOMContentLoaded',()=>{
 capturePhoneJoin();
 const banner=document.createElement('div');banner.id='phone-requests';banner.setAttribute('aria-live','polite');$('#view').before(banner);
 setInterval(pollPhoneRequests,2500);
});
