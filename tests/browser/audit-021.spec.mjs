import { test, expect } from '@playwright/test';

const SCROLL_DATES = [
  '2026-03-01', '2026-02-01', '2026-01-01', '2025-12-01', '2025-11-01', '2025-10-01',
  '2025-09-01', '2025-08-01', '2025-07-01', '2025-06-01', '2025-05-01', '2025-04-01',
];

function scrollCumulative() {
  const groups = ['Immunology', 'Chemistry', 'Microbiology'];
  const rows = Array.from({ length: 24 }, (_, index) => ({
    id: `test:synthetic-scroll-${index + 1}`,
    label: `Synthetic cumulative investigation ${index + 1} with a long descriptive name`,
    unit: 'units/mL',
    reference: '0–1000',
    group: groups[Math.floor(index / 8)],
    group_order: Math.floor(index / 8),
    report_order: index + 1,
    review: false,
    observations: [{ id: `scroll-${index + 1}`, date: SCROLL_DATES[index % SCROLL_DATES.length], value: `Result ${index + 1}` }],
  }));
  return { dates: SCROLL_DATES, rows };
}

function snapshot() {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true, retrieved_at: '2026-12-25T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'female' },
    laboratory: {
      status: 'complete', scope: 'clinic_records', results: [], selected: {}, groups: [], review_required: [],
      cumulative: scrollCumulative(),
    },
    medications: { status: 'complete', history: [] },
  };
}

async function open(page, options = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  if (options.status !== false) await page.route('**/api/v1/patient-data-status', r => r.fulfill({ json: { enabled: true } }));
  if (options.patientData) await page.route('**/api/v1/letter-data', r => r.fulfill({ json: options.patientData }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
}

async function importPatient(page) {
  const input = page.getByLabel('Patient HN');
  await input.fill('1234/65-28');
  await input.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Import patient|Apply patient data/ }).click();
  await expect(dialog).toHaveCount(0);
}

test('patient toolbar follows the final order, label, icons and Audit 016 typography', async ({ page }) => {
  await open(page, { patientData: snapshot() });
  const labels = await page.locator('.patient-lookup button:not([hidden])').evaluateAll(nodes => nodes.map(node => node.textContent.trim()));
  expect(labels).toEqual(['Fetch', 'Refresh', 'Labs', 'Cumulative labs', 'Medications', 'Print patient summary']);
  const printout = page.getByRole('button', { name: 'Print patient summary', exact: true });
  await expect(printout).toBeDisabled();
  await expect(printout).toHaveAttribute('title', 'Print patient summary from PatientData');
  await expect(printout.locator('svg')).toHaveCount(1);
  await expect(printout.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('button', { name: 'PatientData printout', exact: true })).toHaveCount(0);
  await importPatient(page);
  await expect(printout).toBeEnabled();
  const metrics = await printout.evaluate(node => ({
    height: Math.round(node.getBoundingClientRect().height),
    fontSize: getComputedStyle(node).fontSize,
    order: [...node.closest('.patient-lookup').querySelectorAll('button:not([hidden])')].indexOf(node),
  }));
  expect(metrics).toEqual({ height: 36, fontSize: '15px', order: 5 });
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
});

