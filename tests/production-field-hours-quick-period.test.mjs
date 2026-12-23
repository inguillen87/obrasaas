import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// El panel es JSX; se extrae y evalúa sólo la función pura de atajos.
const source=readFileSync(new URL('../src/app/(identity)/cuenta/field-hours-report-panel.js',import.meta.url),'utf8');
const start=source.indexOf("const AR_ZONE="),end=source.indexOf('function shiftClock(');
const quickPeriod=new Function(source.slice(start,end)+'return quickPeriod;')();
test('los atajos usan la fecha de Argentina y un hasta excluido',()=>{
 // 02:30 UTC del jueves 24 todavía es miércoles 23 en Argentina.
 const now=new Date('2026-12-24T02:30:00.000Z');
 assert.deepEqual(quickPeriod('TODAY',now),{fromDate:'2026-12-23',untilDate:'2026-12-24'});
 assert.deepEqual(quickPeriod('YESTERDAY',now),{fromDate:'2026-12-22',untilDate:'2026-12-23'});
 assert.deepEqual(quickPeriod('WEEK',now),{fromDate:'2026-12-21',untilDate:'2026-12-24'});
});
test('la semana empieza el lunes, también un domingo y un lunes',()=>{
 assert.deepEqual(quickPeriod('WEEK',new Date('2026-12-27T15:00:00.000Z')),{fromDate:'2026-12-21',untilDate:'2026-12-28'});
 assert.deepEqual(quickPeriod('WEEK',new Date('2026-12-28T15:00:00.000Z')),{fromDate:'2026-12-28',untilDate:'2026-12-29'});
});
test('cruza fin de mes y de año',()=>{
 assert.deepEqual(quickPeriod('TODAY',new Date('2026-12-31T15:00:00.000Z')),{fromDate:'2026-12-31',untilDate:'2027-01-01'});
 assert.deepEqual(quickPeriod('YESTERDAY',new Date('2027-01-01T15:00:00.000Z')),{fromDate:'2026-12-31',untilDate:'2027-01-01'});
});
