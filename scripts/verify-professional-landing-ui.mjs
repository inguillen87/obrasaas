import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import path from 'node:path';
import puppeteer from 'puppeteer';

assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV,'Local UI evidence only');
const root=process.cwd(),parent=path.join(root,'.vercel'),output=path.join(parent,'professional-landing-evidence');
mkdirSync(output,{recursive:true});
const fixture=mkdtempSync(path.join(parent,'professional-landing-ui-')),app=path.join(fixture,'app');
const files=['src/app/public-site-metadata.mjs','src/app/page.js','src/app/page.module.css','src/app/landing-interactions.js','src/app/landing-phone-scene.js','src/app/landing-phone-scene.module.css','src/app/layout.js','src/app/globals.css','src/app/brand/brand-logo.js','src/app/brand/brand-logo.module.css','src/app/brand/brand-geometry.js'];
const fontSources=JSON.parse(readFileSync(path.join(root,'src/app/fonts/sources.json'),'utf8'));
files.push('src/app/fonts/sources.json',...fontSources.assets.flatMap(asset=>['src/app/fonts/'+asset.path,'src/app/fonts/'+asset.license.path]));
const mediaFiles=['obra-vista-amplia.webp','obra-registro-evidencia.webp','obra-entrega-materiales.webp','obrasaas-15s.mp4','obrasaas-15s-poster.webp','obrasaas-15s-es-AR.vtt'];
for(const source of files){const target=path.join(app,source.replace('src/app/',''));mkdirSync(path.dirname(target),{recursive:true});copyFileSync(path.join(root,source),target);assert.deepEqual(readFileSync(path.join(root,source)),readFileSync(target));}
for(const asset of mediaFiles){const target=path.join(fixture,'public/media/launch',asset);mkdirSync(path.dirname(target),{recursive:true});copyFileSync(path.join(root,'public/media/launch',asset),target);assert.deepEqual(readFileSync(path.join(root,'public/media/launch',asset)),readFileSync(target));}
writeFileSync(path.join(fixture,'package.json'),JSON.stringify({private:true}));
writeFileSync(path.join(fixture,'next.config.mjs'),`export default {devIndicators:false,turbopack:{root:${JSON.stringify(root)}}};`);
mkdirSync(path.join(app,'phone-lifecycle'),{recursive:true});
writeFileSync(path.join(app,'phone-lifecycle/page.js'),`'use client';import {useState} from 'react';import {LandingPhoneScene} from '../landing-phone-scene';export default function Page(){const [show,setShow]=useState(true);return <main style={{maxWidth:450,margin:'auto',padding:24,background:'#0c2030'}}><button onClick={()=>setShow(false)}>Desmontar escena</button>{show&&<LandingPhoneScene/>}</main>;}`);
const port=3136,origin='http://127.0.0.1:'+port;
const server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',fixture,'--webpack','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
let log='',browser;for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{log=(log+data).slice(-14000);});
const checks=[],errors=[],mutations=[],unsolicitedVideo=[],blockedExternal=[],widths=[320,390,768,1280,1440];
const legal=['ObraSaaS, un producto de Inmovar LATAM','Ing. Marcelo Ariel Guillén Alba · Fundador','Arq. María Victoria Schiaffino · Socia','Titular: GUILLEN ALBA, MARCELO ARIEL','Nombre registrado en ARCA: GUILLEN MARCELO ARIEL'];
const sourceManifest=files.map(file=>({path:file,sha256:createHash('sha256').update(readFileSync(path.join(root,file))).digest('hex')}));
const mediaManifest=mediaFiles.map(file=>({path:'public/media/launch/'+file,sha256:createHash('sha256').update(readFileSync(path.join(root,'public/media/launch',file))).digest('hex')}));
const harnessSha256=createHash('sha256').update(readFileSync(new URL(import.meta.url))).digest('hex');
const wait=(page,fn,...args)=>page.waitForFunction(fn,{polling:100},...args);
const legacyRoutes=['/pricing','/api-docs','/onboarding','/dashboard','/bim','/portal','/marketplace','/superadmin'];
async function canonicalNavigation(page){
 // Inspect every rendered link, including the closed mobile menu and server-only
 // fallback. Presentation must not expose legacy promises or internal entrypoints.
 const paths=await page.$$eval('a[href]',links=>links.map(link=>decodeURIComponent(new URL(link.href).pathname).replace(/\/+$/,'')));
 const legacy=paths.filter(route=>legacyRoutes.some(prefix=>route===prefix||route.startsWith(prefix+'/')));
 assert.deepEqual(legacy,[],'Public landing links to a legacy route');
}
async function geometry(page){return page.evaluate(requestedWidth=>{
 const visible=element=>{const closed=element.closest('details:not([open])');if(closed&&!element.closest('summary'))return false;const r=element.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(element).visibility!=='hidden';};
 const main=document.querySelector('main'),h1=main.querySelector('h1'),targets=[...document.querySelectorAll('a,summary,button')].filter(visible).map(element=>({label:(element.getAttribute('aria-label')||element.textContent).trim().slice(0,80),height:Math.round(element.getBoundingClientRect().height),fontSize:parseFloat(getComputedStyle(element).fontSize),phoneControl:Boolean(element.closest('[data-phone-scene]'))}));
 const overflow=[...document.querySelectorAll('main *,header *,footer *')].filter(element=>visible(element)&&!element.closest('svg')).map(element=>({element:element.tagName,label:element.textContent.trim().slice(0,45),rect:element.getBoundingClientRect()})).filter(({rect})=>rect.left<-.6||rect.right>requestedWidth+.6).map(({element,label})=>({element,label}));
 return {documentOverflow:document.documentElement.scrollWidth>requestedWidth,overflow,targets,heroOpacity:getComputedStyle(h1).opacity,heroVisible:h1.getBoundingClientRect().height>0,headline:h1.textContent,exampleLabels:[...document.querySelectorAll('[data-landing-example]')].map(example=>({kind:example.dataset.landingExample,visibleLabel:/Ejemplo ilustrativo|Conversación de ejemplo/.test(example.textContent)})),activeAnimations:document.getAnimations().filter(animation=>animation.playState==='running'&&animation.effect?.target?.closest?.('main')).length};
 },page.viewport().width);}
