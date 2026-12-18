import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {platformAdminIds,isPlatformAdmin,platformProviderOf,platformPrices,summarizePlatformUsage,platformProviders,readPlatformUsage,PLATFORM_STAGE_LABELS} from '../src/app/api/_ai/platform-usage.mjs';
import {RESOURCE_USAGE_STAGES} from '../src/lib/organization-resource-usage-policy.mjs';

const admin='user_2abcDEF0123456789xyz';
test('only listed accounts are platform administrators',()=>{
 const environment={OBRASAAS_PLATFORM_ADMIN_USER_IDS:' '+admin+' , not-a-user,user_short,'};
 assert.deepEqual(platformAdminIds(environment),[admin]);assert.deepEqual(platformAdminIds({}),[]);
 assert.equal(isPlatformAdmin({authenticated:true,userId:admin},environment),true);
 for(const session of [null,{authenticated:false,userId:admin},{authenticated:true,userId:'user_2otherOTHER0123456789'},{authenticated:true}])assert.equal(isPlatformAdmin(session,environment),false);
 assert.equal(isPlatformAdmin({authenticated:true,userId:admin},{}),false);
});

test('the page refuses everyone else before reading any data and is never linked for clients',()=>{
 const page=readFileSync(new URL('../src/app/(identity)/cuenta/plataforma/page.js',import.meta.url),'utf8');
 assert.ok(page.indexOf('if (!isPlatformAdmin(session)) notFound();')>0);assert.ok(page.indexOf('if (!isPlatformAdmin(session)) notFound();')<page.indexOf('readPlatformUsage({'));
 for(const file of ['workspace-client.js','workspace-overview.js','company-usage-panel.js'])assert.equal(readFileSync(new URL('../src/app/(identity)/cuenta/'+file,import.meta.url),'utf8').includes('/cuenta/plataforma'),false);
});

test('usage is grouped by provider, function and company with optional cost',()=>{
 for(const stage of Object.keys(RESOURCE_USAGE_STAGES))assert.ok(PLATFORM_STAGE_LABELS[stage],stage);
 assert.equal(platformProviderOf('claude-sonnet-5-5'),'Anthropic (Claude)');assert.equal(platformProviderOf('gpt-4o-2024-08-06'),'OpenAI');assert.equal(platformProviderOf(''),'Sin medición');
 const rows=[{organizationId:'org-a',organization:'Constructora A',stage:'MATERIAL_STOCK_VISION',model:'gpt-4o-2024-08-06',state:'OBSERVED',calls:'4',inputTokens:'4000',outputTokens:'400',audioSeconds:'0',lastAt:'2026-12-17T12:00:00.000Z'},
  {organizationId:'org-a',organization:'Constructora A',stage:'DELIVERY_NOTE_VISION',model:'claude-sonnet-5-5',state:'OBSERVED',calls:'1',inputTokens:'1500',outputTokens:'200',audioSeconds:'0',lastAt:'2026-12-17T15:00:00.000Z'},
  {organizationId:'org-b',organization:'Constructora B',stage:'PLAN_OPENAI_EXTRACTION',model:'',state:'RESERVED',calls:'2',inputTokens:'0',outputTokens:'0',audioSeconds:'0',lastAt:'2026-12-16T10:00:00.000Z'}];
 const plain=summarizePlatformUsage(rows);
 assert.deepEqual({calls:plain.totals.calls,observed:plain.totals.observed,pending:plain.totals.pending,input:plain.totals.inputTokens,output:plain.totals.outputTokens},{calls:7,observed:5,pending:2,input:5500,output:600});
 assert.equal(plain.priced,false);assert.deepEqual(plain.byProvider.map(item=>item.label),['OpenAI','Anthropic (Claude)','Sin medición']);
 assert.deepEqual(plain.byOrganization.map(item=>[item.label,item.calls]),[['Constructora A',5],['Constructora B',2]]);assert.equal(plain.byOrganization[0].lastAt,'2026-12-17T15:00:00.000Z');
 const prices=platformPrices({AI_PRICES_USD_PER_MTOK:JSON.stringify({'gpt-4o':{input:2,output:10},'bad':{input:-1,output:1}})});
 assert.deepEqual(prices,[{prefix:'gpt-4o',input:2,output:10}]);assert.deepEqual(platformPrices({AI_PRICES_USD_PER_MTOK:'{'}),[]);
 const priced=summarizePlatformUsage(rows,prices);
 assert.equal(priced.priced,true);assert.equal(Number(priced.totals.costUsd.toFixed(6)),0.012);assert.equal(priced.totals.unpricedTokens,1700);
});

test('provider status reports only whether a key is loaded, never its value',()=>{
 const setup=platformProviders({OPENAI_API_KEY:'synthetic-secret-value',ANTHROPIC_API_KEY:'  '});
 assert.equal(JSON.stringify(setup).includes('synthetic-secret-value'),false);
 assert.equal(setup.providers.find(item=>item.id==='openai').configured,true);assert.equal(setup.providers.find(item=>item.id==='anthropic').configured,false);
 assert.deepEqual(setup.routes.find(route=>route.task==='delivery-note-photo').chain.map(step=>step.configured),[false,true]);
});

test('the cross-company read is read-only, bounded and fails closed',async()=>{
 const calls=[];const client={async query(sql,args){calls.push(String(sql).split('\n')[0].slice(0,60));if(String(sql).startsWith('SELECT a.'))return {rows:[{organizationId:'org-a',organization:'A',stage:'MATERIAL_STOCK_VISION',model:'gpt-4o',state:'OBSERVED',calls:'1',inputTokens:'10',outputTokens:'2',audioSeconds:'0',lastAt:'2026-12-17T12:00:00.000Z'}]};return {rows:[]};},release(){calls.push('release');}};
 const ok=await readPlatformUsage({connect:async()=>client,now:()=>new Date('2026-12-18T00:00:00.000Z'),environment:{}});
 assert.equal(ok.available,true);assert.equal(ok.since,'2026-11-18T00:00:00.000Z');assert.equal(ok.totals.calls,1);
 assert.equal(calls[0],'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');assert.equal(calls.at(-1),'release');assert.ok(calls.includes('COMMIT'));
 const failed=await readPlatformUsage({connect:async()=>({async query(sql){if(String(sql).startsWith('SELECT a.'))throw new Error('down');return {rows:[]};},release(){}}),environment:{}});
 assert.equal(failed.available,false);assert.equal(failed.totals.calls,0);
});

test('the platform page is served through the signed-identity boundary',async()=>{
 const {identityRoute}=await import('../src/lib/production-identity-config.mjs');
 assert.equal(identityRoute('/cuenta/plataforma'),true);assert.equal(identityRoute('/cuenta/plataforma/otra'),false);assert.equal(identityRoute('/cuenta/otra'),false);
});
