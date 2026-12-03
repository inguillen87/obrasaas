import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { IDENTITY_GUIDE as guide, pilotGuideEnabled, makeGuideMessage, guideWireMessage,
  assertGuideDestination, verifyPublishedGuide, matchesGuideDefinition } from '../src/lib/meta-pilot-identity-guide.mjs';
import { customerOutboundId } from '../src/lib/meta-customer-outbound.mjs';
import { encryptCustomerSecret } from '../src/lib/meta-customer-credentials.mjs';
import { createMetaCustomerInbox, splitMetaCustomerEvents } from '../src/lib/meta-customer-callback.mjs';
import { planEmployeeIntakeConversation } from '../src/lib/meta-kyc-conversation.mjs';
import { customerReplyMessage, createMetaCustomerProvider } from '../src/lib/meta-customer-provider.mjs';
import { digest } from '../src/lib/workspace-policy.mjs';
import { ownCompanyRuntimeFixture } from './fixtures/own-company-runtime.mjs';

const document = JSON.parse(await readFile(new URL('../docs/production/whatsapp-flows/mi-identidad.json', import.meta.url)));
const environment = {OBRASAAS_META_IDENTITY_GUIDE_RELEASE:'mi-identidad-v1', OBRASAAS_META_IDENTITY_GUIDE_ORGANIZATION_ID:'org-tests',
  META_APP_SECRET:'test-only-secret-release', META_CUSTOMER_CREDENTIALS_KEY:Buffer.alloc(32, 42).toString('base64')};
const scope = {organizationId:'org-tests', connectionId:'connection-tests', phoneNumberId:'120000015', wabaId:guide.waba};
const eventId = 'customer_webhook_' + 'b'.repeat(64), to = '5491122223333', appId = '1665088767899217';
const message = makeGuideMessage(scope, to, eventId, environment);
const metadata = {id:guide.id, name:guide.name, status:'PUBLISHED', validation_errors:[], whatsapp_business_account:{id:guide.waba},
  application:{id:appId}, json_version:'7.3', endpoint_uri:null};
