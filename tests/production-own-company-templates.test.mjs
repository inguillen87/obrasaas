import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {ownCompanyRuntimeFixture} from './fixtures/own-company-runtime.mjs';
import {ownParticipantOnboardingFixture} from './fixtures/own-participant-onboarding-memory.mjs';
import {createOwnCompanyTemplates,normalizeOwnTemplateCommand,ownCompanyTemplateTransferPending} from '../src/lib/meta-own-company-templates.mjs';
import {createParticipantOnboardingDelivery} from '../src/lib/participant-onboarding-delivery.mjs';
import {createMetaCustomerProvider,metaCustomerTransportReady} from '../src/lib/meta-customer-provider.mjs';
import {buildCustomerTemplate} from '../src/lib/meta-customer-templates.mjs';
import {COMPANY_CHANNEL_SCHEMA_CONTRACT} from '../src/lib/company-channel-schema.mjs';
import {WorkspaceError,digest} from '../src/lib/workspace-policy.mjs';
import {ownTemplatesSnapshot,ownTemplatesOutcome,ownTemplateCommand} from '../src/app/(identity)/cuenta/own-company-templates-view.mjs';
import {createWorkspaceRecoveryJournal,recoveryResult,recoveryQuery} from '../src/app/(identity)/cuenta/workspace-recovery-journal.mjs';
import {createCompanyChannelHandlers} from '../src/lib/company-channel-http.mjs';
import {createCompanyChannelStore} from '../src/lib/company-channel-store.mjs';

const scope='a'.repeat(64),blueprintKey='open_attendance_reminder';
async function fixture(options={}){
 const key=options.blueprintKey||blueprintKey;
 const f=await ownCompanyRuntimeFixture(),audits=new Map(),sql=[],owner={revision:3,mode:'COMPANY'},state={remote:null,remoteList:null,postLost:false,invalidPostId:false,lookupFail:null,failGraph:null,afterLookup:null,commitLost:false,writes:0,commits:0};
 const originalQuery=f.client.query.bind(f.client),rows=value=>({rows:value,rowCount:value.length});
 f.client.query=async(sqlText,args=[])=>{
  sql.push({sql:sqlText,args});
  if(sqlText.includes("to_regclass('public.\"WhatsAppCompanySchema\"')"))return rows([{present:true,count:1}]);
  if(sqlText.startsWith('SELECT\n  (SELECT COALESCE(JSON_AGG(JSON_BUILD_OBJECT('))return rows([{columns:[],keys:[],indexes:[],triggers:[]}]);
  if(sqlText.startsWith('SELECT version,contract,"catalogFingerprint",'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest({columns:[],keys:[],indexes:[],triggers:[]}),currentCatalog:{columns:[],keys:[],indexes:[],triggers:[]},catalog:args[1].map(conname=>({conname,convalidated:true})),indexes:args[2].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})),triggers:args[3].map(tgname=>({tgname,tgenabled:'O'}))}]);
  if(sqlText.includes('information_schema.columns'))return rows(sqlText.includes("column_name='catalogFingerprint'")?[{count:1}]:[]);
  if(sqlText.includes('FROM public."WhatsAppCompanySchema"'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest({columns:[],keys:[],indexes:[],triggers:[]})}]);
  if(sqlText.includes('FROM pg_constraint')&&sqlText.includes('conname=ANY'))return rows(args[0].map(conname=>({conname,convalidated:true})));
  if(sqlText.includes('FROM pg_index')&&sqlText.includes('c.relname=ANY'))return rows(args[0].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})));
  if(sqlText.includes('FROM pg_trigger')&&sqlText.includes('tgname=ANY'))return rows(args[0].map(tgname=>({tgname,tgenabled:'O'})));
  if(sqlText.includes('FROM pg_constraint')||sqlText.includes('FROM pg_index')||sqlText.includes('FROM pg_trigger'))return rows([]);
  if(sqlText==='SELECT clock_timestamp() AS now')return rows([{now:new Date(f.time)}]);
  if(sqlText.includes('SELECT c.*,cc.mode')){assert.deepEqual(args,[f.context.project.id,f.context.member.organizationId]);return rows([{...structuredClone(f.connection),ownerRevision:owner.revision,mode:owner.mode,anchorProjectId:f.connection.projectId}]);}
  if(sqlText.includes("action='company.own.template.recorded'"))return rows(audits.has(args[0])?[structuredClone(audits.get(args[0]))]:[]);
  if(sqlText.startsWith('UPDATE public."WhatsAppConnection"')){state.writes++;assert.deepEqual(args.slice(0,2),[f.connection.id,f.connection.projectId]);assert.match(sqlText,/"updatedAt"=clock_timestamp/);f.connection.metadata=JSON.parse(args[2]);return {rowCount:1,rows:[]};}
  if(sqlText.startsWith('INSERT INTO public."AuditLog"')){state.writes++;if(audits.has(args[0]))throw new Error('Duplicate receipt');audits.set(args[0],{id:args[0],metadata:JSON.parse(args[4])});return {rowCount:1,rows:[]};}
  if(sqlText.startsWith('UPDATE public."AuditLog"')){state.writes++;const row=audits.get(args[0]);assert.ok(row);row.metadata={...row.metadata,...JSON.parse(args[1])};return {rowCount:1,rows:[]};}
  return originalQuery(sqlText,args);
 };
 let tail=Promise.resolve();
 const workspace={async integrationProject(session,context,writable,run){
  const previous=tail;let release;tail=new Promise(resolve=>{release=resolve;});await previous;
  const saved={metadata:structuredClone(f.connection.metadata),audits:structuredClone(audits)};
  try{if(context.scope!==scope||context.projectId!==f.context.project.id)throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);const result=await run(f.client,f.context.member,scope,f.context.project);state.commits++;if(state.commitLost){state.commitLost=false;throw Object.assign(new Error('Synthetic lost COMMIT acknowledgement'),{committed:true});}return result;}
  catch(error){if(!error.committed){f.connection.metadata=saved.metadata;audits.clear();for(const [k,value] of saved.audits)audits.set(k,value);}throw error;}
  finally{release();}
 }};
 const fetchImpl=async(url,request={})=>{
  const parsed=new URL(url),path=parsed.pathname.slice('/v25.0/'.length),method=request.method||'GET';
  if(path.endsWith('/message_templates')){
   f.calls.push({path,method});assert.equal(path,f.policy.wabaId+'/message_templates');
   if(method==='POST'){const body=JSON.parse(request.body),definition=buildCustomerTemplate(f.connection,key);assert.deepEqual(body,{name:definition.name,language:definition.language,category:definition.category,components:definition.components});state.remote={id:'280000001',...body,status:'PENDING'};if(state.postLost)throw new Error('Synthetic lost provider acknowledgement');return Response.json({id:state.invalidPostId?'not-an-id':state.remote.id,status:'PENDING'});}
   assert.equal(parsed.searchParams.get('name'),buildCustomerTemplate(f.connection,key).name);if(state.afterLookup)await state.afterLookup();if(state.lookupFail){const override=await state.lookupFail();if(override!==undefined)return override;}return Response.json({data:state.remoteList?structuredClone(state.remoteList):state.remote?[structuredClone(state.remote)]:[]});
  }
  if(method==='GET'&&state.failGraph?.path===path){f.calls.push({path,method});return state.failGraph.run();}
  return f.fetchImpl(url,request);
 };
 const provider=createMetaCustomerProvider({environment:f.environment,fetchImpl,now:()=>f.time});
 const service=createOwnCompanyTemplates({workspace,provider,environment:f.environment,now:()=>f.time,...options});
 const body=(action,operationId=randomUUID(),recoveryOf=null)=>({scope,projectId:f.context.project.id,action,operationId,payload:{connectionId:f.connection.id,ownerRevision:owner.revision,grantDigest:f.runtimeGrant.grantDigest,...(action==='SUBMIT_OWN_TEMPLATE'?{review:{blueprintKey:key,expectedName:buildCustomerTemplate(f.connection,key).name,contentSha256:buildCustomerTemplate(f.connection,key).contentSha256,confirmed:true}}:{blueprintKey:key}),...(action==='RECOVER_OWN_TEMPLATE'?{recoveryOf}:{})}});
 const send=input=>service.command(f.context.session,input),postCount=()=>f.calls.filter(c=>c.method==='POST').length,recordedReceipts=()=>[...audits.values()].filter(row=>!row.id.startsWith('company_own_template_observation_'));
 f.calls.length=0;return Object.assign(f,{audits,recordedReceipts,sql,owner,graphState:f.state,state,workspace,provider,service,body,send,postCount});
}

