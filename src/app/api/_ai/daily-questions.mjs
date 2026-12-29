import {argentineToday,dailyReportSummary,shiftDate,DAILY_REPORT_ZONE} from './daily-report.mjs';

// Preguntas sobre la obra: reconoce el tema y el período por palabras y responde
// sólo con lo ya registrado. No interpreta, no estima y no envía datos a ningún servicio.
export const QUESTION_MAX_DAYS=7,QUESTION_MAX_LENGTH=200;
export const QUESTION_EXAMPLES=['¿Quién fichó hoy?','¿Quién fichó ayer?','¿Qué materiales llegaron esta semana?','¿Qué avances hubo esta semana?','¿Qué incidencias siguen abiertas?','¿Qué pedidos faltan llegar?'];
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'],WEEKDAYS=['domingo','lunes','martes','miercoles','jueves','viernes','sabado'];
export const questionText=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,QUESTION_MAX_LENGTH):'';
const plain=value=>questionText(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const weekday=date=>new Date(date+'T12:00:00.000Z').getUTCDay();
const realDate=(year,month,day)=>{const date=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,value=new Date(date+'T12:00:00.000Z');return Number.isFinite(value.getTime())&&value.toISOString().slice(0,10)===date?date:null;};
// El período nunca pasa de hoy ni de siete días; sin pista de fecha vale el día que se está mirando.
export function questionPeriod(question,today,fallback=today){
 const q=plain(question),one=date=>({from:date,to:date}),year=Number(today.slice(0,4));
 if(/\b(mes|meses|ano|anos|quincena|siempre|historico)\b/.test(q))return {from:shiftDate(today,1-QUESTION_MAX_DAYS),to:today,capped:true};
 const last=q.match(/\bultimos? (\d{1,2}) dias?\b/);
 if(last){const days=Math.max(1,Number(last[1]));return {from:shiftDate(today,1-Math.min(days,QUESTION_MAX_DAYS)),to:today,...(days>QUESTION_MAX_DAYS?{capped:true}:{})};}
 const monday=shiftDate(today,-((weekday(today)+6)%7));
 if(/\bsemana (pasada|anterior)\b/.test(q))return {from:shiftDate(monday,-7),to:shiftDate(monday,-1)};
 if(/\bsemana\b/.test(q))return {from:monday,to:today};
 if(/\b(anteayer|antes de ayer|antier)\b/.test(q))return one(shiftDate(today,-2));
 if(/\bayer\b/.test(q))return one(shiftDate(today,-1));
 if(/\bhoy\b/.test(q))return one(today);
 const numeric=q.match(/\b(\d{1,2})[/-](\d{1,2})\b/),named=q.match(new RegExp('\\b(\\d{1,2}) de ('+MONTHS.join('|')+')\\b'));
 if(numeric||named){
  const day=Number((numeric||named)[1]),month=numeric?Number(numeric[2]):MONTHS.indexOf(named[2])+1,current=realDate(year,month,day),date=current&&current<=today?current:realDate(year-1,month,day);
  return date?one(date):{...one(fallback),unknownDate:true};
 }
 const name=WEEKDAYS.findIndex(day=>new RegExp('\\b'+day+'\\b').test(q));
 if(name>=0)return one(shiftDate(today,-(((weekday(today)-name+7)%7)||7)));
 return one(fallback<=today?fallback:today);
}
const TOPICS=[
 ['people',/\bquien(es)?\b|fich/],
 ['issues',/incidenc|problema|accident|reclamo|riesgo|rotur|falla/],
 ['deliveries',/material|entreg|recib|remito|proveedor|lleg[oa]|llegaron|cemento|hierro|arena|ladrillo|cal\b|bolsa/],
 ['progress',/avanc|avanz|progreso|tarea|termin|complet|porcentaje/],
 ['evidence',/foto|video|audio|imagen|registro/],
 ['people',/fich|vino|vinieron|falto|faltaron|asist|presente|personal|gente|obrero|cuadrilla|trabaj|horas|jornada|quien/],
];
// Temas que miran toda la obra, no un período: lo que sigue abierto o falta recibir.
export const STANDING_TOPICS=['openIssues','pendingOrders'];
export const questionTopic=question=>{const q=plain(question);
 if(TOPICS[1][1].test(q)&&/abiert|pendient|sin resolver|sigue|quedan|falta resolver/.test(q))return 'openIssues';
 if(/\b(pedidos?|compras?|ordenes|orden de compra)\b/.test(q)||TOPICS[2][1].test(q)&&/falta|pendient|por llegar|sin recibir|esperando|no lleg|todavia/.test(q))return 'pendingOrders';
 return TOPICS.find(([,pattern])=>pattern.test(q))?.[0]??'summary';};
export function questionDays({from,to}){const days=[];for(let date=from;date<=to&&days.length<QUESTION_MAX_DAYS;date=shiftDate(date,1))days.push(date);return days;}
const short=date=>`${Number(date.slice(8,10))}/${Number(date.slice(5,7))}`;
const dayName=date=>new Intl.DateTimeFormat('es-AR',{weekday:'long',timeZone:'UTC'}).format(new Date(date+'T12:00:00.000Z'));
const when=({from,to},today)=>from!==to?`entre el ${dayName(from)} ${short(from)} y el ${dayName(to)} ${short(to)}`:from===today?'hoy':from===shiftDate(today,-1)?'ayer':`el ${dayName(from)} ${short(from)}`;
const clock=value=>value?new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:DAILY_REPORT_ZONE}).format(new Date(value)):'';
const duration=ms=>`${Math.floor(ms/3600000)} h ${Math.floor(ms%3600000/60000)} min`;
const amount=value=>{const number=Number(value);return Number.isFinite(number)?new Intl.NumberFormat('es-AR',{maximumFractionDigits:3}).format(number):String(value);};
const count=(total,one,many)=>`${total} ${total===1?one:many}`;
const MAX_LINES=40;
// reports: un parte por día del período, en orden.
export function answerQuestion({question,topic,period,today},reports){
 const span=when(period,today),many=period.from!==period.to,lines=[],notes=[];let headline;
 if(period.capped)notes.push(`Se consultan como máximo ${QUESTION_MAX_DAYS} días por vez: estos son los últimos ${QUESTION_MAX_DAYS}.`);
 if(period.unknownDate)notes.push('No reconocí esa fecha o todavía no llegó: respondo con el día que estás mirando.');
 if(topic==='people'){
  const people=new Map();
  for(const report of reports)for(const row of report.people){const person=people.get(row.name)??{days:new Set(),net:0,open:false,rows:[]};person.days.add(report.date);if(Number.isSafeInteger(row.netMs))person.net+=row.netMs;else person.open=true;person.rows.push(row);people.set(row.name,person);}
  headline=people.size?`${count(people.size,'persona fichó','personas ficharon')} ${span}.`:`Nadie fichó ${span}.`;
  for(const [name,person] of [...people].sort((a,b)=>a[0].localeCompare(b[0],'es')))lines.push(many?`${name}: ${count(person.days.size,'día','días')}${person.net?' · '+duration(person.net):''}${person.open?' · con una jornada sin salida':''}`:`${name}: `+person.rows.map(row=>`entrada ${clock(row.startedAt)}, ${row.endedAt?'salida '+clock(row.endedAt):'sigue en obra o sin salida'}`).join('; ')+(person.net?` (${duration(person.net)})`:''));
  if(reports.some(report=>!report.hoursComplete))notes.push('Hay fichajes que necesitan revisión y no se muestran. Consultalos en Jornada y avances.');
 }else if(topic==='deliveries'){
  const materials=new Map();let total=0;
  for(const report of reports)for(const row of report.deliveries){total++;const key=row.material+'\u0000'+row.unit,item=materials.get(key)??{material:row.material,unit:row.unit,quantity:0,exact:true,times:0};const number=Number(row.quantity);if(Number.isFinite(number))item.quantity+=number;else item.exact=false;item.times++;materials.set(key,item);}
  headline=total?`${count(total,'entrega recibida','entregas recibidas')} ${span}.`:`No se registraron entregas de materiales ${span}.`;
  for(const item of materials.values())lines.push(`${item.material}: ${item.exact?amount(Math.round(item.quantity*1000)/1000)+' '+item.unit:'cantidad sin número'}`.trim()+(item.times>1?` · ${item.times} entregas`:''));
 }else if(topic==='progress'){
  const approved=new Map(),pending=[];
  for(const report of reports)for(const row of report.progress){if(row.approved)approved.set(row.task,{...row,date:report.date});else pending.push({...row,date:report.date});}
  headline=approved.size||pending.length?[approved.size&&count(approved.size,'tarea con avance aprobado','tareas con avance aprobado'),pending.length&&count(pending.length,'avance espera aprobación','avances esperan aprobación')].filter(Boolean).join(' y ')+` ${span}.`:`No se registraron avances ${span}.`;
  for(const [task,row] of approved)lines.push(`${task}${row.percent===null?'':': '+amount(row.percent)+' %'} · aprobado${many?' el '+short(row.date):''}`);
  for(const row of pending)lines.push(`${row.task}${row.percent===null?'':': '+amount(row.percent)+' %'} · espera aprobación${many?' desde el '+short(row.date):''}`);
 }else if(topic==='issues'){
  const issues=reports.flatMap(report=>report.issues.map(row=>({...row,date:report.date}))),open=issues.filter(row=>row.open).length;
  headline=issues.length?`${count(issues.length,'incidencia informada','incidencias informadas')} ${span}: ${open===0?'ninguna sigue abierta':count(open,'sigue abierta','siguen abiertas')}.`:`No se informaron incidencias ${span}.`;
  for(const row of issues.sort((a,b)=>Number(b.open)-Number(a.open)))lines.push(`${row.title} · ${row.open?'abierta':'resuelta'}${many?' · '+short(row.date):''}${row.sector?' · '+row.sector:''}`);
  notes.push('Se cuentan las incidencias informadas en ese período. Para ver todas las pendientes preguntá «¿Qué incidencias siguen abiertas?».');
 }else if(topic==='evidence'){
  const total=reports.reduce((sum,report)=>sum+report.evidence.length,0);
  headline=total?`${count(total,'registro de obra','registros de obra')} ${span}.`:`No se subieron fotos, audios ni videos ${span}.`;
  for(const report of reports)if(report.evidence.length){const tasks=[...new Set(report.evidence.map(row=>row.task).filter(Boolean))];lines.push(`${many?dayName(report.date)+' '+short(report.date)+': ':''}${count(report.evidence.length,'registro','registros')}${tasks.length?' · '+tasks.slice(0,4).join(', ')+(tasks.length>4?' y más':''):''}`);}
 }else{
  const active=reports.filter(report=>report.people.length+report.progress.length+report.deliveries.length+report.evidence.length+report.issues.length>0);
  headline=many?(active.length?`Hubo movimientos en ${count(active.length,'día','días')} ${span}.`:`Sin movimientos registrados ${span}.`):dailyReportSummary(reports[0]);
  if(many)for(const report of active)lines.push(`${dayName(report.date)} ${short(report.date)}: ${dailyReportSummary(report)}`);
  if(questionText(question)&&!/\b(paso|pasaron|resumen|movimientos?|novedad(es)?)\b/.test(plain(question)))notes.push('No reconocí un tema puntual, así que va el resumen. Podés preguntar por fichajes, materiales, avances, incidencias, pedidos o fotos.');
 }
 if(reports.some(report=>report.truncated))notes.push('Algún día tiene más de 200 registros en una sección; se cuentan los primeros.');
 return {topic,from:period.from,to:period.to,headline:headline[0].toUpperCase()+headline.slice(1),lines:lines.slice(0,MAX_LINES),more:Math.max(0,lines.length-MAX_LINES),notes};
}
// standing: lo que devuelve createDailyReport().standing.
export function answerStanding(topic,standing,now=new Date()){
 const since=at=>at?' · desde el '+short(argentineToday(new Date(at))):'',lines=[],notes=[];let headline;
 if(topic==='openIssues'){
  headline=standing.issues.length?`${count(standing.issues.length,'incidencia sigue abierta','incidencias siguen abiertas')} en la obra.`:'No hay incidencias abiertas en la obra.';
  for(const row of standing.issues)lines.push(`${row.title}${row.sector?' · '+row.sector:''}${since(row.at)}`);
 }else{
  headline=standing.orders.length?`${count(standing.orders.length,'pedido de material sigue pendiente','pedidos de materiales siguen pendientes')}.`:'No hay pedidos de materiales pendientes.';
  const rank={PARTIAL:0,APPROVED:1,DRAFT:2,NONE:3};
  for(const row of [...standing.orders].sort((a,b)=>rank[a.state]-rank[b.state])){
   const ordered=Number(row.ordered),received=Number(row.received),left=Number.isFinite(ordered)&&Number.isFinite(received)?Math.round((ordered-received)*1000)/1000:null,unit=row.unit?' '+row.unit:'';
   const status=row.state==='PARTIAL'&&left!==null?`llegaron ${amount(received)} de ${amount(ordered)}${unit}; faltan ${amount(left)}`:row.state==='PARTIAL'?'llegó una parte':row.state==='APPROVED'?`comprado, falta recibir${Number.isFinite(ordered)?' '+amount(ordered)+unit:''}`:row.state==='DRAFT'?'la compra espera aprobación':`pedido${row.requested?' de '+amount(row.requested)+unit:''} sin compra aprobada`;
   lines.push(`${row.material}: ${status}${since(row.at)}`);
  }
 }
 if(standing.truncated)notes.push('Hay más de 200 pendientes; se muestran los primeros.');
 notes.push('Es el estado de toda la obra en este momento, no de un día.');
 return {topic,headline,lines:lines.slice(0,MAX_LINES),more:Math.max(0,lines.length-MAX_LINES),notes};
}
