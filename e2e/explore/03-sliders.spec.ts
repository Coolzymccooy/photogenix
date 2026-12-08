import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen, imageStats, waitImageChange } from './helpers';
import { cellBtn, selectedCells } from './helpers';

test('sliders: drag, type, arrows, wheel, dbl-click reset, undo/redo/reset', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const row = page.locator('[data-param-id="adjust.exposure.exposure"]');
  const field = row.locator('input[type="text"]');
  await page.waitForTimeout(1500);
  const base = await imageStats(page);
  console.log('OBS base', base);
  const h = await row.evaluate((e) => e.getBoundingClientRect().height);
  console.log('OBS slider row height', h);

  // Type value + Enter
  await field.click();
  await field.fill('1.5');
  await field.press('Enter');
  await expect.soft(field).toHaveValue(/1\.50?/);
  const t1 = await waitImageChange(page, base);
  console.log('OBS typed 1.5 -> image changed', t1.changed, t1.now, t1.diff);
  expect.soft(t1.changed, 'viewer brightens after exposure 1.5').toBe(true);
  expect.soft(t1.now.r + t1.now.g + t1.now.b > base.r + base.g + base.b, 'brighter').toBe(true);
  await page.screenshot({ path: shot('03-exposure-1.5') });
  console.log('OBS undo enabled?', await page.getByRole('button', { name: 'Undo' }).isEnabled());

  // Arrow up/down in field
  await field.focus();
  await field.press('ArrowUp');
  console.log('OBS after ArrowUp', await field.inputValue());
  await expect.soft(field).toHaveValue(/1\.55/);
  await field.press('Shift+ArrowDown');
  console.log('OBS after Shift+ArrowDown', await field.inputValue());
  await expect.soft(field).toHaveValue(/1\.05/);
  await field.press('Alt+ArrowUp');
  console.log('OBS after Alt+ArrowUp', await field.inputValue());
  await field.press('ArrowDown');
  console.log('OBS after second ArrowDown', await field.inputValue());

  // wheel on track
  const track = row.locator('.pg-slider-track');
  const before = await field.inputValue();
  await track.hover();
  await page.mouse.wheel(0, -100);
  await page.waitForTimeout(300);
  console.log('OBS wheel up on track', before, '->', await field.inputValue());
  await field.hover();
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(300);
  console.log('OBS wheel down on field ->', await field.inputValue());
  // page scroll leak check: is panel scrolled?
  console.log('OBS panel scrollTop after wheel', await page.locator('.pg-panel-scroll').evaluate((e) => e.scrollTop));

  // drag the range
  await ensureOpen(page, 'adjust.white_balance'.replace('white_balance', 'white-balance'));
  const ctr = page.locator('[data-param-id="adjust.exposure.contrast"]');
  const range = ctr.locator('input[type="range"]');
  const rb = await range.boundingBox();
  const s0 = await imageStats(page);
  await page.mouse.move(rb!.x + rb!.width / 2, rb!.y + rb!.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb!.x + rb!.width * 0.85, rb!.y + rb!.height / 2, { steps: 8 });
  const overlay = await page.locator('.pg-value-overlay').textContent().catch(() => null);
  await page.mouse.up();
  const cval = await ctr.locator('input[type="text"]').inputValue();
  console.log('OBS contrast after drag', cval, 'overlay during drag:', overlay);
  expect.soft(Number(cval)).toBeGreaterThan(40);
  const d1 = await waitImageChange(page, s0);
  console.log('OBS drag contrast changed image', d1.changed, d1.diff);
  await page.screenshot({ path: shot('03-contrast-drag') });

  // Double-click label resets
  await ctr.locator('label').dblclick();
  await expect.soft(ctr.locator('input[type="text"]')).toHaveValue('0');
  console.log('OBS contrast after dblclick', await ctr.locator('input[type="text"]').inputValue());

  // Undo/redo via keyboard (focus not in an input)
  await page.locator('.pg-viewer-bar.is-bottom').click();
  const exVal = () => field.inputValue();
  const c = () => ctr.locator('input[type="text"]').inputValue();
  console.log('OBS before undo exposure', await exVal(), 'contrast', await c());
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(200);
  console.log('OBS after ⌘Z exposure', await exVal(), 'contrast', await c());
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(200);
  console.log('OBS after ⌘Z x2 exposure', await exVal(), 'contrast', await c());
  await page.keyboard.press('Meta+Shift+z');
  await page.waitForTimeout(200);
  console.log('OBS after ⇧⌘Z exposure', await exVal(), 'contrast', await c());
  // toolbar undo/redo
  await page.getByRole('button', { name: 'Undo' }).click();
  console.log('OBS after toolbar Undo exposure', await exVal(), 'contrast', await c());
  await page.getByRole('button', { name: 'Redo' }).click();
  console.log('OBS after toolbar Redo exposure', await exVal(), 'contrast', await c());
  // Undo all the way
  for (let i = 0; i < 30 && (await page.getByRole('button', { name: 'Undo' }).isEnabled()); i++) await page.getByRole('button', { name: 'Undo' }).click();
  console.log('OBS after undo all exposure', await exVal(), 'contrast', await c());
  const back = await imageStats(page);
  await page.waitForTimeout(1500);
  const back2 = await imageStats(page);
  console.log('OBS image after undo all vs base', back2, base, 'diff', Math.abs(back2.r - base.r) + Math.abs(back2.g - base.g) + Math.abs(back2.b - base.b));
  void back;
  // Reset
  await field.fill('2');
  await field.press('Enter');
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect.soft(field).toHaveValue(/^0(\.00)?$/);
  console.log('OBS after toolbar Reset exposure', await exVal());
  await field.fill('1');
  await field.press('Enter');
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+r');
  console.log('OBS after ⌘R exposure', await exVal());
  // Tool reset icon
  await field.fill('1');
  await field.press('Enter');
  await page.getByRole('button', { name: 'Reset Exposure' }).click();
  console.log('OBS after tool reset exposure', await exVal());
  // invalid typed value
  await field.fill('abc');
  await field.press('Enter');
  console.log('OBS after typing abc', await exVal());
  await field.fill('99');
  await field.press('Enter');
  console.log('OBS after typing 99 (clamp to 5?)', await exVal());
  // Escape cancels edit
  await field.fill('3');
  await field.press('Escape');
  console.log('OBS after typing 3 + Escape', await exVal());
  // selection switch keeps per-photo recipe
  await cellBtn(page, 1).click();
  console.log('OBS photo 2 exposure', await exVal());
  await cellBtn(page, 0).click();
  console.log('OBS photo 1 exposure back', await exVal());
});
