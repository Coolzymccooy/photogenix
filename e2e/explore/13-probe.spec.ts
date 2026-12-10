import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen } from './helpers';

test('probe: WB neutral first, zoom shortcuts, ctrl-wheel', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.white-balance');
  await page.waitForTimeout(1500);
  const kel = page.locator('[data-param-id="adjust.white_balance.kelvin"] input[type="text"]');
  const tint = page.locator('[data-param-id="adjust.white_balance.tint"] input[type="text"]');
  // find neutral pixels in the ORIGINAL at display coords
  const target = await page.evaluate(async () => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    const c = document.createElement('canvas');
    const W = 200, H = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const cands: { x: number; y: number; rgb: number[]; sat: number }[] = [];
    for (let y = 4; y < H - 4; y += 2) for (let x = 4; x < W - 4; x += 2) {
      let ok = true; let sr = 0, sg = 0, sb = 0;
      for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) {
        const i = ((y + dy) * W + x + dx) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2];
      }
      const r = sr / 25, g = sg / 25, b = sb / 25, m = (r + g + b) / 3;
      if (m < 90 || m > 200) continue;
      cands.push({ x, y, rgb: [r, g, b].map(Math.round), sat: Math.max(r, g, b) - Math.min(r, g, b) });
    }
    cands.sort((a, b) => a.sat - b.sat);
    const best = cands[0];
    const rect = img.getBoundingClientRect();
    return { x: rect.left + (best.x / W) * rect.width, y: rect.top + (best.y / H) * rect.height, rgb: best.rgb, sat: best.sat, rect: [rect.left, rect.top, rect.width, rect.height] };
  });
  console.log('OBS neutral', target);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('w');
  await page.mouse.move(target.x, target.y);
  console.log('OBS readout at neutral', (await page.locator('.pg-readout').innerText()).replace(/\n/g, ' '));
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(600);
  console.log('OBS WB after neutral-first pick', await kel.inputValue(), await tint.inputValue(), await page.locator('[role="alert"]').allInnerTexts());
  await page.screenshot({ path: shot('13-wb-neutral') });
  // skin pick
  const ib = (await page.locator('img[alt="Edited photo"]').boundingBox())!;
  await page.mouse.click(ib.x + ib.width * 0.5, ib.y + ib.height * 0.5);
  await page.waitForTimeout(600);
  console.log('OBS WB after centre pick', await kel.inputValue(), await tint.inputValue());
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(600);
  console.log('OBS WB after neutral re-pick', await kel.inputValue(), await tint.inputValue());

  // zoom shortcuts
  await page.keyboard.press('h');
  const z = page.getByLabel('Zoom level');
  await page.locator('.pg-viewer-bar.is-bottom').click();
  const z0 = await z.innerText();
  await page.keyboard.press('Meta+=');
  const z1 = await z.innerText();
  await page.keyboard.press('Meta+-');
  const z2 = await z.innerText();
  console.log('OBS ⌘= / ⌘- zoom', z0, z1, z2);
  // ctrl wheel
  const sb = (await page.getByTestId('viewer-stage').boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await page.waitForTimeout(300);
  const z3 = await z.innerText();
  await page.keyboard.down('Meta');
  await page.mouse.wheel(0, 100);
  await page.keyboard.up('Meta');
  await page.waitForTimeout(300);
  console.log('OBS ctrl-wheel in ->', z3, 'meta-wheel out ->', await z.innerText());
  // Zoom cursor tool click on image zooms at point?
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.keyboard.press('z');
  console.log('OBS after Z key zoom', await z.innerText());
  await page.mouse.click(sb.x + sb.width * 0.3, sb.y + sb.height * 0.3);
  console.log('OBS after click with zoom tool', await z.innerText());
  // F full screen, ⌘T hide tools, ⌘B browser (spec §3)
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.keyboard.press('h');
  const pw = async () => (await page.locator('.pg-panel').boundingBox())?.width ?? 0;
  const bw = async () => (await page.locator('.pg-browser').boundingBox())?.width ?? 0;
  const p0 = [await pw(), await bw()];
  await page.keyboard.press('Meta+Alt+KeyT');
  await page.keyboard.press('Meta+Alt+KeyB');
  const hidden = [await page.locator('.pg-panel').count(), await page.locator('.pg-browser').count()];
  await page.keyboard.press('Meta+Alt+KeyT');
  await page.keyboard.press('Meta+Alt+KeyB');
  await page.keyboard.press('f');
  const focus = [await page.locator('.pg-panel').count(), await page.locator('.pg-toolbar').count()];
  await page.keyboard.press('Escape');
  console.log('OBS panel/browser widths before', p0, 'counts after ⌘⌥T ⌘⌥B', hidden, 'F view panel/toolbar', focus, 'after Esc', await pw(), await bw());
  expect.soft(hidden).toEqual([0, 0]);
  expect.soft(focus).toEqual([0, 0]);
  // Resize handle keyboard
  const rh = page.getByRole('separator', { name: 'Tool panel width' });
  console.log('OBS resize handle count', await rh.count());
  if (await rh.count()) {
    await rh.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    console.log('OBS panel width after arrows on handle', await pw());
    const hb = (await rh.boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + 300);
    await page.mouse.down();
    await page.mouse.move(hb.x + 600, hb.y + 300, { steps: 5 });
    await page.mouse.up();
    console.log('OBS panel width after drag +600 (max 440)', await pw());
  }
  // Help
  await page.getByRole('button', { name: 'Help' }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot('13-help') });
  // Cull
  await page.getByRole('button', { name: 'Cull' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: shot('13-cull') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  console.log('OBS cull dialog visible after Esc', await page.getByRole('dialog').count());
});

test('probe: empty-state, bad drop, video drop', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  // drop a text file
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    document.querySelector('.pg-shell')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForTimeout(300);
  console.log('OBS bad drop alert', await page.locator('[role="alert"]').allInnerTexts());
  await page.screenshot({ path: shot('13-bad-drop') });
  // empty state: keys do nothing harmful
  for (const k of ['3', 'p', '6', 'ArrowRight', 'w', ' ', 'Meta+z', 'Meta+e', 'Meta+k']) await page.keyboard.press(k);
  console.log('OBS empty after keys: dialogs', await page.getByRole('dialog').count(), 'prompt', await page.getByRole('region', { name: 'Natural-language edit bar' }).count());
  await page.screenshot({ path: shot('13-empty-after-keys') });
  // Export / Cull disabled
  console.log('OBS export disabled', await page.getByRole('button', { name: 'Export' }).isDisabled(), 'prompt disabled', await page.getByRole('button', { name: 'Prompt', exact: true }).isDisabled());
});
