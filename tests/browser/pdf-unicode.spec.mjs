import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const corpus=[
 'สำนักอนามัย','สำหรับ','น้ำหนัก','ผู้ป่วย','ได้รับการรักษา','ผลตรวจ CD4 ครั้งแรกที่ศูนย์ฯ','เลขที่เอกสารแสดงตนที่บันทึกไว้ในระบบ',
 'Thai-only paragraph: สำนักอนามัย สำหรับ น้ำหนัก ผู้ป่วย ได้รับการรักษา',
 'Multiple SARA AM occurrences: น้ำหนัก สำคัญ จำเป็น ทำ กำ ลำนำ จำนรรจ์',
 'Different tone marks: ก่า ก้า ก๊า ก๋า ข่า ข้า ข๊า ข๋า ค่า ค้า ค๊า ค๋า',
 'Thai name in English document: นางสาวทดสอบ ระบบ.',
 'Thai text adjacent to digits: ผลตรวจ CD4 ครั้งแรกที่ศูนย์ฯ 325 cells/mm³ ตรวจเมื่อวันที่ 10/01/2569 จำนวน 2 เม็ด น้ำหนัก 48.5 กก.',
 'Ordinary English paragraph: Fictional patient received care at clinic 28.',
 'Clinical abbreviations and laboratory units: ART TDF/3TC/DTG; TB 2HRZE/4HR; TPT 3HP; CrAg positive; CMVR suspected; CD4 325 cells/mm³; VL <20 copies/mL; ALT 23 U/L; Cr 0.9 mg/dL; ½ tablet.',
];
const headers=['ศูนย์บริการสาธารณสุข 28 กรุงธนบุรี','สำนักอนามัย / Health Department','พิมพ์เมื่อ / Printed on:'];
const normalize=s=>s.replace(/\s+/g,' ').trim();
const compatToComposed=s=>s.replace(/\u0e4d([\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*)\u0e32/g,(_,marks)=>marks+'\u0e33');

async function extractPdf(page){
 const bytes=await page.evaluate(async()=>[...new Uint8Array(await(await PdfGenerator.generateBlob(clinical.payload().payload)).arrayBuffer())]);
 const dir=mkdtempSync(path.join(os.tmpdir(),'028-pdf-unicode-')),file=path.join(dir,'sample.pdf');
 writeFileSync(file,Buffer.from(bytes));
 try{return execFileSync('pdftotext',['-raw',file,'-'],{encoding:'utf8'});}finally{rmSync(dir,{recursive:true,force:true});}
}

function expectCleanThaiExtraction(raw){
 const normalized=normalize(compatToComposed(raw));
 expect(raw).not.toContain('\u0e33\u0e32');
 for(const value of [...corpus,...headers])expect(normalized,value).toContain(normalize(value));
 for(const value of ['สำนักอนามัย','สำหรับ','น้ำหนัก']){
  const line=raw.split('\n').map(item=>item.trim()).find(item=>compatToComposed(item)===value);
  expect(line,value).toBeTruthy();
  expect(line.length).toBe(value.length+value.split('\u0e33').length-1);
 }
 for(const value of ['ART','TDF/3TC/DTG','TB','2HRZE/4HR','TPT','3HP','CrAg','CMVR','CD4','325 cells/mm³','<20 copies/mL','ALT','23 U/L','Cr 0.9 mg/dL','½ tablet','10/01/2569','48.5'])expect(raw).toContain(value);
}

for(const language of ['th','en']){
 test(`PDF text layer preserves logical Thai Unicode without duplicated vowels: ${language}`,async({page})=>{
  await page.clock.install({time:new Date('2026-02-01T03:00:00Z')});
  await page.addInitScript(lang=>localStorage.setItem('documentLanguage',lang),language);
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeFocused();
  await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(({language,corpus})=>{
   for(const [id,value]of Object.entries({'document.date':'01/02/2026','patient.name':'FICTIONAL PATIENT','patient.dob':'10/10/2000','doctor.en':'TEST DOCTOR','doctor.th':'นพ. ทดสอบ','doctor.license':'12345','document.title':language==='th'?'ทดสอบภาษาไทย':'Thai extraction test','document.addressee':'Synthetic recipient'}))clinical.setValue(id,value);
   const editor=clinical.editor;let pos=-1,size=0;
   editor.state.doc.descendants((node,position)=>{if(node.type.name==='bodyText'&&pos<0){pos=position;size=node.nodeSize;}});
   if(pos<0)throw new Error('Missing body text paragraph');
   editor.commands.insertContentAt({from:pos+1,to:pos+size-1},corpus.map(text=>({type:'paragraph',content:[{type:'text',text}]})));
  },{language,corpus});
  await page.waitForFunction(()=>clinical.layout.stable===true);
  expectCleanThaiExtraction(await extractPdf(page));
 });
}

test('PDF text layer preserves a Thai patient name in an English referral',async({page})=>{
 await page.clock.install({time:new Date('2026-02-01T03:00:00Z')});
 await page.addInitScript(()=>localStorage.setItem('documentLanguage','en'));
 await page.goto('/referral/');
 await expect(page.locator('.tiptap')).toBeFocused();
 await page.evaluate(()=>{
  for(const [id,value]of Object.entries({'document.date':'01/02/2026','patient.name':'นางสาวทดสอบ ระบบ','patient.dob':'10/10/2000','patient.identificationNumber':'TEST-ID-001','doctor.en':'TEST DOCTOR','doctor.th':'นพ. ทดสอบ','doctor.license':'12345'}))clinical.setValue(id,value);
 });
 await page.waitForFunction(()=>clinical.layout.stable===true);
 const raw=await extractPdf(page);
 expect(normalize(compatToComposed(raw))).toContain('Full name: นางสาวทดสอบ ระบบ');
 expect(raw).not.toContain('\u0e33\u0e32');
});
