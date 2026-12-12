'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {preparePhoto,verifyPhoto} from './field-media-preparation.mjs';
import {createKycCameraSession} from './kyc-camera-session.mjs';
import {createKycQualityMonitor,inspectKycPhotoQuality} from './kyc-image-quality.mjs';
import styles from './participant-panel.module.css';

export const KYC_PHOTO_LIMIT=1024*1024;
export const KYC_ORIGINAL_LIMITS={maxOriginalBytes:20*1024*1024,maxPixels:24_000_000,maxDimension:12000};
const size=bytes=>bytes>=1024*1024?(bytes/1024/1024).toFixed(2)+' MiB':Math.ceil(bytes/1024)+' KiB';

const cameraMessages={
 PERMISSION_DENIED:'No se habilitó la cámara. Abrí los permisos del sitio junto a la dirección, permití el uso de la cámara y volvé a intentar. Si ya está permitida, revisá el permiso de cámara del sistema para este navegador.',
 NO_DEVICE:'No encontramos una cámara disponible. Conectá una webcam y volvé a intentar.',
 DEVICE_BUSY:'No pudimos iniciar la cámara. Si otra aplicación la está usando, cerrala y volvé a intentar.',
 UNAVAILABLE:'Este navegador no pudo abrir la cámara. Comprobá que la cámara esté conectada y abrí esta página directamente en tu navegador.',
 PLAYBACK_FAILED:'No pudimos mostrar la vista previa. Volvé a abrir la cámara.',
 HIDDEN:'La vista previa se cerró al salir de esta pantalla. Podés abrirla de nuevo.',
 ENDED:'La cámara se desconectó. Volvé a conectarla y abrila de nuevo.',
 FRAME_UNAVAILABLE:'Esperá a que se vea la imagen y volvé a tomar la fotografía.',
 CAPTURE_FAILED:'No se pudo tomar la fotografía. La cámara sigue abierta para volver a intentar.',
};
export function KycPhotoPreparation(props){return <KycPhotoPreparationInner key={props.kind} {...props}/>;}
function LinkedCameraPicker({disabled,onOpen}){
 const [devices,setDevices]=useState([]),[selected,setSelected]=useState(''),[message,setMessage]=useState('');
 const request=useRef(0);
 useEffect(()=>()=>{request.current++;},[]);
 async function refresh(){
  const ticket=++request.current;
  setMessage('Buscando cámaras…');
  try{
   const all=await navigator.mediaDevices.enumerateDevices();
   if(ticket!==request.current)return;
   const cameras=all.filter(device=>device.kind==='videoinput'&&device.deviceId);
   setDevices(cameras);setSelected(value=>cameras.some(device=>device.deviceId===value)?value:'');
   setMessage(cameras.length?'':'Todavía no aparecen cámaras. Permití el acceso con «Usar cámara», verificá la conexión del celular y volvé a buscar.');
  }catch{
   if(ticket!==request.current)return;
   setDevices([]);setSelected('');setMessage('El navegador no pudo listar tus cámaras. Revisá el permiso de cámara y volvé a buscar.');
  }
 }
 return <details className={styles.photoDetails} data-linked-camera>
  <summary>Usar el celular como cámara</summary>
  <p>Dejá esta presentación abierta en la computadora. Si tu celular está vinculado como cámara, podés tomar la selfie con él y conservar las fotos del DNI en esta pestaña.</p>
  <p className={styles.photoHint}>En Windows 11, activá «Usar como cámara conectada» para tu Android en Bluetooth y dispositivos → Dispositivos móviles. En Mac, usá un iPhone compatible con Cámara de Continuidad.</p>
  <button type="button" disabled={disabled} onClick={refresh}>Buscar cámaras</button>
  {devices.length>0&&<><label>Cámara para la selfie<select value={selected} disabled={disabled} onChange={event=>setSelected(event.target.value)}>
   <option value="">Elegí una cámara</option>
   {devices.map((device,index)=><option key={device.deviceId} value={device.deviceId}>{device.label||'Cámara '+(index+1)}</option>)}
  </select></label><button type="button" disabled={!selected||disabled} onClick={()=>onOpen(selected)}>Abrir cámara elegida</button></>}
  {message&&<p role="status" className={styles.photoHint}>{message}</p>}
 </details>;
}
function KycPhotoPreparationInner({kind,disabled,active=true,onChange}){
 const documentPhoto=kind==='front'||kind==='back',title=kind==='back'?'Dorso del documento':kind==='front'?'Frente del documento':'Fotografía del rostro';
 const [photo,setPhoto]=useState(null),[phase,setPhase]=useState('EMPTY'),[reviewed,setReviewed]=useState(false),[notice,setNotice]=useState('');
 const [cameraState,setCameraState]=useState({phase:'CLOSED',error:null});
 const [liveQuality,setLiveQuality]=useState(null);
 const [automatic,setAutomatic]=useState(false);
 const liveMonitor=useRef(null),takePhoto=useRef(null);
 const original=useRef(null),generation=useRef(0),controller=useRef(null),acceptance=useRef(null),useButton=useRef(null),urls=useRef(new Set()),alive=useRef(true);
 const video=useRef(null),camera=useRef(null),cameraContext=useRef({disabled,active}),cameraButton=useRef(null),reviewChoice=useRef(null),cameraFocus=useRef(0),pendingCameraFocus=useRef(null);
 useLayoutEffect(()=>{
  // Each effect lifetime owns its session, including React's setup/cleanup replay.
  const focusGeneration=cameraFocus;
  const session=createKycCameraSession({getVideo:()=>video.current,isAllowed:()=>alive.current&&!cameraContext.current.disabled&&cameraContext.current.active,onState:value=>setCameraState(prior=>prior.phase===value.phase&&prior.error===value.error?prior:value)});
  camera.current=session;return()=>{focusGeneration.current++;pendingCameraFocus.current=null;session.dispose();if(camera.current===session)camera.current=null;};
 },[]);
 useLayoutEffect(()=>{cameraContext.current={disabled,active};if(disabled||!active){cameraFocus.current++;pendingCameraFocus.current=null;camera.current?.close();}},[disabled,active]);
 useLayoutEffect(()=>{
  const target=pendingCameraFocus.current;if(!target)return;
  if(!alive.current||!active||disabled||target.ticket!==cameraFocus.current||target.generation!==generation.current){pendingCameraFocus.current=null;return;}
  const element=target.review?(phase==='READY'?reviewChoice.current:null):(cameraState.phase==='CLOSED'?cameraButton.current:null);
  if(element?.getClientRects().length){pendingCameraFocus.current=null;element.focus();}
 });
 const revoke=()=>{urls.current.forEach(url=>URL.revokeObjectURL(url));urls.current.clear();};
 useEffect(()=>{alive.current=true;const allocated=urls.current,localGeneration=generation;return()=>{alive.current=false;localGeneration.current++;acceptance.current?.abort();acceptance.current=null;controller.current?.abort();allocated.forEach(url=>URL.revokeObjectURL(url));allocated.clear();};},[]);
 useLayoutEffect(()=>{takePhoto.current=captureCamera;});
 useEffect(()=>{
  if(cameraState.phase!=='LIVE'||disabled||!active)return;
  const monitor=createKycQualityMonitor({kind,getVideo:()=>video.current,isAllowed:()=>alive.current&&cameraContext.current.active&&!cameraContext.current.disabled&&Boolean(video.current?.srcObject),onResult:value=>setLiveQuality(prior=>prior?.code===value.code?prior:{ok:value.ok,code:value.code,message:value.message}),onStable:()=>void takePhoto.current?.()});
  liveMonitor.current=monitor;
  monitor.start();return()=>{monitor.dispose();liveMonitor.current=null;};
 },[cameraState.phase,disabled,active,kind]);
 useEffect(()=>{const stop=()=>{cameraFocus.current++;pendingCameraFocus.current=null;camera.current?.close();},visibility=()=>{if(document.hidden)camera.current?.onHidden();};window.addEventListener('pagehide',stop);document.addEventListener('visibilitychange',visibility);return()=>{window.removeEventListener('pagehide',stop);document.removeEventListener('visibilitychange',visibility);};},[]);
 function reset(){cameraFocus.current++;pendingCameraFocus.current=null;camera.current?.close();generation.current++;acceptance.current?.abort();acceptance.current=null;controller.current?.abort();revoke();original.current=null;setPhoto(null);setReviewed(false);setPhase('EMPTY');setNotice('');onChange(null);}
 function openCamera(deviceId){if(disabled||!active||phase==='USING'||phase==='PREPARING')return;cameraFocus.current++;pendingCameraFocus.current=null;setAutomatic(false);setLiveQuality(null);setNotice('');if(deviceId)camera.current?.close();void camera.current?.open(kind,deviceId);}
 function closeCamera(){pendingCameraFocus.current={ticket:++cameraFocus.current,generation:generation.current,review:false};camera.current?.close();}
 async function captureCamera(){
  liveMonitor.current?.setAutomatic(false);setAutomatic(false);
  const ticket=++cameraFocus.current;pendingCameraFocus.current=null;
  const file=await camera.current?.capture();
  if(file&&alive.current&&cameraContext.current.active&&!cameraContext.current.disabled)void prepare(file,0,ticket);
 }
 async function prepare(file,rotation=0,focusTicket=null){
  if(disabled||!active||!file)return;camera.current?.close();
  if(focusTicket===null){cameraFocus.current++;pendingCameraFocus.current=null;}
  const current=++generation.current;acceptance.current?.abort();acceptance.current=null;controller.current?.abort();controller.current=new AbortController();const signal=controller.current.signal;
  revoke();setPhoto(null);setReviewed(false);setPhase('PREPARING');setNotice('');onChange(null);
  try{
   const copy=file.size>KYC_PHOTO_LIMIT||rotation!==0?await preparePhoto(file,{maxBytes:KYC_PHOTO_LIMIT,originalLimits:KYC_ORIGINAL_LIMITS,rotation,signal}):{file,...await verifyPhoto(file,{originalLimits:KYC_ORIGINAL_LIMITS,signal}),rotation:0};
   if(!alive.current||current!==generation.current||signal.aborted)return;
   const quality=await inspectKycPhotoQuality(copy.file,{kind,signal});
   if(!alive.current||current!==generation.current||signal.aborted)return;
   if(!quality.ok)throw new Error(quality.message);
   const preview=URL.createObjectURL(copy.file),originalUrl=copy.file===file?preview:URL.createObjectURL(file);urls.current.add(preview);urls.current.add(originalUrl);
   original.current=file;if(focusTicket!==null)pendingCameraFocus.current={ticket:focusTicket,generation:current,review:true};setPhoto({...copy,preview,originalUrl,originalBytes:file.size,originalName:file.name,reduced:copy.file!==file});setPhase('READY');
  }catch(error){if(alive.current&&current===generation.current&&!signal.aborted){original.current=null;setPhase('EMPTY');setNotice(error.message);}}
 }
 async function accept(){
  if(!photo||!reviewed||disabled||phase!=='READY')return;
  cameraFocus.current++;pendingCameraFocus.current=null;camera.current?.close();
  const current=++generation.current,attempt=new AbortController();acceptance.current=attempt;setPhase('USING');setNotice('');
  try{const accepted=await onChange(photo.file,{signal:attempt.signal});if(alive.current&&current===generation.current&&!attempt.signal.aborted){setPhase(accepted?'ACCEPTED':'READY');if(!accepted)setNotice('No se completó la lectura. Conservamos esta copia y tu revisión. Volvé a usarla o descartá la fotografía.');}}
  catch{if(alive.current&&current===generation.current&&!attempt.signal.aborted){setPhase('READY');setNotice('No se completó la lectura. Conservamos esta copia y tu revisión. Volvé a usarla o descartá la fotografía.');}}
  finally{if(acceptance.current===attempt)acceptance.current=null;}
 }
 function cancelAcceptance(){
  const attempt=acceptance.current;if(phase!=='USING'||!attempt)return;
  const current=++generation.current;acceptance.current=null;attempt.abort();setPhase('READY');setNotice('Lectura detenida. Conservamos esta copia y tu revisión. Podés volver a usarla.');
  requestAnimationFrame(()=>{if(alive.current&&current===generation.current)useButton.current?.focus();});
 }
 const cameraOpen=cameraState.phase!=='CLOSED';
 const qualityTone=cameraState.phase!=='LIVE'?'neutral':liveQuality?.ok?'ready':!liveQuality||liveQuality.code==='FACE_LOADING'||liveQuality.code==='FACE_UNAVAILABLE'?'neutral':'warn';
 const picker=<>
  <div className={styles.cameraChoices}>
   <button ref={cameraButton} type="button" disabled={disabled||!active||phase==='USING'||phase==='PREPARING'||cameraOpen} onClick={()=>openCamera()}>{photo?'Repetir con cámara':'Usar cámara'}</button>
   {documentPhoto&&<span>o elegí una imagen de tu dispositivo</span>}
  </div>
  {!documentPhoto&&active&&<LinkedCameraPicker disabled={disabled||phase==='USING'||phase==='PREPARING'||cameraState.phase==='CAPTURING'} onOpen={openCamera}/>}
  {documentPhoto&&<>
   <label>Elegir archivo<input disabled={disabled||!active||phase==='USING'||cameraState.phase==='CAPTURING'} type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)prepare(file);}}/></label>
   <details className={styles.photoDetails}><summary>Formatos y tamaño admitidos</summary><p className={styles.photoHint}>JPEG, PNG o WebP. Original hasta 20 MiB y 24 megapíxeles. La imagen a enviar será de hasta 1 MiB.</p></details>
  </>}
 </>;
 const editing=<><button type="button" disabled={disabled||phase==='USING'} onClick={()=>prepare(original.current,(photo.rotation+90)%360)}>Girar 90°</button><button type="button" disabled={disabled||phase==='USING'} onClick={reset}>Descartar fotografía</button></>;
 return <fieldset className={styles.photo} aria-label={title}>
  <legend>{title}</legend>
  <p>{documentPhoto?'Mostrá el '+(kind==='back'?'dorso completo':'frente donde aparece tu foto')+'. Apoyá el documento sobre un fondo que contraste y dejá espacio alrededor de sus cuatro bordes. Evitá reflejos.':'Centrá tu rostro completo y mirá a la cámara, con luz de frente. No incluyas el documento ni a otra persona.'}</p>
  {phase!=='ACCEPTED'&&picker}
  <div className={styles.cameraBox} hidden={!cameraOpen} aria-label={'Cámara: '+title.toLowerCase()}>
   <div className={styles.cameraViewport} data-quality-state={qualityTone}><video ref={video} autoPlay playsInline muted className={styles.cameraVideo} data-mirrored={!documentPhoto} aria-label={'Vista previa de cámara: '+title.toLowerCase()}/><span className={documentPhoto?styles.cameraDocumentFrame:styles.cameraFaceFrame} aria-hidden="true"/></div>
   <p className={styles.cameraHint}>{cameraState.phase==='PERMISSION'?'Esperando tu permiso de cámara…':cameraState.phase==='CAPTURING'?'Tomando la fotografía…':cameraState.phase==='WAITING_PLAY'?'La cámara está conectada. Iniciá la vista previa para verte.':documentPhoto?'Mostrá los cuatro bordes dentro de la guía, con espacio alrededor.':'Centrá tu rostro completo dentro de la guía y mirá a la cámara.'}</p>
   {cameraState.phase==='LIVE'&&<p className={styles.cameraLivePill} data-quality-state={qualityTone} role="status" aria-live="polite">{liveQuality?.message||'Comprobando luz y nitidez en este dispositivo…'}</p>}
   {cameraState.phase==='LIVE'&&<label className={styles.consent}><input type="checkbox" checked={automatic} onChange={event=>{const enabled=event.target.checked;liveMonitor.current?.setAutomatic(enabled);setAutomatic(enabled);}}/>{documentPhoto?'Tomar la foto automáticamente cuando los cuatro bordes estén quietos':'Tomar la selfie automáticamente cuando mi rostro esté centrado y quieto'}</label>}
   <p className={styles.photoHint}>La vista previa queda en este dispositivo. Después vas a revisar la fotografía antes de usarla.</p>
   <div className={styles.actions}>{cameraState.phase==='WAITING_PLAY'&&<button type="button" onClick={()=>camera.current?.resume()}>Iniciar vista previa</button>}<button type="button" disabled={disabled||!active||cameraState.phase!=='LIVE'} onClick={captureCamera}>Tomar fotografía</button><button type="button" onClick={closeCamera}>Cerrar cámara</button></div>
  </div>
  <p role="status" aria-live="polite">{cameraState.error?cameraMessages[cameraState.error]:notice|| (phase==='PREPARING'?'Preparando una copia en este dispositivo…':phase==='USING'?'Leyendo la copia revisada… Todavía no se presentó.':phase==='ACCEPTED'?'Foto preparada. El encuadre y la calidad se comprobarán al enviar.':'')}</p>
  {phase==='PREPARING'&&<button type="button" disabled={disabled} onClick={reset}>Cancelar preparación</button>}
  {photo&&<div className={styles.review} data-photo-review={phase}>
   {/* Only browser-local object URLs are shown; these images are not uploaded here. */}
   {/* eslint-disable-next-line @next/next/no-img-element */}
   <img className={styles.photoPreview} src={photo.preview} alt={'Vista previa privada: '+title.toLowerCase()}/>
   <details className={styles.photoDetails}><summary>Detalles de la imagen</summary><p className={styles.photoHint}>{photo.reduced?'Copia JPEG: '+size(photo.file.size)+' · '+photo.width+' × '+photo.height+' px. Original: '+size(photo.originalBytes)+'. '+(photo.file.size<photo.originalBytes?'Reducción de '+Math.round(100*(1-photo.file.size/photo.originalBytes))+'%.':'Se cambió la orientación; no se redujo el tamaño.'):'Se usará la imagen original: '+size(photo.file.size)+'. No fue reducida.'}</p><a className={styles.photoLink} href={photo.originalUrl} download={photo.originalName}>Conservar original</a></details>
   {phase!=='ACCEPTED'&&<label className={styles.consent}><input ref={reviewChoice} disabled={disabled||phase==='USING'} type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>{documentPhoto?'Revisé la orientación y los cuatro bordes. Los datos se leen con claridad.':'Revisé la orientación y que mi rostro se vea completo y con claridad.'}</label>}
   {phase==='ACCEPTED'?<details className={styles.photoDetails}><summary>Cambiar fotografía</summary>{picker}<div className={styles.actions}>{editing}</div></details>:<div className={styles.actions}>
    {phase==='USING'&&<button type="button" onClick={cancelAcceptance}>Cancelar lectura local</button>}
    {phase!=='ACCEPTED'&&<button ref={useButton} type="button" className={styles.usePhoto} disabled={disabled||phase==='USING'||!reviewed} onClick={accept}>{documentPhoto?'Usar documento revisado':'Usar fotografía revisada'}</button>}
    {phase==='READY'&&<button type="button" className={styles.retake} disabled={disabled||!active} onClick={()=>openCamera()}>Repetir foto</button>}
    {editing}
   </div>}
  </div>}
 </fieldset>;
}
