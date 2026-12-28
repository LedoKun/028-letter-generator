import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { insertBlocks } from './insert-helpers.mjs';
import { removeSection } from './section-helpers.mjs';

const paths = { referral: '/referral/', medical: '/medical-certificate/', medication: '/certificate-medication-letter/', freeform: '/free-form-letter/' };
const FINANCIAL = ['ทั้งนี้ ขอความอนุเคราะห์พิจารณาให้ความช่วยเหลือผู้ป่วยด้านค่าใช้จ่ายในการรักษาหรือด้านสังคมสงเคราะห์ตามความเหมาะสม', 'Where appropriate, we also kindly request that your team consider any available financial assistance or social welfare support for this patient.'];
const CONTACT = ['หากท่านต้องการข้อมูลเพิ่มเติม กรุณาติดต่อศูนย์บริการสาธารณสุข 28 กรุงธนบุรี', 'Please contact Public Health Center 28 Krung Thon Buri should you require any further information.'];

async function open(page, { language = 'en', path: route = '/referral/', patient = false } = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(lang => localStorage.setItem('documentLanguage', lang), language);
  if (patient) await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.goto(route);
  if (patient) await expect(page.getByLabel('Patient HN')).toBeFocused();
  else await expect(page.locator('.tiptap')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
}

const pdfText = page => page.evaluate(() => {
  const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : !value || typeof value !== 'object' ? '' : (typeof value.text === 'string' ? value.text : flatten(value.text)) + flatten(value.stack) + flatten(value.ul) + flatten(value.ol);
  return flatten(clinical.payload().payload.content);
});
const activeFieldId = page => page.evaluate(() => {
  const { selection } = clinical.editor.state;
  for (let depth = selection.$from.depth; depth > 0; depth--) if (selection.$from.node(depth).type.name === 'field') return selection.$from.node(depth).attrs.id;
  return null;
});
const patientSnapshot = {
  schema_version: 1, status: 'complete', cached: false, identity_verified: true, retrieved_at: '2026-12-25T10:30:00Z',
  patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'female' },
  laboratory: { status: 'complete', scope: 'clinic_records', results: [], selected: {}, groups: [], review_required: [] },
  medications: { status: 'complete', history: [] },
};

test('initial startup focuses Patient HN without retrieval and Tab moves to the editable document title', async ({ page }) => {
  let lookups = 0;
  await page.route('**/api/v1/letter-data', route => { lookups++; return route.fulfill({ json: patientSnapshot }); });
  await open(page, { patient: true });
  const hn = page.getByLabel('Patient HN');
  await expect(hn).toBeFocused();
  await page.waitForTimeout(150);
  expect(lookups).toBe(0);
  await expect(page.locator('[data-patient-status]')).toHaveText('');
  await hn.press('Tab');
  const selected = await page.evaluate(() => {
    const { state, view } = clinical.editor, { selection } = state;
    let field = null;
    for (let depth = selection.$from.depth; depth > 0; depth--) if (selection.$from.node(depth).type.name === 'field') field = selection.$from.node(depth).attrs.id;
    return { editorFocused: document.activeElement === view.dom, field, text: state.doc.textBetween(selection.from, selection.to), parent: selection.$from.parent.type.name };
  });
  expect(selected).toEqual({ editorFocused: true, field: 'document.title', text: 'Referral Letter', parent: 'field' });
  await page.keyboard.insertText('Custom Referral Title');
  await page.keyboard.press('Tab');
  await expect(page.locator('.tiptap [data-field-id="document.title"] .field-content')).toHaveText('Custom Referral Title');
  expect(await activeFieldId(page)).toBe('document.addressee');
});

