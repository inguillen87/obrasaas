import {restorePilotCompletionPreviousProofSpec as pilotPriorProof,restorePilotCompletionPreviousContract as pilotPriorContract,restorePilotCompletionPreviousSourceText as pilotPriorText} from '../scripts/lib/plan-budget-current-ci-lineage.mjs';
import {restorePilotCompletionPreviousSourceSet,restoreOwnRuntimeDiagnosticPreviousContract,planBudgetCurrentSourcePin,restorePlanBudgetPreviousContract,restorePlanBudgetSourceSet,verifyPlanBudgetCurrentSources} from '../scripts/lib/plan-budget-current-ci-lineage.mjs';
import {restoreWorksiteLiveHoursSourceSet,worksiteLiveHoursPreviousSourcePin,worksiteLiveHoursCurrentSourcePin} from '../scripts/lib/worksite-live-hours-current-ci-lineage.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {restoreHomeDecisionsPreviousContract,homeDecisionsCurrentSourcePin,CUSTOMER_PHONE_SELECTION_CURRENT_REVISION as phoneExpected} from '../scripts/lib/home-decisions-current-ci-lineage.mjs';
import {EXISTING_API_PLAN_CURRENT_REVISION as expected,EXISTING_API_PLAN_CURRENT_SECTION as key,restoreExistingApiPlanPreviousContract,existingApiPlanCurrentSourcePin,existingApiPlanValidationFiles,verifyExistingApiPlanCurrentSources,restoreExistingApiPlanSourceSet,existingApiPlanProofSourceAdditions,existingApiPlanCurrentNativeSourceFiles,validateExistingApiPlanNativeProof} from '../scripts/lib/meta-existing-api-plan-current-ci-lineage.mjs';
import {verifyMaterialReviewCurrentSources,restoreMaterialReviewPreviousContract} from '../scripts/lib/material-review-current-ci-lineage.mjs';
import {whatsappFieldCompanyNativeSourceFiles,verifyWhatsappFieldContinuityCurrentSources} from '../scripts/lib/whatsapp-field-continuity-current-ci-lineage.mjs';
import {currentProducerSourceFiles} from '../.github/scripts/verify-workspace-ci-parallelization.mjs';
const read=file=>existsSync(file)?readFileSync(file):null;
const current=()=>JSON.parse(read('.github/workspace-acceptance-contract.json'));
// Decoder shadow only: the actual current producer requires all57 controls.
const syncFenceNativeShadow=historical=>({checks:[...historical,...["native-sync-membership-changed-after-reservation-denies-POST-and-keeps-nonreplayable-receipt","native-sync-token-changed-after-reservation-denies-POST-and-keeps-nonreplayable-receipt","native-sync-lease-changed-after-reservation-denies-POST-and-keeps-nonreplayable-receipt","native-six-second-signed-callback-timeout-during-eight-second-accepted-sync-re-delivers-durably-and-idempotently-with-one-POST","native-six-second-signed-callback-timeout-during-eight-second-lost-sync-response-preserves-uncertainty-and-re-delivers-without-repeated-POST"]],slowSyncCallbackTimings:['accepted','response-lost'].map(variant=>({variant,firstCallbackStatus:503,retryStatus:200,firstCallbackElapsedMs:6000,postElapsedMs:8000,posts:1,reDeliveredSameSignedBytes:true,realProviderCalls:0}))});
const sha=value=>createHash('sha256').update(value).digest('hex');
const serialize=value=>JSON.stringify(value,null,2)+'\n';
const denied=run=>assert.throws(run,{code:'EXISTING_API_PLAN_CURRENT_CI_LINEAGE_REJECTED'});
const deniedMetadata=edit=>{const contract=current(),historical=restorePlanBudgetPreviousContract(contract);edit(historical);denied(()=>restoreExistingApiPlanPreviousContract(historical));edit(contract);denied(()=>restoreExistingApiPlanPreviousContract(contract));};


// Only an exact compiled current proof may enter the inherited metadata oracle.
// RAW producer/source closure validation continues to use the unmodified proof.
// Capture the exact compiled mapping before any negative mutation. The same
// physical row stays addressable after tampering, so the validator rejects it.
const currentProofIds=new Map(current().extension.proofs.map(proof=>[pilotPriorProof(proof).id,proof.id]));
function currentProofByHistoricalId(contract,id){const proof=contract.extension.proofs.find(row=>row.id===id)||contract.extension.proofs.find(row=>row.id===currentProofIds.get(id));assert.ok(proof,'Exact current proof for historical id '+id);return proof;}
const historicalProof=(contract,id)=>pilotPriorProof(currentProofByHistoricalId(contract,id));

