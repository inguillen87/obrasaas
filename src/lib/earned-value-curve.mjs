// Valor de obra aprobada contra inversión prevista.
//
// Cálculo puro y exacto (BigInt, sin flotantes ni redondeos intermedios):
//   valor aprobado al cierre de un mes = Σ importe de la partida × avance aprobado vigente / 100
// No registra pagos, gastos ni certificados: mide obra aprobada valorizada al
// presupuesto. Los importes llegan en unidades mínimas (centavos) como texto.
// No lee la base ni infiere fechas: quien llama aporta el mes de inicio
// confirmado por una persona y la historia de avance ya validada.

export const EARNED_VALUE_CURVE_VERSION=1;
export const EARNED_VALUE_LIMITS=Object.freeze({periods:120,lines:2000,pointsPerLine:10000});

class EarnedValueError extends Error{constructor(code){super(code);this.name='EarnedValueError';this.code=code;}}
const fail=code=>{throw new EarnedValueError(code);};
const plain=value=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
const minor=value=>{if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,17})$/.test(value))fail('EARNED_VALUE_AMOUNT_INVALID');return BigInt(value);};
const utc=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const month=value=>typeof value==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value);

// Fin exclusivo del mes local, expresado en milisegundos UTC.
function monthEnd(anchor,ordinal,offsetMinutes){
 const year=Number(anchor.slice(0,4)),index=Number(anchor.slice(5,7))-1+ordinal;
 return Date.UTC(year,index,1)-offsetMinutes*60000;
}
function monthLabel(anchor,ordinal){
 const date=new Date(Date.UTC(Number(anchor.slice(0,4)),Number(anchor.slice(5,7))-1+ordinal-1,1));
 return date.getUTCFullYear()+'-'+String(date.getUTCMonth()+1).padStart(2,'0');
}
// Avance vigente a un instante: el último punto aprobado en o antes de ese instante.
function progressAt(points,limit){
 let low=0,high=points.length;
 while(low<high){const middle=(low+high)>>1;if(points[middle].time<limit)low=middle+1;else high=middle;}
 return low===0?0:points[low-1].progress;
}
const basisPoints=(part,whole)=>whole===0n?null:Number(part*10000n/whole);

export function earnedValueCurve(input){
 if(!plain(input))fail('EARNED_VALUE_INPUT_INVALID');
 const {anchorMonth,utcOffsetMinutes=-180,asOf,periods,lines}=input;
 if(!month(anchorMonth)||!Number.isInteger(utcOffsetMinutes)||Math.abs(utcOffsetMinutes)>840||!utc(asOf))fail('EARNED_VALUE_INPUT_INVALID');
 if(!Array.isArray(periods)||periods.length<1||periods.length>EARNED_VALUE_LIMITS.periods)fail('EARNED_VALUE_PERIODS_INVALID');
 if(!Array.isArray(lines)||lines.length>EARNED_VALUE_LIMITS.lines)fail('EARNED_VALUE_LINES_INVALID');

 let previous=-1n;
 const planned=periods.map((period,index)=>{
  if(!plain(period)||period.ordinal!==index+1)fail('EARNED_VALUE_PERIODS_INVALID');
  const amount=minor(period.plannedCumulativeMinor);
  if(amount<previous)fail('EARNED_VALUE_PERIODS_INVALID');
  previous=amount;return amount;
 });
 const plannedTotal=planned[planned.length-1];

 const seen=new Set();let budgetTotal=0n,budgetLinked=0n,linked=0;
 const tasks=lines.map(line=>{
  if(!plain(line)||typeof line.sourceRowId!=='string'||!line.sourceRowId.length||seen.has(line.sourceRowId))fail('EARNED_VALUE_LINES_INVALID');
  seen.add(line.sourceRowId);
  const amount=minor(line.lineAmountMinor);budgetTotal+=amount;
  if(line.taskId===null){if(line.points!==undefined&&(!Array.isArray(line.points)||line.points.length))fail('EARNED_VALUE_LINES_INVALID');return null;}
  if(typeof line.taskId!=='string'||!line.taskId.length||!Array.isArray(line.points)||line.points.length>EARNED_VALUE_LIMITS.pointsPerLine)fail('EARNED_VALUE_LINES_INVALID');
  let last=-Infinity;
  const points=line.points.map(point=>{
   if(!plain(point)||!utc(point.at)||!Number.isInteger(point.progress)||point.progress<0||point.progress>100)fail('EARNED_VALUE_POINTS_INVALID');
   const time=Date.parse(point.at);if(time<last)fail('EARNED_VALUE_POINTS_INVALID');
   last=time;return {time,progress:point.progress};
  });
  linked+=1;budgetLinked+=amount;return {amount,points};
 }).filter(Boolean);

 const now=Date.parse(asOf);let lastClosed=null;
 const rows=planned.map((plannedCumulative,index)=>{
  const ordinal=index+1,end=monthEnd(anchorMonth,ordinal,utcOffsetMinutes),start=monthEnd(anchorMonth,ordinal-1,utcOffsetMinutes);
  const state=now>=end?'CLOSED':now>=start?'IN_PROGRESS':'FUTURE';
  let earned=null;
  if(state!=='FUTURE'){
   const limit=state==='CLOSED'?end:now+1;
   earned=tasks.reduce((sum,task)=>sum+task.amount*BigInt(progressAt(task.points,limit)),0n)/100n;
  }
  const row={ordinal,month:monthLabel(anchorMonth,ordinal),state,plannedCumulativeMinor:plannedCumulative.toString(),plannedBasisPoints:basisPoints(plannedCumulative,plannedTotal),earnedCumulativeMinor:earned===null?null:earned.toString(),earnedBasisPoints:earned===null?null:basisPoints(earned,plannedTotal),varianceMinor:earned===null?null:(earned-plannedCumulative).toString()};
  // El mes en curso no se compara: su previsto es el del cierre del mes.
  if(state==='CLOSED')lastClosed=row;
  return row;
 });

 return {
  version:EARNED_VALUE_CURVE_VERSION,kind:'EARNED_VALUE_CURVE',meaning:'APPROVED_PROGRESS_VALUED_AT_BUDGET',
  anchorMonth,utcOffsetMinutes,asOf,
  plannedTotalMinor:plannedTotal.toString(),
  coverage:{lines:lines.length,linkedLines:linked,budgetTotalMinor:budgetTotal.toString(),budgetLinkedMinor:budgetLinked.toString(),linkedBasisPoints:basisPoints(budgetLinked,budgetTotal),budgetMatchesBaseline:budgetTotal===plannedTotal},
  current:lastClosed&&{ordinal:lastClosed.ordinal,month:lastClosed.month,state:lastClosed.state,plannedCumulativeMinor:lastClosed.plannedCumulativeMinor,earnedCumulativeMinor:lastClosed.earnedCumulativeMinor,varianceMinor:lastClosed.varianceMinor,performanceBasisPoints:basisPoints(BigInt(lastClosed.earnedCumulativeMinor),BigInt(lastClosed.plannedCumulativeMinor))},
  rows,
 };
}
export {EarnedValueError};
