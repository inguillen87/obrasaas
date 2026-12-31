import test from 'node:test';
import assert from 'node:assert/strict';
import {ownCompanyRuntimeFixture} from './fixtures/own-company-runtime.mjs';
import {createMetaCustomerProvider} from '../src/lib/meta-customer-provider.mjs';
import {buildCustomerTemplate} from '../src/lib/meta-customer-templates.mjs';
import {createAttendanceNotice,createAttendanceNoticeJob,attendanceNoticeWindow,attendanceNoticeOutboundId,ATTENDANCE_NOTICE_TEMPLATE,ATTENDANCE_NOTICE_ACTION} from '../src/app/api/_ai/attendance-notice.mjs';
import {COMPANY_CHANNEL_SCHEMA_CONTRACT} from '../src/lib/company-channel-schema.mjs';
import {WorkspaceError,digest} from '../src/lib/workspace-policy.mjs';

const key=ATTENDANCE_NOTICE_TEMPLATE,scope='a'.repeat(64),session={authenticated:true};
// Miércoles 7 de octubre de 2026, 09:40 de Argentina.
const inWindow=Date.parse('2026-10-07T12:40:00.000Z'),date='2026-10-07';
async function fixture({time=inWindow,draft={}}={}){
 const f=await ownCompanyRuntimeFixture({time}),definition=buildCustomerTemplate(f.connection,key),projectId=f.connection.projectId,organizationId=f.policy.organizationId;
 const project={id:projectId,name:'Obra sintética',organizationId,metadata:{}},events=new Map(),audits=[];
 const state={posts:[],remoteStatus:'APPROVED',consent:true,role:'ADMIN',clocked:[],people:['worker-boss','worker-a','worker-b'],supervisors:['worker-boss'],postFails:null,mode:'COMPANY'};
 f.connection.metadata.ownCompanyTemplateDrafts={[key]:{definition,state:'SUBMITTED',grantDigest:f.runtimeGrant.grantDigest,providerId:'280000009',providerStatus:'APPROVED',providerCategory:'UTILITY',observationRevision:1,lastConfirmedObservation:{providerId:'280000009',status:'APPROVED',category:'UTILITY',recordedAt:new Date(f.time).toISOString(),source:'PROVIDER_READBACK'},...draft}};
 const rows=value=>({rows:value,rowCount:value.length}),issuer=f.client.query.bind(f.client),empty={columns:[],keys:[],indexes:[],triggers:[]};
 const settings=()=>audits.filter(a=>a.action===ATTENDANCE_NOTICE_ACTION).sort((a,b)=>b.metadata.revision-a.metadata.revision);
 const client={release(){},async query(sql,args=[]){
  if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)||sql.startsWith('SET LOCAL'))return rows([]);
  if(sql.includes("to_regclass('public.\"WhatsAppCompanySchema\"')"))return rows([{present:true,count:1}]);
  if(sql.startsWith('SELECT\n  (SELECT COALESCE(JSON_AGG(JSON_BUILD_OBJECT('))return rows([empty]);
  if(sql.startsWith('SELECT version,contract,"catalogFingerprint",'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest(empty),currentCatalog:empty,catalog:args[1].map(conname=>({conname,convalidated:true})),indexes:args[2].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})),triggers:args[3].map(tgname=>({tgname,tgenabled:'O'}))}]);
  if(sql.includes('information_schema.columns'))return rows(sql.includes("column_name='catalogFingerprint'")?[{count:1}]:[]);
  if(sql.includes('FROM public."WhatsAppCompanySchema"'))return rows([{version:1,contract:COMPANY_CHANNEL_SCHEMA_CONTRACT,catalogFingerprint:digest(empty)}]);
  if(sql.includes('FROM pg_constraint')&&sql.includes('conname=ANY'))return rows(args[0].map(conname=>({conname,convalidated:true})));
  if(sql.includes('FROM pg_index')&&sql.includes('c.relname=ANY'))return rows(args[0].map(relname=>({relname,indisvalid:true,indisready:true,indisunique:true})));
  if(sql.includes('FROM pg_trigger')&&sql.includes('tgname=ANY'))return rows(args[0].map(tgname=>({tgname,tgenabled:'O'})));
  if(sql.includes('FROM pg_constraint')||sql.includes('FROM pg_index')||sql.includes('FROM pg_trigger'))return rows([]);
  if(sql.includes('FROM public."WhatsAppCompanyChannel" cc JOIN public."WhatsAppChannelProjectAssignment" a'))return rows([{connectionId:f.connection.id,anchorProjectId:projectId,mode:state.mode,revision:3,assignmentRevision:1}]);
  if(sql.includes('FROM public."WhatsAppConnection" WHERE id=$1 AND "projectId"=$2'))return rows([structuredClone(f.connection)]);
  if(sql.startsWith('SELECT DISTINCT ON (a."entityId")')){assert.deepEqual(args,[ATTENDANCE_NOTICE_ACTION,501]);const latest=settings()[0];return rows(latest?[{projectId,organizationId,metadata:structuredClone(latest.metadata)}]:[]);}
  if(sql.startsWith('SELECT metadata FROM public."AuditLog"')&&sql.includes("\"entityType\"='Project'")){assert.deepEqual(args,[organizationId,ATTENDANCE_NOTICE_ACTION,projectId]);return rows(settings().slice(0,1).map(a=>({metadata:structuredClone(a.metadata)})));}
  if(sql.startsWith('SELECT id FROM public."Worker"')){assert.match(sql,/permissions'->>'attendance'='true'/);return rows(state.people.map(id=>({id})));}
  if(sql.startsWith('SELECT DISTINCT "workerId" FROM public."AttendanceEntry"')){const day=new Date(clock.time-3*3600000).toISOString().slice(0,10),from=Date.parse(day+'T03:00:00.000Z');assert.deepEqual(args,[projectId,new Date(from).toISOString(),new Date(from+86400000).toISOString()]);return rows(state.clocked.map(workerId=>({workerId})));}
  if(sql.startsWith('SELECT w.id FROM public."Worker" w')){assert.match(sql,/"tenantRole" IN \('ADMIN','DIRECTOR'\)/);return rows(state.supervisors.map(id=>({id})));}
  if(sql.startsWith('INSERT INTO public."WebhookEvent"')){assert.ok(!events.has(args[0]));events.set(args[0],{id:args[0],projectId:args[1],eventType:args[2],payload:JSON.parse(args[3]),outcome:JSON.parse(args[4]),leaseToken:args[5],leaseExpiresAt:new Date(args[6])});return {rowCount:1,rows:[]};}
  if(sql.startsWith('UPDATE public."WebhookEvent" SET outcome=outcome||')){const row=events.get(args[0]);if(!row||row.leaseToken!==args[2])return {rowCount:0,rows:[]};row.outcome={...row.outcome,...JSON.parse(args[3])};return {rowCount:1,rows:[]};}
  if(sql.startsWith('UPDATE public."WebhookEvent" SET status=\'PROCESSED\'')){const row=events.get(args[0]);if(!row||row.leaseToken!==args[2])return {rowCount:0,rows:[]};row.outcome=JSON.parse(args[3]);row.leaseToken=null;row.leaseExpiresAt=null;return {rowCount:1,rows:[]};}
  if(sql.startsWith("SELECT payload->>'noticeDate' AS date")){assert.deepEqual(args,[projectId,key]);const tally=new Map();for(const row of events.values()){const k=row.payload.noticeDate+'|'+row.outcome.state;tally.set(k,(tally.get(k)||0)+1);}return rows([...tally].map(([k,count])=>({date:k.split('|')[0],state:k.split('|')[1],count})).sort((a,b)=>b.date.localeCompare(a.date)));}
  if(sql.includes('FROM public."WebhookEvent"')){
   if(sql.includes('WHERE id=$1'))return rows(events.has(args[0])?[structuredClone(events.get(args[0]))]:[]);
   return rows([...events.values()].filter(row=>row.payload.workerId===args[1]&&['SEND_STARTED','SEND_UNKNOWN'].includes(row.outcome.state)).map(row=>({id:row.id})));
  }
  if(sql.startsWith('INSERT INTO public."AuditLog"')){const settingInsert=sql.includes("$4,'Project'");audits.push(settingInsert?{id:args[0],actorId:args[2],action:args[3],metadata:JSON.parse(args[5])}:{id:args[0],actorId:args[2],action:sql.match(/'([a-z_.]+)','WebhookEvent'/)?.[1],metadata:JSON.parse(args[4])});return {rowCount:1,rows:[]};}
  return issuer(sql,args);
 }};
 const member={...f.context.member},workspace={async integrationProject(_s,context,_w,run){if(context.scope!==scope||context.projectId!==projectId)throw new WorkspaceError('WORKSPACE_CONTEXT_CHANGED',409);return run(client,member,scope,project);}};
 const resolveRecipient=async(_client,input)=>{
  assert.equal(input.companyAdapter,true);assert.equal(input.permission,null);assert.equal(input.projectId,projectId);assert.equal(input.organizationId,organizationId);
  if(!state.consent)throw new WorkspaceError('WORKER_TEMPLATE_CONSENT_REQUIRED',409);
  return {kind:'TEMPLATE_RECIPIENT_VERIFIED',member:{actorId:'actor-boss',membershipId:'membership-boss',organizationId,role:state.role},project,worker:{id:input.workerId,phone:'+5491100003333',metadata:{participant:{kyc:{submissionId:'kyc-boss'}}}},connection:{...structuredClone(f.connection),organizationId,company:{connectionId:f.connection.id,anchorProjectId:projectId,mode:state.mode,revision:3,assignmentRevision:1,targetProjectId:projectId,organizationId}},channelBinding:{id:'binding-boss'},templateConsent:{status:'GRANTED',bindingId:'binding-boss'}};
 };
 const fetchImpl=async(url,request={})=>{
  const path=new URL(url).pathname.slice('/v25.0/'.length),method=request.method||'GET';
  if(path===f.policy.wabaId+'/message_templates')return Response.json({data:[{id:'280000009',name:definition.name,language:definition.language,category:definition.category,components:definition.components,status:state.remoteStatus}]});
  if(path===f.policy.phoneNumberId+'/messages'&&method==='POST'){state.posts.push(JSON.parse(request.body));if(state.postFails)return state.postFails();return Response.json({messages:[{id:'wamid.syntheticnotice0002'}]});}
  return f.fetchImpl(url,request);
 };
 const clock={time};
 const provider=createMetaCustomerProvider({environment:f.environment,fetchImpl,now:()=>f.time});
 const service=createAttendanceNotice({workspace,connect:async()=>client,resolveRecipient,provider,environment:f.environment,now:()=>clock.time});
 const id=attendanceNoticeOutboundId(organizationId,projectId,'worker-boss',date);
 return {f,service,state,events,audits,member,project,definition,id,clock,projectId,organizationId};
}

