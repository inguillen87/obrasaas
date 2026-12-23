'use client';
import {useEffect,useRef,useState} from 'react';
import {useWorkspaceRequest} from './workspace-request-lifecycle';
import {recordedDuration} from './field-overtime-view';
import styles from './field-hours-report-panel.module.css';
const endpoint='/api/identity/field-operations';
const reportErrors={FIELD_HOURS_PERIOD_INVALID:'Revisá las fechas y la zona horaria confirmada.',FIELD_HOURS_PERIOD_TOO_LONG:'Elegí un período de hasta 31 días.',FIELD_HOURS_SOURCE_CHANGED:'Los fichajes o sus revisiones cambiaron. Consultá el período otra vez antes de descargar.',FIELD_HOURS_INCOMPLETE:'La fuente no está completa. Revisá el motivo antes de preparar un archivo.',FIELD_HOURS_PERMISSION_REQUIRED:'Este resumen requiere acceso vigente de administrador o director.',FIELD_HOURS_EXPORT_TOO_LARGE:'El archivo supera el tamaño permitido. Elegí un período menor.'};
const incompleteLabels={EFFECTIVE_CHRONOLOGY_UNCONFIRMED:'No se pudo confirmar la cronología completa y sus cierres. Un responsable debe revisar los fichajes y el respaldo antes de exportar.',PROJECT_LEDGER_LIMIT:'La obra supera el límite de registros de esta consulta acotada. Hace falta ampliar y verificar el circuito antes de exportar.',UNSUPPORTED_LEDGER_RECORDS:'Hay fichajes fuera del circuito de jornadas actual. El responsable debe revisar su alcance antes de exportar.',UNLOCATABLE_LEDGER_RECORD:'Hay un registro sin referencias o fecha verificables.',SHIFT_ANCHOR_INTEGRITY_REQUIRED:'Hay una jornada sin un único ingreso verificable.',PERIOD_SHIFT_LIMIT:'El período supera 200 jornadas. Elegí un intervalo menor.',SOURCE_AUDIT_CARDINALITY_REQUIRED:'Los recibos de una fuente requieren revisión de integridad.'};
const statuses={CLOSED:'Cerrada',OPEN:'Abierta',ON_BREAK:'En pausa',INTEGRITY_REVIEW_REQUIRED:'Integridad por revisar'};
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
const validMs=value=>Number.isSafeInteger(value)&&value>=0;
const zoneLabel=value=>value==='America/Argentina/Buenos_Aires'?'Argentina (Buenos Aires)':value;
// Atajos de período: la fecha de «hoy» es la de Argentina, no la del dispositivo.
const AR_ZONE='America/Argentina/Buenos_Aires';
const addDays=(date,days)=>{const value=new Date(date+'T12:00:00.000Z');value.setUTCDate(value.getUTCDate()+days);return value.toISOString().slice(0,10);};
function quickPeriod(kind,now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:AR_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(part=>[part.type,part.value]));
 const today=`${parts.year}-${parts.month}-${parts.day}`,weekday=(new Date(today+'T12:00:00.000Z').getUTCDay()+6)%7;
 if(kind==='YESTERDAY')return {fromDate:addDays(today,-1),untilDate:today};
 if(kind==='WEEK')return {fromDate:addDays(today,-weekday),untilDate:addDays(today,1)};
 return {fromDate:today,untilDate:addDays(today,1)};
}
function shiftClock(timeZone){
 let formatter;
 try {
  formatter=new Intl.DateTimeFormat('es-AR',{timeZone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'});
 } catch {
  return ()=>'Zona horaria por revisar';
 }
 return value=>{
  if(value==null)return 'Sin registro';
  const date=new Date(value);
  if(typeof value!=='string'||!Number.isFinite(date.getTime())||date.toISOString()!==value)return 'Fecha por revisar';
  return formatter.format(date);
 };
}
function reportMatches(value,expected){
 if(value?.version!==1||value.kind!=='FIELD_HOURS_REPORT'||value.scope!==expected.scope||value.projectId!==expected.projectId||value.period?.fromDate!==expected.fromDate||value.period?.untilDate!==expected.untilDate||value.period?.timeZone!==expected.timeZone||value.period.untilExclusive!==true||value.period.selection!=='SHIFT_CHECK_IN_RECORDED_AT_LOCAL_DATE'||value.period.allocation!=='WHOLE_SHIFT_NOT_SPLIT_AT_PERIOD_BOUNDARIES'||value.salaryCalculated!==false||value.paymentEnabled!==false||!Array.isArray(value.rows)||value.rows.length>200)return false;
 if(value.state==='INCOMPLETE')return value.complete===false&&value.exportable===false&&value.rows.length===0&&value.totals===null;
 if(value.state!=='COMPLETE'||value.complete!==true||value.exportable!==true||!/^[a-f0-9]{64}$/.test(value.reportDigest||'')||value.completeness?.ledgerComplete!==true||value.completeness.selectionComplete!==true||value.completeness.pagination!=='NOT_PAGINATED_SINGLE_READ_SNAPSHOT'||value.totals?.shifts!==value.rows.length)return false;
 if(!['humanCorrectedShifts','effectiveUnconfirmedShifts','closed','open','integrityReview','pendingAttendanceReview','rejectedAttendance','auditReview','closedElapsedMs','closedBreakMs','closedObservedNetMs','closedEvidenceReadyNetMs'].every(key=>validMs(value.totals[key])))return false;
 if(typeof value.totals.effectiveTotalsComplete!=='boolean'||(value.totals.effectiveTotalsComplete?![value.totals.closedEffectiveNetMs,value.totals.closedEffectiveEvidenceReadyNetMs].every(validMs):value.totals.closedEffectiveNetMs!==null||value.totals.closedEffectiveEvidenceReadyNetMs!==null))return false;
 return value.rows.every(row=>row.effective&&typeof row.effective.closed==='boolean'&&['RECORDED_OPEN','RECORDED_CLOSED','HUMAN_CORRECTED_CLOSED','UNCONFIRMED'].includes(row.effective.state)&&(row.effective.netMs===null||validMs(row.effective.netMs))&&validId(row?.workerId)&&validId(row.shiftId)&&validId(row.checkInEventId)&&(row.recordedBy===null||validId(row.recordedBy))&&(row.workerCurrentName===null||typeof row.workerCurrentName==='string')&&Object.hasOwn(statuses,row.status)&&['READY','BLOCKED','PENDING_REVIEW','REJECTED'].includes(row.evidenceStatus)&&['CONFIRMED','REVIEW_REQUIRED'].includes(row.auditStatus)&&['FULL_CLOSED_SHIFT','RECORDED_INTERVALS_ONLY_OPEN_SHIFT','UNCONFIRMED'].includes(row.durationScope)&&(row.lastRecordedAt===null||typeof row.lastRecordedAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.lastRecordedAt)&&Number.isFinite(Date.parse(row.lastRecordedAt)))&&[row.elapsedMs,row.breakMs,row.netMs].every(ms=>ms===null||validMs(ms))&&Array.isArray(row.sourceEventIds)&&row.sourceEventIds.every(validId));
}
export function FieldHoursReportPanel({projectId,scope,getSessionToken,disabled,onAccessDenied}){
 const request=useWorkspaceRequest(getSessionToken),[fromDate,setFromDate]=useState(''),[untilDate,setUntilDate]=useState(''),[timeZone,setTimeZone]=useState(''),[zoneChoice,setZoneChoice]=useState(''),[confirmed,setConfirmed]=useState(false),[result,setResult]=useState(null),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const alive=useRef(true),sequence=useRef(0),objectUrl=useRef(null),timer=useRef(null),resultFocus=useRef(null);
 useEffect(()=>{const aliveRef=alive,sequenceRef=sequence,timerRef=timer,urlRef=objectUrl;aliveRef.current=true;return()=>{aliveRef.current=false;sequenceRef.current++;clearTimeout(timerRef.current);if(urlRef.current)URL.revokeObjectURL(urlRef.current);};},[]);
 function edit(setter,value){sequence.current++;setter(value);setResult(null);setConfirmed(false);setNotice('');}
 function quick(kind){const period=quickPeriod(kind);edit(setFromDate,period.fromDate);setUntilDate(period.untilDate);setZoneChoice(AR_ZONE);setTimeZone(AR_ZONE);}
 function fail(error){if(!alive.current)return;setNotice(reportErrors[error.code]||'No se pudo consultar el resumen con tu acceso actual. Conservamos las fechas para volver a consultar.');if([401,403].includes(error.status)||['WORKSPACE_CONTEXT_CHANGED','WORKSPACE_PROJECT_UNAVAILABLE'].includes(error.code)){setResult(null);onAccessDenied?.(error);}}
 async function consume(response){if(!response.ok){let body;try{body=await response.json();}catch{/* Access denials may not contain JSON. */}throw Object.assign(new Error('Consulta sin confirmar'),{status:response.status,code:body?.code});}return response;}
 async function consult(event){
  event.preventDefault();if(busy||disabled||!confirmed)return;const current=++sequence.current,expected={projectId,scope,fromDate,untilDate,timeZone};setBusy(true);setNotice('');setResult(null);
  try{const value=await request(endpoint+'?'+new URLSearchParams({projectId,scope,hoursFrom:fromDate,hoursUntil:untilDate,hoursTimeZone:timeZone,hoursFormat:'json'}),{},async response=>{await consume(response);const body=await response.json();if(!reportMatches(body,expected))throw new Error('Resumen no coincidente');return body;});if(!alive.current||sequence.current!==current)return;setResult(value);setNotice(value.complete?'Consulta completa de las jornadas seleccionadas. Revisá los estados antes de usar el archivo.':'No se obtuvo una fuente completa; no se habilitó la descarga.');setTimeout(()=>{if(alive.current&&sequence.current===current)resultFocus.current?.focus();},0);}catch(error){if(sequence.current===current)fail(error);}finally{if(alive.current&&sequence.current===current)setBusy(false);}
 }
 async function download(){
  if(busy||disabled||!result?.exportable)return;const current=++sequence.current,selected=result;setBusy(true);setNotice('');
  try{const blob=await request(endpoint+'?'+new URLSearchParams({projectId,scope,hoursFrom:selected.period.fromDate,hoursUntil:selected.period.untilDate,hoursTimeZone:selected.period.timeZone,hoursFormat:'csv',expectedHoursDigest:selected.reportDigest}),{},async response=>{await consume(response);if(response.headers.get('x-obrasaas-hours-digest')!==selected.reportDigest)throw new Error('Resumen cambiado');const value=await response.blob();if(!value.size||value.size>3*1024*1024||value.type.split(';')[0]!=='text/csv')throw new Error('Archivo no coincidente');return value;});if(!alive.current||sequence.current!==current)return;clearTimeout(timer.current);if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);const href=URL.createObjectURL(blob);objectUrl.current=href;const link=document.createElement('a');link.href=href;link.download=`jornadas-${selected.period.fromDate}-${selected.period.untilDate}-hasta-exclusivo.csv`;link.rel='noopener';document.body.append(link);link.click();link.remove();timer.current=setTimeout(()=>{URL.revokeObjectURL(href);if(objectUrl.current===href)objectUrl.current=null;},250);setNotice('CSV obtenido con los mismos fichajes y revisiones consultados.');}catch(error){if(sequence.current===current){if(['FIELD_HOURS_SOURCE_CHANGED','FIELD_HOURS_INCOMPLETE'].includes(error.code))setResult(null);fail(error);}}finally{if(alive.current&&sequence.current===current)setBusy(false);}
 }
 const localTime=result?.complete?shiftClock(result.period.timeZone):null;
 return <details className={styles.panel}>
  <summary>Resumen de jornadas</summary>
  <p className={styles.intro}>Tocá «Hoy» para ver el parte del día, o elegí un período por fecha de ingreso para consultar las jornadas y preparar su archivo.</p>
  <details className={styles.rules}><summary>Cómo se seleccionan las jornadas</summary><p>Se incluyen las jornadas cuyo ingreso cae en el período y su duración completa, aunque la salida ocurra después. Las jornadas iniciadas antes quedan fuera; no se reparte tiempo entre períodos.</p><p>El respaldo requiere fichajes verificados o aprobados y recibos confirmados. El archivo conserva fichajes, pausas y revisiones; no calcula remuneraciones ni autoriza pagos.</p></details>
  <form className={styles.form} onSubmit={consult}><fieldset disabled={disabled||busy}>
   <legend>Período a consultar</legend>
   <div className={styles.quick} role="group" aria-label="Atajos de período"><button type="button" onClick={()=>quick('TODAY')}>Hoy</button><button type="button" onClick={()=>quick('YESTERDAY')}>Ayer</button><button type="button" onClick={()=>quick('WEEK')}>Esta semana</button><small>Completan las fechas con la hora de Argentina. Después confirmá y consultá.</small></div>
   <div className={styles.dateFields}><label>Desde, incluido<input type="date" required value={fromDate} onChange={event=>edit(setFromDate,event.target.value)}/></label><label>Hasta, excluido<input type="date" required value={untilDate} onChange={event=>edit(setUntilDate,event.target.value)}/></label></div>
   <label className={styles.zone}>Zona horaria<select required value={zoneChoice} onChange={event=>{const choice=event.target.value;edit(setZoneChoice,choice);setTimeZone(choice==='America/Argentina/Buenos_Aires'?choice:'');}}><option value="">Elegí la zona acordada</option><option value="America/Argentina/Buenos_Aires">Argentina (Buenos Aires)</option><option value="OTHER">Usar otra zona (avanzado)</option></select></label>
   {zoneChoice==='OTHER'&&<label className={styles.extraZone}>Otra zona horaria<input required value={timeZone} maxLength={100} placeholder="Identificador acordado, por ejemplo Europe/Madrid" onChange={event=>edit(setTimeZone,event.target.value)}/><small>Usá esta opción sólo cuando el responsable haya confirmado otra zona.</small></label>}
   <label className={styles.check}><input type="checkbox" required checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/><span>Confirmo estas fechas, la zona y la selección por fecha de ingreso.</span></label>
   <button className={styles.submit} type="submit" disabled={!confirmed}>Consultar jornadas</button>
  </fieldset></form>
  <p className={styles.status} role="status" aria-live="polite">{busy?'Consultando con tu acceso vigente…':notice}</p>
  {result&&<div ref={resultFocus} tabIndex={-1} className={styles.result}>{result.complete?<>
   <h4>{result.rows.length} {result.rows.length===1?'jornada':'jornadas'} en la consulta completa</h4>
   <p className={styles.context}>Zona: {zoneLabel(result.period.timeZone)}. Hasta {result.period.untilDate}, excluido.</p>
   {result.rows.length===0&&<p className={styles.none}>Nadie fichó en este período. Probá con «Esta semana» o elegí otras fechas.</p>}
   <dl className={styles.metrics}><div><dt>Netas observadas</dt><dd>{recordedDuration(result.totals.closedObservedNetMs)}<small>Según fichajes de jornadas cerradas</small></dd></div><div><dt>Con respaldo confirmado</dt><dd>{recordedDuration(result.totals.closedEvidenceReadyNetMs)}<small>Fichajes y recibos confirmados</small></dd></div><div><dt>Netas efectivas</dt><dd>{result.totals.effectiveTotalsComplete?recordedDuration(result.totals.closedEffectiveNetMs):'Sin confirmar'}<small>{result.totals.effectiveTotalsComplete?`Incluyen ${result.totals.humanCorrectedShifts} cierres aprobados por un responsable`:`${result.totals.effectiveUnconfirmedShifts} jornadas necesitan revisar su respaldo efectivo`}</small></dd></div></dl>
   {[result.totals.open,result.totals.pendingAttendanceReview,result.totals.rejectedAttendance,result.totals.integrityReview,result.totals.auditReview].some(count=>count>0)?<ul className={styles.pending} aria-label="Jornadas que requieren atención">{[[result.totals.open,'Abiertas'],[result.totals.pendingAttendanceReview,'Fichajes por revisar'],[result.totals.rejectedAttendance,'Revisión rechazada'],[result.totals.integrityReview,'Integridad por revisar'],[result.totals.auditReview,'Recibos por revisar']].filter(([count])=>count>0).map(([count,label])=><li key={label}><span>{label}</span><span>{count}</span></li>)}</ul>:<p className={styles.clear}>Sin pendientes en los estados informados.</p>}
   <button className={styles.download} type="button" disabled={disabled||busy} onClick={download}>Descargar CSV de esta consulta</button>
   <details className={styles.rows}>
    <summary>Ver jornadas y sus estados ({result.rows.length})</summary>
    <p>Horarios de {zoneLabel(result.period.timeZone)}. Los nombres corresponden a la ficha actual.</p>
    {result.rows.map(row=><article className={styles.card} key={row.checkInEventId}>
     <strong>{row.workerCurrentName||'Ficha sin nombre disponible'}</strong>
     <p>{row.localStartDate} · {statuses[row.status]||'Estado por revisar'} · neto observado {recordedDuration(row.netMs)}</p>
     <p>Entrada registrada: {localTime(row.startedAt)}<br/>Salida registrada: {localTime(row.endedAt)}<br/>Pausas registradas: {recordedDuration(row.breakMs)}</p>
     {row.effective.state==='UNCONFIRMED'&&<p>Las horas efectivas de esta jornada siguen sin confirmar. Se conservan los fichajes y sus tiempos observados para revisar.</p>}
     {row.effective.basis==='HUMAN_APPROVED'&&<p>Cierre efectivo aprobado: {localTime(row.effective.endedAt)}. Neto efectivo {recordedDuration(row.effective.netMs)}. Los fichajes originales se conservan.</p>}
     {row.durationScope==='RECORDED_INTERVALS_ONLY_OPEN_SHIFT'&&!row.effective.closed&&<p>Tiempo parcial hasta el último fichaje {localTime(row.lastRecordedAt)}. {row.status==='ON_BREAK'&&'Pausa en curso. '}Falta registrar la salida. Neto definitivo pendiente.</p>}
     <p>{row.evidenceStatus==='READY'?'Fichajes verificados o aprobados':row.evidenceStatus==='PENDING_REVIEW'?'Faltan revisiones':row.evidenceStatus==='REJECTED'?'Revisión rechazada':'Integridad pendiente'} · {row.auditStatus==='CONFIRMED'?'Recibos confirmados':'Recibos por revisar'}.</p>
     <details><summary>Referencias del registro</summary><small className={styles.sourceReference}>Persona que registró: {row.recordedBy}. Ficha actual: {row.workerId}. Jornada: {row.shiftId}. {row.sourceEventIds.length} fichajes fuente.</small></details>
    </article>)}
   </details>
   <details className={styles.reference}><summary>Referencias de la consulta</summary><small className={styles.sourceReference}>Referencia de consulta: {result.reportDigest}.</small></details>
  </>:<p className={styles.alert} role="alert">{incompleteLabels[result.completeness?.reason]||'No se confirmó la integridad y completitud de la fuente.'} No se muestran totales ni una exportación parcial.</p>}</div>}
 </details>;
}
