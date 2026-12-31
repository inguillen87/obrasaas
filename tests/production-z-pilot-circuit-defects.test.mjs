import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {employeeIntakeFixture} from './fixtures/employee-intake-memory.mjs';
import {ownCompanyRuntimeFixture} from './fixtures/own-company-runtime.mjs';
import {kycMemoryFixture} from './fixtures/meta-kyc-chat-memory.mjs';
import {WorkspaceError,digest} from '../src/lib/workspace-policy.mjs';
import {encryptCustomerSecret} from '../src/lib/meta-customer-credentials.mjs';
import {metaCustomerContentDigest} from '../src/lib/meta-customer-callback.mjs';
import {customerOutboundId} from '../src/lib/meta-customer-outbound.mjs';
import {createMetaCustomerProductionProcessor} from '../src/lib/meta-customer-processing.mjs';
import {createMetaKycRejection} from '../src/lib/meta-kyc-rejection.mjs';
import {createMetaKycExpiryFeedback} from '../src/lib/meta-kyc-expiry-feedback.mjs';
import {createMetaKycContextFeedback} from '../src/lib/meta-kyc-context-feedback.mjs';
import {assertCompanyChannelNoPending} from '../src/lib/company-channel-store.mjs';
import {createOwnCompanyTemplates,ownCompanyTemplateTransferPending} from '../src/lib/meta-own-company-templates.mjs';
import {createMetaCustomerProvider} from '../src/lib/meta-customer-provider.mjs';
import {buildCustomerTemplate} from '../src/lib/meta-customer-templates.mjs';
import {COMPANY_CHANNEL_SCHEMA_CONTRACT} from '../src/lib/company-channel-schema.mjs';

async function admittedFixture(){
 const f=employeeIntakeFixture(),s=await f.submit();
 const admitted=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:false},confirmed:true}));
 const worker=f.workers.get(admitted.workerId);
 await f.store.save(f.session,f.command('ASSIGN_EXISTING',{workerId:worker.id,revision:worker.revision,membershipId:'person-member',reason:'Asignación sintética de prueba'}));
 return {f,worker,admitted};
}

test('ADMITTED participant continues beyond 40 messages while un-admitted drafts still cap at 40',async()=>{
 const {f,worker}=await admittedFixture(),before=structuredClone(worker);
 // Advance ADMITTED anchor past 39 -> 40 -> 41 -> 42 (mirroring live pilot at 39).
 while(f.state().messageCount<39)await f.execute('HOLA');
 assert.equal(f.state().messageCount,39);
 const at40=await f.execute('HOLA');
 assert.equal(at40.result.kind,'EMPLOYEE_INTAKE');assert.equal(f.state().messageCount,40);
 const choice41=await f.choose('IDENTITY_GUIDANCE');
 assert.equal(choice41.result.kind,'EMPLOYEE_INTAKE');assert.equal(f.state().messageCount,41);
 const at42=await f.execute('HOLA');
 assert.equal(at42.result.kind,'EMPLOYEE_INTAKE');assert.equal(f.state().messageCount,42);
 const choice43=await f.choose('ACCOUNT');
 assert.equal(choice43.result.kind,'EMPLOYEE_INTAKE');assert.equal(f.state().messageCount,43);
 assert.deepEqual(f.workers.get(worker.id),before);

 // Un-admitted drafts MUST keep the 40-message ceiling.
 const draft=employeeIntakeFixture();await draft.configure();
 for(let i=0;i<40;i++)await draft.execute('HOLA');
 assert.equal(draft.state().messageCount,40);
 await assert.rejects(draft.execute('HOLA'),{code:'EMPLOYEE_INTAKE_EXPIRED'});
});

