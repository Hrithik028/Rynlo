import { Hub, ownerSecret, sessionToken } from './hub.js';
import { Problem, require, digest } from './utils.js';

const ASSETS=new Set(['/','/index.html','/app.js','/coding.js','/workspaces.js','/remote.js','/install.js','/simple.js','/sw.js','/icon-192.png','/icon-512.png','/style.css','/desktop.js','/manifest.webmanifest','/icon.svg','/vendor/qrcode.js','/vendor/QR-LICENSE.txt','/downloads/relay-android-0.6.2.apk','/downloads/android-release.json','/downloads/relay-android-0.7.0.apk','/downloads/rynlo-android-0.7.1.apk']);
const SECURITY={
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
function secure(response){const headers=new Headers(response.headers);for(const [key,value] of Object.entries(SECURITY))headers.set(key,value);return new Response(response.body,{status:response.status,statusText:response.statusText,headers});}
function json(data,status=200,headers={}){return secure(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8',...headers}}));}
function failure(error){
  const code=Number.isInteger(error?.code)&&error.code>=400&&error.code<=599?error.code:500;
  const message=code===500?'Internal error. No action was retried.':String(error.message||'Invalid request.');
  return json({error:message},code);
}
export function validateOrigin(request,env){
  const url=new URL(request.url);
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  require(url.protocol==='https:'||(url.protocol==='http:'&&local),'HTTPS is required.',403);
  let expected=url.origin;
  if(env.RELAY_PUBLIC_URL){
    let configured;try{configured=new URL(env.RELAY_PUBLIC_URL);}catch{throw new Problem('RELAY_PUBLIC_URL must be an HTTPS origin.',503);}
    require(configured.protocol==='https:'&&!configured.username&&!configured.password&&!configured.search&&!configured.hash&&configured.pathname==='/','RELAY_PUBLIC_URL must be an HTTPS origin.',503);
    expected=configured.origin;require(url.origin===expected,'Host not allowed.',403);
  }
  const host=request.headers.get('Host');if(host)require(host===url.host,'Host not allowed.',403);
  const origin=request.headers.get('Origin');if(origin)require(origin===expected,'Origin not allowed.',403);
  return url;
}
async function readBody(request,limit){
  const length=request.headers.get('Content-Length');
  if(length!==null)require(/^\d+$/.test(length)&&Number(length)<=limit,'Request too large.',413);
  require((request.headers.get('Content-Type')||'').split(';')[0].trim()==='application/json','JSON required.',415);
  let raw='';
  if(request.body){const reader=request.body.getReader(),decoder=new TextDecoder();let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Problem('Request too large.',413);}raw+=decoder.decode(value,{stream:true});}
    raw+=decoder.decode();
  }
  let data;try{data=JSON.parse(raw||'{}');}catch{throw new Problem('Invalid JSON request.');}
  require(data!==null&&typeof data==='object'&&!Array.isArray(data),'JSON object required.');return data;
}

export class RelayHub {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.hub=null;}
  async fetch(request){
    try{
      ownerSecret(this.env);const url=validateOrigin(request,this.env);
      if(!this.hub)this.hub=new Hub(this.ctx.storage,this.env,this.ctx);
      const post=request.method==='POST';require(post||request.method==='GET','Method not allowed.',405);
      let data={};
      if(post){
        if(url.pathname==='/api/agent/remote-frame')this.hub.agent(request.headers.get('Authorization'));
        data=await readBody(request,url.pathname==='/api/agent/remote-frame'?1410000:300000);
      }
      const result=await this.hub.serial(()=>this.route(request,url,data,post));
      // Inventory requests may take multiple upstream round trips. Release the
      // mutation queue so heartbeat, approvals and desktop traffic keep flowing.
      if(result?.deferred)return json(await result.deferred());
      return result;
    }catch(error){return failure(error);}
  }
  async route(request,url,data,post){
    const hub=this.hub,path=url.pathname;hub.remote.prune();
    if(path==='/health'&&!post)return json({ok:true});
    const header=request.headers.get('X-Relay-Request');
    if(path==='/api/login'&&post){
      require(header==='1','Request header required.',403);
      const session=hub.login(data.token||'',request.headers.get('CF-Connecting-IP')||'local');
      const secureCookie=url.protocol==='https:'?'; Secure':'';
      return json({ok:true},200,{'Set-Cookie':`relay_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secureCookie}`});
    }
    if(path==='/api/phone/join'&&post){
      require(header==='1','Request header required.',403);
      const result=hub.workspace.join(data);
      if(result.session){const {session,...safe}=result;return json(safe,200,{'Set-Cookie':`relay_session=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${url.protocol==='https:'?'; Secure':''}`});}
      return json(result);
    }
    if(path==='/api/pair'&&post)return json(hub.pair(data));
    if(path.startsWith('/api/agent/')){
      require(post,'POST required.',405);const device=hub.agent(request.headers.get('Authorization'));const action=path.split('/').at(-1);let result;
      if(action==='heartbeat')result=hub.heartbeat(device,data);
      else if(action==='claim')result=hub.claim(device);
      else if(action==='progress')result=hub.progress(device,data);
      else if(action==='remote-poll')result=hub.remote.agent_poll(device);
      else if(action==='remote-frame')result=await hub.remote.agent_frame(device,data);
      else if(action==='remote-answer')result=hub.remote.agent_answer(device,data);
      else if(action==='remote-video')result=hub.remote.agent_video(device,data);
      else throw new Problem('Not found.',404);
      return json(result);
    }
    if(path.startsWith('/api/')){
      require(hub.owner(request.headers.get('Cookie')),'Sign in with your owner token.',401);
      if(post)require(header==='1','Request header required.',403);
      const owner=digest(sessionToken(request.headers.get('Cookie')));
      if(path==='/api/phone/invite'&&post)return json(hub.workspace.invite(owner));
      if(path==='/api/phone/pending'&&!post)return json({requests:hub.workspace.pending(owner)});
      if(path==='/api/phone/decide'&&post)return json(hub.workspace.decide(owner,data));
      if(path==='/api/workspace-links'&&post)return json(hub.workspace.saveLink(data),201);
      if(path==='/api/workspace-links/remove'&&post)return json(hub.workspace.deleteLink(data.id));
      if(path==='/api/cursor/agents'&&post)return {deferred:()=>hub.workspace.cursor(data.cursor||'')};
      if(path==='/api/state'&&!post)return json(hub.snapshot());
      if(path==='/api/logout'&&post){delete hub.sessions[owner];hub.remote.end_owner(owner);hub.save();return json({ok:true},200,{'Set-Cookie':'relay_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+(url.protocol==='https:'?'; Secure':'')});}
      if(path==='/api/pair-code'&&post)return json(hub.pair_code());
      if(path==='/api/tasks'&&post)return json(hub.create_task(data),201);
      if(path==='/api/remote/start'&&post)return json(hub.remote.start(owner,data.device_id),201);
      let match=path.match(/^\/api\/remote\/([a-f0-9]{48})\/(poll|input|stop|signal)$/);
      if(match&&post){const [,id,action]=match;return json(['input','signal'].includes(action)?await hub.remote[action](owner,id,data):await hub.remote[action](owner,id));}
      match=path.match(/^\/api\/tasks\/([a-f0-9]+)\/([a-z]+)$/);
      if(match&&post)return json(match[2]==='answer'?hub.answer_coding(match[1],data):hub.decide(match[1],match[2]));
      match=path.match(/^\/api\/devices\/([a-f0-9]+)\/desktop$/);
      if(match&&post)return json(hub.configure_desktop(match[1],data));
      match=path.match(/^\/api\/devices\/([a-f0-9]+)\/desktop\/connect$/);
      if(match&&post)return json(hub.desktop_connection(match[1]));
      match=path.match(/^\/api\/devices\/([a-f0-9]+)\/revoke$/);
      if(match&&post)return json(hub.revoke(match[1]));
      match=path.match(/^\/api\/providers\/([a-z]+)\/refresh$/);
      if(match&&post){require(['github','render'].includes(match[1]),'Refresh is available for GitHub and Render.');return {deferred:()=>hub.refresh(match[1])};}
    }
    throw new Problem('Not found.',404);
  }
}

export default {
  async fetch(request,env){
    try{
      ownerSecret(env);const url=validateOrigin(request,env);
      if(url.pathname==='/health'||url.pathname.startsWith('/api/')){
        const id=env.RELAY_HUB.idFromName('owner');return await env.RELAY_HUB.get(id).fetch(request);
      }
      require(request.method==='GET'||request.method==='HEAD','Method not allowed.',405);
      require(ASSETS.has(url.pathname),'Not found.',404);
      require(env.ASSETS,'Static assets are not configured.',503);
      const assetUrl=new URL(request.url);if(assetUrl.pathname==='/')assetUrl.pathname='/index.html';
      const response=secure(await env.ASSETS.fetch(new Request(assetUrl,request)));
      if(url.pathname.endsWith('.apk')&&response.ok){response.headers.set('Content-Type','application/vnd.android.package-archive');response.headers.set('Content-Disposition','attachment; filename="'+url.pathname.split('/').at(-1)+'"');}
      return response;
    }catch(error){return failure(error);}
  },
};
