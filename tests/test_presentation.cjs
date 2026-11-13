const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const elements=new Map();
function element(id){if(!elements.has(id))elements.set(id,{dataset:{},innerHTML:'',textContent:'',scrollTop:0,classList:{add(){},remove(){},toggle(){}},setAttribute(){},addEventListener(){},querySelector(){return null;}});return elements.get(id);}
const ctx=vm.createContext({assert,console,document:{querySelector:element,getElementById:element,querySelectorAll:()=>[],addEventListener(){},documentElement:{dataset:{}}},addEventListener(){},location:{hash:'#projects'},localStorage:{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}},matchMedia:()=>({matches:false,addEventListener(){}})});
for(const name of ['app.js','workspaces.js','coding.js'])vm.runInContext(fs.readFileSync('web/'+name,'utf8'),ctx,{filename:name});
vm.runInContext(`
state.devices=[{id:'pc',name:'<unsafe>',online:true,shell_enabled:true,coding_tools:{codex:true,claude:true}},{id:'away',name:'Laptop',online:false,coding_tools:{codex:true}}];
state.projects=[{id:'one',name:'Alpha <script>',device_id:'pc',branch:'main',path:'D:/Alpha',changed:0},{id:'two',name:'Beta',device_id:'away',branch:'main'}];
state.tasks=[{id:'t',project_id:'one',device_id:'pc',kind:'coding',status:'pending',payload:{provider:'codex',prompt:'<img src=x onerror=alert(1)>'},output:'',created:1}];
assert.equal(needsDecision(state.tasks[0]),true);
assert.equal(needsDecision({status:'running',coding_approval:{},cancel_requested:true}),false);
assert.equal(needsDecision({status:'running',coding_approval:{},coding_answer:{}}),false);
assert.equal(needsDecision({status:'running',coding_approval:{}}),true);
assert.ok(codePreview('+ <script>bad()</script>').includes('&lt;script&gt;'));
assert.ok(!codePreview('+ <script>bad()</script>').includes('<script>'));
assert.ok(codePreview('+ added').includes('diff-add'));
assert.ok(!codePreview('+++ filename').includes('diff-add'));
assert.ok(codePreview('- removed').includes('diff-remove'));
assert.ok(projectCard(state.projects[0]).includes('Alpha &lt;script&gt;'));
assert.ok(!projectCard(state.projects[1]).includes('project-workspace'));
assert.ok(projectCard(state.projects[1]).includes('No Git metadata'));
projectScope='online';assert.ok(!projectsPage().includes('project-title-button" data-action="project" data-id="two'));
projectScope='review';assert.ok(projectsPage().includes('Alpha &lt;script&gt;'));assert.ok(!projectsPage().includes('>Beta<'));
projectScope='all';query='missing';assert.ok(projectsPage().includes('No projects in this view.'));
query='';renderTaskBody('t');assert.ok($('#modal-body').innerHTML.includes('Approve &amp;')===false);assert.ok($('#modal-body').innerHTML.includes('data-action="approve"'));assert.ok(!$('#modal-body').innerHTML.includes('<img'));
$('#modal-body').innerHTML='preserve user scroll';renderTaskBody('t');assert.equal($('#modal-body').innerHTML,'preserve user scroll');
state.tasks[0].status='succeeded';renderTaskBody('t');assert.ok(!$('#modal-body').innerHTML.includes('data-action="approve"'));assert.ok($('#modal-body').innerHTML.includes('Request completed.'));
state.tasks[0].status='running';state.tasks[0].cancel_requested=true;renderTaskBody('t');assert.ok(!$('#modal-body').innerHTML.includes('data-action="cancel"'));assert.ok($('#modal-body').innerHTML.includes('Cancellation requested.'));
appearanceOverride='dark';applyAppearance();assert.equal(document.documentElement.dataset.theme,'dark');
`,ctx);
console.log('UI regressions passed: escaping, diff formatting, offline actions, filters, task updates, cancellation and blocked theme storage.');

ctx.installRelay=async()=>{};
vm.runInContext(fs.readFileSync('web/simple.js','utf8'),ctx,{filename:'simple.js'});
vm.runInContext(fs.readFileSync('web/cursor.js','utf8'),ctx,{filename:'cursor.js'});
vm.runInContext(`
state.workspace_links=[{id:'l1',name:'<unsafe bot>',provider:'cursor',kind:'bot',url:'https://cursor.com/agents/test',project_id:'one'},{id:'l2',name:'Other project bot',provider:'claude',kind:'bot',url:'https://claude.ai/project/test',project_id:'two'}];
selectedWorkspace='one';assert.ok(savedCards().includes('&lt;unsafe bot&gt;'));assert.ok(!savedCards().includes('Other project bot'));
assert.ok(simpleHome().includes('Cursor'));assert.ok(simpleHome().includes('Codex'));assert.ok(simpleHome().includes('Claude'));assert.ok(!simpleHome().includes('Gemini'));
assert.ok(cursorPage().includes('https://cursor.com/automations'));assert.ok(cursorPage().includes('Connect Cursor'));assert.ok(cursorPage().includes('rel="noopener noreferrer"'));
selectedWorkspace='';assert.ok(savedCards().includes('Other project bot'));
`,ctx);
console.log('Simple workspace checks passed: provider routes, saved-link escaping and project filters.');
