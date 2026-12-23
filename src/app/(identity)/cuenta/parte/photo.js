'use client';
/* eslint-disable @next/next/no-img-element -- La foto privada se lee con la sesión y queda sólo en este navegador. */
import {useEffect,useRef,useState} from 'react';
import {useAuth} from '@clerk/nextjs';
// De a dos por vez: una obra con muchas fotos no satura el celular.
let active=0;const waiting=[];
const turn=()=>new Promise(resolve=>{const enter=()=>{active++;resolve();};if(active<2)enter();else waiting.push(enter);});
const leave=()=>{active--;waiting.shift()?.();};
export function ReportPhoto({projectId,scope,evidenceId,alt,className}){
 const {getToken}=useAuth(),token=useRef(getToken),[state,setState]=useState({url:null,failed:false});
 useEffect(()=>{token.current=getToken;},[getToken]);
 useEffect(()=>{
  const controller=new AbortController();let url=null,alive=true;
  (async()=>{
   await turn();
   try{
    if(!alive)return;
    const bearer=await token.current();if(!bearer||!alive)throw new Error('session');
    const response=await fetch('/api/identity/field-media?'+new URLSearchParams({projectId,scope,evidenceId}),{headers:{Authorization:'Bearer '+bearer},cache:'no-store',signal:controller.signal});
    if(!response.ok)throw new Error('unavailable');
    const blob=await response.blob();if(!blob.type.startsWith('image/'))throw new Error('type');
    if(alive){url=URL.createObjectURL(blob);setState({url,failed:false});}
   }catch{if(alive)setState({url:null,failed:true});}finally{leave();}
  })();
  return()=>{alive=false;controller.abort();if(url)URL.revokeObjectURL(url);};
 },[projectId,scope,evidenceId]);
 if(state.failed)return <p className={className} data-photo="failed">No se pudo mostrar esta foto. Volvé a cargar la página.</p>;
 return state.url?<img className={className} src={state.url} alt={alt} data-photo="ready"/>:<p className={className} data-photo="loading" role="status">Cargando foto…</p>;
}
