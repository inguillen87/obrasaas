'use client';
import {lazy,Suspense,useLayoutEffect,useRef,useState} from 'react';
import {parseHandoffFragment} from '../../(identity)/cuenta/kyc-selfie-handoff-crypto.mjs';
import styles from './mobile-selfie.module.css';

// Clerk and camera code load after the private fragment has left the address bar.
const MobileIdentity=lazy(()=>import('./mobile-selfie-identity'));
export function MobileSelfieEntry({publishableKey}){
 const read=useRef(false),[loaded,setLoaded]=useState(false),[handoff,setHandoff]=useState(null),[sent,setSent]=useState(false);
 useLayoutEffect(()=>{
  if(read.current)return;
  read.current=true;
  const hash=window.location.hash;
  window.history.replaceState(window.history.state,'',window.location.pathname);
  setHandoff(parseHandoffFragment(hash));setLoaded(true);
 },[]);
 useLayoutEffect(()=>{
  const forget=()=>setHandoff(null);
  window.addEventListener('pagehide',forget);
  return()=>window.removeEventListener('pagehide',forget);
 },[]);
 return <main className={styles.page}><section className={styles.card}>
  <header className={styles.banner}>
   <span className={styles.brandBadge}>OBRASAAS · CÁMARA MÓVIL</span>
   <h1>Selfie con el celular</h1>
  </header>
  <div className={styles.body}>
   {!loaded?<p role="status" className={styles.statusNotice}>Abriendo la presentación…</p>
    :sent?<div role="status" className={styles.doneCard}>
      <span className={styles.doneIcon} aria-hidden="true">✓</span>
      <div>
       <strong>Selfie enviada.</strong>
       <p>Volvé a la computadora para revisar y enviar la presentación completa. Ya podés cerrar esta pestaña.</p>
      </div>
     </div>
    :!handoff?<p role="alert" className={styles.alertBox}>Para continuar, escaneá el código QR que aparece en la computadora.</p>
    :!publishableKey?<p role="alert" className={styles.alertBox}>El acceso a tu cuenta está temporalmente fuera de servicio.</p>
    :<Suspense fallback={<p role="status" className={styles.statusNotice}>Abriendo tu cuenta…</p>}><MobileIdentity handoff={handoff} publishableKey={publishableKey} onComplete={()=>{setSent(true);setHandoff(null);}}/></Suspense>}
  </div>
 </section></main>;
}
