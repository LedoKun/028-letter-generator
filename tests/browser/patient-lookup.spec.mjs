import { expect, test } from '@playwright/test';

function snapshot(hn, full_name, extra = {}) {
  const results = [
    { id: 'lab-vl', test: 'HIV Viral Load', result: extra.latestVL || '<20', unit: 'copies/mL', date: '2026-11-20' },
    ...(extra.results || []),
  ];
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-25T10:30:00Z',
    patient: { hn, full_name, identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'female', ...extra.patient },
    laboratory: {
      status: 'complete', scope: 'clinic_records', results,
      selected: {
        latest_viral_load: { value: extra.latestVL || '<20', unit: 'copies/mL', date: '2026-11-20' },
        ...(extra.selected || {}),
      },
      groups: extra.groups || [{ name: '', order: 0, ids: results.map(item => item.id) }],
      review_required: extra.review_required || [],
    },
    medications: { status: 'complete', history: [
      { date: '2026-11-20', items: [{ name: 'SYNTHETIC MEDICATION', quantity: '30' }] },
      ...(extra.history || []),
    ] },
  };
}

async function open(page) {
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
}

async function importPatient(page, hn, label = 'Import patient') {
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  const input = page.getByLabel('Patient HN');
  await input.fill(hn);
  await input.press('Enter');
  await confirm.getByRole('button', { name: label }).click();
}

test('verified patient import confirms identity, preserves edits on Refresh and resets history on replacement', async ({ page }) => {
  const calls = [];
  await page.route('**/api/v1/letter-data', route => {
    const data = route.request().postDataJSON();
    calls.push(data);
    return route.fulfill({ json: snapshot(data.hn, data.hn === '1234/65-28' ? 'SYNTHETIC ALPHA' : 'SYNTHETIC BRAVO') });
  });
  page.on('dialog', dialog => dialog.accept());
  await open(page);
  const name = page.locator('.tiptap [data-field-id="patient.name"] .field-content');
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  const hn = page.getByLabel('Patient HN');
  await hn.fill('1234/65-28');
  await hn.press('Enter');
  await expect(confirm).toContainText('SYNTHETIC ALPHA');
  await expect(name).not.toContainText('SYNTHETIC ALPHA');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(name).toHaveText('SYNTHETIC ALPHA');
  await expect(page.locator('.tiptap [data-field-id="patient.identificationNumber"] .field-content')).toHaveText('001-AA');

  await page.evaluate(() => clinical.addSections(['hiv']));
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVLUnit"] .field-content')).toHaveText('copies/mL');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVLDate"] .field-content')).toHaveText('20 Nov 2026');

  const beforeReference = await page.evaluate(() => clinical.editor.getJSON());
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const medDialog = page.getByRole('dialog', { name: 'Medication History' });
  await expect(medDialog).toContainText('SYNTHETIC MEDICATION');
  expect(await page.evaluate(() => clinical.editor.getJSON())).toEqual(beforeReference);
  await expect(medDialog.getByRole('button', { name: 'Insert table (0)', exact: true })).toBeDisabled();
  await medDialog.getByRole('checkbox', { name: /SYNTHETIC MEDICATION/ }).check();
  await expect(medDialog.getByRole('button', { name: 'Insert table (1)', exact: true })).toBeEnabled();
  await medDialog.getByRole('button', { name: 'Close', exact: true }).click();

  await page.evaluate(() => clinical.setValue('patient.name', 'MANUALLY EDITED ALPHA'));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(name).toHaveText('MANUALLY EDITED ALPHA');
  expect(calls[1]).toMatchObject({ hn: '1234/65-28', force_refresh: true });

  await hn.fill('5678/65-28');
  await page.getByRole('button', { name: 'Fetch', exact: true }).click();
  await expect(confirm).toContainText('clears the current documents');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(name).toHaveText('SYNTHETIC BRAVO');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveText('SYNTHETIC BRAVO');
  expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toMatch(/SYNTHETIC|MANUALLY EDITED|001-AA/);
  await page.getByRole('button', { name: 'Clear Form' }).click();
  await expect(name).not.toContainText('SYNTHETIC');
  await expect(hn).toHaveValue('');
});

