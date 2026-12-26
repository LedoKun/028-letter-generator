import {test,expect} from '@playwright/test';
import {openInsert,insertAction,insertMenu} from './insert-helpers.mjs';
const routes={referral:'referral',medical:'medical-certificate',medication:'certificate-medication-letter',freeform:'free-form-letter'};
async function open(page,template='referral',language='en'){
 await page.clock.install({time:new Date('2026-10-10T03:00:00Z')});await page.addInitScript(language=>localStorage.setItem('documentLanguage',language),language);await page.goto('/'+routes[template]+'/');await expect(page.locator('.tiptap')).toBeFocused();
 await expect(page.locator('.editor-dropdown')).toHaveCount(0);
}
const field=(page,id)=>page.locator(`.tiptap [data-field-id="${id}"]`).filter({visible:true}).first();
const state=page=>page.evaluate(()=>JSON.stringify(clinical.editor.getJSON()));
async function prose(page){await insertAction(page,'paragraph');}
const pdfText=page=>page.evaluate(()=>{const flatten=x=>Array.isArray(x)?x.map(flatten).join(''):!x||typeof x!=='object'?'':(typeof x.text==='string'?x.text:flatten(x.text))+flatten(x.stack)+flatten(x.ul)+flatten(x.ol);return flatten(clinical.payload().payload.content);});

for(const language of ['th','en']){
 for(const template of Object.keys(routes))test(`slash opens a browsable menu in empty prose and Escape preserves it: ${template}/${language}`,async({page})=>{
  await open(page,template,language);await prose(page);const before=await state(page);await page.keyboard.press('/');await expect(insertMenu(page)).toBeVisible();await expect(insertMenu(page).getByText('Writing',{exact:true})).toBeVisible();await expect(insertMenu(page).locator('[data-insert-action="paragraph"]')).toBeVisible();expect(await state(page)).toBe(before);await page.keyboard.press('Escape');await expect(insertMenu(page)).toHaveCount(0);await expect(page.locator('.tiptap')).toBeFocused();expect(await state(page)).toBe(before);
  for(const value of ['ANY TEXT/','[test]/',' /']){await page.keyboard.insertText(value.slice(0,-1));await page.keyboard.press('/');await expect(insertMenu(page)).toHaveCount(0);expect(await page.evaluate(()=>clinical.editor.state.selection.$from.parent.textContent)).toContain(value);await page.evaluate(()=>{const e=clinical.editor;const {$from}=e.state.selection;e.commands.deleteRange({from:$from.start(),to:$from.end()});e.view.focus();});}
 });
 test(`keyboard insertion needs no keyword and search also works: ${language}`,async({page})=>{
  await open(page,'referral',language);await field(page,'patient.passport').click();await page.keyboard.press('Tab');await page.keyboard.press('/');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await expect(page.locator('[data-section-id="hiv"]')).toHaveCount(1);expect(await page.evaluate(()=>clinical.editor.state.selection.$from.parent.attrs.id)).toBe('hiv.napId');await page.keyboard.press('Escape');await openInsert(page,'clinical');await page.keyboard.type('Treated HCV');await page.keyboard.press('Enter');expect(await page.evaluate(()=>clinical.editor.state.selection.$from.parent.attrs.id)).toBe('hcv.regimen');
 });
 test(`slash in fields and pasted prose stays literal: ${language}`,async({page})=>{
  await open(page,'referral',language);await field(page,'patient.name').click();await page.keyboard.type('ANY TEXT/');await expect(insertMenu(page)).toHaveCount(0);await expect(field(page,'patient.name').locator('.field-content')).toHaveText('ANY TEXT/');await prose(page);await page.evaluate(()=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=>'/'}});clinical.editor.view.dom.dispatchEvent(event);});await expect(insertMenu(page)).toHaveCount(0);expect(await page.evaluate(()=>clinical.editor.state.selection.$from.parent.textContent)).toBe('/');
 });
}

test('menus, hidden insertion anchors and paragraph hints do not change page layout',async({page})=>{
 await open(page);await page.waitForFunction(()=>clinical.layout.stable);const before=await page.locator('.tiptap').boundingBox(),pages=await page.evaluate(()=>clinical.layout.pages);const heights=await page.locator('[data-insertion-point]').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().height));expect(heights.every(height=>height===0)).toBe(true);await expect(page.locator('.section-panel > details')).not.toHaveAttribute('open');await field(page,'patient.name').click();await expect(page.locator('.field-actions')).not.toHaveAttribute('open');await openInsert(page,'clinical');expect(await page.evaluate(()=>clinical.layout.pages)).toBe(pages);expect(await page.locator('.tiptap').boundingBox()).toEqual(before);await page.keyboard.press('Escape');
 await field(page,'patient.name').hover();await expect(page.locator('.context-insert')).toBeVisible();await page.locator('.context-insert').click();await expect(insertMenu(page)).toBeVisible();await page.keyboard.press('Escape');
});

for(const template of Object.keys(routes))test(`title presets translate and custom titles survive language and template changes: ${template}`,async({page})=>{
 await open(page,template);await field(page,'document.title').click();await page.keyboard.press('Alt+ArrowDown');const dropdown=page.getByRole('region',{name:'Document title',exact:true});await expect(dropdown.getByRole('combobox')).toHaveCount(0);await dropdown.locator('[data-choice-value="medicalSummary"]').check();await dropdown.getByRole('button',{name:'Apply selection',exact:true}).click();await expect(field(page,'document.title').locator('.field-content')).toHaveText('Medical Summary');expect(await pdfText(page)).toContain('Medical Summary');await page.getByLabel('Letter language',{exact:true}).selectOption('th');await expect(field(page,'document.title').locator('.field-content')).toHaveText('หนังสือสรุปประวัติการรักษา');
 await field(page,'document.title').click();await page.keyboard.press('Alt+ArrowDown');await dropdown.getByRole('radio',{name:'อื่น ๆ (ระบุเอง)',exact:true}).check();await dropdown.getByLabel('Custom document title').fill('Custom clinical title');await page.keyboard.press('Enter');expect(await page.evaluate(()=>clinical.payload().errors.some(error=>error.id==='document.title'))).toBe(false);expect(await pdfText(page)).toContain('Custom clinical title');await page.getByLabel('Letter language',{exact:true}).selectOption('en');await expect(field(page,'document.title').locator('.field-content')).toHaveText('Custom clinical title');await page.getByLabel('Document template',{exact:true}).selectOption(template==='medical'?'referral':'medical');await page.getByLabel('Document template',{exact:true}).selectOption(template);await expect(field(page,'document.title').locator('.field-content')).toHaveText('Custom clinical title');
});

test('formatting icons distinguish alignment and reflect the selected paragraph',async({page})=>{
 await open(page,'freeform');await page.keyboard.press('Escape');await prose(page);await page.keyboard.type('Formatted prose');const icons=await page.locator('[data-alignment] svg path').evaluateAll(paths=>paths.map(path=>path.getAttribute('d')));expect(new Set(icons).size).toBe(4);for(const alignment of ['center','right','justify','left']){await page.getByRole('button',{name:'Align '+alignment,exact:true}).click();await expect(page.getByRole('button',{name:'Align '+alignment,exact:true})).toHaveAttribute('aria-pressed','true');expect(await page.evaluate(()=>clinical.payload().payload.content.find(block=>Array.isArray(block.text)&&block.text.some(run=>run.text==='Formatted prose')).alignment)).toBe(alignment);}
});
