// Reconstruct the original v1 interactive offer solely to exercise delivery of
// historical replies. The live bot links to the private identity page instead.
import {randomBytes} from 'node:crypto';
import {createEmployeeIntakeBridge} from '../../src/lib/meta-employee-intake.mjs';
import {planReactiveOnboarding,reactiveOnboardingAuthority} from '../../src/lib/participant-onboarding-reactive.mjs';
import {participantOnboardingIntent} from '../../src/lib/participant-onboarding-policy.mjs';

export function createRecordedIdentityOfferFixture({connect,environment}){
 return createEmployeeIntakeBridge({connect,environment,async planReactive(client,r,pref,options){
  const current=await planReactiveOnboarding(client,r,pref,options);
  if(!['HOLA','ESTADO','MENU','MENÚ'].includes(r.payload.value.text?.body?.trim().toUpperCase())||!current||current.reactiveKycStatus||r.state?.reactiveOnboarding?.kind==='KYC_START')return current;
  const authority=await reactiveOnboardingAuthority(client,r,pref,options);
  if(authority.worker.metadata.participant.status!=='ACTIVE')return current;
  const proof={version:1,kind:'PRESENT_IDENTITY',eventId:r.event.id,applicationId:r.anchor.id,nonce:randomBytes(20).toString('hex'),expiresAt:new Date(authority.reactiveExpiresAt).toISOString(),intent:participantOnboardingIntent(authority.worker.metadata.participant.onboardingDelivery),authorityDigest:authority.authorityDigest,admissionReceiptId:r.state.admission.receiptId};
  return {state:{...r.state,reactiveOnboarding:proof},reactiveOnboarding:proof,reply:{type:'interactive',body:'Tu ficha está registrada. Podés enviar tu documento y una selfie nueva desde este chat. Te pediremos autorización antes de recibirlos. Tu cuenta ya está vinculada; la empresa debe revisar tu identidad para habilitarte.',button:'Continuar',sections:[{title:'Alta en la empresa',rows:[{id:'intake-kyc:'+proof.nonce,title:'Presentar identidad'}]}]}};
 }});
}
