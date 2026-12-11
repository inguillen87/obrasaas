import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import next from 'next';
import puppeteer from 'puppeteer';
import jsQR from 'jsqr';
import sharp from 'sharp';
import {createParticipantHandlers} from '../src/lib/participant-http.mjs';
import {createParticipantStore} from '../src/lib/participant-store.mjs';
import {createSelfieHandoffHandler} from '../src/lib/selfie-handoff-http.mjs';
import {assertCapturedSelfie,takeSyntheticSelfie} from './lib/synthetic-selfie-camera.mjs';
import {createSelfieHandoffPostgresFixture} from '../tests/fixtures/selfie-handoff-postgres.mjs';

const root=process.cwd();
const scratch=path.resolve(root,'.vercel','private');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pcToken=()=> 'local-handoff-desktop';
const phoneToken=()=> 'local-handoff-phone';

// Assemble a throwaway Next app from the actual product sources. The only
// replacement module is Clerk; both browser sessions get the same user and org.
async function writeApp(dir,db){
 const app=path.join(dir,'src','app');
 const capture=path.join('src','app','(identity)','cuenta');
 const mobile=path.join('src','app','cuenta','continuar-selfie');
 for(const folder of [capture,mobile,'src/lib','public/kyc/face-guide']){
  await cp(path.join(root,folder),path.join(dir,folder),{recursive:true});
 }
 // Only test entry points are routable; the rest of the source is imported by them.
 await rm(path.join(dir,capture,'page.js'),{force:true});
 await writeFile(path.join(dir,'package.json'),JSON.stringify({name:'local-device-handoff-proof',private:true}));
 const clerk=path.join(dir,'clerk-fixture.js');
 await writeFile(clerk,`'use client';
 export const ClerkProvider=({children})=>children;
 const organization={id:${JSON.stringify(db.mobile.organizationId)},name:'Obra de prueba'};
 const getToken=async()=>${JSON.stringify(phoneToken())};
 const membership={organization};
 export const useAuth=()=>({isLoaded:true,isSignedIn:true,userId:${JSON.stringify(db.mobile.userId)},sessionId:${JSON.stringify(db.mobile.sessionId)},orgId:organization.id,getToken});
 export const useOrganizationList=()=>({isLoaded:true,userMemberships:{data:[membership],hasNextPage:false}});
 export const useClerk=()=>({openSignIn(){throw new Error('The synthetic session is already signed in');}});
 `);
 await writeFile(path.join(dir,'next.config.mjs'),`export default {devIndicators:false,turbopack:{root:${JSON.stringify(root)}},webpack(config){config.resolve.alias['@clerk/nextjs$']=${JSON.stringify(clerk)};return config;}};`);
 await writeFile(path.join(app,'layout.js'),`export default function Layout({children}){return <html lang="es"><body>{children}</body></html>}`);
 await writeFile(path.join(app,'page.js'),`'use client';
 import {ParticipantPanel} from './(identity)/cuenta/participant-panel';
 import {SelfieHandoffProvider} from './(identity)/cuenta/selfie-handoff-desktop';
 const token=async()=>${JSON.stringify(pcToken())};
 export default function Page(){return <SelfieHandoffProvider><ParticipantPanel projectId=${JSON.stringify(db.context.projectId)} scope=${JSON.stringify(db.context.scope)} getSessionToken={token} active presentation="own-identity"/></SelfieHandoffProvider>}
 `);
 await writeFile(path.join(dir,mobile,'page.js'),`import {MobileSelfieEntry} from './mobile-selfie-entry';export default function Page(){return <MobileSelfieEntry publishableKey="local-provider-fixture"/>}`);
}

async function click(page,text){
 const handle=await page.waitForFunction(label=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()===label&&!button.disabled&&button.getClientRects().length),{timeout:25000},text);
 try{await handle.asElement().click();}finally{await handle.dispose();}
}

