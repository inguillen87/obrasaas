'use client';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {LazyMotion,domAnimation,m,useAnimationControls,useInView} from 'framer-motion';
import styles from './page.module.css';

const subscribeMotion=notify=>{const query=window.matchMedia('(prefers-reduced-motion: reduce)');query.addEventListener('change',notify);return()=>query.removeEventListener('change',notify);};
const motionSnapshot=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const serverMotion=()=>null;

export function LandingMenu(){
 const menu=useRef(null);
 function close(){if(menu.current)menu.current.open=false;}
 function keyboard(event){if(event.key==='Escape'&&menu.current?.open){event.preventDefault();close();menu.current.querySelector('summary')?.focus();}}
 return <details ref={menu} className={styles.mobileMenu} onKeyDown={keyboard}><summary aria-label="Menú de navegación"><span>Menú</span><svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M3 13h14" stroke="currentColor" strokeWidth="1.5"/></svg></summary><nav aria-label="Navegación móvil"><a href="#plataforma" onClick={close}>La plataforma</a><a href="#whatsapp" onClick={close}>WhatsApp en obra</a><Link href="/manual" onClick={close}>Cómo empezar</Link><Link href="/demo" onClick={close}>Demo con ejemplos</Link><Link href="/sign-up" onClick={close}>Crear mi cuenta</Link></nav></details>;
}

export function LandingMotion({children,className,kind='settle'}){
 const reduced=useSyncExternalStore(subscribeMotion,motionSnapshot,serverMotion),controls=useAnimationControls(),element=useRef(null),started=useRef(false),[finished,setFinished]=useState(false);
 const seen=useInView(element,{once:true,amount:.55}),trigger=kind==='receipt'?seen:true;
 useEffect(()=>{
  if(reduced===true){controls.stop();controls.set({opacity:1,x:0,y:0});return;}
  if(reduced!==false||!trigger||started.current)return;
  started.current=true;
  if(kind==='receipt'||kind==='brand'){
   controls.set({opacity:.9,x:18});
   void controls.start({opacity:1,x:0,transition:{duration:.42,ease:[.22,1,.36,1]}});
  }else void controls.start({opacity:[1,.96,1],y:[0,6,0],transition:{duration:.65,ease:[.22,1,.36,1]}});
 },[reduced,controls,trigger,kind]);
 useEffect(()=>()=>controls.stop(),[controls]);
 return <LazyMotion features={domAnimation} strict><m.div ref={element} className={className} initial={false} animate={controls} onAnimationComplete={()=>setFinished(true)} data-landing-motion="assisted" data-landing-transition={kind} data-landing-transition-state={finished?'finished':'idle'}>{children}</m.div></LazyMotion>;
}