test('API plan revision restores the whole published material contract and every inherited proof',()=>{
 const actual=current(),actualBefore=serialize(actual),contract=restoreOwnRuntimeDiagnosticPreviousContract(actual,read),before=serialize(contract),publishedHomePredecessor=restoreHomeDecisionsPreviousContract(contract),previous=restoreExistingApiPlanPreviousContract(contract);
 assert.equal(sha(serialize(previous)),expected.previousContractSha256);assert.equal(expected.predecessorCommit,'5d0c4303cbced786f2ec8a0a10edaa72b3aff02d');assert.equal(Object.hasOwn(previous,key),false);assert.equal(serialize(actual),actualBefore);assert.equal(serialize(contract),before);
 assert.deepEqual(previous.materialReviewCurrentRevision,contract.materialReviewCurrentRevision);
 for(const name of ['blocks','lanes','artifactPatterns','evidenceProducers','whatsappFieldContinuityCurrentRevision'])assert.deepEqual(previous[name],publishedHomePredecessor[name]);
 const focusedProducer=value=>value.evidenceProducers.find(row=>row.producer==='scripts/verify-focused-workspace-ci.mjs');// Project only the authenticated outer pin for the historical assertion; read current source bytes below.
 assert.equal(worksiteLiveHoursPreviousSourcePin(contract,{path:'scripts/verify-focused-workspace-ci.mjs',sha256:focusedProducer(contract).producerSha256}),'48650c362bfc0b9d8fd49976fbc4ae1a124776167c60ba08f60d2b163ee94e24');assert.equal(focusedProducer(contract).producerSha256,'532e37e994540a6fecd8c70d067730cddec4a66403686113cef4087828c2229c');assert.equal(worksiteLiveHoursCurrentSourcePin(contract,{path:'scripts/verify-focused-workspace-ci.mjs',sha256:'48650c362bfc0b9d8fd49976fbc4ae1a124776167c60ba08f60d2b163ee94e24'}),'532e37e994540a6fecd8c70d067730cddec4a66403686113cef4087828c2229c');// RAW current authority and the exact pre-Pilot proof belong to different frames.
  const focusedPath='scripts/verify-focused-workspace-ci.mjs',focusedRaw=read(focusedPath).toString('utf8').replaceAll('\r\n','\n'),focusedHistorical=historicalProof(actual,'focused-workspace-ui');
  assert.equal(sha(focusedRaw),planBudgetCurrentSourcePin(actual,{path:focusedPath,sha256:focusedProducer(contract).producerSha256}));
  assert.equal(sha(pilotPriorText(actual,focusedPath,focusedRaw)),focusedHistorical.producerSha256);
  assert.throws(()=>pilotPriorText(actual,focusedPath,focusedRaw+'\n'),{code:'PLAN_BUDGET_CURRENT_CI_LINEAGE_REJECTED',reason:'PILOT_SOURCE_TEXT_CURRENT'});
  const currentFocused=currentProofByHistoricalId(actual,'focused-workspace-ui');assert.equal(actual.evidenceProducers.find(row=>row.path===currentFocused.path).producerSha256,currentFocused.producerSha256);assert.equal(sha(read(currentFocused.producer).toString('utf8').replaceAll('\r\n','\n')),currentFocused.producerSha256);assert.equal(focusedProducer(publishedHomePredecessor).producerSha256,'a4eb59cb781eeb9578e46ffcdec21833cce1ba79eb9f99e3543fda799dfc62f4');
 assert.equal(sha(serialize(restoreMaterialReviewPreviousContract(contract))),'1bb5e262dac06377590ea983a9c800163726cb6510ae0fbbbdca17309253c6af');
});

