import {restorePilotCompletionPreviousContract,restorePilotCompletionPreviousSourceText,restorePilotCompletionPreviousProofSpec,restorePilotCompletionPreviousSourceSet,pilotCompletionNativeLibrarySources,restoreOwnRuntimeDiagnosticPreviousContract,planBudgetCurrentSourcePin,planBudgetPreviousSourcePin,PLAN_BUDGET_CURRENT_SECTION,restorePlanBudgetPreviousContract,restorePlanBudgetSourceSet,verifyPlanBudgetCurrentSources} from '../scripts/lib/plan-budget-current-ci-lineage.mjs';
import {PLAN_PARTIDA_PREVIEW_CURRENT_SECTION,restorePlanPartidaPreviewSourceSet} from '../scripts/lib/plan-partida-preview-current-ci-lineage.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {PARTICIPANT_PREANALYSIS_CURRENT_REVISION,PARTICIPANT_PREANALYSIS_VALIDATION_PATHS,PARTICIPANT_PREANALYSIS_EVIDENCE,restoreParticipantPreanalysisPreviousContract,participantPreanalysisCurrentSourcePin,verifyParticipantPreanalysisCurrentSources,validateParticipantPreanalysisWorkspaceContract} from '../scripts/lib/participant-preanalysis-current-ci-lineage.mjs';
import {PARTICIPANT_KYC_PREANALYSIS_CHECKS,participantPreanalysisSourceManifest,PARTICIPANT_PREANALYSIS_OWNED_CI_IMAGE,participantPreanalysisOwnedCiContext,participantPreanalysisOwnedCiEndpoint} from '../scripts/verify-participant-kyc-preanalysis-postgres.mjs';
import {participantPreanalysisNativeSourceClosure,parseParticipantPreanalysisTap,validateParticipantKycPreanalysisNative,validateParticipantKycPreanalysisCi,PARTICIPANT_PREANALYSIS_CI_VERSION} from '../scripts/verify-participant-kyc-preanalysis-ci.mjs';
import {restoreOoxmlAccountingPreviousContract} from '../scripts/lib/ooxml-accounting-current-ci-lineage.mjs';
import {reconstructPublishedHContract} from '../scripts/lib/plan-measurement-current-ci-lineage.mjs';
import {restoreIntegratedIdentityPreviousContract} from '../scripts/lib/integrated-identity-current-ci-lineage.mjs';
import {restoreWhatsappFieldContinuityPreviousContract} from '../scripts/lib/whatsapp-field-continuity-current-ci-lineage.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
// This pure CI envelope fixture represents the committed LF runner bytes. The
// native shadow keeps every original RAW producer/runtime source observation.
const root=new URL('../',import.meta.url),read=file=>{const bytes=readFileSync(new URL(file,root));return file==='scripts/verify-participant-kyc-preanalysis-ci.mjs'?Buffer.from(bytes.toString().replaceAll('\r\n','\n')):bytes;};
const denied=run=>assert.throws(run,error=>['PLAN_MEASUREMENT_CURRENT_CI_LINEAGE_REJECTED','PARTICIPANT_PREANALYSIS_CI_REJECTED'].includes(error.code));
const nativeSource=participantPreanalysisSourceManifest(),nativeSourceFiles=nativeSource.map(row=>row.path);
// Authenticate current bytes once, then project metadata only for old oracles.
// Every native/CI shadow and source reader below still uses the actual source.
const authenticatedContract=JSON.parse(read('.github/workspace-acceptance-contract.json'));
verifyPlanBudgetCurrentSources(authenticatedContract,read);
let pilotPreviousReader=null;
function historicalPilotSourceReader(){
 if(pilotPreviousReader)return pilotPreviousReader;
 const previous=restorePilotCompletionPreviousContract(authenticatedContract,read),changes=new Map(authenticatedContract.planBudgetCurrentRevision.pilotCompletionAdvance.sourceChanges.map(row=>[row.path,row]));
 const cache=new Map([['.github/workspace-acceptance-contract.json',Buffer.from(JSON.stringify(previous,null,2)+'\n')]]);
 pilotPreviousReader=file=>{
  if(changes.get(file)?.status==='ADDED')return null;
  if(cache.has(file))return Buffer.from(cache.get(file));
  let actual;try{actual=read(file);}catch(error){if(error.code==='ENOENT'||error.code==='EISDIR')return null;throw error;}
  if(actual===null)return null;
  const decoded=actual.toString('utf8');assert.equal(actual.equals(Buffer.from(decoded)),true,'Historical source must be UTF-8: '+file);
  const text=changes.has(file)||file==='scripts/lib/plan-budget-current-ci-reviewed.mjs'?restorePilotCompletionPreviousSourceText(authenticatedContract,file,decoded):decoded.replaceAll('\r\n','\n');
  const bytes=Buffer.from(text);cache.set(file,bytes);return Buffer.from(bytes);
 };
 return pilotPreviousReader;
}
const beforeBudgetContract=restorePlanBudgetPreviousContract(authenticatedContract);
assert.equal(sha(JSON.stringify(beforeBudgetContract,null,2)+'\n'),'8b19235b22aa3c208098283537511fe1c816f7ff86404790a98999f0e818f839');
const originalPreanalysisContract=restoreIntegratedIdentityPreviousContract(beforeBudgetContract);
assert.equal(sha(JSON.stringify(originalPreanalysisContract,null,2)+'\n'),'3c1a184f2e6839bba6bd7116ccf6c062fbb015500ec4900583dbd15f82fe7270');
function currentAndOriginalMetadataDenied(edit,validate=restoreParticipantPreanalysisPreviousContract){
 for(const snapshot of [authenticatedContract,originalPreanalysisContract]){
  const changed=structuredClone(snapshot);edit(changed);denied(()=>validate(changed));
 }
}
// Pure adversarial validator inputs. These shadows do not execute PostgreSQL,
// a provider, a private-document read or personal consent/identity acceptance.
const shadow=()=>({version:1,status:'PASS',postgresExecuted:true,failure:null,
 completedCheckCount:PARTICIPANT_KYC_PREANALYSIS_CHECKS.length,checks:[...PARTICIPANT_KYC_PREANALYSIS_CHECKS],
 engine:{host:'127.0.0.1',port:5432,version:170006,database:'obrasaas_cutover_ci',actor:'cutover_test',role:'cutover_test'},ownership:{datname:'obrasaas_kyc_preanalysis_'+'a'.repeat(32),oid:12345,owner:'cutover_test'},ownedConnectionPids:[101],
 providerRequests:0,productionDataWritten:false,realConsentOrIdentityVerified:false,humanApprovalPerformed:false,counts:{unexpectedNetwork:0},
 sqlFailures:[],cleanup:{poolClosed:true,databaseRemoved:true,adminClosed:true,sourceBytesUnchanged:true,ownSessionsBeforeDrop:0},
 leaseFixtures:{normalServiceMs:150000,expiryOnlyFixtureMs:1000,sqlClockObservedBeforeRelease:true,productionLeaseConfigurationChanged:false},
 lockObservations:[{kind:'INITIAL_CLAIM_SERIALIZATION',blockerPid:101,waiterPid:102,canonicalWorkerLock:true,postgresReportedBlockingPid:true}],
 sourceManifest:structuredClone(nativeSource),sourceDigest:sha(JSON.stringify(nativeSource)),harnessSha256:sha(read('scripts/verify-participant-kyc-preanalysis-postgres.mjs'))});
const verify=proof=>validateParticipantKycPreanalysisNative(proof,{readSource:read,nativeSourceFiles});

