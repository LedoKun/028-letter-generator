import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { insertAction } from './insert-helpers.mjs';

const PAGE = { height: 297 * 96 / 25.4, gap: 24 };
const GRID = ['H1', 'H2', 'H3', 'A1', 'A2', 'A3', 'B1', 'B2', 'B3'];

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

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => { let frames = 0; const step = () => { if (++frames >= 20) resolve(); else requestAnimationFrame(step); }; requestAnimationFrame(step); }));
  await page.waitForFunction(() => clinical.layout.stable === true);
  await page.waitForFunction(() => {
    const continuous = document.querySelector('.document-surface')?.classList.contains('continuous-view');
    return document.querySelectorAll('.paper-layer > .paper').length === (continuous ? 0 : clinical.layout.pages);
  });
}

async function open(page, options = {}) {
  await page.clock.install({ time: new Date('2026-10-10T03:00:00Z') });
  await page.addInitScript(language => localStorage.setItem('documentLanguage', language), options.language || 'en');
  if (options.patient) {
    await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
    await page.route('**/api/v1/letter-data', route => route.fulfill({ json: options.patient }));
  }
  await page.goto(options.path || '/free-form-letter/');
  if (options.patient) await expect(page.getByLabel('Patient HN')).toBeFocused();
  await page.waitForFunction(() => window.clinical && clinical.editor && clinical.layout.stable);
  await settle(page);
}

async function importPatient(page) {
  await page.getByLabel('Patient HN').fill('1234/65-28');
  await page.getByLabel('Patient HN').press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Confirm patient identity' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
}

const tableLocator = (page, index = 0) => page.locator('.tiptap table').nth(index);

async function clickCell(page, row, column = 0, tableIndex = 0) {
  if (await tableDialogLocator(page).count()) await page.keyboard.press('Escape');
  await tableLocator(page, tableIndex).locator('tr:not(.table-continuation-header)').nth(row).locator('th,td').nth(column).click();
  await page.waitForTimeout(50);
}

const tableDialogLocator = page => page.locator('.editor-dropdown[data-table-dialog]');

