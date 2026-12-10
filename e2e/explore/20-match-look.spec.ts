import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { cellBtn, ensureOpen, gotoTab, imageStats, importPhotos, openApp, valueField, waitImageChange } from './helpers';

const asset = (n: string) => path.resolve(__dirname, '../../design/prototype/assets', n);
const tool = (page: Page) => page.locator('[data-tool-id="style.match-look"]');

async function setValue(page: Page, label: string, value: string): Promise<void> {
  const field = valueField(page, label);
  await field.fill(value);
  await field.press('Enter');
}

async function read(page: Page): Promise<{ kelvin: number; ev: number }> {
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.white-balance');
  await ensureOpen(page, 'adjust.exposure');
  return {
    kelvin: Number(await valueField(page, 'White balance kelvin').inputValue()),
    ev: Number(await valueField(page, 'Exposure exposure').inputValue()),
  };
}

async function openMatch(page: Page): Promise<void> {
  await gotoTab(page, 'Style');
  await ensureOpen(page, 'style.match-look');
}

/** Presses Match and waits for it to finish. */
async function match(page: Page): Promise<void> {
  const button = tool(page).getByRole('button', { name: 'Match', exact: true });
  await button.click();
  await expect(button).toBeEnabled({ timeout: 30_000 });
  await expect(tool(page).getByRole('alert')).toHaveCount(0);
}

test('match look: library reference, amount and one undo step', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);

  // A bright, warm grade on the second photo.
  await cellBtn(page, 1).click();
  await read(page);
  await setValue(page, 'White balance kelvin', '8000');
  await setValue(page, 'Exposure exposure', '1');

  await cellBtn(page, 0).click();
  await openMatch(page);
  await page.waitForTimeout(800);
  const plain = await imageStats(page);
  await expect(tool(page).getByRole('button', { name: 'Match', exact: true })).toBeDisabled();
  await tool(page).getByRole('button', { name: 'Library' }).click();
  await tool(page).getByRole('button', { name: 'portrait-bride.jpg' }).click();
  await match(page);

  expect((await waitImageChange(page, plain)).changed).toBe(true);
  const matched = await read(page);
  expect(matched.kelvin).not.toBe(5500);
  expect(matched.ev).not.toBe(0);

  // The amount slides between the photo as it was and the match, and stays one undo step.
  await openMatch(page);
  await setValue(page, 'Match look amount', '0');
  expect(await read(page)).toEqual({ kelvin: 5500, ev: 0 });
  await openMatch(page);
  await setValue(page, 'Match look amount', '50');
  const half = await read(page);
  expect(half.ev).toBeCloseTo(matched.ev / 2, 1);
  await page.getByRole('button', { name: /^Undo/ }).click();
  expect(await read(page)).toEqual({ kelvin: 5500, ev: 0 });
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
});

test('match look: a file reference of the same photo changes nothing', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  await openMatch(page);
  const chooser = page.waitForEvent('filechooser');
  await tool(page).getByRole('button', { name: 'File' }).click();
  await (await chooser).setFiles(asset('portrait-bride.jpg'));
  await expect(tool(page)).toContainText('portrait-bride.jpg');
  await match(page);
  expect(await read(page)).toEqual({ kelvin: 5500, ev: 0 });
  await expect(page.getByRole('button', { name: /^Undo/ })).toBeDisabled();
});

test('match look: an unreadable file says so', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  await openMatch(page);
  const chooser = page.waitForEvent('filechooser');
  await tool(page).getByRole('button', { name: 'File' }).click();
  await (await chooser).setFiles({ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('nope') });
  await expect(tool(page).getByRole('alert')).toHaveText('Could not read photo');
});
