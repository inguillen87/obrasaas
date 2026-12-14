'use client';
import {useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,CalendarDays,UsersRound,Package,HardHat,RefreshCw} from 'lucide-react';
import {loadedScheduleOverview} from './schedule-workbench.mjs';
import {useWorkspaceRequest} from './workspace-request-lifecycle';
import {useWorksiteLiveRefresh} from './workspace-live-refresh';
import {inventoryPendingCounts,INVENTORY_PENDING_EVENT} from './material-inventory-view.mjs';
import {FIELD_EVIDENCE_PENDING_EVENT,FIELD_PROGRESS_PENDING_EVENT} from './field-review-page-view.mjs';
import styles from './workspace.module.css';
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join('|')===keys.sort().join('|');
function decisionsSnapshot(value,projectId,scope){
 const at=value?.observedAt;
 if(!exact(value,['scope','projectId','view','observedAt','evidence','proposals','inventory'])||value.scope!==scope||value.projectId!==projectId||value.view!=='decisions'||
  typeof at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at)||!Number.isFinite(Date.parse(at))||new Date(at).toISOString()!==at||
  !exact(value.proposals,['pending'])||!Number.isSafeInteger(value.proposals.pending)||value.proposals.pending<0||
  !exact(value.evidence,['pending'])||!Number.isSafeInteger(value.evidence.pending)||value.evidence.pending<0||
  !exact(value.inventory,['canManage','pendingCounts'])||!inventoryPendingCounts({...value.inventory,inventoryFilter:'PENDING'}))throw new Error('DECISIONS_RESPONSE_UNCONFIRMED');
 return value;
}
function Decisions({projectId,scope,active,allowed,blocked,observationKey,getSessionToken,onAccessRejected}){
 const request=useWorkspaceRequest(getSessionToken),owner=[scope,projectId,observationKey,'decisions'].join(':'),latest=useRef(null),mounted=useRef(false);
 const [snapshot,setSnapshot]=useState(null),[rejectedOwner,setRejectedOwner]=useState(null);
 const rejected=rejectedOwner===owner;
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useLayoutEffect(()=>{latest.current={owner,request,active,allowed,blocked,rejected,onAccessRejected};});
 const authorityCurrent=stamp=>mounted.current&&stamp?.owner===latest.current?.owner&&stamp?.request===latest.current?.request&&latest.current.allowed;
 const usable=stamp=>authorityCurrent(stamp)&&latest.current.active&&!latest.current.blocked&&!latest.current.rejected;
 const refresh=useWorksiteLiveRefresh({
  contextKey:owner,enabled:active&&allowed&&!rejected,blocked,
  getAuthorityStamp:()=>({owner:latest.current.owner,request:latest.current.request}),
  read:async signal=>{
   const stamp={owner,request};if(!usable(stamp))throw new DOMException('Consulta cancelada.','AbortError');
   const data=await request('/api/identity/operations-status?'+new URLSearchParams({projectId,scope,view:'decisions'}),{signal,requestTimeoutMs:15000},async response=>{
    if(!response.ok){let body;try{body=await response.json();}catch{}throw Object.assign(new Error('DECISIONS_UNAVAILABLE'),{status:response.status,code:typeof body?.code==='string'?body.code:null});}
    return decisionsSnapshot(await response.json(),projectId,scope);
   });
   return {stamp,data};
  },
  apply:value=>{if(!usable(value.stamp))return false;setSnapshot(value);return {updates:false};},
  isCurrent:usable,isAuthorityCurrent:authorityCurrent,
  onAccessRejected:error=>{
   const current=latest.current;if(!mounted.current||current.owner!==owner||current.request!==request)return false;
   if(current.onAccessRejected?.(error)===false)return false;
   setSnapshot(null);setRejectedOwner(owner);return true;
  }
 });
 if(!allowed)return null;
 const data=!rejected&&snapshot?.stamp.owner===owner&&snapshot.stamp.request===request?snapshot.data:null,counts=data?.inventory.pendingCounts,status=refresh.status;
 const busy=status.state==='CONSULTING',paused=blocked||!active;
 const notice=rejected?'Tu acceso cambió. Volvé a consultar la obra antes de continuar.':
  paused?'La actualización de pendientes está en pausa mientras terminás lo preparado.':
  status.state==='OFFLINE'?'Sin conexión. Conservamos la última consulta de pendientes.':
  status.state==='HIDDEN'?'La consulta de pendientes está en pausa mientras esta pestaña no está visible.':
  ['STALE','LIMITED','ACCESS'].includes(status.state)?status.message:busy?'Consultando pendientes…':'';
 const open=(event,eventName)=>{if(!data||!usable({owner,request})){event.preventDefault();return;}window.dispatchEvent(new CustomEvent(eventName,{detail:{projectId,scope}}));};
 const pendingTotal=data?data.evidence.pending+data.proposals.pending+counts.consumptions+counts.adjustments:null;
  return <section className={styles.decisions} aria-labelledby="home-decisions-title" data-decisions-clear={pendingTotal===0?'true':undefined}>
  <div className={styles.decisionsHeading}><h4 id="home-decisions-title">Por revisar</h4><button type="button" onClick={refresh.check} disabled={busy||paused||rejected}><RefreshCw size={15} aria-hidden="true"/>{data?'Actualizar pendientes':'Consultar pendientes'}</button></div>
  <p role="status" aria-live="polite" className={styles.caption}>{notice}</p>
  {data&&<><p className={styles.decisionsSummary} data-pending={pendingTotal>0?'true':'false'}>{pendingTotal===0?'Todo al día: no hay evidencias, avances ni materiales esperando tu revisión.':pendingTotal===1?'1 registro espera tu revisión.':pendingTotal+' registros esperan tu revisión.'}</p><div className={styles.decisionCards}>
   <article data-empty={data.evidence.pending===0?'true':undefined}><p>Evidencias</p><strong>{data.evidence.pending}</strong><span>archivos pendientes de revisión</span><a href="#field-title" aria-disabled={paused} onClick={event=>open(event,FIELD_EVIDENCE_PENDING_EVENT)}>Revisar evidencias <ArrowUpRight size={16} aria-hidden="true"/></a></article>
   <article data-empty={data.proposals.pending===0?'true':undefined}><p>Avances de obra</p><strong>{data.proposals.pending}</strong><span>propuestas pendientes</span><a href="#field-title" aria-disabled={paused} onClick={event=>open(event,FIELD_PROGRESS_PENDING_EVENT)}>Revisar avances <ArrowUpRight size={16} aria-hidden="true"/></a></article>
   <article data-empty={counts.consumptions+counts.adjustments===0?'true':undefined}><p>Materiales</p><dl><div><dt>Consumos pendientes</dt><dd>{counts.consumptions}</dd></div><div><dt>Existencias pendientes</dt><dd>{counts.adjustments}</dd></div></dl><a href="#inventory-title" aria-disabled={paused} onClick={event=>open(event,INVENTORY_PENDING_EVENT)}>Revisar materiales <ArrowUpRight size={16} aria-hidden="true"/></a></article>
  </div><p className={styles.decisionsObserved}>Consultado {new Date(data.observedAt).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hourCycle:'h23'})} (hora de Argentina). Las colas comprueban nuevamente los registros al abrirlas.</p></>}
 </section>;
}
const setupLabels={ok:'Listo',todo:'Falta',open:'Disponible'};
// Only the schedule has a completion fact in this view; the other steps say they are open.
export function workspaceSetupSteps(overview,canPlan){
 const tasks=n=>n+' '+(n===1?'tarea cargada':'tareas cargadas'),partial=overview.partial?' (vista parcial)':'';
 const schedule=overview.loaded===0?{tone:'todo',text:canPlan?'Todavía no hay tareas. Importá tu Excel o PDF, o cargalas a mano.':'Todavía no hay tareas cargadas en esta obra.'}:
  overview.missingDates>0?{tone:'todo',text:tasks(overview.loaded)+partial+' · '+overview.missingDates+' sin fechas'}:{tone:'ok',text:tasks(overview.loaded)+partial+', todas con fechas'};
 return [
  {target:'schedule-title',title:'Cronograma',icon:CalendarDays,...schedule},
  {target:'participant-title',title:'Equipo e identidad',icon:UsersRound,tone:'open',text:'Agregá a las personas, invitalas y revisá su identidad.'},
  {target:'field-title',title:'Jornada y avances',icon:HardHat,tone:'open',text:'Registrá jornada, fotos y avances, desde acá o por WhatsApp.'},
  {target:'inventory-title',title:'Materiales',icon:Package,tone:'open',text:'Cargá el catálogo y controlá consumos y existencias.'}
 ];
}
function SetupSteps({overview,canPlan}){
 return <section className={styles.setup} aria-labelledby="home-setup-title">
  <div className={styles.setupHeading}><h4 id="home-setup-title">Puesta en marcha</h4><ul className={styles.setupLegend} aria-label="Qué indica cada color">{Object.entries(setupLabels).map(([tone,label])=><li key={tone} data-tone={tone}>{label}</li>)}</ul></div>
  <ol className={styles.setupSteps}>{workspaceSetupSteps(overview,canPlan).map((step,index)=>{const Icon=step.icon;return <li key={step.target} data-tone={step.tone}><a href={'#'+step.target}><span className={styles.setupNumber} aria-hidden="true">{index+1}</span><Icon size={20} aria-hidden="true"/><span className={styles.setupText}><strong>{step.title}</strong><small>{step.text}</small></span><span className={styles.setupBadge}>{setupLabels[step.tone]}</span><ArrowUpRight size={16} aria-hidden="true"/></a></li>;})}</ol>
 </section>;
}
export function WorkspaceOverview({project,tasks,totalTasks,nextCursor,roleLabel,canPlan,scope,active=false,blocked=false,observationKey=0,canManageDecisions=false,getSessionToken,onAccessRejected}){
 const overview=loadedScheduleOverview(tasks,totalTasks,nextCursor);
 return <section aria-labelledby="workspace-home-title" className={styles.overview}>
  <div className={styles.overviewHeading}><p className={styles.eyebrow}>RESUMEN DE LA OBRA</p><h3 id="workspace-home-title">{project.name}</h3><p>Seguí los pasos en orden. El color indica qué está listo y qué falta.</p></div>
  <SetupSteps overview={overview} canPlan={canPlan}/>
  <Decisions key={scope+':'+project.id+':'+observationKey} projectId={project.id} scope={scope} active={active} blocked={blocked} observationKey={observationKey} allowed={canManageDecisions===true} getSessionToken={getSessionToken} onAccessRejected={onAccessRejected}/>
  <dl className={styles.overviewMetrics}><div><dt>Tareas cargadas</dt><dd>{overview.loaded}{overview.partial?<small> de {overview.total??'total sin confirmar'}</small>:null}</dd></div><div><dt>Sin fechas previstas</dt><dd>{overview.missingDates}</dd></div><div><dt>Tu acceso</dt><dd className={styles.roleMetric}>{roleLabel}</dd></div></dl>
  {overview.partial&&<p className={styles.caption}>Los indicadores corresponden a las tareas cargadas. Consultá el cronograma para cargar más.</p>}
  {overview.missingDates>0&&<p className={styles.overviewNote}>Hay tareas con fechas pendientes de definir. Podés consultarlas en el cronograma.</p>}
 </section>;
}
