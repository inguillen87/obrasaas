import test from 'node:test';
import assert from 'node:assert/strict';
import {employeeIntakeFixture} from './fixtures/employee-intake-memory.mjs';
import {employeeIntakeAcceptedPermissions,resolveEmployeeIntakeAuthority,employeeIntakeOutcome,readEmployeeIntake} from '../src/lib/meta-employee-intake.mjs';
import {customerJobTransaction,customerOutboundId} from '../src/lib/meta-customer-outbound.mjs';
import {encryptCustomerSecret,decryptCustomerSecret} from '../src/lib/meta-customer-credentials.mjs';
import {digest} from '../src/lib/workspace-policy.mjs';
import {createMetaKycOutbound} from '../src/lib/meta-kyc-outbound.mjs';
import {metaCustomerContentDigest} from '../src/lib/meta-customer-callback.mjs';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {planEmployeeIntakeConversation} from '../src/lib/meta-kyc-conversation.mjs';
import {decodeSignedCustomerEvent} from '../src/lib/meta-customer-processing.mjs';

const admittedGuidanceFixture=async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),saved=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:false},confirmed:true})),worker=f.workers.get(saved.workerId);
 await f.store.save(f.session,f.command('ASSIGN_EXISTING',{workerId:worker.id,revision:worker.revision,membershipId:'person-member',reason:'Asignación sintética revisada'}));
 // A closed attempt marker supplies no authority to the generic intake reply.
 worker.metadata.participant.kycChatChallenge={version:1,id:'kyc_chat_'+'1'.repeat(32),status:'CANCELLED'};
 return {f,worker};
};
const assertAdmittedGuidance=reply=>{
 assert.equal(reply.type,'interactive');assert.match(reply.body,/Tu ficha está registrada/);assert.equal(reply.body.split('\n')[1],'https://obrasaas.com/cuenta?seccion=identidad#participant-title');assert.deepEqual(reply.sections.flatMap(section=>section.rows.map(row=>row.title)),['Abrir mi cuenta','Consultar identidad']);
 assert.doesNotMatch(reply.body,/identidad (?:está |fue )?aprobada|permisos habilitados|(?:IDENTIDAD|VINCULAR) [A-Za-z0-9_-]{43}/);
};
async function priorAdmittedPlanner(){
 const moduleUrl=new URL('../src/lib/meta-kyc-conversation.mjs',import.meta.url),source=await readFile(moduleUrl,'utf8'),pattern=/ADMITTED:'[^']*'/g;
 assert.equal([...source.matchAll(pattern)].length,1);
 const menu="if(['ADMITTED','JOB','CONFIRM'].includes(state.step)){";assert.equal(source.split(menu).length,2);
 const mutant=source.replace(pattern,"ADMITTED:'Tu ficha ya está registrada. Consultá el próximo paso en tu cuenta de ObraSaaS. La identidad y los permisos se revisan por separado.'").replace(menu,"if(state.step==='ADMITTED')return {state,reply:intakeText(descriptions.ADMITTED)};\n "+menu).replace(/from (['"])(\.\.?\/[^'"]+)\1/g,(_all,_quote,relative)=>'from '+JSON.stringify(new URL(relative,moduleUrl).href));
 return (await import('data:text/javascript;base64,'+Buffer.from(mutant).toString('base64'))).planEmployeeIntakeConversation;
}

test('registered own participation receives concrete guidance through the real bridge and reserved outbox without identity or permission changes',async()=>{
 const {f,worker}=await admittedGuidanceFixture(),before={worker:structuredClone(worker),audits:structuredClone([...f.audits]),providers:f.controls.providerCalls};
 assert.equal(worker.metadata.participant.status,'ACTIVE');assert.equal(worker.metadata.participant.kyc.status,'NOT_SUBMITTED');
 for(const body of ['HOLA','AYUDA','ESTADO','MENU']){
  const sends=f.controls.sends,outboundCount=f.outbounds.size,{context,result}=await f.execute(body),out=f.outbounds.get(customerOutboundId(context.eventId));
  assertAdmittedGuidance(result.reply);assert.equal(result.businessApplied,false);assert.equal(result.identityStatus,'LIMITED_PARTICIPANT_INTAKE');assert.equal(f.controls.sends,sends+1);assert.equal(f.outbounds.size,outboundCount+1);assert.equal(out.outcome.state,'SENT');
  const request=JSON.parse(decryptCustomerSecret(out.payload.encryptedPayload,{organizationId:f.connection.organizationId,projectId:f.connection.projectId,purpose:'outbound',resourceId:out.id},f.environment));
  const inbound=decodeSignedCustomerEvent(f.events.get(context.eventId),f.connection,f.environment);assert.equal(request.channelPurpose,'EMPLOYEE_INTAKE');assert.deepEqual(request.message,result.reply);assert.equal(request.to,inbound.value.from);assert.equal(request.replyTo,inbound.value.id);
  const stored=structuredClone(out);assert.deepEqual(await f.bridge.execute(context),result);assert.equal((await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'})).replayed,true);assert.equal(f.controls.sends,sends+1);assert.deepEqual(out,stored);
 }
 assert.deepEqual(f.workers.get(worker.id),before.worker);assert.deepEqual([...f.audits],before.audits);assert.equal(f.controls.providerCalls,before.providers);
});

test('the prior ADMITTED emitter fails the guidance control while its sealed historical reply and outbox remain replayable',async()=>{
 const {f,worker}=await admittedGuidanceFixture(),prior=await priorAdmittedPlanner(),context=f.receive('HOLA'),legacyReply=prior({message:{type:'text',text:{body:'HOLA'}},state:f.state(),eventId:context.eventId}).reply;
 assert.throws(()=>assertAdmittedGuidance(legacyReply),{code:'ERR_ASSERTION'});
 const before=structuredClone(worker);
 // Construct a sealed historical fixture from the prior emitter's real bytes.
 // The current bridge/outbound still perform their complete current authority.
 f.controls.afterDispatchWrite=async event=>{
  assert.equal(event.id,context.eventId);const dispatch=event.payload.employeeIntakeDispatch,aad={organizationId:f.connection.organizationId,projectId:f.connection.projectId,purpose:'employee-intake-dispatch',resourceId:event.id},recorded=JSON.parse(decryptCustomerSecret(dispatch.encryptedResult,aad,f.environment));
  recorded.reply=legacyReply;dispatch.replyDigest=digest(legacyReply);dispatch.encryptedResult=encryptCustomerSecret(JSON.stringify(recorded),aad,f.environment);
 };
 const current=await f.bridge.execute(context);f.controls.afterDispatchWrite=null;assertAdmittedGuidance(current.reply);
 const sealed=structuredClone(f.events.get(context.eventId).payload),legacy=await f.bridge.execute(context);assert.deepEqual(legacy.reply,legacyReply);
 const sends=f.controls.sends;await f.outbound.send(context,legacy.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(f.controls.sends,sends+1);const out=structuredClone(f.outbounds.get(customerOutboundId(context.eventId)));
 await assert.rejects(f.outbound.send(context,current.reply,{purpose:'EMPLOYEE_INTAKE'}),{code:'EMPLOYEE_INTAKE_INTEGRITY'});
 assert.deepEqual(await f.bridge.execute(context),legacy);assert.equal((await f.outbound.send(context,legacy.reply,{purpose:'EMPLOYEE_INTAKE'})).replayed,true);assert.equal(f.controls.sends,sends+1);assert.deepEqual(f.events.get(context.eventId).payload,sealed);assert.deepEqual(f.outbounds.get(customerOutboundId(context.eventId)),out);assert.deepEqual(f.workers.get(worker.id),before);
});

test('registered guidance cannot reserve or send under a crossed project channel digest or lease',async()=>{
 for(const patch of [{projectId:'other-project'},{channelId:'other-channel'},{payloadDigest:'b'.repeat(64)},{leaseToken:randomUUID()}]){
  const {f,worker}=await admittedGuidanceFixture(),context=f.receive('HOLA'),wrong={...context,...patch},reply=planEmployeeIntakeConversation({message:{type:'text',text:{body:'HOLA'}},state:f.state(),eventId:context.eventId}).reply,before={worker:structuredClone(worker),events:structuredClone([...f.events]),audits:structuredClone([...f.audits]),outbounds:structuredClone([...f.outbounds]),sends:f.controls.sends,providers:f.controls.providerCalls};
  await assert.rejects(f.bridge.execute(wrong),{code:'META_CUSTOMER_INBOX_LEASE_CHANGED'});await assert.rejects(f.outbound.send(wrong,reply,{purpose:'EMPLOYEE_INTAKE'}),{code:'META_CUSTOMER_INBOX_LEASE_CHANGED'});
  assert.deepEqual(f.workers.get(worker.id),before.worker);assert.deepEqual([...f.events],before.events);assert.deepEqual([...f.audits],before.audits);assert.deepEqual([...f.outbounds],before.outbounds);assert.equal(f.controls.sends,before.sends);assert.equal(f.controls.providerCalls,before.providers);
 }
});

test('registered guidance with lost provider ACK preserves its reservation and recovers without a second send',async()=>{
 const {f,worker}=await admittedGuidanceFixture(),context=f.receive('HOLA'),result=await f.bridge.execute(context),before=structuredClone(worker),sends=f.controls.sends;assertAdmittedGuidance(result.reply);f.controls.loseSendAck=true;
 const uncertain=await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(uncertain.state,'SEND_UNKNOWN');assert.equal(f.controls.sends,sends+1);const out=structuredClone(f.outbounds.get(customerOutboundId(context.eventId)));f.controls.loseSendAck=false;
 assert.deepEqual(await f.bridge.execute(context),result);const observed=await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(observed.replayed,true);assert.equal(observed.state,'SEND_UNKNOWN');assert.equal(f.controls.sends,sends+1);assert.deepEqual(f.outbounds.get(customerOutboundId(context.eventId)),out);assert.deepEqual(f.workers.get(worker.id),before);
});

test('OFF is explicit and an unknown HOLA cannot create a person, actor or send',async()=>{
 const f=employeeIntakeFixture();await assert.rejects(f.execute('HOLA'),{code:'EMPLOYEE_INTAKE_DISABLED'});assert.equal(f.controls.sends,0);assert.equal(f.workers.size,0);assert.equal(f.audits.size,0);
});
test('signed conversation consent is encrypted, retains original envelope and grants no office or field authority',async()=>{
 const f=employeeIntakeFixture();const s=await f.submit();assert.equal(s.status,'WAITING_RESPONSIBLE');assert.equal(s.job,'OWNER');assert.equal(s.consent,true);assert.equal(f.controls.sends,6);assert.equal(f.workers.size,0);
 const anchor=f.events.get(s.applicationId),before={encryptedPayload:anchor.payload.encryptedPayload,encryptedProof:anchor.payload.encryptedProof,payloadDigest:anchor.payload.payloadDigest};
 const text=JSON.stringify([...f.events]);for(const value of ['Persona Sintética','person@example.invalid','15550001001'])assert.equal(text.includes(value),false,value);
 const inbox=await f.read();assert.equal(inbox.records.length,1);assert.equal(inbox.records[0].phone,'+15550001001');assert.equal(inbox.records[0].workerId,null);assert.equal(f.controls.providerCalls,0);
 assert.deepEqual({encryptedPayload:anchor.payload.encryptedPayload,encryptedProof:anchor.payload.encryptedProof,payloadDigest:anchor.payload.payloadDigest},before);
});
test('human admission reuses ADD_PERSON in destination B with canonical receipt, reviewed permissions and no automatic identity',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:true},confirmed:true});
 const saved=await f.store.save(f.session,input);assert.equal(saved.state,'RECORDED');assert.equal(saved.permissionsGranted,false);assert.match(saved.personReceiptId,/^site_/);assert.equal(f.workers.size,1);
 const w=f.workers.get(saved.workerId);assert.equal(w.projectId,f.target.id);assert.equal(w.metadata.siteRegister.job,'WORKER');assert.equal(w.metadata.siteRegister.identityStatus,'UNVERIFIED');assert.equal(w.metadata.participant,undefined);assert.equal(w.metadata.employeeIntakeAdmission.email,'person@example.invalid');
 assert.deepEqual(await employeeIntakeAcceptedPermissions({query:f.query},w,{organizationId:f.member.organizationId,projectId:f.target.id}),{attendance:false,report:true});assert.deepEqual(await f.store.save(f.session,input),saved);assert.equal(f.workers.size,1);assert.equal(f.controls.providerCalls,0);
 assert.equal((await f.store.status(f.session,{projectId:f.target.id,scope:f.scope,operationId:input.operationId})).receiptId,saved.receiptId);
});
test('lost committed admission ACK recovers the exact receipt without another ADD_PERSON or provider call',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:false},confirmed:true});f.controls.loseCommit=true;
 await assert.rejects(f.store.save(f.session,input),/COMMITTED_RESPONSE_LOST/);assert.equal(f.workers.size,1);const recovered=await f.store.status(f.session,{projectId:f.target.id,scope:f.scope,operationId:input.operationId});assert.equal(recovered.state,'RECORDED');assert.equal(f.workers.size,1);assert.equal(f.controls.providerCalls,0);
});
test('same actor exact stale CAS is a durable terminal receipt, not false saved or unresolvable unknown',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision-1,job:'WORKER',permissions:{attendance:true,report:true},confirmed:true});
 const r=await f.store.save(f.session,input);assert.equal(r.state,'REJECTED');assert.equal(r.saved,false);assert.equal(r.phase,'PRE_RECORD');assert.equal(r.permissionsGranted,false);assert.equal(f.workers.size,0);assert.deepEqual(await f.store.status(f.session,{projectId:f.target.id,scope:f.scope,operationId:input.operationId}),r);
});
test('deactivated intake denies admission but permits a current administrator to reject its exact durable request',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit();await f.configure(false);
 await assert.rejects(f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:true,report:true},confirmed:true})),{code:'EMPLOYEE_INTAKE_DISABLED'});
 const r=await f.store.save(f.session,f.command('REJECT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,reason:'Solicitud revisada y rechazada'}));assert.equal(r.state,'RECORDED');assert.equal(f.state().status,'REJECTED');assert.equal(f.workers.size,0);
});
test('challenge, binding and image messages stay outside guest authority after a request',async()=>{
 const f=employeeIntakeFixture();await f.submit();for(const message of ['IDENTIDAD synthetic-code','VINCULAR synthetic-code',{type:'image',image:{id:'150000011',mime_type:'image/png'}}]){const c=f.receive(message);assert.equal(await customerJobTransaction(f.connect,client=>resolveEmployeeIntakeAuthority(client,c,{environment:f.environment})),null);}assert.equal(f.workers.size,0);
});
test('same-second free text and exact choice require a reply to the confirmed preceding prompt',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');await f.execute('Ambiguous name',{reply:false,timestamp:f.state().lastMessageTimestamp});assert.equal(f.state().step,'NAME');await f.execute('Persona Sintética');const s=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':0'}}},{reply:false});assert.equal(f.state().step,'JOB');assert.equal(f.state().consent,false);
});
const currentPrompt=f=>f.outbounds.get(customerOutboundId(f.state().lastEventId));
const freshTimestamp=f=>Math.max(f.state().lastMessageTimestamp,Math.floor(Date.parse(currentPrompt(f).outcome.completedAt)/1000))+1;
test('fresh signed plain name and email fill only unverified drafts, explicit choices and human admission still required',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');await f.execute('Persona Sintética',{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'JOB');assert.equal(f.state().name,'Persona Sintética');await f.choose('WORKER');await f.execute('Person@example.invalid',{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'CONFIRM');assert.equal(f.state().email,'person@example.invalid');assert.equal(f.state().consent,false);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
 const s=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':0'}}},{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'CONFIRM');assert.equal(f.state().consent,false);await f.choose('CONFIRM');assert.equal(f.state().step,'WAITING_RESPONSIBLE');assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
});
for(const context of [{id:'wamid.Wrong'}, {}, null, {id:''}, {id:1}])test('present incorrect or malformed context cannot use plain-text fallback '+JSON.stringify(context),async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');await f.execute({type:'text',text:{body:'Persona Sintética'},context},{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'NAME');assert.equal(f.state().name,null);assert.equal(f.workers.size,0);
});
for(const [name,change] of [
 ['unknown send',p=>{p.outcome.state='SEND_UNKNOWN';}],['rejected send',p=>{p.outcome.state='REJECTED';}],['failed status',p=>{p.outcome.providerStatus='failed';}],['deleted status',p=>{p.outcome.providerStatus='deleted';}],['missing send time',p=>{delete p.outcome.completedAt;p.outcome.state='STATUS_OBSERVED';}],['invalid send time',p=>{p.outcome.completedAt='invalid';}],['send time after inbound',p=>{p.outcome.completedAt=new Date(Date.now()+60000).toISOString();}],['wrong application',p=>{p.payload.applicationId='other';}],['wrong channel',p=>{p.payload.channelId='other';}],['wrong organization',p=>{p.payload.organizationId='other';}],['wrong preceding event',p=>{p.payload.eventId='other';}],['non-intake reservation',p=>{p.payload.employeeIntake=false;}]
])test(name+' denies plain draft advancement',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');const timestamp=freshTimestamp(f);change(currentPrompt(f));await f.execute('Persona Sintética',{reply:false,timestamp});assert.equal(f.state().step,'NAME');assert.equal(f.state().name,null);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
});
for(const field of ['channelPurpose','applicationId','organizationId','channelId','to','eventId'])test('sealed prompt '+field+' mismatch denies plain draft advancement',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');const p=currentPrompt(f),aad={organizationId:f.connection.organizationId,projectId:f.connection.projectId,purpose:'outbound',resourceId:p.id},prepared=JSON.parse(decryptCustomerSecret(p.payload.encryptedPayload,aad,f.environment));prepared[field]='other';p.payload.encryptedPayload=encryptCustomerSecret(JSON.stringify(prepared),aad,f.environment);p.payload.requestDigest=digest(prepared);await f.execute('Persona Sintética',{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'NAME');assert.equal(f.workers.size,0);
});
test('corrupt sealed prompt rolls back draft and does not send or grant',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');const p=currentPrompt(f),timestamp=freshTimestamp(f),before=f.state();p.payload.requestDigest='0'.repeat(64);await assert.rejects(f.execute('Persona Sintética',{reply:false,timestamp}),{code:'EMPLOYEE_INTAKE_INTEGRITY'});assert.deepEqual(f.state(),before);assert.equal(f.controls.sends,2);assert.equal(f.workers.size,0);
});
test('concurrent fresh draft texts and source replay cannot skip role selection or duplicate a transition',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');const timestamp=freshTimestamp(f),a=f.receive('Persona Uno',{reply:false,timestamp}),b=f.receive('Persona Dos',{reply:false,timestamp});const first=await Promise.all([f.bridge.execute(a),f.bridge.execute(b)]);assert.equal(f.state().step,'JOB');assert.equal(f.state().name,'Persona Uno');assert.equal(f.state().consent,false);const before=f.state();assert.deepEqual(await f.bridge.execute(a),first[0]);assert.deepEqual(f.state(),before);assert.equal(f.workers.size,0);
});
test('unconfirmed outbound prompt cannot collect a name and an unknown send is never sent again',async()=>{
 const f=employeeIntakeFixture();await f.configure();f.controls.loseSendAck=true;const {context,result}=await f.execute('HOLA');assert.equal(f.controls.sends,1);const replay=await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(replay.state,'SEND_UNKNOWN');assert.equal(f.controls.sends,1);await f.execute('Persona Sintética');assert.equal(f.state().step,'NAME');
});
test('duplicate signed delivery and concurrent HOLA keep one application and one outbound per source receipt',async()=>{
 const f=employeeIntakeFixture();await f.configure();const c=f.receive('HOLA');const results=await Promise.all([f.bridge.execute(c),f.bridge.execute(c)]);assert.deepEqual(results[0],results[1]);assert.equal(f.state().revision,1);await Promise.all(results.map(r=>f.outbound.send(c,r.reply,{purpose:'EMPLOYEE_INTAKE'})));assert.equal(f.controls.sends,1);assert.equal(f.outbounds.size,1);
 const another=f.receive('HOLA');await f.bridge.execute(another);assert.equal([...f.events.values()].filter(e=>e.payload.employeeIntake).length,1);
});
for(const [name,mutate,code] of [
 ['pilot',f=>{f.connection.metadata.developmentPilot={version:1};},'EMPLOYEE_INTAKE_REVOKED'],
 ['suspended corporate mode',f=>{f.controls.mode='SUSPENDED';},'EMPLOYEE_INTAKE_REVOKED'],
 ['assignment revoked',f=>{f.controls.assignment=false;},'EMPLOYEE_INTAKE_REVOKED'],
 ['issuer membership revoked',f=>{f.controls.issuerActive=false;},'EMPLOYEE_INTAKE_REVOKED'],
 ['issuer role changed',f=>{f.controls.issuerRole='DIRECTOR';},'EMPLOYEE_INTAKE_REVOKED'],
 ['issuer role A-B-A with unchanged revision',f=>{f.audits.set('role_change_a',{id:'role_change_a',organizationId:f.project.organizationId,actorId:f.member.actorId,entityType:'TenantMembership',entityId:f.member.membershipId,action:'participant.operation.recorded',metadata:{version:1,kind:'OFFICE_ROLE_CHANGED',before:'ADMIN',after:'DIRECTOR'}});f.audits.set('role_change_b',{id:'role_change_b',organizationId:f.project.organizationId,actorId:f.member.actorId,entityType:'TenantMembership',entityId:f.member.membershipId,action:'participant.operation.recorded',metadata:{version:1,kind:'OFFICE_ROLE_CHANGED',before:'DIRECTOR',after:'ADMIN'}});},'EMPLOYEE_INTAKE_REVOKED'],
 ['grant changed',f=>{f.connection.metadata.customerSignupId='different-synthetic';},'EMPLOYEE_INTAKE_REVOKED'],
 ['channel inactive',f=>{f.connection.enabled=false;},'EMPLOYEE_INTAKE_REVOKED']
])test(name+' denies a fresh inbound and outbound after reservation without provider I/O',async()=>{
 const f=employeeIntakeFixture();await f.configure();const c=f.receive('HOLA'),r=await f.bridge.execute(c);const out=createMetaKycOutbound({connect:f.connect,provider:{sendReply:async()=>{f.controls.sends++;return {messageId:'wamid.SyntheticForbidden'};}},environment:f.environment,afterReserve:async()=>mutate(f)});await assert.rejects(out.send(c,r.reply,{purpose:'EMPLOYEE_INTAKE'}),{code});assert.equal(f.controls.sends,0);await assert.rejects(f.execute('HOLA'),{code});assert.equal(f.workers.size,0);
});
test('lease, signed proof and original routing revisions are checked before a guest state is written',async()=>{
 for(const mutation of ['lease','proof','routing']){const f=employeeIntakeFixture();await f.configure();const c=f.receive('HOLA',{lease:mutation!=='lease',proof:mutation!=='proof'});if(mutation==='routing')f.controls.ownerRevision++;await assert.rejects(f.bridge.execute(c));assert.equal([...f.events.values()].some(e=>e.payload.employeeIntake),false);assert.equal(f.controls.sends,0);}
});
test('cross-tenant, actor, scope, connection and sender references cannot be adopted as authority',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),payload={applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:false},confirmed:true};
 await assert.rejects(f.store.save({...f.session,userId:'user_Other'},f.command('ADMIT_EMPLOYEE_INTAKE',payload)),{code:'WORKSPACE_CONTEXT_CHANGED'});
 await assert.rejects(f.store.save(f.session,{...f.command('ADMIT_EMPLOYEE_INTAKE',payload),scope:'b'.repeat(64)}),{code:'WORKSPACE_CONTEXT_CHANGED'});
 await assert.rejects(f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{...payload,connectionId:'other-connection'})),{code:'EMPLOYEE_INTAKE_REVOKED'});
 assert.deepEqual(await customerJobTransaction(f.connect,c=>readEmployeeIntake(c,{...f.member,organizationId:'other-company'},f.target.id,f.environment)),{available:false,records:[],nextCursor:null});
 assert.equal(await customerJobTransaction(f.connect,c=>readEmployeeIntake(c,{...f.member,role:'EMPLOYEE'},f.target.id,f.environment)),null);
 const other=f.receive('ESTADO',{sender:'15550001002'});assert.equal(await f.bridge.execute(other),null);assert.equal(f.workers.size,0);
});
test('conversation expiry is fixed and cancelled intake does not produce an inbox request',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');const expiry=f.state().expiresAt;f.now.setTime(f.now.getTime()+30000);await f.execute('Persona Sintética');assert.equal(f.state().expiresAt,expiry);f.now.setTime(Date.parse(expiry)+1);await assert.rejects(f.execute('ESTADO'),{code:'EMPLOYEE_INTAKE_EXPIRED'});
 const c=employeeIntakeFixture();await c.configure();await c.execute('HOLA');await c.execute('CANCELAR');assert.equal(c.state().consent,false);assert.equal((await c.read()).records.length,0);
});
test('concurrent responsible decisions serialize; the second exact operation is terminal with no second person',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),p={applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:true,report:false},confirmed:true};const outcomes=await Promise.all([f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',p)),f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',p))]);assert.deepEqual(outcomes.map(r=>r.state).sort(),['RECORDED','REJECTED']);assert.equal(f.workers.size,1);assert.equal(f.controls.providerCalls,0);
});
test('receipt metadata and reviewed permission corruption fail closed',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:true},confirmed:true}),r=await f.store.save(f.session,input),a=f.audits.get(r.receiptId),w=f.workers.get(r.workerId);
 w.metadata.employeeIntakeAdmission.permissions.attendance=true;await assert.rejects(employeeIntakeAcceptedPermissions({query:f.query},w,{organizationId:f.member.organizationId,projectId:f.target.id}),{code:'EMPLOYEE_INTAKE_INTEGRITY'});
 assert.throws(()=>employeeIntakeOutcome({...a,metadata:{...a.metadata,state:'APPROVED'}},f.scope,input.operationId),{code:'EMPLOYEE_INTAKE_INTEGRITY'});assert.equal(a.metadata.requestDigest,metaCustomerContentDigest(input));
});

