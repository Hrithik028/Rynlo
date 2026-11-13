// Run the real adapter in workerd, with a closed fake upstream: no real keys or model calls.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const key='key_runtime_fixture_not_a_real_credential';
const automationId='12345678-1234-1234-1234-123456789abc';
const bundled=await build({stdin:{resolveDir:root,contents:`
import {CursorAccess} from './src/cursor.js';
export default {async fetch(request){
 const hub={env:{RELAY_OWNER_TOKEN:'Runtime_fixture_owner_0123456789_abcdefghijklmnopqrstuvwxyz'},save(){},workspace:{links:[{id:'saved',provider:'cursor',kind:'automation',url:'https://cursor.com/automations/${automationId}'}]}};
 const cursor=new CursorAccess(hub);
 try {
  await cursor.connect('${key}');
  const restored=new CursorAccess(hub,JSON.parse(JSON.stringify(cursor.saved)));
  const agents=await restored.agents(),chat=await restored.conversation('bc-test');
  const run=await restored.followup('bc-test',{prompt:'Fixture only',confirmed:true});
  const automation=await restored.automation('saved');
  return Response.json({connected:restored.status().connected,encrypted:!JSON.stringify(cursor.saved).includes('${key}'),agents,chat,run,automation});
 }catch(error){return Response.json({error:error.message},{status:error.code||500});}
}};`},bundle:true,write:false,format:'esm',platform:'browser',external:['node:*']});
let redirect=false,calls=[];
const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-11-02',compatibilityFlags:['nodejs_compat'],script:bundled.outputFiles[0].text,
 outboundService:async request=>{
  const url=new URL(request.url);calls.push(url.href);
  assert.ok(['api.cursor.com','api2.cursor.sh'].includes(url.hostname),'Credential redirect escaped the allowlisted provider');
  if(redirect)return new Response(null,{status:302,headers:{Location:'https://untrusted.invalid/steal'}});
  if(url.pathname==='/v0/me')return Response.json({apiKeyName:'Runtime fixture'});
  if(url.pathname==='/v1/agents')return Response.json({items:[{id:'bc-test',name:'Fixture',status:'ACTIVE'}]});
  if(url.pathname.endsWith('/conversation'))return Response.json({messages:[{type:'assistant_message',text:'Fixture reply'}]});
  if(url.pathname.endsWith('/runs')){assert.equal((await request.json()).prompt.text,'Fixture only');return Response.json({id:'run-fixture'});}
  if(url.pathname==='/auth/exchange_user_api_key')return Response.json({accessToken:'fixture-session'});
  if(url.pathname.endsWith('/GetAutomation'))return Response.json({workflow:{workflow:{name:'Fixture automation',enabled:true,workflow:{prompts:[],triggers:[]}}}});
  throw Error('Unexpected provider request');
 }}));
try {
 const response=await mf.dispatchFetch('http://localhost/'),result=await response.json();assert.equal(response.status,200,JSON.stringify(result));
 assert.equal(result.connected,true);assert.equal(result.encrypted,true);assert.equal(result.agents.items.length,1);assert.equal(result.chat.messages[0].text,'Fixture reply');assert.equal(result.run.id,'run-fixture');assert.equal(result.automation.enabled,true);
 assert.ok(!JSON.stringify(result).includes(key));assert.equal(calls.length,6);
 redirect=true;calls=[];const denied=await mf.dispatchFetch('http://localhost/');assert.equal(denied.status,502);assert.equal(calls.length,1);assert.ok(!JSON.stringify(await denied.json()).includes(key));
 console.log('workerd Cursor smoke passed: connection, encryption, listing, conversation, reviewed follow-up, automation and credential-safe redirect rejection.');
}finally{await mf.dispose();}
