import { expect, test } from '@playwright/test';
import { openInsert } from './insert-helpers.mjs';
import { removeSection } from './section-helpers.mjs';

const PAGE = { width: 210 * 96 / 25.4, height: 297 * 96 / 25.4, top: 34 * 96 / 25.4, bottom: 30 * 96 / 25.4, side: 15 * 96 / 25.4, gap: 24 };

function labSnapshot(count = 45) {
  const results = Array.from({ length: count }, (_, index) => ({
    id: `synthetic-lab-${index + 1}`,
    test: `Sputum AFB and Mycobacterium tuberculosis culture sample ${index + 1} with a long investigation name`,
    result: `Positive ${index + 1} with a long qualitative result string`,
    unit: '',
    date: '2025-10-07',
    reference: `Negative / Not detected / 0.60–1.20 mg/dL range ${index + 1}`,
    report_group: 'Microbiology',
  }));
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-25T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', salutation: 'MR.', identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'male' },
    laboratory: { status: 'complete', scope: 'clinic_records', results, selected: {}, groups: [{ name: 'Microbiology', order: 0, ids: results.map(record => record.id) }], review_required: [] },
    medications: { status: 'complete', history: [] },
  };
}

function medicationSnapshot(count = 35) {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-25T10:30:00Z',
    patient: { hn: '1234/65-28', full_name: 'SYNTHETIC PATIENT', salutation: 'MR.', identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'male' },
    laboratory: { status: 'complete', scope: 'clinic_records', results: [], selected: {}, groups: [], review_required: [] },
    medications: {
      status: 'complete',
      history: Array.from({ length: count }, (_, index) => ({
        date: `2026-${String((index % 12) + 1).padStart(2, '0')}-${String((index % 27) + 1).padStart(2, '0')}`,
        items: [{ id: `synthetic-med-${index + 1}`, name: `SYNTHETIC MEDICATION ${index + 1}`, quantity: `${index + 1}`, instructions: `Take ${index + 1} tablet orally once daily with a long clinician direction that wraps naturally` }],
      })),
    },
  };
}

async function open(page, options = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(language => localStorage.setItem('documentLanguage', language), options.language || 'en');
  if (options.patient) {
    await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
    await page.route('**/api/v1/letter-data', route => route.fulfill({ json: options.patient }));
  }
  await page.goto(options.path || '/referral/');
  await expect(page.locator('.tiptap')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
}

async function importPatient(page) {
  await page.getByLabel('Patient HN').fill('1234/65-28');
  await page.getByLabel('Patient HN').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
}

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => { let frames = 0; const step = () => { if (++frames >= 20) resolve(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }));
  await page.waitForFunction(() => clinical.layout.stable === true);
  await page.waitForFunction(() => { const continuous = document.querySelector('.document-surface')?.classList.contains('continuous-view'); return document.querySelectorAll('.paper-layer > .paper').length === (continuous ? 0 : clinical.layout.pages); });
}

