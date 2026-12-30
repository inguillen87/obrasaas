import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('the demo and the account offer a keyboard link to the content',()=>{
 const demo=read('src/app/demo/demo-client.js'),account=read('src/app/(identity)/layout.js');
 assert.match(demo,/<a className=\{styles\.skipLink\} href="#demo-contenido">Ir al contenido<\/a>/);
 assert.match(demo,/id="demo-contenido" tabIndex=\{-1\}/);
 assert.match(account,/<a className=\{styles\.skipLink\} href="#contenido-cuenta">Ir al contenido<\/a>/);
 assert.match(account,/<main id="contenido-cuenta" tabIndex=\{-1\}/);
 for(const css of [read('src/app/demo/demo.module.css'),read('src/app/(identity)/identity.module.css')]){
  assert.match(css,/\.skipLink\{position:fixed[^}]*transform:translateY\(-200%\)\}\.skipLink:focus\{transform:translateY\(0\)/);
 }
});
