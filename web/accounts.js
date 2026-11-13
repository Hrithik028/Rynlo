'use strict';
// Shared by the browser preview and future app WebViews. Never persist passwords.
let rynloAccount=null,accountScreen='signup',accountWorking=false;
window.rynloAccountMode=false;
window.rynloAccountEpoch=0;
async function accountApi(path,body){
 const response=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json','X-Relay-Request':'1'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Please try again.');return data;
}
function accountPanel(){
 let panel=$('#account-entry');if(!panel){panel=document.createElement('section');panel.id='account-entry';panel.className='signin-options account-entry';document.querySelector('.login-panel').prepend(panel);}return panel;
}
function renderAccountEntry(){
 if(!window.rynloAccountMode)return;
 $('#signin-options').hidden=true;
 const panel=accountPanel();
 // Background refresh must not replace fields while someone is typing.
 const step=rynloAccount?(rynloAccount.active_workspace?'opening':'workspace'):accountScreen;
 if(panel.dataset.step===step)return;panel.dataset.step=step;
 if(step==='opening'){panel.innerHTML='<p role="status">Opening your workspace…</p>';return;}
 const preview='<p class="account-preview">Local preview · Use a test account. Email verification and password recovery are not available yet.</p>';
 if(rynloAccount){
  panel.innerHTML='<span class="mini-label">A SPACE FOR YOUR WORK</span><h2>Make it yours.</h2><p>Name your workspace. Your projects, bots, and connected computers will live here.</p><form id="account-workspace-form"><label for="workspace-name">Workspace name</label><input id="workspace-name" name="name" autocomplete="off" maxlength="60" placeholder="e.g. My studio" required><p class="field-help">Private to your account. You can create more spaces later.</p><p class="error" id="account-error" role="alert"></p><button class="primary wide" type="submit">Create workspace →</button></form><button class="text-button" data-action="account-signout">Sign out</button>'+preview;return;
 }
 const signup=accountScreen==='signup';
 panel.innerHTML='<span class="mini-label">RYNLO · YOUR WORKSPACE, ANYWHERE</span><h2>'+ (signup?'Your work.<br>One simple login.':'Welcome back.')+'</h2><p>'+(signup?'Create an account, name your workspace, and make room for your next idea.':'Sign in to open your workspaces on this device.')+'</p><div class="account-tabs" role="group" aria-label="Account options"><button type="button" data-action="account-signup" aria-pressed="'+signup+'">Create account</button><button type="button" data-action="account-login" aria-pressed="'+!signup+'">Sign in</button></div><form id="account-auth-form"><label for="account-email">Email</label><input id="account-email" name="email" type="email" autocomplete="username" maxlength="254" placeholder="you@example.com" required><label for="account-password">Password</label><input id="account-password" name="password" type="password" autocomplete="'+(signup?'new-password':'current-password')+'" minlength="15" maxlength="128" required><p class="field-help">'+(signup?'Use at least 15 characters. A few memorable words work well.':'Use the password you created for Rynlo.')+'</p><p class="error" id="account-error" role="alert"></p><button class="primary wide" type="submit">'+(signup?'Create account →':'Sign in →')+'</button></form><p class="account-reassurance">One account for your laptop and phone.</p>'+preview;
}
function updateAccountWorkspace(){
 if(!rynloAccount)return;
 const current=rynloAccount.workspaces.find(w=>w.id===rynloAccount.active_workspace);
 let manage=$('#account-menu-button');if(!manage){manage=document.createElement('button');manage.id='account-menu-button';manage.className='secondary';manage.dataset.action='account-menu';document.querySelector('.header-right').prepend(manage);}manage.textContent=(current?.name||'Workspaces')+' ▾';
 const tag=document.querySelector('.workspace-tag');tag.classList.add('account-workspace');
 tag.innerHTML='<label for="account-workspace-select">Your workspace</label><select id="account-workspace-select">'+rynloAccount.workspaces.map(w=>'<option value="'+escape(w.id)+'" '+(w.id===current?.id?'selected':'')+'>'+escape(w.name)+'</option>').join('')+'</select><button class="text-button" data-action="account-new-workspace">＋ New workspace</button>';
 const profile=document.querySelector('.profile');profile.title=rynloAccount.account.email;
 profile.querySelector('span:nth-child(2)').innerHTML=escape(current?.name||'My account')+'<small>Sign out</small>';
}
async function loadAccount(){
 rynloAccount=await accountApi('/api/account/me');window.rynloWorkspaceReady=Boolean(rynloAccount.active_workspace);window.rynloActiveWorkspace=rynloAccount.active_workspace;updateAccountWorkspace();
}
window.syncRynloAccount=async data=>{if(data.account_mode&&(rynloAccount?.active_workspace!==data.account_workspace.id||rynloAccount?.account.email!==data.account_email))await loadAccount();};
window.renderRynloAccountEntry=renderAccountEntry;
window.resetRynloAccount=()=>{
 rynloAccount=null;window.rynloWorkspaceReady=false;window.rynloActiveWorkspace=null;window.rynloAccountEpoch++;
 state={devices:[],projects:[],tasks:[],events:[],providers:[]};selectedWorkspace='';cursorAgents=[];cursorLoaded=false;
 accountScreen='login';accountPanel().dataset.step='';renderAccountEntry();
};
window.rynloAccountReady=(async()=>{
 try{
  const info=await accountApi('/api/connect/info');if(!info.accounts)return;
  window.rynloAccountMode=true;document.body.classList.add('account-mode');
  document.querySelector('.login-copy p').textContent='Your projects, tools, and computers. Together in a workspace that goes with you.';
  document.querySelector('.login-copy .eyebrow').textContent='YOUR NEXT CHAPTER';
  document.querySelector('.login-art small').textContent='One account. All your workspaces.';
  try{await loadAccount();}catch{rynloAccount=null;window.rynloWorkspaceReady=false;}
  renderAccountEntry();
 }catch{}finally{$('#signin-loading')?.remove();if(!window.rynloAccountMode)$('#signin-options').hidden=false;}
})();
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action]');if(!button||!window.rynloAccountMode)return;
 const action=button.dataset.action;
 if(action==='account-signup'||action==='account-login'){accountScreen=action==='account-signup'?'signup':'login';renderAccountEntry();}
 if(action==='account-menu')openModal('Your workspaces','<p>'+escape(rynloAccount.account.email)+'</p><div class="account-workspace-list">'+rynloAccount.workspaces.map(w=>'<button class="secondary wide" data-action="account-choose" data-id="'+escape(w.id)+'">'+escape(w.name)+(w.id===rynloAccount.active_workspace?' · Current':'')+'</button>').join('')+'</div><button class="primary wide" data-action="account-new-workspace">＋ New workspace</button><button class="text-button" data-action="account-signout">Sign out</button>');
 if(action==='account-choose'){button.disabled=true;try{await switchAccountWorkspace(button.dataset.id);}catch(error){toast(error.message);}finally{button.disabled=false;}}
 if(action==='account-new-workspace')openModal('A new space for your work','<form id="account-add-workspace-form"><label for="new-workspace-name">Workspace name</label><input id="new-workspace-name" name="name" maxlength="60" placeholder="e.g. Side projects" required><p class="field-help">This workspace stays private to your account.</p><p class="error" id="account-modal-error" role="alert"></p><button class="primary" type="submit">Create workspace →</button></form>');
 if(action==='account-signout'){await accountApi('/api/logout',{});window.resetRynloAccount();closeModal();showLogin();}
});
document.addEventListener('submit',async event=>{
 const form=event.target;if(!['account-auth-form','account-workspace-form','account-add-workspace-form'].includes(form.id))return;
 event.preventDefault();if(accountWorking)return;accountWorking=true;
 const button=form.querySelector('[type="submit"]'),error=form.querySelector('[role="alert"]');button.disabled=true;error.textContent='';
 try{
  const body=Object.fromEntries(new FormData(form));
  if(form.id==='account-auth-form'){
   await accountApi('/api/account/'+accountScreen,body);form.reset();await loadAccount();
   if(!window.rynloWorkspaceReady){renderAccountEntry();return;}
  }else{
   await accountApi('/api/account/workspaces',body);window.rynloAccountEpoch++;await loadAccount();closeModal();selectedWorkspace='';cursorAgents=[];cursorLoaded=false;
  }
  location.hash='overview';await refresh();
 }catch(e){error.textContent=e.message;}finally{button.disabled=false;accountWorking=false;}
});
async function switchAccountWorkspace(id){
 await accountApi('/api/account/switch',{id});window.rynloAccountEpoch++;await loadAccount();
 selectedWorkspace='';cursorAgents=[];cursorLoaded=false;closeModal();location.hash='overview';await refresh();
}
document.addEventListener('change',async event=>{
 if(event.target.id!=='account-workspace-select')return;
 const select=event.target;select.disabled=true;
 try{await switchAccountWorkspace(select.value);}catch(error){toast(error.message);await loadAccount();}finally{select.disabled=false;}
});
