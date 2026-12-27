import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

function snapshot(overrides = {}) {
  const results = overrides.results || [
    { id: 'lab-cd4-early', test: 'CD4', result: '185', unit: 'cells/mm3', date: '2020-06-15', reference: '500–1500', report_group: 'Immunology' },
    { id: 'lab-cd4-early-pct', test: 'CD4% สชส.', result: '12', unit: '%', date: '2020-06-15', report_group: 'Immunology' },
    { id: 'lab-cd4-latest', test: 'CD4', result: '425', unit: 'cells/mm3', date: '2025-10-07', reference: '500–1500', report_group: 'Immunology' },
    { id: 'lab-cd4-latest-pct', test: 'CD4%', result: '23', unit: '%', date: '2025-10-07', reference: '30–60', report_group: 'Immunology' },
    { id: 'lab-vl', test: 'HIV Viral Load', result: '<20', unit: 'copies/mL', date: '2025-10-07', reference: '<40', report_group: 'Immunology' },
    { id: 'lab-cr', test: 'Creatinine', result: '0.9', unit: 'mg/dL', date: '2025-10-07', reference: '0.60–1.20', report_group: 'Chemistry' },
    { id: 'lab-egfr', test: 'eGFR', result: '95', unit: 'mL/min/1.73m2', date: '2025-10-07', reference: '>60', report_group: 'Chemistry' },
    { id: 'lab-p-1', test: 'Phosphate', result: '3.2', unit: 'mg/dL', date: '2025-10-07', reference: '2.5–4.5', report_group: 'Chemistry' },
    { id: 'lab-p-2', test: 'Phosphate', result: '3.4', unit: 'mg/dL', date: '2025-10-07', report_group: 'Chemistry' },
    { id: 'lab-alt', test: 'ALT', result: '25', unit: 'U/L', date: '2025-10-07', reference: '0–40', report_group: 'Chemistry' },
    { id: 'lab-hbsag', test: 'HBsAg', result: 'Non-reactive', date: '2025-10-07', reference: 'Non Reactive', report_group: 'Hepatitis' },
    { id: 'lab-anti-hbs', test: 'Anti-HBs', result: '10.2', date: '2025-10-07', report_group: 'Hepatitis' },
    { id: 'lab-anti-hcv', test: 'Anti-HCV', result: 'Negative', date: '2025-10-07', reference: 'Negative', report_group: 'Hepatitis' },
    { id: 'lab-hcv-ag', test: 'HCV Ag', result: 'Positive', date: '2025-10-07', reference: 'Negative', report_group: 'Hepatitis' },
    { id: 'lab-tpha', test: 'TPHA', result: 'Reactive', date: '2025-10-07', reference: 'Non Reactive', report_group: 'Immunology' },
    { id: 'lab-rpr', test: 'RPR สชส.', result: 'Reactive', date: '2025-10-07', reference: 'Non Reactive', titer_reference: '1:32', report_group: 'Immunology' },
    { id: 'lab-afb', test: 'Sputum AFB', result: '2+', date: '2025-09-01', reference: 'Negative', report_group: 'Microbiology' },
    { id: 'lab-xpert', test: 'Xpert MTB/RIF', result: 'MTB detected', date: '2025-09-01', reference: 'Not detected', report_group: 'Microbiology' },
    { id: 'lab-culture', test: 'TB culture', result: 'Positive', date: '2025-09-01', report_group: 'Microbiology' },
    { id: 'lab-dst', test: 'DST', result: 'Rifampicin susceptible', date: '2025-09-01', report_group: 'Microbiology' },
    { id: 'lab-lpa', test: 'Line probe assay (LPA)', result: 'MTB detected', date: '2025-09-01', report_group: 'Microbiology' },
    { id: 'lab-crag', test: 'Serum CrAg', result: 'Positive', date: '2025-09-02', report_group: 'Immunology' },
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
        alt: { value: '25', unit: 'U/L', date: '2025-10-07' },
        hbsag: { value: 'Non-reactive', date: '2025-10-07' },
        anti_hbs: { value: '10.2', date: '2025-10-07' },
        anti_hcv: { value: 'Negative', date: '2025-10-07' },
        hcv_ag: { value: 'Positive', date: '2025-10-07' },
        tpha: { value: 'Reactive', date: '2025-10-07' },
        rpr: { value: 'Reactive', date: '2025-10-07' },
        tb_afb: { value: '2+', date: '2025-09-01' },
        tb_xpert: { value: 'MTB detected', date: '2025-09-01' },
        tb_culture: { value: 'Positive', date: '2025-09-01' },
        tb_dst: { value: 'Rifampicin susceptible', date: '2025-09-01' },
        tb_lpa: { value: 'MTB detected', date: '2025-09-01' },
        crag: { value: 'Positive', date: '2025-09-02' },
        ...(overrides.selected || {}),
      },
      groups: overrides.groups || [
        { name: 'Immunology', order: 0, ids: results.filter(r => r.report_group === 'Immunology').map(r => r.id) },
        { name: 'Chemistry', order: 1, ids: results.filter(r => r.report_group === 'Chemistry').map(r => r.id) },
      ],
      review_required: overrides.review_required || [],
    },
    medications: {
      status: 'complete',
      history: overrides.history || [
        { date: '2026-11-20', items: [
          { id: 'med-1', name: 'TDF/3TC/DTG', quantity: '30', instructions: '1 tablet oral once daily at bedtime' },
          { id: 'med-2', name: 'TMP/SMX', quantity: '14', instructions: '2 tablets oral once daily' },
        ] },
        { date: '2026-10-01', items: [{ id: 'med-3', name: 'Fluconazole 200 mg', quantity: '4', instructions: '1 capsule oral weekly' }] },
      ],
    },
  };
}

