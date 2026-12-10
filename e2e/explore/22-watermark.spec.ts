import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import sharp from 'sharp';
import { ensureOpen, gotoTab, importPhotos, openApp, valueField } from './helpers';

const tool = (page: Page) => page.locator('[data-tool-id="export.watermark"]');
const dialog = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('#export-recipes-title') });
const type = (page: Page, name: string) => tool(page).getByRole('group', { name: 'Watermark type' }).getByRole('button', { name });

async function openTool(page: Page): Promise<void> {
  await gotoTab(page, 'Export');
  await ensureOpen(page, 'export.watermark');
}

async function openExport(page: Page): Promise<void> {
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+e');
  await expect(dialog(page)).toBeVisible();
}

interface Pixels {
  readonly data: Buffer;
  readonly w: number;
  readonly h: number;
}

async function runExport(page: Page): Promise<Pixels> {
  await openExport(page);
  const download = page.waitForEvent('download', { timeout: 60_000 });
  await dialog(page).getByRole('button', { name: /^Export \d+ recipe/ }).click();
  const file = await (await download).path();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  const { data, info } = await sharp(fs.readFileSync(file)).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** Mean absolute difference over a box given in shares of the photo. */
function difference(a: Pixels, b: Pixels, box: readonly [number, number, number, number]): number {
  expect([a.w, a.h]).toEqual([b.w, b.h]);
  let sum = 0;
  let n = 0;
  for (let y = Math.floor(box[1] * a.h); y < box[3] * a.h; y += 1) {
    for (let x = Math.floor(box[0] * a.w); x < box[2] * a.w; x += 1) {
      for (let c = 0; c < 3; c += 1) sum += Math.abs(a.data[(y * a.w + x) * 3 + c] - b.data[(y * a.w + x) * 3 + c]);
      n += 3;
    }
  }
  return sum / n;
}

const BOTTOM_RIGHT = [0.6, 0.8, 1, 1] as const;
const TOP_LEFT = [0, 0, 0.5, 0.3] as const;

test('watermark: text on JPEG and TIFF, saved with its export recipe', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  const plain = await runExport(page);

  await openTool(page);
  await type(page, 'Text').click();
  await tool(page).getByRole('textbox', { name: 'Text', exact: true }).fill('© Studio');
  await valueField(page, 'Watermark size').fill('40');
  await valueField(page, 'Watermark size').press('Enter');
  await valueField(page, 'Watermark opacity').fill('100');
  await valueField(page, 'Watermark opacity').press('Enter');
  await expect(tool(page).getByRole('img', { name: 'Watermark preview' })).toBeVisible();

  const marked = await runExport(page);
  expect(difference(plain, marked, BOTTOM_RIGHT)).toBeGreaterThan(5);
  expect(difference(plain, marked, TOP_LEFT)).toBeLessThan(0.5);

  await tool(page).getByRole('button', { name: 'Top left' }).click();
  const moved = await runExport(page);
  expect(difference(plain, moved, TOP_LEFT)).toBeGreaterThan(5);
  expect(difference(plain, moved, BOTTOM_RIGHT)).toBeLessThan(0.5);

  // The same recipe as a 16-bit TIFF.
  await openExport(page);
  await dialog(page).getByLabel('Format').selectOption('tiff16');
  await page.keyboard.press('Escape');
  const tiff = await runExport(page);
  expect(difference(moved, tiff, TOP_LEFT)).toBeLessThan(4);

  // Only this recipe carries it, and it is still there after a reload.
  await tool(page).getByLabel('Recipe').selectOption({ label: 'Web proof JPEG' });
  await expect(type(page, 'Off')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('.pg-cell')).toHaveCount(1, { timeout: 30_000 });
  await openTool(page);
  await expect(tool(page).getByRole('textbox', { name: 'Text', exact: true })).toHaveValue('© Studio');
  await expect(tool(page).getByRole('button', { name: 'Top left' })).toHaveAttribute('aria-pressed', 'true');

  // Switched off in the export dialog, the photo goes out clean.
  await openExport(page);
  await dialog(page).getByLabel('Format').selectOption('jpeg');
  await dialog(page).getByLabel('Watermark').selectOption('off');
  await page.keyboard.press('Escape');
  expect(difference(plain, await runExport(page), TOP_LEFT)).toBe(0);
});

test('watermark: a PNG logo keeps its transparency', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  const plain = await runExport(page);
  // Left half solid green, right half clear.
  const logo = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: { create: { width: 100, height: 100, channels: 4, background: { r: 0, g: 255, b: 0, alpha: 1 } } }, left: 0, top: 0 }])
    .png()
    .toBuffer();
  await openTool(page);
  await type(page, 'Image').click();
  const chooser = page.waitForEvent('filechooser');
  await tool(page).getByRole('button', { name: 'Choose watermark image' }).click();
  await (await chooser).setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await expect(tool(page)).toContainText('logo.png');
  await tool(page).getByRole('button', { name: 'Centre' }).click();
  for (const [label, value] of [['Watermark size', '50'], ['Watermark opacity', '100']]) {
    await valueField(page, label).fill(value);
    await valueField(page, label).press('Enter');
  }
  const marked = await runExport(page);
  const centre = (x: number) => {
    const i = (Math.floor(marked.h / 2) * marked.w + Math.floor(x * marked.w)) * 3;
    return [...marked.data.subarray(i, i + 3)];
  };
  const solid = centre(0.4);
  expect(solid[1]).toBeGreaterThan(240);
  expect(solid[0]).toBeLessThan(15);
  expect(difference(plain, marked, [0.55, 0.48, 0.65, 0.52])).toBeLessThan(1);
});

test('watermark: switched on but empty stops the export', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-bride.jpg']);
  await openTool(page);
  await type(page, 'Text').click();
  await openExport(page);
  await dialog(page).getByRole('button', { name: /^Export \d+ recipe/ }).click();
  await expect(dialog(page).getByRole('status')).toHaveText('Watermark needs text');
});

test('style and watermark tools have no serious accessibility problems', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  const serious = async () =>
    // The primary button's own contrast predates these tools and is tracked separately.
    (await new AxeBuilder({ page }).include('.pg-panel').exclude('.pg-chip-btn.is-primary').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes[0]?.html}`);
  await openTool(page);
  for (const kind of ['Image', 'Text']) {
    await type(page, kind).click();
    expect(await serious()).toEqual([]);
  }
  await gotoTab(page, 'Style');
  await ensureOpen(page, 'style.match-look');
  await ensureOpen(page, 'style.personal-style');
  await page.locator('[data-tool-id="style.match-look"]').getByRole('button', { name: 'Library' }).click();
  expect(await serious()).toEqual([]);
});