test('native preanalysis validator binds every current source without claiming execution of the shadow',()=>{
 const result=verify(shadow());assert.equal(result.nativeCheckCount,PARTICIPANT_KYC_PREANALYSIS_CHECKS.length);assert.equal(result.realConsentOrIdentityVerified,false);
 for(const file of ['api/_biometric_core.py','src/app/api/identity/participants/route.js','src/app/api/meta/customer-process/route.js','src/lib/participant-analysis-consent.mjs','src/lib/participant-kyc-preanalysis.mjs'])assert.ok(nativeSourceFiles.includes(file));
});
test('partial failed skipped reordered and duplicate native cases cannot certify current preanalysis',()=>{
 for(const edit of [p=>{p.status='FAIL';},p=>{p.failure={code:'FAILED'};},p=>{p.checks.pop();},p=>{p.completedCheckCount--;},p=>{p.checks.reverse();},p=>{p.checks[1]=p.checks[0];},p=>{p.postgresExecuted=false;}]){const p=shadow();edit(p);denied(()=>verify(p));}
});
test('native cleanup failure open sessions and SQL errors are retained as denials',()=>{
 for(const edit of [p=>{p.cleanup.databaseRemoved=false;},p=>{p.cleanup.poolClosed=false;},p=>{p.cleanup.adminClosed=false;},p=>{p.cleanup.sourceBytesUnchanged=false;},p=>{p.cleanup.ownSessionsBeforeDrop=1;},p=>{p.cleanup.failureCode='FAILED';},p=>{p.sqlFailures.push({code:'XX000'});}]){const p=shadow();edit(p);denied(()=>verify(p));}
});
test('foreign database remote engine missing ownership and simulated lock acceptance are rejected',()=>{
 for(const edit of [p=>{p.engine.host='production.example';},p=>{p.engine.port=5433;},p=>{p.engine.version=160000;},p=>{p.ownership.datname='obrasaas_cutover_ci';},p=>{p.ownership.oid=null;},p=>{p.ownedConnectionPids=[];},p=>{p.lockObservations=[];},p=>{p.lockObservations[0].postgresReportedBlockingPid=false;}]){const p=shadow();edit(p);denied(()=>verify(p));}
});
test('a changed lease budget expiry fixture clock or production lease cannot pass',()=>{
 for(const [key,value]of [['normalServiceMs',150001],['expiryOnlyFixtureMs',60000],['sqlClockObservedBeforeRelease',false],['productionLeaseConfigurationChanged',true]]){const p=shadow();p.leaseFixtures[key]=value;denied(()=>verify(p));}
});
test('provider personal consent identity approval and production-write claims are rejected',()=>{
 for(const edit of [p=>{p.providerRequests=1;},p=>{p.counts.unexpectedNetwork=1;},p=>{p.productionDataWritten=true;},p=>{p.realConsentOrIdentityVerified=true;},p=>{p.humanApprovalPerformed=true;}]){const p=shadow();edit(p);denied(()=>verify(p));}
});
test('omitted foreign duplicate and tampered native source paths and raw hashes are rejected',()=>{
 for(const edit of [p=>{p.sourceManifest.pop();},p=>{p.sourceManifest[0].path='src/lib/foreign.mjs';},p=>{p.sourceManifest[1]=p.sourceManifest[0];},p=>{p.sourceManifest[0].sha256='f'.repeat(64);},p=>{p.sourceManifest[0].bytes++;},p=>{p.sourceDigest='f'.repeat(64);},p=>{p.harnessSha256='f'.repeat(64);}]){const p=shadow();edit(p);denied(()=>verify(p));}
});
test('current native source content is independently checked even if path and digest metadata remain unchanged',()=>{
 const changed=file=>file==='src/lib/participant-analysis-consent.mjs'?Buffer.concat([read(file),Buffer.from('\n// changed')]):read(file);
 denied(()=>validateParticipantKycPreanalysisNative(shadow(),{readSource:changed,nativeSourceFiles}));
});
const tap=Buffer.from('TAP version 13\nok 1 - current UI case\n1..1\n# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n');
test('unit TAP requires every named backend and UI case to run without skips or failure',()=>{
 assert.deepEqual(parseParticipantPreanalysisTap(tap),{tests:1,pass:1,fail:0,cancelled:0,skipped:0,todo:0,caseNames:['current UI case']});
 for(const text of [tap.toString().replace('ok 1','not ok 1'),tap.toString().replace('# skipped 0','# skipped 1'),tap.toString().replace('# pass 1','# pass 0'),tap.toString()+'# tests 1\n',tap.toString().replace('ok 1 - current UI case\n','')])denied(()=>parseParticipantPreanalysisTap(Buffer.from(text)));
});
test('a prior contract without the new extension authorizes no new preanalysis source revision',()=>{
 const contract=JSON.parse(read('.github/workspace-acceptance-contract.json'));
 const prior=restoreParticipantPreanalysisPreviousContract(contract);
 assert.equal(sha(JSON.stringify(prior,null,2)+'\n'),'c2ba8944d4b004d31451f5bd248132295b4c4539704b87cca3d1305bef9160bb');
 assert.equal(prior.blocks.length,56);assert.equal(prior.extension.proofs.length,18);
 assert.equal(restoreParticipantPreanalysisPreviousContract(prior),prior);assert.equal(verifyParticipantPreanalysisCurrentSources(prior,read),null);
 assert.equal(sha(JSON.stringify(restoreOoxmlAccountingPreviousContract(contract),null,2)+'\n'),'63252e3af6a5e595f731302d33cf32e18182f24c75ac144cc062b0911efeda17');
 const historical=reconstructPublishedHContract(contract);assert.equal(historical.extension.proofs.length,18);
 assert.equal(historical.kycExpiredCurrentComposition.previousSourceCount,117);assert.equal(historical.kycExpiredCurrentComposition.sourceCount,125);
});
test('pending or foreign revision bindings cannot authorize source bytes before independent final freeze',()=>{
 const contract=JSON.parse(read('.github/workspace-acceptance-contract.json'));
 assert.equal(PARTICIPANT_PREANALYSIS_CURRENT_REVISION.status,'REVIEWED_FROZEN_CURRENT_SOURCE');
 assert.deepEqual(contract.participantPreanalysisCurrentRevision.validationSources.map(row=>row.path),PARTICIPANT_PREANALYSIS_VALIDATION_PATHS);
 for(const edit of [value=>{value.status='PENDING_FINAL_SOURCE_FREEZE';},value=>{value.referenceHead='f'.repeat(40);},value=>{value.referenceTree='f'.repeat(40);},value=>{value.previousContractSha256='f'.repeat(64);},value=>{value.reviewedSourceChanges.pop();},value=>{value.consumerSourceDeltas[0].additions.pop();}]){
  currentAndOriginalMetadataDenied(value=>edit(value.participantPreanalysisCurrentRevision));
 }
 denied(()=>participantPreanalysisCurrentSourcePin(contract,{path:'src/lib/meta-kyc-identity.mjs',sha256:'f'.repeat(64)}));
});

test('every current preanalysis source pin and native producer rejects independent tampering',()=>{
 const contract=JSON.parse(read('.github/workspace-acceptance-contract.json'));
 const result=verifyParticipantPreanalysisCurrentSources(contract,read);assert.equal(result.nativeAcceptance,false);assert.equal(result.historicalPinsPreserved,true);
 const paths=[...contract.participantPreanalysisCurrentRevision.reviewedSourceChanges.map(row=>row.path),...contract.participantPreanalysisCurrentRevision.validationDeltas.map(row=>row.path),...PARTICIPANT_PREANALYSIS_VALIDATION_PATHS,'scripts/verify-participant-kyc-preanalysis-postgres.mjs',...contract.participantPreanalysisCurrentRevision.unitSuites.map(row=>row.file)];
 for(const file of paths)denied(()=>verifyParticipantPreanalysisCurrentSources(contract,path=>path===file?Buffer.concat([read(path),Buffer.from('\n// foreign bytes')]):read(path)));
});

test('omitted delta source or new proof block cannot be concealed by an otherwise current contract',()=>{
 for(const edit of [
  value=>{value.extension.proofs=value.extension.proofs.filter(row=>row.kind!=='PG_PARTICIPANT_KYC_PREANALYSIS');},
  value=>{value.blocks=value.blocks.filter(row=>row.id!==63);},
  value=>{value.lanes.people.blocks=value.lanes.people.blocks.filter(id=>id!==63);},
  value=>{value.blocks.push(structuredClone(value.blocks.find(row=>row.id===63)));},
  value=>{value.extension.proofs.push(structuredClone(value.extension.proofs.find(row=>row.kind==='PG_PARTICIPANT_KYC_PREANALYSIS')));},
  value=>{assert.ok(value.artifactPatterns.includes(PARTICIPANT_PREANALYSIS_EVIDENCE));value.artifactPatterns=value.artifactPatterns.filter(row=>row!==PARTICIPANT_PREANALYSIS_EVIDENCE);},
  value=>{const delta=value.participantPreanalysisCurrentRevision.proofSourceDeltas[0],spec=value.extension.proofs.find(row=>row.id===delta.id),file=delta.additions.at(-1);assert.ok(spec.sourceFiles.includes(file));spec.sourceFiles=spec.sourceFiles.filter(path=>path!==file);}
 ])currentAndOriginalMetadataDenied(edit);
});

