import { require, digest, token, uid, now } from './utils.js';

export const BOT_PROVIDERS = {
  cursor: ['cursor.com'], chatgpt: ['chatgpt.com'], claude: ['claude.ai'],
  github: ['github.com'], other: [],
};
export function botLink(data) {
  require(Object.hasOwn(BOT_PROVIDERS, data.provider), 'Choose a provider.');
  let url; try { url = new URL(data.url); } catch { require(false, 'Enter a valid HTTPS link.'); }
  require(url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !url.port,
    'Use a plain HTTPS page link without passwords, query parameters, or fragments.');
  const host = url.hostname;
  require(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) && !/^[\d.]+$/.test(host) && !/(^|\.)(localhost|local|internal|test)$/.test(host), 'Use a public provider website.');
  const domains = BOT_PROVIDERS[data.provider];
  require(!domains.length || domains.some(d => host === d || host.endsWith('.' + d)), 'The link must belong to the selected provider.');
  require(typeof data.name === 'string' && data.name.trim().length > 0 && data.name.length <= 100, 'Enter a name up to 100 characters.');
  require(['bot', 'automation', 'chat'].includes(data.kind), 'Choose bot, automation, or chat.');
  require(url.href.length <= 1500, 'This link is too long.');
  return {name: data.name.trim(), provider: data.provider, kind: data.kind, url: url.href, project_id: String(data.project_id || '')};
}

// Only digests of invitation and requesting-device secrets are persisted.
export class Workspace {
  constructor(hub, saved = {}) { this.hub = hub; this.links = saved.links || []; this.joins = saved.joins || {}; }
  prune() {
    this.joins = Object.fromEntries(Object.entries(this.joins).filter(([,v]) => v.expires > now() && this.hub.sessions[v.owner] > now()));
  }
  pending(owner) { this.prune(); return Object.entries(this.joins).filter(([,v]) => v.owner === owner && v.client && !v.approved).map(([id,v]) => ({id, code:v.code, expires:v.expires})); }
  invite(owner) {
    this.prune(); require(Object.keys(this.joins).length < 20, 'Too many connection requests. Wait for them to expire.', 429);
    const id = uid(), secret = token(32);
    this.joins[id] = {owner, secret:digest(secret), expires:now()+300}; this.hub.save();
    return {id, ticket:secret, expires_in:300};
  }
  join(data) {
    this.prune(); const entry = Object.hasOwn(this.joins, data.id) && this.joins[data.id];
    require(entry && typeof data.ticket === 'string' && digest(data.ticket) === entry.secret, 'This QR code expired. Generate a new one on your computer.', 401);
    require(typeof data.client === 'string' && /^[a-f0-9]{64}$/.test(data.client), 'Invalid device request.');
    const client = digest(data.client);
    require(!entry.client || entry.client === client, 'This code was scanned by another device. Generate a new code.', 409);
    if (!entry.client) { entry.client = client; entry.code = String(parseInt(uid().slice(0,8),16) % 1000000).padStart(6,'0'); this.hub.save(); }
    if (!entry.approved) return {status:'pending', code:entry.code, expires:entry.expires};
    delete this.joins[data.id];
    const session = token(40); this.hub.sessions[digest(session)] = now()+43200; this.hub.save();
    return {status:'connected', session};
  }
  decide(owner, data) {
    this.prune(); const entry = Object.hasOwn(this.joins, data.id) && this.joins[data.id];
    require(entry && entry.owner === owner, 'Connection request expired.', 404);
    require(['approve','reject'].includes(data.decision), 'Choose approve or reject.');
    if (data.decision === 'approve') { require(entry.client && data.code === entry.code, 'Check the code shown on your phone.'); entry.approved = true; }
    else delete this.joins[data.id];
    this.hub.save(); return {ok:true};
  }
  saveLink(data) {
    require(this.links.length < 100, 'You can save up to 100 links.');
    const link = botLink(data);
    require(!link.project_id || Object.hasOwn(this.hub.state.projects, link.project_id), 'Choose an existing workspace.');
    const saved = {id:uid(), ...link}; this.links.push(saved); this.hub.save(); return saved;
  }
  deleteLink(id) { this.links = this.links.filter(v => v.id !== id); this.hub.save(); return {ok:true}; }
  async cursor(cursor = '') {
    require(this.hub.env.CURSOR_API_KEY, 'Cursor sync is not connected. You can still open your agents and automations on Cursor.', 409);
    require(typeof cursor === 'string' && cursor.length <= 500, 'Invalid page.');
    let response;
    try {
      response = await fetch('https://api.cursor.com/v1/agents?limit=50' + (cursor ? '&cursor='+encodeURIComponent(cursor) : ''), {
        headers:{Authorization:'Basic '+Buffer.from(this.hub.env.CURSOR_API_KEY+':').toString('base64')},
        redirect:'error', signal:AbortSignal.timeout(15000),
      });
    } catch { require(false, 'Cursor is unreachable. Try again later.', 502); }
    require(response.ok, response.status === 401 || response.status === 403 ? 'Check the Cursor API key configured on your hub.' : 'Cursor could not load your agents. Try again later.', 502);
    let raw;
    try { raw = await response.json(); } catch { require(false, 'Cursor returned an unreadable response.', 502); }
    require(Array.isArray(raw.items || raw.agents), 'Cursor returned an unexpected response.', 502);
    return {items:(raw.items || raw.agents).slice(0,50).filter(v => typeof v.id === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(v.id)).map(v => ({id:v.id,name:String(v.name || 'Cursor agent').slice(0,200),status:String(v.status || 'Unknown').slice(0,40),url:'https://cursor.com/agents/'+encodeURIComponent(v.id)})), nextCursor:typeof raw.nextCursor === 'string' ? raw.nextCursor.slice(0,500) : ''};
  }
}