for(const action of ['CONFIGURE_EMPLOYEE_INTAKE','ADMIT_EMPLOYEE_INTAKE','REJECT_EMPLOYEE_INTAKE'])test(action+' replays identical canonical values with reordered JSON keys but rejects a changed value',async()=>{
 const f=employeeIntakeFixture(),s=action==='CONFIGURE_EMPLOYEE_INTAKE'?null:await f.submit();
 const payload=action==='CONFIGURE_EMPLOYEE_INTAKE'?{expectedRevision:0,enabled:true,confirmed:true}:action==='ADMIT_EMPLOYEE_INTAKE'?{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:true,report:false},confirmed:true}:{applicationId:s.applicationId,expectedRevision:s.revision,reason:'Decisión sintética explícita'};
 const input=f.command(action,payload),first=await f.store.save(f.session,input),before={workers:structuredClone([...f.workers]),audits:structuredClone([...f.audits]),events:structuredClone([...f.events]),metadata:structuredClone(f.connection.metadata)};
 const reordered=Object.fromEntries(Object.entries(input).reverse());reordered.payload=Object.fromEntries(Object.entries(input.payload).reverse());if(reordered.payload.permissions)reordered.payload.permissions=Object.fromEntries(Object.entries(reordered.payload.permissions).reverse());
 assert.deepEqual(await f.store.save(f.session,reordered),first);assert.deepEqual({workers:[...f.workers],audits:[...f.audits],events:[...f.events],metadata:f.connection.metadata},before);
 const changed=action==='CONFIGURE_EMPLOYEE_INTAKE'?{...reordered.payload,enabled:false}:action==='ADMIT_EMPLOYEE_INTAKE'?{...reordered.payload,permissions:{attendance:true,report:true}}:{...reordered.payload,reason:'Otro motivo sintético explícito'};
 await assert.rejects(f.store.save(f.session,{...reordered,payload:changed}),{code:'PARTICIPANT_OPERATION_CONFLICT'});assert.deepEqual({workers:[...f.workers],audits:[...f.audits],events:[...f.events],metadata:f.connection.metadata},before);assert.equal(f.controls.providerCalls,0);
});