test('block63 binds all actual native source roots and the reviewed CI leaves without claiming PG execution',()=>{
 for(const kind of ['proof','block'])currentAndOriginalMetadataDenied(value=>{const target=kind==='proof'?value.extension.proofs.find(row=>row.kind==='PG_PARTICIPANT_KYC_PREANALYSIS'):value.blocks.find(row=>row.id===63);target.unreviewed=true;},validateParticipantPreanalysisWorkspaceContract);
 const actual=JSON.parse(read('.github/workspace-acceptance-contract.json')),contract=restoreOwnRuntimeDiagnosticPreviousContract(actual,read),result=validateParticipantPreanalysisWorkspaceContract(actual);for(const index of [19,20])assertPilotProducerAdvance(actual,contract,index,read);for(const index of [3,13,18,19]){const delta=actual.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.metadataInverse.find(row=>row.pointer==='/extension/proofs/'+index+'/sourceFiles');assert.deepEqual(contract.extension.proofs[index].sourceFiles,delta.before);const live=actual.extension.proofs[index],typed=restorePilotCompletionPreviousProofSpec(live),files=typed===live?restorePilotCompletionPreviousSourceSet(actual,live.kind,live.sourceFiles):typed.sourceFiles;assert.deepEqual(files,restorePilotCompletionPreviousContract(actual,read).extension.proofs[index].sourceFiles);assert.deepEqual(files,[...delta.before,...delta.after.filter(file=>!delta.before.includes(file))].sort());}
 assert.equal(result.nativeSourceCount,142);assert.equal(result.nativeCheckCount,19);assert.equal(result.nativeAcceptance,false);const checkpoint=restoreIntegratedIdentityPreviousContract(contract);assert.equal(checkpoint.blocks.length,57);assert.equal(checkpoint.extension.proofs.length,19);const previousWa=restoreWhatsappFieldContinuityPreviousContract(contract);assert.equal(previousWa.blocks.length,58);assert.equal(previousWa.extension.proofs.length,20);const beforeBudget=restorePlanBudgetPreviousContract(contract);assert.equal(beforeBudget.blocks.length,59);assert.equal(beforeBudget.extension.proofs.length,21);assert.deepEqual(beforeBudget.blocks.slice(0,58),previousWa.blocks);assert.equal(beforeBudget.blocks.at(-1).id,65);assert.equal(beforeBudget.extension.proofs.at(-1).kind,'UI_FIELD_TASK_PAGINATION');const ownership=contract[PLAN_BUDGET_CURRENT_SECTION].ownership;assert.deepEqual(contract.blocks,[...beforeBudget.blocks,ownership.block]);
 // Current sources and the complete immutable Budget inverse are required before
 // projecting only the inherited proof sourceFiles to their pre-Budget oracles.
 verifyPlanBudgetCurrentSources(actual,read);
 const projectedProofs=contract.extension.proofs.map((spec,index)=>{
  const historical=beforeBudget.extension.proofs[index];if(!historical)return spec;
  assert.equal(spec.id,historical.id);assert.equal(spec.kind,historical.kind);
  const delta=contract[PLAN_BUDGET_CURRENT_SECTION].sourceSetDeltas.find(row=>row.contractPointer==='/extension/proofs/'+index+'/sourceFiles');
  if(delta){
   assert.equal(delta.family,spec.kind);
   assert.equal(spec.sourceFiles.length,delta.currentCount);
   assert.equal(sha(JSON.stringify(spec.sourceFiles)),delta.currentPathsSha256);
   assert.equal(historical.sourceFiles.length,delta.previousCount);
   assert.equal(sha(JSON.stringify(historical.sourceFiles)),delta.previousPathsSha256);
   assert.deepEqual(spec.sourceFiles,[...historical.sourceFiles,...delta.additions].sort());
  }else assert.deepEqual(spec.sourceFiles,historical.sourceFiles);
  return {...spec,sourceFiles:restorePlanBudgetSourceSet(contract,spec.kind,spec.sourceFiles)};
 });
 assert.deepEqual(projectedProofs,[...beforeBudget.extension.proofs,ownership.proof]);
});