test('OWN management reads only local canonical state, while customer transport, OAuth, templates send and COMPANY capabilities stay closed',async()=>{
 const f=await fixture(),before=f.state.writes,snapshot=await f.service.read(f.context.session,{scope,projectId:f.connection.projectId});
 ownTemplatesSnapshot(snapshot,{scope,projectId:f.connection.projectId});assert.equal(snapshot.sendingAccepted,false);assert.equal(f.state.writes,before);assert.equal(f.calls.length,0);assert.equal(metaCustomerTransportReady(f.provider.readiness()),false);
 const store=createCompanyChannelStore({workspace:f.workspace,ownTemplates:f.service,environment:f.environment});assert.deepEqual(await store.read(f.context.session,{scope,projectId:f.connection.projectId,discovery:'OWN_TEMPLATES'}),snapshot);
 const scoped=await f.provider.forConnection({capability:await f.capability(),connection:f.connection,token:f.token,beforeExternal:()=>f.beforeExternal(f.connection)});f.calls.length=0;
 for(const run of [()=>scoped.findTemplate({token:f.token,wabaId:f.policy.wabaId,name:buildCustomerTemplate(f.connection,blueprintKey).name}),()=>scoped.createTemplate({token:f.token,wabaId:f.policy.wabaId,definition:buildCustomerTemplate(f.connection,blueprintKey)}),()=>scoped.sendTemplate({token:f.token,phoneNumberId:f.policy.phoneNumberId,to:'5491100001111',message:{},correlationId:'customer_outbound_'+'c'.repeat(64)}),()=>scoped.exchange('synthetic-oauth')])await assert.rejects(run);
 assert.equal(f.calls.length,0);
});

test('prepare, exact human review and SUBMITTED readback use one create, fixed definition and immutable original receipt',async()=>{
 const f=await fixture(),prepare=f.body('PREPARE_OWN_TEMPLATE');const p=await f.send(prepare);assert.equal(p.state,'RECORDED');assert.equal(p.submissionState,'DRAFT');assert.equal(f.postCount(),0);
 const submit=f.body('SUBMIT_OWN_TEMPLATE'),result=await f.send(submit);assert.equal(result.providerConfirmed,true);assert.equal(result.providerStatus,'PENDING');assert.equal(result.sendingAccepted,false);assert.equal(f.postCount(),1);
 const saved=structuredClone(f.audits.get(result.receiptId)),replay=await f.send(submit);assert.deepEqual(replay,result);assert.deepEqual(f.audits.get(result.receiptId),saved);assert.equal(f.postCount(),1);
 const writes=f.state.writes,reads=f.calls.length;assert.deepEqual(await f.service.readReceipt(f.context.session,{scope,projectId:submit.projectId,operationId:submit.operationId}),result);assert.equal(f.state.writes,writes);assert.equal(f.calls.length,reads);
 assert.equal((await f.send(f.body('SUBMIT_OWN_TEMPLATE'))).code,'META_OWN_TEMPLATE_RECOVERY_REQUIRED');assert.equal(f.postCount(),1);
});

test('lost provider ACK is recorded honestly and subsequent recovery is GET-only; approved state never permits send',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.state.postLost=true;
 const submit=f.body('SUBMIT_OWN_TEMPLATE'),unknown=await f.send(submit);assert.equal(unknown.state,'RECORDED');assert.equal(unknown.submissionState,'SUBMISSION_UNKNOWN');assert.equal(unknown.providerConfirmed,false);assert.equal(unknown.providerStatus,null);assert.equal(f.postCount(),1);
 f.phone.code_verification_status='EXPIRED';f.state.remote.status='APPROVED';const callsBeforeRecovery=f.calls.length;
 const recovered=await f.send(f.body('RECOVER_OWN_TEMPLATE'));assert.equal(recovered.providerStatus,'APPROVED');assert.equal(recovered.sendingAccepted,false);assert.equal(f.postCount(),1);
 assert.equal(recovered.providerConfirmed,true);assert.equal(f.audits.get(recovered.receiptId).metadata.lastObservation.providerMutationAuthorized,false);
 const readCalls=f.calls.slice(callsBeforeRecovery);
 assert.ok(readCalls.every(call=>call.method==='GET'));
 assert.deepEqual(readCalls.slice(-3).map(call=>call.path),['phone_numbers','subscribed_apps','message_templates'].map(edge=>f.policy.wabaId+'/'+edge));
 assert.equal(readCalls.filter(call=>call.path.endsWith('/message_templates')).length,1);
 const snapshot=await f.service.read(f.context.session,{scope,projectId:f.connection.projectId});assert.equal(snapshot.workbench.drafts[0].canSend,false);
 const original=f.audits.get(unknown.receiptId);assert.equal(original.metadata.requestDigest,digest(normalizeOwnTemplateCommand(submit)));assert.equal(original.metadata.action,'SUBMIT_OWN_TEMPLATE');
});

