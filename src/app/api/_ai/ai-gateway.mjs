import {createHash} from 'node:crypto';

// Pasarela de IA multi-proveedor. Cada tarea tiene una cadena de rutas
// (proveedor + modelo); si una falla por disponibilidad, se prueba la siguiente.
// Todos los proveedores reciben el mismo pedido: instrucciones, contenido (texto
// e imágenes) y un JSON Schema estricto. La respuesta es un dato no confiable que
// cada módulo vuelve a validar. Las claves salen sólo del entorno del servidor.
export const AI_PROVIDERS=Object.freeze({
 openai:{label:'OpenAI',kind:'openai',url:'https://api.openai.com/v1/chat/completions',key:'OPENAI_API_KEY'},
 anthropic:{label:'Anthropic (Claude)',kind:'anthropic',url:'https://api.anthropic.com/v1/messages',key:'ANTHROPIC_API_KEY'},
 huggingface:{label:'Hugging Face',kind:'openai',url:'https://router.huggingface.co/v1/chat/completions',key:'HF_TOKEN'},
 deepseek:{label:'DeepSeek',kind:'openai',url:'https://api.deepseek.com/v1/chat/completions',key:'DEEPSEEK_API_KEY'},
 qwen:{label:'Alibaba Qwen',kind:'openai',url:'https://dashscope-us.aliyuncs.com/compatible-mode/v1/chat/completions',key:'DASHSCOPE_API_KEY'},
 together:{label:'Together AI',kind:'openai',url:'https://api.together.xyz/v1/chat/completions',key:'TOGETHER_API_KEY'},
});
// Rutas por defecto: lo mejor primero y un respaldo de otra empresa. Se pueden
// reemplazar con AI_ROUTES (JSON {tarea:[{provider,model}]}) sin tocar código.
export const AI_DEFAULT_ROUTES=Object.freeze({
 'material-stock-photo':[{provider:'openai',model:'gpt-4o'},{provider:'anthropic',model:'claude-sonnet-5-5'}],
 'delivery-note-photo':[{provider:'anthropic',model:'claude-sonnet-5-5'},{provider:'openai',model:'gpt-4o'}],
 'document-ocr':[{provider:'anthropic',model:'claude-sonnet-5-5'},{provider:'openai',model:'gpt-4o'},{provider:'huggingface',model:'Qwen/Qwen2.5-VL-72B-Instruct'}],
 'text-structuring':[{provider:'openai',model:'gpt-4o'},{provider:'anthropic',model:'claude-sonnet-5-5'},{provider:'deepseek',model:'deepseek-chat'},{provider:'qwen',model:'qwen-plus'}],
 'low-cost-text':[{provider:'deepseek',model:'deepseek-chat'},{provider:'huggingface',model:'openai/gpt-oss-120b:cheapest'},{provider:'openai',model:'gpt-4o-mini'}],
});
const MODEL=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const RETRYABLE=new Set(['AI_PROVIDER_NOT_CONFIGURED','AI_PROVIDER_REQUEST_REJECTED','AI_REQUEST_UNCONFIRMED','AI_RESPONSE_UNCONFIRMED','AI_RESPONSE_INVALID']);
const failure=(code,extra={})=>({success:false,code,...extra});
const keyOf=(environment,provider)=>{const value=environment()[AI_PROVIDERS[provider].key];return typeof value==='string'&&value.trim()&&value!=='[SENSITIVE]'?value.trim():null;};

export function aiRoutes(task,environment=()=>process.env){
 let custom=null;try{const raw=environment().AI_ROUTES;custom=raw?JSON.parse(raw):null;}catch{custom=null;}
 const chain=Array.isArray(custom?.[task])?custom[task]:AI_DEFAULT_ROUTES[task];
 if(!Array.isArray(chain))return [];
 return chain.filter(route=>route&&Object.hasOwn(AI_PROVIDERS,route.provider)&&MODEL.test(route.model||'')).slice(0,5).map(route=>({provider:route.provider,model:route.model}));
}
export const aiProviderLabels=routes=>[...new Set(routes.map(route=>AI_PROVIDERS[route.provider].label))];