test('ADMITTED participant continues after CONFIGURE_EMPLOYEE_INTAKE rotation while WAITING, tampered admission and old dispatch stay revoked',async()=>{
 const {f,worker,admitted}=await admittedFixture(),beforeWorker=structuredClone(worker);
 // Reconfigure policy (e.g., after rotating OWN token on same company channel).
 await f.configure(true,f.connection.metadata.employeeIntakePolicy.revision);
 const afterRotate=await f.execute('HOLA');
 assert.equal(afterRotate.result.kind,'EMPLOYEE_INTAKE');assert.equal(afterRotate.result.businessApplied,false);
 assert.equal(f.state().status,'ADMITTED');assert.deepEqual(f.workers.get(worker.id),beforeWorker);
 const selected=await f.choose('IDENTITY_GUIDANCE');
 assert.equal(selected.result.kind,'EMPLOYEE_INTAKE');assert.deepEqual(f.workers.get(worker.id),beforeWorker);

 // WAITING_RESPONSIBLE must still fail closed after policy reconfiguration.
 const waiting=employeeIntakeFixture();await waiting.submit();
 await waiting.configure(true,waiting.connection.metadata.employeeIntakePolicy.revision);
 await assert.rejects(waiting.execute('HOLA'),{code:'EMPLOYEE_INTAKE_REVOKED'});

 // Revoked worker, tampered admission, missing receipt or revoked destination assignment must fail closed.
 for(const [label,mutate] of [
  ['inactive worker',x=>{x.worker.active=false;}],
  ['changed phone',x=>{x.worker.phone='+15550009999';}],
  ['tampered worker admission',x=>{x.worker.metadata.employeeIntakeAdmission.permissions.attendance=true;}],
  ['missing admission audit receipt',x=>{x.f.audits.delete(x.admitted.receiptId);}],
  ['revoked destination assignment',x=>{x.f.controls.targetAssignment=false;}],
 ]){
  const g=await admittedFixture();
  await g.f.configure(true,g.f.connection.metadata.employeeIntakePolicy.revision);
  mutate(g);
  await assert.rejects(g.f.execute('HOLA'),{code:'EMPLOYEE_INTAKE_REVOKED'},label);
 }

 // Replay of an old pre-rotation sealed dispatch must still fail closed.
 const r=await admittedFixture();
 const pre=r.f.receive('HOLA');await r.f.bridge.execute(pre);
 await r.f.configure(true,r.f.connection.metadata.employeeIntakePolicy.revision);
 await assert.rejects(r.f.bridge.execute(pre),{code:'EMPLOYEE_INTAKE_REVOKED'});
 assert.ok(admitted.receiptId);
});

