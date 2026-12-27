import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DATES = ['2026-03-01', '2026-02-01', '2026-01-01', '2025-12-01', '2025-11-01', '2025-10-01'];
const DATE_EN = ['01 Mar 2026', '01 Feb 2026', '01 Jan 2026', '01 Dec 2025', '01 Nov 2025', '01 Oct 2025'];
const DATE_TH = ['01 มี.ค. 2569', '01 ก.พ. 2569', '01 ม.ค. 2569', '01 ธ.ค. 2568', '01 พ.ย. 2568', '01 ต.ค. 2568'];

function cumulativeFixture() {
  return {
    dates: DATES,
    rows: [
      { id: 'cd4_absolute', label: 'CD4', unit: 'cells/mm3', reference: '500–1500', group: 'Immunology', group_order: 0, report_order: 100, review: false,
        observations: [
          { id: 'cd4-5', date: '2026-03-01', value: '425' }, { id: 'cd4-4', date: '2026-02-01', value: '400' },
          { id: 'cd4-3', date: '2026-01-01', value: '320' }, { id: 'cd4-2', date: '2025-12-01', value: '300' },
          { id: 'cd4-1', date: '2025-11-01', value: '280' },
        ] },
      { id: 'cd4_percent', label: 'CD4%', unit: '%', reference: '', group: 'Immunology', group_order: 0, report_order: 110, review: false,
        observations: [{ id: 'pct-2', date: '2026-03-01', value: '23' }, { id: 'pct-1', date: '2026-01-01', value: '19.0' }] },
      { id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology', group_order: 0, report_order: 120, review: false,
        observations: [
          { id: 'vl-3', date: '2026-03-01', value: '<40' }, { id: 'vl-2', date: '2026-02-01', value: '<40' },
          { id: 'vl-1', date: '2026-01-01', value: '<20' },
        ] },
      { id: 'rpr', label: 'RPR', unit: '', reference: '', group: 'Immunology', group_order: 0, report_order: 130, review: false,
        observations: [{ id: 'rpr-2', date: '2026-03-01', value: '1:8' }, { id: 'rpr-1', date: '2026-01-01', value: '1:32' }] },
      { id: 'syphilis_ab', label: 'Syphilis Ab', unit: '', reference: 'Non Reactive', group: 'Immunology', group_order: 0, report_order: 140, review: false,
        observations: [{ id: 'syp-1', date: '2026-03-01', value: 'Non-reactive' }] },
      { id: 'alt', label: 'ALT', unit: 'U/L', reference: '0–40', group: 'Chemistry', group_order: 1, report_order: 300, review: true,
        observations: [
          { id: 'alt-3', date: '2026-03-01', value: '28' }, { id: 'alt-1', date: '2026-01-01', value: '23' },
          { id: 'alt-2', date: '2026-01-01', value: '24' },
        ] },
      { id: 'creatinine', label: 'Creatinine', unit: 'mg/dL', reference: '0.5–1.2', group: 'Chemistry', group_order: 1, report_order: 250, review: false,
        observations: [{ id: 'cr-2', date: '2026-03-01', value: '0.9' }, { id: 'cr-1', date: '2025-12-01', value: '1.0' }] },
      { id: 'creatinine', label: 'Creatinine', unit: 'mg/dL', reference: '0.6–1.3', group: 'Chemistry', group_order: 1, report_order: 250, review: false,
        observations: [{ id: 'cr-3', date: '2026-02-01', value: '1.1' }] },
      { id: 'egfr', label: 'eGFR', unit: '', reference: '', group: 'Chemistry', group_order: 1, report_order: 260, review: false,
        observations: [{ id: 'egfr-1', date: '2026-03-01', value: '95' }] },
      { id: 'test:legacy', label: 'Legacy assay', unit: '', reference: '', group: '', review: false,
        observations: [{ id: 'legacy-1', date: '2026-03-01', value: 'Negative' }] },
    ],
  };
}

