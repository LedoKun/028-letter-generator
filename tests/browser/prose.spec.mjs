import {insertAction,editParagraph} from './insert-helpers.mjs';
import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';

const routes={referral:'referral',medical:'medical-certificate',medication:'certificate-medication-letter',freeform:'free-form-letter'};
async function open(page,template='referral',language='en'){
 await page.clock.install({time:new Date('2026-10-10T03:00:00Z')});await page.addInitScript(language=>localStorage.setItem('documentLanguage',language),language);
 await page.goto('/'+routes[template]+'/');await expect(page.locator('.tiptap')).toBeFocused();await page.locator('.section-panel > details').evaluate(details=>details.open=true);
}
const flatten=x=>Array.isArray(x)?x.map(flatten).join(''):!x||typeof x!=='object'?'':(typeof x.text==='string'?x.text:flatten(x.text))+flatten(x.stack)+flatten(x.ul)+flatten(x.ol);
const content=page=>page.evaluate(()=>clinical.payload().payload.content);
const text=async page=>flatten(await content(page));
const paragraphs=page=>page.evaluate(()=>{let count=0;clinical.editor.state.doc.descendants(node=>{if(node.type.name==='paragraph')count++;});return count;});

async function paragraphNear(page,id,after=false){
 await page.evaluate(({id,after})=>{
  const e=clinical.editor;let position;
  e.state.doc.descendants((node,pos)=>{if(node.type.name==='insertionPoint'&&node.attrs.id===id)position=pos+(after?node.nodeSize:0);});
  e.commands.insertContentAt(position,{type:'paragraph'});
  e.commands.setTextSelection(position+1);e.view.focus();
 },{id,after});
}

for(const language of ['th','en'])test(`ordinary prose reflows without hidden insertion prompts: ${language}`,async({page})=>{
 await open(page,'referral',language);
 await expect(page.locator('[data-paragraph-prompt]')).toHaveCount(0);
 const point=page.locator('[data-insertion-point="clinical"]');
 expect(await point.evaluate(node=>node.getBoundingClientRect().height)).toBe(0);
 await paragraphNear(page,'clinical');
 await page.keyboard.insertText('FICTIONAL PAGINATION CHECK '.repeat(240));
 await page.waitForFunction(()=>clinical.layout.stable&&clinical.layout.pages>1);
 await paragraphNear(page,'clinical',true);
 await page.keyboard.insertText('EDITED ON THE NEXT PAGE');
 expect(await text(page)).toContain('EDITED ON THE NEXT PAGE');
 await page.evaluate(()=>{
  const e=clinical.editor;let range;
  e.state.doc.descendants((node,pos)=>{if(node.isTextblock&&node.textContent.startsWith('FICTIONAL PAGINATION CHECK'))range={from:pos,to:pos+node.nodeSize};});
  e.commands.deleteRange(range);
 });
 await page.waitForFunction(()=>clinical.layout.stable&&clinical.layout.pages===1);
 expect(await text(page)).toContain('EDITED ON THE NEXT PAGE');
});

