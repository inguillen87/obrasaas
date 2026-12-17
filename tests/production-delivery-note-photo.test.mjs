import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DELIVERY_NOTE_PHOTO_NOTICE,DELIVERY_NOTE_PHOTO_NOTICE_SHA256,DELIVERY_NOTE_PHOTO_NOTICE_VERSION,DELIVERY_NOTE_PHOTO_PROVIDERS,validDeliveryNotePhotoConsent,normalizeDeliveryNote,createDeliveryNotePhoto,createDeliveryNotePhotoHandler,createGatewayDeliveryNoteReader} from '../src/app/api/_ai/delivery-note-photo.mjs';
import {createAiGateway,aiRoutes} from '../src/app/api/_ai/ai-gateway.mjs';
import {RESOURCE_USAGE_STAGES,resourceUsageBinding} from '../src/lib/organization-resource-usage-policy.mjs';

const consent={allowed:true,noticeVersion:DELIVERY_NOTE_PHOTO_NOTICE_VERSION,noticeSha256:DELIVERY_NOTE_PHOTO_NOTICE_SHA256};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const revision='2026-12-17T12:00:00.000000',scope='a'.repeat(64),operationId='11111111-2222-4333-8444-555555555555';
const read={legible:true,deliveryReference:'R-0001-00004567',quantity:20,unit:'bolsas',supplier:'Corralón Sintético SA',observations:'Leí el número y la línea de cemento.'};

test('the browser notice and consent match the server notice, and only named providers are routed',()=>{
 const panel=readFileSync(new URL('../src/app/(identity)/cuenta/site-purchase-panel.js',import.meta.url),'utf8');
 assert.ok(panel.includes(DELIVERY_NOTE_PHOTO_NOTICE));assert.ok(panel.includes(DELIVERY_NOTE_PHOTO_NOTICE_SHA256));
 assert.equal(validDeliveryNotePhotoConsent(consent),true);
 for(const value of [null,{...consent,allowed:false},{...consent,noticeSha256:'0'.repeat(64)},{...consent,extra:true},{...consent,noticeVersion:'material-stock-photo-v1'}])assert.equal(validDeliveryNotePhotoConsent(value),false);
 assert.deepEqual(RESOURCE_USAGE_STAGES.DELIVERY_NOTE_VISION,{resourceType:'Incident',consents:['delivery-note-photo-v1',DELIVERY_NOTE_PHOTO_NOTICE_VERSION],kind:'vision'});
 const routes=aiRoutes('delivery-note-photo',()=>({}));assert.deepEqual(routes.map(r=>r.provider),['anthropic','openai']);
 // Los avisos a clientes no nombran marcas de proveedores.
 for(const text of [DELIVERY_NOTE_PHOTO_NOTICE,panel])assert.equal(/openai|anthropic|claude|gpt/i.test(text.replace(/\/\/.*$/gm,'').replace(/notePhotoMessages=\{[^}]*\}/,'')),false);assert.equal(DELIVERY_NOTE_PHOTO_PROVIDERS.length,2);
});

test('provider readings are accepted only in their exact bounded shape',()=>{
 assert.deepEqual(normalizeDeliveryNote({...read,quantity:20.12345}),{...read,quantity:20.123});
 assert.deepEqual(normalizeDeliveryNote({legible:false,deliveryReference:null,quantity:null,unit:null,supplier:null,observations:'No es un remito.'}),{legible:false,deliveryReference:null,quantity:null,unit:null,supplier:null,observations:'No es un remito.'});
 for(const value of [null,[],{...read,quantity:0},{...read,quantity:-2},{...read,deliveryReference:'<b>'},{...read,deliveryReference:'x'},{...read,observations:''},{...read,approve:true},{...read,legible:false},{...read,quantity:'20'}])assert.equal(normalizeDeliveryNote(value),null);
});

function fixture({requestState='OPEN',orderState='APPROVED',note=read,unit='bolsa'}={}){
 const calls=[];
 const metadata={siteRegister:{version:1,type:'MATERIAL_REQUEST',state:requestState,quantity:'20.000',unit},procurement:orderState?{version:1,state:orderState,receipts:[]}:undefined};
 const client={async query(sql){calls.push({op:'sql',write:/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)});if(sql.includes('FROM public."Incident" WHERE id=$1 AND "projectId"=$2'))return {rows:[{id:'request-1',title:'Cemento 50 kg',metadata,revision}]};throw new Error('Unexpected SQL');}};
 const workspace={async integrationProject(session,context,writable,callback,beforeProject){calls.push({op:'project',hasLock:typeof beforeProject==='function'});return callback(client,{role:'DIRECTOR',actorId:'actor-b',organizationId:'org-a'},scope,{id:'project-a'});}};
 const usage={lockBeforeProject:async()=>{},async reserveResource(c,member,value){resourceUsageBinding({...value,organizationId:member.organizationId,actorId:member.actorId});calls.push({op:'reserve',value});return {capability:'cap'};},async fence(){calls.push({op:'fence'});return {};},async observe(cap,fact){calls.push({op:'observe',fact});},async unknown(){calls.push({op:'unknown'});}};
 const reader={firstModel:()=>'claude-sonnet-5-5',async readDeliveryNote(input){calls.push({op:'read',material:input.material,unit:input.unit});await input.observeUsage?.({state:'UNMEASURED'});return note?{success:true,result:note,provider:'anthropic',providerModel:'claude-sonnet-5-5'}:{success:false,code:'AI_REQUEST_UNCONFIRMED'};}};
 return {store:createDeliveryNotePhoto({workspace,reader,usage}),calls};
}
const input=(extra={})=>({operationId,projectId:'project-a',scope,requestId:'request-1',revision,consent,photo:new File([png],'remito.png',{type:'image/png'}),...extra});