test('a connected Cloud number whose ownership code lapsed submits one new template, and nothing else relaxes',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.phone.code_verification_status='EXPIRED';
 for(const [apply,restore] of [[()=>{f.graphState.registered=false;},()=>{f.graphState.registered=true;}],[()=>{f.phone.is_on_biz_app=true;},()=>{f.phone.is_on_biz_app=false;}],[()=>{f.phone.platform_type='ON_PREMISE';},()=>{f.phone.platform_type='CLOUD_API';}]]){
  apply();const denied=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));assert.equal(denied.state,'REJECTED');assert.equal(denied.submissionState,null);assert.equal(f.postCount(),0);restore();
 }
 const result=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
 assert.equal(result.state,'RECORDED');assert.equal(result.submissionState,'SUBMITTED');assert.equal(result.providerConfirmed,true);assert.equal(result.providerStatus,'PENDING');assert.equal(result.code,null);
 assert.equal(f.postCount(),1);
});

test('an unverified ownership code cannot authorize submission of a new template',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.phone.code_verification_status='NOT_VERIFIED';
 const result=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
 assert.equal(result.state,'REJECTED');assert.equal(result.submissionState,null);
 assert.equal(result.code,'META_OWN_COMPANY_PHONE_REJECTED');assert.equal(result.providerConfirmed,false);
 assert.equal(f.postCount(),0);assert.equal(f.calls.some(call=>call.path.endsWith('/message_templates')),false);
});

test('pre-create unverified phone denial preserves DRAFT for participant_onboarding_v1 and submits cleanly once official verification returns',async()=>{
 const key='participant_onboarding_v1',f=await fixture({blueprintKey:key});
 await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.phone.code_verification_status='NOT_VERIFIED';
 const first=f.body('SUBMIT_OWN_TEMPLATE'),denied=await f.send(first);
 assert.equal(denied.state,'REJECTED');assert.equal(denied.saved,false);assert.equal(denied.definitive,true);
 assert.equal(denied.submissionState,null);assert.equal(denied.providerConfirmed,false);assert.equal(denied.code,'META_OWN_COMPANY_PHONE_REJECTED');
 ownTemplatesOutcome(denied,{...first,connectionId:f.connection.id});
 assert.equal(f.postCount(),0);assert.equal(f.calls.some(call=>call.path.endsWith('/message_templates')),false);
 const snap=await f.service.read(f.context.session,{scope,projectId:f.connection.projectId});
 ownTemplatesSnapshot(snap,{scope,projectId:f.connection.projectId});
 assert.equal(snap.workbench.drafts[0].state,'DRAFT');assert.equal(snap.workbench.drafts[0].canSubmit,true);assert.equal(snap.workbench.drafts[0].canRecover,false);
 assert.equal(snap.workbench.drafts[0].lastCode,'META_OWN_COMPANY_PHONE_REJECTED');
 assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
 const writesBeforeReplay=f.state.writes,callsBeforeReplay=f.calls.length;
 assert.deepEqual(await f.send(first),denied);assert.equal(f.state.writes,writesBeforeReplay);assert.equal(f.calls.length,callsBeforeReplay);
 const recoverDraft=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
 assert.equal(recoverDraft.state,'REJECTED');assert.equal(recoverDraft.code,'META_CUSTOMER_TEMPLATE_RECOVERY_UNAVAILABLE');
 f.phone.code_verification_status='VERIFIED';
 const second=f.body('SUBMIT_OWN_TEMPLATE'),submitted=await f.send(second);
 assert.equal(submitted.state,'RECORDED');assert.equal(submitted.submissionState,'SUBMITTED');assert.equal(submitted.providerConfirmed,true);assert.equal(submitted.providerStatus,'PENDING');assert.equal(submitted.code,null);
 assert.equal(f.postCount(),1);
 const after=await f.service.read(f.context.session,{scope,projectId:f.connection.projectId});
 assert.equal(after.workbench.drafts[0].state,'SUBMITTED');assert.equal(after.workbench.drafts[0].lastCode,null);
 assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
});

test('active participant_invitation at revision 6 SUBMISSION_UNKNOWN reconciles GET-only under an expired code without duplicating',async()=>{
 const key='participant_invitation',f=await fixture({blueprintKey:key});
 const definition=buildCustomerTemplate(f.connection,key);
 f.connection.metadata.ownCompanyTemplateDrafts={[key]:{definition,state:'SUBMISSION_UNKNOWN',createdAt:new Date(f.time-3600000).toISOString(),preparedBy:f.context.member.actorId,grantDigest:f.runtimeGrant.grantDigest,submissionOperationId:randomUUID(),observationOperationId:randomUUID(),observationRevision:6,lastConfirmedObservation:null,providerId:null,providerStatus:null,providerCategory:null,lastCode:'META_OWN_COMPANY_PHONE_REJECTED'}};
 f.state.remote={id:'280000001',name:definition.name,language:'es_AR',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:definition.bodyText}]};
 f.phone.code_verification_status='EXPIRED';f.calls.length=0;
 const recovered=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
 assert.equal(recovered.state,'RECORDED');assert.equal(recovered.submissionState,'SUBMITTED');assert.equal(recovered.providerConfirmed,true);assert.equal(recovered.providerStatus,'APPROVED');assert.equal(recovered.sendingAccepted,false);assert.equal(recovered.code,null);
 assert.equal(f.postCount(),0);assert.ok(f.calls.every(call=>call.method==='GET'));
 assert.equal(f.calls.filter(call=>call.path.endsWith('/message_templates')).length,1);
 const saved=f.connection.metadata.ownCompanyTemplateDrafts[key];
 assert.equal(saved.state,'SUBMITTED');assert.equal(saved.observationRevision,7);assert.equal(saved.providerStatus,'APPROVED');assert.equal(saved.providerCategory,'UTILITY');assert.equal(saved.lastCode,null);
 assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
});

