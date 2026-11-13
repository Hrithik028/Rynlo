const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=new Map();
function el(id){if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',disabled:false,open:true,dataset:{},scrollTop:0,scrollHeight:900,clientHeight:500,classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){},showModal(){this.open=true;},close(){this.open=false;},querySelector(){return null;}});return elements.get(id);}
const ctx=vm.createContext({console,assert,document:{querySelector:el,getElementById:el,querySelectorAll:()=>[],addEventListener(){}},addEventListener(){},location:{hash:'#codex'}});
for(const name of ['app.js','workspaces.js','coding.js','coding-chat.js'])vm.runInContext(fs.readFileSync('web/'+name,'utf8'),ctx,{filename:name});
const run=code=>vm.runInContext(code,ctx),flush=()=>new Promise(setImmediate);
run(`
state.devices=[{id:'pc',name:'PC',online:true,coding_tools:{codex:true,codex_all_chats:true,codex_resume:true}}];
state.projects=[{id:'project',name:'Anchor',path:'D:/Anchor',device_id:'pc'}];state.tasks=[];connected=true;
assert.ok(codingChatBubble({role:'user',text:'<img src=x onerror=bad()> Codex: not an assistant'}).includes('&lt;img'));
assert.ok(!codingChatBubble({role:'user',text:'<img>'}).includes('<img>'));
assert.ok(codingChatBubble({role:'assistant',text:'Long',truncated:true}).includes('shortened'));
assert.deepEqual(Array.from(codingChatMerge([{id:'b'},{id:'c'}],[{id:'a'},{id:'b'}],true),m=>m.id),['a','b','c']);
`);
(async()=>{
 const calls=[];ctx.refresh=async()=>{};ctx.api=async(path,body)=>{calls.push({path,body});return {id:'history'};};
 run("codingChatOpen('project','original-chat','D:/Original',true)");await flush();
 const html=el('#modal-body').innerHTML;
 assert.ok(html.includes('role="log"'));assert.ok(html.includes('Message Codex'));
 assert.ok(!html.includes('Model ID'));assert.ok(!html.includes('Time limit'));assert.ok(!html.includes('new-task-form'));assert.ok(!html.includes('<select'));
 assert.equal(calls[0].body.operation,'read');assert.equal(calls[0].body.scope,'all');assert.equal(calls[0].body.session_id,'original-chat');
 run("state.tasks=[{id:'history',status:'succeeded',coding_result:{cwd:'D:/Original',messages:[{id:'u',role:'user',text:'Question'},{id:'a',role:'assistant',text:'Answer'}],next_cursor:'older'}}];codingChatSync();");
 assert.ok(el('#codex-chat-history').innerHTML.includes('Question'));assert.equal(el('#codex-chat-send').disabled,false);
 let finish;ctx.api=async(path,body)=>{calls.push({path,body});if(path==='/api/tasks')return new Promise(r=>finish=r);return {ok:true};};
 el('#codex-chat-message').value='My message';const sending=run('codingChatSend()');await run('codingChatSend()');
 assert.equal(calls.filter(c=>c.body?.operation==='run').length,1);
 el('#codex-chat-message').value='Next draft';
 const request=calls.at(-1).body;
 assert.equal(request.continuation,'resume');assert.equal(request.session_cwd,'D:/Original');assert.equal(request.session_id,'original-chat');assert.equal(request.fork_local_chat,true);
 finish({id:'reply',status:'pending',payload:request});await sending;
 assert.equal(calls.at(-1).path,'/api/tasks/reply/approve');assert.equal(el('#codex-chat-message').value,'Next draft');
 run("state.tasks[0].status='running';state.tasks[0].output='Codex session: original-chat\\n\\nA streaming reply <safe>';state.tasks[0].coding_approval={id:'tool',method:'item/commandExecution/requestApproval',details:{command:'echo test'}};codingChatSync();");
 assert.ok(el('#codex-chat-history').innerHTML.includes('A streaming reply &lt;safe&gt;'));
 assert.ok(el('#codex-chat-permissions').innerHTML.includes('Approve once'));assert.ok(el('#codex-chat-permissions').innerHTML.includes('Stop response'));
 assert.equal(el('#codex-chat-send').disabled,true);assert.equal(el('#codex-chat-message').value,'Next draft');
 run("state.devices[0].online=false;codingChatRender();");assert.ok(el('#codex-chat-feedback').textContent.includes('offline'));
 run("state.devices[0].online=true;state.tasks[0].status='failed';state.tasks[0].coding_approval=null;codingChatRender();");
 ctx.api=async()=>{throw Error('connection lost');};el('#codex-chat-message').value='Keep this draft';await run('codingChatSend()');
 assert.equal(el('#codex-chat-message').value,'Keep this draft');assert.ok(el('#codex-chat-feedback').innerHTML.includes('connection lost'));
 ctx.api=async(path,body)=>{if(path==='/api/tasks')return {id:'pending-send',status:'pending',payload:body};throw Error('approval unavailable');};
 await run('codingChatSend()');assert.ok(el('#codex-chat-permissions').innerHTML.includes('Send message'));
 let duplicate=0;ctx.api=async()=>{duplicate++;return {};};await run('codingChatSend()');assert.equal(duplicate,0,'A pending message must not be recreated');
 // Closing a chat while its history loads must not replace the next dialog.
 run('codingChatReset()');let loadDone;ctx.api=()=>new Promise(r=>loadDone=r);
 run("codingChatOpen('project','another','D:/Original',true)");run('codingChatReset()');el('#modal-body').innerHTML='Another dialog';loadDone({id:'late'});await flush();
 assert.equal(el('#modal-body').innerHTML,'Another dialog');
 console.log('Chat UI passed: transcript, original identity/folder, direct send, duplicate prevention, draft preservation, offline/error recovery, streaming, tool approval and dialog races.');
})().catch(error=>{console.error(error);process.exitCode=1;});
