'use client';
import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useAuth,useClerk,useOrganization,useUser,OrganizationSwitcher} from '@clerk/nextjs';
import {useSearchParams} from 'next/navigation';
import Link from 'next/link';
import {identityAccountReturnPath,identitySignInPath,identityWorkspaceProjectHint,identityWorkspacePlanHint} from '../../../lib/identity-return-path.mjs';
import {AccountWorkspace} from './workspace-client';
import {CompanyBootstrapPanel} from './company-bootstrap-panel';
import {ParticipantSelfServicePanel} from './participant-panel';
import {OfficeJoinPanel} from './office-review-panel';
import {OnboardingGuide} from './onboarding-guide';
import styles from './workspace.module.css';
import identityStyles from '../identity.module.css';
import {IdentityLoadingNotice} from '../identity-load-guard';
import {fieldQrFromLink,stashFieldQr} from './field-qr-reader.mjs';
// Cada consulta pedía a Clerk un token nuevo (0,6 a 1,5 s cada uno, servicio en EE. UU.)
// y eso encadenaba esperas al abrir la obra. Un token ya recibido se reutiliza unos
// segundos: el servidor acepta tokens de hasta 5 minutos y cada cambio de sesión u
// organización usa su propia memoria. Un pedido pendiente nunca se comparte, así un
// token demorado o vencido no bloquea el reintento.
const TOKEN_REUSE_MS=15000,FRESH_SESSION={skipCache:true},FRESH_PROFILE={template:'obrasaas-bootstrap-v1',skipCache:true};
function useRecentToken(getToken,options,key){
 const cache=useRef(null),latest=useRef(0);
 return useCallback(()=>{
  const entry=cache.current,now=Date.now();
  if(entry&&entry.key===key&&now>=entry.at&&now-entry.at<TOKEN_REUSE_MS)return Promise.resolve(entry.token);
  const issued=now,request=++latest.current;
  return Promise.resolve(getToken(options)).then(token=>{
   // Sólo el último pedido emitido puede quedar en memoria: uno anterior y demorado no reemplaza al vigente.
   if(request!==latest.current)return token;
   if(typeof token==='string'&&token)cache.current={key,at:issued,token};else if(cache.current?.key===key)cache.current=null;
   return token;
  },error=>{if(request===latest.current&&cache.current?.key===key)cache.current=null;throw error;});
 },[getToken,options,key]);
}
// Una pestaña abierta sigue con el código con el que se cargó. Al volver a la pestaña
// (y cada 10 minutos) comparamos la revisión pública del sitio con la que se compiló
// este código (variable de sistema de Vercel); si cambió, avisamos para recargar. Sin
// esa revisión (desarrollo local, pruebas) no se consulta nada. Nunca recargamos solos: así no se pierde
// un borrador ni un recibo en curso.
const SITE_REVISION=/^[a-f0-9]{40}$/,REVISION_CHECK_MS=10*60*1000,BUILD_REVISION=process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA||'';
function VersionWatch(){
 const [outdated,markOutdated]=useState(false);
 useEffect(()=>{
  if(!SITE_REVISION.test(BUILD_REVISION))return;
  let stopped=false,controller=null;
  const read=async()=>{controller?.abort();controller=new AbortController();const response=await fetch('/api/health',{cache:'no-store',credentials:'omit',signal:controller.signal});if(!response.ok)return null;const value=(await response.json())?.sourceRevision;return SITE_REVISION.test(value||'')?value:null;};
  const check=async()=>{if(stopped||document.visibilityState!=='visible')return;try{const current=await read();if(!stopped&&current&&current!==BUILD_REVISION)markOutdated(true);}catch{/* Sin red o cancelado: se reintenta luego. */}};
  const timer=setInterval(check,REVISION_CHECK_MS);
  document.addEventListener('visibilitychange',check);
  return()=>{stopped=true;controller?.abort();clearInterval(timer);document.removeEventListener('visibilitychange',check);};
 },[]);
 if(!outdated)return null;
 return <div className={styles.versionNotice} role="status" data-version-outdated><span>Hay una versión nueva de ObraSaaS. Guardá lo que estés haciendo y actualizá para verla.</span><button type="button" onClick={()=>window.location.reload()}>Actualizar</button></div>;
}
// Un QR de fichaje escaneado con la cámara del celular abre /cuenta?obra=…#q=…: se guarda
// sólo en esta pestaña (15 min), se quita de la barra de direcciones y se completa al
// registrar la entrada o salida en esa obra.
// Confirmaciones visibles: las pantallas son largas y el resultado de una acción suele quedar
// fuera de la vista. Si un mensaje de estado cambia mientras no se ve, aparece un aviso flotante
// que lleva hasta él. Sólo después de tocar un botón: abrir una sección muestra estados ya conocidos
// y no es una confirmación. El texto se dibuja con CSS para no duplicar el mensaje en el documento.
const TOAST_OK=/confirmad|guardad|registrad|enviad|aprobad|rechazad|descartad|aplicad|actualizad|cancelad|vinculad|recibo/i;
function StatusToaster(){
 const s=useState(null),toast=s[0],show=s[1],target=useRef(null),timer=useRef(0),last=useRef(''),acted=useRef(0);
 useEffect(()=>{
  if(typeof MutationObserver!=='function')return undefined;
  const check=node=>{
   const element=node?.nodeType===1?node:node?.parentElement,status=element?.closest?.('[role="status"],[role="alert"]');
   if(!status||status.closest('[data-status-toast]'))return;
   const text=(status.innerText||status.textContent||'').trim().replace(/\s*\n\s*/g,' · ').replace(/\s+/g,' ');
   if(text.length<4||text.length>220||text===last.current)return;
   const box=status.getBoundingClientRect();
   if(box.width===0||box.height===0||box.bottom>0&&box.top<window.innerHeight)return;
   const alert=status.getAttribute('role')==='alert';
   if(!alert&&(!TOAST_OK.test(text)||Date.now()-acted.current>45000))return;
   last.current=text;target.current=status;show({text,alert});
   window.clearTimeout(timer.current);timer.current=window.setTimeout(()=>{show(null);last.current='';},7000);
  };
  const observer=new MutationObserver(records=>{for(const record of records){check(record.target);for(const node of record.addedNodes)check(node.nodeType===1&&node.querySelector?.('[role="status"],[role="alert"]')||node);}});
  observer.observe(document.body,{childList:true,subtree:true,characterData:true});
  const act=event=>{const node=event.target;if(!node?.closest||event.isTrusted===false)return;if(event.type==='change'){if(node.closest('nav'))acted.current=0;return;}if(node.closest('nav,a[href],button[aria-pressed]'))acted.current=0;else if(node.closest('button'))acted.current=Date.now();};
  document.addEventListener('click',act,true);document.addEventListener('change',act,true);
  return()=>{document.removeEventListener('click',act,true);document.removeEventListener('change',act,true);observer.disconnect();window.clearTimeout(timer.current);};
 },[show]);
 if(!toast)return null;
 return <button type="button" className={styles.statusToast} data-status-toast data-kind={toast.alert?'alert':'ok'} data-text={toast.text} aria-hidden="true" tabIndex={-1} onClick={()=>{const node=target.current;show(null);last.current='';if(node?.isConnected)node.scrollIntoView({block:'center',behavior:'smooth'});}}/>;
}
// Al entrar a una sección desde el menú o desde el Resumen, la consulta inicial se
// hace sola: es el mismo botón «Abrir…» de cada panel, una única vez por visita.
// Si el botón está bloqueado (borrador, intento o consulta en curso) no se toca.
const SELF_OPENING=['field-title','inventory-title','purchase-title','constructor-crm-title','customer-inbox-title','site-register-title','operation-status-title','template-send-title','customer-meta-title','worker-channel-title'];
function SectionOpener(){
 useEffect(()=>{
  const opened=new WeakSet(),timers=new Set();
  const heading=id=>{const title=document.getElementById(id),section=title?.closest(`section[aria-labelledby="${id}"]`);return section?{section,button:title.parentElement?.parentElement?.querySelector(':scope>button')}:null;};
  const check=()=>{for(const id of SELF_OPENING){const found=heading(id);if(!found?.button||opened.has(found.section)||found.section.offsetParent===null)continue;opened.add(found.section);if(id==='field-title'&&found.section.querySelector(':scope>nav')||id==='worker-channel-title'&&!document.getElementById('workspace-home-title'))continue;if(!found.button.disabled&&/^(Abrir|Consultar (clientes|estado|disponibilidad|vinculación)|Ver conexión)/.test(found.button.textContent.trim()))found.button.click();}};
  const later=event=>{
   for(const id of SELF_OPENING){const found=heading(id);if(found?.button&&found.button.contains(event.target))opened.add(found.section);}
   for(const wait of [350,1200]){const timer=window.setTimeout(()=>{timers.delete(timer);check();},wait);timers.add(timer);}
  };
  // Sin obra elegida, quien dirige la empresa ve el estado de todas sus obras al entrar.
  let company=null,tries=0;
  const overview=()=>{
   const home=document.getElementById('workspace-home-title'),title=document.getElementById('portfolio-overview-title'),button=title?.closest('section')?.querySelector('button');
   if(document.querySelectorAll('details[open] button[aria-pressed="false"]').length<2)return;
   if(!button||home?.textContent!=='Espacio de tu empresa'||title.offsetParent===null||button.disabled||button.textContent.trim()!=='Consultar resumen'||opened.has(button))return;
   opened.add(button);button.click();
  };
  company=window.setInterval(()=>{tries+=1;overview();if(tries>40){window.clearInterval(company);company=null;}},600);
  document.addEventListener('click',later);document.addEventListener('change',later);
  return()=>{window.clearInterval(company);document.removeEventListener('click',later);document.removeEventListener('change',later);for(const timer of timers)window.clearTimeout(timer);};
 },[]);
 return null;
}
function FieldQrLinkWatch(){
 const s=useState(''),notice=s[0],show=s[1];
 useEffect(()=>{
  const json=fieldQrFromLink(window.location.href);if(!json)return;
  const qr=stashFieldQr(json);
  // Se quita el contenido de la dirección y se va directo a Jornada (el panel se abre solo).
  try{window.history.replaceState(window.history.state,'',window.location.pathname+window.location.search+(qr?'#field-title':''));window.dispatchEvent(new Event('hashchange'));}catch{/* La dirección queda igual; el QR ya está guardado. */}
  show(qr?'QR de fichaje leído. Tocá Entrada o Salida en Jornada: el sector y el QR se completan solos.':'Este QR de fichaje no se pudo leer. Pedí uno nuevo a la dirección de obra.');
 },[show]);
 if(!notice)return null;
 return <div className={styles.versionNotice} role="status" data-field-qr-link><span>{notice}</span><button type="button" onClick={()=>show('')}>Entendido</button></div>;
}
export function WorkspaceIdentityPanel(){
 const params=useSearchParams(),returnPath=identityAccountReturnPath(params),initialProjectId=identityWorkspaceProjectHint(params),initialPlanId=identityWorkspacePlanHint(params);
 const invitationPending=['participar','oficina','__clerk_ticket','__clerk_status'].some(name=>params.has(name));
 const mayEnterFirstProject=!initialProjectId&&!invitationPending;
 const {isLoaded,isSignedIn,userId,sessionId,orgId,orgRole,getToken}=useAuth();
 const {organization}=useOrganization();
 const clerk=useClerk(),{isLoaded:userLoaded,user}=useUser();
 const openOrganizationCreator=useCallback(()=>clerk.openCreateOrganization({afterCreateOrganizationUrl:returnPath,skipInvitationScreen:true}),[clerk,returnPath]);
 const canOpenCreator=isLoaded&&isSignedIn&&!orgId&&mayEnterFirstProject&&clerk.loaded&&userLoaded&&user?.id===userId&&user?.createOrganizationEnabled===true;
 const tokenKey=[userId,sessionId,orgId,orgRole].join('|');
 const sessionToken=useRecentToken(getToken,FRESH_SESSION,tokenKey);
 const profileToken=useRecentToken(getToken,FRESH_PROFILE,tokenKey);
 const contextKey=JSON.stringify([isLoaded,isSignedIn,userId,orgId,sessionId,orgRole]);
 return <WorkspaceIdentityContext key={contextKey} contextKey={contextKey} returnPath={returnPath} signInPath={identitySignInPath(params)} initialProjectId={initialProjectId} initialPlanId={initialPlanId} mayEnterFirstProject={mayEnterFirstProject} invitationPending={invitationPending} openOrganizationCreator={canOpenCreator?openOrganizationCreator:null} isLoaded={isLoaded} isSignedIn={isSignedIn} userId={userId} sessionId={sessionId} orgId={orgId} orgRole={orgRole} organization={organization} sessionToken={sessionToken} profileToken={profileToken}/>;
}
// A separate instance owns each context: an older callback cannot unlock a new
// draft, including when the user returns to the same organization and session.
function WorkspaceIdentityContext({contextKey,returnPath,signInPath,initialProjectId,initialPlanId,mayEnterFirstProject,invitationPending,openOrganizationCreator,isLoaded,isSignedIn,userId,sessionId,orgId,orgRole,organization,sessionToken,profileToken}){
 const currentContext=useRef(contextKey),[guideObservation,setGuideObservation]=useState(null),[companyContext,setCompanyContext]=useState(null),[pendingSources,setPendingSources]=useState({workspace:false,bootstrap:false});
 const [firstProjectRequest,setFirstProjectRequest]=useState(null);
 useLayoutEffect(()=>{currentContext.current=contextKey;return()=>{currentContext.current=null;};},[contextKey]);
 const observePending=useCallback(value=>{if(currentContext.current===contextKey&&typeof value==='boolean')setPendingSources(previous=>previous.workspace===value?previous:{...previous,workspace:value});},[contextKey]);
 const observeBootstrapPending=useCallback(value=>{if(currentContext.current===contextKey&&typeof value==='boolean')setPendingSources(previous=>previous.bootstrap===value?previous:{...previous,bootstrap:value});},[contextKey]);
 const workspacePending=pendingSources.workspace||pendingSources.bootstrap;
 const currentCreator=useRef(null);
 useLayoutEffect(()=>{
  currentCreator.current=workspacePending?null:openOrganizationCreator;
  return()=>{currentCreator.current=null;};
 },[workspacePending,openOrganizationCreator]);
 function startCompanyCreation(){
  if(currentContext.current!==contextKey||!openOrganizationCreator||currentCreator.current!==openOrganizationCreator)return;
  openOrganizationCreator();
 }
 const enterFirstProject=useCallback(projectId=>{
  if(currentContext.current!==contextKey||workspacePending||!mayEnterFirstProject)return false;
  setFirstProjectRequest({projectId});return true;
 },[contextKey,workspacePending,mayEnterFirstProject]);
 const observeGuide=useCallback(value=>{if(currentContext.current===contextKey)setGuideObservation({contextKey,value});},[contextKey]);
 const observeCompany=useCallback(value=>{
  if(currentContext.current!==contextKey)return;
  const current=value&&typeof value.name==='string'&&value.name.trim()&&typeof value.scope==='string'&&/^[a-f0-9]{64}$/.test(value.scope)&&Number.isSafeInteger(value.generation)&&value.generation>0?value:null;
  setCompanyContext(previous=>previous?.contextKey===contextKey&&previous.value?.name===current?.name&&previous.value?.scope===current?.scope&&previous.value?.generation===current?.generation?previous:{contextKey,value:current});
 },[contextKey]);
 if(!isLoaded)return <IdentityLoadingNotice/>;
 if(!isSignedIn)return <section role="alert"><p>La sesión terminó. Volvé a ingresar antes de consultar una obra.</p><Link href={signInPath} className={identityStyles.home}>Volver a ingresar</Link></section>;
 return <>
  <VersionWatch/><FieldQrLinkWatch/><StatusToaster/><SectionOpener/>
  <details className={styles.startGuide} open={!orgId?true:undefined}><summary>Guía de inicio<span>Empresa, equipo y WhatsApp</span></summary><OnboardingGuide key={`guide:${contextKey}`} orgId={orgId} orgRole={orgRole} observation={guideObservation?.contextKey===contextKey?guideObservation.value:null}/></details>
  <ParticipantSelfServicePanel key={`join:${userId}:${orgId||'personal'}:${sessionId}:${orgRole||'personal'}:${returnPath}`} getSessionToken={sessionToken}/>
  <OfficeJoinPanel key={`office:${contextKey}:${returnPath}`} getSessionToken={sessionToken}/>
  <div id="organization-context" tabIndex={-1} className={styles.organizationBar}><div><span>{companyContext?.contextKey===contextKey&&companyContext.value?'Empresa activa':'Espacio de trabajo'}</span>{companyContext?.contextKey===contextKey&&companyContext.value?<strong data-workspace-company-name>{companyContext.value.name}</strong>:<strong>{organization&&organization.id===orgId?organization.name:'Elegí el espacio de tu empresa'}</strong>}</div>{workspacePending?<p id="organization-context-lock" role="status">Completá la acción pendiente antes de cambiar de empresa.</p>:<OrganizationSwitcher afterSelectOrganizationUrl={returnPath} afterSelectPersonalUrl={returnPath} afterLeaveOrganizationUrl={returnPath} afterCreateOrganizationUrl={returnPath}/>}</div>
  {!orgId?<section className={`${styles.workspace} ${styles.startState}`}><h2>Elegí o creá el espacio de tu empresa</h2>{invitationPending?<p>Si recibiste una invitación, completala para ingresar al espacio de esa empresa.</p>:<p>Este espacio reúne a tu equipo. Después completás los datos de la empresa y su primera obra.</p>}{openOrganizationCreator&&<div className={styles.actions}><button type="button" className={styles.primary} disabled={workspacePending} onClick={startCompanyCreation}>Crear empresa</button></div>}</section>:
   orgRole==='org:admin'?<CompanyBootstrapPanel key={contextKey} organizationId={orgId} organizationName={organization?.id===orgId?organization.name:''} getSessionToken={sessionToken} getProfileToken={profileToken} onPending={observeBootstrapPending} onEnterFirstProject={mayEnterFirstProject?enterFirstProject:undefined} firstProjectNavigationBlocked={workspacePending}><AccountWorkspace key={contextKey} getSessionToken={sessionToken} onGuideObservation={observeGuide} onCompanyContext={observeCompany} onContextPending={observePending} initialProjectId={initialProjectId} initialPlanId={initialPlanId} firstProjectRequest={mayEnterFirstProject?firstProjectRequest:null}/></CompanyBootstrapPanel>:
   <AccountWorkspace key={contextKey} getSessionToken={sessionToken} onGuideObservation={observeGuide} onCompanyContext={observeCompany} onContextPending={observePending} initialProjectId={initialProjectId} initialPlanId={initialPlanId}/>}
 </>;
}
