import { expect, test } from '@playwright/test';

test('editable tables retain cells through keyboard navigation, layout and PDF conversion', async ({ page }) => {
  await page.goto('/free-form-letter/');
  await page.locator('.letter-body p').click();
  const actions = page.getByLabel('Table actions');
  await actions.selectOption('insert');
  const table = page.locator('.tiptap table');
  await expect(table.locator('tr')).toHaveCount(3);
  await table.locator('th').first().click();
  await page.keyboard.insertText('หัวข้อ SYNTHETIC');
  await page.keyboard.press('Tab');
  await page.keyboard.insertText('Second cell');
  await expect(table.locator('th').nth(1)).toHaveText('Second cell');
  await actions.selectOption('addRowAfter');
  await expect(table.locator('tr')).toHaveCount(4);
  await actions.selectOption('addColumnAfter');
  await expect(table.locator('tr').last().locator('td')).toHaveCount(4);

  const pdf = await page.evaluate(async () => {
    const payload = clinical.payload().payload;
    const blob = await PdfGenerator.generateBlob(payload);
    return { size: blob.size, table: payload.content.find(item=>item.table)?.table };
  });
  expect(pdf.size).toBeGreaterThan(10000);
  expect(pdf.table.body).toHaveLength(4);
  expect(JSON.stringify(pdf.table.body)).toContain('Second cell');
  await actions.selectOption('deleteTable');
  await expect(table).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(table.locator('th').first()).toHaveText('หัวข้อ SYNTHETIC');
});
