import { expect, test } from '@playwright/test';

function snapshot(hn, full_name) {
  return {
    schema_version: 1, status: 'complete', cached: false, identity_verified: true,
    retrieved_at: '2026-12-25T10:30:00Z',
    patient: { hn, full_name, identification_number: '001-AA', date_of_birth: '1991-07-08', sex: 'female' },
    laboratory: { status: 'complete', results: [{ test: 'HIV viral load', result: '<20', unit: 'copies/mL', date: '2026-11-20' }] },
    medications: { status: 'complete', history: [{ date: '2026-11-20', items: [{ name: 'SYNTHETIC MEDICATION', quantity: '30' }] }] },
  };
}

test('verified patient import confirms identity, preserves edits on Refresh and resets history on replacement', async ({ page }) => {
  const calls = [];
  await page.route('**/api/v1/patient-data-status', route => route.fulfill({ json: { enabled: true } }));
  await page.route('**/api/v1/letter-data', route => {
    const data = route.request().postDataJSON();
    calls.push(data);
    return route.fulfill({ json: snapshot(data.hn, data.hn === '1234/65-28' ? 'SYNTHETIC ALPHA' : 'SYNTHETIC BRAVO') });
  });
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/referral/');
  const name = page.locator('.tiptap [data-field-id="patient.name"] .field-content');
  const confirm = page.getByRole('dialog', { name: 'Confirm patient identity' });
  const hn = page.getByLabel('Patient HN');
  await hn.fill('1234/65-28');
  await hn.press('Enter');
  await expect(confirm).toContainText('SYNTHETIC ALPHA');
  await expect(name).not.toContainText('SYNTHETIC ALPHA');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(name).toHaveText('SYNTHETIC ALPHA');
  await expect(page.locator('.tiptap [data-field-id="patient.identificationNumber"] .field-content')).toHaveText('001-AA');
  await page.evaluate(()=>clinical.addSections(['hiv']));
  await page.getByRole('button',{name:'Laboratory',exact:true}).click();
  await page.getByRole('button',{name:'Use Latest HIV viral load',exact:true}).click();
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVL"] .field-content')).toHaveText('<20');
  await expect(page.locator('.tiptap [data-field-id="hiv.latestVLUnit"] .field-content')).toHaveText('copies/mL');
  await page.getByRole('button',{name:'Close',exact:true}).click();

  const beforeReference = await page.evaluate(() => clinical.editor.getJSON());
  await page.getByRole('button', { name: 'Medication History' }).click();
  await expect(page.getByRole('complementary', { name: 'Medication History' })).toContainText('SYNTHETIC MEDICATION');
  expect(await page.evaluate(() => clinical.editor.getJSON())).toEqual(beforeReference);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => clinical.setValue('patient.name', 'MANUALLY EDITED ALPHA'));
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await confirm.getByRole('button', { name: 'Apply patient data' }).click();
  await expect(name).toHaveText('MANUALLY EDITED ALPHA');
  expect(calls[1]).toMatchObject({ hn: '1234/65-28', force_refresh: true });

  await hn.fill('5678/65-28');
  await page.getByRole('button', { name: 'Fetch', exact: true }).click();
  await expect(confirm).toContainText('clears the current documents');
  await confirm.getByRole('button', { name: 'Import patient' }).click();
  await expect(name).toHaveText('SYNTHETIC BRAVO');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(name).toHaveText('SYNTHETIC BRAVO');
  expect(await page.evaluate(() => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }))).not.toMatch(/SYNTHETIC|MANUALLY EDITED|001-AA/);
  await page.getByRole('button', { name: 'Clear Form' }).click();
  await expect(name).not.toContainText('SYNTHETIC');
  await expect(hn).toHaveValue('');
});