// Synthetic parser/receipt inputs only. These values were not observed in CI
// and do not represent a PostgreSQL, Docker, identity or provider execution.
function ownedServiceSyntheticObservation(checkedAt = '2026-11-02T00:00:03.000Z') {
 const context={repository:'inguillen87/obrasaas',sourceRevision:'a'.repeat(40),sourceTree:'b'.repeat(40),runId:'123456789',runAttempt:'1',event:'workflow_dispatch',workflow:'Authorized workspace acceptance',job:'people',serviceId:'c'.repeat(64),networkName:'github_network_'+'d'.repeat(32),publishedPort:5432};
 return {version:1,checkedAt,context,inspection:{
  container:{id:context.serviceId,imageId:'sha256:'+'e'.repeat(64),imageReference:PARTICIPANT_PREANALYSIS_OWNED_CI_IMAGE,running:true,health:'healthy',networks:{[context.networkName]:{networkId:'f'.repeat(64),endpointId:'1'.repeat(64),address:'172.18.0.2',prefix:16,aliases:['postgres']}},ports:{'5432/tcp':[{hostIp:'0.0.0.0',hostPort:'5432'},{hostIp:'::',hostPort:'5432'}]}},
  image:{id:'sha256:'+'e'.repeat(64),repoDigests:['postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193']},
  network:{id:'f'.repeat(64),name:context.networkName,driver:'bridge',internal:false,containers:{[context.serviceId]:{endpointId:'1'.repeat(64),ipv4Address:'172.18.0.2/16'}}}
 }};
}
function ownedServiceSyntheticEnvironment(){
 const observation=ownedServiceSyntheticObservation(),context=observation.context,workspace=path.resolve(fileURLToPath(root));
 return {environment:{CUTOVER_TEST_DISPOSABLE:'1',CUTOVER_TEST_DATABASE_URL:'postgresql://cutover_test:cutover_test@127.0.0.1:5432/obrasaas_cutover_ci',CI:'true',GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',GITHUB_REPOSITORY:context.repository,GITHUB_SHA:context.sourceRevision,GITHUB_WORKFLOW:context.workflow,GITHUB_JOB:context.job,GITHUB_EVENT_NAME:context.event,GITHUB_RUN_ID:context.runId,GITHUB_RUN_ATTEMPT:context.runAttempt,GITHUB_WORKSPACE:workspace,OBRASAAS_PREANALYSIS_CI_SERVICE_ID:context.serviceId,OBRASAAS_PREANALYSIS_CI_NETWORK:context.networkName,OBRASAAS_PREANALYSIS_CI_PUBLISHED_PORT:'5432'},observed:{platform:'linux',head:context.sourceRevision,tree:context.sourceTree,remote:'https://github.com/inguillen87/obrasaas',workspace},context};
}

function ciShadow(){
 const contract=JSON.parse(read('.github/workspace-acceptance-contract.json')),revision=contract.participantPreanalysisCurrentRevision,spec=contract.extension.proofs.find(row=>row.kind==='PG_PARTICIPANT_KYC_PREANALYSIS'),evidence=new Map(),prefix='.vercel/private/participant-kyc-preanalysis-evidence/';
 const native=shadow();native.startedAt='2026-11-02T00:00:02.000Z';native.finishedAt='2026-11-02T00:00:04.000Z';native.ownedCiService=ownedServiceSyntheticObservation();native.engine.host='172.18.0.2';
 const raw=Buffer.from(JSON.stringify(native,null,2)+'\n');evidence.set(prefix+'native-original.json',raw);
 const unitSuites=revision.unitSuites.map((row,index)=>{const tap=Buffer.from('TAP version 13\n'+row.caseNames.map((name,i)=>'ok '+(i+1)+' - '+name+'\n').join('')+'1..'+row.caseNames.length+'\n# tests '+row.caseNames.length+'\n# pass '+row.caseNames.length+'\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n'),path=prefix+'suite-'+index+'.tap';evidence.set(path,tap);return {file:row.file,sourceSha256:sha(read(row.file)),exitCode:0,tap:{path,bytes:tap.length,sha256:sha(tap)},result:parseParticipantPreanalysisTap(tap)};});
 const proof={ownedCiServiceVerification:ownedServiceSyntheticObservation('2026-11-02T00:00:05.000Z'),version:PARTICIPANT_PREANALYSIS_CI_VERSION,status:'PASS',sourceRevision:'a'.repeat(40),sourceTree:'b'.repeat(40),sourceState:'EXACT_CI_SOURCE',trackedClean:true,dirtyTrackedPaths:[],ciRun:{repository:'inguillen87/obrasaas',runId:'123456789',runAttempt:'1',event:'workflow_dispatch',workflow:'Authorized workspace acceptance'},harnessSha256:sha(read(spec.producer)),sourceManifest:spec.sourceFiles.map(path=>({path,sha256:sha(read(path))})),checks:[...PARTICIPANT_KYC_PREANALYSIS_CHECKS],rawNative:{path:prefix+'native-original.json',bytes:raw.length,sha256:sha(raw)},unitSuites,providerRequests:0,productionDataWritten:false,realConsentOrIdentityVerified:false,humanApprovalPerformed:false};
 const context={expectedHead:proof.sourceRevision,expectedTree:proof.sourceTree,readSource:file=>{try{return read(file);}catch{return null;}},readEvidence:file=>evidence.get(file)||null,spec,runId:'123456789',runAttempt:'1'};
 return {proof,context,evidence,validate(){return validateParticipantKycPreanalysisCi(proof,context);}};
}

test('the new CI envelope independently binds the original raw native bytes and both complete executed unit matrices',()=>{
 const f=ciShadow(),before=JSON.stringify(f.proof),result=f.validate();assert.equal(JSON.stringify(f.proof),before);assert.equal(result.nativeCheckCount,19);assert.equal(result.nativeProofRewritten,false);assert.equal(result.humanApprovalPerformed,false);assert.equal(result.unitTests,f.proof.unitSuites.reduce((n,row)=>n+row.result.tests,0));
});
test('foreign CI head tree repository run attempt event and raw evidence cannot enter the new envelope',()=>{
 for(const edit of [f=>{f.proof.sourceRevision='f'.repeat(40);},f=>{f.proof.sourceTree='f'.repeat(40);},f=>{f.proof.ciRun.repository='foreign/repo';},f=>{f.proof.ciRun.runId='987654321';},f=>{f.proof.ciRun.runAttempt='2';},f=>{f.proof.ciRun.event='pull_request';},f=>{f.proof.rawNative.path='../private.json';},f=>{f.proof.rawNative.sha256='f'.repeat(64);},f=>{f.evidence.set(f.proof.rawNative.path,Buffer.from('{}'));}]){const f=ciShadow();edit(f);denied(()=>f.validate());}
});
test('unit source omission changed case order skipped TAP and a foreign current source remain denied by the envelope',()=>{
 for(const edit of [f=>{f.proof.unitSuites.pop();},f=>{f.proof.unitSuites[1].sourceSha256='f'.repeat(64);},f=>{f.proof.unitSuites[0].result.caseNames.reverse();},f=>{f.proof.unitSuites[1].tap.path=f.proof.unitSuites[0].tap.path;},f=>{f.proof.sourceManifest.pop();},f=>{f.proof.sourceManifest[0].path='src/lib/foreign.mjs';},f=>{f.proof.checks.pop();}]){const f=ciShadow();edit(f);denied(()=>f.validate());}
});


const nativeEnvelopeRejected=run=>assert.throws(run,{code:'PARTICIPANT_PREANALYSIS_CI_REJECTED'});
function resealRawNative(f,edit,{resealSourceDigest=true}={}){
 const value=JSON.parse(f.evidence.get(f.proof.rawNative.path));edit(value);
 if(resealSourceDigest)value.sourceDigest=sha(JSON.stringify(value.sourceManifest));
 const raw=Buffer.from(JSON.stringify(value,null,2)+'\n');f.evidence.set(f.proof.rawNative.path,raw);
 f.proof.rawNative={...f.proof.rawNative,bytes:raw.length,sha256:sha(raw)};return value;
}
test('current native graph includes the exact greeting helper while preserving historical145 AST146 CI241 and original raw native bytes',()=>{
 const f=ciShadow(),actual=JSON.parse(read('.github/workspace-acceptance-contract.json')),contract=restoreOwnRuntimeDiagnosticPreviousContract(actual,read),ownBaseSpec=contract.extension.proofs.find(row=>row.id===f.context.spec.id),historical=structuredClone(contract.participantPreanalysisCurrentRevision.nativeSourceFiles),current=participantPreanalysisNativeSourceClosure(f.context.readSource),pilotPreviousNative=participantPreanalysisNativeSourceClosure(historicalPilotSourceReader()),pilotPreviousFullCi=restorePilotCompletionPreviousSourceSet(actual,f.context.spec.kind,f.context.spec.sourceFiles),rawBefore=Buffer.from(f.evidence.get(f.proof.rawNative.path)),referenceBefore=structuredClone(f.proof.rawNative),proofBefore=JSON.stringify(f.proof);
 const outer=contract[PLAN_PARTIDA_PREVIEW_CURRENT_SECTION].sourceSetDeltas.find(row=>row.family===f.context.spec.kind),budget=contract[PLAN_BUDGET_CURRENT_SECTION].sourceSetDeltas.find(row=>row.family===f.context.spec.kind),beforeBudgetFullCi=restorePlanBudgetSourceSet(contract,ownBaseSpec.kind,ownBaseSpec.sourceFiles),historicalFullCi=restorePlanPartidaPreviewSourceSet(contract,ownBaseSpec.kind,ownBaseSpec.sourceFiles);
 const materialPaths=["src/lib/field-execution-policy.mjs","src/lib/field-execution-store.mjs","src/lib/meta-field-execution-conversation.mjs"],kycNativePaths=["src/lib/capture-quality-gate.mjs","src/lib/capture-quality-policy.mjs","src/lib/participant-facial-attempt.mjs","src/lib/participant-facial-policy.mjs","src/lib/participant-facial-precommit.mjs","src/lib/private-capture-quality.mjs"],kycFullCiPaths=["src/app/(identity)/cuenta/kyc-image-quality.mjs","src/lib/capture-quality-gate.mjs","src/lib/capture-quality-policy.mjs","src/lib/participant-facial-attempt.mjs","src/lib/participant-facial-policy.mjs","src/lib/participant-facial-precommit.mjs","src/lib/private-capture-quality.mjs"],ownNativeAdditions=pilotPreviousNative.filter(file=>materialPaths.includes(file)),kycNativeAdditions=pilotPreviousNative.filter(file=>kycNativePaths.includes(file)),nativeFixturePaths=["scripts/lib/synthetic-capture-quality.mjs","tests/fixtures/meta-kyc-challenge-legacy-v2.mjs"],nativeFixtureAdditions=pilotPreviousNative.filter(file=>nativeFixturePaths.includes(file)),beforeFixtureNative=pilotPreviousNative.filter(file=>!nativeFixturePaths.includes(file)),beforeFixtureFullCi=pilotPreviousFullCi.filter(file=>!nativeFixturePaths.includes(file)),git67FullCi=[...ownBaseSpec.sourceFiles,'src/app/(identity)/cuenta/kyc-camera-session.mjs',...ownNativeAdditions].sort(),beforeOwnNative=pilotPreviousNative.filter(file=>!materialPaths.includes(file)&&!kycNativePaths.includes(file)&&!nativeFixturePaths.includes(file));
 assert.deepEqual(ownNativeAdditions,materialPaths);assert.deepEqual(kycNativeAdditions,kycNativePaths);assert.deepEqual(nativeFixtureAdditions,nativeFixturePaths);assert.equal(beforeFixtureNative.length,156);assert.equal(sha(JSON.stringify(beforeFixtureNative)),'182f6638cb9bc15cf9bcd6ff35eddf42a01f54ea8f992d92fb6417b75bee79fb');assert.equal(pilotPreviousNative.length,158);assert.equal(sha(JSON.stringify(pilotPreviousNative)),'5035544f3a72e46f6de5aa4274f0d72150147355a5705c7b5c815075d51501e1');assert.equal(beforeFixtureFullCi.length,257);assert.equal(sha(JSON.stringify(beforeFixtureFullCi)),'29c7e008e61ee1d85710b0307f80da2067a1e842611e9251538025703ae7bb60');assert.equal(pilotPreviousFullCi.length,259);assert.equal(sha(JSON.stringify(pilotPreviousFullCi)),'f76fdba0dd2f2fbe04bbad39a1c5a76e67ce1b670b4addee5dbed3198fa7a5c3');assert.equal(git67FullCi.length,250);assert.equal(sha(JSON.stringify(git67FullCi)),'aec1cd0f5025cd6c713b096b1acc8d993e4a2c680a20b16fb050de528497f3ab');
 for(const file of [...ownNativeAdditions,...kycFullCiPaths,...nativeFixturePaths]){const row=actual.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(row=>row.path===file);assert.equal(row.status,'ADDED');assert.equal(row.previousSha256,null);assert.equal(row.previousBytes,0);assert.equal(sha(historicalPilotSourceReader()(file)),row.currentSha256);assert.equal(sha(read(file).toString('utf8').replaceAll('\r\n','\n')),planBudgetCurrentSourcePin(actual,{path:file,sha256:row.currentSha256}));}
 // The current native shadow/reader stay complete; only inherited-set assertions use the authenticated pre-Pilot graph.
 const originalPilotNativeAdditions=['src/lib/approved-progress-curve-store.mjs','src/lib/approved-progress-curve.mjs','src/lib/identity-return-path.mjs','src/lib/plan-budget-csv-source.mjs'],attendanceNativeAdditions=['src/lib/attendance-chronology.mjs','src/lib/attendance-closure-policy.mjs','src/lib/attendance-closure-store.mjs','src/lib/attendance-effective-store.mjs'];
 const originalThree=['src/lib/consumption-evidence-catalog.mjs','src/lib/consumption-evidence-http.mjs','src/lib/plan-budget-csv-source.mjs'],reviewedNine=['src/lib/approved-progress-curve-store.mjs','src/lib/approved-progress-curve.mjs',...attendanceNativeAdditions,...originalThree];
 const helper='src/lib/meta-greeting.mjs',helperSha256='58afb99edb316ab6099c301723f591e88fc58fe23986bfe541defb3a528a7e57',reviewedTen=[...reviewedNine,helper].sort(),officeExpected=[{"path":"src/lib/office-chat-http.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":1694,"currentSha256":"fc3f1cb9331253705ec51ac8f4ea30a959df93281231205ec998cf4e84020459"},{"path":"src/lib/office-chat-policy.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":3294,"currentSha256":"bae94b5b44bd5ae032b86eaa6bb2aafe5ce2750b21ef1e46239ad1a44706e3b3"},{"path":"src/lib/office-chat-runtime.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":206,"currentSha256":"d006700d4f18f791c0f232076f7419ca326d7b19b019a094f643f24357adac08"},{"path":"src/lib/office-chat-store.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":19528,"currentSha256":"80afac4d2044c7e6d9270214a219f331b66ae5c62f3a1031d2f64d2bb7791f42"}],transferExpected=[{"path":"src/lib/company-number-transfer-history.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":9206,"currentSha256":"93a54473a54f7cf4417f0427561b8fcf354e05fe7dfe99839c5dc426a9706977"},{"path":"src/lib/company-number-transfer-http.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":2188,"currentSha256":"fe973397f24764b52b3c071aa3ba4b91f2dbd7ddbde217c7f90ec5bada581758"},{"path":"src/lib/company-number-transfer-policy.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":3975,"currentSha256":"77a2bc8f4b73439c807a012b9e173bc97b34314ecc34234ad07bc486224cca6b"},{"path":"src/lib/company-number-transfer-schema.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":15985,"currentSha256":"3c5bf2d68e4420d525e708e7e521f6ce3f48dddb13e73afd8d721ba43894354d"},{"path":"src/lib/company-number-transfer-store.mjs","status":"ADDED","previousSha256":null,"previousBytes":0,"currentBytes":26726,"currentSha256":"d13ce7a7eee0b179c18521ca31b8b039f05706baf1989744a2941d3835ed5f3b"}],reviewedFourteen=[...reviewedTen,...officeExpected.map(row=>row.path)].sort(),reviewedNineteen=[...reviewedFourteen,...transferExpected.map(row=>row.path)].sort(),nativeLibraryRows=pilotCompletionNativeLibrarySources(actual);
 const handoffModules=["src/lib/selfie-handoff-http.mjs","src/lib/selfie-handoff-runtime.mjs","src/lib/selfie-handoff-store.mjs"];
 const handoffNativeAdditions=handoffModules.filter(file=>current.includes(file));
 assert.deepEqual(handoffNativeAdditions,handoffModules.slice(1));
 const guideModule='src/lib/meta-pilot-identity-guide.mjs';
 assert.ok(current.includes(guideModule));
 const previousLibraryRows=nativeLibraryRows.filter(row=>row.path!==guideModule&&!handoffModules.includes(row.path));
 assert.deepEqual(nativeLibraryRows.map(row=>row.path),[...reviewedNineteen,guideModule,...handoffModules].sort());
 assert.equal(reviewedNine.length,9);assert.equal(reviewedTen.length,10);assert.equal(reviewedFourteen.length,14);assert.equal(reviewedNineteen.length,19);assert.deepEqual(previousLibraryRows.map(row=>row.path),reviewedNineteen);assert.deepEqual(previousLibraryRows.filter(row=>!transferExpected.some(transfer=>transfer.path===row.path)).map(row=>row.path),reviewedFourteen);assert.deepEqual(previousLibraryRows.filter(row=>!officeExpected.some(office=>office.path===row.path)&&!transferExpected.some(transfer=>transfer.path===row.path)).map(row=>row.path),reviewedTen);assert.deepEqual(nativeLibraryRows.map(row=>row.path).filter(file=>reviewedNine.includes(file)),reviewedNine);for(const expected of [...officeExpected,...transferExpected]){const owner=actual.planBudgetCurrentRevision.pilotCompletionAdvance.sourceChanges.find(row=>row.path===expected.path),bytes=Buffer.from(read(expected.path).toString('utf8').replaceAll('\r\n','\n'));assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key=>[key,owner?.[key]])),expected);assert.equal(bytes.length,expected.currentBytes);assert.equal(sha(bytes),expected.currentSha256);}
 const helperOwner=actual.planBudgetCurrentRevision.pilotCompletionAdvance.sourceChanges.find(row=>row.path===helper),helperBytes=Buffer.from(read(helper).toString('utf8').replaceAll('\r\n','\n'));
 assert.ok(helperOwner);assert.equal(helperOwner.status,'ADDED');assert.equal(helperOwner.previousSha256,null);assert.equal(helperOwner.previousBytes,0);assert.equal(helperOwner.currentBytes,574);assert.equal(helperOwner.currentSha256,helperSha256);assert.equal(helperBytes.length,574);assert.equal(sha(helperBytes),helperSha256);assert.equal(nativeLibraryRows.find(row=>row.path===helper).sha256,helperSha256);
 const pilotNativeAdditions=[...originalPilotNativeAdditions,...attendanceNativeAdditions].sort();for(const file of pilotNativeAdditions){const owner=actual.planBudgetCurrentRevision.pilotCompletionAdvance.sourceChanges.find(row=>row.path===file);if(file==='src/lib/identity-return-path.mjs'){assert.equal(owner.status,'MODIFIED');assert.equal(pilotPreviousNative.includes(file),false);assert.equal(sha(restorePilotCompletionPreviousSourceText(actual,file,read(file).toString('utf8'))),owner.previousSha256);}else{assert.equal(owner.status,'ADDED');assert.equal(owner.previousSha256,null);assert.equal(owner.previousBytes,0);}assert.equal(sha(read(file).toString('utf8').replaceAll('\r\n','\n')),owner.currentSha256);}const officeCurrentNativeAdditions=['src/lib/office-chat-policy.mjs','src/lib/office-chat-store.mjs'],transferCurrentNativeAdditions=transferExpected.map(row=>row.path).filter(file=>current.includes(file));assert.deepEqual(transferCurrentNativeAdditions,['src/lib/company-number-transfer-history.mjs'],'The current literal native import chain adds History; a different fresh getter result requires explicit review');const currentPilotNativeAdditions=[...pilotNativeAdditions,helper,...officeCurrentNativeAdditions,...transferCurrentNativeAdditions,guideModule,...handoffNativeAdditions].sort();assert.equal(originalPilotNativeAdditions.length,4);assert.equal(attendanceNativeAdditions.length,4);assert.equal(pilotNativeAdditions.length,8);assert.equal(officeCurrentNativeAdditions.length,2);assert.ok(officeCurrentNativeAdditions.every(file=>officeExpected.some(row=>row.path===file)));assert.deepEqual(current,[...pilotPreviousNative,...currentPilotNativeAdditions].sort());assert.ok(current.includes(helper));assert.ok(nativeSourceFiles.includes(helper));assert.ok(f.context.spec.sourceFiles.includes(helper));
 const beforeBudgetNative=beforeOwnNative.filter(file=>!budget.additions.includes(file)),nativeBudgetAdditions=beforeOwnNative.filter(file=>budget.additions.includes(file));
 const previewAdditions=['scripts/lib/plan-partida-preview-current-ci-lineage.mjs','scripts/lib/plan-partida-preview-current-ci-reviewed.mjs'];
 assert.equal(outer.contractPointer,'/extension/proofs/18/sourceFiles');assert.equal(outer.previousCount,241);assert.ok(outer.currentCount>=243);assert.ok(previewAdditions.every(file=>outer.additions.includes(file)));assert.equal(outer.currentCount,outer.previousCount+outer.additions.length);
 assert.equal(historicalFullCi.length,241);assert.equal(sha(JSON.stringify(historicalFullCi)),outer.previousPathsSha256);
 assert.equal(beforeBudgetFullCi.length,outer.currentCount);assert.equal(sha(JSON.stringify(beforeBudgetFullCi)),outer.currentPathsSha256);assert.deepEqual(beforeBudgetFullCi,[...historicalFullCi,...outer.additions].sort());
 assert.equal(ownBaseSpec.sourceFiles.length,budget.currentCount);assert.equal(sha(JSON.stringify(ownBaseSpec.sourceFiles)),budget.currentPathsSha256);assert.deepEqual(ownBaseSpec.sourceFiles,[...beforeBudgetFullCi,...budget.additions].sort());assert.deepEqual(beforeFixtureFullCi,[...git67FullCi,...kycFullCiPaths].sort());assert.deepEqual(pilotPreviousFullCi,[...beforeFixtureFullCi,...nativeFixturePaths].sort());
 assert.equal(historical.length,145);assert.equal(beforeBudgetNative.length,146);assert.deepEqual(beforeBudgetNative,[...historical,'src/lib/field-hours-report.mjs'].sort());assert.ok(nativeBudgetAdditions.includes('src/lib/plan-budget-source.mjs'));assert.deepEqual(nativeBudgetAdditions,budget.additions.filter(file=>current.includes(file)));assert.deepEqual(beforeOwnNative,[...beforeBudgetNative,...nativeBudgetAdditions].sort());assert.equal(beforeOwnNative.length,147);assert.deepEqual(beforeFixtureNative,[...beforeOwnNative,...ownNativeAdditions,...kycNativeAdditions].sort());assert.deepEqual(pilotPreviousNative,[...beforeFixtureNative,...nativeFixturePaths].sort());assert.deepEqual(nativeSourceFiles,current);assert.ok(beforeBudgetNative.every(file=>historicalFullCi.includes(file)));assert.ok(current.every(file=>f.context.spec.sourceFiles.includes(file)));
 const result=f.validate();assert.equal(result.nativeSourceCount,current.length);assert.equal(result.sourceReferences,f.context.spec.sourceFiles.length);assert.equal(result.nativeProofRewritten,false);assert.equal(result.rawNativeSha256,sha(rawBefore));assert.equal(f.evidence.get(f.proof.rawNative.path).equals(rawBefore),true);assert.deepEqual(f.proof.rawNative,referenceBefore);assert.equal(JSON.stringify(f.proof),proofBefore);assert.deepEqual(contract.participantPreanalysisCurrentRevision.nativeSourceFiles,historical);
 // Current KYC source omissions remain negative inputs, never a smaller reader or proof.
 for(const omitted of [...kycNativePaths,...attendanceNativeAdditions,...transferCurrentNativeAdditions,guideModule,...handoffNativeAdditions]){const missing=ciShadow(),raw=resealRawNative(missing,value=>{value.sourceManifest=value.sourceManifest.filter(row=>row.path!==omitted);});assert.equal(raw.sourceManifest.some(row=>row.path===omitted),false);nativeEnvelopeRejected(()=>missing.validate());}
 // New fixture dependencies remain mandatory even after a raw native receipt is resealed.
 for(const omitted of nativeFixturePaths){const missing=ciShadow(),raw=resealRawNative(missing,value=>{value.sourceManifest=value.sourceManifest.filter(row=>row.path!==omitted);});assert.equal(raw.sourceManifest.some(row=>row.path===omitted),false);nativeEnvelopeRejected(()=>missing.validate());}
 // The actual current graph and reader above remain complete. These are only
 // candidate proof mutations: neither source closure nor product imports are filtered.
 for(const [label,edit]of [
  ['missing',value=>{value.sourceManifest=value.sourceManifest.filter(row=>row.path!==helper);}],
  ['tampered-pin',value=>{value.sourceManifest.find(row=>row.path===helper).sha256='f'.repeat(64);}],
  ['foreign-helper',value=>{value.sourceManifest.find(row=>row.path===helper).path='src/lib/foreign-meta-greeting.mjs';value.sourceManifest.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}],
 ]){const changed=ciShadow(),raw=resealRawNative(changed,edit);assert.equal(raw.sourceManifest.length,label==='missing'?current.length-1:current.length);nativeEnvelopeRejected(()=>changed.validate());}
});
test('resealing an omitted current native source historical145 or same-count foreign path cannot satisfy the envelope',()=>{
 const historical=JSON.parse(read('.github/workspace-acceptance-contract.json')).participantPreanalysisCurrentRevision.nativeSourceFiles;
 for(const kind of ['omit-field-hours','omit-budget','historical145','same-count-foreign']){
  const f=ciShadow(),fake='tests/production-participant-preanalysis-current-ci-lineage.test.mjs';
  assert.equal(nativeSourceFiles.includes(fake),false);assert.equal(f.context.spec.sourceFiles.includes(fake),true);
  const value=resealRawNative(f,p=>{if(kind==='same-count-foreign'){const source=read(fake);p.sourceManifest=p.sourceManifest.map(row=>row.path==='src/lib/field-hours-report.mjs'?{path:fake,bytes:source.length,sha256:sha(source)}:row).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);}else p.sourceManifest=p.sourceManifest.filter(row=>kind==='historical145'?historical.includes(row.path):row.path!==(kind==='omit-budget'?'src/lib/plan-budget-source.mjs':'src/lib/field-hours-report.mjs'));});
  assert.equal(value.sourceManifest.length,kind==='same-count-foreign'?nativeSourceFiles.length:kind==='historical145'?historical.length:nativeSourceFiles.length-1);assert.equal(f.proof.rawNative.sha256,sha(f.evidence.get(f.proof.rawNative.path)));nativeEnvelopeRejected(()=>f.validate());
 }
});
test('a resealed native digest or source hash still requires the actual current raw source bytes',()=>{
 for(const kind of ['digest','source-hash']){
  const f=ciShadow();resealRawNative(f,p=>{if(kind==='digest')p.sourceDigest='f'.repeat(64);else p.sourceManifest.find(row=>row.path==='src/lib/field-hours-report.mjs').sha256='f'.repeat(64);},{resealSourceDigest:kind!=='digest'});
  assert.equal(f.proof.rawNative.sha256,sha(f.evidence.get(f.proof.rawNative.path)));nativeEnvelopeRejected(()=>f.validate());
 }
});
test('an altered current native reader cannot certify an unchanged envelope or unchanged raw evidence',()=>{
 const f=ciShadow(),readOriginal=f.context.readSource,rawBefore=Buffer.from(f.evidence.get(f.proof.rawNative.path));
 f.context.readSource=file=>file==='src/lib/field-hours-report.mjs'?Buffer.concat([readOriginal(file),Buffer.from('\n// changed current native dependency\n')]):readOriginal(file);
 denied(()=>f.validate());assert.equal(f.evidence.get(f.proof.rawNative.path).equals(rawBefore),true);
});
test('native AST roots and authenticated contract roots remain mandatory under attempted substitution',()=>{
 const roots=['scripts/verify-participant-kyc-preanalysis-postgres.mjs','src/app/api/identity/participants/route.js','src/app/api/meta/customer-process/route.js'],f=ciShadow(),readOriginal=f.context.readSource;
 for(const rootFile of roots)nativeEnvelopeRejected(()=>participantPreanalysisNativeSourceClosure(file=>file===rootFile?null:readOriginal(file)));
 nativeEnvelopeRejected(()=>participantPreanalysisNativeSourceClosure(file=>file===roots[0]?Buffer.concat([readOriginal(file),Buffer.from('\nexport const hidden=()=>import(unboundedNativeRoot);\n')]):readOriginal(file)));
 for(const kind of ['historical-root-omitted','full-ci-root-omitted']){
  const changed=ciShadow(),contract=JSON.parse(read('.github/workspace-acceptance-contract.json')),source=changed.context.readSource;
  if(kind==='historical-root-omitted')contract.participantPreanalysisCurrentRevision.nativeSourceFiles=contract.participantPreanalysisCurrentRevision.nativeSourceFiles.filter(file=>file!==roots[1]);
  else contract.extension.proofs.find(row=>row.id===changed.context.spec.id).sourceFiles=changed.context.spec.sourceFiles.filter(file=>file!==roots[1]);
  changed.context.readSource=file=>file==='.github/workspace-acceptance-contract.json'?Buffer.from(JSON.stringify(contract,null,2)+'\n'):source(file);denied(()=>changed.validate());
  const original=structuredClone(originalPreanalysisContract);if(kind==='historical-root-omitted')original.participantPreanalysisCurrentRevision.nativeSourceFiles=original.participantPreanalysisCurrentRevision.nativeSourceFiles.filter(file=>file!==roots[1]);else original.extension.proofs.find(row=>row.kind==='PG_PARTICIPANT_KYC_PREANALYSIS').sourceFiles=original.extension.proofs.find(row=>row.kind==='PG_PARTICIPANT_KYC_PREANALYSIS').sourceFiles.filter(file=>file!==roots[1]);denied(()=>validateParticipantPreanalysisWorkspaceContract(original));
 }
});


