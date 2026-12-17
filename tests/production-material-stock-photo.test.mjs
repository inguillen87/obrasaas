import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MATERIAL_STOCK_PHOTO_NOTICE,MATERIAL_STOCK_PHOTO_NOTICE_SHA256,MATERIAL_STOCK_PHOTO_NOTICE_VERSION,validMaterialStockPhotoConsent,normalizeMaterialStockEstimate,createMaterialStockPhoto,createMaterialStockPhotoHandler} from '../src/app/api/_ai/material-stock-photo.mjs';
import {RESOURCE_USAGE_STAGES} from '../src/lib/organization-resource-usage-policy.mjs';
import {createAiGateway,aiRoutes} from '../src/app/api/_ai/ai-gateway.mjs';
import {createGatewayMaterialStockAnalyzer,stockPhotoUsageFact} from '../src/app/api/_ai/material-stock-photo.mjs';
import {normalizedResourceFact,resourceUsageBinding} from '../src/lib/organization-resource-usage-policy.mjs';

const consent={allowed:true,noticeVersion:MATERIAL_STOCK_PHOTO_NOTICE_VERSION,noticeSha256:MATERIAL_STOCK_PHOTO_NOTICE_SHA256};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const revision='2026-12-16T12:00:00.000000';
const scope='a'.repeat(64);
const operationId='11111111-2222-4333-8444-555555555555';

test('the browser notice and consent match the server notice exactly',()=>{
 const panel=readFileSync(new URL('../src/app/(identity)/cuenta/material-inventory-panel.js',import.meta.url),'utf8');
 assert.ok(panel.includes(JSON.stringify(MATERIAL_STOCK_PHOTO_NOTICE).slice(1,-1).replaceAll('\\"','"')));
 assert.ok(panel.includes(MATERIAL_STOCK_PHOTO_NOTICE_SHA256));
 assert.equal(validMaterialStockPhotoConsent(consent),true);
 for(const value of [null,{...consent,allowed:false},{...consent,noticeSha256:'0'.repeat(64)},{...consent,extra:true},{...consent,noticeVersion:'field-media-analysis-v1'}])assert.equal(validMaterialStockPhotoConsent(value),false);
 assert.deepEqual(RESOURCE_USAGE_STAGES.MATERIAL_STOCK_VISION,{resourceType:'Incident',consents:['material-stock-photo-v1',MATERIAL_STOCK_PHOTO_NOTICE_VERSION],kind:'vision'});
});

test('provider estimates are accepted only in their exact bounded shape',()=>{
 assert.deepEqual(normalizeMaterialStockEstimate({materialVisible:true,estimate:12.34567,confidence:'MEDIA',observations:'Conté 12 bolsas apiladas.'}),{materialVisible:true,estimate:12.346,confidence:'MEDIA',observations:'Conté 12 bolsas apiladas.'});
 assert.deepEqual(normalizeMaterialStockEstimate({materialVisible:false,estimate:null,confidence:'BAJA',observations:'No se ve el material.'}),{materialVisible:false,estimate:null,confidence:'BAJA',observations:'No se ve el material.'});
 for(const value of [null,[],{materialVisible:true,estimate:-1,confidence:'MEDIA',observations:'x'},{materialVisible:false,estimate:3,confidence:'BAJA',observations:'x'},{materialVisible:true,estimate:3,confidence:'SEGURA',observations:'x'},{materialVisible:true,estimate:3,confidence:'ALTA',observations:'<script>'},{materialVisible:true,estimate:3,confidence:'ALTA',observations:'ok',approve:true}])assert.equal(normalizeMaterialStockEstimate(value),null);
});

function fixture({role='DIRECTOR',state='PENDING',prior=null,estimate={materialVisible:true,estimate:20,confidence:'ALTA',observations:'Se ven 20 bolsas.'}}={}){
 const calls=[],writes=[];let metadata={materialInventory:{version:1,kind:'STOCK_ADJUSTMENT',state,materialId:'mat-1',unit:'bolsa',submittedBy:'actor-a',direction:'IN',quantity:'20.000',expectedBalance:'0.000',source:{type:'COUNT',reference:'Conteo'},...(prior?{photoCheck:prior}:{})}};
 const client={async query(sql,params=[]){
  if(sql.includes('FROM public."Incident" WHERE id=$1 AND "projectId"=$2'))return {rows:[{id:'stock_adjustment_1',metadata,revision}]};
  if(sql.includes('clock_timestamp() AS now'))return {rows:[{now:new Date('2026-12-16T15:00:00.000Z')}]};
  if(sql.startsWith('UPDATE public."Incident"')){metadata=JSON.parse(params[2]);writes.push('incident');return {rows:[]};}
  if(sql.startsWith('INSERT INTO public."AuditLog"')){writes.push(JSON.parse(params[4]));return {rows:[]};}
  throw new Error('Unexpected SQL '+sql.slice(0,60));
 }};
 const project={id:'project-a',metadata:{materialInventory:{version:1,catalogVersion:1,materials:[{id:'mat-1',name:'Cemento 50 kg',unit:'bolsa',active:true,balance:'0.000'}]}}};
 const workspace={async projectOperation(session,context,writable,callback,beforeProject){calls.push({op:'project',writable,hasLock:typeof beforeProject==='function'});return callback(client,{role,actorId:'actor-b',organizationId:'org-a'},scope,project);}};
 const usage={lockBeforeProject:async()=>{},resourcePending:async()=>null,async reserveResource(c,member,value){resourceUsageBinding({...value,organizationId:member.organizationId,actorId:member.actorId});calls.push({op:'reserve',value});return {capability:'cap'};},async fence(){calls.push({op:'fence'});return {};},async observe(cap,fact){calls.push({op:'observe',fact});},async unknown(){calls.push({op:'unknown'});}};
 const analyzer={async analyzeMaterialStock(input){calls.push({op:'analyze',material:input.material,unit:input.unit,mimeType:input.mimeType});await input.observeUsage?.({state:'UNMEASURED'});return {success:true,status:'ESTIMATED_UNREVIEWED',result:estimate,providerModel:'gpt-4o'};}};
 return {store:createMaterialStockPhoto({workspace,analyzer,usage}),calls,writes,metadata:()=>metadata};
}
const photoFile=()=>new File([png],'stock.png',{type:'image/png'});
const input=(extra={})=>({operationId,projectId:'project-a',scope,adjustmentId:'stock_adjustment_1',revision,consent,photo:photoFile(),...extra});

