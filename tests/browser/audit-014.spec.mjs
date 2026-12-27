import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { sectionMenu, removeSection, restoreSection } from './section-helpers.mjs';

function snapshot(overrides = {}) {
  const results = overrides.results || [
    { id: 'lab-cd4-early', test: 'CD4', result: '185', unit: 'cells/mm3', date: '2020-06-15', report_group: 'Immunology' },
    { id: 'lab-cd4-early-pct', test: 'CD4%', result: '12', unit: '%', date: '2020-06-15', report_group: 'Immunology' },
    { id: 'lab-cd4-latest', test: 'CD4', result: '425', unit: 'cells/mm3', date: '2025-10-07', report_group: 'Immunology' },
    { id: 'lab-cd4-latest-pct', test: 'CD4%', result: '23', unit: '%', date: '2025-10-07', report_group: 'Immunology' },
    { id: 'lab-vl', test: 'HIV Viral Load', result: '<20', unit: 'copies/mL', date: '2025-10-07', report_group: 'Immunology' },
    { id: 'lab-cr', test: 'Creatinine', result: '0.9', unit: 'mg/dL', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-egfr', test: 'eGFR', result: '95', unit: 'mL/min/1.73m2', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-p', test: 'Phosphate', result: '3.2', unit: 'mg/dL', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-alt-1', test: 'ALT', result: '25', unit: 'U/L', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-alt-2', test: 'ALT', result: '40', unit: 'U/L', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-hbsag', test: 'HBsAg', result: 'Non-reactive', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-rpr', test: 'RPR', result: 'Reactive', date: '2025-10-07', titer_reference: '1:32', report_group: 'Immunology' },
  ];
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-25T10:30:00Z',
    patient: {
      hn: '1234/65-28', full_name: 'สมชาย ตัวอย่าง', salutation: 'MR.',
      identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'male',
      ...(overrides.patient || {}),
    },
    laboratory: {
      status: 'complete', scope: 'clinic_records', results,
      selected: {
        first_cd4: { value: '185', unit: 'cells/mm3', date: '2020-06-15', percentage: '12', percentage_date: '2020-06-15' },
        latest_cd4: { value: '425', unit: 'cells/mm3', date: '2025-10-07', percentage: '23', percentage_date: '2025-10-07' },
        latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2025-10-07' },
        creatinine: { value: '0.9', unit: 'mg/dL', date: '2025-10-07' },
        egfr: { value: '95', unit: 'mL/min/1.73m2', date: '2025-10-07' },
        phosphate: { value: '3.2', unit: 'mg/dL', date: '2025-10-07' },
        hbsag: { value: 'Non-reactive', date: '2025-10-07' },
        rpr: { value: 'Reactive', date: '2025-10-07' },
        ...(overrides.selected || {}),
      },
      groups: overrides.groups || [
        { name: 'Immunology', order: 0, ids: ['lab-cd4-early', 'lab-cd4-early-pct', 'lab-cd4-latest', 'lab-cd4-latest-pct', 'lab-vl', 'lab-rpr'] },
        { name: 'Chemistry', order: 1, ids: ['lab-cr', 'lab-egfr', 'lab-p', 'lab-alt-1', 'lab-alt-2', 'lab-hbsag'] },
      ],
      review_required: overrides.review_required || [],
    },
    medications: {
      status: 'complete',
      history: overrides.history || [
        { date: '2026-11-20', items: [{ name: 'SYNTHETIC MEDICATION', quantity: '30' }] },
        { date: '2026-10-01', items: [{ name: 'OLDER MEDICATION', quantity: '30' }] },
      ],
    },
  };
}

async function open(page, options = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: options.data || snapshot(options) }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
}

async function importByEnter(page, hn = '1234/65-28') {
  const input = page.getByLabel('Patient HN');
  await input.fill(hn);
  await input.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
}