test('HN keyboard flow preserves toolbar access, focus stability and Template Mode', async ({ page }) => {
  await open(page, { patient: true });
  const hn = page.getByLabel('Patient HN');
  await expect(hn).toBeFocused();
  await hn.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Templates', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(hn).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await activeFieldId(page)).toBe('document.title');
  await page.keyboard.press('Shift+Tab');
  expect(await activeFieldId(page)).toBe('document.date');
  const controls = await page.evaluate(() => [...document.querySelectorAll('.patient-lookup button')].map(button => ({ name: button.textContent.trim(), tabIndex: button.tabIndex, disabled: button.disabled })));
  expect(controls.find(control => control.name === 'Fetch')).toMatchObject({ tabIndex: 0, disabled: false });
  for (const name of ['Refresh', 'Labs', 'Medications']) expect(controls.find(control => control.name === name)).toMatchObject({ tabIndex: 0, disabled: true });
  const toolbarControls = await page.evaluate(() => [...document.querySelectorAll('#toolbar button, #toolbar select, #toolbar input')].filter(node => !node.closest('[hidden]')).map(node => ({ label: node.getAttribute('aria-label') || node.textContent.trim(), tabIndex: node.tabIndex })));
  for (const control of toolbarControls) expect(control.tabIndex).toBeGreaterThanOrEqual(0);
  await page.locator('.tiptap [data-field-id="patient.name"]').click();
  await page.keyboard.insertText('TYPING');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.activeElement === clinical.editor.view.dom)).toBe(true);
  await expect(hn).not.toBeFocused();
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await expect(page.locator('.template-mode-status')).toContainText('Editing template:');
  await expect(page.getByLabel('Patient HN')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.locator('.tiptap')).toBeFocused();
  await expect(hn).not.toBeFocused();
});

test('Enter-to-confirm patient identity remains usable from the HN keyboard flow', async ({ page }) => {
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: patientSnapshot }));
  await open(page, { patient: true });
  const hn = page.getByLabel('Patient HN');
  await hn.fill('1234/65-28');
  await hn.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(page.locator('[data-patient-status]')).toContainText('cancelled');
  await hn.press('Enter');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(confirm).toHaveCount(0);
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC PATIENT');
  for (const name of ['Refresh', 'Labs', 'Medications']) await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
});

