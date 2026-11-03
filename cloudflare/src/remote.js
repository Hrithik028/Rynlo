/** Ephemeral owner-bound desktop sessions. No frames, SDP or input enter storage. */
import { inflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';
import { timingSafeEqual, randomBytes } from 'node:crypto';
import { Problem, require as check, now } from './utils.js';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.hasOwn(value, key) ? value[key] : undefined;
const equal = (a, b) => typeof a === 'string' && typeof b === 'string' &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function report(value) {
  value = object(value) ? value : {};
  return { enabled: value.enabled === true, supported: value.supported === true,
    error: String(value.error ?? '').slice(0, 160), checked: now(), video_supported: value.video_supported === true };
}

export function coordinate(value) {
  check(typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1, 'Invalid screen coordinates.');
  return value;
}

const fields = Object.freeze({ click: ['type','x','y','button'], double_click: ['type','x','y'],
  scroll: ['type','delta'], key: ['type','key','modifiers'], text: ['type','text'], drag: ['type','points'] });
const keys = new Set(['Enter','Tab','Escape','Backspace','Delete','ArrowUp','ArrowDown','ArrowLeft','ArrowRight',
  'Home','End','PageUp','PageDown','Space', ...'abcdefghijklmnopqrstuvwxyz0123456789']);

export function input_event(value) {
  check(object(value), 'An input event is required.');
  const kind = value.type;
  check(typeof kind === 'string' && Object.hasOwn(fields, kind) && Object.keys(value).every(k => fields[kind].includes(k)), 'Unsupported input event.');
  const result = {type: kind};
  if (kind === 'click' || kind === 'double_click') {
    result.x = coordinate(value.x); result.y = coordinate(value.y);
    if (kind === 'click') { check(['left','right'].includes(value.button), 'Choose a mouse button.'); result.button = value.button; }
  } else if (kind === 'scroll') {
    check(Number.isInteger(value.delta) && Math.abs(value.delta) > 0 && Math.abs(value.delta) <= 1200, 'Invalid scroll distance.');
    result.delta = value.delta;
  } else if (kind === 'text') {
    const text = value.text;
    check(typeof text === 'string' && text.length > 0 && [...text].length <= 1000 && !text.includes('\0'), 'Enter between 1 and 1000 characters.');
    check(!/[\uD800-\uDFFF]/u.test(text), 'Invalid text encoding.'); result.text = text;
  } else if (kind === 'key') {
    check(typeof value.key === 'string' && keys.has(value.key), 'Unsupported key.');
    const modifiers = value.modifiers === undefined ? [] : value.modifiers;
    check(Array.isArray(modifiers) && modifiers.length <= 4 && modifiers.every(m => ['ctrl','alt','shift','win'].includes(m)), 'Unsupported modifier.');
    check(new Set(modifiers).size === modifiers.length, 'Duplicate modifier.');
    result.key = value.key; result.modifiers = [...modifiers];
  } else {
    check(Array.isArray(value.points) && value.points.length >= 2 && value.points.length <= 40, 'A drag needs 2 to 40 points.');
    result.points = value.points.map(p => {
      check(object(p) && Object.keys(p).length === 2 && Object.hasOwn(p,'x') && Object.hasOwn(p,'y'), 'Invalid drag point.');
      return {x: coordinate(p.x), y: coordinate(p.y)};
    });
  }
  return result;
}

const crcTable = Uint32Array.from({length:256}, (_, n) => {
  for (let k=0; k<8; k++) n = (n & 1) ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

export function frame_data(data) {
  check(object(data), 'Invalid frame.');
  const {width, height, frame: encoded} = data;
  check(Number.isInteger(width) && Number.isInteger(height) && width >= 1 && width <= 1280 && height >= 1 && height <= 800, 'Invalid frame dimensions.');
  check(typeof encoded === 'string' && encoded.length <= 1398104, 'Frame is too large.', 413);
  check(encoded.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(encoded), 'Invalid frame encoding.');
  const raw = Buffer.from(encoded, 'base64');
  check(raw.toString('base64') === encoded, 'Invalid frame encoding.');
  check(raw.length <= 1048576 && raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])), 'A bounded PNG frame is required.');
  let pos = 8, color, ended = false;
  const parts = [];
  while (pos < raw.length) {
    check(pos + 12 <= raw.length, 'Invalid PNG.');
    const size = raw.readUInt32BE(pos);
    check(size <= 1048576 && pos + 12 + size <= raw.length, 'Invalid PNG chunk.');
    const tag = raw.toString('latin1',pos+4,pos+8), payload = raw.subarray(pos+8,pos+8+size);
    check(crc32(raw.subarray(pos+4,pos+8+size)) === raw.readUInt32BE(pos+8+size), 'Invalid PNG checksum.');
    if (pos === 8) {
      check(tag === 'IHDR' && size === 13, 'PNG header required.');
      color = payload[9];
      check(payload.readUInt32BE(0) === width && payload.readUInt32BE(4) === height && payload[8] === 8 &&
        [2,6].includes(color) && payload[10] === 0 && payload[11] === 0 && payload[12] === 0, 'Unsupported PNG header.');
    } else if (tag === 'IDAT') parts.push(payload);
    else if (tag === 'IEND') { check(size === 0 && pos + 12 === raw.length, 'Invalid PNG ending.'); ended = true; }
    else throw new Problem('Unsupported PNG chunk.');
    pos += size + 12;
  }
  const compressed = Buffer.concat(parts);
  check(ended && compressed.length, 'Incomplete PNG.');
  const expected = height * (1 + width * (color === 2 ? 3 : 4));
  let result;
  try { result = inflateSync(compressed, {maxOutputLength: expected + 1, info: true}); }
  catch { throw new Problem('Invalid compressed PNG.'); }
  check(result.buffer.length === expected && result.engine.bytesWritten === compressed.length, 'Invalid PNG pixels.');
  const stride = expected / height;
  for (let i=0; i<expected; i+=stride) check(result.buffer[i] <= 4, 'Invalid PNG filter.');
  return {data: encoded, width, height, at: now()};
}

