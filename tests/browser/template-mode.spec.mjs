import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
});

async function templatesMenu(page) {
  await page.getByRole('button', { name: 'Templates', exact: true }).click();
  return page.locator('.editor-dropdown');
}
async function saveAsNew(page, name) {
  const menu = await templatesMenu(page);
  const input = page.getByLabel('Template name');
  await input.fill(name);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
}
async function storedTemplates(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('clinical-document-templates', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('definitions', 'readonly');
      const all = tx.objectStore('definitions').getAll();
      all.onsuccess = () => { db.close(); resolve(all.result); };
      all.onerror = () => reject(all.error);
    };
  }));
}

test('templates are flat, patient-free, save automatically activates and transfer as JSON', async ({ page, browser }) => {
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeVisible();
  await page.evaluate(() => {
    clinical.setValue('patient.name', 'SYNTHETIC SESSION PATIENT');
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'SYNTHETIC SESSION PROSE');
  });
  const menu = await templatesMenu(page);
  await expect(menu.locator('.template-menu')).toBeVisible();
  await expect(menu.getByText('Document: Free-form / Custom Letter · English')).toBeVisible();
  await expect(menu.locator('.template-item.is-active .template-active')).toHaveText('✓');
  await expect(menu.getByRole('button', { name: 'Reset Built-in Template' })).toHaveCount(0);
  await menu.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await expect(page.getByText(/^Editing template: Default English Free-form/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save as new', exact: true })).toBeVisible();
  await expect(page.locator('.tiptap')).not.toContainText('SYNTHETIC SESSION PROSE');
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Reusable follow-up wording');
  });
  await saveAsNew(page, 'Follow-up template');
  await expect(page.getByRole('status').filter({ hasText: 'Template saved in this browser.' })).toBeVisible();
  await expect(page.getByText(/^Editing template:/)).toHaveCount(0);
  await expect(page.locator('.tiptap')).toContainText('Reusable follow-up wording');
  const select = page.getByLabel('Document template');
  await expect(select.locator(':scope > option')).toHaveCount(4);
  await expect(select).toHaveValue('freeform');
  await expect(select.locator('option', { hasText: 'Follow-up template' })).toHaveCount(0);
  await expect(page.locator('[data-templates]')).toContainText('Follow-up template');
  const stored = await storedTemplates(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ name: 'Follow-up template', documentType: 'freeform', language: 'en' });
  expect(stored[0].baseTemplate).toBeUndefined();
  expect(JSON.stringify(stored[0])).not.toMatch(/SYNTHETIC/);

  await page.reload();
  const reloadedSelect = page.getByLabel('Document template');
  await expect(reloadedSelect.locator(':scope > option')).toHaveCount(4);
  await expect(reloadedSelect.locator('option', { hasText: 'Follow-up template' })).toHaveCount(0);
  const reloadMenu = await templatesMenu(page);
  await reloadMenu.getByRole('button', { name: 'Follow-up template', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('Reusable follow-up wording');
  await expect(page.locator('.tiptap')).not.toContainText('SYNTHETIC');
  const activeMenu = await templatesMenu(page);
  await expect(activeMenu.locator('.template-item.is-active')).toContainText('Follow-up template');
  const downloadEvent = page.waitForEvent('download');
  await activeMenu.getByRole('button', { name: 'Export Template', exact: true }).click();
  const exported = await readFile(await (await downloadEvent).path());
  expect(exported.toString()).not.toMatch(/SYNTHETIC|sessionData|baseTemplate/);

  const second = await browser.newContext();
  try {
    const importPage = await second.newPage();
    await importPage.goto(page.url());
    const importMenu = importPage.getByRole('button', { name: 'Templates', exact: true });
    await importMenu.click();
    const picker = importPage.waitForEvent('filechooser');
    await importPage.getByRole('button', { name: 'Import Template', exact: true }).click();
    await (await picker).setFiles({ name: 'template.json', mimeType: 'application/json', buffer: exported });
    const imported = importPage.getByLabel('Document template');
    await expect(imported.locator(':scope > option')).toHaveCount(4);
    await expect(imported.locator('option', { hasText: 'Follow-up template' })).toHaveCount(0);
    await importPage.getByRole('button', { name: 'Templates', exact: true }).click();
    await importPage.locator('.editor-dropdown').getByRole('button', { name: 'Follow-up template', exact: true }).click();
    await expect(importPage.locator('.tiptap')).toContainText('Reusable follow-up wording');
  } finally {
    await second.close();
  }
});

test('editing an existing custom template keeps its identity and Save activates saved content', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await templatesMenu(page);
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'First reusable wording');
  });
  await saveAsNew(page, 'Independent A');
  const [original] = await storedTemplates(page);
  await page.reload();
  const activeMenu = await templatesMenu(page);
  await activeMenu.getByRole('button', { name: 'Independent A', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('First reusable wording');
  const editMenu = await templatesMenu(page);
  await editMenu.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await expect(page.getByText('Editing template: Independent A')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeVisible();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Updated reusable wording');
  });
  const renameMenu = await templatesMenu(page);
  await page.getByLabel('Template name').fill('Independent A renamed');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Template saved in this browser.' })).toBeVisible();
  await expect(page.locator('.tiptap')).toContainText('Updated reusable wording');
  const stored = await storedTemplates(page);
  expect(stored).toHaveLength(1);
  expect(stored[0].id).toBe(original.id);
  expect(stored[0].name).toBe('Independent A renamed');
  expect(stored[0].createdAt).toBe(original.createdAt);
});

