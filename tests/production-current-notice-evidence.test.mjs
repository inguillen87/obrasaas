import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {integratedCompanyCurrentShadowFixture,validateIntegratedCompanyCurrentNative} from '../scripts/lib/integrated-identity-current-ci-lineage.mjs';
import {PARTICIPANT_AUTO_OCR_NOTICE_VERSION} from '../src/lib/participant-analysis-consent.mjs';

// Synthetic metadata shadow: no PostgreSQL, browser or personal data.
const root=new URL('../',import.meta.url),readSource=file=>{try{return Buffer.from(readFileSync(new URL(file,root),'utf8').replaceAll('\r\n','\n'));}catch{return null;}};
const contract=JSON.parse(readSource('.github/workspace-acceptance-contract.json'));
const denied={code:'INTEGRATED_IDENTITY_CURRENT_CI_LINEAGE_REJECTED'};
const proof=()=>({currentImageNative:integratedCompanyCurrentShadowFixture(contract,readSource)});
const row=value=>value.currentImageNative.cases.find(item=>Object.hasOwn(item,'ocrNoticeVersion'));

test('the corporate evidence must carry the notice currently offered to people',()=>{
 const current=proof();assert.equal(row(current).ocrNoticeVersion,PARTICIPANT_AUTO_OCR_NOTICE_VERSION);
 assert.equal(validateIntegratedCompanyCurrentNative(current,contract,readSource).cases,17);
 for(const version of ['participant-external-ocr-v2','participant-external-ocr-v99',null]){const stale=proof();row(stale).ocrNoticeVersion=version;assert.throws(()=>validateIntegratedCompanyCurrentNative(stale,contract,readSource),denied);}
});
test('a missing consent source cannot supply the expected notice',()=>{
 assert.throws(()=>integratedCompanyCurrentShadowFixture(contract,file=>file==='src/lib/participant-analysis-consent.mjs'?null:readSource(file)),denied);
});
test('the contract pins the dependency lock that is actually committed',()=>{
 assert.equal(contract.packageLockSha256,createHash('sha256').update(readSource('package-lock.json')).digest('hex'));
 assert.equal(contract.requirementsSha256,createHash('sha256').update(readSource('requirements.txt')).digest('hex'));
});
