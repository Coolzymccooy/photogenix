import { test, expect, type Page } from '@playwright/test';
import { cellBtn, ensureOpen, gotoTab, openApp, valueField } from './helpers';
import { dropPhotos } from './r3-helpers';

const tool = (page: Page) => page.locator('[data-tool-id="style.personal-style"]');

async function setContrast(page: Page, value: string): Promise<void> {
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const field = valueField(page, 'Exposure contrast');
  await field.fill(value);
  await field.press('Enter');
}

async function contrast(page: Page): Promise<number> {
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  return Number(await valueField(page, 'Exposure contrast').inputValue());
}

async function openStyle(page: Page): Promise<void> {
  await gotoTab(page, 'Style');
  await ensureOpen(page, 'style.personal-style');
}

test('personal style: learn, apply with an amount, undo, keep across a reload', async ({ page }) => {
  await openApp(page);
  await dropPhotos(page, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg'], () => 'portrait-bride.jpg');
  await expect(page.locator('.pg-cell')).toHaveCount(5, { timeout: 30_000 });
  await expect(page.locator('img[alt="Edited photo"]')).toBeVisible({ timeout: 30_000 });

  await openStyle(page);
  await expect(tool(page).getByRole('button', { name: 'Learn from 0' })).toBeDisabled();
  for (let i = 0; i < 3; i += 1) {
    await cellBtn(page, i).click();
    await setContrast(page, '30');
  }

  await cellBtn(page, 3).click();
  await openStyle(page);
  await tool(page).getByRole('button', { name: 'Learn from 3' }).click();
  const name = tool(page).getByRole('textbox', { name: 'Style name' });
  await name.fill('Weddings');
  await name.press('Enter');
  await expect(tool(page).getByRole('button', { name: 'Weddings 3' })).toBeVisible();

  await tool(page).getByRole('button', { name: 'Apply', exact: true }).click();
  expect(await contrast(page)).toBe(30);
  await openStyle(page);
  const amount = valueField(page, 'Personal style amount');
  await amount.fill('50');
  await amount.press('Enter');
  expect(await contrast(page)).toBe(15);
  await page.getByRole('button', { name: /^Undo/ }).click();
  expect(await contrast(page)).toBe(0);

  // Two photos at once.
  await cellBtn(page, 4).click({ modifiers: ['Meta'] });
  await openStyle(page);
  await tool(page).getByRole('button', { name: 'Apply to 2' }).click();
  for (const i of [3, 4]) {
    await cellBtn(page, i).click();
    expect(await contrast(page)).toBe(15);
  }

  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.pg-cell')).toHaveCount(5, { timeout: 30_000 });
  await openStyle(page);
  await expect(tool(page).getByRole('button', { name: 'Weddings 3' })).toBeVisible();
  await tool(page).getByRole('button', { name: 'Delete Weddings' }).click();
  await expect(tool(page).getByRole('button', { name: 'Weddings 3' })).toHaveCount(0);
});
