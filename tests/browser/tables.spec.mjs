import { expect, test } from '@playwright/test';

async function tableMenu(page) {
  await page.getByRole('button', { name: 'Table actions' }).click();
  const menu = page.getByRole('region', { name: 'Table', exact: true });
  await expect(menu).toBeVisible();
  return menu;
}
async function tableAction(page, name) {
  const menu = await tableMenu(page);
  await menu.getByRole('button', { name, exact: true }).click();
}

test('editable tables retain cells through keyboard navigation, layout and PDF conversion', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await page.locator('.letter-body p').click();
  const menu = await tableMenu(page);
  await expect(menu.getByRole('button', { name: 'Delete entire table', exact: true })).toBeDisabled();
  await menu.getByRole('button', { name: 'Insert table', exact: true }).click();
  const table = page.locator('.tiptap table');
  await expect(table.locator('tr')).toHaveCount(3);
  await table.locator('th').first().click();
  await page.keyboard.insertText('หัวข้อ SYNTHETIC');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('Second cell');
  await expect(table.locator('th').nth(1)).toHaveText('Second cell');
  await tableAction(page, 'Insert below');
  await expect(table.locator('tr')).toHaveCount(4);
  await tableAction(page, 'Insert right');
  await expect(table.locator('tr').last().locator('td')).toHaveCount(4);

  const pdf = await page.evaluate(async () => {
    const payload = clinical.payload().payload;
    const blob = await PdfGenerator.generateBlob(payload);
    return { size: blob.size, table: payload.content.find(item => item.table)?.table };
  });
  expect(pdf.size).toBeGreaterThan(10000);
  expect(pdf.table.body).toHaveLength(4);
  expect(JSON.stringify(pdf.table.body)).toContain('Second cell');
  await tableAction(page, 'Delete entire table');
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(table.locator('th').first()).toHaveText('หัวข้อ SYNTHETIC');
});

test('Delete entire table removes a one-cell table completely and Undo/Redo restore and remove it', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await page.locator('.letter-body p').click();
  await tableAction(page, 'Insert table');
  const table = page.locator('.tiptap table');
  await expect(table.locator('tr')).toHaveCount(3);
  await table.locator('td').first().click();
  for (let i = 0; i < 2; i++) await tableAction(page, 'Delete row');
  for (let i = 0; i < 2; i++) await tableAction(page, 'Delete column');
  await expect(table.locator('tr')).toHaveCount(1);
  await expect(table.locator('th, td')).toHaveCount(1);
  await table.locator('th, td').first().click();
  await tableAction(page, 'Delete entire table');
  await expect(table).toHaveCount(0);
  await expect(page.locator('.tiptap table')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(1);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.tiptap table')).toHaveCount(0);
});