test('authoritative PatientData selections populate editor fields, conflicts stay visible and PDF output keeps populated values', async ({ page }) => {
  const review = [{ field: 'alt', label: 'ALT', message: 'Multiple ALT results share the latest date.', ids: ['lab-alt-1', 'lab-alt-2'] }];
  await open(page, { review_required: review });
  await importByEnter(page);
  const values = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  expect(values['hiv.initialCD4'].value).toBe('185');
  expect(values['hiv.initialCD4Percent'].value).toBe('12');
  expect(values['hiv.initialCD4Date'].value).toBe('2020-06-15');
  expect(values['hiv.latestCD4'].value).toBe('425');
  expect(values['hiv.latestCD4Percent'].value).toBe('23');
  expect(values['hiv.latestVL'].value).toBe('<20');
  expect(values['hiv.latestVLUnit'].value).toBe('copies/mL');
  expect(values['lab.creatinine'].value).toBe('0.9');
  expect(values['lab.egfr'].value).toBe('95');
  expect(values['lab.phosphate'].value).toBe('3.2');
  expect(values['lab.hbsag'].value).toBe('Non-reactive');
  expect(values['rpr.result'].value).toBe('Reactive');
  expect(values['rpr.titer']).toBeUndefined();
  expect(values['lab.alt']).toBeUndefined();
  await page.evaluate(() => clinical.addSections(['hiv', 'rpr', 'labResults']));
  await expect(page.locator('.tiptap [data-field-id="hiv.initialCD4"] .field-content')).toHaveText('185');
  await expect(page.locator('.tiptap [data-field-id="hiv.initialCD4Date"] .field-content')).toHaveText('15 Jun 2020');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestCD4"] .field-content')).toHaveText('425');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');
  await expect(page.locator('.tiptap [data-field-id="lab.creatinine"] .field-content')).toHaveText('0.9');
  await expect(page.locator('.tiptap [data-field-id="lab.alt"] .field-content')).toHaveText('');
  await expect(page.locator('[data-patient-status]')).toContainText('1 laboratory result requires review');

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/laboratory result requires review/)).toHaveCount(1);
  await expect(dialog.getByText('Multiple ALT results share the latest date.')).toBeHidden();
  await dialog.locator('.reference-review summary').click();
  await expect(dialog.getByText('Multiple ALT results share the latest date.')).toBeVisible();
  await expect(dialog.locator('li[data-review="true"]')).toHaveCount(2);
  const viewport = page.viewportSize();
  const box = await dialog.boundingBox();
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(20);
  expect(box.width).toBeGreaterThan(700);
  expect(await dialog.locator('.patient-reference-results').evaluate(node => getComputedStyle(node).overflowY)).toBe('auto');
  const header = await dialog.locator('.dialog-header').evaluate(node => {
    const title = node.querySelector('h2').getBoundingClientRect();
    const close = node.querySelector('button').getBoundingClientRect();
    return { titleLeft: title.left, closeLeft: close.left };
  });
  expect(header.titleLeft).toBeLessThan(header.closeLeft);
  await dialog.getByRole('checkbox', { name: /CD4: 425 cells\/mm3.*Immunology/ }).check();
  await dialog.getByRole('checkbox', { name: /Creatinine: 0\.9 mg\/dL.*Chemistry/ }).check();
  await dialog.getByRole('button', { name: 'Insert table (2)', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const table = page.locator('.tiptap table');
  await expect(table.locator('th')).toHaveText(['Investigation', 'Result', 'Reference range', 'Date']);
  await expect(table).toContainText('Creatinine');
  await expect(table).toContainText('07 Oct 2025');
  await expect(table).toContainText('425 cells/mm3');
  await page.keyboard.insertText(' edited');
  const pdf = await page.evaluate(async () => {
    const payload = clinical.payload().payload;
    const text = JSON.stringify(payload.content);
    const blob = await PdfGenerator.generateBlob(payload);
    return { text, size: blob.size };
  });
  expect(pdf.size).toBeGreaterThan(10000);
  expect(pdf.text).toContain('425');
  expect(pdf.text).toContain('<20');
  expect(pdf.text).toContain('0.9');
  expect(pdf.text).toContain('Non-reactive');

  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirm patient identity' }).getByRole('button', { name: 'Apply patient data' }).click();
  await expect(table).toContainText('edited');
  await page.evaluate(() => {
    for (const [id, value] of Object.entries({ 'doctor.th': 'นพ. ทดสอบ', 'doctor.en': 'TEST DOCTOR', 'doctor.license': '12345' })) clinical.setValue(id, value);
  });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const downloaded = await downloadPromise;
  const extracted = execFileSync('pdftotext', ['-layout', '-', '-'], { input: await readFile(await downloaded.path()) }).toString();
  for (const expected of ['185', '425', '<20', '0.9', 'Non-reactive', 'Creatinine', '07 Oct 2025', 'edited']) expect(extracted).toContain(expected);
  expect(extracted).not.toContain('Section actions');
  await page.getByRole('button', { name: 'Table actions' }).click();
  await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(table).toContainText('Creatinine');
});