for(const stage of ['draft','consent'])for(const interval of ['during-dispatch-update','after-dispatch-update'])test('DB-clock lease expiry '+interval+' rolls back '+stage+' and adds no dispatch',async()=>{
 const f=employeeIntakeFixture();await f.configure();let message='HOLA';
 if(stage==='consent'){await f.execute('HOLA');await f.choose('JOIN_WORKSITE');await f.execute('Persona Sintética');await f.choose('WORKER');await f.execute('person@example.invalid');const s=f.state();message={type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':'+s.choices.findIndex(row=>row.value==='CONFIRM')}}};}
 const input=f.receive(message),before={events:structuredClone([...f.events]),audits:structuredClone([...f.audits]),workers:structuredClone([...f.workers]),outbounds:structuredClone([...f.outbounds])},sent=f.controls.sends;
 f.controls[interval==='during-dispatch-update'?'beforeDispatchWrite':'afterDispatchWrite']=async event=>{assert.equal(event.id,input.eventId);f.now.setTime(event.leaseExpiresAt.getTime()+1);};
 await assert.rejects(f.bridge.execute(input),{code:'META_CUSTOMER_INBOX_LEASE_CHANGED'});
 assert.deepEqual({events:[...f.events],audits:[...f.audits],workers:[...f.workers],outbounds:[...f.outbounds]},before);assert.equal(f.controls.sends,sent);assert.equal(f.controls.providerCalls,0);if(stage==='consent'){assert.equal(f.state().status,'CONFIRM');assert.equal(f.state().consent,false);}else assert.equal(f.state(),undefined);
});

