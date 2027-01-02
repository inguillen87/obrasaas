'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Layers3,LoaderCircle,RefreshCw} from 'lucide-react';
import {useWorkspaceRequest} from './workspace-request-lifecycle';
import {portfolioDateLabel,portfolioOverviewMatches,mergePortfolioPages} from './portfolio-overview-view.mjs';
import styles from './portfolio-overview-panel.module.css';

// Status is derived only from the counts in this response; it never marks an obra as approved.
export function portfolioProjectStatus(project) {
  if (!project.totalTasks) return {tone:'empty',label:'Sin cronograma'};
  if (project.blockedTasks > 0) return {tone:'blocked',label:project.blockedTasks===1?'1 tarea bloqueada':project.blockedTasks+' tareas bloqueadas'};
  if (project.completedTasks === project.totalTasks) return {tone:'done',label:'Tareas completas'};
  if (project.unscheduledTasks > 0) return {tone:'plan',label:'Fechas por definir'};
  return {tone:'active',label:'En curso'};
}
const portfolioShare=(part,total)=>(total?Math.min(100,part/total*100):0)+'%';
const portfolioTotals=projects=>{const sum=key=>projects.reduce((total,project)=>total+project[key],0);const known=projects.every(project=>Number.isSafeInteger(project.pendingDecisions));return [['info',projects.length,'obras'],...(known?[['plan',sum('pendingDecisions'),'esperan tu respuesta']]:[]),['active',sum('inProgressTasks'),'tareas en ejecución'],['blocked',sum('blockedTasks'),'bloqueadas'],['plan',sum('unscheduledTasks'),'sin fecha']];};
export function PortfolioOverviewPanel(props) {
  return <PortfolioOverviewContent key={`${props.scope}:${props.role}`} {...props}/>;
}
function PortfolioOverviewContent({scope,role,getSessionToken,onOpenProject,onAccessRejected,locked=false,actionPending=false}) {
  const request=useWorkspaceRequest(getSessionToken);
  const [expanded,setExpanded]=useState(false),[snapshot,setSnapshot]=useState(null),[loading,setLoading]=useState(false),[notice,setNotice]=useState('');
  const mounted=useRef(false),generation=useRef(0),controller=useRef(null),latest=useRef(null);
  useEffect(()=>{const epoch=generation;mounted.current=true;return()=>{mounted.current=false;epoch.current++;controller.current?.abort();};},[]);
  const consult=useCallback(async(append=false)=>{
    if(locked||loading)return;
    controller.current?.abort();const abort=new AbortController();controller.current=abort;
    const current=++generation.current,prior=latest.current,cursor=append?prior?.nextCursor:null;
    if(append&&!cursor)return;
    latest.current=null;setExpanded(true);setSnapshot(null);setNotice('');setLoading(true);
    try{
      const params=new URLSearchParams({portfolio:'1',scope,...(cursor?{afterProject:cursor}:{})});
      const value=await request('/api/identity/workspace?'+params,{signal:abort.signal},async response=>{
        // A proxy or expired session can return HTML. The HTTP denial still
        // invalidates account context even when there is no JSON body to parse.
        if(!response.ok){const error=new Error([401,403].includes(response.status)?'Tu acceso cambió. Volvé a consultar las obras desde tu cuenta.':response.status===409?'Cambió el contexto de consulta. Actualizá las obras antes de continuar.':'No se pudo consultar el resumen. Podés volver a intentarlo.');error.status=response.status;throw error;}
        try{return await response.json();}catch{throw new Error('La respuesta del resumen no pudo leerse. Volvé a consultar las obras.');}
      });
      if(!mounted.current||current!==generation.current)return;
      if(!portfolioOverviewMatches(value,{scope,role}))throw new Error('La respuesta no coincide con tu organización y permisos. Volvé a consultar las obras.');
      const result={...value,projects:mergePortfolioPages(prior,value,cursor)};
      latest.current=result;setSnapshot(result);
    }catch(error){
      if(error.name!=='AbortError'&&mounted.current&&current===generation.current){latest.current=null;setSnapshot(null);setNotice(error.message);if([401,403,409].includes(error.status))onAccessRejected?.();}
    }finally{if(mounted.current&&current===generation.current)setLoading(false);}
  },[locked,loading,request,scope,role,onAccessRejected]);
  const openProject=(project,target)=>{
    if(!mounted.current||locked||loading||!snapshot||snapshot!==latest.current||!snapshot.projects.includes(project))return;
    onOpenProject?.(project.id,{scope,role,project},target);
  };
  return <section className={styles.panel} aria-labelledby="portfolio-overview-title" aria-busy={loading}>
    <div className={styles.heading}><div><h3 id="portfolio-overview-title"><Layers3 size={19} aria-hidden="true"/>Resumen de obras</h3><p>Revisá la planificación y los bloqueos de las obras disponibles para tu cuenta.</p></div><button type="button" disabled={locked||loading} onClick={()=>consult()}><RefreshCw size={16} aria-hidden="true"/>{expanded?'Actualizar resumen':'Consultar resumen'}</button></div>{actionPending&&<p className={styles.lockedHint} data-portfolio-locked>Se habilita cuando termines o canceles la acción en curso. La encontrás en “Acciones en curso”, en el menú de la obra.</p>}
    {expanded&&<div className={styles.body}>
      <div role="status" aria-live="polite">{notice&&<p className={styles.notice}>{notice}</p>}{loading&&<p className={styles.loading}><LoaderCircle size={17} aria-hidden="true"/>Consultando obras autorizadas…</p>}</div>
      {snapshot&&<>{snapshot.projects.length>1&&!snapshot.nextCursor&&<ul className={styles.totals} aria-label="Totales de tus obras">{portfolioTotals(snapshot.projects).map(([tone,value,label])=><li key={label} data-tone={value?tone:'calm'}><strong>{value}</strong>{label}</li>)}</ul>}<p className={styles.caption}>{snapshot.projects.length} {snapshot.projects.length===1?'obra consultada':'obras consultadas'}{snapshot.nextCursor?' · Hay más obras para consultar':''}. Estado de las tareas al consultar.</p>
        {!snapshot.projects.length&&<p>No hay obras activas disponibles con tus permisos actuales.</p>}
        <div className={styles.grid}>{snapshot.projects.map(project=><article className={styles.card} key={project.id} data-portfolio-status={portfolioProjectStatus(project).tone} data-portfolio-ready>
          <div className={styles.cardHeading}><h4>{project.name}</h4><span className={styles.status}>{portfolioProjectStatus(project).label}</span></div>
          <i className={styles.meter} aria-hidden="true"><b data-part="done" style={{width:portfolioShare(project.completedTasks,project.totalTasks)}}/><b data-part="active" style={{width:portfolioShare(project.inProgressTasks,project.totalTasks)}}/><b data-part="blocked" style={{width:portfolioShare(project.blockedTasks,project.totalTasks)}}/></i>
          <dl><div><dt>Tareas completadas</dt><dd>{project.completedTasks} de {project.totalTasks}</dd></div><div><dt>En ejecución</dt><dd>{project.inProgressTasks}</dd></div><div className={project.blockedTasks?styles.attention:undefined}><dt>Bloqueadas</dt><dd>{project.blockedTasks}</dd></div><div className={project.unscheduledTasks?styles.attention:undefined}><dt>Por planificar</dt><dd>{project.unscheduledTasks}</dd></div></dl>
          {project.pendingDecisions>0&&<button type="button" className={styles.pending} data-portfolio-pending={project.pendingDecisions} disabled={locked||loading} onClick={()=>openProject(project,'operation-status-title')}>{project.pendingDecisions===1?'1 pendiente espera tu respuesta':project.pendingDecisions+' pendientes esperan tu respuesta'}<ArrowUpRight size={16} aria-hidden="true"/></button>}
          <p className={styles.date}>Próximo fin previsto<strong>{portfolioDateLabel(project.nextEndsOn)}</strong></p>
          <button type="button" data-portfolio-open disabled={locked||loading} onClick={()=>openProject(project)}>Abrir {project.name}<ArrowUpRight size={16} aria-hidden="true"/></button>
        </article>)}</div>
        {snapshot.nextCursor&&<button className={styles.more} type="button" disabled={locked||loading} onClick={()=>consult(true)}>Consultar más obras</button>}
      </>}
    </div>}
  </section>;
}