test('a director records a metered photo suggestion without approving or changing the stock',async()=>{
 const f=fixture(),result=await f.store.check({userId:'user'},input());
 assert.equal(result.saved,true);assert.equal(result.photoCheck.estimate,20);assert.equal(result.photoCheck.unit,'bolsa');assert.equal(result.photoCheck.requiresHumanReview,true);
 assert.deepEqual(f.calls.map(c=>c.op),['project','reserve','fence','analyze','observe','project']);
 assert.equal(f.calls[0].hasLock,true);
 const reserve=f.calls.find(c=>c.op==='reserve').value;assert.equal(reserve.stage,'MATERIAL_STOCK_VISION');assert.equal(reserve.resourceType,'Incident');assert.equal(reserve.consentVersion,MATERIAL_STOCK_PHOTO_NOTICE_VERSION);
 assert.deepEqual(f.calls.find(c=>c.op==='analyze'),{op:'analyze',material:'Cemento 50 kg',unit:'bolsa',mimeType:'image/png'});
 const stored=f.metadata().materialInventory;assert.equal(stored.state,'PENDING');assert.equal(stored.quantity,'20.000');assert.equal(stored.photoCheck.estimate,20);assert.equal(stored.photoCheck.checkedBy,'actor-b');assert.equal(Object.hasOwn(stored.photoCheck,'photo'),false);
 assert.equal(f.writes.at(-1).approvalChanged,false);
});

test('only administration or direction may check, and only pending current proposals',async()=>{
 for(const role of ['FINANCE','SITE_MANAGER','AUDITOR'])await assert.rejects(fixture({role}).store.check({},input()),{code:'INVENTORY_PERMISSION_REQUIRED'});
 await assert.rejects(fixture({state:'APPROVED'}).store.check({},input()),{code:'MATERIAL_STOCK_PHOTO_ADJUSTMENT_CLOSED'});
 await assert.rejects(fixture().store.check({},input({revision:'2026-12-16T12:00:00.000001'})),{code:'INVENTORY_REVISION_CHANGED'});
 const unusable=fixture({estimate:{materialVisible:true,estimate:5,confidence:'ALTA',observations:'ok',approve:true}});
 await assert.rejects(unusable.store.check({},input()),{code:'MATERIAL_STOCK_PHOTO_UNCONFIRMED'});assert.equal(unusable.writes.length,0);
});

test('a replayed operation returns the stored suggestion without a second provider call',async()=>{
 const first=fixture();await first.store.check({},input());
 const prior=first.metadata().materialInventory.photoCheck;
 const again=fixture({prior});const result=await again.store.check({},input());
 assert.equal(result.replayed,true);assert.equal(again.calls.some(c=>c.op==='analyze'||c.op==='reserve'),false);
});

test('the handler accepts only same-origin multipart posts with the exact consent',async()=>{
 const store={async check(session,value){return {saved:true,adjustmentId:value.adjustmentId};}};
 const handler=createMaterialStockPhotoHandler({verify:async()=>({authenticated:true,verification:'clerk-production-jwt',userId:'user_A',organizationId:'org_A',organizationRole:'org:member'}),store});
 const form=(extra={})=>{const f=new FormData();for(const [k,v] of Object.entries({operationId,projectId:'project-a',scope,adjustmentId:'stock_adjustment_1',revision,consent:JSON.stringify(consent),...extra}))f.append(k,v);f.append('photo',photoFile());return f;};
 const send=async(body,headers={})=>{const request=new Request('https://obrasaas.com/api/identity/material-stock-photo',{method:'POST',body,headers:{origin:'https://obrasaas.com',...headers}});return handler(request);};
 let response=await send(form());assert.equal(response.status,200);assert.equal((await response.json()).adjustmentId,'stock_adjustment_1');
 assert.equal(response.headers.get('cache-control'),'private, no-store, max-age=0');
 response=await send(form(),{origin:'https://evil.example'});assert.equal(response.status,403);
 response=await send(form({consent:JSON.stringify({...consent,allowed:false})}));assert.equal((await response.json()).code,'MATERIAL_STOCK_PHOTO_CONSENT_REQUIRED');
 response=await send(form({approve:'true'}));assert.equal((await response.json()).code,'MATERIAL_STOCK_PHOTO_INPUT_INVALID');
 response=await handler(new Request('https://obrasaas.com/api/identity/material-stock-photo'));assert.equal(response.status,405);
});

