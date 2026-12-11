// Device-local exposure, detail and framing guidance.
export const KYC_QUALITY_SAMPLE_LIMIT=640;
export const KYC_QUALITY_MIN_SHORT_SIDE=320;
export const KYC_QUALITY_MIN_LONG_SIDE=480;
const messages={
 READY:'Luz y nitidez adecuadas para preparar la foto. El encuadre se comprobará al enviar.',
 RESOLUTION:'La imagen es demasiado pequeña. Tomá otra fotografía con al menos 320 píxeles en su lado menor y 480 en su lado mayor.',
 DARK:'La imagen está muy oscura. Buscá luz pareja de frente y volvé a tomarla.',
 BRIGHT:'La imagen está casi toda blanca o sobreexpuesta. Evitá el reflejo y la luz directa y volvé a tomarla.',
 DETAIL:'No se distinguen detalles suficientes. Limpiá la lente, acercate y esperá a que enfoque antes de tomar otra fotografía.',
 UNAVAILABLE:'No pudimos comprobar la luz y la nitidez. Elegí otra imagen o volvé a tomar la fotografía.',
};
const result=(code,metrics=null)=>({ok:code==='READY',code,message:messages[code]||messages.UNAVAILABLE,metrics});
const checkCancelled=signal=>{if(signal?.aborted)throw new DOMException('Preparación cancelada.','AbortError');};
const dimensions=(width,height)=>Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width<=12000&&height<=12000&&width*height<=24_000_000;

export function evaluateKycImageQuality(sample={}, {signal}={}){
 checkCancelled(signal);
 const {data,width,height,sourceWidth=width,sourceHeight=height}=sample||{};
 if(!dimensions(sourceWidth,sourceHeight)||!dimensions(width,height)||width<3||height<3||width>KYC_QUALITY_SAMPLE_LIMIT||height>KYC_QUALITY_SAMPLE_LIMIT||!(data instanceof Uint8ClampedArray||data instanceof Uint8Array)||data.length!==width*height*4)return result('UNAVAILABLE');
 if(Math.min(sourceWidth,sourceHeight)<KYC_QUALITY_MIN_SHORT_SIDE||Math.max(sourceWidth,sourceHeight)<KYC_QUALITY_MIN_LONG_SIDE)return result('RESOLUTION');
 const count=width*height,luma=new Float32Array(count);let total=0,squares=0,dark=0,bright=0;
 for(let y=0;y<height;y++){
  checkCancelled(signal);
  for(let x=0;x<width;x++){
   const index=y*width+x,at=index*4,alpha=data[at+3]/255;
   // Match the white canvas background used for transparent PNG/WebP pixels.
   const value=(.2126*data[at]+.7152*data[at+1]+.0722*data[at+2])*alpha+255*(1-alpha);
   luma[index]=value;total+=value;squares+=value*value;if(value<=8)dark++;if(value>=250)bright++;
  }
 }
 const meanLuma=total/count,lumaVariance=Math.max(0,squares/count-meanLuma*meanLuma);let laplacian=0,laplacianSquares=0;
 for(let y=1;y<height-1;y++){
  checkCancelled(signal);
  for(let x=1;x<width-1;x++){
   const at=y*width+x,value=luma[at-1]+luma[at+1]+luma[at-width]+luma[at+width]-4*luma[at];
   laplacian+=value;laplacianSquares+=value*value;
  }
 }
 const interior=(width-2)*(height-2),laplacianVariance=Math.max(0,laplacianSquares/interior-(laplacian/interior)**2);
 const metrics={meanLuma,darkFraction:dark/count,brightFraction:bright/count,lumaVariance,laplacianVariance,sampleWidth:width,sampleHeight:height};
 // Deliberately reject only extreme exposure and missing detail. These are
 // conservative image-wide heuristics, not calibrated readability guarantees.
 if(metrics.darkFraction>=.985||meanLuma<14)return result('DARK',metrics);
 if(metrics.brightFraction>=.995||meanLuma>248&&lumaVariance<25)return result('BRIGHT',metrics);
 if(lumaVariance<18||laplacianVariance<10)return result('DETAIL',metrics);
 return result('READY',metrics);
}

