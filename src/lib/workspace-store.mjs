import { randomUUID } from 'node:crypto';
import { WorkspaceError, WORKSPACE_ROLES, workspaceId, operationId, requireWorkspaceIdentity, scopeStamp, checkScope, calendarDate, digest, portfolioAccess, managesSchedule, validateScheduleChange, scheduleReceiptId, scheduleRequestDigest } from './workspace-policy.mjs';
import {participantAccountBound,participantProjectAdmitted} from './participant-admission.mjs';
import {publicTaskMeasurement} from './task-progress-measurement.js';

const identityPurpose=Symbol('participant-own-identity');
// Server-only composition: the purpose cannot be serialized or supplied by HTTP.
export function participantIdentityOperation(workspace,session,context,writable,callback,beforeProject){
  return workspace.projectOperation(session,context,writable,callback,beforeProject,identityPurpose);
}

const taskColumns = `t.id, t.title, t.status::text AS status, t.progress, t.metadata,
  to_char(t."startsAt", 'YYYY-MM-DD') AS "startsOn", to_char(t."endsAt", 'YYYY-MM-DD') AS "endsOn",
  to_char(t."updatedAt", 'YYYY-MM-DD"T"HH24:MI:SS.US') AS revision`;
const publicTask = row => {const measurement=publicTaskMeasurement(row);return { id: row.id, title: row.title, status: row.status, progress: row.progress, startsOn: row.startsOn, endsOn: row.endsOn, revision: row.revision,...(measurement?{measurement}:{}) };};
const publicReceipt = row => ({ id: row.id, taskId: row.entityId, recordedAt: row.recordedAt, before: row.metadata.before, after: row.metadata.after });

