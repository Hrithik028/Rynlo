import {require, digest, token, uid, now} from './utils.js';

// Device approval never authenticates by the displayed number. The requester
// must also hold its random 256-bit secret, and an existing owner must approve.
export class Connections {
  constructor(hub, saved={}) {this.hub=hub;this.requests=saved.requests||{};this.rates=saved.rates||{};}
  prune() {
    const stamp=now();
    this.requests=Object.fromEntries(Object.entries(this.requests).filter(([,r])=>r.expires>stamp&&(!r.owner||this.hub.sessions[r.owner]>stamp)));
    this.rates=Object.fromEntries(Object.entries(this.rates).map(([k,v])=>[k,v.filter(t=>stamp-t<60)]).filter(([,v])=>v.length));
  }
  client(data) {require(typeof data.client==='string'&&/^[a-f0-9]{64}$/.test(data.client),'Invalid connection request.');return digest(data.client);}
  start(data,ip) {
    this.prune();const secret=this.client(data);
    require(['phone','windows','browser'].includes(data.kind),'Choose a supported device.');
    const existing=Object.entries(this.requests).find(([,r])=>r.secret===secret&&r.kind===data.kind);
    if(existing)return {id:existing[0],code:existing[1].code,expires:existing[1].expires};
    const key=digest(ip||'unknown'),attempts=this.rates[key]||[];
    require(attempts.length<4,'Too many requests. Wait one minute, then try again.',429);
    require(Object.keys(this.rates).length<256||Object.hasOwn(this.rates,key),'Connection requests are busy. Try again shortly.',429);
    require(Object.keys(this.requests).length<20,'Connection requests are busy. Try again in five minutes.',429);
    const id=uid(),code=String(parseInt(uid().slice(0,8),16)%1000000).padStart(6,'0'),expires=now()+300;
    this.rates[key]=[...attempts,now()];this.requests[id]={secret,kind:data.kind,code,expires};this.hub.save();
    return {id,code,expires};
  }
  entry(data) {
    this.prune();const secret=this.client(data),r=Object.hasOwn(this.requests,data.id)&&this.requests[data.id];
    require(r&&r.secret===secret,'Connection expired or cancelled. Tap Connect to try again.',401);return r;
  }
  poll(data) {
    const r=this.entry(data);
    if(!r.owner)return {status:'pending',code:r.code,expires:r.expires};
    delete this.requests[data.id];
    const session=token(40),stamp=now();
    this.hub.sessions=Object.fromEntries(Object.entries(this.hub.sessions).filter(([,v])=>v>stamp));
    this.hub.sessions[digest(session)]=stamp+43200;
    this.hub.event('Device sign-in approved',r.kind==='windows'?'Windows app':r.kind==='phone'?'Phone':'Browser');
    this.hub.save();return {status:'connected',session};
  }
  cancel(data) {this.entry(data);delete this.requests[data.id];this.hub.save();return {ok:true};}
  pending() {this.prune();return Object.entries(this.requests).filter(([,r])=>!r.owner).map(([id,r])=>({id,kind:r.kind,code:r.code,expires:r.expires}));}
  decide(owner,data) {
    this.prune();require(this.hub.sessions[owner]>now(),'Sign in to approve a device.',401);
    const r=Object.hasOwn(this.requests,data.id)&&this.requests[data.id];
    require(r&&!r.owner,'Connection request expired or already approved.',404);
    require(['approve','reject'].includes(data.decision),'Choose approve or reject.');
    if(data.decision==='approve'){require(data.code===r.code,'Check the number shown on the requesting device.');r.owner=owner;}
    else delete this.requests[data.id];
    this.hub.save();return {ok:true};
  }
}
