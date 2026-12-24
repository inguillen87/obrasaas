import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyAlerts,createDailyAlertsHandler} from '../src/app/api/_ai/daily-alerts.mjs';
const scope='a'.repeat(64),session={authenticated:true,verification:'clerk-production-jwt',userId:'user_Alerts',organizationId:'org_Alerts',organizationRole:'org:admin'};
function fixture(at='2026-12-23T15:00:00.000Z'){
 const sql=[],calls=[];
 const client={query:async(statement,params)=>{sql.push([statement,params]);
  if(statement.includes('"Incident"'))return {rows:[{purchases:2,requests:1,issues:0}]};
  if(statement.includes('REVIEW_REQUIRED'))return {rows:[{pending:3}]};
  if(statement.includes('"Worker"'))return {rows:[{id:'w1',name:'Ana',kyc:'APPROVED',attendance:'true'},{id:'w2',name:'Beto\u0000',kyc:'PENDING_REVIEW',attendance:'true'},{id:'w3',name:'Sin permiso',kyc:'APPROVED',attendance:null}]};
  if(statement.includes('CHECK_IN'))return {rows:[{workerId:'w1'}]};
  assert.fail('SQL inesperado');}};
 const workspace={integrationProject:async(current,context,writable,callback)=>{calls.push([context,writable]);return callback(client,{role:'DIRECTOR'},scope);}};
 return {sql,calls,store:createDailyAlerts({workspace,now:()=>new Date(at)})};
}
test('cuenta lo pendiente y quién falta fichar en el día argentino, sin escribir',async()=>{
 const f=fixture(),value=await f.store.read(session,{projectId:'project_1',scope});
 assert.deepEqual(value,{scope,projectId:'project_1',date:'2026-12-23',purchases:2,requests:1,issues:0,attendanceReview:3,identities:1,clock:{expected:2,present:1,missing:['Beto'],more:0}});
 assert.deepEqual(f.calls,[[{projectId:'project_1',scope},false]]);
 assert.deepEqual(f.sql.find(([statement])=>statement.includes('CHECK_IN'))[1],['project_1','2026-12-23T03:00:00.000Z','2026-12-24T03:00:00.000Z']);
 assert.equal((await fixture('2026-12-24T02:30:00.000Z').store.read(session,{projectId:'project_1',scope})).date,'2026-12-23');
 assert.ok(f.sql.every(([statement])=>!/\b(INSERT|UPDATE|DELETE)\b/.test(statement)&&!/phone|unitPrice/.test(statement)));
});
test('la ruta sólo acepta GET propio con obra y acceso exactos',async()=>{
 const f=fixture(),handler=createDailyAlertsHandler({verify:async()=>session,store:f.store}),url='https://obrasaas.com/api/identity/daily-alerts?projectId=project_1&scope='+scope;
 const ok=await handler(new Request(url));assert.equal(ok.status,200);assert.equal(ok.headers.get('cache-control'),'private, no-store, max-age=0');assert.equal((await ok.json()).purchases,2);
 assert.equal((await handler(new Request(url,{method:'POST'}))).status,405);
 assert.equal((await handler(new Request(url,{headers:{'sec-fetch-site':'cross-site'}}))).status,403);
 assert.equal((await handler(new Request(url+'&extra=1'))).status,400);
 assert.equal((await handler(new Request('https://obrasaas.com/api/identity/daily-alerts?projectId=../x&scope='+scope))).status,400);
 const denied=createDailyAlertsHandler({verify:async()=>({authenticated:false}),store:f.store});assert.equal((await denied(new Request(url))).status,401);
});
test('fuera del horario de obra no avisa quién falta fichar',async()=>{
 const quiet={expected:0,present:0,missing:[],more:0};
 for(const at of ['2026-12-24T02:30:00.000Z','2026-12-23T11:59:00.000Z','2026-12-23T22:00:00.000Z','2026-12-27T15:00:00.000Z']){const value=await fixture(at).store.read(session,{projectId:'project_1',scope});assert.deepEqual(value.clock,quiet,at);assert.equal(value.purchases,2);}
 assert.equal((await fixture('2026-12-26T12:00:00.000Z').store.read(session,{projectId:'project_1',scope})).clock.expected,2,'el sábado a las 9 sí avisa');
});
