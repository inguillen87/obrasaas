import {randomUUID} from 'node:crypto';
import {WorkspaceError,digest,operationId,workspaceId} from './workspace-policy.mjs';
import {canImportPlan,canApprovePlan,planContext,decodePlanSource,normalizePlanRows,normalizePlanDecision,planDecisionDigest,planImportRowRejection,PLAN_IMPORT_CONSENT,PLAN_IMPORT_SPREADSHEET_AI_CONSENT,PLAN_SPREADSHEET_AI_PROFILE,PLAN_IMPORT_SPREADSHEET_CONSENT,PLAN_IMPORT_CYP_CONSENT,PLAN_IMPORT_MONTHLY_CURVE_CONSENT,PLAN_IMPORT_CYP_CURVE_CONSENT,isPlanSourceConsent,validatePlanSourceRows,validatePlanSourceWorkbook,normalizeDocumentCurveDecision,documentCurveDecisionDigest,documentCurveUploadDigest,isDocumentCurveConsent} from './plan-import-policy.mjs';
import {PLAN_OOXML_TYPES,safePlanOoxmlAnalysis} from './plan-import-ooxml.mjs';
import {assertPrivateImageConfigured} from './private-image-upload.mjs';
import {ORGANIZATION_USAGE_STAGE} from './organization-usage-policy.mjs';
import {DOCUMENT_CURVE_CONSENT,DOCUMENT_CURVE_PROFILE,DOCUMENT_CURVE_PURPOSE,DOCUMENT_CURVE_INCONSISTENT_CODE,normalizeDocumentCurve,hasDocumentCurveSeriesValue} from './plan-import-document-curve.mjs';
import {PLAN_MEASUREMENT_PROFILE,PLAN_MEASUREMENT_PURPOSE,PLAN_MEASUREMENT_CONSENT,PLAN_MEASUREMENT_DOCUMENT_CONSENT,isPlanMeasurementConsent,normalizePlanMeasurementSource,planMeasurementSourceDigest} from './plan-measurement-source.mjs';
import {planMeasurementUploadDigest} from './plan-measurement-policy.mjs';
import {validatePlanDocumentReceipt,planDocumentCurveDigest,planDocumentCurvePagesMatch} from './plan-baseline-policy.mjs';
import {PLAN_CYP_INVESTMENT_CONSENT,PLAN_CYP_INVESTMENT_PROFILE,PLAN_CYP_INVESTMENT_PURPOSE,safeCypInvestmentAnalysis} from './plan-import-cyp-curve.mjs';
import {normalizePlanInvestmentDecision,planInvestmentDecisionDigest,planInvestmentCurveDigest,validatePlanInvestmentReceipt} from './plan-import-policy.mjs';
import {PLAN_BUDGET_SOURCE_CONSENT,PLAN_BUDGET_SOURCE_PURPOSE,PLAN_BUDGET_SOURCE_PROFILE,planBudgetSourceDigest} from './plan-budget-source.mjs';
import {PLAN_BUDGET_CSV_CONSENT,PLAN_BUDGET_CSV_PROFILE,PLAN_BUDGET_CSV_TYPE,planBudgetCsvSourceDigest} from './plan-budget-csv-source.mjs';

