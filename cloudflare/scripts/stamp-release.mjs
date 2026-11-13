import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
export function stampRelease(root,id){
 if(!/^[A-Za-z0-9._-]{1,80}$/.test(id))throw Error('Release ID must contain 1–80 letters, numbers, dots, underscores or hyphens.');
 const htmlPath=resolve(root,'web/index.html');
 let html=readFileSync(htmlPath,'utf8');
 if(!/<meta name="rynlo-release" content="[^"]*">/.test(html))throw Error('Missing release marker.');
 html=html.replace(/<meta name="rynlo-release" content="[^"]*">/,'<meta name="rynlo-release" content="'+id+'">');
 html=html.replace(/(src|href)="(\/[^"?]+\.(?:js|css))(?:\?[^"]*)?"/g,(_,attribute,path)=>attribute+'="'+path+'?v='+id+'"');
 writeFileSync(htmlPath,html);
 writeFileSync(resolve(root,'web/release.json'),JSON.stringify({id,builtAt:new Date().toISOString()},null,2)+'\n');
 return id;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 if(args.length&&!(args.length===2&&args[0]==='--id'))throw Error('Usage: node cloudflare/scripts/stamp-release.mjs [--id local-demo-2]');
 const id=args[1]||process.env.GITHUB_SHA||('local-'+Date.now());
 console.log('Prepared web build '+stampRelease(fileURLToPath(new URL('../../',import.meta.url)),id));
}