test('current native preanalysis advances only through Own while its frozen pin and both unit pins stay historical',()=>{
 const contract=JSON.parse(read('.github/workspace-acceptance-contract.json')),before=JSON.stringify(contract),native='scripts/verify-participant-kyc-preanalysis-postgres.mjs',helper='scripts/lib/participant-preanalysis-current-ci-lineage.mjs',rows=contract.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges,nativeRow=rows.find(r=>r.path===native),helperRow=rows.find(r=>r.path===helper);
 // Authenticate physical current bytes before using the existing historical inverse.
 const nativeText=read(native).toString().replaceAll('\r\n','\n');
 assert.equal(planBudgetCurrentSourcePin(contract,{path:native,sha256:nativeRow.currentSha256}),sha(nativeText));
 const ownContract=restorePilotCompletionPreviousContract(contract,read),ownNative=restorePilotCompletionPreviousSourceText(contract,native,nativeText);
 assert.equal(sha(ownNative),'1754c3b2971bcfb0d5d23aadf19dbe8009388030bacc7f335908de561e1493f5');assert.equal(Buffer.byteLength(ownNative),64894);
 assert.throws(()=>restorePilotCompletionPreviousSourceText(contract,native,nativeText+'\n// forged current native bytes\n'),error=>error.code==='PLAN_BUDGET_CURRENT_CI_LINEAGE_REJECTED'&&error.reason==='PILOT_SOURCE_TEXT_CURRENT');
 assert.deepEqual({sha256:nativeRow.previousSha256,bytes:nativeRow.previousBytes},{sha256:'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8',bytes:61792});assert.deepEqual({sha256:helperRow.previousSha256,bytes:helperRow.previousBytes},{sha256:'3c330d4f821d7f2c998dd17064c67ffdcc52dc3cfbd033c165af39e071333f7b',bytes:54987});
 assert.equal(contract.participantPreanalysisCurrentRevision.nativeProducerSha256,'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8');assert.equal(PARTICIPANT_PREANALYSIS_CURRENT_REVISION.nativeProducerSha256,'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8');assert.equal(planBudgetCurrentSourcePin(ownContract,{path:native,sha256:'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8'}),nativeRow.currentSha256);assert.equal(nativeRow.currentSha256,sha(ownNative));
 for(const row of contract.participantPreanalysisCurrentRevision.unitSuites)assert.equal(sha(read(row.file).toString().replaceAll('\r\n','\n')),row.sourceLfSha256);
 const result=verifyParticipantPreanalysisCurrentSources(contract,read);assert.equal(result.historicalPinsPreserved,true);assert.equal(result.nativeAcceptance,false);
 let historical=ownNative;for(const h of [...nativeRow.inverseHunks].reverse()){assert.equal(historical.slice(h.currentOffsetCharacters,h.currentOffsetCharacters+h.currentText.length),h.currentText);historical=historical.slice(0,h.currentOffsetCharacters)+h.previousText+historical.slice(h.currentOffsetCharacters+h.currentText.length);}assert.equal(sha(historical),'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8');assert.equal(Buffer.byteLength(historical),61792);
 for(const substitute of [null,Buffer.from(historical),Buffer.concat([read(native),Buffer.from('\n// forged native bytes')])])denied(()=>verifyParticipantPreanalysisCurrentSources(contract,file=>file===native?substitute:read(file)));
 denied(()=>verifyParticipantPreanalysisCurrentSources(contract,file=>file===helper?Buffer.concat([read(helper),Buffer.from('\n// forged current validator')]):read(file)));
 for(const pin of ["b2d26d253faac6b4ada5cfc8acadb224689989d4b512ef0df2e9cb79f8ac6548","1a2dc8dc09a2b52d6b9fd1a814a2e71464c2f9d63491d5077c4431fa45c4c0e7","f1e94bbb3f370c769fa4ce74fb70310b4617605d890ffacc7113fc9fce736399"]){assert.equal(planBudgetPreviousSourcePin(contract,{path:helper,sha256:pin}),pin);assert.throws(()=>planBudgetCurrentSourcePin(contract,{path:helper,sha256:pin}),error=>error.code==='PLAN_BUDGET_CURRENT_CI_LINEAGE_REJECTED'&&error.reason==='OWN_CURRENT_PIN_JOIN');}
 assert.throws(()=>planBudgetCurrentSourcePin(contract,{path:native,sha256:'f'.repeat(64)}),error=>error.code==='PLAN_BUDGET_CURRENT_CI_LINEAGE_REJECTED'&&error.reason==='OWN_SOURCE_PIN_JOIN');
 const forged=structuredClone(contract);forged.planBudgetCurrentRevision.ownRuntimeDiagnosticAdvance.sourceChanges.find(r=>r.path===native).currentSha256='d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8';assert.throws(()=>verifyPlanBudgetCurrentSources(forged,read),error=>error.code==='PLAN_BUDGET_CURRENT_CI_LINEAGE_REJECTED'&&error.reason==='IMMUTABLE_COMPANION');
 const restored=restoreOwnRuntimeDiagnosticPreviousContract(contract,read);assert.equal(restored.participantPreanalysisCurrentRevision.nativeProducerSha256,'d2fabf981cd77c28ebf4be49867f07dcf1a23ae8616848e9c0c038b8291f83d8');assert.equal(sha(JSON.stringify(restored,null,2)+'\n'),'75140c878ebd4792bf59da6aa4dbc0f2db082963c8518acf867cffc7f78f5ac0');assert.equal(JSON.stringify(contract),before);
});

