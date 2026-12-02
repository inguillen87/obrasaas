import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {loadBindings,transform} from 'next/dist/build/swc/index.js';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const require=createRequire(import.meta.url);
const source=readFileSync(new URL('../src/app/(identity)/cuenta/workspace-client.js',import.meta.url),'utf8');
const bell=source.slice(source.indexOf('const identityNotices='),source.indexOf('export function AccountWorkspace'));
await loadBindings();
const compiled=await transform("import {useRef} from 'react';import {ArrowUpRight,Bell} from 'lucide-react';const styles={};"+bell+'\nexport {IdentityNotificationBell};',{
 filename:'workspace-client.js',jsc:{parser:{syntax:'ecmascript',jsx:true},target:'es2022',transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'},
});
const container={exports:{}};
new Function('module','exports','require',compiled.code)(container,container.exports,require);
const {workspaceIdentityNotification,IdentityNotificationBell}=container.exports;
const context={scope:'a'.repeat(64),projectId:'obra-a',observationEpoch:2};
const confirmed={...context,state:'CONFIRMED',ownStatus:'PENDING_REVIEW',reviewCount:3,partial:false};
const project=(input,canReview=true)=>workspaceIdentityNotification(input,context.scope,context.projectId,2,canReview);
const render=(snapshot,open=true)=>renderToStaticMarkup(React.createElement(IdentityNotificationBell,{snapshot,open,projectName:'Obra A',onToggle(){}}));

test('notifications accept only the current scope, worksite and observation and retain no nominal or private fields',()=>{
 for(const wrong of [{scope:'b'.repeat(64)},{projectId:'obra-b'},{observationEpoch:1},{state:'OTHER'}])assert.equal(project({...confirmed,...wrong}),null);
 const clean=project({...confirmed,name:'Nombre privado',detail:'Dato privado',foto:'blob:privado'});
 assert.deepEqual(clean,{state:'CONFIRMED',ownStatus:'PENDING_REVIEW',reviewCount:3,partial:false});
 assert.equal(project(confirmed,false).reviewCount,null);
 for(const override of [{reviewCount:-1},{reviewCount:'5'},{reviewCount:2.5},{partial:'true'}])assert.equal(project({...confirmed,...override}).reviewCount,null);
});
test('unconfirmed uploads, rejected frames, partial observations and absent observations have distinct visible messages',()=>{
 assert.doesNotMatch(render(null),/Sin avisos|0 pendientes/);
 assert.match(render(project({...confirmed,state:'UNCONFIRMED'})),/todavía no tiene confirmación/);
 for(const [code,label] of [['FRONT','frente del documento'],['BACK','dorso del documento'],['SELFIE','selfie']]){
  const html=render(project({...confirmed,state:'RETAKE_'+code}));
  assert.ok(html.includes(label));assert.match(html,/Corregir fotografía/);assert.match(html,/todavía no se guardó/);
  assert.doesNotMatch(html,/3 presentaciones|pendiente de revisión/);
 }
 const partial=render(project({...confirmed,partial:true}));
 assert.match(partial,/Al menos 3 presentaciones pendientes/);assert.match(partial,/al menos 3 pendientes/);
 const emptyPartial=render(project({...confirmed,ownStatus:null,reviewCount:0,partial:true}));
 assert.match(emptyPartial,/Quedan fichas por consultar/);assert.doesNotMatch(emptyPartial,/Sin avisos/);
 assert.match(render(project({...confirmed,state:'UNAVAILABLE'})),/No pudimos consultar/);
});
test('the accessible workspace bell controls its disclosure and links directly to the native identity destination',()=>{
 const closed=render(project(confirmed),false);
 assert.match(closed,/aria-expanded="false"/);assert.match(closed,/aria-controls="workspace-identity-notices"/);
 assert.match(closed,/<section[^>]* hidden=""/);assert.match(render(project(confirmed)),/href="#participant-title"/);
 assert.match(source,/onKeyDown=[\s\S]*?event\.key==='Escape'/);
 assert.equal((source.match(/onIdentityNotification=\{identityObserved\}/g)||[]).length,2,'Include both participant-only and operational workspace entry points');
});
