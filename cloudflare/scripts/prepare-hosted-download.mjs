// Preserve the published installer; never publish an untested local native build.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const origin=new URL(config.vars.RELAY_PUBLIC_URL);
if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password)throw Error('Invalid public hub origin.');
async function get(path){
 const response=await fetch(new URL(path,origin),{redirect:'error',signal:AbortSignal.timeout(60000)});
 if(!response.ok)throw Error('Published phone download is unavailable ('+response.status+'). Deployment stopped.');
 return response;
}
const metadata=await (await get('/downloads/android-release.json')).json();
if(!/^(?:rynlo|relay)-android-\d+\.\d+\.\d+\.apk$/.test(metadata.file)||!Number.isSafeInteger(metadata.bytes)||metadata.bytes<=0||metadata.bytes>100000000||!/^[a-f0-9]{64}$/.test(metadata.sha256)||!/^\d+\.\d+\.\d+$/.test(metadata.version))throw Error('Invalid published APK metadata.');
if(!metadata.file.endsWith('-'+metadata.version+'.apk'))throw Error('Published APK version mismatch.');
const bytes=Buffer.from(await (await get('/downloads/'+metadata.file)).arrayBuffer());
if(bytes.length!==metadata.bytes||createHash('sha256').update(bytes).digest('hex')!==metadata.sha256)throw Error('Published APK checksum mismatch. Deployment stopped.');
const directory=new URL('../../web/downloads/',import.meta.url);mkdirSync(directory,{recursive:true});
writeFileSync(new URL(metadata.file,directory),bytes);
writeFileSync(new URL('android-release.json',directory),JSON.stringify(metadata,null,2)+'\n');
console.log('Preserved published Android download '+metadata.version+' with verified SHA-256.');

const installPath=new URL('../../web/install.js',import.meta.url);
let install=readFileSync(installPath,'utf8');
if(!/const RELAY_ANDROID_PATH='[^']+';/.test(install)||!/<small>v\d+\.\d+\.\d+ · Android/.test(install))throw Error('Phone download UI marker is missing.');
install=install.replace(/const RELAY_ANDROID_PATH='[^']+';/,"const RELAY_ANDROID_PATH='/downloads/"+metadata.file+"';");
install=install.replace(/<small>v\d+\.\d+\.\d+ · Android/,'<small>v'+metadata.version+' · Android');
writeFileSync(installPath,install);
