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
function Decisions({projectId,scope,active,allowed,blocked,observationKey,getSessionToken,onAccessRejected,onObserved}){
 const request=useWorkspaceRequest(getSessionToken),owner=[scope,projectId,observationKey,'decisions'].join(':'),latest=useRef(null),mounted=useRef(false);
 const [snapshot,setSnapshot]=useState(null),[rejectedOwner,setRejectedOwner]=useState(null);
 const rejected=rejectedOwner===owner;
 useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useLayoutEffect(()=>{latest.current={owner,request,active,allowed,blocked,rejected,onAccessRejected,onObserved};});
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
  apply:value=>{if(!usable(value.stamp))return false;setSnapshot(value);latest.current.onObserved?.();return {updates:false};},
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
// Tablero de avance: todo se calcula en el navegador con las tareas ya cargadas.
// SVG y CSS propios (sin librerías ni estado): no agrega consultas ni peso a la página.
const DAY_MS=86400000;
function progressBoard(tasks,overview){
 const day=value=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value==='string'?value:'');if(!m)return null;const t=Date.UTC(+m[1],+m[2]-1,+m[3]);return Number.isFinite(t)?t:null;};
 const rows=tasks.map(task=>({start:day(task.startsOn),end:day(task.endsOn),progress:Number.isFinite(task.progress)?Math.min(100,Math.max(0,task.progress)):0}));
 const dated=rows.filter(row=>row.start!==null&&row.end!==null&&row.end>=row.start);
 const real=rows.length?Math.round(rows.reduce((sum,row)=>sum+row.progress,0)/rows.length):0;
 const pending=Math.max(0,overview.loaded-overview.done-overview.inProgress-overview.blocked);
 if(!dated.length||!overview.range)return {real,pending,curve:null};
 const from=overview.range.start,to=overview.range.end,span=Math.max(DAY_MS,to-from);
 const plannedAt=time=>Math.round(dated.reduce((sum,row)=>sum+Math.min(1,Math.max(0,(time-row.start)/Math.max(DAY_MS,row.end+DAY_MS-row.start))),0)/dated.length*100);
 const points=Array.from({length:25},(_,index)=>{const time=from+span*index/24;return {x:index/24,y:plannedAt(time)};});
 const now=new Date(),today=Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()),todayX=Math.min(1,Math.max(0,(today-from)/span)),planned=plannedAt(Math.min(to,Math.max(from,today)));
 const label=time=>new Date(time).toLocaleDateString('es-AR',{day:'numeric',month:'short',timeZone:'UTC'});
 return {real,pending,curve:{dayAt:x=>label(from+span*Math.min(1,Math.max(0,x))),plannedAt:x=>plannedAt(from+span*Math.min(1,Math.max(0,x))),points,todayX,planned,started:today>=from,from:label(from),to:label(to-DAY_MS)}};
}
function ProgressBoard({tasks,overview}){
 const p=useState(null),probe=p[0],setProbe=p[1];
 if(!overview.loaded)return null;
 const board=progressBoard(tasks,overview),curve=board.curve,gap=curve?board.real-curve.planned:0;
 const W=320,H=120,px=x=>8+x*(W-16),py=y=>H-10-y/100*(H-22);
 const line=curve?curve.points.map((p,index)=>(index?'L':'M')+px(p.x).toFixed(1)+' '+py(p.y).toFixed(1)).join(' '):'';
 // El puntero o las flechas recorren la curva; sólo lee lo ya cargado, no consulta nada.
 const move=event=>{const box=event.currentTarget.querySelector('svg').getBoundingClientRect();if(box.width>0)setProbe(Math.min(1,Math.max(0,((event.clientX-box.left)/box.width*W-8)/(W-16))));};
 const step=event=>{const delta={ArrowLeft:-.04,ArrowRight:.04}[event.key];if(!delta||!curve)return;event.preventDefault();setProbe(current=>Math.min(1,Math.max(0,(current??curve.todayX)+delta)));};
 const ring=2*Math.PI*42,parts=[['done','Terminadas',overview.done],['doing','En curso',overview.inProgress],['blocked','Bloqueadas',overview.blocked],['todo','Por empezar',board.pending]].filter(part=>part[2]>0);
 const verdict=!curve||!curve.started?null:gap>=5?['ahead','Adelantada '+gap+' puntos']:gap<=-5?['behind','Atrasada '+Math.abs(gap)+' puntos']:['onTrack','En línea con lo previsto'];
 return <div className={styles.board} data-progress-board>
  <figure className={styles.boardRing}>
   <svg viewBox="0 0 100 100" role="img" aria-label={'Avance real de la obra: '+board.real+' por ciento'}><circle cx="50" cy="50" r="42" className={styles.ringTrack}/><circle cx="50" cy="50" r="42" className={styles.ringValue} strokeDasharray={ring} strokeDashoffset={ring*(1-board.real/100)} transform="rotate(-90 50 50)"/><text x="50" y="50" textAnchor="middle" dominantBaseline="central" className={styles.ringText}>{board.real}%</text></svg>
   <figcaption>Avance real{verdict&&<span className={styles.boardVerdict} data-verdict={verdict[0]}>{verdict[1]}</span>}</figcaption>
  </figure>
  <div className={styles.boardMain}>
   <div className={styles.boardBar} role="img" aria-label={parts.map(part=>part[1]+': '+part[2]).join(', ')}>{parts.map(part=><span key={part[0]} data-part={part[0]} style={{flexGrow:part[2]}}/>)}</div>
   <ul className={styles.boardLegend}>{parts.map(part=><li key={part[0]} data-part={part[0]}><strong>{part[2]}</strong> {part[1]}</li>)}</ul>
   {curve?<figure className={styles.boardCurve} data-progress-curve tabIndex={0} aria-label="Curva de avance: recorrela con el mouse o con las flechas para ver cada fecha" onPointerMove={move} onPointerLeave={()=>setProbe(null)} onBlur={()=>setProbe(null)} onKeyDown={step}>
    <svg viewBox={'0 0 '+W+' '+H} role="img" aria-label={'Curva de avance previsto. Hoy: previsto '+curve.planned+' por ciento, real '+board.real+' por ciento'} preserveAspectRatio="none">
     {[0,50,100].map(y=><line key={y} x1={px(0)} x2={px(1)} y1={py(y)} y2={py(y)} className={styles.curveGrid}/>)}
     <path d={line+' L'+px(1)+' '+py(0)+' L'+px(0)+' '+py(0)+' Z'} className={styles.curveArea}/>
     <path d={line} className={styles.curveLine} pathLength="1"/>
     {curve.started&&<><line x1={px(curve.todayX)} x2={px(curve.todayX)} y1={py(0)} y2={py(100)} className={styles.curveToday}/><line x1={px(curve.todayX)} x2={px(curve.todayX)} y1={py(board.real)} y2={py(board.real)} className={styles.curveReal}/></>}
     {probe!==null&&<><line x1={px(probe)} x2={px(probe)} y1={py(0)} y2={py(100)} className={styles.curveProbe}/><line x1={px(probe)} x2={px(probe)} y1={py(curve.plannedAt(probe))} y2={py(curve.plannedAt(probe))} className={styles.curveProbeDot}/></>}
    </svg>
    <figcaption><span>{curve.from}</span><span role="status">{probe!==null?curve.dayAt(probe)+': previsto '+curve.plannedAt(probe)+'%':curve.started?'Hoy: previsto '+curve.planned+'% · real '+board.real+'%':'La obra todavía no empezó según el cronograma'}</span><span>{curve.to}</span></figcaption>
   </figure>:<p className={styles.caption}>Cargá fechas en las tareas para ver la curva de avance previsto.</p>}
  </div>
 </div>;
}
// Avisos del día: qué espera una decisión y quién falta fichar. Una lectura por visita,
// recién después de que la consulta de pendientes confirmó el acceso vigente.
const alertRows=[['purchases','purchase-title','compra por autorizar','compras por autorizar'],['requests','purchase-title','pedido de material sin compra','pedidos de material sin compra'],['attendanceReview','field-title','fichaje por revisar','fichajes por revisar'],['identities','participant-title','identidad por revisar','identidades por revisar'],['issues','site-register-title','incidencia abierta','incidencias abiertas']];
function alertsSnapshot(value,projectId,scope){
 if(!value||value.scope!==scope||value.projectId!==projectId||!alertRows.every(([key])=>Number.isSafeInteger(value[key])&&value[key]>=0))return null;
 const clock=value.clock;
 if(!clock||![clock.expected,clock.present,clock.more].every(count=>Number.isSafeInteger(count)&&count>=0)||!Array.isArray(clock.missing)||clock.missing.length>8||!clock.missing.every(item=>typeof item==='string'))return null;
 return value;
}
function DailyAlerts({projectId,scope,active,blocked,getSessionToken}){
 const request=useWorkspaceRequest(getSessionToken),s=useState(null),data=s[0],setData=s[1],asked=useRef(false);
 useLayoutEffect(()=>{
  if(!active||blocked||asked.current)return undefined;
  asked.current=true;let alive=true;
  request('/api/identity/daily-alerts?'+new URLSearchParams({projectId,scope}),{requestTimeoutMs:15000},async response=>response.ok?alertsSnapshot(await response.json(),projectId,scope):null).then(value=>{if(alive&&value)setData(value);}).catch(()=>{});
  return()=>{alive=false;};
 },[active,blocked,request,projectId,scope,setData]);
 if(!data)return null;
 const rows=alertRows.filter(([key])=>data[key]>0),clock=data.clock,absent=clock.expected-clock.present;
 return <section className={styles.alerts} aria-labelledby="home-alerts-title" data-daily-alerts>
  <h4 id="home-alerts-title">Avisos de hoy</h4>
  {rows.length===0&&absent===0?<p className={styles.alertsClear}>Todo al día: no hay nada esperando tu decisión.</p>:<ul>
   {clock.expected>0&&absent>0&&<li data-alert="clock"><a href="#field-title"><b>{absent}</b><span>{absent===1?'persona todavía no fichó hoy':'personas todavía no ficharon hoy'}<small>{clock.missing.join(', ')}{clock.more>0?` y ${clock.more} más`:''}</small></span><ArrowUpRight size={16} aria-hidden="true"/></a></li>}
   {rows.map(([key,target,one,many])=><li key={key} data-alert={key}><a href={'#'+target}><b>{data[key]}</b><span>{data[key]===1?one:many}</span><ArrowUpRight size={16} aria-hidden="true"/></a></li>)}
  </ul>}
  {clock.expected>0&&absent===0&&<p className={styles.alertsClear}>Hoy ficharon las {clock.expected} personas con jornada habilitada.</p>}
 </section>;
}
// Lo que hace todos los días quien trabaja en la obra, a un toque.
const quickActions=[['UPLOAD_EVIDENCE','Mandar foto','Foto, audio o video de una tarea'],['PROPOSE_PROGRESS','Avisar avance','Cuánto se hizo de una tarea'],['REQUEST_MATERIAL','Pedir material','Qué falta y para qué'],['REPORT_INCIDENT','Avisar un problema','Algo que requiere atención']];
function quickField(action){window.setTimeout(()=>window.dispatchEvent(new CustomEvent('obrasaas:quick-clock',{detail:{action}})),0);}
export function WorkspaceOverview({project,tasks,totalTasks,nextCursor,roleLabel,canPlan,scope,active=false,blocked=false,observationKey=0,canManageDecisions=false,getSessionToken,onAccessRejected}){
 const overview=loadedScheduleOverview(tasks,totalTasks,nextCursor),office=canPlan||canManageDecisions===true,seen=useState(false),observed=seen[0],setObserved=seen[1];
 return <section aria-labelledby="workspace-home-title" className={styles.overview}>
  <div className={styles.overviewHeading}><p className={styles.eyebrow}>RESUMEN DE LA OBRA</p><h3 id="workspace-home-title">{project.name}</h3><p>{office?'Seguí los pasos en orden. El color indica qué está listo y qué falta.':'¿Qué querés registrar hoy?'}</p></div>
  <a className={styles.quickClock} href="#field-title" data-quick-clock onClick={()=>quickField('ATTENDANCE')}><HardHat size={22} aria-hidden="true"/><span><strong>Mi jornada</strong><small>Fichá tu entrada o salida</small></span><b>Fichar ahora<ArrowUpRight size={16} aria-hidden="true"/></b></a>
  <div className={styles.quickActions} role="group" aria-label="Registrar en la obra">{quickActions.map(([action,title,text])=><a key={action} href="#field-title" data-quick-action={action} onClick={()=>quickField(action)}><strong>{title}</strong><small>{text}</small></a>)}</div>
  {canManageDecisions===true&&<a className={styles.dailyReport} href={'/cuenta/parte?'+new URLSearchParams({obra:project.id,acceso:scope})} target="_blank" rel="noopener" data-daily-report-link><span><strong>Parte del día</strong><small>Quién vino, qué avanzó y qué llegó, en una hoja</small></span><b>Ver parte<ArrowUpRight size={16} aria-hidden="true"/></b></a>}
  {canManageDecisions===true&&<form className={styles.askWork} method="get" action="/cuenta/parte#consulta" target="_blank" role="search" aria-label="Preguntale a la obra" data-ask-work><input type="hidden" name="obra" value={project.id}/><input type="hidden" name="acceso" value={scope}/><label htmlFor="ask-work-question">Preguntale a la obra</label><input id="ask-work-question" name="pregunta" type="text" maxLength={200} placeholder="¿Quién fichó ayer? ¿Qué pedidos faltan llegar?" autoComplete="off" required/><button type="submit">Consultar</button></form>}
  {office&&<SetupSteps overview={overview} canPlan={canPlan}/>}
  {canManageDecisions===true&&<DailyAlerts key={'alerts:'+scope+':'+project.id} projectId={project.id} scope={scope} active={active&&observed} blocked={blocked} getSessionToken={getSessionToken}/>}
  <Decisions key={scope+':'+project.id+':'+observationKey} projectId={project.id} scope={scope} active={active} blocked={blocked} observationKey={observationKey} allowed={canManageDecisions===true} getSessionToken={getSessionToken} onAccessRejected={onAccessRejected} onObserved={()=>setObserved(true)}/>
  <ProgressBoard tasks={tasks} overview={overview}/>
  <dl className={styles.overviewMetrics}><div><dt>Tareas cargadas</dt><dd>{overview.loaded}{overview.partial?<small> de {overview.total??'total sin confirmar'}</small>:null}</dd></div><div><dt>Sin fechas previstas</dt><dd>{overview.missingDates}</dd></div><div><dt>Tu acceso</dt><dd className={styles.roleMetric}>{roleLabel}</dd></div></dl>
  {overview.partial&&<p className={styles.caption}>Los indicadores corresponden a las tareas cargadas. Consultá el cronograma para cargar más.</p>}
  {overview.missingDates>0&&<p className={styles.overviewNote}>Hay tareas con fechas pendientes de definir. Podés consultarlas en el cronograma.</p>}
 </section>;
}
