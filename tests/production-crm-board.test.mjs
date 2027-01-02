import test from 'node:test';
import assert from 'node:assert/strict';
import {CRM_STAGE_LABELS,constructorCrmBoard,constructorCrmFollowUp,constructorCrmQuickDate,constructorCrmPreview} from '../src/app/(identity)/cuenta/constructor-crm-view.mjs';
test('the board keeps every consulted record exactly once, in the commercial order',()=>{
 const rows=[{id:'a',stage:'WON'},{id:'b',stage:'NEW'},{id:'c',stage:'NEW'}],board=constructorCrmBoard(rows);
 assert.deepEqual(board.map(column=>column.stage),Object.keys(CRM_STAGE_LABELS));
 assert.deepEqual(board[0].rows.map(row=>row.id),['b','c']);assert.equal(board.flatMap(column=>column.rows).length,3);
});
test('follow-ups are due by local calendar day and closed records never claim one',()=>{
 const now=new Date(2026,11,31,23,30),row=(nextFollowUpOn,stage='NEW')=>constructorCrmFollowUp({nextFollowUpOn,stage},now);
 assert.equal(row('2026-12-30'),'overdue');assert.equal(row('2026-12-31'),'today');assert.equal(row('2027-01-01'),null);assert.equal(row(null),null);
 assert.equal(row('2026-12-30','WON'),null);assert.equal(row('2026-12-30','LOST'),null);
});
test('quick rescheduling uses the local calendar across month and year ends',()=>{
 const now=new Date(2026,11,31,23,30);assert.equal(constructorCrmQuickDate(1,now),'2027-01-01');assert.equal(constructorCrmQuickDate(7,now),'2027-01-07');assert.equal(constructorCrmQuickDate(1,new Date(2028,1,28)),'2028-02-29');
});
test('the card previews an unsaved move without touching the consulted record',()=>{
 const rows=[{id:'a',stage:'NEW',nextFollowUpOn:null},{id:'b',stage:'NEW',nextFollowUpOn:null}],preview=constructorCrmPreview(rows,rows[0],{stage:'DEMO',nextFollowUpOn:'2027-01-01'});
 assert.deepEqual(preview[0],{id:'a',stage:'DEMO',nextFollowUpOn:'2027-01-01',saving:true});assert.equal(preview[1],rows[1]);assert.equal(rows[0].stage,'NEW');assert.equal(constructorCrmPreview(rows,null,null),rows);
});
