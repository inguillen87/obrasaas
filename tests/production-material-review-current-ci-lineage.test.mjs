import {restorePilotCompletionPreviousContract,restorePilotCompletionPreviousSourceText,restorePilotCompletionPreviousProofSpec,restorePilotCompletionPreviousSourceSet,verifyPlanBudgetCurrentSources,restoreOwnRuntimeDiagnosticPreviousContract,restoreOwnRuntimeDiagnosticPreviousSourceText,planBudgetCurrentSourcePin,restorePlanBudgetPreviousContract,restorePlanBudgetSourceSet} from '../scripts/lib/plan-budget-current-ci-lineage.mjs';
import {PLAN_PARTIDA_PREVIEW_CURRENT_SECTION,restorePlanPartidaPreviewSourceSet} from '../scripts/lib/plan-partida-preview-current-ci-lineage.mjs';
import {WORKSITE_LIVE_HOURS_CURRENT_SECTION,restoreWorksiteLiveHoursSourceSet,worksiteLiveHoursPreviousSourcePin,worksiteLiveHoursCurrentSourcePin} from '../scripts/lib/worksite-live-hours-current-ci-lineage.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from '@babel/parser';
import {MATERIAL_REVIEW_CURRENT_REVISION as expected,MATERIAL_REVIEW_CURRENT_SECTION as key,restoreMaterialReviewPreviousContract,restoreMaterialReviewSourceSet,materialReviewProofSourceAdditions,materialReviewCurrentSourcePin,materialReviewValidationFiles,verifyMaterialReviewCurrentSources,materialReviewUnchangedSurface} from '../scripts/lib/material-review-current-ci-lineage.mjs';
import {verifyWhatsappFieldContinuityCurrentSources,whatsappFieldContinuityCurrentSourcePin} from '../scripts/lib/whatsapp-field-continuity-current-ci-lineage.mjs';
import {restoreExistingApiPlanPreviousContract,existingApiPlanCurrentSourcePin} from '../scripts/lib/meta-existing-api-plan-current-ci-lineage.mjs';
import {currentProducerSourceFiles} from '../.github/scripts/verify-workspace-ci-parallelization.mjs';

const read=file=>existsSync(file)?readFileSync(file):null;
const current=()=>JSON.parse(read('.github/workspace-acceptance-contract.json'));
const sha=value=>createHash('sha256').update(value).digest('hex');
const serialize=value=>JSON.stringify(value,null,2)+'\n';
const denied=fn=>assert.throws(fn,{code:'MATERIAL_REVIEW_CURRENT_CI_LINEAGE_REJECTED'});

// Capture a whole-descriptor authenticated mapping before negative mutations.
// A physical current row is never replaced by a historical alias or smaller set.
const observedProofs=current().extension.proofs;
const currentProofIds=new Map(observedProofs.map(proof=>[restorePilotCompletionPreviousProofSpec(proof).id,proof.id]));
assert.equal(currentProofIds.size,observedProofs.length);
function physicalProofByHistoricalId(contract,id){
 const physicalId=contract.planBudgetCurrentRevision?.pilotCompletionAdvance?currentProofIds.get(id):id;
 assert.equal(typeof physicalId,'string');const rows=contract.extension.proofs.filter(row=>row.id===physicalId);assert.equal(rows.length,1,'Exactly one bound physical proof for '+id);return rows[0];
}
function historicalPilotBFrame(){
 const actual=current();assert.equal(verifyPlanBudgetCurrentSources(actual,read).nativeOrBrowserAcceptance,false);const previous=restorePilotCompletionPreviousContract(actual,read);assert.equal(sha(serialize(previous)),'4d813ad4f40496d1355b2820607d138d899ea51d336ab176c9fb2febe6ce9a00');
 const changes=new Map(actual.planBudgetCurrentRevision.pilotCompletionAdvance.sourceChanges.map(row=>[row.path,row]));
 const readSource=file=>{if(file==='.github/workspace-acceptance-contract.json')return Buffer.from(serialize(previous));if(changes.get(file)?.status==='ADDED')return null;const bytes=read(file);return bytes===null?null:Buffer.from(restorePilotCompletionPreviousSourceText(actual,file,bytes.toString('utf8')));};
 return{contract:previous,readSource};
}
function historicalPilotBContract(){return historicalPilotBFrame().contract;}