test('pre-POST GET failures across administration and initial findTemplate preserve DRAFT and re-verify every authorization on retry',async()=>{
 for(const [label,breakRead,expectedCode,restore] of [
  ['GET /phone_numbers HTTP 503',f=>{f.state.failGraph={path:f.policy.wabaId+'/phone_numbers',run:()=>Response.json({error:{message:'Synthetic 503'}},{status:503})};},'META_CUSTOMER_PROVIDER_UNCONFIRMED',f=>{f.state.failGraph=null;}],
  ['GET /owned_whatsapp_business_accounts network error',f=>{f.state.failGraph={path:f.policy.businessId+'/owned_whatsapp_business_accounts',run:()=>{throw Object.assign(new Error('Synthetic ECONNRESET'),{code:'ECONNRESET'});}};},'META_OWN_COMPANY_OWNER_UNCONFIRMED',f=>{f.state.failGraph=null;}],
  ['GET /owned_apps permission failure',f=>{f.graphState.failRead=f.policy.businessId+'/owned_apps';},'META_OWN_COMPANY_OWNER_UNCONFIRMED',f=>{f.graphState.failRead=null;}],
  ['GET /subscribed_apps timeout',f=>{f.state.failGraph={path:f.policy.wabaId+'/subscribed_apps',run:()=>{throw new Error('Synthetic subscribed_apps timeout');}};},'META_CUSTOMER_PROVIDER_UNCONFIRMED',f=>{f.state.failGraph=null;}],
  ['GET /subscribed_apps missing subscription',f=>{f.graphState.subscribed=false;},'META_OWN_COMPANY_OWNER_UNVERIFIED',f=>{f.graphState.subscribed=true;}],
  ['initial findTemplate HTTP 503',f=>{f.state.lookupFail=()=>Response.json({error:{message:'Synthetic catalog 503'}},{status:503});},'META_CUSTOMER_PROVIDER_UNCONFIRMED',f=>{f.state.lookupFail=null;}],
  ['initial findTemplate network timeout',f=>{f.state.lookupFail=()=>{throw new Error('Synthetic transient lookup timeout');};},'META_CUSTOMER_PROVIDER_UNCONFIRMED',f=>{f.state.lookupFail=null;}],
 ]){
  const key='participant_onboarding_v1',f=await fixture({blueprintKey:key});
  await f.send(f.body('PREPARE_OWN_TEMPLATE'));breakRead(f);f.calls.length=0;
  const first=f.body('SUBMIT_OWN_TEMPLATE'),denied=await f.send(first);
  assert.equal(denied.state,'REJECTED',label);assert.equal(denied.submissionState,null,label);assert.equal(denied.providerConfirmed,false,label);assert.equal(denied.code,expectedCode,label);
  assert.equal(f.postCount(),0,label);
  assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[key].state,'DRAFT',label);
  assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[key].lastCode,expectedCode,label);
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false,label);
  const replayWrites=f.state.writes,replayCalls=f.calls.length;
  assert.deepEqual(await f.send(first),denied,label);assert.equal(f.state.writes,replayWrites,label);assert.equal(f.calls.length,replayCalls,label);
  restore(f);
  // Retry must re-check display phone, issuer authority and ownerRevision before creating anything.
  f.phone.display_phone_number='+5491100000001';
  const wrongPhone=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(wrongPhone.state,'REJECTED',label);assert.equal(wrongPhone.code,'META_OWN_COMPANY_PHONE_REJECTED',label);assert.equal(f.postCount(),0,label);
  assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[key].state,'DRAFT',label);
  f.phone.display_phone_number=f.policy.expectedPhoneE164;
  f.controls.issuerActive=false;f.calls.length=0;
  const revokedRetry=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(revokedRetry.state,'REJECTED',label);assert.equal(revokedRetry.code,'META_OWN_COMPANY_UNAVAILABLE',label);assert.equal(f.calls.length,0,label);assert.equal(f.postCount(),0,label);
  f.controls.issuerActive=true;
  const stale=f.body('SUBMIT_OWN_TEMPLATE');stale.payload.ownerRevision=f.owner.revision-1;f.calls.length=0;
  const staleRetry=await f.send(stale);
  assert.equal(staleRetry.state,'REJECTED',label);assert.equal(staleRetry.code,'META_OWN_TEMPLATE_CONTEXT_CHANGED',label);assert.equal(f.calls.length,0,label);assert.equal(f.postCount(),0,label);
  const submitted=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(submitted.state,'RECORDED',label);assert.equal(submitted.submissionState,'SUBMITTED',label);assert.equal(submitted.providerConfirmed,true,label);assert.equal(submitted.code,null,label);assert.equal(f.postCount(),1,label);
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false,label);
 }
});

test('remote ownership and duplicate identity conflicts stay SUBMISSION_UNKNOWN with transferPending until resolved GET-only',async()=>{
 // Case A: Ownership conflict observed on initial GET requires explicit resolution even with zero local POST.
 {
  const f=await fixture(),def=buildCustomerTemplate(f.connection,blueprintKey);
  await f.send(f.body('PREPARE_OWN_TEMPLATE'));
  f.state.remote={id:'280000777',name:def.name,language:'es_AR',category:'UTILITY',status:'APPROVED',components:[{type:'BODY',text:'Texto extranjero conflictivo'}]};
  f.calls.length=0;
  const conflict=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(conflict.state,'RECORDED');assert.equal(conflict.submissionState,'SUBMISSION_UNKNOWN');assert.equal(conflict.providerConfirmed,false);assert.equal(conflict.code,'META_CUSTOMER_TEMPLATE_OWNERSHIP_CONFLICT');
  assert.equal(f.postCount(),0);assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[blueprintKey].state,'SUBMISSION_UNKNOWN');
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true);
  assert.equal((await f.send(f.body('SUBMIT_OWN_TEMPLATE'))).code,'META_OWN_TEMPLATE_RECOVERY_REQUIRED');assert.equal(f.postCount(),0);
  const stillConflicted=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(stillConflicted.state,'RECORDED');assert.equal(stillConflicted.submissionState,'SUBMISSION_UNKNOWN');assert.equal(stillConflicted.code,'META_CUSTOMER_TEMPLATE_OWNERSHIP_CONFLICT');
  assert.equal(f.postCount(),0);assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true);
 }
 // Case B: Two exact-name templates in Meta Graph (META_CUSTOMER_TEMPLATE_IDENTITY_CONFLICT) stay SUBMISSION_UNKNOWN until deduplicated and reconciled GET-only.
 {
  const f=await fixture(),def=buildCustomerTemplate(f.connection,blueprintKey);
  await f.send(f.body('PREPARE_OWN_TEMPLATE'));
  const valid={id:'280000101',name:def.name,language:def.language,category:def.category,status:'APPROVED',components:def.components};
  const duplicate={id:'280000102',name:def.name,language:def.language,category:def.category,status:'PENDING',components:def.components};
  f.state.remoteList=[valid,duplicate];
  f.calls.length=0;
  const conflict=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(conflict.state,'RECORDED');assert.equal(conflict.submissionState,'SUBMISSION_UNKNOWN');assert.equal(conflict.providerConfirmed,false);assert.equal(conflict.code,'META_CUSTOMER_TEMPLATE_IDENTITY_CONFLICT');
  assert.equal(f.postCount(),0);assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[blueprintKey].state,'SUBMISSION_UNKNOWN');
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true);
  const blockedSubmit=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(blockedSubmit.state,'REJECTED');assert.equal(blockedSubmit.code,'META_OWN_TEMPLATE_RECOVERY_REQUIRED');assert.equal(f.postCount(),0);
  const callsBeforeRecover=f.calls.length;
  const unresolvedRecover=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(unresolvedRecover.state,'RECORDED');assert.equal(unresolvedRecover.submissionState,'SUBMISSION_UNKNOWN');assert.equal(unresolvedRecover.code,'META_CUSTOMER_TEMPLATE_IDENTITY_CONFLICT');
  assert.equal(f.postCount(),0);assert.ok(f.calls.slice(callsBeforeRecover).every(call=>call.method==='GET'));
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true);
  f.state.remoteList=[valid];
  const callsBeforeResolved=f.calls.length;
  const resolved=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(resolved.state,'RECORDED');assert.equal(resolved.submissionState,'SUBMITTED');assert.equal(resolved.providerConfirmed,true);assert.equal(resolved.providerStatus,'APPROVED');assert.equal(resolved.code,null);
  assert.equal(f.postCount(),0);assert.ok(f.calls.slice(callsBeforeResolved).every(call=>call.method==='GET'));
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
 }
});