test('the notice window is Monday to Saturday, the hour after the time each work chose (Argentina)',()=>{
 for(const [instant,start,expected] of [['2026-10-07T10:00:00.000Z','07:00',true],['2026-10-07T09:59:59.000Z','07:00',false],['2026-10-07T10:59:59.000Z','07:00',true],['2026-10-07T11:00:00.000Z','07:00',false],['2026-10-07T13:30:00.000Z','10:30',true],['2026-10-07T14:29:59.000Z','10:30',true],['2026-10-07T14:30:00.000Z','10:30',false],['2026-10-07T12:40:00.000Z','06:00',false],['2026-10-07T12:40:00.000Z','9:30',false],['2026-10-11T10:10:00.000Z','07:00',false]])assert.equal(attendanceNoticeWindow(Date.parse(instant),start),expected,instant+' '+start);
 for(const [instant,expected] of [['2026-10-07T12:29:59.000Z',false],['2026-10-07T12:30:00.000Z',true],['2026-10-07T13:29:59.000Z',true],['2026-10-07T13:30:00.000Z',false],['2026-10-10T12:45:00.000Z',true],['2026-10-11T12:45:00.000Z',false],['2026-10-12T02:45:00.000Z',false]])assert.equal(attendanceNoticeWindow(Date.parse(instant)),expected,instant);
});

