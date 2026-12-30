import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertCompanyChannelNoPending,ownPreparedAwaitingActivation} from '../src/lib/company-channel-store.mjs';
const prepared=(patch={},metadata={})=>({id:'channel_1',projectId:'project_1',enabled:false,metadata:{ownCompany:{version:1},customerActivation:{version:1,state:'NOT_ACCEPTED',actorId:'actor_1'},ownCompanyOperation:{version:1,state:'REJECTED',operationId:'11111111-1111-4111-8111-111111111111'},...metadata},...patch});
const client=()=>({query:async statement=>statement.includes('FROM public."Project"')?{rows:[{metadata:{}}]}:statement.includes('EXISTS')?{rows:[{pending:false,present:false}]}:statement.includes('to_regclass')?{rows:[{present:false}]}:/^SELECT clock_timestamp\(\) AS now/.test(statement)?{rows:[{now:new Date('2026-12-30T01:30:00.000Z')}]}:{rows:[]}});
test('sólo un número propio preparado, deshabilitado y sin llamada en curso espera activación',()=>{
 assert.equal(ownPreparedAwaitingActivation(prepared()),true);
 assert.equal(ownPreparedAwaitingActivation(prepared({},{ownCompanyOperation:{version:1,state:'CONNECTED_PENDING'}})),true);
 for(const state of ['VERIFYING','PROVIDER_STARTED','PROVIDER_UNKNOWN','RECORDED',undefined])assert.equal(ownPreparedAwaitingActivation(prepared({},{ownCompanyOperation:state?{version:1,state}:undefined})),false,String(state));
 assert.equal(ownPreparedAwaitingActivation(prepared({enabled:true})),false);
 assert.equal(ownPreparedAwaitingActivation(prepared({},{ownCompanyRuntime:{version:2}})),false);
 assert.equal(ownPreparedAwaitingActivation(prepared({},{ownCompany:undefined})),false);
 for(const state of ['VERIFYING','ACTIVE','DEACTIVATED','PENDING'])assert.equal(ownPreparedAwaitingActivation(prepared({},{customerActivation:{version:1,state}})),false,state);
 assert.equal(ownPreparedAwaitingActivation(null),false);
});
test('sin la opción explícita la activación pendiente sigue bloqueando; con ella sólo pasa el caso previsto',async()=>{
 await assert.rejects(assertCompanyChannelNoPending(client(),prepared()),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 await assert.rejects(assertCompanyChannelNoPending(client(),prepared(),{allowClosedSameChannelReplies:true}),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 await assert.rejects(assertCompanyChannelNoPending(client(),prepared({enabled:true}),{allowOwnPreparedReconnect:true}),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 await assert.rejects(assertCompanyChannelNoPending(client(),prepared({},{ownCompanyOperation:{version:1,state:'PROVIDER_UNKNOWN'}}),{allowOwnPreparedReconnect:true}),{code:'COMPANY_CHANNEL_LEGACY_PENDING'});
 await assertCompanyChannelNoPending(client(),prepared(),{allowOwnPreparedReconnect:true,allowClosedSameChannelReplies:true});
 await assertCompanyChannelNoPending(client(),prepared({},{customerActivation:{version:1,state:'DEACTIVATED'},ownCompanyOperation:undefined}),{allowClosedSameChannelReplies:true});
 const source=readFileSync(new URL('../src/lib/meta-own-company-connection.mjs',import.meta.url),'utf8'),transfer=readFileSync(new URL('../src/lib/company-number-transfer-store.mjs',import.meta.url),'utf8'),store=readFileSync(new URL('../src/lib/company-channel-store.mjs',import.meta.url),'utf8');
 assert.equal(source.split('allowOwnPreparedReconnect:!changed').length-1,2);
 assert.doesNotMatch(transfer,/allowOwnPreparedReconnect/);assert.equal(store.split('allowOwnPreparedReconnect').length-1,2);
});
