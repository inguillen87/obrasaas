import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const panel=readFileSync(new URL('../src/app/(identity)/cuenta/participant-panel.js',import.meta.url),'utf8'),challenge=readFileSync(new URL('../src/lib/meta-kyc-challenge.mjs',import.meta.url),'utf8');
test('el rechazo del canal ocurre antes de escribir, así que el panel no lo trata como intento pendiente',()=>{
 const refusal=challenge.indexOf("fail('WORKER_CHANNEL_CUSTOMER_CONNECTION_REQUIRED',403)"),write=challenge.indexOf('UPDATE public."Worker" SET metadata=$3::jsonb');
 assert.ok(refusal>0&&write>refusal);
 assert.match(panel,/const channelRefused=error=>error\.status===403&&error\.code==='WORKER_CHANNEL_CUSTOMER_CONNECTION_REQUIRED';/);
 assert.match(panel,/const accessDenied=error=>\[401,403\]\.includes\(error\.status\)&&!channelRefused\(error\)\|\|\['WORKSPACE_CONTEXT_CHANGED','WORKSPACE_PROJECT_UNAVAILABLE'\]\.includes\(error\.code\);/);
});
test('el mensaje dice qué pasó y ofrece la presentación desde la cuenta',()=>{
 const message=/WORKER_CHANNEL_CUSTOMER_CONNECTION_REQUIRED:'([^']+)'/.exec(panel)[1];
 assert.match(message,/no se preparó ningún código/);assert.match(message,/presentar su identidad desde su cuenta/);assert.match(message,/Número de la empresa/);
 assert.doesNotMatch(message,/Meta|token|Clerk/i);
});
