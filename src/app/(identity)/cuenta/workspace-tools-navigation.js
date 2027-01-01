'use client';
import {useEffect,useRef,useState} from 'react';
import {Search,House,CalendarDays,UsersRound,HardHat,Package,ShoppingBag,BriefcaseBusiness,MessageCircle,Settings2,Clock3,CreditCard} from 'lucide-react';
import {workspaceDestination,workspaceViewAllowed} from './workspace-view-routing.mjs';
import {revealWorkspaceDestination} from './workspace-screen';
import styles from './workspace-tools-navigation.module.css';
const main=[['workspace-home-title',House],['schedule-title',CalendarDays],['participant-title',UsersRound],['field-title',HardHat],['inventory-title',Package],['purchase-title',ShoppingBag],['constructor-crm-title',BriefcaseBusiness],['customer-inbox-title',MessageCircle]];
const settings=['project-preparation-title','project-creation-title','site-register-title','worker-channel-title','own-company-number-title','own-company-templates-title','company-channel-title','customer-whatsapp-title','customer-meta-title','template-send-title','operation-status-title','office-review-admin-title','workspace-recovery-title','demo-pilot-title'];
const settingGroups=[['Obra',['project-preparation-title','project-creation-title','site-register-title']],['WhatsApp',['worker-channel-title','own-company-number-title','own-company-templates-title','company-channel-title','customer-whatsapp-title','customer-meta-title','template-send-title']],['Administración',['operation-status-title','office-review-admin-title','workspace-recovery-title','demo-pilot-title']]];
const pendingTargets={participants:'participant-title',field:'field-title',inventory:'inventory-title',purchase:'purchase-title',channel:'worker-channel-title',officeChat:'worker-channel-title',ownCompanyNumber:'own-company-number-title',ownCompanyTemplates:'own-company-templates-title',companyChannel:'company-channel-title',preparation:'customer-whatsapp-title',meta:'customer-meta-title',inbox:'customer-inbox-title',template:'template-send-title',crm:'constructor-crm-title',projectPreparation:'project-preparation-title',projectCreation:'project-creation-title',office:'office-review-admin-title',register:'site-register-title',demo:'demo-pilot-title',plan:'plan-import-title',planMeasurement:'plan-measurement-title',baseline:'schedule-title',measurement:'schedule-title'};
// Barra inferior del celular: lo de todos los días a un toque; «Más» abre el listado completo.
// Con algo a medio cargar no aparece: no tapa el guardado ni invita a salir.
const tabs=[['workspace-home-title',House,'Inicio'],['schedule-title',CalendarDays,'Cronograma'],['field-title',HardHat,'Fichar'],['inventory-title',Package,'Materiales']];
function openPicker(event){const picker=event.currentTarget.closest('nav')?.querySelector('select');if(!picker)return;picker.scrollIntoView({block:'center'});picker.focus({preventScroll:true});try{picker.showPicker?.();}catch{/* Sin apertura directa queda enfocado y a la vista. */}}
// Palabras de todos los días que llevan a cada sección.
const words={'workspace-home-title':'inicio panel resumen pendientes avisos','schedule-title':'tareas fechas gantt plan calendario','participant-title':'personas equipo dni albanil gerente invitar kyc documento selfie','field-title':'fichaje entrada salida horas avance foto evidencia','inventory-title':'stock deposito consumo cemento','purchase-title':'proveedor pedido orden comprar','constructor-crm-title':'crm ventas presupuesto oportunidad contacto','customer-inbox-title':'whatsapp chat responder','project-preparation-title':'configurar sectores datos','project-creation-title':'crear agregar','site-register-title':'incidencia libro problema seguridad','worker-channel-title':'vincular telefono celular avisos','own-company-number-title':'telefono linea whatsapp','own-company-templates-title':'texto mensaje aprobacion whatsapp','company-channel-title':'whatsapp','customer-whatsapp-title':'telefono','customer-meta-title':'telefono token','template-send-title':'aviso mensaje enviar','operation-status-title':'historial auditoria','office-review-admin-title':'contador auditor permisos','workspace-recovery-title':'sin confirmar reintentar','company-subscription-title':'pago precio suscripcion factura'};
const fieldActions=[['ATTENDANCE','Fichar entrada o salida','jornada asistencia horario llegue'],['UPLOAD_EVIDENCE','Mandar foto, audio o video','evidencia imagen'],['PROPOSE_PROGRESS','Avisar avance','porcentaje termine tarea'],['REQUEST_MATERIAL','Pedir material','falta cemento comprar'],['REPORT_INCIDENT','Avisar un problema','incidente accidente rotura']];
const plain=value=>String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
export function workspaceFinderResults(query,ids,fieldAllowed){
 const terms=plain(query).split(/\s+/).filter(Boolean);
 const rows=[...(fieldAllowed?fieldActions.map(([action,label,extra])=>({key:action,action,id:'field-title',label,kind:'Acción',extra})):[]),...ids.map(id=>({key:id,id,label:workspaceDestination(id).label,kind:'Sección',extra:words[id]||''}))];
 return rows.map((row,index)=>{const label=plain(row.label),all=label+' '+plain(row.extra);return terms.every(term=>all.includes(term))?{...row,rank:(terms.length&&terms.every(term=>label.includes(term))?0:100)+index}:null;}).filter(Boolean).sort((a,b)=>a.rank-b.rank);
}
function WorkspaceFinder({ids,fieldAllowed,onClose}){
 const box=useRef(null),q=useState(''),query=q[0],setQuery=q[1],c=useState(0),cursor=c[0],setCursor=c[1];
 const results=workspaceFinderResults(query,ids,fieldAllowed),current=Math.min(cursor,Math.max(0,results.length-1));
 useEffect(()=>{const dialog=box.current;if(!dialog.open)dialog.showModal();return()=>{if(dialog.open)dialog.close();};},[]);
 useEffect(()=>{box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest'});},[current,query]);
 const go=row=>{if(!row)return;onClose();window.setTimeout(()=>{revealWorkspaceDestination(row.id);if(row.action)window.setTimeout(()=>window.dispatchEvent(new CustomEvent('obrasaas:quick-clock',{detail:{action:row.action}})),0);},0);};
 const keys=event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();if(results.length)setCursor((current+(event.key==='ArrowDown'?1:results.length-1))%results.length);}else if(event.key==='Enter'){event.preventDefault();go(results[current]);}};
 return <dialog ref={box} className={styles.finder} aria-label="Buscar en la obra" onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===box.current)onClose();}}>
  <div className={styles.finderHead}><Search size={18} aria-hidden="true"/><input autoFocus type="text" role="combobox" aria-expanded="true" aria-controls="workspace-finder-results" aria-activedescendant={results.length?'workspace-finder-'+results[current].key:undefined} aria-label="¿Qué querés hacer?" placeholder="¿Qué querés hacer? Ej.: foto, cemento, invitar" autoComplete="off" maxLength={80} value={query} onChange={event=>{setQuery(event.target.value);setCursor(0);}} onKeyDown={keys}/><button type="button" onClick={onClose}>Cerrar</button></div>
  <ul id="workspace-finder-results" role="listbox" aria-label="Resultados">{results.map((row,index)=><li key={row.key} id={'workspace-finder-'+row.key} role="option" aria-selected={index===current} onPointerMove={()=>{if(index!==current)setCursor(index);}} onClick={()=>go(row)}><span>{row.label}</span><small>{row.kind}</small></li>)}</ul>
  {results.length===0&&<p role="status">No encontramos esa opción. Probá con otra palabra.</p>}
 </dialog>;
}
export function WorkspaceToolsNavigation({canManageIntegrations=false,canImportPlan=false,role,pending={},schedulePending=false,scheduleEditing=false,activeSection='inicio',projectAvailable=true}){
 const capabilities={role,canManageIntegrations,projectAvailable},f=useState(false),finding=f[0],setFinding=f[1],opener=useRef(null);
 useEffect(()=>{const shortcut=event=>{if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){event.preventDefault();setFinding(true);}};window.addEventListener('keydown',shortcut);return()=>window.removeEventListener('keydown',shortcut);},[setFinding]);
 const closeFinder=()=>{setFinding(false);opener.current?.focus({preventScroll:true});};
 const allowed=id=>{if(id==='plan-import-title'&&!canImportPlan||id==='plan-measurement-title'&&(!canImportPlan||!canManageIntegrations))return false;const destination=workspaceDestination(id);return destination&&workspaceViewAllowed(destination.section,capabilities);};
 const primary=main.filter(([id])=>allowed(id)),secondary=settings.filter(allowed);
 const outstanding=[...new Set([...(schedulePending?[scheduleEditing?'schedule-edit-title':'schedule-title']:[]),...Object.entries(pending).filter(([,value])=>value===true).map(([key])=>pendingTargets[key]).filter(id=>id&&allowed(id))])];
 const navigate=(event,id)=>{if(event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();revealWorkspaceDestination(id);};
 const renderLink=(id,Icon)=>{const destination=workspaceDestination(id);return <a key={id} href={'#'+id} onClick={event=>navigate(event,id)} aria-current={activeSection===destination.section?'page':undefined}>{Icon&&<Icon size={18} aria-hidden="true"/>}<span>{destination.label}</span></a>;};
 const quickTabs=tabs.filter(([id])=>allowed(id));
 const openTab=(event,id)=>{navigate(event,id);if(id==='field-title'&&event.defaultPrevented)window.setTimeout(()=>window.dispatchEvent(new Event('obrasaas:quick-clock')),0);};
 const options=[...primary.map(([id])=>id),...secondary,...(role==='ADMIN'?['company-subscription-title']:[])];
 const groups=settingGroups.map(([label,ids])=>[label,ids.filter(id=>secondary.includes(id))]).filter(([,ids])=>ids.length>0);
 const renderOption=id=><option key={id} value={id}>{workspaceDestination(id).label}</option>;
 return <nav className={styles.navigation} aria-label="Navegación de la obra">
  <p className={styles.eyebrow}>TU ESPACIO DE TRABAJO</p>
  <button ref={opener} type="button" className={styles.finderOpen} data-workspace-finder aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" onClick={()=>setFinding(true)}><Search size={17} aria-hidden="true"/><span>Buscar…</span><kbd aria-hidden="true">Ctrl K</kbd></button>
  {finding&&<WorkspaceFinder ids={options} fieldAllowed={projectAvailable&&allowed('field-title')} onClose={closeFinder}/>}
  <label className={styles.mobilePicker}>Ir a la sección<select value={options.find(id=>workspaceDestination(id).section===activeSection)||'workspace-home-title'} onChange={event=>revealWorkspaceDestination(event.target.value)}><optgroup label="Trabajo diario">{primary.map(([id])=>renderOption(id))}</optgroup>{groups.map(([label,ids])=><optgroup key={label} label={'Configuración · '+label}>{ids.map(renderOption)}</optgroup>)}{role==='ADMIN'&&<optgroup label="Empresa">{renderOption('company-subscription-title')}</optgroup>}</select></label>
  <div className={styles.desktopLinks}>{primary.map(([id,Icon])=>renderLink(id,Icon))}
   {secondary.length>0&&<details className={styles.settings} open={secondary.some(id=>workspaceDestination(id).section===activeSection)||undefined}><summary><Settings2 size={18} aria-hidden="true"/>Configuración</summary><div className={styles.secondary}>{groups.map(([label,ids])=><div key={label} className={styles.group} role="group" aria-label={label}><p className={styles.groupLabel} aria-hidden="true">{label}</p>{ids.map(id=>renderLink(id))}</div>)}</div></details>}
   {role==='ADMIN'&&<div className={styles.billing}>{renderLink('company-subscription-title',CreditCard)}</div>}
  </div>
  {outstanding.length>0&&<div className={styles.pending} id="workspace-pending-actions" role="status" aria-live="polite"><strong><Clock3 size={16} aria-hidden="true"/>Acciones en curso</strong><p>Tus borradores se conservan en estas secciones.</p>{outstanding.map(id=>renderLink(id))}</div>}
  {quickTabs.length>2&&outstanding.length===0&&<div className={styles.tabbar} data-mobile-tabs role="group" aria-label="Accesos rápidos">{quickTabs.map(([id,Icon,label])=><a key={id} href={'#'+id} data-tab={id==='field-title'?'clock':undefined} aria-current={activeSection===workspaceDestination(id).section?'page':undefined} onClick={event=>openTab(event,id)}><Icon size={22} aria-hidden="true"/><span>{label}</span></a>)}<button type="button" onClick={openPicker}><Settings2 size={22} aria-hidden="true"/><span>Más</span></button></div>}
  <a className={styles.help} href="/manual" target="_blank" rel="noopener noreferrer">Centro de ayuda ↗</a>
 </nav>;
}
