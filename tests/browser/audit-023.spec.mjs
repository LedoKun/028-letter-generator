import { test, expect } from '@playwright/test';

const HN = '1234/65-28';

function laboratory(overrides = {}) {
  const results = overrides.results ?? [
    { id: 'lab-vl', test: 'HIV Viral Load', result: '<20', unit: 'copies/mL', date: '2026-11-20', canonical_id: 'viral_load' },
    { id: 'lab-cd4', test: 'CD4', result: '425', unit: 'cells/mm3', date: '2026-11-20', canonical_id: 'cd4_absolute' },
  ];
  const ids = results.map(item => item.id).filter(Boolean);
  return {
    status: overrides.status ?? 'complete',
    scope: 'clinic_records',
    results,
    selected: overrides.selected ?? {
      latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2026-11-20' },
      latest_cd4: { value: '425', unit: 'cells/mm3', date: '2026-11-20' },
    },
    groups: overrides.groups ?? (ids.length ? [{ name: 'Immunology', order: 0, ids }] : []),
    review_required: overrides.review_required ?? [],
    cumulative: overrides.cumulative ?? (ids.length ? {
      dates: ['2026-11-20'],
      rows: [
        { id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology', group_order: 0, report_order: 100, review: false,
          observations: ids.includes('lab-vl') ? [{ id: 'lab-vl', date: '2026-11-20', value: '<20' }] : [] },
        { id: 'cd4_absolute', label: 'CD4', unit: 'cells/mm3', reference: '500–1500', group: 'Immunology', group_order: 0, report_order: 110, review: false,
          observations: ids.includes('lab-cd4') ? [{ id: 'lab-cd4', date: '2026-11-20', value: '425' }] : [] },
      ].filter(row => row.observations.length),
    } : { dates: [], rows: [] }),
  };
}

function snapshot(overrides = {}) {
  return {
    schema_version: 1,
    status: overrides.status ?? 'complete',
    cached: overrides.cached ?? false,
    identity_verified: overrides.identity_verified ?? true,
    retrieved_at: overrides.retrieved_at ?? '2026-12-25T10:30:00Z',
    patient: {
      hn: overrides.hn ?? HN,
      full_name: overrides.full_name ?? 'SYNTHETIC ALPHA',
      identification_number: '001-AA',
      date_of_birth: '1991-07-08',
      sex: 'female',
    },
    laboratory: overrides.laboratory ?? laboratory(),
    medications: overrides.medications ?? {
      status: 'complete',
      history: [{ date: '2026-11-20', items: [{ name: 'SYNTHETIC MEDICATION', quantity: '30', instructions: '1 tablet daily' }] }],
    },
    warnings: overrides.warnings ?? [],
  };
}

function partialLab() {
  return snapshot({
    status: 'partial',
    laboratory: laboratory({ status: 'partial' }),
    warnings: ['Laboratory results are incomplete.'],
  });
}

const PRINT_MODULE = `
export async function preview(data) {
  window.__printoutData = data;
  const dialog = document.getElementById('pdf-dialog');
  document.getElementById('pdf-status').textContent = data.complete === false
    ? 'Partial data snapshot. Page numbers include every page in this document.'
    : 'Snapshot ready';
  document.getElementById('pdf-print').disabled = false;
  document.getElementById('pdf-download').href = 'blob:synthetic-patient-summary';
  document.getElementById('pdf-close').onclick = () => dialog.close();
  dialog.showModal();
}
`;

function printoutPayload(body, complete = false) {
  return {
    schema_version: 1, hn: body.hn, retrieved_at: body.retrieved_at, cached: true, identity_verified: true,
    patient: { hn: body.hn, name: 'SYNTHETIC ALPHA', identification_number: '001-AA', dob: '1991-07-08', sex: 'female' },
    labs: [{ id: 'lab-vl', date: '2026-11-20', test_name: 'HIV Viral Load', result: '<20', unit: 'copies/mL', source: 'detail' }],
    visits: [{ date: '2026-11-20', medications: [{ name: 'SYNTHETIC MEDICATION', quantity: '30' }] }],
    sections: {
      connection: { state: 'ready', message: 'Connected' },
      patient: { state: 'ready', message: 'Patient details loaded' },
      labs: { state: complete ? 'ready' : 'error', message: complete ? 'Laboratory results loaded' : 'Laboratory results are incomplete' },
      rpr: { state: complete ? 'ready' : 'error', message: complete ? 'Detailed laboratory results loaded' : 'Detailed laboratory results are incomplete' },
      visits: { state: 'ready', message: 'Medication history loaded' },
    },
    complete,
  };
}