for(const deadline of ['policy-grant','reply-window'])test('fresh DB-clock '+deadline+' expiry after final dispatch write rolls back private state and dispatch',async()=>{
 const f=employeeIntakeFixture();if(deadline==='policy-grant')f.connection.metadata.customerVerification.expiresAt=new Date(f.now.getTime()+61000).toISOString();await f.configure();
 const input=f.receive('HOLA',deadline==='reply-window'?{timestamp:Math.floor((f.now.getTime()-24*60*60*1000+1500)/1000)}:{}),before={events:structuredClone([...f.events]),audits:structuredClone([...f.audits]),workers:structuredClone([...f.workers]),outbounds:structuredClone([...f.outbounds])};
 f.controls.afterDispatchWrite=async event=>{assert.equal(event.id,input.eventId);f.now.setTime(f.now.getTime()+2000);};
 await assert.rejects(f.bridge.execute(input),{code:deadline==='policy-grant'?'EMPLOYEE_INTAKE_REVOKED':'META_CUSTOMER_REPLY_WINDOW_CLOSED'});
 assert.deepEqual({events:[...f.events],audits:[...f.audits],workers:[...f.workers],outbounds:[...f.outbounds]},before);assert.equal(f.state(),undefined);assert.equal(f.controls.sends,0);assert.equal(f.controls.providerCalls,0);
});