test('it stays off until an administrator turns it on, and each change is recorded once',async()=>{
 const x=await fixture();
 assert.deepEqual(await x.service.sweep(),{durable:true,checked:0,results:[],notices:{SENT:0,REJECTED:0,SEND_UNKNOWN:0,SKIPPED:0}});assert.equal(x.state.posts.length,0);
 assert.deepEqual(await x.service.read(session,{projectId:x.projectId,scope}),{scope,projectId:x.projectId,enabled:false,revision:0,time:'09:30',times:['07:00','07:30','08:00','08:30','09:00','09:30','10:00','10:30'],canManage:true,channelReady:true,templateApproved:true,lastNotice:null});
 const on=await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});assert.deepEqual(on,{scope,projectId:x.projectId,enabled:true,time:'09:30',revision:1,changed:true});
 assert.equal((await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:1})).changed,false);
 await assert.rejects(x.service.set(session,{projectId:x.projectId,scope,enabled:false,revision:0}),{code:'ATTENDANCE_NOTICE_REVISION_CHANGED'});
 x.member.role='DIRECTOR';await assert.rejects(x.service.set(session,{projectId:x.projectId,scope,enabled:false,revision:1}),{code:'ATTENDANCE_NOTICE_ADMIN_REQUIRED'});assert.equal((await x.service.read(session,{projectId:x.projectId,scope})).canManage,false);
 for(const bad of [{enabled:'true',revision:1},{enabled:true,revision:-1},{enabled:true,revision:1.5},{enabled:true,revision:1,time:'06:30'},{enabled:true,revision:1,time:'9:30'},{enabled:true,revision:1,time:'09:15'}])await assert.rejects(x.service.set(session,{projectId:x.projectId,scope,...bad}),{code:'ATTENDANCE_NOTICE_INPUT_INVALID'});
 assert.equal(x.audits.filter(a=>a.action===ATTENDANCE_NOTICE_ACTION).length,1);
});

