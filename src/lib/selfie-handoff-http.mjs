import {WorkspaceError, workspaceId, operationId, requireWorkspaceIdentity} from './workspace-policy.mjs';

const maxCiphertext = 1024 * 1024 + 16;
const maxBody = Math.ceil(maxCiphertext * 4 / 3) + 512;
const headers = {'Cache-Control':'private, no-store, max-age=0','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Vary':'Cookie, Authorization'};
const invalid = () => { throw new WorkspaceError('HANDOFF_INPUT_INVALID'); };
const reply = (body, status) => Response.json(body,{status,headers});
const exact = (body, fields) => body && typeof body === 'object' && !Array.isArray(body) &&
  Object.keys(body).length === fields.length && fields.every(field => Object.hasOwn(body,field));

function decode(value,min,max){
  if(typeof value!=='string'||value.length>Math.ceil(max*4/3)||!/^[A-Za-z0-9_-]+$/.test(value)) invalid();
  const bytes=Buffer.from(value,'base64url');
  if(bytes.length<min||bytes.length>max||bytes.toString('base64url')!==value) invalid();
  return bytes;
}

export function selfieHandoffInput(body){
  if(body?.action==='create'){
    if(!exact(body,['action','projectId','workerId','scope'])||!workspaceId(body.projectId)||!workspaceId(body.workerId)||typeof body.scope!=='string'||!/^[a-f0-9]{64}$/.test(body.scope)) invalid();
    return body;
  }
  const mobile=body?.action==='check'||body?.action==='upload';
  const upload=body?.action==='upload';
  const tokenField=mobile?'mobileToken':'desktopToken';
  if(!mobile&&!['poll','ack','cancel'].includes(body?.action)) invalid();
  if(!exact(body,['action','id',tokenField,...(upload?['envelope']:[])])||!operationId(body.id)) invalid();
  decode(body[tokenField],32,32);
  if(!upload) return body;
  if(!exact(body.envelope,['v','iv','ciphertext'])||body.envelope.v!==1) invalid();
  return {...body,envelope:{iv:decode(body.envelope.iv,12,12),ciphertext:decode(body.envelope.ciphertext,17,maxCiphertext)}};
}

async function readBody(request){
  if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||request.headers.has('content-encoding')) invalid();
  const length=request.headers.get('content-length');
  const tooLarge=()=>{throw new WorkspaceError('HANDOFF_BODY_TOO_LARGE',413);};
  if(length!==null){if(!/^\d+$/.test(length)) invalid();if(Number(length)>maxBody) tooLarge();}
  const reader=request.body?.getReader();
  if(!reader) invalid();
  const chunks=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>maxBody) tooLarge();
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }catch(error){if(error instanceof WorkspaceError) throw error;invalid();}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}

export function createSelfieHandoffHandler({verify,store}){
  return async function POST(request){
    try{
      const session=await verify(request.headers);
      if(!session.authenticated&&['IDENTITY_CONFIGURATION_PENDING','IDENTITY_PROVIDER_UNAVAILABLE'].includes(session.code)) throw new WorkspaceError('IDENTITY_PROVIDER_UNAVAILABLE',503);
      requireWorkspaceIdentity(session);
      if(!/^sess_[A-Za-z0-9]+$/.test(session.sessionId||'')) throw new WorkspaceError('SESSION_REQUIRED',401);
      if(request.method!=='POST'||new URL(request.url).search||request.headers.get('origin')!=='https://obrasaas.com'||request.headers.get('sec-fetch-site')==='cross-site') throw new WorkspaceError('WORKSPACE_ORIGIN_REJECTED',403);
      const input=selfieHandoffInput(await readBody(request));
      return reply(await store.execute(session,input),input.action==='create'?201:200);
    }catch(error){
      return error instanceof WorkspaceError?reply({code:error.code},error.status):reply({code:'HANDOFF_SERVICE_UNAVAILABLE'},503);
    }
  };
}