for(const stage of ['draft','consent'])for(const deadline of ['policy-grant','reply-window'])test(deadline+' expiry during final issuer-policy read rolls back '+stage+' and dispatch',async()=>{
 const f=employeeIntakeFixture();if(deadline==='policy-grant')f.connection.metadata.customerVerification.expiresAt=new Date(f.now.getTime()+61000).toISOString();await f.configure();
 const options=deadline==='reply-window'?{timestamp:Math.floor((f.now.getTime()-24*60*60*1000+1500)/1000)}:{};let message='HOLA';
 if(stage==='consent'){await f.execute('HOLA',options);let entry=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+entry.nonce+':'+entry.choices.findIndex(row=>row.value==='JOIN_WORKSITE')}}},options);await f.execute('Synthetic applicant',options);let s=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':'+s.choices.findIndex(row=>row.value==='WORKER')}}},options);await f.execute('person@example.invalid',options);s=f.state();message={type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':'+s.choices.findIndex(row=>row.value==='CONFIRM')}}};}
 const input=f.receive(message,options),before={events:structuredClone([...f.events]),audits:structuredClone([...f.audits]),workers:structuredClone([...f.workers]),outbounds:structuredClone([...f.outbounds])},sent=f.controls.sends;let barriers=0;
 f.controls.afterDispatchWrite=async event=>{assert.equal(event.id,input.eventId);assert.ok(event.payload.employeeIntakeDispatch);assert.equal(f.state().consent,stage==='consent');f.controls.beforeIssuerTrail=async()=>{barriers++;f.controls.beforeIssuerTrail=null;f.now.setTime(f.now.getTime()+2000);};};
 await assert.rejects(f.bridge.execute(input),{code:deadline==='policy-grant'?'EMPLOYEE_INTAKE_REVOKED':'META_CUSTOMER_REPLY_WINDOW_CLOSED'});assert.equal(barriers,1);
 assert.deepEqual({events:[...f.events],audits:[...f.audits],workers:[...f.workers],outbounds:[...f.outbounds]},before);assert.equal(f.controls.sends,sent);assert.equal(f.controls.providerCalls,0);if(stage==='consent'){assert.equal(f.state().status,'CONFIRM');assert.equal(f.state().consent,false);}else assert.equal(f.state(),undefined);
});
test('the final issuer-policy read may advance DB time while valid deadlines still commit exactly one dispatch',async()=>{
 const f=employeeIntakeFixture();f.connection.metadata.customerVerification.expiresAt=new Date(f.now.getTime()+65000).toISOString();await f.configure();const input=f.receive('HOLA');let barriers=0;
 f.controls.afterDispatchWrite=async()=>{f.controls.beforeIssuerTrail=async()=>{barriers++;f.controls.beforeIssuerTrail=null;f.now.setTime(f.now.getTime()+2000);};};
 const result=await f.bridge.execute(input);assert.equal(barriers,1);assert.equal(result.kind,'EMPLOYEE_INTAKE');assert.equal(f.state().revision,1);assert.equal(f.events.get(input.eventId).payload.employeeIntakeDispatch.applicationId,input.eventId);assert.equal(f.outbounds.size,0);assert.equal(f.controls.sends,0);assert.equal(f.controls.providerCalls,0);
});