async function openToolbarTableDialog(page) {
  await page.locator('[data-table-actions]').click();
  const dialog = tableDialogLocator(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

async function tableDialog(page) {
  const dialog = tableDialogLocator(page);
  if (await dialog.count()) return dialog;
  return openToolbarTableDialog(page);
}

async function tableAction(page, name) {
  const dialog = await tableDialog(page);
  await dialog.getByRole('button', { name, exact: true }).click();
}

async function contextTableAction(page, name) {
  const dialog = tableDialogLocator(page);
  if (!(await dialog.count())) {
    await expect(page.locator('[data-table-context]')).toBeVisible();
    await page.locator('[data-table-context]').click();
    await expect(dialog).toBeVisible();
  }
  await dialog.getByRole('button', { name, exact: true }).click();
}

async function clickBody(page) {
  if (await tableDialogLocator(page).count()) await page.keyboard.press('Escape');
  await page.locator('.letter-body p').first().click();
  await page.waitForTimeout(50);
}

async function insertTable(page) {
  await clickBody(page);
  const dialog = await openToolbarTableDialog(page);
  await dialog.getByRole('button', { name: 'Insert table', exact: true }).click();
  await expect(tableDialogLocator(page)).toHaveCount(0);
  await expect(tableLocator(page)).toHaveCount(1);
}

async function fillGrid(page, values = GRID) {
  await clickCell(page, 0, 0);
  for (let index = 0; index < values.length; index++) {
    await page.keyboard.insertText(values[index]);
    if (index < values.length - 1) await page.keyboard.press('Tab');
  }
}

const tableInfo = page => page.evaluate(() => {
  const tables = [];
  clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') tables.push(node); });
  return {
    count: tables.length,
    tables: tables.map(table => ({
      rows: table.childCount,
      cols: table.firstChild?.childCount || 0,
      cells: table.content.content.map(row => row.content.content.map(cell => cell.textContent)),
    })),
    domTables: document.querySelectorAll('.tiptap table').length,
    continuationHeaders: document.querySelectorAll('.tiptap tr.table-continuation-header').length,
    spacers: document.querySelectorAll('.tiptap .tableWrapper .page-spacer').length,
  };
});

const selectionInfo = page => page.evaluate(() => {
  const { selection } = clinical.editor.state;
  const cellSelection = Boolean(selection.$anchorCell);
  let inTable = cellSelection;
  if (!inTable) for (let depth = selection.$from.depth; depth > 0; depth--) if (selection.$from.node(depth).type.name === 'table') { inTable = true; break; }
  return {
    cellSelection,
    inTable,
    ranges: selection.ranges?.length || 0,
    rowSelection: Boolean(selection.isRowSelection?.()),
    colSelection: Boolean(selection.isColSelection?.()),
    selectedCells: [...document.querySelectorAll('.tiptap .selectedCell')].map(cell => cell.textContent.trim()),
    hasFocus: clinical.editor.view.hasFocus(),
  };
});

const currentCell = page => page.evaluate(() => {
  const { selection } = clinical.editor.state;
  let cell = selection.$anchorCell?.nodeAfter;
  if (!cell) for (let depth = selection.$from.depth; depth > 0; depth--) {
    const role = selection.$from.node(depth).type.spec.tableRole;
    if (role === 'cell' || role === 'header_cell') { cell = selection.$from.node(depth); break; }
  }
  if (!cell) return { inTable: false, text: null, paragraphs: 0 };
  return { inTable: true, text: cell.textContent, paragraphs: cell.content.content.filter(node => node.type.name === 'paragraph').length };
});

const readClipboard = page => page.evaluate(async () => {
  const items = await navigator.clipboard.read();
  const result = {};
  for (const item of items) {
    if (item.types.includes('text/html')) result.html = await (await item.getType('text/html')).text();
    if (item.types.includes('text/plain')) result.text = await (await item.getType('text/plain')).text();
  }
  return result;
});

async function pdfText(page) {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const download = await downloadPromise;
  return execFileSync('pdftotext', ['-layout', await download.path(), '-'], { encoding: 'utf8' });
}

async function continuationRowIndex(page) {
  return page.evaluate(({ height, gap }) => {
    const rows = [...document.querySelectorAll('.tiptap table tr:not(.table-continuation-header)')];
    const root = document.querySelector('.tiptap').getBoundingClientRect();
    for (let index = 0; index < rows.length; index++) {
      const top = rows[index].getBoundingClientRect().top - root.top;
      if (Math.floor(top / (height + gap)) >= 2) return index;
    }
    return rows.length - 1;
  }, PAGE);
}

async function clickContinuationCell(page) {
  if (await tableDialogLocator(page).count()) await page.keyboard.press('Escape');
  const row = await continuationRowIndex(page);
  await page.locator('.tiptap table tr:not(.table-continuation-header)').nth(row).locator('th,td').first().click();
  await page.waitForTimeout(50);
  return row;
}

test('Tab and Shift+Tab navigate existing table cells and never create rows', async ({ page }) => {
  await open(page);
  const outside = await openToolbarTableDialog(page);
  for (const name of ['Cell', 'Row', 'Column', 'Table', 'Insert above', 'Insert below', 'Delete row', 'Insert left', 'Insert right', 'Delete column', 'Copy', 'Cut', 'Paste', 'Delete entire table']) {
    await expect(outside.getByRole('button', { name, exact: true })).toBeDisabled();
  }
  await expect(outside.getByRole('button', { name: 'Insert table', exact: true })).toBeEnabled();
  await outside.getByRole('button', { name: 'Insert table', exact: true }).click();
  await expect(tableLocator(page)).toHaveCount(1);
  expect(await tableInfo(page)).toMatchObject({ count: 1, domTables: 1, tables: [{ rows: 3, cols: 3 }] });

  await fillGrid(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });
  await page.keyboard.press('Tab');
  expect(await selectionInfo(page)).toMatchObject({ inTable: false, hasFocus: true });
  expect(await tableInfo(page)).toMatchObject({ count: 1, domTables: 1, tables: [{ rows: 3, cols: 3 }] });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });

  await clickCell(page, 1, 1);
  expect(await currentCell(page)).toMatchObject({ inTable: true, text: 'A2' });
  await page.keyboard.press('Tab');
  expect(await currentCell(page)).toMatchObject({ text: 'A3' });
  await page.keyboard.press('Shift+Tab');
  expect(await currentCell(page)).toMatchObject({ text: 'A2' });
  await page.keyboard.press('End');
  await page.keyboard.insertText(' note');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('second line');
  const edited = await currentCell(page);
  expect(edited.text).toContain('A2 note');
  expect(edited.text).toContain('second line');
  expect(edited.paragraphs).toBeGreaterThanOrEqual(2);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });

  await clickCell(page, 0, 0);
  expect(await currentCell(page)).toMatchObject({ text: 'H1' });
  await page.keyboard.press('Shift+Tab');
  expect(await selectionInfo(page)).toMatchObject({ inTable: false, hasFocus: true });
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });
});