async function tableMetrics(page) {
  return page.evaluate(() => {
    const PAGE = { width: 210 * 96 / 25.4, height: 297 * 96 / 25.4, top: 34 * 96 / 25.4, bottom: 30 * 96 / 25.4, side: 15 * 96 / 25.4, gap: 24 };
    const root = document.querySelector('.tiptap'), rootRect = root.getBoundingClientRect(), style = getComputedStyle(root);
    const scale = Number(document.querySelector('.document-surface')?.dataset.zoom) || 1;
    const contentLeft = parseFloat(style.paddingLeft), contentRight = rootRect.width / scale - parseFloat(style.paddingRight);
    const wrapper = root.querySelector('.tableWrapper'), table = wrapper?.querySelector('table');
    if (!table) return { tables: 0 };
    const tableRect = table.getBoundingClientRect();
    const left = (tableRect.left - rootRect.left) / scale, right = (tableRect.right - rootRect.left) / scale;
    const tables = [];
    clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node); });
    let canonicalHeaderRows = 0;
    if (tables[0]?.firstChild) { const row = tables[0].firstChild; canonicalHeaderRows = [...Array(row.childCount).keys()].every(i => row.child(i).type.name === 'tableHeader') ? 1 : 0; }
    const headers = [...root.querySelectorAll('tr.table-continuation-header')].map(node => {
      const rect = node.getBoundingClientRect();
      const top = (rect.top - rootRect.top) / scale, bottom = (rect.bottom - rootRect.top) / scale;
      const page = Math.floor(top / (PAGE.height + PAGE.gap));
      return {
        cells: [...node.querySelectorAll('th,td')].map(cell => cell.textContent.trim()),
        editable: node.getAttribute('contenteditable'), hidden: node.getAttribute('aria-hidden'),
        top, bottom, page, pageTop: page * (PAGE.height + PAGE.gap) + PAGE.top, pageEnd: page * (PAGE.height + PAGE.gap) + PAGE.height - PAGE.bottom,
        pointerEvents: getComputedStyle(node).pointerEvents,
        nextRowTop: node.nextElementSibling ? (node.nextElementSibling.getBoundingClientRect().top - rootRect.top) / scale : null,
        fieldCount: node.querySelectorAll('[data-field-id]').length,
      };
    });
    const rows = [...table.querySelectorAll('tbody > tr:not(.table-continuation-header)')];
    const rowGeometry = rows.map((row, index) => {
      const rect = row.getBoundingClientRect(), top = (rect.top - rootRect.top) / scale, bottom = (rect.bottom - rootRect.top) / scale;
      const page = Math.floor(top / (PAGE.height + PAGE.gap));
      return { index, top, bottom, page, pageTop: page * (PAGE.height + PAGE.gap) + PAGE.top, pageEnd: page * (PAGE.height + PAGE.gap) + PAGE.height - PAGE.bottom };
    });
    return {
      tables: root.querySelectorAll('table').length, canonicalTables: tables.length, canonicalColumns: tables[0]?.firstChild ? [...Array(tables[0].firstChild.childCount).keys()].map(i => tables[0].firstChild.child(i).attrs.colwidth?.[0]) : [],
      canonicalRows: rows.length, canonicalHeaderRows,
      contentLeft, contentRight, tableLeft: left, tableRight: right, tableWidth: tableRect.width / scale, overflowLeft: contentLeft - left, overflowRight: right - contentRight,
      wrapperClientWidth: wrapper.clientWidth, wrapperScrollWidth: wrapper.scrollWidth,
      headers, rows: rowGeometry, pages: clinical.layout.pages, stable: clinical.layout.stable,
    };
  });
}


