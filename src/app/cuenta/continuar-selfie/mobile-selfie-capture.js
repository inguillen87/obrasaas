'use client';
import {useEffect,useRef,useState} from 'react';
import {KycPhotoPreparation} from '../../(identity)/cuenta/kyc-photo-preparation';
import {encryptHandoffSelfie} from '../../(identity)/cuenta/kyc-selfie-handoff-crypto.mjs';
import {requestSelfieHandoff} from '../../(identity)/cuenta/selfie-handoff-request.mjs';

const unavailable='El código venció o pertenece a otra sesión. Comprobá la cuenta y la empresa, o generá otro código desde la computadora.';
export function MobileSelfieCapture({handoff,getSessionToken,onComplete}){
 const [phase,setPhase]=useState('initial'),[message,setMessage]=useState('');
 const operation=useRef(null),expiry=useRef(null),file=useRef(null);
 const auth={id:handoff.id,mobileToken:handoff.token};
 useEffect(()=>{
  function clear(){operation.current?.abort();operation.current=null;clearTimeout(expiry.current);file.current=null;}
  function leave(){clear();setPhase('initial');setMessage('');}
  window.addEventListener('pagehide',leave);
  return()=>{window.removeEventListener('pagehide',leave);clear();};
 },[]);
 async function connect(){
  if(operation.current)return;
  const controller=new AbortController();operation.current=controller;setPhase('checking');setMessage('');
  try{
   const result=await requestSelfieHandoff(getSessionToken,{action:'check',...auth},controller.signal);
   if(controller.signal.aborted)return;
   if(result.state==='READY'){setPhase('sent');onComplete?.();return;}
   const remaining=Date.parse(result.expiresAt)-Date.now();
   if(result.state!=='WAITING'||!Number.isFinite(remaining)||remaining<=0){setPhase('expired');return;}
   expiry.current=setTimeout(()=>{operation.current?.abort();operation.current=null;file.current=null;setPhase('expired');},remaining);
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
   clearTimeout(expiry.current);file.current=null;setPhase('sent');onComplete?.();
  }catch(error){
   if(controller.signal.aborted)return;
   if(error.status===404){clearTimeout(expiry.current);file.current=null;setPhase('expired');}
   else{setPhase('reviewed');setMessage('No pudimos confirmar el envío. Tu foto sigue aquí. Volvé a comprobar y enviar.');}
  }finally{if(operation.current===controller)operation.current=null;}
 }
 if(phase==='expired')return <p role="alert">{unavailable}</p>;
 if(phase==='sent')return <p role="status"><strong>Selfie enviada.</strong> Volvé a la computadora para revisar y enviar la presentación completa.</p>;
 if(['initial','checking'].includes(phase))return <>
  <p>Vas a tomar sólo la selfie. El frente y el dorso del DNI siguen en la computadora.</p>
  <button type="button" disabled={phase==='checking'} onClick={connect}>{phase==='checking'?'Conectando…':'Continuar con mi selfie'}</button>
  {message&&<p role="alert">{message}</p>}
 </>;
 return <>
  <KycPhotoPreparation kind="selfie" active disabled={phase==='sending'} onChange={photo=>{file.current=photo;setPhase(photo?'reviewed':'camera');setMessage('');return Boolean(photo);}}/>
  {['reviewed','sending'].includes(phase)&&<>
   <p>Tu selfie se transfiere cifrada a la computadora para completar este intento. El código vence a los cinco minutos de generarlo. Allí vas a confirmar la presentación.</p>
   <button type="button" disabled={phase==='sending'} onClick={send}>{phase==='sending'?'Enviando…':'Enviar selfie a la computadora'}</button>
  </>}
  {message&&<p role="alert">{message}</p>}
 </>;
}