async function open(page, options = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(language => localStorage.setItem('documentLanguage', language), options.language || 'en');
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => route.fulfill({ json: options.data || snapshot(options) }));
  await page.goto(options.path || '/referral/');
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

const pdfText = page => page.evaluate(() => {
  const text = x => Array.isArray(x) ? x.map(text).join('') : !x || typeof x !== 'object' ? '' : (typeof x.text === 'string' ? x.text : text(x.text)) + text(x.stack) + text(x.ul) + text(x.ol) + (x.table ? x.table.body.map(row => row.map(cell => text(cell)).join(' ')).join(' ') : '');
  return text(clinical.payload().payload.content);
});

test('toolbar preserves readable Audit 014 typography, matching selectors and responsive grouping', async ({ page }) => {
  await open(page);
  const styles = await page.evaluate(() => {
    const selectors = {
      documentTemplate: '[aria-label="Document template"]', letterLanguage: '[aria-label="Letter language"]', templates: '[data-templates]',
      fetch: '[data-patient-fetch]', refresh: '[data-patient-refresh]', labs: '[data-patient-labs]', medications: '[data-patient-meds]',
      formatting: 'select[aria-label="Formatting"]', fontSize: 'select[aria-label="Font size"]', editorView: 'select[aria-label="Editor view"]',
    };
    const keys = ['fontFamily', 'fontSize', 'fontWeight', 'height', 'boxSizing'];
    return Object.fromEntries(Object.entries(selectors).map(([name, selector]) => {
      const node = document.querySelector(selector);
      const style = getComputedStyle(node);
      return [name, { width: node.getBoundingClientRect().width, ...Object.fromEntries(keys.map(key => [key, style[key]])) }];
    }));
  });
  for (const name of ['documentTemplate', 'letterLanguage', 'templates', 'fetch', 'refresh', 'labs', 'medications']) {
    expect(styles[name], name).toMatchObject({ fontFamily: 'Sarabun, sans-serif', fontSize: '15px', fontWeight: '400', height: '36px', boxSizing: 'border-box' });
  }
  expect(styles.letterLanguage).toEqual(styles.documentTemplate);
  for (const name of ['formatting', 'fontSize', 'editorView']) {
    expect(styles[name], name).toMatchObject({ fontFamily: 'Sarabun, sans-serif', fontSize: '13px', fontWeight: '400', height: '36px', boxSizing: 'border-box' });
  }
  expect(await page.locator('#toolbar .toolbar-separator').count()).toBeGreaterThanOrEqual(3);
  // Audit 020 adds authorised labelled patient integration buttons; single-row grouping is verified at wide desktop width.
  await page.setViewportSize({ width: 1920, height: 1080 });
  const layout = await page.evaluate(() => {
    const brand = document.querySelector('.toolbar-brand').getBoundingClientRect();
    const first = document.querySelector('[aria-label="Document template"]').getBoundingClientRect();
    const zoom = document.querySelector('.zoom-controls input[type=range]').getBoundingClientRect();
    const rows = selector => [...document.querySelectorAll(selector)].filter(node => node.getBoundingClientRect().width > 0).map(node => Math.round(node.getBoundingClientRect().top));
    const spread = values => Math.max(...values) - Math.min(...values);
    return {
      brandLeft: brand.left, firstLeft: first.left, zoom: zoom.width,
      firstRow: spread(rows('.main-left > *')),
      secondRow: spread(rows('.format-tools > *, .main-actions > *')),
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(layout.brandLeft).toBeLessThan(layout.firstLeft);
  expect(layout.zoom).toBeGreaterThanOrEqual(138);
  expect(layout.zoom).toBeLessThanOrEqual(182);
  expect(layout.firstRow).toBeLessThan(12);
  expect(layout.secondRow).toBeLessThan(12);
  expect(layout.overflow).toBe(false);
});

test('dropdown panels keep their existing layout and reference headings stay readable', async ({ page }) => {
  await open(page);
  await page.locator('[data-insert-toolbar]').click();
  const menu = page.locator('.editor-dropdown');
  await expect(menu).toBeVisible();
  const choice = menu.locator('label.field-choice').first();
  await expect(choice).toHaveCSS('display', 'flex');
  await expect(choice).toHaveCSS('gap', '10px');
  await expect(choice).toHaveCSS('font-size', '13px');
  await expect(menu.locator('.catalogue-search')).toHaveCSS('padding', '6px 10px');
  await page.keyboard.press('Escape');
  await page.locator('[data-templates]').click();
  await menu.getByRole('button', { name: 'Edit Template', exact: true }).first().click();
  await page.locator('[data-templates]').click();
  await expect(menu.locator('.template-name-field')).toHaveCSS('gap', '4px');
  await expect(menu.locator('.template-name-field input')).toHaveCSS('padding', '7px 9px');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await importByEnter(page);
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs.locator('.patient-reference-results h3').first()).toHaveCSS('font-size', '15px');
  await expect(labs.locator('.reference-list .field-choice').first()).toHaveCSS('padding', '4px');
});

test('all existing clinical laboratory fields populate from authoritative PatientData output including late-inserted modules', async ({ page }) => {
  await open(page);
  await importByEnter(page);
  await page.evaluate(() => clinical.addSections(['hiv', 'syphilis', 'labResults', 'tbActive', 'crag', 'hcvActive']));
  const values = await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values);
  for (const [id, value] of Object.entries({
    'hiv.initialCD4': '185', 'hiv.initialCD4Unit': 'cells/mm3', 'hiv.initialCD4Percent': '12', 'hiv.initialCD4Date': '2020-06-15', 'hiv.initialCD4PercentDate': '2020-06-15',
    'hiv.latestCD4': '425', 'hiv.latestCD4Unit': 'cells/mm3', 'hiv.latestCD4Percent': '23', 'hiv.latestCD4Date': '2025-10-07', 'hiv.latestCD4PercentDate': '2025-10-07',
    'hiv.latestVL': '<20', 'hiv.latestVLUnit': 'copies/mL', 'hiv.latestVLDate': '2025-10-07',
    'rpr.result': 'Reactive', 'rpr.date': '2025-10-07', 'rpr.titer': undefined,
    'lab.creatinine': '0.9', 'lab.creatinineUnit': 'mg/dL', 'lab.creatinineDate': '2025-10-07',
    'lab.egfr': '95', 'lab.egfrUnit': 'mL/min/1.73m2', 'lab.egfrDate': '2025-10-07',
    'lab.phosphate': '3.2', 'lab.phosphateUnit': 'mg/dL', 'lab.phosphateDate': '2025-10-07',
    'lab.tpha': 'Reactive', 'lab.tphaDate': '2025-10-07',
    'lab.alt': '25', 'lab.altUnit': 'U/L', 'lab.altDate': '2025-10-07',
    'lab.hbsag': 'Non-reactive', 'lab.hbsagDate': '2025-10-07',
    'lab.antiHbs': '10.2', 'lab.antiHbsDate': '2025-10-07',
    'lab.antiHcv': 'Negative', 'lab.antiHcvDate': '2025-10-07',
    'lab.hcvAg': 'Positive', 'lab.hcvAgDate': '2025-10-07',
    'tbActive.afb': '01 Sep 2025: 2+', 'tbActive.xpert': '01 Sep 2025: MTB detected',
    'tbActive.culture': '01 Sep 2025: Positive', 'tbActive.dst': '01 Sep 2025: Rifampicin susceptible',
    'tbActive.lpa': '01 Sep 2025: MTB detected', 'crag.date': '2025-09-02',
  })) expect(values[id]?.value, id).toBe(value);
  await expect(page.locator('[data-section-id="syphilis"] [data-section-id="rpr"]')).toHaveCount(1);
  await expect(page.locator('.tiptap [data-field-id="rpr.result"] .field-content')).toHaveText('Reactive');
  await expect(page.locator('.tiptap [data-field-id="rpr.date"] .field-content')).toHaveText('07 Oct 2025');
  await expect(page.locator('.tiptap [data-field-id="tbActive.afb"] .field-content')).toHaveText('01 Sep 2025: 2+');
  await expect(page.locator('.tiptap [data-field-id="tbActive.xpert"] .field-content')).toHaveText('01 Sep 2025: MTB detected');
  await expect(page.locator('.tiptap [data-field-id="crag.date"] .field-content')).toHaveText('02 Sep 2025');
  await expect(page.locator('.tiptap [data-field-id^="lab."] .field-content').filter({ hasText: '0.9' })).toHaveCount(1);
  const hcvFields = await page.locator('[data-section-id="hcvActive"] [data-field-id]').count();
  expect(hcvFields).toBe(0);
  const text = await pdfText(page);
  expect(text).toContain('RPR: Reactive (07 Oct 2025)');
  expect(text).not.toMatch(/RPR: Reactive \(1:/);
  expect(text).toContain('01 Sep 2025: 2+');
  expect(text).not.toContain('Syphilis Ab');
});

test('RPR documented titer is preserved without duplication and Syphilis Ab is never substituted for missing RPR', async ({ page }) => {
  await open(page, { selected: { rpr: { value: 'Reactive (1:32)', date: '2025-10-07' } } });
  await importByEnter(page);
  await page.evaluate(() => clinical.addSections(['syphilis']));
  expect((await page.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values['rpr.titer']))).toBeUndefined();
  await expect(page.locator('.tiptap [data-field-id="rpr.result"] .field-content')).toHaveText('Reactive (1:32)');
  let text = await pdfText(page);
  expect(text).toContain('RPR: Reactive (1:32) (07 Oct 2025)');
  expect(text).not.toContain('(1:32) (1:32)');
  await page.evaluate(() => clinical.setValue('rpr.titer', '32'));
  text = await pdfText(page);
  expect(text).not.toMatch(/\(1:32\) \(1:/);

  const second = await page.context().newPage();
  const data = snapshot({ results: [{ id: 'ab', test: 'Syphilis Ab(สชส)', result: 'Reactive', date: '2025-10-07' }] });
  data.laboratory.selected = {};
  await second.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await second.route('**/api/v1/letter-data', route => route.fulfill({ json: data }));
  await second.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await second.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await second.goto('/referral/');
  await expect(second.getByLabel('Patient HN')).toBeFocused();
  await importByEnter(second);
  const perField = await second.evaluate(() => clinical.editor.state.doc.firstChild.attrs.values['rpr.result']);
  expect(perField).toBeUndefined();
  await second.evaluate(() => clinical.addSections(['syphilis']));
  await expect(second.locator('.tiptap [data-field-id="rpr.result"] .field-content')).toHaveText('');
  expect(await pdfText(second)).not.toContain('Syphilis Ab');
  await second.close();
});

test('reference windows support date-group, indeterminate, global and filtered selection with reference ranges and medication directions', async ({ page }) => {
  await open(page);
  await importByEnter(page);
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await expect(labs).toBeVisible();
  await expect(labs.getByRole('button', { name: 'Select all displayed', exact: true })).toBeHidden();
  const phosphate = labs.getByRole('checkbox', { name: /Phosphate: 3\.2 mg\/dL/ });
  const alt = labs.getByRole('checkbox', { name: /ALT: 25 U\/L/ });
  await phosphate.check();
  const group = labs.getByRole('checkbox', { name: 'Select all records on 07 Oct 2025' });
  expect(await group.evaluate(node => node.indeterminate)).toBe(true);
  expect(await group.evaluate(node => node.checked)).toBe(false);
  await group.check();
  expect(await group.evaluate(node => node.indeterminate)).toBe(false);
  expect(await group.evaluate(node => node.checked)).toBe(true);
  await group.uncheck();
  await expect(labs.getByRole('button', { name: 'Insert table (0)', exact: true })).toBeDisabled();
  await phosphate.check();
  await alt.check();
  const filter = labs.getByLabel('Search laboratory observations');
  await filter.fill('Creatinine');
  await expect(labs.getByRole('button', { name: 'Select all displayed', exact: true })).toBeVisible();
  await expect(labs.locator('output')).toContainText('2 selected (2 hidden by search)');
  await labs.getByRole('button', { name: 'Select all displayed', exact: true }).click();
  await expect(labs.getByRole('button', { name: 'Insert table (3)', exact: true })).toBeEnabled();
  await filter.fill('');
  const hiddenCount = await labs.locator('output').textContent();
  expect(hiddenCount).toContain('3 selected');
  expect(await alt.isChecked()).toBe(true);
  await labs.getByRole('button', { name: 'Clear selection', exact: true }).click();
  await labs.getByRole('checkbox', { name: /Creatinine: 0\.9 mg\/dL/ }).check();
  await labs.getByRole('checkbox', { name: /Phosphate: 3\.2 mg\/dL/ }).check();
  await labs.getByRole('checkbox', { name: /Anti-HBs: 10\.2/ }).check();
  await labs.getByRole('button', { name: 'Insert table (3)', exact: true }).click();
  await expect(labs).toHaveCount(0);
  const table = page.locator('.tiptap table');
  await expect(table.locator('th')).toHaveText(['Investigation', 'Result', 'Reference range', 'Date']);
  const rows = await table.locator('tbody tr').allTextContents();
  expect(rows.some(row => row.includes('Creatinine') && row.includes('0.60–1.20') && row.includes('07 Oct 2025'))).toBe(true);
  expect(rows.some(row => row.includes('Phosphate') && row.includes('3.2 mg/dL') && row.includes('2.5–4.5'))).toBe(true);
  expect(rows.some(row => row.includes('Anti-HBs') && row.includes('10.2') && !row.includes('Normal'))).toBe(true);
  const widths = await page.evaluate(() => {
    let tableNode; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tableNode = node; });
    const firstRow = tableNode.firstChild;
    const columns = [];
    firstRow.forEach(cell => columns.push(cell.attrs.colwidth?.[0] || 0));
    const payload = clinical.payload().payload.content.find(block => block.table)?.table;
    return { columns, payloadWidths: payload.widths };
  });
  expect(widths.columns).toHaveLength(4);
  expect(widths.columns[0]).toBeGreaterThan(widths.columns[3]);
  expect(widths.columns[0] / widths.columns.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.30);
  expect(widths.columns[2] / widths.columns.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.20);
  expect(widths.payloadWidths).toHaveLength(4);
  const labTableText = await pdfText(page);
  expect(labTableText).toContain('0.60–1.20');
  await table.locator('td').first().click();
  await page.getByRole('button', { name: 'Table actions' }).click();
  await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(1);

  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await meds.getByRole('checkbox', { name: /TDF\/3TC\/DTG/ }).check();
  const medGroup = meds.getByRole('checkbox', { name: 'Select all records on 20 Nov 2026' });
  expect(await medGroup.evaluate(node => node.indeterminate)).toBe(true);
  await medGroup.check();
  expect(await medGroup.evaluate(node => node.checked)).toBe(true);
  await meds.getByRole('button', { name: 'Insert table (2)', exact: true }).click();
  const tables = page.locator('.tiptap table');
  await expect(tables).toHaveCount(2);
  const medTable = tables.last();
  await expect(medTable.locator('th')).toHaveText(['Medication', 'Directions', 'Quantity', 'Dispensing date']);
  await expect(medTable).toContainText('1 tablet oral once daily at bedtime');
  await expect(medTable).toContainText('2 tablets oral once daily');
  await expect(medTable).toContainText('30');
  await expect(medTable).toContainText('14');
  await expect(medTable).toContainText('20 Nov 2026');
  const medWidths = await page.evaluate(() => {
    const tables = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node); });
    return tables.at(-1).firstChild.content.content.map(cell => cell.attrs.colwidth?.[0] || 0);
  });
  expect(medWidths).toHaveLength(4);
  expect(medWidths[1]).toBeGreaterThan(medWidths[2]);
  expect(medWidths[0] / medWidths.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.30);
  const medPdfText = await pdfText(page);
  expect(medPdfText).toContain('1 tablet oral once daily at bedtime');
  expect(medPdfText).toContain('2 tablets oral once daily');
});

