import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
// Los avisos y tarjetas del panel y de las páginas públicas usan borde completo:
// una barra de color en un solo lado de una caja redondeada es un patrón gastado.
const root=new URL('../src/app/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
const files=[];(function walk(dir){for(const name of readdirSync(dir)){const path=join(dir,name);if(statSync(path).isDirectory())walk(path);else if(name.endsWith('.module.css'))files.push(path);}})(decodeURIComponent(root));
test('ninguna caja redondeada de los módulos de estilo lleva barra lateral de color',()=>{
 assert.ok(files.length>40);
 const found=[];
 for(const file of files)for(const rule of readFileSync(file,'utf8').match(/[^{}]+\{[^{}]*\}/g)||[]){
  const body=rule.slice(rule.indexOf('{'));
  if(/border-left:\s*[3-9]px solid/.test(body)&&/border-radius:/.test(body))found.push(file.split(/src[\\/]app[\\/]/)[1]+' → '+rule.slice(0,60).trim());
 }
 assert.deepEqual(found,[]);
});
test('las transiciones heredadas no usan rebote',()=>{
 assert.doesNotMatch(readFileSync(join(decodeURIComponent(root),'globals.css'),'utf8'),/cubic-bezier\([^)]*,\s*1\.[1-9]/);
});
