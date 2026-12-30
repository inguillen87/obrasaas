import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import next from 'next';
import path from 'node:path';
import puppeteer from 'puppeteer';
import {LAUNCH_PUBLIC_ASSETS} from '../src/lib/legacy-access-boundary.js';
import {PUBLIC_SITE_PATHS} from '../src/app/public-site-metadata.mjs';

assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV&&!process.env.VERCEL_TARGET,'Local public sharing fixture only');
const publicPaths=['/','/manual','/demo','/privacidad','/terminos','/accesibilidad','/eliminacion-datos'],legalPaths=['/privacidad','/terminos','/eliminacion-datos'];
assert.deepEqual(PUBLIC_SITE_PATHS,publicPaths);
const root=realpathSync(process.cwd()),parent=path.join(root,'.vercel'),output=path.join(parent,'public-sharing-evidence');mkdirSync(output,{recursive:true});
const fixture=mkdtempSync(path.join(parent,'public-sharing-ui-')),sources=new Set(),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function copy(file){if(sources.has(file))return;sources.add(file);const target=path.join(fixture,file);mkdirSync(path.dirname(target),{recursive:true});copyFileSync(path.join(root,file),target);assert.deepEqual(readFileSync(target),readFileSync(path.join(root,file)));}
function visit(file){if(sources.has(file))return;copy(file);const text=readFileSync(path.join(root,file),'utf8');for(const match of text.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)){
 const name=match[1];if(!name.startsWith('.')&&!name.startsWith('@/'))continue;const relative=name.startsWith('@/')?'src/'+name.slice(2):path.posix.normalize(path.posix.join(path.posix.dirname(file),name));const found=[relative,relative+'.js',relative+'.mjs'].find(value=>existsSync(path.join(root,value)));assert.ok(found,'Missing source dependency: '+relative);if(/\.(?:js|mjs)$/.test(found))visit(found);else copy(found);
}}
for(const file of ['src/app/layout.js','src/app/page.js','src/app/manual/page.js','src/app/demo/page.js',...legalPaths.map(route=>'src/app'+route+'/page.js'),'src/app/accesibilidad/page.js','src/app/robots.js','src/app/sitemap.js','src/app/(identity)/layout.js','src/proxy.js'])visit(file);
const fonts=JSON.parse(readFileSync(path.join(root,'src/app/fonts/sources.json'),'utf8'));copy('src/app/fonts/sources.json');for(const asset of fonts.assets)for(const file of [asset.path,asset.license.path])copy('src/app/fonts/'+file);
for(const file of ['src/app/favicon.ico','src/app/icon.png','src/app/apple-icon.png','public/brand/obrasaas-social-v1.png'])copy(file);
for(const file of LAUNCH_PUBLIC_ASSETS)copy('public'+file);
// Inner child has no session or data engine; actual identity layout/proxy supply privacy metadata and headers.
const account=path.join(fixture,'src/app/(identity)/cuenta');mkdirSync(account,{recursive:true});writeFileSync(path.join(account,'page.js'),`export default function Account(){return <p>Private fixture child</p>}`);
writeFileSync(path.join(fixture,'package.json'),JSON.stringify({private:true,type:'module'}));writeFileSync(path.join(fixture,'next.config.mjs'),`export default {devIndicators:false,turbopack:{root:${JSON.stringify(root)}}};`);writeFileSync(path.join(fixture,'jsconfig.json'),JSON.stringify({compilerOptions:{baseUrl:'.',paths:{'@/*':['./src/*']}}}));
const sourceManifest=[...sources].sort().map(file=>({path:file,sha256:sha(readFileSync(path.join(root,file)))})),harnessSha256=sha(readFileSync(new URL(import.meta.url))),asset='/brand/obrasaas-social-v1.png',publicOrigin='https://obrasaas.com';
process.env.NEXT_TELEMETRY_DISABLED='1';
let browser,page,origin,app,handle,caught,proof,browserClosed=false,fixtureRemoved=false;
const checks=[],blockedOrigins=new Set();
const server=createServer((req,res)=>{
 if(handle)return handle(req,res);
 res.writeHead(503).end();
});
async function response(route,options={}){return fetch(origin+route,{...options,redirect:'manual',signal:AbortSignal.timeout(30000)});}
async function parseHtml(html){await page.setContent(html,{waitUntil:'domcontentloaded'});return page.evaluate(()=>({title:document.title,canonical:document.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),styles:[...document.querySelectorAll('link[rel="stylesheet"]')].map(el=>el.getAttribute('href')),footerLinks:[...document.querySelectorAll('footer a[href]')].map(el=>el.getAttribute('href')),legal:{route:document.querySelector('[data-public-legal-page]')?.getAttribute('data-public-legal-page'),heading:document.querySelector('main h1')?.textContent.trim(),updated:document.querySelector('main time')?.getAttribute('datetime'),mailLinks:[...document.querySelectorAll('main a[href^="mailto:"]')].map(el=>el.getAttribute('href'))},meta:[...document.head.querySelectorAll('meta[name],meta[property]')].map(el=>({key:el.getAttribute('property')||el.getAttribute('name'),value:el.getAttribute('content')}))}));}
try{
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const port=server.address().port;
 origin='http://127.0.0.1:'+port;
 app=next({dev:true,webpack:true,dir:fixture,hostname:'127.0.0.1',port,httpServer:server});
 await app.prepare();
 handle=app.getRequestHandler();
 browser=await puppeteer.launch({headless:true,...(process.platform==='win32'?{channel:'chrome'}:{}),args:['--no-sandbox','--disable-setuid-sandbox']});page=await browser.newPage();await page.setJavaScriptEnabled(false);await page.setRequestInterception(true);page.on('request',request=>{const url=new URL(request.url());if(!['about:','data:'].includes(url.protocol))blockedOrigins.add(url.origin);void request.abort();});
 const agents=['facebookexternalhit/1.1','Twitterbot/1.0','WhatsApp/2.0','Mozilla/5.0'];
 for(const route of publicPaths)for(const agent of agents){const res=await response(route,{headers:{'User-Agent':agent,'X-Forwarded-Host':'foreign.invalid'}});assert.equal(res.status,200);const parsed=await parseHtml(await res.text()),get=key=>parsed.meta.filter(m=>m.key===key).map(m=>m.value);const canonical=publicOrigin+route;
  assert.equal(new URL(parsed.canonical).href,new URL(canonical).href);assert.equal(new URL(get('og:url')[0]).href,new URL(canonical).href);assert.equal(get('og:site_name')[0],'ObraSaaS');assert.equal(get('og:locale')[0],'es_AR');assert.equal(get('og:type')[0],'website');assert.equal(get('og:image')[0],publicOrigin+asset);assert.equal(get('twitter:image')[0],publicOrigin+asset);assert.equal(get('og:image:width')[0],'1200');assert.equal(get('og:image:height')[0],'630');assert.equal(get('og:image:type')[0],'image/png');assert.equal(get('twitter:card')[0],'summary_large_image');assert.ok(get('og:image:alt')[0]?.includes('ObraSaaS'));assert.ok(get('description')[0]?.length>40);assert.ok(parsed.title.includes('ObraSaaS'));assert.equal(get('og:title')[0],parsed.title);assert.equal(get('twitter:title')[0],parsed.title);assert.doesNotMatch(JSON.stringify(parsed),/foreign\.invalid|workerId|operationId|email=|Clerk.*token/i);if(route==='/demo')assert.match(parsed.title,/Demo/);if(route==='/'&&agent===agents[0]){
   const fonts=new Set();
   for(const style of parsed.styles){const url=new URL(style,origin);if(url.origin!==origin||!url.pathname.startsWith('/_next/static/'))continue;const css=await response(url.pathname+url.search);assert.equal(css.status,200);for(const match of (await css.text()).matchAll(/url\(["']?([^\)"']+\.woff2(?:\?[^\)"']*)?)["']?\)/g)){const font=new URL(match[1],url);assert.equal(font.origin,origin);assert.ok(font.pathname.startsWith('/_next/static/'));fonts.add(font.pathname);}}
   assert.ok(fonts.size>=2,'Real local font resources missing from rendered stylesheets');
   for(const font of fonts){const head=await response(font,{method:'HEAD'});assert.equal(head.status,200);await head.body?.cancel();}
   checks.push({localFonts:fonts.size,status:200,fromRenderedStylesheets:true,staticOnly:true});
  }
   if(route==='/manual'&&agent===agents[0]){
     const guide=await page.$eval('#equipo',section=>section.innerText);
     for(const action of ['Consultar identidad','Agregar foto del dorso','Usar fotografía revisada','Usar el celular con QR','Comprobar el mismo intento'])assert.ok(guide.includes(action),'Missing identity guidance: '+action);
     checks.push({route,privateIdentityJourney:true});
   }
   if(route==='/'||legalPaths.includes(route))for(const path of legalPaths)assert.ok(parsed.footerLinks.includes(path),'Missing legal footer link: '+route+' → '+path);
   if(legalPaths.includes(route)){assert.equal(parsed.legal.route,route);assert.ok(parsed.legal.heading?.length>8);assert.equal(parsed.legal.updated,'2026-10-10');assert.ok(parsed.legal.mailLinks.length>0);for(const href of parsed.legal.mailLinks)assert.match(href,/^mailto:info@obrasaas\.com(?:\?|$)/);assert.ok(get('robots').some(value=>/index/.test(value)&&!/noindex/.test(value)));}
   checks.push({route,userAgent:agent,status:200,canonical,image:publicOrigin+asset,metadataInHead:true,hostInjectionIgnored:true,...(legalPaths.includes(route)?{legalContactVisible:true,legalDate:'2026-10-10'}:{})});
  }
 for(const route of legalPaths){const res=await response(route,{method:'HEAD'});assert.equal(res.status,200);assert.equal((await res.arrayBuffer()).byteLength,0);checks.push({route,method:'HEAD',status:200,publicLegalPage:true});}
 for(const method of ['GET','HEAD']){const res=await response(asset,{method,headers:{'User-Agent':'facebookexternalhit/1.1'}});assert.equal(res.status,200);assert.match(res.headers.get('content-type')||'',/^image\/png/);const bytes=Buffer.from(await res.arrayBuffer());if(method==='GET')assert.equal(sha(bytes),sha(readFileSync(path.join(root,'public'+asset))));else assert.equal(bytes.length,0);checks.push({route:asset,method,status:200,redirected:false,exactBytes:method==='GET'});}
 for(const route of ['/brand/private.png',asset+'/extra','/brand/obrasaas-social-v2.png',...legalPaths.flatMap(path=>[path+'/private',path+'-extra'])]){const res=await response(route);assert.equal(res.status,307);const destination=new URL(res.headers.get('location'),origin);assert.equal(destination.origin,origin);assert.equal(destination.pathname,'/sign-in');await res.body?.cancel();checks.push({route,status:307,unknownRouteClosed:true});}
 for(const route of [asset,...legalPaths])for(const method of ['POST','PUT','PATCH','DELETE','OPTIONS']){const res=await response(route,{method});assert.equal(res.status,401);assert.match(res.headers.get('x-robots-tag')||'',/noindex/);assert.equal((await res.json()).code,'AUTHENTICATION_REQUIRED');checks.push({route,method,status:401,mutationClosed:true});}
 const privateResponse=await response('/cuenta?workerId=synthetic-private-marker&operationId=not-public');assert.equal(privateResponse.status,200);assert.match(privateResponse.headers.get('x-robots-tag')||'',/noindex.*nofollow.*noarchive/);const privateMeta=await parseHtml(await privateResponse.text());assert.ok(privateMeta.meta.some(m=>m.key==='robots'&&/noindex/.test(m.value)&&/nofollow/.test(m.value)));assert.doesNotMatch(JSON.stringify(privateMeta),/synthetic-private-marker|not-public|workerId|operationId/);checks.push({route:'/cuenta',status:200,noindex:true,queryNotExposed:true,privateInnerChild:'synthetic; actual identity layout and proxy'});
 const api=await response('/api/state');assert.equal(api.status,401);assert.match(api.headers.get('cache-control')||'',/private.*no-store/);await api.body?.cancel();checks.push({route:'/api/state',status:401,legacyPermissionUnchanged:true});
 const robots=await response('/robots.txt');assert.equal(robots.status,200);const robotText=await robots.text();assert.match(robotText,/Disallow: \//);for(const route of publicPaths)assert.ok(robotText.includes('Allow: '+route+'$'));for(const route of legalPaths)assert.equal(robotText.includes('Allow: '+route+'/\n'),false);assert.ok(robotText.includes('Allow: '+asset+'$'));assert.equal(robotText.includes('Allow: /cuenta'),false);assert.equal(robotText.includes('Allow: /sign-in'),false);assert.ok(robotText.includes('Sitemap: '+publicOrigin+'/sitemap.xml'));assert.ok(robotText.includes('Allow: /_next/static/'));for(const route of LAUNCH_PUBLIC_ASSETS){assert.ok(robotText.includes('Allow: '+route+'$'));const head=await response(route,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);checks.push({route,method:'HEAD',status:200,publicMediaAllowed:true});}assert.equal(robotText.includes('Allow: /media/launch/\n'),false);checks.push({route:'/robots.txt',status:200,publicAllowlist:true,publicPages:publicPaths});
 const sitemap=await response('/sitemap.xml');assert.equal(sitemap.status,200);const xml=await sitemap.text();const urls=await page.evaluate(xml=>{const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw Error('Sitemap XML parse');return [...doc.querySelectorAll('loc')].map(node=>node.textContent);},xml);assert.deepEqual(urls,publicPaths.map(route=>publicOrigin+route));assert.doesNotMatch(xml,/worker|email|operation|lastmod|sign-in|cuenta/i);checks.push({route:'/sitemap.xml',status:200,parsedXml:true,publicUrls:urls});
 for(const ref of sourceManifest)assert.equal(sha(readFileSync(path.join(root,ref.path))),ref.sha256,'Source changed during sharing proof: '+ref.path);assert.equal(sha(readFileSync(new URL(import.meta.url))),harnessSha256);
 proof={status:'PASS',checkedAt:new Date().toISOString(),environment:'local real Next metadata/layout/proxy and PNG HTTP; no authenticated content/session data engine',checks,sourceManifest,harnessSha256,blockedOrigins:[...blockedOrigins],realProviderCalls:0,productionDataWritten:false,physicalSocialPreviewAccepted:false,instagramUniversalPreviewClaimed:false};
}catch(error){caught=error;}
finally{
 try{
   if(browser){await browser.close();browserClosed=true;}
   await app?.close();
   if(server.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
   const resolved=realpathSync(fixture);assert.equal(path.dirname(resolved),realpathSync(parent));assert.ok(path.basename(resolved).startsWith('public-sharing-ui-'));
   rmSync(resolved,{recursive:true,force:true});fixtureRemoved=true;
 }catch(error){caught??=error;}
}
if(caught){writeFileSync(path.join(output,'failure.json'),JSON.stringify({status:'FAIL',message:caught.message,checks,sourceManifest,harnessSha256,browserClosed,fixtureRemoved},null,2));throw caught;}
assert.ok(browserClosed&&fixtureRemoved);proof.browserClosed=true;proof.fixtureRemoved=true;writeFileSync(path.join(output,'proof.json'),JSON.stringify(proof,null,2));
// Next's development watcher can retain a handle after app.close() in this standalone verifier.
process.stdout.write(JSON.stringify({status:'PASS',checks:checks.length,inputs:sourceManifest.length,fixtureRemoved:true,realProviderCalls:0})+'\n',()=>process.exit(0));
