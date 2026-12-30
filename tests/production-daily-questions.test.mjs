import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDailyReport} from '../src/app/api/_ai/daily-report.mjs';
import {QUESTION_EXAMPLES,QUESTION_MAX_DAYS,STANDING_TOPICS,answerQuestion,answerStanding,questionDays,questionPeriod,questionText,questionTopic} from '../src/app/api/_ai/daily-questions.mjs';
// Jueves 24/12/2026.
const today='2026-12-24',day=(date,extra={})=>({date,hoursComplete:true,people:[],progress:[],deliveries:[],evidence:[],issues:[],truncated:false,...extra});
test('el período sale de las palabras, nunca pasa de hoy ni de siete días',()=>{
 const period=(question,fallback)=>{const {from,to}=questionPeriod(question,today,fallback);return from+'..'+to;};
 assert.equal(period('¿Quién fichó hoy?'),'2026-12-24..2026-12-24');
 assert.equal(period('quien ficho AYER'),'2026-12-23..2026-12-23');
 assert.equal(period('antes de ayer'),'2026-12-22..2026-12-22');
 assert.equal(period('materiales de esta semana'),'2026-12-21..2026-12-24');
 assert.equal(period('¿Qué pasó la semana pasada?'),'2026-12-14..2026-12-20');
 assert.equal(period('avances del martes'),'2026-12-22..2026-12-22');
 assert.equal(period('avances del jueves'),'2026-12-17..2026-12-17');
 assert.equal(period('entregas del 3/12'),'2026-12-03..2026-12-03');
 assert.equal(period('entregas del 30 de diciembre'),'2025-12-30..2025-12-30');
 assert.equal(period('últimos 3 días'),'2026-12-22..2026-12-24');
 assert.equal(period('fotos','2026-12-10'),'2026-12-10..2026-12-10');
 assert.deepEqual(questionPeriod('últimos 30 días',today),{from:'2026-12-18',to:'2026-12-24',capped:true});
 assert.deepEqual(questionPeriod('qué pasó este mes',today),{from:'2026-12-18',to:'2026-12-24',capped:true});
 assert.deepEqual(questionPeriod('entregas del 31/2',today,'2026-12-10'),{from:'2026-12-10',to:'2026-12-10',unknownDate:true});
 assert.equal(questionDays({from:'2026-12-01',to:'2026-12-31'}).length,QUESTION_MAX_DAYS);
 for(const example of QUESTION_EXAMPLES){const {from,to}=questionPeriod(example,today);assert.ok(from<=to&&to<=today,example);}
});
test('el tema se reconoce con y sin acentos; lo desconocido va al resumen',()=>{
 const topics={'¿Quién fichó ayer?':'people','quienes faltaron':'people','cuantas horas trabajaron':'people','¿Qué materiales llegaron?':'deliveries','llegó el cemento':'deliveries','¿Qué avances hubo?':'progress','tareas terminadas':'progress','¿Qué incidencias hubo?':'issues','hubo algún problema':'issues','fotos de hoy':'evidence','¿Qué pasó la semana pasada?':'summary','':'summary','¿Qué incidencias siguen abiertas?':'openIssues','problemas pendientes':'openIssues','¿Qué pedidos faltan llegar?':'pendingOrders','qué materiales faltan llegar':'pendingOrders','compras pendientes':'pendingOrders','¿Quién pidió cemento?':'people'};
 for(const [question,topic] of Object.entries(topics))assert.equal(questionTopic(question),topic,question);
 assert.equal(questionText('  hola\u0000\n  obra  '),'hola obra');assert.equal(questionText('x'.repeat(500)).length,200);assert.equal(questionText(['a']),'');
});
test('las respuestas suman sólo lo registrado',()=>{
 const reports=[day('2026-12-22',{people:[{name:'Persona A',startedAt:'2026-12-22T10:00:00.000Z',endedAt:'2026-12-22T19:00:00.000Z',netMs:8*3600000}],deliveries:[{material:'Cemento',quantity:'30.000',unit:'bolsa'}],progress:[{task:'Mampostería',percent:20,approved:true}],issues:[{title:'Andamio flojo',open:false,sector:''}]}),
  day('2026-12-23',{people:[{name:'Persona A',startedAt:'2026-12-23T10:00:00.000Z',endedAt:null,netMs:null},{name:'Persona B',startedAt:'2026-12-23T10:05:00.000Z',endedAt:'2026-12-23T18:35:00.000Z',netMs:8.5*3600000}],deliveries:[{material:'Cemento',quantity:'20.500',unit:'bolsa'},{material:'Arena',quantity:'4',unit:'m3'}],progress:[{task:'Mampostería',percent:40,approved:true},{task:'Pintura',percent:10,approved:false}],issues:[{title:'Caño roto',open:true,sector:'Baño'}],evidence:[{task:'Mampostería'},{task:''}]})];
 const period={from:'2026-12-22',to:'2026-12-23'},ask=(topic,list=reports,span=period)=>answerQuestion({question:'x',topic,period:span,today},list);
 assert.deepEqual(ask('people'),{topic:'people',from:'2026-12-22',to:'2026-12-23',headline:'2 personas ficharon entre el martes 22/12 y el miércoles 23/12.',lines:['Persona A: 2 días · 8 h 0 min · con una jornada sin salida','Persona B: 1 día · 8 h 30 min'],more:0,notes:[]});
 const yesterday=ask('people',[reports[1]],{from:'2026-12-23',to:'2026-12-23'});
 assert.equal(yesterday.headline,'2 personas ficharon ayer.');assert.deepEqual(yesterday.lines,['Persona A: entrada 07:00, sigue en obra o sin salida','Persona B: entrada 07:05, salida 15:35 (8 h 30 min)']);
 assert.deepEqual([ask('deliveries').headline,...ask('deliveries').lines],['3 entregas recibidas entre el martes 22/12 y el miércoles 23/12.','Cemento: 50,5 bolsa · 2 entregas','Arena: 4 m3']);
 assert.deepEqual([ask('progress').headline,...ask('progress').lines],['1 tarea con avance aprobado y 1 avance espera aprobación entre el martes 22/12 y el miércoles 23/12.','Mampostería: 40 % · aprobado el 23/12','Pintura: 10 % · espera aprobación desde el 23/12']);
 assert.deepEqual([ask('issues').headline,...ask('issues').lines],['2 incidencias informadas entre el martes 22/12 y el miércoles 23/12: 1 sigue abierta.','Caño roto · abierta · 23/12 · Baño','Andamio flojo · resuelta · 22/12']);
 assert.deepEqual([ask('evidence').headline,...ask('evidence').lines],['2 registros de obra entre el martes 22/12 y el miércoles 23/12.','miércoles 23/12: 2 registros · Mampostería']);
 assert.equal(ask('summary').headline,'Hubo movimientos en 2 días entre el martes 22/12 y el miércoles 23/12.');assert.equal(ask('summary').lines.length,2);
});
test('sin datos lo dice, avisa lo que no puede mostrar y no nombra proveedores ni remitos',()=>{
 const empty=[day(today)],period={from:today,to:today},ask=(topic,extra={})=>answerQuestion({question:'x',topic,period:{...period,...extra},today},empty);
 assert.equal(ask('people').headline,'Nadie fichó hoy.');assert.equal(ask('deliveries').headline,'No se registraron entregas de materiales hoy.');
 assert.equal(ask('progress').headline,'No se registraron avances hoy.');assert.equal(ask('issues').headline,'No se informaron incidencias hoy.');
 assert.equal(ask('evidence').headline,'No se subieron fotos, audios ni videos hoy.');assert.equal(ask('summary').headline,'Sin movimientos registrados en este día.');
 assert.match(ask('summary').notes.join(' '),/No reconocí un tema puntual/);assert.match(ask('people',{capped:true}).notes.join(' '),/como máximo 7 días/);
 assert.match(answerQuestion({question:'x',topic:'people',period,today},[day(today,{hoursComplete:false})]).notes.join(' '),/necesitan revisión/);
 const delivered=answerQuestion({question:'x',topic:'deliveries',period,today},[day(today,{deliveries:[{material:'Cal',quantity:'2',unit:'bolsa',supplier:'Corralón Reservado',reference:'R-9'}]})]);
 assert.doesNotMatch(JSON.stringify(delivered),/Reservado|R-9/);
 const long=answerQuestion({question:'x',topic:'issues',period,today},[day(today,{issues:Array.from({length:55},(_,index)=>({title:'Incidencia '+index,open:true,sector:''}))})]);
 assert.equal(long.lines.length,40);assert.equal(long.more,15);
});
test('la página responde con los partes ya autorizados y no agrega rutas ni servicios externos',()=>{
 const page=readFileSync(new URL('../src/app/(identity)/cuenta/parte/page.js',import.meta.url),'utf8'),module=readFileSync(new URL('../src/app/api/_ai/daily-questions.mjs',import.meta.url),'utf8');
 assert.match(page,/date===query\.date\?report:await store\.read\(session,\{\.\.\.query,date\}\)/);assert.match(page,/data-daily-questions/);assert.match(page,/name="pregunta"/);
 assert.doesNotMatch(module,/fetch\(|https?:|process\.env|client\.query/);
 assert.match(readFileSync(new URL('../src/app/(identity)/cuenta/parte/parte.module.css',import.meta.url),'utf8'),/@media print\{\.tools,\.ask\{display:none\}/);
});
test('lo pendiente de toda la obra: una sola lectura, sin precios ni proveedores',async()=>{
 const scope='a'.repeat(64),session={authenticated:true,verification:'clerk-production-jwt',userId:'user_Q',organizationId:'org_Q',organizationRole:'org:admin'},sql=[],calls=[];
 const rows=[{title:'Caño roto',type:'ISSUE',sector:'Baño',at:new Date('2026-12-20T15:00:00Z')},
  {title:'Cemento',type:'MATERIAL_REQUEST',unit:'bolsa',requested:'60.000',purchase:'PARTIAL',ordered:'50.000',received:'20.500',at:new Date('2026-12-18T15:00:00Z')},
  {title:'Arena',type:'MATERIAL_REQUEST',unit:'m3',requested:'4.000',purchase:null,at:new Date('2026-12-21T15:00:00Z')},
  {title:'Hierro 8',type:'MATERIAL_REQUEST',unit:'barra',requested:'30.000',purchase:'APPROVED',ordered:'30.000',received:'0.000',at:new Date('2026-12-22T15:00:00Z')},
  {title:'Cal',type:'MATERIAL_REQUEST',unit:'bolsa',requested:'5.000',purchase:'DRAFT',ordered:'5.000',received:'0.000',at:null},
  {title:'Ladrillos',type:'MATERIAL_REQUEST',unit:'u',requested:'900',purchase:'CANCELLED',ordered:'900',received:'0',at:null}];
 const workspace={integrationProject:async(current,context,writable,callback)=>{calls.push([context,writable]);return callback({query:async(statement,params)=>{sql.push([statement,params]);return {rows};}},{organizationId:'company'},scope,{id:'project_1',name:'Obra de prueba'});}};
 const standing=await createDailyReport({workspace}).standing(session,{projectId:'project_1',scope,date:'2026-12-24'});
 assert.deepEqual(calls,[[{projectId:'project_1',scope},false]]);assert.equal(sql.length,1);assert.deepEqual(sql[0][1],['project_1']);
 assert.doesNotMatch(sql[0][0],/\b(INSERT|UPDATE|DELETE)\b|unitPrice|total|supplier|reference/);assert.match(sql[0][0],/IN \('OPEN','ACKNOWLEDGED'\)/);
 assert.throws(()=>createDailyReport({workspace}).standing({authenticated:false},{projectId:'project_1',scope}),/SESSION_REQUIRED/);
 assert.deepEqual(answerStanding('openIssues',standing),{topic:'openIssues',headline:'1 incidencia sigue abierta en la obra.',lines:['Caño roto · Baño · desde el 20/12'],more:0,notes:['Es el estado de toda la obra en este momento, no de un día.']});
 const orders=answerStanding('pendingOrders',standing);
 assert.equal(orders.headline,'5 pedidos de materiales siguen pendientes.');
 assert.deepEqual(orders.lines,['Cemento: llegaron 20,5 de 50 bolsa; faltan 29,5 · desde el 18/12','Hierro 8: comprado, falta recibir 30 barra · desde el 22/12','Cal: la compra espera aprobación','Arena: pedido de 4 m3 sin compra aprobada · desde el 21/12','Ladrillos: pedido de 900 u sin compra aprobada']);
 const none={issues:[],orders:[],truncated:false};
 assert.equal(answerStanding('openIssues',none).headline,'No hay incidencias abiertas en la obra.');assert.equal(answerStanding('pendingOrders',none).headline,'No hay pedidos de materiales pendientes.');
 assert.deepEqual(STANDING_TOPICS,['openIssues','pendingOrders']);
 assert.deepEqual(answerQuestion({question:'¿Qué pasó la semana pasada?',topic:'summary',period:{from:today,to:today},today},[day(today)]).notes,[]);
});
test('el Resumen ofrece la consulta sólo a dirección y la envía a la página del parte, sin pedidos automáticos',()=>{
 const overview=readFileSync(new URL('../src/app/(identity)/cuenta/workspace-overview.js',import.meta.url),'utf8'),form=/\{canManageDecisions===true&&<form className=\{styles\.askWork\}[^\n]*<\/form>\}/.exec(overview)?.[0]||'';
 assert.match(form,/method="get" action="\/cuenta\/parte#consulta" target="_blank"/);assert.match(form,/name="obra" value=\{project\.id\}/);assert.match(form,/name="acceso" value=\{scope\}/);
 assert.match(form,/<label htmlFor="ask-work-question">Preguntale a la obra<\/label><input id="ask-work-question" name="pregunta" type="text" maxLength=\{200\}/);
 assert.doesNotMatch(form,/fetch|onSubmit|useState/);
});

