'use strict';
let deviceJoin=null,deviceJoinTimer=null,deviceJoinBusy=false;
const deviceJoinKey='rynlo.pending-connection';
function rememberDeviceJoin(){try{deviceJoin?sessionStorage.setItem(deviceJoinKey,JSON.stringify(deviceJoin)):sessionStorage.removeItem(deviceJoinKey);}catch{}}
function restoreDeviceJoin(){
 try{const v=JSON.parse(sessionStorage.getItem(deviceJoinKey));if(v&&/^[a-f0-9]{24}$/.test(v.id)&&/^[a-f0-9]{64}$/.test(v.client)&&/^\d{6}$/.test(v.code)&&Number.isFinite(v.expires)&&v.expires>Date.now()/1000&&v.expires<Date.now()/1000+310)return v;}catch{}
 return null;
}
async function connectionRequest(path,body){
 const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-Relay-Request':'1'},credentials:'same-origin',body:JSON.stringify(body)});
 const data=await response.json();if(!response.ok)throw Error(data.error||'Connection failed. Please try again.');return data;
}
function showDeviceJoin(){
 $('#signin-options').hidden=true;
 let panel=$('#device-join');if(!panel){panel=document.createElement('section');panel.id='device-join';panel.className='phone-join';document.querySelector('.login-panel').append(panel);}
 panel.innerHTML='<span class="eyebrow">ONE LAST STEP</span><h2>Approve this device.</h2><p>On a device already signed in to this hub, look for this number and choose <b>Approve device</b>.</p><span class="pair-match">'+escape(deviceJoin.code)+'</span><p id="device-join-status" role="status" aria-live="polite">Waiting for approval. This number expires in five minutes.</p><button class="secondary" data-action="device-connect-cancel">Cancel</button><p class="field-help">First device? Sign in to the hub in your laptop browser using Computer owner sign-in once, then approve this request there.</p>';
}
async function pollDeviceJoin(){
 if(!deviceJoin||deviceJoinBusy)return;deviceJoinBusy=true;const active=deviceJoin;
 try{
  const result=await connectionRequest('/api/connect/poll',{id:active.id,client:active.client});
  if(deviceJoin!==active)return;
  if(result.status==='connected'){deviceJoin=null;rememberDeviceJoin();$('#device-join')?.remove();$('#signin-options').hidden=false;location.hash='overview';await refresh();return;}
  deviceJoinTimer=setTimeout(pollDeviceJoin,2500);
 }catch(error){if(deviceJoin===active){$('#device-join-status').textContent=error.message;deviceJoin=null;rememberDeviceJoin();}}
 finally{deviceJoinBusy=false;if(deviceJoin&&deviceJoin!==active)deviceJoinTimer=setTimeout(pollDeviceJoin,0);}
}
async function beginDeviceJoin(button){
 if(deviceJoin){showDeviceJoin();return;}
 button.disabled=true;$('#device-connect-error').textContent='';
 try{
  const client=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
  const kind=/Android|iPhone|iPad/i.test(navigator.userAgent)?'phone':'browser';
  const result=await connectionRequest('/api/connect/start',{client,kind});
  deviceJoin={...result,client};rememberDeviceJoin();showDeviceJoin();await pollDeviceJoin();
 }catch(error){$('#device-connect-error').textContent=error.message;}finally{button.disabled=false;}
}
async function cancelDeviceJoin(){
 clearTimeout(deviceJoinTimer);const old=deviceJoin;deviceJoin=null;rememberDeviceJoin();$('#device-join')?.remove();$('#signin-options').hidden=false;
 if(old)try{await connectionRequest('/api/connect/cancel',{id:old.id,client:old.client});}catch{}
}
let deviceRequestsBusy=false;
async function pollDeviceRequests(){
 if(!connected||!state.phone_pairing||deviceRequestsBusy||document.hidden)return;deviceRequestsBusy=true;
 try{
  const {requests}=await api('/api/connect/pending');
  const html=requests.map(r=>'<section class="phone-request"><strong>Connect '+escape(r.kind==='windows'?'Windows app':r.kind==='phone'?'phone':'browser')+'?</strong><p>Only approve a request you started. Match <b>'+escape(r.code)+'</b> on that device.</p><p>This grants access to your workspace and connected computers.'+(r.kind==='windows'?' The Windows app can also register this PC using the permissions you selected.':'')+'</p><button class="primary" data-action="device-connect-approve" data-id="'+escape(r.id)+'" data-code="'+escape(r.code)+'">Approve device</button> <button class="secondary" data-action="device-connect-reject" data-id="'+escape(r.id)+'">Decline</button></section>').join('');
  const panel=$('#device-requests');if(panel&&panel.innerHTML!==html)panel.innerHTML=html;
 }catch{}finally{deviceRequestsBusy=false;}
}
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action]');if(!button)return;const name=button.dataset.action;
 if(name==='device-connect-start')return beginDeviceJoin(button);
 if(name==='device-connect-cancel')return cancelDeviceJoin();
 if(name==='device-connect-approve'||name==='device-connect-reject'){
  button.disabled=true;
  try{await api('/api/connect/decide',{id:button.dataset.id,code:button.dataset.code,decision:name.endsWith('approve')?'approve':'reject'});await pollDeviceRequests();toast(name.endsWith('approve')?'Device approved. It will connect automatically.':'Request declined.');}
  catch(error){toast(error.message);}finally{button.disabled=false;}
 }
});
document.addEventListener('DOMContentLoaded',async()=>{
 const requests=document.createElement('div');requests.id='device-requests';requests.setAttribute('aria-live','polite');$('#view').before(requests);
 setInterval(pollDeviceRequests,2500);
 try{const response=await fetch('/api/connect/info',{credentials:'same-origin'});const info=await response.json();if(!response.ok||!info.device_approval)return;
  $('#device-connect-options').hidden=false;
  if(!$('#phone-join')){
   deviceJoin=restoreDeviceJoin();
   if(deviceJoin){showDeviceJoin();pollDeviceJoin();}
   else if(location.hash==='#signin=phone'){
    history.replaceState(null,'',location.pathname+location.search+'#overview');
    await refresh();if(!connected)await beginDeviceJoin(document.querySelector('[data-action="device-connect-start"]'));
   }
  }
 }catch{}
});