for (const language of ['th', 'en']) {
  test(`HIV hierarchy keeps ART supply and optional OI prophylaxis as editable bullets: ${language}`, async ({ page, browserName }) => {
    await open(page, { language });
    await page.evaluate(() => clinical.addSections(['hiv']));
    await settle(page);
    const art = page.locator('.tiptap [data-section-id="hiv"] [data-section-id="art"]');
    await expect(art).toHaveCount(1);
    const artList = await art.evaluate(node => ({
      directParagraphs: [...node.children].filter(child => child.tagName === 'P' && getComputedStyle(child).display !== 'none').length,
      items: [...node.querySelectorAll(':scope > ul > li')].filter(li => getComputedStyle(li).display !== 'none').map(li => { const clone = li.cloneNode(true); clone.querySelectorAll('button').forEach(button => button.remove()); return clone.textContent.replace(/\u200B/g, ''); }),
    }));
    expect(artList.directParagraphs).toBe(0);
    const artLabel = language === 'th' ? 'สูตรยา ART ปัจจุบัน' : 'Current ART regimen';
    const supply = language === 'th'
      ? 'ผู้ป่วยรับยาต้านไวรัสครั้งล่าสุดเมื่อวันที่ 10 ต.ค. 2569 โดยได้รับยาเพียงพอสำหรับ 60 วัน'
      : 'The patient last collected antiretroviral medication on 10 Oct 2026 and received a 60-day supply.';
    expect(artList.items.some(text => text.includes(artLabel))).toBe(true);
    expect(artList.items.some(text => text.includes(supply))).toBe(true);
    expect(await page.locator('.tiptap [data-field-id="pickup.date"]').evaluate(node => Boolean(node.closest('[data-section-id="art"] > ul > li')))).toBe(true);
    expect(await page.locator('.tiptap [data-field-id="pickup.days"]').first().evaluate(node => Boolean(node.closest('[data-section-id="art"] > ul > li')))).toBe(true);

    await openInsert(page, 'hiv.optional');
    const menu = page.getByRole('dialog', { name: 'Insert', exact: true });
    await menu.locator('[data-section-choice="oi"]').check();
    await menu.getByRole('button', { name: 'Insert selected blocks', exact: true }).click();
    await expect(page.locator('.tiptap [data-section-id="hiv"] [data-section-id="oi"]')).toHaveCount(1);
    await expect(page.locator('.tiptap [data-insertion-point="hiv.optional"] > button')).toBeHidden();
    const oi = page.locator('.tiptap [data-section-id="hiv"] [data-section-id="oi"]');
    const oiLabel = language === 'th' ? 'ยาป้องกันการติดเชื้อฉวยโอกาส (OI prophylaxis)' : 'Opportunistic infection prophylaxis';
    await expect(oi.locator(':scope > ul > li').first()).toContainText(oiLabel);
    const detail = page.locator('.tiptap [data-field-id="oi.details"]');
    await expect(detail.locator('.field-content')).toHaveText('TMP/SMX 80/400 mg');
    const nested = oi.locator('ul ul > li');
    await expect(nested).toHaveCount(1);
    await expect(nested.first()).toContainText('TMP/SMX 80/400 mg');
    const oiText = await oi.evaluate(node => node.textContent.replace(/\u200B/g, ''));
    expect(oiText).not.toMatch(/tablet|capsule|daily|weekly|\bOD\b|oral|วันละ|เม็ด|แคปซูล/i);
    expect(oiText).not.toMatch(/TMX\/SMP/);

    if (browserName === 'firefox') {
      await detail.locator('.field-content').click();
      let reached = false;
      for (let step = 0; step < 6; step++) {
        const state = await page.evaluate(() => { const selection = clinical.editor.state.selection; let listItem = false; for (let depth = selection.$from.depth; depth > 0; depth--) if (selection.$from.node(depth).type.name === 'listItem') { listItem = true; break; } return { parent: selection.$from.parent.type.name, listItem }; });
        if (state.parent === 'paragraph' && state.listItem) { reached = true; break; }
        await page.keyboard.press('ArrowRight');
      }
      expect(reached).toBe(true);
    } else {
      await detail.locator('.field-content').click();
      const paragraph = oi.locator('ul ul > li > p').first();
      const box = await paragraph.boundingBox();
      await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
    }
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Fluconazole 400 mg 1 tab oral weekly');
    await expect(oi.locator('ul ul > li')).toHaveCount(2);
    await expect(oi.locator('ul ul > li').nth(1)).toContainText('Fluconazole 400 mg 1 tab oral weekly');
    const pdf = await page.evaluate(() => {
      const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : !value || typeof value !== 'object' ? '' : (typeof value.text === 'string' ? value.text : flatten(value.text)) + flatten(value.stack) + flatten(value.ul) + flatten(value.ol);
      return flatten(clinical.payload().payload.content);
    });
    expect(pdf).toContain(oiLabel);
    expect(pdf).toContain('TMP/SMX 80/400 mg');
    expect(pdf).toContain('Fluconazole 400 mg 1 tab oral weekly');
    expect(pdf).toContain(language === 'th' ? 'ผู้ป่วยรับยาต้านไวรัสครั้งล่าสุดเมื่อวันที่ 10 ต.ค. 2569 โดยได้รับยาเพียงพอสำหรับ 60 วัน' : 'The patient last collected antiretroviral medication on 10 Oct 2026 and received a 60-day supply.');

    await removeSection(page, 'oi');
    await expect(page.locator('.tiptap [data-section-id="oi"]')).toHaveCount(0);
    await expect(page.locator('.tiptap [data-insertion-point="hiv.optional"] > button')).toBeVisible();
    const afterRemoval = await page.evaluate(() => {
      const flatten = value => Array.isArray(value) ? value.map(flatten).join('') : !value || typeof value !== 'object' ? '' : (typeof value.text === 'string' ? value.text : flatten(value.text)) + flatten(value.stack) + flatten(value.ul) + flatten(value.ol);
      return flatten(clinical.payload().payload.content);
    });
    expect(afterRemoval).not.toContain(oiLabel);
    expect(afterRemoval).not.toContain('TMP/SMX 80/400 mg');
  });
}

