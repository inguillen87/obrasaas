import {AI_PROVIDERS,aiRoutes} from './ai-gateway.mjs';

// Panel de plataforma: consumo de IA de todas las empresas, por función y por
// proveedor. Sólo lo ven las cuentas listadas en OBRASAAS_PLATFORM_ADMIN_USER_IDS
// (identificadores de usuario separados por coma). Las empresas clientes nunca
// ven proveedores, modelos ni costos. No expone claves: sólo si están cargadas.
export const PLATFORM_USAGE_DAYS=30;
const USER=/^user_[A-Za-z0-9]{10,60}$/;
export function platformAdminIds(environment=process.env){return String(environment?.OBRASAAS_PLATFORM_ADMIN_USER_IDS||'').split(',').map(value=>value.trim()).filter(value=>USER.test(value));}
export function isPlatformAdmin(session,environment=process.env){return session?.authenticated===true&&typeof session.userId==='string'&&platformAdminIds(environment).includes(session.userId);}

export const PLATFORM_STAGE_LABELS=Object.freeze({PLAN_OPENAI_EXTRACTION:'Importación de cronogramas',IDENTITY_OPENAI_OCR:'Lectura de documento de identidad',FIELD_OPENAI_VISION:'Fotos de obra',FIELD_OPENAI_TRANSCRIPTION:'Audios de obra',FIELD_VIDEO_VISION:'Videos de obra (cuadros)',FIELD_VIDEO_TRANSCRIPTION:'Videos de obra (audio)',MATERIAL_STOCK_VISION:'Foto de stock',DELIVERY_NOTE_VISION:'Foto de remito'});
export function platformProviderOf(model){if(typeof model!=='string'||!model)return 'Sin medición';if(/^claude-/.test(model))return 'Anthropic (Claude)';if(/^(gpt-|whisper-|o\d)/.test(model))return 'OpenAI';if(/^deepseek/.test(model))return 'DeepSeek';if(/^qwen/i.test(model))return 'Alibaba Qwen';return 'Otro';}

// Tabla de precios opcional (USD por millón de tokens), por prefijo de modelo:
// AI_PRICES_USD_PER_MTOK={"gpt-4o":{"input":2.5,"output":10}}. Sin tabla no se estima costo.
export function platformPrices(environment=process.env){
 let parsed;try{parsed=JSON.parse(environment?.AI_PRICES_USD_PER_MTOK||'null');}catch{return [];}
 if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return [];
 return Object.entries(parsed).filter(([prefix,price])=>typeof prefix==='string'&&prefix.length>0&&prefix.length<=80&&price&&[price.input,price.output].every(value=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=100000)).map(([prefix,price])=>({prefix,input:price.input,output:price.output})).sort((a,b)=>b.prefix.length-a.prefix.length);
}
const priceOf=(prices,model)=>typeof model==='string'?prices.find(price=>model.startsWith(price.prefix))||null:null;
const count=value=>{const number=Number(value);return Number.isFinite(number)&&number>=0?number:0;};

export function summarizePlatformUsage(rows,prices=[]){
 const totals={calls:0,observed:0,pending:0,unmeasured:0,inputTokens:0,outputTokens:0,audioSeconds:0,costUsd:0,unpricedTokens:0};
 const groups={provider:new Map(),stage:new Map(),organization:new Map()},detail=[];
 const add=(map,key,label,row)=>{const item=map.get(key)||{key,label,calls:0,inputTokens:0,outputTokens:0,audioSeconds:0,costUsd:0,unpricedTokens:0,lastAt:null};item.calls+=row.calls;item.inputTokens+=row.inputTokens;item.outputTokens+=row.outputTokens;item.audioSeconds+=row.audioSeconds;item.costUsd+=row.costUsd;item.unpricedTokens+=row.unpricedTokens;if(row.lastAt&&(!item.lastAt||row.lastAt>item.lastAt))item.lastAt=row.lastAt;map.set(key,item);};
 for(const raw of Array.isArray(rows)?rows:[]){
  const model=typeof raw.model==='string'?raw.model:'',state=typeof raw.state==='string'?raw.state:'',price=priceOf(prices,model);
  const row={organizationId:String(raw.organizationId||''),organization:String(raw.organization||'Empresa sin nombre').slice(0,160),stage:String(raw.stage||''),model,state,calls:count(raw.calls),inputTokens:count(raw.inputTokens),outputTokens:count(raw.outputTokens),audioSeconds:count(raw.audioSeconds),lastAt:typeof raw.lastAt==='string'?raw.lastAt:null};
  row.provider=platformProviderOf(model);row.stageLabel=PLATFORM_STAGE_LABELS[row.stage]||'Otra función';
  row.costUsd=price?(row.inputTokens*price.input+row.outputTokens*price.output)/1e6:0;row.unpricedTokens=price?0:row.inputTokens+row.outputTokens;
  totals.calls+=row.calls;totals.inputTokens+=row.inputTokens;totals.outputTokens+=row.outputTokens;totals.audioSeconds+=row.audioSeconds;totals.costUsd+=row.costUsd;totals.unpricedTokens+=row.unpricedTokens;
  if(state==='OBSERVED')totals.observed+=row.calls;else if(state==='UNMEASURED')totals.unmeasured+=row.calls;else totals.pending+=row.calls;
  add(groups.provider,row.provider,row.provider,row);add(groups.stage,row.stage,row.stageLabel,row);add(groups.organization,row.organizationId,row.organization,row);detail.push(row);
 }
 const sorted=map=>[...map.values()].sort((a,b)=>(b.inputTokens+b.outputTokens)-(a.inputTokens+a.outputTokens)||b.calls-a.calls||a.label.localeCompare(b.label));
 return {totals,priced:prices.length>0,byProvider:sorted(groups.provider),byStage:sorted(groups.stage),byOrganization:sorted(groups.organization),detail:detail.sort((a,b)=>a.organization.localeCompare(b.organization)||a.stageLabel.localeCompare(b.stageLabel)||a.model.localeCompare(b.model)||a.state.localeCompare(b.state))};
}