test('an original sealed dispatch can replay only under its current source lease, without another send',async()=>{
 const f=employeeIntakeFixture();await f.configure();const {context}=await f.execute('HOLA'),event=f.events.get(context.eventId),payload=structuredClone(event.payload),sent=f.controls.sends;
 f.now.setTime(event.leaseExpiresAt.getTime()+1);await assert.rejects(f.bridge.execute(context),{code:'META_CUSTOMER_INBOX_LEASE_CHANGED'});assert.deepEqual(f.events.get(context.eventId).payload,payload);assert.equal(f.controls.sends,sent);assert.equal(f.controls.providerCalls,0);
});
test('only a new human HOLA restarts an expired incomplete draft, preserving its original signed event',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');const s=f.state(),original=structuredClone(f.events.get(s.applicationId).payload);f.now.setTime(Date.parse(s.expiresAt)+1);await assert.rejects(f.execute('Persona Sintética'),{code:'EMPLOYEE_INTAKE_EXPIRED'});const next=await f.execute('HOLA');assert.equal(next.result.kind,'EMPLOYEE_INTAKE');const old=f.events.get(s.applicationId);assert.equal(old.payload.employeeIntake.status,'CANCELLED');for(const key of ['encryptedPayload','encryptedProof','payloadDigest'])assert.equal(old.payload[key],original[key]);const current=f.events.get(next.context.eventId);assert.equal(current.payload.employeeIntake.status,'NAME');assert.notEqual(current.payload.employeeIntake.applicationId,s.applicationId);assert.equal((await f.read()).records.length,0);
});
test('current policy may restart only an incomplete draft, never an already consented pending request',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');const s=f.state();await f.configure();const next=await f.execute('HOLA');assert.equal(f.events.get(s.applicationId).payload.employeeIntake.status,'CANCELLED');assert.equal(f.events.get(next.context.eventId).payload.employeeIntake.status,'NAME');
 const pending=employeeIntakeFixture(),submitted=await pending.submit();await pending.configure();await assert.rejects(pending.execute('HOLA'),{code:'EMPLOYEE_INTAKE_REVOKED'});assert.equal(pending.state().applicationId,submitted.applicationId);assert.equal(pending.state().consent,true);
});
test('revocation or lease expiry during a provider await cannot commit a callback or resend the reserved reply',async()=>{
 for(const change of ['issuer','lease']){const f=employeeIntakeFixture();await f.configure();const c=f.receive('HOLA'),r=await f.bridge.execute(c),provider={async sendReply(){f.controls.sends++;if(change==='issuer')f.controls.issuerActive=false;else f.now.setTime(f.events.get(c.eventId).leaseExpiresAt.getTime()+1);return {messageId:'wamid.SyntheticSuspendedReply'};}};const outbound=createMetaKycOutbound({connect:f.connect,provider,environment:f.environment});await assert.rejects(outbound.send(c,r.reply,{purpose:'EMPLOYEE_INTAKE'}));assert.equal(f.controls.sends,1);assert.equal([...f.outbounds.values()][0].outcome.state,'SEND_STARTED');await assert.rejects(outbound.send(c,r.reply,{purpose:'EMPLOYEE_INTAKE'}));assert.equal(f.controls.sends,1);}
});
test('ADMITTED plus verified binding cedes every new operational message even after intake OFF, without granting FIELD authority',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:false,report:true},confirmed:true});await f.store.save(f.session,input);f.controls.bound=true;await f.configure(false);const sent=f.controls.sends;
 for(const message of ['HOLA','MENU','MENÚ','  menú  ','ESTADO','ENTRADA',{type:'interactive',interactive:{button_reply:{id:'field:entry'}}},{type:'audio',audio:{id:'150000011',mime_type:'audio/ogg'}}]){const c=f.receive(message);assert.equal(await f.bridge.execute(c),null);}
 assert.equal(f.state().status,'ADMITTED');assert.equal(f.workers.size,1);assert.equal(f.controls.sends,sent);assert.equal(f.controls.providerCalls,0);
 const original=f.events.get(s.lastEventId),context={eventId:original.id,projectId:original.projectId,channelId:f.connection.id,payloadDigest:original.payload.payloadDigest,leaseToken:original.leaseToken};await assert.rejects(f.bridge.execute(context),{code:'EMPLOYEE_INTAKE_DISABLED'});assert.equal(f.controls.sends,sent);
});
test('binding never converts an original sealed intake dispatch into an operational message or another send',async()=>{
 const f=employeeIntakeFixture();await f.configure();const {context,result}=await f.execute('HOLA');f.controls.bound=true;assert.deepEqual(await f.bridge.execute(context),result);const replay=await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(replay.replayed,true);assert.equal(f.controls.sends,1);assert.equal(f.workers.size,0);
});
test('same-second Meta timestamps advance only through the exact delivered prompt; an earlier timestamp is denied',async()=>{
 const f=employeeIntakeFixture();await f.configure();const timestamp=Math.floor(f.now.getTime()/1000);await f.execute('HOLA',{timestamp});const entry=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+entry.nonce+':'+entry.choices.findIndex(row=>row.value==='JOIN_WORKSITE')}}},{timestamp});await f.execute('Persona Sintética',{timestamp});assert.equal(f.state().step,'JOB');const s=f.state();await f.execute({type:'interactive',interactive:{list_reply:{id:'intake:'+s.nonce+':0'}}},{timestamp});assert.equal(f.state().step,'EMAIL');await assert.rejects(f.execute('person@example.invalid',{timestamp:timestamp-1}),{code:'EMPLOYEE_INTAKE_MESSAGE_OUT_OF_ORDER'});assert.equal(f.state().step,'EMAIL');
});
for(const permissions of [{attendance:true,report:false},{attendance:false,report:true},{attendance:false,report:false}])test('canonical ASSIGN_EXISTING and RESTORE_ACCESS preserve human reviewed intake permissions '+JSON.stringify(permissions),async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),admitted=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions,confirmed:true})),w=f.workers.get(admitted.workerId);
 const assigned=await f.store.save(f.session,f.command('ASSIGN_EXISTING',{workerId:w.id,revision:w.revision,membershipId:'person-member',reason:'Asignación sintética revisada'}));assert.deepEqual(assigned.participant.permissions,permissions);assert.equal(w.metadata.participant.kyc.status,'NOT_SUBMITTED');
 await f.store.save(f.session,f.command('REVOKE',{workerId:w.id,revision:w.revision,reason:'Revocación sintética explícita'}));assert.deepEqual(w.metadata.participant.permissions,{attendance:false,report:false});
 const restored=await f.store.save(f.session,f.command('RESTORE_ACCESS',{workerId:w.id,revision:w.revision,reason:'Restitución sintética revisada'}));assert.deepEqual(restored.participant.permissions,permissions);assert.equal(restored.participant.kyc.status,'NOT_SUBMITTED');
});
for(const path of ['ASSIGN_EXISTING','RESTORE_ACCESS'])for(const mutation of ['snapshot','actor','tenant','receipt','entityType','entityId','action'])test(path+' rejects corrupted or crossed intake authorization before participant write: '+mutation,async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),admitted=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:true,report:false},confirmed:true})),w=f.workers.get(admitted.workerId);
 if(path==='RESTORE_ACCESS')w.metadata.participant={version:1,status:'REVOKED',clerkUserId:'user_Person',permissions:{attendance:false,report:false},kyc:{version:1,status:'NOT_SUBMITTED'}};
 const a=f.audits.get(admitted.receiptId);if(mutation==='snapshot')w.metadata.employeeIntakeAdmission.permissions.report=true;if(mutation==='actor')a.actorId='other-actor';if(mutation==='tenant')a.organizationId='other-company';if(mutation==='receipt')a.metadata.personReceiptId='site_crossed';if(mutation==='entityType')a.entityType='Worker';if(mutation==='entityId')a.entityId='customer_webhook_'+'e'.repeat(64);if(mutation==='action')a.action='unrelated.operation';const before=structuredClone(w.metadata);
 const payload={workerId:w.id,revision:w.revision,reason:'Control sintético de autorización',...(path==='ASSIGN_EXISTING'?{membershipId:'person-member'}:{})};await assert.rejects(f.store.save(f.session,f.command(path,payload)),{code:'EMPLOYEE_INTAKE_INTEGRITY'});assert.deepEqual(f.workers.get(w.id).metadata,before);
});

test('failed canonical admission audit rolls back person, site receipt and encrypted consent state atomically',async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),before=structuredClone(f.events.get(s.applicationId).payload),auditIds=[...f.audits.keys()];f.controls.failIntakeAudit=true;
 await assert.rejects(f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions:{attendance:true,report:false},confirmed:true})),/SYNTHETIC_ADMISSION_AUDIT_FAILURE/);
 assert.equal(f.workers.size,0);assert.deepEqual([...f.audits.keys()],auditIds);assert.deepEqual(f.events.get(s.applicationId).payload,before);assert.equal(f.state().status,'WAITING_RESPONSIBLE');assert.equal(f.controls.providerCalls,0);
});
for(const permissions of [{attendance:true,report:false},{attendance:false,report:true},{attendance:false,report:false}])test('canonical accepted Clerk invitation preserves reviewed intake permissions '+JSON.stringify(permissions),async()=>{
 const f=employeeIntakeFixture(),s=await f.submit(),admitted=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:s.applicationId,expectedRevision:s.revision,job:'WORKER',permissions,confirmed:true})),w=f.workers.get(admitted.workerId),invitationId='invite_'+'a'.repeat(32);
 w.metadata.participant={version:1,status:'INVITED',clerkUserId:null,permissions:{attendance:false,report:false},invitation:{id:invitationId,email:'person@example.invalid',state:'SENT',providerId:'orginv_IntakeSynthetic',expiresAt:new Date(f.now.getTime()+86400000).toISOString()},kyc:{version:1,status:'NOT_SUBMITTED'}};
 const human={authenticated:true,verification:'clerk-production-jwt',userId:'user_Person',organizationId:f.session.organizationId,organizationRole:'org:member'};const accepted=await f.store.join(human,{invitationId,operationId:randomUUID()},{accept:true});assert.equal(accepted.joined,true);assert.deepEqual(f.workers.get(w.id).metadata.participant.permissions,permissions);assert.equal(f.workers.get(w.id).metadata.participant.kyc.status,'NOT_SUBMITTED');
});

