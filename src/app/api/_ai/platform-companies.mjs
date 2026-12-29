import {randomUUID} from 'node:crypto';
import {isPlatformAdmin} from './platform-usage.mjs';

// Empresas de la plataforma y extensión de la prueba gratuita. Sólo para las cuentas
// de OBRASAAS_PLATFORM_ADMIN_USER_IDS. Extender no activa un plan pago ni registra un
// cobro: mueve el vencimiento de la prueba y deja asentado quién lo hizo y cuándo.
export const TRIAL_EXTENSION_DAYS=Object.freeze([7,30,90]),TRIAL_MAX_DAYS_AHEAD=365;
const ORGANIZATION=/^[A-Za-z0-9_-]{1,80}$/;
const instant=value=>{if(value===null||value===undefined)return null;const date=value instanceof Date?value:new Date(value);return Number.isFinite(date.getTime())?date.toISOString():null;};
export class PlatformCompanyError extends Error{constructor(code){super(code);this.code=code;}}
const LIST_SQL=`SELECT o.id,o.name,o."subscriptionPlan"::text AS plan,o."subscriptionStatus"::text AS status,o."trialEndsAt" AT TIME ZONE 'UTC' AS "trialEndsAt",o."createdAt" AT TIME ZONE 'UTC' AS "createdAt",clock_timestamp() AS now,
 (SELECT count(*)::int FROM public."Project" p WHERE p."organizationId"=o.id) AS projects,
 (SELECT count(*)::int FROM public."TenantMembership" m WHERE m."organizationId"=o.id AND m.status::text='ACTIVE') AS members
 FROM public."Organization" o ORDER BY o."createdAt" DESC,o.id LIMIT 201`;
export async function readPlatformCompanies({connect}){
 if(typeof connect!=='function')throw new TypeError('Explicit connector required');
 let client,broken=false;
 try{client=await connect();await client.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');await client.query("SET LOCAL statement_timeout='6000ms'");const rows=(await client.query(LIST_SQL)).rows;await client.query('COMMIT');
  return {available:true,truncated:rows.length>200,companies:rows.slice(0,200).map(row=>{const ends=instant(row.trialEndsAt),now=instant(row.now);return {id:String(row.id),name:String(row.name||'Empresa sin nombre').slice(0,160),plan:row.plan||'',status:row.status||'',trialEndsAt:ends,createdAt:instant(row.createdAt),projects:Number(row.projects)||0,members:Number(row.members)||0,
   trial:row.plan==='TRIAL'&&row.status==='TRIALING',expired:row.plan==='TRIAL'&&(!ends||ends<=now)};})};}
 catch{if(client)try{await client.query('ROLLBACK');}catch{broken=true;}return {available:false,truncated:false,companies:[]};}
 finally{client?.release(broken);}
}
export async function extendCompanyTrial({connect,session,organizationId,days,environment=process.env}){
 if(typeof connect!=='function')throw new TypeError('Explicit connector required');
 if(!isPlatformAdmin(session,environment))throw new PlatformCompanyError('PLATFORM_ADMIN_REQUIRED');
 if(typeof organizationId!=='string'||!ORGANIZATION.test(organizationId)||!TRIAL_EXTENSION_DAYS.includes(days))throw new PlatformCompanyError('TRIAL_EXTENSION_INVALID');
 let client,broken=false;
 try{
  client=await connect();await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');await client.query("SET LOCAL statement_timeout='6000ms'");
  const company=(await client.query(`SELECT id,"subscriptionPlan"::text AS plan,"subscriptionStatus"::text AS status,"trialEndsAt" AT TIME ZONE 'UTC' AS "trialEndsAt" FROM public."Organization" WHERE id=$1 FOR UPDATE`,[organizationId])).rows[0];
  if(!company)throw new PlatformCompanyError('TRIAL_EXTENSION_COMPANY_NOT_FOUND');
  if(company.plan!=='TRIAL'||company.status!=='TRIALING')throw new PlatformCompanyError('TRIAL_EXTENSION_NOT_A_TRIAL');
  // Se suma desde el vencimiento vigente o desde ahora si ya venció, con tope de un año hacia adelante.
  const updated=(await client.query(`UPDATE public."Organization" SET "trialEndsAt"=LEAST(GREATEST(COALESCE("trialEndsAt",CURRENT_TIMESTAMP),CURRENT_TIMESTAMP)+make_interval(days=>$2::int),CURRENT_TIMESTAMP+make_interval(days=>$3::int)),"updatedAt"=clock_timestamp() WHERE id=$1 RETURNING "trialEndsAt" AT TIME ZONE 'UTC' AS "trialEndsAt"`,[organizationId,days,TRIAL_MAX_DAYS_AHEAD])).rows[0];
  const actor=(await client.query(`SELECT id FROM public."PlatformUser" WHERE "clerkUserId"=$1`,[session.userId])).rows[0];
  const details={version:1,days,previousTrialEndsAt:instant(company.trialEndsAt),trialEndsAt:instant(updated.trialEndsAt),platformAdmin:true,payment:false};
  await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'platform.trial.extended','Organization',$2,$4::jsonb)`,['platform_trial_'+randomUUID(),organizationId,actor?.id??null,JSON.stringify(details)]);
  await client.query('COMMIT');return {organizationId,...details};
 }catch(error){if(client)try{await client.query('ROLLBACK');}catch{broken=true;}if(error instanceof PlatformCompanyError)throw error;throw new PlatformCompanyError('TRIAL_EXTENSION_UNAVAILABLE');}
 finally{client?.release(broken);}
}