// Qué proveedores tienen clave cargada y para qué función se usa cada uno, en orden de respaldo.
export function platformProviders(environment=process.env){
 const loaded=key=>{const value=environment?.[key];return typeof value==='string'&&value.trim().length>0&&value!=='[SENSITIVE]';};
 const tasks={'material-stock-photo':'Foto de stock','delivery-note-photo':'Foto de remito','document-ocr':'Lectura de documentos','text-structuring':'Ordenar texto','low-cost-text':'Texto de bajo costo'};
 return {providers:Object.entries(AI_PROVIDERS).map(([id,provider])=>({id,label:provider.label,configured:loaded(provider.key)})),
  routes:Object.entries(tasks).map(([task,label])=>({task,label,chain:aiRoutes(task,()=>environment).map(route=>({provider:AI_PROVIDERS[route.provider].label,model:route.model,configured:loaded(AI_PROVIDERS[route.provider].key)}))}))};
}

const REPORT_SQL=`SELECT a."organizationId" AS "organizationId",o.name AS organization,
 CASE WHEN a.action='organization.usage.plan-import' THEN 'PLAN_OPENAI_EXTRACTION' ELSE COALESCE(a.metadata->'binding'->>'stage','') END AS stage,
 COALESCE(a.metadata->'observation'->>'model','') AS model,COALESCE(a.metadata->>'state','') AS state,count(*)::text AS calls,
 COALESCE(sum(CASE WHEN a.metadata->>'state'='OBSERVED' AND a.metadata->'observation'->'usage'->>'inputTokens' ~ '^[0-9]{1,15}$' THEN (a.metadata->'observation'->'usage'->>'inputTokens')::numeric END),0)::text AS "inputTokens",
 COALESCE(sum(CASE WHEN a.metadata->>'state'='OBSERVED' AND a.metadata->'observation'->'usage'->>'outputTokens' ~ '^[0-9]{1,15}$' THEN (a.metadata->'observation'->'usage'->>'outputTokens')::numeric END),0)::text AS "outputTokens",
 COALESCE(sum(CASE WHEN a.metadata->>'state'='OBSERVED' AND a.metadata->'observation'->'measurement'->>'audioSeconds' ~ '^[0-9]{1,9}(\\.[0-9]{1,6})?$' THEN (a.metadata->'observation'->'measurement'->>'audioSeconds')::numeric END),0)::text AS "audioSeconds",
 max(a.metadata->>'updatedAt') AS "lastAt"
FROM public."AuditLog" a JOIN public."Organization" o ON o.id=a."organizationId"
WHERE a.action IN ('organization.usage.plan-import','organization.usage.resource') AND a.metadata->>'updatedAt'>=$1
GROUP BY 1,2,3,4,5 ORDER BY 2,3,4,5 LIMIT 2000`;

// Lectura de sólo lectura entre empresas: únicamente la invoca la página de plataforma después de comprobar la cuenta.
export async function readPlatformUsage({connect,now=()=>new Date(),days=PLATFORM_USAGE_DAYS,environment=process.env}){
 if(typeof connect!=='function')throw new TypeError('Explicit connector required');
 const since=new Date(now().getTime()-days*86400000).toISOString();let client,broken=false;
 try{client=await connect();await client.query('BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY');await client.query("SET LOCAL statement_timeout='6000ms'");const rows=(await client.query(REPORT_SQL,[since])).rows;await client.query('COMMIT');return {available:true,days,since,...summarizePlatformUsage(rows,platformPrices(environment))};}
 catch{if(client)try{await client.query('ROLLBACK');}catch{broken=true;}return {available:false,days,since,...summarizePlatformUsage([],[])};}
 finally{client?.release(broken);}
}