test('the gateway falls back from OpenAI to Claude and meters one combined fact',async()=>{
 const sent=[];const fetchImpl=async(url,options)=>{sent.push({url,body:JSON.parse(options.body),headers:options.headers});
  if(url.includes('openai.com'))return new Response(JSON.stringify({error:{message:'overloaded'}}),{status:503});
  return new Response(JSON.stringify({id:'msg_1',model:'claude-sonnet-5-5',stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({materialVisible:true,estimate:8,confidence:'MEDIA',observations:'Se cuentan 8 bolsas.'})}],usage:{input_tokens:100,output_tokens:20}}),{status:200});};
 const gateway=createAiGateway({environment:()=>({OPENAI_API_KEY:'synthetic-openai',ANTHROPIC_API_KEY:'synthetic-anthropic'}),fetchImpl});
 const observed=[];const analyzer=createGatewayMaterialStockAnalyzer({gateway});
 const result=await analyzer.analyzeMaterialStock({base64:png.toString('base64'),mimeType:'image/png',material:'Cemento',unit:'bolsa',observeUsage:async fact=>observed.push(fact)});
 assert.equal(result.success,true);assert.equal(result.provider,'anthropic');assert.deepEqual(normalizeMaterialStockEstimate(result.result),{materialVisible:true,estimate:8,confidence:'MEDIA',observations:'Se cuentan 8 bolsas.'});
 assert.equal(sent.length,2);assert.equal(sent[0].body.response_format.json_schema.strict,true);assert.equal(sent[1].body.output_config.format.type,'json_schema');assert.equal(sent[1].headers['x-api-key'],'synthetic-anthropic');assert.equal(sent[1].body.messages[0].content[1].type,'image');
 assert.equal(observed.length,1);assert.ok(normalizedResourceFact(observed[0]));assert.equal(observed[0].usage.totalTokens,'120');assert.equal(observed[0].model,'claude-sonnet-5-5');
 assert.equal(analyzer.firstModel(),'gpt-4o');
});

test('photos never go to providers outside the notice, even with a custom route',async()=>{
 let calls=0;const gateway=createAiGateway({environment:()=>({AI_ROUTES:JSON.stringify({'material-stock-photo':[{provider:'deepseek',model:'deepseek-chat'}]}),DEEPSEEK_API_KEY:'x'}),fetchImpl:async()=>{calls++;return new Response('{}');}});
 const result=await createGatewayMaterialStockAnalyzer({gateway}).analyzeMaterialStock({base64:png.toString('base64'),mimeType:'image/png',material:'Cemento',unit:'bolsa'});
 assert.equal(result.code,'MATERIAL_STOCK_PHOTO_ROUTE_REJECTED');assert.equal(calls,0);
 const none=createAiGateway({environment:()=>({}),fetchImpl:async()=>{calls++;}});
 assert.equal((await none.json({task:'material-stock-photo',system:'s',content:[{type:'text',text:'t'}],schema:{type:'object'}})).code,'AI_PROVIDER_NOT_CONFIGURED');assert.equal(calls,0);
 assert.deepEqual(aiRoutes('desconocida',()=>({})),[]);
 assert.equal(stockPhotoUsageFact([]),null);
});

test('el pedido a Anthropic no manda temperature y deja margen para el razonamiento',async()=>{
 let body;const gateway=createAiGateway({environment:()=>({ANTHROPIC_API_KEY:'synthetic-anthropic',AI_ROUTES:JSON.stringify({'material-stock-photo':[{provider:'anthropic',model:'claude-sonnet-5-5'}]})}),fetchImpl:async(url,init)=>{body=JSON.parse(init.body);return new Response(JSON.stringify({id:'msg_synthetic',model:'claude-sonnet-5-5',stop_reason:'end_turn',content:[{type:'thinking',thinking:'synthetic'},{type:'text',text:'{"ok":true}'}],usage:{input_tokens:1,output_tokens:1}}),{status:200});}});
 const result=await gateway.json({task:'material-stock-photo',system:'s',content:[{type:'text',text:'t'}],schema:{type:'object'},maxTokens:500});
 assert.equal(result.success,true);assert.equal(result.provider,'anthropic');
 assert.equal(Object.hasOwn(body,'temperature'),false);assert.equal(body.max_tokens,2048);assert.equal(body.output_config.format.type,'json_schema');
});