test('any failure at or after createTemplate POST stays SUBMISSION_UNKNOWN and reconciles GET-only without duplicating POST',async()=>{
 for(const mode of ['post-ack-lost','post-invalid-id','post-readback-503','post-readback-lost']){
  const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));
  if(mode==='post-ack-lost')f.state.postLost=true;
  else if(mode==='post-invalid-id')f.state.invalidPostId=true;
  else if(mode==='post-readback-503'){let lookups=0;f.state.lookupFail=()=>++lookups===2?Response.json({error:{message:'Synthetic readback 503'}},{status:503}):undefined;}
  else{let lookups=0;f.state.lookupFail=()=>{if(++lookups===2)throw new Error('Synthetic lost post-create readback');};}
  const uncertain=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  assert.equal(uncertain.state,'RECORDED',mode);assert.equal(uncertain.submissionState,'SUBMISSION_UNKNOWN',mode);assert.equal(uncertain.providerConfirmed,false,mode);
  assert.equal(f.postCount(),1,mode);assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[blueprintKey].state,'SUBMISSION_UNKNOWN',mode);
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true,mode);
  assert.equal((await f.send(f.body('SUBMIT_OWN_TEMPLATE'))).code,'META_OWN_TEMPLATE_RECOVERY_REQUIRED',mode);assert.equal(f.postCount(),1,mode);
  f.state.postLost=false;f.state.invalidPostId=false;f.state.lookupFail=null;f.state.remote.status='APPROVED';
  const callsBeforeRecover=f.calls.length;
  const reconciled=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(reconciled.state,'RECORDED',mode);assert.equal(reconciled.submissionState,'SUBMITTED',mode);assert.equal(reconciled.providerConfirmed,true,mode);assert.equal(reconciled.providerStatus,'APPROVED',mode);assert.equal(f.postCount(),1,mode);
  assert.ok(f.calls.slice(callsBeforeRecover).every(call=>call.method==='GET'),mode);
  assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false,mode);
 }
 // Failed recovery never reverts an already-submitted template back to DRAFT.
 {
  const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  f.phone.code_verification_status='NOT_VERIFIED';
  const failedRecovery=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(failedRecovery.state,'RECORDED');assert.equal(failedRecovery.submissionState,'SUBMISSION_UNKNOWN');assert.equal(failedRecovery.code,'META_OWN_COMPANY_PHONE_REJECTED');
  assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[blueprintKey].state,'SUBMISSION_UNKNOWN');
 }
});

test('chained pre-create unverified denial, verified lost POST ACK and EXPIRED GET-only recovery finish at observationRevision 3 with one POST',async()=>{
 const key='participant_onboarding_v1',f=await fixture({blueprintKey:key});
 await f.send(f.body('PREPARE_OWN_TEMPLATE'));
 f.phone.code_verification_status='NOT_VERIFIED';
 const first=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
 assert.equal(first.state,'REJECTED');assert.equal(first.submissionState,null);assert.equal(first.code,'META_OWN_COMPANY_PHONE_REJECTED');
 assert.equal(f.postCount(),0);assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[key].state,'DRAFT');
 assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
 f.phone.code_verification_status='VERIFIED';f.state.postLost=true;
 const second=await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
 assert.equal(second.state,'RECORDED');assert.equal(second.submissionState,'SUBMISSION_UNKNOWN');assert.equal(second.providerConfirmed,false);
 assert.equal(f.postCount(),1);assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),true);
 f.state.postLost=false;f.phone.code_verification_status='EXPIRED';f.state.remote.status='APPROVED';
 const callsBeforeRecover=f.calls.length;
 const third=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
 assert.equal(third.state,'RECORDED');assert.equal(third.submissionState,'SUBMITTED');assert.equal(third.providerConfirmed,true);assert.equal(third.providerStatus,'APPROVED');
 assert.equal(f.postCount(),1);assert.ok(f.calls.slice(callsBeforeRecover).every(call=>call.method==='GET'));
 assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[key].observationRevision,3);
 assert.equal(ownCompanyTemplateTransferPending(f.connection,f.recordedReceipts()),false);
});

