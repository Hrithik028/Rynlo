import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
const secret='rynlo-unit-test-owner-never-used-for-a-running-hub-2026';
test('home route maps to index asset with security headers',async()=>{
  let received;
  const env={RELAY_OWNER_TOKEN:secret,ASSETS:{async fetch(request){received=new URL(request.url).pathname;return new Response('<html>Relay</html>',{headers:{'Content-Type':'text/html'}});}}};
  const response=await worker.fetch(new Request('https://relay.example.com/'),env);
  assert.equal(response.status,200);assert.equal(received,'/index.html');
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.match(response.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
});
test('missing owner secret fails closed before assets or API',async()=>{
  let accessed=false;
  const env={ASSETS:{fetch(){accessed=true;}}};
  assert.equal((await worker.fetch(new Request('https://relay.example.com/'),env)).status,503);
  assert.equal(accessed,false);
});

test('update assets are same-origin, uncached and allowlisted',async()=>{
 const env={RELAY_OWNER_TOKEN:secret,ASSETS:{async fetch(request){return new Response(new URL(request.url).pathname,{headers:{'Cache-Control':'max-age=99999'}});}}};
 for(const path of ['/release.json','/updates.js']){
  const response=await worker.fetch(new Request('https://relay.example.com'+path),env);
  assert.equal(response.status,200);assert.equal(await response.text(),path);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
 assert.equal((await worker.fetch(new Request('https://relay.example.com/.dev.vars'),env)).status,404);
});