test('contextual Table trigger opens the reused floating dialog without obstructing typing', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await fillGrid(page);
  await clickCell(page, 1, 1);
  await expect(page.locator('.editor-dropdown')).toHaveCount(0);
  const trigger = page.locator('[data-table-context]');
  await expect(trigger).toBeVisible();
  await page.keyboard.insertText('Typed directly');
  expect((await currentCell(page)).text).toContain('Typed directly');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });

  await trigger.click();
  const dialog = tableDialogLocator(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveClass(/editor-dropdown/);
  await expect(dialog).toHaveAttribute('role', 'region');
  await expect(dialog).toHaveAttribute('aria-label', 'Table');
  for (const name of ['Insert table', 'Cell', 'Row', 'Column', 'Table', 'Insert above', 'Insert below', 'Delete row', 'Insert left', 'Insert right', 'Delete column', 'Copy', 'Cut', 'Paste', 'Close', 'Delete entire table']) {
    await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible();
  }
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(await page.evaluate(() => document.querySelectorAll('.tiptap .editor-dropdown, .tiptap [data-table-dialog], .tiptap [data-table-context]').length)).toBe(0);
  expect(await page.evaluate(() => JSON.stringify(clinical.payload().payload).includes('Delete entire table'))).toBe(false);
  expect((await currentCell(page)).text).toContain('Typed directly');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  await page.keyboard.insertText(' after');
  expect((await currentCell(page)).text).toContain('Typed directly after');

  await trigger.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);

  await openToolbarTableDialog(page);
  await expect(dialog).toHaveClass(/editor-dropdown/);
  await expect(dialog).toHaveAttribute('data-table-dialog', 'true');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('Picture floating dialog remains intact alongside the table controls', async ({ page }) => {
  await open(page);
  const picker = page.waitForEvent('filechooser');
  await insertAction(page, 'picture');
  await (await picker).setFiles('public/media/favicon/android-chrome-192x192.png');
  await expect(page.locator('.tiptap .picture-node img')).toBeVisible();
  const dialog = page.locator('.editor-dropdown');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Picture', exact: true })).toBeVisible();
  await expect(page.locator('.editor-dropdown[data-table-dialog]')).toHaveCount(0);
  await expect(page.locator('[data-table-context]')).toBeHidden();
  await dialog.getByLabel('Picture description').fill('Fictional illustration');
  await dialog.getByLabel('Picture description').press('Tab');
  await dialog.getByLabel('Picture caption').fill('Fictional test caption');
  await dialog.getByLabel('Picture caption').press('Tab');
  await dialog.getByLabel('Picture width').selectOption('50');
  expect(await page.evaluate(() => { let width; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'picture') width = node.attrs.width; }); return width; })).toBe(50);
  await dialog.getByRole('button', { name: 'Remove picture', exact: true }).click();
  await expect(page.locator('.tiptap .picture-node')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap .picture-node')).toHaveCount(1);
});