test('patient switching clears reference selection and long medication tables paginate in PDF', async ({ page }) => {
  const history = Array.from({ length: 70 }, (_, index) => ({
    date: `2026-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 27) + 1).padStart(2, '0')}`,
    items: [{ id: `long-${index}`, name: `SYNTHETIC MEDICATION ${index + 1}`, quantity: `${index + 1}`, instructions: `Take ${index + 1} tablet orally once daily with a long clinician direction that wraps naturally` }],
  }));
  await open(page, { history });
  await importByEnter(page);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await meds.getByRole('checkbox', { name: /SYNTHETIC MEDICATION 1 ·/ }).check();
  await expect(meds.getByRole('button', { name: 'Insert table (1)', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { for (const [id, value] of Object.entries({ 'patient.name': 'FICTIONAL PATIENT', 'doctor.en': 'TEST DOCTOR', 'doctor.license': '12345' })) clinical.setValue(id, value); });
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  await expect(meds.getByRole('button', { name: 'Insert table (0)', exact: true })).toBeDisabled();
  await meds.getByRole('button', { name: 'Select all dates', exact: true }).click();
  await meds.getByRole('button', { name: 'Insert table (70)', exact: true }).click();
  const table = page.locator('.tiptap table');
  await expect(table.locator('tr:not(.table-continuation-header)')).toHaveCount(71);
  await expect(table.locator('tr.table-continuation-header').first()).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const downloaded = await downloadPromise;
  const file = await downloaded.path();
  const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
  const pages = Number(info.match(/Pages:\s+(\d+)/)[1]);
  expect(pages).toBeGreaterThan(1);
  const extracted = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  expect(extracted).toContain('SYNTHETIC MEDICATION 1');
  expect(extracted).toContain('SYNTHETIC MEDICATION 70');
  expect((extracted.match(/Dispensing date/g) || []).length).toBeGreaterThanOrEqual(2);
  expect(extracted).not.toContain('Normal');
});