test('onboarding delivery sends reconciled participant_invitation under an expired code while keeping draft participant_onboarding_v1 and NOT_VERIFIED blocked',async()=>{
 const ob=await ownParticipantOnboardingFixture(),rt=ob.connection.metadata.ownCompanyRuntime;
 let phoneCodeStatus='EXPIRED';
 const fetchImpl=async(url,options={})=>{
  const parsed=new URL(url),method=options.method||'GET',route=parsed.pathname.replace(/^\/v25\.0\//,'');
  if(route===ob.connection.whatsappBusinessId+'/message_templates'&&method==='GET'){
   const name=parsed.searchParams.get('name'),remote=ob.remote.get(name);
   return Response.json({data:remote?[structuredClone(remote)]:[]});
  }
  if(route===ob.connection.phoneNumberId+'/messages'&&method==='POST'){
   ob.sent.push(JSON.parse(options.body));
   return Response.json({messages:[{id:'wamid.syntheticownonboardingexpired_'+ob.sent.length}]});
  }
  if(route===ob.connection.whatsappBusinessId+'/phone_numbers'&&method==='GET'){
   return Response.json({data:[{id:ob.connection.phoneNumberId,display_phone_number:ob.connection.displayPhoneNumber,verified_name:'Constructora Sintética',code_verification_status:phoneCodeStatus,status:'CONNECTED',is_on_biz_app:false,platform_type:'CLOUD_API'}]});
  }
  if(route==='debug_token'){
   return Response.json({data:{is_valid:true,app_id:ob.environment.NEXT_PUBLIC_META_APP_ID,type:'SYSTEM_USER',user_id:rt.systemUserId,expires_at:Math.floor(Date.parse(rt.tokenExpiresAt)/1000),data_access_expires_at:rt.dataAccessExpiresAt?Math.floor(Date.parse(rt.dataAccessExpiresAt)/1000):0,scopes:['business_management','whatsapp_business_management','whatsapp_business_messaging'],granular_scopes:[{scope:'business_management',target_ids:[ob.connection.whatsappBusinessId]},{scope:'whatsapp_business_management',target_ids:[ob.connection.whatsappBusinessId]},{scope:'whatsapp_business_messaging',target_ids:[ob.connection.whatsappBusinessId]}]}});
  }
  if(route.endsWith('/system_users'))return Response.json({data:[{id:rt.systemUserId}]});
  if(route.endsWith('/owned_apps'))return Response.json({data:[{id:ob.environment.NEXT_PUBLIC_META_APP_ID}]});
  if(route.endsWith('/owned_whatsapp_business_accounts'))return Response.json({data:[{id:ob.connection.whatsappBusinessId}]});
  if(route.endsWith('/subscribed_apps'))return Response.json({data:[{whatsapp_business_api_data:{id:ob.environment.NEXT_PUBLIC_META_APP_ID}}]});
  throw new Error('Unexpected Graph path: '+route);
 };
 const provider=createMetaCustomerProvider({environment:ob.environment,fetchImpl,now:()=>ob.controls.clock.getTime()});
 const service=createParticipantOnboardingDelivery({connect:ob.connect,provider,environment:ob.environment,prepareChallenge:ob.prepareChallenge});
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.state='SUBMISSION_UNKNOWN';
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.providerStatus=null;
 const blockedBeforeRecovery=await service.process(ob.reference);
 assert.equal(blockedBeforeRecovery.state,'BLOCKED');assert.equal(blockedBeforeRecovery.code,'PARTICIPANT_ONBOARDING_TEMPLATE_APPROVAL_REQUIRED');assert.equal(ob.sent.length,0);
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.state='SUBMITTED';
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_invitation.providerStatus='APPROVED';
 ob.worker.metadata.participant.onboardingDelivery.nextCheckAt=null;
 ob.worker.metadata.participant.onboardingDelivery.phases.ACCOUNT_INVITATION.nextCheckAt=null;
 phoneCodeStatus='NOT_VERIFIED';
 const blockedNotVerified=await service.process(ob.reference);
 assert.equal(blockedNotVerified.state,'BLOCKED');assert.equal(ob.sent.length,0);
 phoneCodeStatus='EXPIRED';
 ob.worker.metadata.participant.onboardingDelivery.nextCheckAt=null;
 ob.worker.metadata.participant.onboardingDelivery.phases.ACCOUNT_INVITATION.nextCheckAt=null;
 const sentInvitation=await service.process(ob.reference);
 assert.equal(sentInvitation.state,'SENT');assert.equal(sentInvitation.phase,'ACCOUNT_INVITATION');assert.equal(ob.sent.length,1);
 assert.equal(ob.accept(),true);
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_onboarding_v1.state='DRAFT';
 ob.connection.metadata.ownCompanyTemplateDrafts.participant_onboarding_v1.providerStatus=null;
 const blockedDraftIdentity=await service.process(ob.reference);
 assert.equal(blockedDraftIdentity.state,'BLOCKED');assert.equal(blockedDraftIdentity.phase,'IDENTITY_START');
 assert.equal(blockedDraftIdentity.code,'PARTICIPANT_ONBOARDING_TEMPLATE_APPROVAL_REQUIRED');
 assert.equal(ob.sent.length,1);assert.equal(ob.prepares,0);
});

test('recovery exposes only a frozen lookup bound to the canonical admin, credential, WABA and blueprint name',async()=>{
 const f=await fixture();f.phone.code_verification_status='EXPIRED';
 const options={capability:await f.capability(),connection:f.connection,token:f.token,beforeExternal:()=>f.beforeExternal(f.connection),context:f.context,blueprintKey};
 const wrongActor={...f.context,member:{...f.context.member,role:'DIRECTOR'}};
 await assert.rejects(f.provider.forOwnTemplateRecovery({...options,context:wrongActor}),{code:'META_OWN_COMPANY_UNAVAILABLE'});
 assert.equal(f.calls.length,0);
 const reader=await f.provider.forOwnTemplateRecovery(options);
 assert.ok(Object.isFrozen(reader));assert.deepEqual(Object.keys(reader),['findTemplate']);
 const input={token:f.token,wabaId:f.policy.wabaId,name:buildCustomerTemplate(f.connection,blueprintKey).name};
 f.calls.length=0;
 for(const change of [{token:'foreign-token'},{wabaId:'990000001'},{name:buildCustomerTemplate(f.connection,'participant_invitation').name}]){
  await assert.rejects(reader.findTemplate({...input,...change}),{code:'META_OWN_COMPANY_ASSET_REJECTED'});
 }
 assert.equal(f.calls.length,0);
 f.controls.issuerActive=false;
 await assert.rejects(reader.findTemplate(input));
 assert.equal(f.calls.length,0);
});

for(const [condition,change] of [
 ['missing subscription',f=>{f.graphState.subscribed=false;}],
 ['pending registration',f=>{f.graphState.registered=false;}],
 ['different phone',f=>{f.phone.display_phone_number='+5491100000001';}],
 ['non-Cloud platform',f=>{f.phone.platform_type='NOT_APPLICABLE';}],
 ['unverified code',f=>{f.phone.code_verification_status='NOT_VERIFIED';}],
])test('GET-only recovery denies '+condition+' before accessing the catalog',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
 f.calls.length=0;f.phone.code_verification_status='EXPIRED';change(f);
 const result=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
 assert.equal(result.submissionState,'SUBMISSION_UNKNOWN');assert.equal(result.providerConfirmed,false);
 assert.equal(result.providerStatus,null);assert.equal(f.postCount(),0);
 assert.equal(f.calls.some(call=>call.path.endsWith('/message_templates')),false);
});

