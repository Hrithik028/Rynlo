import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Hub} from '../src/hub.js';
import {RelayHub} from '../src/index.js';
const secret='Rynlo_Cursor_Fixture_0123456789_abcdefghijklmnopqrstuvwxyz';
const key='key_cursor_fixture_not_a_real_credential';
function fixture(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());const storage={sql:{exec:(q,...args)=>db.prepare(q).all(...args)}};const env={RELAY_OWNER_TOKEN:secret},ctx={storage,waitUntil(){}};return {db,storage,env,ctx,hub:new Hub(storage,env,ctx)};}
function mock(t,fn){const original=globalThis.fetch;globalThis.fetch=fn;t.after(()=>globalThis.fetch=original);}
const req=(path,body,cookie='',headers={})=>new Request('https://rynlo.test'+path,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json','X-Relay-Request':'1',...headers},body:JSON.stringify(body)});

test('Cursor key is verified, encrypted at rest, restored after eviction and removed on disconnect/rotation',async t=>{
 const f=fixture(t);mock(t,async(url,o)=>{assert.equal(url,'https://api.cursor.com/v0/me');assert.equal(o.redirect,'manual');return Response.json({apiKeyName:'My Cursor',userEmail:'private@example.com',key});});
 await f.hub.cursor.connect(key);assert.equal(f.hub.cursor.key(),key);assert.equal(f.hub.snapshot().cursor_connected,true);
 const saved=JSON.stringify(f.db.prepare('SELECT * FROM relay_state').all());assert.ok(!saved.includes(key));assert.ok(!saved.includes('private@example.com'));
 assert.ok(!JSON.stringify(f.hub.snapshot()).includes(key));assert.ok(!JSON.stringify(f.hub.snapshot()).includes('sealed'));
 const next=new Hub(f.storage,f.env,f.ctx);assert.equal(next.cursor.key(),key);
 const rotated=new Hub(f.storage,{...f.env,RELAY_OWNER_TOKEN:secret+'rotated'},f.ctx);assert.equal(rotated.cursor.key(),'');
 await rotated.cursor.connect(key);rotated.cursor.disconnect();assert.equal(new Hub(f.storage,{...f.env,RELAY_OWNER_TOKEN:secret+'rotated'},f.ctx).cursor.key(),'');
});
test('failed replacement keeps previous connection and disconnect cancels an in-flight connect',async t=>{
 const f=fixture(t);mock(t,async()=>Response.json({apiKeyName:'Fixture'}));await f.hub.cursor.connect(key);
 globalThis.fetch=async()=>new Response(key,{status:401});await assert.rejects(()=>f.hub.cursor.connect(key+'new'),e=>!e.message.includes(key));assert.equal(f.hub.cursor.key(),key);
 let release;globalThis.fetch=()=>new Promise(resolve=>release=resolve);const pending=f.hub.cursor.connect(key+'new');f.hub.cursor.disconnect();release(Response.json({apiKeyName:'Fixture'}));await assert.rejects(()=>pending,e=>e.code===409);assert.equal(f.hub.cursor.key(),'');
});
test('Cursor HTTP endpoints require owner auth, CSRF header and same origin',async t=>{
 const f=fixture(t),app=new RelayHub(f.ctx,f.env);mock(t,async()=>{throw Error('Must not reach Cursor');});
 const cookie=(await app.fetch(req('/api/login',{token:secret}))).headers.get('set-cookie').split(';')[0];
 for(const action of ['connect','disconnect','agents','conversation','followup','automation']){
  assert.equal((await app.fetch(req('/api/cursor/'+action,{}))).status,401);
  assert.equal((await app.fetch(req('/api/cursor/'+action,{},cookie,{'X-Relay-Request':''}))).status,403);
  assert.equal((await app.fetch(req('/api/cursor/'+action,{},cookie,{Origin:'https://evil.test'}))).status,403);
 }
});
test('chat responses select only message text and bound history; unsafe identifiers never reach Cursor',async t=>{
 const f=fixture(t);f.env.CURSOR_API_KEY=key;let calls=0;
 mock(t,async(url)=>{calls++;assert.equal(url,'https://api.cursor.com/v0/agents/bc-fixture/conversation');return Response.json({messages:[{type:'tool',text:key},...Array.from({length:201},(_,i)=>({type:i%2?'user_message':'assistant_message',text:'<script>message</script>',token:key}))],token:key});});
 for(const id of ['../secret','abc?key=x','https://evil.test',''])await assert.rejects(()=>f.hub.cursor.conversation(id));assert.equal(calls,0);
 const result=await f.hub.cursor.conversation('bc-fixture');assert.equal(result.messages.length,200);assert.equal(result.truncated,true);assert.ok(!JSON.stringify(result).includes(key));
});
test('follow-up needs explicit review, sends only the approved prompt and does not retry ambiguous failures',async t=>{
 const f=fixture(t);f.env.CURSOR_API_KEY=key;let calls=0;
 mock(t,async(url,o)=>{calls++;assert.equal(url,'https://api.cursor.com/v1/agents/bc-fixture/runs');assert.deepEqual(JSON.parse(o.body),{prompt:{text:'Test prompt'}});return Response.json({id:'run-fixture',secret:key});});
 await assert.rejects(()=>f.hub.cursor.followup('bc-fixture',{prompt:'Test prompt'}));assert.equal(calls,0);
 assert.equal((await f.hub.cursor.followup('bc-fixture',{prompt:'Test prompt',confirmed:true})).id,'run-fixture');
 globalThis.fetch=async()=>{calls++;throw Error(key);};await assert.rejects(()=>f.hub.cursor.followup('bc-fixture',{prompt:'Test prompt',confirmed:true}),e=>/before retrying/.test(e.message)&&!e.message.includes(key));assert.equal(calls,2);
});
test('saved automation reads use official exchange/GetAutomation and omit webhook/deploy secrets',async t=>{
 const f=fixture(t);f.env.CURSOR_API_KEY=key;const identity='12345678-1234-1234-1234-123456789abc';
 const link=f.hub.workspace.saveLink({name:'Weekly review',provider:'cursor',kind:'automation',url:'https://cursor.com/automations/'+identity});const calls=[];
 mock(t,async(url,o)=>{calls.push(url);assert.equal(o.redirect,'manual');if(url.endsWith('/exchange_user_api_key'))return Response.json({accessToken:'fixture-session-token',refreshToken:key});
  assert.equal(url,'https://api2.cursor.sh/aiserver.v1.AutomationsService/GetAutomation');assert.deepEqual(JSON.parse(o.body),{automationId:identity});assert.equal(o.headers.Authorization,'Bearer fixture-session-token');
  return Response.json({workflow:{ownerName:'private',workflow:{name:'Weekly review',enabled:true,deployKey:key,workflow:{prompts:[{prompt:'Review this week'}],triggers:[{cron:{cron:'0 9 * * 1'}},{webhook:{secret:key,url:'https://private.test'}}]}}}});
 });
 const result=await f.hub.cursor.automation(link.id);assert.equal(result.enabled,true);assert.equal(result.triggers[0].schedule,'0 9 * * 1');assert.deepEqual(result.prompts,['Review this week']);assert.ok(!JSON.stringify(result).includes(key));assert.ok(!JSON.stringify(result).includes('private'));assert.equal(calls.length,2);
 await assert.rejects(()=>f.hub.cursor.automation('missing'),e=>e.code===404);assert.equal(calls.length,2);
});
test('malformed and oversized Cursor payloads fail without reflecting upstream content',async t=>{
 const f=fixture(t);f.env.CURSOR_API_KEY=key;mock(t,async()=>Response.json({messages:null,secret:key}));await assert.rejects(()=>f.hub.cursor.conversation('bc-fixture'),e=>e.code===502&&!e.message.includes(key));
 globalThis.fetch=async()=>new Response('x'.repeat(2_000_001));await assert.rejects(()=>f.hub.cursor.agents(),e=>e.code===502);
 globalThis.fetch=async()=>Response.json({items:[null,{}, {id:'../bad'},{id:'bc-safe',url:'https://evil.test',secret:key}]});assert.equal((await f.hub.cursor.agents()).items.length,1);
});

test('independent workspace stores never inherit another workspace Cursor connection',async t=>{
 const a=fixture(t),b=fixture(t);mock(t,async()=>Response.json({apiKeyName:'Workspace A'}));
 await a.hub.cursor.connect(key);
 assert.equal(a.hub.snapshot().cursor_connected,true);assert.equal(b.hub.snapshot().cursor_connected,false);
 assert.equal(new Hub(b.storage,b.env,b.ctx).cursor.key(),'');
 a.hub.cursor.saved.sealed.tag=Buffer.alloc(16).toString('base64');assert.equal(a.hub.cursor.key(),'');
});

test('rejected cloud chat identifiers explain the limitation without leaking provider response',async t=>{
 const f=fixture(t);f.env.CURSOR_API_KEY=key;mock(t,async()=>new Response(key,{status:400}));
 await assert.rejects(()=>f.hub.cursor.conversation('not-a-cloud-chat'),e=>e.code===400&&/editor-only chats/.test(e.message)&&!e.message.includes(key));
});
