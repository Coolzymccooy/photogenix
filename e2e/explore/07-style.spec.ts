import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen, imageStats, waitImageChange } from './helpers';
import { cellBtn, selectedCells } from './helpers';

test('style: presets, copy/apply to multiple', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Style');
  await page.waitForTimeout(1500);
  const presets = page.locator('[data-tool-id="style.presets"] .pg-chip-btn');
  const names = await presets.allInnerTexts();
  console.log('OBS presets', names);
  const b = await imageStats(page);
  await presets.nth(1).click();
  const r = await waitImageChange(page, b);
  console.log('OBS preset', names[1], 'changed', r.changed, r.diff);
  expect.soft(r.changed).toBe(true);
  await page.screenshot({ path: shot('07-preset') });
  // read recipe values via Adjust
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const vals = async () => page.locator('.pg-slider-row input[type="text"]').evaluateAll((e) => e.map((x) => (x as HTMLInputElement).value).join(','));
  const v1 = await vals();
  console.log('OBS photo1 sliders', v1);
  // Copy
  await gotoTab(page, 'Style');
  await ensureOpen(page, 'style.copy-apply');
  const ca = page.locator('[data-tool-id="style.copy-apply"]');
  await ca.getByRole('button', { name: 'Copy', exact: true }).click();
  // select photo 2 and 3
  await cellBtn(page, 1).click();
  await cellBtn(page, 2).click({ modifiers: ['Meta'] });
  await expect(selectedCells(page)).toHaveCount(2);
  const applyBtn = ca.getByRole('button', { name: /^Apply/ });
  console.log('OBS apply label', await applyBtn.innerText());
  await expect.soft(applyBtn).toHaveText('Apply to 2');
  await applyBtn.click();
  await page.waitForTimeout(1500);
  for (const i of [1, 2]) {
    await cellBtn(page, i).click();
    await gotoTab(page, 'Adjust');
    const v = await vals();
    console.log(`OBS photo${i + 1} sliders`, v);
    expect.soft(v, `photo ${i + 1} received copied adjustments`).toBe(v1);
    await gotoTab(page, 'Style');
  }
  await page.screenshot({ path: shot('07-applied') });
  // Thumbnails reflect edits?
  console.log('OBS thumb srcs', await page.locator('.pg-cell-thumb img').evaluateAll((e) => e.map((x) => (x as HTMLImageElement).src.slice(0, 40))));
});

test('Base characteristics can switch between Auto and Linear', async ({ page }) => {
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Style');
  await ensureOpen(page, 'style.base');
  const group = page.getByRole('group', { name: 'Base curve' });
  const auto = group.getByRole('button', { name: 'Auto' });
  const linear = group.getByRole('button', { name: 'Linear' });
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await linear.click();
  await expect(linear).toHaveAttribute('aria-pressed', 'true');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
});
