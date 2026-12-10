'use client';

import {useCallback,useEffect,useReducer,useRef,useState,useSyncExternalStore} from 'react';
import Image from 'next/image';
import styles from './landing-phone-scene.module.css';

const GREETING={id:0,me:false,text:'Buen día. Estás en Torre Palermo Soho, Sector A. ¿Qué querés registrar?'};
const FLOWS={
 entrada:{label:'Fichar entrada',user:{text:'Llegué. Comparto mi ubicación.'},bot:'Entrada registrada 07:58 en el Sector A. Queda para revisión.',jornada:'Entrada 07:58'},
 foto:{label:'Enviar foto',user:{text:'Foto del paño terminado.',photo:true},bot:'Foto guardada en Mampostería · Sector A.'},
 avance:{label:'Informar avance',user:{text:'Mampostería Sector A: voy 25 %.'},bot:'Avance informado. Lo aprueba el responsable.',pend:{kind:'avance',title:'Avance 25 %',detail:'Mampostería · Sector A'}},
 material:{label:'Usé materiales',user:{text:'Usé 3 bolsas de cemento.'},bot:'Consumo informado: 3 bolsas. Espera aprobación.',pend:{kind:'material',title:'Consumo: 3 bolsas',detail:'Cemento · Sector A'}},
 audio:{label:'Mandar audio',user:{text:'Audio de avance.',audio:true},bot:'Audio guardado con la tarea. Lo escucha el responsable.'},
 salida:{label:'Fichar salida',user:{text:'Me voy. Registro la salida.'},bot:'Salida registrada 16:02. Jornada de 8 h para revisar.',jornada:'07:58 a 16:02'},
};
const ORDER=['entrada','foto','avance','material','audio','salida'];
const SCRIPT=['entrada','foto','avance','approve','material','approve','audio','salida','reset'];
const NARRATION={
 inicio:'El operario escribe al WhatsApp de la obra. No instala ninguna aplicación.',
 entrada:'El operario fichó la entrada con su ubicación. La oficina ya ve la jornada abierta.',
 salida:'Fichó la salida. La jornada completa queda lista para que el responsable la revise.',
 foto:'La foto quedó guardada como evidencia dentro de la tarea, no perdida en un grupo.',
 audio:'El audio quedó guardado con la tarea para que el responsable lo escuche.',
 avance:'El operario informó un avance. Tocá «Aprobar» en el panel de la oficina.',
 material:'El operario informó un consumo. Tocá «Aprobar» en el panel de la oficina.',
 okavance:'El responsable aprobó. El cronograma avanzó y el operario recibió la confirmación.',
 okmaterial:'El responsable aprobó. El stock bajó una sola vez: de 20 a 17 bolsas.',
};
const APPROVED={avance:'El responsable aprobó tu avance del 25 %.',material:'Consumo aprobado. Stock actualizado: 17 bolsas.'};
const initial={msgs:[GREETING],typing:null,pending:[],avance:0,stock:20,jornada:'Sin fichar',last:'inicio',done:{},auto:false,step:0,seq:0};

function replied(state){
 const flow=FLOWS[state.typing],seq=state.seq+1;
 return {...state,seq,typing:null,last:state.typing,jornada:flow.jornada||state.jornada,pending:flow.pend&&!state.pending.some(item=>item.kind===flow.pend.kind)?[...state.pending,flow.pend]:state.pending,msgs:[...state.msgs,{id:seq,me:false,text:flow.bot}].slice(-4)};
}
function reducer(state,action){
 if(action.type==='send'){
  if(state.typing)return state;
  const seq=state.seq+1,next={...state,seq,auto:action.user?false:state.auto,step:action.user?state.step:state.step+1,done:{...state.done,[action.kind]:true},typing:action.kind,msgs:[...state.msgs,{id:seq,me:true,...FLOWS[action.kind].user}].slice(-4)};
  return action.instant?replied(next):next;
 }
 if(action.type==='reply')return state.typing?replied(state):state;
 if(action.type==='approve'){
  const base={...state,auto:action.user?false:state.auto,step:action.user?state.step:state.step+1};
  if(!state.pending.some(item=>item.kind===action.kind))return base;
  const seq=state.seq+1;
  return {...base,seq,pending:state.pending.filter(item=>item.kind!==action.kind),avance:action.kind==='avance'?25:state.avance,stock:action.kind==='material'?17:state.stock,last:'ok'+action.kind,msgs:[...state.msgs,{id:seq,me:false,text:APPROVED[action.kind]}].slice(-4)};
 }
 if(action.type==='reset'){const seq=state.seq+1;return {...initial,seq,auto:action.auto??state.auto,msgs:[{...GREETING,id:seq}]};}
 if(action.type==='auto')return state.auto===action.value?state:{...state,auto:action.value};
 return state;
}