const asset = {asset_type:'FLOW_JSON', name:'flow.json', download_url:'https://scontent.test.fbcdn.net/m1/asset'};
function graphFixture({flow=metadata, assets={data:[asset]}, bytes=JSON.stringify(document)}={}) {
  const calls = [];
  return {calls, appId, checkBoundary:async()=>calls.push('fence'),
    getGraph:async path=>{calls.push(path); return path.endsWith('/assets') ? assets : flow;},
    fetchImpl:async(url, options)=>{
      assert.equal(url.origin,'https://scontent.test.fbcdn.net');
      assert.equal(options.redirect,'error'); assert.equal(options.credentials,'omit');
      assert.equal(options.headers,undefined); calls.push('cdn'); return new Response(bytes);
    }};
}
test('published, tenant-owned, matching JSON enables only the versioned static guide', async()=>{
  const f=graphFixture();
  assert.equal(await verifyPublishedGuide(f), true);
  assert.deepEqual(f.calls.slice(-3), ['fence','cdn','fence']);
  assert.equal(matchesGuideDefinition(document),true);
  const wire = customerReplyMessage(message), p=wire.interactive.action.parameters;
  assert.deepEqual(p.flow_action_payload,{screen:'MI_IDENTIDAD'});
  assert.equal(p.mode,'published'); assert.equal(p.flow_id,guide.id);
  assert.ok(wire.interactive.body.text.includes(guide.url));
  assert.equal(message.wireDigest,digest(wire));
  assert.doesNotMatch(JSON.stringify(wire),/org-tests|connection-tests|5491122223333/);
});
test('draft, foreign ownership, changed JSON, extra inputs, endpoint, paging, redirects and oversized payload fail closed', async()=>{
  for(const change of [{id:'foreign'},{name:'copy'},{status:'DRAFT'},{status:'DEPRECATED'},{application:{id:'1'}},
      {whatsapp_business_account:{id:'2'}},{validation_errors:[{}]},{json_version:'7.2'},{endpoint_uri:'https://other.invalid'}]){
    const f=graphFixture({flow:{...metadata,...change}});
    assert.equal(await verifyPublishedGuide(f),false); assert.equal(f.calls.length,1);
  }
  for(const assets of [{data:[asset,asset]},{data:[{...asset,download_url:'https://outside.invalid/asset'}]},
    {data:[asset],paging:{next:'another'}},{data:[{...asset,name:'other.json'}]}]) {
    const f=graphFixture({assets}); assert.equal(await verifyPublishedGuide(f),false); assert.ok(!f.calls.includes('cdn'));
  }
  const changed=structuredClone(document);
  changed.screens[0].layout.children.push({type:'TextInput',name:'private'});
  for(const bytes of [JSON.stringify(changed), ' '.repeat(32769)])assert.equal(await verifyPublishedGuide(graphFixture({bytes})),false);
});
test('descriptor is bound to exactly this runtime, account, sender, callback correlation, and immutable wire body',async()=>{
  const correlation=customerOutboundId(eventId);
  assert.doesNotThrow(()=>assertGuideDestination(scope,to,message,correlation,environment));
  for(const other of [{...scope,wabaId:'99999'},{...scope,connectionId:'other'},{...scope,organizationId:'other'},{...scope,phoneNumberId:'other'}])
    assert.throws(()=>assertGuideDestination(other,to,message,correlation,environment));
  for(const env of [{...environment,OBRASAAS_META_IDENTITY_GUIDE_RELEASE:undefined},{...environment,OBRASAAS_META_IDENTITY_GUIDE_ORGANIZATION_ID:'other'}])
    assert.equal(pilotGuideEnabled(scope,env),false);
  assert.throws(()=>assertGuideDestination(scope,'5491122223334',message,correlation,environment));
  assert.throws(()=>assertGuideDestination(scope,to,message,customerOutboundId('another'),environment));
  for(const change of [{flowId:'123'},{wireDigest:'old'},{definition:'different'},{screen:'FAKE'},{version:2}])
    assert.throws(()=>guideWireMessage({...message,...change}));
  let calls=0;
  const unscoped=createMetaCustomerProvider({environment,fetchImpl:async()=>{calls++;throw Error();}});
  assert.equal(await unscoped.isPilotIdentityGuidePublished({token:'synthetic'}),false);
  await assert.rejects(()=>unscoped.sendReply({token:'synthetic',phoneNumberId:scope.phoneNumberId,to,message,correlationId:correlation,replyTo:'wamid.syntheticreply'}));
  assert.equal(calls,0);
});
test('only the correlated admitted participant identity menu prepares the release candidate',()=>{
  const nonce='a'.repeat(20), state={version:1,step:'ADMITTED',status:'ADMITTED',consent:true,applicationId:'application-test',nonce,
    admission:{version:1,applicationId:'application-test',projectId:'project-test',workerId:'worker-test'},
    choices:[{value:'ACCOUNT',title:'Abrir mi cuenta'},{value:'IDENTITY_GUIDANCE',title:'Consultar identidad'}]};
  const select=(index,overrides={})=>planEmployeeIntakeConversation({message:{type:'interactive',interactive:{list_reply:{id:'intake:'+nonce+':'+index}}},
    state,eventId,promptConfirmed:true,offerPilotGuide:true,...overrides});
  assert.equal(select(1).identityGuide,true); assert.equal(select(0).identityGuide,undefined);
  for(const overrides of [{promptConfirmed:false},{offerPilotGuide:false},{state:{...state,consent:false}},{state:{...state,nonce:'other'}}])
    assert.equal(select(1,overrides).identityGuide,undefined);
});
test('canonical runtime grant, tenant token, checked asset and provider POST deliver exactly the sealed wire body',async()=>{
  const f=await ownCompanyRuntimeFixture({patch:{wabaId:guide.waba}});
  Object.assign(f.environment,{OBRASAAS_META_IDENTITY_GUIDE_RELEASE:'mi-identidad-v1',OBRASAAS_META_IDENTITY_GUIDE_ORGANIZATION_ID:f.policy.organizationId});
  let status='PUBLISHED',posts=0,wire;
  const fetchImpl=async(url,options)=>{
    const parsed=new URL(url),edge=parsed.pathname.slice('/v25.0/'.length);
    if(parsed.hostname==='scontent.test.fbcdn.net'){
      assert.equal(options.headers,undefined);return Response.json(document);
    }
    if(edge===guide.id||edge===guide.id+'/assets'){
      assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer '+f.token);
      return Response.json(edge===guide.id?{...metadata,status}:{data:[asset]});
    }
    if(edge===f.policy.phoneNumberId+'/messages'){
      assert.equal(options.method,'POST');posts++;wire=JSON.parse(options.body);
    }
    return f.fetchImpl(url,options);
  };
  const provider=createMetaCustomerProvider({environment:f.environment,now:()=>f.time,fetchImpl});
  const scoped=await provider.forConnection({capability:await f.capability(),connection:f.connection,token:f.token,beforeExternal:()=>f.beforeExternal(f.connection)});
  const candidate=makeGuideMessage({...f.policy,connectionId:f.connection.id},to,eventId,f.environment);
  const args={message:candidate,to,token:f.token,phoneNumberId:f.policy.phoneNumberId,correlationId:customerOutboundId(eventId),replyTo:'wamid.OriginalMenu123'};
  assert.equal(await scoped.isPilotIdentityGuidePublished({token:f.token}),true);
  await scoped.sendReply(args);
  assert.deepEqual(wire,{messaging_product:'whatsapp',recipient_type:'individual',to,...guideWireMessage(candidate),
    context:{message_id:args.replyTo},biz_opaque_callback_data:args.correlationId});
  assert.equal(posts,1);
  status='DRAFT';
  assert.equal(await scoped.isPilotIdentityGuidePublished({token:f.token}),false);
  await assert.rejects(()=>scoped.sendReply(args));assert.equal(posts,1);
  status='PUBLISHED';f.controls.issuerActive=false;
  await assert.rejects(()=>scoped.sendReply(args));assert.equal(posts,1);
});
function inboxFixture({receiptState='SENT',owner=scope.organizationId,textInstead=false,secretRotated=false}={}){
  const channel={id:scope.connectionId,projectId:'project-test',organizationId:owner,whatsappBusinessId:guide.waba,phoneNumberId:scope.phoneNumberId,metadata:{}};
  const env=secretRotated?{...environment,META_APP_SECRET:'test-replacement-key-today'}:environment;
  const id=customerOutboundId(eventId), request={version:1,eventId,channelId:channel.id,organizationId:scope.organizationId,to,
    channelPurpose:'EMPLOYEE_INTAKE',message:textInstead?{type:'text',body:'abrir cuenta'}:message};
  const marker={id,payload:{employeeIntake:true,eventId,channelId:channel.id,organizationId:scope.organizationId,requestDigest:digest(request),
    encryptedPayload:encryptCustomerSecret(JSON.stringify(request),{organizationId:scope.organizationId,projectId:channel.projectId,purpose:'outbound',resourceId:id},env)},
    outcome:{state:receiptState,...(receiptState==='SENT'?{messageId:'wamid.GuideObserved123'}:{})}};
  const writes=[],saved=new Map();
  const client={release(){},async query(sql,params){
    if(['BEGIN','COMMIT','ROLLBACK'].includes(sql)||sql.startsWith('SET LOCAL'))return {};
    if(sql.includes('to_regclass'))return {rows:[{ready:false}]};
    if(sql.includes("provider='meta-customer-outbound-v1'"))return {rows:params[0]===id?[marker]:[]};
    if(sql.startsWith('INSERT INTO public."WebhookEvent"')){
      if(saved.has(params[2]))return {rowCount:0};
      saved.set(params[2],JSON.parse(params[4]));writes.push({terminal:sql.includes("'PROCESSED'"),outcome:params[6]&&JSON.parse(params[6])});return {rowCount:1};
    }
    if(sql.startsWith('SELECT "projectId",payload FROM public."WebhookEvent"'))return {rows:[{projectId:channel.projectId,payload:saved.get(params[0])}]};
    assert.fail('unexpected database effect: '+sql);
  }};
  const inbox=createMetaCustomerInbox({environment:env,connect:async()=>client,lockChannel:async()=>channel});
  function events({token=message.flowToken,from=to,context='wamid.GuideObserved123',id='wamid.SyntheticClose123',interactive}={}){
    return splitMetaCustomerEvents({object:'whatsapp_business_account',entry:[{id:guide.waba,changes:[{field:'messages',
      value:{metadata:{phone_number_id:scope.phoneNumberId},messages:[{id,from,type:'interactive',context:{id:context},
        interactive:interactive||{type:'nfm_reply',nfm_reply:{response_json:JSON.stringify({flow_token:token})}}}]}}]}]});
  }
  return {inbox,events,writes};
}
test('signed close of the sealed guide terminates in the inbox once even after lost send ack or app-key rotation',async()=>{
  for(const options of [{},{receiptState:'SEND_UNKNOWN'},{receiptState:'SEND_STARTED'},{secretRotated:true}]){
    const f=inboxFixture(options);
    const first=await f.inbox.record(f.events(),{signatureVerified:true});
    assert.deepEqual(first.eventIds,[]); assert.equal(first.received,1);
    assert.deepEqual(f.writes,[{terminal:true,outcome:{kind:'PILOT_IDENTITY_GUIDE_CLOSED',businessApplied:false,replySent:false}}]);
    const replay=await f.inbox.record(f.events(),{signatureVerified:true});assert.deepEqual(replay.eventIds,[]);assert.equal(replay.replayed,1);
  }
});
test('foreign, unconfirmed, unrelated or unsigned replies keep normal dispatch, including another Flow response',async()=>{
  for(const [fixture, event, signed] of [[{},{token:'foreign'},true],[{},{from:'5491122223334'},true],[{},{context:'wamid.AnotherMessage123'},true],
    [{owner:'another-tenant'},{},true],[{textInstead:true},{},true],[{receiptState:'REJECTED'},{},true],
    [{},{interactive:{type:'nfm_reply',nfm_reply:{response_json:'broken'}}},true],[{},{},false]]){
    const f=inboxFixture(fixture),result=await f.inbox.record(f.events(event),{signatureVerified:signed});
    assert.equal(result.eventIds.length,1);assert.equal(f.writes[0].terminal,false);
  }
});