test('cell, row, column and whole-table selections use native CellSelection with visible highlights', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await fillGrid(page);

  await clickCell(page, 1, 1);
  await expect(page.locator('[data-table-context]')).toBeVisible();
  await page.locator('[data-table-context]').click();
  await expect(tableDialogLocator(page)).toBeVisible();
  await tableAction(page, 'Cell');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 1, rowSelection: false, colSelection: false, selectedCells: ['A2'], hasFocus: true });
  const highlight = await page.locator('.tiptap .selectedCell').first().evaluate(cell => { const style = getComputedStyle(cell); return { background: style.backgroundColor, shadow: style.boxShadow }; });
  expect(highlight.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(highlight.shadow).not.toBe('none');

  await page.keyboard.press('Escape');
  await expect(tableDialogLocator(page)).toHaveCount(0);
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 1, selectedCells: ['A2'], hasFocus: true });

  await clickCell(page, 1, 1);
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Row');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 3, rowSelection: true, colSelection: false, selectedCells: ['A1', 'A2', 'A3'] });
  await expect(tableDialogLocator(page)).toBeVisible();
  expect(await page.locator('.tiptap .selectedCell').count()).toBe(3);

  await page.keyboard.press('Escape');
  await expect(tableDialogLocator(page)).toHaveCount(0);
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 3, rowSelection: true, selectedCells: ['A1', 'A2', 'A3'], hasFocus: true });

  await clickCell(page, 1, 1);
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Column');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 3, rowSelection: false, colSelection: true, selectedCells: ['H2', 'A2', 'B2'] });

  await page.keyboard.press('Escape');
  await clickCell(page, 1, 1);
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Table');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 9, rowSelection: true, colSelection: true, selectedCells: ['H1', 'H2', 'H3', 'A1', 'A2', 'A3', 'B1', 'B2', 'B3'] });
  await expect(tableDialogLocator(page)).toBeVisible();
  await expect(page.locator('.tiptap .selectedCell')).toHaveCount(9);
});

test('row and column insertion, deletion and undo/redo preserve table geometry', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await fillGrid(page);
  const original = await tableInfo(page);

  await clickCell(page, 1, 1);
  await tableAction(page, 'Insert above');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 4, cols: 3, cells: [['H1', 'H2', 'H3'], ['', '', ''], ['A1', 'A2', 'A3'], ['B1', 'B2', 'B3']] }] });
  expect(await currentCell(page)).toMatchObject({ inTable: true, text: '' });
  await tableAction(page, 'Row');
  expect(await selectionInfo(page)).toMatchObject({ rowSelection: true, ranges: 3, selectedCells: ['', '', ''] });
  await tableAction(page, 'Delete row');
  expect(await tableInfo(page)).toEqual(original);

  await clickCell(page, 1, 1);
  await tableAction(page, 'Insert below');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 4, cells: [['H1', 'H2', 'H3'], ['A1', 'A2', 'A3'], ['', '', ''], ['B1', 'B2', 'B3']] }] });
  expect(await currentCell(page)).toMatchObject({ inTable: true, text: '' });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 3 }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 4 }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 3 }] });

  await clickCell(page, 1, 1);
  await tableAction(page, 'Insert right');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 3, cols: 4, cells: [['H1', 'H2', '', 'H3'], ['A1', 'A2', '', 'A3'], ['B1', 'B2', '', 'B3']] }] });
  expect(await currentCell(page)).toMatchObject({ text: '' });
  await tableAction(page, 'Column');
  expect(await selectionInfo(page)).toMatchObject({ colSelection: true, ranges: 3, selectedCells: ['', '', ''] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 3, cells: original.tables[0].cells }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 4 }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 3, cells: original.tables[0].cells }] });

  await clickCell(page, 1, 1);
  await tableAction(page, 'Insert left');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 3, cols: 4, cells: [['H1', '', 'H2', 'H3'], ['A1', '', 'A2', 'A3'], ['B1', '', 'B2', 'B3']] }] });
  expect(await currentCell(page)).toMatchObject({ text: '' });
  await tableAction(page, 'Column');
  await tableAction(page, 'Delete column');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 3, cells: original.tables[0].cells }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 4 }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 3, cells: original.tables[0].cells }] });

  await clickCell(page, 1, 1);
  await tableAction(page, 'Delete row');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 2, cols: 3, cells: [['H1', 'H2', 'H3'], ['B1', 'B2', 'B3']] }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(original);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 2, cells: [['H1', 'H2', 'H3'], ['B1', 'B2', 'B3']] }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(original);

  await clickCell(page, 0, 1);
  await tableAction(page, 'Delete column');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 3, cols: 2, cells: [['H1', 'H3'], ['A1', 'A3'], ['B1', 'B3']] }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(original);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ cols: 2, cells: [['H1', 'H3'], ['A1', 'A3'], ['B1', 'B3']] }] });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(original);
});