test('complete labs import with warnings for missing medication records, including on refresh', async ({ page }) => {
  let medicationStatus = 'partial';
  await page.route('**/api/v1/letter-data', route => {
    const result = snapshot('1234/65-28', 'SYNTHETIC ALPHA');
    result.status = medicationStatus === 'complete' ? 'complete' : 'partial';
    result.medications.status = medicationStatus;
    if (medicationStatus === 'unavailable') result.medications.history = [];
    return route.fulfill({ json: result });
  });
  await open(page);
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  const medicationDialog = page.getByRole('dialog', { name: 'Medication History' });
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
  const status = page.locator('[data-patient-status]');
  const hn = page.getByLabel('Patient HN');
  await hn.fill('1234/65-28');
  await hn.press('Enter');
  await expect(confirm.getByRole('alert')).toContainText('Some medication records could not be retrieved.');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(status).toHaveText(/^Retrieved /);
  await expect(page.locator('.toast')).toContainText('Patient data partially retrieved');
  await page.evaluate(() => clinical.addSections(['hiv']));
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await labs.getByRole('checkbox', { name: /HIV Viral Load/ }).check();
  await labs.getByRole('button', { name: 'Insert table (1)', exact: true }).click();
  await expect(page.locator('.tiptap table')).toContainText('HIV Viral Load');

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  await expect(medicationDialog.getByRole('alert')).toHaveText('Some medication records could not be retrieved.');
  await expect(medicationDialog).toContainText('SYNTHETIC MEDICATION');
  await medicationDialog.getByRole('button', { name: 'Close', exact: true }).click();

  medicationStatus = 'complete';
  await refresh.click();
  await expect(confirm.getByRole('button', { name: 'Apply patient data' })).toBeVisible();
  await expect(confirm.getByRole('alert')).toHaveCount(0);
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  await expect(medicationDialog.getByRole('alert')).toHaveCount(0);
  await medicationDialog.getByRole('button', { name: 'Close', exact: true }).click();

  medicationStatus = 'unavailable';
  await refresh.click();
  await expect(confirm.getByRole('alert')).toContainText('Medication history could not be retrieved.');
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(status).toHaveText(/^Retrieved /);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  await expect(medicationDialog.getByRole('alert')).toHaveText('Medication history could not be retrieved.');
  await expect(medicationDialog).toContainText('Previously retrieved');
  await expect(medicationDialog).toContainText('SYNTHETIC MEDICATION');
});

