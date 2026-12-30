import test from 'node:test';
import assert from 'node:assert/strict';
import {ownCompanyDirectRenewalProven} from '../src/lib/meta-own-company-templates.mjs';

const grant={grantDigest:'a'.repeat(64),validUntil:'2026-12-17T03:00:00.000Z',origin:{channelRevision:4}};
const renewed=to=>({grantDigest:'b'.repeat(64),issuedAt:'2026-12-29T23:00:00.000Z',origin:{channelRevision:to}});
const activation=(revision,digest)=>({action:'ACTIVATE_OWN_NUMBER',channel:{revision},runtimeGrant:{grantDigest:digest}});
const suspend=(revision,revokedAt='2026-12-29T21:00:00.000Z')=>({action:'SUSPEND',channel:{revision},runtimeRevocation:{revokedAt}});
const connect=(revision,replacement=false)=>({action:'CONNECT_OWN_NUMBER',channel:{revision},replacement});
const history=(to,...middle)=>[activation(4,grant.grantDigest),...middle,activation(to,'b'.repeat(64))];

test('a single suspension and reconnection proves a direct renewal',()=>{
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(8),history(8,suspend(7),connect(8))),true);
});
test('a reconnection repeated before the only new activation is the same renewal',()=>{
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(9),history(9,suspend(7),connect(8),connect(9))),true);
});
test('a replacement, a gap, an extra activation or an early revocation is not a direct renewal',()=>{
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(9),history(9,suspend(7),connect(8,true),connect(9))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(10),history(10,suspend(7),connect(8),connect(10))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(9),history(9,suspend(7),connect(8))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(9),[activation(4,grant.grantDigest),suspend(7),connect(8),activation(8,'c'.repeat(64)),connect(9),activation(9,'b'.repeat(64))]),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(8),history(8,suspend(7,'2026-12-16T00:00:00.000Z'),connect(8))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(8),history(8,suspend(6),suspend(7),connect(8))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(8),history(8,connect(8))),false);
 assert.equal(ownCompanyDirectRenewalProven(grant,renewed(12),history(12,suspend(7),connect(8),connect(9),connect(10),connect(11),connect(12))),false);
});