test('deleting the sole row or column removes the table safely with undo and redo', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await fillGrid(page);

  await clickCell(page, 1, 1);
  await tableAction(page, 'Delete row');
  await tableAction(page, 'Delete row');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 1, cols: 3 }] });
  await tableAction(page, 'Delete row');
  expect(await tableDialogLocator(page)).toHaveCount(0);
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ count: 1, domTables: 1, tables: [{ rows: 1, cols: 3 }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 1, cols: 3 }] });

  await clickCell(page, 0, 0);
  await tableAction(page, 'Delete column');
  await tableAction(page, 'Delete column');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 1, cols: 1 }] });
  await tableAction(page, 'Delete column');
  expect(await tableDialogLocator(page)).toHaveCount(0);
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 1, cols: 1 }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
});

test('multiple adjacent tables stay independent and whole-table deletion updates exported PDF', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await page.keyboard.insertText('FIRST TABLE CELL');
  await clickBody(page);
  const dialog = await openToolbarTableDialog(page);
  await dialog.getByRole('button', { name: 'Insert table', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(2);
  await page.keyboard.insertText('SECOND TABLE CELL');
  expect(await tableInfo(page)).toMatchObject({ count: 2, domTables: 2 });

  const tablesBefore = await tableInfo(page);
  const firstIndex = tablesBefore.tables.findIndex(table => table.cells.flat().includes('FIRST TABLE CELL'));
  const secondIndex = tablesBefore.tables.findIndex(table => table.cells.flat().includes('SECOND TABLE CELL'));
  expect(firstIndex).toBeGreaterThanOrEqual(0);
  expect(secondIndex).toBeGreaterThanOrEqual(0);
  expect(firstIndex).not.toBe(secondIndex);

  await clickCell(page, 0, 0, firstIndex);
  await tableAction(page, 'Delete row');
  const afterRowDelete = await tableInfo(page);
  expect(afterRowDelete.count).toBe(2);
  expect(afterRowDelete.tables.map(table => table.rows).sort()).toEqual([2, 3]);
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(tablesBefore);
  await clickCell(page, 0, 0, firstIndex);
  await tableAction(page, 'Row');
  await tableAction(page, 'Delete entire table');
  await expect(tableDialogLocator(page)).toHaveCount(0);
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  const afterDelete = await tableInfo(page);
  expect(afterDelete.count).toBe(1);
  expect(afterDelete.tables[0].cells.flat()).toContain('SECOND TABLE CELL');
  expect(afterDelete.tables[0].cells.flat()).not.toContain('FIRST TABLE CELL');
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(tablesBefore);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ count: 1 });

  await page.evaluate(() => {
    clinical.setValue('document.title', 'Synthetic Table Letter');
    clinical.setValue('document.date', '10/10/2026');
    clinical.setValue('patient.name', 'FICTIONAL PATIENT');
  });
  const extracted = await pdfText(page);
  expect(extracted).toContain('SECOND TABLE CELL');
  expect(extracted).not.toContain('FIRST TABLE CELL');
  expect(extracted).toContain('10 Oct 2026');
});

