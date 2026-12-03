'use client';
import {useLayoutEffect,useRef,useState} from 'react';
import QRCode from 'qrcode';
import {SelfieHandoffContext} from './participant-kyc-capture';
import {createHandoffKey,decryptHandoffSelfie,makeHandoffFragment} from './kyc-selfie-handoff-crypto.mjs';
import {requestSelfieHandoff} from './selfie-handoff-request.mjs';
import styles from './participant-kyc-capture.module.css';

function renderDesktopSelfie({captureKey,...props}){
 return <DesktopSelfieHandoff key={captureKey} {...props}/>;
}

export function SelfieHandoffProvider({children}){
 return <SelfieHandoffContext.Provider value={renderDesktopSelfie}>{children}</SelfieHandoffContext.Provider>;
}

export function DesktopSelfieHandoff({active,locked,projectId,workerId,scope,getSessionToken,selfie,onFile,children}){
 const [phase,setPhase]=useState('local'),[qr,setQr]=useState(''),[message,setMessage]=useState('');
 const current=useRef(null),accept=useRef(onFile);
 useLayoutEffect(()=>{accept.current=onFile;},[onFile]);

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
    release(current.current,true);setQr('');setPhase('local');setMessage('');
   }
  };
  window.addEventListener('pagehide',leave);
  return()=>{window.removeEventListener('pagehide',leave);leave();};
 },[active,projectId,scope,workerId]);

 function fail(attempt,notice){
  if(current.current!==attempt)return;
  release(attempt,true);setPhase('local');setQr('');setMessage(notice);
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
   setQr('');setMessage('Incorporando tu selfie a esta presentación…');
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
  current.current=attempt;setPhase('waiting');setMessage('Preparando el código…');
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
   setQr(image);void poll(attempt);
  }catch(error){
   fail(attempt,error.code==='HANDOFF_ACTIVE'?'Ya hay un código activo en otra pestaña. Cancelalo allí o esperá cinco minutos.':'No pudimos preparar el código. Revisá la conexión y volvé a intentarlo.');
  }
 }
 if(phase==='received'&&selfie)return <div className={styles.privacy}>
  <strong>Selfie tomada con el celular</strong>
  {/* eslint-disable-next-line @next/next/no-img-element */}
  <img src={selfie} alt="Tu selfie recibida" style={{display:'block',maxWidth:'100%',maxHeight:220,margin:'12px auto'}}/>
  <p role="status">{message}</p>
  <button type="button" disabled={locked} onClick={()=>{onFile(null);setPhase('local');setMessage('');}}>Repetir selfie</button>
 </div>;
 if(phase==='waiting')return <section className={styles.privacy} aria-label="Selfie en otro dispositivo">
  <strong>Escaneá el código con tu celular</strong>
  <p>Ingresá con la misma cuenta y empresa. Dejá esta pestaña abierta. El código dura cinco minutos.</p>
  {/* eslint-disable-next-line @next/next/no-img-element */}
  {qr&&<img src={qr} width="320" height="320" alt="Código QR para abrir la cámara en tu celular" style={{display:'block',maxWidth:'100%',height:'auto',margin:'12px auto'}}/>}
  <p role="status" aria-live="polite">{message}</p>
  <button type="button" disabled={locked} onClick={()=>{release(current.current,true);setQr('');setPhase('local');setMessage('');}}>Cancelar código</button>
 </section>;
 return <>{children}{!selfie&&<div className={styles.actions}><button type="button" disabled={locked||!active} onClick={start}>Tomar la selfie en otro dispositivo</button></div>}{message&&<p role="status">{message}</p>}</>;
}
