import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
const secret='relay-workers-local-fixture-owner-token-2026-only-for-tests';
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