test('Tab and Shift+Tab at a table ending the document exit without repeated empty paragraphs', async ({ page }) => {
  await open(page);
  await insertTable(page);
  await page.evaluate(() => {
    const { editor } = clinical;
    let bodyPos = null;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') bodyPos = pos; });
    const body = editor.state.doc.nodeAt(bodyPos);
    editor.view.dispatch(editor.state.tr.delete(bodyPos + body.nodeSize, editor.state.doc.content.size));
  });
  await settle(page);
  const bodyTypes = () => page.evaluate(() => { const body = []; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'bodyText') body.push(node.content.content.map(child => child.type.name)); }); return body; });
  expect(await bodyTypes()).toEqual([['paragraph', 'table']]);

  await clickCell(page, 0, 0);
  await page.keyboard.press('Shift+Tab');
  expect(await selectionInfo(page)).toMatchObject({ inTable: false, hasFocus: true });
  expect(await bodyTypes()).toEqual([['paragraph', 'table']]);

  await tableLocator(page).locator('tr:not(.table-continuation-header)').last().locator('th,td').last().click();
  await page.waitForTimeout(50);
  await page.keyboard.press('Tab');
  expect(await selectionInfo(page)).toMatchObject({ inTable: false, hasFocus: true });
  expect(await bodyTypes()).toEqual([['paragraph', 'table', 'paragraph']]);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await bodyTypes()).toEqual([['paragraph', 'table', 'paragraph']]);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 3, cols: 3 }] });
});

test('multipage tables support logical selection and deletion from continuation pages in both views', async ({ page }) => {
  await open(page, { patient: medicationSnapshot() });
  await importPatient(page);
  await page.getByRole('button', { name: 'Medications', exact: true }).click();
  const meds = page.getByRole('dialog', { name: 'Medication History' });
  await meds.getByRole('button', { name: 'Select all dates', exact: true }).click();
  await meds.getByRole('button', { name: 'Insert table (35)', exact: true }).click();
  await settle(page);
  const initial = await tableInfo(page);
  expect(initial.count).toBe(1);
  expect(initial.tables[0]).toMatchObject({ rows: 36, cols: 4 });
  expect(initial.continuationHeaders).toBeGreaterThanOrEqual(1);
  await expect(tableLocator(page)).toContainText('SYNTHETIC MEDICATION 35');

  await clickContinuationCell(page);
  await expect(page.locator('[data-table-context]')).toBeVisible();
  await contextTableAction(page, 'Column');
  let selection = await selectionInfo(page);
  expect(selection).toMatchObject({ cellSelection: true, ranges: 36, rowSelection: false, colSelection: true });
  expect(selection.selectedCells).toContain('Medication');
  expect(selection.selectedCells).toContain('SYNTHETIC MEDICATION 35');
  await tableAction(page, 'Delete column');
  await settle(page);
  const afterColumnDelete = await tableInfo(page);
  expect(afterColumnDelete).toMatchObject({ count: 1, tables: [{ rows: 36, cols: 3, cells: expect.arrayContaining([['Directions', 'Quantity', 'Dispensing date']]) }] });
  expect(afterColumnDelete.continuationHeaders).toBeGreaterThanOrEqual(1);
  for (let index = 0; index < afterColumnDelete.continuationHeaders; index++) {
    await expect(page.locator('.tiptap tr.table-continuation-header').nth(index).locator('th,td')).toHaveCount(3);
  }
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 36, cols: 4 }] });
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 36, cols: 3 }] });
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 36, cols: 4 }] });

  await clickContinuationCell(page);
  await contextTableAction(page, 'Row');
  selection = await selectionInfo(page);
  expect(selection).toMatchObject({ cellSelection: true, ranges: 4, rowSelection: true, colSelection: false });
  expect(selection.selectedCells).toHaveLength(4);
  const selectedRow = selection.selectedCells;
  await tableAction(page, 'Delete row');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 35, cols: 4 }] });
  expect((await tableInfo(page)).tables[0].cells).not.toContainEqual(selectedRow);
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 36, cols: 4 }] });
  expect((await tableInfo(page)).tables[0].cells).toContainEqual(selectedRow);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 35, cols: 4 }] });
  await page.keyboard.press('Control+z');
  await settle(page);

  await clickContinuationCell(page);
  await contextTableAction(page, 'Table');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 144, rowSelection: true, colSelection: true });
  await tableAction(page, 'Delete entire table');
  await expect(tableDialogLocator(page)).toHaveCount(0);
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0, continuationHeaders: 0, spacers: 0 });
  expect(await page.evaluate(() => clinical.editor.view.hasFocus())).toBe(true);
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, domTables: 1, tables: [{ rows: 36, cols: 4 }] });
  expect((await tableInfo(page)).continuationHeaders).toBeGreaterThanOrEqual(1);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 36, cols: 4 }] });

  await page.getByLabel('Editor view').selectOption('continuous');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 36, cols: 4 }], continuationHeaders: 0, spacers: 0 });
  await clickCell(page, 1, 1);
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Table');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 144, rowSelection: true, colSelection: true });
  await page.keyboard.press('Escape');
  await page.getByLabel('Editor view').selectOption('pages');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 36, cols: 4 }], continuationHeaders: expect.any(Number) });
  expect((await tableInfo(page)).continuationHeaders).toBeGreaterThanOrEqual(1);
});

