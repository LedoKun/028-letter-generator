import { expect, test } from '@playwright/test';

async function open(page) {
  await page.addInitScript(() => localStorage.setItem('documentLanguage', 'en'));
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.goto('/referral/');
  await expect(page.getByLabel('Patient HN')).toBeFocused();
}

function rowSpread(page, selector) {
  return page.locator(selector).evaluateAll(nodes => {
    const tops = nodes.filter(node => node.getBoundingClientRect().width > 0).map(node => Math.round(node.getBoundingClientRect().top));
    return Math.max(...tops) - Math.min(...tops);
  });
}

test('patient retrieval shares the first toolbar row while editing controls stay on one second row', async ({ page }) => {
  // Audit 020 adds authorised labelled patient integration buttons; the single first-row layout is verified at wide desktop width.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page);
  await expect(page.locator('.main-tools .patient-lookup')).toBeVisible();
  expect(await rowSpread(page, '.main-left > *')).toBeLessThan(12);
  expect(await rowSpread(page, '.format-tools > *, .main-actions > *')).toBeLessThan(12);
  for (const name of ['Templates', 'Fetch', 'Refresh', 'Labs', 'Cumulative labs', 'Medications', 'Print patient summary', 'Clear Form', 'PDF Preview', 'Print', 'Download PDF']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('toolbar wraps control groups naturally on narrow screens without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await open(page);
  await expect(page.locator('.patient-lookup')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await rowSpread(page, '.format-tools > *, .main-actions > *')).toBeGreaterThan(12);
});
