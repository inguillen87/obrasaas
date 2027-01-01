import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {employeeIntakeExistingWorkerChoice} from '../src/app/(identity)/cuenta/employee-intake-continuity.mjs';
const source=readFileSync(new URL('../src/app/(identity)/cuenta/employee-intake-panel.js',import.meta.url),'utf8');
const start=source.indexOf('const plainName='),end=source.indexOf('const DUPLICATE_REASON=');
const employeeIntakeMember=new Function('employeeIntakeExistingWorkerChoice',source.slice(start,end).replace('export function','function')+'\nreturn employeeIntakeMember;')(employeeIntakeExistingWorkerChoice);
const row={id:'a',name:'Persona  Sintetica',email:'Persona@example.invalid',existingWorkerConflict:true,existingWorker:null};
const member=(extra={})=>({id:'w1',name:'Persona Sintética',active:true,status:'ACTIVE',accountLinked:true,invitation:null,...extra});
test('una solicitud repetida de alguien activo se reconoce por correo invitado o por nombre, sin ambigüedad',()=>{
 assert.equal(employeeIntakeMember(row,[member()]).id,'w1');
 assert.equal(employeeIntakeMember({...row,name:'Otro nombre'},[member({invitation:{email:'persona@example.invalid'}})]).id,'w1');
 assert.equal(employeeIntakeMember(row,[member(),member({id:'w2'})]),null);
});
test('sin conflicto de teléfono, sin cuenta o sin participación vigente sigue siendo una decisión pendiente',()=>{
 assert.equal(employeeIntakeMember({...row,existingWorkerConflict:false},[member()]),null);
 for(const extra of [{active:false},{status:'INVITED'},{status:'REVOKED'},{accountLinked:false},{name:'Otra persona'}])assert.equal(employeeIntakeMember(row,[member(extra)]),null);
 assert.equal(employeeIntakeMember(row),null);
});
test('archivar explica que no avisa ni quita acceso, y el botón apagado dice cómo habilitarlo',()=>{
 assert.match(source,/No se le envía ningún mensaje y conserva su cuenta/);assert.match(source,/data-intake-blocked/);assert.match(source,/begin\('REJECT_EMPLOYEE_INTAKE',row,DUPLICATE_REASON\)/);
});
