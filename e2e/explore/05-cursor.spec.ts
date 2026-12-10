import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen } from './helpers';

const BUILT: [string, string][] = [['pan', 'h'], ['zoom', 'z'], ['crop', 'c'], ['straighten', 'r'], ['heal', 'q'], ['wb', 'w'], ['keystone', 'k'], ['brush', 'b'], ['eraser', 'e'], ['linear', 'l'], ['radial', 'g'], ['colour', 'i']];
const PLANNED = ['clone', 'annotate'];

test('cursor tools: shortcuts, planned disabled, WB picker', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  for (const id of PLANNED) await expect.soft(page.locator(`[data-cursor-tool="${id}"]`)).toBeDisabled();
  const results: string[] = [];
  for (const [id, key] of BUILT) {
    await page.locator('.pg-viewer-bar.is-bottom').click();
    await page.keyboard.press(key);
    const pressed = await page.locator(`[data-cursor-tool="${id}"]`).getAttribute('aria-pressed');
    results.push(`${key}->${id}:${pressed} tab=${await page.locator('.pg-panel-title > span').first().innerText()} zoom=${await page.getByLabel('Zoom level').innerText()}`);
    expect.soft(pressed, `key ${key} selects ${id}`).toBe('true');
  }
  console.log('OBS cursor', results.join(' | '));
  // planned keys do nothing
  await page.keyboard.press('h');
  for (const k of ['s', 'n']) await page.keyboard.press(k);
  console.log('OBS after planned keys active =', await page.locator('[data-cursor-tool][aria-pressed="true"]').getAttribute('data-cursor-tool'));
  // tooltip shows shortcut
  console.log('OBS tooltips', await page.locator('[data-cursor-tool]').evaluateAll((e) => e.map((x) => x.getAttribute('title'))));
  // Do Crop / Straighten / Keystone cursor tools do anything on the canvas?
  await page.keyboard.press('c');
  const sb = (await page.getByTestId('viewer-stage').boundingBox())!;
  const recBefore = await page.locator('.pg-viewer-stage img').count();
  await page.mouse.move(sb.x + sb.width * 0.3, sb.y + sb.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width * 0.6, sb.y + sb.height * 0.6, { steps: 5 });
  await page.mouse.up();
  console.log('OBS crop-drag on viewer: imgs', recBefore, '->', await page.locator('.pg-viewer-stage img').count(), 'undo enabled', await page.getByRole('button', { name: 'Undo' }).isEnabled());
  await page.screenshot({ path: shot('05-crop-cursor-drag') });

  // WB picker
  await page.keyboard.press('h');
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.white-balance');
  const kel = page.locator('[data-param-id="adjust.white_balance.kelvin"] input[type="text"]');
  const tint = page.locator('[data-param-id="adjust.white_balance.tint"] input[type="text"]');
  const k0 = await kel.inputValue();
  const t0 = await tint.inputValue();
  const target = await page.evaluate(async () => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    const c = document.createElement('canvas');
    const W = 200, H = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    let best: { fx: number; fy: number; score: number; rgb: number[] } | null = null;
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = (y * W + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const m = (r + g + b) / 3;
      if (m < 90 || m > 200) continue;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const score = sat + Math.abs(m - 140) / 10;
      if (!best || score < best.score) best = { fx: x / W, fy: y / H, score, rgb: [r, g, b] };
    }
    const rect = img.getBoundingClientRect();
    return best ? { x: rect.left + best.fx * rect.width, y: rect.top + best.fy * rect.height, rgb: best.rgb } : null;
  });
  console.log('OBS wb target', target);
  // Also pick a coloured pixel to ensure it changes
  await page.keyboard.press('w');
  await expect.soft(page.locator('[data-cursor-tool="wb"]')).toHaveAttribute('aria-pressed', 'true');
  const img = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.click(img.x + img.width * 0.5, img.y + img.height * 0.5);
  await page.waitForTimeout(500);
  const k1 = await kel.inputValue();
  const t1 = await tint.inputValue();
  const err1 = await page.locator('[role="alert"]').allInnerTexts();
  console.log('OBS wb centre click', k0, t0, '->', k1, t1, 'alerts', err1);
  if (target) {
    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(500);
  }
  const k2 = await kel.inputValue();
  const t2 = await tint.inputValue();
  console.log('OBS wb neutral click ->', k2, t2, 'alerts', await page.locator('[role="alert"]').allInnerTexts());
  expect.soft(k1 !== k0 || t1 !== t0 || k2 !== k0 || t2 !== t0, 'WB picker changes Kelvin/Tint').toBe(true);
  await page.screenshot({ path: shot('05-wb-picked') });
  // still in wb mode after pick?
  console.log('OBS active tool after pick', await page.locator('[data-cursor-tool][aria-pressed="true"]').getAttribute('data-cursor-tool'));
  // click black corner (should show short error)
  await page.mouse.click(img.x + 1, img.y + 1);
  await page.waitForTimeout(400);
  console.log('OBS wb corner alerts', await page.locator('[role="alert"]').allInnerTexts());
});
