import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createSelfieHandoffHandler,selfieHandoffInput} from '../src/lib/selfie-handoff-http.mjs';

const token=randomBytes(32).toString('base64url'),id=randomUUID();
const identity={authenticated:true,verification:'clerk-production-jwt',userId:'user_selfie',organizationId:'org_selfie',organizationRole:'org:member',sessionId:'sess_phone'};
const url='https://obrasaas.com/api/identity/selfie-handoff';
const body={action:'upload',id,mobileToken:token,envelope:{v:1,iv:randomBytes(12).toString('base64url'),ciphertext:randomBytes(30).toString('base64url')}};
function handler(session=identity){
 let calls=0;
 return {get calls(){return calls;},post:createSelfieHandoffHandler({verify:async()=>session,store:{execute:async()=>{calls++;return {state:'READY'};}}})};
}
const request=(data,headers={},target=url)=>new Request(target,{method:'POST',headers:{origin:'https://obrasaas.com','content-type':'application/json',...headers},body:data});

test('handoff admission requires the canonical origin, a signed active account, fixed fields and no query',async()=>{
 for(const [req,status] of [
  [request(JSON.stringify(body),{origin:'https://example.invalid'}),403],
  [request(JSON.stringify(body),{'sec-fetch-site':'cross-site'}),403],
  [request(JSON.stringify(body),{},url+'?debug=1'),403],
  [request(JSON.stringify(body),{'content-type':'text/plain'}),400],
  [request(JSON.stringify(body),{'content-encoding':'gzip'}),400],
  [request('{'),400],
  [request(JSON.stringify({...body,key:'private'})),400],
  [request(JSON.stringify({...body,desktopToken:token})),400],
  [request(JSON.stringify({...body,envelope:{...body.envelope,plaintext:'data:image/jpeg;base64,...'}})),400]
 ]){
   const h=handler(),result=await h.post(req);
   assert.equal(result.status,status);
   assert.equal(h.calls,0);
   assert.match(result.headers.get('cache-control'),/private, no-store/);
   assert.equal(result.headers.get('referrer-policy'),'no-referrer');
 }
 for(const [session,status] of [[{authenticated:false},401],[{...identity,organizationId:null},403],[{...identity,sessionId:null},401]]){
   const h=handler(session);
   assert.equal((await h.post(request(JSON.stringify(body)))).status,status);
   assert.equal(h.calls,0);
 }
});

test('bounded stream and canonical base64url accept only the opaque AES-GCM envelope',async()=>{
 const h=handler();
 assert.equal((await h.post(request('x'.repeat(1500000)))).status,413);
 assert.equal((await h.post(request('{}',{'content-length':'1500000'}))).status,413);
 assert.equal(h.calls,0);
 const max=1024*1024+16;
 for(const bytes of [17,max])assert.equal(selfieHandoffInput({...body,envelope:{...body.envelope,ciphertext:Buffer.alloc(bytes).toString('base64url')}}).envelope.ciphertext.length,bytes);
 for(const input of [
   {...body,id:'foreign'},
   {...body,mobileToken:'a'.repeat(42)},
   {...body,envelope:{...body.envelope,v:2}},
   {...body,envelope:{...body.envelope,iv:'a'.repeat(15)}},
   {...body,envelope:{...body.envelope,ciphertext:Buffer.alloc(max+1).toString('base64url')}},
   {...body,envelope:{...body.envelope,ciphertext:Buffer.alloc(16).toString('base64url')}},
   {...body,envelope:{...body.envelope,ciphertext:body.envelope.ciphertext+'='}},
   {action:'poll',id,mobileToken:token}
 ])assert.throws(()=>selfieHandoffInput(input),{code:'HANDOFF_INPUT_INVALID'});
 assert.equal((await h.post(request(JSON.stringify(body)))).status,200);
 assert.equal(h.calls,1);
});
