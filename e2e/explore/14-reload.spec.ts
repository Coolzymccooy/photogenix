import { test } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen, valueField } from './helpers';

test('probe: session and edits survive reload; Escape in value field', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const f = page.locator('[data-param-id="adjust.exposure.exposure"] input[type="text"]');
  await f.fill('1');
  await f.press('Enter');
  await page.keyboard.press('3');
  await page.waitForTimeout(7000);
  await page.reload();
  await page.waitForTimeout(6000);
  console.log('OBS after reload cells', await page.locator('.pg-cell').count(), 'exposure', await f.inputValue().catch(() => 'n/a'), 'stars', await page.locator('.pg-stars').evaluateAll((e) => e.map((x) => x.getAttribute('aria-valuenow'))));
  console.log('OBS names after reload', await page.locator('.pg-cell-name').allInnerTexts());
  const idx = (await page.locator('.pg-stars').evaluateAll((e) => e.map((x) => x.getAttribute('aria-valuenow')))).indexOf('3');
  await page.locator('.pg-cell').nth(idx).locator('button.pg-cell-thumb').click();
  await page.waitForTimeout(1000);
  console.log('OBS rated photo exposure after reload', await f.inputValue(), await page.locator('.pg-cell-name').nth(idx).innerText());
  await page.screenshot({ path: shot('14-after-reload') });
  void valueField;
});
