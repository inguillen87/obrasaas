import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyReport,dailyReportQuery,dailyReportShareText,dailyReportSummary,argentineToday,shiftDate} from '../src/app/api/_ai/daily-report.mjs';
import {identityRoute} from '../src/lib/production-identity-config.mjs';
const scope='a'.repeat(64),session={authenticated:true,verification:'clerk-production-jwt',userId:'user_Daily',organizationId:'org_Daily',organizationRole:'org:admin'};
const empty={people:[],progress:[],deliveries:[],evidence:[],issues:[]};
test('la consulta usa la fecha argentina y rechaza fechas futuras o enlaces incompletos',()=>{
 const now=new Date('2026-12-24T02:30:00.000Z');
 assert.equal(argentineToday(now),'2026-12-23');assert.equal(shiftDate('2026-12-31',1),'2027-01-01');
 assert.equal(dailyReportQuery({obra:'project_1',acceso:scope},now).date,'2026-12-23');
 assert.equal(dailyReportQuery({obra:'project_1',acceso:scope,fecha:'2026-12-01'},now).date,'2026-12-01');
 for(const bad of [{},{obra:'project_1'},{obra:'project_1',acceso:'x'},{obra:'../x',acceso:scope},{obra:'project_1',acceso:scope,fecha:'2026-12-24'},{obra:'project_1',acceso:scope,fecha:'2026-02-30'},{obra:['a','b'],acceso:scope}])assert.throws(()=>dailyReportQuery(bad,now),/DAILY_REPORT_QUERY_INVALID/);
});
test('sólo lee, con el permiso de dirección, y no muestra precios ni datos rechazados',async()=>{
 const sql=[],calls=[];
 const client={query:async(statement,params)=>{sql.push([statement,params]);
  if(statement.includes('clock_timestamp'))return {rows:[{generatedAt:'2026-12-23T20:00:00.000Z'}]};
  if(statement.includes('"AttendanceEntry"')||statement.includes('ISSUE'))return {rows:[]};
  if(statement.includes("'EVIDENCE'"))return {rows:[{id:'evidence_1',media:'image',title:'Fotografía de obra',description:'Muro\u0000 norte',at:new Date('2026-12-23T14:00:00Z'),decision:null,task:'Mampostería',worker:'Persona A'},{title:'Fotografía de obra',description:'no',at:new Date('2026-12-23T14:00:00Z'),decision:'REJECT'}]};
  if(statement.includes('"OperationalProposal"'))return {rows:[{summary:'Mampostería · 40%',status:'APPLIED',progress:'40',created:new Date('2026-12-22T14:00:00Z'),resolved:new Date('2026-12-23T15:00:00Z'),task:'Mampostería',worker:null}]};
  if(statement.includes('MATERIAL_REQUEST'))return {rows:[{title:'Cemento 50 kg',unit:'bolsa',supplier:'Corralón',receipts:[{quantity:'50.000',deliveryReference:'R-1',at:'2026-12-23T13:00:00.000Z',by:'actor',reason:'x'},{quantity:'5',deliveryReference:'R-0',at:'2026-12-22T13:00:00.000Z'}]}]};
  assert.fail('SQL inesperado: '+statement);}};
 const workspace={integrationProject:async(currentSession,context,writable,callback)=>{calls.push([context,writable]);return callback(client,{organizationId:'company',role:'DIRECTOR'},scope,{id:'project_1',name:'Obra de prueba',metadata:{}});}};
 const report=await createDailyReport({workspace}).read(session,{projectId:'project_1',scope,date:'2026-12-23'});
 assert.deepEqual(calls,[[{projectId:'project_1',scope},false]]);
 assert.ok(sql.every(([statement])=>!/\b(INSERT|UPDATE|DELETE)\b/.test(statement)));
 const ranged=sql.find(([statement])=>statement.includes("'EVIDENCE'"))[1];assert.deepEqual(ranged,['project_1','2026-12-23T03:00:00.000','2026-12-24T03:00:00.000']);
 assert.equal(report.hoursComplete,true);assert.equal(report.evidence.length,1);assert.equal(report.evidence[0].caption,'Muro  norte');assert.equal(report.evidence[0].photo,true);assert.equal(report.evidence[0].id,'evidence_1');
 assert.deepEqual(report.progress[0],{task:'Mampostería',percent:40,worker:'',approved:true,at:'2026-12-23T15:00:00.000Z'});
 assert.deepEqual(report.deliveries,[{material:'Cemento 50 kg',quantity:'50.000',unit:'bolsa',supplier:'Corralón',reference:'R-1',at:'2026-12-23T13:00:00.000Z'}]);
 assert.equal(dailyReportSummary(report),'1 avance aprobado, 1 entrega recibida y 1 registro de obra.');
 assert.doesNotMatch(JSON.stringify(report)+JSON.stringify(sql.map(([statement])=>statement)),/unitPrice|phone|total"/);
 assert.throws(()=>createDailyReport({workspace}).read({authenticated:false},{projectId:'project_1',scope,date:'2026-12-23'}),/SESSION_REQUIRED/);
});
test('el resumen no inventa movimientos y la ruta exige identidad',()=>{
 assert.equal(dailyReportSummary(empty),'Sin movimientos registrados en este día.');
 assert.equal(dailyReportSummary({...empty,people:[{name:'A'},{name:'A'}]}),'1 persona fichó.');
 assert.equal(identityRoute('/cuenta/parte'),true);assert.equal(identityRoute('/cuenta/parte/otra'),false);
});
test('el texto para compartir resume el día sin nombres de personas, proveedores ni remitos',()=>{
 const report={projectName:'Obra de prueba',people:[{name:'Persona Reservada'}],progress:[{task:'Mampostería',percent:40,approved:true,worker:'Persona Reservada'},{task:'Pintura',percent:10,approved:false}],deliveries:[{material:'Cemento 50 kg',quantity:'50.000',unit:'bolsa',supplier:'Corralón Reservado',reference:'R-1'}],evidence:[],issues:[{title:'Andamio flojo',open:true},{title:'Resuelta',open:false}]};
 const text=dailyReportShareText(report,'Miércoles, 23 de diciembre de 2026');
 assert.equal(text,['*Parte del día · Obra de prueba*','Miércoles, 23 de diciembre de 2026','','1 persona fichó, 1 avance aprobado, 1 entrega recibida y 2 incidencias.','','Avances aprobados','• Mampostería: 40 %','','Materiales recibidos','• Cemento 50 kg: 50 bolsa','','Incidencias abiertas','• Andamio flojo'].join('\n'));
 assert.doesNotMatch(text,/Reservad|R-1|Pintura|Resuelta/);
 assert.ok(dailyReportShareText({...report,progress:Array.from({length:400},(_,index)=>({task:'Tarea '+index+' '+'x'.repeat(200),percent:1,approved:true}))},'d').length<=3000);
});