const intakeAnchorState=(f,applicationId)=>JSON.parse(decryptCustomerSecret(f.events.get(applicationId).payload.employeeIntake.encryptedState,{organizationId:f.project.organizationId,projectId:f.project.id,purpose:'employee-intake',resourceId:applicationId},f.environment));
const intakeOriginalEnvelope=payload=>{const original={...payload};delete original.employeeIntake;return original;};

test('a signed pending-request withdrawal is discoverable after its draft deadline and removes only the private request from review',async()=>{
 const f=employeeIntakeFixture(),submitted=await f.submit(),anchor=f.events.get(submitted.applicationId),original=structuredClone(intakeOriginalEnvelope(anchor.payload)),connection=structuredClone(f.connection.metadata),audits=structuredClone([...f.audits]);
 const previous=f.outbounds.get(customerOutboundId(submitted.lastEventId)),request=JSON.parse(decryptCustomerSecret(previous.payload.encryptedPayload,{organizationId:f.connection.organizationId,projectId:f.project.id,purpose:'outbound',resourceId:previous.id},f.environment));
 assert.match(request.message.body,/Para retirar esta solicitud pendiente, escrib\u00ed CANCELAR/);assert.equal((await f.read()).records.length,1);
 f.now.setTime(Date.parse(submitted.expiresAt)+1000);
 const {result}=await f.execute(' cancelar ',{reply:false}),cancelled=intakeAnchorState(f,submitted.applicationId);
 assert.equal(cancelled.step,'CANCELLED');assert.equal(cancelled.status,'CANCELLED');assert.equal(cancelled.consent,false);assert.equal(cancelled.revision,submitted.revision+1);assert.equal(result.businessApplied,false);assert.match(result.reply.body,/Solicitud cancelada/);
 for(const key of ['applicationId','name','job','email','createdAt','expiresAt','submittedAt','confirmationEventId'])assert.deepEqual(cancelled[key],submitted[key],key);
 assert.deepEqual(intakeOriginalEnvelope(f.events.get(submitted.applicationId).payload),original);assert.equal((await f.read()).records.length,0);assert.equal(f.workers.size,0);assert.deepEqual([...f.audits],audits);assert.deepEqual(f.connection.metadata,connection);assert.equal(f.controls.providerCalls,0);
});

test('exact signed withdrawal replay recovers the same sealed result and outbox without another transition or send',async()=>{
 const f=employeeIntakeFixture(),submitted=await f.submit(),{context,result}=await f.execute('CANCELAR');
 const before={events:structuredClone([...f.events]),audits:structuredClone([...f.audits]),workers:structuredClone([...f.workers]),outbounds:structuredClone([...f.outbounds]),sends:f.controls.sends,state:intakeAnchorState(f,submitted.applicationId)};
 assert.deepEqual(await f.bridge.execute(context),result);const replay=await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'});assert.equal(replay.replayed,true);
 assert.deepEqual([...f.events],before.events);assert.deepEqual([...f.audits],before.audits);assert.deepEqual([...f.workers],before.workers);assert.deepEqual([...f.outbounds],before.outbounds);assert.equal(f.controls.sends,before.sends);assert.deepEqual(intakeAnchorState(f,submitted.applicationId),before.state);assert.equal(f.controls.providerCalls,0);
});

test('withdrawn requests cannot be admitted with either the old pending revision or the current cancelled revision',async()=>{
 const f=employeeIntakeFixture(),submitted=await f.submit();await f.execute('CANCELAR');const cancelled=intakeAnchorState(f,submitted.applicationId),original=structuredClone(f.events.get(submitted.applicationId).payload);
 for(const expectedRevision of [submitted.revision,cancelled.revision]){
  const input=f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:submitted.applicationId,expectedRevision,job:'WORKER',permissions:{attendance:true,report:true},confirmed:true}),result=await f.store.save(f.session,input);
  assert.equal(result.saved,false);assert.equal(result.state,'REJECTED');assert.equal(result.code,'EMPLOYEE_INTAKE_REVISION_CHANGED');assert.equal(result.permissionsGranted,false);assert.equal(result.workerId,null);assert.equal(result.personReceiptId,null);
  assert.deepEqual(await f.store.status(f.session,{projectId:f.target.id,scope:f.scope,operationId:input.operationId}),result);assert.deepEqual(f.events.get(submitted.applicationId).payload,original);
 }
 assert.equal(f.workers.size,0);assert.equal((await f.read()).records.length,0);assert.equal([...f.audits.values()].some(row=>row.action==='site.register.changed'),false);assert.equal(f.controls.providerCalls,0);
});

test('a new signed HOLA after withdrawal starts a separate unconsented draft without resurrecting the original request',async()=>{
 const f=employeeIntakeFixture(),submitted=await f.submit();await f.execute('CANCELAR');const withdrawn=structuredClone(f.events.get(submitted.applicationId).payload);
 const {context,result}=await f.execute('HOLA',{reply:false}),fresh=intakeAnchorState(f,context.eventId);
 assert.equal(result.kind,'EMPLOYEE_INTAKE');assert.notEqual(fresh.applicationId,submitted.applicationId);assert.equal(fresh.applicationId,context.eventId);assert.equal(fresh.status,'NAME');assert.equal(fresh.step,'NAME');assert.equal(fresh.consent,false);assert.equal(fresh.revision,1);
 for(const key of ['name','job','email'])assert.equal(fresh[key],null,key);
 assert.deepEqual(f.events.get(submitted.applicationId).payload,withdrawn);assert.equal((await f.read()).records.length,0);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
});

test('CANCELAR arriving after human admission preserves the admitted person and reviewed permissions instead of undoing admission',async()=>{
 const f=employeeIntakeFixture(),submitted=await f.submit(),saved=await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{applicationId:submitted.applicationId,expectedRevision:submitted.revision,job:'WORKER',permissions:{attendance:true,report:true},confirmed:true}));
 const before={worker:structuredClone(f.workers.get(saved.workerId)),state:intakeAnchorState(f,submitted.applicationId),audits:structuredClone([...f.audits]),connection:structuredClone(f.connection.metadata)},result=(await f.execute('CANCELAR')).result,after=intakeAnchorState(f,submitted.applicationId);
 assertAdmittedGuidance(result.reply);assert.doesNotMatch(result.reply.body,/Solicitud cancelada/);assert.equal(after.step,'ADMITTED');assert.equal(after.status,'ADMITTED');assert.equal(after.consent,true);assert.deepEqual(after.admission,before.state.admission);assert.deepEqual(f.workers.get(saved.workerId),before.worker);assert.deepEqual([...f.audits],before.audits);assert.deepEqual(f.connection.metadata,before.connection);assert.equal(result.businessApplied,false);
 assert.deepEqual(await employeeIntakeAcceptedPermissions({query:f.query},f.workers.get(saved.workerId),{organizationId:f.member.organizationId,projectId:f.target.id}),{attendance:true,report:true});assert.equal((await f.read()).records[0].status,'ADMITTED');assert.equal(f.workers.size,1);assert.equal(f.controls.providerCalls,0);
});


