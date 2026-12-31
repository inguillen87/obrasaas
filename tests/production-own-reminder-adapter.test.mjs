import test from 'node:test';
import assert from 'node:assert/strict';
import {ownCompanyRuntimeFixture} from './fixtures/own-company-runtime.mjs';
import {createMetaCustomerProvider} from '../src/lib/meta-customer-provider.mjs';
import {buildCustomerTemplate} from '../src/lib/meta-customer-templates.mjs';

const key='open_attendance_reminder',to='5491100001111',correlationId='customer_outbound_'+'c'.repeat(64);
async function fixture({status='APPROVED',draft={}}={}){
 const f=await ownCompanyRuntimeFixture(),definition=buildCustomerTemplate(f.connection,key),state={posts:[],lookups:0,remoteStatus:status,remoteId:'280000001'};
 f.connection.metadata.ownCompanyTemplateDrafts={[key]:{definition,state:'SUBMITTED',grantDigest:f.runtimeGrant.grantDigest,providerId:'280000001',providerStatus:'APPROVED',providerCategory:'UTILITY',observationRevision:1,lastConfirmedObservation:{providerId:'280000001',status:'APPROVED',category:'UTILITY',recordedAt:new Date(f.time).toISOString(),source:'PROVIDER_READBACK'},...draft}};
 const fetchImpl=async(url,request={})=>{
  const parsed=new URL(url),path=parsed.pathname.slice('/v25.0/'.length),method=request.method||'GET';
  if(path===f.policy.wabaId+'/message_templates'){state.lookups++;return Response.json({data:[{id:state.remoteId,name:definition.name,language:definition.language,category:definition.category,components:definition.components,status:state.remoteStatus}]});}
  if(path===f.policy.phoneNumberId+'/messages'&&method==='POST'){state.posts.push(JSON.parse(request.body));return Response.json({messages:[{id:'wamid.syntheticreminder01'}]});}
  return f.fetchImpl(url,request);
 };
 const provider=createMetaCustomerProvider({environment:f.environment,fetchImpl,now:()=>f.time}),message={name:definition.name,language:definition.language,bodyParameters:['Obra sintética']};
 const open=async(change={})=>provider.forOwnOperationalTemplate({capability:await f.capability(),connection:f.connection,token:f.token,beforeExternal:f.beforeExternal,blueprintKey:key,to,correlationId,message,...change});
 const send={token:f.token,phoneNumberId:f.policy.phoneNumberId,to,message,correlationId};
 return {f,definition,state,provider,message,open,send};
}

test('the company reminder adapter sends one approved template to the reserved recipient, once',async()=>{
 const x=await fixture(),scoped=await x.open();
 assert.deepEqual(Object.keys(scoped).sort(),['findTemplate','readiness','sendTemplate']);
 const remote=await scoped.findTemplate({token:x.f.token,wabaId:x.f.policy.wabaId,name:x.definition.name});assert.equal(remote.status,'APPROVED');
 assert.deepEqual(await scoped.sendTemplate(x.send),{messageId:'wamid.syntheticreminder01'});
 assert.equal(x.state.posts.length,1);const sent=x.state.posts[0];
 assert.equal(sent.to,to);assert.equal(sent.biz_opaque_callback_data,correlationId);assert.equal(sent.type,'template');assert.equal(sent.template.name,x.definition.name);assert.equal(sent.template.components[0].parameters[0].text,'Obra sintética');assert.equal(sent.context,undefined);
 await assert.rejects(scoped.sendTemplate(x.send),{code:'META_CUSTOMER_TEMPLATE_MESSAGE_INVALID'});assert.equal(x.state.posts.length,1);
});

test('another recipient, message, reservation, phone, credential or template name never leaves the adapter',async()=>{
 const x=await fixture(),scoped=await x.open();
 for(const change of [{to:'5491100002222'},{correlationId:'customer_outbound_'+'d'.repeat(64)},{message:{...x.message,bodyParameters:['Otra obra']}},{phoneNumberId:'120000009'},{token:x.f.token+'x'}])await assert.rejects(scoped.sendTemplate({...x.send,...change}),{code:'META_CUSTOMER_TEMPLATE_MESSAGE_INVALID'});
 await assert.rejects(scoped.findTemplate({token:x.f.token,wabaId:x.f.policy.wabaId,name:'obrasaas_other_template'}),{code:'META_OWN_COMPANY_ASSET_REJECTED'});
 await assert.rejects(scoped.findTemplate({token:x.f.token,wabaId:'120000009',name:x.definition.name}),{code:'META_OWN_COMPANY_ASSET_REJECTED'});
 assert.equal(x.state.posts.length,0);
});

