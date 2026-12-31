import test from 'node:test';
import assert from 'node:assert/strict';
import {organizationUsageOfferTargets} from '../scripts/verify-organization-usage-ci.mjs';

// Synthetic records only: the shape the browser producer writes for each responsive width.
const radio={tag:'LABEL',label:'radio',height:44,width:80},button={tag:'BUTTON',label:'button',height:44,width:80};
const record=(radios,referenceOffers)=>({targets:[...Array.from({length:radios},()=>({...radio})),button,button],...(referenceOffers===undefined?{}:{referenceOffers})});

test('two selectable offers are accepted only without non-selectable references',()=>{
 assert.equal(organizationUsageOfferTargets(record(2,0)),true);
 assert.equal(organizationUsageOfferTargets(record(2)),true);
 assert.equal(organizationUsageOfferTargets(record(2,2)),false);
 assert.equal(organizationUsageOfferTargets(record(2,1)),false);
});
test('pending terms show exactly two references and no selectable offer',()=>{
 assert.equal(organizationUsageOfferTargets(record(0,2)),true);
 assert.equal(organizationUsageOfferTargets(record(0,0)),false);
 assert.equal(organizationUsageOfferTargets(record(0)),false);
 assert.equal(organizationUsageOfferTargets(record(0,1)),false);
 assert.equal(organizationUsageOfferTargets(record(0,3)),false);
});
test('a partial or malformed offer set is never accepted',()=>{
 assert.equal(organizationUsageOfferTargets(record(1,1)),false);
 assert.equal(organizationUsageOfferTargets(record(1,0)),false);
 assert.equal(organizationUsageOfferTargets(record(3,0)),false);
 assert.equal(organizationUsageOfferTargets({referenceOffers:2}),false);
 assert.equal(organizationUsageOfferTargets(null),false);
 assert.equal(organizationUsageOfferTargets({targets:[{...radio,tag:'INPUT'},{...radio,tag:'INPUT'},button],referenceOffers:0}),false);
});
