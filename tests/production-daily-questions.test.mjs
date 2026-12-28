import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {QUESTION_EXAMPLES,QUESTION_MAX_DAYS,answerQuestion,questionDays,questionPeriod,questionText,questionTopic} from '../src/app/api/_ai/daily-questions.mjs';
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
 const topics={'¿Quién fichó ayer?':'people','quienes faltaron':'people','cuantas horas trabajaron':'people','¿Qué materiales llegaron?':'deliveries','llegó el cemento':'deliveries','¿Qué avances hubo?':'progress','tareas terminadas':'progress','¿Qué incidencias hubo?':'issues','hubo algún problema':'issues','fotos de hoy':'evidence','¿Qué pasó la semana pasada?':'summary','':'summary'};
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
