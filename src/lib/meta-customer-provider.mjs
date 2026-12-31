import {createHmac,createHash} from 'node:crypto';
import {WorkspaceError,digest} from './workspace-policy.mjs';
import {OBRASAAS_META_CHANNEL} from './meta-channel-binding.mjs';
import {customerVaultConfigured} from './meta-customer-credentials.mjs';
import {META_CUSTOMER_REQUIRED_SCOPES,hasMetaCustomerRequiredScopes} from './meta-customer-permissions.mjs';
import {resolveMetaTransport,readMetaJson} from './meta-whatsapp-transport.mjs';
import {createDevelopmentPilotCapability,developmentPilotCapabilityPolicy,developmentPilotCapabilityExpiry,developmentPilotConnectionPolicy,developmentPilotPhoneMatches,assertDevelopmentPilotMember,META_DEVELOPMENT_PILOT_MODE} from './meta-development-pilot-policy.mjs';
import {createOwnCompanyCapability,ownCompanyCapabilityPolicy,ownCompanyCapabilityKind,ownCompanyTransportPolicy,ownCompanyConnectionPolicy,META_OWN_COMPANY_MODE} from './meta-own-company-policy.mjs';
import {normalizeCompanyPhone} from './company-onboarding-policy.mjs';
import {pilotGuideEnabled, verifyPublishedGuide, guideWireMessage, assertGuideDestination} from './meta-pilot-identity-guide.mjs';

const pilotAudits=new WeakMap(),pilotInspections=new WeakMap();
const ownAudits=new WeakMap(),ownInspections=new WeakMap();
const ownTemplateAdministrations=new WeakMap();
const ownRuntimeTemplateLookups=new WeakMap();
const ownParticipantOnboardingScopes=new WeakMap();
// Company reminders reuse the purpose-marker slot with their own private map:
// an onboarding marker can never open a reminder scope, nor the reverse.
const ownOperationalTemplateScopes=new WeakMap();
const OWN_OPERATIONAL_TEMPLATES=Object.freeze(['open_attendance_reminder','progress_review_notification','attendance_missing_notice']);
// Only the internal forConnection inspection can consume this purpose. Neither
// an exported factory option nor a copied capability/inspection can mint it.
const ownTransportInspections=new WeakMap();
// Opaque, module-private witnesses. Public DTOs/errors cannot mint these.
const ownRuntimeDiagnosticFrames=new WeakMap(),ownRuntimeDiagnosticResults=new WeakMap();
const ownScopes=['business_management',...META_CUSTOMER_REQUIRED_SCOPES];
const mediaTypes=['image/jpeg','image/png','image/webp','audio/ogg','audio/mpeg','audio/mp4','audio/wav','audio/webm','video/mp4','video/webm'];
const planSourceTypes=['application/pdf','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-excel.sheet.macroenabled.12','image/jpeg','image/png','image/webp'];
const customerPhoneFields='id,display_phone_number,verified_name,code_verification_status,status,is_on_biz_app,platform_type';
const customerPhonePageLimit=10,customerPhoneLimit=1000;
const phoneCursor=value=>typeof value==='string'&&/^[A-Za-z0-9+/_=-]{1,2048}$/.test(value);
// Meta lets the ownership code of a registered number expire. A number that is
// still CONNECTED on Cloud API inside the audited WABA completed that
// verification in order to register, so a renewal by the same audited owner
// does not require a new SMS code. Any other status keeps the refusal.
const ownRegisteredCodeExpired=(phone,inspectionPhase)=>inspectionPhase===META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL&&phone.code_verification_status==='EXPIRED'&&phone.status==='CONNECTED'&&phone.platform_type==='CLOUD_API'&&phone.is_on_biz_app===false;
function reportOwnPhoneRejection(stage){try{console.warn(JSON.stringify({event:'META_OWN_COMPANY_PHONE_REJECTED',version:1,stage}));}catch{}}
function ownExpiryVerified(epoch,policy,now){
 if(epoch===0)return typeof policy.localGrantUntil==='string'&&Date.parse(policy.expiresAt)>now;
 return Number.isSafeInteger(epoch)&&Number.isFinite(new Date(epoch*1000).getTime())&&epoch*1000>now+300000&&epoch*1000>=Date.parse(policy.expiresAt);
}
function ownTokenVerified(debug,policy,now){
 const scopes=debug?.scopes,grants=debug?.granular_scopes;
 // OWN system-user grants may omit targets. The complete business ownership
 // audit and exact phone inspection remain required; customer OAuth is separate.
 return debug?.is_valid===true&&String(debug.app_id)===policy.appId&&debug.type==='SYSTEM_USER'&&metaAssetId(String(debug.user_id))&&Array.isArray(scopes)&&[3,4].includes(scopes.length)&&new Set(scopes).size===scopes.length&&ownScopes.every(scope=>scopes.includes(scope))&&scopes.every(scope=>ownScopes.includes(scope)||scope==='public_profile')&&ownExpiryVerified(debug.expires_at,policy,now)&&Number.isSafeInteger(debug.data_access_expires_at)&&debug.data_access_expires_at>=0&&(!debug.data_access_expires_at||Number.isFinite(new Date(debug.data_access_expires_at*1000).getTime())&&debug.data_access_expires_at*1000>=Date.parse(policy.expiresAt))&&Array.isArray(grants)&&grants.length===3&&new Set(grants.map(grant=>grant?.scope)).size===3&&ownScopes.every(scope=>grants.some(grant=>grant?.scope===scope&&(!Object.hasOwn(grant,'target_ids')||Array.isArray(grant.target_ids)&&new Set(grant.target_ids.map(String)).size===grant.target_ids.length&&grant.target_ids.every(id=>metaAssetId(String(id)))&&(!grant.target_ids.length||grant.target_ids.map(String).includes(policy.wabaId)))));
}
const ownTokenExpiry=debug=>debug.expires_at===0?null:new Date(debug.expires_at*1000).toISOString();
const ownDataAccessExpiry=debug=>debug.data_access_expires_at?new Date(debug.data_access_expires_at*1000).toISOString():null;
const ownRuntimeTokenMatches=(debug,current)=>String(debug.user_id)===current.systemUserId&&ownTokenExpiry(debug)===current.tokenExpiresAt&&ownDataAccessExpiry(debug)===current.dataAccessExpiresAt;
const customerTokenDigest=token=>createHash('sha256').update(token).digest('hex');

export function projectOwnCompanyRuntimeDiagnostic(value,{capability,connection,token,environment=process.env,now=Date.now()}={}){
 const proof=ownRuntimeDiagnosticResults.get(value);ownRuntimeDiagnosticResults.delete(value);
 if(!proof||proof.capability!==capability||proof.connection!==connection||proof.tokenDigest!==customerTokenDigest(token||'')||!Number.isSafeInteger(now)||now<proof.checkedAt||now-proof.startedAt>=60000)throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
 const current=ownCompanyTransportPolicy(capability,environment,now),canonical=ownCompanyConnectionPolicy(connection,environment,now);
 if(ownCompanyCapabilityKind(capability)!=='RUNTIME'||current.connectionId!==connection.id||current.grantDigest!==canonical.grantDigest||current.tokenDigest!==proof.tokenDigest)throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
 return proof.projection;
}
// Only fixed stage labels leave the private ownership audit. Graph responses,
// transport errors and credential values never become public diagnostics.
const pilotAuditCodes=new Set([
 'META_DEVELOPMENT_PILOT_AUDITOR_UNAVAILABLE','META_DEVELOPMENT_PILOT_AUDIT_CONFIGURATION_PENDING',
 'META_DEVELOPMENT_PILOT_DEBUG_REQUEST_FAILED','META_DEVELOPMENT_PILOT_DEBUG_RESPONSE_INVALID',
 'META_DEVELOPMENT_PILOT_AUDITOR_INVALID','META_DEVELOPMENT_PILOT_AUDITOR_APP_MISMATCH',
 'META_DEVELOPMENT_PILOT_AUDITOR_TYPE_UNVERIFIED','META_DEVELOPMENT_PILOT_AUDITOR_SCOPES_UNVERIFIED',
 'META_DEVELOPMENT_PILOT_AUDITOR_EXPIRY_UNVERIFIED','META_DEVELOPMENT_PILOT_BUSINESS_READ_FAILED',
 'META_DEVELOPMENT_PILOT_BUSINESS_RESPONSE_INVALID','META_DEVELOPMENT_PILOT_BUSINESS_PAGINATION_UNVERIFIED',
 'META_DEVELOPMENT_PILOT_UNAVAILABLE',
]);
export const META_CUSTOMER_INSPECTION_PHASE=Object.freeze({PRE_REGISTRATION:'PRE_REGISTRATION',OPERATIONAL:'OPERATIONAL'});
export function assertMetaCustomerPhoneMode(verified,numberMode='DEDICATED'){
 if(numberMode==='BUSINESS_APP'){
  if(verified?.isOnBizApp!==true||verified.platformType!=='CLOUD_API')throw new WorkspaceError('META_CUSTOMER_COEXISTENCE_PHONE_REQUIRED',409);
  return;
 }
 if(numberMode!=='DEDICATED'||verified?.platformType==='ON_PREMISE')throw new WorkspaceError('META_CUSTOMER_EXISTING_API_REVIEW_REQUIRED',409);
 if(verified?.isOnBizApp===true)throw new WorkspaceError('META_CUSTOMER_DEDICATED_PHONE_REQUIRED',409);
 if(verified?.isOnBizApp!==false||!['CLOUD_API','NOT_APPLICABLE'].includes(verified.platformType))throw new WorkspaceError('META_CUSTOMER_PHONE_MODE_UNCONFIRMED',409);
 if(!['PENDING','DISCONNECTED','CONNECTED'].includes(verified.phoneStatus)||verified.phoneStatus==='CONNECTED'&&verified.platformType!=='CLOUD_API')throw new WorkspaceError('META_CUSTOMER_PHONE_STATUS_UNCONFIRMED',409);
 if(verified.registered!==(verified.phoneStatus==='CONNECTED'&&verified.platformType==='CLOUD_API'))throw new WorkspaceError('META_CUSTOMER_PHONE_STATUS_UNCONFIRMED',409);
}
export const metaCustomerAuthorizationReady=readiness=>readiness?.mode===META_DEVELOPMENT_PILOT_MODE?readiness.pilot?.canLaunch===true:readiness?.canLaunchMeta===true;
export const metaCustomerScopedTransportReady=readiness=>readiness?.mode===META_OWN_COMPANY_MODE?readiness.ownCompany?.available===true:readiness?.mode===META_DEVELOPMENT_PILOT_MODE?readiness.pilot?.canUseAttendanceTransport===true:metaCustomerTransportReady(readiness);
export function developmentPilotUnavailableReadiness(ready,expiresAt,code='META_DEVELOPMENT_PILOT_UNAVAILABLE'){
 return {...ready,mode:META_DEVELOPMENT_PILOT_MODE,pilot:{canLaunch:false,canUseAttendanceTransport:false,expiresAt,ownBusinessOnly:true,ownerReadbackReady:false,code,capabilities:{attendance:false,binding:false,kyc:false,media:false,flows:false,templates:false,progress:false,stock:false,company:false}}};
}

