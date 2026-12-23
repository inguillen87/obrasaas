import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
// Las empresas y sus equipos no ven qué servicios usa la plataforma. Se revisan
// los textos de pantalla; los nombres internos en código quedan permitidos.
const root=new URL('../src/app/',import.meta.url),cuenta=new URL('(identity)/cuenta/',root);
const files=[...readdirSync(cuenta).filter(name=>/\.(js|mjs)$/.test(name)).map(name=>new URL(name,cuenta)),...['manual/page.js','privacidad/page.js','eliminacion-datos/page.js'].map(name=>new URL(name,root))];
test('ningún texto de pantalla nombra proveedores de cuentas, IA, base de datos o alojamiento',()=>{
 const found=[];
 for(const file of files){
  const source=readFileSync(file,'utf8').split('\n').filter(line=>!/^\s*(\/\/|\*|\/\*|import\b)/.test(line)).join('\n');
  for(const match of source.matchAll(/(?:[a-záéíóúñ,]\s|>|<strong>)(Clerk|OpenAI|Anthropic|Neon|Vercel|Hugging Face)(?=[\s.,;:<'"])/g))found.push(file.pathname.split('/').pop()+': '+source.slice(Math.max(0,match.index-40),match.index+30).replace(/\n/g,' '));
 }
 assert.deepEqual(found,[]);
});