test('materials revision restores the whole published predecessor and preserves every historical proof',()=>{
 const actual=current(),actualBefore=serialize(actual),contract=restoreOwnRuntimeDiagnosticPreviousContract(actual,read),before=serialize(contract),publishedMaterialCurrent=restoreExistingApiPlanPreviousContract(contract),previous=restoreMaterialReviewPreviousContract(contract);
 assert.equal(sha(serialize(previous)),expected.previousContractSha256);
 assert.equal(expected.predecessorCommit,'3c853aa6baf900b123efb7cbdd95ea86508bdb8a');
 assert.equal(Object.hasOwn(previous,key),false);assert.equal(serialize(actual),actualBefore);assert.equal(serialize(contract),before);
 for(const name of ['blocks','lanes','evidenceProducers','artifactPatterns','planMeasurementCurrentLineage'])assert.deepEqual(previous[name],publishedMaterialCurrent[name]);
 const withoutCiPaths=value=>({...value,proofs:value.proofs.map(proof=>{const copy={...proof};delete copy.sourceFiles;return copy;})});
 assert.deepEqual(withoutCiPaths(previous.extension),withoutCiPaths(publishedMaterialCurrent.extension));
 const focusedProducer=value=>value.extension.proofs.find(row=>row.id==='focused-workspace-ui');// Project only the authenticated outer pin for the historical assertion; read current source bytes below.
 assert.equal(worksiteLiveHoursPreviousSourcePin(contract,{path:'scripts/verify-focused-workspace-ci.mjs',sha256:focusedProducer(contract).producerSha256}),'48650c362bfc0b9d8fd49976fbc4ae1a124776167c60ba08f60d2b163ee94e24');assert.equal(focusedProducer(contract).producerSha256,'532e37e994540a6fecd8c70d067730cddec4a66403686113cef4087828c2229c');assert.equal(worksiteLiveHoursCurrentSourcePin(contract,{path:'scripts/verify-focused-workspace-ci.mjs',sha256:'48650c362bfc0b9d8fd49976fbc4ae1a124776167c60ba08f60d2b163ee94e24'}),'532e37e994540a6fecd8c70d067730cddec4a66403686113cef4087828c2229c');assert.equal(sha(read('scripts/verify-focused-workspace-ci.mjs').toString('utf8').replaceAll('\r\n','\n')),planBudgetCurrentSourcePin(actual,{path:'scripts/verify-focused-workspace-ci.mjs',sha256:focusedProducer(contract).producerSha256}));const actualFocused=physicalProofByHistoricalId(actual,'focused-workspace-ui'),historicalFocused=focusedProducer(historicalPilotBContract());assert.deepEqual(restorePilotCompletionPreviousProofSpec(actualFocused),historicalFocused);assert.equal(sha(read(actualFocused.producer).toString('utf8').replaceAll('\r\n','\n')),actualFocused.producerSha256);assert.deepEqual(currentProducerSourceFiles(actualFocused,process.cwd()),actualFocused.sourceFiles);assert.equal(focusedProducer(publishedMaterialCurrent).producerSha256,'a4eb59cb781eeb9578e46ffcdec21833cce1ba79eb9f99e3543fda799dfc62f4');
 const {ciSourceFiles:priorCi,...priorPreanalysis}=previous.participantPreanalysisCurrentRevision,{ciSourceFiles:currentCi,...currentPreanalysis}=contract.participantPreanalysisCurrentRevision;
 assert.deepEqual(priorPreanalysis,currentPreanalysis);
 const actualProof=actual.extension.proofs.find(row=>row.id==='participant-kyc-preanalysis-postgres'),ownBaseProof=contract.extension.proofs.find(row=>row.id===actualProof.id);assert.deepEqual(currentProducerSourceFiles(actualProof,process.cwd()),actualProof.sourceFiles);const ownNativeAdditions=['src/lib/field-execution-policy.mjs','src/lib/field-execution-store.mjs','src/lib/meta-field-execution-conversation.mjs'];
 for (const file of ownNativeAdditions) {
  const row = actual.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(change => change.path === file);
  assert.equal(row.status, 'ADDED');
  assert.equal(row.previousSha256, null);
  assert.equal(row.previousBytes, 0);
  const currentText = read(file).toString('utf8').replaceAll('\r\n', '\n');
  assert.equal(sha(currentText), planBudgetCurrentSourcePin(actual, {path: file, sha256: row.currentSha256}), file);
  assert.equal(sha(restorePilotCompletionPreviousSourceText(actual, file, currentText)), row.currentSha256, file);
 }
 const git67Preanalysis=[...ownBaseProof.sourceFiles,'src/app/(identity)/cuenta/kyc-camera-session.mjs',...ownNativeAdditions].sort(),captureNativeAdditions=["src/app/(identity)/cuenta/kyc-image-quality.mjs","src/lib/capture-quality-gate.mjs","src/lib/capture-quality-policy.mjs","src/lib/participant-facial-attempt.mjs","src/lib/participant-facial-policy.mjs","src/lib/participant-facial-precommit.mjs","src/lib/private-capture-quality.mjs"];
 // Keep the exact Git67 native/UI graph as a historical stage; collect current sources unchanged above.
 const pilotPreviousPreanalysisFiles=restorePilotCompletionPreviousSourceSet(actual,actualProof.kind,actualProof.sourceFiles);
 assert.equal(ownBaseProof.sourceFiles.length,246);assert.equal(git67Preanalysis.length,250);assert.equal(sha(JSON.stringify(git67Preanalysis)),'aec1cd0f5025cd6c713b096b1acc8d993e4a2c680a20b16fb050de528497f3ab');const beforeFixtureFullCi=[...git67Preanalysis,...captureNativeAdditions].sort(),nativeFixtureAdditions=["scripts/lib/synthetic-capture-quality.mjs","tests/fixtures/meta-kyc-challenge-legacy-v2.mjs"];assert.equal(beforeFixtureFullCi.length,257);assert.equal(sha(JSON.stringify(beforeFixtureFullCi)),'29c7e008e61ee1d85710b0307f80da2067a1e842611e9251538025703ae7bb60');assert.deepEqual(pilotPreviousPreanalysisFiles,[...beforeFixtureFullCi,...nativeFixtureAdditions].sort());assert.equal(pilotPreviousPreanalysisFiles.length,259);assert.equal(sha(JSON.stringify(pilotPreviousPreanalysisFiles)),'f76fdba0dd2f2fbe04bbad39a1c5a76e67ce1b670b4addee5dbed3198fa7a5c3');
 for (const file of nativeFixtureAdditions) {
  const row = actual.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(row=>row.path===file);
  assert.equal(row.status, 'ADDED');
  assert.equal(row.previousSha256, null);
  assert.equal(row.previousBytes, 0);
  const checkout = read(file).toString('utf8').replaceAll('\r\n', '\n');
  const historicalText = restorePilotCompletionPreviousSourceText(actual, file, checkout);
  assert.equal(sha(historicalText), row.currentSha256, file);
 }
 for(const file of captureNativeAdditions){
  const row=actual.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(row=>row.path===file);
  assert.equal(row.status,'ADDED');assert.equal(row.previousSha256,null);assert.equal(row.previousBytes,0);
  const source=read(file).toString('utf8').replaceAll('\r\n','\n');
  assert.equal(sha(source),planBudgetCurrentSourcePin(actual,{path:file,sha256:row.currentSha256}),file);
  // Pilot can pass untouched text through. The historical Git pin uses LF on both checkout forms.
  for(const checkout of [source,source.replaceAll('\n','\r\n')]){
   const previousText=restorePilotCompletionPreviousSourceText(actual,file,checkout);
   assert.equal(sha(previousText.replaceAll('\r\n','\n')),row.currentSha256,file);
  }
 }
 const missingCaptureFile='src/app/(identity)/cuenta/kyc-image-quality.mjs',historicalFrame=historicalPilotBFrame();assert.throws(()=>verifyMaterialReviewCurrentSources(historicalFrame.contract,file=>file===missingCaptureFile?null:historicalFrame.readSource(file)),error=>error?.code==='MATERIAL_REVIEW_CURRENT_CI_LINEAGE_REJECTED'&&error.message==='Budget current CI lineage rejected: OWN_SOURCE_BYTES_'+missingCaptureFile);assert.throws(()=>verifyMaterialReviewCurrentSources(actual,file=>file===missingCaptureFile?null:read(file)),error=>error?.code==='MATERIAL_REVIEW_CURRENT_CI_LINEAGE_REJECTED'&&error.message==='Pilot completion source lineage rejected: PILOT_SOURCE_BYTES_'+missingCaptureFile);
 const proof={...ownBaseProof,sourceFiles:restorePlanBudgetSourceSet(contract,ownBaseProof.kind,ownBaseProof.sourceFiles)},delta=contract[WORKSITE_LIVE_HOURS_CURRENT_SECTION].sourceSetDeltas.find(row=>row.family==='PG_PARTICIPANT_KYC_PREANALYSIS');
 assert.equal(delta.contractPointer,'/extension/proofs/18/sourceFiles');assert.equal(proof.kind,delta.family);
 const outer=contract[PLAN_PARTIDA_PREVIEW_CURRENT_SECTION].sourceSetDeltas.find(row=>row.family===proof.kind),worksiteProofFiles=restorePlanPartidaPreviewSourceSet(contract,proof.kind,proof.sourceFiles);
 const previewAdditions=['scripts/lib/plan-partida-preview-current-ci-lineage.mjs','scripts/lib/plan-partida-preview-current-ci-reviewed.mjs'];
 assert.equal(outer.contractPointer,delta.contractPointer);assert.equal(outer.previousCount,241);assert.ok(outer.currentCount>=243);assert.ok(previewAdditions.every(file=>outer.additions.includes(file)));assert.equal(outer.currentCount,outer.previousCount+outer.additions.length);
 assert.equal(worksiteProofFiles.length,outer.previousCount);assert.equal(sha(JSON.stringify(worksiteProofFiles)),outer.previousPathsSha256);
 assert.equal(proof.sourceFiles.length,outer.currentCount);assert.equal(sha(JSON.stringify(proof.sourceFiles)),outer.currentPathsSha256);assert.deepEqual(proof.sourceFiles,[...worksiteProofFiles,...outer.additions].sort());
 // Compare historical metadata only after the authenticated outer projection.
 assert.deepEqual(currentCi,restoreWorksiteLiveHoursSourceSet(contract,delta.family,proof.sourceFiles));
 assert.equal(currentCi.length,delta.previousCount);assert.equal(sha(JSON.stringify(currentCi)),delta.previousPathsSha256);
 const additions=['scripts/lib/worksite-live-hours-current-ci-lineage.mjs','scripts/lib/worksite-live-hours-current-ci-reviewed.mjs','src/lib/field-hours-report.mjs'];
 assert.deepEqual(delta.additions,additions);assert.deepEqual(worksiteProofFiles,[...currentCi,...additions].sort());assert.equal(worksiteProofFiles.length,delta.currentCount);assert.equal(sha(JSON.stringify(worksiteProofFiles)),delta.currentPathsSha256);
 assert.equal(restoreExistingApiPlanPreviousContract(contract).participantPreanalysisCurrentRevision.ciSourceFiles.length,priorCi.length+1);
});

