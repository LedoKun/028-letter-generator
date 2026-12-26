import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('templates stay patient-free, persist in IndexedDB and transfer as JSON', async ({ page, browser }) => {
  await page.goto('/free-form-letter/');
  await expect(page.locator('.tiptap')).toBeVisible();
  await page.evaluate(() => {
    clinical.setValue('patient.name', 'SYNTHETIC SESSION PATIENT');
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'SYNTHETIC SESSION PROSE');
  });
  const templates = page.getByRole('button', { name: 'Templates', exact: true });
  await templates.click();
  await page.getByRole('button', { name: 'Edit Template', exact: true }).click();
  await expect(page.getByText('Template Mode', { exact: true })).toBeVisible();
  await expect(page.locator('.tiptap')).not.toContainText('SYNTHETIC SESSION PROSE');
  await page.evaluate(() => {
    const { editor } = clinical;
    const body = editor.view.dom.querySelector('.letter-body p');
    editor.commands.insertContentAt(editor.view.posAtDOM(body, 0), 'Reusable follow-up wording');
  });
  await templates.click();
  await page.getByLabel('Template name').fill('Follow-up template');
  await page.getByRole('button', { name: 'Save as New Template', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Template saved in this browser.' })).toBeVisible();
  await templates.click();
  await page.getByRole('button', { name: 'Return to Document' }).click();
  await expect(page.locator('.tiptap')).toContainText('SYNTHETIC SESSION PROSE');

  await page.reload();
  const select = page.getByLabel('Document template');
  await expect(select.locator('option', { hasText: 'Follow-up template' })).toBeAttached();
  await select.selectOption({ label: 'Follow-up template' });
  await expect(page.locator('.tiptap')).toContainText('Reusable follow-up wording');
  await expect(page.locator('.tiptap')).not.toContainText('SYNTHETIC');
  await templates.click();
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Template' }).click();
  const exported = await readFile(await (await downloadEvent).path());
  expect(exported.toString()).not.toMatch(/SYNTHETIC|sessionData|patient\.name.*value/);

  const second = await browser.newContext();
  try {
    const importPage = await second.newPage();
    await importPage.goto(page.url());
    await importPage.getByRole('button', { name: 'Templates', exact: true }).click();
    const picker = importPage.waitForEvent('filechooser');
    await importPage.getByRole('button', { name: 'Import Template' }).click();
    await (await picker).setFiles({ name: 'template.json', mimeType: 'application/json', buffer: exported });
    const imported = importPage.getByLabel('Document template');
    await expect(imported.locator('option', { hasText: 'Follow-up template' })).toBeAttached();
    await imported.selectOption({ label: 'Follow-up template' });
    await expect(importPage.locator('.tiptap')).toContainText('Reusable follow-up wording');
  } finally {
    await second.close();
  }
});
