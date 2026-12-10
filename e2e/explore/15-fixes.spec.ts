/** Regression checks for the fixes made after the first exploratory report (2026-12-08). */
import { test, expect } from '@playwright/test';
import { openApp, importPhotos, imageStats, waitImageChange, gotoTab } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((res) => {
      const req = indexedDB.deleteDatabase('PhotoGenixDB_v5');
      req.onsuccess = req.onerror = req.onblocked = () => res();
    });
  });
});

test('fast relative encoder bursts all count', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.getByRole('button', { name: 'Surfaces' }).click();
  const row = page.locator('tr[data-binding-target="adjust.exposure.exposure"]');
  await row.getByRole('button', { name: 'Learn' }).click();
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 64]));
  await row.getByRole('button', { name: 'Rel' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await gotoTab(page, 'Adjust');
  const field = page.getByLabel('Exposure exposure value');
  const before = Number(await field.inputValue());
  await page.evaluate(() => {
    for (let i = 0; i < 10; i++) (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 1]);
  });
  await page.waitForTimeout(500);
  expect(Number(await field.inputValue()) - before).toBeCloseTo(0.5, 2);
  // One undo step for the whole burst.
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => Number(await field.inputValue())).toBeCloseTo(before, 2);
});

test('a failed cloud AI edit shows a short error', async ({ page }) => {
  await page.route('**/api/ai/**', (r) => r.fulfill({ status: 500, body: '{"error":"x"}' }));
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Generate');
  await page.getByRole('button', { name: /Super enhance/ }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('failed', { timeout: 20_000 });
});

test('Esc in a value field cancels the typed value', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Adjust');
  const field = page.getByLabel('Exposure exposure value');
  await field.click();
  await field.fill('3');
  await field.press('Escape');
  await expect(field).toHaveValue('0.00');
});

test('filter hiding the current photo moves the selection', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.keyboard.press('1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('4');
  await page.keyboard.press('ArrowLeft');
  await gotoTab(page, 'Library');
  await page.getByRole('button', { name: '3★' }).click();
  await expect(page.locator('.pg-browser-head')).toContainText('1 of 1');
  await expect(page.locator('.pg-cell.is-selected')).toHaveCount(1);
});

test('order and selection survive a reload', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.keyboard.press('ArrowRight');
  const names = async () => page.locator('.pg-cell-name').allInnerTexts();
  const before = await names();
  const selected = await page.locator('.pg-cell.is-selected .pg-cell-name').innerText();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  expect(await names()).toEqual(before);
  await expect(page.locator('.pg-cell.is-selected .pg-cell-name')).toHaveText(selected);
});

test('photos survive a reload straight after the import', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.reload();
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
});

test('crop and straighten work on the image', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  const stage = (await page.getByTestId('viewer-stage').boundingBox())!;
  const img = (await page.locator('img[alt="Edited photo"]').boundingBox())!;

  await page.keyboard.press('c');
  const s0 = await imageStats(page);
  await page.mouse.move(img.x + img.width * 0.25, img.y + img.height * 0.25);
  await page.mouse.down();
  await page.mouse.move(img.x + img.width * 0.75, img.y + img.height * 0.75, { steps: 6 });
  await page.mouse.up();
  const cropped = await waitImageChange(page, s0);
  expect(cropped.changed).toBe(true);
  await gotoTab(page, 'Shape');

  await page.keyboard.press('r');
  const s1 = await imageStats(page);
  const y = stage.y + stage.height / 2;
  await page.mouse.move(stage.x + stage.width * 0.3, y);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width * 0.7, y + 40, { steps: 6 });
  await page.mouse.up();
  await waitImageChange(page, s1);
  const angle = Number(await page.getByLabel('Rotation and flip angle value').inputValue());
  // A line falling to the right (clockwise tilt) is levelled by turning anticlockwise.
  expect(angle).toBeLessThan(-3);
});

test('⌘K does nothing with no photo; prompt input is focused when opened', async ({ page }) => {
  await openApp(page);
  await page.keyboard.press('Meta+k');
  await expect(page.getByLabel('Natural-language edit bar')).toHaveCount(0);
  await importPhotos(page);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+k');
  await expect(page.getByLabel('Natural-language edit bar').locator('input[type=text]')).toBeFocused();
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Natural-language edit bar')).toHaveCount(0);
});

// Codex review on PR #10
test('pan survives an adjustment while zoomed', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+=');
  await page.keyboard.press('Meta+=');
  const stage = (await page.getByTestId('viewer-stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width / 2 + 150, stage.y + stage.height / 2 + 80, { steps: 5 });
  await page.mouse.up();
  const left = async () => (await page.locator('img[alt="Edited photo"]').boundingBox())!.x;
  const before = await left();
  const field = page.getByLabel('Exposure exposure value');
  await field.fill('0.5');
  await field.press('Enter');
  await page.waitForTimeout(1500);
  expect(Math.abs((await left()) - before)).toBeLessThan(2);
});

test('crop drawn in side-by-side mode matches the box', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await page.getByRole('button', { name: 'Side', exact: true }).click();
  await page.keyboard.press('c');
  const img = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.move(img.x + img.width * 0.2, img.y + img.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(img.x + img.width * 0.6, img.y + img.height * 0.6, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await page.locator('img[alt="Edited photo"]').evaluate((i: HTMLImageElement) => i.naturalWidth))).toBeLessThan(700);
  const w = await page.locator('img[alt="Edited photo"]').evaluate((i: HTMLImageElement) => i.naturalWidth);
  // 40 % of a ~1200 px wide preview, not stretched to the right edge (which would be 80 %).
  expect(w).toBeGreaterThan(380);
  expect(w).toBeLessThan(600);
});

test('white balance pick maps through a horizontal flip', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-glasses.jpg']);
  const pickAt = async (fx: number) => {
    const img = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
    await page.keyboard.press('w');
    await page.mouse.click(img.x + img.width * fx, img.y + img.height * 0.2);
    await gotoTab(page, 'Adjust');
    await page.waitForTimeout(400);
    return Number(await page.getByLabel('White balance kelvin value').inputValue());
  };
  const plain = await pickAt(0.1);
  await page.keyboard.press('Meta+r');
  await gotoTab(page, 'Shape');
  await page.getByRole('button', { name: 'Flip horizontal' }).click();
  await page.waitForTimeout(1500);
  const flipped = await pickAt(0.9);
  expect(Math.abs(flipped - plain)).toBeLessThanOrEqual(20);
});