test('once on, a supervisor who consented gets one notice per day while someone else has not clocked in',async()=>{
 const x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});
 const first=await x.service.sweep();assert.deepEqual(first.notices,{SENT:1,REJECTED:0,SEND_UNKNOWN:0,SKIPPED:0});assert.equal(first.checked,1);assert.deepEqual(first.results,[]);
 assert.equal(x.state.posts.length,1);const sent=x.state.posts[0];assert.equal(sent.to,'5491100003333');assert.equal(sent.biz_opaque_callback_data,x.id);assert.equal(sent.template.name,x.definition.name);assert.deepEqual(sent.template.components[0].parameters,[{type:'text',text:'Obra sintética'}]);
 const row=x.events.get(x.id);assert.equal(row.outcome.state,'SENT');assert.equal(row.outcome.automatic,true);assert.equal(row.payload.templateKey,key);assert.equal(row.payload.noticeDate,date);assert.ok(!JSON.stringify(row.payload).includes('5491100003333'));
 assert.equal(x.audits.filter(a=>a.action==='integration.whatsapp.attendance_notice.reserved').length,1);
 const second=await x.service.sweep();assert.equal(second.checked,0);assert.equal(x.state.posts.length,1);
 assert.deepEqual((await x.service.read(session,{projectId:x.projectId,scope})).lastNotice,{date,sent:1,rejected:0,unknown:0});
 x.clock.time+=24*3600000;const nextDay=await x.service.sweep();assert.equal(nextDay.checked,1);
});

test('each work is notified at the time it chose, and changing only the time is recorded as a change',async()=>{
 // 07:40 de Argentina: sólo la obra que eligió las 7:30 entra en su ventana.
 const early=Date.parse('2026-10-07T10:40:00.000Z');
 let x=await fixture({time:early});await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});
 assert.equal((await x.service.sweep()).checked,0);assert.equal(x.state.posts.length,0);
 const moved=await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:1,time:'07:30'});assert.deepEqual(moved,{scope,projectId:x.projectId,enabled:true,time:'07:30',revision:2,changed:true});
 assert.equal((await x.service.read(session,{projectId:x.projectId,scope})).time,'07:30');
 const result=await x.service.sweep();assert.equal(result.checked,1);assert.equal(result.notices.SENT,1);assert.equal(x.state.posts.length,1);
 // A las 9:40 esa obra ya está fuera de su hora.
 x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0,time:'07:30'});
 assert.equal((await x.service.sweep()).checked,0);assert.equal(x.state.posts.length,0);
 // Desactivar conserva la hora elegida.
 const off=await x.service.set(session,{projectId:x.projectId,scope,enabled:false,revision:1});assert.equal(off.time,'07:30');assert.equal(off.enabled,false);
});

