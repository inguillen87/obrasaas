import { WorkspaceError, workspaceId, operationId, requireWorkspaceIdentity, digest } from './workspace-policy.mjs';
import { boundedBody } from './workspace-http.mjs';
import { boundedFieldMultipart } from './field-media.mjs';
import { canApproveProgress } from './field-operations-policy.mjs';
import {fieldHoursCsv} from './field-hours-report.mjs';
export const fieldHeaders={'Cache-Control':'private, no-store, max-age=0','Vary':'Cookie, Authorization','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply=(body,status=200)=>Response.json(body,{status,headers:fieldHeaders});
async function identity(request,verify) {
  const session=await verify(request.headers);
  if(!session.authenticated&&['IDENTITY_PROVIDER_UNAVAILABLE','IDENTITY_CONFIGURATION_PENDING','IDENTITY_CONFIGURATION_PENDING'].includes(session.code))throw new WorkspaceError('IDENTITY_PROVIDER_UNAVAILABLE',503);
  requireWorkspaceIdentity(session);
  if(request.headers.get('sec-fetch-site')==='cross-site'||(request.method==='POST'&&request.headers.get('origin')!=='https://obrasaas.com'))throw new WorkspaceError('WORKSPACE_ORIGIN_REJECTED',403);
  return session;
}
function context(params,extra=[]) {
  for(const key of params.keys())if(!['projectId','scope',...extra].includes(key)||params.getAll(key).length!==1)throw new WorkspaceError('FIELD_QUERY_INVALID');
  const input={projectId:params.get('projectId'),scope:params.get('scope')};
  if(!workspaceId(input.projectId)||!/^[a-f0-9]{64}$/.test(input.scope||''))throw new WorkspaceError('FIELD_QUERY_INVALID');return input;
}
const failed=error=>reply({saved:false,code:error instanceof WorkspaceError?error.code:'FIELD_OPERATION_UNCONFIRMED'},error instanceof WorkspaceError?error.status:503);
export function createFieldHandlers({verify,operations}) {
  const handle=async request=>{try{
    const session=await identity(request,verify),params=new URL(request.url).searchParams;
    if(request.method==='POST'){if(params.size)throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await operations.save(session,await boundedBody(request)));}
    if(request.method!=='GET')return reply({code:'METHOD_NOT_ALLOWED'},405);
    if(params.has('closureWorkerId')||params.has('closureShiftId')){
      const input=context(params,['closureWorkerId','closureShiftId']);
      if(params.size!==4||![params.get('closureWorkerId'),params.get('closureShiftId')].every(workspaceId))throw new WorkspaceError('FIELD_QUERY_INVALID');
      return reply(await operations.attendanceClosureView(session,{...input,workerId:params.get('closureWorkerId'),shiftId:params.get('closureShiftId')}));
    }
    if(['progressCurveTaskId','progressCurveCursor'].some(key=>params.has(key))){
      const input=context(params,['progressCurveTaskId','progressCurveCursor']);
      if(!workspaceId(params.get('progressCurveTaskId'))||params.has('progressCurveCursor')&&(!params.get('progressCurveCursor')||params.get('progressCurveCursor').length>1200))throw new WorkspaceError('FIELD_QUERY_INVALID');
      return reply(await operations.progressCurve(session,{...input,taskId:params.get('progressCurveTaskId'),...(params.has('progressCurveCursor')?{cursor:params.get('progressCurveCursor')}:{})}));
    }
    if(['hoursFrom','hoursUntil','hoursTimeZone','hoursFormat','expectedHoursDigest'].some(key=>params.has(key))){
      const input=context(params,['hoursFrom','hoursUntil','hoursTimeZone','hoursFormat','expectedHoursDigest']),format=params.get('hoursFormat');
      if(!['json','csv'].includes(format)||params.size!==(format==='csv'?7:6)||!['hoursFrom','hoursUntil','hoursTimeZone','hoursFormat'].every(key=>params.has(key))||format==='json'&&params.has('expectedHoursDigest')||format==='csv'&&!/^[a-f0-9]{64}$/.test(params.get('expectedHoursDigest')||''))throw new WorkspaceError('FIELD_QUERY_INVALID');
      const report=await operations.hoursReport(session,{...input,period:{fromDate:params.get('hoursFrom'),untilDate:params.get('hoursUntil'),timeZone:params.get('hoursTimeZone')}});
      if(format==='json')return reply(report);
      const file=fieldHoursCsv(report,params.get('expectedHoursDigest'));
      return new Response(file.csv,{headers:{...fieldHeaders,'Content-Type':'text/csv; charset=utf-8','Content-Disposition':`attachment; filename="${file.filename}"`,'Content-Security-Policy':"default-src 'none'; sandbox",'X-ObraSaaS-Hours-Digest':file.digest}});
    }
    const input=context(params,['executionView','executionMandateId','operationId','proposalId','afterMovement','afterConsumption','consumptionId','afterAdjustment','adjustmentId','inventoryFilter','shiftId','closingEventId','journeyCursor','reviewSection','reviewFilter','afterReview','reviewId','reviewAccessStamp']);
    if(params.has('executionView')){if(params.size!==3||params.get('executionView')!=='1')throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await operations.executionView(session,input));}
    if(params.has('executionMandateId')){if(params.size!==3||!workspaceId(params.get('executionMandateId')))throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await operations.executionMandate(session,{...input,executionMandateId:params.get('executionMandateId')}));}
    if(params.has('inventoryFilter')){
      const keys=['afterMovement','afterConsumption','consumptionId','afterAdjustment','adjustmentId'],selected=keys.filter(key=>params.has(key)),inventoryFilter=params.get('inventoryFilter');
      if([...params.keys()].some(key=>!['projectId','scope','inventoryFilter',...keys].includes(key))||!['PENDING','ALL'].includes(inventoryFilter)||selected.length>1||selected.some(key=>!workspaceId(params.get(key)))||inventoryFilter==='PENDING'&&selected.some(key=>['consumptionId','adjustmentId'].includes(key)))throw new WorkspaceError('INVENTORY_QUERY_INVALID');
      return reply(await operations.inventoryHistory(session,{...input,inventoryFilter,...Object.fromEntries(selected.map(key=>[key,params.get(key)]))}));
    }
    if(['reviewSection','reviewFilter','afterReview','reviewId','reviewAccessStamp'].some(key=>params.has(key))){
      if([...params.keys()].some(key=>!['projectId','scope','reviewSection','reviewFilter','afterReview','reviewId','reviewAccessStamp'].includes(key))||!['EVIDENCE','PROGRESS','ATTENDANCE'].includes(params.get('reviewSection'))||!['PENDING','ALL'].includes(params.get('reviewFilter'))||['afterReview','reviewId'].some(key=>params.has(key)&&!workspaceId(params.get(key)))||params.has('afterReview')&&params.has('reviewId')||params.has('reviewId')&&params.get('reviewFilter')!=='ALL'||['afterReview','reviewId','reviewAccessStamp'].some(key=>params.has(key))&&!/^[a-f0-9]{64}$/.test(params.get('reviewAccessStamp')||''))throw new WorkspaceError('FIELD_QUERY_INVALID');
      return reply(await operations.reviewPage(session,{...input,reviewSection:params.get('reviewSection'),reviewFilter:params.get('reviewFilter'),...(params.has('afterReview')?{afterReview:params.get('afterReview')}:{}) ,...(params.has('reviewId')?{reviewId:params.get('reviewId')}:{}) ,...(params.has('reviewAccessStamp')?{reviewAccessStamp:params.get('reviewAccessStamp')}:{})}));
    }
    if(params.has('journeyCursor')){if(params.size!==3||!params.get('journeyCursor')||params.get('journeyCursor').length>1024)throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await operations.read(session,{...input,journeyCursor:params.get('journeyCursor')}));}
    const shiftKeys=['shiftId','closingEventId'].filter(key=>params.has(key));
    if(shiftKeys.length){const key=shiftKeys[0];if(shiftKeys.length!==1||params.size!==3||!workspaceId(params.get(key)))throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await operations.shift(session,{...input,[key]:params.get(key)}));}
    const inventoryKeys=['afterMovement','afterConsumption','consumptionId','afterAdjustment','adjustmentId'].filter(key=>params.has(key));
    if(inventoryKeys.length){const key=inventoryKeys[0];if(params.has('operationId')||params.has('proposalId')||inventoryKeys.length!==1||!workspaceId(params.get(key)))throw new WorkspaceError('INVENTORY_QUERY_INVALID');return reply(await operations.inventoryHistory(session,{...input,[key]:params.get(key)}));}
    if(params.has('proposalId')){
      if(params.has('operationId')||!workspaceId(params.get('proposalId')))throw new WorkspaceError('FIELD_QUERY_INVALID');
      return reply(await operations.proposalEvidence(session,{...input,proposalId:params.get('proposalId')}));
    }
    return reply(params.has('operationId')?await operations.status(session,{...input,operationId:params.get('operationId')}):await operations.read(session,input));
  }catch(error){return failed(error);}};
  return {GET:handle,POST:handle};
}
export function createFieldMediaHandlers({verify,media}) {
  const handle=async request=>{try{
    const session=await identity(request,verify),params=new URL(request.url).searchParams;
    if(request.method==='POST'){
      if(params.size)throw new WorkspaceError('FIELD_QUERY_INVALID');
      return reply(request.headers.get('content-type')?.startsWith('multipart/form-data;')?await media.attach(session,await boundedFieldMultipart(request)):await media.process(session,await boundedBody(request)));
    }
    if(request.method!=='GET')return reply({code:'METHOD_NOT_ALLOWED'},405);
    const input=context(params,['operationId','evidenceId','consumptionId']);
    if(params.has('consumptionId')&&(params.has('operationId')||!workspaceId(params.get('consumptionId'))))throw new WorkspaceError('FIELD_QUERY_INVALID');
    if(params.has('operationId')){if(!operationId(params.get('operationId'))||params.has('evidenceId')&&!workspaceId(params.get('evidenceId')))throw new WorkspaceError('FIELD_QUERY_INVALID');return reply(await media.status(session,{...input,operationId:params.get('operationId'),...(params.has('evidenceId')?{evidenceId:params.get('evidenceId')}:{})}));}
    const file=await media.download(session,{...input,evidenceId:params.get('evidenceId'),...(params.has('consumptionId')?{consumptionId:params.get('consumptionId')}:{})});
    return new Response(file.bytes,{headers:{...fieldHeaders,'Content-Type':file.contentType,'Content-Length':String(file.bytes.length),'Content-Disposition':`attachment; filename="evidencia.${file.extension}"`,'Content-Security-Policy':"default-src 'none'; sandbox"}});
  }catch(error){return failed(error);}};
  return {GET:handle,POST:handle};
}
async function currentConfigurationQrToken(client,member,projectId,configuration,sectorId) {
  const unavailable=()=>{throw new WorkspaceError('FIELD_QR_RECEIPT_UNAVAILABLE',409);};
  const c=configuration;
  if(c?.version!==1||!workspaceId(c.configRevision)||!workspaceId(c.configuredBy)||
    typeof c.configuredAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(c.configuredAt)||
    !Number.isFinite(Date.parse(c.configuredAt))||new Date(c.configuredAt).toISOString()!==c.configuredAt||
    !Array.isArray(c.sectors)||!c.sectors.length||c.sectors.length>20||
    c.sectors.some(s=>!workspaceId(s?.id)||!/^[a-f0-9]{64}$/.test(s.qrHash||''))||
    new Set(c.sectors.map(s=>s.id)).size!==c.sectors.length)unavailable();
  // Configuration and its receipt were committed together. Match its exact
  // author/time in this authorized read-only project snapshot, rather than
  // scanning a recent-history window or falling back to an older token.
  const rows=(await client.query(`SELECT id,"organizationId","actorId",action,"entityType","entityId",metadata
    FROM public."AuditLog" WHERE "organizationId"=$1 AND "entityId"=$2 AND "actorId"=$3
      AND action='field.operation.recorded' AND "entityType"='Project'
      AND metadata->>'version'='1' AND metadata->>'projectId'=$2 AND metadata->>'command'='CONFIGURE_SITE'
      AND metadata->'outcome'->>'kind'='CONFIGURATION' AND metadata->'outcome'->>'recordedAt'=$4
    LIMIT 3`,[member.organizationId,projectId,c.configuredBy,c.configuredAt])).rows;
  // Two configurations can share the same millisecond. Hashes distinguish them;
  // a third row is a sentinel: uniqueness beyond this bound cannot be proven.
  if(!rows.length||rows.length>2)unavailable();
  const matches=[];
  for(const row of rows) {
    const m=row.metadata,tokens=m?.outcome?.qrTokens;
    if(!/^field_[a-f0-9]{64}$/.test(row.id||'')||row.organizationId!==member.organizationId||
      row.actorId!==c.configuredBy||row.action!=='field.operation.recorded'||row.entityType!=='Project'||row.entityId!==projectId||
      m?.version!==1||m.projectId!==projectId||m.command!=='CONFIGURE_SITE'||!/^[a-f0-9]{64}$/.test(m.requestDigest||'')||
      m.outcome?.kind!=='CONFIGURATION'||m.outcome.recordedAt!==c.configuredAt||
      !Array.isArray(tokens)||!tokens.length||tokens.length>20||
      tokens.some(t=>!t||Object.keys(t).sort().join('|')!=='sectorId|token'||!workspaceId(t.sectorId)||!/^[a-f0-9]{64}$/.test(t.token||''))||
      new Set(tokens.map(t=>t.sectorId)).size!==tokens.length)unavailable();
    if(tokens.length===c.sectors.length&&tokens.every(token=>{
      const sector=c.sectors.find(s=>s.id===token.sectorId);
      return sector&&digest([projectId,sector.id,c.configRevision,token.token])===sector.qrHash;
    }))matches.push(tokens);
  }
  if(matches.length!==1)unavailable();
  const token=matches[0].find(t=>t.sectorId===sectorId);
  if(!token)unavailable();
  return token.token;
}
const xmlEntities = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'};
const escapeXml = value => value.replace(/[&<>"']/g, char => xmlEntities[char]);
const graphemes = new Intl.Segmenter('es', {granularity: 'grapheme'});

function printableName(value, fallback) {
  if (typeof value !== 'string') return fallback;
  return value.normalize('NFC')
    .replace(/[^\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]|[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/gu, ' ').trim() || fallback;
}

function filenamePart(name, fallback) {
  return name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').slice(0, 36).replace(/^-+|-+$/g, '') || fallback;
}

// Keep every word on the sign, including unbroken identifiers. Allow two
// monospace cells for glyphs outside the Latin repertoire.
function labelLines(value, maxCells) {
  const lines = [];
  let line = '', cells = 0;
  for (const word of value.split(' ')) {
    const letters = Array.from(graphemes.segment(word), item => item.segment);
    const width = letter => letter.codePointAt(0) <= 0x024f ? 1 : 2;
    const wordCells = letters.reduce((sum, letter) => sum + width(letter), 0);
    if (line && cells + 1 + wordCells > maxCells) {
      lines.push(line);
      line = ''; cells = 0;
    }
    if (line) { line += ' '; cells++; }
    for (const letter of letters) {
      if (cells + width(letter) > maxCells) {
        lines.push(line);
        line = ''; cells = 0;
      }
      line += letter; cells += width(letter);
    }
  }
  if (line) lines.push(line);
  return lines;
}

function fieldQrSign(matrixSvg, {projectId, projectName, sectorId, sectorName, revision}) {
  const project = printableName(projectName, projectId);
  const sector = printableName(sectorName, sectorId);
  const reference = digest([projectId, sectorId, revision]).slice(0, 12);
  const filename = `qr-${filenamePart(project,'obra')}-${filenamePart(sector,'sector')}-${reference}.svg`;
  const sectorLines = labelLines(sector, 26), projectLines = labelLines(project, 32);
  const projectY = 96 + sectorLines.length * 32;
  const matrixY = projectY + 18 + projectLines.length * 25;
  const height = matrixY + 432;
  const names = (lines, y, size, step) => lines.map((line, index) =>
    `<text x="32" y="${y + index * step}" font-family="monospace" font-size="${size}" font-weight="bold">${escapeXml(line)}</text>`).join('\n');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="${height}" viewBox="0 0 480 ${height}" role="img" aria-labelledby="title">
<title id="title">QR de asistencia · ${escapeXml(sector)} · ${escapeXml(project)}</title>
<rect width="480" height="${height}" fill="white"/>
<g fill="#172b3a" font-family="sans-serif">
<text x="32" y="32" font-size="16" font-weight="bold">ObraSaaS · Asistencia</text>
<text x="32" y="69" font-size="16">Sector</text>
${names(sectorLines, 99, 25, 32)}
<text x="32" y="${projectY + 3}" font-size="16">Obra</text>
${names(projectLines, projectY + 30, 20, 25)}
<g transform="translate(60 ${matrixY})">${matrixSvg}</g>
<text x="240" y="${matrixY + 388}" text-anchor="middle" font-size="18">Escaneá con la cámara del celular para fichar.</text>
<text x="240" y="${matrixY + 413}" text-anchor="middle" font-size="14">Referencia · ${reference}</text>
</g></svg>`;
  return {svg, filename};
}

// El QR impreso abre ObraSaaS con la cámara del celular (sin elegir antes «Leer QR»).
// El contenido viaja en el fragmento (#q=…), que el navegador no envía al servidor ni
// a buscadores; ObraSaaS lo valida igual que el QR leído dentro de la app.
export function fieldQrLink(payload,origin='https://obrasaas.com'){
  const {projectId}=JSON.parse(payload);
  return `${origin}/cuenta?${new URLSearchParams({obra:projectId})}#q=${Buffer.from(payload,'utf8').toString('base64url')}`;
}

export function createFieldQrHandler({verify,workspace,toSvg}) {
  return async request=>{try{
    const session=await identity(request,verify),params=new URL(request.url).searchParams,input=context(params,['sectorId','token','expectedConfigRevision']);
    if(request.method!=='GET')return reply({code:'METHOD_NOT_ALLOWED'},405);
    if(!workspaceId(params.get('sectorId'))||(params.has('token')&&!/^[a-f0-9]{64}$/.test(params.get('token')||'')))throw new WorkspaceError('FIELD_QR_INVALID');
    if(params.has('token')?params.has('expectedConfigRevision'):!workspaceId(params.get('expectedConfigRevision')))throw new WorkspaceError('FIELD_QUERY_INVALID');
    const sign=await workspace.projectOperation(session,input,false,async(client,member,scope,project)=>{
      if(!canApproveProgress(member.role))throw new WorkspaceError('FIELD_PERMISSION_REQUIRED',403);
      const c=project.metadata?.fieldOperations;
      if(!params.has('token')&&params.get('expectedConfigRevision')!==c?.configRevision)throw new WorkspaceError('FIELD_REVISION_CHANGED',409);
      const sector=Array.isArray(c?.sectors)?c.sectors.find(s=>s.id===params.get('sectorId')):null;
      if(!sector)throw new WorkspaceError('FIELD_QR_INVALID',422);
      const selected=params.has('token')?params.get('token'):await currentConfigurationQrToken(client,member,input.projectId,c,sector.id);
      if(digest([input.projectId,sector.id,c.configRevision,selected])!==sector.qrHash)throw new WorkspaceError('FIELD_QR_INVALID',422);
      return {token:selected,projectId:input.projectId,projectName:project.name,sectorId:sector.id,sectorName:sector.name,revision:c.configRevision};
    });
    const payload=JSON.stringify({version:1,projectId:sign.projectId,sectorId:sign.sectorId,token:sign.token});
    const {svg,filename}=fieldQrSign(await toSvg(payload),sign);
    return new Response(svg,{headers:{...fieldHeaders,'Content-Type':'image/svg+xml','Content-Disposition':`attachment; filename="${filename}"`,'Content-Security-Policy':"default-src 'none'; sandbox"}});
  }catch(error){return failed(error);}};
}
