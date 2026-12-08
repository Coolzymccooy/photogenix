import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot } from './helpers';

test('viewer: compare, zoom, pan, readout, clipping, grid, surround', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  const stage = page.getByTestId('viewer-stage');
  const zoomLbl = page.getByLabel('Zoom level');
  const cmp = page.getByRole('group', { name: 'Compare' });
  await page.waitForTimeout(1000);

  // Readout
  const sb = (await stage.boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  const ro1 = await page.locator('.pg-readout').innerText();
  await page.mouse.move(sb.x + sb.width / 2 + 60, sb.y + sb.height / 2 - 80);
  const ro2 = await page.locator('.pg-readout').innerText();
  console.log('OBS readout', ro1.replace(/\n/g, ' '), '|', ro2.replace(/\n/g, ' '));
  expect.soft(ro1).not.toContain('–');
  await page.mouse.move(sb.x + 2, sb.y + 2);
  console.log('OBS readout off-image', (await page.locator('.pg-readout').innerText()).replace(/\n/g, ' '));

  // Compare modes
  await cmp.getByRole('button', { name: 'Split' }).click();
  await expect.soft(page.locator('img[alt="Original"], .pg-viewer-stage img[aria-hidden="true"]')).not.toHaveCount(0);
  await page.screenshot({ path: shot('04-split') });
  await page.mouse.move(sb.x + sb.width * 0.3, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width * 0.6, sb.y + sb.height / 2, { steps: 5 });
  await page.mouse.up();
  await cmp.getByRole('button', { name: 'Side' }).click();
  await expect.soft(page.locator('img[alt="Original"]')).toHaveCount(1);
  await page.screenshot({ path: shot('04-side') });
  await cmp.getByRole('button', { name: 'Edit' }).click();
  await expect.soft(page.locator('img[alt="Original"]')).toHaveCount(0);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('y');
  await expect.soft(cmp.getByRole('button', { name: 'Split' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('y');

  // Zoom
  const fitZ = await zoomLbl.innerText();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const z1 = await zoomLbl.innerText();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  const z2 = await zoomLbl.innerText();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  const z3 = await zoomLbl.innerText();
  console.log('OBS zoom fit', fitZ, 'in', z1, 'in', z2, 'out', z3);
  expect.soft(z1).not.toBe(fitZ);
  // Space toggles 100%
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press(' ');
  console.log('OBS after Space', await zoomLbl.innerText());
  await expect.soft(zoomLbl).toHaveText('100%');
  // pan when zoomed
  const img = page.locator('img[alt="Edited photo"]');
  const ib0 = (await img.boundingBox())!;
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + sb.width / 2 - 150, sb.y + sb.height / 2 - 100, { steps: 6 });
  await page.mouse.up();
  const ib1 = (await img.boundingBox())!;
  console.log('OBS pan moved', ib1.x - ib0.x, ib1.y - ib0.y);
  // Pan is clamped to the image edges (2026-12-08): it moves, but the image never leaves the frame.
  expect.soft(Math.abs(ib1.x - ib0.x)).toBeGreaterThan(0);
  const stageBox = (await page.getByTestId('viewer-stage').boundingBox())!;
  if (ib1.width > stageBox.width) {
    expect.soft(ib1.x).toBeLessThanOrEqual(stageBox.x + 1);
    expect.soft(ib1.x + ib1.width).toBeGreaterThanOrEqual(stageBox.x + stageBox.width - 1);
  }
  await page.screenshot({ path: shot('04-zoom100-panned') });
  // ⌘-wheel
  await page.keyboard.press(' ');
  const before = await zoomLbl.innerText();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.keyboard.down('Meta');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Meta');
  await page.waitForTimeout(200);
  const after = await zoomLbl.innerText();
  console.log('OBS meta-wheel', before, '->', after);
  expect.soft(after).not.toBe(before);
  // ctrl wheel (pinch)
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 100);
  await page.keyboard.up('Control');
  console.log('OBS ctrl-wheel out ->', await zoomLbl.innerText());
  // ⌘+ / ⌘- / ⌘0 shortcuts advertised in tooltips
  await page.getByRole('button', { name: 'Fit' }).click();
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+=');
  console.log('OBS ⌘+ ->', await zoomLbl.innerText());
  await page.keyboard.press('Meta+0');
  console.log('OBS ⌘0 -> zoom', await zoomLbl.innerText(), 'tab', await page.locator('.pg-panel-title > span').first().innerText());
  await page.getByRole('button', { name: 'Fit' }).click();

  // Clipping overlay
  const imgsBefore = await page.locator('.pg-viewer-stage img').count();
  await page.getByRole('button', { name: 'Clipping' }).click();
  await page.waitForTimeout(1500);
  const imgsAfter = await page.locator('.pg-viewer-stage img').count();
  console.log('OBS clipping overlay imgs', imgsBefore, '->', imgsAfter);
  expect.soft(imgsAfter).toBeGreaterThan(imgsBefore);
  await page.screenshot({ path: shot('04-clipping') });
  await page.getByRole('button', { name: 'Clipping' }).click();
  // Grid
  await page.getByRole('button', { name: 'Grid' }).click();
  const gridLines = await page.locator('.pg-viewer-stage .bg-line-strong').count();
  console.log('OBS grid lines', gridLines);
  expect.soft(gridLines).toBe(4);
  await page.screenshot({ path: shot('04-grid') });
  await page.keyboard.press('Meta+g');
  console.log('OBS grid after ⌘G', await page.locator('.pg-viewer-stage .bg-line-strong').count());
  // Surround
  const sur = page.getByRole('group', { name: 'Surround' });
  const bgs: string[] = [];
  for (const n of ['Grey', 'Light', 'Dark']) {
    await sur.getByRole('button', { name: n }).click();
    bgs.push(await stage.evaluate((e) => getComputedStyle(e).backgroundColor));
  }
  console.log('OBS surround bgs', bgs);
  expect.soft(new Set(bgs).size).toBe(3);
  await sur.getByRole('button', { name: 'Light' }).click();
  await page.screenshot({ path: shot('04-surround-light') });
  // Viewer area ratio
  const area = (sb.width * sb.height) / (1440 * 900);
  console.log('OBS viewer stage', sb, 'area ratio', area.toFixed(3));
});
