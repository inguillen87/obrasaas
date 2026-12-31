import {WorkspaceError,workspaceId,digest} from '../../../lib/workspace-policy.mjs';
import {customerChannelActive,customerJobTransaction,reserveCustomerOutbound,completeCustomerOutbound} from '../../../lib/meta-customer-outbound.mjs';
import {decryptCustomerSecret} from '../../../lib/meta-customer-credentials.mjs';
import {customerTemplateMessage} from '../../../lib/meta-customer-provider.mjs';
import {ownCompanyChannel,approvedOwnCompanyTemplate} from '../../../lib/meta-customer-template-send.mjs';
import {ownCompanyConnectionPolicy,lockOwnCompanyIssuer} from '../../../lib/meta-own-company-policy.mjs';
import {companyConnectionForProject} from '../../../lib/company-channel-connection.mjs';
import {argentineToday,shiftDate} from './daily-report.mjs';

// Aviso diario de fichajes pendientes. Lo activa un administrador por obra y
// sale por el número de la empresa, una vez por día y por persona, sólo a
// quienes dirigen la obra, tienen su número vinculado y autorizaron avisos.
// No nombra a nadie: avisa que hay ingresos sin registrar y lleva a la cuenta.
export const ATTENDANCE_NOTICE_TEMPLATE='attendance_missing_notice';
export const ATTENDANCE_NOTICE_ACTION='project.attendance_notice.updated';
const WINDOW_MINUTES=60,PROJECT_LIMIT=25,RECIPIENT_LIMIT=5,SETTING_SCAN_LIMIT=501;
// Cada obra elige su hora entre estas; sin elección vale la de siempre.
export const ATTENDANCE_NOTICE_TIMES=Object.freeze(['07:00','07:30','08:00','08:30','09:00','09:30','10:00','10:30']);
export const ATTENDANCE_NOTICE_DEFAULT_TIME='09:30';
const startMinutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
const SUPERVISOR_ROLES=['ADMIN','DIRECTOR'];
export const attendanceNoticeOutboundId=(organizationId,projectId,workerId,date)=>'customer_outbound_'+digest(['attendance-missing-notice-v1',organizationId,projectId,workerId,date]);
// Lunes a sábado, durante la hora que sigue a la elegida por la obra (hora de
// Argentina). El cron corre cada cinco minutos; la reserva diaria por
// destinatario impide un segundo mensaje.
export function attendanceNoticeWindow(time,start=ATTENDANCE_NOTICE_DEFAULT_TIME){
 if(!ATTENDANCE_NOTICE_TIMES.includes(start))return false;
 const local=new Date(time-3*3600000),minutes=local.getUTCHours()*60+local.getUTCMinutes(),from=startMinutes(start);
 return local.getUTCDay()!==0&&minutes>=from&&minutes<from+WINDOW_MINUTES;
}
const anyNoticeWindow=time=>ATTENDANCE_NOTICE_TIMES.some(start=>attendanceNoticeWindow(time,start));
const settingTime=value=>value.time===undefined?ATTENDANCE_NOTICE_DEFAULT_TIME:value.time;
const settingId=(organizationId,projectId,revision)=>'attendance_notice_setting_'+digest([organizationId,projectId,revision]);
export async function readAttendanceNoticeSetting(client,organizationId,projectId){
 const row=(await client.query(`SELECT metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND action=$2 AND "entityType"='Project' AND "entityId"=$3 ORDER BY (metadata->>'revision')::int DESC LIMIT 1`,[organizationId,ATTENDANCE_NOTICE_ACTION,projectId])).rows[0],value=row?.metadata;
 if(!value)return {enabled:false,revision:0,time:ATTENDANCE_NOTICE_DEFAULT_TIME};
 if(value.version!==1||value.projectId!==projectId||typeof value.enabled!=='boolean'||!Number.isSafeInteger(value.revision)||value.revision<1||!ATTENDANCE_NOTICE_TIMES.includes(settingTime(value)))throw new WorkspaceError('ATTENDANCE_NOTICE_SETTING_INVALID',503);
 return {enabled:value.enabled,revision:value.revision,time:settingTime(value)};
}
async function missingClockIns(client,projectId,date,exceptWorkerId=null){
 const from=new Date(date+'T00:00:00.000-03:00').toISOString(),until=new Date(shiftDate(date,1)+'T00:00:00.000-03:00').toISOString();
 const people=(await client.query(`SELECT id FROM public."Worker" WHERE "projectId"=$1 AND active=true AND metadata->'participant'->>'status'='ACTIVE' AND metadata->'participant'->'permissions'->>'attendance'='true' ORDER BY id LIMIT 201`,[projectId])).rows;
 const clocked=new Set((await client.query(`SELECT DISTINCT "workerId" FROM public."AttendanceEntry" WHERE "projectId"=$1 AND metadata->'fieldOperations'->>'eventType'='CHECK_IN' AND metadata->'fieldOperations'->>'recordedAt'>=$2 AND metadata->'fieldOperations'->>'recordedAt'<$3 LIMIT 201`,[projectId,from,until])).rows.map(row=>row.workerId));
 return people.filter(row=>row.id!==exceptWorkerId&&!clocked.has(row.id)).length;
}
const companyReady=(connection,projectId,organizationId,time,environment)=>ownCompanyChannel(connection)&&connection.company?.mode==='COMPANY'&&connection.company.targetProjectId===projectId&&connection.company.organizationId===organizationId&&customerChannelActive(connection,time,{environment});
const claims=(recipient,approved)=>{const c=recipient.connection;return {channel:digest({id:c.id,phoneNumberId:c.phoneNumberId,wabaId:c.whatsappBusinessId,credential:c.encryptedAccessToken,grantDigest:c.metadata.ownCompanyRuntime.grantDigest,mode:c.company.mode,revision:c.company.revision,assignmentRevision:c.company.assignmentRevision,targetProjectId:c.company.targetProjectId}),recipient:digest({workerId:recipient.worker.id,binding:recipient.channelBinding,consent:recipient.templateConsent,kyc:recipient.worker.metadata.participant.kyc,member:recipient.member}),template:digest(approved)};};

