import {WorkspaceError,workspaceId,operationId,digest} from './workspace-policy.mjs';
import {buildCustomerTemplate,customerRemoteTemplateMatches,publicCustomerTemplateWorkbench} from './meta-customer-templates.mjs';
import {assertTemplateReviewDefinition,TemplateReviewError} from './whatsapp/template-review-policy.js';
import {decryptCustomerSecret} from './meta-customer-credentials.mjs';
import {requireCompanyChannelSchema} from './company-channel-schema.mjs';
import {ownCompanyConnectionPolicy,ownCompanyCapabilityKind,lockOwnCompanyIssuer,OWN_TEMPLATE_ACTIONS} from './meta-own-company-policy.mjs';

export {OWN_TEMPLATE_ACTIONS};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('|')===keys.slice().sort().join('|');
const fail=(code='META_OWN_TEMPLATE_CONTEXT_CHANGED',status=409)=>{throw new WorkspaceError(code,status);};
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
// The source connection is locked by the caller. A recorded API receipt is
// not reconciliation: only the current draft's exact, confirmed readback can
// supersede an older reservation/UNKNOWN of the same immutable submission.
export function ownCompanyTemplateTransferPending(connection,receipts){
 const drafts=connection.metadata?.ownCompanyTemplateDrafts||{};
 // PREPARE only records a local view of an existing draft. It never reserves
 // a provider effect, even if that view happened to say UNKNOWN at the time.
 const uncertain=m=>m.state==='PROVIDER_STARTED'||m.action!=='PREPARE_OWN_TEMPLATE'&&['SUBMISSION_STARTED','SUBMISSION_UNKNOWN'].includes(m.submissionState);
 const records=receipts.map(row=>row.metadata);
 for(const [key,draft] of Object.entries(drafts)){
  if(['SUBMISSION_STARTED','SUBMISSION_UNKNOWN'].includes(draft?.state))return true;
  if(draft?.state!=='SUBMITTED')continue;
  const observation=draft.lastConfirmedObservation;
  const current=records.find(m=>m.operationId===draft.observationOperationId&&m.connectionId===connection.id&&m.blueprintKey===key&&m.grantDigest===draft.grantDigest&&m.contentSha256===draft.definition?.contentSha256&&m.state==='RECORDED'&&m.submissionState==='SUBMITTED'&&m.providerConfirmed===true&&m.lastObservation?.providerConfirmed===true&&m.lastObservation.submissionState==='SUBMITTED'&&m.lastObservation.operationId===draft.observationOperationId&&m.lastObservation.observationRevision===draft.observationRevision&&m.lastObservation.providerStatus===observation?.status&&m.lastObservation.observedAt===observation?.recordedAt);
  if(!current||observation?.source!=='PROVIDER_READBACK'||String(observation.providerId)!==String(draft.providerId)||!Number.isSafeInteger(draft.observationRevision)||draft.observationRevision<1)return true;
 }
 for(const m of records.filter(uncertain)){
  const draft=drafts[m.blueprintKey],latest=draft?.lastConfirmedObservation;
  if(!draft||draft.state!=='SUBMITTED'||m.connectionId!==connection.id||m.contentSha256!==draft.definition?.contentSha256||latest?.source!=='PROVIDER_READBACK')return true;
  // A fresh grant can read back the same submission. A receipt for a
  // different grant must identify that exact submission and its original grant.
  if(m.grantDigest!==draft.grantDigest){
   const initial=m.action==='SUBMIT_OWN_TEMPLATE'&&m.operationId===draft.submissionOperationId&&m.grantDigest===draft.submissionGrantDigest;
   const sameSubmission=operationId(draft.submissionOperationId)&&hash(draft.submissionGrantDigest)&&m.submissionOperationId===draft.submissionOperationId&&m.submissionGrantDigest===draft.submissionGrantDigest;
   if(!initial&&!sameSubmission)return true;
  }
  // A crashed initial submission has no observation revision in old receipts.
  // A later recovery must name that submission; an orphan recovery reservation
  // stays on HOLD until that exact operation is recovered canonically.
  const initial=m.action==='SUBMIT_OWN_TEMPLATE'&&m.operationId===draft.submissionOperationId;
  const olderObservation=Number.isSafeInteger(m.lastObservation?.observationRevision)&&m.lastObservation.observationRevision<draft.observationRevision;
  if(!initial&&!olderObservation)return true;
 }
 return false;
}
export async function assertOwnCompanyTemplatesSettledForTransfer(client,connection,organizationId){
 const receipts=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND action='company.own.template.recorded' AND metadata->>'projectId'=$2 AND metadata->>'connectionId'=$3 ORDER BY id FOR SHARE`,[organizationId,connection.projectId,connection.id])).rows;
 if(ownCompanyTemplateTransferPending(connection,receipts))throw new WorkspaceError('COMPANY_TRANSFER_PENDING_OPERATIONS',409);
}
export function normalizeOwnTemplateCommand(body){
 if(!exact(body,['scope','projectId','action','operationId','payload'])||!workspaceId(body.projectId)||!hash(body.scope)||!operationId(body.operationId)||!OWN_TEMPLATE_ACTIONS.includes(body.action))fail('META_OWN_TEMPLATE_INPUT_INVALID',400);
 const p=body.payload,submit=body.action==='SUBMIT_OWN_TEMPLATE',recover=body.action==='RECOVER_OWN_TEMPLATE';
 if(!exact(p,['connectionId','ownerRevision','grantDigest',submit?'review':'blueprintKey',...(recover?['recoveryOf']:[])])||!workspaceId(p.connectionId)||!Number.isSafeInteger(p.ownerRevision)||p.ownerRevision<1||p.ownerRevision>2147483646||!hash(p.grantDigest)||recover&&![null,'SUBMIT_OWN_TEMPLATE','RECOVER_OWN_TEMPLATE'].includes(p.recoveryOf))fail('META_OWN_TEMPLATE_INPUT_INVALID',400);
 const key=submit?p.review?.blueprintKey:p.blueprintKey;
 // The allowlist and exact name/content are shared with the existing catalogue.
 buildCustomerTemplate({id:p.connectionId,whatsappBusinessId:'100000001'},key);
 if(submit&&!exact(p.review,['blueprintKey','expectedName','contentSha256','confirmed']))fail('META_OWN_TEMPLATE_INPUT_INVALID',400);
 return {scope:body.scope,projectId:body.projectId,action:body.action,operationId:body.operationId.toLowerCase(),payload:{connectionId:p.connectionId,ownerRevision:p.ownerRevision,grantDigest:p.grantDigest,...(submit?{review:{blueprintKey:key,expectedName:p.review.expectedName,contentSha256:p.review.contentSha256,confirmed:p.review.confirmed}}:{blueprintKey:key}),...(recover?{recoveryOf:p.recoveryOf}:{})}};
}
const receiptId=(member,projectId,id)=>'company_own_template_'+digest([member.organizationId,member.actorId,projectId,id]);
const identity=member=>({organization:{id:member.organizationId,name:member.organizationName},actor:{id:member.actorId,role:member.role}});
function publicReceipt(row,member,scope,projectId){
 if(!row)return {...identity(member),scope,projectId,state:'NOT_OBSERVED',saved:false,definitive:false};
 const m=row.metadata;return {...identity(member),scope,projectId,operationId:m.operationId,action:m.action,connectionId:m.connectionId,blueprintKey:m.blueprintKey,ownerRevision:m.ownerRevision,grantDigest:m.grantDigest,state:m.state,saved:m.state==='RECORDED',definitive:['RECORDED','REJECTED'].includes(m.state),receiptId:row.id,submissionState:m.submissionState||null,providerConfirmed:m.providerConfirmed===true,providerStatus:m.providerStatus||null,sendingAccepted:false,code:m.code||null};
}
// A renewal is direct when the same number was suspended once after its grant
// expired and then reconnected without replacement. A reconnection repeated
// before the single new activation (an activation the provider refused) keeps
// the same assets and consecutive revisions, so it is still the same renewal.
export function ownCompanyDirectRenewalProven(grant,active,history){
 const from=grant?.origin?.channelRevision,to=active?.origin?.channelRevision;
 if(!Number.isSafeInteger(from)||from<1||from>=to||!Array.isArray(history)||history.length>8)return false;
 const suspends=history.filter(item=>item.action==='SUSPEND'),connects=history.filter(item=>item.action==='CONNECT_OWN_NUMBER'&&item.channel.revision>from);
 const activations=history.filter(item=>item.action==='ACTIVATE_OWN_NUMBER');
 if(activations.length!==2||activations[0].runtimeGrant?.grantDigest!==grant.grantDigest||activations[1].runtimeGrant?.grantDigest!==active.grantDigest||suspends.length!==1||connects.length<1||connects.length>4)return false;
 const suspension=suspends[0],revokedAt=Date.parse(suspension.runtimeRevocation?.revokedAt),first=suspension.channel.revision+1;
 return connects.every((item,index)=>item.replacement===false&&item.channel.revision===first+index)&&connects.at(-1).channel.revision===to&&suspension.channel.revision>from&&revokedAt>=Date.parse(grant.validUntil)&&revokedAt<=Date.parse(active.issuedAt);
}
export function createOwnCompanyTemplates({workspace,provider,environment=process.env,now=()=>Date.now(),afterReservation=async()=>{}}){
 const within=(session,context,writable,run)=>workspace.integrationProject(session,context,writable,run);
 async function authority(client,member,session,project,lock=false){
  await requireCompanyChannelSchema(client);
  const time=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now.getTime();
  const rows=(await client.query(`SELECT c.*,cc.mode,cc.revision AS "ownerRevision",cc."anchorProjectId" FROM public."WhatsAppConnection" c JOIN public."WhatsAppCompanyChannel" cc ON cc."connectionId"=c.id AND cc."organizationId"=$2 WHERE c."projectId"=$1 ${lock?'FOR UPDATE OF c FOR SHARE OF cc':''}`,[project.id,member.organizationId])).rows;
  if(rows.length!==1)fail('META_OWN_TEMPLATE_CHANNEL_REQUIRED',403);const c=rows[0],p=ownCompanyConnectionPolicy(c,environment,time);
  if(!p||!Object.hasOwn(c.metadata||{},'ownCompanyRuntime')||member.role!=='ADMIN'||member.actorId!==p.actorId||member.organizationId!==p.organizationId||session.userId!==p.clerkUserId||session.organizationId!==p.clerkOrganizationId||session.organizationRole!=='org:admin'||project.id!==p.projectId||c.anchorProjectId!==project.id||!['PREPARED','COMPANY'].includes(c.mode)||!Number.isSafeInteger(c.ownerRevision)||c.ownerRevision<1)fail('META_OWN_TEMPLATE_ADMIN_REQUIRED',403);
  const capability=await lockOwnCompanyIssuer(client,c,{environment,now:time,lock});if(ownCompanyCapabilityKind(capability)!=='RUNTIME')fail('META_OWN_TEMPLATE_RUNTIME_REQUIRED',403);
  return {connection:c,capability,policy:p,time};
 }
 const previous=async(client,member,projectId,id,lock=false)=>(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND action='company.own.template.recorded' ${lock?'FOR UPDATE':''}`,[receiptId(member,projectId,id),member.organizationId,member.actorId])).rows[0]||null;
 const drafts=c=>c.metadata.ownCompanyTemplateDrafts||{};
 function binding(a,input){if(a.connection.id!==input.payload.connectionId||a.connection.ownerRevision!==input.payload.ownerRevision||a.policy.grantDigest!==input.payload.grantDigest)fail();}
 async function draftGrantCanonical(client,a,member,current){
  if(!current||!hash(current.grantDigest))return false;
  if(current.grantDigest===a.policy.grantDigest)return true;
  const rows=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND action='company.own.number.recorded' AND "entityType"='WhatsAppConnection' AND "entityId"=$2 AND metadata->>'state'='RECORDED' AND metadata->>'action'='ACTIVATE_OWN_NUMBER' AND metadata->'runtimeGrant'->>'grantDigest'=$3 LIMIT 2 FOR SHARE`,[member.organizationId,a.connection.id,current.grantDigest])).rows;
  const audit=rows[0]?.metadata,grant=audit?.runtimeGrant,active=a.connection.metadata.ownCompanyRuntime;
  if(rows.length!==1||audit?.projectId!==a.connection.projectId||audit.connectionId!==a.connection.id||grant?.version!==2||grant.state!=='ACTIVE'||grant.origin?.receiptId!==rows[0].id||grant.grantDigest!==current.grantDigest)return false;
  const bindingKeys=['organizationId','actorId','clerkOrganizationId','clerkUserId','projectId','appId','businessId','wabaId','phoneNumberId','expectedPhoneE164','companyPhoneRevision','connectionId'];
  if(bindingKeys.some(key=>grant[key]!==active[key]))return false;
  const from=grant.origin.channelRevision,to=active.origin.channelRevision;
  if(!Number.isSafeInteger(from)||from<1||from>=to)return false;
  // Prove a direct renewal. An intervening activation, replacement, early
  // revocation or missing receipt requires a separate reviewed recovery.
  const history=(await client.query(`SELECT metadata FROM public."AuditLog"
    WHERE "organizationId"=$1 AND "entityType"='WhatsAppConnection' AND "entityId"=$2
      AND action IN ('company.channel.recorded','company.own.number.recorded')
      AND metadata->>'state'='RECORDED' AND metadata->>'action' IN ('SUSPEND','CONNECT_OWN_NUMBER','ACTIVATE_OWN_NUMBER')
      AND (metadata->'channel'->>'revision')::bigint BETWEEN $3 AND $4
    ORDER BY (metadata->'channel'->>'revision')::bigint LIMIT 9 FOR SHARE`,[member.organizationId,a.connection.id,from,to])).rows.map(row=>row.metadata);
  return ownCompanyDirectRenewalProven(grant,active,history);
 }
 function definitionFor(c,input){return buildCustomerTemplate(c,input.payload.review?.blueprintKey||input.payload.blueprintKey);}
 async function saveDraft(client,a,draft){
  const next={...drafts(a.connection),[draft.definition.blueprintKey]:{...draft,updatedAt:new Date(a.time).toISOString()}},metadata={...a.connection.metadata,ownCompanyTemplateDrafts:next};
  const result=await client.query(`UPDATE public."WhatsAppConnection" SET metadata=$3::jsonb,"updatedAt"=clock_timestamp() WHERE id=$1 AND "projectId"=$2`,[a.connection.id,a.connection.projectId,JSON.stringify(metadata)]);if(result.rowCount!==1)fail('META_OWN_TEMPLATE_WRITE_UNCONFIRMED',503);a.connection.metadata=metadata;
 }
 const workbench=a=>publicCustomerTemplateWorkbench({...a.connection,metadata:{customerTemplateDrafts:drafts(a.connection)}});
 async function record(client,member,project,input,metadata){
  const row={id:receiptId(member,project.id,input.operationId),metadata};
  const written=await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'company.own.template.recorded','WhatsAppConnection',$4,$5::jsonb)`,[row.id,member.organizationId,member.actorId,input.payload.connectionId,JSON.stringify(metadata)]);if(written.rowCount!==1)fail('META_OWN_TEMPLATE_WRITE_UNCONFIRMED',503);return row;
 }
 return {
  async read(session,context){return within(session,context,false,async(client,member,scope,project)=>{
   const a=await authority(client,member,session,project,false);
   return {...identity(member),scope,projectId:project.id,connectionId:a.connection.id,ownerRevision:a.connection.ownerRevision,grantDigest:a.policy.grantDigest,validUntil:a.policy.validUntil,canManage:true,sendingAccepted:false,workbench:workbench(a)};
  });},
  async readReceipt(session,context){return within(session,context,false,async(client,member,scope,project)=>{
   const row=await previous(client,member,project.id,context.operationId);return row?publicReceipt(row,member,scope,project.id):null;
  });},
  async command(session,raw){
   const input=normalizeOwnTemplateCommand(raw),requestDigest=digest(input),recover=input.action==='RECOVER_OWN_TEMPLATE';
   let claim;
   try{claim=await within(session,input,true,async(client,member,scope,project)=>{
    const a=await authority(client,member,session,project,true);binding(a,input);
    const definition=definitionFor(a.connection,input),key=definition.blueprintKey,current=drafts(a.connection)[key],prior=await previous(client,member,project.id,input.operationId,true);
    let original=prior;
    if(prior){
     if(prior.metadata.requestDigest===requestDigest)return {done:publicReceipt(prior,member,scope,project.id)};
     // An explicit GET-only recovery may finish the original UUID. Its original
     // action, request digest and authorization remain unchanged in history.
     if(!recover||input.payload.recoveryOf!==prior.metadata.action||!['SUBMIT_OWN_TEMPLATE','RECOVER_OWN_TEMPLATE'].includes(prior.metadata.action)||prior.metadata.state!=='PROVIDER_STARTED'||prior.metadata.connectionId!==a.connection.id||prior.metadata.grantDigest!==a.policy.grantDigest||prior.metadata.ownerRevision!==a.connection.ownerRevision||prior.metadata.blueprintKey!==key||prior.metadata.contentSha256!==definition.contentSha256)fail('META_OWN_TEMPLATE_OPERATION_CONFLICT');
    }else if(recover&&input.payload.recoveryOf!==null)fail('META_OWN_TEMPLATE_OPERATION_CONFLICT');
    if(input.action==='PREPARE_OWN_TEMPLATE'){
     if(current&&(current.definition?.contentSha256!==definition.contentSha256||!await draftGrantCanonical(client,a,member,current)))fail('META_CUSTOMER_TEMPLATE_VERSION_REVIEW');
     if(!current)await saveDraft(client,a,{definition,state:'DRAFT',createdAt:new Date(a.time).toISOString(),preparedBy:member.actorId,grantDigest:a.policy.grantDigest});
     else if(current.state==='DRAFT'&&current.grantDigest!==a.policy.grantDigest&&!current.submissionOperationId&&!current.providerId&&!current.lastConfirmedObservation)await saveDraft(client,a,{...current,grantDigest:a.policy.grantDigest});
     const row=await record(client,member,project,input,{version:1,projectId:project.id,operationId:input.operationId,action:input.action,requestDigest,connectionId:a.connection.id,ownerRevision:a.connection.ownerRevision,grantDigest:a.policy.grantDigest,blueprintKey:key,contentSha256:definition.contentSha256,state:'RECORDED',submissionState:current?.state||'DRAFT',providerConfirmed:false});
     return {done:publicReceipt(row,member,scope,project.id)};
    }
    if(!current||current.definition?.contentSha256!==definition.contentSha256||current.definition.name!==definition.name||!await draftGrantCanonical(client,a,member,current))fail('META_CUSTOMER_TEMPLATE_VERSION_REVIEW');
    if(!recover){try{assertTemplateReviewDefinition(input.payload.review,definition);}catch(error){if(error instanceof TemplateReviewError)fail(error.code,error.status);throw error;}if(current.state!=='DRAFT')fail('META_OWN_TEMPLATE_RECOVERY_REQUIRED');}
    else if(!['SUBMISSION_STARTED','SUBMISSION_UNKNOWN','SUBMITTED'].includes(current.state))fail('META_CUSTOMER_TEMPLATE_RECOVERY_UNAVAILABLE');
    const revision=(current.observationRevision||0)+1;if(!Number.isSafeInteger(revision))fail();
    await saveDraft(client,a,{...current,grantDigest:a.policy.grantDigest,state:recover?'SUBMISSION_UNKNOWN':'SUBMISSION_STARTED',submissionOperationId:current.submissionOperationId||input.operationId,submissionGrantDigest:current.submissionOperationId?(current.submissionGrantDigest||current.grantDigest):a.policy.grantDigest,observationOperationId:input.operationId,observationRevision:revision,lastConfirmedObservation:current.lastConfirmedObservation||null,providerStatus:null,providerCategory:null,lastCode:null});
    const reserved=drafts(a.connection)[key];
    if(!original)original=await record(client,member,project,input,{version:1,projectId:project.id,operationId:input.operationId,action:input.action,requestDigest,connectionId:a.connection.id,ownerRevision:a.connection.ownerRevision,grantDigest:a.policy.grantDigest,blueprintKey:key,contentSha256:definition.contentSha256,submissionOperationId:reserved.submissionOperationId,submissionGrantDigest:reserved.submissionGrantDigest,state:'PROVIDER_STARTED',submissionState:recover?'SUBMISSION_UNKNOWN':'SUBMISSION_STARTED',providerConfirmed:false,providerMutationAuthorized:!recover,reservedAt:new Date(a.time).toISOString()});
    return {input,definition,original,observationRevision:revision,scope,organizationId:member.organizationId,actorId:member.actorId};
   });}catch(error){
    // A definite rejection before any provider reservation has its own receipt.
    // An existing UUID or an uncertain transaction is never overwritten/reset.
    if(!(error instanceof WorkspaceError)||error.status>=500)throw error;
    return within(session,input,true,async(client,member,scope,project)=>{
     if(await previous(client,member,project.id,input.operationId,true))throw error;
     const p=input.payload,row=await record(client,member,project,input,{version:1,projectId:project.id,operationId:input.operationId,action:input.action,requestDigest,connectionId:p.connectionId,ownerRevision:p.ownerRevision,grantDigest:p.grantDigest,blueprintKey:p.review?.blueprintKey||p.blueprintKey,state:'REJECTED',providerConfirmed:false,providerMutationAuthorized:false,code:error.code,rejectedAt:new Date(now()).toISOString()});
     return publicReceipt(row,member,scope,project.id);
    });
   }
   if(claim.done)return claim.done;
   await afterReservation();
   // The durable reservation above commits before the only possible create.
   // Canonical project, owner, issuer and credential locks span all awaits.
   return within(session,input,true,async(client,member,scope,project)=>{
    const fence=async()=>{
     const a=await authority(client,member,session,project,true);binding(a,input);
     const row=await previous(client,member,project.id,input.operationId,true),d=drafts(a.connection)[claim.definition.blueprintKey];
     if(!row||row.metadata.requestDigest!==claim.original.metadata.requestDigest||row.metadata.state!=='PROVIDER_STARTED'||d?.observationOperationId!==input.operationId||d.observationRevision!==claim.observationRevision||d.grantDigest!==a.policy.grantDigest||d.definition.name!==claim.definition.name||d.definition.contentSha256!==claim.definition.contentSha256)fail();
     return a;
    };
    let a=await fence(),remote=null,code=null,createAttempted=false;
    const token=decryptCustomerSecret(a.connection.encryptedAccessToken,{organizationId:member.organizationId,projectId:a.connection.projectId,purpose:'access-token',resourceId:a.connection.phoneNumberId},environment);
    try{
     const options={capability:a.capability,connection:a.connection,token,beforeExternal:fence,context:{member,session,project},blueprintKey:claim.definition.blueprintKey};
     const scoped=recover?await provider.forOwnTemplateRecovery(options):await provider.forOwnTemplateAdministration(options);
     remote=await scoped.findTemplate({token,wabaId:a.connection.whatsappBusinessId,name:claim.definition.name});
     if(remote&&!customerRemoteTemplateMatches(remote,claim.definition))fail('META_CUSTOMER_TEMPLATE_OWNERSHIP_CONFLICT');
     if(!remote&&!recover){await fence();createAttempted=true;await scoped.createTemplate({token,wabaId:a.connection.whatsappBusinessId,definition:claim.definition});remote=await scoped.findTemplate({token,wabaId:a.connection.whatsappBusinessId,name:claim.definition.name});}
     if(!remote||!customerRemoteTemplateMatches(remote,claim.definition))fail('META_CUSTOMER_TEMPLATE_SUBMISSION_UNCONFIRMED',503);
    }catch(error){code=error instanceof WorkspaceError?error.code:'META_CUSTOMER_TEMPLATE_SUBMISSION_UNCONFIRMED';}
    a=await fence();const current=drafts(a.connection)[claim.definition.blueprintKey];
    // Any read-only failure before createTemplate (except an observed remote
    // ownership or identity conflict) never sends a POST to Meta. Preserve DRAFT
    // with a definitive REJECTED receipt so retry re-verifies all authorizations.
    // Once createAttempted is true, uncertainty stays SUBMISSION_UNKNOWN and
    // permits GET-only reconciliation only.
    if(!recover&&!createAttempted&&code&&!['META_CUSTOMER_TEMPLATE_OWNERSHIP_CONFLICT','META_CUSTOMER_TEMPLATE_IDENTITY_CONFLICT'].includes(code)&&current.state==='SUBMISSION_STARTED'&&current.submissionOperationId===input.operationId&&!current.lastConfirmedObservation&&!current.providerId){
     await saveDraft(client,a,{...current,state:'DRAFT',submissionOperationId:null,lastCode:code,providerId:null,providerStatus:null,providerCategory:null,lastConfirmedObservation:null});
     const rejectedAt=new Date(a.time).toISOString(),observation={version:1,operationId:input.operationId,requestDigest,action:input.action,observationRevision:claim.observationRevision,providerMutationAuthorized:false,submissionState:null,providerConfirmed:false,providerStatus:null,code,observedAt:rejectedAt};
     const changed=await client.query(`UPDATE public."AuditLog" SET metadata=metadata||$2::jsonb WHERE id=$1`,[claim.original.id,JSON.stringify({state:'REJECTED',submissionState:null,providerConfirmed:false,providerStatus:null,providerMutationAuthorized:false,code,rejectedAt,lastObservation:observation})]);if(changed.rowCount!==1)fail('META_OWN_TEMPLATE_WRITE_UNCONFIRMED',503);
     return publicReceipt({...claim.original,metadata:{...claim.original.metadata,state:'REJECTED',submissionState:null,providerConfirmed:false,providerStatus:null,providerMutationAuthorized:false,code,rejectedAt}},member,scope,project.id);
    }
    const state=code?'SUBMISSION_UNKNOWN':'SUBMITTED';
    await saveDraft(client,a,{...current,state,lastCode:code,providerId:code?current.providerId||null:String(remote.id),providerStatus:code?null:remote.status,providerCategory:code?null:remote.category,lastConfirmedObservation:code?current.lastConfirmedObservation:{providerId:String(remote.id),status:remote.status,category:remote.category,recordedAt:new Date(a.time).toISOString(),source:'PROVIDER_READBACK'}});
    const observation={version:1,operationId:input.operationId,requestDigest,action:input.action,observationRevision:claim.observationRevision,providerMutationAuthorized:!recover,submissionState:state,providerConfirmed:!code,providerStatus:code?null:remote.status,code,observedAt:new Date(a.time).toISOString()};
    const changed=await client.query(`UPDATE public."AuditLog" SET metadata=metadata||$2::jsonb WHERE id=$1`,[claim.original.id,JSON.stringify({state:'RECORDED',submissionState:state,providerConfirmed:!code,providerStatus:observation.providerStatus,code,lastObservation:observation})]);if(changed.rowCount!==1)fail('META_OWN_TEMPLATE_WRITE_UNCONFIRMED',503);
    if(recover){const observed=await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'company.own.template.observed','WhatsAppConnection',$4,$5::jsonb)`,['company_own_template_observation_'+digest([claim.original.id,claim.observationRevision]),member.organizationId,member.actorId,a.connection.id,JSON.stringify({...observation,originalReceiptId:claim.original.id,originalRequestDigest:claim.original.metadata.requestDigest})]);if(observed.rowCount!==1)fail('META_OWN_TEMPLATE_WRITE_UNCONFIRMED',503);}
    return publicReceipt({...claim.original,metadata:{...claim.original.metadata,state:'RECORDED',submissionState:state,providerConfirmed:!code,providerStatus:observation.providerStatus,code}},member,scope,project.id);
   });
  },
 };
}
