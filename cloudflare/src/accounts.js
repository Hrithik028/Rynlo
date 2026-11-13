import { pbkdf2, randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { require, digest, uid, token, now } from './utils.js';
import { validateOrigin, readBody, json, failure } from './http.js';

const SESSION_SECONDS = 43200;
const ITERATIONS = 600000;
const same = (a,b) => typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));
export const accountMode = env => Boolean(env.RYNLO_ACCOUNTS);
// Workspace tenants must never inherit the operator's provider credentials.
export function workspaceEnvironment(env) {
  return {RELAY_OWNER_TOKEN:env.RELAY_OWNER_TOKEN,RELAY_PUBLIC_URL:env.RELAY_PUBLIC_URL};
}
const mac = (value,env) => createHmac('sha256',env.RELAY_OWNER_TOKEN).update(value).digest('base64url');
export function signTicket(session,expires,env) {
  const value=Buffer.from(JSON.stringify({session,expires})).toString('base64url');
  return value+'.'+mac(value,env);
}
export function verifyTicket(value,env) {
  const [payload,signature,...extra]=String(value||'').split('.');
  require(!extra.length&&same(mac(payload,env),signature),'Account authorization required.',401);
  let result;try{result=JSON.parse(Buffer.from(payload,'base64url').toString());}catch{require(false,'Invalid account session.',401);}
  require(/^[A-Za-z0-9_-]{40,100}$/.test(result?.session)&&Number.isFinite(result.expires)&&result.expires>now()&&result.expires<=now()+SESSION_SECONDS+5,'Account session expired.',401);
  return result;
}
export function passwordHash(password,salt) {
  return new Promise((resolve,reject)=>pbkdf2(password,salt,ITERATIONS,32,'sha256',(error,key)=>error?reject(error):resolve(key.toString('hex'))));
}
function emailAddress(value) {
  const email=typeof value==='string'?value.trim().toLowerCase():'';
  require(email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),'Enter a valid email address.');return email;
}
function passwordValue(value) {require(typeof value==='string'&&value.length>=15&&value.length<=128,'Use a password between 15 and 128 characters.');return value;}
function workspaceName(value) {const name=typeof value==='string'?value.trim():'';require(name.length>=1&&name.length<=60&&!/[\x00-\x1f]/.test(name),'Name your workspace using 1–60 characters.');return name;}

