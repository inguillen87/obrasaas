// Any-layout spreadsheets: synthetic workbooks only; the provider is a local fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import {zipOoxmlFixture} from './fixtures/plan-import-ooxml-synthetic.mjs';
import {extractWorkbookText} from '../src/lib/plan-import-ooxml.mjs';
import {createPlanImportAnalyzer} from '../src/lib/plan-import-analyzer.mjs';
import {isPlanSourceConsent,PLAN_IMPORT_SPREADSHEET_AI_CONSENT,PLAN_SPREADSHEET_AI_PROFILE} from '../src/lib/plan-import-policy.mjs';

const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships',main='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const s=(address,value)=>`<c r="${address}" t="inlineStr"><is><t>${value}</t></is></c>`;
const n=(address,value,style)=>`<c r="${address}"${style?` s="${style}"`:''}><v>${value}</v></c>`;
const sheet=rows=>`<worksheet xmlns="${main}"><sheetData>${rows.map((cells,i)=>`<row r="${i+1}">${cells}</row>`).join('')}</sheetData></worksheet>`;
function workbook(sheets,{date1904=false}={}){
 const parts={
  '[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  '_rels/.rels':`<Relationships xmlns="${pkg}"><Relationship Id="rMain" Target="xl/workbook.xml" Type="${rel}/officeDocument"/></Relationships>`,
  'xl/workbook.xml':`<workbook xmlns="${main}" xmlns:r="${rel}">${date1904?'<workbookPr date1904="1"/>':''}<sheets>${sheets.map((item,i)=>`<sheet name="${item.name}" sheetId="${i+1}" r:id="r${i+1}"${item.hidden?' state="hidden"':''}/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels':`<Relationships xmlns="${pkg}">${sheets.map((_,i)=>`<Relationship Id="r${i+1}" Target="worksheets/sheet${i+1}.xml" Type="${rel}/worksheet"/>`).join('')}<Relationship Id="rStyles" Target="styles.xml" Type="${rel}/styles"/></Relationships>`,
  'xl/styles.xml':`<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="4"/></cellXfs></styleSheet>`
 };
 sheets.forEach((item,i)=>{parts[`xl/worksheets/sheet${i+1}.xml`]=sheet(item.rows);});
 return zipOoxmlFixture(parts);
}
const gantt={name:'Diagrama de tareas',rows:[s('A1','Tarea')+s('B1','Inicio')+s('C1','Fin')+s('D1','Costo'),s('A2','Excavación sintética')+n('B2',46083,1)+n('C2',46087,1)+n('D2','1500000.5',2),s('A3','Platea sintética')+n('B3',46090,1)+n('C3',46100,1)]};

test('visible sheets become plain text with real dates; hidden sheets are never read',async()=>{
 const bytes=workbook([gantt,{name:'Oculta',hidden:true,rows:[s('A1','Dato que no debe salir')]},{name:'Notas',rows:[s('B2','Revisar con dirección')]}]);
 const result=await extractWorkbookText(bytes,XLSX);
 assert.deepEqual(result.sheets,['Diagrama de tareas','Notas']);assert.equal(result.truncated,false);assert.deepEqual(result.skipped,[]);
 assert.match(result.text,/### Hoja: Diagrama de tareas/);
 assert.match(result.text,/A2=Excavación sintética \| B2=2026-03-02 \| C2=2026-03-06 \| D2=1500000\.5/);
 assert.match(result.text,/B3=2026-03-09 \| C3=2026-03-19/);
 assert.match(result.text,/### Hoja: Notas\nB2=Revisar con dirección/);
 assert.doesNotMatch(result.text,/Dato que no debe salir/);
});

test('the 1904 date system is honored',async()=>{
 const result=await extractWorkbookText(workbook([{name:'Plan',rows:[s('A1','Tarea')+n('B1',44621,1)]}],{date1904:true}),XLSX);
 assert.match(result.text,/B1=2026-03-02/);
});

test('a workbook over the reading limit reads sheets in order, the last one in part, and names the ones left out',async()=>{
 const big={name:'Grande',rows:Array.from({length:40},(_,i)=>s('A'+(i+1),'Tarea sintética número '+(i+1)))};
 const result=await extractWorkbookText(workbook([gantt,big,{name:'Final',rows:[s('A1','x')]}]),XLSX,{limit:400});
 assert.equal(result.truncated,true);assert.deepEqual(result.sheets,['Diagrama de tareas','Grande']);assert.deepEqual(result.skipped,['Final']);assert.match(result.text,/### Hoja: Grande\nA1=Tarea sintética número 1\n/);
 assert.ok(result.text.length<=400);
});

test('a workbook with no visible values is rejected before any provider call',async()=>{
 await assert.rejects(extractWorkbookText(workbook([{name:'Vacía',rows:['']},{name:'Oculta',hidden:true,rows:[s('A1','x')]}]),XLSX),{code:'PLAN_IMPORT_SPREADSHEET_EMPTY'});
});

test('only spreadsheets accept the assisted spreadsheet consent',()=>{
 assert.equal(isPlanSourceConsent(XLSX,PLAN_IMPORT_SPREADSHEET_AI_CONSENT),true);
 assert.equal(isPlanSourceConsent('application/pdf',PLAN_IMPORT_SPREADSHEET_AI_CONSENT),false);
 assert.equal(isPlanSourceConsent('image/png',PLAN_IMPORT_SPREADSHEET_AI_CONSENT),false);
});

function fakeProvider(rows){
 const calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url,body:JSON.parse(options.body)});return new Response(JSON.stringify({model:'gpt-4o-2024-08-06',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({isSchedule:true,truncated:false,warnings:[],rows})}]}]}),{status:200});};
 return {calls,analyzer:createPlanImportAnalyzer({fetchImpl,environment:()=>({OPENAI_API_KEY:'synthetic-test-key'})})};
}
const draftRow={title:'Excavación sintética',startsOn:'2026-03-02',endsOn:'2026-03-06',evidence:'Diagrama de tareas, fila 2',uncertainty:''};