async function open(page, letterData) {
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: typeof letterData === 'function' ? letterData(route.request().postDataJSON()) : letterData }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
}

async function fetchPatient(page, hn = HN) {
  const input = page.getByLabel('Patient HN');
  await input.fill(hn);
  await input.press('Enter');
  return page.getByRole('dialog', { name: 'Confirm patient identity' });
}

async function confirmImport(page, name = /Import patient|Apply patient data/) {
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name }).click();
  await expect(dialog).toHaveCount(0);
}

test('partial laboratory import keeps warnings, available fields, reference dialogs, cumulative tables, editing and PDF/printout', async ({ page }) => {
  const confirmed = partialLab();
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: confirmed }));
  await page.route('**/api/v1/letter-printout', async route => {
    const body = route.request().postDataJSON();
    expect(body).toEqual({ hn: HN, retrieved_at: confirmed.retrieved_at });
    return route.fulfill({ status: 200, headers: { 'cache-control': 'no-store' }, json: printoutPayload(body) });
  });
  await page.route('**/patient-printout/static/print.js', route => route.fulfill({ contentType: 'text/javascript', body: PRINT_MODULE }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);

  const dialog = await fetchPatient(page);
  await expect(dialog.getByRole('alert')).toContainText('Laboratory results are incomplete.');
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).not.toContainText('SYNTHETIC ALPHA');
  await dialog.getByRole('button', { name: 'Import patient' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC ALPHA');
  await expect(page.locator('.toast')).toContainText('Patient data partially retrieved');

  const indicator = page.locator('.patient-cluster [data-patient-warnings]');
  await expect(indicator).toHaveText('Partial data (1)');
  await expect(page.locator('.patient-lookup [data-patient-warnings]')).toHaveCount(0);
  await expect(indicator).toHaveAttribute('title', 'Review partial patient data warnings');
  await indicator.click();
  const warningPanel = page.getByRole('region', { name: 'Partial patient data' });
  await expect(warningPanel).toContainText('Laboratory results are incomplete.');
  await expect(warningPanel).toContainText('Some clinical information is unavailable.');
  await page.keyboard.press('Escape');
  await expect(warningPanel).toHaveCount(0);

  await page.evaluate(() => clinical.addSections(['hiv']));
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestCD4"] .field-content')).toHaveText('425');

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs.getByRole('alert')).toHaveText('Laboratory results are incomplete.');
  await expect(labs.getByRole('checkbox', { name: /HIV Viral Load/ })).toBeVisible();
  await labs.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(meds).toContainText('SYNTHETIC MEDICATION');
  await expect(meds.getByRole('alert')).toHaveCount(0);
  await meds.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  const cumulative = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(cumulative.getByRole('alert')).toHaveText('Laboratory results are incomplete.');
  await cumulative.getByRole('checkbox', { name: 'HIV Viral Load', exact: true }).check();
  await expect(cumulative.locator('.cumulative-preview')).toContainText('<20');
  await cumulative.locator('[data-insert-cumulative]').click();
  await expect(cumulative).toHaveCount(0);
  await expect(page.locator('.tiptap table')).toContainText('HIV Viral Load');

  await page.evaluate(() => clinical.setValue('patient.name', 'MANUALLY EDITED NAME'));
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('MANUALLY EDITED NAME');
  const preview = page.getByRole('button', { name: 'PDF Preview', exact: true });
  await expect(preview).toBeEnabled();
  await preview.click();
  const previewDialog = page.locator('.preview-dialog');
  await expect(previewDialog).toBeVisible();
  await previewDialog.locator('.dialog-close').click();
  await expect(previewDialog).toHaveCount(0);

  const beforePrint = await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()));
  await page.getByRole('button', { name: 'Print patient summary', exact: true }).click();
  const printDialog = page.locator('#pdf-dialog');
  await expect(printDialog).toBeVisible();
  await expect(page.locator('#pdf-status')).toContainText('Partial data snapshot');
  expect(await page.evaluate(() => ({ complete: window.__printoutData.complete, labs: window.__printoutData.sections.labs.state }))).toEqual({ complete: false, labs: 'error' });
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()))).toBe(beforePrint);
  await page.locator('#pdf-close').click();
  await expect(printDialog).toBeHidden();
  await expect(indicator).toBeVisible();
  await expect(page.locator('.patient-lookup button:not([hidden])')).toHaveText(['Fetch', 'Refresh', 'Labs', 'Cumulative labs', 'Medications', 'Print patient summary']);
});