test('exact current source bytes authenticate the new layer without claiming provider or human acceptance',()=>{
 const contract=current(),result=verifyExistingApiPlanCurrentSources(contract,read);assert.equal(result.completePreviousContractRestored,true);assert.equal(result.nativeOrBrowserAcceptance,false);
 for(const file of existingApiPlanValidationFiles(contract)){denied(()=>verifyExistingApiPlanCurrentSources(contract,path=>path===file?null:read(path)));denied(()=>verifyExistingApiPlanCurrentSources(contract,path=>path===file?Buffer.from('foreign bytes'):read(path)));}
 assert.equal(verifyMaterialReviewCurrentSources(contract,read).nativeOrBrowserAcceptance,false);assert.equal(verifyWhatsappFieldContinuityCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
});

test('only exact authenticated predecessor and current pins advance',()=>{
 const contract=current();for(const row of [...expected.reviewedSourceChanges,...expected.validationDeltas]){
  for(const pin of [row.previousSha256,row.currentSha256])assert.equal(existingApiPlanCurrentSourcePin(contract,{path:row.path,sha256:pin}),homeDecisionsCurrentSourcePin(contract,{path:row.path,sha256:row.currentSha256}));
  denied(()=>existingApiPlanCurrentSourcePin(contract,{path:row.path,sha256:'0'.repeat(64)}));
 }
});

test('actual producer closures grow only by their exact reviewed dependencies',()=>{
 const full=current(),contract=restoreHomeDecisionsPreviousContract(full),previous=restoreExistingApiPlanPreviousContract(contract);
 for(const spec of contract.extension.proofs){
  const actual=currentProofByHistoricalId(full,spec.id);assert.deepEqual(currentProducerSourceFiles(actual,process.cwd()),actual.sourceFiles,'Actual current source closure '+spec.id);
  const delta=expected.proofSourceDeltas.find(row=>row.id===spec.id),prior=previous.extension.proofs.find(row=>row.id===spec.id);assert.deepEqual(spec.checkNames,prior.checkNames);assert.equal(spec.producerSha256,prior.producerSha256);
  if(!delta){assert.deepEqual(spec.sourceFiles,prior.sourceFiles);continue;}
  assert.deepEqual(restoreExistingApiPlanSourceSet(delta.family,spec.sourceFiles,contract),prior.sourceFiles);assert.deepEqual(existingApiPlanProofSourceAdditions(spec),delta.additions);assert.deepEqual(existingApiPlanProofSourceAdditions(prior),[]);
 }
});

test('source-set negatives reject omission duplicate old-set-as-current reverse order and same-count foreign paths',()=>{
 const actual=current(),contract=pilotPriorContract(actual,read),previous=restoreExistingApiPlanPreviousContract(contract);
 for(const delta of expected.proofSourceDeltas){
  const spec=currentProofByHistoricalId(contract,delta.id),prior=previous.extension.proofs.find(row=>row.id===delta.id),files=spec.sourceFiles;
  for(const changed of [files.slice(1),[...files,files[0]].sort(),[...files].reverse(),files.map((file,index)=>index===0?'src/lib/foreign-same-count.mjs':file).sort(),prior.sourceFiles])denied(()=>restoreExistingApiPlanSourceSet(delta.family,changed,contract));
  denied(()=>existingApiPlanProofSourceAdditions({...spec,sourceFiles:files.map((file,index)=>index===0?'src/lib/foreign-same-count.mjs':file).sort()}));
 }
});

test('COMPANY gains only the new server module while every historical native matrix remains intact',()=>{
 const contract=current(),families=contract.whatsappFieldContinuityCurrentRevision.native.families;
 const company=existingApiPlanCurrentNativeSourceFiles(contract,'COMPANY',families.COMPANY.sourceFiles);assert.equal(company.length,236);assert.deepEqual(company.filter(file=>!families.COMPANY.sourceFiles.includes(file)),['src/lib/meta-existing-api-plan.mjs']);
 assert.deepEqual(existingApiPlanCurrentNativeSourceFiles(contract,'OWN',families.OWN.sourceFiles),families.OWN.sourceFiles);assert.equal(families.OWN.sourceFiles.length,139);
 const scan=directory=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?scan(directory+'/'+entry.name):[directory+'/'+entry.name]),budgetCompany=whatsappFieldCompanyNativeSourceFiles(read,scan('src/lib').sort()),currentBefore=JSON.stringify(budgetCompany);
 assert.equal(verifyPlanBudgetCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
 const ownBase=restoreOwnRuntimeDiagnosticPreviousContract(contract,read),ownBaseCompany=ownBase.extension.proofs.find(row=>row.kind==='PG_COMPANY_KYC').sourceFiles,actualSpec=contract.extension.proofs.find(row=>row.kind==='PG_COMPANY_KYC'),ownNativeAdditions=['src/lib/field-execution-policy.mjs','src/lib/field-execution-store.mjs','src/lib/meta-field-execution-conversation.mjs'];
 const git67Company=[...ownBaseCompany,...ownNativeAdditions].sort(),kycNativeAdditions=["scripts/lib/synthetic-capture-quality.mjs","src/lib/capture-quality-gate.mjs","src/lib/capture-quality-policy.mjs","src/lib/participant-facial-attempt.mjs","src/lib/participant-facial-policy.mjs","src/lib/participant-facial-precommit.mjs","src/lib/private-capture-quality.mjs","tests/fixtures/meta-kyc-challenge-legacy-v2.mjs"];
 // Git67 retains its exact241 sources; the actual current emitter adds only the eight KYC dependencies.
 assert.equal(ownBaseCompany.length,238);assert.equal(git67Company.length,241);assert.equal(sha(JSON.stringify(git67Company)),'7098650c879371079699ad1080a85248c58cce1e57db88de0da007ecbd2cbe10');
 assert.deepEqual(budgetCompany,actualSpec.sourceFiles);const pilotPreviousCompany=restorePilotCompletionPreviousSourceSet(contract,'PG_COMPANY_KYC',budgetCompany);assert.deepEqual(pilotPreviousCompany,[...git67Company,...kycNativeAdditions].sort());assert.equal(pilotPreviousCompany.length,249);assert.equal(sha(JSON.stringify(pilotPreviousCompany)),'39b19d0d4c70a203aef3c7343d231f05a8db9190a413786ce151105356d00f25');
 for (const file of ownNativeAdditions) {
  const row = contract.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(change => change.path === file);
  assert.equal(row.status, 'ADDED');
  assert.equal(row.previousSha256, null);
  assert.equal(row.previousBytes, 0);
  const currentText = read(file).toString('utf8').replaceAll('\r\n', '\n');
  assert.equal(sha(currentText), planBudgetCurrentSourcePin(contract, {path: file, sha256: row.currentSha256}), file);
  assert.equal(sha(pilotPriorText(contract, file, currentText)), row.currentSha256, file);
 }
 for (const file of kycNativeAdditions) {
  const row = contract.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(value=>value.path===file);
  assert.equal(row.status, 'ADDED');
  assert.equal(row.previousSha256, null);
  assert.equal(row.previousBytes, 0);
  const checkout = read(file).toString('utf8').replaceAll('\r\n', '\n');
  const historicalText = pilotPriorText(contract, file, checkout);
  assert.equal(sha(historicalText), row.currentSha256, file);
 }
 const missingKycFile='scripts/lib/synthetic-capture-quality.mjs';assert.throws(()=>whatsappFieldCompanyNativeSourceFiles(file=>file===missingKycFile?null:read(file),scan('src/lib').sort()),error=>error?.code==='WHATSAPP_FIELD_CONTINUITY_CURRENT_CI_LINEAGE_REJECTED'&&error.message==='Actual current COMPANY source required: '+missingKycFile);
 const actualCompany=restorePlanBudgetSourceSet(contract,'PG_COMPANY_KYC',budgetCompany);assert.deepEqual(ownBaseCompany,[...actualCompany,'src/lib/plan-budget-source.mjs'].sort());assert.deepEqual(restoreWorksiteLiveHoursSourceSet(contract,'PG_COMPANY_KYC',actualCompany),company);assert.equal(actualCompany.length,237);assert.deepEqual(actualCompany,[...company,'src/lib/field-hours-report.mjs'].sort());assert.equal(JSON.stringify(budgetCompany),currentBefore);
 for(const changed of [families.COMPANY.sourceFiles.slice(1),[...families.COMPANY.sourceFiles,families.COMPANY.sourceFiles[0]],company])denied(()=>existingApiPlanCurrentNativeSourceFiles(contract,'COMPANY',changed));
});

test('the local native proof requires all 38 historical and three additive observations without acceptance claims',()=>{
 const contract=current(),proof={status:'PASS',environment:'local-disposable-postgresql17',...syncFenceNativeShadow([...expected.native.currentCheckNames,...phoneExpected.native.addedCheckNames]),realProviderCalls:0,physicalNumberTested:false,productionDataTouched:false};
 assert.equal(expected.native.previousCheckNames.length,38);assert.equal(expected.native.addedCheckNames.length,3);assert.deepEqual(expected.native.currentCheckNames.filter(name=>!expected.native.addedCheckNames.includes(name)),expected.native.previousCheckNames);assert.equal(expected.native.currentCheckNames.length,41);assert.equal(proof.checks.length,57);denied(()=>validateExistingApiPlanNativeProof({...proof,checks:proof.checks.slice(0,52)},contract,read));
 assert.deepEqual(validateExistingApiPlanNativeProof(proof,contract,read),{version:1,status:'PASS',historicalChecksPreserved:38,addedChecks:3,nativeOrBrowserAcceptance:false});
 for(const patch of [{checks:expected.native.currentCheckNames},{checks:proof.checks.slice(1)},{checks:[...proof.checks,proof.checks[0]]},{realProviderCalls:1},{physicalNumberTested:true},{productionDataTouched:true}])denied(()=>validateExistingApiPlanNativeProof({...proof,...patch},contract,read));
});

test('contract declarations and historical fields cannot be altered or resealed by callers',()=>{
 assert.throws(()=>expected.proofSourceDeltas[0].additions.push('src/lib/foreign.mjs'),TypeError);assert.throws(()=>{expected.reviewedSourceChanges[0].currentSha256='0'.repeat(64);},TypeError);
 for(const change of [c=>c[key].reviewedSourceChanges.pop(),c=>c[key].addedSources.pop(),c=>c[key].nativeOrBrowserAcceptance=true,c=>c[key].previousContractSha256='0'.repeat(64),c=>c[key].unreviewed=true,c=>c.blocks[0].step.run+='\ntrue',c=>c.extension.proofs[0].sourceFiles.pop(),c=>c[key].validationSources[0].path='scripts/foreign.mjs']){deniedMetadata(change);}
});
