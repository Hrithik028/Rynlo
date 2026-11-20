'use strict';
// Updates are opt-in. Never persist drafts, credentials or workspace content.
(() => {
 const baseline=document.querySelector('meta[name="rynlo-release"]')?.content || 'development';
 let latest=baseline,checking=false,message='',lastOk=false;
 function render(){
  for(const node of document.querySelectorAll('[data-update-notice]')){
   node.hidden=latest===baseline;
   node.querySelector('[data-update-message]').textContent=message||'A newer version of Rynlo is ready.';
   node.querySelector('[data-update-apply]').disabled=checking;
  }
  document.querySelectorAll('[data-build-label]').forEach(node=>node.textContent='Web build '+baseline.slice(0,16));
 }
 function report(text){message=text;render();if(typeof toast==='function')toast(text);}
 async function check(manual=false){
  if(checking)return false;
  checking=true;lastOk=false;render();
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetch('/release.json',{cache:'no-store',credentials:'same-origin',signal:controller.signal});
   if(!response.ok)throw new Error('unavailable');
   const data=await response.json();
   if(!data||typeof data.id!=='string'||!/^[A-Za-z0-9._-]{1,80}$/.test(data.id))throw new Error('invalid release');
   latest=data.id;lastOk=true;message='';
   if(manual)report(latest===baseline?'You are using the latest web version.':'Update available. Reload when you are ready.');
   return true;
  }catch{
   if(manual)report('Could not check for updates. Reconnect and try again.');
   return false;
  }finally{clearTimeout(timeout);checking=false;render();}
 }
 function reloadBlocker(){
  if(typeof remoteActive!=='undefined'&&remoteActive || typeof remoteStarting!=='undefined'&&remoteStarting)
   return 'End your PC access session before updating.';
  if(typeof busy!=='undefined'&&busy || typeof codingChat!=='undefined'&&codingChat?.sending)
   return 'Wait for the current request to finish before updating.';
  if(typeof state!=='undefined'&&state.tasks?.some(t=>['queued','running'].includes(t.status)&&['coding','shell'].includes(t.kind)))
   return 'Wait for the running request to finish, or stop it, before updating.';
  const draft=document.querySelector('#codex-chat-message');
  if(draft?.value.trim()&&(!draft.getClientRects||draft.getClientRects().length))return 'Your draft is still here. Send it, or copy it and clear the box, before updating.';
  // Guard other forms too, including credentials. Values stay solely in memory.
  for(const field of document.querySelectorAll('form input, form textarea, form select, dialog[open] input, dialog[open] textarea, dialog[open] select')){
   if(field.disabled||field.readOnly||field.type==='hidden'||field.getClientRects&&!field.getClientRects().length)continue;
   if(field.tagName==='TEXTAREA'&&field.value.trim() ||
      ['password','file'].includes(field.type)&&field.value ||
      ['checkbox','radio'].includes(field.type)&&field.checked!==field.defaultChecked ||
      field.tagName==='INPUT'&&!['checkbox','radio','submit','button'].includes(field.type)&&field.value!==field.defaultValue ||
      field.tagName==='SELECT'&&Array.from(field.options).some(option=>option.selected!==option.defaultSelected))
    return 'Finish or close the form you are editing before updating. Your changes have not been discarded.';
  }
  return '';
 }
 window.rynloNativeUpdateBlocker=reloadBlocker;
 async function apply(){
  const reason=reloadBlocker();if(reason){report(reason);return;}
  if(!await check(true)||!lastOk||latest===baseline)return;
  const afterCheck=reloadBlocker();if(afterCheck){report(afterCheck);return;}
  location.reload();
 }
 document.addEventListener('click',event=>{
  if(event.target.closest('[data-update-apply]')){event.preventDefault();void apply();}
  if(event.target.closest('[data-update-check]')){event.preventDefault();void check(true);}
 });
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void check();});
 window.addEventListener('online',()=>void check());
 setInterval(()=>{if(document.visibilityState==='visible')void check();},60000);
 render();void check();
})();