function longCumulativeFixture(count = 42) {
  const groups = ['Immunology', 'Chemistry', 'Microbiology'];
  const rows = [];
  for (let index = 0; index < count; index++) {
    const groupIndex = Math.floor(index / 14);
    rows.push({
      id: `test:synthetic-${index + 1}`,
      label: `Synthetic cumulative investigation ${index + 1} with a long descriptive name`,
      unit: 'units/mL',
      reference: '0–1000',
      group: groups[groupIndex],
      group_order: groupIndex,
      report_order: index + 1,
      review: false,
      observations: [
        { id: `long-${index + 1}-b`, date: '2026-02-01', value: `Quantitative result value ${index + 1} with a long clinical comment suffix` },
        ...(index % 2 === 0 ? [{ id: `long-${index + 1}-a`, date: '2026-01-01', value: `Earlier result ${index + 1}` }] : []),
      ],
    });
  }
  return { dates: ['2026-02-01', '2026-01-01'], rows };
}

function snapshot(overrides = {}) {
  const { cumulative = cumulativeFixture(), hn = '1234/65-28', name = 'SYNTHETIC PATIENT', retrievedAt = '2026-12-25T10:30:00Z', labResults, reviewRequired } = overrides;
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true, retrieved_at: retrievedAt,
    patient: { hn, full_name: name, identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'female' },
    laboratory: {
      status: 'complete', scope: 'clinic_records', results: labResults || [], selected: {}, groups: [], review_required: reviewRequired || [],
      cumulative,
    },
    medications: { status: 'complete', history: [{ date: '2026-02-01', items: [{ name: 'SYNTHETIC MEDICATION', quantity: '30', instructions: '1 tablet daily' }] }] },
    ...(overrides.patient ? { patient: overrides.patient } : {}),
  };
}

function printoutPayload(body, overrides = {}) {
  return {
    schema_version: 1, hn: body.hn, retrieved_at: body.retrieved_at, cached: true, identity_verified: true,
    patient: { hn: body.hn, name: 'SYNTHETIC PATIENT', identification_number: '001-AA', dob: '1991-07-08', sex: 'female' },
    labs: [{ id: 'lab-1', date: '2026-02-01', test_name: 'CD4', result: '400', unit: 'cells/mm3', reference: '500–1500', source: 'detail', report_group: 'Immunology', group_order: 0, report_order: 100 }],
    visits: [{ date: '2026-02-01', scheme: 'Synthetic scheme', medications: [{ name: 'SYNTHETIC MEDICATION', quantity: '30', instructions: '1 tablet daily' }] }],
    sections: {
      connection: { state: 'ready', message: 'Connected' }, patient: { state: 'ready', message: 'Patient details loaded' },
      labs: { state: 'ready', message: 'Laboratory results loaded' }, rpr: { state: 'ready', message: 'Detailed laboratory results loaded' },
      visits: { state: 'ready', message: 'Medication history loaded' },
    },
    complete: true, ...overrides,
  };
}

const PRINT_MODULE = `
export async function preview(data) {
  window.__printoutPreviewCalls = (window.__printoutPreviewCalls || 0) + 1;
  window.__printoutPreviewData = data;
  const dialog = document.getElementById('pdf-dialog');
  const status = document.getElementById('pdf-status');
  const frame = document.getElementById('pdf-preview');
  const download = document.getElementById('pdf-download');
  const print = document.getElementById('pdf-print');
  if (!dialog || !status || !frame || !download || !print) throw new Error('Missing print preview dialog');
  print.disabled = false;
  download.href = 'blob:synthetic-patient-summary';
  status.textContent = 'Snapshot ready. Synthetic printout for ' + data.hn + ' at ' + data.retrieved_at;
  document.getElementById('pdf-close').onclick = () => dialog.close();
  dialog.showModal();
}
`;

async function open(page, { language = 'en', path: route = '/referral/', status = true, patientData = null, focus = status ? 'hn' : 'editor' } = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(lang => localStorage.setItem('documentLanguage', lang), language);
  if (status) await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  if (patientData) await page.route('**/api/v1/letter-data', r => r.fulfill({ json: patientData }));
  await page.goto(route);
  if (focus === 'hn') await expect(page.getByLabel('Patient HN')).toBeFocused();
  else await expect(page.locator('.tiptap')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
}

async function importPatient(page, hn = '1234/65-28') {
  const input = page.getByLabel('Patient HN');
  await input.fill(hn);
  await input.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Import patient|Apply patient data/ }).click();
  await expect(dialog).toHaveCount(0);
}