for (const language of ['th', 'en']) {
  test(`OI prophylaxis free-form medication supports typing, Enter bullets, removal and Undo/Redo: ${language}`, async ({ page }) => {
    await open(page, { language });
    await page.evaluate(() => clinical.addSections(['hiv']));
    await insertBlocks(page, ['oi'], 'hiv.optional');
    const oi = page.locator('.tiptap [data-section-id="hiv"] [data-section-id="oi"]');
    await expect(oi).toHaveCount(1);
    const medication = oi.locator('ul ul > li > p').first();
    await expect(medication).toHaveText('TMP/SMX 80/400 mg');
    await expect(oi.locator('[data-field-id]')).toHaveCount(0);
    await medication.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' 2 tabs oral OD');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Fluconazole 400 mg 1 tab oral weekly');
    await expect(oi.locator('ul ul > li')).toHaveCount(2);
    await expect(oi.locator('ul ul > li').nth(0)).toContainText('TMP/SMX 80/400 mg 2 tabs oral OD');
    await expect(oi.locator('ul ul > li').nth(1)).toContainText('Fluconazole 400 mg 1 tab oral weekly');
    const text = await pdfText(page);
    expect(text).toContain(language === 'th' ? 'ยาป้องกันการติดเชื้อฉวยโอกาส (OI prophylaxis)' : 'Opportunistic infection prophylaxis');
    expect(text).toContain('TMP/SMX 80/400 mg 2 tabs oral OD');
    expect(text).toContain('Fluconazole 400 mg 1 tab oral weekly');
    expect(text).not.toMatch(/TMX\/SMP/);
    await removeSection(page, 'oi');
    await expect(page.locator('.tiptap [data-section-id="oi"]')).toHaveCount(0);
    await expect(page.locator('.tiptap [data-insertion-point="hiv.optional"] > button')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Templates', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.tiptap [data-section-id="oi"]')).toHaveCount(1);
    await expect(page.locator('.tiptap [data-section-id="oi"]')).toContainText('Fluconazole 400 mg 1 tab oral weekly');
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(page.locator('.tiptap [data-section-id="oi"]')).toHaveCount(0);
    await insertBlocks(page, ['oi'], 'hiv.optional');
    await expect(page.locator('.tiptap [data-section-id="oi"] ul ul > li').nth(0)).toContainText('TMP/SMX 80/400 mg 2 tabs oral OD');
    await expect(page.locator('.tiptap [data-section-id="oi"] ul ul > li').nth(1)).toContainText('Fluconazole 400 mg 1 tab oral weekly');
  });

  test(`closing paragraph spacing and combined financial-assistance paragraph: ${language}`, async ({ page }) => {
    const index = language === 'th' ? 0 : 1, combined = `${FINANCIAL[index]} ${CONTACT[index]}`;
    await open(page, { language });
    const contact = page.locator('.tiptap p[role="closing"]');
    await expect(contact).toBeVisible();
    await expect(contact).toHaveText(CONTACT[index]);
    expect(await contact.evaluate(node => getComputedStyle(node).marginTop)).toBe('0px');
    const findPdfBlock = sentence => page.evaluate(sentence => {
      const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : !value || typeof value !== 'object' ? '' : (typeof value.text === 'string' ? value.text : flatten(value.text)) + flatten(value.stack) + flatten(value.ul) + flatten(value.ol);
      return clinical.payload().payload.content.find(block => flatten(block.text || []).includes(sentence));
    }, sentence);
    const contactBlock = await findPdfBlock(CONTACT[index]);
    expect(contactBlock.margin[1]).toBe(0);
    expect((await pdfText(page)).split(CONTACT[index]).length - 1).toBe(1);
    await page.evaluate(() => clinical.addSections(['admission', 'financial']));
    await page.waitForFunction(() => clinical.layout.stable);
    const financial = page.locator('.tiptap [data-section-id="financial"]');
    await expect(financial).toHaveCount(1);
    await expect(financial.locator('p')).toHaveCount(1);
    await expect(financial.locator('p')).toHaveText(combined);
    await expect(contact).toBeHidden();
    const combinedBlock = await findPdfBlock(combined);
    expect(combinedBlock.margin[1]).toBe(8);
    const withFinancial = await pdfText(page);
    expect(withFinancial.split(CONTACT[index]).length - 1).toBe(1);
    expect(withFinancial.split(FINANCIAL[index]).length - 1).toBe(1);
    expect(withFinancial).toMatch(language === 'th' ? /จึงเรียนมาเพื่อโปรดพิจารณา/ : /consider admitting this patient/);
    await removeSection(page, 'financial');
    await expect(financial).toHaveCount(0);
    await expect(contact).toBeVisible();
    await expect(contact).toHaveText(CONTACT[index]);
    const afterRemoval = await pdfText(page);
    expect(afterRemoval.split(CONTACT[index]).length - 1).toBe(1);
    expect(afterRemoval).not.toContain(FINANCIAL[index]);
    expect(afterRemoval).toMatch(language === 'th' ? /จึงเรียนมาเพื่อโปรดพิจารณา/ : /consider admitting this patient/);
  });

  for (const template of ['referral', 'medical', 'medication', 'freeform']) {
    test(`closing paragraph spacing across template ${template}/${language}`, async ({ page }) => {
      await open(page, { language, path: paths[template] });
      const contact = page.locator('.tiptap p[role="closing"]');
      if (template === 'medical') {
        await expect(contact).toHaveCount(0);
        expect(await pdfText(page)).not.toContain(CONTACT[language === 'th' ? 0 : 1]);
        return;
      }
      await expect(contact).toBeVisible();
      expect(await contact.evaluate(node => getComputedStyle(node).marginTop)).toBe('0px');
      const contactMargin = await page.evaluate(sentence => {
        const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : !value || typeof value !== 'object' ? '' : (typeof value.text === 'string' ? value.text : flatten(value.text)) + flatten(value.stack) + flatten(value.ul) + flatten(value.ol);
        const block = clinical.payload().payload.content.find(item => flatten(item.text || []).includes(sentence));
        return block?.margin || null;
      }, CONTACT[language === 'th' ? 0 : 1]);
      expect(contactMargin?.[1]).toBe(0);
      expect((await pdfText(page)).split(CONTACT[language === 'th' ? 0 : 1]).length - 1).toBe(1);
    });
  }

  test(`HCV Referral Letter preset is built-in, keeps four document types and saves as an independent custom template: ${language}`, async ({ page }, testInfo) => {
    const index = language === 'th' ? 0 : 1, combined = `${FINANCIAL[index]} ${CONTACT[index]}`;
    const hcvPurpose = language === 'th' ? 'การดูแลรักษาการติดเชื้อ HCV' : 'HCV care and treatment';
    const ordinaryPurpose = language === 'th' ? 'รับการรักษาต่อเนื่อง' : 'continued medical care';
    await open(page, { language });
    const selector = page.getByLabel('Document template');
    const purpose = page.locator('.tiptap [data-field-id="referral.purposes"]');
    const financial = page.locator('.tiptap [data-section-id="financial"]');
    await expect(selector.locator('option')).toHaveCount(4);
    expect(await selector.locator('option').allTextContents()).toEqual(['Medical Referral Letter', 'Medical Certificate', 'Medication Certificate for Travel', 'Free-form / Custom Letter']);
    await expect(purpose.locator('.field-content')).toHaveText(ordinaryPurpose);
    await expect(financial).toHaveCount(0);
    await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    const menu = page.locator('.editor-dropdown');
    const preset = menu.locator('[data-template-preset="hcv"]');
    await expect(menu.getByRole('button', { name: 'HCV Referral Letter', exact: true })).toHaveCount(1);
    await expect(preset).toBeVisible();
    await preset.getByRole('button', { name: 'HCV Referral Letter', exact: true }).click();
    await page.waitForFunction(() => clinical.layout.stable);
    await expect(page.locator('.templates-trigger')).toContainText('HCV Referral Letter');
    expect(await selector.inputValue()).toBe('referral');
    await expect(purpose.locator('.field-content')).toHaveText(hcvPurpose);
    await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toHaveCount(1);
    await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toContainText('HCV Co-infection');
    await expect(page.locator('.tiptap [data-section-id="financial"]')).toHaveCount(1);
    await expect(page.locator('.tiptap [data-section-id="financial"] p')).toHaveText(combined);
    await expect(page.locator('.tiptap p[role="closing"]')).toBeHidden();
    await expect(page.locator('.tiptap [data-field-id^="hcv"]')).toHaveCount(0);
    await expect(page.locator('.tiptap h1 .field-content')).toHaveText(language === 'th' ? 'บันทึกข้อความ' : 'Referral Letter');
    const text = await pdfText(page);
    expect(text.split('HCV Co-infection').length - 1).toBe(1);
    expect(text.split(FINANCIAL[index]).length - 1).toBe(1);
    expect(text.split(CONTACT[index]).length - 1).toBe(1);
    expect(text).toContain(combined);
    expect(text).toContain(hcvPurpose);
    await page.evaluate(() => {
      for (const [id, value] of Object.entries({ 'patient.name': 'SYNTHETIC PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.th': 'นพ. ทดสอบ', 'doctor.license': '12345' })) clinical.setValue(id, value);
    });
    await page.waitForFunction(() => clinical.layout.stable);
    await page.locator('.tiptap').screenshot({ path: testInfo.outputPath(`hcv-referral-${language}.png`) });
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
    const pdf = testInfo.outputPath(`hcv-referral-${language}.pdf`);
    await (await downloadPromise).saveAs(pdf);
    const exported = execFileSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' }).replace(/\s+/g, '');
    expect(exported).toContain(hcvPurpose.replace(/\s+/g, ''));
    expect(exported).toContain(combined.replace(/\s+/g, ''));
    for (const phrase of ['HCV Co-infection', FINANCIAL[index], CONTACT[index]]) {
      expect(exported.split(phrase.replace(/\s+/g, '')).length - 1).toBe(1);
    }
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    const activePreset = menu.locator('[data-template-preset="hcv"]');
    await expect(activePreset).toHaveClass(/is-active/);
    await activePreset.getByRole('button', { name: 'Edit Template', exact: true }).click();
    await expect(page.locator('.template-mode-status')).toContainText('Editing template: HCV Referral Letter');
    await page.evaluate(() => {
      const editor = clinical.editor;
      let position = null;
      editor.state.doc.descendants((node, pos) => { if (node.type.name === 'clinicalSection' && node.attrs.id === 'hcvActive' && position === null) position = pos + node.nodeSize - 1; });
      editor.commands.insertContentAt(position, { type: 'paragraph', content: [{ type: 'text', text: 'CUSTOM HCV TEMPLATE NOTE' }] });
    });
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await page.getByLabel('Template name').fill('HCV Referral Letter');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Save as new', exact: true }).click();
    await expect(page.locator('.templates-trigger')).toContainText('HCV Referral Letter');
    const stored = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('clinical-document-templates', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      const all = await new Promise((resolve, reject) => { const transaction = db.transaction('definitions', 'readonly'), query = transaction.objectStore('definitions').getAll(); query.onsuccess = () => resolve(query.result); query.onerror = () => reject(query.error); });
      db.close();
      return all.map(record => ({ id: record.id, name: record.name, documentType: record.documentType, language: record.language }));
    });
    const custom = stored.filter(record => record.name === 'HCV Referral Letter');
    expect(custom).toHaveLength(1);
    expect(custom[0].documentType).toBe('referral');
    expect(custom[0].language).toBe(language);
    expect(custom[0].id).not.toMatch(/^preset-/);
    await expect(page.locator('.tiptap')).toContainText('CUSTOM HCV TEMPLATE NOTE');
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await expect(menu.locator('[data-template-preset="hcv"]')).toBeVisible();
    await expect(menu.locator(`[data-template-id="${custom[0].id}"]`)).toContainText('HCV Referral Letter');
    await page.locator(`[data-template-id="${custom[0].id}"]`).getByRole('button', { name: 'HCV Referral Letter', exact: true }).click();
    await expect(page.locator('.tiptap')).toContainText('CUSTOM HCV TEMPLATE NOTE');
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await menu.locator('[data-template-preset="hcv"]').getByRole('button', { name: 'HCV Referral Letter', exact: true }).click();
    await page.waitForFunction(() => clinical.layout.stable);
    await expect(page.locator('.tiptap')).not.toContainText('CUSTOM HCV TEMPLATE NOTE');
    await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toHaveCount(1);
    await expect(financial).toHaveCount(1);
    await removeSection(page, 'financial');
    await purpose.click();
    await expect(page.locator('[data-choice-value="hcvCareTreatment"]')).toBeChecked();
    await page.locator('[data-choice-value="hcvCareTreatment"]').uncheck();
    await page.locator('[data-choice-value="continuedCare"]').check();
    await page.getByRole('button', { name: 'Apply selection', exact: true }).click();
    await expect(purpose.locator('.field-content')).toHaveText(ordinaryPurpose);
    await expect(financial).toHaveCount(0);
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await preset.getByRole('button', { name: 'HCV Referral Letter', exact: true }).click();
    await expect(purpose.locator('.field-content')).toHaveText(ordinaryPurpose);
    await expect(financial).toHaveCount(0);

    await page.reload();
    await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await expect(menu.locator(`[data-template-id="${custom[0].id}"]`)).toContainText('HCV Referral Letter');
    await preset.getByRole('button', { name: 'HCV Referral Letter', exact: true }).click();
    await expect(purpose.locator('.field-content')).toHaveText(hcvPurpose);
    await expect(financial.locator('p')).toHaveText(combined);
  });
}

