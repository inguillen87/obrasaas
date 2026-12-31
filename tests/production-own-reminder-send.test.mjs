import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ownCompanyRuntimeFixture} from './fixtures/own-company-runtime.mjs';
import {createMetaCustomerProvider} from '../src/lib/meta-customer-provider.mjs';
import {buildCustomerTemplate} from '../src/lib/meta-customer-templates.mjs';
import {createMetaCustomerTemplateSend,CUSTOMER_MANUAL_TEMPLATE,customerTemplateSendId} from '../src/lib/meta-customer-template-send.mjs';
import {COMPANY_CHANNEL_SCHEMA_CONTRACT} from '../src/lib/company-channel-schema.mjs';
import {WorkspaceError,digest} from '../src/lib/workspace-policy.mjs';

const scope='a'.repeat(64),key=CUSTOMER_MANUAL_TEMPLATE,session={authenticated:true};
async function fixture({draft={},target=null}={}){
 const f=await ownCompanyRuntimeFixture(),definition=buildCustomerTemplate(f.connection,key),projectId=target||f.connection.projectId;
 const project={id:projectId,name:'Obra sintética',metadata:{}},member={...f.context.member},events=new Map(),audits=[];
 const state={posts:[],remoteStatus:'APPROVED',attendance:true,consent:true,resolved:0,postFails:null,afterLookup:null};
 f.connection.metadata.ownCompanyTemplateDrafts={[key]:{definition,state:'SUBMITTED',grantDigest:f.runtimeGrant.grantDigest,providerId:'280000001',providerStatus:'APPROVED',providerCategory:'UTILITY',observationRevision:2,lastConfirmedObservation:{providerId:'280000001',status:'APPROVED',category:'UTILITY',recordedAt:new Date(f.time).toISOString(),source:'PROVIDER_READBACK'},...draft}};
 const company={connectionId:f.connection.id,anchorProjectId:f.connection.projectId,mode:'COMPANY',revision:3,assignmentRevision:1};
 const rows=value=>({rows:value,rowCount:value.length}),issuer=f.client.query.bind(f.client),empty={columns:[],keys:[],indexes:[],triggers:[]};
 const client={release(){},async query(sql,args=[]){
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)||sql.startsWith('SET LOCAL'))return rows([]);
  if(sql.includes("to_regclass('public.\"WhatsAppCompanySchema\"')"))return rows([{present:true,count:1}]);
  if(sql.startsWith('SELECT\n  (SELECT COALESCE(JSON_AGG(JSON_BUILD_OBJECT('))return rows([empty]);
  if(sql.startsWith('SELECT version,contract,"catalogFingerprint",'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest(empty),currentCatalog:empty,catalog:args[1].map(conname=>({conname,convalidated:true})),indexes:args[2].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})),triggers:args[3].map(tgname=>({tgname,tgenabled:'O'}))}]);
  if(sql.includes('information_schema.columns'))return rows(sql.includes("column_name='catalogFingerprint'")?[{count:1}]:[]);
  if(sql.includes('FROM public."WhatsAppCompanySchema"'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest(empty)}]);
  if(sql.includes('FROM pg_constraint')&&sql.includes('conname=ANY'))return rows(args[0].map(conname=>({conname,convalidated:true})));
  if(sql.includes('FROM pg_index')&&sql.includes('c.relname=ANY'))return rows(args[0].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})));
  if(sql.includes('FROM pg_trigger')&&sql.includes('tgname=ANY'))return rows(args[0].map(tgname=>({tgname,tgenabled:'O'})));
  if(sql.includes('FROM pg_constraint')||sql.includes('FROM pg_index')||sql.includes('FROM pg_trigger'))return rows([]);
  if(sql.includes('FROM public."WhatsAppCompanyChannel" cc JOIN public."WhatsAppChannelProjectAssignment" a'))return rows([structuredClone(company)]);
  if(sql.includes('FROM public."WhatsAppConnection" WHERE id=$1 AND "projectId"=$2'))return rows([structuredClone(f.connection)]);
  if(sql.includes('FROM public."WhatsAppConnection" WHERE "projectId"=$1'))return rows(args[0]===f.connection.projectId?[structuredClone(f.connection)]:[]);
  if(sql.includes('FROM public."AttendanceEntry"'))return rows(state.attendance?[{id:'attendance-a',workerId:'worker-a',metadata:{fieldOperations:{version:1,eventType:'CHECK_IN',phase:'WORKING',sequence:1,shiftId:'shift-a',recordedBy:'person-a'}}}]:[]);
  if(sql.includes('FROM public."Worker"'))return rows([{id:'worker-a',name:'Persona sintética'}]);
  if(sql.startsWith('INSERT INTO public."WebhookEvent"')){assert.ok(!events.has(args[0]));events.set(args[0],{id:args[0],projectId:args[1],eventType:args[2],payload:JSON.parse(args[3]),outcome:JSON.parse(args[4]),leaseToken:args[5],leaseExpiresAt:new Date(args[6])});return {rowCount:1,rows:[]};}
  if(sql.startsWith('UPDATE public."WebhookEvent" SET outcome=outcome||')){const row=events.get(args[0]);if(!row||row.projectId!==args[1]||row.leaseToken!==args[2])return {rowCount:0,rows:[]};row.outcome={...row.outcome,...JSON.parse(args[3])};return {rowCount:1,rows:[]};}
  if(sql.startsWith('UPDATE public."WebhookEvent" SET status=\'PROCESSED\'')){const row=events.get(args[0]);if(!row||row.projectId!==args[1]||row.leaseToken!==args[2])return {rowCount:0,rows:[]};row.outcome=JSON.parse(args[3]);row.leaseToken=null;row.leaseExpiresAt=null;return {rowCount:1,rows:[]};}
  if(sql.includes('FROM public."WebhookEvent"')){
   if(sql.includes('WHERE id=$1'))return rows(events.has(args[0])&&events.get(args[0]).projectId===args[1]?[structuredClone(events.get(args[0]))]:[]);
   if(sql.includes("payload->>'workerId'=$2"))return rows([...events.values()].filter(row=>row.projectId===args[0]&&row.payload.workerId===args[1]&&['SEND_STARTED','SEND_UNKNOWN'].includes(row.outcome.state)).map(row=>({id:row.id})));
   return rows([...events.values()].filter(row=>row.projectId===args[0]).map(row=>structuredClone(row)));
  }
  if(sql.startsWith('INSERT INTO public."AuditLog"')){audits.push({id:args[0],action:sql.match(/'([a-z_.]+)','WebhookEvent'/)?.[1]||null,metadata:JSON.parse(args[4])});return {rowCount:1,rows:[]};}
  return issuer(sql,args);
 }};
 const workspace={async integrationProject(_session,context,_writable,run,before){
  if(context.scope!==scope||context.projectId!==project.id)throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
  if(before)await before(client,Object.freeze({...member}));return run(client,member,scope,project);
 }};
 const resolveRecipient=async(_client,input)=>{
  state.resolved++;assert.equal(input.companyAdapter,true);assert.equal(input.permission,'attendance');assert.equal(input.projectId,project.id);assert.equal(input.workerId,'worker-a');
  if(!state.consent)throw new WorkspaceError('WORKER_TEMPLATE_CONSENT_REQUIRED',409);
  return {kind:'TEMPLATE_RECIPIENT_VERIFIED',member:{actorId:'actor-worker',membershipId:'membership-worker',organizationId:member.organizationId,role:'MEMBER'},project,worker:{id:'worker-a',phone:'+5491100001111',metadata:{participant:{kyc:{submissionId:'kyc-a'}}}},connection:{...structuredClone(f.connection),organizationId:member.organizationId,company:{...company,targetProjectId:project.id,organizationId:member.organizationId}},channelBinding:{id:'binding-a'},templateConsent:{status:'GRANTED',bindingId:'binding-a'}};
 };
 const fetchImpl=async(url,request={})=>{
  const parsed=new URL(url),path=parsed.pathname.slice('/v25.0/'.length),method=request.method||'GET';
  if(path===f.policy.wabaId+'/message_templates')return Response.json({data:[{id:'280000001',name:definition.name,language:definition.language,category:definition.category,components:definition.components,status:state.remoteStatus}]});
  if(path===f.policy.phoneNumberId+'/messages'&&method==='POST'){state.posts.push(JSON.parse(request.body));if(state.postFails)return state.postFails();return Response.json({messages:[{id:'wamid.syntheticreminder02'}]});}
  return f.fetchImpl(url,request);
 };
 const provider=createMetaCustomerProvider({environment:f.environment,fetchImpl,now:()=>f.time});
 const service=createMetaCustomerTemplateSend({workspace,connect:async()=>client,resolveRecipient,provider,environment:f.environment,now:()=>f.time,afterLookup:async()=>{if(state.afterLookup)await state.afterLookup();}});
 const body=()=>({projectId:project.id,scope,operationId:randomUUID(),workerId:'worker-a',templateKey:key});
 return {f,service,state,events,audits,project,member,definition,body,company};
}