test('unavailable laboratory and medication sections stay separate and clearly identified without blocking the other section', async ({ page }) => {
  let current = snapshot({
    status: 'partial',
    laboratory: laboratory({ status: 'unavailable', results: [], selected: {}, groups: [], cumulative: { dates: [], rows: [] } }),
    warnings: ['Laboratory results could not be retrieved.'],
  });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: current }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);

  const confirm = await fetchPatient(page);
  await expect(confirm.getByRole('alert')).toContainText('Laboratory results could not be retrieved.');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (1)');

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  let labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs.getByRole('alert')).toHaveText('Laboratory results could not be retrieved.');
  await expect(labs.locator('.empty-choices')).toContainText('Laboratory results could not be retrieved.');
  await labs.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  let cumulative = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(cumulative.getByRole('alert')).toHaveText('Laboratory results could not be retrieved.');
  await expect(cumulative).toContainText('No cumulative laboratory data is available for this patient.');
  await cumulative.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(meds).toContainText('SYNTHETIC MEDICATION');
  await meds.getByRole('button', { name: 'Close', exact: true }).click();

  current = snapshot({
    status: 'partial',
    retrieved_at: '2026-12-25T11:30:00Z',
    medications: { status: 'unavailable', history: [] },
    warnings: ['Medication history could not be retrieved.'],
  });
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const refreshDialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(refreshDialog.getByRole('alert')).toContainText('Medication history could not be retrieved.');
  await refreshDialog.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (1)');

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const unavailableMeds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(unavailableMeds.getByRole('alert')).toHaveText('Medication history could not be retrieved.');
  await expect(unavailableMeds).toContainText('Previously retrieved');
  await expect(unavailableMeds).toContainText('SYNTHETIC MEDICATION');
  await unavailableMeds.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs.getByRole('alert')).toHaveCount(0);
  await expect(labs.getByRole('checkbox', { name: /HIV Viral Load/ })).toBeVisible();
  await labs.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  cumulative = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(cumulative.getByRole('alert')).toHaveCount(0);
  await cumulative.getByRole('checkbox', { name: 'HIV Viral Load', exact: true }).check();
  await expect(cumulative.locator('.cumulative-preview')).toContainText('<20');
  await cumulative.getByRole('button', { name: 'Close', exact: true }).click();

  current = snapshot({
    status: 'partial',
    retrieved_at: '2026-12-25T13:30:00Z',
    medications: { status: 'unavailable', history: [] },
    warnings: ['Medication history could not be retrieved.'],
  });
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
  const freshConfirm = await fetchPatient(page);
  await freshConfirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(freshConfirm).toHaveCount(0);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const emptyMeds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(emptyMeds.getByRole('alert')).toHaveText('Medication history could not be retrieved.');
  await expect(emptyMeds.locator('.empty-choices')).toContainText('Medication history could not be retrieved.');
  await emptyMeds.getByRole('button', { name: 'Close', exact: true }).click();
});

