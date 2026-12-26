import { expect } from '@playwright/test';
import { openInsert } from './insert-helpers.mjs';

export async function sectionMenu(page, id) {
  const heading = page.locator(`.tiptap [data-section-id="${id}"]`).first();
  if (await heading.count()) await heading.evaluate(node => {
    const child = [...node.children].find(el => {
      const rect = el.getBoundingClientRect();
      return rect.height > 0 && rect.width > 0;
    });
    (child || node).scrollIntoView({ block: 'center' });
  });
  const trigger = page.locator(`[data-section-control="${id}"]`).first();
  await trigger.click();
  const menu = page.locator('.editor-dropdown');
  await expect(menu).toBeVisible();
  return menu;
}

export async function sectionButton(page, id, name) {
  const menu = await sectionMenu(page, id);
  await menu.getByRole('button', { name, exact: typeof name === 'string' }).first().click();
}

export async function removeSection(page, id, label) {
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await sectionButton(page, id, label ? new RegExp(`^Remove: ${escape(label)}$`) : /^Remove:/);
}

export async function moveSection(page, id, direction, label) {
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const prefix = direction === 'up' ? 'Move Up' : 'Move Down';
  await sectionButton(page, id, new RegExp(`^${prefix}:${label ? ` ${escape(label)}` : ''}`));
}

export async function moveSectionMedicine(page, id, direction) {
  const menu = await sectionMenu(page, id);
  await menu.getByRole('button', { name: direction === 'up' ? 'Move medicine up' : 'Move medicine down' }).first().click();
}

export async function removeMedicine(page, id) {
  const menu = await sectionMenu(page, id);
  await menu.getByRole('button', { name: 'Remove medicine' }).first().click();
}

export async function restoreMedicineRows(page, id) {
  const menu = await sectionMenu(page, id);
  await menu.getByRole('button', { name: 'Restore', exact: true }).click();
}

export async function restoreSection(page, id) {
  const menu = await openInsert(page);
  await menu.locator(`[data-section-choice="${id}"]`).check();
  await menu.getByRole('button', { name: 'Insert selected blocks', exact: true }).click();
}

export async function restoreFieldOccurrence(page, triggerFieldId, name) {
  const trigger = page.locator(`.tiptap [data-field-id="${triggerFieldId}"] .field-tools`).filter({ visible: true }).first();
  await trigger.click();
  const menu = page.locator('.editor-dropdown');
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name, exact: true }).click();
}
