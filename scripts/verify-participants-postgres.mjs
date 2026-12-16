import {syntheticCaptureQuality} from './lib/synthetic-capture-quality.mjs';
import {CAPTURE_QUALITY_NOTICE_VERSION,CAPTURE_QUALITY_MODEL_MANIFEST_SHA256} from '../src/lib/private-capture-quality.mjs';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {Client,Pool} from 'pg';
import {trackDisposablePool,closeDisposablePool} from './lib/disposable-postgres-cleanup.mjs';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createWorkspaceStore} from '../src/lib/workspace-store.mjs';
import {createFieldOperations} from '../src/lib/field-operations-store.mjs';
import {createSiteRegister} from '../src/lib/site-register-store.mjs';
import {createPlanImport} from '../src/lib/plan-import-store.mjs';
import {createSitePurchases} from '../src/lib/site-purchase-store.mjs';
import {createParticipantStore} from '../src/lib/participant-store.mjs';
import {createParticipantIdentityProvider} from '../src/lib/participant-identity-provider.mjs';
import {IDENTITY_PUBLIC_KEY,IDENTITY_INSTANCE,IDENTITY_ORIGIN} from '../src/lib/production-identity-config.mjs';
import {assertFieldParticipant,PARTICIPANT_NOTICE_VERSION,PARTICIPANT_OCR_NOTICE_VERSION,PARTICIPANT_BIOMETRIC_NOTICE_VERSION} from '../src/lib/participant-policy.mjs';
import {createPrivateImageUploader} from '../src/lib/private-image-upload.mjs';
import {PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256,participantKycImageSet} from '../src/lib/participant-kyc-image-set.mjs';
import {assertApprovedParticipantKyc} from '../src/lib/participant-approved-identity.mjs';
import {WorkspaceError,digest} from '../src/lib/workspace-policy.mjs';
const url=new URL(process.env.CUTOVER_TEST_DATABASE_URL||'http://not-configured');
assert.equal(process.env.CUTOVER_TEST_DISPOSABLE,'1');assert.ok(!process.env.VERCEL&&!process.env.VERCEL_ENV);assert.ok(['127.0.0.1','localhost'].includes(url.hostname));assert.equal(url.pathname,'/obrasaas_cutover_ci');assert.equal(url.search,'');
const database='obrasaas_participants_'+randomUUID().replaceAll('-','');assert.match(database,/^obrasaas_participants_[a-f0-9]{32}$/);
const admin=new Client({connectionString:url.toString()});let pool,created=false,engine;const checks=[];
const session=(user,organization='org_A',role='org:member')=>({authenticated:true,verification:'clerk-production-jwt',userId:user,organizationId:organization,organizationRole:role});
const owner=session('user_Owner','org_A','org:admin'),director=session('user_Director'),foreign=session('user_Foreign','org_B','org:admin'),workerSession=session('user_Worker');
const providerInvitations=new Map();let lastInviter,sends=0,loseSend=false,putCount=0,failAudit=false,loseCommit=false,revokeProvider=false;
let membershipProofHook=null,operationalReads=0;
const identity={verifiedEmail:async user=>({user_Worker:'worker@example.invalid',user_Wrong:'wrong@example.invalid',user_Second:'second@example.invalid',user_Third:'third@example.invalid',user_Director:'director@example.invalid'})[user],createInvitation:async input=>{sends++;lastInviter=input.inviterUserId;const result={id:'orginv_'+sends,email:input.email,role:'org:member',state:'pending',expiresAt:new Date(Date.now()+7*86400000).toISOString(),invitationId:input.invitationId};providerInvitations.set(input.invitationId,result);if(loseSend)throw new Error('Synthetic lost provider acknowledgement');return result;},findInvitation:async input=>providerInvitations.get(input.invitationId)||null,verifyMembership:async({userId,organizationId})=>{if(revokeProvider)throw new WorkspaceError('PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED',403);if(membershipProofHook){const hook=membershipProofHook;membershipProofHook=null;await hook();}return {userId,organizationId,role:userId==='user_Owner'?'org:admin':'org:member'};}};
async function assessFixtureCaptureQuality(input){
 assert.equal(input.consentVersion,'participant-capture-quality-v1');assert.equal(CAPTURE_QUALITY_NOTICE_VERSION,'participant-capture-quality-v1');assert.equal(CAPTURE_QUALITY_MODEL_MANIFEST_SHA256,'49b52aefe0f0247ff19b0445af1ab173550163d701fd2a2dd7959289bbbd42e3');assert.equal(input.image?.mimeType,'image/png');assert.ok(Buffer.isBuffer(input.image?.buffer));
 const imageSha256=createHash('sha256').update(input.image.buffer).digest('hex'),allowed={DOCUMENT_FRONT:new Set([createHash('sha256').update(Buffer.from(picture,'base64')).digest('hex'),createHash('sha256').update(Buffer.concat([Buffer.from(picture,'base64'),Buffer.from('synthetic-front')])).digest('hex')]),SELFIE:new Set([createHash('sha256').update(Buffer.from(picture,'base64')).digest('hex'),createHash('sha256').update(Buffer.concat([Buffer.from(picture,'base64'),Buffer.from('synthetic-selfie')])).digest('hex')]),DOCUMENT_BACK:new Set([createHash('sha256').update(Buffer.concat([Buffer.from(picture,'base64'),Buffer.from('synthetic-back')])).digest('hex')])};assert.ok(allowed[input.kind]?.has(imageSha256),'Only this verifier owns the exact generated synthetic image for this kind');
 assert.equal(createHash('sha256').update(readFileSync(new URL('./lib/synthetic-capture-quality.mjs',import.meta.url))).digest('hex'),'ca3114f1c6ffd88d321b1251ef1c502765b4ccb2c0be54915f0ee83e0668e420','Exact reviewed synthetic adapter source');assert.equal(createHash('sha256').update(readFileSync(new URL('../src/lib/capture-quality-policy.mjs',import.meta.url))).digest('hex'),'530b002e7ca29a27c91b009f78d9c27fcbb103389c1b3dcc3e7f36efd9d7722f','Exact reviewed capture notice/policy source');
 const result=await syntheticCaptureQuality(input);assert.equal(result.imageSha256,imageSha256);assert.equal(result.modelManifestSha256,'49b52aefe0f0247ff19b0445af1ab173550163d701fd2a2dd7959289bbbd42e3');assert.equal(result.identityCertified,false);assert.equal(result.livenessVerified,false);assert.equal(result.documentAuthenticityVerified,false);return result;
}
const picture='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',objects=new Map();
const get=async path=>{const item=objects.get(path);if(!item)return null;return {statusCode:200,blob:{url:'https://fixture.private.blob.vercel-storage.com/'+path,pathname:path,size:item.bytes.length,contentType:item.contentType},stream:new ReadableStream({start(controller){controller.enqueue(item.bytes);controller.close();}})};};
const uploader=createPrivateImageUploader({get,put:async(path,bytes,options)=>{assert.equal(options.access,'private');assert.equal(options.allowOverwrite,false);putCount++;objects.set(path,{bytes:Buffer.from(bytes),contentType:options.contentType});return {url:'https://fixture.private.blob.vercel-storage.com/'+path,pathname:path};},environment:()=>({PRIVATE_MEDIA_PROVIDER:'vercel-blob',BLOB_READ_WRITE_TOKEN:'synthetic-fixture-token'})});
try{
 await admin.connect();await admin.query(`CREATE DATABASE "${database}"`);created=true;url.pathname='/'+database;pool=trackDisposablePool(new Pool({connectionString:url.toString(),max:8}));
 engine={name:'PostgreSQL',...(await pool.query(`SELECT current_setting('server_version') AS version,current_setting('server_version_num') AS "versionNum"`)).rows[0]};
 await pool.query(`
  CREATE TYPE "MembershipStatus" AS ENUM('ACTIVE','INVITED','DISABLED');CREATE TYPE "TenantRole" AS ENUM('ADMIN','DIRECTOR','SITE_MANAGER','FINANCE','AUDITOR');CREATE TYPE "SystemRole" AS ENUM('TENANT_USER');
  CREATE TABLE "Organization"(id text PRIMARY KEY,name text NOT NULL,"clerkOrganizationId" text UNIQUE,metadata jsonb);
  CREATE TABLE "PlatformUser"(id text PRIMARY KEY,"clerkUserId" text UNIQUE NOT NULL,"primaryEmail" text NOT NULL UNIQUE,"fullName" text,"systemRole" "SystemRole" DEFAULT 'TENANT_USER',"updatedAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE "TenantMembership"(id text PRIMARY KEY,"organizationId" text REFERENCES "Organization","userId" text REFERENCES "PlatformUser","tenantRole" "TenantRole","clerkRole" text,status "MembershipStatus","updatedAt" timestamp DEFAULT CURRENT_TIMESTAMP,UNIQUE("organizationId","userId"));
  CREATE TABLE "Project"(id text PRIMARY KEY,"organizationId" text REFERENCES "Organization",name text,status text,metadata jsonb,"updatedAt" timestamp DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE "ProjectMembership"(id text PRIMARY KEY,"projectId" text REFERENCES "Project","tenantMembershipId" text REFERENCES "TenantMembership",status "MembershipStatus","updatedAt" timestamp DEFAULT CURRENT_TIMESTAMP,UNIQUE("projectId","tenantMembershipId"));
  CREATE TABLE "Task"(id text PRIMARY KEY,"projectId" text REFERENCES "Project",title text,status text,progress integer,"startsAt" timestamp,"endsAt" timestamp,metadata jsonb,"updatedAt" timestamp DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE "Worker"(id text PRIMARY KEY,"projectId" text REFERENCES "Project",name text NOT NULL,phone text NOT NULL,role text,active boolean DEFAULT true,metadata jsonb,"createdAt" timestamp DEFAULT CURRENT_TIMESTAMP,"updatedAt" timestamp NOT NULL,UNIQUE("projectId",phone));
  CREATE TABLE "AuditLog"(id text PRIMARY KEY,"organizationId" text REFERENCES "Organization","actorId" text REFERENCES "PlatformUser",action text NOT NULL,"entityType" text,"entityId" text,metadata jsonb,"createdAt" timestamp DEFAULT CURRENT_TIMESTAMP);
  INSERT INTO "Organization" VALUES('company-a','Synthetic A','org_A','{}'),('company-b','Synthetic B','org_B','{}');
  INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES('owner','user_Owner','owner@example.invalid'),('director','user_Director','director@example.invalid'),('foreign','user_Foreign','foreign@example.invalid');
  INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status) VALUES('owner-m','company-a','owner','ADMIN','org:admin','ACTIVE'),('director-m','company-a','director','DIRECTOR','org:member','ACTIVE'),('foreign-m','company-b','foreign','ADMIN','org:admin','ACTIVE');
  INSERT INTO "Project"(id,"organizationId",name,status,metadata) VALUES('p-a','company-a','Synthetic A','ACTIVE','{"retain":true}'),('p-a2','company-a','Synthetic A2','ACTIVE','{}'),('p-b','company-b','Synthetic B','ACTIVE','{}');
  INSERT INTO "Task"(id,"projectId",title,status,progress) VALUES('admission-task-a','p-a','Synthetic private task A','BACKLOG',0),('admission-task-a2','p-a2','Synthetic private task A2','BACKLOG',0);
  INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('worker-a','p-a','Synthetic worker','+5491100001111','{"siteRegister":{"version":1},"unrelated":true}',CURRENT_TIMESTAMP),('worker-second','p-a','Second fixture','+5491100002222','{"siteRegister":{"version":1}}',CURRENT_TIMESTAMP),('worker-third','p-a','Third fixture','+5491100003333','{"siteRegister":{"version":1}}',CURRENT_TIMESTAMP);
 `);
 const connect=async()=>{const client=await pool.connect();return {release:broken=>client.release(broken),query:async(sql,args)=>{if(/public\."(Task|Incident|AttendanceEntry|OperationalProposal)"/.test(sql))operationalReads++;if(failAudit&&sql.startsWith('INSERT INTO public."AuditLog"'))throw new Error('Synthetic audit rejection');const result=await client.query(sql,args);if(loseCommit&&sql==='COMMIT')throw new Error('Synthetic lost commit acknowledgement');return result;}};};
 const workspace=createWorkspaceStore({connect}),store=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:uploader.uploadImageToBlob,get});const own=await workspace.list(owner),dir=await workspace.list(director),other=await workspace.list(foreign),context={projectId:'p-a',scope:own.scope};
 const command=(action,payload,extra={})=>({...context,operationId:randomUUID(),action,payload,...extra});
 let rows=await store.read(owner,context);const first=rows.records.find(row=>row.id==='worker-a');assert.equal(first.status,'NOT_INVITED');assert.equal((await pool.query('SELECT count(*)::int AS n FROM "TenantMembership"')).rows[0].n,3);
 await assert.rejects(store.read(foreign,{projectId:'p-a',scope:other.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});
 const inviteInput=command('INVITE',{workerId:first.id,revision:first.revision,email:'worker@example.invalid'});
 // La dirección de obra invita participantes de campo sin ser administradora de la cuenta: la invitación sale sin invitador de Clerk.
 await pool.query(`INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('worker-director-invite','p-a','Director invite fixture','+5491100004444','{"siteRegister":{"version":1}}',CURRENT_TIMESTAMP)`);
 const directorRows=await store.read(director,{projectId:'p-a',scope:dir.scope});assert.equal(directorRows.canInvite,true);assert.equal(directorRows.canManageOfficeRoles,false);
 const directorTarget=directorRows.records.find(row=>row.id==='worker-director-invite');
 const directorInvite=await store.save(director,{...command('INVITE',{workerId:directorTarget.id,revision:directorTarget.revision,email:'director-invitee@example.invalid'}),scope:dir.scope});
 assert.equal(directorInvite.participant.status,'INVITED');assert.equal(sends,1);assert.equal(lastInviter,null);
 await pool.query(`UPDATE "Worker" SET active=false WHERE id='worker-director-invite'`);providerInvitations.clear();sends=0;lastInviter=undefined;
 checks.push('company-director-invites-field-participant-without-provider-admin-inviter');
 const invited=await store.save(owner,inviteInput);assert.equal(sends,1);assert.equal(invited.participant.status,'INVITED');assert.equal(invited.participant.permissions.attendance,false);assert.equal((await store.save(owner,inviteInput)).replayed,true);assert.equal(sends,1);
 await assert.rejects(store.save(owner,{...inviteInput,payload:{...inviteInput.payload,email:'changed@example.invalid'}}),{code:'PARTICIPANT_OPERATION_CONFLICT'});
 checks.push('roster-does-not-grant-access-and-invitation-is-tenant-scoped-admin-authorized-and-idempotent');
 const invitationId=invited.participant.invitation.id;providerInvitations.get(invitationId).state='accepted';
 await assert.rejects(store.join(session('user_Wrong'),{invitationId}),{code:'PARTICIPANT_EMAIL_MISMATCH'});
 await assert.rejects(store.join(session('user_Worker','org_B'),{invitationId}),{code:'PARTICIPANT_INVITATION_UNAVAILABLE'});
 const validExpiry=invited.participant.invitation.expiresAt;
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,expiresAt}','"2000-01-01T00:00:00.000Z"'::jsonb) WHERE id='worker-a'`);await assert.rejects(store.join(workerSession,{invitationId}),{code:'PARTICIPANT_INVITATION_EXPIRED'});await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,expiresAt}',to_jsonb($1::text)) WHERE id='worker-a'`,[validExpiry]);
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,state}','"ATTEMPTED"'::jsonb) WHERE id='worker-a'`);await assert.rejects(store.join(workerSession,{invitationId}),{code:'PARTICIPANT_INVITATION_EXPIRED'});await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,state}','"SENT"'::jsonb) WHERE id='worker-a'`);
 checks.push('pending-invitation-get-cannot-offer-acceptance-after-expiry-or-without-sent-state');
 const joined=await store.join(workerSession,{invitationId,operationId:randomUUID()},{accept:true});assert.equal(joined.joined,true);assert.equal(joined.replayed,false);
 const acceptanceSnapshot=async()=>(await pool.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM "Worker" t) workers,(SELECT jsonb_agg(t ORDER BY id) FROM "AuditLog" t) audit,(SELECT jsonb_agg(t ORDER BY id) FROM "TenantMembership" t) memberships,(SELECT jsonb_agg(t ORDER BY id) FROM "ProjectMembership" t) projects,(SELECT jsonb_agg(t ORDER BY id) FROM "PlatformUser" t) users`)).rows;
 const replayAcceptance=async()=>{const before=await acceptanceSnapshot();try{return await store.join(workerSession,{invitationId,operationId:randomUUID()},{accept:true});}finally{assert.deepEqual(await acceptanceSnapshot(),before,'Acceptance replay must not alter canonical business records');}};
 const replayedJoin=await replayAcceptance();assert.equal(replayedJoin.receiptId,joined.receiptId);assert.equal(replayedJoin.replayed,true);assert.equal(replayedJoin.state,'ACTIVE');assert.equal(replayedJoin.canAccept,false);
 const canonicalOnly=createParticipantStore({workspace,connect,identity:{verifiedEmail:()=>{throw new Error('GET must not call identity');},findInvitation:()=>{throw new Error('GET must not call identity');},verifyMembership:()=>{throw new Error('GET must not call identity');}}});
 const restoredJoin=await canonicalOnly.join(workerSession,{invitationId});assert.equal(restoredJoin.receiptId,joined.receiptId);assert.equal(restoredJoin.joined,true);assert.equal(restoredJoin.canAccept,false);
 const rejectAcceptance=async code=>{await assert.rejects(canonicalOnly.join(workerSession,{invitationId}),{code});await assert.rejects(replayAcceptance(),{code});};
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,expiresAt}','"2000-01-01T00:00:00.000Z"'::jsonb) WHERE id='worker-a'`);assert.equal((await canonicalOnly.join(workerSession,{invitationId})).receiptId,joined.receiptId);await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,expiresAt}',to_jsonb($1::text)) WHERE id='worker-a'`,[validExpiry]);
 checks.push('reload-reads-exact-own-acceptance-audit-without-provider-or-another-post');
 const beforeGet=await pool.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM "Worker" t) workers,(SELECT jsonb_agg(t ORDER BY id) FROM "AuditLog" t) audit,(SELECT jsonb_agg(t ORDER BY id) FROM "TenantMembership" t) memberships,(SELECT jsonb_agg(t ORDER BY id) FROM "ProjectMembership" t) projects`);
 await canonicalOnly.join(workerSession,{invitationId});assert.deepEqual((await pool.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM "Worker" t) workers,(SELECT jsonb_agg(t ORDER BY id) FROM "AuditLog" t) audit,(SELECT jsonb_agg(t ORDER BY id) FROM "TenantMembership" t) memberships,(SELECT jsonb_agg(t ORDER BY id) FROM "ProjectMembership" t) projects`)).rows,beforeGet.rows);
 await assert.rejects(canonicalOnly.join(session('user_Wrong'),{invitationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(canonicalOnly.join(session('user_Worker','org_B'),{invitationId}),{code:'PARTICIPANT_INVITATION_UNAVAILABLE'});
 for(const table of ['TenantMembership','ProjectMembership']){const where=table==='TenantMembership'?`"userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"='user_Worker')`:`"tenantMembershipId"=(SELECT id FROM "TenantMembership" WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"='user_Worker'))`;await pool.query(`UPDATE "${table}" SET status='DISABLED' WHERE ${where}`);await rejectAcceptance('PARTICIPANT_ACCESS_REQUIRED');await pool.query(`UPDATE "${table}" SET status='ACTIVE' WHERE ${where}`);}
 await pool.query(`UPDATE "TenantMembership" SET "clerkRole"='org:admin' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"='user_Worker')`);await rejectAcceptance('PARTICIPANT_ACCESS_REQUIRED');await pool.query(`UPDATE "TenantMembership" SET "clerkRole"='org:member' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"='user_Worker')`);
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"REVOKED"'::jsonb) WHERE id='worker-a'`);await rejectAcceptance('PARTICIPANT_INVITATION_REVOKED');await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"ACTIVE"'::jsonb) WHERE id='worker-a'`);
 checks.push('read-only-acceptance-recovery-revalidates-current-worker-tenant-project-and-account-with-zero-effects');
 for(const patch of [{version:2},{kind:'KYC_SUBMITTED'},{projectId:'p-b'},{invitationId:'invite_'+'f'.repeat(32)}]){const saved=(await pool.query(`SELECT metadata FROM "AuditLog" WHERE id=$1`,[joined.receiptId])).rows[0].metadata;await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[joined.receiptId,JSON.stringify({...saved,...patch})]);await rejectAcceptance('PARTICIPANT_RECEIPT_INVALID');await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[joined.receiptId,JSON.stringify(saved)]);}
 await pool.query(`UPDATE "AuditLog" SET "actorId"='owner' WHERE id=$1`,[joined.receiptId]);await rejectAcceptance('PARTICIPANT_RECEIPT_INVALID');await pool.query(`UPDATE "AuditLog" SET "actorId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"='user_Worker') WHERE id=$1`,[joined.receiptId]);
 for(const [field,value,original] of [['entityId','worker-second','worker-a'],['entityType','TenantMembership','Worker'],['organizationId','company-b','company-a'],['action','another.operation','participant.operation.recorded']]){await pool.query(`UPDATE "AuditLog" SET "${field}"=$2 WHERE id=$1`,[joined.receiptId,value]);await rejectAcceptance('PARTICIPANT_RECEIPT_INVALID');await pool.query(`UPDATE "AuditLog" SET "${field}"=$2 WHERE id=$1`,[joined.receiptId,original]);}
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,acceptanceReceiptId}','"participant_missing"'::jsonb) WHERE id='worker-a'`);await rejectAcceptance('PARTICIPANT_RECEIPT_INVALID');await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,acceptanceReceiptId}',to_jsonb($1::text)) WHERE id='worker-a'`,[joined.receiptId]);
 await pool.query(`UPDATE "Worker" SET active=false WHERE id='worker-a'`);await rejectAcceptance('PARTICIPANT_INVITATION_UNAVAILABLE');await pool.query(`UPDATE "Worker" SET active=true WHERE id='worker-a'`);
 await pool.query(`UPDATE "Project" SET status='ARCHIVED' WHERE id='p-a'`);await rejectAcceptance('PARTICIPANT_INVITATION_UNAVAILABLE');await pool.query(`UPDATE "Project" SET status='ACTIVE' WHERE id='p-a'`);
 checks.push('acceptance-recovery-rejects-audit-from-other-actor-project-invitation-or-operation-kind');
 checks.push('acceptance-post-replay-revalidates-current-official-role-and-exact-audit-with-zero-effects');
 const participantWorkspace=await workspace.list(workerSession);assert.equal(participantWorkspace.role,'AUDITOR');assert.deepEqual(participantWorkspace.projects.map(row=>row.id),['p-a']);assert.equal(participantWorkspace.canPlanSchedule,false);
 const personalContext={projectId:'p-a',scope:participantWorkspace.scope};
 // Identity presentation is personal, independent from the permission to report.
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,permissions,report}','false'::jsonb),"updatedAt"=clock_timestamp() WHERE id='worker-a'`);
 rows=await store.read(workerSession,personalContext);assert.equal(rows.records.length,1);assert.equal(rows.records[0].self,true);assert.equal(rows.records[0].permissions.attendance,true);assert.equal(rows.records[0].permissions.report,false);
 const self=rows.records[0];await assert.rejects(workspace.projectOperation(workerSession,personalContext,false,(client,member)=>assertFieldParticipant(client,member,workerSession,'p-a',self.id,{requireKyc:true})),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
 checks.push('verified-email-and-accepted-provider-invitation-bind-one-account-to-one-worker-and-only-the-invited-project');
 const kyc={...personalContext,operationId:randomUUID(),workerId:self.id,revision:self.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:picture,selfie:picture};
 const deniedPuts=putCount;
 await assert.rejects(store.submitKyc(owner,{...kyc,scope:own.scope,operationId:randomUUID()}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
 await assert.rejects(store.submitKyc(workerSession,{...kyc,workerId:'worker-second',operationId:randomUUID()}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
 await assert.rejects(store.submitKyc(foreign,{...kyc,scope:other.scope,operationId:randomUUID()}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"REVOKED"'::jsonb) WHERE id='worker-a'`);
 await assert.rejects(store.submitKyc(workerSession,{...kyc,operationId:randomUUID()}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"ACTIVE"'::jsonb) WHERE id='worker-a'`);
 assert.equal(putCount,deniedPuts);
 checks.push('kyc-personal-ownership-active-participation-and-tenant-denials-happen-before-private-storage');
 const submissions=await Promise.all([store.submitKyc(workerSession,kyc),store.submitKyc(workerSession,kyc)]);assert.equal(submissions.filter(value=>!value.replayed).length,1);assert.equal(submissions[0].participant.kyc.status,'PENDING_REVIEW');assert.equal(submissions[0].participant.identityCertified,false);assert.ok(!JSON.stringify(submissions).includes('.private.blob.'));
 assert.equal(submissions[0].participant.permissions.report,false);assert.equal((await store.downloadKyc(workerSession,{...personalContext,workerId:self.id,imageId:'selfie'})).bytes.toString('base64'),picture);
 checks.push('attendance-only-owned-active-participant-submits-and-downloads-personal-private-kyc-without-report-permission');
 const beforePuts=putCount;assert.equal((await store.submitKyc(workerSession,kyc)).replayed,true);assert.equal(putCount,beforePuts);
 const pending=(await store.read(owner,context)).records.find(row=>row.id===self.id);assert.equal((await store.downloadKyc(owner,{...context,workerId:self.id,imageId:'document-front'})).bytes.toString('base64'),picture);
 await assert.rejects(store.downloadKyc(foreign,{projectId:'p-a',scope:other.scope,workerId:self.id,imageId:'selfie'}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='DIRECTOR' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,['user_Worker']);const selfReviewScope=(await workspace.list(workerSession)).scope;
 await assert.rejects(store.save(workerSession,command('REVIEW_KYC',{workerId:self.id,revision:pending.revision,submissionId:pending.kyc.submissionId,decision:'APPROVED',reason:'A responsible cannot approve their own identity.'},{scope:selfReviewScope})),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='AUDITOR' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,['user_Worker']);
 const approvalInput=command('REVIEW_KYC',{workerId:self.id,revision:pending.revision,submissionId:pending.kyc.submissionId,decision:'APPROVED',reason:'Synthetic responsible reviewed both private images.'},{scope:dir.scope});
 const approved=await store.save(director,approvalInput);assert.equal(approved.participant.kyc.status,'APPROVED');assert.equal(approved.participant.identityCertified,false);
 await assert.rejects(workspace.projectOperation(workerSession,personalContext,false,(client,member)=>assertFieldParticipant(client,member,workerSession,'p-a',self.id,{permission:'report',requireKyc:true})),{code:'PARTICIPANT_ACCESS_REQUIRED'});
 checks.push('personal-kyc-review-does-not-grant-report-permission-or-change-field-authorization');
 await assert.rejects(store.save(owner,command('REVIEW_KYC',{workerId:self.id,revision:pending.revision,submissionId:pending.kyc.submissionId,decision:'REJECTED',reason:'A stale decision must not overwrite the review.'})),{code:'PARTICIPANT_REVISION_CHANGED'});
 await workspace.projectOperation(workerSession,personalContext,false,(client,member)=>assertFieldParticipant(client,member,workerSession,'p-a',self.id,{requireKyc:true}));
 checks.push('private-kyc-readback-concurrent-idempotence-redaction-and-revision-bound-human-review');
 const path=[...objects.keys()][0],original=objects.get(path).bytes;objects.get(path).bytes=Buffer.from(original);objects.get(path).bytes[original.length-1]^=1;await assert.rejects(store.downloadKyc(owner,{...context,workerId:self.id,imageId:'document-front'}),{code:'PARTICIPANT_KYC_INTEGRITY'});objects.get(path).bytes=original;
 checks.push('corrupted-private-storage-is-not-released-as-identity-evidence');
 const second=(await store.read(owner,context)).records.find(row=>row.id==='worker-second'),lostInput=command('INVITE',{workerId:second.id,revision:second.revision,email:'second@example.invalid'});loseSend=true;
 await assert.rejects(store.save(owner,lostInput),{code:'PARTICIPANT_INVITATION_UNCONFIRMED'});loseSend=false;assert.equal(sends,2);
 const uncertain=await store.status(owner,{...context,operationId:lostInput.operationId});assert.equal(uncertain.state,'INVITATION_UNCONFIRMED');const recovered=await store.save(owner,command('RECOVER_INVITATION',{workerId:second.id,invitationId:uncertain.participant.invitation.id}));assert.equal(recovered.saved,true);assert.equal(sends,2);assert.equal((await store.status(owner,{...context,operationId:lostInput.operationId})).state,'RECORDED');
 checks.push('lost-provider-confirmation-recovers-the-correlated-invitation-without-sending-another-email');
 providerInvitations.get(recovered.participant.invitation.id).state='accepted';loseCommit=true;await assert.rejects(store.join(session('user_Second'),{invitationId:recovered.participant.invitation.id,operationId:randomUUID()},{accept:true}),{code:'PARTICIPANT_OPERATION_UNCONFIRMED'});loseCommit=false;
 const recoveredJoin=await store.join(session('user_Second'),{invitationId:recovered.participant.invitation.id,operationId:randomUUID()},{accept:true});assert.equal(recoveredJoin.replayed,true);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM "PlatformUser" WHERE "clerkUserId"=$1',['user_Second'])).rows[0].n,1);
 checks.push('acceptance-commit-loss-recovers-canonical-access-without-duplicate-user-or-memberships');
 const secondSession=session('user_Second'),secondContext={projectId:'p-a',scope:(await workspace.list(secondSession)).scope},secondOwn=(await store.read(secondSession,secondContext)).records[0];
 await assert.rejects(store.downloadKyc(secondSession,{...secondContext,workerId:self.id,imageId:'selfie'}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
 const secondKyc={...secondContext,operationId:randomUUID(),workerId:secondOwn.id,revision:secondOwn.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:picture,selfie:picture};let interrupted=false;
 const interruptedStorage=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,get,upload:async(...args)=>{const result=await uploader.uploadImageToBlob(...args);if(!interrupted){interrupted=true;await pool.query(`UPDATE "TenantMembership" SET status='DISABLED' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,['user_Second']);}return result;}});
 await assert.rejects(interruptedStorage.submitKyc(secondSession,secondKyc),{code:'WORKSPACE_MEMBERSHIP_REQUIRED'});await pool.query(`UPDATE "TenantMembership" SET status='ACTIVE' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,['user_Second']);assert.equal((await store.read(secondSession,secondContext)).records[0].kyc.status,'NOT_SUBMITTED');
 failAudit=true;await assert.rejects(store.submitKyc(secondSession,{...secondKyc,operationId:randomUUID()}),{code:'WORKSPACE_OPERATION_UNCONFIRMED'});failAudit=false;assert.equal((await store.read(secondSession,secondContext)).records[0].kyc.status,'NOT_SUBMITTED');
 checks.push('own-identity-only-self-review-rejected-and-revocation-during-storage-or-audit-failure-cannot-link-kyc');
 await pool.query(`INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('worker-other-site','p-a2','Same account second site','+5491100001111','{"siteRegister":{"version":1}}',CURRENT_TIMESTAMP)`);
 const otherSiteContext={projectId:'p-a2',scope:own.scope},otherSiteWorker=(await store.read(owner,otherSiteContext)).records[0],workerMembership=(await pool.query(`SELECT tm.id FROM "TenantMembership" tm JOIN "PlatformUser" u ON u.id=tm."userId" WHERE u."clerkUserId"=$1`,['user_Worker'])).rows[0].id;
 const assignment={...otherSiteContext,operationId:randomUUID(),action:'ASSIGN_EXISTING',payload:{workerId:otherSiteWorker.id,revision:otherSiteWorker.revision,membershipId:workerMembership,reason:'Same verified account was assigned to this second worksite.'}};
 const assigned=await store.save(owner,assignment);assert.equal(assigned.participant.status,'ACTIVE');assert.equal(assigned.participant.kyc.status,'NOT_SUBMITTED');assert.equal((await store.save(owner,assignment)).replayed,true);assert.equal(sends,2);
 assert.deepEqual((await workspace.list(workerSession)).projects.map(row=>row.id),['p-a','p-a2']);
 await assert.rejects(store.downloadKyc(workerSession,{projectId:'p-a2',scope:participantWorkspace.scope,workerId:self.id,imageId:'selfie'}),{code:'PARTICIPANT_UNAVAILABLE'});
 checks.push('existing-verified-account-joins-a-second-worksite-with-explicit-scoped-assignment-and-no-extra-email');
 // Nullable contact keeps identity and membership checks on the immutable
 // Clerk subject, including provider failures and changes during preflight.
 await pool.query(`ALTER TABLE "PlatformUser" ALTER COLUMN "primaryEmail" DROP NOT NULL;
  UPDATE "PlatformUser" SET "primaryEmail"=NULL WHERE "clerkUserId"='user_Worker';
  INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES('nullable-contact-history','user_ContactHistory','worker@example.invalid');
  INSERT INTO "Project"(id,"organizationId",name,status,metadata) VALUES('p-null-contact','company-a','Nullable contact worksite','ACTIVE','{}');
  INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('worker-null-contact','p-null-contact','Nullable contact roster','+5491100009999','{"siteRegister":{"version":1}}',CURRENT_TIMESTAMP);`);
 const nullableContext={projectId:'p-null-contact',scope:own.scope},nullableRoster=(await store.read(owner,nullableContext)).records[0],nullableAssignment={...nullableContext,operationId:randomUUID(),action:'ASSIGN_EXISTING',payload:{workerId:nullableRoster.id,revision:nullableRoster.revision,membershipId:workerMembership,reason:'Assign the independently verified subject with an omitted historical contact.'}};
 const nullableAccount=(await store.read(owner,nullableContext)).existingAccounts.find(account=>account.membershipId===workerMembership);assert.equal(nullableAccount.email,null);assert.equal(nullableAccount.name,'Cuenta de la empresa');
 const unconfirmedContact=createParticipantStore({workspace,connect,identity:{...identity,verifiedEmail:async()=>undefined}});await assert.rejects(unconfirmedContact.save(owner,nullableAssignment),{code:'PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED'});
 membershipProofHook=()=>pool.query(`UPDATE "PlatformUser" SET "primaryEmail"='changed-contact@example.invalid' WHERE "clerkUserId"='user_Worker'`);
 await assert.rejects(store.save(owner,nullableAssignment),{code:'PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED'});assert.equal((await store.read(owner,nullableContext)).records[0].status,'NOT_INVITED');
 await pool.query(`UPDATE "PlatformUser" SET "primaryEmail"=NULL WHERE "clerkUserId"='user_Worker'`);
 revokeProvider=true;await assert.rejects(store.save(owner,nullableAssignment),{code:'PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED'});revokeProvider=false;
 const nullableAssigned=await store.save(owner,nullableAssignment);assert.equal(nullableAssigned.participant.status,'ACTIVE');assert.equal((await store.save(owner,nullableAssignment)).replayed,true);
 assert.equal((await pool.query(`SELECT "clerkUserId","primaryEmail" FROM "PlatformUser" WHERE id='nullable-contact-history'`)).rows[0].clerkUserId,'user_ContactHistory');assert.equal((await pool.query(`SELECT "primaryEmail" FROM "PlatformUser" WHERE "clerkUserId"='user_Worker'`)).rows[0].primaryEmail,null);
 await pool.query(`DELETE FROM "AuditLog" WHERE id=$1`,[nullableAssigned.receiptId]);await pool.query(`DELETE FROM "Worker" WHERE id='worker-null-contact';DELETE FROM "ProjectMembership" WHERE "projectId"='p-null-contact';DELETE FROM "Project" WHERE id='p-null-contact';DELETE FROM "PlatformUser" WHERE id='nullable-contact-history';UPDATE "PlatformUser" SET "primaryEmail"='worker@example.invalid' WHERE "clerkUserId"='user_Worker';`);
 checks.push('nullable-contact-assignment-requires-live-verified-subject-and-membership-rejects-provider-failure-and-contact-races-without-adopting-history');
 const third=(await store.read(owner,context)).records.find(row=>row.id==='worker-third');failAudit=true;await assert.rejects(store.save(owner,command('INVITE',{workerId:third.id,revision:third.revision,email:'third@example.invalid'})),{code:'WORKSPACE_OPERATION_UNCONFIRMED'});failAudit=false;assert.equal(sends,2);assert.equal((await store.read(owner,context)).records.find(row=>row.id===third.id).status,'NOT_INVITED');
 checks.push('durable-attempt-audit-failure-rolls-back-before-provider-delivery');
 const current=(await store.read(owner,context)).records.find(row=>row.id===self.id);const revoked=await store.save(owner,command('REVOKE',{workerId:self.id,revision:current.revision,reason:'Synthetic participation ended in this project.'}));assert.equal(revoked.participant.status,'REVOKED');assert.equal(revoked.participant.permissions.attendance,false);
 await assert.rejects(store.read(workerSession,personalContext),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});await assert.rejects(store.downloadKyc(workerSession,{...personalContext,workerId:self.id,imageId:'selfie'}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});await assert.rejects(store.join(workerSession,{invitationId,operationId:randomUUID()},{accept:true}),{code:'PARTICIPANT_INVITATION_REVOKED'});
 assert.deepEqual((await workspace.list(workerSession)).projects.map(row=>row.id),['p-a2']);
 const restoreInput=command('RESTORE_ACCESS',{workerId:self.id,revision:revoked.participant.revision,reason:'Administrator explicitly reviewed and restored participation.'});revokeProvider=true;await assert.rejects(store.save(owner,restoreInput),{code:'PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED'});revokeProvider=false;assert.equal((await store.read(owner,context)).records.find(row=>row.id===self.id).status,'REVOKED');
 const restored=await store.save(owner,restoreInput);assert.equal(restored.participant.status,'ACTIVE');assert.equal((await store.read(workerSession,personalContext)).records[0].id,self.id);assert.equal((await store.save(owner,restoreInput)).replayed,true);
 checks.push('revoked-provider-membership-cannot-be-restored-from-stale-canonical-membership');
 checks.push('revoking-one-worksite-preserves-other-worksites-and-restoration-requires-an-explicit-current-account-review');
 // Company roles change the one canonical membership, never the roster or
 // Clerk role. Every negative case is exercised against real PostgreSQL.
 const officeAccount=async membershipId=>(await store.read(owner,context)).existingAccounts.find(value=>value.membershipId===membershipId);
 const officeCommand=async(role,membershipId=workerMembership)=>command('SET_OFFICE_ROLE',{membershipId,revision:(await officeAccount(membershipId)).revision,role,reason:'Administrator explicitly reviewed this verified company account.'});
 const firstOffice=await officeCommand('SITE_MANAGER');
 await assert.rejects(store.save(director,{...firstOffice,scope:dir.scope}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
 await assert.rejects(store.save(workerSession,{...firstOffice,scope:participantWorkspace.scope}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
 await assert.rejects(store.save(owner,{...firstOffice,payload:{...firstOffice.payload,membershipId:'foreign-m'}}),{code:'PARTICIPANT_MEMBERSHIP_REVIEW_REQUIRED'});
 await assert.rejects(store.save(owner,await officeCommand('FINANCE','owner-m')),{code:'PARTICIPANT_OFFICE_ROLE_PROTECTED'});
 await pool.query(`INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES('second-owner','user_SecondOwner','second-owner@example.invalid');INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status) VALUES('second-owner-m','company-a','second-owner','ADMIN','org:admin','ACTIVE')`);
 await assert.rejects(store.save(owner,await officeCommand('FINANCE','second-owner-m')),{code:'PARTICIPANT_OFFICE_ROLE_PROTECTED'});
 await assert.rejects(store.save(owner,{...firstOffice,payload:{...firstOffice.payload,role:'ADMIN'}}),{code:'PARTICIPANT_INPUT_INVALID'});
 revokeProvider=true;await assert.rejects(store.save(owner,firstOffice),{code:'PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED'});revokeProvider=false;
 failAudit=true;await assert.rejects(store.save(owner,firstOffice),{code:'WORKSPACE_OPERATION_UNCONFIRMED'});failAudit=false;assert.equal((await officeAccount(workerMembership)).role,'AUDITOR');
 checks.push('company-role-changes-reject-foreign-tenant-nonadmin-own-account-other-admin-provider-revocation-and-audit-failure');
 const concurrentRole=await Promise.all([store.save(owner,firstOffice),store.save(owner,firstOffice)]);assert.equal(concurrentRole.filter(value=>value.replayed===false).length,1);assert.equal(concurrentRole[0].account.role,'SITE_MANAGER');assert.equal(concurrentRole[0].participant,undefined);assert.equal((await store.save(owner,firstOffice)).replayed,true);
 await assert.rejects(store.save(owner,{...firstOffice,payload:{...firstOffice.payload,role:'DIRECTOR'}}),{code:'PARTICIPANT_OPERATION_CONFLICT'});
 await assert.rejects(store.save(owner,{...firstOffice,operationId:randomUUID()}),{code:'PARTICIPANT_REVISION_CHANGED'});
 await assert.rejects(store.read(workerSession,personalContext),{code:'WORKSPACE_CONTEXT_CHANGED'});
 const managerWorkspace=await workspace.list(workerSession);assert.equal(managerWorkspace.canPlanSchedule,true);assert.deepEqual(managerWorkspace.projects.map(value=>value.id),['p-a','p-a2']);
 await pool.query(`INSERT INTO "Project"(id,"organizationId",name,status,metadata) VALUES('p-a3','company-a','Unassigned A3','ACTIVE','{}')`);
 await assert.rejects(store.read(workerSession,{projectId:'p-a3',scope:managerWorkspace.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});
 const directorChange=await officeCommand('DIRECTOR');loseCommit=true;await assert.rejects(store.save(owner,directorChange),{code:'WORKSPACE_OPERATION_UNCONFIRMED'});loseCommit=false;
 const officeRecovery=await store.status(owner,{...context,operationId:directorChange.operationId});assert.equal(officeRecovery.state,'RECORDED');assert.equal(officeRecovery.account.membershipId,workerMembership);assert.equal(officeRecovery.account.role,'DIRECTOR');assert.equal((await store.save(owner,directorChange)).replayed,true);
 const directorWorkspace=await workspace.list(workerSession);assert.deepEqual(directorWorkspace.projects.map(value=>value.id),['p-a','p-a2']);await assert.rejects(workspace.read(workerSession,{projectId:'p-a3',scope:directorWorkspace.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});assert.equal(directorWorkspace.canPlanSchedule,true);
 const linkedDirector=(await store.read(owner,context)).records.find(value=>value.id===self.id);const revokedDirector=await store.save(owner,command('REVOKE',{workerId:self.id,revision:linkedDirector.revision,reason:'Participation in field was explicitly revoked without changing office role.'}));assert.equal(revokedDirector.participant.status,'REVOKED');assert.deepEqual((await workspace.list(workerSession)).projects.map(value=>value.id),['p-a','p-a2']);await assert.rejects(workspace.projectOperation(workerSession,{projectId:'p-a',scope:directorWorkspace.scope},false,(client,member)=>assertFieldParticipant(client,member,workerSession,'p-a',self.id)),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
 await store.save(owner,command('RESTORE_ACCESS',{workerId:self.id,revision:revokedDirector.participant.revision,reason:'Field participation was explicitly reviewed and restored.'}));
 checks.push('canonical-company-role-concurrent-replay-conflict-scope-revocation-and-lost-commit-recovery-keep-roster-separate');
 for(const role of ['FINANCE','AUDITOR']){await store.save(owner,await officeCommand(role));const currentWorkspace=await workspace.list(workerSession);assert.equal(currentWorkspace.role,role);assert.equal(currentWorkspace.canPlanSchedule,false);assert.deepEqual(currentWorkspace.projects.map(value=>value.id),['p-a','p-a2']);await assert.rejects(store.read(workerSession,{projectId:'p-a3',scope:currentWorkspace.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});await assert.rejects(workspace.createTask(workerSession,{operationId:randomUUID(),projectId:'p-a',scope:currentWorkspace.scope,title:'Unauthorized schedule mutation',startsOn:'',endsOn:''}),{code:'SCHEDULE_PERMISSION_REQUIRED'});}
 checks.push('office-director-has-company-portfolio-participant-director-requires-own-assignment-and-approval-finance-auditor-assigned-read-only');
 const disabledTarget=await officeCommand('SITE_MANAGER');membershipProofHook=()=>pool.query(`UPDATE "TenantMembership" SET status='DISABLED',"updatedAt"=clock_timestamp() WHERE id=$1`,[workerMembership]);await assert.rejects(store.save(owner,disabledTarget),{code:'PARTICIPANT_OFFICE_ROLE_PROTECTED'});assert.equal((await pool.query(`SELECT "tenantRole"::text AS role,status::text AS status FROM "TenantMembership" WHERE id=$1`,[workerMembership])).rows[0].role,'AUDITOR');await assert.rejects(workspace.list(workerSession),{code:'WORKSPACE_MEMBERSHIP_REQUIRED'});await pool.query(`UPDATE "TenantMembership" SET status='ACTIVE',"updatedAt"=clock_timestamp() WHERE id=$1`,[workerMembership]);
 checks.push('provider-preflight-cannot-bypass-canonical-membership-revocation-before-office-role-commit');
 // Receipt ownership does not preserve the old company role. These actors keep
 // active project assignments and obtain the NEW scope after every downgrade.
 await pool.query(`INSERT INTO "ProjectMembership"(id,"projectId","tenantMembershipId",status) VALUES('director-receipt-pm','p-a','director-m','ACTIVE'),('owner-receipt-pm','p-a','owner-m','ACTIVE')`);
 const receiptSnapshot=async()=>(await pool.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM "Worker" t) workers,(SELECT jsonb_agg(t ORDER BY id) FROM "AuditLog" t) audit,(SELECT jsonb_agg(t ORDER BY id) FROM "TenantMembership" t) memberships,(SELECT jsonb_agg(t ORDER BY id) FROM "ProjectMembership" t) projects,(SELECT jsonb_agg(t ORDER BY id) FROM "PlatformUser" t) users,(SELECT jsonb_agg(t ORDER BY id) FROM "Project" t) sites`)).rows;
 const readReceipt=async(session,input)=>{const before=await receiptSnapshot();try{return await store.status(session,input);}finally{assert.deepEqual(await receiptSnapshot(),before,'Receipt recovery must not change canonical data');}};
 const callsBeforeReceipt={sends,putCount};
 assert.equal((await readReceipt(director,{projectId:'p-a',scope:dir.scope,operationId:approvalInput.operationId})).participant.id,self.id);
 for(const role of ['SITE_MANAGER','AUDITOR']){
  await pool.query(`UPDATE "TenantMembership" SET "tenantRole"=$1::"TenantRole","updatedAt"=clock_timestamp() WHERE id='director-m'`,[role]);const currentScope=(await workspace.list(director)).scope;assert.notEqual(currentScope,dir.scope);assert.deepEqual((await store.read(director,{projectId:'p-a',scope:currentScope})).records,[]);
  await assert.rejects(readReceipt(director,{projectId:'p-a',scope:dir.scope,operationId:approvalInput.operationId}),{code:'WORKSPACE_CONTEXT_CHANGED'});
  await assert.rejects(async()=>{const value=await readReceipt(director,{projectId:'p-a',scope:currentScope,operationId:approvalInput.operationId});console.log(JSON.stringify({syntheticReceiptProbe:{role,scopeRecalculated:true,state:value.state,otherWorkerId:value.participant?.id,invitationEmail:value.participant?.invitation?.email,kycReviewReason:value.participant?.kyc?.review?.reason}}));return value;},{code:'PARTICIPANT_ACCESS_REQUIRED'});
 }
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='DIRECTOR',"updatedAt"=clock_timestamp() WHERE id='director-m'`);const restoredDirectorScope=(await workspace.list(director)).scope;
 assert.equal((await readReceipt(director,{projectId:'p-a',scope:restoredDirectorScope,operationId:approvalInput.operationId})).receiptId,approved.receiptId);
 checks.push('receipt-from-former-director-cannot-reveal-other-worker-kyc-after-downgrade-with-active-project-and-fresh-scope');
 await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,permissions,report}','false'::jsonb) WHERE id='worker-a'`);
 const ownReceiptContext={projectId:'p-a',scope:(await workspace.list(workerSession)).scope,operationId:kyc.operationId};const ownReceipt=await readReceipt(workerSession,ownReceiptContext);assert.equal(ownReceipt.state,'RECORDED');assert.equal(ownReceipt.participant.id,self.id);assert.equal(ownReceipt.participant.kyc.status,'APPROVED');assert.equal(ownReceipt.participant.permissions.report,false);
 for(const change of ['REVOKED','INACTIVE']){await pool.query(change==='REVOKED'?`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"REVOKED"'::jsonb) WHERE id='worker-a'`:`UPDATE "Worker" SET active=false WHERE id='worker-a'`);await assert.rejects(readReceipt(workerSession,ownReceiptContext),{code:'PARTICIPANT_ACCESS_REQUIRED'});await pool.query(`UPDATE "Worker" SET active=true,metadata=jsonb_set(metadata,'{participant,status}','"ACTIVE"'::jsonb) WHERE id='worker-a'`);}
 await pool.query(`UPDATE "ProjectMembership" SET status='DISABLED' WHERE "projectId"='p-a' AND "tenantMembershipId"=$1`,[workerMembership]);await assert.rejects(readReceipt(workerSession,ownReceiptContext),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});await pool.query(`UPDATE "ProjectMembership" SET status='ACTIVE' WHERE "projectId"='p-a' AND "tenantMembershipId"=$1`,[workerMembership]);
 assert.equal((await readReceipt(workerSession,ownReceiptContext)).receiptId,ownReceipt.receiptId);
 checks.push('own-kyc-receipt-remains-recoverable-without-report-but-revalidates-active-worker-and-project-assignment');
 const thirdForReceipt=(await store.read(owner,context)).records.find(value=>value.id==='worker-third'),pendingReceiptInput=command('INVITE',{workerId:thirdForReceipt.id,revision:thirdForReceipt.revision,email:'third@example.invalid'});loseSend=true;await assert.rejects(store.save(owner,pendingReceiptInput),{code:'PARTICIPANT_INVITATION_UNCONFIRMED'});loseSend=false;
 assert.equal((await readReceipt(owner,{...context,operationId:pendingReceiptInput.operationId})).state,'INVITATION_UNCONFIRMED');
 const callsBeforeDowngradedReceipt={sends,putCount};
 for(const role of ['DIRECTOR','AUDITOR']){
  await pool.query(`UPDATE "TenantMembership" SET "tenantRole"=$1::"TenantRole","updatedAt"=clock_timestamp() WHERE id='owner-m'`,[role]);const currentScope=(await workspace.list(owner)).scope;assert.notEqual(currentScope,context.scope);
  await assert.rejects(readReceipt(owner,{projectId:'p-a',scope:currentScope,operationId:directorChange.operationId}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
  if(role==='DIRECTOR')assert.equal((await readReceipt(owner,{projectId:'p-a',scope:currentScope,operationId:pendingReceiptInput.operationId})).state,'INVITATION_UNCONFIRMED');else await assert.rejects(readReceipt(owner,{projectId:'p-a',scope:currentScope,operationId:pendingReceiptInput.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
  const absent=await readReceipt(owner,{projectId:'p-a',scope:currentScope,operationId:randomUUID()});assert.deepEqual(absent,{scope:currentScope,state:'NOT_OBSERVED',definitive:false});
 }
 checks.push('office-role-receipt-requires-current-admin-and-pending-invitation-requires-current-participant-permission');
 assert.deepEqual({sends,putCount},callsBeforeDowngradedReceipt);assert.equal(callsBeforeDowngradedReceipt.sends,callsBeforeReceipt.sends+1);assert.equal(callsBeforeDowngradedReceipt.putCount,callsBeforeReceipt.putCount);
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='ADMIN',"updatedAt"=clock_timestamp() WHERE id='owner-m'`);const currentAdminScope=(await workspace.list(owner)).scope;assert.equal((await readReceipt(owner,{projectId:'p-a',scope:currentAdminScope,operationId:directorChange.operationId})).account.membershipId,workerMembership);assert.equal((await readReceipt(owner,{projectId:'p-a',scope:currentAdminScope,operationId:pendingReceiptInput.operationId})).state,'INVITATION_UNCONFIRMED');
 checks.push('receipt-consultation-preserves-read-only-snapshots-and-never-calls-identity-or-private-storage');
 await pool.query(`UPDATE "TenantMembership" SET status='DISABLED' WHERE id='director-m'`);await assert.rejects(store.read(director,{projectId:'p-a',scope:dir.scope}),{code:'WORKSPACE_MEMBERSHIP_REQUIRED'});
 checks.push('revocation-immediately-blocks-project-field-identity-download-and-invitation-replay');
  // Real adapter and join transactions; the SDK objects and all addresses are
  // synthetic. No Clerk request, account mutation or email delivery is made.
  const emailProfiles=new Map(),emailMemberships=new Map();let emailProfileReads=0,emailMembershipHook=null;
  const emailEnvironment=()=>({NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:IDENTITY_PUBLIC_KEY,CLERK_SECRET_KEY:'sk_live_'+'A'.repeat(30),CLERK_EXPECTED_INSTANCE_ID:IDENTITY_INSTANCE,NEXT_PUBLIC_APP_URL:IDENTITY_ORIGIN,CLERK_AUTHORIZED_PARTIES:IDENTITY_ORIGIN});
  const emailSdk={users:{getUser:async userId=>{emailProfileReads++;return structuredClone(emailProfiles.get(userId));}},organizations:{
   getOrganizationInvitationList:async({organizationId,offset})=>{assert.equal(organizationId,'org_A');assert.equal(offset,0);const data=[...providerInvitations.values()].map(value=>({id:value.id,organizationId,emailAddress:value.email,role:value.role,status:value.state,expiresAt:Date.parse(value.expiresAt),publicMetadata:{obrasaasInvitationId:value.invitationId}}));return {data,totalCount:data.length};},
   getOrganizationMembershipList:async({organizationId,userId})=>{if(emailMembershipHook){const hook=emailMembershipHook;emailMembershipHook=null;await hook();}const invitationId=emailMemberships.get(userId[0]);return {totalCount:1,data:[{role:'org:member',organization:{id:organizationId},publicUserData:{userId:userId[0]},publicMetadata:{obrasaasInvitationId:invitationId}}]};},
  }};
  const emailIdentity=createParticipantIdentityProvider({client:async()=>emailSdk,environment:emailEnvironment});
  const emailStore=createParticipantStore({workspace,connect,identity:emailIdentity});
  const emailScope=(await workspace.list(owner)).scope;let emailFixtureSequence=0;
  const emailProfile=(userId,primaryEmail,secondaryEmail)=>({id:userId,primaryEmailAddressId:'primary',emailAddresses:[{id:'primary',emailAddress:primaryEmail,verification:{status:'verified'}},{id:'secondary',emailAddress:secondaryEmail,verification:{status:'verified'}}],unsafeMetadata:{email:'unrelated@example.invalid',verified:true}});
  async function emailInvitation(userId,address,projectId='p-a'){
   const workerId='worker-email-'+(++emailFixtureSequence);await pool.query(`INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES($1,$2,'Synthetic email participant',$3,'{"siteRegister":{"version":1}}',clock_timestamp())`,[workerId,projectId,'+549110001'+String(emailFixtureSequence).padStart(4,'0')]);
   const row=(await store.read(owner,{projectId,scope:emailScope})).records.find(value=>value.id===workerId);
   const invited=await store.save(owner,{projectId,scope:emailScope,operationId:randomUUID(),action:'INVITE',payload:{workerId,revision:row.revision,email:address}}),invitationId=invited.participant.invitation.id;
   providerInvitations.get(invitationId).state='accepted';emailMemberships.set(userId,invitationId);return {workerId,invitationId,projectId};
  }
  const emailEffects=async()=>(await pool.query(`SELECT (SELECT jsonb_agg(t ORDER BY id) FROM "PlatformUser" t) users,(SELECT jsonb_agg(t ORDER BY id) FROM "TenantMembership" t) memberships,(SELECT jsonb_agg(t ORDER BY id) FROM "ProjectMembership" t) projects,(SELECT jsonb_agg(t ORDER BY id) FROM "AuditLog" t) audit`)).rows;
  const secondaryUser='user_EmailSecondary',secondarySession=session(secondaryUser),primaryEmail='email-primary@example.invalid',secondaryEmail='email-secondary@example.invalid';emailProfiles.set(secondaryUser,emailProfile(secondaryUser,primaryEmail,secondaryEmail));
  const secondaryInvite=await emailInvitation(secondaryUser,secondaryEmail),secondaryReadCount=emailProfileReads;
  assert.equal((await emailStore.join(secondarySession,{invitationId:secondaryInvite.invitationId})).canAccept,true);assert.equal(emailProfileReads-secondaryReadCount,2);
  const secondaryJoined=await emailStore.join(secondarySession,{invitationId:secondaryInvite.invitationId,operationId:randomUUID()},{accept:true});assert.equal(secondaryJoined.joined,true);assert.equal(secondaryJoined.replayed,false);
  assert.equal((await pool.query(`SELECT "primaryEmail" FROM "PlatformUser" WHERE "clerkUserId"=$1`,[secondaryUser])).rows[0].primaryEmail,primaryEmail);
  assert.equal((await pool.query(`SELECT metadata->'participant'->'invitation'->>'email' AS email FROM "Worker" WHERE id=$1`,[secondaryInvite.workerId])).rows[0].email,secondaryEmail);
  checks.push('verified-secondary-invitation-joins-through-real-adapter-and-persists-only-verified-primary-email');
  const secondaryEffects=await emailEffects(),replayedSecondary=await emailStore.join(secondarySession,{invitationId:secondaryInvite.invitationId,operationId:randomUUID()},{accept:true});assert.equal(replayedSecondary.receiptId,secondaryJoined.receiptId);assert.equal(replayedSecondary.replayed,true);assert.deepEqual(await emailEffects(),secondaryEffects);
  const noProviderReads=emailProfileReads;assert.equal((await canonicalOnly.join(secondarySession,{invitationId:secondaryInvite.invitationId})).receiptId,secondaryJoined.receiptId);assert.equal(emailProfileReads,noProviderReads);
  await pool.query(`UPDATE "TenantMembership" SET status='DISABLED' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,[secondaryUser]);await assert.rejects(canonicalOnly.join(secondarySession,{invitationId:secondaryInvite.invitationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await pool.query(`UPDATE "TenantMembership" SET status='ACTIVE' WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,[secondaryUser]);
  await assert.rejects(emailStore.join(session(secondaryUser,'org_A','org:admin'),{invitationId:secondaryInvite.invitationId}),{code:'PARTICIPANT_MEMBER_SESSION_REQUIRED'});
  checks.push('secondary-acceptance-replays-same-receipt-and-recovery-revalidates-current-membership-and-session-role');
  const primaryUser='user_EmailPrimary';emailProfiles.set(primaryUser,emailProfile(primaryUser,'only-primary@example.invalid','other-owned@example.invalid'));const primaryInvite=await emailInvitation(primaryUser,'only-primary@example.invalid'),primaryReadCount=emailProfileReads;
  const primaryJoined=await emailStore.join(session(primaryUser),{invitationId:primaryInvite.invitationId,operationId:randomUUID()},{accept:true});assert.equal(primaryJoined.joined,true);assert.equal(emailProfileReads-primaryReadCount,1);
  const existingPrimaryInvite=await emailInvitation(secondaryUser,primaryEmail,'p-a2');await emailStore.join(secondarySession,{invitationId:existingPrimaryInvite.invitationId,operationId:randomUUID()},{accept:true});assert.equal((await pool.query(`SELECT "primaryEmail" FROM "PlatformUser" WHERE "clerkUserId"=$1`,[secondaryUser])).rows[0].primaryEmail,primaryEmail);
  checks.push('verified-primary-invitation-keeps-single-profile-read-and-existing-account-primary-is-not-overwritten');
  for(const [kind,mutate,expected]of[
   ['unverified',value=>{value.emailAddresses[1].verification.status='unverified';return value;},'PARTICIPANT_VERIFIED_EMAIL_REQUIRED'],
   ['unrelated',value=>{value.emailAddresses[1].emailAddress='different-owned@example.invalid';return value;},'PARTICIPANT_EMAIL_MISMATCH'],
   ['foreign',value=>({...value,id:'user_EmailForeign'}),'PARTICIPANT_IDENTITY_PROVIDER_UNAVAILABLE'],
   ['ambiguous',value=>{value.emailAddresses.push({...value.emailAddresses[1],id:'duplicate'});return value;},'PARTICIPANT_IDENTITY_PROVIDER_UNAVAILABLE'],
  ]){
   const userId='user_Email'+kind,invitation=await emailInvitation(userId,'rejected-'+kind+'@example.invalid');emailProfiles.set(userId,mutate(emailProfile(userId,'primary-'+kind+'@example.invalid','rejected-'+kind+'@example.invalid')));
   const before=await emailEffects();await assert.rejects(emailStore.join(session(userId),{invitationId:invitation.invitationId,operationId:randomUUID()},{accept:true}),{code:expected});assert.deepEqual(await emailEffects(),before);
   assert.equal((await pool.query(`SELECT metadata->'participant'->>'status' AS status FROM "Worker" WHERE id=$1`,[invitation.workerId])).rows[0].status,'INVITED');
  }
  checks.push('unverified-unrelated-foreign-and-ambiguous-invitation-addresses-deny-with-no-account-membership-or-audit-effects');
  const deniedUser='user_EmailDenied';emailProfiles.set(deniedUser,emailProfile(deniedUser,'denied-primary@example.invalid','denied-secondary@example.invalid'));const deniedInvite=await emailInvitation(deniedUser,'denied-secondary@example.invalid');
  const wrongIdentity=createParticipantIdentityProvider({client:async()=>{throw new Error('Wrong instance must not reach SDK');},environment:()=>({...emailEnvironment(),CLERK_EXPECTED_INSTANCE_ID:'wrong'})}),wrongStore=createParticipantStore({workspace,connect,identity:wrongIdentity});const beforeWrong=await emailEffects();await assert.rejects(wrongStore.join(session(deniedUser),{invitationId:deniedInvite.invitationId,operationId:randomUUID()},{accept:true}),{code:'PARTICIPANT_IDENTITY_PROVIDER_UNAVAILABLE'});assert.deepEqual(await emailEffects(),beforeWrong);
  emailMemberships.set(deniedUser,'invite_'+'f'.repeat(32));await assert.rejects(emailStore.join(session(deniedUser),{invitationId:deniedInvite.invitationId,operationId:randomUUID()},{accept:true}),{code:'PARTICIPANT_PROVIDER_MEMBERSHIP_REQUIRED'});assert.deepEqual(await emailEffects(),beforeWrong);emailMemberships.set(deniedUser,deniedInvite.invitationId);
  checks.push('secondary-email-cannot-bypass-trusted-instance-or-exact-provider-membership-invitation-correlation');
  for(const [kind,sql,expected]of[
   ['changed',`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,invitation,email}','"changed@example.invalid"'::jsonb) WHERE id=$1`,'PARTICIPANT_EMAIL_MISMATCH'],
   ['revoked',`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"REVOKED"'::jsonb) WHERE id=$1`,'PARTICIPANT_INVITATION_REVOKED'],
  ]){
   const userId='user_EmailRace'+kind,address='race-'+kind+'@example.invalid';emailProfiles.set(userId,emailProfile(userId,'race-primary-'+kind+'@example.invalid',address));const invitation=await emailInvitation(userId,address),before=await emailEffects();emailMembershipHook=()=>pool.query(sql,[invitation.workerId]);
   await assert.rejects(emailStore.join(session(userId),{invitationId:invitation.invitationId,operationId:randomUUID()},{accept:true}),{code:expected});assert.deepEqual(await emailEffects(),before);
  }
  checks.push('secondary-email-provider-preflight-revalidates-changed-or-revoked-canonical-invitation-before-commit');
  const secondaryMembership=(await workspace.list(secondarySession)),secondaryCurrent=(await store.read(secondarySession,{projectId:'p-a',scope:secondaryMembership.scope})).records[0];assert.equal(secondaryCurrent.kyc.status,'NOT_SUBMITTED');assert.equal(secondaryMembership.role,'AUDITOR');assert.equal(secondaryMembership.canPlanSchedule,false);assert.equal(secondaryMembership.canManageIntegrations,false);
  // Regression: a real accepted JOIN is not operational admission. Both works
  // belong to the same canonical account, but neither KYC has a human approval.
  await assert.rejects(workspace.read(secondarySession,{projectId:'p-a',scope:secondaryMembership.scope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  await assert.rejects(workspace.read(secondarySession,{projectId:'p-a2',scope:secondaryMembership.scope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  const pendingPortfolio=await workspace.overview(secondarySession,{scope:secondaryMembership.scope});assert.deepEqual(pendingPortfolio.projects,[]);
  checks.push('real-join-two-works-pending-kyc-denies-tasks-and-portfolio-before-human-review');
  await assert.rejects(workspace.projectOperation(secondarySession,{projectId:'p-a',scope:secondaryMembership.scope},false,(client,member)=>assertFieldParticipant(client,member,secondarySession,'p-a',secondaryInvite.workerId,{requireKyc:true})),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  checks.push('secondary-email-selection-does-not-approve-kyc-or-expand-canonical-office-and-field-permissions');
  // Real JOIN, private synthetic adapters and independent human review.
  const admissionContext={projectId:'p-a',scope:secondaryMembership.scope};
  const forbiddenAdmission=async()=>assert.fail('No provider or analyzer I/O');
  const fieldAdmission=createFieldOperations({workspace}),registerAdmission=createSiteRegister({workspace}),planAdmission=createPlanImport({workspace,put:forbiddenAdmission,get:forbiddenAdmission,analyzer:{analyze:forbiddenAdmission}}),purchaseAdmission=createSitePurchases({workspace});
  const deniedReads=operationalReads;
  await assert.rejects(fieldAdmission.read(secondarySession,admissionContext),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  await assert.rejects(planAdmission.read(secondarySession,admissionContext),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});assert.equal(operationalReads,deniedReads);
  const admissionBody={...admissionContext,operationId:randomUUID(),workerId:secondaryCurrent.id,revision:secondaryCurrent.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:picture,selfie:picture};
  const admissionSaved=await store.submitKyc(secondarySession,admissionBody),admissionPending=(await store.read(secondarySession,admissionContext)).records.find(r=>r.id===secondaryCurrent.id);
  assert.equal(admissionPending.kyc.status,'PENDING_REVIEW');assert.equal((await store.status(secondarySession,{...admissionContext,operationId:admissionBody.operationId})).receiptId,admissionSaved.receiptId);
  assert.equal((await store.downloadKyc(secondarySession,{...admissionContext,workerId:secondaryCurrent.id,imageId:'selfie'})).bytes.toString('base64'),picture);
  const privatePuts=putCount;assert.equal((await store.submitKyc(secondarySession,admissionBody)).receiptId,admissionSaved.receiptId);assert.equal(putCount,privatePuts);
  const admissionMembershipId=(await pool.query(`SELECT id FROM "TenantMembership" WHERE "userId"=(SELECT id FROM "PlatformUser" WHERE "clerkUserId"=$1)`,[secondaryUser])).rows[0].id;
  await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='DIRECTOR' WHERE id=$1`,[admissionMembershipId]);
  const admissionDirectorScope=(await workspace.list(secondarySession)).scope,admissionDirectorContext={projectId:'p-a',scope:admissionDirectorScope};
  const ownOnly=await store.read(secondarySession,admissionDirectorContext);assert.deepEqual(ownOnly.records.map(r=>r.id),[secondaryCurrent.id]);assert.equal(ownOnly.canManage,false);assert.equal(ownOnly.employeeIntake,null);assert.deepEqual(ownOnly.existingAccounts,[]);
  const deniedDirectorReads=operationalReads;
  for(const call of [()=>workspace.read(secondarySession,admissionDirectorContext),()=>fieldAdmission.read(secondarySession,admissionDirectorContext),()=>registerAdmission.read(secondarySession,{...admissionDirectorContext,section:'MATERIALS'}),()=>planAdmission.read(secondarySession,admissionDirectorContext),()=>purchaseAdmission.list(secondarySession,admissionDirectorContext)])await assert.rejects(call(),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  assert.equal(operationalReads,deniedDirectorReads);
  await assert.rejects(store.downloadKyc(secondarySession,{...admissionDirectorContext,workerId:self.id,imageId:'selfie'}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
  await assert.rejects(store.save(secondarySession,command('REVIEW_KYC',{workerId:secondaryCurrent.id,revision:admissionPending.revision,submissionId:admissionPending.kyc.submissionId,decision:'APPROVED',reason:'Pending director cannot approve own identity.'},{scope:admissionDirectorScope})),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  checks.push('pending-participant-director-has-own-private-kyc-receipt-download-only-and-no-field-materials-plan-purchase-or-other-legajo');
  // Approval admits that work; it does not promote the canonical office role.
  const beforeAdmissionRole=(await pool.query(`SELECT "tenantRole"::text role FROM "TenantMembership" WHERE id=$1`,[admissionMembershipId])).rows[0].role;
  const independentAdmission=await store.save(owner,command('REVIEW_KYC',{workerId:secondaryCurrent.id,revision:admissionPending.revision,submissionId:admissionPending.kyc.submissionId,decision:'APPROVED',reason:'Independent responsible reviewed both synthetic private images before operational admission.'}));
  assert.equal((await pool.query(`SELECT "tenantRole"::text role FROM "TenantMembership" WHERE id=$1`,[admissionMembershipId])).rows[0].role,beforeAdmissionRole);assert.equal(independentAdmission.participant.identityCertified,false);assert.deepEqual(independentAdmission.participant.permissions,admissionPending.permissions);
  assert.equal((await workspace.read(secondarySession,admissionDirectorContext)).tasks[0].id,'admission-task-a');
  await assert.rejects(workspace.read(secondarySession,{projectId:'p-a2',scope:admissionDirectorScope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  assert.deepEqual((await workspace.overview(secondarySession,{scope:admissionDirectorScope})).projects.map(r=>r.id),['p-a']);
  const admittedRead=await store.read(secondarySession,admissionDirectorContext);assert.equal(admittedRead.canManage,true);assert.ok(admittedRead.records.some(r=>r.id!==secondaryCurrent.id));
  const primaryContext={projectId:'p-a',scope:(await workspace.list(session(primaryUser))).scope},primarySelf=(await store.read(session(primaryUser),primaryContext)).records.find(r=>r.id===primaryInvite.workerId);
  await store.submitKyc(session(primaryUser),{...primaryContext,operationId:randomUUID(),workerId:primarySelf.id,revision:primarySelf.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:picture,selfie:picture});
  const primaryPending=(await store.read(secondarySession,admissionDirectorContext)).records.find(r=>r.id===primarySelf.id);
  const admittedReview=await store.save(secondarySession,{...admissionDirectorContext,operationId:randomUUID(),action:'REVIEW_KYC',payload:{workerId:primarySelf.id,revision:primaryPending.revision,submissionId:primaryPending.kyc.submissionId,decision:'APPROVED',reason:'Admitted responsible reviewed a different participant in the same assigned work.'}});assert.equal(admittedReview.participant.kyc.status,'APPROVED');
  checks.push('independent-human-approval-admits-only-work-a-keeps-role-permissions-and-allows-legitimate-director-review-in-that-work');
  const admissionReviewMetadata=(await pool.query(`SELECT metadata FROM "AuditLog" WHERE id=$1`,[independentAdmission.receiptId])).rows[0].metadata;
  await pool.query(`DELETE FROM "AuditLog" WHERE id=$1`,[independentAdmission.receiptId]);await assert.rejects(workspace.read(secondarySession,admissionDirectorContext),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
  await pool.query(`INSERT INTO "AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,'company-a','owner','participant.operation.recorded','Worker',$2,$3::jsonb)`,[independentAdmission.receiptId,secondaryCurrent.id,JSON.stringify(admissionReviewMetadata)]);
  const approvedAdmissionMetadata=(await pool.query(`SELECT metadata FROM "Worker" WHERE id=$1`,[secondaryCurrent.id])).rows[0].metadata;
  for(const state of ['REJECTED','PENDING_REVIEW']){await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,status}',to_jsonb($2::text)) WHERE id=$1`,[secondaryCurrent.id,state]);await assert.rejects(workspace.read(secondarySession,admissionDirectorContext),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});}
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set($2::jsonb,'{participant,status}','"REVOKED"'::jsonb) WHERE id=$1`,[secondaryCurrent.id,JSON.stringify(approvedAdmissionMetadata)]);await assert.rejects(workspace.read(secondarySession,admissionDirectorContext),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});await assert.rejects(store.status(secondarySession,{...admissionDirectorContext,operationId:admissionBody.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});
  await pool.query(`UPDATE "Worker" SET metadata=$2::jsonb WHERE id=$1`,[secondaryCurrent.id,JSON.stringify(approvedAdmissionMetadata)]);
  await pool.query(`UPDATE "ProjectMembership" SET status='DISABLED' WHERE "projectId"='p-a2' AND "tenantMembershipId"=$1`,[admissionMembershipId]);await assert.rejects(workspace.read(secondarySession,{projectId:'p-a2',scope:admissionDirectorScope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});assert.deepEqual((await workspace.list(secondarySession)).projects.map(r=>r.id),['p-a']);
  await pool.query(`UPDATE "ProjectMembership" SET status='ACTIVE' WHERE "projectId"='p-a2' AND "tenantMembershipId"=$1`,[admissionMembershipId]);
  const admissionWorkerB=(await store.read(secondarySession,{projectId:'p-a2',scope:admissionDirectorScope})).records[0],admissionWorkerBMetadata=(await pool.query(`SELECT metadata FROM "Worker" WHERE id=$1`,[admissionWorkerB.id])).rows[0].metadata;
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,clerkUserId}','"user_Unlinked"'::jsonb) WHERE id=$1`,[admissionWorkerB.id]);await assert.rejects(workspace.read(secondarySession,{projectId:'p-a2',scope:admissionDirectorScope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});await pool.query(`UPDATE "Worker" SET metadata=$2::jsonb WHERE id=$1`,[admissionWorkerB.id,JSON.stringify(admissionWorkerBMetadata)]);
  checks.push('current-review-receipt-rejection-revocation-own-worker-and-assignment-remain-required-after-approval-a-never-admits-b');
  await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='AUDITOR' WHERE id=$1`,[admissionMembershipId]);
  // A new cross-work binding serializes against an already authorized office
  // operation. All transactions are real; identity and images stay synthetic.
  await pool.query(`INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES('admission-office','user_AdmissionOffice','admission-office@example.invalid');INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status) VALUES('admission-office-m','company-a','admission-office','DIRECTOR','org:member','ACTIVE');INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('admission-office-worker','p-a2','Synthetic new office participation','+5491100008989','{"siteRegister":{"version":1}}',clock_timestamp())`);
  const admissionOffice=session('user_AdmissionOffice'),officeBefore=await workspace.list(admissionOffice),officeA={projectId:'p-a',scope:officeBefore.scope};
  let releaseOffice,enteredOffice,startedPrelock,assignmentSettled=false;
  const officeRelease=new Promise(resolve=>{releaseOffice=resolve;}),officeEntered=new Promise(resolve=>{enteredOffice=resolve;}),prelockStarted=new Promise(resolve=>{startedPrelock=resolve;});
  const officeOperation=workspace.projectOperation(admissionOffice,officeA,true,async(client,member)=>{assert.equal(member.participantBound,false);enteredOffice();await officeRelease;return (await client.query(`SELECT id FROM "Task" WHERE "projectId"='p-a'`)).rows;});
  await officeEntered;
  const raceConnect=async()=>{const client=await pool.connect();return {release:broken=>client.release(broken),query:(sql,args)=>{const query=client.query(sql,args);if(sql.includes('FROM public."PlatformUser" WHERE "clerkUserId"=$1 FOR UPDATE')&&args[0]==='user_AdmissionOffice')startedPrelock();return query;}};};
  const raceIdentity={...identity,verifiedEmail:async user=>user==='user_AdmissionOffice'?'admission-office@example.invalid':identity.verifiedEmail(user)};
  const assignWorkspace=createWorkspaceStore({connect:raceConnect}),assignStore=createParticipantStore({workspace:assignWorkspace,connect:raceConnect,identity:raceIdentity}),officeBContext={projectId:'p-a2',scope:own.scope},officeRoster=(await store.read(owner,officeBContext)).records.find(r=>r.id==='admission-office-worker');
  const assigning=assignStore.save(owner,{...officeBContext,operationId:randomUUID(),action:'ASSIGN_EXISTING',payload:{workerId:officeRoster.id,revision:officeRoster.revision,membershipId:'admission-office-m',reason:'Synthetic reviewed account linked to another worksite during an office operation.'}}).then(value=>{assignmentSettled=true;return {value};},error=>{assignmentSettled=true;return {error};});
  let sawBlockingLock=false;
  try{
   await prelockStarted;
   for(let poll=0;poll<30;poll++){
    const waiting=(await pool.query(`SELECT pid,pg_blocking_pids(pid) AS blockers FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND query LIKE '%PlatformUser%' AND query LIKE '%FOR UPDATE%'`)).rows;
    if(waiting.some(row=>row.blockers.length>0)){sawBlockingLock=true;break;}
    await new Promise(resolve=>setTimeout(resolve,25));
   }
   assert.equal(assignmentSettled,false);
  }finally{releaseOffice();}
  const completedOffice=await officeOperation,assignedOffice=await assigning;if(assignedOffice.error)throw assignedOffice.error;
  assert.equal(sawBlockingLock,true);assert.ok(completedOffice.some(row=>row.id==='admission-task-a'));assert.equal(assignedOffice.value.participant.kyc.status,'NOT_SUBMITTED');
  const officeAfter=await workspace.list(admissionOffice);assert.equal(officeAfter.role,'DIRECTOR');assert.deepEqual(officeAfter.projects.map(r=>r.id),['p-a2']);
  await assert.rejects(workspace.read(admissionOffice,{...officeA,scope:officeAfter.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});await assert.rejects(workspace.read(admissionOffice,{projectId:'p-a2',scope:officeAfter.scope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});assert.deepEqual((await workspace.overview(admissionOffice,{scope:officeAfter.scope})).projects,[]);
  checks.push('new-cross-work-assign-existing-locks-account-before-project-serializes-office-operation-and-fresh-access-requires-own-approved-assignment');
 // Own KYC POST recovery has the same current participation boundary as GET
 // recovery and downloads, even when the company office assignment stays active.
 // PostgreSQL transactions are real; these preaccepted actors and image storage
 // are synthetic and do not contact an identity or storage provider.
 let replayFixtureIndex=0;
 const replayFixture=async(label,role)=>{
  replayFixtureIndex++;const actorId='kyc-replay-'+label,userId='user_KycReplay'+label,membershipId=actorId+'-m',workerId=actorId+'-w',actor=session(userId),part={version:1,status:'ACTIVE',clerkUserId:userId,permissions:{attendance:true,report:false},kyc:{version:1,status:'NOT_SUBMITTED'}};
  await pool.query(`INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES($1,$2,$3)`,[actorId,userId,'kyc-replay-'+label.toLowerCase()+'@example.invalid']);
  await pool.query(`INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status) VALUES($1,'company-a',$2,$3::"TenantRole",'org:member','ACTIVE')`,[membershipId,actorId,role]);
  await pool.query(`INSERT INTO "ProjectMembership"(id,"projectId","tenantMembershipId",status) VALUES($1,'p-a',$2,'ACTIVE')`,[actorId+'-pm',membershipId]);
  await pool.query(`INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES($1,'p-a',$2,$3,$4::jsonb,clock_timestamp())`,[workerId,'Synthetic replay '+label,'+549119000'+String(replayFixtureIndex).padStart(4,'0'),JSON.stringify({siteRegister:{version:1},participant:part})]);
  const actorWorkspace=await workspace.list(actor),actorContext={projectId:'p-a',scope:actorWorkspace.scope},row=(await store.read(actor,actorContext)).records.find(value=>value.id===workerId);
  const input={...actorContext,operationId:randomUUID(),workerId,revision:row.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:picture,selfie:picture};
  return {actor,actorId,membershipId,workerId,role,context:actorContext,input};
 };
 const approveReplay=async f=>{const row=(await store.read(owner,context)).records.find(value=>value.id===f.workerId);return store.save(owner,command('REVIEW_KYC',{workerId:row.id,revision:row.revision,submissionId:row.kyc.submissionId,decision:'APPROVED',reason:'Synthetic responsible reviewed both private replay-fixture images.'}));};
 const changeReplay=async(f,change)=>{if(change==='REVOKED'){const row=(await store.read(owner,context)).records.find(value=>value.id===f.workerId);await store.save(owner,command('REVOKE',{workerId:row.id,revision:row.revision,reason:'Synthetic field participation ended while office assignment remained active.'}));}else await pool.query(`UPDATE "Worker" SET active=false,"updatedAt"=clock_timestamp() WHERE id=$1`,[f.workerId]);};
 const assertOfficePreserved=async f=>{const current=await workspace.list(f.actor);assert.equal(current.role,f.role);assert.equal(current.scope,f.context.scope);assert.ok(current.projects.some(value=>value.id==='p-a'));assert.equal((await pool.query(`SELECT status::text AS status FROM "ProjectMembership" WHERE "tenantMembershipId"=$1 AND "projectId"='p-a'`,[f.membershipId])).rows[0].status,'ACTIVE');};
 const guardedReplayStore=()=>{const calls={uploads:0,downloads:0};return {calls,store:createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:async(...args)=>{calls.uploads++;return uploader.uploadImageToBlob(...args);},get:async(...args)=>{calls.downloads++;return get(...args);}})};};
 for(const [label,role,change]of[['CachedRevoked','SITE_MANAGER','REVOKED'],['CachedInactive','FINANCE','INACTIVE']]){
  const f=await replayFixture(label,role),submitted=await store.submitKyc(f.actor,f.input);await approveReplay(f);
  const guarded=guardedReplayStore(),beforeReplay=await receiptSnapshot(),replayed=await guarded.store.submitKyc(f.actor,f.input);
  assert.equal(replayed.receiptId,submitted.receiptId);assert.equal(replayed.replayed,true);assert.equal(replayed.participant.kyc.status,'APPROVED');assert.notEqual(replayed.participant.revision,f.input.revision);assert.equal(replayed.participant.permissions.report,false);assert.ok(!JSON.stringify(replayed).includes('.private.blob.'));assert.deepEqual(await receiptSnapshot(),beforeReplay);assert.deepEqual(guarded.calls,{uploads:0,downloads:0});
  checks.push('cached-own-active-'+role.toLowerCase().replace('_','-')+'-kyc-replay-preserves-approved-revision-and-receipt-without-report-or-effects');
  if(change==='REVOKED'){
   const originalReceipt=(await pool.query(`SELECT "entityId","entityType",metadata FROM "AuditLog" WHERE id=$1`,[submitted.receiptId])).rows[0];
   for(const patch of [{entityId:'worker-second'},{entityType:'TenantMembership'},{metadata:{...originalReceipt.metadata,kind:'REVIEW_KYC'}},{metadata:{...originalReceipt.metadata,projectId:'p-a2'}}]){
    await pool.query(`UPDATE "AuditLog" SET "entityId"=$2,"entityType"=$3,metadata=$4::jsonb WHERE id=$1`,[submitted.receiptId,patch.entityId||originalReceipt.entityId,patch.entityType||originalReceipt.entityType,JSON.stringify(patch.metadata||originalReceipt.metadata)]);const before=await receiptSnapshot();await assert.rejects(guarded.store.submitKyc(f.actor,f.input),{code:'PARTICIPANT_RECEIPT_INVALID'});assert.deepEqual(await receiptSnapshot(),before);assert.deepEqual(guarded.calls,{uploads:0,downloads:0});
    await pool.query(`UPDATE "AuditLog" SET "entityId"=$2,"entityType"=$3,metadata=$4::jsonb WHERE id=$1`,[submitted.receiptId,originalReceipt.entityId,originalReceipt.entityType,JSON.stringify(originalReceipt.metadata)]);
   }
   checks.push('cached-kyc-replay-rejects-wrong-worker-entity-type-kind-and-project-before-reading-current-outcome');
  }
  await changeReplay(f,change);await assertOfficePreserved(f);const deniedSnapshot=await receiptSnapshot(),oldPuts=putCount;
  await assert.rejects(guarded.store.status(f.actor,{...f.context,operationId:f.input.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(guarded.store.downloadKyc(f.actor,{...f.context,workerId:f.workerId,imageId:'selfie'}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(guarded.store.submitKyc(f.actor,f.input),{code:'PARTICIPANT_ACCESS_REQUIRED'});
  assert.deepEqual(await receiptSnapshot(),deniedSnapshot);assert.deepEqual(guarded.calls,{uploads:0,downloads:0});assert.equal(putCount,oldPuts);
  checks.push('cached-kyc-replay-denies-'+change.toLowerCase()+'-'+role.toLowerCase().replace('_','-')+'-with-office-scope-preserved-and-zero-database-or-storage-effects');
 }
 for(const [label,role,change]of[['RaceRevoked','SITE_MANAGER','REVOKED'],['RaceInactive','FINANCE','INACTIVE'],['RaceActive','SITE_MANAGER','ACTIVE']]){
  const f=await replayFixture(label,role);let attempts=0,publishedReceipt,beforeFinal;
  const raceStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,get,upload:async(...args)=>{attempts++;const uploaded=await uploader.uploadImageToBlob(...args);if(attempts===2){publishedReceipt=await store.submitKyc(f.actor,f.input);await approveReplay(f);if(change!=='ACTIVE')await changeReplay(f,change);await assertOfficePreserved(f);beforeFinal=await receiptSnapshot();}return uploaded;}});
  if(change==='ACTIVE'){const value=await raceStore.submitKyc(f.actor,f.input);assert.equal(value.replayed,true);assert.equal(value.receiptId,publishedReceipt.receiptId);assert.equal(value.participant.kyc.status,'APPROVED');assert.notEqual(value.participant.revision,f.input.revision);assert.equal(value.participant.permissions.report,false);assert.ok(!JSON.stringify(value).includes('.private.blob.'));checks.push('concurrent-prior-own-active-kyc-replay-retains-original-receipt-after-revision-and-human-review-change');}
  else{await assert.rejects(raceStore.submitKyc(f.actor,f.input),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(store.status(f.actor,{...f.context,operationId:f.input.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(store.downloadKyc(f.actor,{...f.context,workerId:f.workerId,imageId:'selfie'}),{code:'PARTICIPANT_ACCESS_REQUIRED'});checks.push('concurrent-prior-kyc-replay-denies-'+change.toLowerCase()+'-'+role.toLowerCase().replace('_','-')+'-after-permitted-storage-preflight-with-zero-final-transaction-effects');}
  assert.equal(attempts,2);assert.deepEqual(await receiptSnapshot(),beforeFinal);assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE "actorId"=$1 AND "entityId"=$2 AND action='participant.operation.recorded' AND metadata->>'kind'='KYC_SUBMITTED'`,[f.actorId,f.workerId])).rows[0].n,1);
 }
  // OCR runs against the same disposable canonical tables and synthetic Blob.
  // No OpenAI request or real document is used.
  const beforeOcr=(await pool.query('SELECT metadata FROM "Worker" WHERE id=$1',[self.id])).rows[0].metadata;
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,status}','"NOT_SUBMITTED"'::jsonb),"updatedAt"=clock_timestamp() WHERE id=$1`,[self.id]);
  let ocrCalls=0;const ocrStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:uploader.uploadImageToBlob,get,analyzer:{analyzeDni:async input=>{ocrCalls++;assert.equal(input.base64,picture);return {success:true,isDni:true,nombreCompleto:'Persona OCR sintética',dni:'12345678',verified:true};}}});
  const ocrSelf=(await ocrStore.read(workerSession,personalContext)).records.find(row=>row.id===self.id);
  const ocrSubmitted=await ocrStore.submitKyc(workerSession,{...personalContext,operationId:randomUUID(),workerId:self.id,revision:ocrSelf.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,ocrConsent:true,ocrNoticeVersion:PARTICIPANT_OCR_NOTICE_VERSION,front:picture,selfie:picture});
  const ocrTarget=(await ocrStore.read(owner,context)).records.find(row=>row.id===self.id),ocrCommand={...context,operationId:randomUUID(),action:'PROCESS_KYC',payload:{workerId:self.id,revision:ocrTarget.revision,submissionId:ocrSubmitted.participant.kyc.submissionId}};
  const processed=await ocrStore.save(owner,ocrCommand);assert.equal(processed.participant.kyc.status,'PENDING_REVIEW');assert.equal(processed.participant.identityCertified,false);assert.equal(processed.participant.kyc.processing.fields.dni,'12345678');assert.equal(ocrCalls,1);
  assert.equal((await ocrStore.save(owner,ocrCommand)).replayed,true);assert.equal(ocrCalls,1);
  const ocrStatus=await ocrStore.status(owner,{...context,operationId:ocrCommand.operationId});assert.equal(ocrStatus.state,'RECORDED');
  assert.equal((await ocrStore.read(workerSession,personalContext)).records.find(row=>row.id===self.id).kyc.processing.fields,undefined);
  const ocrAudit=(await pool.query('SELECT metadata FROM "AuditLog" WHERE id=$1',[processed.receiptId])).rows[0].metadata;assert.doesNotMatch(JSON.stringify(ocrAudit),/12345678|Persona OCR|nombreCompleto|\.private\.blob/);
  // Hold the first provider response outside a transaction, expire its durable
  // lease in the disposable fixture, and complete a second claim of the exact
  // operation before releasing the old response.
  await pool.query(`UPDATE "Worker" SET metadata=metadata #- '{participant,kyc,processing}',"updatedAt"=clock_timestamp() WHERE id=$1`,[self.id]);
  let releaseStale,markStale,freshClaim,raceOcrCalls=0;const staleStarted=new Promise(resolve=>{markStale=resolve;});
  const raceOcrStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:uploader.uploadImageToBlob,get,analyzer:{analyzeDni:async()=>{raceOcrCalls++;if(raceOcrCalls===1){markStale();return new Promise(resolve=>{releaseStale=resolve;});}freshClaim=(await pool.query(`SELECT metadata->'participant'->'kyc'->'processing'->>'claimId' AS id FROM "Worker" WHERE id=$1`,[self.id])).rows[0].id;return {success:true,isDni:true,nombreCompleto:'Persona OCR vigente',dni:'12345678'};}}});
  const raceOcrTarget=(await raceOcrStore.read(owner,context)).records.find(row=>row.id===self.id),raceOcrCommand={...context,operationId:randomUUID(),action:'PROCESS_KYC',payload:{workerId:self.id,revision:raceOcrTarget.revision,submissionId:raceOcrTarget.kyc.submissionId}},staleResult=raceOcrStore.save(owner,raceOcrCommand);
  await staleStarted;const firstClaim=(await pool.query(`SELECT metadata->'participant'->'kyc'->'processing'->>'claimId' AS id FROM "Worker" WHERE id=$1`,[self.id])).rows[0].id;
  const running=await raceOcrStore.save(owner,raceOcrCommand);assert.equal(running.state,'PROCESSING');assert.equal(running.retryAfterExpiration,false);assert.equal(raceOcrCalls,1);
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,processing,expiresAt}',to_jsonb((clock_timestamp()-interval '1 second')::text)) WHERE id=$1`,[self.id]);
  assert.equal((await raceOcrStore.status(owner,{...context,operationId:raceOcrCommand.operationId})).retryAfterExpiration,true);
  const currentClaim=raceOcrStore.save(owner,raceOcrCommand),freshResult=await currentClaim;assert.equal(freshResult.participant.kyc.processing.fields.nombreCompleto,'Persona OCR vigente');assert.equal(raceOcrCalls,2);
  releaseStale({success:true,isDni:true,nombreCompleto:'Persona OCR vencida',dni:'87654321'});const staleReplay=await staleResult;assert.equal(staleReplay.replayed,true);assert.equal(staleReplay.receiptId,freshResult.receiptId);assert.equal(staleReplay.participant.kyc.processing.fields.nombreCompleto,'Persona OCR vigente');
  const raceAudit=(await pool.query(`SELECT metadata FROM "AuditLog" WHERE id=$1`,[freshResult.receiptId])).rows[0].metadata;assert.doesNotMatch(JSON.stringify(raceAudit),/Persona OCR|12345678|87654321/);assert.equal((await pool.query(`SELECT count(*)::int AS n FROM "AuditLog" WHERE id=$1`,[freshResult.receiptId])).rows[0].n,1);assert.ok(firstClaim);assert.notEqual(freshClaim,firstClaim);
  checks.push('postgres-ocr-live-claim-expired-exact-retry-fresh-claim-and-concurrent-late-provider-result-preserves-single-safe-receipt');
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,status}','"NOT_SUBMITTED"'::jsonb),"updatedAt"=clock_timestamp() WHERE id=$1`,[self.id]);
  let biometricCalls=0;const syntheticImageSha=createHash('sha256').update(Buffer.from(picture,'base64')).digest('hex'),biometricStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:uploader.uploadImageToBlob,get,analyzer:{analyzeDni:async()=>assert.fail('Independent biometric consent must never call OpenAI OCR')},assessBiometrics:async input=>{biometricCalls++;assert.equal(input.consentVersion,PARTICIPANT_BIOMETRIC_NOTICE_VERSION);return {success:true,status:'ADVISORY_UNREVIEWED',faceSimilarity:0.61,captureRiskSignal:0.15,identityCertified:false,livenessVerified:false,documentAuthenticityVerified:false,measurementCalibrated:false,requiresHumanReview:true,provider:'private-opencv-onnx',modelManifestSha256:'c695e1a85db3ac933836562ce1f7d7e2b372ba2951dc9c4d0160b88cd448c860',frontSha256:syntheticImageSha,selfieSha256:syntheticImageSha};}});
  const bioSelf=(await biometricStore.read(workerSession,personalContext)).records.find(row=>row.id===self.id),bioSubmitted=await biometricStore.submitKyc(workerSession,{...personalContext,operationId:randomUUID(),workerId:self.id,revision:bioSelf.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,ocrConsent:false,ocrNoticeVersion:PARTICIPANT_OCR_NOTICE_VERSION,biometricConsent:true,biometricNoticeVersion:PARTICIPANT_BIOMETRIC_NOTICE_VERSION,front:picture,selfie:picture});
  const bioTarget=(await biometricStore.read(owner,context)).records.find(row=>row.id===self.id),bioCommand={...context,operationId:randomUUID(),action:'PROCESS_KYC',payload:{workerId:self.id,revision:bioTarget.revision,submissionId:bioSubmitted.participant.kyc.submissionId}},bioResult=await biometricStore.save(owner,bioCommand);assert.equal(bioResult.participant.kyc.processing.status,'ADVISORY_UNREVIEWED');assert.equal(bioResult.participant.kyc.processing.fields,undefined);assert.equal(bioResult.participant.kyc.status,'PENDING_REVIEW');assert.equal(biometricCalls,1);assert.equal((await biometricStore.save(owner,bioCommand)).replayed,true);assert.equal(biometricCalls,1);assert.equal((await biometricStore.read(workerSession,personalContext)).records.find(row=>row.id===self.id).kyc.processing.biometrics,undefined);
  assert.doesNotMatch(JSON.stringify((await pool.query('SELECT metadata FROM "AuditLog" WHERE id=$1',[bioResult.receiptId])).rows[0].metadata),/faceSimilarity|captureRiskSignal|embedding/);
  checks.push('postgres-independent-private-biometric-consent-zero-openai-calls-advisory-only-reviewer-projection-and-idempotent-receipt');
  await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,status}','"REVOKED"'::jsonb),"updatedAt"=clock_timestamp() WHERE id=$1`,[self.id]);await assert.rejects(ocrStore.save(owner,ocrCommand),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(ocrStore.status(owner,{...context,operationId:ocrCommand.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});assert.equal(ocrCalls,1);
  await pool.query('UPDATE "Worker" SET metadata=$2::jsonb,"updatedAt"=clock_timestamp() WHERE id=$1',[self.id,JSON.stringify(beforeOcr)]);
  checks.push('optional-versioned-external-ocr-consent-private-extraction-receipt-replay-and-current-revocation-with-zero-real-provider-calls');
  assert.equal((await pool.query('SELECT metadata FROM "Worker" WHERE id=$1',[self.id])).rows[0].metadata.unrelated,true);assert.deepEqual((await pool.query('SELECT metadata FROM "Project" WHERE id=$1',['p-a'])).rows[0].metadata,{retain:true});
 // Account discovery uses the canonical membership table, including accounts
 // beyond the old first hundred. Only this disposable database is populated.
 await pool.query(`INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail","fullName")
  SELECT 'discovery-user-'||lpad(n::text,3,'0'),'user_Discovery'||n,'discovery'||n||'@example.invalid',
   CASE WHEN n=105 THEN $1 ELSE 'Cuenta discovery '||n END FROM generate_series(1,105) n;`,['Peña %_\\ cuenta final']);
 await pool.query(`INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status)
  SELECT 'zz-discovery-m-'||lpad(n::text,3,'0'),'company-a','discovery-user-'||lpad(n::text,3,'0'),'AUDITOR','org:member','ACTIVE' FROM generate_series(1,105) n;`);
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='DIRECTOR' WHERE id='zz-discovery-m-001'`);
 await pool.query(`INSERT INTO "ProjectMembership"(id,"projectId","tenantMembershipId",status) VALUES('discovery-other-site','p-a2','zz-discovery-m-105','ACTIVE');
  INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('discovery-roster','p-a','Ficha nueva para cuenta existente','+5491100088888','{"siteRegister":{"version":1}}',clock_timestamp());`);
 const discoveryBefore=await acceptanceSnapshot(),discoveryPuts=putCount,discoverySends=sends;
 const pageOne=await canonicalOnly.accounts(owner,context),baseAccounts=await canonicalOnly.read(owner,context);
 assert.equal(pageOne.existingAccounts.length,100);assert.equal(pageOne.existingAccountsTruncated,true);assert.ok(pageOne.nextAccountCursor);
 assert.deepEqual(baseAccounts.existingAccounts,pageOne.existingAccounts);assert.equal(baseAccounts.nextAccountCursor,pageOne.nextAccountCursor);
 assert.ok(!pageOne.existingAccounts.some(row=>row.membershipId==='zz-discovery-m-105'));
 checks.push('account-discovery-first-hundred-and-base-roster-use-one-canonical-bounded-query');
 const discovered=[...pageOne.existingAccounts];let accountCursor=pageOne.nextAccountCursor,pages=1;
 while(accountCursor){const page=await canonicalOnly.accounts(owner,{...context,afterAccount:accountCursor});assert.ok(page.existingAccounts.length<=100);assert.equal(page.accountQuery,'');discovered.push(...page.existingAccounts);accountCursor=page.nextAccountCursor;assert.ok(++pages<=4);}
 const activeAccountIds=(await pool.query(`SELECT id FROM "TenantMembership" WHERE "organizationId"='company-a' AND status='ACTIVE' ORDER BY id`)).rows.map(row=>row.id);
 assert.deepEqual(discovered.map(row=>row.membershipId),activeAccountIds);assert.equal(new Set(activeAccountIds).size,discovered.length);
 checks.push('account-discovery-keyset-pages-find-the-last-company-account-without-duplicates');
 for(const query of ['PEÑA','%_\\','discovery105@example.invalid']){const page=await canonicalOnly.accounts(owner,{...context,query});assert.deepEqual(page.existingAccounts.map(row=>row.membershipId),['zz-discovery-m-105']);assert.equal(page.nextAccountCursor,null);}
 assert.deepEqual((await canonicalOnly.accounts(owner,{...context,query:'+5491100088888'})).existingAccounts,[]);
 assert.deepEqual((await canonicalOnly.accounts(owner,{...context,query:'foreign@example.invalid'})).existingAccounts,[]);
 assert.deepEqual((await canonicalOnly.accounts(owner,{...context,query:'zz-discovery-m-105'})).existingAccounts,[]);
 checks.push('account-discovery-literal-accent-case-name-and-email-search-does-not-match-phones-other-tenants-or-membership-ids');
 const exact=await canonicalOnly.accounts(owner,{...context,accountId:'zz-discovery-m-105'});
 assert.equal(exact.accountId,'zz-discovery-m-105');assert.equal(exact.existingAccounts.length,1);assert.equal(exact.existingAccounts[0].canChangeRole,true);assert.equal(exact.nextAccountCursor,null);
 const exactKeys=['canChangeRole','email','membershipId','name','revision','role','roleLabel','roleScope','self','status'];assert.deepEqual(Object.keys(exact.existingAccounts[0]).sort(),exactKeys.sort());
 await assert.rejects(canonicalOnly.accounts(owner,{...context,accountId:'foreign-m'}),{code:'PARTICIPANT_ACCOUNT_UNAVAILABLE'});
 await assert.rejects(canonicalOnly.accounts(owner,{...context,accountId:'missing-membership'}),{code:'PARTICIPANT_ACCOUNT_UNAVAILABLE'});
 checks.push('account-discovery-exact-current-selection-is-tenant-scoped-and-excludes-phone-kyc-bank-and-clerk-subject');
 await assert.rejects(canonicalOnly.accounts(owner,{...context,query:'discovery',afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 await assert.rejects(canonicalOnly.accounts(owner,{...otherSiteContext,afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 await assert.rejects(canonicalOnly.accounts(foreign,{projectId:'p-b',scope:other.scope,afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 const secondAdmin=session('user_SecondOwner','org_A','org:admin'),secondAdminScope=(await workspace.list(secondAdmin)).scope;
 await assert.rejects(canonicalOnly.accounts(secondAdmin,{projectId:'p-a',scope:secondAdminScope,afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 checks.push('account-discovery-cursor-cannot-cross-query-worksite-actor-or-company');
 const anchorId=pageOne.existingAccounts.at(-1).membershipId,anchorSaved=(await pool.query(`SELECT "updatedAt",status FROM "TenantMembership" WHERE id=$1`,[anchorId])).rows[0];
 await pool.query(`UPDATE "TenantMembership" SET "updatedAt"="updatedAt"+interval '1 second' WHERE id=$1`,[anchorId]);
 await assert.rejects(canonicalOnly.accounts(owner,{...context,afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 await pool.query(`UPDATE "TenantMembership" SET "updatedAt"="updatedAt"-interval '1 second',status='DISABLED' WHERE id=$1`,[anchorId]);
 await assert.rejects(canonicalOnly.accounts(owner,{...context,afterAccount:pageOne.nextAccountCursor}),{code:'PARTICIPANT_ACCOUNT_CURSOR_UNAVAILABLE'});
 await pool.query(`UPDATE "TenantMembership" SET status=$2 WHERE id=$1`,[anchorId,anchorSaved.status]);
 checks.push('account-discovery-pagination-rejects-stale-or-disabled-canonical-anchor');
 await pool.query(`UPDATE "TenantMembership" SET status='DISABLED' WHERE id='zz-discovery-m-105'`);
 await assert.rejects(canonicalOnly.accounts(owner,{...context,accountId:'zz-discovery-m-105'}),{code:'PARTICIPANT_ACCOUNT_UNAVAILABLE'});
 assert.deepEqual((await canonicalOnly.accounts(owner,{...context,query:'discovery105@example.invalid'})).existingAccounts,[]);
 await pool.query(`UPDATE "TenantMembership" SET status='ACTIVE' WHERE id='zz-discovery-m-105'`);
 await assert.rejects(canonicalOnly.accounts(director,{...context,scope:dir.scope}),{code:'WORKSPACE_MEMBERSHIP_REQUIRED'});
 const discoveryDirector=session('user_Discovery1'),discoveryDirectorScope=(await workspace.list(discoveryDirector)).scope;
 await assert.rejects(canonicalOnly.accounts(discoveryDirector,{...context,scope:discoveryDirectorScope}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
 const currentWorkerScope=(await workspace.list(workerSession)).scope;
 await assert.rejects(canonicalOnly.accounts(workerSession,{...context,scope:currentWorkerScope}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='DIRECTOR' WHERE id='owner-m'`);
 await assert.rejects(canonicalOnly.accounts(owner,context),{code:'WORKSPACE_CONTEXT_CHANGED'});
 await assert.rejects(canonicalOnly.accounts(owner,{...context,scope:(await workspace.list(owner)).scope}),{code:'WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED'});
 await pool.query(`UPDATE "TenantMembership" SET "tenantRole"='ADMIN' WHERE id='owner-m'`);
 checks.push('account-discovery-rechecks-active-selection-and-current-canonical-admin-before-each-read');
 assert.deepEqual(await acceptanceSnapshot(),discoveryBefore);assert.equal(putCount,discoveryPuts);assert.equal(sends,discoverySends);
 checks.push('account-discovery-get-search-pagination-and-denials-leave-canonical-data-storage-and-provider-calls-unchanged');
 const discoveryStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity:{...identity,verifiedEmail:async user=>user==='user_Discovery105'?'discovery105@example.invalid':identity.verifiedEmail(user)},upload:uploader.uploadImageToBlob,get});
 const discoveryRoster=(await discoveryStore.read(owner,context)).records.find(row=>row.id==='discovery-roster');
 const assignmentLast=command('ASSIGN_EXISTING',{workerId:discoveryRoster.id,revision:discoveryRoster.revision,membershipId:exact.accountId,reason:'Administrador asignó la cuenta vigente encontrada a esta segunda obra.'});
 const lastAssigned=await discoveryStore.save(owner,assignmentLast);assert.equal(lastAssigned.participant.status,'ACTIVE');assert.equal(lastAssigned.participant.kyc.status,'NOT_SUBMITTED');assert.equal((await discoveryStore.save(owner,assignmentLast)).replayed,true);
 assert.deepEqual((await pool.query(`SELECT "projectId" FROM "ProjectMembership" WHERE "tenantMembershipId"='zz-discovery-m-105' AND status='ACTIVE' ORDER BY "projectId"`)).rows.map(row=>row.projectId),['p-a','p-a2']);assert.equal(sends,discoverySends);
 checks.push('last-discovered-account-assignment-reuses-canonical-cas-receipt-without-new-invitation-or-kyc-approval');
 const latestLast=(await discoveryStore.accounts(owner,{...context,accountId:exact.accountId})).existingAccounts[0];
 const roleLast=command('SET_OFFICE_ROLE',{membershipId:latestLast.membershipId,revision:latestLast.revision,role:'SITE_MANAGER',reason:'Administrador revisó el acceso de esta cuenta vigente para la empresa.'});
 const changedLast=await discoveryStore.save(owner,roleLast);assert.equal(changedLast.account.role,'SITE_MANAGER');assert.equal((await discoveryStore.save(owner,roleLast)).replayed,true);
 await assert.rejects(discoveryStore.save(owner,{...roleLast,operationId:randomUUID(),payload:{...roleLast.payload,role:'FINANCE'}}),{code:'PARTICIPANT_REVISION_CHANGED'});
 assert.equal((await discoveryStore.accounts(owner,{...context,accountId:exact.accountId})).existingAccounts[0].role,'SITE_MANAGER');
 checks.push('last-discovered-office-role-reuses-live-provider-canonical-revision-and-idempotent-decision');
 // Additive document-back group runs after every original participant group.
 // The database remains the disposable localhost fixture; Blob/OCR/biometric
 // adapters below contain synthetic bytes only and never contact a provider.
 await pool.query(`INSERT INTO "PlatformUser"(id,"clerkUserId","primaryEmail") VALUES('document-back-person','user_DocumentBack','document-back@example.invalid');
  INSERT INTO "TenantMembership"(id,"organizationId","userId","tenantRole","clerkRole",status) VALUES('document-back-member','company-a','document-back-person','SITE_MANAGER','org:member','ACTIVE');
  INSERT INTO "Project"(id,"organizationId",name,status,metadata) VALUES('p-document-back','company-a','Synthetic private document back','ACTIVE','{}');
  INSERT INTO "ProjectMembership"(id,"projectId","tenantMembershipId",status) VALUES('document-back-assignment','p-document-back','document-back-member','ACTIVE');
  INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES('worker-document-back','p-document-back','Synthetic document-back participant','+5491100009090','{"siteRegister":{"version":1},"participant":{"version":1,"status":"ACTIVE","clerkUserId":"user_DocumentBack","permissions":{"attendance":false,"report":false},"kyc":{"version":1,"status":"NOT_SUBMITTED"}}}',clock_timestamp());`);
 const backSession=session('user_DocumentBack'),backContext={projectId:'p-document-back',scope:(await workspace.list(backSession)).scope},backManagerContext={projectId:backContext.projectId,scope:(await workspace.list(owner)).scope};
 const backPictures=Object.fromEntries(['front','selfie','back'].map(kind=>[kind,Buffer.concat([Buffer.from(picture,'base64'),Buffer.from('synthetic-'+kind)])]));
 let backOcrCalls=0,backBiometricCalls=0,backReads=[],backReadHook=null;
 const controlledBackGet=async path=>{backReads.push(path);if(backReadHook){const hook=backReadHook;backReadHook=null;await hook();}return get(path);};
 const backStore=createParticipantStore({assessCaptureQuality:assessFixtureCaptureQuality,workspace,connect,identity,upload:uploader.uploadImageToBlob,get:controlledBackGet,analyzer:{analyzeDni:async input=>{backOcrCalls++;assert.deepEqual(Buffer.from(input.base64,'base64'),backPictures.front);assert.deepEqual(Object.keys(input).sort(),['base64','mimeType']);return {success:false,code:'AI_RESPONSE_UNCONFIRMED'};}},assessBiometrics:async input=>{backBiometricCalls++;assert.deepEqual(Object.keys(input).sort(),['consentVersion','front','selfie']);assert.deepEqual(input.front.buffer,backPictures.front);assert.deepEqual(input.selfie.buffer,backPictures.selfie);return {success:false,code:'BIOMETRIC_RESULT_UNCONFIRMED'};}});
 const backSelf=(await backStore.read(backSession,backContext)).records[0],backBody={...backContext,operationId:randomUUID(),workerId:backSelf.id,revision:backSelf.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:backPictures.front.toString('base64'),selfie:backPictures.selfie.toString('base64'),back:backPictures.back.toString('base64'),backConsent:true,backNoticeVersion:PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,backNoticeSha256:PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256,ocrConsent:true,ocrNoticeVersion:PARTICIPANT_OCR_NOTICE_VERSION,biometricConsent:true,biometricNoticeVersion:PARTICIPANT_BIOMETRIC_NOTICE_VERSION};
 const backPutStart=putCount,backSaved=await backStore.submitKyc(backSession,backBody),backRaw=(await pool.query(`SELECT metadata FROM "Worker" WHERE id='worker-document-back'`)).rows[0].metadata.participant.kyc,backReceipt=(await pool.query(`SELECT metadata FROM "AuditLog" WHERE id=$1`,[backSaved.receiptId])).rows[0].metadata;
 assert.equal(putCount-backPutStart,3);assert.equal(backRaw.status,'PENDING_REVIEW');assert.deepEqual(backRaw.images.map(image=>[image.id,image.kind]),[['document-front','DOCUMENT_FRONT'],['selfie','SELFIE'],['document-back','DOCUMENT_BACK']]);assert.equal(participantKycImageSet(backRaw,{receipt:backReceipt,projectId:backContext.projectId}),true);assert.equal(backRaw.contentHash,digest(backRaw.images.map(image=>[image.kind,image.sha256,image.bytes,image.contentType])));assert.equal(backRaw.documentBackConsent.recordedAt,backRaw.submittedAt);
 assert.doesNotMatch(JSON.stringify([backSaved,backReceipt]),/\.private\.blob|data:image|synthetic-back/);assert.equal(backSaved.participant.identityCertified,false);assert.equal(backSaved.participant.whatsAppAccessGranted,false);assert.deepEqual(backSaved.participant.permissions,{attendance:false,report:false});
 assert.equal((await backStore.submitKyc(backSession,backBody)).replayed,true);assert.equal(putCount-backPutStart,3);assert.equal((await backStore.status(backSession,{...backContext,operationId:backBody.operationId})).state,'RECORDED');
 await assert.rejects(backStore.submitKyc(backSession,{...backBody,back:Buffer.concat([backPictures.back,Buffer.from('changed')]).toString('base64')}),{code:'PARTICIPANT_OPERATION_CONFLICT'});assert.equal(putCount-backPutStart,3);
 checks.push('document-back-three-private-images-pin-independent-consent-hashes-and-exact-idempotent-receipt-without-identity-or-permission-grants');
 const backImageContext={...backContext,workerId:backSelf.id,imageId:'document-back'},backOwnDownload=await backStore.downloadKyc(backSession,backImageContext);assert.deepEqual(backOwnDownload.bytes,backPictures.back);
 const backManagerDownload=await backStore.downloadKyc(owner,{...backImageContext,scope:backManagerContext.scope});assert.deepEqual(backManagerDownload.bytes,backPictures.back);
 await assert.rejects(backStore.downloadKyc(foreign,{...backImageContext,scope:other.scope}),{code:'WORKSPACE_PROJECT_UNAVAILABLE'});
 const backPath=new URL(backRaw.images[2].url).pathname.slice(1),originalBack=objects.get(backPath);objects.set(backPath,{...originalBack,bytes:Buffer.alloc(originalBack.bytes.length,1)});await assert.rejects(backStore.downloadKyc(backSession,backImageContext),{code:'PARTICIPANT_KYC_INTEGRITY'});objects.set(backPath,originalBack);
 await pool.query(`UPDATE "AuditLog" SET metadata=metadata-'documentBackNoticeSha256' WHERE id=$1`,[backSaved.receiptId]);const beforeMissingReceipt=backReads.length;await assert.rejects(backStore.downloadKyc(backSession,backImageContext),{code:'PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED'});assert.equal(backReads.length,beforeMissingReceipt);await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[backSaved.receiptId,JSON.stringify(backReceipt)]);
 backReadHook=()=>pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,documentBackConsent,allowed}','false'::jsonb),"updatedAt"=clock_timestamp() WHERE id='worker-document-back'`);await assert.rejects(backStore.downloadKyc(backSession,backImageContext),{code:'PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED'});await pool.query(`UPDATE "Worker" SET metadata=jsonb_set(metadata,'{participant,kyc,documentBackConsent,allowed}','true'::jsonb),"updatedAt"=clock_timestamp() WHERE id='worker-document-back'`);
 checks.push('document-back-service-download-verifies-controlled-private-bytes-tenant-boundary-receipt-and-consent-after-storage-io');
 const beforeBackReview=(await backStore.read(owner,backManagerContext)).records[0],backReview={...backManagerContext,operationId:randomUUID(),action:'REVIEW_KYC',payload:{workerId:backSelf.id,revision:beforeBackReview.revision,submissionId:backRaw.submissionId,decision:'APPROVED',reason:'Another authorized account manually reviewed all three synthetic private images.'}};
 await assert.rejects(backStore.save(backSession,{...backReview,scope:backContext.scope}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});
 backReads=[];await backStore.save(owner,{...backManagerContext,operationId:randomUUID(),action:'PROCESS_KYC',payload:{workerId:backSelf.id,revision:beforeBackReview.revision,submissionId:backRaw.submissionId}});assert.equal(backOcrCalls,1);assert.equal(backBiometricCalls,1);assert.equal(backReads.length,2);assert.equal(backReads.includes(backPath),false);assert.deepEqual(backReads,backRaw.images.slice(0,2).map(image=>new URL(image.url).pathname.slice(1)));assert.equal((await backStore.read(owner,backManagerContext)).records[0].kyc.status,'PENDING_REVIEW');
 checks.push('document-back-remains-human-only-while-optional-ocr-and-biometric-service-consume-exact-front-and-selfie');
 backReview.payload.revision=(await backStore.read(owner,backManagerContext)).records[0].revision;const backReviewed=await backStore.save(owner,backReview);assert.equal(backReviewed.participant.kyc.status,'APPROVED');assert.equal(backReviewed.participant.identityCertified,false);assert.deepEqual(backReviewed.participant.permissions,{attendance:false,report:false});
 // Admission does not promote the participant into a reviewer after approval.
 await assert.rejects(backStore.save(backSession,{...backReview,scope:backContext.scope}),{code:'PARTICIPANT_MANAGE_REQUIRED'});
 await workspace.projectOperation(backSession,backContext,false,async(client,member)=>{const row=(await client.query(`SELECT id,"projectId",active,metadata FROM public."Worker" WHERE id=$1`,[backSelf.id])).rows[0];await assertApprovedParticipantKyc(client,row,{...member,clerkUserId:backSession.userId});});
 await pool.query(`UPDATE "AuditLog" SET metadata=metadata-'documentBackConsentRecorded' WHERE id=$1`,[backSaved.receiptId]);await assert.rejects(backStore.status(backSession,{...backContext,operationId:backBody.operationId}),{code:'PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED'});await assert.rejects(workspace.projectOperation(backSession,backContext,false,async(client,member)=>{const row=(await client.query(`SELECT id,"projectId",active,metadata FROM public."Worker" WHERE id=$1`,[backSelf.id])).rows[0];await assertApprovedParticipantKyc(client,row,{...member,clerkUserId:backSession.userId});}),{code:'PARTICIPANT_KYC_REVIEW_REQUIRED'});await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[backSaved.receiptId,JSON.stringify(backReceipt)]);
 checks.push('document-back-human-approval-by-another-account-requires-original-three-image-consent-receipt-for-approved-identity-authority');
 const backCurrent=(await backStore.read(owner,backManagerContext)).records[0];await backStore.save(owner,{...backManagerContext,operationId:randomUUID(),action:'REVOKE',payload:{workerId:backSelf.id,revision:backCurrent.revision,reason:'Synthetic participant access revoked after manual document-back review.'}});const backReadsBeforeRevoked=backReads.length;await assert.rejects(backStore.downloadKyc(backSession,backImageContext),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(backStore.submitKyc(backSession,backBody),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(backStore.status(backSession,{...backContext,operationId:backBody.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});assert.equal(backReads.length,backReadsBeforeRevoked);
 checks.push('document-back-revoked-own-participation-cannot-download-or-recover-private-submission-even-while-office-project-access-remains');
 // A committed historical receipt must survive a legitimate later submission.
 // Each direction uses the actual service, canonical AuditLog and a fresh worker.
 for(const [oldBack,newBack] of [[true,false],[false,true]]){
  const recoveryWorkerId='worker-back-recovery-'+(oldBack?'three-two':'two-three');
  await pool.query(`INSERT INTO "Worker"(id,"projectId",name,phone,metadata,"updatedAt") VALUES($1,$2,'Synthetic receipt recovery participant',$3,'{"siteRegister":{"version":1},"participant":{"version":1,"status":"ACTIVE","clerkUserId":"user_DocumentBack","permissions":{"attendance":false,"report":false},"kyc":{"version":1,"status":"NOT_SUBMITTED"}}}',clock_timestamp())`,[recoveryWorkerId,backContext.projectId,oldBack?'+5491100009091':'+5491100009092']);
  const recoveryBody=async includeBack=>{const own=(await backStore.read(backSession,backContext)).records.find(row=>row.id===recoveryWorkerId);return {...backContext,operationId:randomUUID(),workerId:own.id,revision:own.revision,noticeVersion:PARTICIPANT_NOTICE_VERSION,consent:true,front:backPictures.front.toString('base64'),selfie:backPictures.selfie.toString('base64'),...(includeBack?{back:backPictures.back.toString('base64'),backConsent:true,backNoticeVersion:PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,backNoticeSha256:PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256}:{})};};
  const originalBody=await recoveryBody(oldBack),originalSaved=await backStore.submitKyc(backSession,originalBody),pending=(await backStore.read(owner,backManagerContext)).records.find(row=>row.id===recoveryWorkerId);
  await backStore.save(owner,{...backManagerContext,operationId:randomUUID(),action:'REVIEW_KYC',payload:{workerId:recoveryWorkerId,revision:pending.revision,submissionId:pending.kyc.submissionId,decision:'REJECTED',reason:'Independent human rejected these synthetic images before another browser resubmits.'}});
  const laterBody=await recoveryBody(newBack),laterSaved=await backStore.submitKyc(backSession,laterBody),putsBeforeHistorical=putCount,currentBeforeHistorical=(await backStore.read(backSession,backContext)).records.find(row=>row.id===recoveryWorkerId);
  const oldStatus=await backStore.status(backSession,{...backContext,operationId:originalBody.operationId}),oldReplay=await backStore.submitKyc(backSession,originalBody);
  for(const result of [oldStatus,oldReplay]){assert.equal(result.saved,true);assert.equal(result.receiptId,originalSaved.receiptId);assert.equal(result.participant.kyc.submissionId,laterSaved.participant.kyc.submissionId);assert.equal(result.participant.kyc.images.length,newBack?3:2);assert.equal(result.participant.kyc.status,'PENDING_REVIEW');assert.equal(result.participant.identityCertified,false);assert.equal(result.participant.whatsAppAccessGranted,false);assert.deepEqual(result.participant.permissions,{attendance:false,report:false});}
  assert.equal(oldStatus.state,'RECORDED');assert.equal(oldReplay.replayed,true);assert.equal(putCount,putsBeforeHistorical);assert.equal((await backStore.read(backSession,backContext)).records.find(row=>row.id===recoveryWorkerId).revision,currentBeforeHistorical.revision);
  if(oldBack){assert.equal(oldStatus.kycSubmissionReceipt.submissionId,originalSaved.participant.kyc.submissionId);assert.equal(oldStatus.kycSubmissionReceipt.receiptId,originalSaved.receiptId);assert.equal(oldStatus.kycSubmissionReceipt.superseded,true);for(const field of ['identityCertified','permissionsGranted','whatsAppAccessGranted'])assert.equal(oldStatus.kycSubmissionReceipt[field],false);assert.doesNotMatch(JSON.stringify(oldStatus.kycSubmissionReceipt),/contentHash|requestDigest|\.private\.blob|data:image/);}
  else assert.equal(oldStatus.kycSubmissionReceipt,undefined);
  const strictReceiptId=oldBack?originalSaved.receiptId:laterSaved.receiptId,strictOperationId=oldBack?originalBody.operationId:laterBody.operationId,strictReceipt=(await pool.query(`SELECT metadata FROM "AuditLog" WHERE id=$1`,[strictReceiptId])).rows[0].metadata;
  await pool.query(`UPDATE "AuditLog" SET metadata=metadata-'documentBackConsentRecorded' WHERE id=$1`,[strictReceiptId]);await assert.rejects(backStore.status(backSession,{...backContext,operationId:strictOperationId}),{code:'PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED'});await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[strictReceiptId,JSON.stringify(strictReceipt)]);
  await pool.query(`UPDATE "AuditLog" SET metadata=jsonb_set(metadata,'{documentBackNoticeSha256}',to_jsonb(repeat('0',64))) WHERE id=$1`,[strictReceiptId]);await assert.rejects(backStore.status(backSession,{...backContext,operationId:strictOperationId}),{code:'PARTICIPANT_KYC_EVIDENCE_UNCONFIRMED'});await pool.query(`UPDATE "AuditLog" SET metadata=$2::jsonb WHERE id=$1`,[strictReceiptId,JSON.stringify(strictReceipt)]);
  const recoveryCurrent=(await backStore.read(owner,backManagerContext)).records.find(row=>row.id===recoveryWorkerId);await backStore.save(owner,{...backManagerContext,operationId:randomUUID(),action:'REVOKE',payload:{workerId:recoveryWorkerId,revision:recoveryCurrent.revision,reason:'Synthetic current participation revoked after historical receipt recovery.'}});
  await assert.rejects(backStore.status(backSession,{...backContext,operationId:originalBody.operationId}),{code:'PARTICIPANT_ACCESS_REQUIRED'});await assert.rejects(backStore.submitKyc(backSession,originalBody),{code:'PARTICIPANT_ACCESS_REQUIRED'});assert.equal(putCount,putsBeforeHistorical);
  checks.push('document-back-historical-'+(oldBack?'three-to-two':'two-to-three')+'-receipt-keeps-original-ack-current-authority-strict-consent-no-grants-and-revocation');
 }
 mkdirSync('.vercel/participants-evidence',{recursive:true});writeFileSync('.vercel/participants-evidence/postgres.json',JSON.stringify({validated:true,engine,synthetic:true,realEmailDelivered:false,realIdentityAccepted:false,checks},null,2));console.log(JSON.stringify({validated:true,engine,checks}));
}finally{try{await closeDisposablePool(pool);if(created)await admin.query(`DROP DATABASE "${database}"`);}finally{await admin.end();}}
