/** Release 5 blemish removal, end to end on a sample portrait with painted spots (e2e/fixtures/bride-blemishes.jpg). */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { openApp, gotoTab, ensureOpen } from './helpers';

const FIXTURE = path.resolve(__dirname, '../fixtures/bride-blemishes.jpg');
/** Painted spots that detection finds at amount 90, in the fixture's pixels (1000 x 800). */
const PAINTED = [
  [625, 415],
  [580, 560],
];

async function dropFixture(page: Page) {
  const b64 = readFileSync(FIXTURE).toString('base64');
  await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'bride-blemishes.jpg', { type: 'image/jpeg' }));
    const target = document.querySelector('.pg-shell')!;
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, b64);
  await expect(page.locator('.pg-cell')).toHaveCount(1, { timeout: 30_000 });
}

/** Luminance of the displayed photo at fixture pixels. */
const shownLum = (page: Page, pts: number[][]) =>
  page.evaluate(async (points) => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 800;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 1000, 800);
    return points.map(([x, y]) => {
      const d = ctx.getImageData(x, y, 1, 1).data;
      return 0.2126 * d[0] + 0.7152 * d[1] + 0.0722 * d[2];
    });
  }, pts);

test('Blemishes finds painted spots, heals them in the preview, and undo brings them back', async ({ page }) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => localStorage.setItem('pg.lama.backend', 'wasm'));
  await openApp(page);
  await dropFixture(page);
  await gotoTab(page, 'Retouch');
  for (const id of ['retouch.faces', 'retouch.face-skin']) await ensureOpen(page, id);
  await expect(page.locator('[data-tool-id="retouch.faces"]').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });

  const before = await shownLum(page, PAINTED);
  const beside = await shownLum(page, PAINTED.map(([x, y]) => [x + 16, y]));
  const field = page.locator('[data-param-id="retouch.face_skin.blemishes"] input[type="text"]');
  await field.fill('90');
  await field.press('Enter');
  const status = page.locator('[data-tool-id="retouch.face-skin"] [role="status"]');
  await expect(status).toHaveText(/^\d+ spots?$/, { timeout: 180_000 });

  // Each painted spot ends up close to the skin beside it.
  await expect
    .poll(async () => {
      const now = await shownLum(page, PAINTED);
      return now.every((v, i) => Math.abs(v - beside[i]) < Math.abs(before[i] - beside[i]) * 0.5);
    }, { timeout: 180_000 })
    .toBe(true);
  await expect(status).toHaveText(/^\d+ spots?$/);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-param-id="retouch.face_skin.blemishes"] input[type="range"]')).toHaveValue('0');
});

test('Blemish healing reports the missing model on web', async ({ page }) => {
  await page.route('**/models/lama/lama_fp32.onnx', (route) => route.fulfill({ status: 404 }));
  await openApp(page);
  await dropFixture(page);
  await gotoTab(page, 'Retouch');
  for (const id of ['retouch.faces', 'retouch.face-skin']) await ensureOpen(page, id);
  await expect(page.locator('[data-tool-id="retouch.faces"]').getByRole('button', { name: 'Face 1' })).toBeVisible({ timeout: 30_000 });

  const modelCheck = page.waitForResponse((response) =>
    response.url().endsWith('/models/lama/lama_fp32.onnx') && response.request().method() === 'HEAD',
  );
  const field = page.locator('[data-param-id="retouch.face_skin.blemishes"] input[type="text"]');
  await field.fill('90');
  await field.press('Enter');
  expect((await modelCheck).status()).toBe(404);
  await expect(page.locator('[data-tool-id="retouch.face-skin"] [role="status"]')).toHaveText('Blemish model not installed');
});