test('the assisted profile sends the sheet text, not the file, with the schedule contract',async()=>{
 const {calls,analyzer}=fakeProvider([draftRow]);
 const result=await analyzer.analyze({bytes:workbook([gantt]),contentType:XLSX},{profile:PLAN_SPREADSHEET_AI_PROFILE,consent:PLAN_IMPORT_SPREADSHEET_AI_CONSENT});
 assert.equal(result.success,true,JSON.stringify(result));assert.equal(result.provider,'openai');assert.equal(result.rows.length,1);assert.equal(result.rows[0].title,'Excavación sintética');assert.equal(result.spreadsheet,undefined);
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.openai.com/v1/responses');
 const content=calls[0].body.input[0].content;
 assert.deepEqual(content.map(item=>item.type),['input_text','input_text']);
 assert.match(content[1].text,/### Hoja: Diagrama de tareas/);assert.match(content[1].text,/B2=2026-03-02/);
 assert.equal(calls[0].body.text.format.name,'plan_import_draft');
});

test('a partial reading adds a warning that names the sheets read',async()=>{
 const {analyzer}=fakeProvider([draftRow]);
 const big={name:'Grande',rows:Array.from({length:3000},(_,i)=>s('A'+(i+1),'Fila sintética larga para superar el límite de lectura '+(i+1)))};
 const result=await analyzer.analyze({bytes:workbook([gantt,big]),contentType:XLSX},{profile:PLAN_SPREADSHEET_AI_PROFILE,consent:PLAN_IMPORT_SPREADSHEET_AI_CONSENT});
 assert.equal(result.success,true,JSON.stringify(result));
 assert.match(result.warnings.at(-1),/se leyeron las hojas Diagrama de tareas, Grande \(la última, en parte\)\. Revisá que no falten tareas\./);
});

test('the assisted reading requires its own consent and a spreadsheet; nothing is sent otherwise',async()=>{
 const {calls,analyzer}=fakeProvider([draftRow]);
 for(const [source,options] of [
  [{bytes:workbook([gantt]),contentType:XLSX},{profile:PLAN_SPREADSHEET_AI_PROFILE}],
  [{bytes:workbook([gantt]),contentType:XLSX},{profile:PLAN_SPREADSHEET_AI_PROFILE,consent:'plan-document-openai-v1'}],
  [{bytes:workbook([gantt]),contentType:XLSX},{profile:'MONTHLY_RUBROS',consent:PLAN_IMPORT_SPREADSHEET_AI_CONSENT}],
  [{bytes:Buffer.from('%PDF-1.4 synthetic'),contentType:'application/pdf'},{profile:PLAN_SPREADSHEET_AI_PROFILE,consent:PLAN_IMPORT_SPREADSHEET_AI_CONSENT}]
 ]){const result=await analyzer.analyze(source,options);assert.equal(result.success,false);assert.equal(result.code,'PLAN_IMPORT_CONSENT_REQUIRED');}
 assert.equal(calls.length,0);
});

test('an empty workbook fails before the provider is called',async()=>{
 const {calls,analyzer}=fakeProvider([draftRow]);
 const result=await analyzer.analyze({bytes:workbook([{name:'Vacía',rows:['']}]),contentType:XLSX},{profile:PLAN_SPREADSHEET_AI_PROFILE,consent:PLAN_IMPORT_SPREADSHEET_AI_CONSENT});
 assert.deepEqual(result,{success:false,code:'PLAN_IMPORT_SPREADSHEET_EMPTY'});assert.equal(calls.length,0);
});

test('fixed-layout profiles still read locally and never call the provider',async()=>{
 const {calls,analyzer}=fakeProvider([draftRow]);
 const result=await analyzer.analyze({bytes:workbook([gantt]),contentType:XLSX},{profile:'MONTHLY_RUBROS'});
 assert.equal(result.success,false);assert.equal(result.code,'PLAN_IMPORT_SPREADSHEET_PROFILE_REQUIRED');assert.equal(calls.length,0);
});
