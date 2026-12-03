import {createHmac,timingSafeEqual} from 'node:crypto';
import {WorkspaceError,digest} from './workspace-policy.mjs';
import {exactSecretMatch} from './legacy-access-boundary.js';
import {encryptCustomerSecret,customerVaultConfigured} from './meta-customer-credentials.mjs';
import {metaAssetId} from './meta-customer-provider.mjs';
import {OBRASAAS_META_CHANNEL} from './meta-channel-binding.mjs';
import {META_CUSTOMER_PROTOCOL,META_DEMO_PILOT_PROTOCOL,resolveMetaCloudProtocol,metaCloudEventId} from './meta-cloud-protocol.mjs';
import {reportMetaCallbackRejection} from './meta-callback-diagnostics.mjs';
import {splitCustomerAppChange} from './meta-customer-app-projection.mjs';
import {companyChannelSchemaReady,COMPANY_CHANNEL_SCHEMA_CONTRACT} from './company-channel-schema.mjs';
import {historicalAssetRoute,historicalChannel,recordTransferQuarantine} from './company-number-transfer-history.mjs';
import {isGuideCompletion} from './meta-pilot-identity-guide.mjs';
const MAX_BYTES=1048576;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
// JSON object ordering is transport formatting, while array ordering and
// actual values are part of the event content protected by the replay digest.
function canonicalValue(value){
 if(Array.isArray(value))return value.map(canonicalValue);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonicalValue(value[key])]));
 return value;
}
export const metaCustomerContentDigest=value=>digest(canonicalValue(value));
export function verifyMetaCustomerSignature(bytes,signature,environment=process.env){
 if(typeof environment.META_APP_SECRET!=='string'||environment.META_APP_SECRET.length<16)throw new WorkspaceError('META_CUSTOMER_CALLBACK_NOT_CONFIGURED',503);
 if(!/^sha256=[a-f0-9]{64}$/.test(signature||''))return false;
 const expected=createHmac('sha256',environment.META_APP_SECRET).update(bytes).digest();return timingSafeEqual(Buffer.from(signature.slice(7),'hex'),expected);
}
async function rawBody(request){
 if(request.headers.get('content-type')?.split(';')[0].trim()!=='application/json'||request.headers.has('content-encoding')||!request.body)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
 const size=request.headers.get('content-length');if(size!==null&&(!/^\d+$/.test(size)||Number(size)>MAX_BYTES))throw new WorkspaceError('META_CUSTOMER_CALLBACK_TOO_LARGE',413);
 const reader=request.body.getReader();let length=0;const parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>MAX_BYTES)throw new WorkspaceError('META_CUSTOMER_CALLBACK_TOO_LARGE',413);parts.push(Buffer.from(value));}return Buffer.concat(parts,length);}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function splitMetaCloudEvents(payload,protocol){
 if(payload?.object!=='whatsapp_business_account'||!Array.isArray(payload.entry)||!payload.entry.length||payload.entry.length>50)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
 const events=[];
 for(const entry of payload.entry){
  if(!metaAssetId(entry.id)||!Array.isArray(entry.changes)||!entry.changes.length||entry.changes.length>50)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
  if(protocol===META_CUSTOMER_PROTOCOL&&entry.id===OBRASAAS_META_CHANNEL.wabaId)throw new WorkspaceError('META_CUSTOMER_DEMO_ASSET_REJECTED',403);
  if(protocol===META_DEMO_PILOT_PROTOCOL&&entry.id!==OBRASAAS_META_CHANNEL.wabaId)throw new WorkspaceError('META_DEMO_ASSET_REJECTED',403);
  for(const change of entry.changes){
   if(typeof change.field!=='string'||change.field.length>80||!change.value||typeof change.value!=='object'||Array.isArray(change.value))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
   const phoneNumberId=change.value.metadata?.phone_number_id||null;
   if(phoneNumberId!==null&&!metaAssetId(phoneNumberId))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
   if(protocol===META_CUSTOMER_PROTOCOL&&phoneNumberId===OBRASAAS_META_CHANNEL.phoneNumberId)throw new WorkspaceError('META_CUSTOMER_DEMO_ASSET_REJECTED',403);
   if(protocol===META_DEMO_PILOT_PROTOCOL&&(change.field!=='messages'||phoneNumberId!==OBRASAAS_META_CHANNEL.phoneNumberId))throw new WorkspaceError('META_DEMO_ASSET_REJECTED',403);
   const providerTimestamp=change.field==='account_update'&&entry.time!==undefined?String(entry.time):null;
   if(providerTimestamp!==null&&(!/^[1-9]\d{0,13}$/.test(providerTimestamp)||!Number.isSafeInteger(Number(providerTimestamp))))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
   const add=(type,id,value,checkpoint)=>{const eventPayload={wabaId:entry.id,phoneNumberId,field:change.field,type,value,...(providerTimestamp?{providerTimestamp}:{}),...(checkpoint?{checkpoint}:{} )};events.push({wabaId:entry.id,phoneNumberId,type,externalId:digest([entry.id,phoneNumberId,type,providerTimestamp?[id,providerTimestamp]:id]),payload:eventPayload,payloadDigest:metaCustomerContentDigest(eventPayload)});};
   if(change.field==='messages'){
    if(!phoneNumberId)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');let count=0;
    for(const message of change.value.messages||[]){if(typeof message.id!=='string'||!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(message.id))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');add('message',message.id,message);count++;}
    for(const status of change.value.statuses||[]){if(typeof status.id!=='string'||!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(status.id)||!['sent','delivered','read','failed','deleted'].includes(status.status)||!/^\d{1,14}$/.test(String(status.timestamp||'')))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');add('message_status',[status.id,status.status,status.timestamp],status);count++;}
    if(!count)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
   }else{
    const parts=protocol===META_CUSTOMER_PROTOCOL?splitCustomerAppChange(change.field,change.value):null;
    if(parts){if(change.field!=='account_update'&&!phoneNumberId)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');for(const part of parts)add(change.field,metaCustomerContentDigest(part),part.value,part.checkpoint);}
    else add(change.field,metaCustomerContentDigest(change.value),change.value);
   }
   if(events.length>200)throw new WorkspaceError('META_CUSTOMER_CALLBACK_TOO_LARGE',413);
  }
 }
 return events;
}
export const splitMetaCustomerEvents=payload=>splitMetaCloudEvents(payload,META_CUSTOMER_PROTOCOL);
export const splitMetaDemoPilotEvents=payload=>splitMetaCloudEvents(payload,META_DEMO_PILOT_PROTOCOL);
export function splitMetaAppEvents(payload){
 if(payload?.object!=='whatsapp_business_account'||!Array.isArray(payload.entry)||!payload.entry.length||payload.entry.length>50)throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
 const events=payload.entry.flatMap(entry=>splitMetaCloudEvents({...payload,entry:[entry]},entry?.id===OBRASAAS_META_CHANNEL.wabaId?META_DEMO_PILOT_PROTOCOL:META_CUSTOMER_PROTOCOL));
 if(events.length>200)throw new WorkspaceError('META_CUSTOMER_CALLBACK_TOO_LARGE',413);return events;
}
export async function lockMetaCustomerInboxChannel(client,{wabaId,phoneNumberId,projectId=null,writable=false}){
 // Resolve without locks, then acquire every lock explicitly in canonical
 // Project -> WhatsAppConnection order. A joined FOR SHARE has no such order.
 const companyReady=await companyChannelSchemaReady(client);
 const candidates=await client.query(`SELECT c.id,c."projectId",p."organizationId"${companyReady?',cc.mode,cc.revision':''} FROM public."WhatsAppConnection" c JOIN public."Project" p ON p.id=c."projectId" ${companyReady?'LEFT JOIN public."WhatsAppCompanyChannel" cc ON cc."connectionId"=c.id AND cc."organizationId"=p."organizationId"':''} WHERE c."whatsappBusinessId"=$1 AND ($2::text IS NULL OR c."phoneNumberId"=$2) AND ($3::text IS NULL OR c."projectId"=$3) AND (p.status='ACTIVE' ${companyReady?"OR cc.mode IN ('COMPANY','SUSPENDED')":''})`,[wabaId,phoneNumberId,projectId]);
 if(phoneNumberId===null&&candidates.rows.length>1)throw new WorkspaceError('META_CUSTOMER_CALLBACK_WABA_AMBIGUOUS',409);
 if(candidates.rows.length!==1)throw new WorkspaceError('META_CUSTOMER_CALLBACK_SCOPE_REJECTED',403);
 const candidate=candidates.rows[0];
 if((await client.query(`SELECT id FROM public."Organization" WHERE id=$1 AND COALESCE(metadata->'internal','false'::jsonb)<>'true'::jsonb FOR SHARE`,[candidate.organizationId])).rows.length!==1)throw new WorkspaceError('META_CUSTOMER_CALLBACK_SCOPE_REJECTED',403);
 const project=(await client.query(`SELECT id,"organizationId" FROM public."Project" WHERE id=$1 AND "organizationId"=$2 AND (status='ACTIVE' OR $3::boolean) FOR SHARE`,[candidate.projectId,candidate.organizationId,companyReady&&['COMPANY','SUSPENDED'].includes(candidate.mode)])).rows[0];
 if(!project)throw new WorkspaceError('META_CUSTOMER_CALLBACK_SCOPE_REJECTED',403);
 const channel=(await client.query(`SELECT id,"projectId",metadata,"whatsappBusinessId","phoneNumberId",enabled,"connectionStatus"::text AS "connectionStatus","encryptedAccessToken" FROM public."WhatsAppConnection" WHERE id=$1 AND "projectId"=$2 AND "whatsappBusinessId"=$3 AND ($4::text IS NULL OR "phoneNumberId"=$4) FOR ${writable?'UPDATE':'SHARE'}`,[candidate.id,project.id,wabaId,phoneNumberId])).rows[0];
 if(!channel||channel.whatsappBusinessId===OBRASAAS_META_CHANNEL.wabaId||channel.phoneNumberId===OBRASAAS_META_CHANNEL.phoneNumberId||channel.metadata?.credentialFormat!=='tenant-aad-v2'||channel.metadata?.credentialOrganizationId!==project.organizationId)throw new WorkspaceError('META_CUSTOMER_CALLBACK_SCOPE_REJECTED',403);
 if(channel.metadata?.companyRoutingVersion===1&&!companyReady)throw new WorkspaceError('COMPANY_CHANNEL_CATALOG_REQUIRED',409);
 let companyRouting=null;if(companyReady){const owner=(await client.query(`SELECT mode,revision FROM public."WhatsAppCompanyChannel" WHERE "connectionId"=$1 AND "organizationId"=$2 AND "anchorProjectId"=$3 FOR SHARE`,[channel.id,project.organizationId,channel.projectId])).rows[0];if(['COMPANY','SUSPENDED'].includes(owner?.mode))companyRouting={mode:'COMPANY',revision:owner.revision,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT};else if(channel.metadata?.companyRoutingVersion===1)throw new WorkspaceError('COMPANY_CHANNEL_CONTEXT_CHANGED',409);}
 return {...channel,organizationId:project.organizationId,companyRouting};
}
export function createMetaCustomerInbox({connect,environment=process.env,protocol=META_CUSTOMER_PROTOCOL,lockChannel=lockMetaCustomerInboxChannel,routeEvent}){
 resolveMetaCloudProtocol(protocol);
 return {async record(events,{signatureVerified=false}={}){
  let client,broken=false;
  try{client=await connect();await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='6000ms'");let received=0,replayed=0;const eventIds=[];
   for(const event of [...events].sort((left,right)=>left.wabaId.localeCompare(right.wabaId)||left.externalId.localeCompare(right.externalId))){
    const lane=routeEvent?routeEvent(event):{protocol,lockChannel},p=resolveMetaCloudProtocol(lane.protocol),id=metaCloudEventId(p,event.externalId);
     const historical=p===META_CUSTOMER_PROTOCOL&&signatureVerified===true?await historicalAssetRoute(client,event):null;
     if(historical?.quarantine){const observation=await recordTransferQuarantine(client,event,{id,environment,reason:historical.reason});if(observation.recorded)received++;else replayed++;continue;}
     const channel=historical?.history?historicalChannel(historical.history):await lane.lockChannel(client,event);
     const guideClosed=p===META_CUSTOMER_PROTOCOL&&signatureVerified===true&&!historical?.history&&await isGuideCompletion(client,channel,event.payload,environment);
     if(!guideClosed)eventIds.push(id);
    const encryptedPayload=encryptCustomerSecret(JSON.stringify(event.payload),{organizationId:channel.organizationId,projectId:channel.projectId,purpose:p.payloadPurpose,resourceId:id},environment);
    const grantProof=p===META_DEMO_PILOT_PROTOCOL?{grantId:channel.metadata?.demoPilot?.grantId}:({...((channel.metadata?.assetOwnership)?{assetOwnership:channel.metadata.assetOwnership}:{}),...(channel.retiredObservation?{retiredObservation:channel.retiredObservation}:channel.companyRouting?{companyRouting:channel.companyRouting}:{})});
    if(p===META_DEMO_PILOT_PROTOCOL&&!/^demo_grant_[a-f0-9]{64}$/.test(grantProof.grantId||''))throw new WorkspaceError('META_DEMO_PILOT_PROOF_REQUIRED',409);
    const encryptedProof=signatureVerified===true?encryptCustomerSecret(JSON.stringify({scheme:p.scheme,purpose:p.purpose,appId:OBRASAAS_META_CHANNEL.appId,payloadDigest:event.payloadDigest,channelId:channel.id,organizationId:channel.organizationId,...grantProof}),{organizationId:channel.organizationId,projectId:channel.projectId,purpose:p.proofPurpose,resourceId:id},environment):null;
    const payload={version:1,encryptedPayload,encryptedProof,payloadDigest:event.payloadDigest,channelId:channel.id,organizationId:channel.organizationId,channelPurpose:p.purpose,...grantProof,signatureVerified:signatureVerified===true,signatureScheme:signatureVerified===true?p.scheme:null};
    const parameters=[id,channel.projectId,event.externalId,event.type,JSON.stringify(payload),p.provider];
    const write=guideClosed
     ?await client.query(`INSERT INTO public."WebhookEvent" (id,"projectId",provider,"externalId","eventType",status,payload,outcome,"processedAt","updatedAt") VALUES ($1,$2,$6,$3,$4,'PROCESSED',$5::jsonb,$7::jsonb,clock_timestamp(),clock_timestamp()) ON CONFLICT (provider,"externalId") DO NOTHING`,[...parameters,JSON.stringify({kind:'PILOT_IDENTITY_GUIDE_CLOSED',businessApplied:false,replySent:false})])
     :await client.query(`INSERT INTO public."WebhookEvent" (id,"projectId",provider,"externalId","eventType",status,payload,"updatedAt") VALUES ($1,$2,$6,$3,$4,'PENDING',$5::jsonb,clock_timestamp()) ON CONFLICT (provider,"externalId") DO NOTHING`,parameters);
    if(write.rowCount===1)received++;else{const prior=await client.query(`SELECT "projectId",payload FROM public."WebhookEvent" WHERE provider=$2 AND "externalId"=$1`,[event.externalId,p.provider]);
     if(prior.rows.length!==1||prior.rows[0].projectId!==channel.projectId||prior.rows[0].payload?.payloadDigest!==event.payloadDigest)throw new WorkspaceError('META_CUSTOMER_CALLBACK_REPLAY_CONFLICT',409);replayed++;}
   }
   await client.query('COMMIT');return {received,replayed,durable:true,applied:false,eventIds};
  }catch(error){if(client)try{await client.query('ROLLBACK');}catch{broken=true;}throw error instanceof WorkspaceError?error:new WorkspaceError('META_CUSTOMER_CALLBACK_UNCONFIRMED',503);}
  finally{client?.release(broken);}
 }};
}
export function createMetaCustomerCallbackHandlers({inbox,environment=process.env,schedule=()=>{},protocol=META_CUSTOMER_PROTOCOL,verifyTokenName='META_CUSTOMER_VERIFY_TOKEN',splitEvents,reportRejection=reportMetaCallbackRejection}){
 resolveMetaCloudProtocol(protocol);
 if(!['META_CUSTOMER_VERIFY_TOKEN','META_VERIFY_TOKEN'].includes(verifyTokenName))throw new WorkspaceError('META_CLOUD_PROTOCOL_REJECTED',403);
 return {
  async GET(request){try{const params=new URL(request.url).searchParams,challenge=params.get('hub.challenge');
   if(typeof environment[verifyTokenName]!=='string'||environment[verifyTokenName].length<32)throw new WorkspaceError('META_CUSTOMER_CALLBACK_NOT_CONFIGURED',503);
   // Meta's challenge is opaque. Preserve it without parsing numeric content,
   // while retaining the existing size bound and rejecting control characters.
   // Additional verification metadata cannot grant access or choose a handler.
   if(['hub.mode','hub.verify_token','hub.challenge'].some(name=>params.getAll(name).length!==1)||params.get('hub.mode')!=='subscribe'||!challenge||challenge.length>128||/[\u0000-\u001f\u007f]/.test(challenge))throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');
   if(!exactSecretMatch(params.get('hub.verify_token'),environment[verifyTokenName]))throw new WorkspaceError('META_CUSTOMER_SIGNATURE_REJECTED',403);
   return new Response(challenge,{headers:{...headers,'Content-Type':'text/plain'}});
  }catch(error){return Response.json({code:error.code||'META_CUSTOMER_CALLBACK_UNCONFIRMED'},{status:error.status||503,headers});}},
  async POST(request){let stage='CONFIGURATION',signatureVerified=false;try{
   if(!customerVaultConfigured(environment))throw new WorkspaceError('META_CUSTOMER_CALLBACK_NOT_CONFIGURED',503);
   stage='BODY';const bytes=await rawBody(request);stage='SIGNATURE';if(!verifyMetaCustomerSignature(bytes,request.headers.get('x-hub-signature-256'),environment))throw new WorkspaceError('META_CUSTOMER_SIGNATURE_REJECTED',403);
   signatureVerified=true;stage='PAYLOAD';
   let payload;try{payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new WorkspaceError('META_CUSTOMER_CALLBACK_INVALID');}
   stage='VALIDATING_EVENTS';const events=splitEvents?splitEvents(payload):protocol===META_CUSTOMER_PROTOCOL?splitMetaCustomerEvents(payload):splitMetaDemoPilotEvents(payload);
   stage='RECORDING';const result=await inbox.record(events,{signatureVerified:true});
   if(result.durable!==true)throw new WorkspaceError('META_CUSTOMER_CALLBACK_UNCONFIRMED',503);
   // Scheduling is after the durable commit. A lost wake-up is recovered by
   // the signed recovery endpoint; it must never turn an accepted inbox into
   // a retry or make provider effects part of Meta's acknowledgement latency.
   try{schedule(result.eventIds||[]);}catch{}
   return Response.json({received:true,durable:true,applied:false},{headers});
  }catch(error){const code=error instanceof WorkspaceError?error.code:'META_CUSTOMER_CALLBACK_UNCONFIRMED',status=error instanceof WorkspaceError?error.status:503;
   try{Promise.resolve(reportRejection({stage,signatureVerified,code,status})).catch(()=>{});}catch{/* Rejection logging must not acknowledge an uncommitted event. */}
   return Response.json({received:false,code},{status,headers});}},
 };
}
