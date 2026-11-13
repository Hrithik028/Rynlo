import { Problem, require } from './utils.js';
const SECURITY={
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
export function secure(response){const headers=new Headers(response.headers);for(const [key,value] of Object.entries(SECURITY))headers.set(key,value);return new Response(response.body,{status:response.status,statusText:response.statusText,headers});}
export function json(data,status=200,headers={}){return secure(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8',...headers}}));}
export function failure(error){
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
export async function readBody(request,limit){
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
