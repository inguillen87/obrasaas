'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {SelfieHandoffContext} from './participant-kyc-capture';
import {createHandoffKey,decryptHandoffSelfie,makeHandoffFragment} from './kyc-selfie-handoff-crypto.mjs';
import {requestSelfieHandoff} from './selfie-handoff-request.mjs';
import styles from './participant-kyc-capture.module.css';

function renderDesktopSelfie({captureKey,...props}){
 return <DesktopSelfieHandoff key={captureKey} {...props}/>;
}

function formatRemaining(ms){
 const totalSeconds=Math.max(0,Math.ceil(ms/1000));
 const minutes=Math.floor(totalSeconds/60);
 const seconds=totalSeconds%60;
 return String(minutes).padStart(2,'0')+':'+String(seconds).padStart(2,'0');
}

// Camino recomendado en computadora: toda la presentación en el celular, con la
// cámara del teléfono y fotos del momento. El enlace no lleva claves ni datos
// personales: abre la sección de identidad y el ingreso habitual hace el resto.
function PhoneCaptureInvite({active,locked,projectId}){
 const [wide,setWide]=useState(false),[qr,setQr]=useState(''),[failed,setFailed]=useState(false);
 useEffect(()=>{
  // A wide screen whose main pointer is not a finger. Some desktop browsers report
  // no pointer at all, so the rule excludes touch instead of requiring a mouse.
  const width=window.matchMedia('(min-width:900px)'),touch=window.matchMedia('(pointer:coarse)'),update=()=>setWide(width.matches&&!touch.matches);
  update();width.addEventListener('change',update);touch.addEventListener('change',update);
  return()=>{width.removeEventListener('change',update);touch.removeEventListener('change',update);};
 },[]);
 if(!wide||!active||typeof projectId!=='string'||!projectId)return null;
 async function show(){
  setFailed(false);
  try{setQr(await QRCode.toDataURL(location.origin+'/cuenta?seccion=identidad&obra='+encodeURIComponent(projectId)+'#participant-title',{errorCorrectionLevel:'M',margin:4,width:320}));}
  catch{setFailed(true);}
 }
 if(!qr)return <section className={styles.qrInviteCard} aria-label="Hacer toda la presentación desde el celular" data-phone-capture-invite>
  <div className={styles.qrInviteCopy}>
   <span className={styles.qrEyebrow}>RECOMENDADO · FOTOS DEL MOMENTO</span>
   <strong>Hacé toda la presentación desde el celular</strong>
   <p>Frente, dorso y selfie con la cámara del teléfono. Evita los rechazos de imágenes escaneadas, recortadas o editadas.</p>
   {failed&&<p role="alert">No pudimos generar el código. Abrí obrasaas.com en el celular, ingresá con tu cuenta y entrá a «Equipo e identidad».</p>}
  </div>
  <button type="button" className={styles.qrPrimaryButton} disabled={locked} onClick={show}>Continuar en el celular</button>
 </section>;
 return <section className={styles.qrCard} aria-label="Presentación completa en el celular" data-phone-capture-invite="open">
  <div className={styles.qrCardHeader}><div><span className={styles.qrEyebrow}>CÁMARA DEL CELULAR · FOTOS DEL MOMENTO</span><strong>Escaneá el código con tu celular</strong></div></div>
  <div className={styles.qrLayout}>
   <div className={styles.qrStage}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={qr} width="320" height="320" alt="Código QR para abrir tu identidad en el celular" className={styles.qrImage}/>
   </div>
   <div className={styles.qrGuide}>
    <ol className={styles.qrSteps}>
     <li><span>1</span><p>Apuntá la cámara del celular al código e ingresá con tu misma cuenta.</p></li>
     <li><span>2</span><p>Tocá «Presentar mi identidad» y sacá frente, dorso y selfie con la cámara del teléfono.</p></li>
     <li><span>3</span><p>Al enviar desde el celular, volvé acá, elegí «Cancelar» y después «Consultar participantes» para ver la presentación.</p></li>
    </ol>
    <div className={styles.qrCardActions}><button type="button" disabled={locked} onClick={()=>setQr('')}>Seguir en esta computadora</button></div>
   </div>
  </div>
 </section>;
}
renderDesktopSelfie.phoneInvite=props=><PhoneCaptureInvite {...props}/>;

export function SelfieHandoffProvider({children}){
 return <SelfieHandoffContext.Provider value={renderDesktopSelfie}>{children}</SelfieHandoffContext.Provider>;
}