test('nothing is sent when everyone clocked in, only the supervisor is missing, or it is outside the window',async()=>{
 let x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});x.state.clocked=['worker-a','worker-b'];
 assert.equal((await x.service.sweep()).checked,1);assert.equal(x.state.posts.length,0);assert.equal(x.events.size,0);
 x.state.clocked=['worker-boss','worker-a','worker-b'];assert.equal((await x.service.sweep()).checked,0);
 x=await fixture({time:Date.parse('2026-10-07T15:00:00.000Z')});await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});
 assert.deepEqual(await x.service.sweep(),{durable:true,checked:0,results:[]});assert.equal(x.state.posts.length,0);
});

test('no consent, a non-supervisor, a suspended channel, a pending template or a switch turned off reserve nothing',async()=>{
 for(const change of [s=>{s.consent=false;},s=>{s.role='MEMBER';},s=>{s.mode='SUSPENDED';}]){
  const x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});change(x.state);
  const result=await x.service.sweep();assert.equal(result.notices.SKIPPED,1);assert.equal(result.durable,true);assert.equal(x.events.size,0);assert.equal(x.state.posts.length,0);
 }
 const y=await fixture({draft:{providerStatus:'PENDING'}});await y.service.set(session,{projectId:y.projectId,scope,enabled:true,revision:0});
 assert.equal((await y.service.sweep()).notices.SKIPPED,1);assert.equal(y.events.size,0);assert.equal(y.state.posts.length,0);
 const z=await fixture();await z.service.set(session,{projectId:z.projectId,scope,enabled:true,revision:0});await z.service.set(session,{projectId:z.projectId,scope,enabled:false,revision:1});
 assert.equal((await z.service.sweep()).checked,0);assert.equal(z.state.posts.length,0);
});

test('a template Meta paused after the reservation is a definitive rejection, and an uncertain answer is never repeated',async()=>{
 let x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});x.state.remoteStatus='PAUSED';
 assert.equal((await x.service.sweep()).notices.REJECTED,1);assert.equal(x.state.posts.length,0);assert.equal(x.events.get(x.id).outcome.code,'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED');
 x.state.remoteStatus='APPROVED';assert.equal((await x.service.sweep()).checked,0);assert.equal(x.state.posts.length,0);
 x=await fixture();await x.service.set(session,{projectId:x.projectId,scope,enabled:true,revision:0});x.state.postFails=()=>Response.json({error:{message:'synthetic'}},{status:503});
 assert.equal((await x.service.sweep()).notices.SEND_UNKNOWN,1);assert.equal(x.state.posts.length,1);x.state.postFails=null;
 assert.equal((await x.service.sweep()).checked,0);assert.equal(x.state.posts.length,1);
});