for(const language of ['th','en'])for(const template of Object.keys(routes)){
 test(`typing around Add buttons preserves paragraphs, blank lines and hard breaks: ${template}/${language}`,async({page})=>{
  await open(page,template,language);
  const points=await page.locator('.tiptap [data-insertion-point]').evaluateAll(nodes=>nodes.map(node=>node.dataset.insertionPoint));
  const targets=points.length?points:['body'];
  for(const id of targets){
   if(id==='body')await editParagraph(page.locator('[data-letter-body] > p').first());
   else await paragraphNear(page,id);
   expect(await page.evaluate(()=>clinical.editor.state.selection.$from.parent.type.name)).toBe('paragraph');
   const marker=language==='th'?`ข้อความก่อน ${id}`:`BEFORE ${id}`;
   await page.keyboard.insertText(marker);await page.keyboard.press('Enter');await page.keyboard.press('Enter');await page.keyboard.insertText(`SECOND ${id}`);await page.keyboard.press('Shift+Enter');await page.keyboard.insertText(`THIRD ${id}`);
   if(id!=='body'){await paragraphNear(page,id,true);await page.keyboard.insertText(`AFTER ${id}`);}
   const pdf=await content(page),exported=flatten(pdf);expect(exported).toContain(marker);expect(exported).toContain(`SECOND ${id}\nTHIRD ${id}`);if(id!=='body')expect(exported).toContain(`AFTER ${id}`);
  }
  const pdf=await content(page);expect(JSON.stringify(pdf).match(/\\u00a0| /gi)?.length).toBe(targets.length+(template==='referral'?1:0));expect(JSON.stringify(pdf)).not.toMatch(/Click to add a paragraph|คลิกเพื่อเพิ่มย่อหน้า|prosePlaceholder/);
  if(template==='freeform')expect(await page.evaluate(()=>clinical.payload().errors.some(error=>error.id==='document.body'))).toBe(false);
 });
 test(`edited optional wording and Enter within a label export: ${template}/${language}`,async({page})=>{
  await open(page,template,language);if(template==='referral')await page.evaluate(()=>clinical.addSections(['hiv']));if(template==='medical')await page.evaluate(()=>clinical.addSections(['comments']));
  if(template==='freeform')await page.evaluate(()=>clinical.setValue('doctor.license',''));
  const id={referral:'hiv.napId',medical:'doctor.comments',medication:'patient.passport',freeform:'doctor.license'}[template];
  await page.evaluate(id=>{const e=clinical.editor;let position;e.state.doc.descendants((node,pos)=>{if(node.type.name==='field'&&node.attrs.id===id)position=pos-1;});e.commands.setTextSelection(position);e.view.focus();},id);
  const count=await paragraphs(page),marker=language==='th'?'ข้อความที่แก้ไข':'EDITED WORDING';
  await page.keyboard.insertText(marker);await page.keyboard.press('Enter');await page.keyboard.press('Enter');expect(await paragraphs(page)).toBe(count+2);await page.keyboard.insertText('SECOND EDITED LINE');
  expect(JSON.stringify(await content(page))).toContain(' ');
  expect(await text(page)).toContain(marker);expect(await text(page)).toContain('SECOND EDITED LINE');
  await page.getByLabel('Letter language',{exact:true}).selectOption(language==='th'?'en':'th');expect(await text(page)).toContain(marker);
  await page.getByLabel('Document template',{exact:true}).selectOption(template==='medical'?'referral':'medical');await page.getByLabel('Document template',{exact:true}).selectOption(template);expect(await text(page)).toContain(marker);
 });
}
test('Insert Paragraph leaves the current field intact and supports Undo/Redo',async({page})=>{
 await open(page);const before=await page.evaluate(()=>clinical.editor.state.doc.firstChild.attrs.values['document.addressee']);
 await insertAction(page,'paragraph');await page.keyboard.insertText('INSERTED PARAGRAPH');
 expect(await text(page)).toContain('INSERTED PARAGRAPH');expect(await page.evaluate(()=>clinical.editor.state.doc.firstChild.attrs.values['document.addressee'])).toEqual(before);
 await page.getByRole('button',{name:'Undo',exact:true}).click();expect(await text(page)).not.toContain('INSERTED PARAGRAPH');await page.getByRole('button',{name:'Redo',exact:true}).click();expect(await text(page)).toContain('INSERTED PARAGRAPH');
});
for(const language of ['th','en'])test(`pasted prose retains blank lines, formatting and section restoration: ${language}`,async({page})=>{
 await open(page,'referral',language);await page.evaluate(()=>clinical.addSections(['hiv']));
 await paragraphNear(page,'medicine:art',true);
 await page.evaluate(()=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:type=>type==='text/plain'?'PASTED FIRST\n\nPASTED SECOND':''}});clinical.editor.view.dom.dispatchEvent(event);});
 expect(await text(page)).toContain('PASTED FIRST');expect(await text(page)).toContain('PASTED SECOND');expect(JSON.stringify(await content(page))).toContain(' ');
 await page.keyboard.press('ControlOrMeta+b');await page.keyboard.insertText(' BOLD PROSE');await page.keyboard.press('ControlOrMeta+b');
 const pdf=await content(page);expect(JSON.stringify(pdf)).toMatch(/"text":" BOLD PROSE"[^}]*"bold":true/);
 await page.locator('[data-section-control="hiv"]').getByRole('button',{name:/^Remove:/}).click();expect(await text(page)).not.toContain('PASTED FIRST');await page.getByRole('button',{name:'Restore: Retroviral Infection',exact:true}).click();expect(await text(page)).toContain('PASTED FIRST');expect(await text(page)).toContain('BOLD PROSE');
});
for(const language of ['th','en'])test(`actual preview and downloaded PDFs retain manual text and its blank line: ${language}`,async({page})=>{
 await open(page,'referral',language);await page.evaluate(()=>{for(const [id,value]of Object.entries({'patient.name':'FICTIONAL PATIENT','doctor.en':'TEST DOCTOR','doctor.th':'นพ. ทดสอบ','doctor.license':'12345'}))clinical.setValue(id,value);clinical.addSections(['hiv']);});
 await paragraphNear(page,'clinical');await page.keyboard.insertText('FIRSTPARAGRAPH');await page.keyboard.press('Enter');await page.keyboard.press('Enter');await page.keyboard.insertText('SECONDPARAGRAPH');
 await page.evaluate(()=>{const e=clinical.editor;let pos;e.state.doc.descendants((node,p)=>{if(node.type.name==='field'&&node.attrs.id==='hiv.napId')pos=p-1;});e.commands.setTextSelection(pos);e.view.focus();});await page.keyboard.insertText('MANUALEDIT');
 await page.evaluate(()=>{const generate=PdfGenerator.generateBlob;PdfGenerator.generateBlob=async payload=>{const blob=await generate(payload);window.previewBytes=[...new Uint8Array(await blob.arrayBuffer())];return blob;};});
 const state=await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()));await page.getByRole('button',{name:'PDF Preview',exact:true}).click();await expect(page.locator('.preview-frame')).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
 expect(await page.evaluate(()=>clinical.payload().errors)).toEqual([]);
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download PDF',exact:true}).click();const downloaded=await download;
 for(const bytes of [Buffer.from(await page.evaluate(()=>window.previewBytes)),await readFile(await downloaded.path())]){
  const extracted=execFileSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8'});expect(extracted).toContain('MANUALEDIT');expect(extracted).toMatch(/FIRSTPARAGRAPH\s*\n\s*\n\s*SECONDPARAGRAPH/);expect(extracted).not.toMatch(/Click to add a paragraph|คลิกเพื่อเพิ่มย่อหน้า/);
 }
 expect(await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()))).toBe(state);
 await page.evaluate(()=>{PdfGenerator.print=async payload=>{window.printedContent=payload.content;};});await page.getByRole('button',{name:'Print',exact:true}).click();expect(flatten(await page.evaluate(()=>window.printedContent))).toBe(await text(page));
});
