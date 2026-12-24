'use client';
import {useState} from 'react';
export function PrintButton({className}){return <button type="button" className={className} onClick={()=>window.print()}>Imprimir o guardar PDF</button>;}
// Copia el resumen para pegarlo donde haga falta. El envío por WhatsApp es un enlace común:
// abre la aplicación con el texto listo y la persona elige a quién mandarlo.
export function CopyButton({className,text}){
 const s=useState(''),state=s[0],setState=s[1];
 async function copy(){try{await navigator.clipboard.writeText(text);setState('Copiado');}catch{setState('No se pudo copiar');}window.setTimeout(()=>setState(''),2500);}
 return <button type="button" className={className} onClick={copy}><span aria-live="polite">{state||'Copiar resumen'}</span></button>;
}
