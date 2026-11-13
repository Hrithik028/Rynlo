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
test('scan requires owner approval, survives restart, and issues one HttpOnly session',async()=>{
 const f=fixture();let app=new RelayHub(f.ctx,f.env);
 const login=await app.fetch(req('/api/login',{token:secret}));const cookie=login.headers.get('set-cookie').split(';')[0];
 const invitation=await (await app.fetch(req('/api/phone/invite',{},cookie))).json();
 const body={id:invitation.id,ticket:invitation.ticket,client:'ab'.repeat(32)};
 let pending=await app.fetch(req('/api/phone/join',body));assert.equal(pending.headers.get('set-cookie'),null);const waiting=await pending.json();assert.equal(waiting.status,'pending');
 assert.equal((await app.fetch(req('/api/phone/join',{...body,client:'cd'.repeat(32)}))).status,409);
 assert.equal((await app.fetch(req('/api/phone/decide',{id:body.id,code:waiting.code,decision:'approve'}))).status,401);
 assert.equal((await app.fetch(req('/api/phone/decide',{id:body.id,code:'wrong',decision:'approve'},cookie))).status,400);
 app=new RelayHub(f.ctx,f.env);
 const requests=await (await app.fetch(req('/api/phone/pending',undefined,cookie))).json();assert.equal(requests.requests[0].code,waiting.code);
 assert.equal((await app.fetch(req('/api/phone/decide',{id:body.id,code:waiting.code,decision:'approve'},cookie))).status,200);
 const connected=await app.fetch(req('/api/phone/join',body));assert.match(connected.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);assert.match(connected.headers.get('set-cookie'),/Secure/);assert.deepEqual(await connected.json(),{status:'connected'});
 assert.equal((await app.fetch(req('/api/phone/join',body))).status,401);
 const persisted=JSON.stringify(f.db.prepare('SELECT * FROM relay_state').all());assert.ok(!persisted.includes(invitation.ticket));assert.ok(!persisted.includes(body.client));f.db.close();
});
test('expired, declined, logged-out, foreign-owner and rotated-owner invitations fail closed',()=>{
 const f=setup();const session=f.hub.login(secret,'1');const owner=Object.keys(f.hub.sessions)[0];
 const make=()=>{const inv=f.hub.workspace.invite(owner);return {...inv,client:'12'.repeat(32)};};
 let inv=make();f.hub.workspace.joins[inv.id].expires=0;assert.throws(()=>f.hub.workspace.join(inv),e=>e.code===401);
 inv=make();const wait=f.hub.workspace.join(inv);assert.throws(()=>f.hub.workspace.decide('foreign',{id:inv.id,code:wait.code,decision:'approve'}),e=>e.code===404);
 f.hub.workspace.decide(owner,{id:inv.id,decision:'reject'});assert.throws(()=>f.hub.workspace.join(inv),e=>e.code===401);
 inv=make();delete f.hub.sessions[owner];assert.throws(()=>f.hub.workspace.join(inv),e=>e.code===401);
 f.hub.login(secret,'1');const inv2=f.hub.workspace.invite(Object.keys(f.hub.sessions)[0]);const next=new Hub(f.storage,{...f.env,RELAY_OWNER_TOKEN:secret+'rotated'},f.ctx);assert.throws(()=>next.workspace.join({...inv2,client:inv.client}),e=>e.code===401);f.db.close();
});
test('saved links persist across sessions and reject unsafe or misleading URLs',async()=>{
 const f=fixture(),app=new RelayHub(f.ctx,f.env),body={name:'Code reviewer',provider:'cursor',kind:'bot',url:'https://cursor.com/agents/bc-example'};
 assert.equal((await app.fetch(req('/api/workspace-links',body))).status,401);
 const cookie=(await app.fetch(req('/api/login',{token:secret}))).headers.get('set-cookie').split(';')[0];
 const saved=await (await app.fetch(req('/api/workspace-links',body,cookie))).json();assert.ok(saved.id);
 const next=new Hub(f.storage,f.env,f.ctx);assert.equal(next.snapshot().workspace_links[0].name,body.name);
 for(const url of ['javascript:alert(1)','https://cursor.com.evil.com/agents/x','https://user:pass@cursor.com/agents/x','https://cursor.com/agents/x?token=secret','https://cursor.com/agents/x#secret','http://cursor.com/agents/x'])assert.throws(()=>next.workspace.saveLink({...body,url}));
 for(const url of ['https://127.0.0.1/a','https://localhost/a','https://host.internal/a'])assert.throws(()=>next.workspace.saveLink({...body,provider:'other',url}));
 assert.throws(()=>next.workspace.saveLink({...body,project_id:'missing'}));assert.throws(()=>next.workspace.saveLink({...body,provider:'__proto__'}));
 next.workspace.deleteLink(saved.id);assert.equal(new Hub(f.storage,f.env,f.ctx).workspace.links.length,0);f.db.close();
});
test('pairing endpoints reject cross-origin requests and missing CSRF headers',async()=>{
 const f=fixture(),app=new RelayHub(f.ctx,f.env);
 assert.equal((await app.fetch(req('/api/phone/join',{},'',{Origin:'https://evil.test'}))).status,403);
 assert.equal((await app.fetch(new Request('https://relay.test/api/phone/join',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}))).status,403);f.db.close();
});
test('Cursor sync uses fixed API destination, sanitizes output, and never returns the key',async()=>{
 const f=setup();await assert.rejects(()=>f.hub.workspace.cursor(),e=>e.code===409);
 f.hub.env.CURSOR_API_KEY='fixture-private-key';const original=globalThis.fetch;
 try{globalThis.fetch=async(url,options)=>{assert.equal(new URL(url).origin,'https://api.cursor.com');assert.equal(options.redirect,'manual');assert.ok(options.headers.Authorization.startsWith('Basic '));return Response.json({items:[{id:'bc-good',name:'Agent',status:'IDLE',url:'https://evil.test',secret:'fixture-private-key'},{id:'../unsafe'}],nextCursor:'next-page'});};const result=await f.hub.workspace.cursor();assert.equal(result.items.length,1);assert.equal(result.items[0].url,'https://cursor.com/agents/bc-good');assert.ok(!JSON.stringify(result).includes('fixture-private-key'));assert.equal(result.nextCursor,'next-page');
 globalThis.fetch=async()=>{throw Error('fixture-private-key');};await assert.rejects(()=>f.hub.workspace.cursor(),e=>e.code===502&&!e.message.includes('fixture-private-key'));
 }finally{globalThis.fetch=original;f.db.close();}
});