test('Laboratory dialog is centered, multi-selects observations and inserts an editable native table at the insertion point once', async ({ page }) => {
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: snapshot('1234/65-28', 'SYNTHETIC ALPHA', {
    results: [
      { id: 'lab-cd4', test: 'CD4', result: '425', unit: 'cells/mm³', date: '2026-10-07' },
      { id: 'lab-rpr', test: 'RPR', result: 'Reactive', date: '2026-11-20' },
    ],
  }) }));
  await open(page);
  await importPatient(page, '1234/65-28');
  await page.evaluate(() => { clinical.addSections(['hiv']); clinical.setValue('hiv.latestVL', 'FOCUS'); });
  await page.locator('.tiptap [data-field-id="hiv.latestVL"]').click();
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(dialog).toBeVisible();
  const viewport = page.viewportSize();
  const box = await dialog.boundingBox();
  expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(30);
  await expect(dialog.getByRole('button', { name: /^Insert \d/ }).filter({ hasNotText: 'Insert table' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Insert table (0)', exact: true })).toBeDisabled();
  await dialog.getByRole('checkbox', { name: /CD4: 425 cells\/mm³/ }).check();
  await dialog.getByRole('checkbox', { name: /RPR: Reactive/ }).check();
  await expect(dialog.getByRole('button', { name: 'Insert table (2)', exact: true })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Insert table (0)', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Select all dates', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Insert table (3)', exact: true })).toBeEnabled();
  await dialog.getByRole('checkbox', { name: /HIV Viral Load/ }).uncheck();
  await dialog.getByRole('button', { name: 'Insert table (2)', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.tiptap table')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('FOCUS');
  const table = page.locator('.tiptap table');
  await expect(table.locator('th')).toHaveText(['Investigation', 'Result', 'Reference range', 'Date']);
  await expect(table.locator('tr')).toHaveCount(3);
  await expect(table).toContainText('CD4');
  await expect(table).toContainText('425 cells/mm³');
  await expect(table).toContainText('20 Nov 2026');
  await expect(table).toContainText('RPR');
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  const pdfTable = await page.evaluate(() => clinical.payload().payload.content.find(item => item.table)?.table);
  expect(pdfTable.headerRows).toBe(1);
  expect(JSON.stringify(pdfTable.body)).toContain('CD4');
  expect(JSON.stringify(pdfTable.body)).toContain('425 cells/mm³');
  expect(JSON.stringify(pdfTable.body)).toContain('20 Nov 2026');

  await table.locator('td', { hasText: 'CD4' }).click();
  await page.keyboard.insertText(' (edited)');
  await expect(table).toContainText('CD4 (edited)');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(table).not.toContainText('(edited)');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(1);
  expect(await page.evaluate(() => {
    let inHiv = false;
    clinical.editor.state.doc.descendants(node => { if (node.type.name === 'clinicalSection' && node.attrs.id === 'hiv') inHiv = true; });
    return !!clinical.editor.state.doc.firstChild && inHiv;
  })).toBe(true);
});

test('Medication History dialog multi-selects across dispensing dates and inserts newest-to-oldest table without filling medication fields', async ({ page }) => {
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: snapshot('1234/65-28', 'SYNTHETIC ALPHA', {
    history: [
      { date: '2026-10-01', items: [{ name: 'OLDER MEDICATION', quantity: '30' }] },
    ],
  }) }));
  await open(page);
  await importPatient(page, '1234/65-28');
  await page.evaluate(() => clinical.addSections(['hiv', 'art']));
  const before = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Medication History' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox', { name: /SYNTHETIC MEDICATION/ }).check();
  await dialog.getByRole('checkbox', { name: /OLDER MEDICATION/ }).check();
  await dialog.getByRole('button', { name: 'Insert table (2)', exact: true }).click();
  const table = page.locator('.tiptap table');
  await expect(table.locator('th')).toHaveText(['Medication', 'Directions', 'Quantity', 'Dispensing date']);
  await expect(table.locator('tr')).toHaveCount(3);
  await expect(table.locator('tr').nth(1)).toContainText('SYNTHETIC MEDICATION');
  await expect(table.locator('tr').nth(1)).toContainText('20 Nov 2026');
  await expect(table.locator('tr').last()).toContainText('OLDER MEDICATION');
  await expect(table.locator('tr').last()).toContainText('01 Oct 2026');
  const after = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  for (const id of Object.keys(before).filter(id => /^art\./.test(id))) expect(after[id]).toEqual(before[id]);
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirm patient identity' }).getByRole('button', { name: 'Apply patient data' }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(1);
  await expect(page.locator('.tiptap table')).toContainText('OLDER MEDICATION');
});