test('an absent or foreign remote definition leaves the recovery unconfirmed and never creates a replacement',async()=>{
 for(const invalidate of [f=>{f.state.remote=null;},f=>{f.state.remote.components[0].text='Different synthetic text';}]){
  const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));await f.send(f.body('SUBMIT_OWN_TEMPLATE'));
  f.phone.code_verification_status='EXPIRED';invalidate(f);f.calls.length=0;
  const result=await f.send(f.body('RECOVER_OWN_TEMPLATE'));
  assert.equal(result.submissionState,'SUBMISSION_UNKNOWN');assert.equal(result.providerConfirmed,false);assert.equal(result.sendingAccepted,false);
  assert.equal(f.postCount(),0);assert.equal(f.calls.filter(call=>call.path.endsWith('/message_templates')).length,1);
 }
});

test('crash after committed reservation recovers exact original UUID through GET-only observation with provenance preserved',async()=>{
 let crash=true;const f=await fixture({afterReservation:async()=>{if(crash){crash=false;throw new Error('Synthetic process exit');}}});await f.send(f.body('PREPARE_OWN_TEMPLATE'));
 const submit=f.body('SUBMIT_OWN_TEMPLATE');await assert.rejects(f.send(submit));assert.equal(f.postCount(),0);
 const pending=await f.service.readReceipt(f.context.session,{scope,projectId:submit.projectId,operationId:submit.operationId});assert.equal(pending.state,'PROVIDER_STARTED');const original=structuredClone(f.audits.get(pending.receiptId));
 f.state.remote={...buildCustomerTemplate(f.connection,blueprintKey),id:'280000001',status:'APPROVED'};
 const recovery=f.body('RECOVER_OWN_TEMPLATE',submit.operationId,'SUBMIT_OWN_TEMPLATE'),result=await f.send(recovery);assert.equal(result.operationId,submit.operationId);assert.equal(result.action,submit.action);assert.equal(result.state,'RECORDED');assert.equal(result.providerStatus,'APPROVED');assert.equal(f.postCount(),0);
 const prior=f.audits.get(pending.receiptId).metadata;for(const key of ['action','requestDigest','grantDigest','ownerRevision','reservedAt'])assert.deepEqual(prior[key],original.metadata[key]);assert.equal([...f.audits.values()].filter(row=>row.id.startsWith('company_own_template_observation_')).length,1);
 await assert.rejects(f.send(recovery),error=>error.code==='META_OWN_TEMPLATE_OPERATION_CONFLICT');assert.equal(f.postCount(),0);
});

test('concurrent same and new UUID submissions cannot resend an already reserved create',async()=>{
 let release,entered;const gate=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{entered=resolve;});
 const f=await fixture({afterReservation:async()=>{entered();await gate;}});await f.send(f.body('PREPARE_OWN_TEMPLATE'));const submit=f.body('SUBMIT_OWN_TEMPLATE'),first=f.send(submit);await ready;
 const replay=await f.send(submit);assert.equal(replay.state,'PROVIDER_STARTED');assert.equal((await f.send(f.body('SUBMIT_OWN_TEMPLATE'))).code,'META_OWN_TEMPLATE_RECOVERY_REQUIRED');release();await first;assert.equal(f.postCount(),1);
});

test('lost final COMMIT ACK keeps durable result readable and prevents another provider create',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.state.afterLookup=()=>{if(f.state.remote)f.state.commitLost=true;};const submit=f.body('SUBMIT_OWN_TEMPLATE');await assert.rejects(f.send(submit));assert.equal(f.postCount(),1);const result=await f.service.readReceipt(f.context.session,{scope,projectId:submit.projectId,operationId:submit.operationId});assert.equal(result.state,'RECORDED');await f.send(submit);assert.equal(f.postCount(),1);
});

for(const [name,change] of [
 ['other actor',f=>f.context.member.actorId='other-admin'],['DIRECTOR',f=>f.context.member.role='DIRECTOR'],['Clerk role',f=>f.context.session.organizationRole='org:member'],['Clerk organization',f=>f.context.session.organizationId='org_Other'],['suspended company',f=>f.owner.mode='SUSPENDED'],['inactive issuer',f=>f.controls.issuerActive=false],['wrong declaration',f=>f.controls.organizationMetadata.companyPhoneDeclaration.revision++],['revoked runtime',f=>f.connection.metadata.ownCompanyRuntime.state='REVOKED'],['changed ciphertext',f=>f.connection.encryptedAccessToken+='x'],['missing activation receipt',f=>f.controls.receiptPresent=false],['V1 without V2',f=>delete f.connection.metadata.ownCompanyRuntime],
])test('management records a definite denial for '+name+' without channel or provider mutation',async()=>{const f=await fixture();change(f);const before=structuredClone(f.connection.metadata),body=f.body('PREPARE_OWN_TEMPLATE'),denied=await f.send(body);assert.equal(denied.state,'REJECTED');assert.equal(denied.saved,false);assert.equal(denied.definitive,true);assert.equal(f.calls.length,0);assert.deepEqual(f.connection.metadata,before);assert.equal(f.state.writes,1);assert.deepEqual(await f.service.readReceipt(f.context.session,{scope,projectId:body.projectId,operationId:body.operationId}),denied);});

test('inherited names are outside the definition allowlist before reservation or provider access',async()=>{
 const f=await fixture();for(const blueprintKey of ['constructor','__proto__','toString']){const body=f.body('PREPARE_OWN_TEMPLATE');body.payload.blueprintKey=blueprintKey;await assert.rejects(f.send(body),error=>error.code==='META_CUSTOMER_TEMPLATE_INVALID');assert.throws(()=>buildCustomerTemplate(f.connection,blueprintKey));}
 assert.equal(f.state.writes,0);assert.equal(f.calls.length,0);
});

