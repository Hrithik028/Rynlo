import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Hub } from '../src/hub.js';
import { RelayHub } from '../src/index.js';
const secret='Relay_Test_0123456789_abcdefghijklmnopqrstuvwxyz_ABCDEFG';
function fixture(){
 const db=new DatabaseSync(':memory:');const storage={sql:{exec:(sql,...args)=>db.prepare(sql).all(...args)},transactionSync:fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
 const pending=[];const ctx={storage,waitUntil:p=>pending.push(p)};return {db,storage,ctx,pending,env:{RELAY_OWNER_TOKEN:secret}};
}
function setup(){const f=fixture();f.hub=new Hub(f.storage,f.env,f.ctx);return f;}
function paired(hub){const pair=hub.pair(hub.pair_code());const device=hub.agent('Bearer '+pair.token);hub.heartbeat(device,{roots:['D:\\Project'],projects:[{name:'Demo',path:'D:\\Project\\Demo'}],coding_tools:{codex:true,claude:true},shell_enabled:true});return {pair,device,project:Object.values(hub.state.projects)[0]};}
function req(path,body,cookie='',extra={}){const headers={...extra};if(cookie)headers.Cookie=cookie;if(body!==undefined){headers['Content-Type']='application/json';headers['X-Relay-Request']='1';}return new Request('https://relay.test'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});}

test('device approval needs the requester secret and a signed-in owner, survives restart and is single-use',async()=>{
 const f=fixture();let app=new RelayHub(f.ctx,f.env);
 const client='ab'.repeat(32);
 const started=await app.fetch(req('/api/connect/start',{client,kind:'windows'}));assert.equal(started.status,200);const invitation=await started.json();assert.match(invitation.code,/^\d{6}$/);
 const body={id:invitation.id,client};
 assert.equal((await app.fetch(req('/api/connect/poll',{...body,client:'cd'.repeat(32)}))).status,401);
 const pending=await app.fetch(req('/api/connect/poll',body));assert.equal(pending.headers.get('set-cookie'),null);assert.equal((await pending.json()).status,'pending');
 const decision={id:body.id,code:invitation.code,decision:'approve'};
 assert.equal((await app.fetch(req('/api/connect/decide',decision))).status,401);
 assert.equal((await app.fetch(req('/api/connect/pending'))).status,401);
 const login=await app.fetch(req('/api/login',{token:secret}));const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await app.fetch(req('/api/connect/decide',{...decision,code:'wrong'},cookie))).status,400);
 app=new RelayHub(f.ctx,f.env);
 const list=await (await app.fetch(req('/api/connect/pending',undefined,cookie))).json();assert.equal(list.requests[0].code,invitation.code);assert.equal(list.requests[0].kind,'windows');assert.equal(list.requests[0].secret,undefined);
 assert.equal((await app.fetch(req('/api/connect/decide',decision,cookie))).status,200);
 const result=await app.fetch(req('/api/connect/poll',body));const granted=result.headers.get('set-cookie');assert.match(granted,/HttpOnly; SameSite=Strict/);assert.match(granted,/Secure/);assert.match(granted,/Max-Age=43200/);assert.deepEqual(await result.json(),{status:'connected'});
 assert.equal((await app.fetch(req('/api/state',undefined,granted.split(';')[0]))).status,200);
 const pcCode=await (await app.fetch(req('/api/pair-code',{},granted.split(';')[0]))).json();assert.equal((await app.fetch(req('/api/pair',pcCode))).status,200);
 assert.equal((await app.fetch(req('/api/connect/poll',body))).status,401);
 const persisted=JSON.stringify(f.db.prepare('SELECT * FROM relay_state').all());assert.ok(!persisted.includes(client));assert.ok(!persisted.includes(granted.split(';')[0].split('=')[1]));f.db.close();
});
test('expired, cancelled, rejected and owner-rotated requests cannot create a session',()=>{
 const f=setup(),c=f.hub.connections;f.hub.login(secret,'owner');const owner=Object.keys(f.hub.sessions)[0];let n=0;
 const make=()=>{const client=(++n).toString(16).padStart(64,'0');return {...c.start({client,kind:'phone'},'ip'+n),client};};
 let r=make();c.requests[r.id].expires=0;assert.throws(()=>c.poll(r),e=>e.code===401);
 r=make();c.cancel(r);assert.throws(()=>c.poll(r),e=>e.code===401);
 r=make();c.decide(owner,{id:r.id,decision:'reject'});assert.throws(()=>c.poll(r),e=>e.code===401);
 r=make();c.decide(owner,{id:r.id,code:r.code,decision:'approve'});delete f.hub.sessions[owner];assert.throws(()=>c.poll(r),e=>e.code===401);
 r=make();const next=new Hub(f.storage,{...f.env,RELAY_OWNER_TOKEN:secret+'rotated'},f.ctx);assert.throws(()=>next.connections.poll(r),e=>e.code===401);f.db.close();
});
test('request creation is idempotent, rate limited and validates device kinds and secrets',()=>{
 const f=setup(),c=f.hub.connections;const body={client:'12'.repeat(32),kind:'browser'};const r=c.start(body,'ip');assert.deepEqual(c.start(body,'ip'),r);
 assert.throws(()=>c.start({...body,kind:'admin'},'ip'),e=>e.code===400);assert.throws(()=>c.start({...body,client:'123456'},'ip'),e=>e.code===400);
 for(let n=0;n<3;n++)c.start({...body,client:String(n).repeat(64)},'ip');assert.throws(()=>c.start({...body,client:'ff'.repeat(32)},'ip'),e=>e.code===429);
 for(let n=4;n<20;n++)c.start({...body,client:n.toString(16).padStart(64,'0')},'ip'+n);assert.throws(()=>c.start({...body,client:'ef'.repeat(32)},'different'),e=>e.code===429);f.db.close();
});
test('connect endpoints reject cross-origin and missing request headers',async()=>{
 const f=fixture(),app=new RelayHub(f.ctx,f.env),body={client:'bc'.repeat(32),kind:'phone'};
 assert.equal((await app.fetch(req('/api/connect/start',body,'',{Origin:'https://evil.test'}))).status,403);
 const request=new Request('https://relay.test/api/connect/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal((await app.fetch(request)).status,403);
 assert.equal((await app.fetch(req('/api/connect/info'))).status,200);f.db.close();
});
