import assert from 'node:assert/strict';
import test from 'node:test';
import {employeeIntakeFixture} from './fixtures/employee-intake-memory.mjs';

test('admitted intake bounds new replies per hour across retries and simultaneous messages',async()=>{
 const f=employeeIntakeFixture();
 const submitted=await f.submit();
 await f.store.save(f.session,f.command('ADMIT_EMPLOYEE_INTAKE',{
  applicationId:submitted.applicationId,expectedRevision:submitted.revision,job:'WORKER',
  permissions:{attendance:false,report:false},confirmed:true,
 }));
 const first=await f.execute('HOLA');
 assert.deepEqual(await f.bridge.execute(first.context),first.result);
 assert.equal(f.state().admittedReplyTimes.length,1);
 for(let i=1;i<39;i++)await f.execute('HOLA');
 const requests=[f.receive('HOLA'),f.receive('HOLA')];
 const results=await Promise.allSettled(requests.map(request=>f.bridge.execute(request)));
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
 assert.equal(results.find(result=>result.status==='rejected').reason.code,'EMPLOYEE_INTAKE_RATE_LIMITED');
 const atLimit=f.state();
 assert.equal(atLimit.admittedReplyTimes.length,40);
 f.now.setTime(f.now.getTime()+3599999);
 await assert.rejects(f.execute('HOLA'),{code:'EMPLOYEE_INTAKE_RATE_LIMITED'});
 assert.deepEqual(f.state(),atLimit);
 f.now.setTime(f.now.getTime()+1);
 await f.execute('HOLA');
 assert.equal(f.state().admittedReplyTimes.length,1);
 assert.equal(f.state().messageCount,atLimit.messageCount+1);
});