function openAiBody({model,system,content,schema,name,maxTokens}){
 return {model,messages:[{role:'system',content:system},{role:'user',content:content.map(part=>part.type==='image'?{type:'image_url',image_url:{url:`data:${part.mimeType};base64,${part.base64}`}}:{type:'text',text:part.text})}],response_format:{type:'json_schema',json_schema:{name,strict:true,schema}},temperature:0.1,max_tokens:maxTokens};
}
function anthropicBody({model,system,content,schema,maxTokens}){
 return {model,system,max_tokens:Math.max(maxTokens,2048),messages:[{role:'user',content:content.map(part=>part.type==='image'?{type:'image',source:{type:'base64',media_type:part.mimeType,data:part.base64}}:{type:'text',text:part.text})}],output_config:{format:{type:'json_schema',schema}}};
}
async function boundedJson(response,limit=262144){
 const text=await response.text();if(text.length>limit)throw new Error('AI_RESPONSE_TOO_LARGE');return JSON.parse(text);
}
// Hechos de uso neutrales: tokens de entrada/salida y un hash de la respuesta.
export function aiUsageFact(provider,data){
 const u=data?.usage,int=value=>Number.isSafeInteger(value)&&value>=0?value:null;
 const input=provider==='anthropic'?int(u?.input_tokens):int(u?.prompt_tokens),output=provider==='anthropic'?int(u?.output_tokens):int(u?.completion_tokens);
 const id=typeof data?.id==='string'&&data.id.length<=200?data.id:null;
 return {provider,model:typeof data?.model==='string'&&MODEL.test(data.model)?data.model:null,inputTokens:input,outputTokens:output,responseHash:id?createHash('sha256').update(provider+':'+id).digest('hex'):null};
}

export function createAiGateway({environment=()=>process.env,fetchImpl=fetch,timeoutMs=25000}={}){
 if(typeof fetchImpl!=='function'||typeof environment!=='function'||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw new TypeError('Invalid AI gateway');
 async function once(route,request,signal){
  const provider=AI_PROVIDERS[route.provider],key=keyOf(environment,route.provider);
  if(!key)return failure('AI_PROVIDER_NOT_CONFIGURED');
  const anthropic=provider.kind==='anthropic';
  const headers=anthropic?{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'}:{Authorization:'Bearer '+key,'Content-Type':'application/json'};
  const body=anthropic?anthropicBody({...request,model:route.model}):openAiBody({...request,model:route.model});
  let response,data;
  try{response=await fetchImpl(provider.url,{method:'POST',redirect:'error',signal,headers,body:JSON.stringify(body)});}catch{return failure('AI_REQUEST_UNCONFIRMED',{dispatched:true});}
  try{data=await boundedJson(response);}catch{return failure('AI_RESPONSE_INVALID',{dispatched:true,providerStatus:response.status});}
  const usage=aiUsageFact(route.provider,data);
  if(!response.ok)return failure('AI_PROVIDER_REQUEST_REJECTED',{dispatched:true,providerStatus:response.status,usage});
  let text;
  if(anthropic){if(data?.stop_reason!=='end_turn'&&data?.stop_reason!=='stop_sequence')return failure('AI_RESPONSE_UNCONFIRMED',{dispatched:true,usage});const blocks=Array.isArray(data?.content)?data.content.filter(c=>c?.type==='text'):[];if(blocks.length!==1)return failure('AI_RESPONSE_INVALID',{dispatched:true,usage});text=blocks[0].text;}
  else{const choice=data?.choices?.[0];if(choice?.finish_reason!=='stop'||choice?.message?.refusal)return failure('AI_RESPONSE_UNCONFIRMED',{dispatched:true,usage});text=choice?.message?.content;}
  let value;try{value=JSON.parse(text);}catch{return failure('AI_RESPONSE_INVALID',{dispatched:true,usage});}
  return {success:true,provider:route.provider,providerLabel:provider.label,model:route.model,observedModel:usage.model,value,usage};
 }
 return {
  routes:task=>aiRoutes(task,environment),
  // request: {task,system,content:[{type:'text',text}|{type:'image',mimeType,base64}],schema,name,maxTokens,signal,onAttempt}
  async json(request){
   const routes=aiRoutes(request?.task,environment);
   if(!routes.length)return failure('AI_ROUTE_UNAVAILABLE');
   if(typeof request.system!=='string'||!Array.isArray(request.content)||!request.content.length||!request.schema||typeof request.schema!=='object')throw new TypeError('Invalid AI request');
   const attempts=[];
   for(const route of routes){
    const signal=request.signal?AbortSignal.any([request.signal,AbortSignal.timeout(timeoutMs)]):AbortSignal.timeout(timeoutMs);
    if(signal.aborted)break;
    const result=await once(route,{system:request.system,content:request.content,schema:request.schema,name:request.name||'result',maxTokens:request.maxTokens||800},signal);
    attempts.push({provider:route.provider,model:route.model,code:result.success?null:result.code,usage:result.usage||null});
    if(typeof request.onAttempt==='function')await request.onAttempt(attempts.at(-1));
    if(result.success)return {...result,attempts};
    if(!RETRYABLE.has(result.code))return {...result,attempts};
   }
   return failure(attempts.every(a=>a.code==='AI_PROVIDER_NOT_CONFIGURED')?'AI_PROVIDER_NOT_CONFIGURED':'AI_REQUEST_UNCONFIRMED',{attempts});
  },
 };
}