async function phoneSceneChecks(browser){
 // The hero is a guided, tappable walk-through: it advances on its own while it
 // is visible, hands control to the visitor on the first tap and never resumes
 // by itself after the page is hidden, scrolled away or asked to reduce motion.
 const page=await browser.newPage(),apiRequests=[],mediaRequests=[];page.on('pageerror',error=>errors.push(error.message));
 await page.setViewport({width:390,height:1000});await page.setBypassServiceWorker(true);await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
 await page.evaluateOnNewDocument(()=>{
  const schedule=window.setTimeout,cancel=window.clearTimeout;window.__landingSceneTimers=new Set();window.__landingPermissionCalls=[];
  window.setTimeout=function(callback,delay,...args){if(typeof callback!=='function'||callback.name!=='advanceLandingScene')return schedule(callback,delay,...args);let handle;handle=schedule(()=>{window.__landingSceneTimers.delete(handle);callback(...args);},delay);window.__landingSceneTimers.add(handle);return handle;};
  window.clearTimeout=function(handle){window.__landingSceneTimers.delete(handle);return cancel(handle);};
  if(navigator.geolocation)navigator.geolocation.getCurrentPosition=()=>window.__landingPermissionCalls.push('geolocation');
  if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{window.__landingPermissionCalls.push('microphone-camera');throw Error('Landing must not request media');};
 });
 await page.setRequestInterception(true);page.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){blockedExternal.push(url.origin);void request.abort();return;}if(url.pathname.startsWith('/api/')){apiRequests.push({method:request.method(),path:url.pathname});void request.abort();return;}if(/\.(mp4|ogg|mp3|wav|m4a)$/.test(url.pathname))mediaRequests.push(url.pathname);if(!['GET','HEAD','OPTIONS'].includes(request.method())){mutations.push({method:request.method(),path:url.pathname});void request.abort();}else void request.continue();});
 const state=()=>page.$eval('[data-phone-scene]',node=>({scene:node.dataset.phoneScene,auto:node.dataset.phoneAuto,inView:node.dataset.phoneInView,count:Number(node.dataset.phoneCount),typing:node.dataset.phoneTyping,last:node.dataset.phoneLast,progress:node.querySelector('[data-office-progress]').textContent.trim(),stock:node.querySelector('[data-office-stock]').textContent.trim(),pending:[...node.querySelectorAll('[data-office-pending]')].map(item=>item.dataset.officePending)}));
 const timers=()=>page.evaluate(()=>window.__landingSceneTimers.size);
 const running=()=>page.$eval('[data-phone-scene]',node=>node.getAnimations({subtree:true}).filter(animation=>animation.playState==='running').length);
 const visible=async()=>{await page.$eval('[data-phone-scene]',node=>node.scrollIntoView({block:'center'}));await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneInView==='true');};
 const settled=()=>wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneTyping==='false');
 const automatic=async()=>{await press('Ver la demo automática');await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneAuto==='true'&&window.__landingSceneTimers.size===1);};
 const stable=async()=>{const before=await state();await new Promise(resolve=>setTimeout(resolve,2700));assert.deepEqual(await state(),before);return before;};
 async function press(label){await page.evaluate(label=>{const button=[...document.querySelectorAll('[data-phone-scene] button')].find(node=>node.textContent.trim()===label);if(!button)throw Error('Phone control missing '+label);button.click();},label);}
 try{
  await page.goto(origin,{waitUntil:'networkidle0',timeout:90000});assert.equal((await state()).scene,'journey','Initial phone example must show the workday circuit');await visible();
  await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneAuto==='true');await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneLast==='entrada');assert.ok((await state()).count>=3,'The automatic walk-through must add the visitor message and its reply');checks.push({phone:'automatic-walk-through-starts-in-view'});
  await settled();await press('Enviar foto');assert.equal((await state()).auto,'false','A tap must hand control to the visitor');await settled();assert.equal(await timers(),0);assert.equal((await state()).last,'foto');
  await press('Informar avance');await settled();let current=await state();assert.deepEqual(current.pending,['avance']);assert.equal(current.progress,'0 %','Progress must wait for the responsible decision');
  await page.click('[data-office-pending="avance"] button');current=await state();assert.deepEqual(current.pending,[]);assert.equal(current.progress,'25 %');assert.equal(current.last,'okavance');
  await press('Usé materiales');await settled();current=await state();assert.deepEqual(current.pending,['material']);assert.equal(current.stock,'20','Stock must wait for the responsible decision');
  await page.click('[data-office-pending="material"] button');current=await state();assert.equal(current.stock,'17');assert.equal(await timers(),0);await stable();
  await page.setViewport({width:390,height:1500});await page.$eval('[data-phone-scene]',node=>scrollTo(0,node.getBoundingClientRect().top+scrollY-document.querySelector('header').getBoundingClientRect().height-16));await page.screenshot({path:path.join(output,'phone-demo-390.png'),fullPage:false});await page.setViewport({width:390,height:1000});checks.push({phone:'visitor-controls-report-and-office-approval',timersAfterControl:0,noAutomaticResume:true});
  await visible();await automatic();const tab=await browser.newPage();await tab.bringToFront();await wait(page,()=>document.hidden);await wait(page,()=>window.__landingSceneTimers.size===0);await stable();await page.bringToFront();await wait(page,()=>!document.hidden);assert.equal((await state()).auto,'false');assert.equal(await timers(),0);await tab.close();checks.push({phone:'actual-hidden-document-cancels-timer-without-auto-resume'});
  await visible();await automatic();await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneInView==='false'&&window.__landingSceneTimers.size===0);await stable();await visible();assert.equal((await state()).auto,'false');assert.equal(await timers(),0);checks.push({phone:'outside-viewport-cancels-timer-without-auto-resume'});
  await automatic();await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await wait(page,()=>window.__landingSceneTimers.size===0);assert.equal((await state()).auto,'false');checks.push({phone:'pagehide-cancels-sequence'});
  await automatic();await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);await wait(page,()=>document.querySelector('[data-phone-scene]').dataset.phoneAuto==='false'&&window.__landingSceneTimers.size===0);await wait(page,()=>document.querySelector('[data-phone-scene]').getAnimations({subtree:true}).every(animation=>animation.playState!=='running'));
  await press('Fichar salida');current=await state();assert.equal(current.typing,'false','Reduced motion answers without a timed step');assert.equal(current.last,'salida');assert.equal(await timers(),0);assert.equal(await running(),0);assert.equal(await page.$eval('[data-phone-scene]',node=>[...node.querySelectorAll('button')].find(button=>button.textContent.trim()==='Movimiento reducido').disabled),true);checks.push({phone:'reduced-motion-instant-static-content-zero-timer'});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);await new Promise(resolve=>setTimeout(resolve,900));assert.equal((await state()).auto,'false');assert.equal(await timers(),0);
  await page.goto(origin+'/phone-lifecycle',{waitUntil:'networkidle0',timeout:90000});await visible();await wait(page,()=>window.__landingSceneTimers.size===1);await page.evaluate(()=>[...document.querySelectorAll('button')].find(node=>node.textContent==='Desmontar escena').click());await wait(page,()=>!document.querySelector('[data-phone-scene]')&&window.__landingSceneTimers.size===0);await new Promise(resolve=>setTimeout(resolve,2700));assert.equal(await timers(),0);checks.push({phone:'actual-component-unmount-cancels-active-timer'});
  assert.deepEqual(apiRequests,[]);assert.deepEqual(mediaRequests,[]);assert.deepEqual(await page.evaluate(()=>window.__landingPermissionCalls),[]);assert.deepEqual(errors,[]);assert.deepEqual(mutations,[]);checks.push({phone:'no-api-no-audio-no-permission-request'});
 }catch(error){await page.screenshot({path:path.join(output,'phone-failure-390.png'),fullPage:true}).catch(()=>{});throw error;}finally{await page.close();}
}
async function motionPreferenceChecks(browser){
 for(const width of [390,1280]){
  const page=await browser.newPage(),apiRequests=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setViewport({width,height:1000});await page.setBypassServiceWorker(true);await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);
  await page.evaluateOnNewDocument(()=>{
   const nativeAnimate=Element.prototype.animate;window.__landingPreferenceAnimations=[];
   Element.prototype.animate=function(keyframes,options){const target=this.closest('[data-landing-transition],[data-landing-example="worksite"] figure');if(target)window.__landingPreferenceAnimations.push({kind:target.dataset.landingTransition||'showcase'});return nativeAnimate.call(this,keyframes,options);};
   // Read actual rendered values before hydration; do not drive or replace Motion.
   const selectors={brand:'[data-landing-transition="brand"]',receipt:'[data-landing-transition="receipt"]',showcase:'[data-landing-example="worksite"] figure'},nodes=new WeakMap(),phases=[],preferenceChanges=[];
   let nextNode=0,frame=0,current=null;
   const read=kind=>{
    const node=document.querySelector(selectors[kind]);if(!node)return null;
    if(!nodes.has(node))nodes.set(node,++nextNode);
    const style=getComputedStyle(node),matrix=new DOMMatrixReadOnly(style.transform==='none'?undefined:style.transform);
    return {time:performance.now(),node:nodes.get(node),source:node.querySelector('img')?.getAttribute('src')||null,opacity:Number(style.opacity),transform:style.transform,matrix:Array.from(matrix.toFloat64Array()),x:matrix.m41,y:matrix.m42,identity:matrix.isIdentity,inlineOpacity:node.style.opacity,inlineTransform:node.style.transform};
   };
   const record=()=>{
    if(!current)return;
    current.frames++;
    for(const kind of Object.keys(selectors)){
     const state=read(kind),target=current.targets[kind];if(!state){target.missingFrames++;continue;}
     target.frames++;if(!target.first)target.first=state;
     const signature=JSON.stringify([state.node,state.source,state.opacity,state.transform,state.matrix,state.inlineOpacity,state.inlineTransform]);
     if(signature!==target.signature){if(target.samples.length<180)target.samples.push(state);else current.limitReached=true;target.signature=signature;}
     target.last=state;
    }
   };
   const tick=()=>{
    if(!current)return;
    if(current.frames>=1800||performance.now()-current.startedAt>=30000){current.limitReached=true;current.endedAt=performance.now();frame=0;return;}
    current.rafFrames++;record();frame=requestAnimationFrame(tick);
   };
   const stop=()=>{cancelAnimationFrame(frame);frame=0;if(current){record();current.endedAt=performance.now();}return current;};
   const start=name=>{
    stop();if(phases.length>=4)throw Error('DOM observation phase bound exceeded');
    current={name,startedAt:performance.now(),endedAt:null,frames:0,rafFrames:0,limitReached:false,targets:Object.fromEntries(Object.keys(selectors).map(kind=>[kind,{frames:0,missingFrames:0,first:null,last:null,samples:[],signature:null}]))};
    phases.push(current);record();frame=requestAnimationFrame(tick);return current;
   };
   const preference=matchMedia('(prefers-reduced-motion: reduce)');
   preference.addEventListener('change',event=>{
    if(preferenceChanges.length>=8){if(current)current.limitReached=true;return;}
    preferenceChanges.push({time:performance.now(),reduced:event.matches,phase:current?.name||null,brand:read('brand'),receipt:read('receipt'),showcase:read('showcase')});
   });
   window.__landingMotionDOM={phases,preferenceChanges,read,start,stop};start('normal');
  });
  await page.setRequestInterception(true);page.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){blockedExternal.push(url.origin);void request.abort();return;}if(url.pathname.startsWith('/api/')){apiRequests.push(url.pathname);void request.abort();return;}if(url.pathname.endsWith('.mp4'))unsolicitedVideo.push(url.pathname);if(!['GET','HEAD','OPTIONS'].includes(request.method())){mutations.push({method:request.method(),path:url.pathname});void request.abort();}else void request.continue();});
  const renderedImage=filename=>wait(page,name=>{const image=document.querySelector('[data-landing-example="worksite"] img');return image?.getAttribute('src').endsWith(name)&&image.complete&&image.naturalWidth>0&&image.naturalHeight>0;},filename);
  const settledPreference=async value=>{await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value}]);await wait(page,reduce=>matchMedia('(prefers-reduced-motion: reduce)').matches===reduce,value==='reduce');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));};
  const stopObservation=()=>page.evaluate(()=>window.__landingMotionDOM.stop());
  const startObservation=name=>page.evaluate(name=>window.__landingMotionDOM.start(name),name);
  const bounded=phase=>{assert.equal(phase.limitReached,false,'DOM observation bound exceeded '+width+' '+phase.name);assert.ok(phase.rafFrames>1,'DOM observation requires multiple rAF frames '+width+' '+phase.name);};
  const finalState=state=>state?.opacity===1&&state.transform==='none'&&state.identity;
  const intermediate=(state,min)=>state&&state.opacity>min&&state.opacity<.999;
  const progressed=(samples,min,translated=false)=>samples.some((sample,index)=>intermediate(sample,min)&&samples.slice(0,index).some(previous=>previous.node===sample.node&&intermediate(previous,min)&&sample.opacity>previous.opacity+.0001&&(!translated||previous.x>sample.x+.01)));
  const assertStatic=(phase,kind,expectedNode)=>{
   const target=phase.targets[kind];assert.equal(target.missingFrames,0,'Static DOM target disappeared '+width+' '+kind);assert.ok(target.frames>1&&target.first&&target.last,'Missing static DOM observations '+width+' '+kind);
   for(const state of [...target.samples,target.last]){assert.ok(finalState(state),'Reduced DOM state moved '+width+' '+kind);if(expectedNode)assert.equal(state.node,expectedNode,'Reduced motion replaced the observed figure');assert.equal(state.inlineOpacity,target.first.inlineOpacity,'Reduced inline opacity changed '+width+' '+kind);assert.equal(state.inlineTransform,target.first.inlineTransform,'Reduced inline transform changed '+width+' '+kind);}
  };
  try{
   await page.goto(origin,{waitUntil:'networkidle0',timeout:90000});await wait(page,()=>document.querySelector('[data-landing-transition="brand"]').dataset.landingTransitionState==='finished');
   const normalDOM=await stopObservation();bounded(normalDOM);
   const brand=normalDOM.targets.brand;assert.equal(brand.last?.node,brand.first?.node,'Normal brand target changed during observation '+width);assert.ok(brand.samples.some(sample=>intermediate(sample,.899)&&sample.x>.01),'Normal brand intermediate DOM state missing '+width);assert.ok(progressed(brand.samples,.899,true),'Normal brand DOM progression missing '+width);assert.ok(finalState(brand.last),'Normal brand did not reach its final DOM state '+width);
   const normalNativeCalls=await page.evaluate(()=>window.__landingPreferenceAnimations);
   assert.equal(await page.$eval('[data-landing-transition="receipt"]',node=>node.dataset.landingTransitionState),'idle','Receipt must begin outside the viewport');
   await settledPreference('reduce');await page.evaluate(()=>{window.__landingPreferenceAnimations=[];});await startObservation('reduced');
   await page.$eval('[data-landing-transition="receipt"]',node=>node.scrollIntoView({block:'center'}));await page.click('[data-landing-example="worksite"] button[aria-label="Cada parte, con evidencia"]');await renderedImage('obra-registro-evidencia.webp');
   await new Promise(resolve=>setTimeout(resolve,650));
   const reducedDOM=await stopObservation();bounded(reducedDOM);assertStatic(reducedDOM,'receipt');assertStatic(reducedDOM,'showcase');
   const reducedState=await page.evaluate(()=>{const receipt=document.querySelector('[data-landing-transition="receipt"]'),figure=document.querySelector('[data-landing-example="worksite"] figure');return {animations:window.__landingPreferenceAnimations,receiptOpacity:getComputedStyle(receipt).opacity,receiptTransform:getComputedStyle(receipt).transform,figureOpacity:getComputedStyle(figure).opacity,active:[receipt,figure].reduce((count,node)=>count+node.getAnimations({subtree:true}).filter(animation=>animation.playState==='running').length,0)};});
   assert.deepEqual(reducedState.animations,[],'A new native transition started after enabling reduced motion '+width);assert.equal(reducedState.receiptOpacity,'1');assert.equal(reducedState.receiptTransform,'none');assert.equal(reducedState.figureOpacity,'1');assert.equal(reducedState.active,0);
   await settledPreference('no-preference');await startObservation('restored');await page.click('[data-landing-example="worksite"] button[aria-label="Materiales y seguimiento"]');
   await page.waitForFunction(()=>{
    const observer=window.__landingMotionDOM,state=observer.read('showcase'),samples=observer.phases.at(-1).targets.showcase.samples.filter(sample=>sample.node===state?.node&&sample.source?.endsWith('obra-entrega-materiales.webp'));
    return state?.source?.endsWith('obra-entrega-materiales.webp')&&state.opacity>.84001&&state.opacity<.999&&samples.some((sample,index)=>sample.opacity>.84001&&sample.opacity<.999&&samples.slice(0,index).some(previous=>previous.opacity>.84001&&previous.opacity<.999&&sample.opacity>previous.opacity+.0001));
   },{polling:'raf',timeout:30000});
   const pauseObservation=await page.evaluate(()=>({figure:window.__landingMotionDOM.read('showcase'),nativeCalls:window.__landingPreferenceAnimations.length,preferenceEvents:window.__landingMotionDOM.preferenceChanges.length}));
   assert.ok(intermediate(pauseObservation.figure,.84001),'Showcase fade already ended before reducing motion '+width);
   const callsBeforePause=pauseObservation.nativeCalls;await settledPreference('reduce');await renderedImage('obra-entrega-materiales.webp');
   const changedDuringFade=await page.evaluate(index=>window.__landingMotionDOM.preferenceChanges.slice(index),pauseObservation.preferenceEvents);
   assert.equal(changedDuringFade.length,1,'Expected one real reduced-motion change during the fade '+width);assert.equal(changedDuringFade[0].reduced,true);assert.equal(changedDuringFade[0].phase,'restored');assert.equal(changedDuringFade[0].showcase?.node,pauseObservation.figure.node);assert.ok(changedDuringFade[0].showcase?.source?.endsWith('obra-entrega-materiales.webp'));assert.ok(intermediate(changedDuringFade[0].showcase,.84001),'Reduced-motion event arrived after the actual showcase fade '+width);
   await wait(page,()=>{const receipt=document.querySelector('[data-landing-transition="receipt"]'),figure=document.querySelector('[data-landing-example="worksite"] figure');return [receipt,figure].every(node=>node.getAnimations({subtree:true}).every(animation=>animation.playState!=='running'))&&getComputedStyle(figure).opacity==='1'&&getComputedStyle(receipt).transform==='none';});
   const restoredDOM=await stopObservation();bounded(restoredDOM);
   const restoredSamples=restoredDOM.targets.showcase.samples.filter(sample=>sample.node===pauseObservation.figure.node&&sample.source?.endsWith('obra-entrega-materiales.webp'));
   assert.ok(progressed(restoredSamples,.84001),'Restored showcase DOM progression missing '+width);assert.ok(finalState(restoredDOM.targets.showcase.last),'Reduced showcase did not reach its final DOM state '+width);
   await startObservation('stopped');await new Promise(resolve=>setTimeout(resolve,650));
   const stoppedDOM=await stopObservation();bounded(stoppedDOM);assertStatic(stoppedDOM,'receipt');assertStatic(stoppedDOM,'showcase',pauseObservation.figure.node);
   assert.equal(await page.evaluate(()=>window.__landingPreferenceAnimations.length),callsBeforePause,'Reducing motion during a fade must stop it without a replacement transition');assert.deepEqual(apiRequests,[]);
   const finalNativeActive=await page.evaluate(()=>['[data-landing-transition="receipt"]','[data-landing-example="worksite"] figure'].reduce((count,selector)=>count+document.querySelector(selector).getAnimations({subtree:true}).filter(animation=>animation.playState==='running').length,0));assert.equal(finalNativeActive,0);
   checks.push({width,liveReducedMotion:true,normalDOMMotionObserved:true,normalNativeCalls,transitionCallsWhileReduced:reducedState.animations.length,receiptAndShowcaseStatic:true,restoredNormalMotionObserved:true,reducedPreferenceEventDuringActualFade:true,activeFadeStoppedWithoutReplacement:true,finalNativeActive,domObservation:{normal:normalDOM,reduced:reducedDOM,restored:restoredDOM,stopped:stoppedDOM,pauseObservation,changedDuringFade},apiRequests:0});
  }finally{await page.close();}
 }
}
try{
 let ready=false;for(let i=0;i<90;i++){try{if((await fetch(origin)).ok){ready=true;break;}}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(resolve=>setTimeout(resolve,500));}assert.ok(ready,'Landing server did not start');
 const raw=await(await fetch(origin)).text();assert.ok(raw.includes('data-phone-scene="journey"'),'SSR must show the same workday example as hydration');assert.ok(raw.includes('Tu obra,')&&raw.includes('bien organizada.'),'Main content missing from server HTML');for(const value of legal)assert.ok(raw.includes(value.replace('Titular: ','').replace('Nombre registrado en ARCA: ','')),'Public identity text missing from server HTML');assert.equal(readFileSync(path.join(root,'src/app/page.js'),'utf8').includes('use client'),false,'The full page must remain a Server Component');
 for(const route of ['src/app/(identity)/sign-up/[[...sign-up]]/page.js','src/app/(identity)/cuenta/page.js','src/app/manual/page.js','src/app/demo/page.js'])assert.ok(existsSync(path.join(root,route)),'Real CTA route missing: '+route);
 browser=await puppeteer.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{}),args:['--no-sandbox','--disable-setuid-sandbox']});
 for(const width of widths)for(const reduced of [false,true]){
  const page=await browser.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(/hydration|hydrated|didn't match/i.test(message.text()))errors.push('Hydration warning: '+message.text().slice(0,120));});await page.setViewport({width,height:1000});await page.setBypassServiceWorker(true);await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]);await page.setRequestInterception(true);
  page.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){blockedExternal.push(url.origin);void request.abort();return;}if(url.pathname.endsWith('.mp4'))unsolicitedVideo.push(url.pathname);if(!['GET','HEAD','OPTIONS'].includes(request.method())){mutations.push({method:request.method(),path:url.pathname});void request.abort();}else void request.continue();});
  await page.goto(origin,{waitUntil:'networkidle0',timeout:90000});await page.evaluate(()=>document.fonts.ready);await wait(page,()=>document.querySelector('[data-landing-motion]')?.dataset.landingMotion==='assisted');await new Promise(resolve=>setTimeout(resolve,800));
  const measured=await geometry(page);if(width<=620)for(const target of measured.targets.filter(target=>target.phoneControl))assert.ok(target.fontSize>=14,'Small mobile phone control type '+target.label);assert.equal(measured.documentOverflow,false,'Document overflow '+width);assert.deepEqual(measured.overflow,[],'Content clipping '+width);assert.equal(measured.heroOpacity,'1');assert.equal(measured.heroVisible,true);assert.ok(measured.exampleLabels.every(example=>example.visibleLabel));for(const target of measured.targets)assert.ok(target.height>=48,'Small target '+width+' '+target.label+' '+target.height);
  const identity=await page.$eval('[data-public-site-identity]',node=>node.innerText);for(const value of legal)assert.ok(identity.includes(value),'Legal footer changed');
  const footer=await page.$eval('footer',node=>({height:node.getBoundingClientRect().height,legalLines:[...node.querySelectorAll('[data-public-site-identity] p')].map(line=>({fontSize:parseFloat(getComputedStyle(line).fontSize),wraps:line.scrollWidth<=line.clientWidth}))}));assert.ok(footer.legalLines.every(line=>line.fontSize>=12.8&&line.wraps),'Canonical public identity readability');if(width<=768)assert.ok(footer.height<=400,'Compact mobile footer '+width+' '+footer.height);
  const hrefs=await page.$$eval('a',links=>links.map(link=>link.getAttribute('href')));for(const href of ['/sign-up','/cuenta','/manual','/demo'])assert.ok(hrefs.includes(href),'CTA missing '+href);await canonicalNavigation(page);assert.equal(await page.$$eval('a button,button a',nodes=>nodes.length),0,'Nested interactive controls');
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Saltar al contenido');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>document.activeElement.id),'contenido');
  if(width<=820){const summary=await page.$('header details summary');await summary.focus();await page.keyboard.press('Enter');assert.equal(await page.$eval('header details',node=>node.open),true);await wait(page,()=>document.querySelector('header details a').getBoundingClientRect().height>0);assert.deepEqual((await geometry(page)).overflow,[],'Open menu overflow '+width);await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'La plataforma');await page.keyboard.press('Escape');assert.equal(await page.$eval('header details',node=>node.open),false);assert.equal(await page.evaluate(()=>document.activeElement.tagName),'SUMMARY');await page.keyboard.press('Enter');await page.click('header details a[href="#whatsapp"]');assert.equal(await page.$eval('header details',node=>node.open),false);assert.equal(new URL(page.url()).hash,'#whatsapp');}
  const faq=await page.$('[data-landing-faq="0"] summary');await faq.focus();await page.keyboard.press('Enter');assert.equal(await page.$eval('[data-landing-faq="0"]',node=>node.open),true);await page.keyboard.press('Enter');assert.equal(await page.$eval('[data-landing-faq="0"]',node=>node.open),false);
  await page.$eval('[data-landing-transition="receipt"]',node=>node.scrollIntoView({block:'center'}));
  if(reduced){await new Promise(resolve=>setTimeout(resolve,150));assert.equal(await page.$eval('[data-landing-transition="receipt"]',node=>getComputedStyle(node).opacity),'1');assert.equal(await page.$eval('[data-landing-transition="receipt"]',node=>node.dataset.landingTransitionState),'idle');}
  else await wait(page,()=>document.querySelector('[data-landing-transition="receipt"]').dataset.landingTransitionState==='finished');
  if(reduced){assert.equal(measured.activeAnimations,0,'Reduced motion animation still running');assert.ok(await page.$$eval('[data-landing-motion]',elements=>elements.every(element=>getComputedStyle(element).transform==='none')));}
  if(width===390){for(const [label,filename] of [['Cada parte, con evidencia','obra-registro-evidencia.webp'],['Materiales y seguimiento','obra-entrega-materiales.webp'],['Tu equipo, en obra','obra-vista-amplia.webp']]){await page.click('[data-landing-example="worksite"] button[aria-label="'+label+'"]');await wait(page,(name)=>document.querySelector('[data-landing-example="worksite"] img')?.getAttribute('src').endsWith(name),filename);assert.equal(await page.$eval('[data-landing-example="worksite"] button[aria-label="'+label+'"]',node=>node.getAttribute('aria-pressed')),'true');}await new Promise(resolve=>setTimeout(resolve,350));}
  await page.evaluate(()=>scrollTo(0,0));if(!reduced){await page.screenshot({path:path.join(output,'landing-'+width+'.png'),fullPage:true});await page.screenshot({path:path.join(output,'hero-'+width+'.png'),fullPage:false});}
  checks.push({width,reducedMotion:reduced,ssrVisible:true,receiptTransition:reduced?'disabled':'viewport-once-completed',overflow:false,keyboardSkip:true,nativeFaq:true,menuKeyboard:width<=820,manualShowcaseTested:width===390,legalFooterExact:true,labeledExamples:true,targetsAtLeast48px:true,legacyNavigationExposed:false,activeMainAnimations:measured.activeAnimations});await page.close();
 }
 for(const width of [320,1280]){const page=await browser.newPage();await page.setJavaScriptEnabled(false);await page.setViewport({width,height:1000});await page.setRequestInterception(true);page.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){blockedExternal.push(url.origin);void request.abort();}else void request.continue();});await page.goto(origin,{waitUntil:'networkidle0',timeout:90000});await canonicalNavigation(page);const measured=await geometry(page);assert.equal(measured.heroVisible,true);assert.equal(measured.heroOpacity,'1');assert.equal(measured.documentOverflow,false);assert.ok(await page.$('[data-phone-scene] details summary'));await page.click('[data-phone-scene] details summary');assert.equal(await page.$eval('[data-phone-scene] details',node=>node.open),true);await page.click('[data-landing-faq="0"] summary');assert.equal(await page.$eval('[data-landing-faq="0"]',node=>node.open),true);if(width===320){await page.click('header details summary');assert.equal(await page.$eval('header details',node=>node.open),true);}checks.push({width,javascript:false,ssrVisible:true,nativeFaq:true,nativePhoneTranscript:true,nativeMenu:width===320,overflow:false,legacyNavigationExposed:false});await page.close();}
 assert.deepEqual(errors,[]);assert.deepEqual(mutations,[]);assert.deepEqual(unsolicitedVideo,[],'Video must wait for explicit play');
 const tourPage=await browser.newPage(),tourVideoRequests=[];tourPage.on('pageerror',error=>errors.push(error.message));await tourPage.setViewport({width:390,height:1000});await tourPage.setBypassServiceWorker(true);await tourPage.setCacheEnabled(false);await tourPage.setRequestInterception(true);
 tourPage.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol)){blockedExternal.push(url.origin);void request.abort();return;}if(url.pathname.endsWith('.mp4'))tourVideoRequests.push(url.pathname);if(!['GET','HEAD','OPTIONS'].includes(request.method())){mutations.push({method:request.method(),path:url.pathname});void request.abort();}else void request.continue();});
 const tour=()=>tourPage.$eval('[data-landing-tour]',node=>({chapter:node.dataset.tourChapter,running:node.dataset.tourRunning,still:node.dataset.tourStill,pressed:[...node.querySelectorAll('[role=group] button')].filter(button=>button.getAttribute('aria-pressed')==='true').length,animations:node.getAnimations({subtree:true}).filter(animation=>animation.playState==='running').length,label:/Ejemplo ilustrativo/.test(node.textContent),factsVisible:[...node.querySelectorAll('li')].every(item=>getComputedStyle(item).opacity==='1')}));
 const tourIs=(key,value)=>tourPage.waitForFunction((name,expected)=>document.querySelector('[data-landing-tour]').dataset[name]===expected,{polling:100,timeout:20000},key,value),settle=()=>new Promise(resolve=>setTimeout(resolve,1500));
 await tourPage.goto(origin,{waitUntil:'networkidle0',timeout:90000});
 assert.equal(await tourPage.$$eval('main video',nodes=>nodes.length),0,'The landing must not embed the retired video');assert.equal(await tourPage.$$eval('[data-landing-tour] [role=group] button',nodes=>nodes.length),6);
 await tourIs('tourRunning','false');let tourState=await tour();assert.equal(tourState.chapter,'fichaje');assert.equal(tourState.label,true);assert.equal(tourState.pressed,1);assert.equal(tourState.animations,0,'Tour animates outside the viewport');
 await tourPage.$eval('[data-landing-tour]',node=>node.scrollIntoView({block:'center'}));await tourIs('tourRunning','true');await tourIs('tourChapter','evidencia');
 await tourPage.click('[data-landing-tour] button[aria-label="Pausar recorrido"]');await tourIs('tourRunning','false');await tourPage.mouse.move(2,2);await settle();tourState=await tour();assert.equal(tourState.animations,0,'Paused tour still animates');
 await tourPage.click('[data-landing-tour] button[aria-label="Capítulo siguiente"]');await tourIs('tourChapter','avance');await tourPage.mouse.move(2,2);await new Promise(resolve=>setTimeout(resolve,1500));tourState=await tour();assert.equal(tourState.chapter,'avance','Paused tour advanced by itself');assert.equal(tourState.still,'true');assert.equal(tourState.factsVisible,true,'Paused chapter must show its final state');assert.equal(tourState.animations,0);
 await tourPage.evaluate(()=>[...document.querySelectorAll('[data-landing-tour] [role=group] button')].find(node=>node.textContent.includes('Materiales')).click());await tourIs('tourChapter','materiales');assert.equal(await tourPage.$$eval('[data-landing-tour] [role=group] button',nodes=>nodes.find(node=>node.textContent.includes('Materiales')).getAttribute('aria-pressed')),'true');
 await tourPage.click('[data-landing-tour] button[aria-label="Reproducir recorrido"]');await tourIs('tourRunning','true');assert.equal((await tour()).still,'false');
 const otherTab=await browser.newPage();await otherTab.bringToFront();await wait(tourPage,()=>document.hidden);await tourIs('tourRunning','false');await tourPage.bringToFront();await wait(tourPage,()=>!document.hidden);await tourIs('tourRunning','true');await otherTab.close();
 await tourPage.$eval('[data-landing-tour]',node=>node.scrollIntoView({block:'start'}));await new Promise(resolve=>setTimeout(resolve,2600));await (await tourPage.$('[data-landing-tour]')).screenshot({path:path.join(output,'tour-390.png')});
 await tourPage.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);await tourIs('tourRunning','false');await settle();tourState=await tour();assert.equal(tourState.animations,0,'Reduced motion tour animation still running');assert.equal(tourState.factsVisible,true);assert.equal(await tourPage.$('[data-landing-tour] button[aria-label="Pausar recorrido"]'),null);
 const reducedChapter=tourState.chapter;await tourPage.click('[data-landing-tour] button[aria-label="Capítulo siguiente"]');await tourPage.waitForFunction(previous=>document.querySelector('[data-landing-tour]').dataset.tourChapter!==previous,{polling:100},reducedChapter);await settle();tourState=await tour();assert.equal(tourState.animations,0);assert.equal(tourState.factsVisible,true);await tourPage.close();
 const widePage=await browser.newPage();widePage.on('pageerror',error=>errors.push(error.message));await widePage.setViewport({width:1280,height:900});await widePage.goto(origin,{waitUntil:'networkidle0',timeout:90000});await widePage.$eval('[data-landing-tour]',node=>node.scrollIntoView({block:'center'}));await widePage.waitForFunction(()=>document.querySelector('[data-landing-tour]').dataset.tourRunning==='true',{polling:100});await new Promise(resolve=>setTimeout(resolve,5200));await widePage.screenshot({path:path.join(output,'tour-1280.png'),fullPage:false});
 for(const [rolesPage,rolesWidth] of [[widePage,1280],[await browser.newPage(),320]]){if(rolesWidth===320){rolesPage.on('pageerror',error=>errors.push(error.message));await rolesPage.setViewport({width:320,height:900});await rolesPage.goto(origin,{waitUntil:'networkidle0',timeout:90000});}
  await rolesPage.$eval('[data-landing-roles]',node=>node.scrollIntoView({block:'center'}));assert.equal(await rolesPage.$$eval('[data-landing-roles] [role=group] button',nodes=>nodes.length),3);
  await rolesPage.evaluate(()=>[...document.querySelectorAll('[data-landing-roles] [role=group] button')].find(node=>node.textContent.trim()==='Responsable').click());await rolesPage.waitForFunction(()=>document.querySelector('[data-landing-roles]').dataset.role==='responsable',{polling:100});
  const rolesState=await rolesPage.$eval('[data-landing-roles]',node=>({auto:node.dataset.rolesAuto,text:node.textContent,clipped:[...node.querySelectorAll('[role=group] button')].some(button=>button.scrollWidth>button.clientWidth+1),pressed:[...node.querySelectorAll('[role=group] button')].filter(button=>button.getAttribute('aria-pressed')==='true').map(button=>button.textContent.trim())}));
  assert.equal(rolesState.auto,'false','Choosing a role must stop the automatic rotation');assert.deepEqual(rolesState.pressed,['Responsable']);assert.ok(rolesState.text.includes('Nadie aprueba su propia propuesta.'));assert.equal(rolesState.clipped,false,'Role tabs clipped '+rolesWidth);
  await new Promise(resolve=>setTimeout(resolve,1300));await rolesPage.screenshot({path:path.join(output,'roles-'+rolesWidth+'.png'),fullPage:false});await rolesPage.close();}
 checks.push({rolesSelector:true,widths:[320,1280],manualChoiceStopsRotation:true,tabsNotClipped:true});
 assert.deepEqual(tourVideoRequests,[]);assert.deepEqual(errors,[]);assert.deepEqual(mutations,[]);checks.push({tourLifecycle:true,retiredVideoAbsent:true,chapters:6,pausedOutsideViewport:true,autoAdvance:true,manualPauseHoldsChapter:true,pausedChapterShowsFinalState:true,pausedOnActualBackgroundTab:true,reducedMotionStatic:true,videoRequests:tourVideoRequests});
 await phoneSceneChecks(browser);
  await motionPreferenceChecks(browser);
  assert.deepEqual(errors,[]);assert.deepEqual(mutations,[]);assert.deepEqual(unsolicitedVideo,[]);
 const proof={status:'PASS',environment:'isolated-next-server-with-exact-landing-brand-global-layout-sources',widths,checks,errors,mutations,unsolicitedVideoRequests:unsolicitedVideo,blockedExternalOrigins:[...new Set(blockedExternal)],rawServerHtmlBytes:Buffer.byteLength(raw),sourceManifest,mediaManifest,harnessSha256,productionWritten:false,providerWrites:0,authenticatedUserTested:false,physicalMobileAccepted:false};writeFileSync(path.join(output,'browser.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify({status:proof.status,checks:checks.length,widths,ssrWithoutJavascript:true,reducedMotion:true,tourLifecycle:true,providerWrites:0}));
}catch(error){writeFileSync(path.join(output,'failure.json'),JSON.stringify({message:error.message,stack:error.stack,checks,errors,mutations,log},null,2));console.error(log);throw error;}
finally{await browser?.close();server.kill();const resolved=path.resolve(fixture);assert.ok(resolved.startsWith(path.resolve(parent)+path.sep)&&path.basename(resolved).startsWith('professional-landing-ui-'));rmSync(resolved,{recursive:true,force:true});}
