'use server';
import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {verifyWorkspaceSession} from '../../../../lib/verified-session.mjs';
import {WorkspaceError,workspaceId} from '../../../../lib/workspace-policy.mjs';
import {productionAttendanceNotice} from '../../../api/_ai/attendance-notice-runtime.mjs';
// La sesión, el acceso a la obra y el rol se comprueban de nuevo acá: la acción no hereda la puerta de la página.
export async function attendanceNoticeAction(formData){
 const projectId=formData.get('obra'),scope=formData.get('acceso'),state=formData.get('estado'),revision=Number(formData.get('revision'));
 const valid=typeof projectId==='string'&&workspaceId(projectId)&&typeof scope==='string'&&/^[a-f0-9]{64}$/.test(scope);
 let outcome='error';
 if(valid&&['activar','desactivar'].includes(state)){
  try{
   const session=await verifyWorkspaceSession(await headers());
   await productionAttendanceNotice.set(session,{projectId,scope,enabled:state==='activar',revision});
   outcome='ok';
  }catch(error){
   if(!(error instanceof WorkspaceError))console.error('ATTENDANCE_NOTICE_UNAVAILABLE');
   else if(error.code==='ATTENDANCE_NOTICE_REVISION_CHANGED')outcome='cambio';
   else if(error.code==='ATTENDANCE_NOTICE_ADMIN_REQUIRED')outcome='permiso';
  }
 }
 redirect('/cuenta/parte?'+new URLSearchParams(valid?{obra:projectId,acceso:scope,aviso:outcome}:{aviso:outcome})+'#aviso-diario');
}
