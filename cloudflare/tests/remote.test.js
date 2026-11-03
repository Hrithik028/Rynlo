import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { RemoteSessions, frame_data, input_event, ice_configuration, report, session_description } from '../src/remote.js';
import { gateway_url, peer_id, profile, sanitize_report } from '../src/desktop.js';

function chunk(type, bytes = Buffer.alloc(0)) {
  const data = Buffer.concat([Buffer.from(type),bytes]); let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit=0; bit<8; bit++) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  const size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(bytes.length); sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([size,data,sum]);
}
function png({width=1,height=1,color=2,pixels,compressed,extra=Buffer.alloc(0)}={}) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height,4); header[8]=8; header[9]=color;
  const scanlines = pixels ?? Buffer.alloc(height*(1+width*(color===2?3:4)));
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',compressed ?? deflateSync(scanlines)),extra,chunk('IEND')]);
}
const frame = raw => ({width:1,height:1,frame:raw.toString('base64')});
function fixture(env={}) {
  const time = Date.now()/1000;
  const device = {id:'pc',name:'Laptop',seen:time,remote_report:report({enabled:true,supported:true,video_supported:true})};
  const saved = [], events = [];
  const hub = {state:{devices:{pc:device}},sessions:{owner:time+300,other:time+300},
    event:(...args)=>events.push(args),save(){saved.push(JSON.stringify(this.state));}};
  return {remote:new RemoteSessions(hub,env),hub,device,saved,events};
}
const fails = (fn,code) => assert.throws(fn,error => error.code === code);