export class AccountDirectory {
  constructor(ctx,env) {
    this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;this.tail=Promise.resolve();
    this.sql.exec('CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, created REAL NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS workspaces (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, name TEXT NOT NULL, created REAL NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS account_sessions (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, workspace_id TEXT, expires REAL NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS account_rates (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires REAL NOT NULL)');
  }
  rows(query,...args) {return [...this.sql.exec(query,...args)];}
  one(query,...args) {return this.rows(query,...args)[0];}
  async fetch(request) {
    try {
      const url=validateOrigin(request,this.env),post=request.method==='POST';
      require(post||request.method==='GET','Method not allowed.',405);
      if(post)require(request.headers.get('X-Relay-Request')==='1','Request header required.',403);
      const body=post?await readBody(request,16000):{};
      const task=this.tail.then(()=>this.route(request,url,body,post));this.tail=task.catch(()=>{});
      return await task;
    }catch(error){return failure(error);}
  }
  rate(key,limit) {
    this.sql.exec('DELETE FROM account_rates WHERE expires <= ?',now());
    key=digest(key);const row=this.one('SELECT * FROM account_rates WHERE key = ?',key);
    require(!row||row.count<limit,'Too many attempts. Try again in 15 minutes.',429);
    require(row||this.one('SELECT COUNT(*) AS n FROM account_rates').n<4096,'Sign-in is busy. Try again later.',429);
    this.sql.exec('INSERT INTO account_rates VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1',key,now()+900);
  }
  session(request) {
    const cookie=(request.headers.get('Cookie')||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('rynlo_account='));
    const value=cookie?.slice(14)||'';
    require(/^[A-Za-z0-9_-]{50,100}$/.test(value),'Sign in to your Rynlo account.',401);
    const row=this.one('SELECT * FROM account_sessions WHERE hash = ? AND expires > ?',digest(value),now());
    require(row,'Your session ended. Please sign in again.',401);return row;
  }
  cookie(value,url,maxAge=SESSION_SECONDS) {return `rynlo_account=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${url.protocol==='https:'?'; Secure':''}`;}
  issue(account,url) {
    this.sql.exec('DELETE FROM account_sessions WHERE expires <= ?',now());
    // Limit active devices per account without retaining unbounded session rows.
    const sessions=this.rows('SELECT hash FROM account_sessions WHERE account_id = ? ORDER BY expires DESC',account.id);
    for(const old of sessions.slice(19))this.sql.exec('DELETE FROM account_sessions WHERE hash = ?',old.hash);
    const value=token(40),workspace=this.one('SELECT id FROM workspaces WHERE account_id = ? ORDER BY created LIMIT 1',account.id);
    this.sql.exec('INSERT INTO account_sessions VALUES (?,?,?,?)',digest(value),account.id,workspace?.id||null,now()+SESSION_SECONDS);
    return json({ok:true},200,{'Set-Cookie':this.cookie(value,url)});
  }
  profile(session) {
    const account=this.one('SELECT id,email FROM accounts WHERE id = ?',session.account_id);
    const workspaces=this.rows('SELECT id,name FROM workspaces WHERE account_id = ? ORDER BY created',account.id);
    return {account,workspaces,active_workspace:session.workspace_id,preview:true};
  }
  async route(request,url,data,post) {
    const path=url.pathname;
    if(path==='/health')return json({ok:true,mode:'account-preview'});
    if(path==='/api/connect/info'&&!post)return json({accounts:true,device_approval:false,preview:true});
    if(['/api/account/signup','/api/account/login'].includes(path)&&post) {
      this.rate('ip:'+(request.headers.get('CF-Connecting-IP')||'local'),30);
      const email=emailAddress(data.email),password=passwordValue(data.password);
      this.rate('email:'+email,10);
      const existing=this.one('SELECT * FROM accounts WHERE email = ?',email);
      if(path.endsWith('/signup')) {
        // Hash even on duplicate registration to avoid a fast existence timing signal.
        const salt=randomBytes(16).toString('hex'),hash=await passwordHash(password,salt);
        require(!existing,'Unable to create this account. Try signing in instead.',409);
        const account={id:uid(),email};
        this.sql.exec('INSERT INTO accounts VALUES (?,?,?,?,?)',account.id,email,salt,hash,now());
        return this.issue(account,url);
      }
      const hash=await passwordHash(password,existing?.salt||'00000000000000000000000000000000');
      require(existing&&same(hash,existing.password_hash),'Email or password is incorrect.',401);
      return this.issue(existing,url);
    }
    const session=this.session(request);
    if(path==='/api/account/me'&&!post)return json(this.profile(session));
    if(path==='/api/logout'&&post) {
      this.sql.exec('DELETE FROM account_sessions WHERE hash = ?',session.hash);
      return json({ok:true},200,{'Set-Cookie':this.cookie('',url,0)});
    }
    if(path==='/api/account/workspaces'&&post) {
      const name=workspaceName(data.name);
      require(this.one('SELECT COUNT(*) AS n FROM workspaces WHERE account_id = ?',session.account_id).n<20,'You can create up to 20 workspaces in this preview.',409);
      const id=uid();
      this.ctx.storage.transactionSync(()=>{
        this.sql.exec('INSERT INTO workspaces VALUES (?,?,?,?)',id,session.account_id,name,now());
        this.sql.exec('UPDATE account_sessions SET workspace_id = ? WHERE hash = ?',id,session.hash);
      });
      return json({workspace:{id,name}},201);
    }
    if(path==='/api/account/switch'&&post) {
      require(typeof data.id==='string'&&this.one('SELECT id FROM workspaces WHERE id = ? AND account_id = ?',data.id,session.account_id),'Workspace not found.',404);
      this.sql.exec('UPDATE account_sessions SET workspace_id = ? WHERE hash = ?',data.id,session.hash);return json({ok:true});
    }
    // Account mode deliberately has no owner-token, unauthenticated device-pairing,
    // shared provider secrets, or cross-workspace approval endpoints.
    require(!/^\/api\/(account|login|connect|phone|pair|agent)(\/|-|$)/.test(path),'Use your Rynlo account to connect. PC linking is not enabled in this account preview.',409);
    require(session.workspace_id,'Create a workspace to continue.',409);
    if(post)require(request.headers.get('X-Rynlo-Workspace')===session.workspace_id,'Your active workspace changed. Refresh before trying again.',409);
    const workspace=this.one('SELECT id,name FROM workspaces WHERE id = ? AND account_id = ?',session.workspace_id,session.account_id);
    require(workspace,'Workspace not found.',404);
    const internalSession=mac('session:'+session.hash+':'+workspace.id,this.env);
    const headers=new Headers(request.headers);headers.delete('Authorization');headers.delete('Cookie');
    headers.set('X-Rynlo-Ticket',signTicket(internalSession,session.expires,this.env));
    const forwarded=new Request(request.url,{method:request.method,headers,body:post?JSON.stringify(data):undefined});
    const id=this.env.RELAY_HUB.idFromName('workspace:'+workspace.id);
    const response=await this.env.RELAY_HUB.get(id).fetch(forwarded);
    if(path==='/api/state'&&response.ok) {
      const state=await response.json();return json({...state,phone_pairing:false,account_workspace:workspace,account_email:this.profile(session).account.email,account_mode:true});
    }
    const safeHeaders=new Headers(response.headers);safeHeaders.delete('Set-Cookie');return new Response(response.body,{status:response.status,headers:safeHeaders});
  }
}
