import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AccountDirectory } from '../src/accounts.js';
import worker, { RelayHub } from '../src/index.js';
const password='Testing Rynlo accounts 2026!';
const secret='Rynlo_Test_0123456789_abcdefghijklmnopqrstuvwxyz_ABCDEFG';
function storage(){
 const db=new DatabaseSync(':memory:');return {db,sql:{exec:(q,...args)=>db.prepare(q).all(...args)},transactionSync:fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
function fixture(){
 const store=storage(),hubs=new Map();const env={RELAY_OWNER_TOKEN:secret,RYNLO_ACCOUNTS:'preview',OPENAI_API_KEY:'operator-secret',GITHUB_TOKEN:'operator-github',CURSOR_API_KEY:'operator-cursor'};
 env.RELAY_HUB={idFromName:name=>name,get:id=>{if(!hubs.has(id)){const s=storage();hubs.set(id,{s,app:new RelayHub({storage:s,waitUntil(){}},env)});}return hubs.get(id).app;}};
 const ctx={storage:store};return {store,env,ctx,hubs,app:new AccountDirectory(ctx,env)};
}
function req(path,body,cookie='',headers={}){return new Request('https://rynlo.test'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json','X-Relay-Request':'1'}),Cookie:cookie,...headers},body:body===undefined?undefined:JSON.stringify(body)});}
async function call(f,path,body,cookie=''){const headers={};if(body!==undefined&&cookie&&path==='/api/workspace-links'){const session=f.app.session(req(path,undefined,cookie));headers['X-Rynlo-Workspace']=session.workspace_id;}const response=await f.app.fetch(req(path,body,cookie,headers));const data=await response.json();return {response,data};}
async function signup(f,email){const {response}=await call(f,'/api/account/signup',{email,password});assert.equal(response.status,200);assert.match(response.headers.get('Set-Cookie'),/HttpOnly; SameSite=Strict.*Secure/);return response.headers.get('Set-Cookie').split(';')[0];}

test('account creation, workspace persistence, login and logout; only hashes are stored',async()=>{
 const f=fixture(),cookie=await signup(f,'Alice@example.com');
 assert.equal((await call(f,'/api/account/me',undefined,cookie)).data.account.email,'alice@example.com');
 assert.equal((await call(f,'/api/state',undefined,cookie)).response.status,409);
 const created=await call(f,'/api/account/workspaces',{name:'My studio'},cookie);assert.equal(created.response.status,201);
 f.app=new AccountDirectory(f.ctx,f.env);
 const me=await call(f,'/api/account/me',undefined,cookie);assert.equal(me.data.workspaces[0].name,'My studio');
 assert.equal((await call(f,'/api/logout',{},cookie)).response.status,200);
 assert.equal((await call(f,'/api/state',undefined,cookie)).response.status,401);
 assert.equal((await call(f,'/api/account/login',{email:'alice@example.com',password:'A wrong long password!'})).response.status,401);
 const logged=await call(f,'/api/account/login',{email:'alice@example.com',password});assert.equal(logged.response.status,200);
 const persisted=JSON.stringify(f.store.db.prepare('SELECT * FROM accounts').all())+JSON.stringify(f.store.db.prepare('SELECT * FROM account_sessions').all());
 assert.ok(!persisted.includes(password));assert.ok(!persisted.includes(cookie.split('=')[1]));
});
test('account and workspace isolation, no inherited provider credentials, no owner bypass',async()=>{
 const f=fixture(),alice=await signup(f,'alice@example.com'),bob=await signup(f,'bob@example.com');
 const a=(await call(f,'/api/account/workspaces',{name:'Alice'},alice)).data.workspace;
 const b=(await call(f,'/api/account/workspaces',{name:'Bob'},bob)).data.workspace;
 const link={name:'Alice bot',provider:'claude',kind:'bot',url:'https://claude.ai/'};
 assert.equal((await call(f,'/api/workspace-links',link,alice)).response.status,201);
 const ast=(await call(f,'/api/state',undefined,alice)).data,bst=(await call(f,'/api/state',undefined,bob)).data;
 assert.equal(ast.workspace_links.length,1);assert.equal(bst.workspace_links.length,0);assert.equal(bst.account_workspace.id,b.id);
 assert.ok(ast.providers.every(p=>!p.configured));assert.equal(ast.cursor_connected,false);
 assert.equal((await call(f,'/api/account/switch',{id:a.id},bob)).response.status,404);
 assert.equal((await call(f,'/api/login',{token:secret})).response.status,401);
 assert.equal((await call(f,'/api/pair-code',{},alice)).response.status,409);
 assert.equal((await f.app.fetch(req('/api/workspace-links',link,alice,{'X-Rynlo-Workspace':b.id}))).status,409);
 assert.equal((await call(f,'/api/connect/start',{},alice)).response.status,409);
 const a2=(await call(f,'/api/account/workspaces',{name:'Second workspace'},alice)).data.workspace;
 assert.equal((await call(f,'/api/state',undefined,alice)).data.workspace_links.length,0);
 assert.equal((await call(f,'/api/account/switch',{id:a.id},alice)).response.status,200);
 assert.equal((await call(f,'/api/state',undefined,alice)).data.workspace_links[0].name,'Alice bot');
 assert.notEqual(a.id,a2.id);
 const hub=f.hubs.get('workspace:'+a.id).app;
 assert.equal((await hub.fetch(req('/api/state'))).status,401);
 assert.equal((await hub.fetch(req('/api/state',undefined,'',{'X-Rynlo-Ticket':'forged.ticket'}))).status,401);
});
test('validation, session expiry, CSRF, brute-force limit and preview public-host gate',async()=>{
 const f=fixture();
 assert.equal((await call(f,'/api/account/signup',{email:'bad',password})).response.status,400);
 assert.equal((await call(f,'/api/account/signup',{email:'ok@example.com',password:'short'})).response.status,400);
 assert.equal((await f.app.fetch(req('/api/account/signup',{email:'a@example.com',password},'',{Origin:'https://evil.test'}))).status,403);
 const missingHeader=new Request('https://rynlo.test/api/account/signup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'a@example.com',password})});
 assert.equal((await f.app.fetch(missingHeader)).status,403);
 const cookie=await signup(f,'a@example.com');
 f.store.sql.exec('UPDATE account_sessions SET expires=0');assert.equal((await call(f,'/api/account/me',undefined,cookie)).response.status,401);
 f.app.rate('test',1);assert.throws(()=>f.app.rate('test',1),e=>e.code===429);
 assert.equal((await worker.fetch(req('/api/connect/info'),f.env)).status,503);
});
