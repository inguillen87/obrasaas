import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {spawn} from 'node:child_process';
import puppeteer from 'puppeteer';
import {createCompanyChannelHandlers} from '../src/lib/company-channel-http.mjs';
import {WorkspaceError} from '../src/lib/workspace-policy.mjs';
import {normalizeOwnTemplateCommand} from '../src/lib/meta-own-company-templates.mjs';
import {buildCustomerTemplate,publicCustomerTemplateWorkbench} from '../src/lib/meta-customer-templates.mjs';
import {copyPlanDocumentCurveFixture} from './lib/plan-document-curve-fixture-copy.mjs';

assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV,'Local synthetic UI verification only');
const root=process.cwd(),output=path.resolve(root,'.vercel/private/own-company-templates-ui-20261009');mkdirSync(output,{recursive:true});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),harnessSha256=sha(readFileSync(new URL(import.meta.url)));
const files=['own-company-templates-panel.js','own-company-templates-view.mjs','own-company-number-panel.js','own-company-number-view.mjs','own-company-runtime-diagnostic-view.mjs','company-channel-panel.js','company-channel-view.mjs','company-channel-panel.module.css','workspace-session-request.mjs','workspace-request-lifecycle.mjs','workspace-request-lifecycle.js','workspace-recovery-journal.mjs','participant-office-account-view.mjs','workspace-recovery-storage.mjs','workspace-recovery-panel.js','workspace.module.css','private-bank-account-format.mjs','site-purchase-view.mjs','template-send-view.mjs','plan-baseline-view.mjs','plan-source-curve.mjs','attendance-closure-view.mjs'];
const sourcePaths=[...files.map(file=>'src/app/(identity)/cuenta/'+file),'src/lib/meta-own-company-templates.mjs','src/lib/meta-customer-templates.mjs','src/lib/company-channel-http.mjs','src/lib/workspace-policy.mjs'];
const sourceManifest=sourcePaths.map(file=>({path:file,sha256:sha(readFileSync(path.join(root,file)))}));
const fixture=mkdtempSync(path.join(root,'.vercel/own-company-templates-ui-')),app=path.join(fixture,'app'),account=path.join(app,'(identity)/cuenta');mkdirSync(account,{recursive:true});
for(const file of files)copyFileSync(path.join(root,'src/app/(identity)/cuenta',file),path.join(account,file));
const documentCurveSourceManifest=[];
const {fixtureTransforms:documentCurveFixtureTransforms}=copyPlanDocumentCurveFixture({root,fixture,components:path.join(account),sourceManifest:documentCurveSourceManifest});
for(const ref of documentCurveSourceManifest){const existing=sourceManifest.find(row=>row.path===ref.path);if(existing)assert.equal(existing.sha256,ref.sha256,'Original document dependency source hash');else sourceManifest.push(ref);}
writeFileSync(path.join(fixture,'package.json'),JSON.stringify({private:true,name:'controlled-own-company-templates-ui'}));
writeFileSync(path.join(fixture,'next.config.mjs'),`export default {agentRules:false,devIndicators:false,turbopack:{root:${JSON.stringify(root)}}};`);
writeFileSync(path.join(app,'layout.js'),`export default function Layout({children}){return <html lang="es"><body style={{margin:0,padding:12,background:'#081c2d',color:'#edf4fa',fontFamily:'Arial,sans-serif'}}>{children}</body></html>}`);
const scope='a'.repeat(64),legacyUUID='22222222-2222-4222-8222-222222222222';
writeFileSync(path.join(app,'page.js'),`'use client';import {useCallback,useEffect,useState} from 'react';import {OwnCompanyTemplatesPanel} from './(identity)/cuenta/own-company-templates-panel';import {OwnCompanyNumberPanel} from './(identity)/cuenta/own-company-number-panel';import {CompanyChannelPanel} from './(identity)/cuenta/company-channel-panel';import {browserRecoveryJournal} from './(identity)/cuenta/workspace-recovery-journal.mjs';const scope='${scope}';export default function Page(){const [pending,setPending]=useState({});const token=useCallback(async()=>'controlled-template-admin',[]),templates=useCallback(value=>setPending(old=>({...old,templates:value})),[]),number=useCallback(value=>setPending(old=>({...old,number:value})),[]),company=useCallback(value=>setPending(old=>({...old,company:value})),[]);useEffect(()=>{window.__references=()=>browserRecoveryJournal.list(scope);window.__seedLegacy=()=>browserRecoveryJournal.prepare('/api/identity/company-channel',{method:'POST',body:JSON.stringify({scope,projectId:'project-a',operationId:'${legacyUUID}',action:'PREPARE',payload:{connectionId:'legacy-channel',revision:1,targetProjectId:null}})});},[]);return <main style={{maxWidth:1000,margin:'auto'}}><h2>Ensayo sintético de plantillas de empresa</h2><button data-context style={{minHeight:48}} disabled={Object.values(pending).some(Boolean)}>Cambiar obra</button><OwnCompanyTemplatesPanel projectId="project-a" scope={scope} getSessionToken={token} onPending={templates} locked={Boolean(pending.number||pending.company)}/><OwnCompanyNumberPanel projectId="project-a" scope={scope} getSessionToken={token} onPending={number} locked={Boolean(pending.templates||pending.company)}/><CompanyChannelPanel projectId="project-a" scope={scope} getSessionToken={token} onPending={company} locked={Boolean(pending.templates||pending.number)}/></main>}`);
const port=3243,origin='http://127.0.0.1:'+port,server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',fixture,'--webpack','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},windowsHide:true,stdio:['ignore','pipe','pipe'],detached:process.platform!=='win32'});
let log='',browser,active;const errors=[],checks=[];for(const stream of [server.stdout,server.stderr])stream.on('data',chunk=>{log=(log+chunk).slice(-14000);});
const widths=process.env.OWN_COMPANY_TEMPLATES_UI_WIDTHS?.split(',').map(Number)||[390,1280],modes=process.env.OWN_COMPANY_TEMPLATES_UI_MODES?.split(',')||['lost-ack-recovery','definite-rejection','phone-unknown-direct','phone-unknown-recovered','cross-tab','discovery-guidance'],area='[data-own-company-templates]';
assert.ok(widths.length&&widths.every(width=>[390,1280].includes(width)));assert.ok(modes.length&&modes.every(mode=>['lost-ack-recovery','definite-rejection','phone-unknown-direct','phone-unknown-recovered','cross-tab','discovery-guidance'].includes(mode)));
const idle=page=>page.waitForFunction(()=>document.querySelector('[data-own-company-templates]')?.getAttribute('aria-busy')==='false',{timeout:20000});
const text=(page,value)=>page.waitForFunction(expected=>document.body.innerText.includes(expected),{timeout:20000},value);
async function click(page,label){await page.waitForFunction((value,selector)=>[...document.querySelectorAll(selector+' button')].some(button=>button.textContent.trim()===value&&!button.disabled),{timeout:20000},label,area);const handle=await page.evaluateHandle((value,selector)=>[...document.querySelectorAll(selector+' button')].find(button=>button.textContent.trim()===value),label,area);if(await page.evaluate(()=>matchMedia('(pointer:coarse)').matches))await handle.asElement().tap();else await handle.asElement().click();await handle.dispose();}
async function references(page){const entries=await page.evaluate(()=>window.__references());for(const row of entries)assert.deepEqual(Object.keys(row).sort(),['action','connectionId','createdAt','operationId','projectId','resource','scope','version']);const stored=JSON.stringify(entries)+await page.evaluate(()=>JSON.stringify([...Object.values(localStorage),...Object.values(sessionStorage)]));for(const denied of ['controlled-template-admin','grantDigest','bodyText','contentSha256','ownerRevision','Empresa de ensayo'])assert.equal(stored.includes(denied),false);return entries;}
async function geometry(page,width){const measured=await page.evaluate(selector=>{const visible=element=>element.getClientRects().length;return {overflow:document.documentElement.scrollWidth>innerWidth,small:[...document.querySelectorAll(selector+' button,'+selector+' label:has(input)')].filter(visible).filter(element=>element.getBoundingClientRect().height<44).map(element=>element.textContent),motion:[...document.querySelectorAll(selector+' *')].some(element=>getComputedStyle(element).animationName!=='none'||getComputedStyle(element).transitionDuration.split(',').some(value=>parseFloat(value)!==0))};},area);assert.equal(measured.overflow,false,'Horizontal overflow at '+width);assert.deepEqual(measured.small,[]);assert.equal(measured.motion,false);}
async function scenario(width,mode){
 active={width,mode};const context=await browser.createBrowserContext(),page=await context.newPage();await page.setViewport({width,height:1000,isMobile:width===390,hasTouch:width===390});await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);page.on('pageerror',error=>errors.push({width,mode,message:error.message}));
 const unknownPhone=mode==='phone-unknown-direct'||mode==='phone-unknown-recovered';
 const blueprintKey=unknownPhone?'participant_invitation':'open_attendance_reminder';
 const identity={organization:{id:'org_Test',name:'Empresa de ensayo'},actor:{id:'user_Admin',role:'ADMIN'}},connection={id:'own-channel',whatsappBusinessId:'230000001'},definition=buildCustomerTemplate(connection,blueprintKey),grantDigest='b'.repeat(64),receipts=new Map(),posts=[],queries=[];let draft=null,discoveryReads=0,syntheticCreates=0,discoveryError=null,losePhoneAck=false,rejectCode='META_OWN_COMPANY_PHONE_REJECTED';
 const snapshot=()=>({...identity,scope,projectId:'project-a',connectionId:connection.id,ownerRevision:3,grantDigest,validUntil:new Date(Date.now()+3600000).toISOString(),canManage:true,sendingAccepted:false,workbench:publicCustomerTemplateWorkbench({...connection,metadata:{customerTemplateDrafts:draft?{[blueprintKey]:draft}:{}}})});
 const receipt=(command,state)=>({...identity,scope,projectId:'project-a',operationId:command.operationId,action:command.action,connectionId:connection.id,ownerRevision:3,grantDigest,blueprintKey,state,saved:state==='RECORDED',definitive:state!=='PROVIDER_STARTED',receiptId:'company_own_template_'+sha(command.operationId),submissionState:state==='REJECTED'?null:draft.state,providerConfirmed:state==='RECORDED'&&draft?.state==='SUBMITTED',providerStatus:draft?.providerStatus||null,sendingAccepted:false,code:state==='REJECTED'?'META_OWN_TEMPLATE_CONTEXT_CHANGED':null});
 const handlers=createCompanyChannelHandlers({verify:async headers=>{assert.equal(headers.get('authorization'),'Bearer controlled-template-admin');return {authenticated:true,verification:'clerk-production-jwt',userId:'user_Controlled',organizationId:'org_Controlled',organizationRole:'org:admin'};},store:{read:async(_session,input)=>{assert.equal(input.scope,scope);assert.equal(input.projectId,'project-a');if(input.operationId){queries.push(input.operationId);assert.ok(receipts.has(input.operationId),'Exact original UUID must be observed');return receipts.get(input.operationId);}if(input.discovery==='OWN_TEMPLATES'){discoveryReads++;if(discoveryError)throw new WorkspaceError(discoveryError.code,discoveryError.status);return snapshot();}return {...identity,scope,projectId:'project-a',schemaReady:true,canManage:true,channels:[],projects:[{id:'project-a',name:'Obra de ensayo'}],capabilities:{attendance:false,kyc:false,media:false,flows:false,templates:false},accepted:false,truncated:false};},command:async(_session,raw)=>{
  const command=normalizeOwnTemplateCommand(raw);posts.push(command);assert.equal(command.payload.connectionId,connection.id);assert.equal(command.payload.ownerRevision,3);assert.equal(command.payload.grantDigest,grantDigest);
  if(command.action==='PREPARE_OWN_TEMPLATE'){assert.equal(command.payload.blueprintKey,blueprintKey);if(mode==='definite-rejection'&&posts.length===1){const result=receipt(command,'REJECTED');receipts.set(command.operationId,result);throw new Error('Controlled lost rejection ACK');}draft={definition,state:'DRAFT',updatedAt:new Date().toISOString()};const result=receipt(command,'RECORDED');receipts.set(command.operationId,result);return result;}
  if(command.action==='SUBMIT_OWN_TEMPLATE'){assert.deepEqual(command.payload.review,{blueprintKey,expectedName:definition.name,contentSha256:definition.contentSha256,confirmed:true});
   if(unknownPhone){
    draft={...draft,state:'SUBMISSION_UNKNOWN',lastCode:'META_OWN_COMPANY_PHONE_REJECTED'};
    const result={...receipt(command,'RECORDED'),code:draft.lastCode};
    assert.equal(result.providerConfirmed,false);
    receipts.set(command.operationId,result);
    if(mode==='phone-unknown-recovered')throw new Error('Controlled lost uncertain submission ACK');
    return result;
   }
   if(mode==='definite-rejection'){
    draft={...draft,lastCode:rejectCode};
    const result={...receipt(command,'REJECTED'),code:rejectCode};
    receipts.set(command.operationId,result);
    if(losePhoneAck)throw new Error('Controlled lost pre-send rejection receipt');
    return result;
   }
   draft={...draft,state:'SUBMISSION_STARTED'};syntheticCreates++;receipts.set(command.operationId,receipt(command,'PROVIDER_STARTED'));throw new Error('Controlled lost provider/create ACK');}
  if(unknownPhone){
   assert.equal(command.action,'RECOVER_OWN_TEMPLATE');
   assert.equal(command.payload.recoveryOf,null);
   assert.equal(command.payload.blueprintKey,blueprintKey);
   assert.equal(draft.state,'SUBMISSION_UNKNOWN');
   draft={...draft,state:'SUBMITTED',lastCode:null,providerStatus:'PENDING'};
   const result=receipt(command,'RECORDED');receipts.set(command.operationId,result);return result;
  }
  assert.equal(command.action,'RECOVER_OWN_TEMPLATE');assert.equal(command.operationId,posts[1].operationId);assert.equal(command.payload.recoveryOf,'SUBMIT_OWN_TEMPLATE');assert.equal(command.payload.blueprintKey,blueprintKey);assert.equal(syntheticCreates,1,'Recovery cannot create a second template');draft={...draft,state:'SUBMITTED',providerStatus:'PENDING'};receipts.set(command.operationId,receipt({...command,action:'SUBMIT_OWN_TEMPLATE'},'RECORDED'));throw new Error('Controlled lost recovery COMMIT ACK');
 }}});
 const intercept=async target=>{await target.setRequestInterception(true);target.on('request',async request=>{try{const url=new URL(request.url());if(url.origin!==origin){assert.ok(['data:','blob:'].includes(url.protocol),'External network is forbidden');return request.continue();}if(!url.pathname.startsWith('/api/'))return request.continue();assert.equal(url.pathname,'/api/identity/company-channel');const headers=new Headers(request.headers());if(request.method()==='POST'){assert.equal(headers.get('origin'),origin);headers.set('origin','https://obrasaas.com');}const canonical=new Request('https://obrasaas.com'+url.pathname+url.search,{method:request.method(),headers,...(request.method()==='POST'?{body:request.postData()}: {})}),response=await handlers[request.method()](canonical);assert.match(response.headers.get('cache-control'),/private, no-store/);await request.respond({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});}catch(error){errors.push({width,mode,message:error.message});if(!request.isInterceptResolutionHandled())await request.abort();}});};
 try{
  await intercept(page);await page.goto(origin,{waitUntil:'domcontentloaded',timeout:90000});await page.waitForFunction(()=>typeof window.__references==='function');assert.equal(discoveryReads,0);await click(page,'Consultar plantillas');await idle(page);await geometry(page,width);
  if(mode==='discovery-guidance'){
   await page.evaluate(()=>window.__seedLegacy());await text(page,legacyUUID);const original=structuredClone(await references(page));assert.equal(original.length,1);
   await click(page,'Consultar plantillas');await idle(page);assert.equal(await page.$$eval(area+' button',buttons=>buttons.some(button=>button.textContent.startsWith('Preparar '))),true,'The first denial must replace a previously visible snapshot');
   for(const denial of [
    {status:403,code:'META_OWN_TEMPLATE_CHANNEL_REQUIRED',copy:'canal propio de esta obra',next:'Canal y obras de la empresa'},
    {status:403,code:'META_OWN_TEMPLATE_RUNTIME_REQUIRED',copy:'autorización operativa vigente',next:'administrador que autorizó el canal'},
    {status:403,code:'META_OWN_TEMPLATE_ADMIN_REQUIRED',copy:'autorización para administrar las plantillas',next:'obra de origen'},
    {status:403,code:'WORKSPACE_MEMBERSHIP_REQUIRED',copy:'Tu acceso no permite administrar',next:'cuando se restablezca'},
    {status:401,code:'SESSION_REQUIRED',copy:'confirmar tu sesión',next:'Volvé a ingresar'},
    {status:401,code:'META_OWN_TEMPLATE_CHANNEL_REQUIRED',copy:'confirmar tu sesión',next:'Volvé a ingresar'},
   ]){
    discoveryError=denial;await click(page,'Consultar plantillas');await idle(page);await page.waitForFunction((copy,next,selector)=>{const content=document.querySelector(selector)?.innerText||'';return content.includes(copy)&&content.includes(next);},{timeout:20000},denial.copy,denial.next,area);
    assert.equal(await page.$$eval(area+' button',buttons=>buttons.some(button=>button.textContent.startsWith('Preparar '))),false,'A denied discovery cannot expose template commands');
    assert.equal(await page.$$eval(area+' article',articles=>articles.length),0);assert.equal(await page.$eval(area,element=>element.innerText.includes('Empresa:')),false,'The prior company snapshot stays hidden');assert.equal(posts.length,0);assert.equal(syntheticCreates,0);assert.deepEqual(await references(page),original,'A discovery denial preserves the exact existing recovery reference');
   }
   assert.equal(discoveryReads,8);assert.deepEqual(queries,[]);
  }else if(unknownPhone){
   await click(page,'Preparar '+definition.title.toLowerCase());
   await text(page,'Borrador guardado');
   await page.click(area+' article input[type=checkbox]');
   await click(page,'Solicitar aprobación');
   await idle(page);
   if(mode==='phone-unknown-recovered'){
    const [entry]=await references(page);
    assert.equal(entry.operationId,posts[1].operationId);
    await page.reload({waitUntil:'domcontentloaded'});
    await text(page,entry.operationId);
    discoveryError={status:403,code:'META_OWN_TEMPLATE_RUNTIME_REQUIRED'};
    await click(page,'Comprobar resultado de plantilla');
    await idle(page);
    assert.deepEqual(queries,[entry.operationId]);
    assert.equal(await page.$$eval(area+' article',articles=>articles.length),0);
    discoveryError=null;
   }
   const assertGuidance=async selector=>{
    const message=await page.$eval(selector,element=>element.innerText);
    for(const fragment of ['Meta no pudo confirmar el número','Administrador de WhatsApp','esté verificado','código oficial por SMS o llamada','no es el PIN de dos pasos','quien recibe esa línea','evitá desvincular el número en uso','plantilla sigue guardada','«Comprobar solicitud en Meta»'])assert.ok(message.includes(fragment),fragment);
   };
   await assertGuidance(area+(mode==='phone-unknown-direct'?' article':' [role=status]'));
   assert.deepEqual(await references(page),[]);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.waitForFunction(()=>typeof window.__references==='function');
   await click(page,'Consultar plantillas');
   await text(page,'Solicitud pendiente de comprobar');
   await idle(page);
   await assertGuidance(area+' article');
   assert.equal(await page.$eval(area+' article h4',element=>element.innerText),definition.title);
   assert.ok((await page.$eval(area+' article',element=>element.innerText)).includes(definition.bodyText));
   assert.equal(await page.$$eval(area+' article button',buttons=>buttons.some(button=>button.textContent==='Solicitar aprobación')),false);
   assert.equal(posts.length,2);
   await page.click(area+' article input[type=checkbox]');
   await click(page,'Comprobar solicitud en Meta');
   await idle(page);
   await text(page,'Estado comprobado en Meta: PENDING');
   assert.deepEqual(posts.map(row=>row.action),['PREPARE_OWN_TEMPLATE','SUBMIT_OWN_TEMPLATE','RECOVER_OWN_TEMPLATE']);
   assert.deepEqual(draft.definition,definition);
   assert.equal(syntheticCreates,0);
   assert.equal(await page.$eval(area,element=>element.innerText.includes('Meta no pudo confirmar el número')),false);
  }else if(mode==='cross-tab'){
   const other=await context.newPage();await intercept(other);await other.goto(origin,{waitUntil:'domcontentloaded'});await other.waitForFunction(()=>typeof window.__references==='function');await other.evaluate(()=>window.__seedLegacy());await page.bringToFront();await text(page,legacyUUID);await click(page,'Consultar plantillas');await idle(page);assert.equal(await page.$$eval('[data-own-company-templates] button',buttons=>buttons.some(button=>button.textContent.startsWith('Preparar ')&&!button.disabled)),false);assert.equal(posts.length,0);await other.close();
  }else{
   await click(page,'Preparar recordatorio de jornada abierta');await idle(page);
   if(mode==='definite-rejection'){const [entry]=await references(page);assert.ok(entry);await page.reload({waitUntil:'domcontentloaded'});await text(page,entry.operationId);await click(page,'Comprobar resultado de plantilla');await idle(page);await text(page,'El rechazo quedó registrado');assert.deepEqual(await references(page),[]);assert.equal(posts.length,1);assert.equal(syntheticCreates,0);
    await click(page,'Preparar recordatorio de jornada abierta');
    await text(page,'Borrador guardado');
    const savedDraft=structuredClone(draft);
    for(const loseResponse of [false,true]){
     losePhoneAck=loseResponse;
     await page.click(area+' article input[type=checkbox]');
     const before=posts.length;
     await click(page,'Solicitar aprobación');
     await idle(page);
     if(loseResponse){
      const [original]=await references(page);
      assert.equal(original.operationId,posts[before].operationId);
      await page.reload({waitUntil:'domcontentloaded'});
      await text(page,original.operationId);
      discoveryError={status:403,code:'META_OWN_TEMPLATE_RUNTIME_REQUIRED'};
      await click(page,'Comprobar resultado de plantilla');
      await idle(page);
      assert.equal(queries.at(-1),original.operationId);
      assert.equal(await page.$$eval(area+' article',rows=>rows.length),0);
      discoveryError=null;
     }
     const notice=await page.$eval(area+' [role=status]',element=>element.textContent);
     for(const fragment of ['Meta no pudo confirmar el número','Administrador de WhatsApp','esté verificado','código oficial por SMS o llamada','no es el PIN de dos pasos','quien recibe esa línea','evitá desvincular el número en uso','Consultar plantillas','plantillas guardadas se conservan'])assert.ok(notice.includes(fragment),fragment);
     assert.deepEqual(await references(page),[]);
     await click(page,'Consultar plantillas');
     await idle(page);
     await text(page,'Borrador para revisar');
     const cardText=await page.$eval(area+' article',element=>element.innerText);
     for(const fragment of ['código oficial por SMS o llamada','no es el PIN de dos pasos','evitá desvincular el número en uso','El borrador sigue guardado sin enviarse a Meta','«Solicitar aprobación»'])assert.ok(cardText.includes(fragment),fragment);
     assert.deepEqual(draft,{...savedDraft,lastCode:'META_OWN_COMPANY_PHONE_REJECTED'});
     assert.equal(posts.length,before+1);
     assert.equal(syntheticCreates,0);
    }
    rejectCode='META_CUSTOMER_PROVIDER_UNCONFIRMED';losePhoneAck=false;
    await page.click(area+' article input[type=checkbox]');
    const beforeTransient=posts.length;
    await click(page,'Solicitar aprobación');
    await idle(page);
    await text(page,'El rechazo quedó registrado');
    assert.deepEqual(await references(page),[]);
    const transientCard=await page.$eval(area+' article',element=>element.innerText);
    for(const fragment of ['No se pudo completar la comprobación previa en Meta','El borrador sigue guardado sin enviarse','«Solicitar aprobación»'])assert.ok(transientCard.includes(fragment),fragment);
    assert.equal(transientCard.includes('Meta no pudo confirmar el número'),false);
    assert.deepEqual(draft,{...savedDraft,lastCode:'META_CUSTOMER_PROVIDER_UNCONFIRMED'});
    assert.equal(posts.length,beforeTransient+1);
    assert.equal(syntheticCreates,0);
   }
   else{
    await text(page,'Borrador guardado');assert.deepEqual(await references(page),[]);assert.equal(await page.$eval(area+' article button',button=>button.disabled),true);await page.click(area+' article input[type=checkbox]');await click(page,'Solicitar aprobación');await idle(page);await text(page,'UUID original');const [original]=await references(page);assert.equal(original.operationId,posts[1].operationId);assert.equal(original.action,'SUBMIT_OWN_TEMPLATE');assert.ok(Number.isSafeInteger(original.createdAt));assert.equal(posts.length,2);await page.reload({waitUntil:'domcontentloaded'});await text(page,original.operationId);assert.deepEqual(await references(page),[original]);await click(page,'Consultar plantillas');await idle(page);assert.equal(await page.$$eval('[data-own-company-templates] button',buttons=>buttons.some(button=>button.textContent.startsWith('Preparar ')&&!button.disabled)),false);await click(page,'Comprobar resultado de plantilla');await idle(page);await text(page,'La solicitud original sigue pendiente');assert.deepEqual(await references(page),[original]);assert.equal(await page.$eval(area+' article input[type=checkbox]',input=>input.checked),false);await page.click(area+' article input[type=checkbox]');await geometry(page,width);await click(page,'Comprobar solicitud en Meta');await idle(page);await text(page,'UUID original');assert.deepEqual(await references(page),[original]);assert.equal(posts.length,3);assert.equal(posts[2].operationId,original.operationId);await page.reload({waitUntil:'domcontentloaded'});await text(page,original.operationId);assert.deepEqual(await references(page),[original]);await click(page,'Comprobar resultado de plantilla');await idle(page);await text(page,'Estado comprobado en Meta: PENDING');assert.deepEqual(await references(page),[]);assert.equal(syntheticCreates,1);assert.equal(posts.length,3);assert.equal(await page.$$eval('[data-own-company-templates] button',buttons=>buttons.some(button=>/^Enviar/.test(button.textContent))),false);assert.ok(queries.every(uuid=>uuid===original.operationId));
   }
  }
  await geometry(page,width);await page.screenshot({path:path.join(output,mode+'-'+width+'.png'),fullPage:true});checks.push({width,mode,posts:posts.length,discoveryReads,recoveryQueries:queries,pending:(await references(page)).length,syntheticCreates});console.log(JSON.stringify(checks.at(-1)));
 }catch(error){writeFileSync(path.join(output,'failure-dom.json'),JSON.stringify({width,mode,message:error.message,stack:error.stack,panel:await page.$eval(area,element=>element.innerText).catch(()=>null)},null,2));await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}finally{await context.close().catch(()=>{});}
}
try{let ready=false;for(let i=0;i<120;i++){if(server.exitCode!==null)throw Error(log);try{if((await fetch(origin)).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,500));}assert.ok(ready,log);browser=await puppeteer.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{}),args:['--no-sandbox']});for(const width of widths)for(const mode of modes)await scenario(width,mode);assert.deepEqual(errors,[]);for(const source of sourceManifest)assert.equal(sha(readFileSync(path.join(root,source.path))),source.sha256,'Source changed during verification: '+source.path);assert.equal(sha(readFileSync(new URL(import.meta.url))),harnessSha256);writeFileSync(path.join(output,'proof.json'),JSON.stringify({status:'PASS',checkCount:checks.length,checks,widths,sourceManifest,harnessSha256,actualComponents:true,realIndexedDB:true,realNativeLocks:true,controlledSyntheticAPI:true,realHTTPParser:true,realOwnTemplateCommandParser:true,providerCalls:0,productionDataTouched:false,fullWorkspaceMounted:false,realClerkLogin:false,physicalDeviceAccepted:false,humanAccepted:false,errors,documentCurveSourceManifest,fixtureTransforms:documentCurveFixtureTransforms},null,2));rmSync(path.join(output,'failure.json'),{force:true});console.log(JSON.stringify({status:'PASS',checkCount:checks.length,widths}));}
catch(error){writeFileSync(path.join(output,'failure.json'),JSON.stringify({message:error.message,stack:error.stack,active,checks,errors,sourceManifest,log,documentCurveSourceManifest,fixtureTransforms:documentCurveFixtureTransforms},null,2));throw error;}
finally{await browser?.close();try{if(process.platform!=='win32')process.kill(-server.pid,'SIGTERM');else server.kill();}catch{}await new Promise(resolve=>setTimeout(resolve,500));const resolved=path.resolve(fixture),parent=path.resolve(root,'.vercel')+path.sep;assert.ok(resolved.startsWith(parent)&&path.basename(resolved).startsWith('own-company-templates-ui-'));rmSync(resolved,{recursive:true,force:true});}