test('built-in working copies create independent custom templates, delete independently and warn before discard', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeVisible();
  const normalizedText = () => page.locator('.tiptap').evaluate(node => node.innerText.replace(/\s+/g, ' ').trim());
  const builtinText = await normalizedText();
  await templatesMenu(page);
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Temporary edit');
  });
  page.once('dialog', async dialog => { expect(dialog.message()).toContain('Discard'); await dialog.dismiss(); });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText(/^Editing template:/)).toBeVisible();
  page.once('dialog', async dialog => { await dialog.accept(); });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(await normalizedText()).toBe(builtinText);
  expect(await storedTemplates(page)).toHaveLength(0);

  await templatesMenu(page);
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'One wording');
  });
  await saveAsNew(page, 'Template One');
  await templatesMenu(page);
  await page.getByRole('button', { name: 'Default — Free-form / Custom Letter', exact: true }).click();
  await templatesMenu(page);
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Two wording');
  });
  await saveAsNew(page, 'Template Two');
  const stored = await storedTemplates(page);
  expect(stored).toHaveLength(2);
  expect(new Set(stored.map(record => record.id)).size).toBe(2);
  for (const record of stored) expect(record.documentType).toBe('freeform');

  const selectOneMenu = await templatesMenu(page);
  await selectOneMenu.getByRole('button', { name: 'Template One', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('One wording');
  await expect(page.locator('.tiptap')).not.toContainText('Two wording');
  const deleteMenu = await templatesMenu(page);
  page.once('dialog', async dialog => { await dialog.accept(); });
  await deleteMenu.getByRole('button', { name: 'Delete Template', exact: true }).click();
  await expect(page.locator('.editor-dropdown')).toHaveCount(0);
  await expect.poll(async () => (await storedTemplates(page)).length).toBe(1);
  const selectTwoMenu = await templatesMenu(page);
  await selectTwoMenu.getByRole('button', { name: 'Template Two', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('Two wording');
});

test('legacy template records migrate idempotently while preserving content and identities', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeVisible();
  await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('clinical-document-templates', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('definitions', 'readwrite');
      const content = text => [{ type: 'bodyText', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }];
      const store = tx.objectStore('definitions');
      store.clear();
      store.put({ schemaVersion: 1, id: 'builtin-referral-th', name: 'Local modified builtin', baseTemplate: 'referral', language: 'th', document: { type: 'doc', content: content('LEGACY BUILTIN CONTENT') } });
      store.put({ schemaVersion: 1, id: 'custom-legacy-1', name: 'Legacy Custom One', baseTemplate: 'freeform', language: 'en', document: { type: 'doc', content: content('LEGACY CUSTOM ONE') } });
      store.put({ schemaVersion: 1, id: 'custom-legacy-2', name: 'Legacy Custom Two', baseTemplate: 'freeform', language: 'en', document: { type: 'doc', content: content('LEGACY CUSTOM TWO') } });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
  }));
  await page.reload();
  await expect(page.locator('.tiptap')).toBeVisible();
  const stored = await storedTemplates(page);
  expect(stored).toHaveLength(3);
  expect(stored.every(record => record.documentType && record.baseTemplate === undefined)).toBe(true);
  expect(stored.some(record => record.id === 'custom-referral-th' && record.name === 'Local modified builtin')).toBe(true);
  expect(stored.some(record => record.id === 'custom-legacy-1')).toBe(true);
  expect(stored.some(record => record.id === 'custom-legacy-2')).toBe(true);
  expect(stored.some(record => record.id === 'builtin-referral-th')).toBe(false);
  await page.reload();
  const again = await storedTemplates(page);
  expect(again.map(record => record.id).sort()).toEqual(stored.map(record => record.id).sort());

  const select = page.getByLabel('Document template');
  await expect(select.locator(':scope > option')).toHaveCount(4);
  for (const name of ['Legacy Custom One', 'Legacy Custom Two', 'Local modified builtin']) await expect(select.locator('option', { hasText: name })).toHaveCount(0);
  const legacyMenu = await templatesMenu(page);
  await legacyMenu.getByRole('button', { name: 'Legacy Custom One', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('LEGACY CUSTOM ONE');
  const legacyMenuTwo = await templatesMenu(page);
  await legacyMenuTwo.getByRole('button', { name: 'Legacy Custom Two', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('LEGACY CUSTOM TWO');
  await expect(page.locator('.tiptap')).not.toContainText('LEGACY CUSTOM ONE');
  const legacyMenuBuiltin = await templatesMenu(page);
  await legacyMenuBuiltin.getByRole('button', { name: 'Local modified builtin', exact: true }).click();
  await expect(page.locator('.tiptap')).toContainText('LEGACY BUILTIN CONTENT');
});

test('patient-specific tables and identities are refused as template content', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeVisible();
  await templatesMenu(page);
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), {
      type: 'table',
      content: [
        { type: 'tableRow', content: ['Investigation', 'Result', 'Reference range', 'Date'].map(text => ({ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })) },
        { type: 'tableRow', content: ['Synthetic', 'Positive', '', '01 Jan 2026'].map(text => ({ type: 'tableCell', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] })) },
      ],
    });
  });
  const menu = await templatesMenu(page);
  await page.getByLabel('Template name').fill('Unsafe template');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save as new', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'patient-specific laboratory or medication tables' })).toBeVisible();
  await expect(page.getByText(/^Editing template:/)).toBeVisible();
  expect(await storedTemplates(page)).toHaveLength(0);
});
