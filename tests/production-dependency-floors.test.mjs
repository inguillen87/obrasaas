import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// Pisos de seguridad revisados para dependencias de ejecución que no tienen un override propio.
const lock=JSON.parse(readFileSync(new URL('../package-lock.json',import.meta.url),'utf8'));
const parts=value=>{assert.match(value,/^\d+\.\d+\.\d+$/,'Use a reviewed exact stable version');return value.split('.').map(Number);};
const atLeast=(value,minimum)=>{const current=parts(value),required=parts(minimum);for(let index=0;index<3;index++)if(current[index]!==required[index])return current[index]>required[index];return true;};
const nodes=name=>Object.entries(lock.packages).filter(([path])=>path.endsWith('node_modules/'+name));

test('every resolved ws node satisfies the reviewed security floor',()=>{
 const installed=nodes('ws');assert.ok(installed.length>0);
 for(const [path,metadata] of installed)assert.ok(atLeast(metadata.version,'8.23.4'),path);
});
test('runtime semver 7 nodes satisfy the reviewed security floor',()=>{
 const runtime=nodes('semver').filter(([,metadata])=>metadata.dev!==true&&parts(metadata.version)[0]===7);
 for(const [path,metadata] of runtime)assert.ok(atLeast(metadata.version,'7.8.6'),path);
});
test('reviewed overrides stay exact and are the versions actually resolved',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
 for(const name of ['dompurify','mysql2']){
  const pinned=manifest.overrides[name];parts(pinned);
  const installed=nodes(name);assert.ok(installed.length>0);
  for(const [path,metadata] of installed)assert.equal(metadata.version,pinned,path);
 }
});
