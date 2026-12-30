'use client';
import {useEffect,useState} from 'react';
import styles from './accesibilidad.module.css';
// Las preferencias viven sólo en este navegador: no se envían ni se asocian a una cuenta.
const KEY='obrasaas:accesibilidad',SIZES=[['normal','Normal'],['grande','Grande'],['muy-grande','Muy grande']];
function read(){try{const value=JSON.parse(localStorage.getItem(KEY)||'{}');return {texto:['grande','muy-grande'].includes(value.texto)?value.texto:'normal',movimiento:value.movimiento===true,enlaces:value.enlaces===true};}catch{return {texto:'normal',movimiento:false,enlaces:false};}}
function apply(value){
 const root=document.documentElement;
 if(value.texto==='normal')root.removeAttribute('data-texto');else root.setAttribute('data-texto',value.texto);
 root.toggleAttribute('data-menos-movimiento',value.movimiento);root.toggleAttribute('data-enlaces-subrayados',value.enlaces);
}
export function AccessibilityPreferences(){
 const s=useState(null),value=s[0],setValue=s[1],n=useState(''),notice=n[0],setNotice=n[1];
 useEffect(()=>{setValue(read());},[]);
 function change(next){
  setValue(next);apply(next);
  try{localStorage.setItem(KEY,JSON.stringify(next));setNotice('Preferencias guardadas en este navegador.');}catch{setNotice('Se aplicaron, pero este navegador no permite guardarlas.');}
 }
 const current=value||{texto:'normal',movimiento:false,enlaces:false},ready=value!==null;
 return <div className={styles.preferences} data-accessibility-preferences>
  <fieldset className={styles.group} disabled={!ready}><legend>Tamaño del texto y de los controles</legend>
   <div className={styles.sizes}>{SIZES.map(([id,label])=><label key={id} className={styles.size} data-selected={current.texto===id||undefined}><input type="radio" name="texto" value={id} checked={current.texto===id} onChange={()=>change({...current,texto:id})}/><span>{label}</span></label>)}</div>
  </fieldset>
  <fieldset className={styles.group} disabled={!ready}><legend>Movimiento y enlaces</legend>
   <label className={styles.check}><input type="checkbox" checked={current.movimiento} onChange={event=>change({...current,movimiento:event.target.checked})}/><span><strong>Reducir el movimiento</strong><small>Quita animaciones y transiciones en todo el sitio.</small></span></label>
   <label className={styles.check}><input type="checkbox" checked={current.enlaces} onChange={event=>change({...current,enlaces:event.target.checked})}/><span><strong>Subrayar los enlaces del texto</strong><small>Los distingue de las palabras que los rodean sin depender del color.</small></span></label>
  </fieldset>
  <div className={styles.actions}><button type="button" disabled={!ready} onClick={()=>change({texto:'normal',movimiento:false,enlaces:false})}>Volver a los valores iniciales</button><p role="status" aria-live="polite">{notice}</p></div>
 </div>;
}