export function createAttendanceNotice({workspace=null,connect,resolveRecipient,provider,environment=process.env,now=()=>Date.now(),afterReserve=async()=>{}}){
 if(typeof connect!=='function'||typeof resolveRecipient!=='function'||typeof provider?.forOwnOperationalTemplate!=='function')throw new TypeError('Canonical connection, recipient resolver and provider required');
 const resolve=(client,target)=>resolveRecipient(client,{organizationId:target.organizationId,projectId:target.projectId,workerId:target.workerId,permission:null,environment,companyAdapter:true});
 const stored=async(client,id,projectId,lock=false)=>(await client.query(`SELECT id,payload,outcome,"leaseToken","leaseExpiresAt"::timestamptz AS "leaseExpiresAt" FROM public."WebhookEvent" WHERE id=$1 AND "projectId"=$2 AND provider='meta-customer-outbound-v1' AND "eventType"='template' ${lock?'FOR UPDATE':''}`,[id,projectId])).rows[0]||null;
 // Every fact is read again under the recipient's canonical locks.
 async function facts(client,target,date){
  const recipient=await resolve(client,target),connection=recipient.connection,time=now();
  if(recipient.kind!=='TEMPLATE_RECIPIENT_VERIFIED'||recipient.worker.id!==target.workerId||recipient.project.id!==target.projectId||!SUPERVISOR_ROLES.includes(recipient.member.role)||!companyReady(connection,target.projectId,target.organizationId,time,environment))throw new WorkspaceError('ATTENDANCE_NOTICE_RECIPIENT_REQUIRED',403);
  const setting=await readAttendanceNoticeSetting(client,target.organizationId,target.projectId);
  if(setting.enabled!==true||!attendanceNoticeWindow(time,setting.time))throw new WorkspaceError('ATTENDANCE_NOTICE_DISABLED',409);
  const missing=await missingClockIns(client,target.projectId,date,target.workerId);if(missing<1)throw new WorkspaceError('ATTENDANCE_NOTICE_NOT_APPLICABLE',409);
  const approved=approvedOwnCompanyTemplate(connection,ATTENDANCE_NOTICE_TEMPLATE,environment,time),message={name:approved.definition.name,language:approved.definition.language,bodyParameters:[recipient.project.name]};customerTemplateMessage(message);
  return {recipient,connection,approved,message,missing,time};
 }
 async function notify(target,date){
  const id=attendanceNoticeOutboundId(target.organizationId,target.projectId,target.workerId,date);
  const reserved=await customerJobTransaction(connect,async client=>{
   if(await stored(client,id,target.projectId))return null;
   const f=await facts(client,target,date);
   if(await stored(client,id,target.projectId,true))return null;
   const pending=(await client.query(`SELECT id FROM public."WebhookEvent" WHERE "projectId"=$1 AND provider='meta-customer-outbound-v1' AND "eventType"='template' AND payload->>'workerId'=$2 AND outcome->>'state' IN ('SEND_STARTED','SEND_UNKNOWN') LIMIT 1 FOR UPDATE`,[target.projectId,target.workerId])).rows[0];if(pending)return null;
   const policy=ownCompanyConnectionPolicy(f.connection,environment,f.time),sealed=claims(f.recipient,f.approved);
   const request={version:1,purpose:'worksite-operational-templates',automatic:true,noticeDate:date,channelId:f.connection.id,organizationId:target.organizationId,to:f.recipient.worker.phone.slice(1),message:f.message,claims:sealed};
   const reservation=await reserveCustomerOutbound(client,{id,projectId:target.projectId,organizationId:target.organizationId,actorId:policy.actorId,request,eventType:'template',payloadFields:{workerId:target.workerId,templateKey:ATTENDANCE_NOTICE_TEMPLATE,noticeDate:date,automatic:true},environment,now:f.time});
   if(reservation.done)return null;
   await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'integration.whatsapp.attendance_notice.reserved','WebhookEvent',$4,$5::jsonb)`,['attendance_notice_'+digest([id]),target.organizationId,policy.actorId,id,JSON.stringify({version:1,projectId:target.projectId,workerId:target.workerId,templateKey:ATTENDANCE_NOTICE_TEMPLATE,noticeDate:date,outboundId:id,requestDigest:reservation.requestDigest,automatic:true})]);
   return {...reservation,request,token:decryptCustomerSecret(f.connection.encryptedAccessToken,{organizationId:target.organizationId,projectId:f.connection.projectId,purpose:'access-token',resourceId:f.connection.phoneNumberId},environment),phoneNumberId:f.connection.phoneNumberId,wabaId:f.connection.whatsappBusinessId};
  });
  if(!reserved)return 'SKIPPED';
  await afterReserve();
  // One transaction holds the recipient, the issuer and the reservation while
  // the purpose adapter talks to the provider. Before the POST any failure is
  // a definitive rejection; after it only an explicit refusal is.
  let state='REJECTED',messageId=null,code=null,posted=false;
  try{
   await customerJobTransaction(connect,async client=>{
    const f=await facts(client,target,date),sealed=claims(f.recipient,f.approved);
    const fence=async()=>{
     const row=await stored(client,id,target.projectId,true);
     if(row?.leaseToken!==reserved.leaseToken||row.outcome?.state!=='SEND_STARTED'||new Date(row.leaseExpiresAt).getTime()<=now())throw new WorkspaceError('META_CUSTOMER_OUTBOUND_LEASE_CHANGED',409);
     const capability=await lockOwnCompanyIssuer(client,f.connection,{environment,now:now()});if(!capability)throw new WorkspaceError('META_OWN_COMPANY_UNAVAILABLE',403);return capability;
    };
    const capability=await fence(),before=reserved.request;
    if(sealed.channel!==before.claims.channel||sealed.recipient!==before.claims.recipient||sealed.template!==before.claims.template||digest(f.message)!==digest(before.message)||f.recipient.worker.phone.slice(1)!==before.to)throw new WorkspaceError('META_CUSTOMER_TEMPLATE_SEND_STATE_CHANGED',409);
    const scoped=await provider.forOwnOperationalTemplate({capability,connection:f.connection,token:reserved.token,beforeExternal:fence,blueprintKey:ATTENDANCE_NOTICE_TEMPLATE,to:before.to,correlationId:id,message:before.message});
    await scoped.findTemplate({token:reserved.token,wabaId:reserved.wabaId,name:before.message.name});
    await fence();
    const updated=await client.query(`UPDATE public."WebhookEvent" SET outcome=outcome||$4::jsonb,"updatedAt"=clock_timestamp() WHERE id=$1 AND "projectId"=$2 AND "leaseToken"=$3`,[id,target.projectId,reserved.leaseToken,JSON.stringify({dispatchStartedAt:new Date(now()).toISOString()})]);
    if(updated.rowCount!==1)throw new WorkspaceError('META_CUSTOMER_OUTBOUND_LEASE_CHANGED',409);
    posted=true;state='SEND_UNKNOWN';
    const sent=await scoped.sendTemplate({token:reserved.token,phoneNumberId:reserved.phoneNumberId,to:before.to,message:before.message,correlationId:id});
    messageId=sent.messageId;state='SENT';
   });
  }catch(error){if(state!=='SENT'){code=error instanceof WorkspaceError?error.code:'META_CUSTOMER_SEND_UNCONFIRMED';if(posted&&error instanceof WorkspaceError&&error.code==='META_CUSTOMER_PROVIDER_REJECTED')state='REJECTED';}}
  await customerJobTransaction(connect,client=>completeCustomerOutbound(client,{id,projectId:target.projectId,leaseToken:reserved.leaseToken,state,messageId,now:now(),outcomeFields:{code,automatic:true}}));
  return state;
 }
 return {
  // Called by the existing five-minute cron. It reports counts only.
  async sweep(){
   const time=now();if(!anyNoticeWindow(time))return {durable:true,checked:0,results:[]};
   const date=argentineToday(new Date(time));
   const targets=await customerJobTransaction(connect,async client=>{
    const rows=(await client.query(`SELECT DISTINCT ON (a."entityId") a."entityId" AS "projectId",a."organizationId",a.metadata FROM public."AuditLog" a JOIN public."Project" p ON p.id=a."entityId" AND p."organizationId"=a."organizationId" AND p.status='ACTIVE' WHERE a.action=$1 AND a."entityType"='Project' ORDER BY a."entityId",(a.metadata->>'revision')::int DESC LIMIT $2`,[ATTENDANCE_NOTICE_ACTION,SETTING_SCAN_LIMIT])).rows.filter(row=>row.metadata?.version===1&&row.metadata.enabled===true&&workspaceId(row.projectId)&&workspaceId(row.organizationId)&&attendanceNoticeWindow(time,settingTime(row.metadata))).slice(0,PROJECT_LIMIT),out=[];
    for(const row of rows){
     if(await missingClockIns(client,row.projectId,date)<1)continue;
     const supervisors=(await client.query(`SELECT w.id FROM public."Worker" w WHERE w."projectId"=$1 AND w.active=true AND w.metadata->'participant'->>'status'='ACTIVE' AND EXISTS(SELECT 1 FROM public."PlatformUser" u JOIN public."TenantMembership" tm ON tm."userId"=u.id WHERE u."clerkUserId"=w.metadata->'participant'->>'clerkUserId' AND tm."organizationId"=$2 AND tm.status='ACTIVE' AND tm."tenantRole" IN ('ADMIN','DIRECTOR')) ORDER BY w.id LIMIT $3`,[row.projectId,row.organizationId,RECIPIENT_LIMIT])).rows;
     for(const worker of supervisors)if(!(await stored(client,attendanceNoticeOutboundId(row.organizationId,row.projectId,worker.id,date),row.projectId)))out.push({organizationId:row.organizationId,projectId:row.projectId,workerId:worker.id});
    }
    return out;
   });
   const tally={SENT:0,REJECTED:0,SEND_UNKNOWN:0,SKIPPED:0};let durable=true;
   for(const target of targets){
    try{tally[await notify(target,date)]++;}
    catch(error){if(error instanceof WorkspaceError&&error.status<500)tally.SKIPPED++;else durable=false;}
   }
   return {durable,checked:targets.length,results:[],notices:tally};
  },
  // State for the administrator's switch. Names no recipient.
  async read(session,{projectId,scope}){
   if(typeof workspace?.integrationProject!=='function')throw new TypeError('Explicit workspace store required');
   return workspace.integrationProject(session,{projectId,scope},false,async(client,member,currentScope,project)=>{
    const setting=await readAttendanceNoticeSetting(client,member.organizationId,project.id),time=now();
    let channel=false,template=false;
    try{const connection=await companyConnectionForProject(client,member.organizationId,project.id,false);channel=Boolean(connection)&&companyReady(connection,project.id,member.organizationId,time,environment);if(channel){approvedOwnCompanyTemplate(connection,ATTENDANCE_NOTICE_TEMPLATE,environment,time);template=true;}}catch(error){if(!(error instanceof WorkspaceError))throw error;}
    // Resultado del último día con avisos: cuenta por estado, sin destinatarios.
    const rows=(await client.query(`SELECT payload->>'noticeDate' AS date,outcome->>'state' AS state,COUNT(*)::int AS count FROM public."WebhookEvent" WHERE "projectId"=$1 AND provider='meta-customer-outbound-v1' AND "eventType"='template' AND payload->>'templateKey'=$2 GROUP BY 1,2 ORDER BY 1 DESC LIMIT 12`,[project.id,ATTENDANCE_NOTICE_TEMPLATE])).rows,date=rows[0]?.date,last={sent:0,rejected:0,unknown:0};
    for(const row of rows)if(row.date===date)last[row.state==='SENT'?'sent':row.state==='REJECTED'?'rejected':'unknown']+=row.count;
    return {scope:currentScope,projectId:project.id,enabled:setting.enabled,revision:setting.revision,time:setting.time,times:[...ATTENDANCE_NOTICE_TIMES],canManage:member.role==='ADMIN',channelReady:channel,templateApproved:template,lastNotice:typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)?{date,...last}:null};
   });
  },
  async set(session,{projectId,scope,enabled,revision,time}){
   if(typeof workspace?.integrationProject!=='function')throw new TypeError('Explicit workspace store required');
   if(typeof enabled!=='boolean'||!Number.isSafeInteger(revision)||revision<0||time!==undefined&&!ATTENDANCE_NOTICE_TIMES.includes(time))throw new WorkspaceError('ATTENDANCE_NOTICE_INPUT_INVALID',400);
   return workspace.integrationProject(session,{projectId,scope},true,async(client,member,currentScope,project)=>{
    if(member.role!=='ADMIN')throw new WorkspaceError('ATTENDANCE_NOTICE_ADMIN_REQUIRED',403);
    const current=await readAttendanceNoticeSetting(client,member.organizationId,project.id);
    if(current.revision!==revision)throw new WorkspaceError('ATTENDANCE_NOTICE_REVISION_CHANGED',409);
    const chosen=time===undefined?current.time:time;
    if(current.enabled===enabled&&current.time===chosen)return {scope:currentScope,projectId:project.id,enabled,time:chosen,revision:current.revision,changed:false};
    const next=current.revision+1;
    await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,$4,'Project',$5,$6::jsonb)`,[settingId(member.organizationId,project.id,next),member.organizationId,member.actorId,ATTENDANCE_NOTICE_ACTION,project.id,JSON.stringify({version:1,projectId:project.id,enabled,time:chosen,revision:next,changedAt:new Date(now()).toISOString()})]);
    return {scope:currentScope,projectId:project.id,enabled,time:chosen,revision:next,changed:true};
   });
  },
 };
}
// Cron boundary: the scheduler's bearer secret, no query and no body. The
// answer carries counts only.
export function createAttendanceNoticeJob({notice,exactSecretMatch,environment=process.env}){
 if(typeof notice?.sweep!=='function'||typeof exactSecretMatch!=='function')throw new TypeError('Explicit notice and secret comparison required');
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
 return async request=>{
  try{
   const secret=environment.CRON_SECRET;
   if(typeof secret!=='string'||secret.length<32||!exactSecretMatch(request.headers.get('authorization'),'Bearer '+secret)||new URL(request.url).search)throw new WorkspaceError('ATTENDANCE_NOTICE_JOB_REJECTED',403);
   const result=await notice.sweep();
   return Response.json({durable:result.durable===true,checked:result.checked,notices:result.notices||null},{headers});
  }catch(error){return Response.json({code:error instanceof WorkspaceError?error.code:'ATTENDANCE_NOTICE_UNCONFIRMED'},{status:error instanceof WorkspaceError?error.status:503,headers});}
 };
}