const canonicalTable = page => page.evaluate(() => {
  let table = null;
  clinical.editor.state.doc.descendants(node => { if (!table && node.type.name === 'table') table = node.toJSON(); });
  if (!table) return null;
  const text = node => (node.text || '') + (node.content || []).map(text).join('');
  return table.content.map(row => row.content.map(cell => ({ text: text(cell), colspan: cell.attrs?.colspan || 1, colwidth: cell.attrs?.colwidth || null })));
});

async function layout(page) {
  await page.evaluate(() => new Promise(resolve => { let frames = 0; const step = () => { if (++frames >= 20) resolve(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }));
  await page.waitForFunction(() => clinical.layout.stable === true);
}

async function generatePdf(page, name) {
  const bytes = await page.evaluate(async () => [...new Uint8Array(await (await PdfGenerator.generateBlob(clinical.payload().payload)).arrayBuffer())]);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'audit-020-'));
  const file = path.join(dir, `${name}.pdf`);
  writeFileSync(file, Buffer.from(bytes));
  try {
    const info = execFileSync('pdfinfo', [file], { encoding: 'utf8' });
    const pages = Number(info.match(/Pages:\s+(\d+)/)[1]);
    const text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
    const raw = execFileSync('pdftotext', ['-raw', file, '-'], { encoding: 'utf8' });
    const perPage = Array.from({ length: pages }, (_, index) => execFileSync('pdftotext', ['-f', String(index + 1), '-l', String(index + 1), '-layout', file, '-'], { encoding: 'utf8' }));
    const bbox = execFileSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8' });
    return { bytes, pages, text, raw, perPage, bbox };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const words = bbox => [...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/word>/g)].map(match => ({
  xMin: Number(match[1]), yMin: Number(match[2]), xMax: Number(match[3]), yMax: Number(match[4]), text: match[5],
}));

for (const language of ['en', 'th']) {
  test(`cumulative labs selects investigations and dates, preserves missing values and inserts a native editable table: ${language}`, async ({ page }) => {
    const dates = language === 'th' ? DATE_TH : DATE_EN;
    await open(page, { language, patientData: snapshot() });
    await importPatient(page);
    await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
    await expect(dialog).toBeVisible();
    const insert = dialog.locator('[data-insert-cumulative]');
    await expect(insert).toBeDisabled();
    const investigationBoxes = dialog.locator('.cumulative-panel').first().getByRole('checkbox');
    for (const box of await investigationBoxes.all()) await expect(box).not.toBeChecked();
    const dateBoxes = dialog.getByRole('checkbox', { name: dates[0], exact: true });
    await expect(dateBoxes).toBeChecked();
    for (const date of dates) await expect(dialog.getByRole('checkbox', { name: date, exact: true })).toBeChecked();
    await expect(dialog.locator('.empty-choices').first()).toContainText('Select investigations');

    const search = dialog.getByLabel('Search cumulative laboratory investigations');
    await search.fill('immun');
    await expect(dialog.getByRole('checkbox', { name: 'CD4', exact: true })).toBeVisible();
    await expect(dialog.getByRole('checkbox', { name: 'ALT', exact: true })).toHaveCount(0);
    await search.fill('');

    await dialog.getByRole('button', { name: 'Select all investigations', exact: true }).click();
    await expect(dialog.getByRole('checkbox', { name: 'ALT', exact: true })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Legacy assay', exact: true })).toBeChecked();
    await expect(dialog.locator('.cumulative-warning')).toBeVisible();
    await expect(dialog.locator('.cumulative-warning')).toContainText('6 dates');
    await expect(insert).toBeDisabled();
    const previewHeaders = await dialog.locator('.cumulative-preview tr').first().locator('th').allTextContents();
    expect(previewHeaders).toEqual([language === 'th' ? 'การตรวจ' : 'Investigation', ...dates, language === 'th' ? 'หน่วย · ค่าอ้างอิง' : 'Units · Reference range']);
    await expect(dialog.locator('.cumulative-preview')).toContainText(language === 'th' ? 'การตรวจ' : 'Investigation');
    await expect(dialog.locator('.cumulative-preview tbody')).toContainText(dates[5]);

    await dialog.getByRole('button', { name: 'Clear dates', exact: true }).click();
    await expect(insert).toBeDisabled();
    for (const date of dates.slice(0, 5)) await dialog.getByRole('checkbox', { name: date, exact: true }).check();
    await expect(dialog.locator('.cumulative-warning')).toBeHidden();
    await expect(insert).toBeEnabled();
    await expect(insert).toContainText('9 investigations');
    await expect(insert).toContainText('5 dates');

    const preview = await dialog.locator('.cumulative-preview tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.textContent)));
    expect(preview).toEqual([
      [language === 'th' ? 'การตรวจ' : 'Investigation', ...dates.slice(0, 5), language === 'th' ? 'หน่วย · ค่าอ้างอิง' : 'Units · Reference range'],
      ['Immunology'],
      ['CD4', '425', '400', '320', '300', '280', 'cells/mm3 · 500–1500'],
      ['CD4%', '23', '—', '19.0', '—', '—', '%'],
      ['HIV Viral Load', '<40', '<40', '<20', '—', '—', 'copies/mL · <40'],
      ['RPR', '1:8', '—', '1:32', '—', '—', '—'],
      ['Syphilis Ab', 'Non-reactive', '—', '—', '—', '—', 'Non Reactive'],
      ['Chemistry'],
      ['ALT', '28', '—', '23 · 24', '—', '—', 'U/L · 0–40'],
      ['Creatinine', '0.9', '—', '—', '1.0', '—', 'mg/dL · 0.5–1.2'],
      ['Creatinine', '—', '1.1', '—', '—', '—', 'mg/dL · 0.6–1.3'],
      ['eGFR', '95', '—', '—', '—', '—', '—'],
      ['Other reported tests'],
      ['Legacy assay', 'Negative', '—', '—', '—', '—', '—'],
    ]);
    expect(await page.evaluate(() => { let count = 0; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') count++; }); return count; })).toBe(0);

    await insert.click();
    await expect(dialog).toHaveCount(0);
    await layout(page);
    const table = await canonicalTable(page);
    expect(table).toHaveLength(14);
    expect(table[0].map(cell => cell.text)).toEqual(preview[0]);
    expect(table[1]).toMatchObject([{ text: 'Immunology', colspan: 7 }]);
    expect(table[2].map(cell => cell.text)).toEqual(preview[2]);
    expect(table[7].map(cell => cell.text)).toEqual(preview[7]);
    expect(table[10].map(cell => cell.text)).toEqual(preview[10]);
    expect(table[13].map(cell => cell.text)).toEqual(preview[13]);
    const widths = table[2].map(cell => cell.colwidth?.[0]);
    expect(widths[1]).toBeGreaterThanOrEqual(88);
    expect(widths[6]).toBeGreaterThan(widths[1]);
    expect(new Set(widths).size).toBeGreaterThan(1);

    await expect(page.locator('.tiptap table')).toHaveCount(1);
    await page.locator('.tiptap table').getByText('425', { exact: true }).click();
    await page.getByRole('button', { name: 'Table actions', exact: true }).click();
    const tools = page.getByRole('region', { name: 'Table', exact: true });
    await expect(tools).toBeVisible();
    await tools.getByRole('button', { name: 'Row', exact: true }).click();
    await expect(page.locator('.tiptap .selectedCell')).toHaveCount(7);
    await tools.getByRole('button', { name: 'Delete row', exact: true }).click();
    expect((await canonicalTable(page)).some(row => row[0].text === 'CD4')).toBe(false);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect((await canonicalTable(page)).some(row => row[0].text === 'CD4')).toBe(true);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    expect((await canonicalTable(page)).some(row => row[0].text === 'CD4')).toBe(false);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect((await canonicalTable(page)).some(row => row[0].text === 'CD4')).toBe(true);
    await page.getByRole('button', { name: 'Table actions', exact: true }).click();
    await tools.getByRole('button', { name: 'Delete entire table', exact: true }).click();
    await expect(page.locator('.tiptap table')).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.locator('.tiptap table')).toHaveCount(1);
  });
}

test('toolbar icons supplement existing labels, preserve Audit 016 typography and wrap responsively', async ({ page }) => {
  let lookups = 0;
  await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => { lookups++; return route.fulfill({ json: snapshot() }); });
  await open(page, { status: false, focus: 'hn' });
  expect(lookups).toBe(0);
  const buttons = await page.locator('.patient-lookup button:not([hidden])').evaluateAll(nodes => nodes.map(node => ({
    label: node.textContent.trim(), svg: node.querySelectorAll('svg').length, svgHidden: node.querySelector('svg')?.getAttribute('aria-hidden'),
    height: Math.round(node.getBoundingClientRect().height), fontSize: getComputedStyle(node).fontSize,
    disabled: node.disabled, tabIndex: node.tabIndex,
  })));
  for (const name of ['Fetch', 'Refresh', 'Labs', 'Cumulative labs', 'Medications', 'Print patient summary']) {
    const button = buttons.find(item => item.label === name);
    expect(button, name).toMatchObject({ svg: 1, svgHidden: 'true', height: 36, fontSize: '15px', tabIndex: 0 });
  }
  expect(buttons.find(item => item.label === 'Fetch').disabled).toBe(false);
  for (const name of ['Refresh', 'Labs', 'Cumulative labs', 'Medications', 'Print patient summary']) expect(buttons.find(item => item.label === name).disabled).toBe(true);
  await page.getByLabel('Patient HN').press('Tab');
  expect(await page.evaluate(() => {
    const { selection } = clinical.editor.state;
    for (let depth = selection.$from.depth; depth > 0; depth--) if (selection.$from.node(depth).type.name === 'field') return selection.$from.node(depth).attrs.id;
    return null;
  })).toBe('document.title');
  for (const width of [1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.locator('.patient-lookup')).toBeVisible();
  }
  await page.setViewportSize({ width: 1920, height: 900 });
  const rowSpread = await page.locator('.main-left > *').evaluateAll(nodes => {
    const tops = nodes.filter(node => node.getBoundingClientRect().width > 0).map(node => Math.round(node.getBoundingClientRect().top));
    return Math.max(...tops) - Math.min(...tops);
  });
  expect(rowSpread).toBeLessThan(12);
});

test('cumulative labs preserves patient isolation, template sanitisation, Thai PDF Unicode and date conventions', async ({ page }) => {
  const patientA = snapshot({ hn: '1234/65-28', name: 'SYNTHETIC ALPHA', retrievedAt: '2026-12-25T10:30:00Z' });
  const patientB = snapshot({ hn: '5678/65-28', name: 'SYNTHETIC BRAVO', retrievedAt: '2026-12-25T11:30:00Z', cumulative: {
    dates: ['2026-04-01'], rows: [{ id: 'viral_load', label: 'HIV Viral Load', unit: 'copies/mL', reference: '<40', group: 'Immunology', review: false, observations: [{ id: 'b-1', date: '2026-04-01', value: '<20' }] }],
  } });
  let current = patientA;
  await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', r => r.fulfill({ json: current }));
  await open(page, { language: 'th', status: false, focus: 'hn' });
  await importPatient(page, '1234/65-28');
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(dialog.getByRole('checkbox', { name: '01 มี.ค. 2569', exact: true })).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'HIV Viral Load', exact: true }).check();
  await dialog.getByRole('button', { name: 'Clear dates', exact: true }).click();
  await dialog.getByRole('checkbox', { name: '01 มี.ค. 2569', exact: true }).check();
  await dialog.getByRole('checkbox', { name: '01 ก.พ. 2569', exact: true }).check();
  await expect(dialog.locator('.cumulative-preview thead')).toHaveCount(0);
  expect(await dialog.locator('.cumulative-preview tr').first().locator('th').allTextContents()).toEqual(['การตรวจ', '01 มี.ค. 2569', '01 ก.พ. 2569', 'หน่วย · ค่าอ้างอิง']);
  await dialog.locator('[data-insert-cumulative]').click();
  await expect(dialog).toHaveCount(0);
  await layout(page);
  const pdf = await generatePdf(page, 'cumulative-thai');
  expect(pdf.pages).toBeGreaterThanOrEqual(1);
  expect(pdf.raw).toContain('HIV Viral Load');
  expect(pdf.raw.match(/<40/g)?.length).toBeGreaterThanOrEqual(2);
  expect(pdf.text).toContain('มี.ค. 2569');
  expect(pdf.raw).toMatch(/[\u0E00-\u0E7F]/);
  expect(pdf.raw).not.toMatch(/[\u200B\uFFFD]/);
  const contentWords = words(pdf.bbox).filter(word => word.yMin < 755 && word.yMax > 90);
  expect(Math.min(...contentWords.map(word => word.xMin))).toBeGreaterThan(35);
  expect(Math.max(...contentWords.map(word => word.xMax))).toBeLessThan(558);

  current = patientB;
  await page.getByLabel('Patient HN').fill('5678/65-28');
  await page.getByLabel('Patient HN').press('Enter');
  await page.getByRole('dialog', { name: 'Confirm patient identity' }).getByRole('button', { name: 'Import patient' }).click();
  await expect(page.locator('.tiptap')).not.toContainText('01 มี.ค. 2569');
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(dialog.getByRole('checkbox', { name: '01 เม.ย. 2569', exact: true })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: 'CD4', exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: 'HIV Viral Load', exact: true })).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await expect(page.locator('.template-mode-status')).toContainText('Editing template:');
  await page.evaluate(() => {
    const widths = [248, 216, 216, 232];
    const cell = (text, column, type = 'tableCell', colspan = 1) => ({ type, attrs: { colspan, rowspan: 1, colwidth: colspan === 1 ? [widths[column]] : null }, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
    clinical.editor.commands.insertContentAt(clinical.editor.state.doc.content.size - 1, {
      type: 'table', content: [
        { type: 'tableRow', content: [cell('Investigation', 0, 'tableHeader'), cell('01 Jan 2026', 1, 'tableHeader'), cell('01 Feb 2026', 2, 'tableHeader'), cell('Units · Reference range', 3, 'tableHeader')] },
        { type: 'tableRow', content: [cell('CD4', 0), cell('425', 1), cell('400', 2), cell('cells/mm3 · 500–1500', 3)] },
      ],
    });
  });
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByLabel('Template name').fill('Unsafe cumulative template');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
  await expect(page.locator('.validation-banner')).toContainText('Inserted patient-specific laboratory or medication tables cannot be saved as templates.');
});

test('cumulative multipage PDF repeats headers, preserves long names and results and keeps page geometry', async ({ page }) => {
  await open(page, { patientData: snapshot({ cumulative: longCumulativeFixture() }) });
  await importPatient(page);
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await dialog.getByRole('button', { name: 'Select all investigations', exact: true }).click();
  await dialog.locator('[data-insert-cumulative]').click();
  await expect(dialog).toHaveCount(0);
  await layout(page);
  const table = await canonicalTable(page);
  expect(table).toHaveLength(46);
  const pdf = await generatePdf(page, 'cumulative-multipage');
  expect(pdf.pages).toBeGreaterThanOrEqual(2);
  const normalized = pdf.raw.replace(/\s+/g, ' ');
  for (const value of ['Synthetic cumulative investigation 1 with a long descriptive name', 'Synthetic cumulative investigation 42 with a long descriptive name', 'Quantitative result value 42 with a long clinical comment suffix', 'Earlier result 41', 'units/mL · 0–1000', 'Immunology', 'Chemistry', 'Microbiology']) {
    expect(normalized).toContain(value);
  }
  const names = [...normalized.matchAll(/Synthetic cumulative investigation\s+(\d+)/g)].map(match => Number(match[1])).sort((a, b) => a - b);
  expect(names).toEqual(Array.from({ length: 42 }, (_, index) => index + 1));
  const quantitative = [...normalized.matchAll(/Quantitative result value\s+(\d+)/g)].map(match => Number(match[1])).sort((a, b) => a - b);
  expect(quantitative).toEqual(Array.from({ length: 42 }, (_, index) => index + 1));
  const earlier = [...normalized.matchAll(/Earlier result\s+(\d+)/g)].map(match => Number(match[1])).sort((a, b) => a - b);
  expect(earlier).toEqual(Array.from({ length: 21 }, (_, index) => index * 2 + 1));
  const tablePages = pdf.perPage.filter(text => text.includes('Investigation') && text.includes('Units'));
  expect(tablePages.length).toBeGreaterThanOrEqual(2);
  const bboxWords = words(pdf.bbox);
  const bodyWords = bboxWords.filter(word => word.yMin < 755 && word.yMax > 90);
  expect(Math.min(...bodyWords.map(word => word.xMin))).toBeGreaterThan(35);
  expect(Math.max(...bodyWords.map(word => word.xMax))).toBeLessThan(558);
  expect(pdf.raw).not.toMatch(/[\u200B\uFFFD]/);
});

test('cumulative PDF fits five dates readably while a sixth date warns before insertion', async ({ page }) => {
  await open(page, { language: 'en', patientData: snapshot() });
  await importPatient(page);
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await dialog.getByRole('checkbox', { name: 'CD4', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'ALT', exact: true }).check();
  await dialog.getByRole('checkbox', { name: 'Syphilis Ab', exact: true }).check();
  await expect(dialog.locator('.cumulative-warning')).toBeVisible();
  await expect(dialog.locator('.cumulative-warning')).toContainText('6 dates');
  await expect(dialog.locator('[data-insert-cumulative]')).toBeDisabled();
  await dialog.getByRole('checkbox', { name: '01 Oct 2025', exact: true }).uncheck();
  await expect(dialog.locator('.cumulative-warning')).toBeHidden();
  await dialog.locator('[data-insert-cumulative]').click();
  await expect(dialog).toHaveCount(0);
  await layout(page);
  const pdf = await generatePdf(page, 'cumulative-five-dates');
  const normalized = pdf.text.replace(/\s+/g, ' ');
  for (const value of ['01 Mar 2026', '01 Nov 2025', 'Units · Reference range', 'CD4', 'ALT', 'Syphilis Ab', '425', '23 · 24', 'Non-reactive', 'cells/mm3 · 500–1500', 'U/L · 0–40']) expect(normalized).toContain(value);
  expect(normalized).not.toContain('01 Oct 2025');
  const bboxWords = words(pdf.bbox);
  const bodyWords = bboxWords.filter(word => word.yMin < 755 && word.yMax > 90);
  expect(Math.min(...bodyWords.map(word => word.xMin))).toBeGreaterThan(35);
  expect(Math.max(...bodyWords.map(word => word.xMax))).toBeLessThan(558);
});

test('PatientData printout uses the confirmed snapshot, loading state, cancellation and leaves the letter unchanged', async ({ page }) => {
  const confirmed = snapshot();
  const requests = [];
  let mode = 'ok';
  let release = null;
  await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', r => r.fulfill({ json: confirmed }));
  await page.route('**/api/v1/letter-printout', async route => {
    const body = route.request().postDataJSON();
    requests.push({ body, headers: route.request().headers(), url: route.request().url() });
    if (mode === 'delay') await new Promise(resolve => { release = resolve; });
    try {
      if (mode === 'error') return await route.fulfill({ status: 409, json: { schema_version: 1, error: { code: 'SNAPSHOT_CHANGED', message: 'changed' } } });
      return await route.fulfill({ status: 200, headers: { 'cache-control': 'no-store' }, json: printoutPayload(body) });
    } catch {}
  });
  await page.route('**/patient-printout/static/print.js', r => r.fulfill({ contentType: 'text/javascript', body: PRINT_MODULE }));
  await open(page, { status: false, focus: 'hn' });
  const printout = page.getByRole('button', { name: 'Print patient summary', exact: true });
  await expect(printout).toBeDisabled();
  await importPatient(page);
  await expect(printout).toBeEnabled();
  await expect(printout).toHaveText('Print patient summary');
  await expect(printout.locator('svg')).toHaveCount(1);
  const before = await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()));
  await page.evaluate(() => { window.__letterPdfMake = window.pdfMake; });
  await page.getByLabel('Patient HN').fill('9999/65-28');
  mode = 'delay';
  await printout.click();
  await expect(page.locator('[data-patient-status]')).toHaveText('Preparing PatientData printout…');
  await expect(printout).toBeDisabled();
  await expect(page.locator('[data-patient-cancel]')).toBeVisible();
  await expect.poll(() => typeof release).toBe('function');
  await printout.evaluate(node => node.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(requests).toHaveLength(1);
  await page.locator('[data-patient-cancel]').click();
  release?.();
  await expect(page.locator('[data-patient-status]')).toHaveText('PatientData printout cancelled.');
  await expect(printout).toBeEnabled();
  mode = 'ok';
  await printout.click();
  const dialog = page.locator('#pdf-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.locator('#pdf-title')).toHaveText('A4 print preview');
  await expect(page.locator('#pdf-status')).toContainText('Snapshot ready');
  await expect(page.locator('#pdf-preview')).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1].url).not.toContain('?');
  expect(requests[1].headers.authorization).toBeUndefined();
  expect(requests[1].body).toEqual({ hn: '1234/65-28', retrieved_at: confirmed.retrieved_at });
  await expect(page.locator('[data-patient-status]')).toHaveText('PatientData printout cancelled.');
  expect(await page.evaluate(() => window.__printoutPreviewCalls)).toBe(1);
  expect(await page.evaluate(() => window.__printoutPreviewData.hn)).toBe('1234/65-28');
  expect(await page.evaluate(() => window.pdfMake === window.__letterPdfMake)).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()))).toBe(before);
  await page.locator('#pdf-close').click();
  await expect(dialog).toBeHidden();
  await expect(printout).toBeFocused();

  mode = 'error';
  await printout.click();
  await expect(page.locator('.toast')).toContainText('PatientData printout unavailable');
  await expect(page.locator('.toast')).toContainText('Refresh');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => JSON.stringify(clinical.editor.getJSON()))).toBe(before);
  expect(await page.evaluate(() => window.__printoutPreviewCalls)).toBe(1);
});

