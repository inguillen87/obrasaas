import {EMPLOYEE_INTAKE_ACTIONS,readEmployeeIntake,saveEmployeeIntake,employeeIntakeOutcome,employeeIntakeAcceptedPermissions} from './meta-employee-intake.mjs';
import {participantIdentityOperation} from './workspace-store.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {joinCanonicalInvitedAccount as joinIdentity} from './canonical-invited-account.mjs';
import {WorkspaceError,workspaceId,operationId,digest,requireWorkspaceIdentity,WORKSPACE_ROLES} from './workspace-policy.mjs';
import {participantManager,participantCommand,participantContext,participantKycInput,participantReceiptId,PARTICIPANT_NOTICE,PARTICIPANT_NOTICE_VERSION,PARTICIPANT_OCR_NOTICE,PARTICIPANT_OCR_NOTICE_VERSION,PARTICIPANT_BIOMETRIC_NOTICE,PARTICIPANT_BIOMETRIC_NOTICE_VERSION,assertOwnParticipant,participantKeys,OFFICE_ROLES} from './participant-policy.mjs';
import {participantKycImageSet,participantKycHasDocumentBack,participantKycReceiptHasDocumentBack,participantKycDocumentBackReceipt,participantKycHistoricalBackReceipt,PARTICIPANT_DOCUMENT_BACK_NOTICE,PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256} from './participant-kyc-image-set.mjs';
import {invalidateWorkerChannelIdentity} from './worker-channel-identity.mjs';
import {PRIVATE_BANK_ACTIONS} from './participant-bank-format.mjs';
import {PRIVATE_BANK_RECEIPT_KIND,readPrivateBankAccount,privateBankStatus,savePrivateBankAccount} from './participant-bank-account.mjs';
import {normalizeDniExtraction} from './pilot-media.mjs';
import {adoptParticipantChannelKyc} from './participant-channel-kyc.mjs';
import {preparePendingCompanyKycAcceptance,lockPendingCompanyKycAcceptanceProjects,bindPendingCompanyKycAcceptance,fencePendingCompanyKycAcceptance} from './company-channel-kyc.mjs';
import {cancelParticipantKycChat,publicParticipantKycChat} from './participant-kyc-chat-closure.mjs';
import {publicParticipantKycChatAttempt} from './participant-kyc-chat-attempt.mjs';
import {authorizeParticipantOnboarding} from './participant-onboarding-intent.mjs';
import {PARTICIPANT_ONBOARDING_NOTICE,PARTICIPANT_ONBOARDING_NOTICE_VERSION,PARTICIPANT_ONBOARDING_NOTICE_SHA256,publicParticipantOnboarding,participantOnboardingCapabilities,queueParticipantOnboardingIdentity,revokeParticipantOnboardingPhases} from './participant-onboarding-policy.mjs';
import {readParticipantOnboardingStatuses} from './participant-onboarding-delivery.mjs';
import {lockPersonWorksiteJourney,assertPersonWorksiteJourney} from './person-worksite-journey.mjs';
import {PARTICIPANT_ACCOUNT_PAGE_SIZE,participantAccountRequest,participantAccountCursor,parseParticipantAccountCursor,participantAccountSearchPredicate} from './participant-account-discovery.mjs';
import {VERIFIED_OFFICE_ACTION,participantVerifiedOfficeRequest,assertVerifiedOfficeIssuer,participantVerifiedOfficeProof,assertNewVerifiedOfficeTarget,createNewVerifiedOfficeAccount,participantOfficeAssignmentRequestDigest,participantOfficeAssignmentReceipt} from './participant-verified-office.mjs';
import {enqueueParticipantPreanalysis,publicParticipantPreanalysisIssues,publicParticipantPreanalysisFields} from './participant-kyc-preanalysis-policy.mjs';
import {createParticipantFacialPrecommitCoordinator} from './participant-facial-precommit.mjs';
import {participantKycUploadGuarded} from './participant-channel-kyc.mjs';
import {participantOcrNotice,participantBiometricNotice,PARTICIPANT_AUTO_OCR_NOTICE_VERSION,PARTICIPANT_AUTO_BIOMETRIC_NOTICE_VERSION,PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION} from './participant-analysis-consent.mjs';
import {createParticipantCivilStore} from './participant-civil-store.mjs';
import {CIVIL_ACTIONS,civilParticipantCommand} from './participant-civil-policy.mjs';
const columns=`id,name,active,metadata,to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US') AS revision`;
const id=prefix=>prefix+'_'+randomUUID().replaceAll('-','');
const metadata=row=>row.metadata&&typeof row.metadata==='object'&&!Array.isArray(row.metadata)?structuredClone(row.metadata):{};
const onboardingNotice=Object.freeze({version:PARTICIPANT_ONBOARDING_NOTICE_VERSION,sha256:PARTICIPANT_ONBOARDING_NOTICE_SHA256,text:PARTICIPANT_ONBOARDING_NOTICE});
function publicParticipant(row,own=false,reviewer=false,chat=undefined,onboarding=undefined){const p=row.metadata?.participant,k=p?.kyc,processing=k?.processing,reviewFields=publicParticipantPreanalysisFields(processing,{reviewer,own});return {...(onboarding||{}),...(p?.onboardingConsent?{onboardingDelivery:publicParticipantOnboarding(p)}:{}),id:row.id,name:row.name,active:row.active,revision:row.revision,status:p?.status||'NOT_INVITED',self:own,accountLinked:Boolean(p?.clerkUserId),canManageFieldPermissions:reviewer&&!own&&row.active===true&&p?.version===1&&p.status==='ACTIVE'&&/^user_[A-Za-z0-9]+$/.test(p.clerkUserId||''),...(chat!==undefined?{kycChatChallenge:chat}:p?.kycChatChallenge?{}:{kycChatChallenge:null}),invitation:p?.invitation?{id:p.invitation.id,state:p.invitation.state,email:own?undefined:p.invitation.email,expiresAt:p.invitation.expiresAt,expired:Date.parse(p.invitation.expiresAt)<Date.now()}:null,kyc:{status:k?.status||'NOT_SUBMITTED',submissionId:k?.submissionId||null,submittedAt:k?.submittedAt||null,review:k?.review?{decision:k.review.decision,reason:k.review.reason,recordedAt:k.review.recordedAt}:null,ocrConsent:{allowed:k?.ocrConsent?.allowed===true,noticeVersion:k?.ocrConsent?.noticeVersion||null},biometricConsent:{allowed:k?.biometricConsent?.allowed===true,noticeVersion:k?.biometricConsent?.noticeVersion||null},...(k?.documentBackConsent!==undefined?{documentBackConsent:{allowed:participantKycImageSet(k),noticeVersion:k.documentBackConsent?.noticeVersion||null,noticeSha256:k.documentBackConsent?.noticeSha256||null}}:{}),processing:processing?{...(processing.automatic===true?{automatic:true,issueCodes:publicParticipantPreanalysisIssues(processing)}:{}),status:processing.status,code:processing.code||null,expiresAt:processing.status==='RUNNING'?processing.expiresAt:null,requiresHumanReview:true,...(reviewFields?{fields:reviewFields}:{}),...(reviewer&&processing.biometrics?{biometrics:processing.biometrics}:{})}:null,images:Array.isArray(k?.images)?k.images.map(image=>({id:image.id,kind:image.kind,contentType:image.contentType,bytes:image.bytes})):[]},permissions:p?.status==='ACTIVE'?p.permissions:{attendance:false,report:false},identityCertified:false,whatsAppAccessGranted:false};}
async function worker(client,projectId,workerId,lock=false){const row=(await client.query(`SELECT ${columns} FROM public."Worker" WHERE id=$1 AND "projectId"=$2 ${lock?'FOR UPDATE':''}`,[workerId,projectId])).rows[0];if(!row)throw new WorkspaceError('PARTICIPANT_UNAVAILABLE',404);return row;}
async function writeWorker(client,projectId,row,value){await client.query(`UPDATE public."Worker" SET metadata=$3::jsonb,"updatedAt"=clock_timestamp() WHERE id=$1 AND "projectId"=$2`,[row.id,projectId,JSON.stringify(value)]);return worker(client,projectId,row.id);}
const accountColumns=`tm.id AS "membershipId",tm."userId",u."clerkUserId",u."primaryEmail" AS email,COALESCE(u."fullName",u."primaryEmail") AS name,tm."tenantRole"::text AS role,tm."clerkRole",tm.status::text AS status,to_char(tm."updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US') AS revision`;
function publicAccount(row,actorId){return {membershipId:row.membershipId,name:row.name||'Cuenta de la empresa',email:row.email,role:row.role,roleLabel:OFFICE_ROLES[row.role]?.label||WORKSPACE_ROLES[row.role],roleScope:OFFICE_ROLES[row.role]?.scope||'Administra la empresa. Este acceso protegido no se modifica desde esta sección.',revision:row.revision,status:row.status,self:row.userId===actorId,canChangeRole:row.status==='ACTIVE'&&row.role!=='ADMIN'&&row.clerkRole!=='org:admin'&&row.userId!==actorId};}
async function account(client,organizationId,membershipId,lock=false){const row=(await client.query(`SELECT ${accountColumns} FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm.id=$1 AND tm."organizationId"=$2 ${lock?'FOR UPDATE OF tm':''}`,[membershipId,organizationId])).rows[0];if(!row)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);return row;}
async function accountPage(client,member,context,scope,request){
 const {query,afterAccount,accountId}=request,anchor=parseParticipantAccountCursor(afterAccount,member,context,scope,query);
 const visible=`tm."organizationId"=$1 AND tm.status='ACTIVE' AND ${participantAccountSearchPredicate('$2')}`;
 if(anchor){
  const rows=(await client.query(`SELECT ${accountColumns} FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE ${visible} AND tm.id=$3`,[member.organizationId,query,anchor.membershipId])).rows;
  if(rows.length!==1||rows[0].revision!==anchor.revision)throw new WorkspaceError('PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE',404);
 }
 const rows=(await client.query(`SELECT ${accountColumns} FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE ${visible} AND ($3::text IS NULL OR tm.id>$3) AND ($4::text IS NULL OR tm.id=$4) ORDER BY tm.id LIMIT ${PARTICIPANT_ACCOUNT_PAGE_SIZE+1}`,[member.organizationId,query,anchor?.membershipId||null,accountId])).rows;
 if(accountId&&rows.length!==1)throw new WorkspaceError('PARTICIPANT_ACCOUNT_UNAVAILABLE',404);
 if(rows.length>PARTICIPANT_ACCOUNT_PAGE_SIZE+1||rows.some((row,index)=>!workspaceId(row.membershipId)||!Object.hasOwn(WORKSPACE_ROLES,row.role)||row.status!=='ACTIVE'||typeof row.revision!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}$/.test(row.revision)||rows.slice(0,index).some(previous=>previous.membershipId===row.membershipId)))throw new WorkspaceError('PARTICIPANT_ACCOUNT_RESULT_INVALID',503);
 return {accountQuery:query,accountId,existingAccounts:rows.slice(0,PARTICIPANT_ACCOUNT_PAGE_SIZE).map(row=>publicAccount(row,member.actorId)),existingAccountsTruncated:rows.length>PARTICIPANT_ACCOUNT_PAGE_SIZE,nextAccountCursor:rows.length>PARTICIPANT_ACCOUNT_PAGE_SIZE?participantAccountCursor(rows[PARTICIPANT_ACCOUNT_PAGE_SIZE-1],member,context,scope,query):null};
}
async function receipt(client,member,key){return (await client.query(`SELECT id,"organizationId","entityType","entityId",metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND action='participant.operation.recorded'`,[key,member.organizationId,member.actorId])).rows[0];}
async function record(client,member,key,projectId,entityId,requestDigest,details,entityType='Worker'){await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'participant.operation.recorded',$4,$5,$6::jsonb)`,[key,member.organizationId,member.actorId,entityType,entityId,JSON.stringify({version:1,projectId,requestDigest,...details})]);}
async function currentOutcome(client,projectId,found,replayed,actorId){if(found?.metadata?.projectId!==projectId)throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);const value={saved:true,replayed,receiptId:found.id};if(found.entityType==='TenantMembership'&&found.metadata.kind==='OFFICE_ROLE_CHANGED')return {...value,account:publicAccount(await account(client,found.organizationId,found.entityId),actorId)};return {...value,participant:publicParticipant(await worker(client,projectId,found.entityId))};}
async function preparedKycChatChallengeId(client,member,projectId,found){
 const m=found?.metadata;if(!/^meta_kyc_challenge_[a-f0-9]{64}$/.test(m?.challengeReceiptId||''))return undefined;
 const rows=(await client.query(`SELECT metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND "entityType"='Worker' AND "entityId"=$4 AND action='participant.kyc_chat.prepared'`,[m.challengeReceiptId,member.organizationId,member.actorId,found.entityId])).rows,p=rows[0]?.metadata;
 if(rows.length!==1||p?.version!==1||p.projectId!==projectId||p.expiresAt!==m.expiresAt||!/^kyc_chat_[a-f0-9]{32}$/.test(p.challengeId||'')||m.challengeId!==undefined&&m.challengeId!==p.challengeId)return undefined;
 return p.challengeId;
}
async function ownKycReplayOutcome(client,member,session,input,found,fingerprint,{lock=false}={}){
 if(found.metadata?.requestDigest!==fingerprint)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);
 if(found.entityType!=='Worker'||found.entityId!==input.workerId||found.metadata?.kind!=='KYC_SUBMITTED'||found.metadata.projectId!==input.projectId)throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
 // A receipt proves an earlier write, not current permission to private KYC.
 // Recheck ownership even when office access to the project remains active.
 const row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock});
 if(input.back){
  const k=row.metadata?.participant?.kyc,same=k?.submissionId===found.metadata.submissionId;
  const hash=digest([['DOCUMENT_FRONT',input.front.digest,input.front.bytes.length,input.front.contentType],['SELFIE',input.selfie.digest,input.selfie.bytes.length,input.selfie.contentType],['DOCUMENT_BACK',input.back.digest,input.back.bytes.length,input.back.contentType]]);
  if(!participantKycDocumentBackReceipt(found.metadata,{projectId:input.projectId})||found.metadata.contentHash!==hash||same&&!participantKycImageSet(k,{receipt:found.metadata,projectId:input.projectId}))throw new WorkspaceError('PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED',409);
  const outcome=await currentOutcome(client,input.projectId,found,true);return {...outcome,...(!same?{kycSubmissionReceipt:participantKycHistoricalBackReceipt(found)}:{})};
 }
 return currentOutcome(client,input.projectId,found,true);
}
const canManageParticipants=member=>member.identityOnly!==true&&participantManager(member.role);
// Invitan a la obra la administración (con su cuenta de administrador) y la dirección de obra.
// La dirección sólo invita como participante de campo (org:member); los roles de empresa,
// las cuentas existentes y las solicitudes de WhatsApp siguen siendo de administración.
const participantInviter=(member,session)=>member.identityOnly!==true&&(member.role==='ADMIN'&&session.organizationRole==='org:admin'||member.role==='DIRECTOR');
function requireManager(member){if(member.identityOnly===true)throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);if(!canManageParticipants(member))throw new WorkspaceError('PARTICIPANT_MANAGE_REQUIRED',403);}
function matchProvider(invitation,result){if(!result||result.invitationId!==invitation.id||result.email!==invitation.email||result.role!=='org:member'||!/^orginv_[A-Za-z0-9]+$/.test(result.id||'')||!['pending','accepted'].includes(result.state)||!Number.isFinite(Date.parse(result.expiresAt)))throw new WorkspaceError('PARTICIPANT_INVITATION_UNCONFIRMED',503);}
export function createParticipantStore({workspace,connect,identity,upload,get,analyzer,usage=null,prepareKycChat,readKycChatAttempt=null,assessBiometrics,assessCaptureQuality,captureCoordinator=null,environment=process.env,civilConfiguration=()=>null,civilClientFactory}){
 const capture=captureCoordinator||createParticipantFacialPrecommitCoordinator({assessCaptureQuality,assessBiometrics,environment});
 const facialContext=(member,row,input)=>({actorId:member.actorId,organizationId:member.organizationId,projectId:input.projectId,workerId:row.id,revision:row.revision,operationId:input.operationId.toLowerCase(),sourceAuthoritySha256:digest(['participant-web-kyc-facial-v1',member.actorId,member.organizationId,input.projectId,row.id,input.scope]),canSubmitKyc:!['APPROVED','PENDING_REVIEW'].includes(row.metadata.participant.kyc?.status)});
 if(usage!==null&&['reserveResource','resourcePending','fence','observe','unknown','lockBeforeProject'].some(key=>typeof usage[key]!=='function'))throw new TypeError('Explicit participant OCR usage port required');
 const usageLock=usage?(client,member)=>usage.lockBeforeProject(client,member):undefined;
 async function verifiedOwnKycReplay(client,member,session,input,found,fingerprint,options={}){
  const result=await ownKycReplayOutcome(client,member,session,input,found,fingerprint,options);
  if(input.biometricNoticeVersion===PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION||found.metadata.biometricNoticeVersion===PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION){const storedContext=await capture.lookup(client,{actorId:member.actorId,organizationId:member.organizationId,projectId:input.projectId,operationId:input.operationId}),row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,options);if(!storedContext)throw new WorkspaceError('FACIAL_RECEIPT_UNCONFIRMED',409);await capture.verifyCommittedReceipt(client,{storedContext,currentContext:facialContext(member,row,input),receiptId:found.id});}
  return result;
 }
 const run=(session,input,writable,callback,beforeProject)=>workspace.projectOperation(session,input,writable,callback,beforeProject);
 const runIdentity=(session,input,writable,callback,beforeProject)=>participantIdentityOperation(workspace,session,input,writable,callback,beforeProject);
 const organizationRun=(session,input,writable,callback)=>workspace.organizationOperation(session,input,writable,callback);
 let civil;const civilStore=()=>civil??=createParticipantCivilStore({workspace,connect,get,configuration:civilConfiguration,...(civilClientFactory?{clientFactory:civilClientFactory}:{})});
 async function verifiedOfficeProvider(context,session){
  if(typeof identity?.findVerifiedOfficeAccount!=='function')throw new WorkspaceError('PARTICIPANT_IDENTITY_PROVIDER_UNAVAILABLE',503);
  const value=await identity.findVerifiedOfficeAccount({organizationId:session.organizationId,email:context.email});
  if(!value||!['READY','NOT_READY','BLOCKED'].includes(value.state)||value.state==='READY'&&(value.code!==null||value.account?.email!==context.email)||value.state!=='READY'&&(typeof value.code!=='string'||value.account!==null))throw new WorkspaceError('PARTICIPANT_IDENTITY_PROVIDER_UNAVAILABLE',503);
  return value;
 }
 async function officeAssignmentOutcome(client,member,input,found,replayed){
  const officeAssignmentReceipt=participantOfficeAssignmentReceipt(found,input);let current;
  try{current=await account(client,member.organizationId,found.entityId);}catch(error){if(error instanceof WorkspaceError)throw new WorkspaceError('PARTICIPANT_OFFICE_RECEIPT_INVALID',409);throw error;}
  if(current.clerkUserId!==officeAssignmentReceipt.clerkUserId)throw new WorkspaceError('PARTICIPANT_OFFICE_RECEIPT_INVALID',409);
  return {saved:true,replayed,receiptId:found.id,account:publicAccount(current,member.actorId),officeAssignmentReceipt};
 }
 async function assignVerifiedOffice(session,input){
  const p=input.payload,requestDigest=participantOfficeAssignmentRequestDigest(input);
  const original=await organizationRun(session,input,false,async(client,member,scope)=>{
   assertVerifiedOfficeIssuer(member,session);const found=await receipt(client,member,participantReceiptId(member.actorId,input.projectId,input.operationId));
   if(found){if(found.metadata?.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {done:{scope,...await officeAssignmentOutcome(client,member,input,found,true)}};}
   return {member};
  });
  if(original.done)return original.done;
  const observed=await verifiedOfficeProvider({email:p.email},session);
  if(observed.state!=='READY')throw new WorkspaceError(observed.code,observed.state==='NOT_READY'?403:409);
  const proof=observed.account;
  if(proof.clerkUserId!==p.clerkUserId||participantVerifiedOfficeProof(proof,original.member,session,input)!==p.expectedProofDigest)throw new WorkspaceError('PARTICIPANT_OFFICE_PROOF_CHANGED',409);
  return organizationRun(session,input,true,async(client,member,scope)=>{
   assertVerifiedOfficeIssuer(member,session);const key=participantReceiptId(member.actorId,input.projectId,input.operationId);
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
   const prior=await receipt(client,member,key);if(prior){if(prior.metadata?.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await officeAssignmentOutcome(client,member,input,prior,true)};}
   if(participantVerifiedOfficeProof(proof,member,session,input)!==p.expectedProofDigest)throw new WorkspaceError('PARTICIPANT_OFFICE_PROOF_CHANGED',409);
   const created=await createNewVerifiedOfficeAccount(client,member,session,input,proof),recordedAt=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now.toISOString();
   await record(client,member,key,input.projectId,created.membershipId,requestDigest,{kind:'VERIFIED_OFFICE_ASSIGNED',scope,operationId:input.operationId,targetClerkUserId:proof.clerkUserId,email:proof.email,role:p.role,assignedProjectId:created.assignedProjectId,recordedAt,proofDigest:p.expectedProofDigest,reason:p.reason,providerProof:{membershipId:proof.providerMembershipId,membershipUpdatedAt:proof.providerMembershipUpdatedAt,userUpdatedAt:proof.userUpdatedAt,emailAddressId:proof.emailAddressId,primaryEmailAddressId:proof.primaryEmailAddressId,clerkRole:proof.clerkRole},identityCertified:false,fieldPermissionsGranted:false},'TenantMembership');
   return {scope,...await officeAssignmentOutcome(client,member,input,await receipt(client,member,key),false)};
  });
 }
 const fieldTargets=new WeakMap();
 async function resolvedFieldPermissions(client,row,context){
  const original=await employeeIntakeAcceptedPermissions(client,row,context),decision=row.metadata?.participant?.fieldPermissionDecision;if(!decision)return original;
  const part=row.metadata.participant,permissions=decision.permissions;
  if(decision.version!==1||decision.projectId!==context.projectId||decision.workerId!==row.id||decision.clerkUserId!==part.clerkUserId||!workspaceId(decision.actorId)||typeof decision.receiptId!=='string'||!permissions||Object.keys(permissions).sort().join('|')!=='attendance|report'||typeof permissions.attendance!=='boolean'||typeof permissions.report!=='boolean')throw new WorkspaceError('PARTICIPANT_FIELD_PERMISSIONS_INTEGRITY',409);
  const found=await receipt(client,{organizationId:context.organizationId,actorId:decision.actorId},decision.receiptId),m=found?.metadata;
  if(found?.entityType!=='Worker'||found.entityId!==row.id||m?.version!==1||m.kind!=='FIELD_PERMISSIONS_CHANGED'||m.projectId!==context.projectId||m.targetClerkUserId!==part.clerkUserId||digest([m.after?.attendance,m.after?.report])!==digest([permissions.attendance,permissions.report]))throw new WorkspaceError('PARTICIPANT_FIELD_PERMISSIONS_INTEGRITY',409);
  return {...permissions};
 }
 async function beforeFieldPermissions(client,member,input,session){
  requireManager(member);fieldTargets.delete(client);
  const row=await worker(client,input.projectId,input.payload.workerId),part=row.metadata?.participant;
  if(!/^user_[A-Za-z0-9]+$/.test(part?.clerkUserId||''))throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
  if(part.clerkUserId===session.userId)throw new WorkspaceError('PARTICIPANT_SELF_PERMISSIONS_REJECTED',403);
  const targets=(await client.query(`SELECT u.id AS "actorId",u."clerkUserId",tm.id AS "membershipId" FROM public."PlatformUser" u JOIN public."TenantMembership" tm ON tm."userId"=u.id WHERE u."clerkUserId"=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' FOR SHARE OF u,tm`,[part.clerkUserId,member.organizationId])).rows;
  if(targets.length!==1||targets[0].actorId===member.actorId)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
  await lockPersonWorksiteJourney(client,{...targets[0],organizationId:member.organizationId});fieldTargets.set(client,targets[0]);
 }
 async function privateKycBytes(image){
  let result;try{const url=new URL(image.url);if(url.protocol!=='https:'||! /^[a-z0-9-]+\.private\.blob\.vercel-storage\.com$/.test(url.hostname)||url.port||url.search||url.hash||url.username||url.password||! /^\/obrasaas\/legacy-images\/v1\/[a-f0-9]{64}\/image\.(png|jpg|webp)$/.test(url.pathname)||!Number.isInteger(image.bytes)||image.bytes<1||image.bytes>2*1024*1024||!['image/png','image/jpeg','image/webp'].includes(image.contentType)||!/^[a-f0-9]{64}$/.test(image.sha256||''))throw new Error();result=await get(url.pathname.slice(1),{access:'private',useCache:false,abortSignal:AbortSignal.timeout(15000)});if(result?.statusCode!==200||result.blob?.url!==image.url||result.blob.size!==image.bytes||result.blob.contentType?.split(';')[0]!==image.contentType)throw new Error();}catch{await result?.stream?.cancel?.().catch(()=>{});throw new WorkspaceError('PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED',503);}
  const reader=result.stream.getReader(),chunks=[];let bytes=0;
  try{while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;if(bytes>image.bytes||bytes>2*1024*1024)throw new Error();chunks.push(Buffer.from(next.value));}const buffer=Buffer.concat(chunks);if(bytes!==image.bytes||createHash('sha256').update(buffer).digest('hex')!==image.sha256)throw new Error();return {bytes:buffer,contentType:image.contentType};}
  catch{throw new WorkspaceError('PARTICIPANT_KYC_INTEGRITY',409);}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 function ocrParticipant(row,session,submissionId,{pending=false}={}){
  const part=row.metadata?.participant,k=part?.kyc;
  if(!row.active||part?.version!==1||part.status!=='ACTIVE')throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
  if(part.clerkUserId===session.userId)throw new WorkspaceError('PARTICIPANT_SELF_REVIEW_REJECTED',403);
  if(k?.submissionId!==submissionId||!['PENDING_REVIEW','APPROVED','REJECTED'].includes(k.status)||(pending&&k.status!=='PENDING_REVIEW'))throw new WorkspaceError('PARTICIPANT_KYC_NOT_PENDING',409);
  return k;
 }
 const ocrConsentCurrent=k=>k.ocrConsent?.allowed===true&&k.ocrConsent.noticeVersion===PARTICIPANT_OCR_NOTICE_VERSION&&k.ocrConsent.noticeSha256===digest(PARTICIPANT_OCR_NOTICE);
 const biometricConsentCurrent=k=>k.biometricConsent?.allowed===true&&k.biometricConsent.noticeVersion===PARTICIPANT_BIOMETRIC_NOTICE_VERSION&&k.biometricConsent.noticeSha256===digest(PARTICIPANT_BIOMETRIC_NOTICE);
 const ocrResource=(input,k)=>({projectId:input.projectId,resourceType:'Worker',resourceId:input.payload.workerId,resourceRevision:digest(['participant-ocr-resource-v1',k.submissionId,k.contentHash]),stage:'IDENTITY_OPENAI_OCR',sourceSha256:k.images.find(image=>image.id==='document-front').sha256});
 const heldOcr=(input,k,code,value)=>({scope:input.scope,projectId:input.projectId,operationId:input.operationId.toLowerCase(),action:'PROCESS_KYC',state:'USAGE_HELD',saved:false,definitive:false,code,workerId:input.payload.workerId,submissionId:k.submissionId,retryAfterExpiration:false,...(value?{usage:value}:{})});
 async function assertOcrEvidence(client,member,input,k){
  const submitted=(await client.query(`SELECT metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='participant.operation.recorded' AND metadata->>'kind'='KYC_SUBMITTED' AND metadata->>'submissionId'=$3`,[member.organizationId,input.payload.workerId,k.submissionId])).rows;
  if(submitted.length!==1||submitted[0].metadata.contentHash!==k.contentHash||!participantKycImageSet(k,{strictLegacy:true,receipt:submitted[0].metadata,projectId:input.projectId}))throw new WorkspaceError('PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED',409);
 }
 async function ocrOutcome(client,member,session,input,found,requestDigest){
  requireManager(member);const p=input.payload||input;
  if(found.entityType!=='Worker'||found.entityId!==p.workerId||found.metadata?.kind!=='PROCESS_KYC'||found.metadata.projectId!==input.projectId)throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
  if(requestDigest&&found.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);
  const row=await worker(client,input.projectId,p.workerId),k=ocrParticipant(row,session,p.submissionId);
  if(k.contentHash!==found.metadata.contentHash)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);
  if(k.processing?.fields&&!ocrConsentCurrent(k))throw new WorkspaceError('PARTICIPANT_OCR_CONSENT_REQUIRED',409);
  return {saved:true,replayed:true,receiptId:found.id,participant:publicParticipant(row,false,true)};
 }
 async function processKyc(session,input){
  const p=input.payload,requestDigest=digest(input);
  const claim=await run(session,input,true,async(client,member,scope)=>{
   requireManager(member);const key=participantReceiptId(member.actorId,input.projectId,input.operationId);
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
   const prior=await receipt(client,member,key);if(prior)return {done:{scope,...await ocrOutcome(client,member,session,input,prior,requestDigest)}};
   const row=await worker(client,input.projectId,p.workerId,true),k=ocrParticipant(row,session,p.submissionId,{pending:true});
   if(k.processing?.automatic===true)throw new WorkspaceError('PARTICIPANT_ANALYSIS_AUTOMATIC',409);
   const ocrAllowed=ocrConsentCurrent(k),biometricAllowed=biometricConsentCurrent(k);
   if(!ocrAllowed&&!biometricAllowed)throw new WorkspaceError('PARTICIPANT_OCR_CONSENT_REQUIRED',409);
   await assertOcrEvidence(client,member,input,k);
   const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now,previous=k.processing;
   if(previous?.status==='RUNNING'&&Date.parse(previous.expiresAt)>now.getTime()){
    if(previous.operationId!==input.operationId||previous.actorId!==member.actorId||previous.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OCR_PROCESSING',409);
    return {done:{scope,state:'PROCESSING',definitive:false,workerId:row.id,submissionId:k.submissionId,expiresAt:previous.expiresAt,retryAfterExpiration:false}};
   }
   const sameClaim=previous?.status==='RUNNING'&&previous.operationId===input.operationId&&previous.actorId===member.actorId&&previous.requestDigest===requestDigest;
   if(row.revision!==p.revision&&!sameClaim)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);
   if(['EXTRACTED_UNVERIFIED','ADVISORY_UNREVIEWED'].includes(previous?.status))throw new WorkspaceError('PARTICIPANT_OCR_ALREADY_PROCESSED',409);
   const resource=ocrResource(input,k);
   if(usage&&ocrAllowed){const pending=await usage.resourcePending(client,member,resource);if(pending)return {done:heldOcr(input,k,'ORGANIZATION_USAGE_RESULT_PENDING',pending)};}
   const claimId=id('ocrclaim'),m=metadata(row);m.participant.kyc.processing={status:'RUNNING',claimId,operationId:input.operationId,requestDigest,actorId:member.actorId,startedAt:now.toISOString(),expiresAt:new Date(now.getTime()+(biometricAllowed?150000:90000)).toISOString(),...(sameClaim&&previous.usage?{usage:previous.usage}:{})};
   const updated=await writeWorker(client,input.projectId,row,m);
   return {key,claimId,actorId:member.actorId,revision:updated.revision,contentHash:k.contentHash,front:k.images.find(image=>image.id==='document-front'),selfie:biometricAllowed?k.images.find(image=>image.id==='selfie'):null,biometricAllowed,ocrAllowed,resource};
  },usageLock);
  if(claim.done)return claim.done;
  let extraction,code,provenance,biometrics,frontImage,usageReservation=null,latestUsage=null,dispatched=false;
  const currentClaim=async(client,member,lock=false)=>{
   requireManager(member);const row=await worker(client,input.projectId,p.workerId,lock),k=ocrParticipant(row,session,p.submissionId,{pending:true}),now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
   if(!participantKycImageSet(k,{strictLegacy:true})||member.actorId!==claim.actorId||row.revision!==claim.revision||k.contentHash!==claim.contentHash||k.processing?.claimId!==claim.claimId||k.processing.status!=='RUNNING'||Date.parse(k.processing.expiresAt)<=now.getTime())throw new WorkspaceError('PARTICIPANT_OCR_PROCESSING_CHANGED',409);
   if(claim.ocrAllowed&&!ocrConsentCurrent(k))throw new WorkspaceError('PARTICIPANT_OCR_CONSENT_REQUIRED',409);
   if(claim.biometricAllowed&&!biometricConsentCurrent(k))throw new WorkspaceError('PARTICIPANT_OCR_PROCESSING_CHANGED',409);
   await assertOcrEvidence(client,member,input,k);
   return {row,k};
  };
  const checkClaim=()=>run(session,input,false,(client,member)=>currentClaim(client,member));
  const usageObserver=usage?{
   beforeDispatch:async({requestedModel,endpoint}={})=>{
    if(requestedModel!=='gpt-4o'||endpoint!=='chat.completions')throw new WorkspaceError('ORGANIZATION_USAGE_BINDING_REJECTED',409);
    const revision=await run(session,input,true,async(client,member)=>{
     const {row}=await currentClaim(client,member,true);
     usageReservation=await usage.reserveResource(client,member,{version:2,...claim.resource,operationId:input.operationId,requestDigest,consentVersion:PARTICIPANT_OCR_NOTICE_VERSION,requestedModel});latestUsage=usageReservation.usage||null;
     if(usageReservation.deferred||usageReservation.done)throw new WorkspaceError(usageReservation.code||'ORGANIZATION_USAGE_ALREADY_DISPATCHED',409);
     const fenced=await usage.fence(client,member,usageReservation.capability);if(fenced.deferred)throw new WorkspaceError(fenced.code,409);
     latestUsage={...latestUsage,state:'DISPATCHED'};
     const m=metadata(row);m.participant.kyc.processing.usage=latestUsage;return (await writeWorker(client,input.projectId,row,m)).revision;
    },usageLock);claim.revision=revision;dispatched=true;
   },
   observeUsage:async fact=>{latestUsage=await usage.observe(usageReservation.capability,fact);},
   dispatchUnknown:async()=>{if(dispatched)latestUsage=await usage.unknown(usageReservation.capability);}
  }:null;
  const safeCodes=new Set(['AI_PROVIDER_NOT_CONFIGURED','AI_PROVIDER_REQUEST_REJECTED','MEDIA_IMAGE_INVALID','DNI_DOCUMENT_NOT_CONFIRMED','DNI_EXTRACTION_INCOMPLETE','AI_RESPONSE_UNCONFIRMED','AI_RESPONSE_INVALID','AI_REQUEST_UNCONFIRMED','PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED','PARTICIPANT_KYC_INTEGRITY']);
  try{
   const image=await privateKycBytes(claim.front);
   frontImage=image;
   // Recheck before the external transfer, as well as before persisting output.
   await checkClaim();
   if(claim.ocrAllowed){
    const result=analyzer?.analyzeDni?await analyzer.analyzeDni({base64:image.bytes.toString('base64'),mimeType:image.contentType,...(usageObserver||{})}):{success:false,code:'AI_PROVIDER_NOT_CONFIGURED'};
    if(usage&&result?.success===true&&(!dispatched||!['OBSERVED','UNMEASURED'].includes(latestUsage?.state)))throw new WorkspaceError('ORGANIZATION_USAGE_UNCONFIRMED',503);
    const normalized=result?.success===true?normalizeDniExtraction(result):null;
    if(normalized?.success){extraction={nombreCompleto:normalized.nombreCompleto,dni:normalized.dni,cuil:normalized.cuil};if(result.provider==='openai'&&/^(?:gpt-4o(?:-mini)?|gpt-4\.1(?:-mini|-nano)?|gpt-5(?:\.\d)?(?:-mini|-nano)?)(?:-\d{4}-\d{2}-\d{2})?$/.test(result.providerModel||''))provenance={provider:'openai',providerModel:result.providerModel};}
    else code=safeCodes.has(result?.code)?result.code:normalized?.code||'PARTICIPANT_OCR_UNCONFIRMED';
   }
  }catch(error){if(error instanceof WorkspaceError&&['ORGANIZATION_USAGE_ALREADY_DISPATCHED','ORGANIZATION_USAGE_RESULT_PENDING'].includes(error.code))return heldOcr(input,{submissionId:p.submissionId},error.code,latestUsage);if(error instanceof WorkspaceError&&!safeCodes.has(error.code))throw error;code=safeCodes.has(error?.code)?error.code:'PARTICIPANT_OCR_UNCONFIRMED';}
  if(claim.biometricAllowed){
   biometrics={status:'UNAVAILABLE',code:'BIOMETRIC_SERVICE_NOT_CONFIGURED',identityCertified:false,livenessVerified:false,documentAuthenticityVerified:false,measurementCalibrated:false,requiresHumanReview:true};
   if(typeof assessBiometrics==='function'&&frontImage)try{
    const selfie=await privateKycBytes(claim.selfie);await checkClaim();
    const result=await assessBiometrics({front:{buffer:frontImage.bytes,mimeType:frontImage.contentType},selfie:{buffer:selfie.bytes,mimeType:selfie.contentType},consentVersion:PARTICIPANT_BIOMETRIC_NOTICE_VERSION});
    if(result?.success===true&&result.status==='ADVISORY_UNREVIEWED'&&result.identityCertified===false&&result.livenessVerified===false&&result.documentAuthenticityVerified===false&&result.measurementCalibrated===false&&result.requiresHumanReview===true&&result.provider==='private-opencv-onnx'&&result.modelManifestSha256==='c695e1a85db3ac933836562ce1f7d7e2b372ba2951dc9c4d0160b88cd448c860'&&result.frontSha256===claim.front.sha256&&result.selfieSha256===claim.selfie.sha256&&Number.isFinite(result.faceSimilarity)&&result.faceSimilarity>=-1&&result.faceSimilarity<=1&&Number.isFinite(result.captureRiskSignal)&&result.captureRiskSignal>=0&&result.captureRiskSignal<=1)biometrics={status:'ADVISORY_UNREVIEWED',provider:result.provider,modelManifestSha256:result.modelManifestSha256,frontSha256:result.frontSha256,selfieSha256:result.selfieSha256,faceSimilarity:result.faceSimilarity,captureRiskSignal:result.captureRiskSignal,identityCertified:false,livenessVerified:false,documentAuthenticityVerified:false,measurementCalibrated:false,requiresHumanReview:true};
    else biometrics.code=['BIOMETRIC_SERVICE_NOT_CONFIGURED','BIOMETRIC_SERVICE_UNCONFIRMED','BIOMETRIC_RESULT_UNCONFIRMED','BIOMETRIC_IMAGE_INVALID','BIOMETRIC_INPUT_TOO_LARGE','BIOMETRIC_DISTINCT_CAPTURES_REQUIRED'].includes(result?.code)?result.code:'BIOMETRIC_RESULT_UNCONFIRMED';
   }catch(error){if(error instanceof WorkspaceError&&!['PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED','PARTICIPANT_KYC_INTEGRITY'].includes(error.code))throw error;biometrics.code='BIOMETRIC_RESULT_UNCONFIRMED';}
  }
  return run(session,input,true,async(client,member,scope)=>{
   requireManager(member);const prior=await receipt(client,member,claim.key);if(prior)return {scope,...await ocrOutcome(client,member,session,input,prior,requestDigest)};
   const {row,k}=await currentClaim(client,member,true);
   const completed=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
   if(Date.parse(k.processing.expiresAt)<=completed.getTime())throw new WorkspaceError('PARTICIPANT_OCR_PROCESSING_CHANGED',409);
   if(!extraction&&!code&&biometrics?.status==='UNAVAILABLE')code=biometrics.code;
   const completedAt=completed.toISOString(),status=extraction?'EXTRACTED_UNVERIFIED':biometrics?.status==='ADVISORY_UNREVIEWED'?'ADVISORY_UNREVIEWED':'FAILED_RETRYABLE',m=metadata(row);
   m.participant.kyc.processing={status,completedAt,adapter:'pilot-media-v1',...provenance,requiresHumanReview:true,identityVerified:false,...(extraction?{fields:extraction}:{code}),...(biometrics?{biometrics}:{}),...(latestUsage?{usage:latestUsage}:{})};
   await writeWorker(client,input.projectId,row,m);
   await record(client,member,claim.key,input.projectId,row.id,requestDigest,{kind:'PROCESS_KYC',submissionId:p.submissionId,contentHash:claim.contentHash,status,code:code||null,adapter:'pilot-media-v1',...provenance,biometricStatus:biometrics?.status||null,identityCertified:false,livenessVerified:false});
   return {scope,saved:true,replayed:false,receiptId:claim.key,participant:publicParticipant(await worker(client,input.projectId,row.id),false,true)};
  },usageLock);
 }
 async function setOfficeRole(session,input,requestDigest){const context={projectId:input.projectId,scope:input.scope},p=input.payload;
  const target=await organizationRun(session,context,false,async(client,member,scope)=>{const prior=await receipt(client,member,participantReceiptId(member.actorId,input.projectId,input.operationId));if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {done:{scope,...await currentOutcome(client,input.projectId,prior,true,member.actorId)}};}const current=await account(client,member.organizationId,p.membershipId);if(!publicAccount(current,member.actorId).canChangeRole)throw new WorkspaceError('PARTICIPANT_OFFICE_ROLE_PROTECTED',403);if(current.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);return current;});
  if(target.done)return target.done;
  const proof=await identity.verifyMembership({userId:target.clerkUserId,organizationId:session.organizationId}),email=await identity.verifiedEmail(target.clerkUserId);if(proof.userId!==target.clerkUserId||proof.organizationId!==session.organizationId||proof.role!==target.clerkRole||email!==target.email.toLowerCase())throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
  return organizationRun(session,context,true,async(client,member,scope)=>{
   const key=participantReceiptId(member.actorId,input.projectId,input.operationId);await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);const prior=await receipt(client,member,key);if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true,member.actorId)};}
   // Exclude protected memberships before acquiring the target lock; two admins
   // cannot deadlock by trying to update each other's protected memberships.
   const current=(await client.query(`SELECT ${accountColumns} FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm.id=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' AND tm."tenantRole"<>'ADMIN' AND tm."clerkRole"<>'org:admin' AND tm."userId"<>$3 FOR UPDATE OF tm`,[p.membershipId,member.organizationId,member.actorId])).rows[0];
   if(!current)throw new WorkspaceError('PARTICIPANT_OFFICE_ROLE_PROTECTED',403);if(current.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(current.clerkUserId!==proof.userId||current.clerkRole!==proof.role||current.email.toLowerCase()!==email)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
   await client.query(`UPDATE public."TenantMembership" SET "tenantRole"=$3::"TenantRole","updatedAt"=clock_timestamp() WHERE id=$1 AND "organizationId"=$2`,[current.membershipId,member.organizationId,p.role]);await record(client,member,key,input.projectId,current.membershipId,requestDigest,{kind:'OFFICE_ROLE_CHANGED',before:{role:current.role,revision:current.revision},after:{role:p.role},reason:p.reason},'TenantMembership');return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false,member.actorId)};
  });
 }
 async function finalizeInvitation(session,context,workerId,invitationId,result){return run(session,context,true,async(client,member,scope)=>{
  requireManager(member);const row=await worker(client,context.projectId,workerId,true),m=metadata(row),invite=m.participant?.invitation;
  if(!row.active||!invite||invite.id!==invitationId||m.participant.status==='REVOKED')throw new WorkspaceError('PARTICIPANT_INVITATION_REVOKED',409);
  const key=participantReceiptId(invite.createdBy,context.projectId,invite.operationId),prior=await receipt(client,{...member,actorId:invite.createdBy},key);
  if(prior)return {scope,...await currentOutcome(client,context.projectId,prior,true)};
  if(!['ATTEMPTED','UNCERTAIN','SENT'].includes(invite.state))throw new WorkspaceError('PARTICIPANT_INVITATION_UNCONFIRMED',503);matchProvider(invite,result);
  m.participant.invitation={...invite,state:'SENT',providerId:result.id,expiresAt:result.expiresAt};await writeWorker(client,context.projectId,row,m);
  await record(client,{...member,actorId:invite.createdBy},key,context.projectId,row.id,invite.requestDigest,{kind:'INVITATION_SENT',invitationId,providerId:result.id,deliveryConfirmed:false});
  return {scope,...await currentOutcome(client,context.projectId,await receipt(client,{...member,actorId:invite.createdBy},key),false)};
 });}
 async function joinTransaction(session,writable,callback){requireWorkspaceIdentity(session);if(session.organizationRole!=='org:member')throw new WorkspaceError('PARTICIPANT_MEMBER_SESSION_REQUIRED',403);let client,broken=false;
  try{client=await connect();await client.query(writable?'BEGIN ISOLATION LEVEL READ COMMITTED':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await client.query("SET LOCAL statement_timeout='6s'");await client.query("SET LOCAL lock_timeout='2500ms'");const value=await callback(client);await client.query(writable?'COMMIT':'ROLLBACK');return value;}
  catch(error){if(client)try{await client.query('ROLLBACK');}catch{broken=true;}if(error instanceof WorkspaceError)throw error;throw new WorkspaceError('PARTICIPANT_OPERATION_UNCONFIRMED',503);}finally{client?.release(broken);}}
 async function invitedWorker(client,session,invitationId,lock=false){
  const query=`SELECT w.id,w.name,w.active,w.metadata,w."projectId",o.id AS "organizationId",p.name AS "projectName",o.name AS "organizationName",o."clerkOrganizationId",to_char(w."updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US') AS revision FROM public."Worker" w JOIN public."Project" p ON p.id=w."projectId" JOIN public."Organization" o ON o.id=p."organizationId" WHERE o."clerkOrganizationId"=$1 AND p.status='ACTIVE' AND COALESCE(o.metadata->'internal','false'::jsonb)<>'true'::jsonb AND w.metadata->'participant'->'invitation'->>'id'=$2`;
  let rows=(await client.query(query,[session.organizationId,invitationId])).rows;
  if(lock){
   if(rows.length!==1||!rows[0].active)throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);const candidate=rows[0];
   // The caller already holds canonical user/membership locks. Acquire project
   // and then worker explicitly; a joined lock does not guarantee this order.
   const project=(await client.query(`SELECT id FROM public."Project" WHERE id=$1 AND "organizationId"=$2 AND status='ACTIVE' FOR UPDATE`,[candidate.projectId,candidate.organizationId])).rows[0];if(!project)throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);
   const locked=(await client.query(`SELECT id FROM public."Worker" WHERE id=$1 AND "projectId"=$2 FOR UPDATE`,[candidate.id,candidate.projectId])).rows[0];if(!locked)throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);
   // Re-read the complete invitation/organization predicate after both locks,
   // including the uniqueness check and any revocation while waiting.
   rows=(await client.query(query,[session.organizationId,invitationId])).rows;if(rows.length!==1||rows[0].id!==candidate.id||rows[0].projectId!==candidate.projectId||rows[0].organizationId!==candidate.organizationId)throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);
  }
  if(rows.length!==1||!rows[0].active)throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);const row=rows[0],invite=row.metadata?.participant?.invitation;
  if(row.metadata.participant.status==='REVOKED'||invite.state==='REVOKED')throw new WorkspaceError('PARTICIPANT_INVITATION_REVOKED',403);
  return row;
 }
 async function acceptedInvitation(client,session,row){
  const part=row.metadata?.participant,invite=part?.invitation;
  if(part?.clerkUserId!==session.userId)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
  const members=(await client.query(`SELECT tm.id AS "membershipId",u.id AS "actorId" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm."organizationId"=$1 AND u."clerkUserId"=$2 AND tm.status='ACTIVE' AND tm."clerkRole"=$3`,[row.organizationId,session.userId,session.organizationRole])).rows;
  if(members.length!==1)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
  const member={...members[0],organizationId:row.organizationId};await assertOwnParticipant(client,member,session,row.projectId,row.id);
  const found=typeof part.acceptanceReceiptId==='string'?await receipt(client,member,part.acceptanceReceiptId):null;
  if(!found||found.entityType!=='Worker'||found.entityId!==row.id||found.metadata?.version!==1||found.metadata.projectId!==row.projectId||found.metadata.kind!=='INVITATION_ACCEPTED'||found.metadata.invitationId!==invite?.id||invite.state!=='ACCEPTED')throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
  return {invitationId:invite.id,projectId:row.projectId,projectName:row.projectName,organizationName:row.organizationName,participantName:row.name,state:'ACTIVE',canAccept:false,saved:true,joined:true,replayed:true,receiptId:found.id,identityCertified:false,whatsAppAccessGranted:false};
 }
 return {
  civilRead:(session,input)=>civilStore().read(session,input),civilPrepare:(session,input)=>civilStore().prepare(session,input),civilConsent:(session,input)=>civilStore().consent(session,input),civilDispatch:(session,input)=>civilStore().dispatch(session,input),civilRevokeConsent:(session,input)=>civilStore().revokeConsent(session,input),
  kycChatAttempt(session,context){participantContext(context);if(Object.keys(context).sort().join('|')!=='challengeId|projectId|scope|workerId'||!workspaceId(context.workerId)||!/^kyc_chat_[a-f0-9]{32}$/.test(context.challengeId||''))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');return runIdentity(session,context,false,async(client,member,scope)=>{
   if(!canManageParticipants(member))await assertOwnParticipant(client,member,session,context.projectId,context.workerId);
   const rows=(await client.query(`SELECT ${columns},phone FROM public."Worker" WHERE id=$1 AND "projectId"=$2`,[context.workerId,context.projectId])).rows;
   if(rows.length!==1)throw new WorkspaceError('PARTICIPANT_UNAVAILABLE',404);
   if(rows[0].metadata?.participant?.kycChatChallenge?.id!==context.challengeId)throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
   const attempt=readKycChatAttempt===null?{version:1,state:'UNAVAILABLE'}:await readKycChatAttempt({client,member,projectId:context.projectId,row:rows[0],environment});
   return {detail:'kyc-chat-attempt',scope,projectId:context.projectId,workerId:context.workerId,challengeId:context.challengeId,kycChatAttempt:publicParticipantKycChatAttempt(attempt)};
  });},
  accounts(session,context){const request=participantAccountRequest(context);return run(session,context,false,async(client,member,scope)=>{
   if(member.role!=='ADMIN')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);
   return {detail:'existing-accounts',scope,projectId:context.projectId,canManage:true,canInvite:session.organizationRole==='org:admin',canManageOfficeRoles:true,...await accountPage(client,member,context,scope,request)};
  });},
  read(session,context){participantContext(context);const focused=Object.hasOwn(context,'workerId')||Object.hasOwn(context,'intakeId');if(focused&&(Object.keys(context).sort().join('|')!=='intakeId|projectId|scope|workerId'||!workspaceId(context.workerId)||!/^customer_webhook_[a-f0-9]{64}$/.test(context.intakeId||''))||context.after!==undefined&&context.after!==null&&!workspaceId(context.after)||context.intakeAfter&&!/^customer_webhook_[a-f0-9]{64}$/.test(context.intakeAfter))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');return runIdentity(session,context,false,async(client,member,scope)=>{
   const manage=canManageParticipants(member);if(focused&&(!manage||member.role!=='ADMIN'))throw new WorkspaceError('PARTICIPANT_INVITE_REQUIRED',403);
   const focus=focused?{workerId:context.workerId,intakeId:context.intakeId}:null,employeeIntake=focused?await readEmployeeIntake(client,member,context.projectId,environment,null,focus):null;
   const records=(await client.query(`SELECT ${columns},phone FROM public."Worker" WHERE "projectId"=$1 AND ($2::boolean OR (metadata->'participant'->>'clerkUserId'=$3 AND metadata->'participant'->>'status'='ACTIVE' AND active=true)) AND ($4::text IS NULL OR id>$4)${focused?' AND id=$5':''} ORDER BY id LIMIT ${focused?2:101}`,[context.projectId,manage,session.userId,context.after||null,...(focused?[context.workerId]:[])])).rows;
   if(focused){
    const item=employeeIntake.records[0],row=records[0],admission=row?.metadata?.employeeIntakeAdmission;
    if(records.length!==1||row.id!==context.workerId||admission?.version!==1||admission.applicationId!==context.intakeId||admission.projectId!==context.projectId||admission.workerId!==row.id||admission.receiptId!==item.receiptId)throw new WorkspaceError('PARTICIPANT_INTAKE_UNAVAILABLE',404);
    const permissions=await employeeIntakeAcceptedPermissions(client,row,{organizationId:member.organizationId,projectId:context.projectId});
    if(!item.permissions||Object.keys(item.permissions).sort().join('|')!=='attendance|report'||permissions.attendance!==item.permissions.attendance||permissions.report!==item.permissions.report)throw new WorkspaceError('EMPLOYEE_INTAKE_INTEGRITY',409);
   }
   const accounts=!focused&&manage&&member.role==='ADMIN'?await accountPage(client,member,context,scope,{query:'',afterAccount:null,accountId:null}):{accountQuery:'',accountId:null,existingAccounts:[],existingAccountsTruncated:false,nextAccountCursor:null};
   if(member.identityOnly)for(const row of records)await assertOwnParticipant(client,member,session,context.projectId,row.id);
   await readParticipantOnboardingStatuses(client,records,member.organizationId,context.projectId);
   const chatNow=records.some(row=>row.metadata?.participant?.kycChatChallenge||row.metadata?.participant?.invitation)?(await client.query('SELECT clock_timestamp() AS now')).rows[0].now:null;
    return {scope,projectId:context.projectId,...(focused?{participantFocus:focus}:{}),onboardingContactNotice:onboardingNotice,canManage:manage,canInvite:manage&&participantInviter(member,session),canManageOfficeRoles:manage&&member.role==='ADMIN',officeRoles:OFFICE_ROLES,...accounts,records:records.slice(0,100).map(row=>publicParticipant(row,row.metadata?.participant?.clerkUserId===session.userId,manage,publicParticipantKycChat({...row,projectId:context.projectId,organizationId:member.organizationId},{now:chatNow,member,canManage:manage,environment}),participantOnboardingCapabilities(row,manage?member:{...member,role:'AUDITOR'},{now:chatNow,own:row.metadata?.participant?.clerkUserId===session.userId}))),nextCursor:records.length>100?records[99].id:null,privacyNotice:{version:PARTICIPANT_NOTICE_VERSION,text:PARTICIPANT_NOTICE,sha256:digest(PARTICIPANT_NOTICE)},externalOcrNotice:{version:PARTICIPANT_AUTO_OCR_NOTICE_VERSION,text:participantOcrNotice(PARTICIPANT_AUTO_OCR_NOTICE_VERSION).text},privateBiometricNotice:{version:PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION,text:participantBiometricNotice(PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION).text,timing:'BEFORE_PERSISTENCE'},documentBackNotice:{version:PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,sha256:PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256,text:PARTICIPANT_DOCUMENT_BACK_NOTICE},employeeIntake:focused?employeeIntake:member.identityOnly?null:await readEmployeeIntake(client,member,context.projectId,environment,context.intakeAfter||null),noAutomaticKycApproval:true};
  });},
  privateBankRead(session,input){participantContext(input);return run(session,input,false,(client,member,scope)=>readPrivateBankAccount(client,member,session,input,scope,{environment}));},
  privateBankStatus(session,input){participantContext(input);return run(session,input,false,(client,member,scope)=>privateBankStatus(client,member,session,input,scope));},
  async verifiedOfficeAccount(session,input){
   const context=participantVerifiedOfficeRequest(input);
   await organizationRun(session,context,false,async(_client,member)=>assertVerifiedOfficeIssuer(member,session));
   const observed=await verifiedOfficeProvider(context,session);
   return organizationRun(session,context,false,async(client,member,scope)=>{
    assertVerifiedOfficeIssuer(member,session);let value={version:1,email:context.email,state:observed.state,code:observed.code,account:null};
    if(observed.state==='READY'){
     const proofDigest=participantVerifiedOfficeProof(observed.account,member,session,context);
     try{await assertNewVerifiedOfficeTarget(client,member,session,observed.account);value={...value,account:{clerkUserId:observed.account.clerkUserId,name:observed.account.name,email:observed.account.email,clerkRole:observed.account.clerkRole,proofDigest}};}
     catch(error){if(!(error instanceof WorkspaceError)||!['PARTICIPANT_OFFICE_ACCOUNT_EXISTS','PARTICIPANT_OFFICE_TARGET_PROTECTED','PARTICIPANT_OFFICE_ACCOUNT_FIELD_BOUND','PARTICIPANT_OFFICE_ACCOUNT_RESTRICTED','PARTICIPANT_OFFICE_HISTORY_UNCONFIRMED','PARTICIPANT_IDENTITY_CONFLICT'].includes(error.code))throw error;value={...value,state:'BLOCKED',code:error.code};}
    }
    return {scope,projectId:context.projectId,verifiedOfficeAccount:value};
   });
  },
  officeAssignmentStatus(session,input){
   participantKeys(input,['projectId','scope','operationId','action']);participantContext(input);
   if(!operationId(input.operationId)||input.action!==VERIFIED_OFFICE_ACTION)throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');
   input={...input,operationId:input.operationId.toLowerCase()};
   return organizationRun(session,input,false,async(client,member,scope)=>{
    assertVerifiedOfficeIssuer(member,session);const found=await receipt(client,member,participantReceiptId(member.actorId,input.projectId,input.operationId));
    return found?{scope,state:'RECORDED',...await officeAssignmentOutcome(client,member,input,found,true)}:{scope,state:'NOT_OBSERVED',definitive:false};
   });
  },
  async save(session,body){if(CIVIL_ACTIONS.includes(body?.action)){const command=civilParticipantCommand(body);return civilStore()[command.kind==='revoke'?'revokeConsent':command.kind](session,command.input);}const input=participantCommand(body),context={projectId:input.projectId,scope:input.scope},p=input.payload;
   if(input.action===VERIFIED_OFFICE_ACTION)return assignVerifiedOffice(session,input);
   if(PRIVATE_BANK_ACTIONS.includes(input.action)||input.action==='CANCEL_PENDING_PRIVATE_BANK_ACCOUNT')return run(session,context,true,(client,member,scope)=>savePrivateBankAccount(client,member,session,input,scope,{environment}));
   if(EMPLOYEE_INTAKE_ACTIONS.includes(input.action))return run(session,context,true,(client,member,scope,project)=>saveEmployeeIntake(client,member,scope,project,session,input,environment));
   const requestDigest=input.action==='SET_FIELD_PERMISSIONS'?digest([input.operationId,input.projectId,input.scope,input.action,p.workerId,p.revision,p.permissions.attendance,p.permissions.report,p.reason]):digest(input);
   if(input.action==='SET_OFFICE_ROLE')return setOfficeRole(session,input,requestDigest);
    if(input.action==='SET_FIELD_PERMISSIONS')return run(session,input,true,async(client,member,scope)=>{
     requireManager(member);const key=participantReceiptId(member.actorId,input.projectId,input.operationId);await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
     const prior=await receipt(client,member,key);if(prior){if(prior.metadata.requestDigest!==requestDigest||prior.entityType!=='Worker'||prior.entityId!==p.workerId||prior.metadata.kind!=='FIELD_PERMISSIONS_CHANGED')throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true)};}
     const row=await worker(client,input.projectId,p.workerId,true),m=metadata(row),part=m.participant,target=fieldTargets.get(client);
     if(!row.active||part?.version!==1||part.status!=='ACTIVE'||!target||part.clerkUserId!==target.clerkUserId)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
     if(row.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);
     const assigned=(await client.query(`SELECT id FROM public."ProjectMembership" WHERE "projectId"=$1 AND "tenantMembershipId"=$2 AND status='ACTIVE' FOR SHARE`,[input.projectId,target.membershipId])).rows;if(assigned.length!==1)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
     const authorized=await resolvedFieldPermissions(client,row,{organizationId:member.organizationId,projectId:input.projectId});if(digest([authorized.attendance,authorized.report])!==digest([part.permissions?.attendance,part.permissions?.report]))throw new WorkspaceError('PARTICIPANT_FIELD_PERMISSIONS_INTEGRITY',409);
      // Removing attendance leaves no authorized journey destination. Reuse the
      // canonical latest-per-worker ledger check under the target person's lock;
      // an open shift must be closed through the existing CHECK_OUT operation.
      if(part.permissions.attendance===true&&p.permissions.attendance===false)await assertPersonWorksiteJourney(client,{organizationId:member.organizationId,actorId:target.actorId},null,null,'CHECK_IN');
     const before={...part.permissions},previousDecisionReceiptId=part.fieldPermissionDecision?.receiptId||m.employeeIntakeAdmission?.receiptId||null;
     part.permissions={...p.permissions};part.fieldPermissionDecision={version:1,projectId:input.projectId,workerId:row.id,clerkUserId:part.clerkUserId,actorId:member.actorId,receiptId:key,permissions:{...p.permissions}};
     await writeWorker(client,input.projectId,row,m);await record(client,member,key,input.projectId,row.id,requestDigest,{kind:'FIELD_PERMISSIONS_CHANGED',targetClerkUserId:part.clerkUserId,before,after:{...p.permissions},previousDecisionReceiptId,reason:p.reason,identityCertified:false,whatsAppAccessGranted:false});return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false)};
    },(client,member)=>beforeFieldPermissions(client,member,input,session));
   if(['SEND_ONBOARDING_WHATSAPP','REVOKE_ONBOARDING_CONTACT'].includes(input.action))return (input.action==='REVOKE_ONBOARDING_CONTACT'?runIdentity:run)(session,input,true,async(client,member,scope)=>{
    if(input.action==='SEND_ONBOARDING_WHATSAPP')requireManager(member);
    const key=participantReceiptId(member.actorId,input.projectId,input.operationId);await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    if(input.action==='REVOKE_ONBOARDING_CONTACT'&&!canManageParticipants(member))await assertOwnParticipant(client,member,session,input.projectId,p.workerId,{lock:true});
    const prior=await receipt(client,member,key);if(prior){if(prior.metadata.requestDigest!==requestDigest||prior.entityId!==p.workerId||prior.metadata.kind!==input.action)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true)};}
    const row=await worker(client,input.projectId,p.workerId,true),m=metadata(row);if(row.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);
    let contactReceiptId=null;
    if(input.action==='SEND_ONBOARDING_WHATSAPP'){requireManager(member);if(!['SENT','ACCEPTED'].includes(m.participant?.invitation?.state))throw new WorkspaceError('PARTICIPANT_ONBOARDING_INVITATION_REQUIRED',409);contactReceiptId=await authorizeParticipantOnboarding(client,member,input.projectId,{...row,phone:(await client.query('SELECT phone FROM public."Worker" WHERE id=$1 AND "projectId"=$2',[row.id,input.projectId])).rows[0]?.phone},m,input.operationId);}
    else {if(!canManageParticipants(member))await assertOwnParticipant(client,member,session,input.projectId,row.id,{lock:true});if(m.participant?.onboardingConsent?.status!=='GRANTED')throw new WorkspaceError('PARTICIPANT_ONBOARDING_CONSENT_REQUIRED',409);const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;m.participant.onboardingConsent={...m.participant.onboardingConsent,status:'REVOKED',revokedAt:now.toISOString(),revokedBy:member.actorId};if(m.participant.onboardingDelivery){const delivery=revokeParticipantOnboardingPhases(m.participant.onboardingDelivery);m.participant.onboardingDelivery={...delivery,state:['SEND_STARTED','SEND_UNKNOWN','SENT','STATUS_OBSERVED'].includes(delivery.state)?delivery.state:'CANCELED',nextCheckAt:null};}}
    await writeWorker(client,input.projectId,row,m);await record(client,member,key,input.projectId,row.id,requestDigest,{kind:input.action,contactReceiptId,identityCertified:false,permissionsGranted:false});return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false)};
   });
   if(input.action==='PROCESS_KYC')return processKyc(session,input);
   if(input.action==='CANCEL_KYC_CHAT')return run(session,input,true,async(client,member,scope,project)=>{
    requireManager(member);const key=participantReceiptId(member.actorId,input.projectId,input.operationId);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    const prior=await receipt(client,member,key);
    if(prior){if(prior.metadata.requestDigest!==requestDigest||prior.entityId!==p.workerId||prior.metadata.kind!=='CANCEL_KYC_CHAT'||prior.metadata.challengeId!==p.challengeId)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true)};}
    const value=await cancelParticipantKycChat(client,member,project,{operationId:input.operationId,...p},{environment});
    await record(client,member,key,input.projectId,p.workerId,requestDigest,{kind:'CANCEL_KYC_CHAT',challengeId:p.challengeId,closureReceiptId:value.receiptId,reason:p.reason,identityCertified:false,permissionsGranted:false});
    await cancelParticipantKycChat.afterWrite(client,member,input);
    return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false)};
   },(client,member)=>cancelParticipantKycChat.beforeProject(client,member,input));
   if(input.action==='PREPARE_KYC_CHAT')return run(session,input,true,async(client,member,scope,project)=>{
    requireManager(member);if(typeof prepareKycChat!=='function')throw new WorkspaceError('PARTICIPANT_CHANNEL_ADAPTER_UNAVAILABLE',503);
    const key=participantReceiptId(member.actorId,input.projectId,input.operationId);await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    const row=await worker(client,input.projectId,p.workerId,true);if(!row.active||!['INVITED','ACTIVE'].includes(row.metadata?.participant?.status))throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);
    const prior=await receipt(client,member,key);if(prior){if(prior.metadata.requestDigest!==requestDigest||prior.entityId!==row.id||prior.metadata.kind!=='PREPARE_KYC_CHAT')throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true),kind:'PREPARE_KYC_CHAT',codeUnavailable:true,expiresAt:prior.metadata.expiresAt,challengeId:await preparedKycChatChallengeId(client,member,input.projectId,prior)};}
    const value=await prepareKycChat(client,member,project,{operationId:input.operationId,...p},{environment});
    const challengeId=/^kyc_chat_[a-f0-9]{32}$/.test(value.challengeId||'')?value.challengeId:undefined;
    await record(client,member,key,input.projectId,row.id,requestDigest,{kind:'PREPARE_KYC_CHAT',challengeReceiptId:value.receiptId,challengeId,expiresAt:value.expiresAt,identityCertified:false,permissionsGranted:false});
    const participant=publicParticipant(await worker(client,input.projectId,row.id));
    if(typeof prepareKycChat.afterWrite==='function')await prepareKycChat.afterWrite(client,member,project.id,{environment});
    const {code,...prepared}=value;return {scope,...prepared,...(challengeId&&value.codeUnavailable===false?{code,challengeId}:{codeUnavailable:true,challengeId}),receiptId:key,participant};
   },typeof prepareKycChat?.beforeProject==='function'?(client,member)=>prepareKycChat.beforeProject(client,member,input):undefined);
   const recorded=await run(session,context,false,async(client,member,scope)=>{requireManager(member);const prior=await receipt(client,member,participantReceiptId(member.actorId,input.projectId,input.operationId));if(!prior)return null;if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true)};});if(recorded)return recorded;
   let restoration=null;
   if(input.action==='RESTORE_ACCESS'){
    const target=await run(session,context,false,async(client,member)=>{requireManager(member);const row=await worker(client,input.projectId,p.workerId),part=row.metadata?.participant;if(!row.active||part?.status!=='REVOKED'||!part.clerkUserId)throw new WorkspaceError('PARTICIPANT_REACTIVATION_REVIEW_REQUIRED',409);const current=(await client.query(`SELECT tm."clerkRole",u."clerkUserId" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" JOIN public."ProjectMembership" pm ON pm."tenantMembershipId"=tm.id WHERE pm."projectId"=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' AND u."clerkUserId"=$3`,[input.projectId,member.organizationId,part.clerkUserId])).rows;if(current.length!==1)throw new WorkspaceError('PARTICIPANT_REACTIVATION_REVIEW_REQUIRED',409);return current[0];});
    restoration=await identity.verifyMembership({userId:target.clerkUserId,organizationId:session.organizationId});if(restoration.role!==target.clerkRole)throw new WorkspaceError('PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED',403);
   }
   if(input.action==='ASSIGN_EXISTING'){
    const target=await run(session,context,false,async(client,member,scope)=>{if(member.role!=='ADMIN')throw new WorkspaceError('PARTICIPANT_INVITE_REQUIRED',403);const prior=await receipt(client,member,participantReceiptId(member.actorId,input.projectId,input.operationId));if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {done:{scope,...await currentOutcome(client,input.projectId,prior,true)}};}const candidate=await worker(client,input.projectId,p.workerId);if(['PENDING','CLAIMED'].includes(candidate.metadata?.participant?.kycChatChallenge?.status))throw new WorkspaceError('PARTICIPANT_KYC_CHAT_CLOSURE_REQUIRED',409);const rows=(await client.query(`SELECT tm.id,u."clerkUserId",u."primaryEmail",tm."clerkRole" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm.id=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE'`,[p.membershipId,member.organizationId])).rows;if(rows.length!==1)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);return rows[0];});
    if(target.done)return target.done;
    const proof=await identity.verifyMembership({userId:target.clerkUserId,organizationId:session.organizationId});const email=await identity.verifiedEmail(target.clerkUserId);if(proof.role!==target.clerkRole||typeof email!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||target.primaryEmail!==null&&(typeof target.primaryEmail!=='string'||email!==target.primaryEmail.toLowerCase()))throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
    return run(session,context,true,async(client,member,scope)=>{if(member.role!=='ADMIN')throw new WorkspaceError('PARTICIPANT_INVITE_REQUIRED',403);const key=participantReceiptId(member.actorId,input.projectId,input.operationId),prior=await receipt(client,member,key);if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {scope,...await currentOutcome(client,input.projectId,prior,true)};}
     const current=(await client.query(`SELECT tm.id,u."clerkUserId",u."primaryEmail",tm."clerkRole" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm.id=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' FOR SHARE OF tm,u`,[p.membershipId,member.organizationId])).rows;if(current.length!==1||current[0].clerkUserId!==target.clerkUserId||current[0].clerkRole!==proof.role||current[0].primaryEmail!==target.primaryEmail||current[0].primaryEmail!==null&&current[0].primaryEmail.toLowerCase()!==email)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
     const row=await worker(client,input.projectId,p.workerId,true),m=metadata(row);if(row.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(!row.active||m.siteRegister?.version!==1)throw new WorkspaceError('PARTICIPANT_ROSTER_REVIEW_REQUIRED',409);if(['PENDING','CLAIMED'].includes(m.participant?.kycChatChallenge?.status))throw new WorkspaceError('PARTICIPANT_KYC_CHAT_CLOSURE_REQUIRED',409);if(m.participant?.clerkUserId||['INVITED','ACTIVE'].includes(m.participant?.status))throw new WorkspaceError('PARTICIPANT_ALREADY_INVITED',409);
     const duplicates=(await client.query(`SELECT id FROM public."Worker" WHERE "projectId"=$1 AND id<>$2 AND metadata->'participant'->>'clerkUserId'=$3 AND metadata->'participant'->>'status'='ACTIVE'`,[input.projectId,row.id,target.clerkUserId])).rows;if(duplicates.length)throw new WorkspaceError('PARTICIPANT_IDENTITY_CONFLICT',409);
     const acceptedPermissions=await resolvedFieldPermissions(client,row,{organizationId:member.organizationId,projectId:input.projectId});const pm=(await client.query(`SELECT id FROM public."ProjectMembership" WHERE "projectId"=$1 AND "tenantMembershipId"=$2 FOR UPDATE`,[input.projectId,target.id])).rows[0];if(pm)await client.query(`UPDATE public."ProjectMembership" SET status='ACTIVE',"updatedAt"=clock_timestamp() WHERE id=$1`,[pm.id]);else await client.query(`INSERT INTO public."ProjectMembership"(id,"projectId","tenantMembershipId",status,"updatedAt") VALUES($1,$2,$3,'ACTIVE',clock_timestamp())`,[id('projectmember'),input.projectId,target.id]);
     m.participant={version:1,status:'ACTIVE',clerkUserId:target.clerkUserId,permissions:acceptedPermissions,invitation:null,acceptanceReceiptId:key,kyc:{version:1,status:'NOT_SUBMITTED'}};await writeWorker(client,input.projectId,row,m);await record(client,member,key,input.projectId,row.id,requestDigest,{kind:'EXISTING_ACCOUNT_ASSIGNED',membershipId:target.id,reason:p.reason,identityCertified:false,whatsAppAccessGranted:false});return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false)};
    },async(client,member)=>{
     if(member.role!=='ADMIN')throw new WorkspaceError('PARTICIPANT_INVITE_REQUIRED',403);
     // Serialize the new cross-work participation binding against every current
     // operation of this account, before taking the destination Project lock.
     const users=(await client.query(`SELECT id FROM public."PlatformUser" WHERE "clerkUserId"=$1 FOR UPDATE`,[target.clerkUserId])).rows;
     if(users.length!==1)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
     const current=(await client.query(`SELECT tm.id,u."clerkUserId",u."primaryEmail",tm."clerkRole" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE tm.id=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' FOR UPDATE OF tm`,[p.membershipId,member.organizationId])).rows;
     if(current.length!==1||current[0].clerkUserId!==target.clerkUserId||current[0].clerkRole!==proof.role||current[0].primaryEmail!==target.primaryEmail)throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
    });
   }
   if(input.action==='RECOVER_INVITATION'){
    const invite=await run(session,context,false,async(client,member)=>{requireManager(member);const row=await worker(client,input.projectId,p.workerId);const invite=row.metadata?.participant?.invitation;if(!invite||invite.id!==p.invitationId||row.metadata.participant.status==='REVOKED')throw new WorkspaceError('PARTICIPANT_INVITATION_UNAVAILABLE',404);return {...invite,organizationId:session.organizationId};});
    const found=await identity.findInvitation({organizationId:session.organizationId,invitationId:invite.id});if(!found)throw new WorkspaceError('PARTICIPANT_INVITATION_UNCONFIRMED',503);return finalizeInvitation(session,context,p.workerId,invite.id,found);
   }
   const prepared=await run(session,context,true,async(client,member,scope)=>{
    requireManager(member);const key=participantReceiptId(member.actorId,input.projectId,input.operationId),prior=await receipt(client,member,key);
    if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('PARTICIPANT_OPERATION_CONFLICT',409);return {done:{scope,...await currentOutcome(client,input.projectId,prior,true)}};}
    const row=await worker(client,input.projectId,p.workerId,true),m=metadata(row);if(row.revision!==p.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);
    if(input.action==='INVITE'){
     if(!participantInviter(member,session))throw new WorkspaceError('PARTICIPANT_INVITE_REQUIRED',403);
     if(!row.active||m.siteRegister?.version!==1)throw new WorkspaceError('PARTICIPANT_ROSTER_REVIEW_REQUIRED',409);
     if(['PENDING','CLAIMED'].includes(m.participant?.kycChatChallenge?.status))throw new WorkspaceError('PARTICIPANT_KYC_CHAT_CLOSURE_REQUIRED',409);
     const existing=m.participant?.invitation;if(existing){if(existing.operationId===input.operationId&&existing.requestDigest===requestDigest)throw new WorkspaceError('PARTICIPANT_INVITATION_UNCONFIRMED',503);const retired=m.participant.status==='REVOKED'&&!m.participant.clerkUserId;const expired=m.participant.status==='INVITED'&&existing.state==='SENT'&&Date.parse(existing.expiresAt)<Date.now();if(!retired&&!expired)throw new WorkspaceError('PARTICIPANT_ALREADY_INVITED',409);}
     const duplicate=(await client.query(`SELECT id FROM public."Worker" WHERE "projectId"=$1 AND id<>$3 AND metadata->'participant'->'invitation'->>'email'=$2 AND metadata->'participant'->>'status'<>'REVOKED' LIMIT 1`,[input.projectId,p.email,row.id])).rows;if(duplicate.length)throw new WorkspaceError('PARTICIPANT_EMAIL_ALREADY_INVITED',409);
     const invitation={id:id('invite'),email:p.email,state:'ATTEMPTED',providerId:null,expiresAt:new Date(Date.now()+7*86400000).toISOString(),operationId:input.operationId,createdBy:member.actorId,requestDigest};
     m.participant={version:1,status:'INVITED',clerkUserId:null,permissions:{attendance:false,report:false},invitation,kyc:{version:1,status:'NOT_SUBMITTED'}};
     if(p.whatsAppConsent){const phone=(await client.query('SELECT phone FROM public."Worker" WHERE id=$1 AND "projectId"=$2',[row.id,input.projectId])).rows[0]?.phone;await authorizeParticipantOnboarding(client,member,input.projectId,{...row,phone},m,input.operationId);}
     await writeWorker(client,input.projectId,row,m);
     await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'participant.invitation.attempted','Worker',$4,$5::jsonb)`,[key+'_attempt',member.organizationId,member.actorId,row.id,JSON.stringify({version:1,projectId:input.projectId,invitationId:invitation.id,requestDigest,deliveryConfirmed:false})]);
     return {invite:invitation,workerId:row.id};
    }
    const part=m.participant;if(part?.version!==1)throw new WorkspaceError('PARTICIPANT_UNAVAILABLE',404);
    if(input.action==='REVOKE'){
     if(part.status==='REVOKED')throw new WorkspaceError('PARTICIPANT_ALREADY_REVOKED',409);
     if(part.channelIdentity)part.channelIdentity=invalidateWorkerChannelIdentity(m,{reasonCode:'PARTICIPATION_REVOKED'}).participant.channelIdentity;
     part.status='REVOKED';part.permissions={attendance:false,report:false};if(part.invitation)part.invitation={...part.invitation,state:'REVOKED'};
     // Revoke the exact assigned project, never another project or tenant.
     if(part.clerkUserId)await client.query(`UPDATE public."ProjectMembership" pm SET status='DISABLED',"updatedAt"=clock_timestamp() FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" WHERE pm."tenantMembershipId"=tm.id AND pm."projectId"=$1 AND tm."organizationId"=$2 AND tm."tenantRole"='AUDITOR' AND u."clerkUserId"=$3`,[input.projectId,member.organizationId,part.clerkUserId]);
    }else if(input.action==='RESTORE_ACCESS'){
     if(!row.active||part.status!=='REVOKED'||!/^user_[A-Za-z0-9]+$/.test(part.clerkUserId||''))throw new WorkspaceError('PARTICIPANT_REACTIVATION_REVIEW_REQUIRED',409);
     const authorized=(await client.query(`SELECT tm.id,tm."clerkRole" FROM public."TenantMembership" tm JOIN public."PlatformUser" u ON u.id=tm."userId" JOIN public."ProjectMembership" pm ON pm."tenantMembershipId"=tm.id WHERE pm."projectId"=$1 AND tm."organizationId"=$2 AND tm.status='ACTIVE' AND u."clerkUserId"=$3 FOR SHARE OF tm,u`,[input.projectId,member.organizationId,part.clerkUserId])).rows;
     if(authorized.length!==1||part.clerkUserId!==restoration?.userId||authorized[0].clerkRole!==restoration.role)throw new WorkspaceError('PARTICIPANT_REACTIVATION_REVIEW_REQUIRED',409);
     const acceptedPermissions=await resolvedFieldPermissions(client,row,{organizationId:member.organizationId,projectId:input.projectId});await client.query(`UPDATE public."ProjectMembership" SET status='ACTIVE',"updatedAt"=clock_timestamp() WHERE "projectId"=$1 AND "tenantMembershipId"=$2`,[input.projectId,authorized[0].id]);part.status='ACTIVE';part.permissions=acceptedPermissions;if(part.invitation)part.invitation={...part.invitation,state:'ACCEPTED'};
    }else{
     if(part.status!=='ACTIVE'||!row.active||part.kyc?.status!=='PENDING_REVIEW'||part.kyc.submissionId!==p.submissionId)throw new WorkspaceError('PARTICIPANT_KYC_NOT_PENDING',409);
     if(part.clerkUserId===session.userId)throw new WorkspaceError('PARTICIPANT_SELF_REVIEW_REJECTED',403);
     const submitted=(await client.query(`SELECT metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='participant.operation.recorded' AND metadata->>'kind'='KYC_SUBMITTED' AND metadata->>'submissionId'=$3`,[member.organizationId,row.id,p.submissionId])).rows;
     if(submitted.length!==1||submitted[0].metadata.contentHash!==part.kyc.contentHash||!participantKycImageSet(part.kyc,{receipt:submitted[0].metadata,projectId:input.projectId}))throw new WorkspaceError('PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED',409);
     const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now.toISOString();part.kyc={...part.kyc,status:p.decision,review:{decision:p.decision,reason:p.reason,actorId:member.actorId,recordedAt:now}};
    }
    await writeWorker(client,input.projectId,row,m);await record(client,member,key,input.projectId,row.id,requestDigest,{kind:input.action,reason:p.reason,decision:p.decision||null,submissionId:p.submissionId||null,channelBindingId:part.channelIdentity?.binding?.id||null,channelBindingRevoked:part.channelIdentity?.binding?.status==='REVOKED',identityCertified:false});
    return {done:{scope,...await currentOutcome(client,input.projectId,await receipt(client,member,key),false)}};
   });
   if(prepared.done)return prepared.done;
   try{const result=await identity.createInvitation({organizationId:session.organizationId,inviterUserId:session.organizationRole==='org:admin'?session.userId:null,email:prepared.invite.email,invitationId:prepared.invite.id});return await finalizeInvitation(session,context,prepared.workerId,prepared.invite.id,result);}
   catch(error){throw error instanceof WorkspaceError?error:new WorkspaceError('PARTICIPANT_INVITATION_UNCONFIRMED',503);}
  },
  status(session,context){participantContext(context);if(!operationId(context.operationId))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');return runIdentity(session,context,false,async(client,member,scope)=>{
   const found=await receipt(client,member,participantReceiptId(member.actorId,context.projectId,context.operationId));if(found){
    if(context.workerId!==undefined&&found.metadata?.kind!=='PROCESS_KYC')throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
    if(found.metadata?.projectId!==context.projectId)throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
    if(member.identityOnly&&!['KYC_SUBMITTED','INVITATION_ACCEPTED','REVOKE_ONBOARDING_CONTACT'].includes(found.metadata.kind))throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
    if(found.metadata.kind===PRIVATE_BANK_RECEIPT_KIND)return privateBankStatus(client,member,session,{...context,operationId:context.operationId.toLowerCase(),workerId:found.entityId,action:found.metadata.bankAction},scope);
    if(EMPLOYEE_INTAKE_ACTIONS.includes(found.metadata.kind)){if(member.role!=='ADMIN')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);return employeeIntakeOutcome(found,scope,context.operationId);}
     if(found.metadata.kind==='PROCESS_KYC'){if(context.workerId!==undefined&&(context.workerId!==found.entityId||context.submissionId!==found.metadata.submissionId))throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);return {scope,state:'RECORDED',...await ocrOutcome(client,member,session,{...context,workerId:found.entityId,submissionId:found.metadata.submissionId},found)};}
     if(found.metadata.kind==='PREPARE_KYC_CHAT'){requireManager(member);const row=await worker(client,context.projectId,found.entityId);if(!row.active||!['INVITED','ACTIVE'].includes(row.metadata?.participant?.status))throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);return {scope,state:'RECORDED',...await currentOutcome(client,context.projectId,found,true),kind:'PREPARE_KYC_CHAT',codeUnavailable:true,expiresAt:found.metadata.expiresAt,challengeId:await preparedKycChatChallengeId(client,member,context.projectId,found)};}
    if(found.metadata.kind==='CANCEL_KYC_CHAT')requireManager(member);
    if(found.entityType==='TenantMembership'&&found.metadata.kind==='OFFICE_ROLE_CHANGED'){if(member.role!=='ADMIN')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);}
    else if(found.entityType==='Worker'){if(!canManageParticipants(member))await assertOwnParticipant(client,member,session,context.projectId,found.entityId);}
    else throw new WorkspaceError('PARTICIPANT_RECEIPT_INVALID',409);
    if(found.metadata.kind==='KYC_SUBMITTED'){
     if(found.metadata.biometricNoticeVersion===PARTICIPANT_PRECOMMIT_BIOMETRIC_NOTICE_VERSION){const storedContext=await capture.lookup(client,{actorId:member.actorId,organizationId:member.organizationId,projectId:context.projectId,operationId:context.operationId}),owned=await assertOwnParticipant(client,member,session,context.projectId,found.entityId);if(!storedContext)throw new WorkspaceError('FACIAL_RECEIPT_UNCONFIRMED',409);await capture.verifyCommittedReceipt(client,{storedContext,currentContext:facialContext(member,owned,context),receiptId:found.id});}
     const row=await worker(client,context.projectId,found.entityId),k=row.metadata?.participant?.kyc;
     // Missing receipt consent must not turn the same three-image submission
     // into a legacy receipt. Older two-image receipts keep their current-view
     // replay semantics when a different presentation is now authorized.
     const same=k?.submissionId===found.metadata.submissionId;
     if(participantKycReceiptHasDocumentBack(found.metadata)||same&&participantKycHasDocumentBack(k)){
      if(!participantKycDocumentBackReceipt(found.metadata,{projectId:context.projectId})||same&&!participantKycImageSet(k,{receipt:found.metadata,projectId:context.projectId}))throw new WorkspaceError('PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED',409);
      if(!same)return {scope,state:'RECORDED',...await currentOutcome(client,context.projectId,found,true,member.actorId),kycSubmissionReceipt:participantKycHistoricalBackReceipt(found)};
     }
    }
    return {scope,state:'RECORDED',...await currentOutcome(client,context.projectId,found,true,member.actorId)};
   }
    const facialStored=await capture.lookup(client,{actorId:member.actorId,organizationId:member.organizationId,projectId:context.projectId,operationId:context.operationId.toLowerCase()});
    if(facialStored){const row=await assertOwnParticipant(client,member,session,context.projectId,facialStored.workerId),currentContext=facialContext(member,row,{...context,operationId:context.operationId.toLowerCase()}),facial=await capture.statusInTransaction(client,{context:facialStored,currentContext});if(facial)return {scope,projectId:context.projectId,operationId:context.operationId.toLowerCase(),state:'FACIAL_PRECOMMIT',saved:false,definitive:false,facial};}
    if(context.workerId!==undefined){
     if(member.identityOnly)throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);requireManager(member);
     if(!workspaceId(context.workerId)||!workspaceId(context.submissionId))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');
     const row=await worker(client,context.projectId,context.workerId),k=ocrParticipant(row,session,context.submissionId),input={...context,payload:{workerId:context.workerId,submissionId:context.submissionId}};
     if(!ocrConsentCurrent(k))throw new WorkspaceError('PARTICIPANT_OCR_CONSENT_REQUIRED',409);await assertOcrEvidence(client,member,input,k);
     if(usage){const pending=await usage.resourcePending(client,member,ocrResource(input,k));if(pending)return heldOcr(input,k,'ORGANIZATION_USAGE_RESULT_PENDING',pending);
      if(k.processing?.operationId===context.operationId&&k.processing?.usage){const current=await usage.resourceProjection(client,member,{receiptId:k.processing.usage.receiptId,resourceType:'Worker',resourceId:row.id,projectId:context.projectId});if(current.state!=='RESERVED')return heldOcr(input,k,'ORGANIZATION_USAGE_ALREADY_DISPATCHED',current);}}
    }
    if(member.identityOnly)return {scope,state:'NOT_OBSERVED',definitive:false};
    const processing=(await client.query(`SELECT ${columns} FROM public."Worker" WHERE "projectId"=$1 AND metadata->'participant'->'kyc'->'processing'->>'operationId'=$2 AND metadata->'participant'->'kyc'->'processing'->>'actorId'=$3`,[context.projectId,context.operationId.toLowerCase(),member.actorId])).rows.filter(row=>row.metadata?.participant?.kyc?.processing?.status==='RUNNING');
    if(processing.length===1){requireManager(member);const row=processing[0],k=ocrParticipant(row,session,row.metadata.participant.kyc.submissionId,{pending:true}),now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;
     return {scope,state:'PROCESSING',definitive:false,workerId:row.id,submissionId:k.submissionId,expiresAt:k.processing.expiresAt,retryAfterExpiration:!k.processing.usage&&Date.parse(k.processing.expiresAt)<=now.getTime()};}
    const pending=(await client.query(`SELECT ${columns} FROM public."Worker" WHERE "projectId"=$1 AND metadata->'participant'->'invitation'->>'operationId'=$2 AND metadata->'participant'->'invitation'->>'createdBy'=$3`,[context.projectId,context.operationId.toLowerCase(),member.actorId])).rows;
   if(pending.length===1&&!canManageParticipants(member))await assertOwnParticipant(client,member,session,context.projectId,pending[0].id);
   return {scope,state:pending.length===1?'INVITATION_UNCONFIRMED':'NOT_OBSERVED',definitive:false,...(pending.length===1?{participant:publicParticipant(pending[0])}:{})};
  });},
  async join(session,input,{accept=false}={}){
   participantKeys(input,accept?['invitationId','operationId']:['invitationId']);if(!/^invite_[a-f0-9]{32}$/.test(input.invitationId||'')||(accept&&!operationId(input.operationId)))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');requireWorkspaceIdentity(session);
   if(!accept){const restored=await joinTransaction(session,false,async client=>{const row=await invitedWorker(client,session,input.invitationId);return row.metadata.participant.status==='ACTIVE'?acceptedInvitation(client,session,row):null;});if(restored)return restored;}
   const preliminary=await joinTransaction(session,false,client=>invitedWorker(client,session,input.invitationId));
   const invite=preliminary.metadata.participant.invitation,primaryEmail=await identity.verifiedEmail(session.userId);
   // The selector comes exclusively from the server's canonical invitation.
   // A verified secondary can accept it without replacing the account primary.
   const email=primaryEmail===invite.email?primaryEmail:await identity.verifiedEmail(session.userId,invite.email);
   if(email!==invite.email)throw new WorkspaceError('PARTICIPANT_EMAIL_MISMATCH',403);
   const provider=await identity.findInvitation({organizationId:session.organizationId,invitationId:invite.id});matchProvider(invite,provider);
   if(provider.state!=='accepted'||provider.id!==invite.providerId)throw new WorkspaceError('PARTICIPANT_PROVIDER_ACCEPTANCE_REQUIRED',403);
   const providerMember=await identity.verifyMembership({userId:session.userId,organizationId:session.organizationId,invitationId:invite.id});if(providerMember.role!=='org:member')throw new WorkspaceError('PARTICIPANT_MEMBER_SESSION_REQUIRED',403);
   if(!accept)return joinTransaction(session,false,async client=>{const row=await invitedWorker(client,session,input.invitationId),current=row.metadata.participant.invitation;if(current.email!==email||current.providerId!==provider.id)throw new WorkspaceError('PARTICIPANT_EMAIL_MISMATCH',403);if(row.metadata.participant.status==='ACTIVE')return acceptedInvitation(client,session,row);if(row.metadata.participant.status!=='INVITED'||current.state!=='SENT'||!Number.isFinite(Date.parse(current.expiresAt))||Date.parse(current.expiresAt)<Date.now())throw new WorkspaceError('PARTICIPANT_INVITATION_EXPIRED',410);return {invitationId:invite.id,projectName:row.projectName,organizationName:row.organizationName,participantName:row.name,state:row.metadata.participant.status,canAccept:true};});
   return joinTransaction(session,true,async client=>{
    for(const lock of [...new Set(['participant-user:'+session.userId,'participant-email:'+primaryEmail,'participant-email:'+email])].sort())await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[lock]);
    const discovered=await invitedWorker(client,session,input.invitationId),pending=await preparePendingCompanyKycAcceptance(client,{row:discovered,clerkUserId:session.userId});
    const pendingIdentity=pending?await joinIdentity(client,discovered,session,primaryEmail,email):null;
    if(pending)await lockPendingCompanyKycAcceptanceProjects(client,{actorId:pendingIdentity.user.id,membershipId:pendingIdentity.member.id});
    // Match the workspace lock order: canonical identity and membership before
    // the project/worker. Joining another worksite cannot deadlock a field write.
    if(!pending){await client.query(`SELECT id FROM public."PlatformUser" WHERE "clerkUserId"=$1 FOR UPDATE`,[session.userId]);
    await client.query(`SELECT m.id FROM public."TenantMembership" m JOIN public."PlatformUser" u ON u.id=m."userId" JOIN public."Organization" o ON o.id=m."organizationId" WHERE u."clerkUserId"=$1 AND o."clerkOrganizationId"=$2 FOR UPDATE OF m`,[session.userId,session.organizationId]);}
    const row=await invitedWorker(client,session,input.invitationId,true),m=metadata(row),part=m.participant;
    if(part.invitation.email!==email||part.invitation.providerId!==provider.id)throw new WorkspaceError('PARTICIPANT_EMAIL_MISMATCH',403);
    if(part.status==='ACTIVE'){if(part.clerkUserId!==session.userId)throw new WorkspaceError('PARTICIPANT_IDENTITY_CONFLICT',409);return acceptedInvitation(client,session,row);}
    if(part.status!=='INVITED'||part.invitation.state!=='SENT'||Date.parse(part.invitation.expiresAt)<Date.now())throw new WorkspaceError('PARTICIPANT_INVITATION_EXPIRED',410);
    const {user,member}=pendingIdentity||await joinIdentity(client,row,session,primaryEmail,email);
    const projectMember=(await client.query(`SELECT id,status FROM public."ProjectMembership" WHERE "projectId"=$1 AND "tenantMembershipId"=$2 FOR UPDATE`,[row.projectId,member.id])).rows[0];if(projectMember?.status==='DISABLED')throw new WorkspaceError('PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED',409);
    if(!projectMember)await client.query(`INSERT INTO public."ProjectMembership"(id,"projectId","tenantMembershipId",status,"updatedAt") VALUES($1,$2,$3,'ACTIVE',clock_timestamp())`,[id('projectmember'),row.projectId,member.id]);
    const duplicate=(await client.query(`SELECT id FROM public."Worker" WHERE "projectId"=$1 AND id<>$2 AND metadata->'participant'->>'clerkUserId'=$3 AND metadata->'participant'->>'status'='ACTIVE'`,[row.projectId,row.id,session.userId])).rows;if(duplicate.length)throw new WorkspaceError('PARTICIPANT_IDENTITY_CONFLICT',409);
    const key=participantReceiptId(user.id,row.projectId,input.operationId),memberContext={organizationId:row.organizationId,actorId:user.id};part.status='ACTIVE';part.clerkUserId=session.userId;part.permissions=await resolvedFieldPermissions(client,row,{organizationId:memberContext.organizationId,projectId:row.projectId});part.invitation.state='ACCEPTED';part.acceptanceReceiptId=key;
    await adoptParticipantChannelKyc(client,{row,participant:part,invitationId:input.invitationId,actorId:user.id,clerkUserId:session.userId,acceptanceReceiptId:key});
    // Only the actual verified JOIN may make the identity phase durable. This
    // stays in the same transaction as acceptance; HTTP scheduling is optional.
    let onboardingReference;
    if(part.onboardingDelivery?.deliveryVersion===2){const now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;if(queueParticipantOnboardingIdentity(part,now.toISOString()))onboardingReference={projectId:row.projectId,workerId:row.id};}
    if(pending){await record(client,memberContext,key,row.projectId,row.id,digest([row.id,input.invitationId,session.userId,email]),{kind:'INVITATION_ACCEPTED',invitationId:input.invitationId,identityCertified:false,whatsAppAccessGranted:false});await bindPendingCompanyKycAcceptance(client,{row,participant:part,actorId:user.id,clerkUserId:session.userId,acceptanceReceiptId:key});}
    await writeWorker(client,row.projectId,row,m);if(!pending)await record(client,memberContext,key,row.projectId,row.id,digest([row.id,input.invitationId,session.userId,email]),{kind:'INVITATION_ACCEPTED',invitationId:input.invitationId,identityCertified:false,whatsAppAccessGranted:false});if(pending)await fencePendingCompanyKycAcceptance(client,{environment});return {saved:true,replayed:false,joined:true,projectId:row.projectId,receiptId:key,...(onboardingReference?{onboardingReference}:{})};
   });
  },
   async submitKyc(session,body){const input=participantKycInput(body),fingerprint=digest([input.projectId,input.scope,input.workerId,input.revision,input.noticeVersion,input.front.digest,input.selfie.digest,...(input.ocrNoticeVersion?[input.ocrNoticeVersion,input.ocrConsent]:[]),...(input.biometricNoticeVersion?[input.biometricNoticeVersion,input.biometricConsent]:[]),...(input.biometricMode?[input.biometricMode,input.biometricManualFromOperationId||null]:[]),...(input.back?[input.back.digest,input.backConsent,input.backNoticeVersion,input.backNoticeSha256]:[])]);
   const preflight=await runIdentity(session,input,false,async(client,member,scope)=>{const key=participantReceiptId(member.actorId,input.projectId,input.operationId),prior=await receipt(client,member,key);if(prior)return {done:{scope,...await verifiedOwnKycReplay(client,member,session,input,prior,fingerprint)}};
    const row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId);if(row.revision!==input.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(['APPROVED','PENDING_REVIEW'].includes(row.metadata.participant.kyc?.status))throw new WorkspaceError('PARTICIPANT_KYC_ALREADY_SUBMITTED',409);return {key,actorId:member.actorId,organizationId:member.organizationId,facialContext:facialContext(member,row,input)};});
   if(preflight.done)return preflight.done;
   const captureSet=[['DOCUMENT_FRONT',input.front],['SELFIE',input.selfie],...(input.back?[['DOCUMENT_BACK',input.back]]:[])];
   const captureReplay=new WorkspaceError('PARTICIPANT_KYC_ALREADY_SUBMITTED',409);let captureReplayResult,facialTicket=null;
    const unknownFacial=async()=>{if(facialTicket)try{await capture.unknown(facialTicket);}catch{/* Preserve the original failure and durable uncertainty. */}};
   const verifyCaptureAuthority=()=>runIdentity(session,input,Boolean(input.biometricMode),async(client,member,scope)=>{if(member.organizationId!==preflight.organizationId||member.actorId!==preflight.actorId)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);const prior=await receipt(client,member,preflight.key);if(prior){captureReplayResult={scope,...await verifiedOwnKycReplay(client,member,session,input,prior,fingerprint)};if(facialTicket){const current=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock:Boolean(input.biometricMode)});await capture.reconcileReplay(client,facialTicket,{currentContext:facialContext(member,current,input),receiptId:prior.id});}throw captureReplay;}const row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId);if(row.revision!==input.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(['APPROVED','PENDING_REVIEW'].includes(row.metadata.participant.kyc?.status))throw new WorkspaceError('PARTICIPANT_KYC_ALREADY_SUBMITTED',409);});
    const withAuthority=({requireSource},callback)=>runIdentity(session,input,true,async(client,member)=>{if(member.organizationId!==preflight.organizationId||member.actorId!==preflight.actorId)throw new WorkspaceError('PARTICIPANT_ACCESS_REQUIRED',403);const row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock:true}),currentContext=facialContext(member,row,input);if(requireSource){const prior=await receipt(client,member,preflight.key);if(prior){captureReplayResult={scope:input.scope,...await verifiedOwnKycReplay(client,member,session,input,prior,fingerprint,{lock:true})};if(facialTicket)await capture.reconcileReplay(client,facialTicket,{currentContext,receiptId:prior.id});throw captureReplay;}if(row.revision!==input.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(!currentContext.canSubmitKyc)throw new WorkspaceError('PARTICIPANT_KYC_ALREADY_SUBMITTED',409);}return callback(client,currentContext);});
    let prepared;try{const context={...preflight.facialContext};delete context.canSubmitKyc;prepared=await capture.prepareCapture({context,images:captureSet.map(([kind,image])=>({kind,image})),biometricMode:input.biometricMode||null,biometricConsent:input.biometricMode?{allowed:input.biometricConsent,noticeVersion:input.biometricNoticeVersion,noticeSha256:participantBiometricNotice(input.biometricNoticeVersion).sha256}:null,...(input.biometricManualFromOperationId?{manualFromOperationId:input.biometricManualFromOperationId}:{}),withAuthority,beforeAssess:verifyCaptureAuthority});facialTicket=prepared.facialTicket;}catch(error){if(error===captureReplay)return captureReplayResult;throw error;}
    const {captureQuality,captureSet:ownedCaptureSet}=prepared,beforeExternal=facialTicket?async()=>{await verifyCaptureAuthority();await capture.fencePersistence(facialTicket);}:null;
    if(facialTicket&&!participantKycUploadGuarded(upload)){await unknownFacial();throw new WorkspaceError('PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED',503);}

   const images=[];
   try{
   for(const {kind,image} of ownedCaptureSet){await verifyCaptureAuthority();if(facialTicket)await capture.fencePersistence(facialTicket);let url;try{url=await upload(image.bytes.toString('base64'),'participant-kyc-'+digest([preflight.organizationId,input.projectId,input.workerId,input.operationId,kind]),image.contentType,...(beforeExternal?[beforeExternal]:[]));}catch(error){if(error===captureReplay)throw error;throw error instanceof WorkspaceError?error:new WorkspaceError('PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED',503);}images.push({id:kind==='SELFIE'?'selfie':kind==='DOCUMENT_BACK'?'document-back':'document-front',kind,url,contentType:image.contentType,bytes:image.bytes.length,sha256:image.digest});}
   }catch(error){if(error===captureReplay)return captureReplayResult;await unknownFacial();throw error;}
    try{return await runIdentity(session,input,true,async(client,member,scope)=>{const prior=await receipt(client,member,preflight.key);if(prior){const result={scope,...await verifiedOwnKycReplay(client,member,session,input,prior,fingerprint,{lock:true})};if(facialTicket){const current=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock:true});await capture.reconcileReplay(client,facialTicket,{currentContext:facialContext(member,current,input),receiptId:prior.id});}return result;}
    const row=await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock:true});if(row.revision!==input.revision)throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);if(['APPROVED','PENDING_REVIEW'].includes(row.metadata.participant.kyc?.status))throw new WorkspaceError('PARTICIPANT_KYC_ALREADY_SUBMITTED',409);
    const persist=async({adoptKyc=null,facialPrecommit=null}={})=>{
    const m=metadata(row),submissionId=id('kyc'),contentHash=digest(images.map(image=>[image.kind,image.sha256,image.bytes,image.contentType])),now=(await client.query('SELECT clock_timestamp() AS now')).rows[0].now.toISOString();
    if(m.participant.channelIdentity)m.participant.channelIdentity=invalidateWorkerChannelIdentity(m,{at:now,reasonCode:'KYC_RESUBMITTED'}).participant.channelIdentity;
    m.participant.kyc={version:1,status:'PENDING_REVIEW',submissionId,noticeVersion:PARTICIPANT_NOTICE_VERSION,noticeSha256:digest(PARTICIPANT_NOTICE),consentRecorded:true,submittedAt:now,contentHash,images,captureQuality,...(input.biometricMode?{biometricMode:input.biometricMode}:{}),...(input.back?{documentBackConsent:{allowed:true,noticeVersion:input.backNoticeVersion,noticeSha256:input.backNoticeSha256,recordedAt:now}}:{}),ocrConsent:{allowed:input.ocrConsent===true,noticeVersion:input.ocrNoticeVersion,noticeSha256:input.ocrNoticeVersion?participantOcrNotice(input.ocrNoticeVersion).sha256:null,recordedAt:now},biometricConsent:{allowed:input.biometricConsent===true,noticeVersion:input.biometricNoticeVersion,noticeSha256:input.biometricNoticeVersion?participantBiometricNotice(input.biometricNoticeVersion).sha256:null,recordedAt:now}};const adoption={kyc:m.participant.kyc,organizationId:member.organizationId,projectId:input.projectId,workerId:row.id,sourceReceiptId:preflight.key,sourceActorId:member.actorId};if(adoptKyc)await adoptKyc(m.participant.kyc,adoption);else enqueueParticipantPreanalysis(adoption);if(input.back&&!participantKycImageSet(m.participant.kyc))throw new WorkspaceError('PARTICIPANT_PRIVATE_STORAGE_UNCONFIRMED',503);await writeWorker(client,input.projectId,row,m);
    await record(client,member,preflight.key,input.projectId,row.id,fingerprint,{kind:'KYC_SUBMITTED',submissionId,contentHash,captureQuality,...(input.biometricMode?{biometricMode:input.biometricMode}:{}),...(facialPrecommit?{facialPrecommit}:{}),noticeVersion:PARTICIPANT_NOTICE_VERSION,...(input.back?{documentBackConsentRecorded:true,documentBackNoticeVersion:input.backNoticeVersion,documentBackNoticeSha256:input.backNoticeSha256}:{}),ocrConsentRecorded:input.ocrConsent===true,ocrNoticeVersion:input.ocrNoticeVersion,ocrNoticeSha256:input.ocrNoticeVersion?participantOcrNotice(input.ocrNoticeVersion).sha256:null,biometricConsentRecorded:input.biometricConsent===true,biometricNoticeVersion:input.biometricNoticeVersion,biometricNoticeSha256:input.biometricNoticeVersion?participantBiometricNotice(input.biometricNoticeVersion).sha256:null,identityCertified:false});return {scope,...await currentOutcome(client,input.projectId,await receipt(client,member,preflight.key),false)};
    };return facialTicket?capture.commit(client,facialTicket,{currentContext:facialContext(member,row,input),write:persist}):persist();
    });}catch(error){await unknownFacial();throw error;}
   },