test('document types stay separate from custom template names, save activates, rename preserves identity and long names use ellipsis', async ({ page }) => {
  await open(page, { path: '/free-form-letter/' });
  const selector = page.getByLabel('Document template');
  await expect(selector.locator('option')).toHaveCount(4);
  expect(await selector.locator('option').allTextContents()).toEqual(['Medical Referral Letter', 'Medical Certificate', 'Medication Certificate for Travel', 'Free-form / Custom Letter']);
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Reusable assessment wording');
  });
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByLabel('Template name').fill('');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enter a template name before saving.' })).toBeVisible();
  await expect(page.getByText(/^Editing template:/)).toBeVisible();
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByLabel('Template name').fill('  HIV Referral  ');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Template saved in this browser.' })).toBeVisible();
  const trigger = page.locator('[data-templates]');
  await expect(trigger).toContainText('HIV Referral');
  await expect(trigger).toHaveAttribute('aria-label', 'Templates');
  await expect(selector.locator('option')).toHaveCount(4);
  await expect(selector).toHaveValue('freeform');
  await expect(selector.locator('option', { hasText: 'HIV Referral' })).toHaveCount(0);
  const stored = () => page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('clinical-document-templates', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction('definitions', 'readonly'), all = tx.objectStore('definitions').getAll();
      all.onsuccess = () => { db.close(); resolve(all.result); };
      all.onerror = () => reject(all.error);
    };
  }));
  const [original] = await stored();
  expect(original).toMatchObject({ name: 'HIV Referral', documentType: 'freeform', language: 'en' });

  await trigger.click();
  const activeItem = page.locator('.template-item.is-active');
  await expect(activeItem).toContainText('HIV Referral');
  await expect(activeItem.locator('.template-active')).toHaveText('✓');
  const actions = activeItem.locator('.template-actions button');
  await expect(actions).toHaveText(['Edit Template', 'Rename Template', 'Export Template', 'Delete Template']);
  await activeItem.getByRole('button', { name: 'Rename Template', exact: true }).click();
  await expect(page.getByLabel('Template name')).toHaveValue('HIV Referral');
  await page.getByLabel('Template name').fill('   ');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enter a template name before saving.' })).toBeVisible();
  await page.getByLabel('Template name').fill('  TB Referral  ');
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Template renamed in this browser.' })).toBeVisible();
  await expect(trigger).toContainText('TB Referral');
  const [renamed] = await stored();
  expect(renamed.id).toBe(original.id);
  expect(renamed.name).toBe('TB Referral');
  expect(renamed.documentType).toBe(original.documentType);
  expect(renamed.language).toBe(original.language);
  expect(renamed.createdAt).toBe(original.createdAt);
  expect(renamed.document).toEqual(original.document);
  await expect(page.locator('.tiptap')).toContainText('Reusable assessment wording');

  const longName = `TB Referral ${'Long Custom Template Name '.repeat(5)}`.trim().slice(0, 100);
  await trigger.click();
  await page.locator('.template-item.is-active').getByRole('button', { name: 'Rename Template', exact: true }).click();
  await page.getByLabel('Template name').fill(longName);
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(trigger).toContainText(longName.slice(0, 20));
  await expect(trigger).toHaveAttribute('title', longName);
  const metrics = await page.evaluate(() => {
    const button = document.querySelector('[data-templates]'), style = getComputedStyle(button);
    const selectorStyle = getComputedStyle(document.querySelector('[aria-label="Document template"]'));
    return {
      width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height,
      fontSize: style.fontSize, fontFamily: style.fontFamily, boxSizing: style.boxSizing,
      labelScroll: button.querySelector('.templates-trigger-label').scrollWidth,
      labelClient: button.querySelector('.templates-trigger-label').clientWidth,
      selectorFontSize: selectorStyle.fontSize, overflow: document.documentElement.scrollWidth > innerWidth,
    };
  });
  expect(metrics.width).toBeLessThanOrEqual(192);
  expect(metrics.height).toBe(36);
  expect(metrics.fontSize).toBe('15px');
  expect(metrics.fontSize).toBe(metrics.selectorFontSize);
  expect(metrics.fontFamily).toBe('Sarabun, sans-serif');
  expect(metrics.boxSizing).toBe('border-box');
  expect(metrics.labelScroll).toBeGreaterThan(metrics.labelClient);
  expect(metrics.overflow).toBe(false);
  await expect(selector.locator('option')).toHaveCount(4);
  await selector.selectOption('medical');
  await expect(selector).toHaveValue('medical');
  await expect(trigger).toContainText('Templates');
  await expect(page.locator('.tiptap')).not.toContainText('Reusable assessment wording');
  await selector.selectOption('freeform');
  await expect(trigger).toContainText('Templates');
  await expect(page.locator('.tiptap')).not.toContainText('Reusable assessment wording');
});

