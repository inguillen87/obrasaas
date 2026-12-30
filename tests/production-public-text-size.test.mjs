import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const read=path=>readFileSync(new URL('../src/app/'+path,import.meta.url),'utf8');
// Piso de legibilidad en la portada y la demo: ningún texto por debajo de 11 px.
test('la portada, su teléfono de ejemplo y la demo no declaran texto menor a 11 px',()=>{
 for(const file of ['page.module.css','landing-phone-scene.module.css','demo/demo.module.css']){
  const small=[...read(file).matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map(match=>Number(match[1])).filter(size=>size<11);
  assert.deepEqual(small,[],file);
 }
});
test('el rótulo de sección de la portada alcanza contraste AA sobre su fondo',()=>{
 const color=/\.sectionKicker\{color:(#[0-9a-f]{6});/.exec(read('page.module.css'))[1];
 const luminance=hex=>{const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
 const a=luminance(color),b=luminance('#e1e1dc');assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5);
});
test('títulos equilibrados y párrafos sin palabra suelta al final',()=>{
 const globals=read('globals.css');assert.match(globals,/h1, h2, h3, h4 \{ text-wrap: balance; \}/);assert.match(globals,/p, li, dd, figcaption \{ text-wrap: pretty; \}/);
});
test('el panel de la cuenta tampoco declara texto menor a 11 px',()=>{
 const dir=new URL('../src/app/(identity)/cuenta/',import.meta.url),files=readdirSync(dir).filter(name=>name.endsWith('.css'));assert.ok(files.length>25);
 for(const name of files){
  const css=readFileSync(new URL(name,dir),'utf8'),small=[...css.matchAll(/font-size:(\d*\.?\d+)(px|rem)/g)].map(match=>Number(match[1])*(match[2]==='rem'?16:1)).filter(size=>size<11);
  assert.deepEqual(small,[],name);
 }
});