test('PNG accepts bounded RGB and RGBA frames',()=>{
  assert.equal(frame_data(frame(png())).width,1);
  assert.equal(frame_data(frame(png({color:6}))).height,1);
});
test('PNG rejects corrupt checksums, truncation, unsupported chunks and dimensions',()=>{
  const corrupt=png(); corrupt[30]^=1;
  fails(()=>frame_data(frame(corrupt)),400);
  fails(()=>frame_data(frame(png().subarray(0,-1))),400);
  fails(()=>frame_data(frame(png({extra:chunk('tEXt',Buffer.from('secret'))}))),400);
  fails(()=>frame_data({...frame(png()),width:2}),400);
  fails(()=>frame_data({...frame(png()),width:true}),400);
  fails(()=>frame_data({...frame(png()),frame:'invalid==='}),400);
});
test('PNG bounds decompression and rejects trailing stream data and invalid scanline filters',()=>{
  fails(()=>frame_data(frame(png({pixels:Buffer.alloc(1000000)}))),400);
  fails(()=>frame_data(frame(png({pixels:Buffer.from([5,0,0,0])}))),400);
  fails(()=>frame_data(frame(png({pixels:Buffer.alloc(3)}))),400);
  const trailing=Buffer.concat([deflateSync(Buffer.alloc(4)),Buffer.from('trailing')]);
  fails(()=>frame_data(frame(png({compressed:trailing}))),400);
  const truncated=deflateSync(Buffer.alloc(4)).subarray(0,-2);
  fails(()=>frame_data(frame(png({compressed:truncated}))),400);
});
test('input validation rejects unsafe shapes and accepts Unicode scalar text',()=>{
  assert.deepEqual(input_event({type:'text',text:'Hello 😀'}),{type:'text',text:'Hello 😀'});
  for(const value of [{type:'text',text:'\uD800'},{type:'text',text:'a\0b'},
    {type:'click',x:true,y:0,button:'left'},{type:'click',x:Infinity,y:0,button:'left'},
    {type:'key',key:'a',modifiers:['ctrl','ctrl']},{type:'key',key:'a',modifiers:null},{type:'key',key:'a',extra:'x'},
    {type:'scroll',delta:0},{type:'drag',points:[{x:0,y:0,extra:1},{x:1,y:1}]},
    {type:'constructor'}]) fails(()=>input_event(value),400);
});
test('desktop sessions require owner binding, fresh screen, and one viewer per PC',()=>{
  const {remote,device}=fixture(),session=remote.start('owner','pc');
  fails(()=>remote.poll('other',session.id),404);
  fails(()=>remote.start('other','pc'),409);
  fails(()=>remote.input('owner',session.id,{event:{type:'key',key:'Enter'}}),409);
  remote.agent_frame(device,{session_id:session.id,...frame(png())});
  remote.input('owner',session.id,{event:{type:'key',key:'Enter'}});
  const first=remote.agent_poll(device); assert.equal(first.session.events.length,1);
  assert.equal(remote.agent_poll(device).session.events.length,0);
  assert.ok(first.session.events[0].ttl>0 && first.session.events[0].ttl<=2);
});
test('expired queued input is not delivered and full queue is bounded',()=>{
  const {remote,device}=fixture(),{id}=remote.start('owner','pc');
  remote.agent_frame(device,{session_id:id,...frame(png())});
  for(let i=0;i<32;i++)remote.input('owner',id,{event:{type:'key',key:'a'}});
  fails(()=>remote.input('owner',id,{event:{type:'key',key:'a'}}),429);
  remote.sessions[id].queue.forEach(v=>v.expires=0);
  assert.deepEqual(remote.agent_poll(device).session.events,[]);
  remote.sessions[id].frame.at=0;
  fails(()=>remote.input('owner',id,{event:{type:'key',key:'a'}}),409);
});
test('logout, revocation, idle expiry and stale reports end sessions',()=>{
  for(const mutate of [f=>f.hub.sessions.owner=0,f=>f.device.revoked=true,
    f=>f.remote.sessions[f.id].idle=0,f=>f.device.remote_report.checked=0,f=>f.device.seen=0]) {
    const f=fixture(); f.id=f.remote.start('owner','pc').id; mutate(f);
    fails(()=>f.remote.poll('owner',f.id),404); assert.equal(f.remote.agent_poll(f.device).session,null);
  }
});
test('frames, input and SDP never enter persisted state, and foreign devices cannot upload',()=>{
  const {remote,device,saved}=fixture(),{id}=remote.start('owner','pc');
  const upload={session_id:id,...frame(png())};
  fails(()=>remote.agent_frame({id:'other'},upload),404);
  remote.agent_frame(device,upload); remote.input('owner',id,{event:{type:'text',text:'private text'}});
  remote.signal('owner',id,{type:'offer',sdp:'v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n'});
  remote.stop('owner',id);
  assert.equal(saved.length,2);
  for(const state of saved) {
    assert.ok(!state.includes(upload.frame)); assert.ok(!state.includes('private text')); assert.ok(!state.includes('m=video'));
  }
  assert.equal(Object.keys(remote.sessions).length,0);
});
test('video negotiation preserves fallback and gates live input on recent streaming evidence',()=>{
  const {remote,device}=fixture(),{id}=remote.start('owner','pc');
  fails(()=>remote.agent_video(device,{session_id:id,streaming:true}),409);
  const sdp='v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n';
  remote.signal('owner',id,{type:'offer',sdp}); remote.signal('owner',id,{type:'offer',sdp});
  fails(()=>remote.signal('owner',id,{type:'offer',sdp:sdp+'x'}),409);
  remote.agent_answer(device,{session_id:id,type:'answer',sdp});
  remote.agent_video(device,{session_id:id,streaming:true});
  remote.input('owner',id,{event:{type:'key',key:'a'}});
  remote.agent_answer(device,{session_id:id,error:true});
  fails(()=>remote.agent_video(device,{session_id:id,streaming:true}),409);
  remote.agent_frame(device,{session_id:id,...frame(png())});
  remote.input('owner',id,{event:{type:'key',key:'a'}});
  assert.ok(remote.poll('owner',id).video_error.includes('fallback'));
  fails(()=>session_description({type:'offer',sdp:sdp+'m=audio 9 UDP/TLS/RTP/SAVPF 96\r\n'},'offer'),400);
});
test('ICE invalid configuration disables video while screenshot fallback remains usable',()=>{
  const {remote,device}=fixture({RELAY_ICE_SERVERS:'[{"urls":"turn:example.com"}]'}),s=remote.start('owner','pc');
  assert.equal(s.video_supported,false); assert.deepEqual(s.ice_servers,[]);
  remote.agent_frame(device,{session_id:s.id,...frame(png())});
  assert.ok(remote.poll('owner',s.id).frame);
  const [valid,error]=ice_configuration({RELAY_ICE_SERVERS:JSON.stringify([{urls:'turns:example.com:443?transport=tcp',username:'scoped',credential:'secret'}])});
  assert.equal(error,''); assert.equal(valid.length,1);
});
test('optional external desktop profile rejects credentials and unsafe gateways',()=>{
  assert.equal(peer_id('123456'),'123456'); assert.equal(peer_id('123'),'');
  for(const url of ['http://example.com','https://user:password@example.com','https://example.com/?token=secret',
    'https://example.com/#secret','javascript:alert(1)','https:\\example.com','https://exam\nple.com/']) {
    assert.equal(gateway_url(url),'');
  }
  assert.equal(gateway_url('https://example.com/desktop'),'https://example.com/desktop');
  const value=sanitize_report({installed:'yes',running:true,peer_id:'123456',password:'secret'});
  assert.equal(value.installed,false); assert.ok(!Object.hasOwn(value,'password'));
  assert.equal(profile({seen:Date.now()/1000,desktop_report:value}).configured,false);
  assert.equal(profile({seen:Date.now()/1000},'https://example.com/desktop').connection_url,'https://example.com/desktop');
});
