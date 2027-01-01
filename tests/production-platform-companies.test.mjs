import test from 'node:test';
import assert from 'node:assert/strict';
import {platformCompanyCounts,platformCompanyRows,selectPlatformCompanies,usageShares} from '../src/app/(identity)/cuenta/plataforma/plataforma-view.mjs';
import {readFileSync} from 'node:fs';
import {TRIAL_EXTENSION_DAYS,extendCompanyTrial,readPlatformCompanies} from '../src/app/api/_ai/platform-companies.mjs';
const environment={OBRASAAS_PLATFORM_ADMIN_USER_IDS:'user_PlatformAdmin01'},admin={authenticated:true,userId:'user_PlatformAdmin01'};
function database(company){
 const sql=[],released=[];
 const client={release:bad=>released.push(bad),query:async(statement,params)=>{sql.push([statement,params]);
  if(/^SELECT id,"subscriptionPlan"/.test(statement))return {rows:company?[company]:[]};
  if(/^UPDATE public\."Organization"/.test(statement))return {rows:[{trialEndsAt:new Date('2027-01-28T12:00:00Z')}]};
  if(/"PlatformUser"/.test(statement))return {rows:[{id:'actor_1'}]};
  if(/^SELECT o\.id/.test(statement))return {rows:[{id:'org_1',name:'Empresa sintética',plan:'TRIAL',status:'TRIALING',trialEndsAt:new Date('2026-12-17T03:00:00Z'),createdAt:new Date('2026-12-01T00:00:00Z'),now:new Date('2026-12-29T00:00:00Z'),projects:2,members:1},{id:'org_2',name:'Paga',plan:'PRO',status:'ACTIVE',trialEndsAt:null,createdAt:new Date('2026-11-01T00:00:00Z'),now:new Date('2026-12-29T00:00:00Z'),projects:1,members:3}]};
  return {rows:[]};}};
 return {sql,released,connect:async()=>client};
}
test('sólo una cuenta de plataforma puede extender, y sólo con valores previstos',async()=>{
 const db=database({id:'org_1',plan:'TRIAL',status:'TRIALING',trialEndsAt:new Date('2026-12-17T03:00:00Z')});
 for(const session of [null,{authenticated:false,userId:'user_PlatformAdmin01'},{authenticated:true,userId:'user_OtraCuenta0001'}])await assert.rejects(extendCompanyTrial({connect:db.connect,session,organizationId:'org_1',days:30,environment}),{code:'PLATFORM_ADMIN_REQUIRED'});
 await assert.rejects(extendCompanyTrial({connect:db.connect,session:admin,organizationId:'org_1',days:30,environment:{}}),{code:'PLATFORM_ADMIN_REQUIRED'});
 for(const [organizationId,days] of [['org_1',1],['org_1',365],['org_1','30'],['org_1',NaN],["x';--",30],['',30],[null,30]])await assert.rejects(extendCompanyTrial({connect:db.connect,session:admin,organizationId,days,environment}),{code:'TRIAL_EXTENSION_INVALID'});
 assert.equal(db.sql.length,0);assert.deepEqual(TRIAL_EXTENSION_DAYS,[7,30,90]);
});
test('extiende dentro de una transacción, con tope, y lo deja asentado sin registrar cobro',async()=>{
 const db=database({id:'org_1',plan:'TRIAL',status:'TRIALING',trialEndsAt:new Date('2026-12-17T03:00:00Z')});
 const result=await extendCompanyTrial({connect:db.connect,session:admin,organizationId:'org_1',days:30,environment});
 assert.deepEqual(result,{organizationId:'org_1',version:1,days:30,previousTrialEndsAt:'2026-12-17T03:00:00.000Z',trialEndsAt:'2027-01-28T12:00:00.000Z',platformAdmin:true,payment:false});
 const statements=db.sql.map(([statement])=>statement);
 assert.match(statements[0],/^BEGIN/);assert.match(statements[2],/FOR UPDATE$/);assert.equal(statements.at(-1),'COMMIT');
 const update=db.sql.find(([statement])=>statement.startsWith('UPDATE'));
 assert.match(update[0],/LEAST\(GREATEST\(COALESCE\("trialEndsAt",CURRENT_TIMESTAMP\),CURRENT_TIMESTAMP\)\+make_interval\(days=>\$2::int\),CURRENT_TIMESTAMP\+make_interval\(days=>\$3::int\)\)/);assert.deepEqual(update[1],['org_1',30,365]);
 assert.doesNotMatch(update[0],/subscriptionPlan|subscriptionStatus|metadata/);
 const audit=db.sql.find(([statement])=>statement.includes('"AuditLog"'));
 assert.match(audit[0],/'platform\.trial\.extended','Organization'/);assert.match(audit[1][0],/^platform_trial_[0-9a-f-]{36}$/);assert.equal(audit[1][2],'actor_1');assert.equal(JSON.parse(audit[1][3]).payment,false);
 assert.deepEqual(db.released,[false]);
});
test('no toca empresas pagas, suspendidas o inexistentes, y deshace si algo falla',async()=>{
 for(const [company,code] of [[null,'TRIAL_EXTENSION_COMPANY_NOT_FOUND'],[{id:'org_1',plan:'PRO',status:'ACTIVE'},'TRIAL_EXTENSION_NOT_A_TRIAL'],[{id:'org_1',plan:'TRIAL',status:'SUSPENDED'},'TRIAL_EXTENSION_NOT_A_TRIAL'],[{id:'org_1',plan:'TRIAL',status:'CANCELED'},'TRIAL_EXTENSION_NOT_A_TRIAL']]){
  const db=database(company);await assert.rejects(extendCompanyTrial({connect:db.connect,session:admin,organizationId:'org_1',days:7,environment}),{code});
  const statements=db.sql.map(([statement])=>statement);assert.equal(statements.at(-1),'ROLLBACK');assert.ok(!statements.some(statement=>/^UPDATE|"AuditLog"/.test(statement)));
 }
 const failing={connect:async()=>({release:()=>{},query:async statement=>{if(statement.startsWith('UPDATE'))throw new Error('db');return {rows:[{id:'org_1',plan:'TRIAL',status:'TRIALING',trialEndsAt:null}]};}})};
 await assert.rejects(extendCompanyTrial({connect:failing.connect,session:admin,organizationId:'org_1',days:7,environment}),{code:'TRIAL_EXTENSION_UNAVAILABLE'});
});
test('la lista es de sólo lectura y marca qué prueba venció',async()=>{
 const db=database(),list=await readPlatformCompanies({connect:db.connect});
 assert.match(db.sql[0][0],/READ ONLY$/);assert.equal(list.available,true);
 assert.deepEqual(list.companies.map(company=>[company.name,company.trial,company.expired,company.projects]),[['Empresa sintética',true,true,2],['Paga',false,false,1]]);
 assert.deepEqual(await readPlatformCompanies({connect:async()=>{throw new Error('db');}}),{available:false,truncated:false,companies:[]});
});
test('la acción vuelve a comprobar la cuenta y la página sólo ofrece extender pruebas',()=>{
 const action=readFileSync(new URL('../src/app/(identity)/cuenta/plataforma/actions.js',import.meta.url),'utf8'),page=readFileSync(new URL('../src/app/(identity)/cuenta/plataforma/page.js',import.meta.url),'utf8'),panel=readFileSync(new URL('../src/app/(identity)/cuenta/plataforma/plataforma-panel.js',import.meta.url),'utf8');
 assert.match(action,/^'use server';/);assert.match(action,/verifyProductionSession\(await headers\(\)\)/);assert.match(action,/extendCompanyTrial\(\{connect:connectWorkspace,session,/);
 assert.ok(page.indexOf('if (!isPlatformAdmin(session)) notFound();')<page.indexOf('readPlatformCompanies({'));
 assert.match(panel,/company\.trial \? <form action=\{extendTrialAction\}/);assert.doesNotMatch(panel,/fetch\(/);
});

test('el centro de control ordena por vencimiento y cada indicador filtra lo que cuenta',()=>{
 const now=Date.parse('2027-01-01T12:00:00Z'),company=(id,plan,status,ends,extra={})=>({id,name:id,plan,status,trialEndsAt:ends,projects:0,members:1,trial:plan==='TRIAL'&&status==='TRIALING',expired:plan==='TRIAL'&&(!ends||Date.parse(ends)<=now),...extra});
 const rows=platformCompanyRows([company('Vencida vieja','TRIAL','TRIALING','2026-08-01T00:00:00Z'),company('Lejana','TRIAL','TRIALING','2027-03-29T00:00:00Z'),company('Paga','ENTERPRISE','ACTIVE',null),company('Próxima','TRIAL','TRIALING','2027-01-05T00:00:00Z'),company('Vencida nueva','TRIAL','TRIALING','2026-12-30T00:00:00Z'),company('Baja','PRO','CANCELED',null)],now);
 assert.deepEqual(platformCompanyCounts(rows),{all:6,trial:2,soon:1,expired:2,active:1});
 assert.deepEqual(selectPlatformCompanies(rows).map(row=>row.name),['Próxima','Lejana','Paga','Baja','Vencida nueva','Vencida vieja']);
 for(const filter of ['all','trial','soon','expired','active'])assert.equal(selectPlatformCompanies(rows,{filter}).length,platformCompanyCounts(rows)[filter]);
 assert.deepEqual(selectPlatformCompanies(rows,{query:' PROXIMA '}).map(row=>row.daysLeft),[4]);
});
test('las porciones del consumo cubren el total y no dividen por cero',()=>{
 const shares=usageShares([{key:'a',label:'A',inputTokens:60,outputTokens:15},{key:'b',label:'B',inputTokens:25,outputTokens:0}]);
 assert.deepEqual(shares.map(slice=>[slice.start,slice.size,slice.percent]),[[0,.75,75],[.75,.25,25]]);
 assert.equal(usageShares([{key:'a',label:'A',inputTokens:0,outputTokens:0}])[0].size,0);
});
test('con la sesión dormida el panel reintenta una sola vez y no revela nada',()=>{
 const source=readFileSync(new URL('../src/app/(identity)/cuenta/plataforma/not-found.js',import.meta.url),'utf8');
 assert.match(source,/if \(!isLoaded \|\| !isSignedIn \|\| retried\.current\) return;/);assert.match(source,/retried\.current = true;[\s\S]*< 60000\) return;[\s\S]*setItem[\s\S]*catch \{ return; \}[\s\S]*window\.location\.reload\(\)/);
 const shown=source.slice(source.indexOf('return <section'));assert.match(shown,/This page could not be found\./);assert.doesNotMatch(shown,/plataforma|administra|Centro de control/i);
});
