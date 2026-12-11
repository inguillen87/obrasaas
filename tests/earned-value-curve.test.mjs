import test from 'node:test';
import assert from 'node:assert/strict';
import {earnedValueCurve,EarnedValueError,EARNED_VALUE_LIMITS} from '../src/lib/earned-value-curve.mjs';

// Presupuesto de ejemplo: 1.000.000,00 en tres partidas; línea base de tres meses.
const base=()=>({
 anchorMonth:'2026-10',asOf:'2026-12-10T15:00:00.000Z',
 periods:[{ordinal:1,plannedCumulativeMinor:'30000000'},{ordinal:2,plannedCumulativeMinor:'75000000'},{ordinal:3,plannedCumulativeMinor:'100000000'}],
 lines:[
  {sourceRowId:'Presupuesto!B10:K10',lineAmountMinor:'40000000',taskId:'task_estructura',points:[{at:'2026-10-20T14:00:00.000Z',progress:50},{at:'2026-11-18T14:00:00.000Z',progress:100}]},
  {sourceRowId:'Presupuesto!B11:K11',lineAmountMinor:'35000000',taskId:'task_mamposteria',points:[{at:'2026-11-25T14:00:00.000Z',progress:40},{at:'2026-12-05T14:00:00.000Z',progress:60}]},
  {sourceRowId:'Presupuesto!B12:K12',lineAmountMinor:'25000000',taskId:null},
 ],
});
const code=(fn,expected)=>assert.throws(fn,error=>error instanceof EarnedValueError&&error.code===expected);

test('values approved progress at budget for each closed month and leaves the future empty',()=>{
 const curve=earnedValueCurve(base());
 assert.equal(curve.kind,'EARNED_VALUE_CURVE');assert.equal(curve.meaning,'APPROVED_PROGRESS_VALUED_AT_BUDGET');
 assert.deepEqual(curve.rows.map(row=>[row.month,row.state,row.earnedCumulativeMinor,row.varianceMinor]),[
  ['2026-10','CLOSED','20000000','-10000000'],   // 40.000.000 × 50 %
  ['2026-11','CLOSED','54000000','-21000000'],   // 40.000.000 × 100 % + 35.000.000 × 40 %
  ['2026-12','IN_PROGRESS','61000000','-39000000'], // + 35.000.000 × 60 % al momento de la consulta
 ]);
 assert.deepEqual(curve.rows.map(row=>row.plannedBasisPoints),[3000,7500,10000]);
 assert.equal(curve.rows[1].earnedBasisPoints,5400);
});

test('compares only the last closed month, never the month in progress',()=>{
 const curve=earnedValueCurve(base());
 assert.deepEqual(curve.current,{ordinal:2,month:'2026-11',state:'CLOSED',plannedCumulativeMinor:'75000000',earnedCumulativeMinor:'54000000',varianceMinor:'-21000000',performanceBasisPoints:7200});
 assert.equal(earnedValueCurve({...base(),asOf:'2026-10-15T12:00:00.000Z'}).current,null);
});

test('discloses how much of the budget is linked to tasks',()=>{
 const {coverage}=earnedValueCurve(base());
 assert.deepEqual(coverage,{lines:3,linkedLines:2,budgetTotalMinor:'100000000',budgetLinkedMinor:'75000000',linkedBasisPoints:7500,budgetMatchesBaseline:true});
 const mismatch=base();mismatch.lines[2].lineAmountMinor='26000000';
 assert.equal(earnedValueCurve(mismatch).coverage.budgetMatchesBaseline,false);
});

test('month boundaries follow the local offset, not UTC',()=>{
 const input=base();
 // 31 de octubre 23:30 en Argentina es 1 de noviembre 02:30 UTC: cuenta para octubre.
 input.lines[0].points=[{at:'2026-11-01T02:30:00.000Z',progress:50}];
 assert.equal(earnedValueCurve(input).rows[0].earnedCumulativeMinor,'20000000');
 // 1 de noviembre 00:00 en Argentina ya es noviembre.
 input.lines[0].points=[{at:'2026-11-01T03:00:00.000Z',progress:50}];
 assert.equal(earnedValueCurve(input).rows[0].earnedCumulativeMinor,'0');
 assert.equal(earnedValueCurve({...input,utcOffsetMinutes:0}).rows[0].earnedCumulativeMinor,'0');
});

test('uses the progress in force, including approved corrections downward',()=>{
 const input=base();
 input.lines[0].points=[{at:'2026-10-10T14:00:00.000Z',progress:80},{at:'2026-10-28T14:00:00.000Z',progress:60}];
 assert.equal(earnedValueCurve(input).rows[0].earnedCumulativeMinor,'24000000');
});

test('keeps exact integer arithmetic on large amounts and odd percentages',()=>{
 const input=base();
 input.periods=[{ordinal:1,plannedCumulativeMinor:'999999999999999999'}];
 input.lines=[{sourceRowId:'r1',lineAmountMinor:'999999999999999999',taskId:'t1',points:[{at:'2026-10-05T12:00:00.000Z',progress:33}]}];
 assert.equal(earnedValueCurve(input).rows[0].earnedCumulativeMinor,'329999999999999999');
});

test('years roll over from the anchor month',()=>{
 const input=base();input.anchorMonth='2026-11';
 assert.deepEqual(earnedValueCurve(input).rows.map(row=>row.month),['2026-11','2026-12','2027-01']);
});

test('rejects malformed input instead of guessing',()=>{
 code(()=>earnedValueCurve(null),'EARNED_VALUE_INPUT_INVALID');
 code(()=>earnedValueCurve({...base(),anchorMonth:'2026-13'}),'EARNED_VALUE_INPUT_INVALID');
 code(()=>earnedValueCurve({...base(),asOf:'2026-12-10'}),'EARNED_VALUE_INPUT_INVALID');
 code(()=>earnedValueCurve({...base(),periods:[]}),'EARNED_VALUE_PERIODS_INVALID');
 code(()=>earnedValueCurve({...base(),periods:[{ordinal:2,plannedCumulativeMinor:'1'}]}),'EARNED_VALUE_PERIODS_INVALID');
 code(()=>earnedValueCurve({...base(),periods:[{ordinal:1,plannedCumulativeMinor:'10'},{ordinal:2,plannedCumulativeMinor:'9'}]}),'EARNED_VALUE_PERIODS_INVALID');
 code(()=>earnedValueCurve({...base(),periods:[{ordinal:1,plannedCumulativeMinor:'1.50'}]}),'EARNED_VALUE_AMOUNT_INVALID');
 code(()=>earnedValueCurve({...base(),periods:Array.from({length:EARNED_VALUE_LIMITS.periods+1},(_,index)=>({ordinal:index+1,plannedCumulativeMinor:'1'}))}),'EARNED_VALUE_PERIODS_INVALID');
 const duplicated=base();duplicated.lines[1].sourceRowId=duplicated.lines[0].sourceRowId;code(()=>earnedValueCurve(duplicated),'EARNED_VALUE_LINES_INVALID');
 const unordered=base();unordered.lines[0].points.reverse();code(()=>earnedValueCurve(unordered),'EARNED_VALUE_POINTS_INVALID');
 const excessive=base();excessive.lines[0].points[0].progress=101;code(()=>earnedValueCurve(excessive),'EARNED_VALUE_POINTS_INVALID');
 const orphan=base();orphan.lines[2].points=[{at:'2026-10-05T12:00:00.000Z',progress:10}];code(()=>earnedValueCurve(orphan),'EARNED_VALUE_LINES_INVALID');
});
