import test from 'node:test';
import assert from 'node:assert/strict';
import {CRM_STAGE_LABELS,constructorCrmBoard,constructorCrmFollowUp} from '../src/app/(identity)/cuenta/constructor-crm-view.mjs';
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