// Keep historical producer identities and hashes after authenticating the whole
// current Pilot source frame. A replaced descriptor is checked as one exact
// metadata inverse; its new source path never borrows the legacy producer pin.
function assertPilotProducerAdvance(actual, ownBase, index, readSource) {
 const pilot=restorePilotCompletionPreviousContract(actual,readSource),live=actual.extension.proofs[index],previous=pilot.extension.proofs[index],prior=ownBase.extension.proofs[index];
 assert.equal(previous.producer,prior.producer);
 assert.equal(previous.producerSha256,planBudgetCurrentSourcePin(pilot,{path:previous.producer,sha256:prior.producerSha256}));
 const oldText=restorePilotCompletionPreviousSourceText(actual,previous.producer,readSource(previous.producer).toString('utf8'));
 assert.equal(sha(oldText.replaceAll('\r\n','\n')),previous.producerSha256);
 if(live.producer!==previous.producer){
  const inverse=actual.planBudgetCurrentRevision.pilotCompletionAdvance.metadataInverse.filter(row=>row.pointer==='/extension/proofs/'+index);
  assert.equal(inverse.length,1);assert.deepEqual(inverse[0].before,previous);assert.deepEqual(inverse[0].after,live);
  assert.equal(live.kind,'UI_FOCUSED_WORKSPACE_85');assert.equal(previous.kind,'UI_FOCUSED_WORKSPACE');
  assert.equal(live.producerSha256,planBudgetCurrentSourcePin(actual,{path:live.producer,sha256:live.producerSha256}));
 }else assert.equal(live.producerSha256,planBudgetCurrentSourcePin(actual,{path:live.producer,sha256:prior.producerSha256}));
 assert.equal(sha(readSource(live.producer).toString('utf8').replaceAll('\r\n','\n')),live.producerSha256);
}

