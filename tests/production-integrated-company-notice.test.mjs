import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {integratedCompanyCurrentShadowFixture,validateIntegratedCompanyCurrentNative} from '../scripts/lib/integrated-identity-current-ci-lineage.mjs';
import {PARTICIPANT_AUTO_OCR_NOTICE_VERSION} from '../src/lib/participant-analysis-consent.mjs';

const reader=file=>existsSync(file)?readFileSync(file):null,contract=()=>JSON.parse(reader('.github/workspace-acceptance-contract.json'));
const noticed=proof=>proof.currentImageNative.cases.filter(row=>Object.hasOwn(row,'ocrNoticeVersion'));

test('CURRENT company evidence must carry the notice the product sends today and no other',()=>{
 const actual=contract(),proof={currentImageNative:integratedCompanyCurrentShadowFixture(actual,reader)};
 assert.equal(noticed(proof).length,1);assert.equal(noticed(proof)[0].ocrNoticeVersion,PARTICIPANT_AUTO_OCR_NOTICE_VERSION);
 assert.equal(validateIntegratedCompanyCurrentNative(proof,actual,reader).cases,17);
 for(const version of ['participant-external-ocr-v1','participant-external-ocr-v2','participant-external-ocr-v4',null]){
  const changed=structuredClone(proof);noticed(changed)[0].ocrNoticeVersion=version;
  assert.throws(()=>validateIntegratedCompanyCurrentNative(changed,actual,reader),{code:'INTEGRATED_IDENTITY_CURRENT_CI_LINEAGE_REJECTED'});
 }
});
