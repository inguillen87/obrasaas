import {headers} from 'next/headers';
import Link from 'next/link';
import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {productionWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {WorkspaceError} from '../../../../lib/workspace-policy.mjs';
import {createDailyReport,dailyReportQuery,dailyReportShareText,dailyReportSummary,shiftDate,DAILY_REPORT_ZONE} from '../../../api/_ai/daily-report.mjs';
import {CopyButton,PrintButton} from './print-button';
import {ReportPhoto} from './photo';
import styles from './parte.module.css';
export const dynamic='force-dynamic';
export const metadata={title:'Parte diario · ObraSaaS',robots:{index:false,follow:false}};
const clock=value=>value?new Intl.DateTimeFormat('es-AR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:DAILY_REPORT_ZONE}).format(new Date(value)):'—';
const longDate=date=>{const label=new Intl.DateTimeFormat('es-AR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(date+'T12:00:00.000Z'));return label[0].toUpperCase()+label.slice(1);};
const duration=ms=>Number.isSafeInteger(ms)?`${Math.floor(ms/3600000)} h ${Math.floor(ms%3600000/60000)} min`:'—';
const quantity=value=>{const number=Number(value);return Number.isFinite(number)?new Intl.NumberFormat('es-AR',{maximumFractionDigits:3}).format(number):value;};
function Block({title,count,empty,children}){return <section className={styles.block}><h2>{title}<span>{count}</span></h2>{count===0?<p className={styles.empty}>{empty}</p>:children}</section>;}
function Problem({error}){
 const code=error instanceof WorkspaceError?error.code:'';
 const message=['SESSION_REQUIRED','SESSION_INVALID','WORKSPACE_SESSION_REQUIRED'].includes(code)||error?.status===401?'Tu sesión venció. Ingresá otra vez y abrí el parte desde el Resumen de la obra.':code==='WORKSPACE_INTEGRATION_PERMISSION_REQUIRED'||error?.status===403?'El parte diario está disponible para administración y dirección de la obra.':code==='DAILY_REPORT_QUERY_INVALID'||error?.status===409||error?.status===404?'Este enlace ya no es válido. Abrí el parte otra vez desde el Resumen de la obra.':'No se pudo armar el parte en este momento. Volvé a cargar la página.';
 return <section className={styles.page}><h1>Parte diario</h1><p className={styles.warning} role="alert">{message}</p><p><Link className={styles.link} href="/cuenta">Volver a mi cuenta</Link></p></section>;
}
async function load(searchParams){
 try{const query=dailyReportQuery(await searchParams),session=await verifyWorkspaceSession(await headers());return {query,report:await createDailyReport({workspace:productionWorkspace}).read(session,query)};}
 catch(error){if(!(error instanceof WorkspaceError))console.error('DAILY_REPORT_UNAVAILABLE');return {error};}
}
export default async function DailyReportPage({searchParams}){
 const {query,report,error}=await load(searchParams);
 if(!report)return <Problem error={error}/>;
 const share=dailyReportShareText(report,longDate(report.date));
 const link=date=>'/cuenta/parte?'+new URLSearchParams({obra:query.projectId,acceso:query.scope,fecha:date});
 return <article className={styles.page} data-daily-report>
  <nav className={styles.tools} aria-label="Elegir día"><a className={styles.link} href={link(shiftDate(query.date,-1))}>← Día anterior</a>{query.date<query.today&&<a className={styles.link} href={link(shiftDate(query.date,1))}>Día siguiente →</a>}{query.date!==query.today&&<a className={styles.link} href={link(query.today)}>Hoy</a>}<span className={styles.share}><a className={styles.whatsapp} href={'https://wa.me/?text='+encodeURIComponent(share)} target="_blank" rel="noopener noreferrer" data-share-whatsapp>Compartir por WhatsApp</a><CopyButton className={styles.copy} text={share}/><PrintButton className={styles.print}/></span></nav>
  <header className={styles.top}><p className={styles.eyebrow}>Parte diario de obra</p><h1>{report.projectName}</h1><p className={styles.date}>{longDate(report.date)}</p><p className={styles.summary}>{dailyReportSummary(report)}</p></header>
  {!report.hoursComplete&&<p className={styles.warning}>Los fichajes de este día necesitan una revisión antes de mostrarse. Consultalos en Jornada y avances.</p>}
  <Block title="Personal en obra" count={report.people.length} empty="Nadie fichó en este día."><div className={styles.scroll}><table className={styles.table}><thead><tr><th>Persona</th><th>Entrada</th><th>Salida</th><th>Tiempo neto</th></tr></thead><tbody>{report.people.map((row,index)=><tr key={index}><th scope="row">{row.name}{row.review&&<small>Fichaje por revisar</small>}</th><td>{clock(row.startedAt)}</td><td>{row.endedAt?clock(row.endedAt):'En obra o sin salida'}</td><td>{duration(row.netMs)}</td></tr>)}</tbody></table></div></Block>
  <Block title="Avance de tareas" count={report.progress.length} empty="Sin avances registrados."><ul className={styles.list}>{report.progress.map((row,index)=><li key={index}><strong>{row.task}</strong>{row.percent!==null&&<b>{quantity(row.percent)} %</b>}<small>{row.approved?'Aprobado':'Espera aprobación'} · {clock(row.at)}{row.worker&&' · '+row.worker}</small></li>)}</ul></Block>
  <Block title="Materiales recibidos" count={report.deliveries.length} empty="Sin entregas registradas."><div className={styles.scroll}><table className={styles.table}><thead><tr><th>Material</th><th>Cantidad</th><th>Proveedor</th><th>Remito</th><th>Hora</th></tr></thead><tbody>{report.deliveries.map((row,index)=><tr key={index}><th scope="row">{row.material}</th><td>{quantity(row.quantity)} {row.unit}</td><td>{row.supplier||'—'}</td><td>{row.reference||'—'}</td><td>{clock(row.at)}</td></tr>)}</tbody></table></div></Block>
  <Block title="Fotos, audios y videos" count={report.evidence.length} empty="Sin registros de obra."><ul className={styles.media}>{report.evidence.map((row,index)=><li key={index} data-has-photo={row.photo||undefined}>{row.photo&&<ReportPhoto projectId={query.projectId} scope={query.scope} evidenceId={row.id} alt={row.caption||row.task||row.kind} className={styles.photo}/>}<strong>{row.task||row.kind}</strong>{row.caption&&<p>{row.caption}</p>}<small>{row.kind} · {clock(row.at)}{row.worker&&' · '+row.worker}{!row.reviewed&&' · sin revisar'}</small></li>)}</ul></Block>
  <Block title="Incidencias" count={report.issues.length} empty="Sin incidencias informadas."><ul className={styles.list}>{report.issues.map((row,index)=><li key={index}><strong>{row.title}</strong>{row.description&&<p>{row.description}</p>}<small>{row.open?'Abierta':'Resuelta'} · {clock(row.at)}{row.sector&&' · '+row.sector}</small></li>)}</ul></Block>
  {report.truncated&&<p className={styles.warning}>Hay más de 200 registros en alguna sección; se muestran los primeros.</p>}
  <footer className={styles.foot}>Armado con lo registrado en ObraSaaS hasta el momento de la consulta. Horarios de Argentina.</footer>
 </article>;
}