test('patient identity typed as ordinary template text is refused', async ({ page }) => {
  await open(page, { path: '/free-form-letter/' });
  await page.evaluate(() => clinical.setValue('patient.name', 'SYNTHETIC SESSION PATIENT'));
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'SYNTHETIC SESSION PATIENT');
  });
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  await page.getByLabel('Template name').fill('Unsafe identity');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'patient-specific information' })).toBeVisible();
  await expect(page.getByText(/^Editing template:/)).toBeVisible();
  const stored = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('clinical-document-templates', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { const db = request.result, tx = db.transaction('definitions', 'readonly'), all = tx.objectStore('definitions').getAll(); all.onsuccess = () => { db.close(); resolve(all.result.length); }; all.onerror = () => reject(all.error); };
  }));
  expect(stored).toBe(0);
});

test('Page Layout tables fit the page, repeat visual headers on continuation pages and preserve canonical content in both views and PDF', async ({ page }) => {
  await open(page, { patient: labSnapshot() });
  await importPatient(page);
  await page.getByRole('button', { name: 'Labs', exact: true }).click();
  const labs = page.getByRole('dialog', { name: 'Laboratory Observations' });
  await labs.getByRole('button', { name: 'Select all dates', exact: true }).click();
  await labs.getByRole('button', { name: 'Insert table (45)', exact: true }).click();
  await settle(page);
  await expect(page.locator('.tiptap tr.table-continuation-header').first()).toBeVisible();
  for (const zoom of [75, 100, 125]) {
    await page.locator('.zoom-controls input[type=range]').evaluate((input, value) => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })); }, zoom);
    await page.waitForTimeout(100);
    const metrics = await tableMetrics(page);
    expect(metrics.canonicalTables, `zoom ${zoom}`).toBe(1);
    expect(metrics.canonicalRows, `zoom ${zoom}`).toBe(46);
    expect(metrics.canonicalHeaderRows, `zoom ${zoom}`).toBe(1);
    expect(metrics.canonicalColumns).toEqual([224, 190, 156, 108]);
    expect(metrics.tableLeft, `zoom ${zoom}`).toBeGreaterThanOrEqual(metrics.contentLeft - 0.75);
    expect(metrics.tableRight, `zoom ${zoom}`).toBeLessThanOrEqual(metrics.contentRight + 0.75);
    expect(metrics.wrapperScrollWidth, `zoom ${zoom}`).toBeLessThanOrEqual(metrics.wrapperClientWidth + 1);
    expect(metrics.stable).toBe(true);
  }
  await page.locator('.zoom-controls input[type=range]').evaluate(input => { const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, '100'); input.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(100);
  const metrics = await tableMetrics(page);
  expect(metrics.headers.length).toBeGreaterThanOrEqual(2);
  for (const header of metrics.headers) {
    expect(header.editable).toBe('false');
    expect(header.hidden).toBe('true');
    expect(header.pointerEvents).toBe('none');
    expect(header.cells).toEqual(['Investigation', 'Result', 'Reference range', 'Date']);
    expect(header.fieldCount).toBe(0);
    expect(header.top).toBeGreaterThanOrEqual(header.pageTop - 1);
    expect(header.bottom).toBeLessThanOrEqual(header.pageEnd + 1);
    expect(header.nextRowTop).toBeGreaterThanOrEqual(header.bottom - 1);
    expect(header.nextRowTop).toBeLessThanOrEqual(header.bottom + 1);
  }
  for (const row of metrics.rows) {
    expect(row.top, `row ${row.index}`).toBeGreaterThanOrEqual(row.pageTop - 1.5);
    expect(row.bottom, `row ${row.index}`).toBeLessThanOrEqual(row.pageEnd + 1.5);
  }
  for (let index = 1; index < metrics.rows.length; index++) expect(metrics.rows[index].top).toBeGreaterThanOrEqual(metrics.rows[index - 1].bottom - 0.5);
  const payload = await page.evaluate(() => {
    const payload = clinical.payload().payload;
    const table = payload.content.find(item => item.table)?.table;
    const doc = clinical.editor.getJSON();
    const tables = [];
    const walk = node => { if (node.type === 'table') tables.push(node); (node.content || []).forEach(walk); };
    walk(doc);
    return { bodyLength: table.body.length, headerRows: table.headerRows, widths: table.widths.length, headerCellCount: JSON.stringify(table.body).split('"Investigation"').length - 1, canonicalTableCount: tables.length, firstRowCells: tables[0].content[0].content.length };
  });
  expect(payload).toMatchObject({ bodyLength: 46, headerRows: 1, widths: 4, headerCellCount: 1, canonicalTableCount: 1, firstRowCells: 4 });
  const beforeContinuous = await page.evaluate(() => {
    const tables = [];
    clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node.toJSON()); });
    return JSON.stringify(tables);
  });
  await page.getByLabel('Editor view').selectOption('continuous');
  await settle(page);
  await expect(page.locator('.tiptap tr.table-continuation-header')).toHaveCount(0);
  await expect(page.locator('.tiptap .tableWrapper .page-spacer')).toHaveCount(0);
  expect(await page.evaluate(() => { const tables = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node.toJSON()); }); return JSON.stringify(tables); })).toBe(beforeContinuous);
  await page.getByLabel('Editor view').selectOption('pages');
  await settle(page);
  await expect(page.locator('.tiptap tr.table-continuation-header').first()).toBeVisible();
  expect(await tableMetrics(page)).toMatchObject({ canonicalTables: 1, canonicalRows: 46, canonicalHeaderRows: 1 });
  expect(await page.evaluate(() => { const tables = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node.toJSON()); }); return JSON.stringify(tables); })).toBe(beforeContinuous);
});

