/** Operator report 2026-12-08: the hand did nothing, and after zooming out the zoom-in control could not be reached. */
import { test, expect, type Page } from '@playwright/test';
import { openApp, importPhotos } from './helpers';

const level = (page: Page) => page.getByLabel('Zoom level').innerText();
const photoBox = async (page: Page) => (await page.locator('img[alt="Edited photo"]').boundingBox())!;

test('the hand zooms in where you press at Fit, drags to pan, and a plain click goes back to Fit', async ({ page }) => {
  await openApp(page);
  await importPhotos(page, ['portrait-glasses.jpg']);
  await page.locator('[data-cursor-tool=pan]').click();
  await expect(page.locator('[data-cursor-tool=pan]')).toHaveAttribute('aria-pressed', 'true');
  // The fit level settles once the full preview has loaded.
  await page.waitForTimeout(1500);
  const fitLevel = await level(page);

  const stage = (await page.getByTestId('viewer-stage').boundingBox())!;
  const cx = stage.x + stage.width / 2;
  const cy = stage.y + stage.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => level(page)).toBe('100%');
  expect(fitLevel).not.toBe('100%');

  // Dragging again pans the zoomed photo.
  const before = await photoBox(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 100, cy - 50, { steps: 6 });
  await page.mouse.up();
  const after = await photoBox(page);
  expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(40);
  await expect.poll(() => level(page)).toBe('100%');

  // A click without dragging returns to Fit.
  await page.mouse.click(cx, cy);
  await expect.poll(() => level(page)).toBe(fitLevel);
});

test('zoom controls stay reachable with both side panels at full width, after zooming all the way out', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 760 });
  await openApp(page);
  await importPhotos(page, ['portrait-glasses.jpg']);
  for (const name of ['Tool panel width', 'Browser width']) {
    const handle = page.getByRole('separator', { name });
    await handle.focus();
    const key = name === 'Browser width' ? 'ArrowLeft' : 'ArrowRight';
    for (let i = 0; i < 30; i += 1) await handle.press(key);
  }
  await expect(page.getByRole('separator', { name: 'Browser width' })).toHaveAttribute('aria-valuenow', '360');
  const bar = page.locator('.pg-viewer-bar.is-top');
  const zoomOut = bar.getByRole('button', { name: /^Zoom out/ });
  const zoomIn = bar.getByRole('button', { name: /^Zoom in/ });
  for (let i = 0; i < 8; i += 1) await zoomOut.click();
  await expect.poll(() => level(page)).toBe('13%');

  // The zoom-in button is on top at its own centre (not under the photo browser) and inside the viewer.
  const reachable = await zoomIn.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const viewer = b.closest('.pg-viewer')!.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && r.right <= viewer.right + 0.5;
  });
  expect(reachable).toBe(true);
  await zoomIn.click();
  await zoomIn.click();
  await expect.poll(() => level(page)).toBe('50%');
  await expect(page.getByLabel('Zoom level')).toBeVisible();
});