export const metaAssetId=value=>typeof value==='string'&&/^[1-9]\d{4,31}$/.test(value);
export const metaCustomerTransportReady=readiness=>['app','secret','configuration','version','vault','review','callback'].every(key=>readiness?.gates?.[key]===true);
const demoTransportGates=['fixedAssets','testMode','credential','vault','signature','version','recipients'];
const injectedDemoTransportReady=readiness=>readiness?.canLaunchMeta===true&&readiness.gates&&typeof readiness.gates==='object'&&!Array.isArray(readiness.gates)&&Object.keys(readiness.gates).length===demoTransportGates.length&&demoTransportGates.every(key=>readiness.gates[key]===true);
// Deliberately limited to the adopted BODY-only, positional es_AR catalogue.
// Meta Cloud API contract: https://www.postman.com/meta/whatsapp-business-platform/request/lwtlz1k/send-message-template-interactive
export function customerTemplateMessage(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join('|')!=='bodyParameters|language|name'||typeof value.name!=='string'||!/^obrasaas_[a-z0-9_]{1,200}$/.test(value.name)||/\s/.test(value.name)||value.language!=='es_AR'||!Array.isArray(value.bodyParameters))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID');
 const parameters=value.bodyParameters,onboarding=value.name.startsWith('obrasaas_participant_onboarding_v1_'),company=parameters[0];
 if(typeof company!=='string'||!company.trim()||company.length>160||/[\u0000-\u001f\u007f<>]/.test(company)||
  (onboarding?!/^obrasaas_participant_onboarding_v1_[a-f0-9]{10}_[a-f0-9]{10}$/.test(value.name)||parameters.length!==3||typeof parameters[1]!=='string'||!/^https:\/\/obrasaas\.com\/cuenta\?participar=invite_[a-f0-9]{32}$/.test(parameters[1])||/\s/.test(parameters[1])||typeof parameters[2]!=='string'||parameters[2].length!==53||!/^IDENTIDAD [A-Za-z0-9_-]{43}$/.test(parameters[2]):parameters.length!==1))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID');
 return {type:'template',template:{name:value.name,language:{code:value.language},components:[{type:'body',parameters:value.bodyParameters.map(text=>({type:'text',text}))}]}};
}
export function customerReplyMessage(value){
 if(value?.type==='pilot_identity_guide')return guideWireMessage(value);
 if(value?.type==='interactive'){
  const clean=(text,max,multiline=false)=>typeof text==='string'&&text.trim().length>0&&text.length<=max&&!(multiline?/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(text),keys=(o,list)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===list.sort().join('|');
  if(!keys(value,['type','body','button','sections'])||!clean(value.body,1024,true)||!clean(value.button,20)||!Array.isArray(value.sections)||!value.sections.length||value.sections.length>10)throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID');
  let count=0;const ids=new Set(),sections=value.sections.map(section=>{
   if(!keys(section,['title','rows'])||!clean(section.title,24)||!Array.isArray(section.rows)||!section.rows.length)throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID');
   return {title:section.title,rows:section.rows.map(row=>{if(!keys(row,row?.description===undefined?['id','title']:['id','title','description'])||!clean(row.id,200)||!clean(row.title,24)||row.description!==undefined&&!clean(row.description,72)||ids.has(row.id)||++count>10)throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID');ids.add(row.id);return {...row};})};
  });
  return {type:'interactive',interactive:{type:'list',body:{text:value.body},action:{button:value.button,sections}}};
 }
 if(value?.type!=='text'||Object.keys(value).sort().join('|')!=='body|type'||typeof value.body!=='string'||!value.body.trim()||value.body.length>4096||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.body))throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID');
 return {type:'text',text:{preview_url:false,body:value.body}};
}
export function metaCustomerReadiness(environment=process.env){
 const configId=environment.META_CONFIG_ID||environment.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID;
 const consistentConfig=!environment.META_CONFIG_ID||!environment.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID||environment.META_CONFIG_ID===environment.NEXT_PUBLIC_META_EMBEDDED_SIGNUP_CONFIG_ID;
 const gates={app:environment.NEXT_PUBLIC_META_APP_ID===OBRASAAS_META_CHANNEL.appId,
  secret:typeof environment.META_APP_SECRET==='string'&&environment.META_APP_SECRET.length>=16,
  configuration:consistentConfig&&metaAssetId(configId),version:/^v\d{2}\.0$/.test(environment.META_GRAPH_API_VERSION||''),
  vault:customerVaultConfigured(environment),
  review:environment.OBRASAAS_META_SIGNUP_RELEASE==='customer-self-service-v1',
  callback:typeof environment.META_CUSTOMER_VERIFY_TOKEN==='string'&&environment.META_CUSTOMER_VERIFY_TOKEN.length>=32,
  signupVersion:environment.META_EMBEDDED_SIGNUP_VERSION==='4'};
 const available=Object.values(gates).every(Boolean),coexistenceConfig=environment.META_COEXISTENCE_CONFIG_ID;
 const coexistence=available&&environment.OBRASAAS_META_COEXISTENCE_RELEASE==='business-app-coexistence-v1'&&metaAssetId(coexistenceConfig)&&coexistenceConfig!==configId;
 return {canLaunchMeta:Object.values(gates).every(Boolean),canUseCustomerTransport:metaCustomerTransportReady({gates}),operational:false,gates,
  launchCode:Object.values(gates).every(Boolean)?'META_CUSTOMER_AUTHORIZATION_AVAILABLE':'META_CUSTOMER_CONFIGURATION_PENDING',
  appId:gates.app?environment.NEXT_PUBLIC_META_APP_ID:null,configId:gates.configuration?configId:null,
  version:gates.version?environment.META_GRAPH_API_VERSION:null,callbackPath:'/api/meta/customer-callback',
  recovery:{afterResponse:true,signedJob:typeof environment.META_CUSTOMER_JOB_SECRET==='string'&&environment.META_CUSTOMER_JOB_SECRET.length>=32,periodic:typeof environment.CRON_SECRET==='string'&&environment.CRON_SECRET.length>=32,intervalMinutes:5,productionVerified:false},
  humanAcceptance:'NOT_VERIFIED',numberRegistration:'REQUIRES_CUSTOMER_NUMBER',signupVersion:'4',
  flows:{DEDICATED:{available,configId:gates.configuration?configId:null},BUSINESS_APP:{available:coexistence,configId:coexistence?coexistenceConfig:null,featureType:'whatsapp_business_app_onboarding'},EXISTING_API:{available:false,configId:null,requiresSharePlan:true}}};
}
export function createMetaCustomerProvider({environment=process.env,fetchImpl=fetch,now=()=>Date.now(),readiness=metaCustomerReadiness,pilotCapability=null,pilotAudit=null,ownCapability=null,ownAudit=null,ownFence=null,ownTemplateAdministration=null,ownDiagnostic=null,ownParticipantOnboardingScope=null}={}){
 // Embedded Signup versions govern new authorization flows. They do not
 // revoke previously granted customer transport. Retain every existing
 // transport prerequisite while requiring v4 separately for a new code.
 // The internal DEMO composition injects a different, complete seven-gate
 // contract. It cannot inherit CUSTOMER gates or authorize a partial shape.
 let inspectedAssets=null,inspectionSequence=0;const registrationProofs=new WeakMap(),transferInventoryProofs=new WeakMap();
 const policy=()=>developmentPilotCapabilityPolicy(pilotCapability,environment,now());
 const scopedReady=()=>{
   const ready=readiness(environment);
   if(ownCapability){let current;try{current=ownCompanyTransportPolicy(ownCapability,environment,now());}catch{return {...ready,mode:META_OWN_COMPANY_MODE,ownCompany:{available:false,code:'META_OWN_COMPANY_UNAVAILABLE'}};}
    const audit=ownAudits.get(ownAudit),available=audit?.policyDigest===current.policyDigest&&audit.expiresAt>now()&&['app','secret','version','vault','callback'].every(key=>ready.gates?.[key]===true);
    return {...ready,mode:META_OWN_COMPANY_MODE,ownCompany:{available,expiresAt:current.expiresAt,code:available?'META_OWN_COMPANY_AVAILABLE':'META_OWN_COMPANY_OWNER_UNVERIFIED'}};}
   if(!pilotCapability)return ready;
  let current;try{current=policy();}catch{return developmentPilotUnavailableReadiness(ready,developmentPilotCapabilityExpiry(pilotCapability));}
  const audit=pilotAudits.get(pilotAudit),available=audit?.policyDigest===current.policyDigest&&audit.expiresAt>now()&&['app','secret','configuration','version','vault','callback','signupVersion'].every(key=>ready.gates?.[key]===true);
  return {...ready,mode:META_DEVELOPMENT_PILOT_MODE,pilot:{canLaunch:available,canUseAttendanceTransport:available,expiresAt:current.expiresAt,ownBusinessOnly:true,ownerReadbackReady:available,code:available?'META_DEVELOPMENT_PILOT_AVAILABLE':audit?.code||'META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',capabilities:{attendance:available,binding:available,kyc:false,media:false,flows:false,templates:false,progress:false,stock:false,company:false}}};
 };
  const config=(signupRequired=false)=>{const ready=scopedReady(),transportReady=ownCapability?ready.ownCompany?.available===true:pilotCapability?ready.pilot?.canUseAttendanceTransport===true:readiness===metaCustomerReadiness?metaCustomerTransportReady(ready):injectedDemoTransportReady(ready);if(!transportReady||signupRequired&&(ownCapability||!metaCustomerAuthorizationReady(ready)))throw new WorkspaceError(ownCapability?ready.ownCompany.code:pilotCapability?ready.pilot.code:ready.launchCode,503);return ready;};
  const pilotAdapter=adapter=>{if(ownCapability){const runtime=ownCompanyCapabilityKind(ownCapability)==='RUNTIME',administration=ownTemplateAdministrations.get(ownTemplateAdministration);if(!(runtime?['inspect','reply','media',...(administration?.capability===ownCapability?['templates','template-create']:[])]:['inspect','subscribe','register','reply','media']).includes(adapter))throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);}if(pilotCapability&&!['inspect','subscribe','register','reply'].includes(adapter))throw new WorkspaceError('META_DEVELOPMENT_PILOT_ADAPTER_UNAVAILABLE',409);};
  const ownTemplateDefinition=(wabaId,name,definition=null)=>{if(!ownCapability)return;const administration=ownTemplateAdministrations.get(ownTemplateAdministration),current=ownCompanyTransportPolicy(ownCapability,environment,now());if(!administration||administration.capability!==ownCapability||wabaId!==current.wabaId)throw new WorkspaceError('META_OWN_COMPANY_ASSET_REJECTED',403);const expected=administration.definition;if(name!==expected.name||definition&&JSON.stringify(definition)!==JSON.stringify(expected))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_VERSION_REVIEW',409);};
  const ownBoundary=async()=>{if(ownCapability){if(ownCompanyCapabilityKind(ownCapability)==='RUNTIME'){if(typeof ownFence!=='function')throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);await ownFence();}config();}};
 async function request(path,{token,method='GET',body,appToken=false,beforeExternal,finalBeforeExternal}={}){
  const ready=config(),url=new URL(`https://graph.facebook.com/${ready.version}/${path}`);
   if(ownCapability&&!appToken&&customerTokenDigest(token||'')!==ownAudits.get(ownAudit)?.tokenDigest)throw new WorkspaceError('META_OWN_COMPANY_CREDENTIAL_REJECTED',403);
  if(token&&!appToken)url.searchParams.set('appsecret_proof',createHmac('sha256',environment.META_APP_SECRET).update(token).digest('hex'));
  if(beforeExternal)await beforeExternal();
  await ownBoundary();
  if(finalBeforeExternal)await finalBeforeExternal();
  let response;try{response=await fetchImpl(url,{method,headers:{Accept:'application/json',...(token?{Authorization:`Bearer ${token}`}:{}) ,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw new WorkspaceError('META_CUSTOMER_PROVIDER_UNCONFIRMED',503);}
  const payload=await response.json().catch(()=>null);
  if(!response.ok)throw new WorkspaceError(response.status>=500||[408,425,429].includes(response.status)?'META_CUSTOMER_PROVIDER_UNCONFIRMED':'META_CUSTOMER_PROVIDER_REJECTED',response.status>=500||[408,425,429].includes(response.status)?503:409);
  if(!payload||typeof payload!=='object')throw new WorkspaceError('META_CUSTOMER_PROVIDER_UNCONFIRMED',503);await ownBoundary();return payload;
 }
 async function customerBusinessAppPhones(wabaId,token){
  const fail=()=>{throw new WorkspaceError('META_CUSTOMER_PHONE_SELECTION_REQUIRED',409);};
  const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const items=[],ids=new Set(),cursors=new Set(),endpoint=wabaId+'/phone_numbers';let after;
  for(let page=0;page<customerPhonePageLimit;page++){
   const result=await request(endpoint+'?'+new URLSearchParams({fields:customerPhoneFields,limit:'100',...(after?{after}:{})}),{token});
   if(!plain(result)||!Array.isArray(result.data)||result.data.length>100||items.length+result.data.length>customerPhoneLimit)fail();
   for(const item of result.data){
    if(!plain(item)||!metaAssetId(item.id)||ids.has(item.id)||typeof item.is_on_biz_app!=='boolean'||typeof item.platform_type!=='string'||!item.platform_type||item.platform_type.length>64||['display_phone_number','verified_name','code_verification_status','status'].some(key=>item[key]!==undefined&&(typeof item[key]!=='string'||item[key].length>(key==='verified_name'?160:64))))fail();
    ids.add(item.id);items.push(item);
   }
   const paging=result.paging;
   if(paging!==undefined&&(!plain(paging)||paging.cursors!==undefined&&(!plain(paging.cursors)||['before','after'].some(key=>paging.cursors[key]!==undefined&&!phoneCursor(paging.cursors[key])))))fail();
   if(paging?.next===undefined)return items;
   const cursor=paging.cursors?.after;let next;
   try{next=new URL(paging.next);}catch{fail();}
   if(typeof paging.next!=='string'||paging.next.length>8192||next.protocol!=='https:'||next.hostname!=='graph.facebook.com'||next.username||next.password||next.port||next.hash||next.pathname!==`/${config().version}/${endpoint}`||next.searchParams.getAll('after').length!==1||next.searchParams.get('after')!==cursor||!phoneCursor(cursor)||cursors.has(cursor))fail();
   // A provider URL is only a continuation signal. Rebuild the authorized
   // endpoint and retain our token/proof instead of following paging.next.
   cursors.add(cursor);after=cursor;
  }
  fail();
 }
 async function downloadScopedMedia({token,phoneNumberId,mediaId,limit=3*1024*1024,beforeExternal},allowedTypes,imageLimit){
  pilotAdapter('media');
  if(ownCapability&&(inspectedAssets?.phoneNumberId!==phoneNumberId||inspectedAssets.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL||inspectedAssets.registered!==true||inspectedAssets.platformType!=='CLOUD_API'))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
  if(!metaAssetId(phoneNumberId)||!metaAssetId(mediaId)||!Number.isSafeInteger(limit)||limit<=0||limit>3*1024*1024||beforeExternal!==undefined&&typeof beforeExternal!=='function')throw new WorkspaceError('META_CUSTOMER_MEDIA_INVALID');
  // Only the authorized, phone-scoped Graph lookup supplies the attachment URL.
  const item=await request(mediaId+'?'+new URLSearchParams({phone_number_id:phoneNumberId}),{token,beforeExternal});
  let url;try{url=new URL(item.url);}catch{throw new WorkspaceError('META_CUSTOMER_MEDIA_UNCONFIRMED',503);}
  const mime=typeof item.mime_type==='string'?item.mime_type.toLowerCase().split(';')[0].trim():'';
  const boundedLimit=Math.min(limit,mime.startsWith('image/')?imageLimit:3*1024*1024);
  if(String(item.id)!==mediaId||!Number.isSafeInteger(item.file_size)||item.file_size<=0||item.file_size>boundedLimit||!allowedTypes.includes(mime)||url.protocol!=='https:'||url.hostname!=='lookaside.fbsbx.com'||url.username||url.password||url.port||url.hash||!url.pathname.startsWith('/whatsapp_business/attachments/'))throw new WorkspaceError('META_CUSTOMER_MEDIA_REJECTED',409);
  const expected=/^[a-f0-9]{64}$/i.test(item.sha256||'')?item.sha256.toLowerCase():/^[A-Za-z0-9+/]{43}=$/.test(item.sha256||'')?Buffer.from(item.sha256,'base64').toString('hex'):null;
  if(!expected)throw new WorkspaceError('META_CUSTOMER_MEDIA_UNCONFIRMED',503);
  // Revalidate after the Graph await and before the attachment GET. Denials
  // retain their original code; an OWN runtime also fences every boundary.
  if(beforeExternal)await beforeExternal();
  await ownBoundary();
  let response;try{response=await fetchImpl(url,{headers:{Authorization:`Bearer ${token}`},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});}catch{throw new WorkspaceError('META_CUSTOMER_MEDIA_UNCONFIRMED',503);}
  await ownBoundary();
  if(!response.ok||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==mime)throw new WorkspaceError('META_CUSTOMER_MEDIA_UNCONFIRMED',503);
  const length=response.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==item.file_size))throw new WorkspaceError('META_CUSTOMER_MEDIA_INTEGRITY',409);
  const reader=response.body.getReader(),parts=[];let size=0;
  try{while(true){const part=await reader.read();if(ownCapability)config();if(part.done)break;size+=part.value.byteLength;if(size>boundedLimit||size>item.file_size)throw new WorkspaceError('META_CUSTOMER_MEDIA_INTEGRITY',409);parts.push(Buffer.from(part.value));}
   const bytes=Buffer.concat(parts,size);if(size!==item.file_size||createHash('sha256').update(bytes).digest('hex')!==expected)throw new WorkspaceError('META_CUSTOMER_MEDIA_INTEGRITY',409);return {bytes,contentType:mime,sha256:expected};
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();await ownBoundary();}
 }
 // Runtime grants enter only through forConnection, after the canonical row
 // and credential commitments match. Public administrative import stays 4h.
 async function auditOwnCapability(capability,token,fence=null,templateAdministration=null,diagnostic=null,transportOperation=null,onboardingScope=null){
  const current=ownCompanyTransportPolicy(capability,environment,now()),runtime=ownCompanyCapabilityKind(capability)==='RUNTIME',base=metaCustomerReadiness(environment);
  if(readiness!==metaCustomerReadiness||!['app','secret','version','vault','callback'].every(key=>base.gates[key]===true)||typeof token!=='string'||token.trim()!==token||token.length<20||token.length>8192)throw new WorkspaceError('META_OWN_COMPANY_CONFIGURATION_PENDING',503);
  if(runtime&&customerTokenDigest(token)!==current.tokenDigest)throw new WorkspaceError('META_OWN_COMPANY_CREDENTIAL_REJECTED',403);
  if(runtime&&typeof fence!=='function')throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
  const boundary=async()=>{if(runtime)await fence();ownCompanyTransportPolicy(capability,environment,now());};
  const auditRequest=async(path,appToken=false)=>{
   await boundary();const credential=appToken?current.appId+'|'+environment.META_APP_SECRET:token,url=new URL(`https://graph.facebook.com/${base.version}/${path}`);
   if(!appToken)url.searchParams.set('appsecret_proof',createHmac('sha256',environment.META_APP_SECRET).update(token).digest('hex'));
   let response;try{response=await fetchImpl(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+credential},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNCONFIRMED',503);}
   const result=await readMetaJson(response,32768).catch(()=>null);if(!response.ok||!result||typeof result!=='object'||Array.isArray(result))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNCONFIRMED',503);await boundary();return result;
  };
  const debug=(await auditRequest('debug_token?'+new URLSearchParams({input_token:token}),true)).data;
  if(!ownTokenVerified(debug,current,now())||runtime&&!ownRuntimeTokenMatches(debug,current))throw new WorkspaceError('META_OWN_COMPANY_TOKEN_REJECTED',403);
  const businessAssets={systemUserAssigned:false,appOwned:false,wabaOwned:false};
  for(const [edge,expected,key] of [['system_users',String(debug.user_id),'systemUserAssigned'],['owned_apps',current.appId,'appOwned'],['owned_whatsapp_business_accounts',current.wabaId,'wabaOwned']]){
   const result=await auditRequest(current.businessId+'/'+edge+'?'+new URLSearchParams({fields:'id',limit:'100'}));
   if(result.paging?.next||!Array.isArray(result.data)||result.data.length>100||result.data.some(item=>!metaAssetId(String(item?.id)))||new Set(result.data.map(item=>String(item.id))).size!==result.data.length||!result.data.some(item=>String(item.id)===expected))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
   businessAssets[key]=true;
  }
  const audit=Object.freeze({});ownAudits.set(audit,{policyDigest:current.policyDigest,tokenDigest:customerTokenDigest(token),systemUserId:String(debug.user_id),tokenExpiresAt:ownTokenExpiry(debug),dataAccessExpiresAt:ownDataAccessExpiry(debug),expiresAt:Math.min(Date.parse(current.expiresAt),debug.expires_at===0?Infinity:debug.expires_at*1000,debug.data_access_expires_at?debug.data_access_expires_at*1000:Infinity,now()+60000),businessAssets:Object.freeze(businessAssets)});
  if(transportOperation)ownTransportInspections.set(audit,transportOperation);
  return createMetaCustomerProvider({environment,fetchImpl,now,readiness,ownCapability:capability,ownAudit:audit,ownFence:runtime?fence:null,ownTemplateAdministration:templateAdministration,ownDiagnostic:diagnostic,ownParticipantOnboardingScope:onboardingScope});
 }

 async function ownConnectionProvider({capability,connection,token,beforeExternal},diagnostic=null,onboardingScope=null){
  const current=ownCompanyTransportPolicy(capability,environment,now()),canonical=ownCompanyConnectionPolicy(connection,environment,now()),runtime=Object.hasOwn(connection.metadata,'ownCompanyRuntime');
  if(current.policyDigest!==canonical?.policyDigest||ownCompanyCapabilityKind(capability)!==(runtime?'RUNTIME':'ADMIN')||runtime&&(current.connectionId!==connection.id||current.grantDigest!==canonical.grantDigest||current.tokenDigest!==customerTokenDigest(token||'')))throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
  if(runtime&&typeof beforeExternal!=='function')throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
  const operation=runtime?{purpose:'TRANSPORT_OP',capability,connectionId:current.connectionId,grantDigest:current.grantDigest,tokenDigest:current.tokenDigest,wabaId:current.wabaId,phoneNumberId:current.phoneNumberId,active:true,claimed:false}:null;
  try{
   const scoped=await auditOwnCapability(capability,token,runtime?beforeExternal:null,null,diagnostic,operation,onboardingScope),verified=await scoped.inspect({token,wabaId:connection.whatsappBusinessId,phoneNumberId:connection.phoneNumberId,numberMode:'DEDICATED'});
   if(runtime&&(verified.registered!==true||verified.platformType!=='CLOUD_API'||await scoped.inspectSubscription({token,wabaId:connection.whatsappBusinessId})!==true))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);return scoped;
  }finally{if(operation)operation.active=false;}
 }
 function captureOwnRuntimePhone(phone,policy,token,sequence){
  const frame=ownRuntimeDiagnosticFrames.get(ownDiagnostic);
  if(!frame||frame.capability!==ownCapability||frame.tokenDigest!==customerTokenDigest(token)||frame.connection.phoneNumberId!==String(phone.id)||frame.connection.whatsappBusinessId!==policy.wabaId)return;
  const audit=ownAudits.get(ownAudit);
  // Only the real, completed business audit can accompany this exact phone
  // observation. Stored connection flags and externally supplied DTOs cannot
  // manufacture this module-private witness.
  if(audit?.policyDigest!==policy.policyDigest||audit.tokenDigest!==frame.tokenDigest||audit.expiresAt<=now()||!['systemUserAssigned','appOwned','wabaOwned'].every(key=>audit.businessAssets?.[key]===true))return;
  let normalized=null;try{normalized=normalizeCompanyPhone(phone.display_phone_number,true);}catch{}
  const present=Object.hasOwn(phone,'code_verification_status');
  const verification=present?['VERIFIED','NOT_VERIFIED','EXPIRED'].includes(phone.code_verification_status)?phone.code_verification_status:'OTHER':'MISSING';
  const platform=phone.platform_type==null?'MISSING':['CLOUD_API','NOT_APPLICABLE'].includes(phone.platform_type)?phone.platform_type:'OTHER';
  const checkedAt=now(),businessAssets=Object.freeze({...audit.businessAssets,phoneInWaba:true,checkedAt:new Date(checkedAt).toISOString()});
  frame.inspection={sequence,current:()=>sequence===inspectionSequence,checkedAt,projection:Object.freeze({codeVerificationPresent:present,codeVerificationState:verification,registered:phone.status==='CONNECTED'&&phone.platform_type==='CLOUD_API',platformState:platform,displayComparable:normalized!==null,displayMatchesExpected:normalized!==null&&normalized===policy.expectedPhoneE164,businessAssets})};
 }
 function rejectOwnPhone(stage,sequence){
  reportOwnPhoneRejection(stage);const error=new WorkspaceError('META_OWN_COMPANY_PHONE_REJECTED',403),frame=ownRuntimeDiagnosticFrames.get(ownDiagnostic);
  if(frame?.capability===ownCapability&&frame.inspection?.sequence===sequence)frame.rejection={error,stage,sequence};
  throw error;
 }
 function onboardingScope(){
  const scope=ownParticipantOnboardingScopes.get(ownParticipantOnboardingScope);
  if(!scope||!ownCapability||scope.capability!==ownCapability)throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
  const current=scope.readAuthority(scope.authority,scope.phase,{environment,now:now()});
  if(digest(current.binding)!==scope.bindingDigest||current.authorityDigest!==scope.authorityDigest)throw new WorkspaceError('PARTICIPANT_ONBOARDING_AUTHORITY_CHANGED',409);
  return scope;
 }
 async function readOwnOnboardingTemplate({token,wabaId,name}){
  const scope=onboardingScope();
  if(customerTokenDigest(token||'')!==scope.tokenDigest||wabaId!==scope.binding.wabaId||name!==scope.definition.name)throw new WorkspaceError('META_OWN_COMPANY_ASSET_REJECTED',403);
  const result=await request(wabaId+'/message_templates?'+new URLSearchParams({name,fields:'id,name,status,language,category,components',limit:'100'}),{token});
  if(!Array.isArray(result.data)||result.paging?.next)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_LOOKUP_UNCONFIRMED',503);
  const exact=result.data.filter(item=>item.name===name);
  if(exact.length!==1||!scope.matches(exact[0],scope.definition)||String(exact[0].id)!==scope.providerId||exact[0].status!=='APPROVED'||exact[0].category!=='UTILITY')throw new WorkspaceError('PARTICIPANT_ONBOARDING_TEMPLATE_APPROVAL_REQUIRED',409);
  return exact[0];
 }
 function operationalTemplateScope(){
  const scope=ownOperationalTemplateScopes.get(ownParticipantOnboardingScope);
  if(!scope||!ownCapability||scope.capability!==ownCapability)throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
  return scope;
 }
 async function readOwnOperationalTemplate({token,wabaId,name}){
  const scope=operationalTemplateScope();
  if(customerTokenDigest(token||'')!==scope.tokenDigest||wabaId!==scope.wabaId||name!==scope.definition.name)throw new WorkspaceError('META_OWN_COMPANY_ASSET_REJECTED',403);
  const result=await request(wabaId+'/message_templates?'+new URLSearchParams({name,fields:'id,name,status,language,category,components',limit:'100'}),{token});
  if(!Array.isArray(result.data)||result.paging?.next)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_LOOKUP_UNCONFIRMED',503);
  const exact=result.data.filter(item=>item.name===name);
  if(exact.length!==1||!scope.matches(exact[0],scope.definition)||String(exact[0].id)!==scope.providerId||exact[0].status!=='APPROVED'||exact[0].category!=='UTILITY')throw new WorkspaceError('META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED',409);
  return exact[0];
 }
 async function lookupTemplateByName({token,wabaId,name}){
   if(!metaAssetId(wabaId)||!/^[a-z0-9_]{1,512}$/.test(name||''))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_INVALID');
   const result=await request(wabaId+'/message_templates?'+new URLSearchParams({name,fields:'id,name,status,language,category,components',limit:'100'}),{token});
   if(!Array.isArray(result.data)||result.paging?.next)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_LOOKUP_UNCONFIRMED',503);
   const exact=result.data.filter(item=>item.name===name);if(exact.length>1)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_IDENTITY_CONFLICT',409);return exact[0]||null;
 }
 async function authorizedTemplateDefinition({capability,connection,token,beforeExternal,context,blueprintKey}){
    const {buildCustomerTemplate}=await import('./meta-customer-templates.mjs');
    const current=ownCompanyTransportPolicy(capability,environment,now()),canonical=ownCompanyConnectionPolicy(connection,environment,now());
    if(ownCompanyCapabilityKind(capability)!=='RUNTIME'||current.grantDigest!==canonical?.grantDigest||current.connectionId!==connection.id||current.tokenDigest!==customerTokenDigest(token||'')||context?.member?.role!=='ADMIN'||context.member.actorId!==current.actorId||context.member.organizationId!==current.organizationId||context.session?.userId!==current.clerkUserId||context.session.organizationId!==current.clerkOrganizationId||context.session.organizationRole!=='org:admin'||context.project?.id!==current.projectId||typeof beforeExternal!=='function')throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
    return buildCustomerTemplate(connection,blueprintKey);
 }
 const api={
  readiness:scopedReady,
   async forOwnParticipantOnboarding({authority,phase,token,beforeExternal,envelope=null}){
    if(ownCapability||pilotCapability||typeof beforeExternal!=='function')throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
    const {readOwnParticipantOnboardingAuthority:readAuthority}=await import('./participant-onboarding-authority.mjs');
    const {buildCustomerTemplate,customerRemoteTemplateMatches,buildParticipantInvitationMessage,buildParticipantOnboardingMessage}=await import('./meta-customer-templates.mjs');
    const initial=readAuthority(authority,phase,{environment,now:now()}),blueprintKey=phase==='ACCOUNT_INVITATION'?'participant_invitation':'participant_onboarding_v1';
    const definition=buildCustomerTemplate(initial.connection,blueprintKey),draft=initial.connection.metadata.ownCompanyTemplateDrafts?.[blueprintKey];
    if(!draft||draft.grantDigest!==initial.policy.grantDigest||draft.state!=='SUBMITTED'||draft.providerStatus!=='APPROVED'||draft.providerCategory!=='UTILITY'||draft.definition?.name!==definition.name||draft.definition?.contentSha256!==definition.contentSha256||!metaAssetId(String(draft.providerId||''))||!Number.isSafeInteger(draft.observationRevision)||draft.observationRevision<1)throw new WorkspaceError('PARTICIPANT_ONBOARDING_TEMPLATE_APPROVAL_REQUIRED',409);
    const stamp=digest(draft),bindingDigest=digest(initial.binding),catalogDigest=digest(initial.connection.metadata.ownCompanyTemplateDrafts),organizationName=initial.member.organizationName||initial.project.organizationName;
    let expectedMessage=null;
    if(envelope!==null){
     const delivery=initial.worker.metadata.participant.onboardingDelivery;
     if(delivery.state!=='SEND_STARTED'||delivery.outboundId!==initial.correlationId)throw new WorkspaceError('PARTICIPANT_ONBOARDING_CONTEXT_CHANGED',409);
     if(envelope.version!==3||envelope.channelPurpose!=='PARTICIPANT_ONBOARDING'||envelope.phase!==phase||digest(envelope.ownOnboarding)!==bindingDigest||envelope.authorityDigest!==initial.authorityDigest||envelope.to!==initial.worker.phone.slice(1)||envelope.channelId!==initial.connection.id||envelope.phoneNumberId!==initial.binding.phoneNumberId||envelope.wabaId!==initial.binding.wabaId||envelope.targetProjectId!==initial.project.id||envelope.workerId!==initial.worker.id||envelope.organizationId!==initial.member.organizationId||envelope.template?.providerId!==String(draft.providerId)||envelope.template?.stamp!==stamp||envelope.template?.contentSha256!==definition.contentSha256)throw new WorkspaceError('PARTICIPANT_ONBOARDING_CONTEXT_CHANGED',409);
     expectedMessage=phase==='ACCOUNT_INVITATION'?buildParticipantInvitationMessage(initial.connection,{organizationName}):buildParticipantOnboardingMessage(initial.connection,{organizationName,invitationId:initial.worker.metadata.participant.invitation.id,code:envelope.message?.bodyParameters?.[2]});
     if(digest(envelope.message)!==digest(expectedMessage))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);
     if(phase==='IDENTITY_START'){
      const {metaKycChallengeDigest}=await import('./meta-kyc-challenge.mjs'),challenge=initial.worker.metadata.participant.kycChatChallenge;
      if(challenge?.status!=='PENDING'||challenge.id!==envelope.challengeId||challenge.codeDigest!==metaKycChallengeDigest(expectedMessage.bodyParameters[2])||challenge.expiresAt!==envelope.expiresAt||Date.parse(challenge.expiresAt)<=now())throw new WorkspaceError('PARTICIPANT_ONBOARDING_CONTEXT_CHANGED',409);
     }
    }
    const consumedAuthorities=new WeakSet([authority]);
    const fence=async()=>{
     const fresh=await beforeExternal();
     if(consumedAuthorities.has(fresh))throw new WorkspaceError('PARTICIPANT_ONBOARDING_AUTHORITY_CHANGED',409);
     const next=readAuthority(fresh,phase,{environment,now:now()});consumedAuthorities.add(fresh);
     if(next.authorityDigest!==initial.authorityDigest||digest(next.binding)!==bindingDigest||digest(next.connection.metadata.ownCompanyTemplateDrafts)!==catalogDigest||digest(next.connection.metadata.ownCompanyTemplateDrafts?.[blueprintKey])!==stamp)throw new WorkspaceError('PARTICIPANT_ONBOARDING_AUTHORITY_CHANGED',409);
    };
    const marker=Object.freeze({});ownParticipantOnboardingScopes.set(marker,{capability:initial.capability,authority,readAuthority,phase,binding:structuredClone(initial.binding),bindingDigest,authorityDigest:initial.authorityDigest,definition,providerId:String(draft.providerId),matches:customerRemoteTemplateMatches,tokenDigest:customerTokenDigest(token||''),expectedMessage,sendClaimed:false,correlationId:initial.correlationId,to:initial.worker.phone.slice(1)});
    const scoped=await ownConnectionProvider({capability:initial.capability,connection:initial.connection,token,beforeExternal:fence},null,marker);
    // The returned purpose adapter has no create, OAuth or generic-send method.
    return Object.freeze({readiness:()=>scoped.readiness(),findTemplate:input=>scoped.readOwnParticipantOnboardingTemplate(input),sendTemplate:input=>scoped.sendOwnParticipantOnboardingTemplate(input)});
   },
   async readOwnParticipantOnboardingTemplate(input){return readOwnOnboardingTemplate(input);},
   async sendOwnParticipantOnboardingTemplate({token,phoneNumberId,to,message,correlationId}){
    const scope=onboardingScope();
    if(scope.sendClaimed||!scope.expectedMessage||customerTokenDigest(token||'')!==scope.tokenDigest||phoneNumberId!==scope.binding.phoneNumberId||to!==scope.to||correlationId!==scope.correlationId||digest(message)!==digest(scope.expectedMessage))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);
    await readOwnOnboardingTemplate({token,wabaId:scope.binding.wabaId,name:scope.definition.name});
    if(scope.sendClaimed||digest(message)!==digest(scope.expectedMessage))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);scope.sendClaimed=true;
    const result=await request(phoneNumberId+'/messages',{token,method:'POST',body:{messaging_product:'whatsapp',recipient_type:'individual',to,...customerTemplateMessage(scope.expectedMessage),biz_opaque_callback_data:correlationId}});
    const id=result.messages?.length===1?result.messages[0].id:null;if(!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(id||''))throw new WorkspaceError('META_CUSTOMER_SEND_UNCONFIRMED',503);return {messageId:id};
   },
   // One approved reminder, one recipient and one outbound reservation. The
   // returned adapter has no create, reply, media or generic-send method.
   async forOwnOperationalTemplate({capability,connection,token,beforeExternal,blueprintKey,to,correlationId,message}){
    if(ownCapability||pilotCapability||typeof beforeExternal!=='function'||!OWN_OPERATIONAL_TEMPLATES.includes(blueprintKey))throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
    const {buildCustomerTemplate,customerRemoteTemplateMatches}=await import('./meta-customer-templates.mjs');
    const current=ownCompanyTransportPolicy(capability,environment,now()),canonical=ownCompanyConnectionPolicy(connection,environment,now());
    if(ownCompanyCapabilityKind(capability)!=='RUNTIME'||!Object.hasOwn(connection?.metadata||{},'ownCompanyRuntime')||current.grantDigest!==canonical?.grantDigest||current.connectionId!==connection.id||current.tokenDigest!==customerTokenDigest(token||'')||connection.phoneNumberId!==current.phoneNumberId||connection.whatsappBusinessId!==current.wabaId)throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
    const definition=buildCustomerTemplate(connection,blueprintKey),draft=connection.metadata.ownCompanyTemplateDrafts?.[blueprintKey];
    if(!draft||draft.grantDigest!==canonical.grantDigest||draft.state!=='SUBMITTED'||draft.providerStatus!=='APPROVED'||draft.providerCategory!=='UTILITY'||draft.definition?.name!==definition.name||draft.definition?.contentSha256!==definition.contentSha256||!metaAssetId(String(draft.providerId||''))||!Number.isSafeInteger(draft.observationRevision)||draft.observationRevision<1)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED',409);
    customerTemplateMessage(message);
    if(message.name!==definition.name||message.language!==definition.language||message.bodyParameters.length!==1||!/^[1-9]\d{7,14}$/.test(to||'')||!/^customer_outbound_[a-f0-9]{64}$/.test(correlationId||''))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);
    const marker=Object.freeze({});ownOperationalTemplateScopes.set(marker,{capability,definition,providerId:String(draft.providerId),matches:customerRemoteTemplateMatches,tokenDigest:customerTokenDigest(token),wabaId:current.wabaId,phoneNumberId:current.phoneNumberId,to,correlationId,expectedMessage:structuredClone(message),sendClaimed:false});
    const scoped=await ownConnectionProvider({capability,connection,token,beforeExternal},null,marker);
    return Object.freeze({readiness:()=>scoped.readiness(),findTemplate:input=>scoped.readOwnOperationalTemplate(input),sendTemplate:input=>scoped.sendOwnOperationalTemplate(input)});
   },
   async readOwnOperationalTemplate(input){return readOwnOperationalTemplate(input);},
   async sendOwnOperationalTemplate({token,phoneNumberId,to,message,correlationId}){
    const scope=operationalTemplateScope();
    if(scope.sendClaimed||customerTokenDigest(token||'')!==scope.tokenDigest||phoneNumberId!==scope.phoneNumberId||to!==scope.to||correlationId!==scope.correlationId||digest(message)!==digest(scope.expectedMessage))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);
    await readOwnOperationalTemplate({token,wabaId:scope.wabaId,name:scope.definition.name});
    if(scope.sendClaimed)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID',400);scope.sendClaimed=true;
    const result=await request(phoneNumberId+'/messages',{token,method:'POST',body:{messaging_product:'whatsapp',recipient_type:'individual',to,...customerTemplateMessage(scope.expectedMessage),biz_opaque_callback_data:correlationId}});
    const id=result.messages?.length===1?result.messages[0].id:null;if(!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(id||''))throw new WorkspaceError('META_CUSTOMER_SEND_UNCONFIRMED',503);return {messageId:id};
   },
   async forOwnTemplateRecovery({capability,connection,token,beforeExternal,context,blueprintKey}){
    if(ownCapability||pilotCapability)throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
    const binding={capability,connection,token,beforeExternal};
    const definition=await authorizedTemplateDefinition({...binding,context,blueprintKey});
    const wabaId=ownCompanyTransportPolicy(capability,environment,now()).wabaId;
    const scoped=await ownConnectionProvider(binding);
    const lookup=ownRuntimeTemplateLookups.get(scoped);
    if(!lookup)throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
    return Object.freeze({async findTemplate(input){
     if(input?.token!==token||input.wabaId!==wabaId||input.name!==definition.name)throw new WorkspaceError('META_OWN_COMPANY_ASSET_REJECTED',403);
     return lookup({token,wabaId,name:definition.name});
    }});
   },
   async forOwnTemplateAdministration({capability,connection,token,beforeExternal,context,blueprintKey}){
    const definition=await authorizedTemplateDefinition({capability,connection,token,beforeExternal,context,blueprintKey});
    const administration=Object.freeze({});ownTemplateAdministrations.set(administration,{capability,definition});
    const scoped=await auditOwnCapability(capability,token,beforeExternal,administration),verified=await scoped.inspect({token,wabaId:connection.whatsappBusinessId,phoneNumberId:connection.phoneNumberId,numberMode:'DEDICATED'});
    if(verified.registered!==true||verified.platformType!=='CLOUD_API'||await scoped.inspectSubscription({token,wabaId:connection.whatsappBusinessId})!==true)throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);return scoped;
   },
   async forOwnCompany(context,{token=environment.META_OWN_COMPANY_ACCESS_TOKEN}={}){
    const capability=createOwnCompanyCapability(context,environment,now());return this.forOwnCapability({capability,token});
   },
   async forOwnCapability({capability,token}){
    ownCompanyCapabilityPolicy(capability,environment,now());return auditOwnCapability(capability,token);
   },
   ownProvenance(verified){
    const current=ownCompanyCapabilityPolicy(ownCapability,environment,now()),proof=ownInspections.get(verified);
    if(!proof||proof!==inspectedAssets||proof.capability!==ownCapability)throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
    return {version:1,mode:META_OWN_COMPANY_MODE,policyDigest:current.policyDigest,actorId:current.actorId,organizationId:current.organizationId,projectId:current.projectId,appId:current.appId,businessId:current.businessId,wabaId:current.wabaId,phoneNumberId:current.phoneNumberId,companyPhoneRevision:current.companyPhoneRevision,expiresAt:current.expiresAt,ownerVerified:true,verifiedAt:new Date(now()).toISOString()};
   },
   ownOperationalAuthority(verified){
    ownCompanyCapabilityPolicy(ownCapability,environment,now());config();const proof=ownInspections.get(verified),audit=ownAudits.get(ownAudit);
    if(!proof||proof!==inspectedAssets||proof.capability!==ownCapability||proof.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL||proof.registered!==true||proof.platformType!=='CLOUD_API'||proof.phoneCodeVerified!==true||proof.tokenDigest!==audit?.tokenDigest||proof.systemUserId!==audit.systemUserId||Date.parse(proof.checkedAt)<now()-60000)throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
    return {tokenDigest:proof.tokenDigest,systemUserId:proof.systemUserId,tokenExpiresAt:proof.tokenExpiresAt,dataAccessExpiresAt:proof.dataAccessExpiresAt,checkedAt:proof.checkedAt};
   },
  assertWorkspace(context){if(pilotCapability){const current=assertDevelopmentPilotMember(pilotCapability,context,environment,now()),stored=context.project.metadata?.metaSignup?.developmentPilot;if(stored&&stored.policyDigest!==current.policyDigest)throw new WorkspaceError('META_DEVELOPMENT_PILOT_UNAVAILABLE',403);return current;}return null;},
  pilotReference(){if(!pilotCapability)return null;const current=policy();return {mode:META_DEVELOPMENT_PILOT_MODE,policyDigest:current.policyDigest,expiresAt:current.expiresAt};},
  pilotProvenance(verified){
   if(!pilotCapability)return null;const current=policy(),proof=pilotInspections.get(verified);
   if(!proof||proof!==inspectedAssets||proof.capability!==pilotCapability||proof.policyDigest!==current.policyDigest)throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
   return {version:1,mode:META_DEVELOPMENT_PILOT_MODE,policyDigest:current.policyDigest,actorId:current.actorId,clerkUserId:current.clerkUserId,clerkOrganizationId:current.clerkOrganizationId,organizationId:current.organizationId,projectId:current.projectId,appId:current.appId,configId:current.configId,businessId:current.businessId,expiresAt:current.expiresAt,wabaId:proof.wabaId,phoneNumberId:verified.phoneNumberId,displayPhoneNumber:verified.displayPhoneNumber,ownerVerified:true,verifiedAt:new Date(now()).toISOString()};
  },
  async forWorkspace(context){
   if(pilotCapability)return this;const capability=createDevelopmentPilotCapability(context,environment,now());if(!capability||readiness!==metaCustomerReadiness)return this;
   const current=developmentPilotCapabilityPolicy(capability,environment,now()),audit=Object.freeze({});let code='META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED';
   const base=readiness(environment),credential=resolveMetaTransport(environment);
   // Independent read-only ownership auditor. Its credential is never a
   // customer transport credential and never enters an escrow or connection.
   try{
     if(credential.error)throw new WorkspaceError(credential.error==='META_TRANSPORT_NOT_CONFIGURED'?'META_DEVELOPMENT_PILOT_AUDITOR_UNAVAILABLE':'META_DEVELOPMENT_PILOT_AUDIT_CONFIGURATION_PENDING',503);
     if(!['app','secret','configuration','version','vault','callback','signupVersion'].every(key=>base.gates?.[key]===true))throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDIT_CONFIGURATION_PENDING',503);
     const auditRequest=async(path,{appToken=false,requestCode,responseCode})=>{
     developmentPilotCapabilityPolicy(capability,environment,now());const url=new URL(`https://graph.facebook.com/${base.version}/${path}`),token=appToken?base.appId+'|'+environment.META_APP_SECRET:credential.token;
     if(!appToken)url.searchParams.set('appsecret_proof',createHmac('sha256',environment.META_APP_SECRET).update(token).digest('hex'));
      let response;try{response=await fetchImpl(url,{method:'GET',headers:{Accept:'application/json',Authorization:'Bearer '+token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{throw new WorkspaceError(requestCode,503);}
      const result=await readMetaJson(response,32768).catch(()=>null);if(!response.ok)throw new WorkspaceError(requestCode,503);if(!result||typeof result!=='object'||Array.isArray(result))throw new WorkspaceError(responseCode,503);developmentPilotCapabilityPolicy(capability,environment,now());return result;
    };
     const debug=(await auditRequest('debug_token?'+new URLSearchParams({input_token:credential.token}),{appToken:true,requestCode:'META_DEVELOPMENT_PILOT_DEBUG_REQUEST_FAILED',responseCode:'META_DEVELOPMENT_PILOT_DEBUG_RESPONSE_INVALID'})).data,expiresAt=Number(debug?.expires_at);
     if(debug?.is_valid!==true)throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDITOR_INVALID',403);
     if(String(debug.app_id)!==current.appId)throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDITOR_APP_MISMATCH',403);
     if(debug.type!=='SYSTEM_USER')throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDITOR_TYPE_UNVERIFIED',403);
     if(!hasMetaCustomerRequiredScopes(debug.scopes)||!debug.scopes.includes('business_management'))throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDITOR_SCOPES_UNVERIFIED',403);
     if(typeof debug.expires_at!=='number'||!Number.isSafeInteger(expiresAt)||expiresAt<0||expiresAt&&expiresAt*1000<=now()+300000)throw new WorkspaceError('META_DEVELOPMENT_PILOT_AUDITOR_EXPIRY_UNVERIFIED',403);
     const owned=await auditRequest(current.businessId+'/owned_whatsapp_business_accounts?'+new URLSearchParams({fields:'id',limit:'100'}),{requestCode:'META_DEVELOPMENT_PILOT_BUSINESS_READ_FAILED',responseCode:'META_DEVELOPMENT_PILOT_BUSINESS_RESPONSE_INVALID'});
     if(owned.paging?.next)throw new WorkspaceError('META_DEVELOPMENT_PILOT_BUSINESS_PAGINATION_UNVERIFIED',403);
     if(!Array.isArray(owned.data)||owned.data.length>100||owned.data.some(item=>!metaAssetId(String(item?.id)))||new Set(owned.data.map(item=>String(item.id))).size!==owned.data.length)throw new WorkspaceError('META_DEVELOPMENT_PILOT_BUSINESS_RESPONSE_INVALID',403);
    pilotAudits.set(audit,{policyDigest:current.policyDigest,expiresAt:Math.min(Date.parse(current.expiresAt),now()+60000,expiresAt?expiresAt*1000:Infinity),ownedWabas:Object.freeze(owned.data.map(item=>String(item.id)))});
    }catch(error){code=error instanceof WorkspaceError&&pilotAuditCodes.has(error.code)?error.code:code;pilotAudits.set(audit,{policyDigest:current.policyDigest,expiresAt:0,code});}
   return createMetaCustomerProvider({environment,fetchImpl,now,readiness,pilotCapability:capability,pilotAudit:audit});
  },
  async diagnoseOwnConnection({capability,connection,token,beforeExternal}){
   if(ownCapability||pilotCapability||ownCompanyCapabilityKind(capability)!=='RUNTIME'||connection?.metadata?.ownCompanyRuntime?.version!==2||typeof beforeExternal!=='function')throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
   const current=ownCompanyTransportPolicy(capability,environment,now()),canonical=ownCompanyConnectionPolicy(connection,environment,now());
   if(current.connectionId!==connection.id||current.grantDigest!==canonical.grantDigest||current.tokenDigest!==customerTokenDigest(token||''))throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
   const handle=Object.freeze({}),frame={capability,connection,tokenDigest:customerTokenDigest(token),startedAt:now(),inspection:null,rejection:null};
   ownRuntimeDiagnosticFrames.set(handle,frame);
   try{
    let failure;try{await ownConnectionProvider({capability,connection,token,beforeExternal},handle);}catch(error){failure=error;}
    await beforeExternal();ownCompanyTransportPolicy(capability,environment,now());
    const observation=frame.inspection;
    // Only this inspection's internally created error is an observation.
    // A provider/adapter error with matching code/stage is never a witness.
    if(!observation||!observation.current()||failure&&(frame.rejection?.error!==failure||frame.rejection.sequence!==observation.sequence))throw failure||new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
    if(now()<observation.checkedAt||now()-frame.startedAt>=60000)throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);
    const projection=Object.freeze({version:1,kind:'OWN_COMPANY_RUNTIME_DIAGNOSTIC',readOnly:true,canManage:false,...observation.projection,observedAt:new Date(observation.checkedAt).toISOString(),checkedAt:new Date(now()).toISOString(),inspectionState:'CURRENT',operationalCheck:failure?'REJECTED':'PASSED',denialStage:failure?frame.rejection.stage:'NONE',accepted:false,roundTrip:'NOT_VERIFIED'});
    const result=Object.freeze({});ownRuntimeDiagnosticResults.set(result,{capability,connection,tokenDigest:frame.tokenDigest,startedAt:frame.startedAt,checkedAt:now(),projection});return result;
   }finally{ownRuntimeDiagnosticFrames.delete(handle);}
  },
  async forConnection({capability,connection,token,beforeExternal}){
    if(connection?.metadata&&(connection.metadata.ownCompany||Object.hasOwn(connection.metadata,'ownCompanyRuntime'))){
     return ownConnectionProvider({capability,connection,token,beforeExternal});
    }
   if(!connection?.metadata?.developmentPilot)return this;
   const current=developmentPilotCapabilityPolicy(capability,environment,now());developmentPilotConnectionPolicy(connection,environment,now());
   const scoped=await this.forWorkspace({member:{actorId:current.actorId,organizationId:current.organizationId,role:'ADMIN'},session:{userId:current.clerkUserId,organizationId:current.clerkOrganizationId,organizationRole:'org:admin'},project:{id:current.projectId,organizationId:current.organizationId}});
   await scoped.inspect({token,wabaId:connection.whatsappBusinessId,phoneNumberId:connection.phoneNumberId,numberMode:'DEDICATED',inspectionPhase:META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL});return scoped;
  },
  async verifyTransferGrant({token,wabaId,phoneNumberId}){
    config(true);if(readiness!==metaCustomerReadiness||ownCapability||pilotCapability)throw new WorkspaceError('COMPANY_TRANSFER_PROVIDER_GRANT_REJECTED',403);
    const verification=await this.inspect({token,wabaId,phoneNumberId,numberMode:'DEDICATED',inspectionPhase:META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL});
    const inventory=transferInventoryProofs.get(verification);
    if(!inventory||inventory.complete!==true||inventory.phoneIds.length!==1||inventory.phoneIds[0]!==phoneNumberId||verification.registered!==true||verification.isOnBizApp!==false||verification.platformType!=='CLOUD_API')throw new WorkspaceError('COMPANY_TRANSFER_WABA_SCOPE_REJECTED',409);
    const subscribed=await this.inspectSubscription({token,wabaId});if(!subscribed)throw new WorkspaceError('COMPANY_TRANSFER_SUBSCRIPTION_REQUIRED',409);
    return {token,wabaId,phoneNumberId,inventory:[...inventory.phoneIds],checkedAt:new Date(now()).toISOString(),verification:{...verification,displayPhoneNumber:normalizeCompanyPhone(verification.displayPhoneNumber,true)},subscribed};
   },
   async exchangeTransferGrant({code,wabaId,phoneNumberId}){
    config(true);if(readiness!==metaCustomerReadiness||ownCapability||pilotCapability)throw new WorkspaceError('COMPANY_TRANSFER_PROVIDER_GRANT_REJECTED',403);
    const token=await this.exchange(code);return {...await this.verifyTransferGrant({token,wabaId,phoneNumberId}),origin:'fresh-customer-oauth'};
   },
   async exchange(code){
   const ready=config(true),query=new URLSearchParams({client_id:ready.appId,client_secret:environment.META_APP_SECRET,code});
   const result=await request('oauth/access_token?'+query);
   if(typeof result.access_token!=='string'||result.access_token.length<20||result.access_token.length>4096)throw new WorkspaceError('META_CUSTOMER_EXCHANGE_UNCONFIRMED',503);return result.access_token;
  },
  async inspect({token,wabaId,phoneNumberId,numberMode='DEDICATED',expectedPhoneE164,inspectionPhase=META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL}){
   // A new inspection, including a failed one, supersedes this instance's
   // previous authorization. Provisioning evidence cannot authorize replies.
   const sequence=++inspectionSequence;inspectedAssets=null;
   if(!Object.values(META_CUSTOMER_INSPECTION_PHASE).includes(inspectionPhase))throw new WorkspaceError('META_CUSTOMER_INSPECTION_PHASE_INVALID');
   pilotAdapter('inspect');if(pilotCapability&&(numberMode!=='DEDICATED'||!pilotAudits.get(pilotAudit)?.ownedWabas?.includes(wabaId)))throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
    const ownPolicy=ownCapability?ownCompanyTransportPolicy(ownCapability,environment,now()):null;
    if(ownPolicy&&(numberMode!=='DEDICATED'||wabaId!==ownPolicy.wabaId||phoneNumberId!==ownPolicy.phoneNumberId))throw new WorkspaceError('META_OWN_COMPANY_ASSET_REJECTED',403);
    if(ownPolicy&&customerTokenDigest(token||'')!==ownAudits.get(ownAudit)?.tokenDigest)throw new WorkspaceError('META_OWN_COMPANY_CREDENTIAL_REJECTED',403);
    const operation=ownTransportInspections.get(ownAudit),transportInspection=operation?.active===true&&operation.claimed===false&&operation.purpose==='TRANSPORT_OP'&&operation.capability===ownCapability&&operation.connectionId===ownPolicy?.connectionId&&operation.grantDigest===ownPolicy?.grantDigest&&operation.tokenDigest===customerTokenDigest(token||'')&&operation.wabaId===wabaId&&operation.phoneNumberId===phoneNumberId&&ownTemplateAdministration===null&&numberMode==='DEDICATED'&&inspectionPhase===META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL;
    if(transportInspection)operation.claimed=true;
   const customerBusinessApp=numberMode==='BUSINESS_APP'&&!ownCapability&&!pilotCapability&&readiness===metaCustomerReadiness,hasExpectedPhone=customerBusinessApp&&expectedPhoneE164!=null;
   if(customerBusinessApp&&(!metaAssetId(wabaId)||phoneNumberId!=null&&!metaAssetId(phoneNumberId)))throw new WorkspaceError('META_CUSTOMER_PHONE_SELECTION_REQUIRED',409);
   if(hasExpectedPhone){try{if(normalizeCompanyPhone(expectedPhoneE164,true)!==expectedPhoneE164)throw new Error();}catch{throw new WorkspaceError('META_CUSTOMER_COMPANY_PHONE_UNCONFIRMED',409);}}
   const ready=config();const result=await request('debug_token?'+new URLSearchParams({input_token:token}),{token:ready.appId+'|'+environment.META_APP_SECRET,appToken:true});
   const data=result.data;
   if(data?.is_valid!==true||String(data.app_id)!==ready.appId||!hasMetaCustomerRequiredScopes(data.scopes))throw new WorkspaceError('META_CUSTOMER_TOKEN_SCOPE_REJECTED',403);
   const expiresAt=Number(data.expires_at);if(pilotCapability&&typeof data.expires_at!=='number'||!Number.isSafeInteger(expiresAt)||expiresAt<0||expiresAt&&expiresAt*1000<=now()+300000)throw new WorkspaceError('META_CUSTOMER_TOKEN_EXPIRED',409);
    if(ownPolicy&&(!ownTokenVerified(data,ownPolicy,now())||String(data.user_id)!==ownAudits.get(ownAudit)?.systemUserId||ownCompanyCapabilityKind(ownCapability)==='RUNTIME'&&!ownRuntimeTokenMatches(data,ownPolicy)))throw new WorkspaceError('META_OWN_COMPANY_TOKEN_REJECTED',403);
   const scopes=data.granular_scopes;
    if(!ownPolicy&&(!Array.isArray(scopes)||!scopes.some(scope=>scope.scope==='whatsapp_business_management'&&Array.isArray(scope.target_ids)&&scope.target_ids.map(String).includes(wabaId))))throw new WorkspaceError('META_CUSTOMER_WABA_SCOPE_REJECTED',403);
   const phones=customerBusinessApp?{data:await customerBusinessAppPhones(wabaId,token)}:await request(wabaId+'/phone_numbers?'+new URLSearchParams({fields:customerPhoneFields,limit:'100'}),{token});
   if(!Array.isArray(phones.data)||phones.paging?.next)throw new WorkspaceError('META_CUSTOMER_PHONE_SELECTION_REQUIRED',409);
    if(ownPolicy&&(phones.data.length>100||phones.data.some(phone=>!metaAssetId(String(phone?.id)))||new Set(phones.data.map(phone=>String(phone.id))).size!==phones.data.length))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
   const eligible=numberMode==='BUSINESS_APP'?phones.data.filter(item=>item.is_on_biz_app===true&&item.platform_type==='CLOUD_API'):phones.data;
   let phone;
   if(hasExpectedPhone){
    const matches=eligible.filter(item=>{let normalized;try{normalized=normalizeCompanyPhone(item.display_phone_number,true);}catch{throw new WorkspaceError('META_CUSTOMER_COMPANY_PHONE_UNCONFIRMED',409);}return normalized===expectedPhoneE164;});
    if(phoneNumberId){phone=eligible.find(item=>item.id===phoneNumberId);if(phone&&!matches.includes(phone))throw new WorkspaceError('META_CUSTOMER_COMPANY_PHONE_MISMATCH',409);}
    else{if(matches.length>1)throw new WorkspaceError('META_CUSTOMER_PHONE_SELECTION_REQUIRED',409);if(!matches.length)throw new WorkspaceError('META_CUSTOMER_COMPANY_PHONE_MISMATCH',409);phone=matches[0];}
   }else phone=phoneNumberId?eligible.find(item=>String(item.id)===phoneNumberId):numberMode==='BUSINESS_APP'&&eligible.length===1?eligible[0]:null;
   if(!phone||!metaAssetId(String(phone.id)))throw new WorkspaceError(numberMode==='BUSINESS_APP'?'META_CUSTOMER_COEXISTENCE_PHONE_REQUIRED':'META_CUSTOMER_PHONE_WABA_MISMATCH',403);
   if(ownPolicy)captureOwnRuntimePhone(phone,ownPolicy,token,sequence);
   // An expired ownership code does not unregister an already connected number.
   // Continue every original mode/display/subscription/fence check; this never
   // grants setup authority or changes the internal phoneCodeVerified fact.
   const registeredExpired=phone.code_verification_status==='EXPIRED'&&phone.status==='CONNECTED'&&phone.platform_type==='CLOUD_API'&&phone.is_on_biz_app===false;
   const registeredExpiredTransport=transportInspection&&operation.active&&registeredExpired;
   // The same holds for the company's template catalogue: Meta lets the code
   // lapse on a number that stays connected and serving, and asks for no new
   // code to manage its templates. NOT_VERIFIED, a number that is not
   // connected, another platform or the Business app remain refused, and the
   // owner, asset, display, subscription and fence checks are unchanged.
   const registeredExpiredAdministration=ownTemplateAdministration!==null&&numberMode==='DEDICATED'&&inspectionPhase===META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL&&registeredExpired;
   if(ownCompanyCapabilityKind(ownCapability)==='RUNTIME'&&phone.code_verification_status!=='VERIFIED'&&!registeredExpiredTransport&&!registeredExpiredAdministration){rejectOwnPhone('VERIFICATION_STATUS',sequence);}
   if(numberMode==='BUSINESS_APP'&&!customerBusinessApp&&eligible.length!==1)throw new WorkspaceError('META_CUSTOMER_PHONE_SELECTION_REQUIRED',409);
   if(pilotCapability&&(phone.is_on_biz_app!==false||!['CLOUD_API','NOT_APPLICABLE'].includes(phone.platform_type)||phone.platform_type==='NOT_APPLICABLE'&&phone.status==='CONNECTED'||inspectionPhase===META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL&&(phone.platform_type!=='CLOUD_API'||phone.status!=='CONNECTED')))throw new WorkspaceError('META_DEVELOPMENT_PILOT_DEDICATED_UNVERIFIED',403);
   // Phone verification is not the Cloud API registration signal.
   if(pilotCapability&&!developmentPilotPhoneMatches(policy(),phone.display_phone_number))throw new WorkspaceError('META_DEVELOPMENT_PILOT_PHONE_REJECTED',403);
   let verificationExpiresAt=expiresAt?new Date(expiresAt*1000).toISOString():null;
   if(ownPolicy&&expiresAt===0){
    const dataAccessEnd=data.data_access_expires_at===0?Infinity:data.data_access_expires_at*1000;
    verificationExpiresAt=new Date(Math.min(Date.parse(ownPolicy.localGrantUntil),dataAccessEnd)).toISOString();
   }
   const verified={expiresAt:verificationExpiresAt,scopes:[...META_CUSTOMER_REQUIRED_SCOPES],
    phoneNumberId:String(phone.id),isOnBizApp:readiness===metaCustomerReadiness?(typeof phone.is_on_biz_app==='boolean'?phone.is_on_biz_app:null):phone.is_on_biz_app===true,platformType:phone.platform_type||null,
    phoneStatus:typeof phone.status==='string'?phone.status:'UNKNOWN',registered:numberMode==='BUSINESS_APP'?phone.is_on_biz_app===true&&phone.platform_type==='CLOUD_API':phone.status==='CONNECTED'&&(readiness!==metaCustomerReadiness||phone.platform_type==='CLOUD_API'),
    displayPhoneNumber:typeof phone.display_phone_number==='string'?phone.display_phone_number.slice(0,64):null,
    verifiedBusinessName:typeof phone.verified_name==='string'?phone.verified_name.slice(0,160):null};
   if(readiness===metaCustomerReadiness)assertMetaCustomerPhoneMode(verified,numberMode);
   if(readiness===metaCustomerReadiness&&!ownCapability&&!pilotCapability)transferInventoryProofs.set(verified,Object.freeze({complete:!phones.paging?.next,phoneIds:Object.freeze(phones.data.map(item=>String(item.id)))}));
    if(ownPolicy){if(sequence!==inspectionSequence){rejectOwnPhone('INSPECTION_SUPERSEDED',sequence);}if(normalizeCompanyPhone(verified.displayPhoneNumber,true)!==ownPolicy.expectedPhoneE164){rejectOwnPhone('DISPLAY_PHONE_MATCH',sequence);}inspectedAssets=Object.freeze({capability:ownCapability,wabaId,phoneNumberId,inspectionPhase,registered:verified.registered,platformType:verified.platformType,phoneCodeVerified:phone.code_verification_status==='VERIFIED'||ownRegisteredCodeExpired(phone,inspectionPhase),tokenDigest:customerTokenDigest(token),systemUserId:String(data.user_id),tokenExpiresAt:ownTokenExpiry(data),dataAccessExpiresAt:ownDataAccessExpiry(data),checkedAt:new Date(now()).toISOString()});ownInspections.set(verified,inspectedAssets);}
   if(!pilotCapability&&ownCompanyCapabilityKind(ownCapability)!=='RUNTIME'&&readiness===metaCustomerReadiness)registrationProofs.set(verified,{tokenDigest:customerTokenDigest(token),wabaId,phoneNumberId:verified.phoneNumberId,numberMode,inspectionPhase,expiresAt:now()+60000});
   if(pilotCapability){if(sequence!==inspectionSequence)throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);inspectedAssets=Object.freeze({capability:pilotCapability,policyDigest:policy().policyDigest,wabaId,phoneNumberId:verified.phoneNumberId,inspectionPhase,registered:verified.registered,platformType:verified.platformType});pilotInspections.set(verified,inspectedAssets);}return verified;
  },
  async subscribe({token,wabaId,beforeExternal}){
   pilotAdapter('subscribe');if(pilotCapability&&inspectedAssets?.wabaId!==wabaId)throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
    if(ownCapability&&inspectedAssets?.wabaId!==wabaId)throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
   await request(wabaId+'/subscribed_apps',{token,method:'POST',body:{override_callback_uri:'https://obrasaas.com/api/meta/customer-callback',verify_token:environment.META_CUSTOMER_VERIFY_TOKEN},beforeExternal});
   const subscriptions=await request(wabaId+'/subscribed_apps',{token});
   if(!subscriptions.data?.some(entry=>String(entry.whatsapp_business_api_data?.id??entry.app_id??entry.id)===config().appId))throw new WorkspaceError('META_CUSTOMER_SUBSCRIPTION_UNCONFIRMED',503);
   return true;
  },
  async inspectSubscription({token,wabaId}){
    if(ownCapability&&inspectedAssets?.wabaId!==wabaId)throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
   if(pilotCapability&&inspectedAssets?.wabaId!==wabaId)throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
   if(!metaAssetId(wabaId))throw new WorkspaceError('META_CUSTOMER_WABA_SCOPE_REJECTED',403);
   const subscriptions=await request(wabaId+'/subscribed_apps',{token});
   return subscriptions.data?.some(entry=>String(entry.whatsapp_business_api_data?.id??entry.app_id??entry.id)===config().appId)===true;
  },
  async register({token,phoneNumberId,pin,inspection,beforeExternal}){
   pilotAdapter('register');if(pilotCapability&&(inspectedAssets?.phoneNumberId!==phoneNumberId||inspectedAssets.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.PRE_REGISTRATION||inspectedAssets.registered!==false))throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
   if(!metaAssetId(phoneNumberId)||!/^\d{6}$/.test(pin||''))throw new WorkspaceError('META_CUSTOMER_REGISTRATION_INPUT_INVALID');
   // A stored mode or a copied inspection cannot authorize a destructive POST.
   // Re-read immediately before dispatch; a number may have changed after the
   // durable reservation. Already registered Cloud API numbers are preserved.
   if(!pilotCapability&&readiness===metaCustomerReadiness)try{
    const proof=inspection&&registrationProofs.get(inspection);
    if(!proof||proof.numberMode!=='DEDICATED'||proof.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.PRE_REGISTRATION||proof.phoneNumberId!==phoneNumberId||proof.tokenDigest!==customerTokenDigest(token)||proof.expiresAt<=now()||inspection.registered!==false)throw new WorkspaceError('META_CUSTOMER_REGISTRATION_INSPECTION_REQUIRED',409);
    registrationProofs.delete(inspection);
    const fresh=await this.inspect({token,wabaId:proof.wabaId,phoneNumberId,numberMode:'DEDICATED',inspectionPhase:META_CUSTOMER_INSPECTION_PHASE.PRE_REGISTRATION});
    registrationProofs.delete(fresh);if(fresh.registered)return true;
   }catch(error){throw Object.assign(error,{registrationDispatched:false});}
   const result=await request(phoneNumberId+'/register',{token,method:'POST',body:{messaging_product:'whatsapp',pin},beforeExternal});
   if(result.success!==true)throw new WorkspaceError('META_CUSTOMER_REGISTRATION_UNCONFIRMED',503);return true;
  },
  async syncAppData({token,phoneNumberId,syncType,beforeExternal,finalBeforeExternal}){
   pilotAdapter('coexistence');
   if(!readiness(environment).flows?.BUSINESS_APP?.available)throw new WorkspaceError('META_CUSTOMER_COEXISTENCE_CONFIGURATION_PENDING',503);
   if(!metaAssetId(phoneNumberId)||!['smb_app_state_sync','history'].includes(syncType)||beforeExternal!==undefined&&typeof beforeExternal!=='function'||finalBeforeExternal!==undefined&&typeof finalBeforeExternal!=='function')throw new WorkspaceError('META_CUSTOMER_SYNC_INPUT_INVALID');
   const result=await request(phoneNumberId+'/smb_app_data',{token,method:'POST',body:{messaging_product:'whatsapp',sync_type:syncType},beforeExternal,finalBeforeExternal});
   if(typeof result.request_id!=='string'||!result.request_id.length||result.request_id.length>200||/[\s\u0000-\u001f]/.test(result.request_id))throw new WorkspaceError('META_CUSTOMER_SYNC_UNCONFIRMED',503);
   return {requestId:result.request_id};
  },
  async templates({token,wabaId}){
   pilotAdapter('templates');
   if(ownCapability)throw new WorkspaceError('META_OWN_COMPANY_ADAPTER_UNAVAILABLE',409);
   const templates=[];let path=wabaId+'/message_templates?fields=id,name,status,language,category&limit=100';
   for(let page=0;page<10;page++){
    const result=await request(path,{token});if(!Array.isArray(result.data))throw new WorkspaceError('META_CUSTOMER_CATALOG_UNCONFIRMED',503);
    for(const entry of result.data){if(!metaAssetId(String(entry.id))||!/^[a-z0-9_]{1,512}$/.test(entry.name||'')||typeof entry.status!=='string'||typeof entry.language!=='string')throw new WorkspaceError('META_CUSTOMER_CATALOG_UNCONFIRMED',503);
     templates.push({id:String(entry.id),name:entry.name,status:entry.status,language:entry.language,category:entry.category||null});}
    if(!result.paging?.next)return {wabaId,items:templates,complete:true,observedAt:new Date(now()).toISOString()};
    const cursor=result.paging.cursors?.after;if(typeof cursor!=='string'||cursor.length>2048)throw new WorkspaceError('META_CUSTOMER_CATALOG_UNCONFIRMED',503);
    path=wabaId+'/message_templates?'+new URLSearchParams({fields:'id,name,status,language,category',limit:'100',after:cursor});
   }
   throw new WorkspaceError('META_CUSTOMER_CATALOG_TRUNCATED',409);
  },
  async findTemplate({token,wabaId,name}){
   pilotAdapter('templates');
   ownTemplateDefinition(wabaId,name);
   return lookupTemplateByName({token,wabaId,name});
  },
  async createTemplate({token,wabaId,definition}){
   pilotAdapter('template-create');ownTemplateDefinition(wabaId,definition?.name,definition);
   const result=await request(wabaId+'/message_templates',{token,method:'POST',body:{name:definition.name,language:definition.language,category:definition.category,components:definition.components}});
   if(!metaAssetId(String(result.id)))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_SUBMISSION_UNCONFIRMED',503);
   // Re-read the exact owned content; POST acceptance is not template approval.
   return result;
  },
  async isPilotIdentityGuidePublished({token}){
   if(ownCompanyCapabilityKind(ownCapability)!=='RUNTIME')return false;
   const scope=ownCompanyTransportPolicy(ownCapability,environment,now());
   if(!pilotGuideEnabled(scope,environment)||inspectedAssets?.phoneNumberId!==scope.phoneNumberId||inspectedAssets?.registered!==true)return false;
   return verifyPublishedGuide({getGraph:path=>request(path,{token}),fetchImpl,checkBoundary:ownBoundary,appId:scope.appId});
  },
  async sendReply({token,phoneNumberId,to,message,correlationId,replyTo,beforeExternal,finalBeforeExternal}){
   pilotAdapter('reply');if(pilotCapability&&(inspectedAssets?.phoneNumberId!==phoneNumberId||inspectedAssets.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL||inspectedAssets.registered!==true||inspectedAssets.platformType!=='CLOUD_API'))throw new WorkspaceError('META_DEVELOPMENT_PILOT_OWNER_UNVERIFIED',403);
    if(ownCapability&&(inspectedAssets?.phoneNumberId!==phoneNumberId||inspectedAssets.inspectionPhase!==META_CUSTOMER_INSPECTION_PHASE.OPERATIONAL||inspectedAssets.registered!==true||inspectedAssets.platformType!=='CLOUD_API'))throw new WorkspaceError('META_OWN_COMPANY_OWNER_UNVERIFIED',403);
   if(!metaAssetId(phoneNumberId)||!/^[1-9]\d{7,14}$/.test(to||'')||!/^customer_outbound_[a-f0-9]{64}$/.test(correlationId||'')||!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(replyTo||'')||finalBeforeExternal!==undefined&&typeof finalBeforeExternal!=='function')throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID');
   if(message?.type==='pilot_identity_guide'){
    if(ownCompanyCapabilityKind(ownCapability)!=='RUNTIME')throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID',403);
    const scope=ownCompanyTransportPolicy(ownCapability,environment,now());
    if(scope.phoneNumberId!==phoneNumberId)throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID',403);
    assertGuideDestination(scope,to,message,correlationId,environment);
    if(!await this.isPilotIdentityGuidePublished({token}))throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID',409);
   }
   const result=await request(phoneNumberId+'/messages',{token,method:'POST',body:{messaging_product:'whatsapp',recipient_type:'individual',to,...customerReplyMessage(message),context:{message_id:replyTo},biz_opaque_callback_data:correlationId},beforeExternal,finalBeforeExternal});
   const id=result.messages?.length===1?result.messages[0].id:null;
   if(!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(id||''))throw new WorkspaceError('META_CUSTOMER_SEND_UNCONFIRMED',503);
   return {messageId:id};
  },
  async sendTemplate({token,phoneNumberId,to,message,correlationId}){
   pilotAdapter('template-send');
   if(!metaAssetId(phoneNumberId)||!/^[1-9]\d{7,14}$/.test(to||'')||!/^customer_outbound_[a-f0-9]{64}$/.test(correlationId||''))throw new WorkspaceError('META_CUSTOMER_TEMPLATE_MESSAGE_INVALID');
   const result=await request(phoneNumberId+'/messages',{token,method:'POST',body:{messaging_product:'whatsapp',recipient_type:'individual',to,...customerTemplateMessage(message),biz_opaque_callback_data:correlationId}});
   const id=result.messages?.length===1?result.messages[0].id:null;
   if(!/^wamid\.[A-Za-z0-9+/_=-]{8,1024}$/.test(id||''))throw new WorkspaceError('META_CUSTOMER_SEND_UNCONFIRMED',503);
   return {messageId:id};
  },
  async downloadMedia(input){return downloadScopedMedia(input,mediaTypes,3*1024*1024);},
  // Dedicated source download only; consent, actor and worksite authorization
  // belong to the caller's canonical plan-import bridge, never a MIME flag.
  async downloadPlanSource(input){return downloadScopedMedia(input,planSourceTypes,2*1024*1024);},
 };
 // Only an internally audited operational connection can provide the private GET.
 // The ordinary transport and the recovery adapter expose disjoint capabilities.
 if(ownTransportInspections.has(ownAudit))ownRuntimeTemplateLookups.set(api,lookupTemplateByName);
 return api;
}