// PROPOSED PURE CONTROLS ONLY — NOT EXECUTED OR ACCEPTED.
test('owned CI service context binds the actual People job and rejects incomplete foreign or 6549 CI attempts',()=>{
 const f=ownedServiceSyntheticEnvironment();assert.deepEqual(participantPreanalysisOwnedCiContext(f.environment,f.observed),f.context);
 const changes=[{CI:undefined},{CI:'false'},{GITHUB_ACTIONS:undefined},{GITHUB_ACTIONS:'false'},{GITHUB_REPOSITORY:'foreign/repository'},{GITHUB_SHA:'9'.repeat(40)},{GITHUB_JOB:'field'},{GITHUB_WORKFLOW:'Another workflow'},{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_RUN_ID:'0'},{GITHUB_RUN_ATTEMPT:'0'},{GITHUB_WORKSPACE:f.environment.GITHUB_WORKSPACE+'/foreign'},{OBRASAAS_PREANALYSIS_CI_SERVICE_ID:undefined},{OBRASAAS_PREANALYSIS_CI_SERVICE_ID:'c'.repeat(12)},{OBRASAAS_PREANALYSIS_CI_NETWORK:undefined},{OBRASAAS_PREANALYSIS_CI_NETWORK:'foreign-network'},{OBRASAAS_PREANALYSIS_CI_PUBLISHED_PORT:undefined},{OBRASAAS_PREANALYSIS_CI_PUBLISHED_PORT:'6549'},{CUTOVER_TEST_DATABASE_URL:'postgresql://cutover_test@127.0.0.1:6549/obrasaas_cutover_ci'},{DOCKER_HOST:'tcp://foreign:2375'},{DOCKER_CONTEXT:'foreign'}];
 for(const change of changes)assert.throws(()=>participantPreanalysisOwnedCiContext({...f.environment,...change},f.observed),{code:'KYC_PREANALYSIS_CI_SERVICE_REJECTED'});
 for(const change of [{head:'9'.repeat(40)},{tree:undefined},{remote:'https://github.com/foreign/repository'},{platform:'win32'},{workspace:f.observed.workspace+'/foreign'}])assert.throws(()=>participantPreanalysisOwnedCiContext(f.environment,{...f.observed,...change}),{code:'KYC_PREANALYSIS_CI_SERVICE_REJECTED'});
});

