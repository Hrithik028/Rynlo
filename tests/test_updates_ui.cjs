const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync('web/updates.js','utf8');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 let release='build-one',failure=false,request,interval,reloads=0;
 const handlers={},windowHandlers={},labels=[{}],status={textContent:''},apply={disabled:false};
 const notice={hidden:false,querySelector:s=>s==='[data-update-message]'?status:apply};
 const draft={value:''},fields=[],messages=[];
 const context={console,AbortController,setTimeout,clearTimeout,
  setInterval:f=>{interval=f;},location:{reload:()=>reloads++},toast:text=>messages.push(text),
  state:{tasks:[]},remoteActive:false,remoteStarting:false,busy:false,codingChat:null,
  document:{visibilityState:'visible',
   querySelector:s=>s==='meta[name="rynlo-release"]'?{content:'build-one'}:s==='#codex-chat-message'?draft:null,
   querySelectorAll:s=>s==='[data-update-notice]'?[notice]:s==='[data-build-label]'?labels:fields,
   addEventListener:(name,fn)=>handlers[name]=fn},
  window:{addEventListener:(name,fn)=>windowHandlers[name]=fn},
  fetch:async(url,options)=>{request={url,options};if(failure)throw Error('offline');return {ok:true,json:async()=>({id:release})};}
 };
 vm.createContext(context);vm.runInContext(script,context);
 const click=async selector=>{handlers.click({preventDefault(){},target:{closest:s=>s===selector?{}:null}});await flush();};
 return {context,notice,status,draft,fields,messages,labels,click,flush,
  setRelease:v=>release=v,offline:v=>failure=v,poll:async()=>{interval();await flush();},
  get reloads(){return reloads;},get request(){return request;}};
}
(async()=>{
 const x=fixture();await flush();
 assert.equal(x.notice.hidden,true);assert.equal(x.request.options.cache,'no-store');
 assert.equal(x.labels[0].textContent,'Web build build-one');
 x.setRelease('build-two');await x.poll();assert.equal(x.notice.hidden,false);assert.equal(x.reloads,0);
 x.draft.value='Keep this draft';await x.click('[data-update-apply]');
 assert.equal(x.reloads,0);assert.equal(x.draft.value,'Keep this draft');assert.match(x.status.textContent,/draft/);
 x.draft.value='';x.context.remoteActive=true;await x.click('[data-update-apply]');
 assert.equal(x.reloads,0);assert.match(x.status.textContent,/PC access/);
 x.context.remoteActive=false;x.context.state.tasks=[{kind:'coding',status:'running'}];await x.click('[data-update-apply]');
 assert.equal(x.reloads,0);assert.match(x.status.textContent,/running/);
 x.context.state.tasks=[];x.fields.push({tagName:'INPUT',type:'password',value:'private-fixture',defaultValue:''});
 await x.click('[data-update-apply]');assert.equal(x.reloads,0);assert.ok(!x.status.textContent.includes('private-fixture'));
 x.fields[0].getClientRects=()=>[];await x.click('[data-update-apply]');assert.equal(x.reloads,1,'Hidden sign-in fields must not block updates');
 x.fields.length=0;x.offline(true);await x.click('[data-update-apply]');assert.equal(x.reloads,1);
 x.offline(false);x.setRelease('<invalid>');await x.poll();assert.equal(x.notice.hidden,false);
 x.setRelease('build-one');await x.poll();assert.equal(x.notice.hidden,true,'Rollback to loaded build clears notice');
 x.setRelease('build-two');await x.poll();await x.click('[data-update-apply]');assert.equal(x.reloads,2);
 const race=fixture();await flush();race.setRelease('build-two');await race.poll();
 let releaseFetch;race.context.fetch=()=>new Promise(r=>releaseFetch=r);
 const update=race.click('[data-update-apply]');race.draft.value='Typed while checking';
 releaseFetch({ok:true,json:async()=>({id:'build-two'})});await update;
 assert.equal(race.reloads,0,'A draft typed during the release check must block reload');
 console.log('Update UI passed: detection, opt-in reload, drafts, active sessions/tasks, form secrets, network failure, rollback and in-flight editing.');
})().catch(error=>{console.error(error);process.exitCode=1;});