// UX414 regression proposal: whole-message greetings never fill NAME.
test('bounded greetings cannot become a name through either confirmed NAME text path',()=>{
 const state={version:1,step:'NAME',noticeVersion:'synthetic-notice',consent:false,name:null,job:null,email:null};
 for(const body of ['Hola!','hola buenas','¡Buen día!'])for(const confirmation of [{promptConfirmed:true},{draftTextConfirmed:true},{promptConfirmed:false,draftTextConfirmed:false}]){
  const before=structuredClone(state),plan=planEmployeeIntakeConversation({message:{type:'text',text:{body}},state,eventId:'synthetic-greeting-name',...confirmation});
  assert.deepEqual(state,before);assert.equal(plan.state.step,'NAME');assert.equal(plan.state.name,null);assert.equal(plan.state.job,null);assert.equal(plan.state.email,null);assert.equal(plan.state.consent,false);assert.match(plan.reply.body,/nombre y apellido/);
 }
 for(const body of ['Juan Pérez','hola Juan','Hola, soy Juan','Buen Díaz']){
  const plan=planEmployeeIntakeConversation({message:{type:'text',text:{body}},state,eventId:'synthetic-explicit-name',promptConfirmed:true});
  assert.equal(plan.state.step,'JOB');assert.equal(plan.state.name,body);assert.equal(plan.state.consent,false);assert.equal(plan.state.job,null);
 }
 for(const message of [{type:'interactive',interactive:{list_reply:{id:'intake:foreign:0',title:'Hola!'}}},{type:'image',image:{id:'synthetic-image'}}]){
  const plan=planEmployeeIntakeConversation({message,state,eventId:'synthetic-not-a-text-name',draftTextConfirmed:true});assert.equal(plan.state.step,'NAME');assert.equal(plan.state.name,null);assert.equal(plan.state.consent,false);
 }
});

test('the signed bridge retains an unverified NAME and expiry for greeting replies and fresh plain greetings',async()=>{
 for(const body of ['Hola!','hola buenas','¡Buen día!'])for(const fresh of [false,true]){
  const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');
  const before=f.state(),audits=structuredClone([...f.audits]);
  const exchange=await f.execute(body,fresh?{reply:false,timestamp:freshTimestamp(f)}:{}),after=f.state();
  assert.equal(after.applicationId,before.applicationId);assert.equal(after.step,'NAME');assert.equal(after.name,null);assert.equal(after.job,null);assert.equal(after.email,null);assert.equal(after.consent,false);assert.equal(after.expiresAt,before.expiresAt);assert.equal(after.createdAt,before.createdAt);assert.deepEqual([...f.audits],audits);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
  const sends=f.controls.sends,out=structuredClone(f.outbounds.get(customerOutboundId(exchange.context.eventId)));
  assert.deepEqual(await f.bridge.execute(exchange.context),exchange.result);assert.equal((await f.outbound.send(exchange.context,exchange.result.reply,{purpose:'EMPLOYEE_INTAKE'})).replayed,true);assert.equal(f.controls.sends,sends);assert.deepEqual(f.outbounds.get(customerOutboundId(exchange.context.eventId)),out);
  await f.execute('Juan Pérez',fresh?{reply:false,timestamp:freshTimestamp(f)}:{});assert.equal(f.state().step,'JOB');assert.equal(f.state().name,'Juan Pérez');assert.equal(f.state().consent,false);assert.equal(f.workers.size,0);
 }
});

test('a greeting never makes a stale or malformed NAME context valid',async()=>{
 const f=employeeIntakeFixture();await f.configure();await f.execute('HOLA');await f.choose('JOIN_WORKSITE');
 const oldPrompt=currentPrompt(f).outcome.messageId;await f.execute('Hola!');
 for(const context of [{id:oldPrompt},{id:'wamid.ForeignPrompt'},null,{}]){
  await f.execute({type:'text',text:{body:'Juan Pérez'},context},{reply:false,timestamp:freshTimestamp(f)});assert.equal(f.state().step,'NAME');assert.equal(f.state().name,null);assert.equal(f.state().consent,false);assert.equal(f.workers.size,0);
 }
 await f.execute('Juan Pérez');assert.equal(f.state().step,'JOB');assert.equal(f.state().consent,false);
});

test('a bounded signed welcome remains unprivileged and cannot resend an unknown greeting delivery',async()=>{
 const f=employeeIntakeFixture();await f.configure();f.controls.loseSendAck=true;
 const {context,result}=await f.execute('Hola!'),before=f.state();assert.equal(before.entryChoicePending,true);assert.equal(before.consent,false);assert.equal(before.name,null);assert.equal(f.controls.sends,1);
 assert.equal((await f.outbound.send(context,result.reply,{purpose:'EMPLOYEE_INTAKE'})).state,'SEND_UNKNOWN');assert.equal(f.controls.sends,1);
 await f.execute('Juan Pérez');assert.equal(f.state().entryChoicePending,true);assert.equal(f.state().name,null);assert.equal(f.state().consent,false);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
});

test('a bounded signed greeting restarts only an expired incomplete intake and preserves its source envelope',async()=>{
 const f=employeeIntakeFixture();await f.configure();const first=await f.execute('Hola!'),old=structuredClone(f.events.get(first.context.eventId).payload),expired=f.state();
 f.now.setTime(Date.parse(expired.expiresAt)+1);await assert.rejects(f.execute('Juan Pérez'),{code:'EMPLOYEE_INTAKE_EXPIRED'});
 const next=await f.execute('hola buenas'),fresh=intakeAnchorState(f,next.context.eventId);assert.equal(f.events.get(first.context.eventId).payload.employeeIntake.status,'CANCELLED');
 for(const key of ['encryptedPayload','encryptedProof','payloadDigest'])assert.equal(f.events.get(first.context.eventId).payload[key],old[key]);
 assert.notEqual(fresh.applicationId,expired.applicationId);assert.equal(fresh.step,'NAME');assert.equal(fresh.entryChoicePending,true);assert.equal(fresh.name,null);assert.equal(fresh.consent,false);assert.equal(f.workers.size,0);assert.equal(f.controls.providerCalls,0);
});

// Pilot feedback: a person typed «Enviar solicitud» instead of opening the list.
test('a typed option that matches the offered list counts only as an answer to that prompt',()=>{
 const typed=(state,body,confirmation={promptConfirmed:true})=>planEmployeeIntakeConversation({message:{type:'text',text:{body}},state,eventId:'synthetic-typed-'+state.step+'-'+body.length,...confirmation});
 const jobPrompt=typed({version:1,step:'JOB',noticeVersion:'synthetic-notice',consent:false,name:'Persona Sintética',job:null,email:null},'¿qué opciones hay?',{}).state;
 assert.equal(jobPrompt.step,'JOB');assert.ok(jobPrompt.choices.length>1);
 const chosen=jobPrompt.choices[1],email=typed(jobPrompt,'  '+chosen.title.toUpperCase()+' ').state;
 assert.equal(email.step,'EMAIL');assert.equal(email.job,chosen.value);assert.equal(email.consent,false);
 const confirm=typed(email,'persona@example.test').state;
 assert.equal(confirm.step,'CONFIRM');assert.equal(confirm.consent,false);assert.deepEqual(confirm.choices.map(choice=>choice.value),['CONFIRM','CANCEL']);
 for(const [body,confirmation] of [['Enviar solicitud',{}],['Enviar solicitud',{draftTextConfirmed:true}],['Enviar',{promptConfirmed:true}],['sí, enviar solicitud',{promptConfirmed:true}]]){
  const kept=typed(confirm,body,confirmation).state;assert.equal(kept.step,'CONFIRM');assert.equal(kept.consent,false);
 }
 const sent=typed(confirm,'enviar  solicitud').state;
 assert.equal(sent.step,'WAITING_RESPONSIBLE');assert.equal(sent.consent,true);assert.equal(sent.job,chosen.value);assert.equal(sent.email,'persona@example.test');
 const cancelled=typed(confirm,'Cancelar').state;assert.equal(cancelled.step,'CANCELLED');assert.equal(cancelled.consent,false);
});