test('cumulative investigation, date and preview scroll regions have visible native scrollbars and remain usable', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { patientData: snapshot() });
  await importPatient(page);
  await page.getByRole('button', { name: 'Cumulative labs', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Cumulative laboratory table' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Select all investigations', exact: true }).click();
  const invList = dialog.locator('.cumulative-list').first();
  const dateList = dialog.locator('.cumulative-date-list');
  const preview = dialog.locator('.cumulative-preview-host');
  await expect(dialog.locator('.cumulative-warning')).toBeVisible();
  await expect(dialog.locator('.cumulative-warning')).toContainText('12 dates');
  await expect(dialog.locator('[data-insert-cumulative]')).toBeDisabled();

  const metrics = await page.evaluate(() => {
    const read = selector => {
      const node = document.querySelector(selector), style = getComputedStyle(node), rect = node.getBoundingClientRect();
      return {
        overflowX: style.overflowX, overflowY: style.overflowY, scrollbarWidth: style.scrollbarWidth,
        scrollbarGutter: style.scrollbarGutter, scrollbarColor: style.scrollbarColor,
        scrollWidth: node.scrollWidth, clientWidth: node.clientWidth,
        scrollHeight: node.scrollHeight, clientHeight: node.clientHeight,
        offsetWidth: node.offsetWidth, offsetHeight: node.offsetHeight,
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      };
    };
    const dialog = document.querySelector('dialog.cumulative-dialog').getBoundingClientRect();
    const host = document.querySelector('.cumulative-preview-host').getBoundingClientRect();
    return {
      investigations: read('.cumulative-list:not(.cumulative-date-list)'),
      dates: read('.cumulative-date-list'),
      preview: read('.cumulative-preview-host'),
      dialog: { left: dialog.left, right: dialog.right, top: dialog.top, bottom: dialog.bottom },
      host: { left: host.left, right: host.right, top: host.top, bottom: host.bottom },
      viewport: { width: innerWidth, height: innerHeight },
      pageOverflow: document.documentElement.scrollWidth > innerWidth,
      autoScrollbarRule: [...document.styleSheets].some(sheet => {
        try { return [...sheet.cssRules].some(rule => rule.cssText.includes('scrollbar-width: auto')); } catch { return false; }
      }),
    };
  });
  expect(metrics.autoScrollbarRule).toBe(true);
  for (const region of [metrics.investigations, metrics.dates]) {
    expect(region.overflowY).toBe('auto');
    // Playwright's headless Firefox reports overlay scrollbars as scrollbar-width: none even for the explicit auto rule.
    expect(region.scrollbarWidth).toBe(browserName === 'firefox' ? 'none' : 'auto');
    expect(region.scrollbarGutter).toBe('stable');
    expect(region.scrollbarColor).toBe('auto');
    expect(region.scrollHeight).toBeGreaterThan(region.clientHeight + 20);
    if (browserName === 'chromium') expect(region.offsetWidth - region.clientWidth).toBe(14);
  }
  expect(metrics.preview.overflowX).toBe('auto');
  expect(metrics.preview.overflowY).toBe('auto');
  expect(metrics.preview.scrollbarWidth).toBe(browserName === 'firefox' ? 'none' : 'auto');
  expect(metrics.preview.scrollbarGutter).toBe('stable');
  expect(metrics.preview.scrollbarColor).toBe('auto');
  if (browserName === 'chromium') expect(metrics.preview.offsetWidth - metrics.preview.clientWidth).toBe(14);
  expect(metrics.preview.scrollHeight).toBeGreaterThan(metrics.preview.clientHeight + 20);
  expect(metrics.preview.scrollWidth).toBeGreaterThan(metrics.preview.clientWidth + 20);
  expect(metrics.pageOverflow).toBe(false);
  for (const box of [metrics.dialog, metrics.host, metrics.investigations, metrics.dates, metrics.preview]) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(metrics.viewport.width);
    expect(box.bottom).toBeLessThanOrEqual(metrics.viewport.height);
  }
  if (browserName === 'chromium') {
    const pseudo = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector('.cumulative-preview-host'), '::-webkit-scrollbar');
      const thumb = getComputedStyle(document.querySelector('.cumulative-preview-host'), '::-webkit-scrollbar-thumb');
      const list = getComputedStyle(document.querySelector('.cumulative-list'), '::-webkit-scrollbar');
      return { width: style.width, height: style.height, thumb: thumb.backgroundColor, listWidth: list.width };
    });
    expect(pseudo).toEqual({ width: '12px', height: '12px', thumb: 'rgb(159, 177, 185)', listWidth: '12px' });
  }

  for (const selector of ['.cumulative-list:not(.cumulative-date-list)', '.cumulative-date-list']) {
    const node = dialog.locator(selector);
    const box = await node.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 240);
    await expect.poll(() => node.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  }

  const previewBox = await preview.boundingBox();
  await preview.focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => preview.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await page.waitForTimeout(120);
  await page.mouse.move(previewBox.x + previewBox.width / 2, previewBox.y + previewBox.height / 2);
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 320);
  await page.keyboard.up('Shift');
  await expect.poll(() => preview.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  await preview.evaluate(el => el.scrollTo(0, 0));
  await page.mouse.wheel(0, 240);
  await expect.poll(() => preview.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  // Headless Chromium/Firefox do not hit-test native scrollbar thumbs with synthetic mouse drags;
  // native scrollbar styling and overflow are asserted above, with wheel/keyboard scrolling exercised here.

  await dialog.getByRole('button', { name: 'Clear dates', exact: true }).click();
  for (const date of ['01 Mar 2026', '01 Feb 2026', '01 Jan 2026', '01 Dec 2025', '01 Nov 2025']) {
    await dialog.getByRole('checkbox', { name: date, exact: true }).check();
  }
  await expect(dialog.locator('.cumulative-warning')).toBeHidden();
  await expect(dialog.locator('[data-insert-cumulative]')).toBeEnabled();
  await dialog.locator('[data-insert-cumulative]').click();
  await expect(dialog).toHaveCount(0);
  await page.waitForFunction(() => clinical.layout.stable === true);
  await expect(page.locator('.tiptap table')).toHaveCount(1);
});
