import {WorkspaceError,calendarDate,requireWorkspaceIdentity,workspaceId} from '../../../lib/workspace-policy.mjs';
import {readFieldHoursReport} from '../../../lib/field-hours-report.mjs';

// Parte diario: junta en una hoja lo que ya está registrado en la obra ese día.
// Sólo lectura, sin precios ni teléfonos, para administración y dirección.
export const DAILY_REPORT_ZONE='America/Argentina/Buenos_Aires';
const LIMIT=200,OFFSET='-03:00';
export function argentineToday(now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:DAILY_REPORT_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}-${parts.day}`;
}
export function shiftDate(date,days){const value=new Date(date+'T12:00:00.000Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);}
export function dailyReportQuery(params,now=new Date()){
 const one=key=>typeof params?.[key]==='string'?params[key]:undefined,projectId=one('obra'),scope=one('acceso'),today=argentineToday(now),date=one('fecha')??today;
 if(!workspaceId(projectId)||!/^[a-f0-9]{64}$/.test(scope||'')||!calendarDate(date)||date>today)throw new WorkspaceError('DAILY_REPORT_QUERY_INVALID');
 return {projectId,scope,date,today};
}
const text=(value,max=240)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max):'';
const instant=value=>{if(value===null||value===undefined)return null;const date=value instanceof Date?value:new Date(value);return Number.isFinite(date.getTime())?date.toISOString():null;};
export function createDailyReport({workspace}){
 if(typeof workspace?.integrationProject!=='function')throw new TypeError('Explicit workspace store required');
 return {
 // Lo que sigue pendiente en toda la obra, sin importar la fecha: incidencias abiertas y pedidos sin recibir completos.
 standing(session,{projectId,scope}){
  requireWorkspaceIdentity(session);
  return workspace.integrationProject(session,{projectId,scope},false,async(client,member,currentScope,project)=>{
   const rows=(await client.query(`SELECT title,metadata->'siteRegister'->>'type' AS type,metadata->'siteRegister'->>'sector' AS sector,metadata->'siteRegister'->>'quantity' AS requested,metadata->'siteRegister'->>'unit' AS unit,
     metadata->'procurement'->>'state' AS purchase,metadata->'procurement'->>'quantity' AS ordered,metadata->'procurement'->>'received' AS received,"createdAt" AT TIME ZONE 'UTC' AS at
     FROM public."Incident" WHERE "projectId"=$1 AND metadata->'siteRegister'->>'version'='1' AND metadata->'siteRegister'->>'type' IN ('ISSUE','MATERIAL_REQUEST') AND metadata->'siteRegister'->>'state' IN ('OPEN','ACKNOWLEDGED') ORDER BY "createdAt",id LIMIT ${LIMIT+1}`,[projectId])).rows;
   const kept=rows.slice(0,LIMIT);
   return {projectId,projectName:text(project.name),truncated:rows.length>LIMIT,
    issues:kept.filter(row=>row.type==='ISSUE').map(row=>({title:text(row.title),sector:text(row.sector,120),at:instant(row.at)})),
    orders:kept.filter(row=>row.type==='MATERIAL_REQUEST').map(row=>({material:text(row.title),unit:text(row.unit,40),requested:text(row.requested,30),state:['DRAFT','APPROVED','PARTIAL'].includes(row.purchase)?row.purchase:'NONE',ordered:text(row.ordered,30),received:text(row.received,30),at:instant(row.at)}))};
  });
 },
 read(session,{projectId,scope,date}){
  requireWorkspaceIdentity(session);
  return workspace.integrationProject(session,{projectId,scope},false,async(client,member,currentScope,project)=>{
   const next=shiftDate(date,1),from=new Date(date+'T00:00:00.000'+OFFSET),until=new Date(next+'T00:00:00.000'+OFFSET);
   // Las columnas guardan UTC sin zona: se comparan contra el mismo formato.
   const range=[projectId,from.toISOString().slice(0,-1),until.toISOString().slice(0,-1)],inDay=at=>{const time=Date.parse(at);return time>=from.getTime()&&time<until.getTime();};
   const hours=await readFieldHoursReport(client,{project:{...project,organizationId:member.organizationId},scope:currentScope,period:{fromDate:date,untilDate:next,timeZone:DAILY_REPORT_ZONE}});
   const evidence=(await client.query(`SELECT i.id,i.title,i.description,i."createdAt" AT TIME ZONE 'UTC' AS at,i.metadata->'fieldOperations'->'review'->>'decision' AS decision,i.metadata->'fieldOperations'->'media'->>'kind' AS media,t.title AS task,w.name AS worker
     FROM public."Incident" i LEFT JOIN public."Task" t ON t.id=i.metadata->'fieldOperations'->>'taskId' AND t."projectId"=i."projectId" LEFT JOIN public."Worker" w ON w.id=i.metadata->'fieldOperations'->>'workerId' AND w."projectId"=i."projectId"
     WHERE i."projectId"=$1 AND i."createdAt">=$2::timestamp AND i."createdAt"<$3::timestamp AND i.metadata->'fieldOperations'->>'version'='1' AND i.metadata->'fieldOperations'->>'kind'='EVIDENCE' ORDER BY i."createdAt",i.id LIMIT ${LIMIT+1}`,range)).rows;
   const progress=(await client.query(`SELECT p.id,p.summary,p.status::text AS status,p.action->>'progress' AS progress,p."createdAt" AT TIME ZONE 'UTC' AS created,p."resolvedAt" AT TIME ZONE 'UTC' AS resolved,t.title AS task,w.name AS worker
     FROM public."OperationalProposal" p LEFT JOIN public."Task" t ON t.id=p.action->>'taskId' AND t."projectId"=p."projectId" LEFT JOIN public."Worker" w ON w.id=p."proposedByWorkerId" AND w."projectId"=p."projectId"
     WHERE p."projectId"=$1 AND p.type='TASK_PROGRESS' AND (p.status='APPLIED' AND p."resolvedAt">=$2::timestamp AND p."resolvedAt"<$3::timestamp OR p.status='PENDING' AND p."createdAt">=$2::timestamp AND p."createdAt"<$3::timestamp) ORDER BY p."createdAt",p.id LIMIT ${LIMIT+1}`,range)).rows;
   const orders=(await client.query(`SELECT id,title,metadata->'siteRegister'->>'unit' AS unit,metadata->'procurement'->>'supplier' AS supplier,metadata->'procurement'->'receipts' AS receipts
     FROM public."Incident" WHERE "projectId"=$1 AND metadata->'siteRegister'->>'type'='MATERIAL_REQUEST' AND jsonb_typeof(metadata->'procurement'->'receipts')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(metadata->'procurement'->'receipts') r WHERE r->>'at'>=$2 AND r->>'at'<$3) ORDER BY id LIMIT ${LIMIT+1}`,[projectId,from.toISOString(),until.toISOString()])).rows;
   const issues=(await client.query(`SELECT id,title,description,severity::text AS severity,metadata->'siteRegister'->>'state' AS state,metadata->'siteRegister'->>'sector' AS sector,"createdAt" AT TIME ZONE 'UTC' AS at
     FROM public."Incident" WHERE "projectId"=$1 AND "createdAt">=$2::timestamp AND "createdAt"<$3::timestamp AND metadata->'siteRegister'->>'version'='1' AND metadata->'siteRegister'->>'type'='ISSUE' ORDER BY "createdAt",id LIMIT ${LIMIT+1}`,range)).rows;
   const deliveries=orders.slice(0,LIMIT).flatMap(row=>row.receipts.filter(receipt=>inDay(receipt?.at)).map(receipt=>({material:text(row.title),quantity:text(String(receipt.quantity??''),30),unit:text(row.unit,40),supplier:text(row.supplier),reference:text(receipt.deliveryReference,120),at:instant(receipt.at)}))).sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0);
   return {projectId,projectName:text(project.name),date,hoursComplete:hours.complete===true,
    people:(hours.complete===true?hours.rows:[]).filter(row=>row.evidenceStatus!=='REJECTED').map(row=>({name:text(row.workerCurrentName)||'Ficha sin nombre',startedAt:row.startedAt??null,endedAt:row.effective?.closed===true?row.effective.endedAt??row.endedAt??null:null,netMs:row.effective?.closed===true?row.effective.netMs:null,review:row.evidenceStatus==='PENDING_REVIEW'})),
    progress:progress.slice(0,LIMIT).map(row=>({task:text(row.task)||text(row.summary),percent:Number.isFinite(Number(row.progress))&&row.progress!==null?Number(row.progress):null,worker:text(row.worker),approved:row.status==='APPLIED',at:instant(row.status==='APPLIED'?row.resolved:row.created)})),
    deliveries,
    evidence:evidence.slice(0,LIMIT).filter(row=>row.decision!=='REJECT').map(row=>({id:workspaceId(row.id)?row.id:null,photo:row.media==='image'&&workspaceId(row.id),kind:text(row.title,80),caption:text(row.description,500),task:text(row.task),worker:text(row.worker),at:instant(row.at),reviewed:row.decision==='APPROVE'})),
    issues:issues.slice(0,LIMIT).map(row=>({title:text(row.title),description:text(row.description,500),sector:text(row.sector,120),severity:row.severity,open:['OPEN','ACKNOWLEDGED'].includes(row.state),at:instant(row.at)})),
    truncated:[evidence,progress,orders,issues].some(rows=>rows.length>LIMIT)};
  });
 }};
}
const plural=(count,one,many)=>`${count} ${count===1?one:many}`;
export function dailyReportSummary(report){
 const approved=report.progress.filter(row=>row.approved).length,parts=[];
 if(report.people.length)parts.push(plural(new Set(report.people.map(row=>row.name)).size,'persona fichó','personas ficharon'));
 if(approved)parts.push(plural(approved,'avance aprobado','avances aprobados'));
 if(report.deliveries.length)parts.push(plural(report.deliveries.length,'entrega recibida','entregas recibidas'));
 if(report.evidence.length)parts.push(plural(report.evidence.length,'registro de obra','registros de obra'));
 if(report.issues.length)parts.push(plural(report.issues.length,'incidencia','incidencias'));
 if(!parts.length)return 'Sin movimientos registrados en este día.';
 return (parts.length===1?parts[0]:parts.slice(0,-1).join(', ')+' y '+parts.at(-1))+'.';
}
// Texto para compartir con un cliente: sin nombres de personas, proveedores ni remitos.
export function dailyReportShareText(report,dateLabel){
 const amount=value=>{const number=Number(value);return Number.isFinite(number)?new Intl.NumberFormat('es-AR',{maximumFractionDigits:3}).format(number):String(value);};
 const lines=[`*Parte del día · ${report.projectName}*`,dateLabel,'',dailyReportSummary(report)],approved=report.progress.filter(row=>row.approved),open=report.issues.filter(row=>row.open);
 const block=(title,rows)=>{if(rows.length)lines.push('',title,...rows.slice(0,12).map(row=>'• '+row),...(rows.length>12?[`• y ${rows.length-12} más`]:[]));};
 block('Avances aprobados',approved.map(row=>row.task+(row.percent===null?'':`: ${amount(row.percent)} %`)));
 block('Materiales recibidos',report.deliveries.map(row=>`${row.material}: ${amount(row.quantity)} ${row.unit}`.trim()));
 block('Incidencias abiertas',open.map(row=>row.title));
 return lines.join('\n').slice(0,3000);
}