test('a template that Meta no longer shows approved, or with another identity, is not sent',async()=>{
 for(const change of [{remoteStatus:'PAUSED'},{remoteStatus:'PENDING'},{remoteId:'280000002'}]){
  const x=await fixture(),scoped=await x.open();Object.assign(x.state,change);
  await assert.rejects(scoped.findTemplate({token:x.f.token,wabaId:x.f.policy.wabaId,name:x.definition.name}),{code:'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED'});
  await assert.rejects(scoped.sendTemplate(x.send),{code:'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED'});assert.equal(x.state.posts.length,0);
 }
});

test('the adapter opens only for an approved reminder recorded under the current authorization',async()=>{
 for(const draft of [{providerStatus:'PENDING'},{state:'SUBMISSION_UNKNOWN'},{providerCategory:'MARKETING'},{grantDigest:'e'.repeat(64)},{providerId:null},{observationRevision:0}]){
  const x=await fixture({draft});await assert.rejects(x.open(),{code:'META_CUSTOMER_TEMPLATE_APPROVAL_REQUIRED'});assert.equal(x.state.posts.length,0);
 }
 const x=await fixture();
 for(const change of [{blueprintKey:'participant_invitation'},{blueprintKey:'field_evidence_request'},{beforeExternal:null}])await assert.rejects(x.open(change),{code:'META_OWN_COMPANY_ADAPTER_UNAVAILABLE'});
 for(const change of [{to:'+5491100001111'},{correlationId:'outbound'},{message:{...x.message,name:'obrasaas_progress_review_notification_x'}}])await assert.rejects(x.open(change),{code:'META_CUSTOMER_TEMPLATE_MESSAGE_INVALID'});
 await assert.rejects(x.open({token:x.f.token+'x'}),{code:'META_OWN_COMPANY_UNAVAILABLE'});
 assert.equal(x.state.posts.length,0);
});

test('reminder and onboarding scopes do not open each other',async()=>{
 const x=await fixture(),plain=x.provider;
 await assert.rejects(plain.sendOwnOperationalTemplate(x.send),{code:'META_OWN_COMPANY_ADAPTER_UNAVAILABLE'});
 await assert.rejects(plain.readOwnOperationalTemplate({token:x.f.token,wabaId:x.f.policy.wabaId,name:x.definition.name}),{code:'META_OWN_COMPANY_ADAPTER_UNAVAILABLE'});
 assert.equal(x.state.posts.length,0);
});

test('the daily pending clock-in notice is a fixed utility text that only the job can send',async()=>{
 const {validateCustomerTemplateSend}=await import('../src/lib/meta-customer-template-send.mjs');
 const f=await ownCompanyRuntimeFixture(),definition=buildCustomerTemplate(f.connection,'attendance_missing_notice');
 assert.equal(definition.category,'UTILITY');assert.equal(definition.language,'es_AR');
 assert.deepEqual(definition.components,[{type:'BODY',text:'Hay personas del equipo de {{1}} que todavía no registraron su ingreso de hoy. Abrí tu cuenta de ObraSaaS para ver quiénes son: https://obrasaas.com/cuenta',example:{body_text:[['Obra de ejemplo']]}}]);
 assert.throws(()=>validateCustomerTemplateSend({projectId:'project-a',scope:'a'.repeat(64),operationId:'11111111-1111-4111-8111-111111111111',workerId:'worker-a',templateKey:'attendance_missing_notice'}),{code:'META_CUSTOMER_TEMPLATE_SEND_INVALID'});
 const posts=[];f.connection.metadata.ownCompanyTemplateDrafts={attendance_missing_notice:{definition,state:'SUBMITTED',grantDigest:f.runtimeGrant.grantDigest,providerId:'280000009',providerStatus:'APPROVED',providerCategory:'UTILITY',observationRevision:1}};
 const fetchImpl=async(url,request={})=>{const path=new URL(url).pathname.slice('/v25.0/'.length);if(path===f.policy.wabaId+'/message_templates')return Response.json({data:[{id:'280000009',name:definition.name,language:definition.language,category:definition.category,components:definition.components,status:'APPROVED'}]});if(path===f.policy.phoneNumberId+'/messages'){posts.push(JSON.parse(request.body));return Response.json({messages:[{id:'wamid.syntheticnotice0001'}]});}return f.fetchImpl(url,request);};
 const provider=createMetaCustomerProvider({environment:f.environment,fetchImpl,now:()=>f.time}),message={name:definition.name,language:definition.language,bodyParameters:['Obra sintética']};
 const scoped=await provider.forOwnOperationalTemplate({capability:await f.capability(),connection:f.connection,token:f.token,beforeExternal:f.beforeExternal,blueprintKey:'attendance_missing_notice',to,correlationId,message});
 assert.deepEqual(await scoped.sendTemplate({token:f.token,phoneNumberId:f.policy.phoneNumberId,to,message,correlationId}),{messageId:'wamid.syntheticnotice0001'});assert.equal(posts.length,1);assert.equal(posts[0].template.name,definition.name);
});
