import test from 'node:test';
import assert from 'node:assert/strict';
import {readOwnCompanyPolicy,ownCompanyPolicySourceDigest,OWN_PILOT_RUNTIME_LIMIT,OWN_PILOT_LOCAL_GRANT_MAX_MS,META_OWN_COMPANY_TTL_MS} from '../src/lib/meta-own-company-policy.mjs';
import {OBRASAAS_META_CHANNEL} from '../src/lib/meta-channel-binding.mjs';
const sourceHead='a'.repeat(40);
function environment(patch,issuedAt='2026-12-29T23:00:00.000Z'){
 const policy={version:1,sourceHead,organizationId:'org_synthetic',actorId:'actor_synthetic',clerkUserId:'user_Synthetic',clerkOrganizationId:'org_Synthetic',projectId:'project_synthetic',appId:OBRASAAS_META_CHANNEL.appId,businessId:'1000000001',wabaId:'1000000002',phoneNumberId:'1000000003',expectedPhoneE164:'+5491100000000',companyPhoneRevision:1,issuedAt,expiresAt:new Date(Date.parse(issuedAt)+META_OWN_COMPANY_TTL_MS).toISOString(),...patch};
 return {VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:sourceHead,NEXT_PUBLIC_META_APP_ID:OBRASAAS_META_CHANNEL.appId,OBRASAAS_META_OWN_COMPANY_RELEASE:'own-company-number-v1',OBRASAAS_META_OWN_COMPANY_POLICY:JSON.stringify(policy),OBRASAAS_META_OWN_COMPANY_POLICY_REVIEW_SHA256:ownCompanyPolicySourceDigest(policy,sourceHead)};
}
const now=Date.parse('2026-12-29T23:30:00.000Z');
test('el piloto de los fundadores se renueva hasta el 17/12/2027 y no más allá',()=>{
 assert.equal(OWN_PILOT_RUNTIME_LIMIT,'2027-12-18T02:59:00.000Z');assert.equal(OWN_PILOT_LOCAL_GRANT_MAX_MS,366*86400000);
 assert.equal(readOwnCompanyPolicy(environment({localGrantUntil:OWN_PILOT_RUNTIME_LIMIT}),now)?.localGrantUntil,OWN_PILOT_RUNTIME_LIMIT);
 assert.equal(readOwnCompanyPolicy(environment({localGrantUntil:'2027-12-18T02:59:00.001Z'}),now),null);
 assert.equal(readOwnCompanyPolicy(environment({localGrantUntil:'2028-01-01T00:00:00.000Z'}),now),null);
});
test('la ventana de instalación sigue siendo de cuatro horas y atada a la versión desplegada',()=>{
 assert.equal(META_OWN_COMPANY_TTL_MS,4*3600000);
 const valid=environment({localGrantUntil:OWN_PILOT_RUNTIME_LIMIT});
 assert.equal(readOwnCompanyPolicy(valid,now+META_OWN_COMPANY_TTL_MS),null);
 assert.equal(readOwnCompanyPolicy({...valid,VERCEL_GIT_COMMIT_SHA:'b'.repeat(40)},now),null);
 assert.equal(readOwnCompanyPolicy({...valid,OBRASAAS_META_OWN_COMPANY_POLICY_REVIEW_SHA256:'0'.repeat(64)},now),null);
 assert.equal(readOwnCompanyPolicy({...valid,VERCEL_ENV:'preview'},now),null);
 // El vencimiento local no puede ser anterior al cierre de la ventana de instalación.
 assert.equal(readOwnCompanyPolicy(environment({localGrantUntil:'2026-12-30T01:00:00.000Z'}),now),null);
});
