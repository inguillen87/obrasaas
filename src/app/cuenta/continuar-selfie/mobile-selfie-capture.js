'use client';
import {useEffect,useRef,useState} from 'react';
import {KycPhotoPreparation} from '../../(identity)/cuenta/kyc-photo-preparation';
import {encryptHandoffSelfie} from '../../(identity)/cuenta/kyc-selfie-handoff-crypto.mjs';
import {requestSelfieHandoff} from '../../(identity)/cuenta/selfie-handoff-request.mjs';
import styles from './mobile-selfie.module.css';

const unavailable='El código venció o pertenece a otra sesión. Comprobá la cuenta y la empresa, o generá otro código desde la computadora.';

function formatRemaining(ms){
 const totalSeconds=Math.max(0,Math.ceil(ms/1000));
 const minutes=Math.floor(totalSeconds/60);
 const seconds=totalSeconds%60;
 return String(minutes).padStart(2,'0')+':'+String(seconds).padStart(2,'0');
}

export function MobileSelfieCapture({handoff,getSessionToken,onComplete}){
 const [phase,setPhase]=useState('initial'),[message,setMessage]=useState(''),[expiresAt,setExpiresAt]=useState(null),[now,setNow]=useState(()=>Date.now());
 const operation=useRef(null),expiry=useRef(null),file=useRef(null);
 const auth={id:handoff.id,mobileToken:handoff.token};
 useEffect(()=>{
  function clear(){operation.current?.abort();operation.current=null;clearTimeout(expiry.current);file.current=null;}
  function leave(){clear();setExpiresAt(null);setPhase('initial');setMessage('');}
  window.addEventListener('pagehide',leave);
  return()=>{window.removeEventListener('pagehide',leave);clear();};
 },[]);
 useEffect(()=>{
  if(!expiresAt||['expired','sent','initial'].includes(phase))return;
  const tick=setInterval(()=>setNow(Date.now()),1000);
  return()=>clearInterval(tick);
 },[expiresAt,phase]);
 async function connect(){
  if(operation.current)return;
  const controller=new AbortController();operation.current=controller;setPhase('checking');setMessage('');
  try{
   const result=await requestSelfieHandoff(getSessionToken,{action:'check',...auth},controller.signal);
   if(controller.signal.aborted)return;
   if(result.state==='READY'){setPhase('sent');onComplete?.();return;}
   const deadline=Date.parse(result.expiresAt),remaining=deadline-Date.now();
   if(result.state!=='WAITING'||!Number.isFinite(remaining)||remaining<=0){setPhase('expired');return;}
   setNow(Date.now());setExpiresAt(deadline);
   expiry.current=setTimeout(()=>{operation.current?.abort();operation.current=null;file.current=null;setExpiresAt(null);setPhase('expired');},remaining);
   setPhase('camera');
  }catch(error){if(!controller.signal.aborted){setPhase('initial');setMessage(error.status===404?unavailable:'No pudimos conectar con la presentación. Volvé a intentar.');}}
  finally{if(operation.current===controller)operation.current=null;}
 }
 async function send(){
  if(!file.current||operation.current)return;
  const controller=new AbortController();operation.current=controller;setPhase('sending');setMessage('');
  try{
   // Check first on retries, in case the previous upload reached the server.
   const prior=await requestSelfieHandoff(getSessionToken,{action:'check',...auth},controller.signal);
   if(prior.state!=='READY'){
    if(prior.state!=='WAITING')throw new Error('Unexpected status');
    const envelope=await encryptHandoffSelfie({id:handoff.id,key:handoff.key,file:file.current});
    if(controller.signal.aborted)return;
    const saved=await requestSelfieHandoff(getSessionToken,{action:'upload',...auth,envelope},controller.signal);
    if(saved.state!=='READY')throw new Error('Missing confirmation');
   }
   if(controller.signal.aborted)return;
   clearTimeout(expiry.current);file.current=null;setExpiresAt(null);setPhase('sent');onComplete?.();
  }catch(error){
   if(controller.signal.aborted)return;
   if(error.status===404){clearTimeout(expiry.current);file.current=null;setExpiresAt(null);setPhase('expired');}
   else{setPhase('reviewed');setMessage('No pudimos confirmar el envío. Tu foto sigue aquí. Volvé a comprobar y enviar.');}
  }finally{if(operation.current===controller)operation.current=null;}
 }
 const currentStep=phase==='sent'?3:['reviewed','sending'].includes(phase)?2:phase==='camera'?2:1;
 const remaining=expiresAt?Math.max(0,expiresAt-now):null;
 const stepBar=<ol className={styles.stepStrip} aria-label="Pasos de selfie móvil">
  <li data-state={currentStep>1?'done':'active'}><span>1</span>Conectar</li>
  <li data-state={currentStep>2?'done':currentStep===2?'active':'idle'}><span>2</span>Selfie</li>
  <li data-state={currentStep===3?'done':'idle'}><span>3</span>Listo</li>
 </ol>;
 if(phase==='expired')return <>{stepBar}<p role="alert" className={styles.alertBox}>{unavailable}</p></>;
 if(phase==='sent')return <>{stepBar}<div role="status" className={styles.doneCard}><span className={styles.doneIcon} aria-hidden="true">✓</span><div><strong>Selfie enviada.</strong><p>Volvé a la computadora para revisar y enviar la presentación completa.</p></div></div></>;
 if(['initial','checking'].includes(phase))return <>
  {stepBar}
  <div className={styles.introBox}>
   <p>Vas a tomar sólo la selfie. El frente y el dorso del DNI siguen guardados en la computadora.</p>
   <span className={styles.securityNote}>Transferencia cifrada · El código dura 5 minutos</span>
  </div>
  <button type="button" className={styles.primaryAction} disabled={phase==='checking'} onClick={connect}>{phase==='checking'?'Conectando…':'Continuar con mi selfie'}</button>
  {message&&<p role="alert" className={styles.alertBox}>{message}</p>}
 </>;
 return <>
  <div className={styles.liveMeta}>
   {stepBar}
   {remaining!==null&&<span className={styles.timerBadge} data-urgent={remaining<=60000?'true':'false'}>Vence en {formatRemaining(remaining)}</span>}
  </div>
  <KycPhotoPreparation kind="selfie" active disabled={phase==='sending'} onChange={photo=>{file.current=photo;setPhase(photo?'reviewed':'camera');setMessage('');return Boolean(photo);}}/>
  {['reviewed','sending'].includes(phase)&&<div className={styles.sendPanel}>
   <p>Tu selfie viaja cifrada directo a la computadora. El código vence a los cinco minutos de generarlo.</p>
   <button type="button" className={styles.primaryAction} disabled={phase==='sending'} onClick={send}>{phase==='sending'?'Enviando…':'Enviar selfie a la computadora'}</button>
  </div>}
  {message&&<p role="alert" className={styles.alertBox}>{message}</p>}
 </>;
}
