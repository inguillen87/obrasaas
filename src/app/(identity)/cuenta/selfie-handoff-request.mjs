import {workspaceSessionRequest} from './workspace-session-request.mjs';

export async function requestSelfieHandoff(getSessionToken,body,signal){
 const response=await workspaceSessionRequest('/api/identity/selfie-handoff',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  redirect:'error',referrerPolicy:'no-referrer',signal,
 },{getSessionToken});
 const result=await response.json();
 if(!response.ok)throw Object.assign(new Error('No se pudo completar el traspaso.'),{status:response.status,code:result?.code});
 return result;
}