test('an approved reminder leaves through the company number to the consenting participant, exactly once',async()=>{
 const x=await fixture(),command=x.body(),result=await x.service.send(session,command);
 assert.equal(result.state,'ACCEPTED');assert.equal(result.providerAccepted,true);assert.equal(result.deliveryConfirmed,false);
 assert.equal(x.state.posts.length,1);const sent=x.state.posts[0],id=customerTemplateSendId(x.member.actorId,x.project.id,command.operationId);
 assert.equal(sent.to,'5491100001111');assert.equal(sent.biz_opaque_callback_data,id);assert.equal(sent.template.name,x.definition.name);assert.equal(sent.template.components[0].parameters[0].text,'Obra sintética');
 const row=x.events.get(id);assert.equal(row.outcome.state,'SENT');assert.equal(row.outcome.messageId,'wamid.syntheticreminder02');assert.ok(row.outcome.dispatchStartedAt);assert.equal(row.leaseToken,null);
 assert.ok(!JSON.stringify(row.payload).includes('5491100001111'));assert.equal(x.audits.filter(a=>a.action==='integration.whatsapp.template_send.reserved').length,1);
 const again=await x.service.send(session,command);assert.equal(again.state,'ACCEPTED');assert.equal(x.state.posts.length,1);
});

test('the reminder panel offers the company number only with an approved reminder under the current authorization',async()=>{
 const x=await fixture(),view=await x.service.read(session,{projectId:x.project.id,scope,templateKey:key});
 assert.equal(view.canSend,true);assert.equal(view.template.providerStatus,'APPROVED');assert.deepEqual(view.records.map(r=>[r.workerId,r.eligible,r.reasonCode]),[['worker-a',true,null]]);
 for(const draft of [{providerStatus:'PENDING'},{grantDigest:'e'.repeat(64)},{lastConfirmedObservation:null}]){
  const y=await fixture({draft}),closed=await y.service.read(session,{projectId:y.project.id,scope,templateKey:key});
  assert.equal(closed.canSend,false);assert.equal(closed.records[0].reasonCode,'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED');
  await assert.rejects(y.service.send(session,y.body()),{code:'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED'});assert.equal(y.state.posts.length,0);assert.equal(y.events.size,0);
 }
});