const fail=(code,status=409)=>{throw new WorkspaceError(code,status);};
const draftKey=(actor,project,operation)=>'plan_draft_'+digest([actor,project,operation.toLowerCase()]);
const receiptKey=(actor,project,operation)=>'plan_receipt_'+digest([actor,project,operation.toLowerCase()]);
const pending=status=>['UPLOADING','PROCESSING'].includes(status);
const budgetConsent=consent=>[PLAN_BUDGET_SOURCE_CONSENT,PLAN_BUDGET_CSV_CONSENT].includes(consent);
const financialConsent=consent=>isDocumentCurveConsent(consent)||[PLAN_IMPORT_MONTHLY_CURVE_CONSENT,PLAN_IMPORT_CYP_CURVE_CONSENT,PLAN_CYP_INVESTMENT_CONSENT].includes(consent)||budgetConsent(consent);
const budgetSource=row=>row?.metadata?.sourcePurpose===PLAN_BUDGET_SOURCE_PURPOSE||budgetConsent(row?.metadata?.consent?.version)||budgetConsent(row?.metadata?.sourceConsent)||Boolean(row?.metadata?.analysis?.budgetSource)||row?.metadata?.outcome?.draft?.budgetImport===true;
const investmentSource=row=>row?.metadata?.sourcePurpose===PLAN_CYP_INVESTMENT_PURPOSE||row?.metadata?.consent?.version===PLAN_CYP_INVESTMENT_CONSENT||row?.metadata?.sourceConsent===PLAN_CYP_INVESTMENT_CONSENT||row?.metadata?.purpose===PLAN_CYP_INVESTMENT_PURPOSE||row?.metadata?.analysis?.spreadsheet?.profile===PLAN_CYP_INVESTMENT_PROFILE||row?.metadata?.outcome?.draft?.spreadsheet?.profile===PLAN_CYP_INVESTMENT_PROFILE;
const measurementConsent=consent=>[PLAN_MEASUREMENT_CONSENT,PLAN_MEASUREMENT_DOCUMENT_CONSENT].includes(consent);
const measurementSource=row=>row?.metadata?.sourcePurpose===PLAN_MEASUREMENT_PURPOSE||measurementConsent(row?.metadata?.consent?.version)||measurementConsent(row?.metadata?.sourceConsent);
const sheetAiConsent=consent=>consent===PLAN_IMPORT_SPREADSHEET_AI_CONSENT;
const sourceProfile=consent=>sheetAiConsent(consent)?PLAN_SPREADSHEET_AI_PROFILE:consent===PLAN_BUDGET_CSV_CONSENT?PLAN_BUDGET_CSV_PROFILE:consent===PLAN_BUDGET_SOURCE_CONSENT?PLAN_BUDGET_SOURCE_PROFILE:consent===PLAN_CYP_INVESTMENT_CONSENT?PLAN_CYP_INVESTMENT_PROFILE:measurementConsent(consent)?PLAN_MEASUREMENT_PROFILE:isDocumentCurveConsent(consent)?DOCUMENT_CURVE_PROFILE:consent===PLAN_IMPORT_CYP_CONSENT?'CYP_PARTIDAS':consent===PLAN_IMPORT_MONTHLY_CURVE_CONSENT?'MONTHLY_RUBROS_CURVE':consent===PLAN_IMPORT_CYP_CURVE_CONSENT?'CYP_PARTIDAS_CURVE':'MONTHLY_RUBROS';
const sourceProfileMatches=(spreadsheet,consent)=>spreadsheet?.profile===sourceProfile(consent)&&(spreadsheet.version===2)===(consent===PLAN_IMPORT_CYP_CONSENT)&&(spreadsheet.version===3)===(consent===PLAN_IMPORT_MONTHLY_CURVE_CONSENT)&&(spreadsheet.version===4)===(consent===PLAN_IMPORT_CYP_CURVE_CONSENT)&&(spreadsheet.version===5)===(consent===PLAN_CYP_INVESTMENT_CONSENT);
const documentSource=row=>row?.metadata?.sourcePurpose===DOCUMENT_CURVE_PURPOSE||row?.metadata?.purpose===DOCUMENT_CURVE_PURPOSE||isDocumentCurveConsent(row?.metadata?.consent?.version)||isDocumentCurveConsent(row?.metadata?.sourceConsent)||row?.metadata?.analysis?.documentCurve?.profile===DOCUMENT_CURVE_PROFILE||row?.metadata?.outcome?.draft?.documentCurve?.profile===DOCUMENT_CURVE_PROFILE;
const privateCurve=row=>budgetSource(row)||investmentSource(row)||documentSource(row)||financialConsent(row?.metadata?.consent?.version)||financialConsent(row?.metadata?.sourceConsent)||[3,4,5].includes(row?.metadata?.analysis?.spreadsheet?.version)||[3,4,5].includes(row?.metadata?.outcome?.draft?.spreadsheet?.version);
const privateSourceConsent=row=>investmentSource(row)?PLAN_CYP_INVESTMENT_CONSENT:documentSource(row)?DOCUMENT_CURVE_CONSENT:financialConsent(row?.metadata?.consent?.version)?row.metadata.consent.version:financialConsent(row?.metadata?.sourceConsent)?row.metadata.sourceConsent:row?.metadata?.analysis?.spreadsheet?.version===4||row?.metadata?.outcome?.draft?.spreadsheet?.version===4?PLAN_IMPORT_CYP_CURVE_CONSENT:PLAN_IMPORT_MONTHLY_CURVE_CONSENT;
const curveAccess=(member,row)=>{if(budgetSource(row)&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurementSource(row)&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);if((privateCurve(row)||measurementSource(row))&&!canApprovePlan(member.role))fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);};
const rejectBudgetDecision=row=>{if(budgetSource(row))fail('PLAN_IMPORT_BUDGET_READ_ONLY');};
const decisionRejections=new Set(['PLAN_IMPORT_ROWS_LIMIT','PLAN_IMPORT_ROWS_INVALID','PLAN_IMPORT_DATES_INVALID','PLAN_IMPORT_DUPLICATE_ROWS','PLAN_IMPORT_REVIEW_REQUIRED','PLAN_IMPORT_REVISION_CHANGED','PLAN_IMPORT_SCHEDULE_CHANGED','PLAN_IMPORT_SOURCE_ALREADY_APPLIED','PLAN_IMPORT_SCHEDULE_TOO_LARGE']);
const uploadRejections=new Set(['PLAN_IMPORT_SOURCE_ALREADY_APPLIED','PLAN_IMPORT_SCHEDULE_TOO_LARGE']);
const uploadInputDigest=(input,source)=>digest(['plan-import-upload-command-v1',{action:'UPLOAD',consent:input.consent,operationId:input.operationId.toLowerCase(),projectId:input.projectId,scope:input.scope,source:{bytes:source.bytes.length,contentType:source.contentType,sha256:source.sha256}}]);
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const commandDigest=body=>digest(['plan-import-command-v1',canonical({...body,operationId:body.operationId.toLowerCase()})]);
const documentDecisionRejections=new Set(['PLAN_IMPORT_REVIEW_REQUIRED','PLAN_IMPORT_REVISION_CHANGED','PLAN_IMPORT_SOURCE_ALREADY_APPLIED',DOCUMENT_CURVE_INCONSISTENT_CODE,'PLAN_DOCUMENT_CURVE_VALUES_REQUIRED']);
const documentCurveDigest=planDocumentCurveDigest;
const investmentSourceSql=alias=>`(COALESCE(${alias}.metadata->>'sourcePurpose','')='${PLAN_CYP_INVESTMENT_PURPOSE}' OR COALESCE(${alias}.metadata->>'purpose','')='${PLAN_CYP_INVESTMENT_PURPOSE}' OR COALESCE(${alias}.metadata->'consent'->>'version','')='${PLAN_CYP_INVESTMENT_CONSENT}' OR COALESCE(${alias}.metadata->>'sourceConsent','')='${PLAN_CYP_INVESTMENT_CONSENT}' OR COALESCE(${alias}.metadata->'analysis'->'spreadsheet'->>'version','')='5' OR COALESCE(${alias}.metadata->'outcome'->'draft'->'spreadsheet'->>'version','')='5' OR COALESCE(${alias}.metadata->'analysis'->'spreadsheet'->>'profile','')='${PLAN_CYP_INVESTMENT_PROFILE}' OR COALESCE(${alias}.metadata->'outcome'->'draft'->'spreadsheet'->>'profile','')='${PLAN_CYP_INVESTMENT_PROFILE}')`;
const budgetSourceSql=alias=>`(COALESCE(${alias}.metadata->>'sourcePurpose','')='${PLAN_BUDGET_SOURCE_PURPOSE}' OR COALESCE(${alias}.metadata->'consent'->>'version','') IN ('${PLAN_BUDGET_SOURCE_CONSENT}','${PLAN_BUDGET_CSV_CONSENT}') OR COALESCE(${alias}.metadata->>'sourceConsent','') IN ('${PLAN_BUDGET_SOURCE_CONSENT}','${PLAN_BUDGET_CSV_CONSENT}') OR ${alias}.metadata->'analysis'->'budgetSource' IS NOT NULL OR COALESCE(${alias}.metadata->'outcome'->'draft'->>'budgetImport','')='true')`;
const financialSourceSql=alias=>`(COALESCE(${alias}.metadata->'consent'->>'version','') IN ('${PLAN_IMPORT_MONTHLY_CURVE_CONSENT}','${PLAN_IMPORT_CYP_CURVE_CONSENT}','${DOCUMENT_CURVE_CONSENT}','${PLAN_CYP_INVESTMENT_CONSENT}') OR COALESCE(${alias}.metadata->>'sourcePurpose','') IN ('${DOCUMENT_CURVE_PURPOSE}','${PLAN_CYP_INVESTMENT_PURPOSE}') OR COALESCE(${alias}.metadata->'analysis'->'spreadsheet'->>'version','') IN ('3','4','5') OR COALESCE(${alias}.metadata->'analysis'->'documentCurve'->>'profile','')='${DOCUMENT_CURVE_PROFILE}' OR COALESCE(${alias}.metadata->'reviewedCurve'->>'profile','')='${DOCUMENT_CURVE_PROFILE}')`;
const restrictedSourceSql=alias=>`(${financialSourceSql(alias)} OR ${investmentSourceSql(alias)} OR ${budgetSourceSql(alias)} OR COALESCE(${alias}.metadata->>'sourcePurpose','')='${PLAN_MEASUREMENT_PURPOSE}' OR COALESCE(${alias}.metadata->'consent'->>'version','') IN ('${PLAN_MEASUREMENT_CONSENT}','${PLAN_MEASUREMENT_DOCUMENT_CONSENT}'))`;
// The two read-only formats have separate typed validators. No CSV source is
// passed through the CyP cell/style or measurement identity contracts.
const budgetContract=(consent,contentType)=>{
 if(consent===PLAN_BUDGET_CSV_CONSENT&&contentType===PLAN_BUDGET_CSV_TYPE)return {version:1,profile:PLAN_BUDGET_CSV_PROFILE,provider:'local-csv',digest:planBudgetCsvSourceDigest};
 if(consent===PLAN_BUDGET_SOURCE_CONSENT&&PLAN_OOXML_TYPES[contentType])return {version:2,profile:PLAN_BUDGET_SOURCE_PROFILE,provider:'local-ooxml',digest:planBudgetSourceDigest};
 throw Error('Invalid budget format and consent');
};
const storedBudgetSource=row=>{
 const m=row.metadata;
 try{
  const contract=budgetContract(m.consent?.version,m.source?.contentType);
  if(m.sourcePurpose!==PLAN_BUDGET_SOURCE_PURPOSE||m.baseline!==null||m.existingTaskCount!==null||!Array.isArray(m.rows)||m.rows.length||!Array.isArray(m.extractedRows)||m.extractedRows.length||!['UPLOADING','PROCESSING','FAILED','READY'].includes(m.status)||m.decision)throw Error('Invalid budget draft');
  if(m.status!=='READY'){if(m.analysis)throw Error('Unexpected budget analysis');return null;}
  const source=m.analysis?.budgetSource;
  if(m.sourceConfirmed!==true||m.analysis?.provider!==contract.provider||m.analysis.model!==null||m.analysis.requestedModel!==null||m.analysis.reviewed!==false||source?.profile!==contract.profile||source?.sourceSha256!==m.source.sha256||source?.contentType!==m.source.contentType||source?.sourceDigest!==m.analysis.budgetDigest||contract.digest(source)!==m.analysis.budgetDigest||digest(canonical(storedBudgetDescriptor(row)))!==digest(canonical(budgetDescriptor(row,source))))throw Error('Invalid budget source');
  return source;
 }catch{fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);}
};
const budgetDescriptor=(row,source)=>{if(!source)return null;const contract=budgetContract(row.metadata.consent?.version,row.metadata.source?.contentType);return {version:contract.version,profile:contract.profile,purpose:PLAN_BUDGET_SOURCE_PURPOSE,projectId:row.metadata.projectId,sourceSha256:source.sourceSha256,sourceDigest:source.sourceDigest,...(contract.version===2?{measurementSourceDigest:source.measurementSourceDigest}:{}),rowCount:source.rows.length,currency:{code:null,status:'UNKNOWN'}};};
// A list descriptor is informational: the SQL projection omits the heavy source.
// Only an exact draft read authenticates and releases the original source facts.
const storedBudgetDescriptor=row=>{
 const m=row.metadata,d=m.analysis?.budgetDescriptor;let contract;try{contract=budgetContract(m.consent?.version,m.source?.contentType);}catch{fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);}const keys=['version','profile','purpose','projectId','sourceSha256','sourceDigest',...(contract.version===2?['measurementSourceDigest']:[]),'rowCount','currency'];
 const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
 if(m.sourcePurpose!==PLAN_BUDGET_SOURCE_PURPOSE||m.baseline!==null||m.existingTaskCount!==null||!Array.isArray(m.rows)||m.rows.length||!Array.isArray(m.extractedRows)||m.extractedRows.length||!['UPLOADING','PROCESSING','FAILED','READY'].includes(m.status)||m.decision)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
 if(m.status!=='READY'){if(m.analysis)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);return null;}
 if(m.sourceConfirmed!==true||m.analysis?.provider!==contract.provider||m.analysis.model!==null||m.analysis.requestedModel!==null||m.analysis.reviewed!==false||!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).sort().join('|')!==keys.sort().join('|')||d.version!==contract.version||d.profile!==contract.profile||d.purpose!==PLAN_BUDGET_SOURCE_PURPOSE||d.projectId!==m.projectId||d.sourceSha256!==m.source.sha256||!hash(d.sourceSha256)||!hash(d.sourceDigest)||d.sourceDigest!==m.analysis.budgetDigest||contract.version===2&&!hash(d.measurementSourceDigest)||!Number.isSafeInteger(d.rowCount)||d.rowCount<1||d.rowCount>200||!d.currency||Object.keys(d.currency).sort().join('|')!=='code|status'||d.currency.code!==null||d.currency.status!=='UNKNOWN')fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
 return structuredClone(d);
};
const storedMeasurementSource=(source,file)=>normalizePlanMeasurementSource(source,{sourceSha256:file.sha256,contentType:file.contentType});
const storedDocumentCurve=(curve,source)=>{try{const value=normalizeDocumentCurve(curve,{sourceSha256:source.sha256});if(!planDocumentCurvePagesMatch(value,source.contentType))throw Error('Image page');return value;}catch{fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);}};
// A rejected row set still needs a valid, bounded command envelope. Only the
// policy's typed row diagnostics can take this path; malformed commands cannot.
function decisionInput(body) {
 try{return {input:normalizePlanDecision(body),inputDigest:commandDigest(body)};}catch(error){
  if(!(error instanceof WorkspaceError)||!planImportRowRejection(error)||!decisionRejections.has(error.code))throw error;
  const keys=['action','draftId','expectedRevision','operationId','projectId','reason','rows','scope'];
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).sort().join('|')!==keys.sort().join('|')||!operationId(body.operationId)||!workspaceId(body.draftId)||!Number.isSafeInteger(body.expectedRevision)||body.expectedRevision<1||!['EDIT','APPLY','REJECT'].includes(body.action))fail('PLAN_IMPORT_INPUT_INVALID',400);
  planContext(body);
  return {input:{...body,operationId:body.operationId.toLowerCase()},inputDigest:commandDigest(body),rejection:error};
 }
}
const leaseExpiry=m=>{const value=m.lease?.expiresAt;return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value?value:null;};
const publicDraft=(row,includeBudgetSource=false,budgetList=false)=>{const m=row.metadata,expiry=leaseExpiry(m),budget=budgetSource(row)&&!budgetList?storedBudgetSource(row):null,investment=investmentSource(row),spreadsheet=m.analysis?.provider==='local-ooxml'?(investment?safeCypInvestmentAnalysis(m.analysis.spreadsheet):safePlanOoxmlAnalysis(m.analysis.spreadsheet)):null,doc=documentSource(row),documentCurve=doc&&m.analysis?.documentCurve?storedDocumentCurve(m.analysis.documentCurve,m.source):null,reviewedCurve=doc&&m.reviewedCurve?storedDocumentCurve(m.reviewedCurve,m.source):null;return {id:row.id,revision:m.revision,status:m.status,existingTaskCount:m.existingTaskCount,source:{contentType:m.source.contentType,bytes:m.source.bytes,sha256:m.source.sha256},rows:m.rows||[],warnings:m.warnings||[],...(budgetSource(row)?{budgetImport:true,budgetDescriptor:budgetList?storedBudgetDescriptor(row):budgetDescriptor(row,budget),...(includeBudgetSource?{budgetSource:budget?structuredClone(budget):null}:{})}:{}),...(spreadsheet?{spreadsheet:{...spreadsheet,reviewed:m.analysis.reviewed===true}}:{}),...(investment?{investmentReviewed:m.analysis?.reviewed===true&&Boolean(m.investmentReview),differenceAcknowledged:m.investmentReview?.acknowledgeDifference===true}:{}),...(doc?{documentCurve,reviewedCurve,documentReviewed:m.analysis?.reviewed===true&&reviewedCurve!==null}:{}),failure:m.failure||null,createdAt:m.createdAt,updatedAt:m.updatedAt,processingExpired:Boolean(pending(m.status)&&expiry&&Date.parse(expiry)<=Date.now()),...(pending(m.status)?{processingExpiresAt:expiry}:{}),decision:m.decision||null,sourceAvailable:m.sourceConfirmed===true,...(m.usage?{usage:m.usage}:{}),...(privateCurve(row)?{financialSource:true}:{}),...(measurementSource(row)?{measurementImport:true,measurementSource:m.analysis?.measurementSource?storedMeasurementSource(m.analysis.measurementSource,m.source):null,sourceDigest:m.analysis?.measurementSource?planMeasurementSourceDigest(storedMeasurementSource(m.analysis.measurementSource,m.source)):null}:{})};};
const DOCUMENT_SCHEDULE_BASELINE_VERSION=2;
const taskColumns=`id,title,status::text AS status,progress,to_char("startsAt",'YYYY-MM-DD') AS "startsOn",to_char("endsAt",'YYYY-MM-DD') AS "endsOn",to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US') AS revision`;
export function createPlanImport({workspace,put,get,analyzer,usage=null,environment=()=>process.env}) {
 if(typeof workspace?.projectOperation!=='function'||typeof put!=='function'||typeof get!=='function'||typeof analyzer?.analyze!=='function')throw new TypeError('Explicit plan import adapters required');
 if(usage!==null&&['reserve','fence','observe','unknown','lockBeforeProject'].some(key=>typeof usage[key]!=='function'))throw new TypeError('Explicit usage port required');
 const run=(s,c,w,f,beforeProject)=>workspace.projectOperation(s,c,w,f,beforeProject);
 const usageLock=usage?(client,member)=>usage.lockBeforeProject(client,member):undefined;
 const sharedSensitivity=async(client,member,projectId,rowOrSha)=>{
  if(canApprovePlan(member.role)&&!member.channelProof)return;
  const sha256=typeof rowOrSha==='string'?rowOrSha:rowOrSha?.metadata?.source?.sha256||rowOrSha?.metadata?.sourceSha256||rowOrSha?.metadata?.outcome?.draft?.source?.sha256;
  if(!/^[a-f0-9]{64}$/.test(sha256||''))return;
  const financial=(await client.query(`SELECT f.id,f.metadata FROM public."AuditLog" f WHERE f."organizationId"=$1 AND f."entityId"=$2 AND f.action='plan.import.draft' AND f.metadata->'source'->>'sha256'=$3 AND ${canApprovePlan(member.role)?budgetSourceSql('f'):restrictedSourceSql('f')} LIMIT 1`,[member.organizationId,projectId,sha256])).rows;
  // Authorized financial roles retain the existing document/curve channel flow;
  // a stored budget source remains unavailable through every channel profile.
  if(financial.some(value=>value.metadata?.source?.sha256===sha256&&(budgetSource(value)||!canApprovePlan(member.role)&&(privateCurve(value)||measurementSource(value)))))fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);
 };
 const observedDraft=async(client,member,row,includeBudgetSource=false,budgetList=false)=>{curveAccess(member,row);if(investmentSource(row)){if(['READY','APPLIED','REJECTED'].includes(row.metadata.status))investmentDraft(row);if(row.metadata.investmentReview)await validateInvestmentReview(client,member,row);}if(documentSource(row)){if(['READY','APPLIED','REJECTED'].includes(row.metadata.status))documentDraft(row);if(row.metadata.reviewedCurve)await validateDocumentReview(client,member,row);}return publicDraft(usage&&row.metadata.usage&&typeof usage.projectProjection==='function'?{...row,metadata:{...row.metadata,usage:await usage.projectProjection(client,member,row)}}:row,includeBudgetSource,budgetList);};
 const permission=(member,approval=false)=>{if(!(approval?canApprovePlan(member.role):canImportPlan(member.role)))fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);};
 const baseline=async(client,projectId,version=1)=>{
  const rows=(await client.query(`SELECT ${taskColumns} FROM public."Task" WHERE "projectId"=$1 ORDER BY id LIMIT 5001`,[projectId])).rows;
  if(rows.length>5000)fail('PLAN_IMPORT_SCHEDULE_TOO_LARGE',413);
  const snapshot={hash:digest(rows),count:rows.length};
  // Keep the original hash readable on rollback. New document drafts also compare the plan without approved progress.
  if(version===DOCUMENT_SCHEDULE_BASELINE_VERSION)snapshot.plannedHash=digest(rows.map(({id,title,startsOn,endsOn})=>[id,title,startsOn,endsOn]));
  return snapshot;
 };
 const assertSourceUnused=async(client,member,projectId,sha256,document=false,investment=false)=>{
  const purpose=investment?`AND (COALESCE(metadata->>'sourcePurpose','')='${PLAN_CYP_INVESTMENT_PURPOSE}' OR COALESCE(metadata->'consent'->>'version','')='${PLAN_CYP_INVESTMENT_CONSENT}')`:`AND COALESCE(metadata->'consent'->>'version','') ${document?'=':'<>'} '${DOCUMENT_CURVE_CONSENT}'${document?'':` AND COALESCE(metadata->>'sourcePurpose','') <> '${PLAN_CYP_INVESTMENT_PURPOSE}' AND COALESCE(metadata->'consent'->>'version','') <> '${PLAN_CYP_INVESTMENT_CONSENT}'`}`;
  const applied=(await client.query(`SELECT id FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='plan.import.draft' AND metadata->>'status'='APPLIED' AND metadata->'source'->>'sha256'=$3 ${purpose} LIMIT 1`,[member.organizationId,projectId,sha256])).rows;
  if(applied.length)fail('PLAN_IMPORT_SOURCE_ALREADY_APPLIED');
 };
 const draft=async(client,member,projectId,id,lock=false)=>{
  if(!workspaceId(id))fail('PLAN_IMPORT_DRAFT_UNAVAILABLE',404);
  const row=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "entityId"=$3 AND action='plan.import.draft' ${lock?'FOR UPDATE':''}`,[id,member.organizationId,projectId])).rows[0];
  if(row?.metadata?.version!==1||row.metadata.projectId!==projectId)fail('PLAN_IMPORT_DRAFT_UNAVAILABLE',404);curveAccess(member,row);await sharedSensitivity(client,member,projectId,row);return row;
 };
 async function update(client,row,patch,lease) {
  const metadata={...row.metadata,...patch,revision:row.metadata.revision+1,updatedAt:new Date().toISOString()};
  const result=await client.query(`UPDATE public."AuditLog" SET metadata=$2::jsonb WHERE id=$1 AND action='plan.import.draft' ${lease?"AND metadata->'lease'->>'token'=$3 AND metadata->'lease'->>'expiresAt'=$4 AND $4::timestamptz>clock_timestamp()":''} RETURNING id`,[row.id,JSON.stringify(metadata),...(lease?[lease,leaseExpiry(row.metadata)]:[])]);
  if(lease&&result.rows.length!==1)fail('PLAN_IMPORT_PROCESSING_EXPIRED');return {id:row.id,metadata};
 }
 async function storedSource(source) {
  const value=await get(source.pathname,{access:'private',useCache:false,abortSignal:AbortSignal.timeout(20000)});
  let url;try{url=new URL(value?.blob?.url||'');}catch{await value?.stream?.cancel?.().catch(()=>{});fail('PLAN_IMPORT_STORAGE_UNCONFIRMED',503);}
  if(value.statusCode!==200||value.blob.pathname!==source.pathname||value.blob.size!==source.bytes||value.blob.contentType?.split(';')[0]!==source.contentType||url.protocol!=='https:'||!/^[-a-z0-9]+\.private\.blob\.vercel-storage\.com$/.test(url.hostname)||url.username||url.password||url.port||url.search||url.hash||url.pathname!=='/'+source.pathname){await value?.stream?.cancel?.().catch(()=>{});fail('PLAN_IMPORT_STORAGE_UNCONFIRMED',503);}
   const reader=value.stream?.getReader();if(!reader)fail('PLAN_IMPORT_STORAGE_UNCONFIRMED',503);let size=0;const parts=[];
  try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.byteLength;if(size>source.bytes)fail('PLAN_IMPORT_SOURCE_INTEGRITY',503);parts.push(Buffer.from(item.value));}
   let sourceFile;try{sourceFile=decodePlanSource(Buffer.concat(parts),source.contentType);}catch{fail('PLAN_IMPORT_SOURCE_INTEGRITY',503);}if(sourceFile.bytes.length!==source.bytes||sourceFile.sha256!==source.sha256)fail('PLAN_IMPORT_SOURCE_INTEGRITY',503);return sourceFile;
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 }
 const ownedLease=(row,lease)=>{if(row.metadata.lease?.token!==lease||!pending(row.metadata.status))fail('PLAN_IMPORT_REVISION_CHANGED');const expiry=leaseExpiry(row.metadata);if(!expiry)fail('PLAN_IMPORT_LEASE_INVALID');if(Date.parse(expiry)<=Date.now())fail('PLAN_IMPORT_PROCESSING_EXPIRED');};
 const receipt=async(client,member,projectId,key)=>{const row=(await client.query(`SELECT id,"organizationId","actorId","entityId",action,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND "entityId"=$4 AND action='plan.import.decision'`,[receiptKey(member.actorId,projectId,key),member.organizationId,member.actorId,projectId])).rows[0];curveAccess(member,row);await sharedSensitivity(client,member,projectId,row);return row;};
 const uploadReceipt=async(client,member,projectId,key)=>{const row=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND "entityId"=$4 AND action='plan.import.upload'`,[receiptKey(member.actorId,projectId,key),member.organizationId,member.actorId,projectId])).rows[0];curveAccess(member,row);return row;};
 const uploadOutcome=(member,projectId,row,operation)=>{
  const m=row.metadata,o=m?.outcome;
  if(row.id!==receiptKey(member.actorId,projectId,operation)||m?.version!==1||m.projectId!==projectId||!o||Object.keys(o).sort().join('|')!=='action|code|definitive|inputDigest|operationId|phase|proof|recordedAt|reservationStarted|saved|state|taskEffects|taskSnapshots'||o.state!=='REJECTED'||o.saved!==false||o.definitive!==true||o.phase!=='PRE_RESERVATION'||o.proof!=='AUDITED_UPLOAD'||o.reservationStarted!==false||o.taskEffects!==false||o.action!=='UPLOAD'||!uploadRejections.has(o.code)||!operationId(o.operationId)||o.operationId!==operation.toLowerCase()||o.inputDigest!==m.inputDigest||m.requestDigest!==m.inputDigest||!/^[a-f0-9]{64}$/.test(o.inputDigest)||typeof o.recordedAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(o.recordedAt)||!Number.isFinite(Date.parse(o.recordedAt))||new Date(o.recordedAt).toISOString()!==o.recordedAt||!Array.isArray(o.taskSnapshots)||o.taskSnapshots.length)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
  return {replayed:true,receiptId:row.id,...o,tasks:[]};
 };
 const receiptOutcome=async(client,projectId,row,member)=>{
  if(row.metadata.version===3)return validatePlanInvestmentReceipt(row,{organizationId:member.organizationId,actorId:member.actorId,projectId});
  if(row.metadata.version===2)return documentReceiptOutcome(member,projectId,row);
  if(row.metadata.outcome?.state==='REJECTED'){
   const m=row.metadata,o=m.outcome;
   if(m.version!==1||m.projectId!==projectId||!decisionRejections.has(o.code)||o.phase!=='PRE_DECISION'||o.saved!==false||o.definitive!==true||o.taskEffects!==false||!operationId(o.operationId)||!['EDIT','APPLY','REJECT'].includes(o.action)||!workspaceId(o.draftId)||!Number.isSafeInteger(o.expectedRevision)||o.expectedRevision<1||o.inputDigest!==m.inputDigest||!/^[a-f0-9]{64}$/.test(o.inputDigest)||!Array.isArray(o.taskSnapshots)||o.taskSnapshots.length)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
   return {replayed:true,receiptId:row.id,...o,tasks:[]};
  }
  const outcome=row.metadata.outcome,ids=outcome.taskSnapshots?.map(t=>t.id)||[];
  const tasks=ids.length?(await client.query(`SELECT ${taskColumns} FROM public."Task" WHERE "projectId"=$1 AND id=ANY($2::text[]) ORDER BY id`,[projectId,ids])).rows:[];
  if(tasks.length!==ids.length)fail('PLAN_IMPORT_RECEIPT_INTEGRITY');return {saved:true,receiptId:row.id,...outcome,tasks};
 };
 const documentReceiptOutcome=(member,projectId,row)=>validatePlanDocumentReceipt(row,{organizationId:member.organizationId,actorId:member.actorId,projectId});
 function documentDraft(row){
  const m=row.metadata;
  if(m.sourcePurpose!==DOCUMENT_CURVE_PURPOSE||m.consent?.version!==DOCUMENT_CURVE_CONSENT||m.analysis?.provider!=='openai'||m.analysis.requestedModel!=='gpt-4o'||!/^gpt-4o(?:-\d{4}-\d{2}-\d{2})?$/.test(m.analysis.model||'')||m.sourceConfirmed!==true||m.baseline!==null||m.existingTaskCount!==null||!Array.isArray(m.rows)||m.rows.length||!Array.isArray(m.extractedRows)||m.extractedRows.length||!['application/pdf','image/png','image/jpeg','image/webp'].includes(m.source?.contentType))fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
  return storedDocumentCurve(m.analysis.documentCurve,m.source);
 }
 async function validateDocumentReview(client,member,row){
  const m=row.metadata,original=documentDraft(row),review=m.documentReview,reviewed=storedDocumentCurve(m.reviewedCurve,m.source);
  if(m.analysis.reviewed!==true||!review||!workspaceId(review.actorId)||!/^plan_receipt_[a-f0-9]{64}$/.test(review.receiptId||'')||!Number.isSafeInteger(review.revision)||review.revision<2||review.revision>2147483647||review.sourceCurveDigest!==documentCurveDigest(original)||review.reviewedCurveDigest!==documentCurveDigest(reviewed)||m.status==='READY'&&m.revision!==review.revision)fail('PLAN_IMPORT_REVIEW_REQUIRED');
  const recorded=(await client.query(`SELECT id,"organizationId","actorId","entityId",action,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "entityId"=$3 AND action='plan.import.decision'`,[review.receiptId,member.organizationId,m.projectId])).rows[0];
  const outcome=validatePlanDocumentReceipt(recorded,{organizationId:member.organizationId,actorId:review.actorId,projectId:m.projectId});
  if(outcome.action!=='REVIEW_CURVE'||outcome.draft.id!==row.id||outcome.recordedAt!==review.recordedAt||outcome.draft.revision!==review.revision||digest(canonical(outcome.draft.documentCurve))!==digest(canonical(original))||digest(canonical(outcome.draft.reviewedCurve))!==digest(canonical(reviewed)))fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
  return reviewed;
 }
 function investmentDraft(row){
  const m=row.metadata,source=safeCypInvestmentAnalysis(m.analysis?.spreadsheet);
  if(m.sourcePurpose!==PLAN_CYP_INVESTMENT_PURPOSE||m.consent?.version!==PLAN_CYP_INVESTMENT_CONSENT||m.analysis?.provider!=='local-ooxml'||m.analysis.model!==null||m.analysis.requestedModel!==null||typeof m.analysis.reviewed!=='boolean'||m.sourceConfirmed!==true||m.baseline!==null||m.existingTaskCount!==null||!Array.isArray(m.rows)||m.rows.length||!Array.isArray(m.extractedRows)||m.extractedRows.length||!PLAN_OOXML_TYPES[m.source?.contentType]||!source||source.sourceSha256!==m.source.sha256)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
  return source;
 }
 async function validateInvestmentReview(client,member,row){
  const m=row.metadata,source=investmentDraft(row),review=m.investmentReview;
  const keys=['receiptId','actorId','recordedAt','revision','sourceCurveDigest','acknowledgeDifference','reason'];
  if(!review||Object.keys(review).sort().join('|')!==keys.sort().join('|')||m.analysis.reviewed!==true||!workspaceId(review.actorId)||!/^plan_receipt_[a-f0-9]{64}$/.test(review.receiptId||'')||!Number.isSafeInteger(review.revision)||review.revision<2||review.revision>2147483647||review.sourceCurveDigest!==planInvestmentCurveDigest(source)||typeof review.acknowledgeDifference!=='boolean'||source.comparison.status==='DIFFERENT'&&!review.acknowledgeDifference||m.status==='READY'&&m.revision!==review.revision)fail('PLAN_IMPORT_REVIEW_REQUIRED');
  const recorded=(await client.query(`SELECT id,"organizationId","actorId","entityId",action,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "entityId"=$3 AND action='plan.import.decision'`,[review.receiptId,member.organizationId,m.projectId])).rows[0];
  const outcome=validatePlanInvestmentReceipt(recorded,{organizationId:member.organizationId,actorId:review.actorId,projectId:m.projectId});
  if(outcome.action!=='REVIEW_INVESTMENT'||outcome.state!=='RECORDED'||outcome.draft.id!==row.id||outcome.recordedAt!==review.recordedAt||outcome.draft.revision!==review.revision||recorded.metadata.sourceCurveDigest!==review.sourceCurveDigest||recorded.metadata.request.acknowledgeDifference!==review.acknowledgeDifference||recorded.metadata.request.reason!==review.reason||planInvestmentCurveDigest(outcome.draft.spreadsheet)!==planInvestmentCurveDigest(source))fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
  return source;
 }
 async function decideInvestment(session,body){
  const input=normalizePlanInvestmentDecision(body),inputDigest=planInvestmentDecisionDigest(input);
  return run(session,input,true,async(client,member,scope)=>{
   permission(member,true);
   const previous=await receipt(client,member,input.projectId,input.operationId);
   if(await uploadReceipt(client,member,input.projectId,input.operationId))fail('PLAN_IMPORT_OPERATION_CONFLICT');
   if(previous){if(previous.metadata.version!==3||previous.metadata.inputDigest!==inputDigest)fail('PLAN_IMPORT_OPERATION_CONFLICT');return {scope,projectId:input.projectId,...validatePlanInvestmentReceipt(previous,{organizationId:member.organizationId,actorId:member.actorId,projectId:input.projectId})};}
   const row=await draft(client,member,input.projectId,input.draftId,true),m=row.metadata,id=receiptKey(member.actorId,input.projectId,input.operationId),source=(rejectBudgetDecision(row),investmentDraft(row)),sourceCurveDigest=planInvestmentCurveDigest(source);
   let rejection=null;
   try{
    if(m.revision!==input.expectedRevision||m.status!=='READY'||m.revision>=2147483647)fail('PLAN_IMPORT_REVISION_CHANGED');
    if(input.action==='REVIEW_INVESTMENT'){
     if(source.comparison.status==='DIFFERENT'&&!input.acknowledgeDifference)fail('PLAN_IMPORT_REVIEW_REQUIRED');
    }else if(input.action==='APPLY_INVESTMENT'){
     if(m.analysis.reviewed!==true||!m.investmentReview)fail('PLAN_IMPORT_REVIEW_REQUIRED');
     await validateInvestmentReview(client,member,row);
     if(input.acknowledgeDifference!==m.investmentReview.acknowledgeDifference)fail('PLAN_IMPORT_REVIEW_REQUIRED');
     await assertSourceUnused(client,member,input.projectId,m.source.sha256,false,true);
    }
   }catch(error){if(!(error instanceof WorkspaceError)||!['PLAN_IMPORT_REVIEW_REQUIRED','PLAN_IMPORT_REVISION_CHANGED','PLAN_IMPORT_SOURCE_ALREADY_APPLIED'].includes(error.code))throw error;rejection=error;}
   const recordedAt=new Date().toISOString();let outcome,reviewReceiptId=m.investmentReview?.receiptId||null;
   if(rejection)outcome={action:input.action,operationId:input.operationId,draftId:input.draftId,expectedRevision:input.expectedRevision,inputDigest,state:'REJECTED',definitive:true,phase:'PRE_DECISION',saved:false,taskEffects:false,baselineEffects:false,code:rejection.code,taskSnapshots:[],recordedAt};
   else{
    const patch=input.action==='REVIEW_INVESTMENT'?{analysis:{...m.analysis,reviewed:true},decision:null,investmentReview:{receiptId:id,actorId:member.actorId,recordedAt,revision:m.revision+1,sourceCurveDigest,acknowledgeDifference:input.acknowledgeDifference,reason:input.reason}}:{status:input.action==='APPLY_INVESTMENT'?'APPLIED':'REJECTED',decision:{action:input.action,actorId:member.actorId,reason:input.reason,recordedAt,receiptId:id}};
    if(input.action==='REVIEW_INVESTMENT')reviewReceiptId=id;
    const saved=await update(client,row,patch);
    outcome={action:input.action,operationId:input.operationId,expectedRevision:input.expectedRevision,inputDigest,state:'RECORDED',definitive:true,phase:'COMMITTED',saved:true,taskEffects:false,baselineEffects:false,draft:publicDraft(saved),taskSnapshots:[],recordedAt};
   }
   const metadata={version:3,purpose:PLAN_CYP_INVESTMENT_PURPOSE,organizationId:member.organizationId,projectId:input.projectId,actorId:member.actorId,operationId:input.operationId,sourceSha256:m.source.sha256,sourceConsent:PLAN_CYP_INVESTMENT_CONSENT,requestDigest:inputDigest,inputDigest,request:input,sourceCurveDigest,reviewReceiptId,outcome};
   await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.decision','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify(metadata)]);
   return {scope,projectId:input.projectId,...validatePlanInvestmentReceipt({id,organizationId:member.organizationId,actorId:member.actorId,entityId:input.projectId,action:'plan.import.decision',metadata},{organizationId:member.organizationId,actorId:member.actorId,projectId:input.projectId}),replayed:false};
  });
 }
 async function decideDocument(session,body){
  const input=normalizeDocumentCurveDecision(body),inputDigest=documentCurveDecisionDigest(input);
  return run(session,input,true,async(client,member,scope)=>{
   permission(member,true);
   const previous=await receipt(client,member,input.projectId,input.operationId);
   if(await uploadReceipt(client,member,input.projectId,input.operationId))fail('PLAN_IMPORT_OPERATION_CONFLICT');
   if(previous){if(previous.metadata.version!==2||previous.metadata.inputDigest!==inputDigest)fail('PLAN_IMPORT_OPERATION_CONFLICT');return {scope,projectId:input.projectId,...documentReceiptOutcome(member,input.projectId,previous)};}
   const row=await draft(client,member,input.projectId,input.draftId,true),m=row.metadata,id=receiptKey(member.actorId,input.projectId,input.operationId);
   rejectBudgetDecision(row);if(!isDocumentCurveConsent(m.consent?.version))fail('PLAN_IMPORT_INPUT_INVALID',400);
   const original=documentDraft(row);let reviewed=m.reviewedCurve?storedDocumentCurve(m.reviewedCurve,m.source):null,rejection=null;
   try{
    if(m.revision!==input.expectedRevision||m.status!=='READY'||m.revision>=2147483647)fail('PLAN_IMPORT_REVISION_CHANGED');
    if(input.action==='REVIEW_CURVE'){
     if(input.curve.sourceSha256!==m.source.sha256)fail('PLAN_IMPORT_REVIEW_REQUIRED');
     if(!planDocumentCurvePagesMatch(input.curve,m.source.contentType))fail('PLAN_IMPORT_DOCUMENT_CURVE_INVALID',400);
     reviewed=storedDocumentCurve(input.curve,m.source);
    }else if(input.action==='APPLY_CURVE'){
     if(m.analysis.reviewed!==true||!m.reviewedCurve||!m.documentReview)fail('PLAN_IMPORT_REVIEW_REQUIRED');
     reviewed=await validateDocumentReview(client,member,row);
     if(reviewed.coherence.status==='INCONSISTENT')fail(DOCUMENT_CURVE_INCONSISTENT_CODE);
     if(!hasDocumentCurveSeriesValue(reviewed))fail('PLAN_DOCUMENT_CURVE_VALUES_REQUIRED');
     await assertSourceUnused(client,member,input.projectId,m.source.sha256,true);
    }
   }catch(error){if(!(error instanceof WorkspaceError)||!documentDecisionRejections.has(error.code))throw error;rejection=error;}
   const recordedAt=new Date().toISOString();let outcome,reviewReceiptId=m.documentReview?.receiptId||null;
   if(rejection)outcome={action:input.action,operationId:input.operationId,draftId:input.draftId,expectedRevision:input.expectedRevision,inputDigest,state:'REJECTED',definitive:true,phase:'PRE_DECISION',saved:false,taskEffects:false,baselineEffects:false,code:rejection.code,taskSnapshots:[],recordedAt};
   else{
    const patch=input.action==='REVIEW_CURVE'?{reviewedCurve:reviewed,analysis:{...m.analysis,reviewed:true},documentReview:{receiptId:id,actorId:member.actorId,recordedAt,revision:m.revision+1,sourceCurveDigest:documentCurveDigest(original),reviewedCurveDigest:documentCurveDigest(reviewed)}}:{status:input.action==='APPLY_CURVE'?'APPLIED':'REJECTED',decision:{action:input.action,actorId:member.actorId,reason:input.reason,recordedAt,receiptId:id}};
    if(input.action==='REVIEW_CURVE')reviewReceiptId=id;
    const saved=await update(client,row,patch);
    outcome={action:input.action,operationId:input.operationId,expectedRevision:input.expectedRevision,inputDigest,state:'RECORDED',definitive:true,phase:'COMMITTED',saved:true,taskEffects:false,baselineEffects:false,draft:publicDraft(saved),taskSnapshots:[],recordedAt};
   }
   const metadata={version:2,purpose:DOCUMENT_CURVE_PURPOSE,organizationId:member.organizationId,projectId:input.projectId,actorId:member.actorId,operationId:input.operationId,sourceSha256:m.source.sha256,sourceConsent:DOCUMENT_CURVE_CONSENT,requestDigest:inputDigest,inputDigest,request:input,sourceCurveDigest:documentCurveDigest(original),reviewReceiptId,reviewedCurveDigest:reviewed?documentCurveDigest(reviewed):null,outcome};
   await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.decision','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify(metadata)]);
   return {scope,projectId:input.projectId,...documentReceiptOutcome(member,input.projectId,{id,organizationId:member.organizationId,actorId:member.actorId,entityId:input.projectId,action:'plan.import.decision',metadata}),replayed:false};
  });
 }
 return {
  async read(session,context) {
   // Exact receipt reads take the canonical Project lock without writing data,
   // so an in-flight finalization commits before lease expiry is classified.
   planContext(context);return run(session,context,Boolean(context.operationId),async(client,member,scope)=>{
    permission(member);
    if(context.operationId){if(!operationId(context.operationId))fail('PLAN_IMPORT_INPUT_INVALID',400);const recorded=await receipt(client,member,context.projectId,context.operationId);if(recorded)return {scope,projectId:context.projectId,state:'RECORDED',...await receiptOutcome(client,context.projectId,recorded,member)};
     const prior=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND "entityId"=$4 AND action='plan.import.draft'`,[draftKey(member.actorId,context.projectId,context.operationId),member.organizationId,member.actorId,context.projectId])).rows[0];
     if(!prior){const rejected=await uploadReceipt(client,member,context.projectId,context.operationId);if(rejected)return {scope,projectId:context.projectId,...uploadOutcome(member,context.projectId,rejected,context.operationId)};return {scope,projectId:context.projectId,state:'NOT_OBSERVED',definitive:false};}
     curveAccess(member,prior);await sharedSensitivity(client,member,context.projectId,prior);const found=await observedDraft(client,member,prior);return found.processingExpired?{scope,projectId:context.projectId,operationId:context.operationId.toLowerCase(),state:'EXPIRED',saved:false,definitive:true,draft:found}:{scope,projectId:context.projectId,state:'RECORDED',draft:found};
    }
    if(context.draftId){const row=await draft(client,member,context.projectId,context.draftId);return {scope,projectId:context.projectId,...(budgetSource(row)?{canApprove:canApprovePlan(member.role)&&!member.channelProof}:{}),draft:await observedDraft(client,member,row,true)};}
    const records=(await client.query(`SELECT id,CASE WHEN ${budgetSourceSql('"AuditLog"')} THEN metadata #- '{analysis,budgetSource}' ELSE metadata END AS metadata FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='plan.import.draft' ${!canApprovePlan(member.role)||member.channelProof?`AND NOT ${budgetSourceSql('"AuditLog"')}`:''} ${canApprovePlan(member.role)?'':"AND COALESCE(metadata->'consent'->>'version','') <> 'plan-spreadsheet-monthly-curve-v3' AND COALESCE(metadata->'consent'->>'version','') <> 'plan-spreadsheet-cyp-curve-v4' AND COALESCE(metadata->'analysis'->'spreadsheet'->>'version','') <> '3' AND COALESCE(metadata->'analysis'->'spreadsheet'->>'version','') <> '4' AND COALESCE(metadata->>'sourceConsent','') NOT IN ('plan-spreadsheet-monthly-curve-v3','plan-spreadsheet-cyp-curve-v4') AND COALESCE(metadata->'outcome'->'draft'->'spreadsheet'->>'version','') NOT IN ('3','4')"+` AND COALESCE(metadata->>'sourcePurpose','') <> '${PLAN_MEASUREMENT_PURPOSE}' AND COALESCE(metadata->'consent'->>'version','') NOT IN ('${PLAN_MEASUREMENT_CONSENT}','${PLAN_MEASUREMENT_DOCUMENT_CONSENT}') AND COALESCE(metadata->>'sourcePurpose','') <> '${DOCUMENT_CURVE_PURPOSE}' AND COALESCE(metadata->'consent'->>'version','') <> '${DOCUMENT_CURVE_CONSENT}' AND COALESCE(metadata->'analysis'->'documentCurve'->>'profile','') <> '${DOCUMENT_CURVE_PROFILE}' AND COALESCE(metadata->'reviewedCurve'->>'profile','') <> '${DOCUMENT_CURVE_PROFILE}' AND NOT ${investmentSourceSql('"AuditLog"')} AND NOT EXISTS (SELECT 1 FROM public."AuditLog" f WHERE f."organizationId"=$1 AND f."entityId"=$2 AND f.action='plan.import.draft' AND f.metadata->'source'->>'sha256'="AuditLog".metadata->'source'->>'sha256' AND ${restrictedSourceSql('f')})`} ORDER BY "createdAt" DESC,id DESC LIMIT 21`,[member.organizationId,context.projectId])).rows.filter(row=>(!budgetSource(row)||canApprovePlan(member.role)&&!member.channelProof)&&(canApprovePlan(member.role)||!privateCurve(row)&&!measurementSource(row)));
    return {scope,projectId:context.projectId,canApprove:canApprovePlan(member.role),drafts:await Promise.all(records.slice(0,20).map(row=>observedDraft(client,member,row,false,true))),truncated:records.length>20};
   });
  },
  async source(session,context) {
   planContext(context);const source=await run(session,context,false,async(client,member)=>{permission(member);const row=await draft(client,member,context.projectId,context.draftId);if(!row.metadata.sourceConfirmed)fail('PLAN_IMPORT_STORAGE_UNCONFIRMED',503);return row.metadata.source;});
   const file=await storedSource(source);
   // Verify access again after remote storage; revoked membership cannot receive bytes.
   await run(session,context,false,async(client,member)=>{permission(member);await draft(client,member,context.projectId,context.draftId);});return file;
  },
  async attach(session,input) {
   planContext(input);if(!operationId(input.operationId)||![PLAN_IMPORT_CONSENT,PLAN_IMPORT_SPREADSHEET_AI_CONSENT,PLAN_IMPORT_SPREADSHEET_CONSENT,PLAN_IMPORT_CYP_CONSENT,PLAN_IMPORT_MONTHLY_CURVE_CONSENT,PLAN_IMPORT_CYP_CURVE_CONSENT,PLAN_CYP_INVESTMENT_CONSENT,DOCUMENT_CURVE_CONSENT,PLAN_MEASUREMENT_CONSENT,PLAN_MEASUREMENT_DOCUMENT_CONSENT,PLAN_BUDGET_SOURCE_CONSENT,PLAN_BUDGET_CSV_CONSENT].includes(input.consent))fail('PLAN_IMPORT_CONSENT_REQUIRED',400);
   const sourceFile=decodePlanSource(input.source?.bytes,input.source?.contentType);if(!isPlanSourceConsent(sourceFile.contentType,input.consent))fail('PLAN_IMPORT_CONSENT_REQUIRED',400);
   // Authorize the intended purpose and any existing private copy of this SHA
   // before opening the workbook. The multipart route defers ZIP parsing here.
   await run(session,input,false,async(client,member)=>{permission(member,financialConsent(input.consent)||measurementConsent(input.consent));if(budgetConsent(input.consent)&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurementConsent(input.consent)&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);await sharedSensitivity(client,member,input.projectId,sourceFile.sha256);});
   await validatePlanSourceWorkbook(sourceFile,input);
   const budget=budgetConsent(input.consent),measurement=isPlanMeasurementConsent(input.consent,sourceFile.contentType),doc=isDocumentCurveConsent(input.consent),investment=input.consent===PLAN_CYP_INVESTMENT_CONSENT,documentDigest=doc?documentCurveUploadDigest({...input,source:{bytes:sourceFile.bytes.length,contentType:sourceFile.contentType,sha256:sourceFile.sha256}}):null,requestDigest=doc?documentDigest:digest([input.projectId,input.scope,input.consent,sourceFile.sha256]),inputDigest=doc?documentDigest:measurement?planMeasurementUploadDigest(input,sourceFile):uploadInputDigest(input,sourceFile),lease=randomUUID();
   const reservation=await run(session,input,true,async(client,member,scope)=>{
    permission(member,financialConsent(input.consent)||measurement);if(budget&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurement&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);await sharedSensitivity(client,member,input.projectId,sourceFile.sha256);const id=draftKey(member.actorId,input.projectId,input.operationId);
    const previous=(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "actorId"=$3 AND action='plan.import.draft'`,[id,member.organizationId,member.actorId])).rows[0];
    if(previous){if(previous.metadata.requestDigest!==requestDigest)fail('PLAN_IMPORT_OPERATION_CONFLICT');return {done:{scope,projectId:input.projectId,saved:true,replayed:true,draft:await observedDraft(client,member,previous)}};}
    const rejected=await uploadReceipt(client,member,input.projectId,input.operationId);if(rejected){if(rejected.metadata.inputDigest!==inputDigest)fail('PLAN_IMPORT_OPERATION_CONFLICT');return {done:{scope,projectId:input.projectId,...uploadOutcome(member,input.projectId,rejected,input.operationId)}};}
    if(await receipt(client,member,input.projectId,input.operationId))fail('PLAN_IMPORT_OPERATION_CONFLICT');
    const baselineVersion=input.consent===PLAN_IMPORT_CONSENT||sheetAiConsent(input.consent)?DOCUMENT_SCHEDULE_BASELINE_VERSION:1;
    let schedule;try{if(measurement){const used=(await client.query(`SELECT id FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND action='plan.import.draft' AND metadata->>'sourcePurpose'=$3 AND metadata->>'status'='APPLIED' AND metadata->'source'->>'sha256'=$4 LIMIT 1`,[member.organizationId,input.projectId,PLAN_MEASUREMENT_PURPOSE,sourceFile.sha256])).rows;if(used.length)fail('PLAN_IMPORT_SOURCE_ALREADY_APPLIED');}else if(!budget)await assertSourceUnused(client,member,input.projectId,sourceFile.sha256,doc,investment);schedule=doc||measurement||investment||budget?{hash:null,count:null}:await baseline(client,input.projectId,baselineVersion);}catch(error){
     if(!(error instanceof WorkspaceError)||!uploadRejections.has(error.code))throw error;
     const id=receiptKey(member.actorId,input.projectId,input.operationId),outcome={state:'REJECTED',saved:false,definitive:true,reservationStarted:false,phase:'PRE_RESERVATION',proof:'AUDITED_UPLOAD',taskEffects:false,code:error.code,operationId:input.operationId.toLowerCase(),action:'UPLOAD',inputDigest,taskSnapshots:[],recordedAt:new Date().toISOString()};
     await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.upload','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify({version:1,projectId:input.projectId,requestDigest:inputDigest,inputDigest,...(financialConsent(input.consent)||measurement?{sourceConsent:input.consent}:{}),outcome})]);return {done:{scope,projectId:input.projectId,replayed:false,receiptId:id,...outcome,tasks:[]}};
    }
    const now=new Date().toISOString(),source={contentType:sourceFile.contentType,bytes:sourceFile.bytes.length,sha256:sourceFile.sha256,pathname:`obrasaas/plan-import/v1/${digest([member.organizationId,input.projectId,member.actorId,input.operationId.toLowerCase(),sourceFile.sha256])}/cronograma.${sourceFile.extension}`};
    const metadata={version:1,projectId:input.projectId,requestDigest,baseline:schedule.hash,existingTaskCount:schedule.count,...(baselineVersion===DOCUMENT_SCHEDULE_BASELINE_VERSION?{baselineVersion,plannedBaseline:schedule.plannedHash}:{}),...(budget?{sourcePurpose:PLAN_BUDGET_SOURCE_PURPOSE,rows:[],extractedRows:[]}:{}),...(measurement?{sourcePurpose:PLAN_MEASUREMENT_PURPOSE,rows:[],extractedRows:[],measurementReview:null}:{}),...(doc?{sourcePurpose:DOCUMENT_CURVE_PURPOSE,rows:[],extractedRows:[],reviewedCurve:null,documentReview:null}:{}),...(investment?{sourcePurpose:PLAN_CYP_INVESTMENT_PURPOSE,rows:[],extractedRows:[],investmentReview:null}:{}),revision:1,status:'UPLOADING',source,sourceConfirmed:false,consent:{version:input.consent,actorId:member.actorId,recordedAt:now},lease:{token:lease,expiresAt:new Date(Date.now()+10*60000).toISOString()},createdAt:now,updatedAt:now};
    await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.draft','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify(metadata)]);return {id,source};
   });
   if(reservation.done)return reservation.done;
   let extraction,confirmed=false,usageReservation=null,latestUsage=null;
   try {
    assertPrivateImageConfigured(environment());
    try{await storedSource(reservation.source);}catch(error){if(error.code==='PLAN_IMPORT_SOURCE_INTEGRITY')throw error;
     try{await put(reservation.source.pathname,sourceFile.bytes,{access:'private',contentType:sourceFile.contentType,addRandomSuffix:false,allowOverwrite:false,cacheControlMaxAge:60,abortSignal:AbortSignal.timeout(20000)});}catch{/* Confirm the deterministic object after uncertain delivery; never overwrite. */}
     await storedSource(reservation.source);
    }confirmed=true;
    const prepared=await run(session,input,true,async(client,member,scope)=>{permission(member,financialConsent(input.consent)||measurement);if(budget&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurement&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);const row=await draft(client,member,input.projectId,reservation.id,true);ownedLease(row,lease);
     if(usage&&(!PLAN_OOXML_TYPES[sourceFile.contentType]||sheetAiConsent(input.consent))&&!budget){usageReservation=await usage.reserve(client,member,{projectId:input.projectId,draftId:reservation.id,operationId:input.operationId,stage:ORGANIZATION_USAGE_STAGE,sourceSha256:sourceFile.sha256,requestDigest,consentVersion:input.consent,requestedModel:'gpt-4o'});latestUsage=usageReservation.usage||null;
      if(usageReservation.deferred||usageReservation.done){const saved=await update(client,row,{status:'FAILED',sourceConfirmed:true,failure:usageReservation.code||'ORGANIZATION_USAGE_ALREADY_DISPATCHED',lease:null,...(latestUsage?{usage:latestUsage}:{})},lease);return {done:{scope,projectId:input.projectId,saved:true,replayed:false,draft:publicDraft(saved)}};}
     }
     await update(client,row,{status:'PROCESSING',sourceConfirmed:true,...(latestUsage?{usage:latestUsage}:{})},lease);return {};
    },usageLock);
    if(prepared.done)return prepared.done;
    // Provider and private storage IO run outside the canonical transaction.
    const usageObserver=usageReservation?.capability?{
     clientRequestId:latestUsage.receiptId,
     beforeExternal:async()=>{await run(session,input,true,async(client,member)=>{permission(member,financialConsent(input.consent)||measurement);if(budget&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurement&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);const row=await draft(client,member,input.projectId,reservation.id,true);ownedLease(row,lease);if(row.metadata.sourceConfirmed!==true||row.metadata.source.sha256!==sourceFile.sha256||doc&&row.metadata.consent?.version!==DOCUMENT_CURVE_CONSENT)fail('PLAN_IMPORT_SOURCE_INTEGRITY',503);const result=await usage.fence(client,member,usageReservation.capability);if(result.deferred)fail(result.code,409);},usageLock);latestUsage={...latestUsage,state:'DISPATCHED'};},
     observe:async fact=>{latestUsage=await usage.observe(usageReservation.capability,fact);},
     unknown:async()=>{latestUsage=await usage.unknown(usageReservation.capability);}
    }:null;
    extraction=await analyzer.analyze(sourceFile,{profile:sourceProfile(input.consent),...(doc?{consent:DOCUMENT_CURVE_CONSENT}:measurement||investment||budget||sheetAiConsent(input.consent)?{consent:input.consent}:{}),...(usageObserver?{usageObserver}:{})});
    if(extraction?.success===true){
     if(budget){const source=extraction.budgetSource,contract=budgetContract(input.consent,sourceFile.contentType);if(extraction.provider!==contract.provider||extraction.model!==null||extraction.requestedModel!==null||!Array.isArray(extraction.rows)||extraction.rows.length||source?.profile!==contract.profile||source?.sourceSha256!==sourceFile.sha256||source?.contentType!==sourceFile.contentType||contract.digest(source)!==source?.sourceDigest)fail('PLAN_IMPORT_BUDGET_SOURCE_INVALID',400);extraction={success:true,provider:contract.provider,model:null,requestedModel:null,rows:[],warnings:[],budgetSource:source};}
     else if(measurement){const local=Boolean(PLAN_OOXML_TYPES[sourceFile.contentType]);if(local?extraction.provider!=='local-ooxml'||extraction.model!==null||extraction.requestedModel!==null:extraction.provider!=='openai'||extraction.requestedModel!=='gpt-4o'||!/^gpt-4o(?:-\d{4}-\d{2}-\d{2})?$/.test(extraction.model||''))fail('PLAN_IMPORT_MEASUREMENT_SOURCE_INVALID',400);extraction={...extraction,measurementSource:storedMeasurementSource(extraction.measurementSource,sourceFile),rows:[]};}
     else if(doc){if(extraction.provider!=='openai'||extraction.requestedModel!=='gpt-4o'||!/^gpt-4o(?:-\d{4}-\d{2}-\d{2})?$/.test(extraction.model||'')||!Array.isArray(extraction.rows)||extraction.rows.length)fail('PLAN_IMPORT_DOCUMENT_CURVE_INVALID',400);extraction={...extraction,documentCurve:storedDocumentCurve(extraction.documentCurve,sourceFile),rows:[]};}
     else if(investment){const spreadsheet=safeCypInvestmentAnalysis(extraction.spreadsheet);if(extraction.provider!=='local-ooxml'||extraction.model!==null||extraction.requestedModel!==null||!Array.isArray(extraction.rows)||extraction.rows.length||!spreadsheet||spreadsheet.sourceSha256!==sourceFile.sha256)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);extraction={...extraction,spreadsheet,rows:[],warnings:Array.isArray(extraction.warnings)?extraction.warnings.slice(0,20):[]};}
     else{const sheetAi=sheetAiConsent(input.consent);if(sheetAi&&(extraction.provider!=='openai'||extraction.requestedModel!=='gpt-4o'||!/^gpt-4o(?:-\d{4}-\d{2}-\d{2})?$/.test(extraction.model||'')||extraction.spreadsheet))fail('PLAN_IMPORT_FILE_INVALID',400);const spreadsheet=PLAN_OOXML_TYPES[sourceFile.contentType]&&!sheetAi?safePlanOoxmlAnalysis(extraction.spreadsheet):null;if(PLAN_OOXML_TYPES[sourceFile.contentType]&&!sheetAi&&(extraction.provider!=='local-ooxml'||!spreadsheet||!sourceProfileMatches(spreadsheet,input.consent)))fail('PLAN_IMPORT_FILE_INVALID',400);const extractedRows=normalizePlanRows(extraction.rows);validatePlanSourceRows(extractedRows,spreadsheet,extractedRows);if(spreadsheet&&spreadsheet.rowCount!==extractedRows.length)fail('PLAN_IMPORT_FILE_INVALID',400);extraction={success:true,rows:extractedRows,warnings:Array.isArray(extraction.warnings)?extraction.warnings.slice(0,20):[],provider:extraction.provider,model:extraction.model,requestedModel:extraction.requestedModel,...(spreadsheet?{spreadsheet}:{})};}
    }
   }catch(error){if(error instanceof WorkspaceError&&['WORKSPACE_CONTEXT_CHANGED','WORKSPACE_MEMBERSHIP_REQUIRED','WORKSPACE_PROJECT_UNAVAILABLE','PLAN_IMPORT_PERMISSION_REQUIRED'].includes(error.code))throw error;extraction={success:false,code:error instanceof WorkspaceError&&error.code==='ORGANIZATION_USAGE_COVERAGE_EXPIRED'?error.code:budget&&error instanceof WorkspaceError&&/^PLAN_IMPORT_BUDGET_[A-Z_]+$/.test(error.code)?error.code:confirmed?'AI_REQUEST_UNCONFIRMED':'PLAN_IMPORT_STORAGE_UNCONFIRMED'};}
   return run(session,input,true,async(client,member,scope)=>{
    permission(member,financialConsent(input.consent)||measurement);if(budget&&member.channelProof)fail('PLAN_IMPORT_PERMISSION_REQUIRED',403);if(measurement&&member.channelProof)fail('PLAN_MEASUREMENT_PERMISSION_REQUIRED',403);const row=await draft(client,member,input.projectId,reservation.id,true);ownedLease(row,lease);
    const saved=await update(client,row,{...(latestUsage?{usage:latestUsage}:{}),...(extraction?.success===true?{status:'READY',sourceConfirmed:true,rows:extraction.rows,extractedRows:extraction.rows,warnings:extraction.warnings,analysis:{provider:extraction.provider,model:extraction.model,requestedModel:extraction.requestedModel,reviewed:false,...(extraction.spreadsheet?{spreadsheet:extraction.spreadsheet}:{}),...(doc?{documentCurve:extraction.documentCurve}:{}),...(measurement?{measurementSource:extraction.measurementSource}:{}),...(budget?{budgetSource:extraction.budgetSource,budgetDigest:extraction.budgetSource.sourceDigest,budgetDescriptor:budgetDescriptor(row,extraction.budgetSource)}:{})},lease:null}:{status:'FAILED',sourceConfirmed:confirmed,failure:/^[A-Z_]{1,80}$/.test(extraction?.code||'')?extraction.code:'AI_RESPONSE_UNCONFIRMED',lease:null})},lease);
    return {scope,projectId:input.projectId,saved:true,replayed:false,draft:publicDraft(saved)};
   });
  },
  async decide(session,body,{requestBytes=0}={}) {
   if(['REVIEW_INVESTMENT','APPLY_INVESTMENT','REJECT_INVESTMENT'].includes(body?.action))return decideInvestment(session,body);
   if(['REVIEW_CURVE','APPLY_CURVE'].includes(body?.action)||body&&Object.hasOwn(body,'curve'))return decideDocument(session,body);
   const normalized=decisionInput(body),{input,inputDigest}=normalized;
   // Preserve normalized v1 fingerprints for all existing successful receipts.
   const requestDigest=normalized.rejection?digest(['plan-import-rejected-decision-v1',inputDigest]):planDecisionDigest(input);
   return run(session,input,true,async(client,member,scope)=>{
    permission(member,input.action!=='EDIT');
    // Financial drafts stay private even for typed rejections and retries.
    if(!canApprovePlan(member.role))await draft(client,member,input.projectId,input.draftId);
    if(normalized.rejection){const purposeDraft=await draft(client,member,input.projectId,input.draftId);rejectBudgetDecision(purposeDraft);if(investmentSource(purposeDraft))fail('PLAN_IMPORT_INPUT_INVALID',400);if(measurementSource(purposeDraft))fail('PLAN_MEASUREMENT_SEPARATE_REVIEW_REQUIRED',409);}
    if(requestBytes>256*1024){const largeDraft=await draft(client,member,input.projectId,input.draftId),m=largeDraft.metadata;const cyp=m.consent?.version===PLAN_IMPORT_CYP_CONSENT&&m.analysis?.spreadsheet?.version===2||m.consent?.version===PLAN_IMPORT_CYP_CURVE_CONSENT&&m.analysis?.spreadsheet?.version===4;if(!cyp||!sourceProfileMatches(m.analysis.spreadsheet,m.consent.version)||!safePlanOoxmlAnalysis(m.analysis.spreadsheet))fail('PLAN_IMPORT_INPUT_INVALID',413);}
    const previous=await receipt(client,member,input.projectId,input.operationId);
    if(await uploadReceipt(client,member,input.projectId,input.operationId))fail('PLAN_IMPORT_OPERATION_CONFLICT');
    if(previous){if([2,3].includes(previous.metadata.version)||previous.metadata.requestDigest!==requestDigest||previous.metadata.outcome?.state==='REJECTED'&&previous.metadata.inputDigest!==inputDigest)fail('PLAN_IMPORT_OPERATION_CONFLICT');return {scope,projectId:input.projectId,replayed:true,...await receiptOutcome(client,input.projectId,previous,member)};}
    const id=receiptKey(member.actorId,input.projectId,input.operationId),taskSnapshots=[];
    let row,rejection=normalized.rejection;
    // No Task or draft writes are permitted before this preflight finishes.
    if(!rejection)try{
     row=await draft(client,member,input.projectId,input.draftId,true);rejectBudgetDecision(row);
     if(documentSource(row)||investmentSource(row))fail('PLAN_IMPORT_INPUT_INVALID',400);
     if(measurementSource(row))fail('PLAN_MEASUREMENT_SEPARATE_REVIEW_REQUIRED',409);
     if(row.metadata.revision!==input.expectedRevision||row.metadata.status!=='READY')fail('PLAN_IMPORT_REVISION_CHANGED');
     if(PLAN_OOXML_TYPES[row.metadata.source.contentType]&&!sheetAiConsent(row.metadata.consent?.version)&&!sourceProfileMatches(row.metadata.analysis?.spreadsheet,row.metadata.consent?.version)||sheetAiConsent(row.metadata.consent?.version)&&(!PLAN_OOXML_TYPES[row.metadata.source.contentType]||row.metadata.analysis?.provider!=='openai'||row.metadata.analysis?.spreadsheet)||[2,3,4].includes(row.metadata.analysis?.spreadsheet?.version)&&!PLAN_OOXML_TYPES[row.metadata.source.contentType])fail('PLAN_IMPORT_REVIEW_REQUIRED');
     if(input.rows)validatePlanSourceRows(input.rows,row.metadata.analysis?.spreadsheet,row.metadata.extractedRows,{complete:input.action==='APPLY'});
     if(input.action==='APPLY'){
      // jsonb may reorder object keys; compare reviewed values canonically.
      // Keep command/receipt fingerprints unchanged for existing operations.
      if(PLAN_OOXML_TYPES[row.metadata.source.contentType]&&!sheetAiConsent(row.metadata.consent?.version)&&(row.metadata.analysis?.provider!=='local-ooxml'||row.metadata.analysis.reviewed!==true||!safePlanOoxmlAnalysis(row.metadata.analysis.spreadsheet)||digest(canonical(input.rows))!==digest(canonical(row.metadata.rows))))fail('PLAN_IMPORT_REVIEW_REQUIRED');
      await assertSourceUnused(client,member,input.projectId,row.metadata.source.sha256);
      const baselineVersion=Object.hasOwn(row.metadata,'baselineVersion')?row.metadata.baselineVersion:1;
      if(baselineVersion!==1&&(baselineVersion!==DOCUMENT_SCHEDULE_BASELINE_VERSION||row.metadata.consent?.version!==PLAN_IMPORT_CONSENT&&!sheetAiConsent(row.metadata.consent?.version)))fail('PLAN_IMPORT_SCHEDULE_CHANGED');
      const schedule=await baseline(client,input.projectId,baselineVersion);
      if(baselineVersion===DOCUMENT_SCHEDULE_BASELINE_VERSION
       ?schedule.plannedHash!==row.metadata.plannedBaseline
       :schedule.hash!==row.metadata.baseline)fail('PLAN_IMPORT_SCHEDULE_CHANGED');
     }
    }catch(error){if(!(error instanceof WorkspaceError)||!decisionRejections.has(error.code))throw error;rejection=error;}
    if(rejection){
     // Row diagnostics may be detected before the draft is loaded. Resolve its
     // privacy classification without changing the legacy rejection outcome.
     const rejectedDraft=row||(await client.query(`SELECT id,metadata FROM public."AuditLog" WHERE id=$1 AND "organizationId"=$2 AND "entityId"=$3 AND action='plan.import.draft'`,[input.draftId,member.organizationId,input.projectId])).rows[0];
     curveAccess(member,rejectedDraft);
     const outcome={state:'REJECTED',saved:false,definitive:true,phase:'PRE_DECISION',taskEffects:false,code:rejection.code,operationId:input.operationId,action:input.action,draftId:input.draftId,expectedRevision:input.expectedRevision,inputDigest,taskSnapshots:[],recordedAt:new Date().toISOString()};
     await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.decision','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify({version:1,projectId:input.projectId,requestDigest,inputDigest,...(privateCurve(rejectedDraft)?{sourceConsent:privateSourceConsent(rejectedDraft)}:{}),outcome})]);
     return {scope,projectId:input.projectId,replayed:false,receiptId:id,...outcome,tasks:[]};
    }
    const m=row.metadata;
    if(input.action==='APPLY') {
     if([2,4].includes(m.analysis?.spreadsheet?.version)){
      const records=input.rows.map((item,index)=>({id:'task_'+randomUUID().replaceAll('-',''),title:item.title,startsOn:item.startsOn,endsOn:item.endsOn,metadata:{source:'authorized-plan-import',planImport:{version:m.analysis.spreadsheet.version===4?4:1,draftId:row.id,receiptId:id,sourceSha256:m.source.sha256,row:index+1,evidence:item.evidence,profile:m.analysis.spreadsheet.profile,code:item.code,parentCode:item.parentCode,groups:m.analysis.spreadsheet.groups.filter(group=>item.code.startsWith(group.code+'.')).map(group=>({code:group.code,parentCode:group.parentCode,title:group.title}))}}}));
      const parameters=[],values=records.map(record=>{const offset=parameters.length;parameters.push(record.id,input.projectId,record.title,record.startsOn,record.endsOn,JSON.stringify(record.metadata));return `($${offset+1},$${offset+2},$${offset+3},'BACKLOG',0,$${offset+4}::date,$${offset+5}::date,$${offset+6}::jsonb,clock_timestamp())`;});
      const created=(await client.query(`INSERT INTO public."Task"(id,"projectId",title,status,progress,"startsAt","endsAt",metadata,"updatedAt") VALUES ${values.join(',')} RETURNING ${taskColumns}`,parameters)).rows;
      const byId=new Map(created.map(task=>[task.id,task]));if(created.length!==records.length||byId.size!==records.length)fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);
      for(const record of records){if(!byId.has(record.id))fail('PLAN_IMPORT_RECEIPT_INTEGRITY',503);taskSnapshots.push(byId.get(record.id));}
     }else for(const [index,item] of input.rows.entries()) {
      const taskId='task_'+randomUUID().replaceAll('-','');
      await client.query(`INSERT INTO public."Task"(id,"projectId",title,status,progress,"startsAt","endsAt",metadata,"updatedAt") VALUES($1,$2,$3,'BACKLOG',0,$4::date,$5::date,$6::jsonb,clock_timestamp())`,[taskId,input.projectId,item.title,item.startsOn,item.endsOn,JSON.stringify({source:'authorized-plan-import',planImport:{version:m.analysis?.spreadsheet?.version===3?3:1,draftId:row.id,receiptId:id,sourceSha256:m.source.sha256,row:index+1,evidence:item.evidence,...(m.analysis?.spreadsheet?.version===3?{profile:'MONTHLY_RUBROS_CURVE',sourceRowId:item.sourceRowId}:{})}})]);
      taskSnapshots.push((await client.query(`SELECT ${taskColumns} FROM public."Task" WHERE id=$1 AND "projectId"=$2`,[taskId,input.projectId])).rows[0]);
     }
    }
    const recordedAt=new Date().toISOString(),decision={action:input.action,actorId:member.actorId,reason:input.reason,recordedAt,receiptId:id};
    const saved=await update(client,row,{status:input.action==='APPLY'?'APPLIED':input.action==='REJECT'?'REJECTED':'READY',...(input.rows?{rows:input.rows}:{}),...(input.action==='EDIT'&&m.analysis?.provider==='local-ooxml'?{analysis:{...m.analysis,reviewed:true}}:{}),...(input.action==='EDIT'?{}:{decision})});
    const outcome={action:input.action,draft:publicDraft(saved),taskSnapshots,recordedAt};
    await client.query(`INSERT INTO public."AuditLog"(id,"organizationId","actorId",action,"entityType","entityId",metadata) VALUES($1,$2,$3,'plan.import.decision','Project',$4,$5::jsonb)`,[id,member.organizationId,member.actorId,input.projectId,JSON.stringify({version:1,projectId:input.projectId,requestDigest,inputDigest,sourceSha256:m.source.sha256,...(financialConsent(m.consent.version)?{sourceConsent:m.consent.version}:{}),beforeRevision:m.revision,beforeRows:m.rows,reviewedRows:input.rows,reason:input.reason,outcome})]);
    return {scope,projectId:input.projectId,saved:true,replayed:false,receiptId:id,...outcome,tasks:taskSnapshots};
   });
  }
 };
}