test('native copy, cut and paste operate on rows, columns and whole tables without data loss on failure', async ({ page, browserName }) => {
  if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await insertTable(page);
  await fillGrid(page);

  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Row');
  await tableAction(page, 'Copy');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Copied selected table content.');
  let clipboard = await readClipboard(page);
  expect(clipboard.html).toContain('<table');
  expect(clipboard.html).toContain('data-pm-slice');
  for (const value of ['A1', 'A2', 'A3']) expect(clipboard.html).toContain(value);
  expect(clipboard.text).toContain('A1');
  expect(clipboard.text).toContain('A2');
  expect(clipboard.text).toContain('A3');

  await tableAction(page, 'Insert below');
  await tableAction(page, 'Row');
  await tableAction(page, 'Paste');
  await expect.poll(async () => (await tableInfo(page)).tables[0].cells[2]).toEqual(['A1', 'A2', 'A3']);
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Pasted from clipboard.');
  expect(await page.evaluate(() => JSON.stringify(clinical.payload().payload).includes('<table'))).toBe(false);

  const beforeColumn = await tableInfo(page);
  const expectedColumn = beforeColumn.tables[0].cells.map(row => row[1]);
  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Column');
  await tableAction(page, 'Copy');
  clipboard = await readClipboard(page);
  expect(clipboard.html).toContain('<table');
  for (const value of expectedColumn.filter(Boolean)) expect(clipboard.html).toContain(value);
  await tableAction(page, 'Insert right');
  await tableAction(page, 'Column');
  await tableAction(page, 'Paste');
  await expect.poll(async () => (await tableInfo(page)).tables[0].cells.map(row => row[2])).toEqual(expectedColumn);
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 4, cols: 4 }] });

  const beforeRowCut = await tableInfo(page);
  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Row');
  await tableAction(page, 'Cut');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Cut selected table content.');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 4, cols: 4, cells: [['H1', 'H2', 'H2', 'H3'], ['', '', '', ''], beforeRowCut.tables[0].cells[2], beforeRowCut.tables[0].cells[3]] }] });
  clipboard = await readClipboard(page);
  expect(clipboard.html).toContain('A1');
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(beforeRowCut);

  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Row');
  await page.keyboard.press('Control+c');
  await tableAction(page, 'Insert below');
  await tableAction(page, 'Row');
  await page.keyboard.press('Control+v');
  await expect.poll(async () => (await tableInfo(page)).tables[0].cells[2]).toEqual(beforeRowCut.tables[0].cells[1]);
  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Row');
  await page.keyboard.press('Control+x');
  expect((await tableInfo(page)).tables[0].cells[1]).toEqual(['', '', '', '']);
  await page.keyboard.press('Control+z');
  expect((await tableInfo(page)).tables[0].cells[1]).toEqual(beforeRowCut.tables[0].cells[1]);

  const beforeTableCopy = await tableInfo(page);
  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Table');
  await tableAction(page, 'Copy');
  clipboard = await readClipboard(page);
  expect(clipboard.html).toContain('<table');
  expect(clipboard.html).toContain('colgroup');
  for (const value of ['H1', 'A1', 'B3']) expect(clipboard.html).toContain(value);
  await tableAction(page, 'Cut');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Cut selected table content.');
  expect(await tableInfo(page)).toMatchObject({ tables: [{ rows: 5, cols: 4 }] });
  expect((await tableInfo(page)).tables[0].cells.flat().every(value => value === '')).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toEqual(beforeTableCopy);

  await clickCell(page, 1, 1);
  await contextTableAction(page, 'Row');
  const beforeDenied = await tableInfo(page);
  await page.evaluate(() => {
    window.__execCommand = document.execCommand;
    window.__clipboard = navigator.clipboard;
    document.execCommand = () => false;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  });
  await tableAction(page, 'Copy');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Copy is unavailable here. Press Ctrl+C (or Cmd+C).');
  expect(await tableInfo(page)).toEqual(beforeDenied);
  await tableAction(page, 'Cut');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Cut is unavailable here. Press Ctrl+X (or Cmd+X); nothing was removed.');
  expect(await tableInfo(page)).toEqual(beforeDenied);
  await tableAction(page, 'Paste');
  await expect(tableDialogLocator(page).locator('.table-tool-status')).toHaveText('Paste is unavailable here. Press Ctrl+V (or Cmd+V) to paste.');
  expect(await tableInfo(page)).toEqual(beforeDenied);
});

