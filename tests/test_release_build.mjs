import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {stampRelease} from '../cloudflare/scripts/stamp-release.mjs';
test('release stamp binds HTML, all script/style URLs and manifest to one build',()=>{
 const base=resolve(tmpdir()),root=mkdtempSync(join(base,'rynlo-release-'));
 try{
  mkdirSync(join(root,'web'));
  writeFileSync(join(root,'web/index.html'),'<meta name="rynlo-release" content="old"><script src="/app.js?v=old"></script><script src="/updates.js"></script><link href="/style.css?v=old"><a href="/icon.svg">Icon</a>');
  stampRelease(root,'test-commit');
  const html=readFileSync(join(root,'web/index.html'),'utf8'),release=JSON.parse(readFileSync(join(root,'web/release.json')));
  assert.equal(release.id,'test-commit');assert.ok(Date.parse(release.builtAt));
  assert.match(html,/content="test-commit"/);assert.match(html,/app.js\?v=test-commit/);
  assert.match(html,/updates.js\?v=test-commit/);assert.match(html,/style.css\?v=test-commit/);assert.match(html,/href="\/icon.svg"/);
  stampRelease(root,'rollback-1');assert.ok(!readFileSync(join(root,'web/index.html'),'utf8').includes('test-commit'));
  assert.throws(()=>stampRelease(root,'"><script>'),/Release ID/);
 }finally{
  if(!root.startsWith(base+sep)||!root.split(sep).at(-1).startsWith('rynlo-release-'))throw Error('Unsafe test cleanup path');
  rmSync(root,{recursive:true});
 }
});
