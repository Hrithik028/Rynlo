import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const metadata=JSON.parse(readFileSync(new URL('../../web/downloads/android-release.json',import.meta.url),'utf8'));
const bytes=readFileSync(new URL('../../web/downloads/'+metadata.file,import.meta.url));
if(bytes.length!==metadata.bytes||createHash('sha256').update(bytes).digest('hex')!==metadata.sha256)throw new Error('Android download does not match the verified release. Run Prepare-PhoneDownload.ps1.');
console.log('Android download matches verified release '+metadata.version+'.');
