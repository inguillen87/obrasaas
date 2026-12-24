import {WorkspaceError,requireWorkspaceIdentity,workspaceId} from '../../../lib/workspace-policy.mjs';
import {argentineToday,shiftDate} from './daily-report.mjs';

// Avisos del día para quien dirige la obra: qué espera una decisión y quién
// todavía no fichó. Sólo lectura y sólo conteos y nombres de la propia obra.
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie, Authorization','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
const name=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80):'';
export function createDailyAlerts({workspace,now=()=>new Date()}){
 if(typeof workspace?.integrationProject!=='function')throw new TypeError('Explicit workspace store required');
 return {read:(session,{projectId,scope})=>workspace.integrationProject(session,{projectId,scope},false,async(client,member,currentScope)=>{
  const date=argentineToday(now()),from=new Date(date+'T00:00:00.000-03:00').toISOString(),until=new Date(shiftDate(date,1)+'T00:00:00.000-03:00').toISOString();
  const records=(await client.query(`SELECT count(*) FILTER(WHERE metadata->'procurement'->>'state'='DRAFT')::int AS purchases,
    count(*) FILTER(WHERE metadata->'siteRegister'->>'version'='1' AND metadata->'siteRegister'->>'type'='MATERIAL_REQUEST' AND metadata->'siteRegister'->>'state' IN ('OPEN','ACKNOWLEDGED') AND (metadata->'procurement' IS NULL OR metadata->'procurement'->>'state'='REJECTED'))::int AS requests,
    count(*) FILTER(WHERE metadata->'siteRegister'->>'version'='1' AND metadata->'siteRegister'->>'type'='ISSUE' AND metadata->'siteRegister'->>'state' IN ('OPEN','ACKNOWLEDGED'))::int AS issues
    FROM public."Incident" WHERE "projectId"=$1`,[projectId])).rows[0];
  const attendance=(await client.query(`SELECT count(*)::int AS pending FROM public."AttendanceEntry" WHERE "projectId"=$1 AND metadata->'fieldOperations'->>'verificationStatus'='REVIEW_REQUIRED' AND (metadata->'fieldOperations'->'review' IS NULL OR metadata->'fieldOperations'->'review'='null'::jsonb)`,[projectId])).rows[0];
  const people=(await client.query(`SELECT id,name,metadata->'participant'->'kyc'->>'status' AS kyc,metadata->'participant'->'permissions'->>'attendance' AS attendance FROM public."Worker" WHERE "projectId"=$1 AND active=true AND metadata->'participant'->>'status'='ACTIVE' ORDER BY name,id LIMIT 201`,[projectId])).rows;
  const clocked=new Set((await client.query(`SELECT DISTINCT "workerId" FROM public."AttendanceEntry" WHERE "projectId"=$1 AND metadata->'fieldOperations'->>'eventType'='CHECK_IN' AND metadata->'fieldOperations'->>'recordedAt'>=$2 AND metadata->'fieldOperations'->>'recordedAt'<$3 LIMIT 201`,[projectId,from,until])).rows.map(row=>row.workerId));
  // El aviso de fichaje sólo tiene sentido en horario de obra: lunes a sábado, de 9 a 19 (Argentina).
  const local=new Date(now().getTime()-3*3600000),due=local.getUTCDay()!==0&&local.getUTCHours()>=9&&local.getUTCHours()<19;
  const expected=due?people.filter(row=>row.attendance==='true'):[],missing=expected.filter(row=>!clocked.has(row.id));
  const counts=[records?.purchases,records?.requests,records?.issues,attendance?.pending];
  if(!counts.every(value=>Number.isSafeInteger(value)&&value>=0))throw new WorkspaceError('DAILY_ALERTS_UNAVAILABLE',503);
  return {scope:currentScope,projectId,date,purchases:counts[0],requests:counts[1],issues:counts[2],attendanceReview:counts[3],identities:people.filter(row=>row.kyc==='PENDING_REVIEW').length,
   clock:{expected:expected.length,present:expected.length-missing.length,missing:missing.slice(0,8).map(row=>name(row.name)||'Ficha sin nombre'),more:Math.max(0,missing.length-8)}};
 })};
}
export function createDailyAlertsHandler({verify,store}){
 if(typeof verify!=='function'||typeof store?.read!=='function')throw new TypeError('Explicit verified identity and alerts store required');
 return async request=>{try{
  if(request.method!=='GET')return reply({code:'METHOD_NOT_ALLOWED'},405);
  if(request.headers.get('sec-fetch-site')==='cross-site')throw new WorkspaceError('WORKSPACE_ORIGIN_REJECTED',403);
  const session=await verify(request.headers);requireWorkspaceIdentity(session);
  const params=new URL(request.url).searchParams,projectId=params.get('projectId'),scope=params.get('scope');
  if(params.size!==2||!workspaceId(projectId)||!/^[a-f0-9]{64}$/.test(scope||''))throw new WorkspaceError('DAILY_ALERTS_QUERY_INVALID');
  return reply(await store.read(session,{projectId,scope}));
 }catch(error){return reply({code:error instanceof WorkspaceError?error.code:'DAILY_ALERTS_UNAVAILABLE'},error instanceof WorkspaceError?error.status:503);}};
}