test('Docker service projections reject wrong missing foreign and ambiguous container image network or port observations',()=>{
 const f=ownedServiceSyntheticObservation();assert.deepEqual(participantPreanalysisOwnedCiEndpoint(f,f.context),{host:'172.18.0.2',port:5432});
 const edits=[p=>{delete p.inspection;},p=>{p.context.serviceId='9'.repeat(64);},p=>{p.inspection.container.id='9'.repeat(64);},p=>{p.inspection.container.running=false;},p=>{p.inspection.container.health='starting';},p=>{p.inspection.container.imageReference='postgres:latest';},p=>{p.inspection.image.id='sha256:'+'9'.repeat(64);},p=>{p.inspection.image.repoDigests=['postgres@sha256:'+'9'.repeat(64)];},p=>{p.inspection.image.repoDigests=[];},p=>{p.inspection.container.networks.foreign=structuredClone(Object.values(p.inspection.container.networks)[0]);},p=>{Object.values(p.inspection.container.networks)[0].networkId='9'.repeat(64);},p=>{Object.values(p.inspection.container.networks)[0].aliases=[];},p=>{p.inspection.network.name='github_network_'+'9'.repeat(32);},p=>{p.inspection.network.containers['9'.repeat(64)]=structuredClone(Object.values(p.inspection.network.containers)[0]);},p=>{Object.values(p.inspection.network.containers)[0].endpointId='9'.repeat(64);},p=>{Object.values(p.inspection.network.containers)[0].ipv4Address='172.18.0.9/16';},p=>{p.inspection.network.driver='host';},p=>{p.inspection.container.ports['5432/tcp'][0].hostPort='6549';},p=>{p.inspection.container.ports['5432/tcp'][0].hostIp='192.0.2.9';},p=>{p.inspection.container.ports['5432/tcp'].push(structuredClone(p.inspection.container.ports['5432/tcp'][0]));},p=>{p.inspection.container.ports['6549/tcp']=p.inspection.container.ports['5432/tcp'];},p=>{p.expectedIp='172.18.0.2';}];
 for(const edit of edits){const p=structuredClone(f);edit(p);assert.throws(()=>participantPreanalysisOwnedCiEndpoint(p,f.context),{code:'KYC_PREANALYSIS_CI_SERVICE_REJECTED'});}
});

test('archived CI needs the separate consumer observation and rejects resealed native-only endpoint claims',()=>{
 const missing=ciShadow();delete missing.proof.ownedCiServiceVerification;nativeEnvelopeRejected(()=>missing.validate());
 const nativeMissing=ciShadow();resealRawNative(nativeMissing,p=>{delete p.ownedCiService;});nativeEnvelopeRejected(()=>nativeMissing.validate());
 const edits=[p=>{p.engine.host='192.0.2.9';},p=>{p.engine.port=6549;},p=>{p.ownedCiService.context.serviceId='9'.repeat(64);},p=>{p.ownedCiService.context.networkName='github_network_'+'9'.repeat(32);},p=>{p.ownedCiService.context.runId='987654321';},p=>{p.ownedCiService.context.sourceRevision='9'.repeat(40);},p=>{p.ownedCiService.context.publishedPort=6549;},p=>{p.ownedCiService.checkedAt='2026-11-02T00:00:05.000Z';}];
 for(const edit of edits){const f=ciShadow();resealRawNative(f,edit);nativeEnvelopeRejected(()=>f.validate());}
});

test('consumer service evidence cannot be altered omitted reordered in time or rebound to a foreign execution',()=>{
 const edits=[p=>{p.checkedAt='not-a-date';},p=>{p.checkedAt='2026-11-02T00:00:03.000Z';},p=>{p.context.repository='foreign/repository';},p=>{p.context.runId='987654321';},p=>{p.context.sourceRevision='9'.repeat(40);},p=>{p.context.sourceTree='9'.repeat(40);},p=>{p.context.serviceId='9'.repeat(64);},p=>{p.context.networkName='github_network_'+'9'.repeat(32);},p=>{p.context.publishedPort=6549;},p=>{p.inspection.container.id='9'.repeat(64);},p=>{Object.values(p.inspection.network.containers)[0].ipv4Address='192.0.2.9/16';},p=>{p.inspection.container.ports['5432/tcp'][0].hostPort='6549';}];
 for(const edit of edits){const f=ciShadow();edit(f.proof.ownedCiServiceVerification);nativeEnvelopeRejected(()=>f.validate());}
});

test('local native shadows keep the original loopback fence and do not borrow an owned CI receipt',()=>{
 const local=shadow();assert.equal(verify(local).nativeCheckCount,19);
 for(const edit of [p=>{p.engine.host='172.18.0.2';},p=>{p.ownedCiService=ownedServiceSyntheticObservation();}]){const p=shadow();edit(p);nativeEnvelopeRejected(()=>verify(p));}
 const f=ciShadow(),native=JSON.parse(f.evidence.get(f.proof.rawNative.path));nativeEnvelopeRejected(()=>validateParticipantKycPreanalysisNative(native,{readSource:read,nativeSourceFiles}));
});