test('Medication tables fit the page and repeat headers on continuation pages', async ({ page }) => {
  await open(page, { patient: medicationSnapshot() });
  await importPatient(page);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await meds.getByRole('button', { name: 'Select all dates', exact: true }).click();
  await meds.getByRole('button', { name: 'Insert table (35)', exact: true }).click();
  await settle(page);
  const metrics = await tableMetrics(page);
  expect(metrics.canonicalTables).toBe(1);
  expect(metrics.canonicalRows).toBe(36);
  expect(metrics.canonicalColumns).toEqual([231, 244, 81, 122]);
  expect(metrics.tableRight).toBeLessThanOrEqual(metrics.contentRight + 0.75);
  expect(metrics.wrapperScrollWidth).toBeLessThanOrEqual(metrics.wrapperClientWidth + 1);
  expect(metrics.headers.length).toBeGreaterThanOrEqual(1);
  for (const header of metrics.headers) expect(header.cells).toEqual(['Medication', 'Directions', 'Quantity', 'Dispensing date']);
  const payload = await page.evaluate(() => { const table = clinical.payload().payload.content.find(item => item.table)?.table; return { bodyLength: table.body.length, headerRows: table.headerRows }; });
  expect(payload).toEqual({ bodyLength: 36, headerRows: 1 });
});