const subscribeMotion=notify=>{const query=window.matchMedia('(prefers-reduced-motion: reduce)');query.addEventListener('change',notify);return()=>query.removeEventListener('change',notify);};
const motionSnapshot=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const serverMotion=()=>false;

function Wave(){return <span className={styles.wave} aria-hidden="true">{[0,1,2,3,4,5,6].map(index=><i key={index} style={{animationDelay:index*.1+'s'}}/>)}<small>0:12</small></span>;}

export function LandingPhoneScene(){
 const [state,dispatch]=useReducer(reducer,initial),[inView,setInView]=useState(false);
 const root=useRef(null),phone=useRef(null),visible=useRef(false),started=useRef(false),reduced=useSyncExternalStore(subscribeMotion,motionSnapshot,serverMotion);
 // Every pause path stops the automatic walk-through and settles a pending
 // reply at once, so no timer survives outside the visible, active document.
 const pause=useCallback(()=>{dispatch({type:'auto',value:false});dispatch({type:'reply'});},[]);
 useEffect(()=>{
  const observer=new IntersectionObserver(entries=>{const current=entries[0].isIntersecting&&entries[0].intersectionRatio>=.3;visible.current=current;setInView(current);if(!current)pause();else if(!started.current){started.current=true;if(!document.hidden&&!motionSnapshot())dispatch({type:'auto',value:true});}},{threshold:[0,.3]});
  observer.observe(root.current);
  const visibility=()=>{if(document.hidden)pause();};
  const preference=window.matchMedia('(prefers-reduced-motion: reduce)'),motionChange=()=>{if(preference.matches)pause();};
  if(preference.matches)motionChange();
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pause);preference.addEventListener('change',motionChange);
  return()=>{visible.current=false;observer.disconnect();document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pause);preference.removeEventListener('change',motionChange);};
 },[pause]);
 useEffect(()=>{
  if(!state.typing)return;
  const timer=setTimeout(function advanceLandingScene(){dispatch({type:'reply'});},900);
  return()=>clearTimeout(timer);
 },[state.typing,state.seq]);
 const nextPending=state.pending[0]?.kind;
 useEffect(()=>{
  if(!state.auto||!inView||reduced||state.typing)return;
  const timer=setTimeout(function advanceLandingScene(){
   if(document.hidden||!visible.current)return;
   const move=SCRIPT[state.step%SCRIPT.length];
   if(move==='reset')dispatch({type:'reset'});
   else if(move==='approve')dispatch({type:'approve',kind:nextPending});
   else dispatch({type:'send',kind:move});
  },2400);
  return()=>clearTimeout(timer);
 },[state.auto,state.typing,state.step,state.seq,nextPending,inView,reduced]);
 function tilt(event){
  if(reduced||!phone.current||!window.matchMedia('(hover: hover) and (min-width: 901px)').matches)return;
  const box=event.currentTarget.getBoundingClientRect(),x=(event.clientX-box.left)/box.width-.5,y=(event.clientY-box.top)/box.height-.5;
  phone.current.style.transform='perspective(1400px) rotateY('+(x*9).toFixed(2)+'deg) rotateX('+(-y*6).toFixed(2)+'deg)';
 }
 function level(){if(phone.current)phone.current.style.transform='';}
 const running=state.auto&&inView&&!reduced,suggested=running?null:ORDER.find(kind=>!state.done[kind]);
 return <section ref={root} className={styles.scene} aria-label="Ejemplo de WhatsApp en obra" data-landing-example="phone" data-phone-scene="journey" data-phone-auto={running?'true':'false'} data-phone-in-view={inView?'true':'false'} data-phone-count={state.msgs.length} data-phone-typing={state.typing?'true':'false'} data-phone-last={state.last}>
  <div className={styles.topline}><span>Ejemplo ilustrativo</span><span>Tocá los botones del teléfono</span></div>
  <div className={styles.stage} onPointerMove={tilt} onPointerLeave={level}>
   <div className={styles.column}>
    <p className={styles.label}><b>1</b> El equipo, por WhatsApp</p>
    <div ref={phone} className={styles.phone}>
     <div className={styles.chatHeader}><span className={styles.avatar} aria-hidden="true">O</span><div><strong>ObraSaaS</strong><span>Torre Palermo Soho · ejemplo</span></div></div>
     <div className={styles.chat} role="log" aria-label="Conversación de ejemplo" aria-live={running?'off':'polite'}>
      <span className={styles.day}>CONVERSACIÓN DE EJEMPLO</span>
      {state.msgs.map(message=><div key={message.id} className={message.me?styles.sent:styles.received}>
       {message.photo&&<figure className={styles.photo}><Image src="/media/launch/obra-registro-evidencia.webp" width={941} height={1672} sizes="240px" loading="lazy" unoptimized alt="Foto ilustrativa de un operario registrando un muro"/><figcaption>Paño terminado · Sector A</figcaption></figure>}
       {message.audio&&<Wave/>}
       <p>{message.text}</p>
      </div>)}
      {state.typing&&<div className={styles.typing} aria-hidden="true"><i/><i/><i/></div>}
     </div>
     <div className={styles.actions}>
      <p>Elegí qué registrar</p>
      <div>{ORDER.map(kind=><button type="button" key={kind} data-suggested={kind===suggested?'true':'false'} onClick={()=>dispatch({type:'send',kind,user:true,instant:reduced})}>{FLOWS[kind].label}</button>)}</div>
     </div>
    </div>
   </div>
   <div className={styles.column}>
    <p className={styles.label}><b>2</b> La oficina, en la web</p>
    <aside className={styles.office} aria-label="Ejemplo del panel de la oficina">
     <div className={styles.officeTop}><strong>Torre Palermo Soho</strong><span><i aria-hidden="true"/>en vivo</span></div>
     <div className={styles.progress}><div><span>Mampostería · Sector A</span><strong data-office-progress>{state.avance} %</strong></div><div className={styles.track} aria-hidden="true"><i style={{width:state.avance+'%'}}/></div></div>
     <div className={styles.tiles}><div><span>Cemento en stock</span><strong><b data-office-stock>{state.stock}</b> bolsas</strong></div><div><span>Jornada</span><strong className={styles.shift}>{state.jornada}</strong></div></div>
     <div className={styles.review}>
      <span>Para revisar</span>
      {state.pending.length===0&&<p>Nada pendiente. Los avances y consumos que informa el equipo aparecen acá para aprobar.</p>}
      {state.pending.map(item=><div key={item.kind} className={styles.pending} data-office-pending={item.kind}><p><strong>{item.title}</strong>{item.detail}</p><button type="button" onClick={()=>dispatch({type:'approve',kind:item.kind,user:true})}>Aprobar</button></div>)}
     </div>
    </aside>
   </div>
  </div>
  <div className={styles.narration}><span>Qué está pasando</span><p aria-live={running?'off':'polite'}>{NARRATION[state.last]}</p>{!running&&<button type="button" disabled={reduced} onClick={()=>dispatch({type:'reset',auto:true})}>{reduced?'Movimiento reducido':'Ver la demo automática'}</button>}</div>
  <details className={styles.transcript}><summary>Leer el ejemplo completo</summary><ol>{ORDER.map(kind=><li key={kind}><strong>{FLOWS[kind].label}.</strong> {FLOWS[kind].user.text} {FLOWS[kind].bot}</li>)}</ol><p>Vista ilustrativa de una jornada, con horarios y referencia ficticios. No envía mensajes, no reproduce audio ni solicita tu ubicación. Los avances y consumos requieren la aprobación de un responsable.</p></details>
 </section>;
}
