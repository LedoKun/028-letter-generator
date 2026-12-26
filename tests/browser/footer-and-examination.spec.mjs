import {openInsert} from './insert-helpers.mjs';
import { removeSection } from './section-helpers.mjs';
import {test,expect} from '@playwright/test';
async function open(page,language,template='medical'){
 await page.clock.install({time:new Date('2026-10-10T03:00:00Z')});await page.addInitScript(language=>localStorage.setItem('documentLanguage',language),language);
 const routes={medical:'medical-certificate',referral:'referral',medication:'certificate-medication-letter',freeform:'free-form-letter'};await page.goto('/'+routes[template]+'/');await expect(page.locator('.tiptap')).toBeFocused();
}
const field=(page,id)=>page.locator(`.tiptap [data-field-id="${id}"]`).filter({visible:true}).first();
async function removeExamination(page){await removeSection(page,'examination');}
for(const language of ['th','en']){
 test(`help contains shortcuts and live document status without either bar: ${language}`,async({page})=>{
  await open(page,language,'referral');await expect(page.locator('.shortcut-hint,.status-bar')).toHaveCount(0);const before=await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()));
  const help=page.getByRole('button',{name:'Keyboard Shortcuts',exact:true});await help.click();const panel=page.getByRole('region',{name:'Keyboard Shortcuts',exact:true});await expect(panel).toContainText('/ to browse insert options');await expect(panel.locator('[data-document-status]')).toHaveText('1 page · A4 · Session memory only');await expect(panel.locator('.shortcuts-table')).toBeVisible();
  const [buttonBox,panelBox]=await Promise.all([help.boundingBox(),panel.boundingBox()]);expect(panelBox.y).toBeGreaterThanOrEqual(buttonBox.y+buttonBox.height);await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);expect(await page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()))).toBe(before);
  await help.click();await page.evaluate(()=>{const editor=clinical.editor;editor.commands.insertContentAt(editor.state.doc.content.size,{type:'pageBreak'});});await expect(panel.locator('[data-document-status]')).toHaveText('2 pages · A4 · Session memory only');await expect(page.locator('.shortcut-hint,.status-bar')).toHaveCount(0);
 });
 test(`examination date defaults to today, stays selected/editable and preserves changes: ${language}`,async({page})=>{
  await open(page,language);await page.evaluate(()=>{clinical.setValue('document.date','09/10/2026');clinical.setValue('patient.dob','10/10/2000');});await expect(field(page,'patient.age').locator('.field-content')).toHaveText('25');
  await openInsert(page,'clinical');await page.locator('[data-section-choice="examination"]').check();await page.getByRole('dialog',{name:'Insert',exact:true}).getByRole('button',{name:'Insert selected blocks',exact:true}).click();
  const expected=language==='th'?'10 ต.ค. 2569':'10 Oct 2026';await expect(field(page,'examination.date').locator('.field-content')).toHaveText(expected);await expect(field(page,'patient.age').locator('.field-content')).toHaveText('26');
  expect(await page.evaluate(()=>{const e=clinical.editor;return e.state.doc.textBetween(e.state.selection.from,e.state.selection.to);})).toBe(expected);
  await page.keyboard.type('09102026');await page.keyboard.press('Tab');await expect(field(page,'examination.date').locator('.field-content')).toHaveText(language==='th'?'09 ต.ค. 2569':'09 Oct 2026');await expect(field(page,'patient.age').locator('.field-content')).toHaveText('25');
  await removeExamination(page);await page.evaluate(()=>clinical.addSections(['examination']));await expect(field(page,'examination.date').locator('.field-content')).toHaveText(language==='th'?'09 ต.ค. 2569':'09 Oct 2026');
  await page.evaluate(()=>clinical.setValue('examination.date',''));await removeExamination(page);await page.evaluate(()=>clinical.addSections(['examination']));expect(await page.evaluate(()=>clinical.editor.state.doc.firstChild.attrs.values['examination.date'].value)).toBe('');expect(await page.evaluate(()=>clinical.payload().errors.some(error=>error.id==='examination.date'))).toBe(true);
  await removeExamination(page);await page.evaluate(()=>clinical.addSections(['examination'],true));await expect(field(page,'examination.date').locator('.field-content')).toHaveText(expected);
 });
 for(const template of ['referral','medical','medication','freeform'])test(`footer logo is proportional, on the right and does not increase height: ${template}/${language}`,async({page})=>{
  await open(page,language,template);const footer=page.locator('.official-footer').first(),logo=footer.locator('.footer-logo');await expect(logo).toHaveAttribute('src','/media/logo/logo.png');await logo.evaluate(image=>image.decode());
  const geometry=await footer.evaluate(footer=>{const image=footer.querySelector('img'),full=footer.getBoundingClientRect(),box=image.getBoundingClientRect(),elements=[...footer.children].filter(node=>node!==image),textTop=Math.min(...elements.map(node=>node.getBoundingClientRect().top)),textBottom=Math.max(...elements.map(node=>node.getBoundingClientRect().bottom)),text=elements.map(node=>{const range=document.createRange();range.selectNodeContents(node);return [...range.getClientRects()].map(rect=>({x:rect.x,right:rect.right,top:rect.top,bottom:rect.bottom}));}).flat();image.remove();const padding=footer.style.paddingRight;footer.style.paddingRight='0';const original=footer.getBoundingClientRect();footer.style.paddingRight=padding;footer.append(image);return {height:full.height,originalHeight:original.height,left:box.left,right:box.right,top:box.top,bottom:box.bottom,width:box.width,imageHeight:box.height,footerLeft:full.left,footerRight:full.right,footerTop:full.top,footerBottom:full.bottom,textTop,textBottom,text};});
  expect(geometry.height).toBeCloseTo(geometry.originalHeight,1);expect(geometry.top).toBeCloseTo(geometry.textTop,1);expect(geometry.bottom).toBeCloseTo(geometry.textBottom,1);expect(geometry.imageHeight).toBeCloseTo(geometry.textBottom-geometry.textTop,1);expect(geometry.width/geometry.imageHeight).toBeCloseTo(5300/1182,2);expect(geometry.right).toBeCloseTo(geometry.footerRight,1);expect(geometry.top).toBeGreaterThanOrEqual(geometry.footerTop);expect(geometry.bottom).toBeLessThanOrEqual(geometry.footerBottom+0.1);
  for(const rect of geometry.text)expect(rect.right).toBeLessThan(geometry.left);expect(geometry.left).toBeGreaterThan((geometry.footerLeft+geometry.footerRight)/2);await expect(page.locator('.official-footer [contenteditable="true"]')).toHaveCount(0);
 });
}