test('legacy custom-template oi.details field loads as editable plain text and preserves entered directions', async ({ page }) => {
  await open(page);
  await page.evaluate(() => clinical.addSections(['hiv']));
  await page.evaluate(async () => {
    const content = structuredClone(clinical.editor.getJSON().content.slice(1));
    let hiv;
    const walk = node => { if (node.type === 'clinicalSection' && node.attrs?.id === 'hiv') hiv = node; (node.content || []).forEach(walk); };
    walk({ content });
    const legacy = {
      type: 'clinicalSection', attrs: { id: 'oi' },
      content: [{
        type: 'bulletList', content: [{
          type: 'listItem', attrs: {}, content: [
            { type: 'paragraph', attrs: {}, content: [{ type: 'text', text: 'Opportunistic infection prophylaxis', marks: [{ type: 'bold' }] }] },
            { type: 'bulletList', content: [{ type: 'listItem', attrs: {}, content: [{ type: 'paragraph', attrs: {}, content: [{ type: 'phrase', attrs: { guard: ['oi.details'], condition: null, printCondition: null }, content: [{ type: 'field', attrs: { id: 'oi.details' }, content: [{ type: 'text', text: 'TMP/SMX 80/400 mg 2 tabs oral OD', marks: [{ type: 'bold' }] }] }] }] }] }] },
          ],
        }],
      }],
    };
    const index = hiv.content.findIndex(node => node.type === 'insertionPoint' && node.attrs?.id === 'hiv.optional');
    hiv.content.splice(index, 0, legacy);
    const strip = node => { if (node.type === 'field') { if (node.attrs?.id !== 'oi.details') node.content = []; return; } (node.content || []).forEach(strip); };
    content.forEach(strip);
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('clinical-document-templates', 1); request.onupgradeneeded = () => request.result.createObjectStore('definitions', { keyPath: 'id' }); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('definitions', 'readwrite');
      transaction.objectStore('definitions').put({ schemaVersion: 1, id: 'legacy-oi-1', name: 'Legacy OI Template', documentType: 'referral', language: 'en', document: { type: 'doc', content } });
      transaction.oncomplete = resolve; transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
  await page.reload();
  await expect(page.locator('.tiptap')).toBeFocused();
  await page.waitForFunction(() => clinical.layout.stable);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  const menu = page.locator('.editor-dropdown');
  const item = menu.locator('[data-template-id="legacy-oi-1"]');
  await expect(item).toContainText('Legacy OI Template');
  await item.getByRole('button', { name: 'Legacy OI Template', exact: true }).click();
  await page.waitForFunction(() => clinical.layout.stable);
  await expect(page.locator('.tiptap')).toBeFocused();
  await expect(page.locator('.tiptap [data-section-id="oi"]')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-field-id="oi.details"]')).toHaveCount(0);
  const medication = page.locator('.tiptap [data-section-id="oi"] ul ul > li > p').first();
  await expect(medication).toHaveText('TMP/SMX 80/400 mg 2 tabs oral OD');
  await medication.click();
  await page.keyboard.press('End');
  await expect.poll(() => page.evaluate(() => document.activeElement === clinical.editor.view.dom && clinical.editor.state.selection.$from.parentOffset >= 32)).toBe(true);
  await page.keyboard.insertText(' extra');
  await expect(medication).toHaveText('TMP/SMX 80/400 mg 2 tabs oral OD extra');
  expect(await pdfText(page)).toContain('TMP/SMX 80/400 mg 2 tabs oral OD extra');
  const preserved = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('clinical-document-templates', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const all = await new Promise((resolve, reject) => { const transaction = db.transaction('definitions', 'readonly'), query = transaction.objectStore('definitions').getAll(); query.onsuccess = () => resolve(query.result); query.onerror = () => reject(query.error); });
    db.close();
    return all.some(record => record.id === 'legacy-oi-1');
  });
  expect(preserved).toBe(true);
});

function parsePpm(buffer) {
  const match = buffer.toString('ascii', 0, 64).match(/^P6\s+(\d+)\s+(\d+)\s+255\s/);
  if (!match) throw new Error('Unexpected PPM header');
  return { width: Number(match[1]), height: Number(match[2]), data: buffer.subarray(match[0].length) };
}
function analyzePdfPage(file, pageIndex, dpi = 144) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'audit-018-pdf-'));
  try {
    const prefix = path.join(dir, 'page');
    execFileSync('pdftoppm', ['-r', String(dpi), '-f', String(pageIndex), '-singlefile', file, prefix]);
    const image = parsePpm(readFileSync(prefix + '.ppm'));
    const { width, height, data } = image;
    const xStart = Math.floor(13.5 * dpi / 25.4), xEnd = Math.ceil(196.5 * dpi / 25.4);
    const isGrayLine = (x, y) => { const offset = (y * width + x) * 3, r = data[offset], g = data[offset + 1], b = data[offset + 2]; return (r + g + b) / 3 < 200 && Math.max(r, g, b) - Math.min(r, g, b) < 20; };
    const isContent = (x, y) => { const offset = (y * width + x) * 3; return (data[offset] + data[offset + 1] + data[offset + 2]) / 3 < 210; };
    const lineRows = [];
    for (let y = 0; y < height; y++) {
      let dark = 0, samples = 0;
      for (let x = xStart; x < xEnd; x += 3) { samples++; if (isGrayLine(x, y)) dark++; }
      if (dark / samples > 0.85) lineRows.push(y);
    }
    const groups = [];
    for (const y of lineRows) { if (groups.length && y === groups[groups.length - 1][groups[groups.length - 1].length - 1] + 1) groups[groups.length - 1].push(y); else groups.push([y]); }
    const center = group => (group[0] + group[group.length - 1] + 1) / 2;
    const headerLine = groups.find(group => center(group) < height * 0.2);
    const footerLine = groups.find(group => center(group) > height * 0.8);
    if (!headerLine || !footerLine) throw new Error(`Separator lines not found on page ${pageIndex}`);
    let lowestContent = -1;
    for (let y = footerLine[0] - 2; y > headerLine[headerLine.length - 1] + 2; y--) {
      let dark = false;
      for (let x = xStart; x < xEnd; x += 2) if (isContent(x, y)) { dark = true; break; }
      if (dark) { lowestContent = y; break; }
    }
    const pt = px => px * 72 / dpi;
    const bodyTop = 34 * 72 / 25.4, bodyBottom = height * 72 / dpi - 37 * 72 / 25.4;
    return {
      widthPt: width * 72 / dpi, heightPt: height * 72 / dpi,
      headerLineTop: pt(headerLine[0]), headerLineBottom: pt(headerLine[headerLine.length - 1] + 1),
      footerLineTop: pt(footerLine[0]), footerLineBottom: pt(footerLine[footerLine.length - 1] + 1),
      lowestContentBottom: lowestContent >= 0 ? pt(lowestContent + 1) : null,
      bodyTop, bodyBottom,
      headerClearance: bodyTop - pt(headerLine[headerLine.length - 1] + 1),
      footerClearance: pt(footerLine[0]) - (height * 72 / dpi - 37 * 72 / 25.4),
      boundaryGap: lowestContent >= 0 ? pt(footerLine[0]) - pt(lowestContent + 1) : null,
    };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
async function savePdf(page, dir, name) {
  const bytes = await page.evaluate(async () => [...new Uint8Array(await (await PdfGenerator.generateBlob(clinical.payload().payload)).arrayBuffer())]);
  const file = path.join(dir, `${name}.pdf`);
  writeFileSync(file, Buffer.from(bytes));
  return file;
}
async function insertSyntheticTable(page, headers, rows) {
  await page.evaluate(({ headers, rows }) => {
    const { editor } = clinical;
    const widths = [224, 190, 156, 108];
    const cell = (value, column, type = 'tableCell') => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: [widths[column]] }, content: [{ type: 'paragraph', content: value ? [{ type: 'text', text: String(value) }] : [] }] });
    const row = (values, header = false) => values.map((value, index) => cell(value, index, header ? 'tableHeader' : 'tableCell'));
    const table = editor.schema.nodeFromJSON({ type: 'table', content: [row(headers, true), ...rows.map(values => row(values))].map(content => ({ type: 'tableRow', content })) });
    const paragraph = text => editor.schema.nodes.paragraph.create(null, text ? [editor.schema.text(text)] : []);
    let position = null;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') position = pos + node.nodeSize - 1; });
    editor.view.dispatch(editor.state.tr.insert(position, [paragraph('Synthetic clinical document for table layout verification.'), table, paragraph('END OF SYNTHETIC DOCUMENT')]));
  }, { headers, rows });
  await page.waitForFunction(() => clinical.layout.stable);
}