export function DesktopSelfieHandoff({active,locked,projectId,workerId,scope,getSessionToken,selfie,onFile,children}){
 const [phase,setPhase]=useState('local'),[qr,setQr]=useState(''),[message,setMessage]=useState(''),[expiresAt,setExpiresAt]=useState(null),[now,setNow]=useState(()=>Date.now());
 const current=useRef(null),accept=useRef(onFile);
 useLayoutEffect(()=>{accept.current=onFile;},[onFile]);

 useEffect(()=>{
  if(phase!=='waiting'||!expiresAt)return;
  const tick=setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(tick);
 },[phase,expiresAt]);

 function release(attempt,cancel){
  if(!attempt)return;
  if(current.current===attempt)current.current=null;
  clearTimeout(attempt.timer);attempt.controller.abort();
  if(cancel&&attempt.id&&!attempt.accepted){
   void requestSelfieHandoff(attempt.token,{action:'cancel',id:attempt.id,desktopToken:attempt.desktopToken}).catch(()=>{});
  }
 }
 useLayoutEffect(()=>{
  if(!active)return;
  const leave=()=>{
   if(current.current){
    if(current.current.accepted)return;
    release(current.current,true);setQr('');setExpiresAt(null);setPhase('local');setMessage('');
   }
  };
  window.addEventListener('pagehide',leave);
  return()=>{window.removeEventListener('pagehide',leave);leave();};
 },[active,projectId,scope,workerId]);

 function fail(attempt,notice){
  if(current.current!==attempt)return;
  release(attempt,true);setPhase('local');setQr('');setExpiresAt(null);setMessage(notice);
 }
 async function poll(attempt){
  if(current.current!==attempt)return;
  if(Date.now()>=attempt.expires)return fail(attempt,'El código venció. Conservamos el DNI. Podés generar otro código.');
  const {id,desktopToken,controller}=attempt;
  try{
   const result=await requestSelfieHandoff(attempt.token,{action:'poll',id,desktopToken},controller.signal);
   if(current.current!==attempt)return;
   if(result.state==='WAITING'){
    setMessage('Esperando la selfie del celular…');
    attempt.timer=setTimeout(()=>void poll(attempt),4000);return;
   }
   if(result.state!=='READY')return fail(attempt,'Este código dejó de estar disponible. Generá uno nuevo.');
   let file;
   try{file=await decryptHandoffSelfie({id,key:attempt.key,envelope:result.envelope});}
   catch{return fail(attempt,'No pudimos abrir la foto recibida. Generá otro código y volvé a tomarla.');}
   if(current.current!==attempt)return;
   setQr('');setExpiresAt(null);setMessage('Incorporando tu selfie a esta presentación…');
   if(!await accept.current(file,{signal:controller.signal}))return fail(attempt,'El borrador cambió. Podés tomar otra selfie y conservar el documento.');
   if(current.current!==attempt)return;
   attempt.accepted=true;
   // The mobile copy is removed only after the current draft accepted the file.
   setPhase('received');setMessage('Selfie recibida. Ya podés enviar tu presentación.');
   try{await requestSelfieHandoff(attempt.token,{action:'ack',id,desktopToken},controller.signal);}
   catch{/* The server expires the encrypted copy if its acknowledgement is lost. */}
   finally{release(attempt,false);}
  }catch(error){
   if(current.current!==attempt)return;
   if([401,403,404,409].includes(error.status))return fail(attempt,'La sesión o el código cambiaron. Conservamos tus fotos del documento.');
   setMessage('Esperando conexión para recibir la selfie…');
   attempt.timer=setTimeout(()=>void poll(attempt),3000);
  }
 }
 async function start(){
  if(!active||locked||selfie||current.current)return;
  const attempt={controller:new AbortController(),token:getSessionToken};
  current.current=attempt;setPhase('waiting');setExpiresAt(null);setMessage('Preparando el código…');
  try{
   attempt.key=await createHandoffKey();
   if(current.current!==attempt)return;
   const result=await requestSelfieHandoff(attempt.token,{action:'create',projectId,workerId,scope},attempt.controller.signal);
   attempt.id=result.id;attempt.desktopToken=result.desktopToken;attempt.expires=Date.parse(result.expiresAt);
   if(current.current!==attempt){release(attempt,true);return;}
   if(!Number.isFinite(attempt.expires)||attempt.expires<=Date.now())return fail(attempt,'El código ya venció. Volvé a generarlo.');
   const fragment=makeHandoffFragment({id:result.id,token:result.mobileToken,key:attempt.key});
   const image=await QRCode.toDataURL(location.origin+'/cuenta/continuar-selfie'+fragment,{errorCorrectionLevel:'M',margin:4,width:320});
   if(current.current!==attempt)return;
   setNow(Date.now());setExpiresAt(attempt.expires);setQr(image);void poll(attempt);
  }catch(error){
   fail(attempt,error.code==='HANDOFF_ACTIVE'?'Ya hay un código activo en otra pestaña. Cancelalo allí o esperá cinco minutos.':'No pudimos preparar el código. Revisá la conexión y volvé a intentarlo.');
  }
 }
 if(phase==='received'&&selfie)return <section className={styles.qrSuccessCard} aria-label="Selfie recibida desde el celular">
  <div className={styles.qrSuccessHead}>
   <span className={styles.qrDoneBadge} aria-hidden="true">✓</span>
   <div>
    <strong>Selfie tomada con el celular</strong>
    <p role="status">{message}</p>
   </div>
  </div>
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img src={selfie} alt="Tu selfie recibida" className={styles.qrSelfiePreview}/>
  <div className={styles.qrCardActions}>
   <button type="button" disabled={locked} onClick={()=>{onFile(null);setExpiresAt(null);setPhase('local');setMessage('');}}>Repetir selfie</button>
  </div>
 </section>;
 if(phase==='waiting'){
  const remaining=expiresAt?Math.max(0,expiresAt-now):null;
  const urgent=remaining!==null&&remaining<=60000;
  return <section className={styles.qrCard} aria-label="Selfie en otro dispositivo">
   <div className={styles.qrCardHeader}>
    <div>
     <span className={styles.qrEyebrow}>CÁMARA DEL CELULAR · CIFRADO</span>
     <strong>Escaneá el código con tu celular</strong>
    </div>
    {remaining!==null&&<span className={styles.qrTimer} data-urgent={urgent?'true':'false'} aria-label={'Tiempo restante del código: '+formatRemaining(remaining)}>Vence en {formatRemaining(remaining)}</span>}
   </div>
   <div className={styles.qrLayout}>
    <div className={styles.qrStage}>
     {qr?/* eslint-disable-next-line @next/next/no-img-element */
      <img src={qr} width="320" height="320" alt="Código QR para abrir la cámara en tu celular" className={styles.qrImage}/>
      :<div className={styles.qrPlaceholder} aria-hidden="true">Generando QR…</div>}
    </div>
    <div className={styles.qrGuide}>
     <ol className={styles.qrSteps}>
      <li><span>1</span><p>Apuntá la cámara de tu celular al código QR.</p></li>
      <li><span>2</span><p>Ingresá con la misma cuenta y empresa, y sacá la selfie.</p></li>
      <li><span>3</span><p>Dejá esta pestaña abierta: tus fotos del DNI se conservan y la selfie llega sola.</p></li>
     </ol>
     <p role="status" aria-live="polite" className={styles.qrStatusPill}><span className={styles.qrPulse} aria-hidden="true"/>{message}</p>
     <div className={styles.qrCardActions}>
      <button type="button" disabled={locked} onClick={()=>{release(current.current,true);setQr('');setExpiresAt(null);setPhase('local');setMessage('');}}>Cancelar código</button>
     </div>
    </div>
   </div>
  </section>;
 }
 return <>
  {!selfie&&<section className={styles.qrInviteCard} aria-label="Pasar la selfie al celular con QR" data-selfie-qr-invite>
   <div className={styles.qrInviteCopy}>
    <span className={styles.qrEyebrow}>RECOMENDADO EN COMPUTADORA</span>
    <strong>¿Preferís usar la cámara del celular?</strong>
    <p>Generá un código QR para tomar la selfie desde el teléfono sin perder las fotos del DNI.</p>
   </div>
   <button type="button" className={styles.qrPrimaryButton} disabled={locked||!active} onClick={start}>Usar el celular con QR</button>
  </section>}
  {message&&<p role="status" className={styles.qrNotice}>{message}</p>}
  {!selfie&&<div className={styles.qrDivider} aria-hidden="true"><span>o usá la cámara de esta computadora</span></div>}
  {children}
 </>;
}
