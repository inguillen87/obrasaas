import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { WorkspaceError, digest } from './workspace-policy.mjs';
import { decryptCustomerSecret } from './meta-customer-credentials.mjs';

export const IDENTITY_GUIDE = Object.freeze({
  id: '1196030980042170',
  waba: '2431365500935464',
  name: 'ObraSaaS · Mi identidad',
  screen: 'MI_IDENTIDAD',
  definition: '6faea98eea94fc3696cc85c6c408bfdcaf01436740f28fea053f2118c617aeed',
  url: 'https://obrasaas.com/cuenta?seccion=identidad#participant-title'
});
const tokenPattern = /^osid1\.([a-f0-9]{64})\.([A-Za-z0-9_-]{43})$/;
const maxBytes = 32 * 1024;
const invalid = () => { throw new WorkspaceError('META_CUSTOMER_REPLY_INVALID', 409); };

export function pilotGuideEnabled(scope, environment) {
  return environment.OBRASAAS_META_IDENTITY_GUIDE_RELEASE === 'mi-identidad-v1' &&
    !!scope?.organizationId && scope.organizationId === environment.OBRASAAS_META_IDENTITY_GUIDE_ORGANIZATION_ID &&
    scope.wabaId === IDENTITY_GUIDE.waba;
}
function tokenFor(scope, to, suffix, environment) {
  if (scope?.wabaId !== IDENTITY_GUIDE.waba || !scope.organizationId || !scope.connectionId ||
      !scope.phoneNumberId || !/^[1-9]\d{7,14}$/.test(to) || !/^[a-f0-9]{64}$/.test(suffix) ||
      typeof environment.META_APP_SECRET !== 'string' || environment.META_APP_SECRET.length < 16) return null;
  const binding = ['obrasaas-mi-identidad-v1', IDENTITY_GUIDE.id, scope.wabaId, scope.organizationId,
    scope.connectionId, scope.phoneNumberId, to, suffix];
  return 'osid1.' + suffix + '.' + createHmac('sha256', environment.META_APP_SECRET)
    .update(JSON.stringify(binding)).digest('base64url');
}
function verifiedToken(scope, to, value, environment) {
  if (typeof value !== 'string') return false;
  const match = tokenPattern.exec(value);
  if (!match || value.length !== 114) return false;
  const expected = tokenFor(scope, to, match[1], environment);
  return expected !== null && timingSafeEqual(Buffer.from(value), Buffer.from(expected));
}
export function makeGuideMessage(scope, to, eventId, environment) {
  const suffix = /^customer_webhook_([a-f0-9]{64})$/.exec(eventId)?.[1];
  const flowToken = tokenFor(scope, to, suffix, environment);
  if (!flowToken || !pilotGuideEnabled(scope, environment)) invalid();
  return {type:'pilot_identity_guide', version:1, flowId:IDENTITY_GUIDE.id, definition:IDENTITY_GUIDE.definition,
    flowToken, wireDigest:digest(wireV1(flowToken))};
}
export function guideWireMessage(message) {
  if (Object.keys(message || {}).sort().join('|') !== 'definition|flowId|flowToken|type|version|wireDigest' ||
      message.type !== 'pilot_identity_guide' || message.version !== 1 || message.flowId !== IDENTITY_GUIDE.id ||
      message.definition !== IDENTITY_GUIDE.definition || !tokenPattern.test(message.flowToken)) invalid();
  const wire = wireV1(message.flowToken);
  if (digest(wire) !== message.wireDigest) invalid();
  return wire;
}
function wireV1(flowToken) {
  return {type:'interactive', interactive:{type:'flow',
    body:{text:'Consultá cómo presentar o revisar tu identidad. También podés abrir tu cuenta: ' + IDENTITY_GUIDE.url},
    action:{name:'flow', parameters:{mode:'published', flow_message_version:'3', flow_id:IDENTITY_GUIDE.id,
      flow_token:flowToken, flow_cta:'Mi identidad', flow_action:'navigate',
      flow_action_payload:{screen:IDENTITY_GUIDE.screen}}}}};
}
export function assertGuideDestination(scope, to, message, correlationId, environment) {
  guideWireMessage(message);
  if (!pilotGuideEnabled(scope, environment) || !verifiedToken(scope, to, message.flowToken, environment)) invalid();
  const eventId = 'customer_webhook_' + tokenPattern.exec(message.flowToken)[1];
  if ('customer_outbound_' + digest(['meta-customer-reply-v1', eventId]) !== correlationId) invalid();
}
export async function isGuideCompletion(client, channel, payload, environment) {
  const value = payload?.value, reply = value?.interactive?.nfm_reply;
  if (payload?.type !== 'message' || value?.type !== 'interactive' || value.interactive?.type !== 'nfm_reply' ||
      channel?.whatsappBusinessId !== payload.wabaId || channel?.phoneNumberId !== payload.phoneNumberId ||
      typeof reply?.response_json !== 'string' || reply.response_json.length > 4096) return false;
  let result;
  try { result = JSON.parse(reply.response_json); } catch { return false; }
  if (channel.whatsappBusinessId !== IDENTITY_GUIDE.waba || typeof result?.flow_token !== 'string') return false;
  const match = tokenPattern.exec(result.flow_token);
  if (!match) return false;
  const source = 'customer_webhook_' + match[1], id = 'customer_outbound_' + digest(['meta-customer-reply-v1', source]);
  const row = (await client.query(`SELECT id,payload,outcome FROM public."WebhookEvent" WHERE id=$1 AND "projectId"=$2 AND provider='meta-customer-outbound-v1'`, [id, channel.projectId])).rows[0];
  if (row?.payload?.employeeIntake !== true || row.payload.channelId !== channel.id || row.payload.organizationId !== channel.organizationId ||
      row.payload.eventId !== source || !['SEND_STARTED','SEND_UNKNOWN','SENT','STATUS_OBSERVED'].includes(row.outcome?.state) ||
      (row.outcome.messageId && value.context?.id && row.outcome.messageId !== value.context.id)) return false;
  // Compare with the tenant-sealed original, also after a Meta app secret rotation.
  // A signed callback can document a close even when the first POST's acknowledgement was lost.
  const request = JSON.parse(decryptCustomerSecret(row.payload.encryptedPayload, {
    organizationId:channel.organizationId, projectId:channel.projectId, purpose:'outbound', resourceId:id
  }, environment));
  return request.version === 1 && request.eventId === source && request.channelId === channel.id &&
    request.organizationId === channel.organizationId && request.to === value.from && request.channelPurpose === 'EMPLOYEE_INTAKE' &&
    digest(request) === row.payload.requestDigest && request.message?.type === 'pilot_identity_guide' &&
    request.message.flowId === IDENTITY_GUIDE.id && request.message.flowToken === result.flow_token;
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
export function matchesGuideDefinition(json) {
  return createHash('sha256').update(JSON.stringify(canonical(json))).digest('hex') === IDENTITY_GUIDE.definition;
}
function assetUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  const url = new URL(raw);
  return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
    (url.hostname.endsWith('.fbcdn.net') || url.hostname === 'lookaside.fbsbx.com') ? url : null;
}
export async function verifyPublishedGuide({getGraph, fetchImpl, checkBoundary, appId}) {
  // Graph controls the signed asset URL. Never forward its bearer or app proof to the CDN.
  const fields = 'id,name,status,validation_errors,whatsapp_business_account,application,json_version,endpoint_uri';
  const flow = await getGraph(IDENTITY_GUIDE.id + '?fields=' + fields);
  if (flow?.id !== IDENTITY_GUIDE.id || flow.name !== IDENTITY_GUIDE.name || flow.status !== 'PUBLISHED' ||
      !Array.isArray(flow.validation_errors) || flow.validation_errors.length || flow.endpoint_uri ||
      flow.json_version !== '7.3' || flow.whatsapp_business_account?.id !== IDENTITY_GUIDE.waba ||
      !appId || flow.application?.id !== appId) return false;
  const assets = await getGraph(IDENTITY_GUIDE.id + '/assets');
  if (assets?.data?.length !== 1 || assets.paging?.next) return false;
  const asset = assets.data[0];
  if (asset?.asset_type !== 'FLOW_JSON' || asset.name !== 'flow.json') return false;
  const url = assetUrl(asset.download_url);
  if (!url) return false;
  await checkBoundary();
  const response = await fetchImpl(url, {method:'GET', credentials:'omit', redirect:'error', cache:'no-store',
    signal:AbortSignal.timeout(4000)});
  if (!response.ok || !response.body) return false;
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); return false; }
      chunks.push(Buffer.from(value));
    }
    await checkBoundary();
    return matchesGuideDefinition(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks))));
  } finally { reader.releaseLock(); }
}
