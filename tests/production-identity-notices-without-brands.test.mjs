import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../src/lib/workspace-policy.mjs';
import {PARTICIPANT_AUTO_OCR_NOTICE,PARTICIPANT_AUTO_OCR_NOTICE_VERSION,PARTICIPANT_AUTO_OCR_NOTICE_V2,PARTICIPANT_AUTO_OCR_NOTICE_V2_VERSION,participantOcrNotice,participantAnalysisConsent} from '../src/lib/participant-analysis-consent.mjs';
import {PARTICIPANT_DOCUMENT_BACK_NOTICE,PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256,PARTICIPANT_DOCUMENT_BACK_NOTICE_V1_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_V1_SHA256,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_SHA256,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_VERSION,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_SHA256,participantKycDocumentBackReceipt} from '../src/lib/participant-kyc-image-set.mjs';
import {PARTICIPANT_IDENTITY_NOTICE_VERSIONS,participantIdentityNotice} from '../src/lib/participant-kyc-notice-links.mjs';
import {RESOURCE_USAGE_STAGES} from '../src/lib/organization-resource-usage-policy.mjs';

const brands=/OpenAI|Anthropic|Claude|Hugging\s*Face|GPT/i;

test('the notices offered for new identity presentations name no provider',()=>{
 for(const text of [PARTICIPANT_AUTO_OCR_NOTICE,PARTICIPANT_DOCUMENT_BACK_NOTICE,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE])assert.doesNotMatch(text,brands);
 assert.equal(PARTICIPANT_AUTO_OCR_NOTICE_VERSION,'participant-external-ocr-v3');assert.equal(PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,'participant-kyc-document-back-v2');assert.equal(PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_VERSION,'participant-kyc-document-back-whatsapp-v2');
 assert.equal(participantOcrNotice(PARTICIPANT_AUTO_OCR_NOTICE_VERSION).automatic,true);assert.ok(RESOURCE_USAGE_STAGES.IDENTITY_OPENAI_OCR.consents.includes(PARTICIPANT_AUTO_OCR_NOTICE_VERSION));
 // El índice público lista sólo avisos vigentes.
 assert.ok(PARTICIPANT_IDENTITY_NOTICE_VERSIONS.includes(PARTICIPANT_AUTO_OCR_NOTICE_VERSION));assert.equal(PARTICIPANT_IDENTITY_NOTICE_VERSIONS.includes(PARTICIPANT_AUTO_OCR_NOTICE_V2_VERSION),false);assert.equal(PARTICIPANT_IDENTITY_NOTICE_VERSIONS.includes(PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_VERSION),false);
});

test('authorizations already recorded with the previous wording stay valid and keep their exact text',()=>{
 const v2=participantOcrNotice(PARTICIPANT_AUTO_OCR_NOTICE_V2_VERSION);
 assert.equal(v2.text,PARTICIPANT_AUTO_OCR_NOTICE_V2);assert.equal(v2.sha256,digest(PARTICIPANT_AUTO_OCR_NOTICE_V2));assert.equal(v2.automatic,true);assert.notEqual(v2.sha256,participantOcrNotice(PARTICIPANT_AUTO_OCR_NOTICE_VERSION).sha256);
 assert.equal(participantAnalysisConsent({ocrConsent:{allowed:true,noticeVersion:PARTICIPANT_AUTO_OCR_NOTICE_V2_VERSION,noticeSha256:v2.sha256}},'ocr',{automaticOnly:true}),true);
 // Una versión nunca se combina con la huella de otra redacción.
 assert.equal(participantAnalysisConsent({ocrConsent:{allowed:true,noticeVersion:PARTICIPANT_AUTO_OCR_NOTICE_VERSION,noticeSha256:v2.sha256}},'ocr'),false);
 assert.equal(participantIdentityNotice(PARTICIPANT_AUTO_OCR_NOTICE_V2_VERSION).text,PARTICIPANT_AUTO_OCR_NOTICE_V2);assert.equal(participantIdentityNotice(PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_VERSION).sha256,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_SHA256);
 const receipt=(version,sha256)=>({version:1,kind:'KYC_SUBMITTED',submissionId:'submission-a',projectId:'project-a',contentHash:'a'.repeat(64),requestDigest:'b'.repeat(64),noticeVersion:'participant-kyc-v1',documentBackConsentRecorded:true,documentBackNoticeVersion:version,documentBackNoticeSha256:sha256});
 assert.equal(participantKycDocumentBackReceipt(receipt(PARTICIPANT_DOCUMENT_BACK_NOTICE_V1_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_V1_SHA256)),true);
 assert.equal(participantKycDocumentBackReceipt(receipt(PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_SHA256)),true);
 assert.equal(participantKycDocumentBackReceipt(receipt(PARTICIPANT_DOCUMENT_BACK_NOTICE_VERSION,PARTICIPANT_DOCUMENT_BACK_NOTICE_V1_SHA256)),false);
 assert.equal(participantKycDocumentBackReceipt(receipt(PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_V1_VERSION,PARTICIPANT_WHATSAPP_DOCUMENT_BACK_NOTICE_SHA256)),false);
});

test('the browser accepts both wordings in its request and recovery validators',()=>{
 for(const file of ['workspace-session-request.mjs','workspace-recovery-journal.mjs']){const source=readFileSync(new URL('../src/app/(identity)/cuenta/'+file,import.meta.url),'utf8');for(const version of ['participant-external-ocr-v2','participant-external-ocr-v3','participant-kyc-document-back-v1','participant-kyc-document-back-v2'])assert.ok(source.includes("'"+version+"'"),file+' '+version);}
 const next=readFileSync(new URL('../src/app/(identity)/cuenta/participant-onboarding-next-step.mjs',import.meta.url),'utf8');for(const version of ['participant-kyc-document-back-v2','participant-kyc-document-back-whatsapp-v2'])assert.ok(next.includes("'"+version+"'"),version);
});
