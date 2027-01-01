// Lógica pura del centro de control: clasificar empresas, filtrar y repartir el consumo.
const DAY_MS=86400000;
export const TRIAL_SOON_DAYS=14;
export function platformCompanyRows(companies,now){
 return companies.map(company=>{
  const ends=company.trialEndsAt?new Date(company.trialEndsAt).getTime():NaN,daysLeft=company.plan==='TRIAL'&&Number.isFinite(ends)?Math.max(0,Math.ceil((ends-now)/DAY_MS)):null;
  const tone=company.plan==='TRIAL'&&company.expired?'expired':company.trial?daysLeft!==null&&daysLeft<=TRIAL_SOON_DAYS?'soon':'trial':company.status==='ACTIVE'?'active':'other';
  return {...company,daysLeft,tone};
 });
}
export function platformCompanyCounts(rows){
 const counts={all:rows.length,trial:0,soon:0,expired:0,active:0};
 for(const row of rows){if(row.tone==='soon'){counts.soon++;counts.trial++;}else if(row.tone in counts)counts[row.tone]++;}
 return counts;
}
const plain=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const RANK={soon:0,trial:1,active:2,other:3,expired:4};
// Primero lo que vence antes; las pruebas ya vencidas, al final y por la más reciente.
export function selectPlatformCompanies(rows,{query='',filter='all'}={}){
 const wanted=plain(query);
 return rows.filter(row=>(filter==='all'||row.tone===filter||filter==='trial'&&row.tone==='soon')&&(!wanted||plain(row.name).includes(wanted)))
  .sort((a,b)=>RANK[a.tone]-RANK[b.tone]||(a.tone==='expired'?String(b.trialEndsAt).localeCompare(String(a.trialEndsAt)):(a.daysLeft??0)-(b.daysLeft??0))||a.name.localeCompare(b.name,'es'));
}
// Porciones del gráfico: fracción de tokens y dónde empieza cada una, de 0 a 1.
export function usageShares(rows){
 const total=rows.reduce((sum,row)=>sum+row.inputTokens+row.outputTokens,0);let start=0;
 return rows.map(row=>{const tokens=row.inputTokens+row.outputTokens,size=total>0?tokens/total:0,slice={key:row.key,label:row.label,tokens,start,size,percent:Math.round(size*100)};start+=size;return slice;});
}