function sampleQuality(image,width,height,{signal,createCanvas=()=>document.createElement('canvas'),onClearFrame}={}){
 checkCancelled(signal);
 if(!dimensions(width,height))return result('UNAVAILABLE');
 if(Math.min(width,height)<KYC_QUALITY_MIN_SHORT_SIDE||Math.max(width,height)<KYC_QUALITY_MIN_LONG_SIDE)return result('RESOLUTION');
 const scale=Math.min(1,KYC_QUALITY_SAMPLE_LIMIT/Math.max(width,height)),canvas=createCanvas();
 try{
  canvas.width=Math.max(3,Math.round(width*scale));canvas.height=Math.max(3,Math.round(height*scale));
  const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)return result('UNAVAILABLE');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  checkCancelled(signal);
  const pixels=context.getImageData(0,0,canvas.width,canvas.height);
  const quality=evaluateKycImageQuality({data:pixels.data,width:canvas.width,height:canvas.height,sourceWidth:width,sourceHeight:height},{signal});
  if(quality.ok)onClearFrame?.({data:pixels.data,width:canvas.width,height:canvas.height});
  return quality;
 }finally{canvas.width=0;canvas.height=0;}
}

async function decodeLocalPhoto(file,{signal,decode}={}){
 checkCancelled(signal);
 if(decode||typeof globalThis.createImageBitmap==='function')return (decode||((source)=>globalThis.createImageBitmap(source,{imageOrientation:'from-image'})))(file);
 const url=URL.createObjectURL(file),image=new Image();
 try{
  image.src=url;
  await new Promise((resolve,reject)=>{
   let settled=false;
   const cleanup=()=>signal?.removeEventListener('abort',cancelled);
   const finish=(error)=>{if(settled)return;settled=true;cleanup();if(error)reject(error);else resolve();};
   const cancelled=()=>{image.src='';finish(new DOMException('Preparación cancelada.','AbortError'));};
   signal?.addEventListener('abort',cancelled,{once:true});
   if(signal?.aborted){cancelled();return;}
   try{image.decode().then(()=>finish(),error=>finish(error));}catch(error){finish(error);}
  });
  return image;
 }finally{URL.revokeObjectURL(url);}
}

export async function inspectKycPhotoQuality(file,{signal,decode,createCanvas}={}){
 let image;
 try{
  checkCancelled(signal);image=await decodeLocalPhoto(file,{signal,decode});checkCancelled(signal);
  return sampleQuality(image,image.width||image.naturalWidth,image.height||image.naturalHeight,{signal,createCanvas});
 }catch(error){if(error?.name==='AbortError'||signal?.aborted){checkCancelled(signal);throw error;}return result('UNAVAILABLE');}
 finally{image?.close?.();}
}

// Look for four extended, contrasting boundaries with the proportions of a card.
// Sample across each line so isolated text, short edges and clipped corners do
// not count as a complete document. A slight tilt is supported in either direction.
function documentContour({width,height,data}){
 const luma=(x,y)=>{
  if(x<0||x>=width-.5||y<0||y>=height-.5)return NaN;
  const i=4*(Math.round(y)*width+Math.round(x));
  return (data[i]+2*data[i+1]+data[i+2])/4;
 };
 function boundary(vertical,side){
  const along=vertical?height:width,across=vertical?width:height;
  const step=Math.max(1,Math.round(across/220)),span=Math.max(2,Math.round(across*.009));
  function contrast(at,slope,t){
   const c=at+slope*(t-along/2);
   return vertical?luma(c-span,t)-luma(c+span,t):luma(t,c-span)-luma(t,c+span);
  }
  let best=null;
  for(let offset=Math.ceil(across*.035);offset<across*.42;offset+=step){
   const at=side===1?offset:across-1-offset;
   for(const slope of [-.24,-.18,-.12,-.06,0,.06,.12,.18,.24]){
    let positive=0,negative=0,strength=0;
    for(let j=0;j<15;j++){
     const diff=contrast(at,slope,along*(.36+.28*j/14));
     if(diff>=20)positive++;else if(diff<=-20)negative++;
     if(Number.isFinite(diff))strength+=Math.min(80,Math.abs(diff));
    }
    const support=Math.max(positive,negative);
    if(support<13)continue;
    const score=support+strength/1500-offset/across;
    if(!best||score>best.score)best={at,slope,score,sign:positive>negative?1:-1,contrast};
   }
  }
  return best;
 }
 const left=boundary(true,1),right=boundary(true,-1),top=boundary(false,1),bottom=boundary(false,-1);
 if(!left||!right||!top||!bottom)return null;
 const w=right.at-left.at,h=bottom.at-top.at,ratio=Math.max(w,h)/Math.min(w,h);
 if(ratio<1.32||ratio>2.05||w<width*.30||h<height*.30||Math.abs(left.slope-right.slope)>.14||Math.abs(top.slope-bottom.slope)>.14)return null;
 function corner(xLine,yLine){
  const x=(xLine.at+xLine.slope*(yLine.at-height/2-yLine.slope*width/2))/(1-xLine.slope*yLine.slope);
  return [x,yLine.at+yLine.slope*(x-width/2)];
 }
 const tl=corner(left,top),tr=corner(right,top),br=corner(right,bottom),bl=corner(left,bottom);
 const corners=[tl,tr,br,bl];
 if(corners.some(([x,y])=>x<width*.027||x>width*.973||y<height*.027||y>height*.973))return null;
 for(const [line,start,end] of [[left,tl[1],bl[1]],[right,tr[1],br[1]],[top,tl[0],tr[0]],[bottom,bl[0],br[0]]]){
  let matches=0;
  for(let j=0;j<21;j++){
   const t=start+(end-start)*(.035+.93*j/20);
   if(line.contrast(line.at,line.slope,t)*line.sign>=15)matches++;
  }
  if(matches<17)return null;
 }
 return corners.flatMap(([x,y])=>[x/width,y/height]);
}

