import { test, expect } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, tool, cellNames, selectCell, r3shot, browserHead } from './r3-helpers';

const FILES = ['c.jpg', 'a.jpg', 'b.jpg', 'd.jpg'];
const ASSET: Record<string, string> = { 'a.jpg': 'portrait-bride.jpg', 'b.jpg': 'portrait-glasses.jpg', 'c.jpg': 'couple-ceremony.jpg', 'd.jpg': 'portrait-glasses.jpg' };

test('r3 filter and sort: 16 orders, reverse, selects, clear, count header', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(4, { timeout: 30_000 });
  await page.waitForTimeout(3000); // sharpness analysis
  // ratings / picks / tags
  await selectCell(page, 'a.jpg'); await page.keyboard.press('5'); await page.keyboard.press('p'); await page.keyboard.press('6');
  await selectCell(page, 'b.jpg'); await page.keyboard.press('2'); await page.keyboard.press('x');
  await selectCell(page, 'd.jpg'); await page.keyboard.press('3'); await page.keyboard.press('9');
  await gotoTabR3(page, 'Library');
  const f = tool(page, 'library.filters');
  const sort = f.locator('#sort-order');
  const keys = await sort.locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  console.log('OBS sort option count', keys.length, keys.join(','));
  expect.soft(keys.length).toBe(16);
  const results: string[] = [];
  for (const k of keys) {
    await sort.selectOption(k);
    await page.waitForTimeout(100);
    const asc = await cellNames(page);
    await f.locator('button[title="Reverse order"]').click();
    await page.waitForTimeout(100);
    const desc = await cellNames(page);
    await f.locator('button[title="Reverse order"]').click();
    const reversedOk = JSON.stringify([...asc].reverse()) === JSON.stringify(desc);
    results.push(`${k}: ${asc.join(' ')} | rev ${desc.join(' ')}${reversedOk ? '' : ' (not mirror)'}`);
  }
  console.log('OBS sorts\n  ' + results.join('\n  '));
  const reverseBtn = f.locator('button[title="Reverse order"]');
  console.log('OBS reverse button text', await reverseBtn.innerText(), 'pressed', await reverseBtn.getAttribute('aria-pressed'));
  // selects disabled when no values (no EXIF, no keywords)
  for (const n of ['Keyword', 'Camera', 'Lens']) {
    console.log(`OBS ${n} filter disabled`, await page.getByRole('combobox', { name: `${n} filter` }).isDisabled());
    expect.soft(await page.getByRole('combobox', { name: `${n} filter` }).isDisabled()).toBe(true);
  }
  // Rating + pick + colour filters and count header
  await sort.selectOption('name');
  await f.getByRole('group', { name: 'Minimum rating' }).getByRole('button', { name: '3★' }).click();
  await page.waitForTimeout(150);
  console.log('OBS >=3', await cellNames(page), 'head', await browserHead(page), 'head title', await page.locator('.pg-browser-head > span').first().getAttribute('title'));
  expect.soft(await cellNames(page)).toEqual(['a.jpg', 'd.jpg']);
  await f.getByRole('group', { name: 'Pick filter' }).getByRole('button', { name: 'Picks' }).click();
  await page.waitForTimeout(150);
  console.log('OBS >=3 + picks', await cellNames(page));
  expect.soft(await cellNames(page)).toEqual(['a.jpg']);
  await f.getByRole('group', { name: 'Pick filter' }).getByRole('button', { name: 'Rejects' }).click();
  await page.waitForTimeout(150);
  console.log('OBS >=3 + rejects', await cellNames(page), 'head', await browserHead(page), 'viewer img visible', await page.locator('img[alt="Edited photo"]').isVisible().catch(() => false));
  await page.screenshot({ path: r3shot('filter-empty') });
  await f.getByRole('button', { name: 'Clear filters' }).click();
  await page.waitForTimeout(150);
  expect.soft(await page.locator('.pg-cell')).toHaveCount(4);
  await f.getByRole('button', { name: 'Filter Green' }).click();
  await page.waitForTimeout(150);
  console.log('OBS green', await cellNames(page));
  expect.soft(await cellNames(page)).toEqual(['d.jpg']);
  await f.getByRole('button', { name: 'Filter Red' }).click();
  await page.waitForTimeout(150);
  console.log('OBS green+red', await cellNames(page));
  await page.screenshot({ path: r3shot('filter-sort') });
  await f.getByRole('button', { name: 'Clear filters' }).click();
  // Sort persists after reload
  await sort.selectOption('rating');
  await f.locator('button[title="Reverse order"]').click();
  await page.waitForTimeout(8000);
  await page.reload();
  await expect(page.locator('.pg-shell')).toBeVisible();
  await page.waitForTimeout(4000);
  await gotoTabR3(page, 'Library');
  console.log('OBS sort after reload', await page.locator('#sort-order').inputValue(), 'order', await cellNames(page));
  e.dump();
});