test('merged-cell tables remain schema valid through native selection and structural edits', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { editor } = clinical;
    const cell = (text, attrs = {}) => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: [120], ...attrs }, content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] });
    const table = editor.schema.nodeFromJSON({ type: 'table', content: [
      { type: 'tableRow', content: [cell('MERGED WIDE', { colspan: 2, colwidth: [240] }), cell('RIGHT')] },
      { type: 'tableRow', content: [cell('C1'), cell('C2'), cell('C3')] },
    ] });
    let position = null;
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'bodyText') position = pos + node.nodeSize - 1; });
    editor.view.dispatch(editor.state.tr.insert(position, [table, editor.schema.nodes.paragraph.create(null, editor.schema.text('AFTER MERGED'))]));
  });
  await settle(page);
  const check = () => page.evaluate(() => { clinical.editor.state.doc.check(); return true; });
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 2, cols: 2 }] });
  const canonical = () => page.evaluate(() => { let table; clinical.editor.state.doc.descendants(node => { if (node.type.name === 'table') table = node.toJSON(); }); return JSON.stringify(table); });
  const originalJson = await canonical();

  await tableLocator(page).locator('tr').nth(1).locator('td').nth(1).click();
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Row');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 3, rowSelection: true, selectedCells: ['C1', 'C2', 'C3'] });
  expect(await check()).toBe(true);

  await page.keyboard.press('Escape');
  await tableLocator(page).locator('tr').nth(1).locator('td').nth(1).click();
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Column');
  const columnSelection = await selectionInfo(page);
  expect(columnSelection).toMatchObject({ cellSelection: true, rowSelection: false, colSelection: true });
  expect(columnSelection.selectedCells).toContain('C2');
  expect(await check()).toBe(true);

  await page.keyboard.press('Escape');
  await tableLocator(page).locator('tr').nth(1).locator('td').nth(1).click();
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Table');
  expect(await selectionInfo(page)).toMatchObject({ cellSelection: true, ranges: 5, rowSelection: true, colSelection: true });
  expect(await check()).toBe(true);

  await page.keyboard.press('Escape');
  await tableLocator(page).locator('tr').nth(0).locator('td').first().click();
  await contextTableAction(page, 'Delete row');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 1, cols: 3, cells: [['C1', 'C2', 'C3']] }] });
  expect(await check()).toBe(true);
  await page.keyboard.press('Control+z');
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 2, cols: 2 }] });
  expect(await canonical()).toBe(originalJson);
  expect(await check()).toBe(true);

  await tableLocator(page).locator('tr').nth(1).locator('td').nth(1).click();
  await page.locator('[data-table-context]').click();
  await tableAction(page, 'Table');
  await tableAction(page, 'Delete entire table');
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
  await page.keyboard.press('Control+z');
  await settle(page);
  expect(await tableInfo(page)).toMatchObject({ count: 1, tables: [{ rows: 2, cols: 2 }] });
  expect(await canonical()).toBe(originalJson);
  expect(await check()).toBe(true);
  await page.keyboard.press('Control+Shift+z');
  expect(await tableInfo(page)).toMatchObject({ count: 0, domTables: 0 });
});