// Detail inside the card only, at the sampling scale the capture control uses
// after the photo is taken. A sharp background must not hide a soft document.
export const KYC_DOCUMENT_DETAIL_FLOOR=16;
export function documentDetail({data,width,height},corners){
 const xs=[0,2,4,6].map(index=>corners[index]*width),ys=[1,3,5,7].map(index=>corners[index]*height);
 // Stay clear of the outline itself: the located edge can sit a few pixels off the
 // real one, and the card border is always sharp enough to mask a soft face.
 const inset=Math.max(5,Math.round(.05*Math.min(Math.min(xs[1],xs[2])-Math.max(xs[0],xs[3]),Math.min(ys[2],ys[3])-Math.max(ys[0],ys[1]))));
 const x0=Math.max(1,Math.ceil(Math.max(xs[0],xs[3]))+inset),x1=Math.min(width-2,Math.floor(Math.min(xs[1],xs[2]))-inset);
 const y0=Math.max(1,Math.ceil(Math.max(ys[0],ys[1]))+inset),y1=Math.min(height-2,Math.floor(Math.min(ys[2],ys[3]))-inset);
 if(!(x1-x0>=24&&y1-y0>=24))return null;
 const luma=(x,y)=>{const at=4*(y*width+x);return .299*data[at]+.587*data[at+1]+.114*data[at+2];};
 let count=0,total=0,squares=0;
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
  const value=luma(x-1,y)+luma(x+1,y)+luma(x,y-1)+luma(x,y+1)-4*luma(x,y);
  total+=value;squares+=value*value;count++;
 }
 return Math.max(0,squares/count-(total/count)**2);
}