test('source validation authenticates actual current bytes without certifying native browser or human operation',()=>{
 const contract=current(),result=verifyMaterialReviewCurrentSources(contract,read);
 assert.equal(result.completePreviousContractRestored,true);assert.equal(result.historicalPinsPreserved,true);assert.equal(result.nativeOrBrowserAcceptance,false);
 assert.equal(result.unchangedBusinessSurfaces.length,4);
 const files=materialReviewValidationFiles(contract);assert.equal(new Set(files).size,files.length);
 for(const file of files){
  denied(()=>verifyMaterialReviewCurrentSources(contract,path=>path===file?null:read(path)));
  denied(()=>verifyMaterialReviewCurrentSources(contract,path=>path===file?Buffer.from('foreign source'):read(path)));
 }
 assert.equal(verifyWhatsappFieldContinuityCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
});

test('only authenticated predecessor or current material pins may advance and older aliases pass the inherited validator',()=>{
 const contract=current();
 for(const row of [...expected.reviewedSourceChanges,...expected.validationDeltas]){
  for(const pin of [row.previousSha256,row.currentSha256])assert.equal(materialReviewCurrentSourcePin(contract,{path:row.path,sha256:pin}),existingApiPlanCurrentSourcePin(contract,{path:row.path,sha256:row.currentSha256}));
  denied(()=>materialReviewCurrentSourcePin(contract,{path:row.path,sha256:'0'.repeat(64)}));
 }
 for(const row of contract.whatsappFieldContinuityCurrentRevision.reviewedSourceChanges){
  const legacy=whatsappFieldContinuityCurrentSourcePin(contract,{path:row.path,sha256:row.previousSha256});
  const delta=expected.reviewedSourceChanges.find(item=>item.path===row.path);
  assert.equal(legacy,existingApiPlanCurrentSourcePin(contract,{path:row.path,sha256:delta?.currentSha256??row.currentSha256}));
 }
});

test('material read projections retain inherited stock writers canonical composition HTTP guards and identity verification',()=>{
 const contract=current(),metadataBefore=serialize(contract);assert.equal(verifyMaterialReviewCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
 const changes=[
  ['src/lib/material-inventory.mjs',"direction==='IN'","direction==='OUT'"],
  ['src/lib/field-operations-store.mjs',"canApproveProgress(member.role)","true"],
  ['src/lib/field-operations-http.mjs',"request.method!=='GET'","request.method!=='POST'"],
  ['src/lib/operations-status.mjs','requireWorkspaceIdentity(session)','void session'],
 ];
 for(const [file,from,to] of changes){
  const bytes=read(file),text=bytes.toString('utf8');assert.ok(text.includes(from),'Mutation anchor '+file);
  assert.notEqual(materialReviewUnchangedSurface(file,Buffer.from(text.replace(from,to))),materialReviewUnchangedSurface(file,bytes));
 }
 for(const row of expected.reviewedSourceChanges.filter(item=>item.unchangedSurfaceSha256)){
  const bytes=read(row.path),text=bytes.toString('utf8');assert.equal(sha(text.replaceAll('\r\n','\n')),materialReviewCurrentSourcePin(contract,{path:row.path,sha256:row.currentSha256}),'Authenticated current source '+row.path);
  const inherited=Buffer.from(restoreOwnRuntimeDiagnosticPreviousSourceText(contract,row.path,text));
  assert.equal(materialReviewUnchangedSurface(row.path,inherited),row.unchangedSurfaceSha256);assert.deepEqual(read(row.path),bytes,'Historical oracle must preserve current bytes '+row.path);
 }
 assert.equal(serialize(contract),metadataBefore);assert.equal(verifyMaterialReviewCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
});

test('unreviewed source declarations contract edits or validation pins cannot be resealed by a caller',()=>{
 for(const edit of [c=>{c[key].reviewedSourceChanges.pop();},c=>{c[key].addedSources.pop();},c=>{c[key].validationDeltas.pop();},c=>{c[key].previousContractSha256='0'.repeat(64);},c=>{c[key].nativeOrBrowserAcceptance=true;},c=>{c[key].unreviewedTolerance=true;},c=>{c.blocks[0].step.run+='\ntrue';},c=>{c.extension.proofs[0].sourceFiles.pop();},c=>{c[key].validationSources[0].path='scripts/foreign.mjs';},c=>{c.whatsappFieldContinuityCurrentRevision.validationSources[0].sha256='0'.repeat(64);}]){
  for(const contract of [current(),restorePlanBudgetPreviousContract(current())]){edit(contract);denied(()=>restoreMaterialReviewPreviousContract(contract));}
 }
 const historical=restorePlanBudgetPreviousContract(current());historical[key].validationSources[0].sha256='0'.repeat(64);denied(()=>restoreMaterialReviewPreviousContract(historical));const contract=current();contract[key].validationSources[0].sha256='0'.repeat(64);denied(()=>verifyMaterialReviewCurrentSources(contract,read));
});

test('predecessor contracts retain their exact behavior with no materials source overlay',()=>{
 const previous=restoreMaterialReviewPreviousContract(current());
 assert.equal(verifyMaterialReviewCurrentSources(previous,read),null);assert.deepEqual(materialReviewValidationFiles(previous),[]);
 const ref={path:'src/lib/material-inventory.mjs',sha256:'0'.repeat(64)};assert.equal(materialReviewCurrentSourcePin(previous,ref),ref.sha256);
});
test('only the new reviewed helper extends the three actual CI import graphs and native manifests remain unchanged',()=>{
 const full=current(),contract=restoreExistingApiPlanPreviousContract(full),previous=restoreMaterialReviewPreviousContract(contract);
 assert.deepEqual(expected.proofSourceDeltas.map(row=>row.id),['participant-kyc-preanalysis-postgres','focused-workspace-ui','field-task-pagination-ui']);assert.deepEqual(expected.sourceSetDeltas,[]);
 for(const spec of contract.extension.proofs){
  const actualSpec=physicalProofByHistoricalId(full,spec.id);assert.deepEqual(currentProducerSourceFiles(actualSpec,process.cwd()),actualSpec.sourceFiles,'Actual producer import graph '+spec.id);
  const delta=expected.proofSourceDeltas.find(row=>row.id===spec.id),prior=previous.extension.proofs.find(row=>row.id===spec.id);
  assert.deepEqual(spec.checkNames,prior.checkNames);assert.equal(spec.producerSha256,prior.producerSha256);
  if(!delta){assert.deepEqual(spec.sourceFiles,prior.sourceFiles);continue;}
  assert.deepEqual(delta.additions,['scripts/lib/material-review-current-ci-lineage.mjs']);assert.equal(delta.currentCount,delta.previousCount+1);
  assert.deepEqual(restoreMaterialReviewSourceSet(delta.family,spec.sourceFiles,contract),prior.sourceFiles);assert.deepEqual(materialReviewProofSourceAdditions(spec),delta.additions);assert.deepEqual(materialReviewProofSourceAdditions(prior),[]);
 }
 assert.deepEqual(contract.participantPreanalysisCurrentRevision.nativeSourceFiles,previous.participantPreanalysisCurrentRevision.nativeSourceFiles);
 assert.deepEqual(contract.participantPreanalysisCurrentRevision.nativeCheckNames,previous.participantPreanalysisCurrentRevision.nativeCheckNames);
});
test('material CI closure inverses reject omitted duplicate old unsorted foreign and extra paths without permissive filtering',()=>{
 const actual=current();for(const contract of [historicalPilotBContract(),restorePlanBudgetPreviousContract(actual)]){const previous=restoreMaterialReviewPreviousContract(contract);
 for(const delta of expected.proofSourceDeltas){
  const spec=contract.extension.proofs.find(row=>row.id===delta.id),prior=previous.extension.proofs.find(row=>row.id===delta.id),files=spec.sourceFiles;
  for(const malformed of [prior.sourceFiles,files.slice(1),[...files,files[0]],[...files].reverse(),[...files,'scripts/foreign-extra.mjs'].sort(),files.map(file=>file===delta.additions[0]?'scripts/foreign-substitute.mjs':file).sort()]){
   denied(()=>restoreMaterialReviewSourceSet(delta.family,malformed,contract));if(malformed!==prior.sourceFiles){denied(()=>materialReviewProofSourceAdditions({...spec,sourceFiles:malformed}));denied(()=>materialReviewProofSourceAdditions({...spec,sourceFiles:malformed},{historical:true}));}
  }
  for(const edit of [value=>{value[key].proofSourceDeltas.pop();},value=>{value[key].proofSourceDeltas[0].additions.push('scripts/foreign-extra.mjs');},value=>{value[key].proofSourceDeltas[0].previousCount=value[key].proofSourceDeltas[0].currentCount;value[key].proofSourceDeltas[0].previousPathsSha256=value[key].proofSourceDeltas[0].currentPathsSha256;},value=>{value.extension.proofs.find(row=>row.id===delta.id).sourceFiles=prior.sourceFiles;},value=>{value.participantPreanalysisCurrentRevision.ciSourceFiles.pop();}]){const changed=structuredClone(contract);edit(changed);denied(()=>restoreMaterialReviewPreviousContract(changed));}
 }
 }
 // The inherited oracles above retain their exact original descriptor stage.
 // Every same malformed list must also fail on the actual compiled current row.
 const historical=historicalPilotBContract(),previous=restoreMaterialReviewPreviousContract(historical);
 for(const delta of expected.proofSourceDeltas){
  const spec=physicalProofByHistoricalId(historical,delta.id),prior=physicalProofByHistoricalId(previous,delta.id),files=spec.sourceFiles;
  for(const malformed of [prior.sourceFiles,files.slice(1),[...files,files[0]],[...files].reverse(),[...files,'scripts/foreign-extra.mjs'].sort(),files.map(file=>file===delta.additions[0]?'scripts/foreign-substitute.mjs':file).sort()]){const changed=structuredClone(actual);physicalProofByHistoricalId(changed,delta.id).sourceFiles=malformed;denied(()=>restoreMaterialReviewPreviousContract(changed));}
 }

});


test('exact attendance and consumption AST inverses preserve inherited material surfaces and reject altered omitted or unauthorized bodies',()=>{
 const contract=current(),metadataBefore=serialize(contract);assert.equal(verifyMaterialReviewCurrentSources(contract,read).nativeOrBrowserAcceptance,false);const cases=[
  ['src/lib/field-operations-http.mjs','d3dffce08238141f672a8af0c1b956da15809e18608084b9bdf57d50ae166ceb',"!workspaceId(params.get('consumptionId'))",'false',node=>node.type==='IfStatement'&&node.test?.type==='LogicalExpression'&&node.test.left?.type==='CallExpression'&&node.test.left.callee?.object?.name==='params'&&node.test.left.arguments?.[0]?.value==='consumptionId'],
  ['src/lib/field-operations-store.mjs','8f54edfb613fcf90f099015d42c89e993e5d3ca74f5bd11e9743830324547604','event.recordedBy!==member.actorId','false',node=>node.type==='FunctionDeclaration'&&node.id?.name==='ownAttendanceHeads'],
  ['src/lib/material-inventory.mjs','3af0b0e9c9003d09582ec4e8b21d1e35746dd3839fc7f01071935b9a4ea95333','e.recordedBy!==consumption.submittedBy','false',node=>node.type==='FunctionDeclaration'&&node.id?.name==='consumptionEvidenceBindings'],
 ];
 for(const[file,historicalSha256,from,to,isRemoved]of cases){
  const bytes=read(file),before=Buffer.from(bytes),currentText=bytes.toString('utf8'),inheritedText=restoreOwnRuntimeDiagnosticPreviousSourceText(contract,file,currentText),inherited=Buffer.from(inheritedText),surface=expected.reviewedSourceChanges.find(row=>row.path===file).unchangedSurfaceSha256;
  assert.equal(sha(currentText.replaceAll('\r\n','\n')),materialReviewCurrentSourcePin(contract,{path:file,sha256:historicalSha256}),'Authenticated actual current source '+file);
  assert.equal(sha(inheritedText.replaceAll('\r\n','\n')),historicalSha256,'Exact approved historical source '+file);
  assert.equal(materialReviewUnchangedSurface(file,inherited),surface,'Entire inherited surface '+file);
  assert.deepEqual(bytes,before,'Projection must not replace actual source bytes '+file);
  const mutations=value=>{
   assert.equal(value.split(from).length,2,'Unique authorization mutation '+file);const matches=[];
   function collect(node){if(Array.isArray(node)){for(const child of node)collect(child);return;}if(!node||typeof node!=='object')return;if(isRemoved(node))matches.push(node);for(const child of Object.values(node))collect(child);}
   collect(parse(value,{sourceType:'module'}));assert.equal(matches.length,1,'Unique approved addition '+file);
   const node=matches[0];return [Buffer.from(value.replace(from,to)),Buffer.from(value.slice(0,node.start)+value.slice(node.end))];
  };
  // Historical AST mutants must fail their original surface hash. Actual-source
  // mutants independently remain forbidden by the full current source verifier.
  for(const changed of mutations(inheritedText))assert.notEqual(materialReviewUnchangedSurface(file,changed),surface,'Altered or omitted new node cannot receive a predecessor identity '+file);
  for(const changed of mutations(currentText))denied(()=>verifyMaterialReviewCurrentSources(contract,path=>path===file?changed:read(path)));
  const unauthorized=Buffer.from(currentText+'\n// unreviewed current source bytes\n');
  denied(()=>verifyMaterialReviewCurrentSources(contract,path=>path===file?unauthorized:read(path)));
  assert.deepEqual(read(file),before,'Actual current source remains intact '+file);
 }
 assert.equal(serialize(contract),metadataBefore);assert.equal(verifyMaterialReviewCurrentSources(contract,read).nativeOrBrowserAcceptance,false);
});