test('failed and partial Refresh preserve edits and previous sections; switching patients clears stale warnings and data', async ({ page }) => {
  let mode = 'initial';
  const alpha = partialLab();
  const partialRefresh = snapshot({
    status: 'partial',
    retrieved_at: '2026-12-25T11:30:00Z',
    warnings: ['Laboratory results are incomplete.', 'Medication history could not be retrieved.'],
    laboratory: laboratory({
      status: 'partial',
      results: [{ id: 'lab-vl', test: 'HIV Viral Load', result: '<40', unit: 'copies/mL', date: '2026-11-20', canonical_id: 'viral_load' }],
      selected: { latest_viral_load: { value: '<40', unit: 'copies/mL', date: '2026-11-20' } },
      groups: [{ name: 'Immunology', order: 0, ids: ['lab-vl'] }],
      cumulative: {
        dates: ['2026-11-20'],
        rows: [{ id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology', group_order: 0, report_order: 100, review: false,
          observations: [{ id: 'lab-vl', date: '2026-11-20', value: '<40' }] }],
      },
    }),
    medications: { status: 'unavailable', history: [] },
  });
  const bravo = snapshot({
    hn: '5678/65-28',
    full_name: 'SYNTHETIC BRAVO',
    retrieved_at: '2026-12-25T12:30:00Z',
    medications: { status: 'complete', history: [{ date: '2026-10-01', items: [{ name: 'BRAVO MEDICATION', quantity: '7' }] }] },
  });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => {
    if (mode === 'fail') return route.fulfill({ status: 502, json: { schema_version: 1, error: { code: 'RETRIEVAL_FAILED', message: 'Patient data could not be retrieved.' } } });
    const data = route.request().postDataJSON();
    return route.fulfill({ json: mode === 'partial' ? partialRefresh : data.hn === bravo.patient.hn ? bravo : alpha });
  });
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);

  const initialDialog = await fetchPatient(page);
  await initialDialog.getByRole('button', { name: 'Import patient' }).click();
  await expect(initialDialog).toHaveCount(0);
  await page.evaluate(() => clinical.addSections(['hiv']));
  await page.evaluate(() => {
    clinical.setValue('hiv.latestVL', 'MANUAL REVIEW');
    clinical.setValue('patient.name', 'MANUAL NAME');
  });
  const before = await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()));
  const statusBefore = await page.locator('[data-patient-status]').textContent();
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (1)');

  mode = 'fail';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('Patient lookup failed');
  await expect(page.locator('.toast').last()).toContainText('Previously imported information remains available');
  await expect(page.locator('[data-patient-status]')).toHaveText(statusBefore);
  await expect(page.locator('[data-patient-status]')).not.toContainText('Retrieving');
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()))).toBe(before);
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (1)');

  mode = 'partial';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(confirm.getByRole('alert')).toContainText('Laboratory results are incomplete.');
  await expect(confirm.getByRole('alert')).toContainText('Medication history could not be retrieved.');
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('MANUAL REVIEW');
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('MANUAL NAME');
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (2)');

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const retained = page.getByRole('dialog', { name: 'Medication History' });
  await expect(retained.getByRole('alert')).toContainText('Medication history could not be retrieved.');
  await expect(retained).toContainText('Previously retrieved');
  await expect(retained).toContainText('SYNTHETIC MEDICATION');
  await retained.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const refreshedLabs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(refreshedLabs.getByRole('alert')).toContainText('Laboratory results are incomplete.');
  await expect(refreshedLabs.getByRole('checkbox', { name: /HIV Viral Load: <40/ })).toBeVisible();
  await refreshedLabs.getByRole('button', { name: 'Close', exact: true }).click();

  mode = 'complete';
  const next = await fetchPatient(page, '5678/65-28');
  await expect(next).toContainText('SYNTHETIC BRAVO');
  await next.getByRole('button', { name: 'Import patient' }).click();
  await expect(next).toHaveCount(0);
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC BRAVO');
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const bravoMeds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(bravoMeds).toContainText('BRAVO MEDICATION');
  await expect(bravoMeds.getByRole('alert')).toHaveCount(0);
  await expect(bravoMeds).not.toContainText('SYNTHETIC MEDICATION');
  await bravoMeds.getByRole('button', { name: 'Close', exact: true }).click();
});