async function portfolioPendingCounts(client,ids){
  try{
    const result=await client.query(`SELECT p.id,(
        (SELECT count(*) FROM public."Incident" i WHERE i."projectId"=p.id AND (
          i.metadata->'fieldOperations'->>'version'='1' AND i.metadata->'fieldOperations'->>'kind'='EVIDENCE' AND (i.metadata->'fieldOperations'->'review' IS NULL OR i.metadata->'fieldOperations'->'review'='null'::jsonb)))
        +(SELECT count(*) FROM public."Incident" i WHERE i."projectId"=p.id AND i.metadata->'procurement'->>'state'='DRAFT')
        +(SELECT count(*) FROM public."Incident" i WHERE i."projectId"=p.id AND i.metadata->'siteRegister'->>'version'='1' AND i.metadata->'siteRegister'->>'type' IN ('MATERIAL_REQUEST','ISSUE') AND i.metadata->'siteRegister'->>'state' IN ('OPEN','ACKNOWLEDGED'))
        +(SELECT count(*) FROM public."AttendanceEntry" a WHERE a."projectId"=p.id AND a.metadata->'fieldOperations'->>'verificationStatus'='REVIEW_REQUIRED' AND (a.metadata->'fieldOperations'->'review' IS NULL OR a.metadata->'fieldOperations'->'review'='null'::jsonb))
        +(SELECT count(*) FROM public."OperationalProposal" o WHERE o."projectId"=p.id AND o.type='TASK_PROGRESS' AND o."sourceProvider"='account-field' AND o.status='PENDING' AND o."expiresAt">transaction_timestamp() AND o.action->>'fieldOperationsVersion'='1')
        +(SELECT count(*) FROM public."Worker" w WHERE w."projectId"=p.id AND w.active=true AND w.metadata->'participant'->>'status'='ACTIVE' AND w.metadata->'participant'->'kyc'->>'status'='PENDING_REVIEW' AND EXISTS(SELECT 1 FROM public."PlatformUser" u
            JOIN public."TenantMembership" m ON m."userId"=u.id AND m.status='ACTIVE' AND m."organizationId"=p."organizationId" JOIN public."ProjectMembership" pm ON pm."tenantMembershipId"=m.id AND pm.status='ACTIVE' AND pm."projectId"=p.id
            WHERE u."clerkUserId"=w.metadata->'participant'->>'clerkUserId'))
        +(SELECT count(*) FROM public."Worker" w WHERE w."projectId"=p.id AND w.metadata->'participant'->'invitation'->>'state' IN ('ATTEMPTED','UNCERTAIN'))
      )::int AS pending FROM public."Project" p WHERE p.id=ANY($1::text[])`,[ids]);
    return new Map(result.rows.filter(row=>Number.isSafeInteger(row.pending)&&row.pending>=0).map(row=>[row.id,row.pending]));
  }catch{return null;}
}
export function createWorkspaceStore({ connect }) {
  if (typeof connect !== 'function') throw new TypeError('An explicit database connection is required');
  async function transaction(session, writable, callback, companyWritable=false) {
    requireWorkspaceIdentity(session);
    let client, broken = false;
    try {
      client = await connect();
      await client.query(writable ? 'BEGIN ISOLATION LEVEL READ COMMITTED' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL statement_timeout = '6000ms'");
      await client.query("SET LOCAL lock_timeout = '2500ms'");
      const result = await client.query(`SELECT u.id AS "actorId", m.id AS "membershipId", m."tenantRole"::text AS role,
        o.id AS "organizationId", o.name AS "organizationName", u."clerkUserId", m."clerkRole",
        EXISTS(SELECT 1 FROM public."AuditLog" a WHERE a."organizationId"=o.id AND a."actorId"=u.id
          AND a.action='office.review.accepted' AND a.metadata->>'membershipId'=m.id) AS "officeReviewOnly"
        FROM public."PlatformUser" u JOIN public."TenantMembership" m ON m."userId"=u.id
        JOIN public."Organization" o ON o.id=m."organizationId"
        WHERE u."clerkUserId"=$1 AND o."clerkOrganizationId"=$2 AND m."clerkRole"=$3
          AND m.status='ACTIVE' AND COALESCE(o.metadata->'internal','false'::jsonb) <> 'true'::jsonb
        ${writable ? companyWritable?'FOR SHARE OF u,m':'FOR SHARE OF u,m,o' : ''}`, [session.userId, session.organizationId, session.organizationRole]);
      if (result.rows.length !== 1 || !Object.hasOwn(WORKSPACE_ROLES, result.rows[0].role)) throw new WorkspaceError('WORKSPACE_MEMBERSHIP_REQUIRED', 403);
      const membership = {...result.rows[0],clerkUserId:session.userId,clerkRole:session.organizationRole}, scope = scopeStamp(session, membership);
      const value = await callback(client, membership, scope);
      await client.query(writable ? 'COMMIT' : 'ROLLBACK');
      return value;
    } catch (error) {
      if (client) { try { await client.query('ROLLBACK'); } catch { broken = true; } }
      if (error instanceof WorkspaceError) throw error;
      throw new WorkspaceError('WORKSPACE_OPERATION_UNCONFIRMED', 503);
    } finally { client?.release(broken); }
  }
  async function project(client, membership, id, lock = false, identityOnly = false) {
    if (!workspaceId(id)) throw new WorkspaceError('WORKSPACE_PROJECT_INVALID');
    if(membership.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
    const result = await client.query(`SELECT id,name,status::text AS status FROM public."Project"
      WHERE id=$1 AND "organizationId"=$2 AND status='ACTIVE' ${lock ? 'FOR SHARE' : ''}`, [id, membership.organizationId]);
    if (result.rows.length !== 1) throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE', 404);
    membership.participantBound=await participantAccountBound(client,membership)||membership.participantBound===true;
    if (!portfolioAccess(membership.role)||membership.participantBound) {
      const access = await client.query(`SELECT id FROM public."ProjectMembership" WHERE "projectId"=$1
        AND "tenantMembershipId"=$2 AND status='ACTIVE' ${lock ? 'FOR SHARE' : ''}`, [id, membership.membershipId]);
      if (access.rows.length !== 1) throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE', 404);
    }
    const admitted=await participantProjectAdmitted(client,membership,id,{lock});
    if(!admitted&&!identityOnly)throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
    membership.identityOnly=!admitted;
    return result.rows[0];
  }
  async function task(client, projectId, taskId, lock = false) {
    const result = await client.query(`SELECT ${taskColumns} FROM public."Task" t WHERE t.id=$1 AND t."projectId"=$2 ${lock ? 'FOR UPDATE OF t' : ''}`, [taskId, projectId]);
    if (result.rows.length !== 1) throw new WorkspaceError('WORKSPACE_TASK_UNAVAILABLE', 404);
    return publicTask(result.rows[0]);
  }
  async function receipt(client, membership, id) {
    const result = await client.query(`SELECT id,"entityId",metadata,to_char("createdAt",'YYYY-MM-DD"T"HH24:MI:SS.US') AS "recordedAt"
      FROM public."AuditLog" WHERE id=$1 AND "actorId"=$2 AND "organizationId"=$3 AND action='task.schedule.reviewed'`, [id, membership.actorId, membership.organizationId]);
    return result.rows[0] || null;
  }
  return {
    // Separate read-only composition. Office acceptance never enables ordinary
    // project modules, participant evidence, integrationProject or inbox writes.
    async officeReviewRead(session,{projectId,scope:expected},callback){
      if(typeof callback!=='function')throw new TypeError('Explicit office read required');
      if(!workspaceId(projectId)||!/^[a-f0-9]{64}$/.test(expected||''))throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session,false,async(client,member,scope)=>{
        checkScope(scope,expected);
        if(member.officeReviewOnly!==true||member.role!=='AUDITOR'||session.organizationRole!=='org:member'||await participantAccountBound(client,member))throw new WorkspaceError('OFFICE_REVIEW_ACCESS_REQUIRED',403);
        const rows=(await client.query(`SELECT p.id,p.name FROM public."Project" p JOIN public."ProjectMembership" pm ON pm."projectId"=p.id WHERE p.id=$1 AND p."organizationId"=$2 AND p.status='ACTIVE' AND pm."tenantMembershipId"=$3 AND pm.status='ACTIVE'`,[projectId,member.organizationId,member.membershipId])).rows;
        if(rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
        return callback(client,member,scope,rows[0]);
      });
    },
    // Commercial account reads are independent of project admission. Expired
    // trials must still be inspectable by the current company administrator.
    async companyRead(session, {scope: expected}, callback) {
      if(typeof callback!=='function')throw new TypeError('Explicit company read required');
      if(!/^[a-f0-9]{64}$/.test(expected||''))throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session,false,async(client,member,scope)=>{
        checkScope(scope,expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if(member.role!=='ADMIN'||session.organizationRole!=='org:admin')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);
        return callback(client,member,scope);
      });
    },
    // A company subscription never needs a fictional project or participant
    // admission. Lock membership first, then its Organization exclusively;
    // concurrent billing actions must not both upgrade a shared company lock.
    async companyOperation(session,{scope:expected},writable,callback){
      if(typeof writable!=='boolean'||typeof callback!=='function')throw new TypeError('Explicit company transaction required');
      if(!/^[a-f0-9]{64}$/.test(expected||''))throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session,writable,async(client,member,scope)=>{
        checkScope(scope,expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if(member.role!=='ADMIN'||session.organizationRole!=='org:admin')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);
        if(writable){
          const rows=(await client.query(`SELECT id FROM public."Organization" WHERE id=$1 AND "clerkOrganizationId"=$2 AND COALESCE(metadata->'internal','false'::jsonb)<>'true'::jsonb FOR UPDATE`,[member.organizationId,session.organizationId])).rows;
          if(rows.length!==1||rows[0].id!==member.organizationId)throw new WorkspaceError('WORKSPACE_MEMBERSHIP_REQUIRED',403);
        }
        return callback(client,member,scope);
      },writable);
    },
    // Company role changes lock the target membership without first locking a
    // project. Field transactions acquire their own membership before project.
    async organizationOperation(session, {projectId, scope: expected}, writable, callback, allowArchivedProject=false) {
      if(typeof callback!=='function'||typeof writable!=='boolean'||typeof allowArchivedProject!=='boolean'||allowArchivedProject&&writable)throw new TypeError('Explicit organization transaction required');
      if(!/^[a-f0-9]{64}$/.test(expected||''))throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session,writable,async(client,member,scope)=>{
        checkScope(scope,expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if(member.role!=='ADMIN')throw new WorkspaceError('WORKSPACE_ORGANIZATION_PERMISSION_REQUIRED',403);
        // Internal receipt lookup only. A current canonical administrator may
        // recover an operation from an archived origin in their organization.
        // Snapshots and commands still require an active selected project.
        if(allowArchivedProject){
          if(!workspaceId(projectId))throw new WorkspaceError('WORKSPACE_PROJECT_INVALID');
          const found=await client.query(`SELECT id FROM public."Project" WHERE id=$1 AND "organizationId"=$2`,[projectId,member.organizationId]);
          if(found.rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
        }else await project(client,member,projectId);
        return callback(client,member,scope);
      });
    },
    // Operational modules share canonical membership and project revocation.
    // The module must enforce its own action-level permission inside the callback.
    async projectOperation(session, {projectId, scope: expected}, writable, callback, beforeProject, purpose) {
      if (typeof callback !== 'function' || typeof writable !== 'boolean' || beforeProject !== undefined && typeof beforeProject !== 'function' || purpose!==undefined&&purpose!==identityPurpose) throw new TypeError('Explicit project transaction required');
      if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session,writable,async(client,member,scope)=>{
        checkScope(scope,expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if(beforeProject){
          member.participantBound=await participantAccountBound(client,member);
          if(!await participantProjectAdmitted(client,member,projectId)&&purpose!==identityPurpose)throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
          await beforeProject(client,Object.freeze({...member}),scope);
        }
        await project(client,member,projectId,false,purpose===identityPurpose);
        const selected=await client.query(`SELECT p.id,p.name,p.metadata,o.metadata AS "organizationMetadata"
          FROM public."Project" p JOIN public."Organization" o ON o.id=p."organizationId"
          WHERE p.id=$1 AND p."organizationId"=$2 AND p.status='ACTIVE' ${writable?'FOR UPDATE OF p':''}`,[projectId,member.organizationId]);
        if(selected.rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
        if(writable)member.participantBound=await participantAccountBound(client,member)||member.participantBound===true;
        // Lock order matches access revocation: project first, assignment second.
        if(writable&&(!portfolioAccess(member.role)||member.participantBound)) {
          const assigned=await client.query(`SELECT id FROM public."ProjectMembership" WHERE "projectId"=$1 AND "tenantMembershipId"=$2 AND status='ACTIVE' FOR SHARE`,[projectId,member.membershipId]);
          if(assigned.rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
        }
        if(writable){
          const admitted=await participantProjectAdmitted(client,member,projectId,{lock:true});
          if(!admitted&&purpose!==identityPurpose)throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
          member.identityOnly=!admitted;
        }
        return callback(client,member,scope,selected.rows[0]);
      });
    },
    // Internal composition point: the caller supplies no identity or role claims.
    // Only the independently verified session and canonical membership decide access.
    async integrationProject(session, {projectId, scope: expected}, writable, callback, beforeProject) {
      if (typeof callback !== 'function' || typeof writable !== 'boolean' || beforeProject !== undefined && typeof beforeProject !== 'function') throw new TypeError('Explicit integration transaction required');
      if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);
      return transaction(session, writable, async (client, member, scope) => {
        checkScope(scope, expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if (!['ADMIN','DIRECTOR'].includes(member.role)) throw new WorkspaceError('WORKSPACE_INTEGRATION_PERMISSION_REQUIRED',403);
        // Internal compositions may lock the recipient membership before the
        // project. Their return value never replaces canonical actor or scope.
        if(beforeProject){
          member.participantBound=await participantAccountBound(client,member);
          if(!await participantProjectAdmitted(client,member,projectId))throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
          await beforeProject(client,Object.freeze({...member}),scope);
        }
        await project(client, member, projectId);
        // Recheck and lock directly: avoid two concurrent SHARE->UPDATE upgrades.
        const selected=await client.query(`SELECT p.id,p.name,p.metadata,o.metadata AS "organizationMetadata"
          FROM public."Project" p JOIN public."Organization" o ON o.id=p."organizationId"
          WHERE p.id=$1 AND p."organizationId"=$2 AND p.status='ACTIVE' ${writable?'FOR UPDATE OF p':''}`,[projectId,member.organizationId]);
        if(selected.rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
        if(writable){
          member.participantBound=await participantAccountBound(client,member)||member.participantBound===true;
          if(member.participantBound){
            const assigned=await client.query(`SELECT id FROM public."ProjectMembership" WHERE "projectId"=$1 AND "tenantMembershipId"=$2 AND status='ACTIVE' FOR SHARE`,[projectId,member.membershipId]);
            if(assigned.rows.length!==1)throw new WorkspaceError('WORKSPACE_PROJECT_UNAVAILABLE',404);
          }
          if(!await participantProjectAdmitted(client,member,projectId,{lock:true}))throw new WorkspaceError('PARTICIPANT_KYC_REVIEW_REQUIRED',403);
        }
        return callback(client,member,scope,selected.rows[0]);
      });
    },
    async createTask(session, input) {
      const fields=['operationId','projectId','scope','title','startsOn','endsOn'];
      if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join('|')!==fields.sort().join('|')||!operationId(input.operationId)||!workspaceId(input.projectId)||!/^[a-f0-9]{64}$/.test(input.scope||''))throw new WorkspaceError('TASK_CREATION_INVALID');
      const title=typeof input.title==='string'?input.title.trim():'';
      if(title.length<2||title.length>160||/[\u0000-\u001f\u007f<>]/.test(title))throw new WorkspaceError('TASK_CREATION_INVALID');
      const noDates=input.startsOn===''&&input.endsOn==='';
      if(!noDates&&(!calendarDate(input.startsOn)||!calendarDate(input.endsOn)||input.endsOn<input.startsOn))throw new WorkspaceError('SCHEDULE_DATES_INVALID');
      return transaction(session,true,async(client,member,scope)=>{
        checkScope(scope,input.scope);if(!managesSchedule(member.role))throw new WorkspaceError('SCHEDULE_PERMISSION_REQUIRED',403);
        await project(client,member,input.projectId,true);
        const receiptId='workspace_new_task_'+digest([member.actorId,input.projectId,input.operationId.toLowerCase()]);
        const requestDigest=digest([input.projectId,input.scope,title,input.startsOn,input.endsOn]);
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[receiptId]);
        const prior=(await client.query(`SELECT id,"entityId",metadata FROM public."AuditLog" WHERE id=$1 AND "actorId"=$2 AND "organizationId"=$3 AND action='task.created.from_workspace'`,[receiptId,member.actorId,member.organizationId])).rows[0];
        if(prior){if(prior.metadata.requestDigest!==requestDigest)throw new WorkspaceError('TASK_CREATION_OPERATION_CONFLICT',409);return {scope,created:true,replayed:true,receiptId,task:await task(client,input.projectId,prior.entityId)};}
        const taskId='task_'+randomUUID().replaceAll('-','');
        await client.query(`INSERT INTO public."Task"(id,"projectId",title,status,progress,"startsAt","endsAt",metadata,"updatedAt") VALUES($1,$2,$3,'BACKLOG',0,$4::date,$5::date,$6::jsonb,clock_timestamp())`,[taskId,input.projectId,title,noDates?null:input.startsOn,noDates?null:input.endsOn,JSON.stringify({source:'authorized-workspace',receiptId})]);
        await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'task.created.from_workspace','Task',$4,$5::jsonb)`,[receiptId,member.organizationId,member.actorId,taskId,JSON.stringify({version:1,projectId:input.projectId,requestDigest})]);
        return {scope,created:true,replayed:false,receiptId,task:await task(client,input.projectId,taskId)};
      });
    },
    async taskCreationStatus(session,{projectId,scope:expected,operationId:key}) {
      if(!operationId(key))throw new WorkspaceError('TASK_CREATION_INVALID');
      return transaction(session,false,async(client,member,scope)=>{
        checkScope(scope,expected);await project(client,member,projectId);
        const receiptId='workspace_new_task_'+digest([member.actorId,projectId,key.toLowerCase()]);
        const prior=(await client.query(`SELECT "entityId",metadata FROM public."AuditLog" WHERE id=$1 AND "actorId"=$2 AND "organizationId"=$3 AND action='task.created.from_workspace'`,[receiptId,member.actorId,member.organizationId])).rows[0];
        return prior&&prior.metadata.projectId===projectId?{scope,state:'RECORDED',created:true,receiptId,task:await task(client,projectId,prior.entityId)}:{scope,state:'NOT_OBSERVED',definitive:false};
      });
    },
    async list(session) {
      return transaction(session, false, async (client, member, scope) => {
        member.participantBound=await participantAccountBound(client,member);
        const result = await client.query(`SELECT p.id,p.name,p.status::text AS status FROM public."Project" p
          WHERE p."organizationId"=$1 AND p.status='ACTIVE' AND ($2::boolean OR EXISTS
          (SELECT 1 FROM public."ProjectMembership" pm WHERE pm."projectId"=p.id AND pm."tenantMembershipId"=$3 AND pm.status='ACTIVE'))
          ORDER BY p.id LIMIT 101`, [member.organizationId, member.officeReviewOnly!==true&&portfolioAccess(member.role)&&!member.participantBound, member.membershipId]);
        return { scope, organizationName: member.organizationName, role: member.role, roleLabel: WORKSPACE_ROLES[member.role], ...(member.officeReviewOnly===true?{officeReviewOnly:true}:{}), canConfigureProgressMeasurement:member.officeReviewOnly!==true&&['ADMIN','DIRECTOR'].includes(member.role),canPlanSchedule: member.officeReviewOnly!==true&&managesSchedule(member.role), canManageIntegrations: member.officeReviewOnly!==true&&['ADMIN','DIRECTOR'].includes(member.role), projects: result.rows.slice(0,100), projectsTruncated: result.rows.length>100 };
      });
    },
    // A portfolio is a read of the current canonical organization, not an
    // invitation to another company's workspace or an external supervisor grant.
    async overview(session, { scope: expected, afterProject = null }) {
      if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED', 409);
      if (afterProject !== null && !workspaceId(afterProject)) throw new WorkspaceError('WORKSPACE_CURSOR_INVALID');
      return transaction(session, false, async (client, member, scope) => {
        checkScope(scope, expected);
        if(member.officeReviewOnly===true)throw new WorkspaceError('OFFICE_REVIEW_ONLY',403);
        if (afterProject !== null) await project(client, member, afterProject);
        member.participantBound=await participantAccountBound(client,member);
        const admitted=[];let anchor=afterProject,complete=false;
        // Scan identity-only candidates first. No Task is queried for a pending
        // work. The public cursor remains the last admitted item, not a hidden one.
        for(let batch=0;batch<100 && admitted.length<51;batch++){
          const candidates=(await client.query(`SELECT p.id,p.name,p.status::text AS status FROM public."Project" p
            WHERE p."organizationId"=$1 AND p.status='ACTIVE' AND ($2::boolean OR EXISTS
              (SELECT 1 FROM public."ProjectMembership" pm WHERE pm."projectId"=p.id
                AND pm."tenantMembershipId"=$3 AND pm.status='ACTIVE'))
              AND ($4::text IS NULL OR p.id>$4) ORDER BY p.id LIMIT 51`,[member.organizationId,portfolioAccess(member.role)&&!member.participantBound,member.membershipId,anchor])).rows;
          for(const candidate of candidates){
            if(await participantProjectAdmitted(client,member,candidate.id))admitted.push(candidate);
            if(admitted.length===51)break;
          }
          if(candidates.length<51){complete=true;break;}
          anchor=candidates.at(-1).id;
        }
        if(!complete&&admitted.length<51)throw new WorkspaceError('WORKSPACE_OPERATION_UNCONFIRMED',503);
        const result=admitted.length?await client.query(`SELECT p.id,p.name,p.status::text AS status,counts.*
          FROM public."Project" p CROSS JOIN LATERAL (
            SELECT count(*)::int AS "totalTasks",
              count(*) FILTER (WHERE t.status='DONE' AND t.progress=100)::int AS "completedTasks",
              count(*) FILTER (WHERE t.status='IN_PROGRESS')::int AS "inProgressTasks",
              count(*) FILTER (WHERE t.status='BLOCKED')::int AS "blockedTasks",
              count(*) FILTER (WHERE t."startsAt" IS NULL OR t."endsAt" IS NULL)::int AS "unscheduledTasks",
              to_char(min(t."endsAt") FILTER (WHERE t.status<>'DONE' OR t.progress<100),'YYYY-MM-DD') AS "nextEndsOn"
            FROM public."Task" t WHERE t."projectId"=p.id
          ) counts WHERE p."organizationId"=$1 AND p.id=ANY($2::text[]) AND p.status='ACTIVE'
          ORDER BY p.id`,[member.organizationId,admitted.map(row=>row.id)]):{rows:[]};
        const rows = result.rows.slice(0, 50);
        // Same queues as the project status panel, for the roles that decide them.
        // A failed count is reported as absent, never as zero.
        const pending=rows.length&&portfolioAccess(member.role)?await portfolioPendingCounts(client,rows.map(row=>row.id)):null;
        // Only aggregate facts are projected. No participant, private document,
        // bank account, provider credential or unapproved evidence is read.
        const projects = rows.map(row => ({
          id: row.id, name: row.name, status: row.status,
          totalTasks: row.totalTasks, completedTasks: row.completedTasks,
          inProgressTasks: row.inProgressTasks, blockedTasks: row.blockedTasks,
          unscheduledTasks: row.unscheduledTasks, nextEndsOn: row.nextEndsOn,
          ...(Number.isSafeInteger(pending?.get(row.id))?{pendingDecisions:pending.get(row.id)}:{})
        }));
        return { scope, organizationName: member.organizationName, role: member.role,
          projects, nextCursor: result.rows.length > 50 ? projects.at(-1).id : null };
      });
    },
    async read(session, { projectId, scope: expected, afterTask = null }) {
      if (afterTask !== null && !workspaceId(afterTask)) throw new WorkspaceError('WORKSPACE_CURSOR_INVALID');
      return transaction(session, false, async (client, member, scope) => {
        checkScope(scope, expected);
        const selected = await project(client, member, projectId);
        const counts = await client.query('SELECT count(*)::int AS total FROM public."Task" WHERE "projectId"=$1', [projectId]);
        const result = await client.query(`SELECT ${taskColumns} FROM public."Task" t
          WHERE t."projectId"=$1 AND ($2::text IS NULL OR t.id>$2) ORDER BY t.id LIMIT 101`, [projectId, afterTask]);
        const rows = result.rows.slice(0,100).map(publicTask);
        return { scope, project: selected, roleLabel: WORKSPACE_ROLES[member.role], canPlanSchedule: managesSchedule(member.role), tasks: rows, totalTasks: counts.rows[0].total, nextCursor: result.rows.length>100 ? rows.at(-1).id : null };
      });
    },
    // Directed read retains ordinary project admission and canonical membership.
    // It does not alter the loaded page or authorize a schedule write.
    async readTask(session, { projectId, scope: expected, taskId }) {
      if (!workspaceId(taskId)) throw new WorkspaceError('WORKSPACE_QUERY_INVALID');
      return transaction(session, false, async (client, member, scope) => {
        checkScope(scope, expected);
        const selected = await project(client, member, projectId);
        return { scope, project: selected, canPlanSchedule: managesSchedule(member.role), task: await task(client, projectId, taskId) };
      });
    },
    async schedule(session, body) {
      const input = validateScheduleChange(body);
      return transaction(session, true, async (client, member, scope) => {
        checkScope(scope, input.scope);
        if (!managesSchedule(member.role)) throw new WorkspaceError('SCHEDULE_PERMISSION_REQUIRED', 403);
        await project(client, member, input.projectId, true);
        const id = scheduleReceiptId(member.actorId, input.projectId, input.operationId), requestDigest = scheduleRequestDigest(input);
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [id]);
        const previous = await receipt(client, member, id);
        if (previous) {
          if (previous.metadata.requestDigest !== requestDigest || previous.entityId !== input.taskId || previous.metadata.projectId !== input.projectId) throw new WorkspaceError('SCHEDULE_OPERATION_CONFLICT', 409);
          return { scope, saved: true, replayed: true, receipt: publicReceipt(previous), task: await task(client, input.projectId, input.taskId) };
        }
        const before = await task(client, input.projectId, input.taskId, true);
        if (before.revision !== input.expectedRevision) throw new WorkspaceError('SCHEDULE_REVISION_CHANGED', 409);
        if (before.startsOn === input.startsOn && before.endsOn === input.endsOn) throw new WorkspaceError('SCHEDULE_UNCHANGED', 409);
        const updated = await client.query(`UPDATE public."Task" SET "startsAt"=$3::date, "endsAt"=$4::date, "updatedAt"=clock_timestamp()
          WHERE id=$1 AND "projectId"=$2`, [input.taskId, input.projectId, input.startsOn, input.endsOn]);
        if (updated.rowCount !== 1) throw new WorkspaceError('SCHEDULE_WRITE_UNCONFIRMED', 503);
        const after = await task(client, input.projectId, input.taskId);
        if (after.progress !== before.progress || after.status !== before.status) throw new WorkspaceError('SCHEDULE_SIDE_EFFECT_REJECTED', 503);
        await client.query(`INSERT INTO public."AuditLog" (id,"organizationId","actorId",action,"entityType","entityId",metadata)
          VALUES ($1,$2,$3,'task.schedule.reviewed','Task',$4,$5::jsonb)`, [id, member.organizationId, member.actorId, input.taskId,
          JSON.stringify({ version:1, projectId:input.projectId, requestDigest, reason:input.reason, before:{startsOn:before.startsOn,endsOn:before.endsOn,revision:before.revision}, after:{startsOn:after.startsOn,endsOn:after.endsOn,revision:after.revision}, source:'authorized-account-workspace' })]);
        const recorded = await receipt(client, member, id);
        if (!recorded) throw new WorkspaceError('SCHEDULE_RECEIPT_UNCONFIRMED', 503);
        return { scope, saved:true, replayed:false, receipt:publicReceipt(recorded), task:after };
      });
    },
    async status(session, { projectId, scope: expected, operationId: key }) {
      if (!operationId(key)) throw new WorkspaceError('SCHEDULE_INPUT_INVALID');
      return transaction(session, false, async (client, member, scope) => {
        checkScope(scope, expected);
        await project(client, member, projectId);
        const found = await receipt(client, member, scheduleReceiptId(member.actorId, projectId, key));
        if (!found || found.metadata.projectId !== projectId) return { scope, state:'NOT_OBSERVED', definitive:false };
        return { scope, state:'RECORDED', saved:true, receipt:publicReceipt(found), task:await task(client, projectId, found.entityId) };
      });
    },
  };
}