test('PDF body-to-footer clearance matches header clearance for short, long, multipage table and signature documents', async ({ page, context }) => {
  test.setTimeout(240000);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'audit-018-pdfs-'));
  try {
    const scenarios = [
      { name: 'short-referral', route: '/referral/', setup: async p => { await p.evaluate(() => { for (const [id, value] of Object.entries({ 'document.date': '10/10/2026', 'patient.name': 'FICTIONAL PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.license': '12345' })) clinical.setValue(id, value); }); } },
      { name: 'long-text-freeform', route: '/free-form-letter/', setup: async p => { await p.evaluate(() => { clinical.setValue('document.title', 'Long Synthetic Letter'); clinical.setValue('document.addressee', 'Test recipient'); const editor = clinical.editor; let position = null; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') position = pos + 1; }); editor.commands.insertContentAt(position, { type: 'paragraph', content: [{ type: 'text', text: Array.from({ length: 90 }, (_, index) => `Fictional clinical narrative line ${index + 1} for PDF layout verification.`).join('\n') }] }); }); } },
      { name: 'multipage-lab-table', route: '/free-form-letter/', setup: async p => { await p.evaluate(() => { clinical.setValue('document.title', 'Synthetic Laboratory Results'); clinical.setValue('document.addressee', 'Test recipient'); }); await insertSyntheticTable(p, ['Investigation', 'Result', 'Reference range', 'Date'], Array.from({ length: 45 }, (_, index) => [`Sputum AFB and Mycobacterium tuberculosis culture sample ${index + 1} with a long investigation name`, `Positive ${index + 1} with a long qualitative result string`, `Negative / Not detected / 0.60–1.20 mg/dL range ${index + 1}`, `07 Oct 2025`])); } },
      { name: 'multipage-medication-table', route: '/free-form-letter/', setup: async p => { await p.evaluate(() => { clinical.setValue('document.title', 'Synthetic Medication History'); clinical.setValue('document.addressee', 'Test recipient'); }); await insertSyntheticTable(p, ['Medication', 'Directions', 'Quantity', 'Dispensing date'], Array.from({ length: 35 }, (_, index) => [`SYNTHETIC MEDICATION ${index + 1}`, `Take ${index + 1} tablet orally once daily with a long clinician direction that wraps naturally`, `${index + 1}`, `07 Oct 2025`])); } },
      { name: 'boundary-table-signature', route: '/free-form-letter/', setup: async p => { await p.evaluate(() => { clinical.setValue('document.title', 'Boundary Table Letter'); clinical.setValue('document.addressee', 'Test recipient'); clinical.setValue('doctor.en', 'TEST DOCTOR'); clinical.setValue('doctor.license', '12345'); const editor = clinical.editor; let position = null; editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') position = pos + 1; }); editor.commands.insertContentAt(position, { type: 'paragraph', content: [{ type: 'text', text: Array.from({ length: 22 }, (_, index) => `Fictional preceding line ${index + 1} before the boundary table.`).join('\n') }] }); }); await insertSyntheticTable(p, ['Investigation', 'Result', 'Reference range', 'Date'], Array.from({ length: 18 }, (_, index) => [`Boundary investigation ${index + 1}`, `Result ${index + 1}`, `Reference range ${index + 1}`, `07 Oct 2025`])); } },
    ];
    for (const scenario of scenarios) {
      const contextPage = await context.newPage();
      try {
        await contextPage.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
        await contextPage.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
        await contextPage.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: false } }));
        await contextPage.goto(scenario.route);
        await contextPage.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
        await scenario.setup(contextPage);
        await contextPage.waitForFunction(() => clinical.layout.stable);
        const file = await savePdf(contextPage, dir, scenario.name);
        const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
        expect(info).toMatch(/595\.28 x 841\.89 pts/);
        const pages = Number(info.match(/Pages:\s+(\d+)/)[1]);
        expect(pages).toBeGreaterThanOrEqual(1);
        if (scenario.name.startsWith('multipage-')) expect(pages).toBeGreaterThan(1);
        const extracted = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
        expect(extracted).toContain('Valid only with an official stamp');
        expect(extracted).toContain('10 ต.ค. 2569 (10 Oct 2026)');
        expect(extracted).toContain('โทร / Tel');
        expect(extracted).toContain('Yours faithfully');
        for (let pageIndex = 1; pageIndex <= pages; pageIndex++) {
          const metrics = analyzePdfPage(file, pageIndex);
          expect(metrics.headerLineTop).toBeGreaterThan(74);
          expect(metrics.headerLineTop).toBeLessThan(80);
          expect(metrics.footerLineTop).toBeGreaterThan(754);
          expect(metrics.footerLineTop).toBeLessThan(760);
          expect(Math.abs(metrics.headerClearance - metrics.footerClearance), `${scenario.name} page ${pageIndex}`).toBeLessThanOrEqual(2);
          expect(metrics.lowestContentBottom, `${scenario.name} page ${pageIndex}: content crosses the reserved footer clearance`).toBeLessThanOrEqual(metrics.bodyBottom + 1);
          if (metrics.lowestContentBottom !== null) expect(metrics.boundaryGap, `${scenario.name} page ${pageIndex}: content touches the footer separator`).toBeGreaterThanOrEqual(17.5);
        }
        const normalized = extracted.replace(/\s+/g, ' ');
        if (scenario.name === 'multipage-lab-table') {
          const perPage = Array.from({ length: pages }, (_, index) => execFileSync('pdftotext', ['-f', String(index + 1), '-l', String(index + 1), '-layout', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' '));
          expect(perPage.filter(text => text.includes('Investigation') && text.includes('Reference range')).length).toBeGreaterThanOrEqual(2);
          expect(normalized.match(/\bsample 45\b/g)?.length).toBe(1);
          expect(normalized.match(/\bsample 1\b/g)?.length).toBe(1);
        }
        if (scenario.name === 'multipage-medication-table') {
          const perPage = Array.from({ length: pages }, (_, index) => execFileSync('pdftotext', ['-f', String(index + 1), '-l', String(index + 1), '-layout', file, '-'], { encoding: 'utf8' }).replace(/\s+/g, ' '));
          expect(perPage.filter(text => text.includes('Medication') && text.includes('Directions') && text.includes('Dispensing date')).length).toBeGreaterThanOrEqual(2);
          expect(normalized.match(/\bSYNTHETIC MEDICATION 35\b/g)?.length).toBe(1);
        }
      } finally { await contextPage.close(); }
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