test('wrong binding, forged review, custom definition or old UUID body conflict are denied without POST',async()=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));
 for(const patch of [{connectionId:'other-channel'},{ownerRevision:2},{grantDigest:'c'.repeat(64)}]){const body=f.body('SUBMIT_OWN_TEMPLATE');Object.assign(body.payload,patch);assert.equal((await f.send(body)).state,'REJECTED');}
 for(const patch of [{confirmed:false},{expectedName:'custom_template'},{contentSha256:'c'.repeat(64)}]){const body=f.body('SUBMIT_OWN_TEMPLATE');Object.assign(body.payload.review,patch);assert.equal((await f.send(body)).state,'REJECTED');}
 const first=f.body('PREPARE_OWN_TEMPLATE'),saved=await f.send(first);const altered={...first,payload:{...first.payload,blueprintKey:'participant_invitation'}};await assert.rejects(f.send(altered),error=>error.code==='META_OWN_TEMPLATE_OPERATION_CONFLICT');assert.ok(saved.receiptId);assert.equal(f.postCount(),0);
 for(const patch of [{signupId:randomUUID()},{token:'synthetic-foreign-token'},{actorId:'invented'}])assert.throws(()=>normalizeOwnTemplateCommand({...first,...patch}));
});

test('provider management marker accepts only exact anchor definition and remains unable to send, subscribe, register, OAuth or list arbitrary templates',async()=>{
 const f=await fixture(),capability=await f.capability(),scoped=await f.provider.forOwnTemplateAdministration({capability,connection:f.connection,token:f.token,beforeExternal:()=>f.beforeExternal(f.connection),context:f.context,blueprintKey});f.calls.length=0;
 for(const run of [()=>scoped.templates({token:f.token,wabaId:f.policy.wabaId}),()=>scoped.findTemplate({token:f.token,wabaId:'990000001',name:buildCustomerTemplate(f.connection,blueprintKey).name}),()=>scoped.findTemplate({token:f.token,wabaId:f.policy.wabaId,name:buildCustomerTemplate(f.connection,'participant_invitation').name}),()=>scoped.createTemplate({token:f.token,wabaId:f.policy.wabaId,definition:{...buildCustomerTemplate(f.connection,blueprintKey),bodyText:'invented'}}),()=>scoped.sendTemplate({token:f.token,phoneNumberId:f.policy.phoneNumberId,to:'5491100001111',message:{},correlationId:'customer_outbound_'+'c'.repeat(64)}),()=>scoped.subscribe({token:f.token,wabaId:f.policy.wabaId}),()=>scoped.register({token:f.token,phoneNumberId:f.policy.phoneNumberId,pin:'123456'}),()=>scoped.exchange('synthetic-code')])await assert.rejects(run);
 assert.equal(f.calls.length,0);
});

test('issuer revocation or owner revision change during a lookup aborts before a provider POST',async()=>{
 for(const change of [f=>f.controls.issuerActive=false,f=>f.owner.revision++]){const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));f.state.afterLookup=()=>change(f);await assert.rejects(f.send(f.body('SUBMIT_OWN_TEMPLATE')));assert.equal(f.postCount(),0);assert.equal(f.connection.metadata.ownCompanyTemplateDrafts[blueprintKey].state,'SUBMISSION_STARTED');}
});

test('UI command and durable journal preserve original UUID/createdAt for explicit recovery and require exact receipt before clearing',async(t)=>{
 const f=await fixture();await f.send(f.body('PREPARE_OWN_TEMPLATE'));const snapshot=await f.service.read(f.context.session,{scope,projectId:f.connection.projectId}),expected={scope,projectId:f.connection.projectId};
 let viewNow=f.time;t.mock.method(Date,'now',()=>viewNow);
 assert.throws(()=>ownTemplateCommand(snapshot,{action:'SUBMIT_OWN_TEMPLATE',blueprintKey},expected));
 viewNow=Date.parse(snapshot.validUntil);assert.throws(()=>ownTemplateCommand(snapshot,{action:'SUBMIT_OWN_TEMPLATE',blueprintKey,confirmed:true},expected));viewNow=f.time;
 const command={...ownTemplateCommand(snapshot,{action:'SUBMIT_OWN_TEMPLATE',blueprintKey,confirmed:true},expected),operationId:randomUUID()},storage=new Map(),adapter={get length(){return storage.size;},key:index=>[...storage.keys()][index],getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},journal=createWorkspaceRecoveryJournal({getStorage:()=>adapter,now:()=>1234});
 const ticket=await journal.prepare('/api/identity/company-channel',{method:'POST',body:JSON.stringify(command)});await journal.settle(ticket,null,new Error('Lost POST ACK'));const original=structuredClone(ticket.entry);
 const recovery=f.body('RECOVER_OWN_TEMPLATE',command.operationId,'SUBMIT_OWN_TEMPLATE'),again=await journal.prepare('/api/identity/company-channel',{method:'POST',body:JSON.stringify(recovery)});assert.deepEqual(again.entry,original);assert.equal(again.entry.createdAt,1234);assert.ok(recoveryQuery(original).includes('operationId='+command.operationId));
 assert.equal(recoveryResult(original,{scope,projectId:command.projectId,saved:true,receiptId:'invented'}),null);
 const receipt={organization:{id:f.policy.organizationId,name:'Synthetic company'},actor:{id:f.policy.actorId,role:'ADMIN'},scope,projectId:command.projectId,operationId:command.operationId,action:command.action,connectionId:command.payload.connectionId,blueprintKey,ownerRevision:snapshot.ownerRevision,grantDigest:snapshot.grantDigest,state:'RECORDED',saved:true,definitive:true,receiptId:'company_own_template_'+'b'.repeat(64),submissionState:'SUBMISSION_UNKNOWN',providerConfirmed:false,sendingAccepted:false};ownTemplatesOutcome(receipt,original);await journal.settle(again,receipt);assert.equal((await journal.list(scope)).length,0);assert.equal(JSON.stringify(original).includes('grantDigest'),false);
});

test('existing company-channel HTTP route exposes narrow discovery and keeps origin, duplicate query and no-store guards',async()=>{
 const f=await fixture(),store=createCompanyChannelStore({workspace:f.workspace,ownTemplates:f.service,environment:f.environment}),h=createCompanyChannelHandlers({verify:async()=>f.context.session,store}),url='https://obrasaas.com/api/identity/company-channel?'+new URLSearchParams({scope,projectId:f.connection.projectId,discovery:'OWN_TEMPLATES'});
 const get=await h.GET(new Request(url));assert.equal(get.status,200);assert.match(get.headers.get('cache-control'),/no-store/);assert.equal(f.state.writes,0);assert.equal(f.calls.length,0);
 assert.equal((await h.GET(new Request(url+'&discovery=OWN_TEMPLATES'))).status,400);
 assert.equal((await h.POST(new Request(url.split('?')[0],{method:'POST',headers:{Origin:'https://other.example','Content-Type':'application/json'},body:JSON.stringify(f.body('PREPARE_OWN_TEMPLATE'))}))).status,403);assert.equal(f.state.writes,0);
});
