'use client';
import {useCallback,useState} from 'react';
import {ClerkProvider,useAuth,useClerk,useOrganizationList} from '@clerk/nextjs';
import {esES} from '@clerk/localizations';
import {MobileSelfieCapture} from './mobile-selfie-capture';

export default function MobileIdentity({handoff,publishableKey,onComplete}){
 const [revision,setRevision]=useState(0);
 return <ClerkProvider key={revision} publishableKey={publishableKey} localization={esES} signInUrl="/sign-in" signUpUrl="/sign-up">
  <Account handoff={handoff} onComplete={onComplete} refresh={()=>setRevision(value=>value+1)}/>
 </ClerkProvider>;
}

function Account({handoff,refresh,onComplete}){
 const {isLoaded,isSignedIn,userId,orgId,sessionId,getToken}=useAuth(),clerk=useClerk();
 const {isLoaded:organizationsReady,userMemberships,setActive}=useOrganizationList({userMemberships:{infinite:true,pageSize:100}});
 const token=useCallback(()=>getToken({skipCache:true}),[getToken]);
 const [switching,setSwitching]=useState(false),[error,setError]=useState('');
 if(!isLoaded)return <p role="status">Comprobando tu sesión…</p>;
 if(!isSignedIn)return <>
  <p>Ingresá con la misma cuenta que usaste en la computadora. El ingreso se abre en esta misma pantalla para no perder el código.</p>
  <button type="button" onClick={()=>{const here=window.location.pathname;clerk.openSignIn({forceRedirectUrl:here,signUpForceRedirectUrl:here});}}>Ingresar a ObraSaaS</button>
  <p>Si ingresás con Google u otra cuenta externa, la página se recarga: al terminar, volvé a escanear el código de la computadora.</p>
  <button type="button" onClick={refresh}>Ya ingresé, continuar</button>
 </>;
 async function select(event){
  const organization=event.target.value;
  if(!organization||switching)return;
  setSwitching(true);setError('');
  try{await setActive({organization});}catch{setError('No se pudo cambiar de empresa. Volvé a intentarlo.');}
  finally{setSwitching(false);}
 }
 return <>
  {organizationsReady&&<label>Empresa de la presentación<select value={orgId||''} onChange={select} disabled={switching}>
   <option value="" disabled>Elegí tu empresa</option>
   {userMemberships?.data?.map(({organization})=><option key={organization.id} value={organization.id}>{organization.name}</option>)}
  </select></label>}
  {userMemberships?.hasNextPage&&<button type="button" disabled={userMemberships.isFetching} onClick={()=>userMemberships.fetchNext()}>Ver más empresas</button>}
  {error&&<p role="alert">{error}</p>}
  {orgId&&!switching?<MobileSelfieCapture key={[userId,orgId,sessionId].join(':')} handoff={handoff} getSessionToken={token} onComplete={onComplete}/>:<p role="status">Elegí la empresa en la que empezaste a presentar tu identidad.</p>}
 </>;
}
