import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen, imageStats, waitImageChange } from './helpers';

test('shape: crop ratios, rotate, flip, straighten, keystone', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Shape');
  await page.waitForTimeout(1500);
  const log: string[] = [];
  const step = async (name: string, act: () => Promise<void>) => {
    const b = await imageStats(page);
    await act();
    const r = await waitImageChange(page, b);
    log.push(`${name}: changed=${r.changed} ${b.w}x${b.h}->${r.now.w}x${r.now.h} diff=${r.diff.toFixed?.(1)}`);
    expect.soft(r.changed, `${name} changes the viewer`).toBe(true);
    await page.screenshot({ path: shot(`06-${name.replace(/[^a-z0-9]+/gi, '-')}`) });
  };
  await ensureOpen(page, 'shape.crop');
  for (const r of ['1:1', '16:9', '4:5']) await step(`crop ${r}`, () => page.locator('[data-tool-id="shape.crop"]').getByRole('button', { name: r, exact: true }).click());
  await step('crop Original', () => page.locator('[data-tool-id="shape.crop"]').getByRole('button', { name: 'Original' }).click());
  await ensureOpen(page, 'shape.rotation');
  await step('rotate right', () => page.getByRole('button', { name: 'Rotate right' }).click());
  await step('rotate left', () => page.getByRole('button', { name: 'Rotate left' }).click());
  await step('flip horizontal', () => page.getByRole('button', { name: 'Flip horizontal' }).click());
  await step('flip vertical', () => page.getByRole('button', { name: 'Flip vertical' }).click());
  const ang = page.locator('[data-param-id="shape.rotation.angle"] input[type="text"]');
  await step('straighten 8', async () => { await ang.fill('8'); await ang.press('Enter'); });
  await ensureOpen(page, 'shape.keystone');
  const kv = page.locator('[data-param-id="shape.keystone.vertical"] input[type="text"]');
  await step('keystone v 30', async () => { await kv.fill('30'); await kv.press('Enter'); });
  const kh = page.locator('[data-param-id="shape.keystone.horizontal"] input[type="text"]');
  await step('keystone h -30', async () => { await kh.fill('-30'); await kh.press('Enter'); });
  // ⌘] rotate shortcut
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await step('cmd ] rotate', () => page.keyboard.press('Meta+]'));
  console.log('OBS shape\n' + log.join('\n'));
});