// A small luminance grid measures frame-to-frame movement. It stays in this
// monitor only until the next sample, failed check or end of the camera session.
function motionSample({data,width,height}){
 const values=[];
 for(let row=0;row<12;row++)for(let col=0;col<12;col++){
  const x=Math.floor(width*(.16+.68*(col+.5)/12)),y=Math.floor(height*(.16+.68*(row+.5)/12));
  const index=4*(y*width+x);
  values.push((data[index]+2*data[index+1]+data[index+2])/4);
 }
 return values;
}
const faceHints = {
 FACE_MISSING:'Mirá a la cámara y ubicá tu rostro dentro de la guía.',
 FACE_MULTIPLE:'Se ve más de un rostro. Dejá sólo el tuyo en el cuadro.',
 FACE_CENTER:'Movete hasta que tu rostro quede en el centro.',
 FACE_FAR:'Acercate un poco a la cámara.',
 FACE_NEAR:'Alejate un poco para que se vea tu cara completa.',
 FACE_READY:'Tu rostro está centrado. Podés tomar la selfie.',
 FACE_LOADING:'Preparando la guía de encuadre en este dispositivo…',
 FACE_UNAVAILABLE:'La guía de rostro está disponible sólo con algunos dispositivos o conexiones. Centrá la cara en el óvalo y tomá la selfie.',
};
export function createKycQualityMonitor({kind,getVideo,isAllowed=()=>true,onResult=()=>{},onStable,createCanvas,schedule=callback=>setTimeout(callback,1000),cancel=timer=>clearTimeout(timer),createWorker=()=>new Worker('/kyc/face-guide/worker.js')}={}){
 let timer=null,disposed=false,started=false;
 let worker=null,modelReady=false,busy=false,clearFrame=false,hint='FACE_LOADING',lastProgress=0,sequence=0,pendingSequence=0;
 let previous=null,pendingMotion=null,lastVideoTime=null,captured=false,automatic=false;
 function setAutomatic(enabled){
  automatic=Boolean(enabled&&onStable);previous=null;pendingMotion=null;captured=false;sequence++;
 }
 function recordStable(motion,corners=[]){
  if(!automatic||!motion||captured||!allowed())return;
  const now=Date.now();
  if(previous&&now-previous.time<2500&&corners.every((v,i)=>Math.abs(v-previous.corners[i])<.025)){
   const difference=motion.reduce((sum,v,i)=>sum+Math.abs(v-previous.motion[i]),0)/motion.length;
   if(difference<8){captured=true;previous=null;onStable();return;}
  }
  previous={motion,corners,time:now};
 }
 const allowed=()=>!disposed&&isAllowed();
 const publishHint=()=>onResult({ok:hint==='FACE_READY',code:hint,message:faceHints[hint]});
 function stopWorker(){worker?.terminate();worker=null;}
 function unavailable(){
  stopWorker();previous=null;pendingMotion=null;hint='FACE_UNAVAILABLE';
  if(clearFrame&&allowed())publishHint();
 }
 function startWorker(){
  try{
   worker=createWorker();lastProgress=Date.now();
   worker.onerror=unavailable;
   worker.onmessage=({data})=>{
    if(!worker||!allowed())return;
    if(data==='MODEL_READY'){modelReady=true;return;}
    busy=false;
    if(!Object.hasOwn(faceHints,data)||data==='FACE_UNAVAILABLE'){unavailable();return;}
    if(!clearFrame||pendingSequence!==sequence||Date.now()-lastProgress>2000){previous=null;pendingMotion=null;return;}
    hint=data;publishHint();
    if(hint==='FACE_READY')recordStable(pendingMotion);else previous=null;
    pendingMotion=null;
   };
  }catch{unavailable();}
 }
 function sendFrame(frame){
  if(!worker||!modelReady||busy||!allowed())return;
  busy=true;pendingSequence=sequence;lastProgress=Date.now();
  pendingMotion=automatic?motionSample(frame):null;
  try{worker.postMessage(frame,[frame.data.buffer]);}catch{unavailable();}
 }
 function tick(){
  timer=null;if(!allowed())return;
  const video=getVideo?.();
  if(video?.readyState>=2&&(!Number.isFinite(video.currentTime)||video.currentTime!==lastVideoTime)){
   lastVideoTime=video.currentTime;
   let quality,documentFrame;
   const isDocument=kind==='front'||kind==='back';
   try{
    quality=sampleQuality(video,video.videoWidth,video.videoHeight,{createCanvas,onClearFrame:frame=>{
     if(kind==='selfie')sendFrame(frame);
     if(isDocument){
      const corners=documentContour(frame);
      const detail=corners?documentDetail(frame,corners):null;
      documentFrame={corners,soft:detail!==null&&detail<KYC_DOCUMENT_DETAIL_FLOOR,motion:corners&&automatic?motionSample(frame):null};
     }
    }});
   }catch{quality=result('UNAVAILABLE');}
   clearFrame=quality.ok;
   if(!clearFrame){sequence++;previous=null;if(worker)hint='FACE_LOADING';}
   if(worker&&(!modelReady||busy)&&Date.now()-lastProgress>10000)unavailable();
   if(allowed()){
    if(kind==='selfie'&&clearFrame)publishHint();
    else if(documentFrame){
     const {corners,motion,soft}=documentFrame;
     if(corners&&soft){previous=null;onResult({ok:false,code:'DOCUMENT_FOCUS',message:'Se ven los bordes, pero el documento está fuera de foco. Alejá un poco el teléfono, esperá a que enfoque y mantenelo quieto.'});}
     else onResult({ok:Boolean(corners),code:corners?'DOCUMENT_READY':'DOCUMENT_EDGES',message:corners?'Se ven los cuatro bordes. Mantené el documento quieto.':'Luz y nitidez adecuadas. Centrá el documento con sus cuatro bordes sobre un fondo que contraste.'});
     if(corners&&!soft)recordStable(motion,corners);else previous=null;
    }else onResult(quality);
   }
  }else{previous=null;sequence++;}
  if(allowed())timer=schedule(tick);
 }
 function start(){if(started||!allowed())return;started=true;if(kind==='selfie')startWorker();timer=schedule(tick);}
 function dispose(){disposed=true;previous=null;pendingMotion=null;stopWorker();if(timer!==null)cancel(timer);timer=null;}
 return Object.freeze({start,dispose,setAutomatic});
}
