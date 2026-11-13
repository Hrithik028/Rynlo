import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const expected=process.env.GITHUB_SHA;
if(!/^[a-f0-9]{40}$/.test(expected||''))throw Error('Expected Git commit is missing.');
for(let attempt=0;attempt<6;attempt++){
 try{
  const response=await fetch(config.vars.RELAY_PUBLIC_URL+'/release.json',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(response.ok&&(await response.json()).id===expected){console.log('Live hub serves commit '+expected);process.exit(0);}
 }catch{}
 await new Promise(resolve=>setTimeout(resolve,5000));
}
throw Error('Deployment was sent but the live release could not be verified. Inspect Cloudflare before retrying.');