const showcaseImages=[
 {src:'/media/launch/obra-vista-amplia.webp',title:'Tu equipo, en obra',alt:'Imagen ilustrativa de una obra en construcción'},
 {src:'/media/launch/obra-registro-evidencia.webp',title:'Cada parte, con evidencia',alt:'Imagen ilustrativa de registro y seguimiento en una obra'},
 {src:'/media/launch/obra-entrega-materiales.webp',title:'Materiales y seguimiento',alt:'Imagen ilustrativa de materiales para la obra'},
];
export function LandingShowcase(){
 const [selected,setSelected]=useState(0),reduced=useSyncExternalStore(subscribeMotion,motionSnapshot,serverMotion),current=showcaseImages[selected];
 return <div className={styles.showcase} data-landing-example="worksite"><div className={styles.showcaseTop}><span>REGISTROS DE CADA OBRA</span><span className={styles.exampleLabel}>Ejemplo ilustrativo</span></div><LazyMotion features={domAnimation} strict><m.figure key={current.src} initial={false} animate={reduced===false?{opacity:[.84,1]}:{opacity:1}} transition={{duration:reduced===false?0.28:0}} className={styles.showcaseImage}><Image src={current.src} alt={current.alt} width={941} height={1672} unoptimized loading={selected===0?'eager':'lazy'} sizes="(max-width: 620px) 100vw, 48vw"/><figcaption><span>OBRASAAS</span><strong>{current.title}</strong></figcaption></m.figure></LazyMotion><div className={styles.showcaseControls} aria-label="Imágenes de presentación">{showcaseImages.map((item,index)=><button key={item.src} type="button" aria-pressed={selected===index} aria-label={item.title} onClick={()=>setSelected(index)}><span aria-hidden="true">0{index+1}</span><span>{item.title}</span></button>)}</div><LandingMotion kind="receipt"><Link href="/demo" className={styles.showcaseLink}><span>Explorá <strong>Torre Palermo Soho</strong><small>Empresa y obra de ejemplo</small></span><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M6 18 18 6M6 6h12v12" stroke="currentColor" strokeWidth="1.5"/></svg></Link></LandingMotion></div>;
}
const tourChapters=[
 {id:'fichaje',label:'Fichaje',photo:0,title:'Llega a la obra y ficha desde el teléfono.',text:'Entrada y salida con hora y ubicación dentro de la obra.',facts:[['Entrada','07:58 · dentro de la obra'],['Salida','17:04 · 9 h 06 min'],['Presentes hoy','12 personas']]},
 {id:'evidencia',label:'Evidencia',photo:1,title:'Foto y audio quedan como evidencia.',text:'Cada parte se une a la obra, a la tarea y a quien lo envió.',facts:[['Foto','Losa del 2.º piso · 10:42'],['Audio transcripto','«Terminamos el encofrado»'],['Queda en','Estructura · Losa 2']]},
 {id:'avance',label:'Avance',photo:0,title:'El equipo propone. El responsable aprueba.',text:'El avance de la obra solo cambia después de una revisión.',facts:[['Propone','Capataz · 65 %'],['Revisa','Dirección de obra'],['Resultado','Avance aprobado, con recibo']]},
 {id:'materiales',label:'Materiales',photo:2,title:'Materiales, del pedido a la recepción.',text:'Pedidos, compras y entregas parciales o completas, con su saldo.',facts:[['Pedido','20 bolsas de cemento'],['Entrega parcial','12 recibidas'],['Saldo','8 pendientes']]},
 {id:'plan',label:'Plan de obra',photo:1,title:'Plan de obra y curva de avance.',text:'Lo previsto contra lo aprobado, tarea por tarea.',facts:[['Estructura','100 % aprobado'],['Mampostería','65 % aprobado'],['Instalaciones','Inicia en 2 semanas']]},
 {id:'oficina',label:'Oficina',photo:2,title:'La oficina ve cada obra, al día.',text:'Presentes, avance, pendientes y entregas en una sola vista.',facts:[['Para revisar','3 propuestas con evidencia'],['Compras','4 entregas esta semana'],['Registro','Un recibo por cada decisión']]},
];
const tourPhotos=[0,1,2];
function TourVisual({id}){
 if(id==='fichaje')return <div className={styles.tourVisual}><svg className={styles.tourMap} viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="320" height="200" fill="#12303f"/><path d="M0 52h320M0 152h320M62 0v200M258 0v200" stroke="#ffffff12" strokeWidth="12"/><path d="M0 52h320M0 152h320M62 0v200M258 0v200" stroke="#ffffff2b" strokeWidth="1" strokeDasharray="6 8"/><rect x="106" y="74" width="108" height="58" rx="4" fill="#f3b44e24" stroke="#f3b44e" strokeWidth="1.5" strokeDasharray="5 4"/><circle className={styles.tourFence} cx="160" cy="103" r="62" fill="#f3b44e17" stroke="#f3b44e" strokeWidth="1.5"/><g className={styles.tourPin}><path d="M160 74c-9 0-16 7-16 16 0 12 16 27 16 27s16-15 16-27c0-9-7-16-16-16Z" fill="#f3b44e"/><circle cx="160" cy="90" r="6" fill="#0c2030"/></g></svg><span className={styles.tourBadge}>Zona de obra</span></div>;
 if(id==='evidencia')return <div className={styles.tourVisual}><div className={styles.tourShot}/><span className={styles.tourBadge}>Foto · 10:42</span><div className={styles.tourAudio}><span className={styles.tourPlayDot} aria-hidden="true"/><div className={styles.tourWave} aria-hidden="true">{Array.from({length:18},(_,bar)=><i key={bar} style={{'--tour-bar':bar}}/>)}</div><small>0:18</small></div></div>;
 if(id==='avance')return <div className={`${styles.tourVisual} ${styles.tourPanel}`}><small>Tarea · Mampostería 2.º piso</small><div className={styles.tourPercent}><strong className={styles.tourBefore} aria-hidden="true">40 %</strong><strong className={styles.tourAfter}>65 %</strong></div><div className={styles.tourBar}><i className={styles.tourBarBase}/><i className={styles.tourBarProposal}/></div><div className={styles.tourBarLegend}><span>Aprobado antes: 40 %</span><span>Propuesto: 65 %</span></div><span className={styles.tourStamp}>Aprobado por la dirección de obra</span></div>;
 if(id==='materiales')return <div className={`${styles.tourVisual} ${styles.tourPanel}`}><small>Pedido · Cemento, 20 bolsas</small><ol className={styles.tourSteps}>{['Pedido','Revisión','Compra','Recepción'].map((step,index)=><li key={step} style={{'--tour-step':index}}><i/>{step}</li>)}</ol><div className={styles.tourBar}><i className={styles.tourBarStock}/></div><div className={styles.tourBarLegend}><span>Recibidas: 12 de 20</span><span>Saldo: 8</span></div></div>;
 if(id==='plan')return <div className={`${styles.tourVisual} ${styles.tourPanel}`}><small>Plan de obra · semanas 1 a 12</small><svg className={styles.tourPlan} viewBox="0 0 320 136" aria-hidden="true"><path d="M0 28h320M0 60h320M0 92h320M0 124h320" stroke="#ffffff17"/><rect className={styles.tourGantt} style={{'--tour-step':0}} x="6" y="8" width="150" height="16" rx="4" fill="#f4f2eb"/><rect className={styles.tourGantt} style={{'--tour-step':1}} x="96" y="40" width="128" height="16" rx="4" fill="#f3b44e"/><rect className={styles.tourGantt} style={{'--tour-step':2}} x="172" y="72" width="104" height="16" rx="4" fill="#7fb4c4"/><rect className={styles.tourGantt} style={{'--tour-step':3}} x="238" y="104" width="76" height="16" rx="4" fill="#ffffff52"/><path d="M190 0v136" stroke="#f28a42" strokeWidth="1.5" strokeDasharray="4 4"/><path className={styles.tourCurve} pathLength="1" d="M6 130C80 128 112 100 160 76S262 26 314 10" fill="none" stroke="#fffdf6" strokeWidth="2" strokeLinecap="round" opacity=".85"/></svg><div className={styles.tourBarLegend}><span>Hoy: semana 7</span><span>Línea: avance aprobado</span></div></div>;
 return <div className={styles.tourTiles}>{[['12','Presentes hoy'],['62 %','Avance aprobado'],['3','Para revisar'],['4','Entregas de la semana']].map(([value,label],index)=><div key={label} style={{'--tour-step':index}}><strong>{value}</strong><span>{label}</span></div>)}</div>;
}
export function LandingTour(){
 const reduced=useSyncExternalStore(subscribeMotion,motionSnapshot,serverMotion),root=useRef(null);
 const [index,setIndex]=useState(0),[playing,setPlaying]=useState(true),[still,setStill]=useState(false),[inView,setInView]=useState(true),[hidden,setHidden]=useState(false);
 useEffect(()=>{
  const node=root.current,visibility=()=>setHidden(document.hidden),observer=new IntersectionObserver(([entry])=>setInView(entry.isIntersecting),{threshold:.25});
  if(node)observer.observe(node);document.addEventListener('visibilitychange',visibility);
  return()=>{observer.disconnect();document.removeEventListener('visibilitychange',visibility);};
 },[]);
 const total=tourChapters.length,chapter=tourChapters[index],running=playing&&inView&&!hidden&&reduced!==true;
 function go(next){setIndex((next+total)%total);setStill(!playing||reduced===true);}
 function advance(event){if(event.target===event.currentTarget&&running)setIndex(current=>(current+1)%total);}
 function toggle(){setPlaying(value=>!value);setStill(false);}
 return <div ref={root} className={styles.tour} data-landing-tour data-tour-chapter={chapter.id} data-tour-running={running?'true':'false'} data-tour-still={still?'true':'false'}>
  <div className={styles.tourStage}>
   {tourPhotos.map(photo=><div key={photo} className={styles.tourPhoto} data-photo={photo} data-active={chapter.photo===photo?'true':'false'} aria-hidden="true"/>)}
   <div className={styles.tourShade} aria-hidden="true"/>
   <div className={styles.tourSegments} aria-hidden="true">{tourChapters.map((item,position)=><span key={item.id} data-state={position<index?'done':position===index?'active':'next'}>{position===index&&<i onAnimationEnd={advance}/>}</span>)}</div>
   <div className={styles.tourTop}><span>{'0'+(index+1)} / 0{total} · {chapter.label}</span><span className={styles.exampleLabel}>Ejemplo ilustrativo</span></div>
   <div className={styles.tourScene} key={chapter.id}><TourVisual id={chapter.id}/><ul className={styles.tourFacts}>{chapter.facts.map(([label,value],step)=><li key={label} style={{'--tour-step':step}}><span>{label}</span><strong>{value}</strong></li>)}</ul></div>
   <div className={styles.tourCaption}><h3 key={chapter.id}>{chapter.title}</h3><div className={styles.tourControls}><button type="button" aria-label="Capítulo anterior" onClick={()=>go(index-1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="m14 6-6 6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button>{reduced!==true&&<button type="button" data-main aria-label={playing?'Pausar recorrido':'Reproducir recorrido'} aria-pressed={!playing} onClick={toggle}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">{playing?<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>:<path d="m8 5 11 7-11 7V5Z"/>}</svg></button>}<button type="button" aria-label="Capítulo siguiente" onClick={()=>go(index+1)}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="m10 6 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button></div></div>
  </div>
  <div className={styles.tourChapters} role="group" aria-label="Capítulos del recorrido">{tourChapters.map((item,position)=><button key={item.id} type="button" aria-pressed={position===index} onClick={()=>go(position)}><span aria-hidden="true">{'0'+(position+1)}</span><span><strong>{item.label}</strong><small>{item.text}</small></span></button>)}</div>
 </div>;
}