test('a metered reading suggests the reference and quantity and writes nothing',async()=>{
 const f=fixture(),result=await f.store.read({userId:'user'},input());
 assert.equal(result.read,true);assert.equal(result.saved,false);
 assert.equal(result.suggestion.deliveryReference,'R-0001-00004567');assert.equal(result.suggestion.quantity,20);assert.equal(result.suggestion.sameUnit,true);assert.equal(result.suggestion.requiresHumanReview,true);assert.equal(result.suggestion.provider,'anthropic');
 assert.deepEqual(f.calls.filter(c=>c.op!=='sql').map(c=>c.op),['project','reserve','fence','read','observe']);
 assert.equal(f.calls.some(c=>c.write),false);assert.equal(f.calls[0].hasLock,true);
 const reserve=f.calls.find(c=>c.op==='reserve').value;assert.equal(reserve.stage,'DELIVERY_NOTE_VISION');assert.equal(reserve.consentVersion,DELIVERY_NOTE_PHOTO_NOTICE_VERSION);assert.match(reserve.resourceRevision,/^[a-f0-9]{64}$/);
 assert.deepEqual(f.calls.find(c=>c.op==='read'),{op:'read',material:'Cemento 50 kg',unit:'bolsa'});
});

test('a different unit is reported and never offered as the quantity',async()=>{
 const f=fixture({note:{...read,quantity:1000,unit:'kg'}}),result=await f.store.read({userId:'user'},input());
 assert.equal(result.suggestion.sameUnit,false);assert.equal(result.suggestion.orderUnit,'bolsa');
});

test('closed, unapproved or changed requests are rejected before any provider call',async()=>{
 for(const [options,extra,code] of [[{requestState:'CLOSED'},{},'PURCHASE_REQUEST_CLOSED'],[{orderState:'DRAFT'},{},'PURCHASE_APPROVAL_REQUIRED'],[{orderState:null},{},'PURCHASE_APPROVAL_REQUIRED'],[{},{revision:'2026-12-17T12:00:01.000000'},'PURCHASE_REVISION_CHANGED']]){
  const f=fixture(options);await assert.rejects(f.store.read({userId:'user'},input(extra)),error=>error.code===code);assert.equal(f.calls.some(c=>c.op==='read'||c.op==='reserve'),false);
 }
 const f=fixture({note:null});await assert.rejects(f.store.read({userId:'user'},input()),error=>error.code==='DELIVERY_NOTE_PHOTO_UNCONFIRMED'&&error.status===503);
});

test('the gateway reader refuses a route with a provider the notice does not name',async()=>{
 let calls=0;const gateway=createAiGateway({environment:()=>({AI_ROUTES:JSON.stringify({'delivery-note-photo':[{provider:'huggingface',model:'Qwen/Qwen2.5-VL-72B-Instruct'}]}),HF_TOKEN:'synthetic'}),fetchImpl:async()=>{calls++;return new Response('{}');}});
 const result=await createGatewayDeliveryNoteReader({gateway}).readDeliveryNote({base64:png.toString('base64'),mimeType:'image/png',material:'Cemento',unit:'bolsa'});
 assert.deepEqual(result,{success:false,code:'DELIVERY_NOTE_PHOTO_ROUTE_REJECTED'});assert.equal(calls,0);
});

test('the handler requires same-origin multipart input with the exact consent',async()=>{
 const handler=createDeliveryNotePhotoHandler({verify:async()=>({authenticated:true,verification:'clerk-production-jwt',userId:'user_A',organizationId:'org_A',organizationRole:'org:member'}),store:{read:async(session,value)=>({read:true,requestId:value.requestId})}});
 const form=(extra={})=>{const f=new FormData();for(const [k,v] of Object.entries({operationId,projectId:'project-a',scope,requestId:'request-1',revision,consent:JSON.stringify(consent),...extra}))f.append(k,v);f.append('photo',new File([png],'remito.png',{type:'image/png'}));return f;};
 const call=(body,headers={})=>handler(new Request('https://obrasaas.com/api/identity/delivery-note-photo',{method:'POST',body,headers:{origin:'https://obrasaas.com',...headers}}));
 assert.equal((await call(form(),{origin:'https://evil.example'})).status,403);
 assert.equal((await (await call(form({consent:'{}'}))).json()).code,'DELIVERY_NOTE_PHOTO_CONSENT_REQUIRED');
 assert.equal((await (await call(form({extra:'1'}))).json()).code,'DELIVERY_NOTE_PHOTO_INPUT_INVALID');
 const ok=await call(form());assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal((await ok.json()).requestId,'request-1');
});
