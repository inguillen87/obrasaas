import test from 'node:test';
import assert from 'node:assert/strict';
import {createSyntheticCurrent85Fixture} from './fixtures/focused-workspace-current85-fixture.mjs';

// Synthetic unit model only: no browser, CI evidence, network or real data.
const ALERTS='/api/identity/daily-alerts';
const denied=error=>error?.code==='CURRENT85_EVIDENCE_REJECTED'||error?.code==='CURRENT85_CI_REJECTED';
const fact=(row,projectId='project-a')=>({width:row.width,role:row.role,mode:row.mode,path:ALERTS,method:'GET',projectId});
const fixture=()=>createSyntheticCurrent85Fixture();
const homeRow=(f,mode)=>f.raw.requests.find(row=>row.mode===mode&&row.path==='/api/identity/operations-status');
function rejected(mutate){const f=fixture();mutate(f);f.synchronizeRaw();assert.throws(()=>f.validate(),denied);}

test('the alerts route is taken from the actual Home source',()=>{
 assert.equal(fixture().source.homeAlertsReadEndpoint,ALERTS);
});
test('a mounted Home may read its own daily alerts without changing the frozen history',()=>{
 const f=fixture(),before=f.validate();
 for(const row of f.raw.requests.filter(item=>item.mode==='navigation'&&item.path==='/api/identity/operations-status'))f.raw.requests.push(fact(row));
 for(const mode of ['home-normal','home-director','home-retry','home-late'])f.raw.requests.push(fact(homeRow(f,mode)));
 f.synchronizeRaw();const after=f.validate();
 assert.equal(after.status,'PASS');assert.ok(after.observedRequestCount>before.observedRequestCount);
 assert.equal(after.homeOperationsStatusReads,32);assert.equal(after.legacy59Projection.selectedRequestCount,406);
 assert.deepEqual(after.legacy59Projection.selectedRequestIndices,before.legacy59Projection.selectedRequestIndices);
 assert.equal(after.legacy59Projection.navigationHomeObservedReads,before.legacy59Projection.navigationHomeObservedReads);
});
test('alerts cannot be read for another project',()=>rejected(f=>{f.raw.requests.push(fact(homeRow(f,'home-normal'),'foreign-project'));}));
test('alerts cannot be read without a selected project',()=>rejected(f=>{f.raw.requests.push(fact(homeRow(f,'home-normal'),null));}));
test('alerts cannot be a business command',()=>rejected(f=>{f.raw.requests.push({...fact(homeRow(f,'home-normal')),method:'POST'});}));
test('identity cases never read alerts',()=>rejected(f=>{const row=f.raw.requests.find(item=>item.mode.startsWith('identity-'));f.raw.requests.push(fact(row));}));
test('alerts cannot replace a frozen historical request',()=>rejected(f=>{const row=f.raw.requests.find(item=>!item.mode.startsWith('home-')&&!item.mode.startsWith('identity-')&&item.mode!=='navigation'&&item.method==='GET');row.path=ALERTS;row.projectId='project-a';}));
test('a Home case never reads alerts more often than its decisions',()=>rejected(f=>{const row=homeRow(f,'home-normal'),reads=f.raw.requests.filter(item=>item.width===row.width&&item.role===row.role&&item.mode===row.mode&&item.path==='/api/identity/operations-status').length;for(let index=0;index<=reads;index++)f.raw.requests.push(fact(row));}));
test('the initial navigation Home never reads alerts more often than its decisions',()=>rejected(f=>{const rows=f.raw.requests.filter(item=>item.mode==='navigation'&&item.path==='/api/identity/operations-status'&&item.width===390);for(let index=0;index<=rows.length;index++)f.raw.requests.push(fact(rows[0]));}));
