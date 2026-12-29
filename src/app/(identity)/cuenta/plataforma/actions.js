'use server';
import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {verifyProductionSession} from '../../../../lib/verified-session.mjs';
import {connectWorkspace} from '../../../../lib/workspace-runtime.mjs';
import {PlatformCompanyError,extendCompanyTrial} from '../../../api/_ai/platform-companies.mjs';
// La cuenta se vuelve a comprobar acá: una acción de servidor es una puerta propia, no hereda la de la página.
export async function extendTrialAction(formData){
 let outcome='error';
 try{
  const session=await verifyProductionSession(await headers());
  await extendCompanyTrial({connect:connectWorkspace,session,organizationId:formData.get('empresa'),days:Number(formData.get('dias'))});
  outcome='ok';
 }catch(error){if(!(error instanceof PlatformCompanyError))console.error('PLATFORM_TRIAL_EXTENSION_UNAVAILABLE');else if(error.code==='TRIAL_EXTENSION_NOT_A_TRIAL')outcome='no-prueba';}
 redirect('/cuenta/plataforma?prueba='+outcome+'#empresas');
}
