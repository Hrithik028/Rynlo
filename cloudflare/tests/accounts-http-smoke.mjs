import assert from 'node:assert/strict';
const base=process.env.RYNLO_TEST_URL||'http://127.0.0.1:8796';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Run only against an isolated local preview.');
const password='Local preview test password 2026!';
const email=`preview-${Date.now()}@example.test`;
async function api(path,body,cookie=''){
 const workspace=body!==undefined&&path==='/api/workspace-links'?(await api('/api/account/me',undefined,cookie)).data.active_workspace:'';
 const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Cookie:cookie,'X-Rynlo-Workspace':workspace,...(body===undefined?{}:{'Content-Type':'application/json','X-Relay-Request':'1'})},body:body===undefined?undefined:JSON.stringify(body)});
 return {status:response.status,data:await response.json(),cookie:response.headers.get('Set-Cookie')?.split(';')[0]};
}
assert.equal((await api('/api/connect/info')).data.accounts,true);
const signup=await api('/api/account/signup',{email,password});assert.equal(signup.status,200,JSON.stringify(signup.data));
const first=await api('/api/account/workspaces',{name:'Preview Studio'},signup.cookie);assert.equal(first.status,201);
assert.equal((await api('/api/state',undefined,signup.cookie)).data.account_workspace.name,'Preview Studio');
const login=await api('/api/account/login',{email,password});assert.equal(login.status,200);
assert.equal((await api('/api/account/me',undefined,login.cookie)).data.workspaces[0].id,first.data.workspace.id);
await api('/api/workspace-links',{name:'Test bot',provider:'claude',kind:'bot',url:'https://claude.ai/'},login.cookie);
assert.equal((await api('/api/state',undefined,signup.cookie)).data.workspace_links.length,1);
const second=await api('/api/account/workspaces',{name:'Side Projects'},login.cookie);assert.equal(second.status,201);
assert.equal((await api('/api/state',undefined,login.cookie)).data.workspace_links.length,0);
assert.equal((await api('/api/state',undefined,signup.cookie)).data.workspace_links.length,1);
assert.equal((await api('/api/account/switch',{id:first.data.workspace.id},login.cookie)).status,200);
assert.equal((await api('/api/state',undefined,login.cookie)).data.workspace_links.length,1);
await api('/api/logout',{},login.cookie);await api('/api/logout',{},signup.cookie);
assert.equal((await api('/api/account/me',undefined,login.cookie)).status,401);
console.log('Account HTTP smoke passed: sign-up, login, workspace creation, session-specific switching, data isolation and logout.');
console.log('Disposable UI test account: '+email);