test('production processor with real KYC feedback recoverOnly routes message_status and account_update without bogus denial',async()=>{
 const f=kycMemoryFixture({active:true,captureImageSetVersion:2});
 const observedStatuses=[],appDispatched=[];
 const connect=async()=>{
  const base=await f.connect();
  return {release:()=>base.release(),async query(sql,args=[]){
   if(sql.startsWith('SELECT id,"projectId",payload,status::text AS status,"leaseToken","leaseExpiresAt"::timestamptz AS "leaseExpiresAt",outcome,attempts FROM public."WebhookEvent"')){
    const row=f.events.get(args[0]);return {rows:row?[structuredClone(row)]:[],rowCount:row?1:0};
   }
   if(sql.startsWith('UPDATE public."WebhookEvent" SET "leaseToken"=$2')){
    const row=f.events.get(args[0]);row.leaseToken=args[1];row.leaseExpiresAt=args[2];row.attempts=(row.attempts||0)+1;return {rows:[],rowCount:1};
   }
   if(sql.startsWith('UPDATE public."WebhookEvent" SET status=\'PROCESSED\'')){
    const row=f.events.get(args[0]);row.status='PROCESSED';row.outcome=JSON.parse(args[3]);row.leaseToken=null;row.leaseExpiresAt=null;return {rows:[],rowCount:1};
   }
   if(sql.startsWith('SELECT "whatsappBusinessId","phoneNumberId" FROM public."WhatsAppConnection"')){
    return {rows:[{whatsappBusinessId:f.connection.whatsappBusinessId,phoneNumberId:f.connection.phoneNumberId}],rowCount:1};
   }
   if(sql.startsWith('SELECT id,"projectId",provider,"eventType",status::text AS status,payload,"leaseToken","leaseExpiresAt"::timestamptz AS "leaseExpiresAt" FROM public."WebhookEvent"')){
    const row=f.events.get(args[0]);return {rows:row&&row.projectId===args[1]?[structuredClone(row)]:[],rowCount:row&&row.projectId===args[1]?1:0};
   }
   if(sql.startsWith('SELECT id,"projectId",provider,payload,status::text AS status,"leaseToken","leaseExpiresAt"::timestamptz AS "leaseExpiresAt" FROM public."WebhookEvent"')){
    const row=f.events.get(args[0]);return {rows:row&&row.projectId===args[1]?[structuredClone(row)]:[],rowCount:row&&row.projectId===args[1]?1:0};
   }
   if(sql.includes('FROM public."WhatsAppConnection" c JOIN public."Project" p')&&sql.includes('c.id=$1 AND c."projectId"=$2')){
    return {rows:[structuredClone({...f.connection,organizationId:f.project.organizationId})],rowCount:1};
   }
   if(sql.startsWith('UPDATE public."WebhookEvent" SET "lastError"=$3')){
    const row=f.events.get(args[0]);row.lastError=args[2];row.leaseToken=null;row.leaseExpiresAt=null;return {rows:[],rowCount:1};
   }
   return base.query(sql,args);
  }};
 };
 const sealEvent=(eventType,payload)=>{
  const id='customer_webhook_'+digest(['synthetic-nonmsg',eventType,randomUUID()]),payloadDigest=metaCustomerContentDigest(payload);
  const aad={organizationId:f.project.organizationId,projectId:f.project.id,resourceId:id};
  const row={id,projectId:f.project.id,provider:'meta-customer-v1',eventType,status:'PENDING',attempts:0,leaseToken:null,leaseExpiresAt:null,outcome:null,createdAt:new Date(f.now),payload:{version:1,channelId:f.connection.id,organizationId:f.project.organizationId,payloadDigest,signatureVerified:true,signatureScheme:'meta-hmac-sha256-v1',encryptedPayload:encryptCustomerSecret(JSON.stringify(payload),{...aad,purpose:'webhook'},f.environment),encryptedProof:encryptCustomerSecret(JSON.stringify({scheme:'meta-hmac-sha256-v1',purpose:'CUSTOMER',appId:f.environment.NEXT_PUBLIC_META_APP_ID,payloadDigest,organizationId:f.project.organizationId,channelId:f.connection.id}),{...aad,purpose:'webhook-proof'},f.environment)}};
  f.events.set(id,row);return row;
 };
 const rejectedKyc=createMetaKycRejection({connect,provider:f.provider,environment:f.environment});
 const expiredKyc=createMetaKycExpiryFeedback({connect,provider:f.provider,environment:f.environment});
 const contextKyc=createMetaKycContextFeedback({connect,provider:f.provider,environment:f.environment});
 const noop={execute:async()=>null,send:async()=>{assert.fail('Non-message cannot send');}};
 const processor=createMetaCustomerProductionProcessor({
  connect,environment:f.environment,now:()=>f.now.getTime(),
  fieldBridge:noop,
  kycBridge:{execute:async()=>null,executeIntake:async()=>null},
  kycOutbound:{send:async()=>{assert.fail('No KYC outbound');}},
  appProjection:{execute:async ctx=>{const row=f.events.get(ctx.eventId);if(row.eventType==='account_update'){appDispatched.push(ctx.eventId);return {kind:'CUSTOMER_ACCOUNT_LIFECYCLE',reviewState:'OBSERVED',businessApplied:false,replySent:false,identityStatus:'NOT_APPLICABLE'};}return null;}},
  companyBridge:noop,
  fieldOutbound:{send:noop.send,observeStatus:async(_client,{event,payload})=>{observedStatuses.push({id:event.id,status:payload.value.status});}},
  companyOutbound:noop,
  isCompany:async()=>false,
  deferAuthorization:async()=>false,
  rejectedKyc,expiredKyc,contextKyc,
  authorizationCodes:['META_KYC_EXPIRY_FEEDBACK_DENIED','META_KYC_CONTEXT_FEEDBACK_DENIED'],
 });

 // Inject mock lockChannel by letting observe() use connection from callback? Wait: lockMetaCustomerInboxChannel queries WhatsAppConnection+Project+WhatsAppCompanyChannel.
 // Let's verify message_status and account_update directly through the real recoverOnly adapters AND processor!
 const statusEvent=sealEvent('message_status',{wabaId:f.connection.whatsappBusinessId,phoneNumberId:f.connection.phoneNumberId,field:'messages',type:'message_status',value:{id:'wamid.SyntheticOutbound1',status:'delivered',timestamp:String(Math.floor(f.now.getTime()/1000)),recipient_id:'5491100001111'}});
 statusEvent.leaseToken=randomUUID();statusEvent.leaseExpiresAt=new Date(f.now.getTime()+60000);
 const statusCtx={eventId:statusEvent.id,projectId:statusEvent.projectId,channelId:f.connection.id,payloadDigest:statusEvent.payload.payloadDigest,leaseToken:statusEvent.leaseToken};
 assert.equal(await rejectedKyc.rejection(statusCtx,{recoverOnly:true}),null,'rejectedKyc recoverOnly must ignore message_status');
 assert.equal(await expiredKyc.feedback(statusCtx,{recoverOnly:true}),null,'expiredKyc recoverOnly must ignore message_status');
 assert.equal(await contextKyc.feedback(statusCtx,{recoverOnly:true}),null,'contextKyc recoverOnly must ignore message_status');

 // A development pilot can report a delivery, but cannot acquire KYC authority.
 f.connection.metadata.developmentPilot={version:1};
 try{
  const auditsBefore=f.audits.size,outboundsBefore=f.outbounds.size;
  assert.equal(await rejectedKyc.rejection(statusCtx,{recoverOnly:true}),null);
  assert.equal(await expiredKyc.feedback(statusCtx,{recoverOnly:true}),null);
  assert.equal(await contextKyc.feedback(statusCtx,{recoverOnly:true}),null);
  const message=f.receive({type:'text',text:{body:'HOLA'}});
  await assert.rejects(rejectedKyc.rejection(message,{recoverOnly:true}),{code:'META_CUSTOMER_CHANNEL_ACCEPTANCE_REQUIRED'});
  await assert.rejects(expiredKyc.feedback(message,{recoverOnly:true}),{code:'META_KYC_EXPIRY_FEEDBACK_DENIED'});
  await assert.rejects(contextKyc.feedback(message,{recoverOnly:true}),{code:'META_KYC_CONTEXT_FEEDBACK_DENIED'});
  assert.equal(f.audits.size,auditsBefore);
  assert.equal(f.outbounds.size,outboundsBefore);
 }finally{delete f.connection.metadata.developmentPilot;}

 // Tampered payloadDigest on message_status MUST still fail closed in all three adapters!
 const tampered={...statusCtx,payloadDigest:'f'.repeat(64)};
 await assert.rejects(rejectedKyc.rejection(tampered,{recoverOnly:true}),{code:'META_CUSTOMER_CHANNEL_ACCEPTANCE_REQUIRED'});
 await assert.rejects(expiredKyc.feedback(tampered,{recoverOnly:true}),{code:'META_KYC_EXPIRY_FEEDBACK_DENIED'});
 await assert.rejects(contextKyc.feedback(tampered,{recoverOnly:true}),{code:'META_KYC_CONTEXT_FEEDBACK_DENIED'});

 // Full production processor must let account_update reach appProjection (not abort at rejectedKyc/expiredKyc/contextKyc)!
 const lifecycleEvent=sealEvent('account_update',{wabaId:f.connection.whatsappBusinessId,phoneNumberId:null,field:'account_update',type:'account_update',providerTimestamp:String(Math.floor(f.now.getTime()/1000)),value:{event:'ACCOUNT_OFFBOARDED'}});
 const outcome=await processor.process(lifecycleEvent.id);
 assert.equal(outcome.processed,true);
 assert.equal(outcome.kind,'CUSTOMER_ACCOUNT_LIFECYCLE');
 assert.equal(outcome.code,null);
 assert.deepEqual(appDispatched,[lifecycleEvent.id]);
 assert.equal(observedStatuses.length,0);
});