test('patient confirmation uses Enter to import, Escape and Cancel to cancel, and failed lookups use transient notifications without toolbar expansion', async ({ page }) => {
  let fail = false;
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => fail ? route.fulfill({ status: 409, json: { error: { code: 'IDENTITY_CONFLICT', message: 'Patient identity could not be verified.' } } }) : route.fulfill({ json: snapshot() }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();

  const toolbarHeight = async () => page.locator('#toolbar').evaluate(node => node.getBoundingClientRect().height);
  const baseline = await toolbarHeight();
  const heights = await page.evaluate(() => [...document.querySelectorAll('.editor-toolbar button, .editor-toolbar select')].filter(node => node.getBoundingClientRect().height > 0).map(node => Math.round(node.getBoundingClientRect().height)));
  expect(new Set(heights)).toEqual(new Set([36]));
  const mismatch = await page.evaluate(() => {
    const template = document.querySelector('[aria-label="Document template"]').getBoundingClientRect();
    const language = document.querySelector('[aria-label="Letter language"]').getBoundingClientRect();
    const brand = document.querySelector('.toolbar-brand').getBoundingClientRect();
    const zoom = document.querySelector('.zoom-controls input[type=range]').getBoundingClientRect();
    return { widthDiff: Math.abs(template.width - language.width), heightDiff: Math.abs(template.height - language.height), brandLeft: brand.left, templateLeft: template.left, zoom: zoom.width };
  });
  expect(mismatch.heightDiff).toBe(0);
  expect(mismatch.widthDiff).toBe(0);
  expect(mismatch.brandLeft).toBeLessThan(mismatch.templateLeft);
  expect(mismatch.zoom).toBeGreaterThanOrEqual(138);
  expect(mismatch.zoom).toBeLessThanOrEqual(182);
  await expect(page.locator('.editor-sidebar,.section-panel')).toHaveCount(0);

  const input = page.getByLabel('Patient HN');
  await input.fill('BAD');
  await input.press('Enter');
  await expect(page.locator('.toast')).toContainText('Invalid hospital number');
  await expect(page.locator('[data-patient-status]')).not.toContainText('Invalid hospital number');
  expect(await toolbarHeight()).toBe(baseline);
  await page.clock.fastForward(7100);
  await expect(page.locator('.toast')).toHaveCount(0);

  await input.fill('1234/65-28');
  await input.press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(page.locator('[data-patient-status]')).toContainText('cancelled');
  expect(await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values['patient.name'])).toBeUndefined();

  await input.press('Enter');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(confirm).toHaveCount(0);
  const name = page.locator('.tiptap [data-field-id="patient.name"] .field-content');
  await expect(name).toHaveText('สมชาย ตัวอย่าง');

  fail = true;
  const before = await page.evaluate(() => JSON.stringify(clinical.editor.state.doc.firstChild.attrs.values));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Patient lookup failed');
  await expect(page.locator('.toast')).toContainText('Previously imported information remains available');
  expect(await page.evaluate(() => document.activeElement?.closest('.toast'))).toBeNull();
  expect(await toolbarHeight()).toBe(baseline);
  await expect(page.locator('[data-patient-status]')).not.toContainText('identity');
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.state.doc.firstChild.attrs.values))).toBe(before);
  await expect(name).toHaveText('สมชาย ตัวอย่าง');
  await page.locator('.toast').getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(page.locator('.toast')).toHaveCount(0);

  fail = false;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(name).toHaveText('สมชาย ตัวอย่าง');
});