async downloadKyc(session,context){participantContext(context);if(!workspaceId(context.workerId)||!['document-front','selfie','document-back'].includes(context.imageId))throw new WorkspaceError('PARTICIPANT_INPUT_INVALID');
   async function evidence(client,member){
    const row=await worker(client,context.projectId,context.workerId);if(!canManageParticipants(member))await assertOwnParticipant(client,member,session,context.projectId,row.id);
    const k=row.metadata?.participant?.kyc,image=Array.isArray(k?.images)?k.images.find(value=>value.id===context.imageId):null;
    if(participantKycHasDocumentBack(k)){
     const proofs=(await client.query(`SELECT metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='participant.operation.recorded' AND metadata->>'kind'='KYC_SUBMITTED' AND metadata->>'submissionId'=$3`,[member.organizationId,row.id,k.submissionId])).rows;
     if(proofs.length!==1||proofs[0].metadata.projectId!==context.projectId||!participantKycImageSet(k,{receipt:proofs[0].metadata,projectId:context.projectId}))throw new WorkspaceError('PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED',409);
    }
    if(!image)throw new WorkspaceError('PARTICIPANT_KYC_IMAGE_UNAVAILABLE',404);
    return {image,submissionId:k.submissionId,contentHash:k.contentHash,back:participantKycHasDocumentBack(k)};
   }
   const initial=await runIdentity(session,context,false,evidence),image=initial.image,value=await privateKycBytes(image);
   // Storage reads cannot outlive permission, submission or consent changes.
   await runIdentity(session,context,false,async(client,member)=>{const current=await evidence(client,member);if(current.image.sha256!==image.sha256||initial.back&&(current.submissionId!==initial.submissionId||current.contentHash!==initial.contentHash))throw new WorkspaceError('PARTICIPANT_REVISION_CHANGED',409);});
   return value;
  },
 };
}
