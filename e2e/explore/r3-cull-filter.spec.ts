import { test, expect } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, tool, r3shot } from './r3-helpers';

const FILES = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg'];
const ASSET: Record<string, string> = { 'a.jpg': 'couple-ceremony.jpg', 'b.jpg': 'portrait-bride.jpg', 'c.jpg': 'portrait-glasses.jpg', 'd.jpg': 'couple-ceremony.jpg', 'e.jpg': 'portrait-glasses.jpg' };

test('r3 cull with "Unflagged" filter: picking advances to the next photo', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(5, { timeout: 30_000 });
  await page.waitForTimeout(3000);
  await gotoTabR3(page, 'Library');
  await tool(page, 'library.filters').getByRole('group', { name: 'Pick filter' }).getByRole('button', { name: 'Unflagged' }).click();
  await page.getByRole('button', { name: /^Cull/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await dlg.getByRole('group', { name: 'Grouping' }).getByRole('button', { name: 'All' }).click();
  await dlg.locator('.pg-cull-cell').nth(2).click();
  const before = await dlg.locator('.pg-cull-cell.is-selected').getAttribute('aria-label');
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  const after = await dlg.locator('.pg-cull-cell.is-selected').getAttribute('aria-label');
  console.log('OBS unflagged-filter cull: current before P', before, 'after P', after, 'cells', await dlg.locator('.pg-cull-cell').count());
  await page.keyboard.press('x');
  await page.waitForTimeout(300);
  console.log('OBS after X current', await dlg.locator('.pg-cull-cell.is-selected').getAttribute('aria-label'), 'cells', await dlg.locator('.pg-cull-cell').count());
  await page.screenshot({ path: r3shot('cull-unflagged-filter') });
  e.dump();
});