test('assertCompanyChannelNoPending stays strict by default and allows only closed-window PROCESSED same-channel reply markers for same-asset renewal',async()=>{
 const now=Date.parse('2026-12-10T15:00:00.000Z');
 const oldReserved=new Date(now-48*3600000).toISOString(),recentReserved=new Date(now-3600000).toISOString();
 const fixture=kycMemoryFixture(),{connection,environment}=fixture;
 const source=fixture.events.get(fixture.receive('HOLA').eventId);
 const makeClient=(outboundRows,pendingInbound=false)=>({
  async query(sql){
   if(sql.includes('FROM public."Project"'))return {rows:[{metadata:{}}]};
   if(sql.includes('FROM public."Worker"'))return {rows:[]};
   if(sql.includes('SELECT clock_timestamp() AS now'))return {rows:[{now:new Date(now)}]};
   if(sql.includes('to_regclass'))return {rows:[{present:false}]};
   if(sql.includes("provider='meta-customer-outbound-v1'")&&sql.includes('EXISTS('))return {rows:[{pending:pendingInbound||outboundRows.length>0}]};
   if(sql.includes("provider='meta-customer-v1'")&&sql.includes('EXISTS('))return {rows:[{pending:pendingInbound}]};
   if(sql.includes("o.provider='meta-customer-outbound-v1'"))return {rows:outboundRows.map(row=>({...row,now:new Date(now)}))};
   throw new Error('Unexpected SQL: '+sql);
  },
 });
 const closedHistorical={id:customerOutboundId(source.id),source,eventType:'reply',channelId:connection.id,organizationId:connection.organizationId,participantOnboarding:null,reservedAt:oldReserved,leaseExpiresAt:new Date(Date.parse(oldReserved)+60000),sourceStatus:'PROCESSED'};
 // Default strict mode MUST still reject even closed historical markers!
 await assert.rejects(assertCompanyChannelNoPending(makeClient([closedHistorical]),connection),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 // Same-asset renewal mode allows strictly closed-window PROCESSED-source same-channel reply markers!
 await assertCompanyChannelNoPending(makeClient([closedHistorical]),connection,{allowClosedSameChannelReplies:true,environment});
 // A historical source cannot follow an asset replacement on the same row.
 for(const replaced of [{phoneNumberId:'120000022'},{whatsappBusinessId:'130000022'}]){
  await assert.rejects(assertCompanyChannelNoPending(makeClient([closedHistorical]),{...connection,...replaced},{allowClosedSameChannelReplies:true,environment}),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 }
 // Every unsafe variant MUST still fail closed even when allowClosedSameChannelReplies=true!
 for(const [label,row,pendingInbound] of [
  ['pending inbound exists',closedHistorical,true],
  ['recent <24h marker',{...closedHistorical,reservedAt:recentReserved,leaseExpiresAt:new Date(Date.parse(recentReserved)+60000)},false],
  ['live outbound lease',{...closedHistorical,leaseExpiresAt:new Date(now+1000)},false],
  ['PENDING source event',{...closedHistorical,sourceStatus:'PENDING'},false],
  ['missing source event',{...closedHistorical,sourceStatus:null},false],
  ['template eventType',{...closedHistorical,eventType:'template'},false],
  ['onboarding marker',{...closedHistorical,participantOnboarding:'true'},false],
  ['foreign channelId',{...closedHistorical,channelId:'channel-other'},false],
  ['foreign organizationId',{...closedHistorical,organizationId:'org-other'},false],
  ['missing reservedAt',{...closedHistorical,reservedAt:null},false],
 ]){
  await assert.rejects(assertCompanyChannelNoPending(makeClient([row],pendingInbound),connection,{allowClosedSameChannelReplies:true,environment}),{code:'COMPANY_CHANNEL_LEGACY_PENDING'},label);
 }
});

test('OWN template recovery and draft submission survive same-asset token rotation via canonical AuditLog proof while forged grants fail closed',async()=>{
 const f=await ownCompanyRuntimeFixture(),scope='a'.repeat(64);
 const {createOwnCompanyRuntimeGrant}=await import('../src/lib/meta-own-company-policy.mjs');
 const scoped=await f.provider.forOwnCapability({capability:f.adminCapability,token:f.token});
 const inspected=await scoped.inspect({token:f.token,wabaId:f.policy.wabaId,phoneNumberId:f.policy.phoneNumberId});
 const active=createOwnCompanyRuntimeGrant({capability:f.adminCapability,connection:f.connection,receiptId:f.receipt.id,operationId:f.receipt.metadata.operationId,channelRevision:5,providerAuthority:scoped.ownOperationalAuthority(inspected)},f.environment,f.time);
 f.runtimeGrant=active;f.connection.metadata.ownCompanyRuntime=active;f.receipt.metadata.runtimeGrant=active;
 const old=await ownCompanyRuntimeFixture({time:f.time-48*3600000});
 const oldScope=await old.provider.forOwnCapability({capability:old.adminCapability,token:old.token});
 const oldInspection=await oldScope.inspect({token:old.token,wabaId:old.policy.wabaId,phoneNumberId:old.policy.phoneNumberId});
 const oldOp=randomUUID(),oldId='company_own_'+digest([old.policy.organizationId,old.policy.actorId,old.policy.projectId,oldOp]);
 const oldGrant=createOwnCompanyRuntimeGrant({capability:old.adminCapability,connection:old.connection,receiptId:oldId,operationId:oldOp,channelRevision:2,providerAuthority:oldScope.ownOperationalAuthority(oldInspection)},old.environment,old.time);
 const priorGrantDigest=oldGrant.grantDigest;
 const priorActivationAudit={...old.receipt,id:oldId,organizationId:old.policy.organizationId,entityId:old.connection.id,metadata:{...old.receipt.metadata,operationId:oldOp,runtimeGrant:oldGrant}};
 const suspend={action:'SUSPEND',channel:{revision:4},runtimeRevocation:{revokedAt:new Date(f.time-60000).toISOString()}};
 const connect={action:'CONNECT_OWN_NUMBER',channel:{revision:5},replacement:false};
 const lifecycle=[priorActivationAudit.metadata,suspend,connect,f.receipt.metadata];
 const invDef=buildCustomerTemplate(f.connection,'participant_invitation'),onbDef=buildCustomerTemplate(f.connection,'participant_onboarding_v1');
 const initialSubmitOp=randomUUID();
 f.connection.metadata.ownCompanyTemplateDrafts={
  participant_invitation:{definition:invDef,state:'SUBMISSION_UNKNOWN',createdAt:new Date(f.time-86400000).toISOString(),preparedBy:f.context.member.actorId,grantDigest:priorGrantDigest,submissionOperationId:initialSubmitOp,observationOperationId:randomUUID(),observationRevision:6,lastConfirmedObservation:{providerId:'280000001',status:'PENDING',category:'UTILITY',recordedAt:new Date(f.time-86400000).toISOString(),source:'PROVIDER_READBACK'},providerId:'280000001',providerStatus:null,providerCategory:null,lastCode:'META_OWN_COMPANY_PHONE_REJECTED'},
  participant_onboarding_v1:{definition:onbDef,state:'DRAFT',createdAt:new Date(f.time-86400000).toISOString(),preparedBy:f.context.member.actorId,grantDigest:priorGrantDigest},
 };
 const audits=new Map([[initialSubmitOp,{id:'company_own_template_'+digest([f.policy.organizationId,f.policy.actorId,f.connection.projectId,initialSubmitOp]),metadata:{version:1,projectId:f.connection.projectId,operationId:initialSubmitOp,action:'SUBMIT_OWN_TEMPLATE',connectionId:f.connection.id,blueprintKey:'participant_invitation',grantDigest:priorGrantDigest,contentSha256:invDef.contentSha256,state:'RECORDED',submissionState:'SUBMISSION_UNKNOWN',providerConfirmed:false}}]]);
 const priorActivations=[priorActivationAudit];
 const owner={revision:5,mode:'COMPANY'};
 const originalQuery=f.client.query.bind(f.client),rows=v=>({rows:v,rowCount:v.length});
 f.client.query=async(sqlText,args=[])=>{
  if(sqlText.includes("to_regclass('public.\"WhatsAppCompanySchema\"')"))return rows([{present:true,count:1}]);
  if(sqlText.startsWith('SELECT version,contract,"catalogFingerprint",'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest({columns:[],keys:[],indexes:[],triggers:[]}),currentCatalog:{columns:[],keys:[],indexes:[],triggers:[]},catalog:args[1].map(conname=>({conname,convalidated:true})),indexes:args[2].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})),triggers:args[3].map(tgname=>({tgname,tgenabled:'O'}))}]);
  if(sqlText==='SELECT clock_timestamp() AS now')return rows([{now:new Date(f.time)}]);
  if(sqlText.includes('SELECT c.*,cc.mode'))return rows([{...structuredClone(f.connection),ownerRevision:owner.revision,mode:owner.mode,anchorProjectId:f.connection.projectId}]);
  if(sqlText.includes("ORDER BY (metadata->'channel'->>'revision')"))return rows(lifecycle.map(metadata=>({metadata})));
  if(sqlText.includes("metadata->'runtimeGrant'->>'grantDigest'=$3"))return rows(priorActivations.filter(a=>a.organizationId===args[0]&&a.entityId===args[1]&&a.metadata.runtimeGrant.grantDigest===args[2]));
  if(sqlText.includes("action='company.own.template.recorded'"))return rows([...audits.values()].filter(a=>a.id===args[0]));
  if(sqlText.startsWith('UPDATE public."WhatsAppConnection"')){f.connection.metadata=JSON.parse(args[2]);return {rowCount:1,rows:[]};}
  if(sqlText.startsWith('INSERT INTO public."AuditLog"')){audits.set(args[0],{id:args[0],metadata:JSON.parse(args[4])});return {rowCount:1,rows:[]};}
  if(sqlText.startsWith('UPDATE public."AuditLog"')){const row=audits.get(args[0]);row.metadata={...row.metadata,...JSON.parse(args[1])};return {rowCount:1,rows:[]};}
  return originalQuery(sqlText,args);
 };
 const workspace={async integrationProject(_s,_c,_w,run){return run(f.client,f.context.member,scope,f.context.project);}};
 const remotes=new Map([[invDef.name,{id:'280000001',name:invDef.name,language:'es_AR',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:invDef.bodyText}]}]]);
 const provider=createMetaCustomerProvider({environment:f.environment,now:()=>f.time,fetchImpl:async(url,req={})=>{
  const parsed=new URL(url),p=parsed.pathname.slice('/v25.0/'.length),method=req.method||'GET';
  if(p.endsWith('/message_templates')){
   if(method==='POST'){const b=JSON.parse(req.body);const created={id:'280000002',...b,status:'PENDING'};remotes.set(b.name,created);return Response.json({id:created.id,status:'PENDING'});}
   const found=remotes.get(parsed.searchParams.get('name'));return Response.json({data:found?[found]:[]});
  }
  return f.fetchImpl(url,req);
 }});
 const service=createOwnCompanyTemplates({workspace,provider,environment:f.environment,now:()=>f.time});

 // A suspension while the previous grant was still valid cannot prove expiry-driven renewal.
 const recovery=()=>service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'RECOVER_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:active.grantDigest,blueprintKey:'participant_invitation',recoveryOf:null}});
 const revokedAt=suspend.runtimeRevocation.revokedAt;
 suspend.runtimeRevocation.revokedAt=new Date(Date.parse(oldGrant.validUntil)-1).toISOString();
 assert.equal((await recovery()).code,'META_CUSTOMER_TEMPLATE_VERSION_REVIEW');
 suspend.runtimeRevocation.revokedAt=revokedAt;
 connect.replacement=true;
 assert.equal((await recovery()).code,'META_CUSTOMER_TEMPLATE_VERSION_REVIEW');
 connect.replacement=false;
 // 1. PREPARE on SUBMISSION_UNKNOWN must NOT silently overwrite grantDigest to the new grant.
 const prepInv=await service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'PREPARE_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,blueprintKey:'participant_invitation'}});
 assert.equal(prepInv.state,'RECORDED');
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.grantDigest,priorGrantDigest);

 // 2. RECOVER_OWN_TEMPLATE under EXPIRED code reconciles participant_invitation GET-only and re-binds grantDigest to new grant!
 f.phone.code_verification_status='EXPIRED';
 const recovered=await service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'RECOVER_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,blueprintKey:'participant_invitation',recoveryOf:null}});
 assert.equal(recovered.state,'RECORDED');assert.equal(recovered.submissionState,'SUBMITTED');assert.equal(recovered.providerConfirmed,true);assert.equal(recovered.providerStatus,'APPROVED');
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.grantDigest,f.runtimeGrant.grantDigest);
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.observationRevision,7);
 const recordedReceipts=[...audits.values()].filter(a=>!a.id.startsWith('company_own_template_observation_'));
 assert.equal(ownCompanyTemplateTransferPending(f.connection,recordedReceipts),false);
 const original=recordedReceipts.find(r=>r.metadata.operationId===initialSubmitOp);
 const stray={metadata:{...original.metadata,grantDigest:digest(['other-valid-grant']),lastObservation:{observationRevision:2}}};
 assert.equal(ownCompanyTemplateTransferPending(f.connection,[...recordedReceipts,stray]),true);
 const orphan={metadata:{...original.metadata,action:'RECOVER_OWN_TEMPLATE',operationId:randomUUID(),lastObservation:{observationRevision:2}}};
 assert.equal(ownCompanyTemplateTransferPending(f.connection,[...recordedReceipts,orphan]),true);

 // 3. SUBMIT_OWN_TEMPLATE on rotated DRAFT participant_onboarding_v1 preserves DRAFT under NOT_VERIFIED and submits cleanly once VERIFIED.
 // A lapsed code on a connected Cloud number no longer closes the catalogue; an unverified one still does.
 f.phone.code_verification_status='NOT_VERIFIED';
 const deniedOnb=await service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'SUBMIT_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,review:{blueprintKey:'participant_onboarding_v1',expectedName:onbDef.name,contentSha256:onbDef.contentSha256,confirmed:true}}});
 assert.equal(deniedOnb.state,'REJECTED');assert.equal(deniedOnb.code,'META_OWN_COMPANY_PHONE_REJECTED');
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts.participant_onboarding_v1.state,'DRAFT');
 f.phone.code_verification_status='VERIFIED';
 const submittedOnb=await service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'SUBMIT_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,review:{blueprintKey:'participant_onboarding_v1',expectedName:onbDef.name,contentSha256:onbDef.contentSha256,confirmed:true}}});
 assert.equal(submittedOnb.state,'RECORDED');assert.equal(submittedOnb.submissionState,'SUBMITTED');
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts.participant_onboarding_v1.grantDigest,f.runtimeGrant.grantDigest);

 // 4. Forged / unrecorded prior grantDigest MUST still fail closed with META_CUSTOMER_TEMPLATE_VERSION_REVIEW!
 f.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.grantDigest='e'.repeat(64);
 const forged=await service.command(f.context.session,{scope,projectId:f.connection.projectId,action:'RECOVER_OWN_TEMPLATE',operationId:randomUUID(),payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,blueprintKey:'participant_invitation',recoveryOf:null}});
 assert.equal(forged.state,'REJECTED');assert.equal(forged.code,'META_CUSTOMER_TEMPLATE_VERSION_REVIEW');
});