test('only the scheduled job with its secret starts the sweep, and it answers with counts',async()=>{
 const {exactSecretMatch,legacyBoundaryKind}=await import('../src/lib/legacy-access-boundary.js');
 const secret='s'.repeat(40),calls=[],notice={sweep:async()=>{calls.push(1);return {durable:true,checked:2,results:[],notices:{SENT:2,REJECTED:0,SEND_UNKNOWN:0,SKIPPED:0}};}};
 const job=createAttendanceNoticeJob({notice,exactSecretMatch,environment:{CRON_SECRET:secret}}),url='https://obrasaas.com/api/meta/attendance-notice';
 for(const request of [new Request(url),new Request(url,{headers:{authorization:'Bearer '+'x'.repeat(40)}}),new Request(url,{headers:{authorization:secret}}),new Request(url+'?force=1',{headers:{authorization:'Bearer '+secret}})]){const denied=await job(request);assert.equal(denied.status,403);assert.deepEqual(await denied.json(),{code:'ATTENDANCE_NOTICE_JOB_REJECTED'});}
 assert.equal(calls.length,0);
 const response=await job(new Request(url,{headers:{authorization:'Bearer '+secret}}));assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
 assert.deepEqual(await response.json(),{durable:true,checked:2,notices:{SENT:2,REJECTED:0,SEND_UNKNOWN:0,SKIPPED:0}});assert.equal(calls.length,1);
 const short=createAttendanceNoticeJob({notice,exactSecretMatch,environment:{CRON_SECRET:'short'}});assert.equal((await short(new Request(url,{headers:{authorization:'Bearer short'}}))).status,403);
 const broken=createAttendanceNoticeJob({notice:{sweep:async()=>{throw new Error('synthetic');}},exactSecretMatch,environment:{CRON_SECRET:secret}});const failed=await broken(new Request(url,{headers:{authorization:'Bearer '+secret}}));assert.equal(failed.status,503);assert.deepEqual(await failed.json(),{code:'ATTENDANCE_NOTICE_UNCONFIRMED'});
 assert.equal(legacyBoundaryKind('/api/meta/attendance-notice','GET'),'signed-protocol');assert.notEqual(legacyBoundaryKind('/api/meta/attendance-notice','POST'),'signed-protocol');
 const {readFileSync}=await import('node:fs'),crons=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8')).crons;
 assert.deepEqual(crons.find(row=>row.path==='/api/meta/attendance-notice'),{path:'/api/meta/attendance-notice',schedule:'*/5 10-14 * * 1-6'});
});

test('the switch lives on the daily report, verifies the session again and never names a recipient',async()=>{
 const {readFileSync}=await import('node:fs'),read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const page=read('src/app/(identity)/cuenta/parte/page.js'),action=read('src/app/(identity)/cuenta/parte/actions.js'),css=read('src/app/(identity)/cuenta/parte/parte.module.css');
 assert.match(page,/data-attendance-notice=\{notice\.enabled\?'on':'off'\}/);assert.match(page,/notice\.canManage\?<form className=\{styles\.dailyForm\} action=\{attendanceNoticeAction\}>/);assert.match(page,/<select className=\{styles\.dailySelect\} id="aviso-diario-hora" name="hora"/);
 assert.match(action,/^'use server';/);assert.match(action,/verifyWorkspaceSession\(await headers\(\)\)/);assert.match(action,/productionAttendanceNotice\.set\(session,/);
 assert.match(css,/@media print\{\.daily\{display:none\}\}/);
 const module=read('src/app/api/_ai/attendance-notice.mjs');assert.ok(!/console\.log/.test(module));assert.match(module,/member\.role!=='ADMIN'/);
});

test('the reminders panel points to the daily notice switch and the copy states who must confirm the approval',async()=>{
 const {readFileSync}=await import('node:fs'),read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 const panel=read('src/app/(identity)/cuenta/template-send-panel.js'),page=read('src/app/(identity)/cuenta/parte/page.js');
 assert.match(panel,/data-daily-notice-link>[^<]+<a href=\{'\/cuenta\/parte\?'\+new URLSearchParams\(\{obra:projectId,acceso:scope\}\)\+'#aviso-diario'\}/);
 assert.match(page,/empieza a salir cuando lo aprueben y un administrador lo compruebe en Plantillas\./);
});

test('the manual explains the daily notice: off by default, who turns it on and who receives it',async()=>{
 const {readFileSync}=await import('node:fs'),manual=readFileSync(new URL('../src/app/manual/page.js',import.meta.url),'utf8');
 assert.match(manual,/<strong>Aviso diario de fichajes pendientes<\/strong><p>Es el único aviso automático y viene desactivado\. Un ADMIN lo activa y elige la hora al pie del <strong>Parte del día<\/strong>/);
 assert.match(manual,/Sale como máximo un mensaje por persona y por día, y no nombra a nadie/);
});
