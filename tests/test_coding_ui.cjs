const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{dataset:{},innerHTML:'',textContent:'',classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){}});return elements.get(id);};
const ctx=vm.createContext({console,assert,document:{querySelector:el,getElementById:el,querySelectorAll:()=>[],addEventListener(){}},addEventListener(){},location:{hash:'#codex'}});
for(const name of ['app.js','workspaces.js','coding.js'])vm.runInContext(fs.readFileSync('web/'+name,'utf8'),ctx);
vm.runInContext(`
state.devices=[{id:'pc',name:'Test PC',online:true,coding_tools:{codex:true}}];
state.projects=[{id:'project',name:'Project',device_id:'pc'}];state.tasks=[];
assert.ok(codingPage('codex').includes('No sessions loaded'));
const scan={id:'scan',kind:'coding',project_id:'project',device_id:'pc',title:'List sessions',created:1,finished:1,status:'succeeded',payload:{provider:'codex',operation:'list'},coding_result:{sessions:[]}};
state.tasks=[scan];assert.ok(codingPage('codex').includes('No saved sessions yet'));
scan.status='running';assert.ok(codingPage('codex').includes('Loading saved sessions from your computer'));
scan.status='failed';scan.output='<script>failed</script>';assert.ok(codingPage('codex').includes('&lt;script&gt;failed'));assert.ok(!codingPage('codex').includes('<script>'));
state.tasks=[];
state.projects[0].path='D:/Project';state.devices[0].coding_tools.codex_all_chats=true;
state.devices[0].coding_tools.codex_resume=true;
const rows=[{id:'a',cwd:'D:/Project',title:'<unsafe chat>'},{id:'b',cwd:'D:/Other/Project',title:'Other project chat'},{id:'c',cwd:'d:/project',title:'Second chat'}];
const tree=codingSessionTree('codex','project',rows,'all');
assert.equal((tree.match(/class="coding-project-node"/g)||[]).length,2);
assert.ok(tree.includes('&lt;unsafe chat&gt;'));assert.ok(!tree.includes('<unsafe chat>'));
assert.equal((tree.match(/data-action="coding-continue"/g)||[]).length,2);
assert.ok(tree.includes('data-action="coding-continue-any"'));assert.ok(tree.includes('data-scope="all"'));
const assigned=codingSessionTree('codex','project',[
 {...rows[0],project:{id:'one',name:'My <Project>',path:'D:/Shared'}},
 {...rows[1],project:{id:'two',name:'Other project',path:'D:/Shared'}},
 {id:'unknown1',cwd:'D:/Scratch',project:null},
 {id:'unknown2',cwd:'D:/OtherScratch',project:null}
],'all');
assert.equal((assigned.match(/<details /g)||[]).length,3);
assert.equal(assigned.split('<strong>Unassigned chats</strong>').length-1,1);
assert.ok(assigned.includes('My &lt;Project&gt;'));assert.ok(assigned.includes('2 chats'));
assert.equal((assigned.match(/data-action="coding-continue-any"/g)||[]).length,3);
state.devices.push({id:'otherPC',name:'Other computer',online:true,coding_tools:{codex:true}});
state.projects.push({id:'otherProject',name:'Other PC project',device_id:'otherPC'});
let chatOpenArgs=[];codingChatOpen=(...args)=>{chatOpenArgs=args;};
codingNew('codex','project','unknown1',true,'D:/Original/Chat');
assert.deepEqual(Array.from(chatOpenArgs),['project','unknown1','D:/Original/Chat',true]);
state.projects.pop();state.devices.pop();
codingNew('codex','project','existing',false,'D:/Project');
assert.deepEqual(Array.from(chatOpenArgs),['project','existing','D:/Project',false]);
codexChatScope='all';
const first={...scan,id:'first',status:'succeeded',created:10,payload:{provider:'codex',operation:'list',scope:'all',cursor:'',archived:false},coding_result:{sessions:[rows[0]],next_cursor:'next'}};
const more={...first,id:'more',created:11,payload:{...first.payload,cursor:'next'},coding_result:{sessions:[rows[0],rows[1]],next_cursor:''}};
state.tasks=[more,first];assert.equal(codingListState('codex','project').sessions.length,2);assert.equal(codingListState('codex','project').next,'');
codexChatArchived=true;assert.equal(codingListState('codex','project').sessions.length,0);
codexChatScope='project';codexChatArchived=false;state.tasks=[];
`,ctx);
(async()=>{
 let finish,calls=0,opened=0;ctx.api=()=>{calls++;return new Promise(r=>finish=r);};ctx.refresh=async()=>{};ctx.viewTask=()=>opened++;ctx.toast=()=>{};
 const first=vm.runInContext("codingRead('codex','project')",ctx);
 await vm.runInContext("codingRead('codex','project')",ctx);assert.equal(calls,1);
 finish({id:'scan'});await first;assert.equal(opened,0,'Refresh stays on the sessions page');
 const read=vm.runInContext("codingRead('codex','project','session','read')",ctx);finish({id:'read'});await read;assert.equal(opened,1);
 ctx.api=async()=>{throw Error('offline');};await assert.rejects(vm.runInContext("codingRead('codex','project')",ctx));
 ctx.api=async()=>({id:'retry'});await vm.runInContext("codingRead('codex','project')",ctx);
 vm.runInContext("state.tasks=[{id:'history',kind:'coding',project_id:'project',status:'succeeded',payload:{provider:'codex',operation:'read',scope:'all',session_id:'chat'},coding_result:{next_cursor:'older-page'}}];assert.ok(codingHistoryNavigation(state.tasks[0]).includes('Load older history'));",ctx);
 let requested;ctx.api=async(path,body)=>{requested=body;return {id:'older'};};
 await vm.runInContext("handleCodingAction({dataset:{action:'coding-older',id:'history'}})",ctx);
 assert.equal(requested.scope,'all');assert.equal(requested.cursor,'older-page');assert.equal(requested.session_id,'chat');assert.equal(requested.operation,'read');
 vm.runInContext("state.tasks[0].coding_result.session_id='chat';state.tasks[0].coding_result.cwd='D:/Outside';assert.ok(codingHistoryNavigation(state.tasks[0]).includes('Continue chat'));",ctx);
 let continuation;ctx.codingNew=(...args)=>{continuation=args;};
 await vm.runInContext("handleCodingAction({dataset:{action:'coding-reply',id:'history'}})",ctx);
 assert.deepEqual(continuation,['codex','project','chat',true,'D:/Outside']);
 console.log('Codex UI passed: loading, empty and failed states, escaped errors, duplicate prevention and retry after failure.');
})().catch(e=>{console.error(e);process.exitCode=1;});