export function ice_configuration(env = {}) {
  try {
    const config = JSON.parse(env.RELAY_ICE_SERVERS || '[]');
    if (!Array.isArray(config) || config.length > 4) throw new Error();
    const clean = config.map(item => {
      if (!object(item) || Object.keys(item).some(k => !['urls','username','credential'].includes(k))) throw new Error();
      const urls = typeof item.urls === 'string' ? [item.urls] : item.urls;
      if (!Array.isArray(urls) || urls.length < 1 || urls.length > 4) throw new Error();
      let turn = false;
      for (const url of urls) {
        if (typeof url !== 'string' || url.length > 512) throw new Error();
        const match = /^(stun|stuns|turn|turns):([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::([0-9]{1,5}))?(?:\?transport=(udp|tcp))?$/.exec(url);
        if (!match || match[0] !== url || (match[3] && (+match[3] < 1 || +match[3] > 65535))) throw new Error();
        turn ||= match[1].startsWith('turn');
      }
      const row = {urls: [...urls]};
      for (const field of ['username','credential']) if (Object.hasOwn(item,field)) {
        if (typeof item[field] !== 'string' || item[field].length < 1 || item[field].length > 2048) throw new Error();
        row[field] = item[field];
      }
      if (turn && (!row.username || !row.credential)) throw new Error();
      return row;
    });
    return [clean, ''];
  } catch { return [[], 'Live video configuration is invalid. Screenshot fallback is available.']; }
}

export function session_description(data, kind) {
  check(object(data) && data.type === kind, 'Invalid video signal type.');
  const sdp = data.sdp;
  check(typeof sdp === 'string' && sdp.length > 0 && sdp.length <= 131072 && sdp.startsWith('v=0') && sdp.includes('\nm=video ') && !sdp.includes('\0'), 'Invalid video session description.');
  check(!sdp.includes('\nm=audio ') && !sdp.includes('\nm=application '), 'Only a desktop video track is supported.');
  return {type: kind, sdp};
}

export class RemoteSessions {
  IDLE = 15;
  LIFETIME = 1200;
  constructor(hub, env = {}) { this.hub = hub; this.env = env; this.sessions = Object.create(null); }
  available(device, time = now()) {
    const r = device.remote_report || {};
    return !device.revoked && time - (device.seen || 0) < 40 && time - (r.checked || 0) < 20 && r.enabled === true && r.supported === true;
  }
  prune() {
    const time = now();
    for (const [id,s] of Object.entries(this.sessions)) {
      const device = own(this.hub.state.devices,s.device_id) || {};
      if (time >= Math.min(s.expires,s.idle) || (own(this.hub.sessions,s.owner) || 0) <= time || !this.available(device,time)) delete this.sessions[id];
    }
  }
  owned(owner, identity) {
    this.prune(); const session = own(this.sessions,identity);
    check(session && equal(session.owner,owner), 'Desktop session ended or unavailable.', 404);
    return session;
  }
  start(owner, device_id) {
    this.prune(); const device = own(this.hub.state.devices,device_id) || {};
    check(this.available(device), 'Start this computer agent with --allow-desktop first.', 409);
    check(!Object.values(this.sessions).some(s => s.device_id === device_id), 'This computer already has a viewer. End that session first.', 409);
    check(Object.keys(this.sessions).length < 8, 'Too many desktop sessions.', 429);
    const time = now(), [ice,video_error] = ice_configuration(this.env);
    const s = {id: randomBytes(24).toString('hex'), device_id, owner, expires: time + this.LIFETIME,
      idle: time + this.IDLE, frame: null, error: '', queue: [], seq: 0, offer: null, answer: null,
      video_supported: Boolean(device.remote_report?.video_supported) && !video_error, ice_servers: ice, video_error, video_seen: 0};
    this.sessions[s.id] = s; this.hub.event('Relay desktop session started', device.name); this.hub.save();
    return {id:s.id, expires:s.expires, video_supported:s.video_supported, ice_servers:s.video_supported ? s.ice_servers : [], video_error:s.video_error};
  }
  poll(owner, identity) {
    const s = this.owned(owner,identity), time = now(); s.idle = time + this.IDLE;
    return {id:identity, expires:s.expires, frame:s.frame, frame_age:s.frame ? Math.max(0,time-s.frame.at) : null,
      error:s.error, status:'active', answer:s.answer, video_error:s.video_error, video_age:s.video_seen ? Math.max(0,time-s.video_seen) : null};
  }
  input(owner, identity, data) {
    const s = this.owned(owner,identity), time = now();
    check(((s.frame && time-s.frame.at < 3) || (s.video_seen && time-s.video_seen < 3)) && !s.error, 'Wait for a fresh screen before sending input.', 409);
    const event = input_event(data.event); s.queue = s.queue.filter(v => v.expires > time);
    check(s.queue.length < 32, 'Input queue full. Wait for the computer.', 429);
    s.seq++; s.queue.push({seq:s.seq,event,expires:time+2}); return {ok:true,seq:s.seq};
  }
  stop(owner, identity) {
    const s = this.owned(owner,identity); delete this.sessions[identity];
    this.hub.event('Relay desktop session ended', this.hub.state.devices[s.device_id].name); this.hub.save(); return {ok:true};
  }
  end_owner(owner) { for (const [id,s] of Object.entries(this.sessions)) if (s.owner === owner) delete this.sessions[id]; }
  end_device(device_id) { for (const [id,s] of Object.entries(this.sessions)) if (s.device_id === device_id) delete this.sessions[id]; }
  agent_poll(device) {
    this.prune(); const s = Object.values(this.sessions).find(s => s.device_id === device.id);
    if (!s) return {session:null};
    const time = now(), events = s.queue.filter(v => v.expires > time).map(v => ({...v,ttl:Math.max(0,Math.min(2,v.expires-time))}));
    s.queue = []; // At most once: a lost response must never replay an input event.
    return {session:{id:s.id,events,expires:Math.min(s.idle,s.expires),server_time:time,
      ttl:Math.max(0,Math.min(this.IDLE,s.idle-time,s.expires-time)),offer:s.offer,ice_servers:s.offer ? s.ice_servers : []}};
  }
  agent_session(device, data) {
    this.prune(); const s = own(this.sessions,data.session_id);
    check(s && s.device_id === device.id, 'Desktop session ended or unavailable.', 404); return s;
  }
  agent_frame(device, data) {
    const s = this.agent_session(device,data);
    if (data.error) { s.error = 'The computer could not capture or control its desktop. Check the local agent.'; s.frame = null; s.queue = []; }
    else { s.frame = frame_data(data); s.error = ''; }
    return {ok:true};
  }
  signal(owner, identity, data) {
    const s = this.owned(owner,identity);
    check(s.video_supported, 'Live video is unavailable. Use screenshot fallback.', 409);
    const offer = session_description(data,'offer');
    check(!s.offer || s.offer.sdp === offer.sdp, 'A video offer already exists for this session.', 409);
    s.offer = offer; return {ok:true};
  }
  agent_answer(device, data) {
    const s = this.agent_session(device,data); check(s.offer, 'No video negotiation is active.', 409);
    if (data.error === true) { s.video_error = 'Live video could not connect. Using screenshot fallback.'; s.video_seen = 0; return {ok:true}; }
    const answer = session_description(data,'answer');
    check(!s.answer || s.answer.sdp === answer.sdp, 'A video answer already exists for this session.', 409);
    s.answer = answer; s.video_error = ''; return {ok:true};
  }
  agent_video(device, data) {
    const s = this.agent_session(device,data);
    check(typeof data.streaming === 'boolean', 'Video status must be true or false.');
    check(s.answer || !data.streaming, 'Video is not negotiated.', 409);
    check(!s.video_error || !data.streaming, 'Video has ended for this session.', 409);
    if (data.streaming) s.error = '';
    s.video_seen = data.streaming ? now() : 0; return {ok:true};
  }
}
