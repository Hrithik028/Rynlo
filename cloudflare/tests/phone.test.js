import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';
import worker from '../src/index.js';
const nativeRelease=JSON.parse(readFileSync(new URL('../../web/downloads/android-release.json',import.meta.url),'utf8'));
const source=readFileSync(new URL('../../web/install.js',import.meta.url),'utf8');
function fixture(origin='https://relay.example.com',published=''){
 const codes=[],result={};
 const context=vm.createContext({URL,location:{origin},state:{public_url:published},navigator:{},window:{addEventListener(){},isSecureContext:false},escape:s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),qrcode:(...args)=>{const qr=qrcode(...args);codes.push(qr);return qr;},openModal:(title,body)=>Object.assign(result,{title,body}),$:()=>({classList:{add(){}}})});
 vm.runInContext(source,context);return {context,codes,result};
}
function decode(qr){
 const modules=qr.getModuleCount(),scale=6,margin=4,width=(modules+margin*2)*scale,pixels=new Uint8ClampedArray(width*width*4);pixels.fill(255);
 for(let y=0;y<modules;y++)for(let x=0;x<modules;x++)if(qr.isDark(y,x))for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){const pos=(((y+margin)*scale+dy)*width+(x+margin)*scale+dx)*4;pixels[pos]=pixels[pos+1]=pixels[pos+2]=0;}
 return jsQR(pixels,width,width)?.data;
}
test('both QR codes decode to public links and contain no credentials',async()=>{
 const {context,codes,result}=fixture('https://relay-personal-hub.hrithik-jadhav.workers.dev');
 await vm.runInContext('installRelay()',context);
 assert.equal(codes.length,2);
 assert.equal(decode(codes[0]),'https://relay-personal-hub.hrithik-jadhav.workers.dev/downloads/'+nativeRelease.file);
 assert.equal(decode(codes[1]),'https://relay-personal-hub.hrithik-jadhav.workers.dev/');
 assert.match(result.body,/Copy hub address/);assert.match(result.body,/never your token/);
 assert.match(result.body,/phone-app-title/);assert.match(result.body,/phone-hub-title/);
});
test('localhost needs a published HTTPS hub, and unsafe origins are rejected',()=>{
 for(const origin of ['http://127.0.0.1:8787','https://localhost','https://127.0.0.2','javascript:alert(1)','https://user:password@relay.example.com','https://relay.example.com/?token=secret','https://relay.example.com/#secret']){
  const {context}=fixture(origin);assert.equal(vm.runInContext('phoneConnectionUrls()',context),null);
 }
 const {context}=fixture('http://localhost:8787','https://relay.example.com');assert.equal(vm.runInContext('phoneConnectionUrls().hub',context),'https://relay.example.com/');
});
test('vendored QR encoder matches the pinned dependency',()=>{
 assert.deepEqual(readFileSync(new URL('../../web/vendor/qrcode.js',import.meta.url)),readFileSync(new URL('../node_modules/qrcode-generator/dist/qrcode.js',import.meta.url)));
});
test('Android APK is a public attachment; unknown download files stay inaccessible',async()=>{
 const env={RELAY_OWNER_TOKEN:'rynlo-unit-test-owner-never-used-for-a-running-hub-2026',ASSETS:{fetch:async()=>new Response('apk',{headers:{'Content-Type':'application/octet-stream'}})}};
 const response=await worker.fetch(new Request('https://relay.example.com/downloads/rynlo-android-0.7.3.apk'),env);
 assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),'application/vnd.android.package-archive');assert.match(response.headers.get('Content-Disposition'),/attachment; filename="rynlo-android-0.7.3.apk"/);
 assert.equal((await worker.fetch(new Request('https://relay.example.com/downloads/owner-token'),env)).status,404);
});
