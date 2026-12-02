import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {WorkspaceError} from './workspace-policy.mjs';
import {participantIdentityOperation} from './workspace-store.mjs';
import {assertOwnParticipant} from './participant-policy.mjs';

const table='public."SelfieHandoff"';
const hash=(purpose,secret)=>createHash('sha256').update('selfie-handoff-v1:'+purpose+'\0'+secret).digest();
const unavailable=()=>{throw new WorkspaceError('HANDOFF_UNAVAILABLE',404);};
const expiry=row=>new Date(row.expires_at).toISOString();
const roleOf=action=>action==='check'||action==='upload'?'mobile':'desktop';

export function createSelfieHandoffStore({workspace,connect}){
  async function withClient(run){
    const client=await connect();
    try{return await run(client);}finally{client.release();}
  }

  async function create(session,input){
    return participantIdentityOperation(workspace,session,input,true,async(client,member)=>{
      await assertOwnParticipant(client,member,session,input.projectId,input.workerId,{lock:true});
      const owner=[session.organizationId,session.userId];
      await client.query('DELETE FROM '+table+' WHERE owner_org=$1 AND owner_user=$2 AND expires_at<=clock_timestamp()',owner);
      const id=randomUUID();
      const desktopToken=randomBytes(32).toString('base64url');
      const mobileToken=randomBytes(32).toString('base64url');
      const {rows}=await client.query(`INSERT INTO ${table}
        (owner_org,owner_user,id,project_id,worker_id,scope,desktop_hash,mobile_hash,desktop_session)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (owner_org,owner_user) DO NOTHING RETURNING expires_at`,
        [...owner,id,input.projectId,input.workerId,input.scope,hash('desktop',desktopToken),hash('mobile',mobileToken),hash('session',session.sessionId)]);
      if(!rows.length) throw new WorkspaceError('HANDOFF_ACTIVE',409);
      return {id,desktopToken,mobileToken,expiresAt:expiry(rows[0])};
    });
  }

  async function processExistingHandoff(session,input){
    const role=roleOf(input.action);
    const mobile=role==='mobile';
    const token=mobile?input.mobileToken:input.desktopToken;
    const sessionHash=hash('session',session.sessionId);
    const args=[input.id,session.organizationId,session.userId,hash(role,token),sessionHash];
    // Both lookups authenticate the capability. Only the first mobile check may claim an unbound phone session.
    const sessionCondition=mobile&&input.action==='check'?'(mobile_session IS NULL OR mobile_session=$5)':role+'_session=$5';
    const predicate=`id=$1 AND owner_org=$2 AND owner_user=$3 AND ${role}_hash=$4 AND ${sessionCondition} AND expires_at>clock_timestamp()`;
    const context=await withClient(async client=>(await client.query(`SELECT project_id AS "projectId",worker_id AS "workerId",scope FROM ${table} WHERE ${predicate}`,args)).rows[0]);
    if(!context) unavailable();
    const writable=input.action!=='poll';
    return participantIdentityOperation(workspace,session,context,writable,async(client,member)=>{
      await assertOwnParticipant(client,member,session,context.projectId,context.workerId,{lock:writable});
      // Polling reads an authorized snapshot and does not take a project or transfer write lock.
      const fields=writable?'expires_at,ciphertext IS NOT NULL AS ready':'expires_at,ciphertext IS NOT NULL AS ready,iv,ciphertext';
      const row=(await client.query(`SELECT ${fields} FROM ${table} WHERE ${predicate} ${writable?'FOR UPDATE':''}`,args)).rows[0];
      if(!row) unavailable();
      const state=row.ready?'READY':'WAITING';
      const expiresAt=expiry(row);
      if(input.action==='check'){
        const claimed=await client.query(`UPDATE ${table} SET mobile_session=$5 WHERE ${predicate}`,args);
        if(!claimed.rowCount) unavailable();
        return {state,expiresAt};
      }
      if(input.action==='upload'){
        if(row.ready) throw new WorkspaceError('HANDOFF_ALREADY_UPLOADED',409);
        const submitted=await client.query(`UPDATE ${table} SET iv=$6,ciphertext=$7 WHERE ${predicate} AND ciphertext IS NULL`,[...args,input.envelope.iv,input.envelope.ciphertext]);
        if(!submitted.rowCount) unavailable();
        return {state:'READY'};
      }
      if(input.action==='poll'){
        if(!row.ready) return {state,expiresAt};
        return {state,expiresAt,envelope:{v:1,iv:row.iv.toString('base64url'),ciphertext:row.ciphertext.toString('base64url')}};
      }
      if(input.action==='ack'&&!row.ready) throw new WorkspaceError('HANDOFF_NOT_READY',409);
      if(input.action!=='ack'&&input.action!=='cancel') throw new WorkspaceError('HANDOFF_INPUT_INVALID');
      const deleted=await client.query(`DELETE FROM ${table} WHERE ${predicate}`,args);
      if(!deleted.rowCount) unavailable();
      return {state:'CLOSED'};
    });
  }

  async function sweep(){
    // Only the existing authenticated cron invokes this method. SKIP LOCKED permits overlapping ticks.
    return withClient(async client=>{
      // Old databases have no handoffs to expire while the additive migration rolls out.
      // Other catalog or deletion errors remain visible to the recovery scheduler.
      const catalog=await client.query('SELECT to_regclass($1) IS NOT NULL AS installed',[table]);
      if(!catalog.rows[0].installed) return {durable:true,checked:0,results:[],state:'SCHEMA_PENDING'};
      const result=await client.query(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table}
        WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT 1000 FOR UPDATE SKIP LOCKED)`);
      return {durable:true,checked:result.rowCount,results:[]};
    });
  }
  return {execute:(session,input)=>input.action==='create'?create(session,input):processExistingHandoff(session,input),sweep};
}