test('invalid clinical records are isolated, invalid identity is rejected and late responses cannot populate another patient', async ({ page }) => {
  const isolated = snapshot({
    status: 'complete',
    laboratory: laboratory({
      status: 'complete',
      results: [
        { id: 'lab-vl', test: 'HIV Viral Load', result: '<20', unit: 'copies/mL', date: '2026-11-20', canonical_id: 'viral_load' },
        { id: 'lab-bad', test: 'ALT', result: 52, date: '2026-11-20', canonical_id: 'alt' },
      ],
      selected: { latest_viral_load: { value: '<20', unit: 'copies/mL', date: '2026-11-20' } },
      groups: [{ name: 'Immunology', order: 0, ids: ['lab-vl', 'lab-bad'] }],
      cumulative: {
        dates: ['2026-11-20'],
        rows: [{ id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology', group_order: 0, report_order: 100, review: false,
          observations: [{ id: 'lab-vl', date: '2026-11-20', value: '<20' }] }],
      },
    }),
    medications: {
      status: 'complete',
      history: [{ date: '2026-11-20', items: [{ name: 'VALID MEDICATION', quantity: '30' }, { name: null, quantity: '1' }] }],
    },
  });
  let invalidIdentity = false;
  let charlieStarted = false;
  const charlie = snapshot({ hn: '3333/65-28', full_name: 'SYNTHETIC CHARLIE' });
  const delta = snapshot({ hn: '4444/65-28', full_name: 'SYNTHETIC DELTA' });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', async route => {
    const data = route.request().postDataJSON();
    if (data.hn === charlie.patient.hn) {
      charlieStarted = true;
      await new Promise(resolve => setTimeout(resolve, 1000));
      try { await route.fulfill({ json: charlie }); } catch {}
      return;
    }
    if (invalidIdentity) return route.fulfill({ json: { ...isolated, identity_verified: false } });
    if (data.hn === delta.patient.hn) return route.fulfill({ json: delta });
    return route.fulfill({ json: isolated });
  });
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);

  const confirm = await fetchPatient(page);
  await expect(confirm.getByRole('alert')).toContainText('Some laboratory observations could not be validated.');
  await expect(confirm.getByRole('alert')).toContainText('Some medication records could not be validated.');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toContainText('Partial data (');
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  let meds = page.getByRole('dialog', { name: 'Medication History' });
  await expect(meds).toContainText('VALID MEDICATION');
  await expect(meds).not.toContainText('null');
  await meds.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs.getByRole('checkbox', { name: /HIV Viral Load/ })).toBeVisible();
  await expect(labs.getByRole('checkbox', { name: /ALT/ })).toHaveCount(0);
  await labs.getByRole('button', { name: 'Close', exact: true }).click();

  const before = await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()));
  invalidIdentity = true;
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.locator('.toast').last()).toContainText('Patient lookup failed');
  await expect(page.locator('.toast').last()).toContainText('invalid or mismatched');
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()))).toBe(before);
  invalidIdentity = false;

  const input = page.getByLabel('Patient HN');
  await input.fill(charlie.patient.hn);
  await input.press('Enter');
  await expect.poll(() => charlieStarted).toBe(true);
  await page.locator('[data-patient-cancel]').click();
  await input.fill(delta.patient.hn);
  await input.press('Enter');
  const deltaConfirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(deltaConfirm).toContainText('SYNTHETIC DELTA');
  await deltaConfirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC DELTA');
  await page.waitForTimeout(1100);
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC DELTA');
  await expect(page.getByRole('dialog', { name: 'Confirm patient identity' })).toHaveCount(0);
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveCount(0);
});

test('partial data keeps the HCV Referral Letter defaults and the warning indicator does not grow the wide toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page, partialLab());
  const toolbar = page.locator('#toolbar');
  const beforeHeight = await toolbar.evaluate(node => Math.round(node.getBoundingClientRect().height));
  const selector = page.getByLabel('Document template');
  await selector.selectOption('hcv');
  await page.waitForFunction(() => clinical.layout.stable);
  await expect(selector.locator(':scope > option')).toHaveText(['Medical Referral Letter', 'Medical Certificate', 'Medication Certificate for Travel', 'Free-form / Custom Letter']);
  await expect(selector.locator('optgroup[label="Referral presets"] option')).toHaveText(['HCV Referral Letter']);
  await expect(page.locator('.tiptap [data-field-id="referral.purposes"] .field-content')).toHaveText('HCV care and treatment');
  await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-section-id="financial"]')).toHaveCount(1);

  const hcvDialog = await fetchPatient(page);
  await hcvDialog.getByRole('button', { name: 'Import patient' }).click();
  await expect(hcvDialog).toHaveCount(0);
  await expect(page.locator('.patient-cluster [data-patient-warnings]')).toHaveText('Partial data (1)');
  await expect(page.locator('.tiptap [data-section-id="hcvActive"]')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-section-id="financial"]')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-field-id="referral.purposes"] .field-content')).toHaveText('HCV care and treatment');
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC ALPHA');
  const metrics = await page.evaluate(() => {
    const indicator = document.querySelector('.patient-cluster [data-patient-warnings]');
    const form = document.querySelector('.patient-cluster .patient-lookup');
    const style = getComputedStyle(indicator);
    return {
      height: Math.round(indicator.getBoundingClientRect().height),
      fontSize: style.fontSize,
      sameRow: Math.abs(indicator.getBoundingClientRect().top - form.getBoundingClientRect().top) < 12,
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(metrics).toMatchObject({ height: 36, fontSize: '15px', sameRow: true, pageOverflow: false });
  const afterHeight = await toolbar.evaluate(node => Math.round(node.getBoundingClientRect().height));
  expect(afterHeight).toBe(beforeHeight);
});