test('no consent, no open shift or a suspended company channel sends nothing and reserves nothing',async()=>{
 let x=await fixture();x.state.consent=false;await assert.rejects(x.service.send(session,x.body()),{code:'WORKER_TEMPLATE_CONSENT_REQUIRED'});assert.equal(x.events.size,0);
 x=await fixture();x.state.attendance=false;await assert.rejects(x.service.send(session,x.body()),{code:'META_CUSTOMER_ATTENDANCE_REMINDER_NOT_APPLICABLE'});assert.equal(x.events.size,0);
 x=await fixture();x.company.mode='SUSPENDED';await assert.rejects(x.service.send(session,x.body()),{code:'META_CUSTOMER_TEMPLATE_RECIPIENT_REQUIRED'});assert.equal(x.events.size,0);
 assert.equal(x.state.posts.length,0);
});

test('a change after the reservation is a definitive rejection without a provider message',async()=>{
 let x=await fixture(),command=x.body();x.state.remoteStatus='PAUSED';
 let result=await x.service.send(session,command);assert.equal(result.state,'REJECTED');assert.equal(result.definitive,true);assert.equal(x.state.posts.length,0);
 assert.equal(x.events.get(customerTemplateSendId(x.member.actorId,x.project.id,command.operationId)).outcome.code,'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED');
 x=await fixture();command=x.body();x.state.afterLookup=async()=>{x.f.controls.issuerActive=false;};
 result=await x.service.send(session,command);assert.equal(result.state,'REJECTED');assert.equal(x.state.posts.length,0);
 x=await fixture();command=x.body();let calls=0;const resolved=x.state;Object.defineProperty(resolved,'consent',{get(){return ++calls<2;}});
 result=await x.service.send(session,command);assert.equal(result.state,'REJECTED');assert.equal(x.state.posts.length,0);assert.equal(x.events.get(customerTemplateSendId(x.member.actorId,x.project.id,command.operationId)).outcome.code,'WORKER_TEMPLATE_CONSENT_REQUIRED');
});

test('a provider refusal is definitive and an uncertain answer stays uncertain, never repeated',async()=>{
 let x=await fixture(),command=x.body();x.state.postFails=()=>Response.json({error:{message:'synthetic'}},{status:400});
 let result=await x.service.send(session,command);assert.equal(result.state,'REJECTED');assert.equal(x.state.posts.length,1);
 x=await fixture();command=x.body();x.state.postFails=()=>Response.json({error:{message:'synthetic'}},{status:503});
 result=await x.service.send(session,command);assert.equal(result.state,'SEND_UNKNOWN');assert.equal(result.definitive,false);assert.equal(x.state.posts.length,1);
 x.state.postFails=null;const again=await x.service.send(session,command);assert.equal(again.state,'SEND_UNKNOWN');assert.equal(x.state.posts.length,1);
 await assert.rejects(x.service.send(session,x.body()),{code:'META_CUSTOMER_TEMPLATE_SEND_PENDING'});assert.equal(x.state.posts.length,1);
});