test('Select entire table works across pages, deletes completely with keyboard or menu and Undo/Redo restores or removes it', async ({ page }) => {
  await open(page, { path: '/free-form-letter/' });
  await page.evaluate(() => {
    const { editor } = clinical;
    const widths = [224, 190, 156, 108];
    const cell = (value, column, type = 'tableCell') => ({ type, attrs: { colspan: 1, rowspan: 1, colwidth: [widths[column]] }, content: [{ type: 'paragraph', content: value ? [{ type: 'text', text: String(value) }] : [] }] });
    const row = (values, header = false) => values.map((value, index) => cell(value, index, header ? 'tableHeader' : 'tableCell'));
    const rows = [row(['Investigation', 'Result', 'Reference range', 'Date'], true)];
    for (let index = 1; index <= 35; index++) rows.push(row([`Synthetic investigation ${index}`, `Positive ${index}`, `Reference ${index}`, `07 Oct 2025`]));
    const table = editor.schema.nodeFromJSON({ type: 'table', content: rows.map(content => ({ type: 'tableRow', content })) });
    const paragraph = (text, attrs = {}) => editor.schema.nodes.paragraph.create(attrs, text ? [editor.schema.text(text, [editor.schema.marks.bold.create()])] : []);
    const before = paragraph('ADJACENT BEFORE TABLE'), after = paragraph('ADJACENT AFTER TABLE');
    let position = null;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') position = pos + node.nodeSize - 1; });
    editor.view.dispatch(editor.state.tr.insert(position, [before, table, after]));
  });
  await settle(page);
  const table = page.locator('.tiptap table');
  await expect(table).toHaveCount(1);
  await expect(page.locator('.tiptap tr.table-continuation-header').first()).toBeVisible();
  const hiddenRow = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.tiptap table tbody > tr:not(.table-continuation-header)')];
    const root = document.querySelector('.tiptap').getBoundingClientRect();
    const PAGE = { height: 297 * 96 / 25.4, gap: 24 };
    for (let index = 0; index < rows.length; index++) if (Math.floor((rows[index].getBoundingClientRect().top - root.top) / (PAGE.height + PAGE.gap)) >= 2) return index;
    return rows.length - 1;
  });
  await page.locator('.tiptap table tbody > tr:not(.table-continuation-header)').nth(hiddenRow).locator('td').first().click();
  await page.getByRole('button', { name: 'Table actions' }).click();
  const menu = page.getByRole('region', { name: 'Table', exact: true });
  await expect(menu.getByRole('button', { name: 'Select entire table', exact: true })).toBeEnabled();
  await menu.getByRole('button', { name: 'Select entire table', exact: true }).click();
  const selection = await page.evaluate(() => {
    const selection = clinical.editor.state.selection;
    return { ranges: selection.ranges?.length, anchorCell: Boolean(selection.$anchorCell), rowSelection: selection.isRowSelection?.(), colSelection: selection.isColSelection?.(), focus: clinical.editor.view.hasFocus() };
  });
  expect(selection).toEqual({ ranges: 144, anchorCell: true, rowSelection: true, colSelection: true, focus: true });
  await page.keyboard.press('Delete');
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await expect(page.locator('.tiptap tr.table-continuation-header')).toHaveCount(0);
  await expect(page.locator('.tiptap .tableWrapper .page-spacer')).toHaveCount(0);
  await expect(page.locator('.tiptap')).toContainText('ADJACENT BEFORE TABLE');
  await expect(page.locator('.tiptap')).toContainText('ADJACENT AFTER TABLE');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await settle(page);
  await expect(page.locator('.tiptap table')).toHaveCount(1);
  await expect(page.locator('.tiptap tr.table-continuation-header').first()).toBeVisible();
  await expect(page.locator('.tiptap table').first()).toContainText('Synthetic investigation 35');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await settle(page);
  await expect(page.locator('.tiptap table')).toHaveCount(0);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await settle(page);
  const canonicalBefore = await page.evaluate(() => { const tables = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node.toJSON()); }); return JSON.stringify(tables); });
  await page.locator('.tiptap table tbody > tr:not(.table-continuation-header)').first().locator('th,td').first().click();
  await page.getByRole('button', { name: 'Table actions' }).click();
  await menu.getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await settle(page);
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await expect(page.locator('.tiptap tr.table-continuation-header')).toHaveCount(0);
  await expect(page.locator('.tiptap .tableWrapper .page-spacer')).toHaveCount(0);
  expect(await page.evaluate(() => clinical.payload().payload.content.some(block => block.table))).toBe(false);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await settle(page);
  expect(await page.evaluate(() => { const tables = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node.toJSON()); }); return JSON.stringify(tables); })).toBe(canonicalBefore);
  await expect(page.locator('.tiptap tr.table-continuation-header').first()).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await settle(page);
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await expect(page.locator('.tiptap')).toContainText('ADJACENT BEFORE TABLE');
  await expect(page.locator('.tiptap')).toContainText('ADJACENT AFTER TABLE');

  await page.getByRole('button', { name: 'Table actions' }).click();
  const insertMenu = page.getByRole('region', { name: 'Table', exact: true });
  await insertMenu.getByRole('button', { name: 'Insert table', exact: true }).click();
  const single = page.locator('.tiptap table');
  await expect(single).toHaveCount(1);
  await single.locator('td').first().click();
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Table actions' }).click();
    await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Remove row', exact: true }).click();
  }
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Table actions' }).click();
    await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Remove column', exact: true }).click();
  }
  await expect(single.locator('th, td')).toHaveCount(1);
  await single.locator('th, td').first().click();
  await page.getByRole('button', { name: 'Table actions' }).click();
  await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Select entire table', exact: true }).click();
  expect(await page.evaluate(() => ({ ranges: clinical.editor.state.selection.ranges?.length, anchorCell: Boolean(clinical.editor.state.selection.$anchorCell) }))).toEqual({ ranges: 1, anchorCell: true });
  await page.getByRole('button', { name: 'Table actions' }).click();
  await page.getByRole('region', { name: 'Table', exact: true }).getByRole('button', { name: 'Delete entire table', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap table th, .tiptap table td')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
});
