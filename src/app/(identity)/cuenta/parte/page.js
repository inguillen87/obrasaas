import {headers} from 'next/headers';
import Link from 'next/link';
import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {WorkspaceError} from '../../../../lib/workspace-policy.mjs';
import {createDailyReport,dailyReportQuery,dailyReportShareText,dailyReportSummary,dailyReportTimeline,shiftDate,DAILY_REPORT_ZONE} from '../../../api/_ai/daily-report.mjs';
import {QUESTION_EXAMPLES,QUESTION_MAX_LENGTH,STANDING_TOPICS,answerQuestion,answerStanding,questionDays,questionPeriod,questionText,questionTopic} from '../../../api/_ai/daily-questions.mjs';
import {CopyButton,PrintButton} from './print-button';
import {productionAttendanceNotice} from '../../../api/_ai/attendance-notice-runtime.mjs';
import {attendanceNoticeAction} from './actions';
import {ReportPhoto} from './photo';
import styles from './parte.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Parte diario · ObraSaaS',robots:{index:false,follow:false}};
const clock=value=>value?new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:DAILY_REPORT_ZONE}).format(new Date(value)):'—';
const longDate=date=>{const label=new Intl.DateTimeFormat('es-AR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00.000Z'));return label[0].toUpperCase()+label.slice(1);};
const duration=ms=>Number.isSafeInteger(ms)?`${Math.floor(ms/3600000)} h ${Math.floor(ms%3600000/60000)} min`:'—';
const quantity=value=>{const number=Number(value);return Number.isFinite(number)?new Intl.NumberFormat('es-AR',{maximumFractionDigits:3}).format(number):value;};
function Block({id,title,count,children}){return count===0?null:<section className={styles.block} id={id} tabIndex={-1}><h2>{title}<span>{count}</span></h2>{children}</section>;}
// Cada número lleva a su detalle; en cero queda apagado y no es un enlace.
function Figures({report}){
 const worked=report.people.reduce((sum,row)=>sum+(Number.isSafeInteger(row.netMs)?row.netMs:0),0),people=new Set(report.people.map(row=>row.name)).size,open=report.issues.filter(row=>row.open).length;
 const rows=[['personal',people,'Personas en obra',worked>0?duration(worked)+' netas':''],['avances',report.progress.length,'Avances',report.progress.some(row=>!row.approved)?report.progress.filter(row=>!row.approved).length+' sin aprobar':''],['materiales',report.deliveries.length,'Entregas',''],['registros',report.evidence.length,'Fotos y audios',report.evidence.some(row=>!row.reviewed)?report.evidence.filter(row=>!row.reviewed).length+' sin revisar':''],['incidencias',report.issues.length,'Incidencias',open>0?open+(open===1?' abierta':' abiertas'):'']];
 return <ul className={styles.figures} aria-label="Resumen del día">{rows.map(([id,count,label,detail])=><li key={id} data-zero={count===0||undefined} data-alert={id==='incidencias'&&detail!==''||undefined}><strong>{count}</strong>{count===0?<span>{label}</span>:<a href={'#'+id}>{label}</a>}{detail&&<small>{detail}</small>}</li>)}</ul>;
}
function Timeline({line}){
 if(!line)return null;
 return <section className={styles.timeline} aria-labelledby="linea-del-dia" data-day-timeline><h2 id="linea-del-dia">Línea del día</h2>
  <div className={styles.axis} aria-hidden="true">{line.hours.map(hour=><span key={hour.value} style={{left:hour.left+'%'}}>{hour.value}</span>)}</div>
  <ol>{line.lanes.map((lane,index)=><li key={index} data-lane={lane.key}><span className={styles.laneName}>{lane.title}</span><div className={styles.track}>{line.hours.map(hour=><i key={hour.value} aria-hidden="true" style={{left:hour.left+'%'}}/>)}{line.now!==null&&<i aria-hidden="true" className={styles.nowLine} style={{left:line.now+'%'}}/>}{lane.marks.map((mark,position)=><a key={position} href={'#'+lane.target} className={mark.width===undefined?styles.point:styles.bar} data-open={mark.open||undefined} data-review={mark.review||undefined} data-side={mark.left>50?'left':undefined} aria-label={mark.tip} data-tip={mark.tip} style={mark.width===undefined?{left:mark.left+'%'}:{left:mark.left+'%',width:mark.width+'%'}}/>)}</div></li>)}</ol>
  {line.more>0&&<p className={styles.empty}>y {line.more===1?'1 persona más':line.more+' personas más'} en el detalle.</p>}
 </section>;
}
function Problem({error}){
 const code=error instanceof WorkspaceError?error.code:'';
 const message=['SESSION_REQUIRED','SESSION_INVALID','WORKSPACE_SESSION_REQUIRED'].includes(code)||error?.status===401?'Tu sesión venció. Ingresá otra vez y abrí el parte desde el Resumen de la obra.':code==='WORKSPACE_INTEGRATION_PERMISSION_REQUIRED'||error?.status===403?'El parte diario está disponible para administración y dirección de la obra.':code==='DAILY_REPORT_QUERY_INVALID'||error?.status===409||error?.status===404?'Este enlace ya no es válido. Abrí el parte otra vez desde el Resumen de la obra.':'No se pudo armar el parte en este momento. Volvé a cargar la página.';
 return <section className={styles.page}><h1>Parte diario</h1><p className={styles.warning} role="alert">{message}</p><p><Link className={styles.link} href="/cuenta">Volver a mi cuenta</Link></p></section>;
}
async function load(searchParams){
 try{
  const params=await searchParams,query=dailyReportQuery(params),session=await verifyWorkspaceSession(await headers()),store=createDailyReport({workspace:productionWorkspace}),report=await store.read(session,query),question=questionText(params?.pregunta),outcome=typeof params?.aviso==='string'?params.aviso:'';
  let notice=null;try{notice=await productionAttendanceNotice.read(session,query);}catch(error){if(!(error instanceof WorkspaceError))console.error('ATTENDANCE_NOTICE_UNAVAILABLE');}
  let previous=null;if([report.people,report.progress,report.deliveries,report.evidence,report.issues].every(rows=>rows.length===0))try{previous=await store.previousDay(session,query);}catch(error){if(!(error instanceof WorkspaceError))console.error('DAILY_REPORT_PREVIOUS_UNAVAILABLE');}
  if(!question)return {query,report,question,notice,outcome,previous};
  // La respuesta sale de los mismos partes, uno por día y de a uno, sin consultas nuevas.
  try{
   const topic=questionTopic(question);
   if(STANDING_TOPICS.includes(topic))return {query,report,question,notice,outcome,answer:answerStanding(topic,await store.standing(session,query))};
   const period=questionPeriod(question,query.today,query.date),reports=[];
   for(const date of questionDays(period))reports.push(date===query.date?report:await store.read(session,{...query,date}));
   return {query,report,question,notice,outcome,answer:answerQuestion({question,topic,period,today:query.today},reports)};
  }catch(error){if(!(error instanceof WorkspaceError))console.error('DAILY_QUESTION_UNAVAILABLE');return {query,report,question,notice,outcome,answerFailed:true};}
 }
 catch(error){if(!(error instanceof WorkspaceError))console.error('DAILY_REPORT_UNAVAILABLE');return {error};}
}
export default async function DailyReportPage({searchParams}){
 const {query,report,error,question,answer,answerFailed,notice,outcome,previous}=await load(searchParams);
 if(!report)return <Problem error={error}/>;
 const share=dailyReportShareText(report,longDate(report.date));
 const link=(date,ask)=>'/cuenta/parte?'+new URLSearchParams({obra:query.projectId,acceso:query.scope,fecha:date,...(ask?{pregunta:ask}:{})})+(ask?'#consulta':'');
 const ask=<section className={styles.ask} id="consulta" aria-labelledby="consulta-titulo" data-daily-questions>
   <h2 id="consulta-titulo">Preguntale a la obra</h2>
   <form className={styles.askForm} method="get" action="/cuenta/parte#consulta"><input type="hidden" name="obra" value={query.projectId}/><input type="hidden" name="acceso" value={query.scope}/><input type="hidden" name="fecha" value={query.date}/><label className={styles.askLabel} htmlFor="pregunta">Escribí tu pregunta sobre fichajes, materiales, pedidos, avances, incidencias o fotos</label><input className={styles.askInput} id="pregunta" name="pregunta" type="text" maxLength={QUESTION_MAX_LENGTH} defaultValue={question} placeholder="¿Quién fichó ayer?" autoComplete="off" required/><button className={styles.askButton} type="submit">Consultar</button></form>
   <p className={styles.chips}>{QUESTION_EXAMPLES.map(example=><a key={example} href={link(query.date,example)}>{example}</a>)}</p>
   {answer&&<div className={styles.answer} role="status" data-question-topic={answer.topic}><p className={styles.answerHead}>{answer.headline}</p>{answer.lines.length>0&&<ul>{answer.lines.map((line,index)=><li key={index}>{line}</li>)}{answer.more>0&&<li>y {answer.more} más</li>}</ul>}{answer.notes.map((note,index)=><small key={index}>{note}</small>)}<small>Responde sólo con lo registrado en la obra{STANDING_TOPICS.includes(answer.topic)?'':', hasta siete días por consulta'}.</small></div>}
   {answerFailed&&<p className={styles.warning} role="alert">No se pudo responder en este momento. Probá otra vez.</p>}
  </section>;
 const missing=[['avances',report.progress],['entregas',report.deliveries],['fotos o audios',report.evidence],['incidencias',report.issues]].filter(([,rows])=>rows.length===0).map(([label])=>label);
 // Si vino a preguntar, la respuesta va primero; si no, primero el día.
 return <article className={styles.page} data-daily-report>
  <nav className={styles.tools} aria-label="Elegir día"><a className={styles.link} href={link(shiftDate(query.date,-1))}>← Día anterior</a>{query.date<query.today&&<a className={styles.link} href={link(shiftDate(query.date,1))}>Día siguiente →</a>}{query.date!==query.today&&<a className={styles.link} href={link(query.today)}>Hoy</a>}<span className={styles.share}><a className={styles.whatsapp} href={'https://wa.me/?text='+encodeURIComponent(share)} target="_blank" rel="noopener noreferrer" data-share-whatsapp>Compartir por WhatsApp</a><CopyButton className={styles.copy} text={share}/><PrintButton className={styles.print}/></span></nav>
  {question&&ask}
  <header className={styles.top}><p className={styles.eyebrow}>Parte diario de obra</p><h1>{report.projectName}</h1><p className={styles.date}>{longDate(report.date)}</p><p className={styles.summary}>{dailyReportSummary(report)}</p></header>
  <Figures report={report}/>
  <Timeline line={dailyReportTimeline(report,{today:query.today})}/>
  {!report.hoursComplete&&<p className={styles.warning}>Los fichajes de este día necesitan una revisión antes de mostrarse. Consultalos en Jornada y avances.</p>}
  <div className={styles.bento}>
  <Block id="personal" title="Personal en obra" count={new Set(report.people.map(row=>row.name)).size}><div className={styles.scroll}><table className={styles.table}><thead><tr><th>Persona</th><th>Entrada</th><th>Salida</th><th>Tiempo neto</th></tr></thead><tbody>{report.people.map((row,index)=><tr key={index}><th scope="row">{row.name}{row.review&&<small>Fichaje por revisar</small>}</th><td>{clock(row.startedAt)}</td><td>{row.endedAt?clock(row.endedAt):'En obra o sin salida'}</td><td>{duration(row.netMs)}</td></tr>)}</tbody></table></div></Block>
  <Block id="avances" title="Avance de tareas" count={report.progress.length}><ul className={styles.list}>{report.progress.map((row,index)=><li key={index}><strong>{row.task}</strong>{row.percent!==null&&<b>{quantity(row.percent)} %</b>}<small>{row.approved?'Aprobado':'Espera aprobación'} · {clock(row.at)}{row.worker&&' · '+row.worker}</small></li>)}</ul></Block>
  <Block id="materiales" title="Materiales recibidos" count={report.deliveries.length}><div className={styles.scroll}><table className={styles.table}><thead><tr><th>Material</th><th>Cantidad</th><th>Proveedor</th><th>Remito</th><th>Hora</th></tr></thead><tbody>{report.deliveries.map((row,index)=><tr key={index}><th scope="row">{row.material}</th><td>{quantity(row.quantity)} {row.unit}</td><td>{row.supplier||'—'}</td><td>{row.reference||'—'}</td><td>{clock(row.at)}</td></tr>)}</tbody></table></div></Block>
  <Block id="registros" title="Fotos, audios y videos" count={report.evidence.length}><ul className={styles.media}>{report.evidence.map((row,index)=><li key={index} data-has-photo={row.photo||undefined}>{row.photo&&<ReportPhoto projectId={query.projectId} scope={query.scope} evidenceId={row.id} alt={row.caption||row.task||row.kind} className={styles.photo}/>}<strong>{row.task||row.kind}</strong>{row.caption&&<p>{row.caption}</p>}<small>{row.kind} · {clock(row.at)}{row.worker&&' · '+row.worker}{!row.reviewed&&' · sin revisar'}</small></li>)}</ul></Block>
  <Block id="incidencias" title="Incidencias" count={report.issues.length}><ul className={styles.list}>{report.issues.map((row,index)=><li key={index}><strong>{row.title}</strong>{row.description&&<p>{row.description}</p>}<small>{row.open?'Abierta':'Resuelta'} · {clock(row.at)}{row.sector&&' · '+row.sector}</small></li>)}</ul></Block>
  </div>
  {!previous&&(report.people.length===0||missing.length>0)&&<p className={styles.empty} data-day-missing>Sin registros este día: {[...(report.people.length===0?['fichajes']:[]),...missing].join(', ')}.</p>}
  {previous&&<p className={styles.previous} data-previous-day><span>Este día no tiene registros.</span><a href={link(previous)}>Ver el último día con registros: {longDate(previous).toLowerCase()}</a></p>}
  {report.truncated&&<p className={styles.warning}>Hay más de 200 registros en alguna sección; se muestran los primeros.</p>}
  {!question&&ask}
  {notice&&<section className={styles.daily} id="aviso-diario" aria-labelledby="aviso-diario-titulo" data-attendance-notice={notice.enabled?'on':'off'}>
   <h2 id="aviso-diario-titulo">Aviso diario por WhatsApp</h2>
   <p>De lunes a sábado, a la hora que elijas, quienes dirigen la obra reciben un WhatsApp si a esa hora hay personas habilitadas para fichar que todavía no registraron su ingreso. El mensaje no nombra a nadie: lleva a la cuenta para ver quiénes son. Lo recibe sólo quien tiene su número vinculado y autorizó avisos en Mi WhatsApp.</p>
   <p className={styles.dailyState}>Estado: <strong>{notice.enabled?`Activado, a las ${Number(notice.time.slice(0,2))}:${notice.time.slice(3)}`:'Desactivado'}</strong></p>
   {!notice.channelReady&&<p className={styles.dailyNote}>El WhatsApp de la empresa no está activo para esta obra; mientras tanto no sale ningún aviso.</p>}
   {notice.channelReady&&!notice.templateApproved&&<p className={styles.dailyNote}>El texto del aviso todavía no figura aprobado por WhatsApp. Podés dejarlo activado: empieza a salir cuando lo aprueben y un administrador lo compruebe en Plantillas.</p>}
   {notice.lastNotice&&<p className={styles.dailyNote} data-last-notice>Último aviso, {Number(notice.lastNotice.date.slice(8))}/{Number(notice.lastNotice.date.slice(5,7))}: {[notice.lastNotice.sent>0&&`WhatsApp aceptó el envío a ${notice.lastNotice.sent===1?'1 persona':notice.lastNotice.sent+' personas'}`,notice.lastNotice.rejected>0&&`${notice.lastNotice.rejected===1?'1 no se pudo enviar':notice.lastNotice.rejected+' no se pudieron enviar'}`,notice.lastNotice.unknown>0&&`${notice.lastNotice.unknown} sin confirmar`].filter(Boolean).join(' · ')}.</p>}
   {outcome==='ok'&&<p className={styles.dailyDone} role="status">Cambio guardado.</p>}
   {outcome==='cambio'&&<p className={styles.warning} role="alert">Otra persona cambió este aviso recién. Revisá el estado y probá otra vez.</p>}
   {outcome==='permiso'&&<p className={styles.warning} role="alert">Sólo un administrador de la empresa puede cambiar este aviso.</p>}
   {outcome==='error'&&<p className={styles.warning} role="alert">No se pudo guardar el cambio. Probá otra vez.</p>}
   {notice.canManage?<form className={styles.dailyForm} action={attendanceNoticeAction}>
    <input type="hidden" name="obra" value={query.projectId}/><input type="hidden" name="acceso" value={query.scope}/><input type="hidden" name="revision" value={notice.revision}/>
    <label className={styles.dailyLabel} htmlFor="aviso-diario-hora">Hora del aviso</label>
    <select className={styles.dailySelect} id="aviso-diario-hora" name="hora" defaultValue={notice.time}>{notice.times.map(time=><option key={time} value={time}>{Number(time.slice(0,2))}:{time.slice(3)}</option>)}</select>
    {notice.enabled?<><button className={styles.askButton} type="submit" name="estado" value="guardar">Guardar hora</button><button className={styles.dailyOff} type="submit" name="estado" value="desactivar">Desactivar aviso diario</button></>:<button className={styles.askButton} type="submit" name="estado" value="activar">Activar aviso diario</button>}
   </form>:<p className={styles.dailyNote}>Lo activa o desactiva un administrador de la empresa.</p>}
  </section>}
  <footer className={styles.foot}>Armado con lo registrado en ObraSaaS hasta el momento de la consulta. Horarios de Argentina.</footer>
 </article>;
}