async function documentSide(page,dir,title,ink){
 const selector='fieldset[aria-label="'+title+'"]';
 const imagePath=path.join(dir,ink+'.png');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="white"/><rect x="65" y="70" width="510" height="340" fill="'+ink+'"/><path d="M110 160h390M110 185h310M110 210h395M110 235h200" stroke="white" stroke-width="7"/></svg>';
 await sharp(Buffer.from(svg)).png().toFile(imagePath);
 const input=await page.waitForSelector(selector+' input[type=file]',{visible:true});
 await input.uploadFile(imagePath);
 await page.waitForSelector(selector+' img',{visible:true});
 await page.click(selector+' input[type=checkbox]');
 await click(page,'Usar documento revisado');
 await page.waitForFunction(s=>document.querySelector(s)?.innerText.includes('Foto preparada.'),{},selector);
 return (await readFile(imagePath)).toString('base64');
}

async function prove({db,dir}){
 await writeApp(dir,db);
 const events=[],errors=[],paths=[],networkViolations=[];
 let persistedEncrypted=false,deletedAfterAck=false;
 const verify=async headers=>headers.get('authorization')==='Bearer '+pcToken()?db.desktop:
  headers.get('authorization')==='Bearer '+phoneToken()?db.mobile:{authenticated:false};
 const handoff=createSelfieHandoffHandler({verify,store:db.store});
 const participants=createParticipantHandlers({verify,store:createParticipantStore({workspace:db.workspace,connect:db.connect,environment:{}})});
 let nextApp,browser,phoneBrowser,origin,web,server,pc,phone;
 try{
  server=createServer(async(req,res)=>{
   try{
    const url=new URL(req.url,origin||'http://127.0.0.1');
    paths.push(url.pathname+url.search);
    if(!url.pathname.startsWith('/api/identity/'))return await web(req,res);
    const body=[];
    for await(const chunk of req)body.push(chunk);
    const data=Buffer.concat(body),headers=new Headers(req.headers);
    // Exercise the production same-origin guard. Only the bound loopback origin
    // is mapped to its canonical origin, like a local reverse proxy.
    if(headers.get('origin')===origin)headers.set('origin','https://obrasaas.com');
    const request=new Request('https://obrasaas.com'+url.pathname+url.search,{method:req.method,headers,...(data.length?{body:data}:{})});
    const route=url.pathname==='/api/identity/selfie-handoff'?handoff:
     url.pathname==='/api/identity/participants'&&req.method==='GET'?participants.GET:null;
    assert.ok(route,'Unexpected API mutation/endpoint; the pilot must stop before submitting KYC');
    const payload=data.length?JSON.parse(data):null;
    const response=await route(request),result=await response.json();
    if(response.ok&&['upload','ack'].includes(payload?.action)){
     const stored=await db.pool.query('SELECT iv,ciphertext FROM public."SelfieHandoff" WHERE id=$1',[payload.id]);
     if(payload.action==='upload'){
      assert.equal(stored.rowCount,1);assert.equal(stored.rows[0].ciphertext.toString('base64url'),payload.envelope.ciphertext);
      assert.equal(stored.rows[0].iv.toString('base64url'),payload.envelope.iv);
      persistedEncrypted=true;
     }else{assert.equal(stored.rowCount,0);deletedAfterAck=true;}
    }
    events.push({action:payload?.action||'read-own-profile',status:response.status,code:result.code||null});
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(JSON.stringify(result));
   }catch(error){errors.push(error.message);if(!res.headersSent)res.writeHead(500);res.end();}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;origin='http://127.0.0.1:'+port;
  nextApp=next({dev:true,webpack:true,dir,hostname:'127.0.0.1',port,httpServer:server});
  await nextApp.prepare();web=nextApp.getRequestHandler();
  // Compile both dev routes before a browser owns an unsaved identity draft.
  for(const route of ['/','/cuenta/continuar-selfie']){
   const warm=await fetch(origin+route);assert.equal(warm.status,200);await warm.text();
  }
  const launch={headless:true,...(process.platform==='win32'?{channel:'chrome'}:{}),args:['--no-sandbox','--disable-setuid-sandbox']};
  browser=await puppeteer.launch(launch);
  const mobileExecutable=process.env.SELFIE_LAB_MOBILE_EXECUTABLE;
  if(mobileExecutable)assert.ok(path.isAbsolute(mobileExecutable),'Choose an absolute path for the second browser');
  phoneBrowser=await puppeteer.launch(mobileExecutable?{...launch,channel:undefined,executablePath:mobileExecutable}:launch);
  const browserProfile=instance=>instance.process().spawnargs.find(arg=>arg.startsWith('--user-data-dir='));
  assert.ok(browserProfile(browser)&&browserProfile(phoneBrowser)&&browserProfile(browser)!==browserProfile(phoneBrowser),'The two devices need independent browser profiles');
  if(mobileExecutable)assert.equal(path.resolve(phoneBrowser.process().spawnfile),path.resolve(mobileExecutable));
  pc=await browser.newPage();phone=await phoneBrowser.newPage();
  for(const page of [pc,phone]){
   await page.setRequestInterception(true);
   page.on('request',request=>{
    const url=new URL(request.url());
    if(['http:','https:'].includes(url.protocol)&&url.origin!==origin){networkViolations.push(url.origin);void request.abort();}else void request.continue();
   });
   page.on('pageerror',error=>errors.push(error.message));
   page.on('dialog',async dialog=>{
    if(dialog.type()!=='beforeunload')errors.push('Unexpected dialog: '+dialog.type());
    await dialog.dismiss();
   });
  }
  await pc.setViewport({width:1280,height:900});await phone.setViewport({width:390,height:844,isMobile:true});
  await pc.goto(origin,{waitUntil:'domcontentloaded',timeout:120000});
  await click(pc,'Presentar mi identidad');
  // The whole-presentation phone invite is a plain deep link: no key, token or person.
  await click(pc,'Continuar en el celular');
  const invite=await pc.waitForSelector('[data-phone-capture-invite="open"] img',{visible:true});
  const invitePng=await invite.evaluate(image=>image.src.split(',')[1]);
  const inviteRaw=await sharp(Buffer.from(invitePng,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const inviteScan=jsQR(Uint8ClampedArray.from(inviteRaw.data),inviteRaw.info.width,inviteRaw.info.height);
  assert.ok(inviteScan,'The whole-presentation QR must be decodable');
  const inviteAddress=new URL(inviteScan.data);
  assert.equal(inviteAddress.origin,origin);assert.equal(inviteAddress.pathname,'/cuenta');assert.equal(inviteAddress.hash,'#participant-title');
  assert.deepEqual([...inviteAddress.searchParams],[['seccion','identidad'],['obra',db.context.projectId]]);
  await click(pc,'Seguir en esta computadora');
  await pc.waitForSelector('[data-phone-capture-invite]:not([data-phone-capture-invite="open"])',{visible:true});
  const front=await documentSide(pc,dir,'Frente del documento','navy');
  await click(pc,'Continuar al dorso');
  await pc.click('[data-kyc-capture-step="2"] label input[type=checkbox]:not(fieldset input)');
  const back=await documentSide(pc,dir,'Dorso del documento','maroon');
  assert.notEqual(front,back);await click(pc,'Continuar a la selfie');
  await click(pc,'Usar el celular con QR');
  const qr=await pc.waitForSelector('img[alt="Código QR para abrir la cámara en tu celular"]',{visible:true});
  const png=await qr.evaluate(image=>image.src.split(',')[1]);
  const {data,info}=await sharp(Buffer.from(png,'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const scanned=jsQR(Uint8ClampedArray.from(data),info.width,info.height);
  assert.ok(scanned,'The QR displayed on the PC must be decodable');
  const address=new URL(scanned.data);assert.equal(address.origin,origin);
  assert.equal(address.pathname,'/cuenta/continuar-selfie');assert.equal(address.search,'');
  assert.match(address.hash,/^#kyc-selfie=1\./);
  await phone.goto(address.href,{waitUntil:'domcontentloaded',timeout:120000});
  await click(phone,'Continuar con mi selfie');
  assert.equal(new URL(phone.url()).hash,'','Mobile entry removes QR fragment');
  await takeSyntheticSelfie(phone,click);
  await phone.click('fieldset[aria-label="Fotografía del rostro"] input[type=checkbox]');
  await click(phone,'Usar fotografía revisada');await click(phone,'Enviar selfie a la computadora');
  await phone.waitForFunction(()=>document.body.innerText.includes('Selfie enviada.'));
  await pc.bringToFront();
  const image=await pc.waitForSelector('img[alt="Tu selfie recibida"]',{visible:true});
  assertCapturedSelfie(phone,await image.evaluate(node=>node.src));
  const images=await pc.evaluate(async()=>{
   const output=[];
   for(const title of ['Frente del documento','Dorso del documento']){
    const image=document.querySelector('fieldset[aria-label="'+title+'"] img');
    const blob=await (await fetch(image.src)).blob();
    output.push(await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(blob);}));
   }
   return output;
  });
  assert.deepEqual(images,[front,back],'Both DNI faces remain unchanged in the original draft');
  assert.equal(await pc.evaluate(()=>[...document.querySelectorAll('button')].find(x=>x.textContent==='Solicitar revisión sin comparación facial')?.disabled),false);
  for(let i=0;i<60&&!events.some(x=>x.action==='ack');i++)await delay(100);
  for(const action of ['create','check','upload','poll','ack']){
   assert.ok(events.some(e=>e.action===action&&e.status<300),'Successful '+action);
  }
  for(const action of ['create','upload','ack'])assert.equal(events.filter(e=>e.action===action).length,1,action+' occurs exactly once');
  assert.equal(events.some(e=>e.status>=400),false);
  assert.ok(persistedEncrypted&&deletedAfterAck);
  for(const secret of address.hash.split('.').slice(-2))assert.ok(paths.every(p=>!p.includes(secret)));
  assert.deepEqual(errors,[]);assert.deepEqual(networkViolations,[]);
  const version=async instance=>({executable:path.basename(instance.process().spawnfile),version:await instance.version()});
  return {database:'disposable PostgreSQL',devices:'2 independent Chromium processes',desktopBrowser:await version(browser),mobileBrowser:await version(phoneBrowser),clerk:'synthetic sessions',camera:'synthetic live MediaStream',qrScanned:true,bothDocumentFacesRetained:true,capturedSelfieReused:true,acknowledged:true,submittedKyc:false,actions:events};
 }catch(error){
  console.error('Endpoint observations:',events,'Browser/server diagnostics:',errors.map(x=>x.slice(0,250)));
  if(pc&&!pc.isClosed())console.error('Desktop status:',await pc.$$eval('[role=status]',nodes=>nodes.filter(n=>n.getClientRects().length).map(n=>n.innerText)).catch(()=>[]));
  throw error;
 }finally{
  await phoneBrowser?.close();await browser?.close();await nextApp?.close();
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 }
}

export async function verifySelfieDeviceHandoff(db){
 assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV,'Local fixture only');
 await mkdir(scratch,{recursive:true});const dir=await mkdtemp(path.join(scratch,'device-handoff-'));
 try{return await prove({db,dir});}
 finally{assert.equal(path.dirname(path.resolve(dir)),scratch);assert.match(path.basename(dir),/^device-handoff-[a-z\d]+$/i);await rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:250});}
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV,'Local fixture only');
 const db=await createSelfieHandoffPostgresFixture({port:Number(process.env.SELFIE_LAB_PG_PORT),password:process.env.SELFIE_LAB_PG_PASSWORD,user:process.env.SELFIE_TEST_PG_USER||'postgres'});
 let code=0;
 try{console.log(JSON.stringify(await verifySelfieDeviceHandoff(db),null,2));}
 catch(error){code=1;console.error(error.message);}
 finally{await db.dispose();}
 // Next's development watcher can keep this dedicated CLI alive after close.
 process.exit(code);
}
