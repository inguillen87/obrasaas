import test from 'node:test';
import assert from 'node:assert/strict';
import {planEmployeeIntakeConversation} from '../src/lib/meta-kyc-conversation.mjs';

// Pilot feedback: a person typed «Enviar solicitud» instead of opening the list.
test('a typed option that matches the offered list counts only as an answer to that prompt',()=>{
 const typed=(state,body,confirmation={promptConfirmed:true})=>planEmployeeIntakeConversation({message:{type:'text',text:{body}},state,eventId:'synthetic-typed-'+state.step+'-'+body.length,...confirmation});
 const jobPrompt=typed({version:1,step:'JOB',noticeVersion:'synthetic-notice',consent:false,name:'Persona Sintética',job:null,email:null},'¿qué opciones hay?',{}).state;
 assert.equal(jobPrompt.step,'JOB');assert.ok(jobPrompt.choices.length>1);
 const chosen=jobPrompt.choices[1],email=typed(jobPrompt,'  '+chosen.title.toUpperCase()+' ').state;
 assert.equal(email.step,'EMAIL');assert.equal(email.job,chosen.value);assert.equal(email.consent,false);
 const confirm=typed(email,'persona@example.test').state;
 assert.equal(confirm.step,'CONFIRM');assert.equal(confirm.consent,false);assert.deepEqual(confirm.choices.map(choice=>choice.value),['CONFIRM','CANCEL']);
 for(const [body,confirmation] of [['Enviar solicitud',{}],['Enviar solicitud',{draftTextConfirmed:true}],['Enviar',{promptConfirmed:true}],['sí, enviar solicitud',{promptConfirmed:true}]]){
  const kept=typed(confirm,body,confirmation).state;assert.equal(kept.step,'CONFIRM');assert.equal(kept.consent,false);
 }
 const sent=typed(confirm,'enviar  solicitud').state;
 assert.equal(sent.step,'WAITING_RESPONSIBLE');assert.equal(sent.consent,true);assert.equal(sent.job,chosen.value);assert.equal(sent.email,'persona@example.test');
 const cancelled=typed(confirm,'Cancelar').state;assert.equal(cancelled.step,'CANCELLED');assert.equal(cancelled.consent,false);
});