test('contextual section actions replace the sidebar, remain outside the document, and field placeholders stay concise', async ({ page }) => {
  await open(page);
  await page.evaluate(() => clinical.addSections(['hiv', 'syphilis']));
  await expect(page.locator('.editor-sidebar,.section-panel')).toHaveCount(0);
  const triggers = page.locator('.section-controls [data-section-control]');
  await expect(triggers.filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('[data-section-control="hiv"]')).toHaveCount(1);
  await expect(page.locator('[data-section-control="syphilis"]')).toHaveCount(1);
  for (const trigger of await triggers.all()) {
    expect(await trigger.evaluate(node => !!node.closest('.tiptap'))).toBe(false);
  }
  const workspace = await page.evaluate(() => {
    const canvas = document.querySelector('.canvas-scroll').getBoundingClientRect();
    const workspace = document.querySelector('.editor-workspace').getBoundingClientRect();
    return { diff: Math.abs(canvas.width - workspace.width), overflow: document.documentElement.scrollWidth <= innerWidth };
  });
  expect(workspace.diff).toBeLessThan(2);
  expect(workspace.overflow).toBe(true);

  const initial = page.locator('.tiptap [data-field-id="hiv.initialCD4"]');
  await expect(initial).toHaveAttribute('aria-label', 'First documented CD4 at our clinic');
  await expect(initial.locator('.field-content')).toHaveAttribute('data-label', 'First CD4');
  await expect(page.locator('.tiptap [data-field-id="hiv.initialCD4Date"] .field-content')).toHaveAttribute('data-label', 'Test date');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveAttribute('data-label', 'Viral load');
  expect(await initial.getAttribute('title')).toContain('First documented CD4 at our clinic');

  const menu = await sectionMenu(page, 'syphilis');
  await expect(menu.getByRole('button', { name: /^Move Up: Active Syphilis$/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: /^Move Down: Active Syphilis$/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: /^Convert to text: Active Syphilis$/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: /^Remove: Active Syphilis$/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.editor-dropdown')).toHaveCount(0);

  const beforeOrder = await page.locator('.tiptap [data-clinical-group="clinical"] > [data-section-id]').evaluateAll(nodes => nodes.map(node => node.dataset.sectionId));
  const up = await sectionMenu(page, 'syphilis');
  await up.getByRole('button', { name: /^Move Up: Active Syphilis$/ }).click();
  const afterOrder = await page.locator('.tiptap [data-clinical-group="clinical"] > [data-section-id]').evaluateAll(nodes => nodes.map(node => node.dataset.sectionId));
  expect(afterOrder.indexOf('syphilis')).toBeLessThan(beforeOrder.indexOf('syphilis'));
  await removeSection(page, 'hiv');
  await expect(page.locator('.tiptap [data-section-id="hiv"]')).toHaveCount(0);
  await restoreSection(page, 'hiv');
  await expect(page.locator('.tiptap [data-section-id="hiv"]')).toHaveCount(1);
  await page.evaluate(() => { clinical.setValue('hiv.initialCD4', '185'); clinical.setValue('hiv.initialCD4Date', '15/06/2020'); });
  const pdf = await page.evaluate(() => JSON.stringify(clinical.payload().payload.content));
  expect(pdf).not.toContain('Section actions');
  expect(pdf).toContain('First documented CD4 at our clinic');
});

test('reference windows share left-aligned headers, restore focus, preserve insertion position and support medication table editing/deletion', async ({ page }) => {
  await open(page);
  await importByEnter(page);
  await page.evaluate(() => clinical.addSections(['hiv', 'art']));
  await page.locator('.tiptap [data-field-id="hiv.latestVL"]').click();
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Medication History' });
  await expect(dialog).toBeVisible();
  const geometry = await dialog.evaluate(node => {
    const box = node.getBoundingClientRect();
    const title = node.querySelector('.dialog-header h2').getBoundingClientRect();
    const close = node.querySelector('.dialog-header button').getBoundingClientRect();
    return { width: box.width, centered: Math.abs(box.x + box.width / 2 - innerWidth / 2), titleLeft: title.left, closeLeft: close.left };
  });
  expect(geometry.width).toBeGreaterThan(700);
  expect(geometry.centered).toBeLessThan(20);
  expect(geometry.titleLeft).toBeLessThan(geometry.closeLeft);
  const dates = await dialog.locator('.patient-reference-results h3').allTextContents();
  expect(dates).toEqual(['20 Nov 2026', '01 Oct 2026']);
  await dialog.getByRole('checkbox', { name: /SYNTHETIC MEDICATION/ }).check();
  await dialog.getByRole('checkbox', { name: /OLDER MEDICATION/ }).check();
  await dialog.getByRole('button', { name: 'Insert table (2)', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  const table = page.locator('.tiptap table');
  await expect(table.locator('th')).toHaveText(['Medication', 'Directions', 'Quantity', 'Dispensing date']);
  await expect(table.locator('tr').nth(1)).toContainText('SYNTHETIC MEDICATION');
  await expect(table.locator('tr').nth(1)).toContainText('20 Nov 2026');
  await expect(table.locator('tr').last()).toContainText('OLDER MEDICATION');
  await expect(table.locator('tr').last()).toContainText('01 Oct 2026');
  expect(await page.evaluate(() => {
    let inHiv = false;
    clinical.editor.state.doc.descendants(node => { if (node.type.name === 'clinicalSection' && node.attrs.id === 'hiv') inHiv = true; });
    return inHiv;
  })).toBe(true);
  await table.locator('td').first().click();
  await page.getByRole('button', { name: 'Table actions' }).click();
  const tableMenu = page.getByRole('region', { name: 'Table', exact: true });
  await expect(tableMenu.getByRole('button', { name: 'Delete entire table', exact: true })).toBeEnabled();
  await tableMenu.getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(table).toContainText('SYNTHETIC MEDICATION');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(1);

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs).toBeVisible();
  await page.evaluate(() => document.querySelector('[data-patient-meds]').click());
  await expect(labs).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
});

test('toolbar wraps responsively without overflow at representative desktop and narrow viewports', async ({ page }) => {
  await open(page);
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: width === 1280 ? 720 : width === 1440 ? 900 : 1080 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const rows = await page.evaluate(() => {
      const tops = selector => [...document.querySelectorAll(selector)].filter(node => node.getBoundingClientRect().width > 0).map(node => Math.round(node.getBoundingClientRect().top));
      const spread = rows => Math.max(...rows) - Math.min(...rows);
      return { first: spread(tops('.main-left > *')), second: spread(tops('.format-tools > *, .main-actions > *')) };
    });
    // Audit 020 adds authorised labelled patient integration buttons; the first row may wrap at narrower desktop widths.
    if (width >= 1920) expect(rows.first).toBeLessThan(12);
    if (width >= 1440) expect(rows.second).toBeLessThan(12);
  }
  await page.setViewportSize({ width: 760, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('[aria-label="Templates"]')).toBeVisible();
  await expect(page.locator('.zoom-controls input[type=range]')).toBeVisible();
});
