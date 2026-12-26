import { expect, test } from '@playwright/test';

test('legacy patient storage is cleared and formatted paste is safely undoable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sharedPatientInfo', 'synthetic-old-patient'));
  const remoteRequests = [];
  await page.route('https://paste.invalid/**', route => {
    remoteRequests.push(route.request().url());
    return route.abort();
  });
  await page.goto('/free-form-letter/');
  const paragraph = page.locator('.letter-body p').first();
  await paragraph.click();
  expect(await page.evaluate(() => localStorage.getItem('sharedPatientInfo'))).toBeNull();
  await paragraph.evaluate(element => {
    const { editor } = window.clinical;
    editor.commands.setTextSelection(editor.view.posAtDOM(element, 0));
    editor.view.focus();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', 'Synthetic text and emphasis');
    clipboardData.setData('text/html', '<p><strong>Synthetic text</strong> and <em>emphasis</em><img src="https://paste.invalid/sentinel" onerror="alert(1)"><script>alert(2)</script></p>');
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
  });
  await expect(paragraph.locator('strong')).toHaveText('Synthetic text');
  await expect(paragraph.locator('em')).toHaveText('emphasis');
  await expect(paragraph).toHaveText('Synthetic text and emphasis');
  expect(remoteRequests).toEqual([]);

  await paragraph.evaluate(element => {
    const { editor } = window.clinical;
    const from = editor.view.posAtDOM(element, 0);
    editor.commands.setTextSelection({ from, to: from + element.textContent.length });
  });
  await page.getByLabel('Formatting', { exact: true }).selectOption('clear');
  await expect(paragraph.locator('strong, em')).toHaveCount(0);
  await expect(paragraph).toHaveText('Synthetic text and emphasis');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(paragraph.locator('strong')).toHaveText('Synthetic text');
  await expect(paragraph.locator('em')).toHaveText('emphasis');

  const previous = await page.evaluate(() => ({
    document: clinical.editor.getJSON(), selection: clinical.editor.state.selection.toJSON(), pdf: clinical.payload().payload.content,
  }));
  const marks = page.getByRole('button', { name: 'Show formatting marks' });
  await marks.click();
  await expect(paragraph.locator('[data-symbol="¶"]')).toBeAttached();
  await expect(paragraph.locator('[data-symbol="·"]').first()).toBeAttached();
  expect(await page.evaluate(() => clinical.payload().payload.content)).toEqual(previous.pdf);
  await marks.click();
  await expect(paragraph.locator('.fm-mark, .fm-space')).toHaveCount(0);
  await page.getByLabel('Editor view').selectOption('continuous');
  await expect(page.locator('.document-surface')).toHaveClass(/continuous-view/);
  await expect(page.locator('.page-spacer, .paper')).toHaveCount(0);
  await page.getByLabel('Editor view').selectOption('pages');
  await expect(page.locator('.paper').first()).toBeVisible();
  expect(await page.evaluate(() => ({
    document: clinical.editor.getJSON(), selection: clinical.editor.state.selection.toJSON(), pdf: clinical.payload().payload.content,
  }))).toEqual(previous);
});

test('removing a nested list item and replacing its prose are undoable', async ({ page }) => {
  await page.goto('/free-form-letter/');
  const body = page.locator('.letter-body');
  await body.locator('p').first().click();
  await page.getByRole('button', { name: /Bulleted list/ }).click();
  await page.keyboard.insertText('First clinical item');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('Nested clinical item');
  await page.keyboard.press('Tab');
  await expect(body.locator('ul ul')).toHaveCount(1);
  await page.getByLabel('Formatting', { exact: true }).selectOption('list');
  await expect(body.locator('ul ul')).toHaveCount(0);
  await expect(body.locator(':scope > ul li')).toHaveText('First clinical item');
  await expect(body.locator(':scope > p').filter({ hasText: 'Nested clinical item' })).toBeVisible();

  await page.getByRole('button', { name: 'Find and replace' }).click();
  await page.getByRole('searchbox', { name: 'Find text' }).fill('Nested');
  await page.getByRole('textbox', { name: 'Replacement text' }).fill('Separate');
  await page.getByRole('button', { name: 'Replace all' }).click();
  await expect(body).toContainText('Separate clinical item');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(body).toContainText('Nested clinical item');
});
