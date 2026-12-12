import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync,rmSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import puppeteer from 'puppeteer';
import {PARTICIPANT_NOTICE,PARTICIPANT_NOTICE_VERSION,PARTICIPANT_OCR_NOTICE,PARTICIPANT_OCR_NOTICE_VERSION,PARTICIPANT_BIOMETRIC_NOTICE,PARTICIPANT_BIOMETRIC_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE,PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256} from '../src/lib/participant-policy.mjs';
import {participantOcrNotice,participantBiometricNotice,PARTICIPANT_AUTO_OCR_NOTICE_VERSION,PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION} from '../src/lib/participant-analysis-consent.mjs';
import {copyPlanDocumentCurveFixture} from './lib/plan-document-curve-fixture-copy.mjs';

assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV);
const root=process.cwd(),scratch=path.join(root,'.vercel');mkdirSync(scratch,{recursive:true});
const fixture=mkdtempSync(path.join(scratch,'participant-ai-ui-')),app=path.join(fixture,'app'),components=path.join(app,'(identity)/cuenta');mkdirSync(components,{recursive:true});
const componentFiles=['participant-onboarding-next-step.mjs','participant-kyc-preanalysis-view.mjs','participant-panel.js','participant-civil-data-panel.js','participant-civil-data-view.mjs','participant-ocr-usage-view.mjs','participant-kyc-chat-attempt-panel.js','participant-kyc-chat-attempt-view.mjs','participant-account-discovery.js','participant-account-discovery-format.mjs','employee-intake-panel.js','employee-intake-continuity.mjs', 'private-bank-account-panel.js', 'private-bank-account-panel.module.css','participant-panel.module.css','participant-kyc-capture.js','participant-kyc-capture.module.css','kyc-photo-preparation.js','kyc-camera-session.mjs','kyc-image-quality.mjs','field-media-preparation.mjs','workspace-screen.js','workspace-view-routing.mjs','workspace-session-request.mjs','workspace-request-lifecycle.js','workspace-request-lifecycle.mjs','workspace-recovery-journal.mjs','participant-office-account-view.mjs','own-company-number-view.mjs','own-company-templates-view.mjs', 'private-bank-account-format.mjs','company-channel-view.mjs','site-purchase-view.mjs','workspace-recovery-storage.mjs','plan-baseline-view.mjs','plan-source-curve.mjs','attendance-closure-view.mjs'];
const sourcePaths=['scripts/verify-participant-ai-ui.mjs',...componentFiles.map(name=>'src/app/(identity)/cuenta/'+name),...['participant-policy.mjs','workspace-policy.mjs','private-image-upload.mjs','participant-bank-format.mjs','site-register-policy.mjs','participant-onboarding-policy.mjs','participant-kyc-image-set.mjs','capture-quality-policy.mjs'].map(name=>'src/lib/'+name),'src/lib/plan-import-document-curve.mjs','scripts/lib/plan-document-curve-fixture-copy.mjs','src/lib/plan-import-cyp-curve.mjs','src/lib/participant-analysis-consent.mjs'];
const faceGuide='public/kyc/face-guide';
mkdirSync(path.join(fixture,faceGuide),{recursive:true});
for(const asset of ['worker.js','pico.js','facefinder.bin','pico-LICENSE.txt']){
 const relative=faceGuide+'/'+asset;
 sourcePaths.push(relative);
 copyFileSync(path.join(root,relative),path.join(fixture,relative));
 assert.deepEqual(readFileSync(path.join(root,relative)),readFileSync(path.join(fixture,relative)));
}
const sourceManifest=sourcePaths.map(file=>({path:file,sha256:createHash('sha256').update(readFileSync(path.join(root,file))).digest('hex')}));
const headSha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim();
for(const name of componentFiles){const source=path.join(root,'src/app/(identity)/cuenta',name),destination=path.join(components,name);copyFileSync(source,destination);assert.deepEqual(readFileSync(destination),readFileSync(source));}
const capturePolicyPath='src/lib/capture-quality-policy.mjs',capturePolicyDestination=path.join(fixture,'lib/capture-quality-policy.mjs');mkdirSync(path.dirname(capturePolicyDestination),{recursive:true});copyFileSync(path.join(root,capturePolicyPath),capturePolicyDestination);assert.deepEqual(readFileSync(capturePolicyDestination),readFileSync(path.join(root,capturePolicyPath)));
const documentCurveSourceManifest=[];
const {fixtureTransforms:documentCurveFixtureTransforms}=copyPlanDocumentCurveFixture({root,fixture,components,sourceManifest:documentCurveSourceManifest});
for(const ref of documentCurveSourceManifest){const existing=sourceManifest.find(row=>row.path===ref.path);if(existing)assert.equal(existing.sha256,ref.sha256,'Original document dependency source hash');else sourceManifest.push(ref);}
writeFileSync(path.join(fixture,'package.json'),JSON.stringify({private:true}));writeFileSync(path.join(fixture,'next.config.mjs'),`export default {devIndicators:false,turbopack:{root:${JSON.stringify(root)}}};`);
writeFileSync(path.join(app,'layout.js'),`export default function Layout({children}){return <html lang="es"><body style={{margin:0,padding:12,fontFamily:'Arial'}}>{children}</body></html>}`);
const scope='a'.repeat(64),projectId='project-fixture';
writeFileSync(path.join(app,'page.js'),`'use client';import {useState} from 'react';import {ParticipantPanel} from './(identity)/cuenta/participant-panel';import {WorkspaceScreen} from './(identity)/cuenta/workspace-screen';export default function Page(){const [currentScope,setCurrentScope]=useState('${scope}'),[identityActive,setIdentityActive]=useState(true);return <main style={{maxWidth:1000,margin:'auto'}}><button onClick={()=>setCurrentScope('b'.repeat(64))}>Cambiar contexto sintético</button><button onClick={()=>setIdentityActive(value=>!value)}>{identityActive?'Ocultar identidad sintética':'Mostrar identidad sintética'}</button><WorkspaceScreen name="identidad" active={identityActive?'identidad':'mi-whatsapp'}><ParticipantPanel active={identityActive} projectId="${projectId}" scope={currentScope} getSessionToken={async()=> 'synthetic-participant-ai-token'}/></WorkspaceScreen></main>}`);
const port=3124,origin='http://127.0.0.1:'+port,server=spawn(process.execPath,[path.join(root,'node_modules/next/dist/bin/next'),'dev',fixture,'--webpack','--hostname','127.0.0.1','--port',String(port)],{cwd:root,env:{...process.env,NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
let log='',browser;for(const stream of [server.stdout,server.stderr])stream.on('data',data=>{log=(log+data).slice(-12000);});
const serverClosed=new Promise(resolve=>server.once('close',resolve));
const alive=pid=>{try{process.kill(pid,0);return true;}catch(error){if(error.code==='ESRCH')return false;throw error;}};
async function bounded(promise,label){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),10000);})]);}finally{clearTimeout(timer);}}
const picture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==','base64');
const cameraProof=path.join(scratch,'private','kyc-direct-camera-001');mkdirSync(cameraProof,{recursive:true});
const reviewImages=[{id:'document-front',kind:'DOCUMENT_FRONT'},{id:'selfie',kind:'SELFIE'}].map(image=>({...image,bytes:picture.length,contentType:'image/png',sha256:createHash('sha256').update(picture).digest('hex')}));
const checks=[],errors=[];writeFileSync(path.join(scratch,'participant-ai-ui.json'),JSON.stringify({validated:false,running:true,synthetic:true,realProviderCalls:false,checks:[]}));
const allModes=['extract','biometric-only','recover','manual','manual-empty','challenge','challenge-copy','challenge-copy-failure','self'],focus=process.env.PARTICIPANT_AI_UI_FOCUS;
assert.ok(!focus||['clipboard','selfie-camera'].includes(focus));
const widths=focus?[390]:[320,390,768,1280],modes=focus==='selfie-camera'?['self']:focus?['challenge-copy','challenge-copy-failure']:allModes;
async function click(page,text){await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===label&&!b.disabled&&b.getClientRects().length),{},text);const button=await page.evaluateHandle(label=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label&&b.getClientRects().length),text);await button.asElement().click();await button.dispose();}
const wait=(page,text)=>page.waitForFunction(label=>document.body.innerText.includes(label),{},text);
async function chooseSyntheticPhoto(page,kind){
 assert.equal(kind,'front');
 await page.evaluate(async name=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const context=canvas.getContext('2d');context.fillStyle='#dae8ee';context.fillRect(0,0,640,480);context.fillStyle='#243e50';context.font='24px sans-serif';context.fillText('IMAGEN SINTÉTICA · PRUEBA LOCAL',35,240);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),file=new File([blob],name+'.png',{type:'image/png'}),transfer=new DataTransfer();transfer.items.add(file);const fieldset=[...document.querySelectorAll('fieldset')].find(element=>element.getAttribute('aria-label')==='Frente del documento');const input=fieldset.querySelector('input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));},kind);
}
async function reviewSyntheticPhoto(page,title,button,expectCameraFocus=false){
 await page.waitForFunction(label=>{const fieldset=[...document.querySelectorAll('fieldset')].find(element=>element.getAttribute('aria-label')===label);return Boolean(fieldset?.querySelector('img')&&fieldset?.querySelector('input[type=checkbox]'));},{},title);
 assert.equal(await page.evaluate(label=>{const fieldset=[...document.querySelectorAll('fieldset')].find(element=>element.getAttribute('aria-label')===label),checkbox=fieldset.querySelector('input[type=checkbox]');return checkbox.checked;},title),false);
 assert.equal(await page.evaluate(label=>[...document.querySelectorAll('button')].find(element=>element.textContent.trim()===label)?.disabled,button),true);
 if(expectCameraFocus)assert.equal(await page.evaluate(label=>document.activeElement===document.querySelector('fieldset[aria-label="'+label+'"] input[type=checkbox]'),title),true,'A captured photo must focus its explicit local review');
 const checkbox=await page.$('fieldset[aria-label="'+title+'"] input[type=checkbox]');await checkbox.click();await checkbox.dispose();await click(page,button);await page.waitForFunction(label=>{const fieldset=[...document.querySelectorAll('fieldset')].find(element=>element.getAttribute('aria-label')===label);return fieldset?.innerText.includes('Foto preparada. El encuadre y la calidad se comprobarán al enviar.')&&!fieldset.querySelector('input[type=checkbox]');},{},title);
}
async function assertSelfCaptureChoices(page){
 const state=await page.$eval('[data-kyc-capture-step="3"]',root=>{
  const labels=['Enviar para verificar','Solicitar revisión sin comparación facial'];
  return {choices:labels.map(label=>{const button=[...root.querySelectorAll('button')].find(node=>node.textContent.trim()===label);return button?{label,type:button.type,disabled:button.disabled}:null;}),requiredChecks:root.querySelectorAll('input[type=checkbox][required]').length,radios:root.querySelectorAll('input[type=radio]').length,ocr:[...root.querySelectorAll('[class*="optional"] input[type=checkbox]')].map(input=>({required:input.required,checked:input.checked}))};
 });
 assert.deepEqual(state,{choices:[{label:'Enviar para verificar',type:'button',disabled:false},{label:'Solicitar revisión sin comparación facial',type:'button',disabled:false}],requiredChecks:0,radios:0,ocr:[{required:false,checked:false}]});
}
try{
 for(let attempt=0;attempt<90;attempt++){try{const response=await fetch(origin);if(response.ok)break;}catch{}if(server.exitCode!==null)throw Error(log);await new Promise(resolve=>setTimeout(resolve,500));if(attempt===89)throw Error(log);}
 browser=await puppeteer.launch({headless:true,args:['--no-sandbox','--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>;127.0.0.1:'+port]});
 for(const width of widths)for(const mode of [...modes,...(!focus&&[390,1280].includes(width)?['self-three']:[])]){
  const context=await browser.createBrowserContext(),page=await context.newPage();await page.setViewport({width,height:1050});page.on('pageerror',error=>errors.push(error.message));const api=await page.createCDPSession();
  // Intercept only fixture API calls. Pausing dedicated-worker script loads can
  // deadlock Chromium's debugger before the production model has initialized.
  await api.send('Fetch.enable',{patterns:[{urlPattern:origin+'/api/identity/participants*'}]});
  page.on('request',request=>{const url=new URL(request.url());if(url.origin!==origin&&!['data:','blob:'].includes(url.protocol))errors.push('Unexpected external request');});
  page.on('console',message=>{if(/IDENTIDAD [A-Za-z0-9_-]{43}|Persona OCR|12345678/.test(message.text()))errors.push('Sensitive value appeared in a browser log');});
  const challengeMode=mode.startsWith('challenge'),selfMode=['self','self-three'].includes(mode);
  await page.evaluateOnNewDocument(failing=>{window.__clipboardWrites=[];Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__clipboardWrites.push(text);if(failing)throw new Error('Synthetic clipboard permission denial');}}});},mode==='challenge-copy-failure');
  if(selfMode)await page.evaluateOnNewDocument(()=>{
   window.__cameraRequests=[];window.__cameraStops=0;
   window.__listCameraCalls=0;
   Object.defineProperty(navigator.mediaDevices,'enumerateDevices',{configurable:true,value:async()=>{
    window.__listCameraCalls++;
    return [{kind:'videoinput',deviceId:'synthetic-integrated',label:'Webcam de ensayo'},{kind:'audioinput',deviceId:'synthetic-audio',label:'Micrófono'},{kind:'videoinput',deviceId:'synthetic-phone-camera',label:'Celular vinculado de ensayo'}];
   }});
   Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async constraints=>{
    window.__cameraRequests.push(constraints);if(window.__cameraRequests.length===1)throw new DOMException('Synthetic permission denial','NotAllowedError');
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const context=canvas.getContext('2d');const draw=()=>{context.fillStyle='#183649';context.fillRect(0,0,640,480);context.strokeStyle='#efbb71';context.lineWidth=6;context.strokeRect(190,60,260,350);context.fillStyle='white';context.font='20px sans-serif';context.fillText('CÁMARA SINTÉTICA · PRUEBA LOCAL',100,450);};draw();
    const stream=canvas.captureStream(5),timer=setInterval(draw,100);for(const track of stream.getTracks()){const stop=track.stop.bind(track);track.stop=()=>{clearInterval(timer);window.__cameraStops++;stop();};}return stream;
   }});
  });
  let row={id:'worker-fixture',name:'Persona sintética',active:true,revision:'2026-10-05T00:00:00.000001',status:challengeMode?'INVITED':'ACTIVE',self:selfMode,accountLinked:!challengeMode,invitation:null,kycChatChallenge:null,permissions:{attendance:false,report:false},identityCertified:false,whatsAppAccessGranted:false,kyc:{status:selfMode||challengeMode?'NOT_SUBMITTED':'PENDING_REVIEW',submissionId:selfMode||challengeMode?null:'kyc-fixture',ocrConsent:{allowed:!['manual','manual-empty','biometric-only'].includes(mode)},biometricConsent:{allowed:['extract','biometric-only'].includes(mode)},images:mode==='manual'?reviewImages:[],processing:null}};
  const posts=[],queries=[],privateImageReads=[];let receipt;
  const snapshot=()=>({scope,projectId,canManage:!selfMode,canInvite:false,canManageOfficeRoles:false,existingAccounts:[],records:[row],privacyNotice:{version:PARTICIPANT_NOTICE_VERSION,text:PARTICIPANT_NOTICE},...(mode==='self-three'?{documentBackNotice:{version:PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,text:PARTICIPANT_DOCUMENT_BACK_NOTICE,sha256:PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256}}:{}),externalOcrNotice:selfMode?participantOcrNotice(PARTICIPANT_AUTO_OCR_NOTICE_VERSION):{version:PARTICIPANT_OCR_NOTICE_VERSION,text:PARTICIPANT_OCR_NOTICE},privateBiometricNotice:selfMode?participantBiometricNotice(PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION):{version:PARTICIPANT_BIOMETRIC_NOTICE_VERSION,text:PARTICIPANT_BIOMETRIC_NOTICE}});
  const respond=(requestId,type,body)=>api.send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:type},{name:'Cache-Control',value:'private, no-store'}],body:Buffer.from(body).toString('base64')});
  api.on('Fetch.requestPaused',async({requestId,request})=>{try{
   const send=value=>respond(requestId,'application/json',JSON.stringify(value));
   const url=new URL(request.url);
   assert.equal(url.origin,origin);assert.equal(url.pathname,'/api/identity/participants');
   assert.equal(Object.entries(request.headers).find(([name])=>name.toLowerCase()==='authorization')?.[1],'Bearer synthetic-participant-ai-token');
   if(url.searchParams.has('imageId')){assert.equal(mode,'manual');assert.equal(request.method,'GET');assert.equal(url.searchParams.get('projectId'),projectId);assert.equal(url.searchParams.get('scope'),scope);assert.equal(url.searchParams.get('workerId'),row.id);const imageId=url.searchParams.get('imageId');assert.equal(imageId,reviewImages[privateImageReads.length]?.id);privateImageReads.push(imageId);return respond(requestId,'image/png',picture);}
   if(request.method==='POST'){
    const body=JSON.parse(request.postData);posts.push(body);assert.equal(body.projectId,projectId);assert.equal(body.scope,scope);
    if(challengeMode){assert.equal(body.action,'PREPARE_KYC_CHAT');assert.deepEqual(Object.keys(body.payload).sort(),['revision','workerId']);const challengeId='kyc_chat_'+'b'.repeat(32),expiresAt=new Date(Date.now()+86400000).toISOString();row={...row,kycChatChallenge:{id:challengeId,status:'PENDING',expiresAt,conversationExpiresAt:null,expired:false,canPrepare:false,canCancel:true,blockedCode:null}};receipt={scope,saved:true,receiptId:'participant-fixture',participant:row,kind:'PREPARE_KYC_CHAT',challengeId,code:'IDENTIDAD '+'a'.repeat(43),codeUnavailable:false,expiresAt};return send(receipt);}
    assert.equal(body.action,'PROCESS_KYC');assert.equal(body.payload.submissionId,'kyc-fixture');
    if(mode==='recover')return send({scope,state:'PROCESSING',definitive:false,workerId:row.id,submissionId:'kyc-fixture',expiresAt:'2026-10-06T00:00:00Z',retryAfterExpiration:false});
    row={...row,kyc:{...row.kyc,processing:{status:mode==='biometric-only'?'ADVISORY_UNREVIEWED':'EXTRACTED_UNVERIFIED',...(mode==='biometric-only'?{}:{fields:{nombreCompleto:'Persona OCR privada',dni:'12345678',cuil:null}}),biometrics:{status:'ADVISORY_UNREVIEWED',faceSimilarity:0.61,captureRiskSignal:0.15,livenessVerified:false}}}};receipt={scope,saved:true,receiptId:'participant-fixture',participant:row};return send(receipt);
   }
   if(url.searchParams.has('operationId')){queries.push(url.searchParams.get('operationId'));return send(receipt?{state:'RECORDED',...receipt}:{scope,state:'PROCESSING',definitive:false,workerId:row.id,submissionId:'kyc-fixture',expiresAt:'2026-10-06T00:00:00Z',retryAfterExpiration:false});}
   return send(snapshot());
  }catch(error){errors.push(error.message);await api.send('Fetch.failRequest',{requestId,errorReason:'Failed'}).catch(()=>{});}});
  await page.goto(origin,{waitUntil:'networkidle0',timeout:90000});await click(page,'Consultar participantes');await wait(page,'Persona sintética');
  if(['extract','biometric-only','recover'].includes(mode)){
   await click(page,mode==='biometric-only'?'Preparar comparación facial':'Preparar lectura asistida');assert.equal(posts.length,0);await wait(page,mode==='biometric-only'?'autorizó la comparación facial privada':'El participante autorizó la lectura asistida del frente del documento según su aviso de privacidad.');if(mode==='biometric-only')assert.equal(await page.evaluate(()=>document.body.innerText.includes('El participante autorizó la lectura asistida del frente del documento según su aviso de privacidad.')),false);await click(page,mode==='biometric-only'?'Comparar fotografías en privado':'Leer texto del documento');
   if(['extract','biometric-only'].includes(mode)){if(mode==='extract')await wait(page,'Texto extraído sin verificar');else assert.equal(await page.evaluate(()=>document.body.innerText.includes('Texto extraído sin verificar')),false);await wait(page,'Prueba de vida no verificada');assert.ok(await page.evaluate(()=>document.body.innerText.includes('Pendiente de revisión humana')));assert.equal(posts.length,1);}
   else{await wait(page,'El análisis está en curso');await click(page,'Comprobar el mismo intento');await wait(page,'El análisis está en curso');assert.equal(posts.length,1);assert.equal(queries.length,1);assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Reintentar exactamente'))),false);}
  }else if(mode==='manual'){assert.equal(await page.evaluate(()=>document.body.innerText.includes('Preparar lectura asistida')),false);const reviewSection=await page.evaluateHandle(()=>[...document.querySelectorAll('summary')].find(element=>element.textContent.trim()==='Cuenta existente y revisión'));assert.ok(reviewSection.asElement());await reviewSection.asElement().click();await reviewSection.dispose();assert.ok(await page.evaluate(()=>document.body.innerText.includes('Registrar revisión humana')));assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Registrar revisión humana')?.disabled),true);assert.deepEqual(privateImageReads,[]);assert.equal(posts.length,0);await click(page,'Consultar documento privado');await page.waitForFunction(()=>document.querySelectorAll('article img').length===1);assert.deepEqual(privateImageReads,['document-front']);assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Registrar revisión humana')?.disabled),true);assert.equal(posts.length,0);await click(page,'Consultar fotografía');await page.waitForFunction(()=>document.querySelectorAll('article img').length===2);assert.deepEqual(privateImageReads,['document-front','selfie']);assert.deepEqual(await page.evaluate(()=>{const buttons=[...document.querySelectorAll('button')].filter(button=>button.textContent.trim()==='Registrar revisión humana');return {count:buttons.length,disabled:buttons[0]?.disabled,participant:buttons[0]?.closest('article')?.innerText.includes('Persona sintética'),pending:buttons[0]?.closest('article')?.innerText.includes('Pendiente de revisión humana')};}),{count:1,disabled:false,participant:true,pending:true});await click(page,'Registrar revisión humana');await page.waitForFunction(()=>{const title=document.querySelector('form h4');return title?.textContent==='Decisión del responsable'&&document.activeElement===title;});assert.deepEqual(await page.evaluate(()=>{const form=document.querySelector('form');return {participant:form?.innerText.includes('Participante: Persona sintética'),reference:form?.innerText.includes('Referencia de la ficha: worker-fixture · Presentación: kyc-fixture'),decisions:[...form.querySelectorAll('select option')].map(option=>option.value),reasonRequired:form.querySelector('textarea')?.required};}),{participant:true,reference:true,decisions:['APPROVED','REJECTED'],reasonRequired:true});assert.equal(posts.length,0);}
  else if(mode==='manual-empty'){const reviewSection=await page.evaluateHandle(()=>[...document.querySelectorAll('summary')].find(element=>element.textContent.trim()==='Cuenta existente y revisión'));assert.ok(reviewSection.asElement());await reviewSection.asElement().click();await reviewSection.dispose();assert.equal(await page.evaluate(()=>document.querySelector('[data-onboarding-step]')?.dataset.onboardingStep),'WAIT_REVIEW');assert.equal(await page.evaluate(()=>document.body.innerText.includes('Registrar revisión humana')),false);assert.equal(await page.evaluate(()=>document.querySelectorAll('form,article img').length),0);assert.deepEqual(privateImageReads,[]);assert.equal(posts.length,0);}
  else if(challengeMode){
   assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].some(button=>button.textContent.trim()==='Preparar identidad por WhatsApp')),false,'An invited account without an accepted link cannot start identity chat');assert.equal(posts.length,0);
   row={...row,status:'ACTIVE',accountLinked:true};assert.deepEqual(row.permissions,{attendance:false,report:false});assert.equal(row.identityCertified,false);assert.equal(row.whatsAppAccessGranted,false);
   await click(page,'Consultar participantes');await wait(page,'Participación activa en esta obra');await click(page,'Preparar identidad por WhatsApp');assert.equal(posts.length,0);await click(page,'Crear código privado');await wait(page,'IDENTIDAD '+'a'.repeat(43));assert.equal(posts.length,1);assert.deepEqual(await page.evaluate(()=>window.__clipboardWrites),[]);if(mode!=='challenge'){await click(page,'Copiar mensaje para WhatsApp');await wait(page,mode==='challenge-copy'?'Mensaje copiado. Entregalo sólo al participante. Debe enviarlo desde su teléfono registrado al WhatsApp empresarial de esta obra.':'No se pudo copiar. Seleccioná el mensaje visible y copialo manualmente.');assert.deepEqual(await page.evaluate(()=>window.__clipboardWrites),['IDENTIDAD '+'a'.repeat(43)]);assert.equal(await page.evaluate(()=>document.querySelector('code')?.textContent),'IDENTIDAD '+'a'.repeat(43));assert.equal(posts.length,1);await click(page,'Cambiar contexto sintético');}else await click(page,'Ocultar código');assert.equal(await page.evaluate(()=>document.body.innerText.includes('IDENTIDAD ')),false);assert.equal(await page.evaluate(()=>document.body.innerText.includes('Mensaje copiado.')||document.body.innerText.includes('No se pudo copiar.')),false);assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].some(button=>button.textContent.includes('Copiar mensaje para WhatsApp'))),false);}
  else if(mode==='self-three'){
   await click(page,'Presentar mi identidad');assert.deepEqual(await page.evaluate(()=>window.__cameraRequests),[]);assert.equal(posts.length,0);
   for(const [index,title,button]of[[0,'Frente del documento','Usar documento revisado'],[1,'Dorso del documento','Usar documento revisado'],[2,'Fotografía del rostro','Usar fotografía revisada']]){
    if(index===1){await click(page,'Continuar al dorso');await wait(page,'Paso 2 de 3');const backChoice=await page.evaluateHandle(()=>[...document.querySelectorAll('label')].find(label=>label.textContent.includes('Leí el aviso y autorizo agregar el dorso')).querySelector('input'));assert.equal(await backChoice.evaluate(input=>input.checked),false);await backChoice.asElement().click();await backChoice.dispose();}
    if(index===2){await click(page,'Continuar a la selfie');await wait(page,'Paso 3 de 3');}
    assert.equal(await page.$$eval('fieldset[aria-label="'+title+'"] input[type=file]',inputs=>inputs.length),index===2?0:1,'File selection is reserved for documents');
    await click(page,'Usar cámara');if(index===0){await wait(page,'No se habilitó la cámara.');await click(page,'Usar cámara');}
    await page.waitForFunction(label=>{const fieldset=document.querySelector('fieldset[aria-label="'+label+'"]');return fieldset.querySelector('video')?.videoWidth===640&&[...fieldset.querySelectorAll('button')].some(button=>button.textContent==='Tomar fotografía'&&!button.disabled);},{},title);
    assert.deepEqual(await page.evaluate(()=>{const request=window.__cameraRequests.at(-1);return{audio:request.audio,facing:request.video.facingMode.ideal};}),{audio:false,facing:index===2?'user':'environment'});assert.equal(posts.length,0);
    // A phone already is the camera: the linked-phone option is a computer path and is not offered there.
    if(index===2&&!await page.evaluate(()=>matchMedia('(max-width:760px)').matches)){
     const field='fieldset[aria-label="Fotografía del rostro"]';
     const originals=await page.$$eval('fieldset img',images=>images.map(image=>image.src));
     assert.equal(originals.length,2);assert.equal(await page.evaluate(()=>window.__listCameraCalls),0);
     const summary=await page.evaluateHandle(selector=>[...document.querySelector(selector).querySelectorAll('summary')].find(node=>node.textContent==='Usar el celular como cámara'),field);
     await summary.asElement().click();await summary.dispose();await click(page,'Buscar cámaras');
     await page.waitForSelector(field+' select');
     assert.deepEqual(await page.$$eval(field+' option',options=>options.map(option=>option.textContent)),['Elegí una cámara','Webcam de ensayo','Celular vinculado de ensayo']);
     await page.select(field+' select','synthetic-phone-camera');const stops=await page.evaluate(()=>window.__cameraStops);
     await click(page,'Abrir cámara elegida');
     await page.waitForFunction(({field,stops})=>window.__cameraRequests.at(-1)?.video?.deviceId?.exact==='synthetic-phone-camera'&&window.__cameraStops>stops&&document.querySelector(field+' video')?.readyState>=2,{}, {field,stops});
     assert.equal(await page.evaluate(()=>window.__cameraRequests.at(-1).audio),false);
     assert.deepEqual(await page.$$eval('fieldset img',images=>images.map(image=>image.src)),originals);
     assert.equal(posts.length,0);
    }
    if(index===0)await page.screenshot({path:path.join(cameraProof,'camera-document-'+width+'.png'),fullPage:true});
    await click(page,'Tomar fotografía');await reviewSyntheticPhoto(page,title,button,true);assert.equal(posts.length,0);assert.equal(await page.evaluate(()=>[...document.querySelectorAll('video')].every(video=>video.srcObject===null)),true);
   }
   assert.equal(await page.evaluate(()=>document.querySelectorAll('fieldset img').length),3);const previews=await page.$$eval('fieldset img',images=>images.map(image=>image.src));await click(page,'Volver al dorso');await click(page,'Volver al frente');await click(page,'Continuar al dorso');assert.equal(await page.evaluate(()=>[...document.querySelectorAll('label')].find(label=>label.textContent.includes('Leí el aviso y autorizo agregar el dorso')).querySelector('input').checked),true);await click(page,'Continuar a la selfie');assert.deepEqual(await page.$$eval('fieldset img',images=>images.map(image=>image.src)),previews);assert.equal(await page.evaluate(()=>document.querySelectorAll('fieldset input[type=checkbox]').length),0);await assertSelfCaptureChoices(page);await page.$eval('form',form=>form.requestSubmit());await wait(page,'Elegí una de las dos opciones de envío para presentar las imágenes.');await assertSelfCaptureChoices(page);assert.equal(posts.length,0);
  }
  else{
   await click(page,'Presentar mi identidad');assert.equal(await page.evaluate(()=>document.querySelector('form').innerText.includes('worker-fixture')),false);assert.deepEqual(await page.evaluate(()=>window.__cameraRequests),[]);assert.equal(posts.length,0);
   await chooseSyntheticPhoto(page,'front');assert.equal(posts.length,0);await reviewSyntheticPhoto(page,'Frente del documento','Usar documento revisado');assert.equal(posts.length,0);await click(page,'Continuar al dorso');await wait(page,'Paso 2 de 3');await click(page,'Continuar sin dorso');await wait(page,'Paso 3 de 3');
   assert.equal(await page.$('fieldset[aria-label="Fotografía del rostro"] input[type=file]'),null);
   assert.deepEqual(await page.evaluate(()=>window.__cameraRequests),[]);await click(page,'Usar cámara');await wait(page,'No se habilitó la cámara.');assert.equal(posts.length,0);await click(page,'Usar cámara');await page.waitForFunction(()=>document.querySelector('video[aria-label="Vista previa de cámara: fotografía del rostro"]')?.videoWidth===640&&[...document.querySelectorAll('button')].some(button=>button.textContent==='Tomar fotografía'&&!button.disabled));
   assert.deepEqual(await page.evaluate(()=>window.__cameraRequests.map(request=>({audio:request.audio,facing:request.video.facingMode.ideal}))),[{audio:false,facing:'user'},{audio:false,facing:'user'}]);assert.equal(await page.evaluate(()=>document.querySelector('video[aria-label="Vista previa de cámara: fotografía del rostro"]').dataset.mirrored),'true');assert.equal(posts.length,0);
   try{await wait(page,'Mirá a la cámara y ubicá tu rostro dentro de la guía.');}
   catch(error){
    const hints=await page.$$eval('fieldset[aria-label="Fotografía del rostro"] [role=status]',items=>items.map(item=>item.textContent));
    throw new Error('Synthetic live camera did not report FACE_MISSING: '+JSON.stringify({width,hints,workers:page.workers().map(worker=>new URL(worker.url()).pathname)}),{cause:error});
   }
   assert.ok(page.workers().some(worker=>new URL(worker.url()).pathname==='/kyc/face-guide/worker.js'),'The local model analyzed the synthetic camera with no face');
   assert.equal(posts.length,0,'Streaming guidance must not post a photo');
   if([390,1280].includes(width))await page.screenshot({path:path.join(cameraProof,'camera-selfie-'+width+'.png'),fullPage:true});
   await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Cerrar cámara'&&button.getClientRects().length).focus());await page.keyboard.press('Enter');await page.waitForFunction(()=>document.activeElement?.textContent==='Usar cámara'&&[...document.querySelectorAll('video')].every(video=>video.srcObject===null));await page.keyboard.press('Enter');await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(button=>button.textContent==='Tomar fotografía'&&!button.disabled&&button.getClientRects().length));
   await click(page,'Tomar fotografía');await reviewSyntheticPhoto(page,'Fotografía del rostro','Usar fotografía revisada',true);assert.equal(posts.length,0);assert.ok(await page.evaluate(()=>window.__cameraStops>0));assert.equal(await page.evaluate(()=>[...document.querySelectorAll('video')].every(video=>video.srcObject===null)),true);
   const localPreviews=await page.$$eval('fieldset img',images=>images.map(image=>image.src));await page.evaluate(()=>{const fieldset=document.querySelector('fieldset[aria-label="Fotografía del rostro"]');[...fieldset.querySelectorAll('details')].find(element=>element.querySelector('summary')?.textContent==='Cambiar fotografía').open=true;});await click(page,'Repetir con cámara');await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(button=>button.textContent==='Tomar fotografía'&&!button.disabled&&button.getClientRects().length));/* On a phone the camera fills the screen, so the person closes it before leaving the step. */if(await page.evaluate(()=>matchMedia('(max-width:760px)').matches))await click(page,'Cerrar cámara');await click(page,'Volver al dorso');assert.equal(await page.evaluate(()=>[...document.querySelectorAll('video')].every(video=>video.srcObject===null)),true);await click(page,'Continuar sin dorso');assert.deepEqual(await page.$$eval('fieldset img',images=>images.map(image=>image.src)),localPreviews);assert.equal(await page.evaluate(()=>document.querySelectorAll('fieldset input[type=checkbox]').length),0);assert.equal(posts.length,0);
   await page.evaluate(()=>document.querySelectorAll('details').forEach(element=>{element.open=true;}));await assertSelfCaptureChoices(page);await wait(page,'Privacidad y opciones');assert.equal(posts.length,0);
   await page.$eval('form',form=>form.requestSubmit());await wait(page,'Elegí una de las dos opciones de envío para presentar las imágenes.');await assertSelfCaptureChoices(page);assert.equal(posts.length,0);
   await click(page,'Repetir con cámara');await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(button=>button.textContent==='Tomar fotografía'&&!button.disabled&&button.getClientRects().length));/* The full-screen phone camera covers this harness control: the screen change is triggered without a pointer there. */if(await page.evaluate(()=>matchMedia('(max-width:760px)').matches))await page.evaluate(()=>{const button=[...document.querySelectorAll('button')].find(candidate=>candidate.textContent.trim()==='Ocultar identidad sintética');button.focus();button.click();});else await click(page,'Ocultar identidad sintética');await page.waitForFunction(()=>document.querySelector('[data-workspace-screen="identidad"]').hidden&&[...document.querySelectorAll('video')].every(video=>video.srcObject===null));assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'Mostrar identidad sintética');await click(page,'Mostrar identidad sintética');await wait(page,'Paso 3 de 3');assert.deepEqual(await page.$$eval('fieldset img',images=>images.map(image=>image.src)),localPreviews);await assertSelfCaptureChoices(page);assert.equal(posts.length,0);
  }
  const stored=await page.evaluate(()=>JSON.stringify([Object.values(localStorage),Object.values(sessionStorage)]));assert.doesNotMatch(stored,/Persona OCR|12345678|IDENTIDAD|synthetic-participant-ai-token|faceSimilarity|data:image/);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Horizontal overflow '+mode+' '+width);
  checks.push({width,mode,posts:posts.length,recoveryReads:queries.length,privateImageReads,sensitiveStorage:false});await context.close();
 }
 assert.deepEqual(errors,[]);
}catch(error){console.error(log);throw error;}finally{
 let cleanupError;
 const ownedBrowser=browser?.process();
 try{await bounded(browser?.close(),'OWNED_BROWSER_CLOSE_TIMEOUT');}catch{browser?.disconnect();}
 try{
  if(ownedBrowser&&alive(ownedBrowser.pid)){
   if(process.platform==='win32'){try{execFileSync('taskkill.exe',['/PID',String(ownedBrowser.pid),'/T','/F'],{stdio:'ignore',timeout:10000,windowsHide:true});}catch(error){if(alive(ownedBrowser.pid))throw error;}}
   else ownedBrowser.kill('SIGKILL');
   for(let attempt=0;attempt<40&&alive(ownedBrowser.pid);attempt++)await new Promise(resolve=>setTimeout(resolve,50));
  }
  if(ownedBrowser)assert.equal(alive(ownedBrowser.pid),false,'Owned browser must close before PASS');
 }catch(error){cleanupError=error;}
 // These processes were spawned by this isolated harness. Windows must stop
 // the Next worker as well as its parent before removing the private fixture.
 if(process.platform==='win32'&&server.pid&&server.exitCode===null){assert.ok(server.spawnargs.includes(fixture));try{execFileSync('taskkill.exe',['/PID',String(server.pid),'/T','/F'],{stdio:'ignore',timeout:10000,windowsHide:true});}catch(error){if(alive(server.pid))throw error;}}
 else server.kill();
 await bounded(serverClosed,'OWNED_NEXT_CLOSE_TIMEOUT');
 assert.ok(path.isAbsolute(fixture)&&path.dirname(path.resolve(fixture))===path.resolve(scratch));assert.equal(lstatSync(scratch).isSymbolicLink(),false);assert.equal(lstatSync(fixture).isSymbolicLink(),false);const resolvedFixture=realpathSync(fixture),resolvedScratch=realpathSync(scratch);assert.equal(path.dirname(resolvedFixture),resolvedScratch);assert.equal(path.resolve(fixture).toLowerCase(),resolvedFixture.toLowerCase());rmSync(resolvedFixture,{recursive:true,force:true});
 assert.equal(existsSync(fixture),false);
 if(cleanupError)throw cleanupError;
}
assert.deepEqual(sourcePaths.map(file=>({path:file,sha256:createHash('sha256').update(readFileSync(path.join(root,file))).digest('hex')})),sourceManifest,'Source files changed during participant AI UI validation');
assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),headSha,'HEAD changed during participant AI UI validation');
writeFileSync(path.join(scratch,'participant-ai-ui.json'),JSON.stringify({validated:true,fullSuite:!focus,widths,synthetic:true,realProviderCalls:false,checkedAt:new Date().toISOString(),headSha,sourceManifest,harnessSha256:sourceManifest[0].sha256,checks,serverClosed:true,fixtureRemoved:true,documentCurveSourceManifest,fixtureTransforms:documentCurveFixtureTransforms},null,2));
console.log(JSON.stringify({validated:true,fullSuite:!focus,checks:checks.length,synthetic:true,realProviderCalls:false,serverClosed:true,fixtureRemoved:true}));
// All owned processes and the fixture were checked above; Puppeteer's Windows
// disconnect may leave inert handles that must not keep this CLI alive.
process.stdout.write('',()=>process.exit(0));