test('imported salutation is mapped from PatientData without duplicating the name, supports language switching, editing and refresh', async ({ page }) => {
  let current = snapshot('1234/65-28', 'สมชาย ตัวอย่าง', { patient: { salutation: 'MR.' } });
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: current }));
  await open(page);
  await importPatient(page, '1234/65-28');
  const values = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  expect(values['patient.salutation'].value).toBe('MR.');
  expect(values['patient.name'].value).toBe('สมชาย ตัวอย่าง');
  const salutation = page.locator('.tiptap [data-field-id="patient.salutation"] .field-content');
  const name = page.locator('.tiptap [data-field-id="patient.name"] .field-content');
  await expect(salutation).toHaveText('Mr.');
  await expect(name).toHaveText('สมชาย ตัวอย่าง');
  const written = () => page.evaluate(() => {
    const flatten = x => Array.isArray(x) ? x.map(flatten).join('') : !x || typeof x !== 'object' ? '' : (typeof x.text === 'string' ? x.text : flatten(x.text)) + flatten(x.stack);
    return flatten(clinical.payload().payload.content);
  });
  const english = await written();
  expect(english).toContain('Full name: Mr. สมชาย ตัวอย่าง');
  expect(english.match(/Mr\./g)).toHaveLength(1);
  await page.getByLabel('Letter language', { exact: true }).selectOption('th');
  expect(await written()).toContain('ชื่อ-นามสกุล นาย สมชาย ตัวอย่าง');
  await page.evaluate(() => clinical.setValue('patient.salutation', 'MRS.'));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByRole('dialog', { name: 'Confirm patient identity' }).getByRole('button', { name: 'Apply patient data' }).click();
  await page.getByLabel('Letter language', { exact: true }).selectOption('en');
  await expect(salutation).toHaveText('Mrs.');
  await expect(name).toHaveText('สมชาย ตัวอย่าง');
});

test('conflicting explicit and detected salutations are flagged for review without losing source information', async ({ page }) => {
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: snapshot('1234/65-28', 'นาย สมชาย ตัวอย่าง', { patient: { salutation: 'MRS.', salutation_conflict: true } }) }));
  await open(page);
  await page.getByLabel('Patient HN').fill('1234/65-28');
  await page.getByLabel('Patient HN').press('Enter');
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(confirm).toContainText('Review the patient salutation');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  expect(await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values['patient.name'].value)).toBe('นาย สมชาย ตัวอย่าง');
  await expect(page.locator('[data-patient-status]')).toContainText('Review patient salutation');
});

test('automatic laboratory population is applied across clinical fields and preserves manual edits on Refresh', async ({ page }) => {
  let latest = '<20';
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: snapshot('1234/65-28', 'SYNTHETIC ALPHA', {
    latestVL: latest,
    results: [
      { id: 'lab-early-cd4', test: 'CD4', result: '185', unit: 'cells/mm3', date: '2020-06-15' },
      { id: 'lab-latest-cd4', test: 'CD4', result: '450', unit: 'cells/mm3', date: '2026-11-20' },
      { id: 'lab-rpr', test: 'RPR', result: 'Reactive', date: '2026-11-20', titer_reference: '1:32' },
    ],
    selected: {
      first_cd4: { value: '185', unit: 'cells/mm3', date: '2020-06-15' },
      latest_cd4: { value: '450', unit: 'cells/mm3', date: '2026-11-20' },
      rpr: { value: 'Reactive', date: '2026-11-20' },
      latest_viral_load: { value: latest, unit: 'copies/mL', date: '2026-11-20' },
    },
  }) }));
  await open(page);
  await importPatient(page, '1234/65-28');
  const initial = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  expect(initial['hiv.initialCD4'].value).toBe('185');
  expect(initial['hiv.initialCD4Date'].value).toBe('2020-06-15');
  expect(initial['hiv.latestCD4'].value).toBe('450');
  expect(initial['rpr.result'].value).toBe('Reactive');
  expect(initial['rpr.titer']).toBeUndefined();
  await page.evaluate(() => clinical.addSections(['hiv', 'rpr']));
  await expect(page.locator('.tiptap [data-field-id="hiv.initialCD4"] .field-content')).toHaveText('185');
  await expect(page.locator('.tiptap [data-field-id="hiv.initialCD4Date"] .field-content')).toHaveText('15 Jun 2020');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');
  await page.evaluate(() => clinical.setValue('hiv.latestVL', 'MANUAL REVIEW'));
  latest = '<40';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(confirm).toContainText('Latest HIV viral load');
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('MANUAL REVIEW');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await confirm.getByRole('checkbox', { name: /Latest HIV viral load/ }).check();
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<40');
});