test('PatientData printout discards stale responses when the patient session changes', async ({ page }) => {
  const alpha = snapshot({ hn: '1234/65-28', name: 'SYNTHETIC ALPHA' });
  const bravo = snapshot({ hn: '5678/65-28', name: 'SYNTHETIC BRAVO', retrievedAt: '2026-12-25T11:30:00Z' });
  let current = alpha;
  let releasePrintout = null;
  let printoutStarted = 0;
  const failed = [];
  page.on('requestfailed', request => { if (request.url().includes('/api/v1/letter-printout')) failed.push(request.failure()?.errorText || 'failed'); });
  await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', r => r.fulfill({ json: current }));
  await page.route('**/api/v1/letter-printout', async route => {
    const body = route.request().postDataJSON();
    printoutStarted++;
    await new Promise(resolve => { releasePrintout = resolve; });
    try { return await route.fulfill({ status: 200, json: printoutPayload(body) }); } catch {}
  });
  await page.route('**/patient-printout/static/print.js', r => r.fulfill({ contentType: 'text/javascript', body: PRINT_MODULE }));
  await open(page, { status: false, focus: 'hn' });
  await importPatient(page);
  await page.getByRole('button', { name: 'Print patient summary', exact: true }).click();
  await expect.poll(() => printoutStarted).toBe(1);
  await expect(page.locator('[data-patient-status]')).toHaveText('Preparing PatientData printout…');
  current = bravo;
  await page.getByLabel('Patient HN').fill('5678/65-28');
  await page.getByLabel('Patient HN').press('Enter');
  await page.getByRole('dialog', { name: 'Confirm patient identity' }).getByRole('button', { name: 'Import patient' }).click();
  await expect(page.locator('.tiptap [data-field-id="patient.name"] .field-content')).toHaveText('SYNTHETIC BRAVO');
  releasePrintout?.();
  await page.waitForTimeout(200);
  expect(failed.length).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#pdf-dialog')).toBeHidden();
  expect(await page.evaluate(() => window.__printoutPreviewCalls || 0)).toBe(0);
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(dialog.getByRole('checkbox', { name: '01 Mar 2026', exact: true })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-patient-status]')).not.toContainText('Preparing PatientData printout');
});
