const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=new Map(),handlers={};
const el=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',open:true,dataset:{},addEventListener(){}});return elements.get(id);};
const escape=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const ctx=vm.createContext({console,assert,URL,escape,state:{cursor_connected:true,workspace_links:[]},selectedWorkspace:'',cursorAgents:[],cursorNext:'',cursorLoaded:false,
 document:{addEventListener:(name,fn)=>handlers[name]=fn},$:el,page:()=> 'cursor',render(){},refresh:async()=>{},toast(){},
 externalLink:(url,label)=>'<a href="'+escape(url)+'">'+escape(label)+'</a>',action:(name,label,id='')=>'<button data-action="'+name+'" data-id="'+escape(id)+'">'+escape(label)+'</button>',uiIcon:()=>'',workspacePicker:()=>'',savedCards:()=>'',
 openModal:(title,body)=>{el('#modal').open=true;el('#modal-title').textContent=title;el('#modal-body').innerHTML=body;},closeModal:()=>el('#modal').open=false,
});
vm.runInContext(fs.readFileSync('web/cursor.js','utf8'),ctx);
(async()=>{
 for(const link of ['https://cursor.com/agents/bc-test','https://cursor.com/agents?id=bc-test'])assert.equal(vm.runInContext(`cursorChatId(${JSON.stringify(link)})`,ctx),'bc-test');
 for(const link of ['https://cursor.com.evil.test/agents/bc-test','https://secret@cursor.com/agents/bc-test','https://cursor.com/agents/bc-test?token=secret','https://cursor.com/agents?id=bc-test&id=other','https://cursor.com/automations/bc-test'])assert.equal(vm.runInContext(`cursorChatId(${JSON.stringify(link)})`,ctx),'');
 ctx.api=async()=>({messages:[{role:'Cursor',text:'<img src=x onerror=alert(1)> hello'}],url:'https://cursor.com/agents/bc-fixture'});
 await vm.runInContext("cursorRead('bc-fixture')",ctx);
 assert.ok(el('#modal-body').innerHTML.includes('&lt;img'));assert.ok(!el('#modal-body').innerHTML.includes('<img'));assert.ok(el('#modal-body').innerHTML.includes('Review instruction'));
 let requests=[];ctx.api=async(path,body)=>{requests.push({path,body});return {ok:true};};
 handlers.submit({preventDefault(){},target:{id:'cursor-followup-form',dataset:{id:'bc-fixture'},elements:{prompt:{value:'Only this approved instruction'}}}});
 assert.equal(requests.length,0);assert.ok(el('#modal-body').innerHTML.includes('Send to Cursor'));
 await vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-send'},disabled:false})",ctx);
 assert.equal(requests.length,1);assert.deepEqual(JSON.parse(JSON.stringify(requests[0].body)),{id:'bc-fixture',prompt:'Only this approved instruction',confirmed:true});
 await vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-send'},disabled:false})",ctx);assert.equal(requests.length,1);
 const input={value:'fixture-secret-not-real'},button={disabled:false};
 await handlers.submit({preventDefault(){},target:{id:'cursor-connect-form',elements:{key:input},querySelector:()=>button}});
 assert.equal(input.value,'');assert.equal(requests.at(-1).path,'/api/cursor/connect');assert.ok(!el('#modal-body').innerHTML.includes('fixture-secret-not-real'));
 let resolve;ctx.api=()=>new Promise(r=>resolve=r);const pending=vm.runInContext("cursorRead('bc-fixture')",ctx);el('#modal').open=false;
 const before=el('#modal-body').innerHTML;resolve({messages:[],url:'https://cursor.com/agents/bc-fixture'});await pending;assert.equal(el('#modal-body').innerHTML,before);
 // A send finishing after another dialog opens must not overwrite that dialog.
 handlers.submit({preventDefault(){},target:{id:'cursor-followup-form',dataset:{id:'bc-fixture'},elements:{prompt:{value:'Reviewed fixture'}}}});
 const sending=vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-send'},disabled:false})",ctx);
 vm.runInContext('cursorConnection()',ctx);const connectionBody=el('#modal-body').innerHTML;resolve({ok:true});await sending;assert.equal(el('#modal-body').innerHTML,connectionBody);
 // Disconnect invalidates an in-flight list and prevents stale account data returning.
 let listResolve,listCalls=0;ctx.api=(path)=>path.endsWith('/agents')?(listCalls++,new Promise(r=>listResolve=r)):Promise.resolve({ok:true});
 const loading=vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-sync'},disabled:false})",ctx);
 await vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-sync'},disabled:false})",ctx);assert.equal(listCalls,1);
 await vm.runInContext("handleCursorAction({dataset:{action:'simple-cursor-disconnect'}})",ctx);
 listResolve({items:[{id:'stale'}],nextCursor:''});await loading;assert.equal(ctx.cursorAgents.length,0);
 console.log('Cursor UI passed: escaped chat content, review before send, duplicate-click prevention, key field clearing and closed-dialog race.');
})().catch(e=>{console.error(e);process.exitCode=1;});
