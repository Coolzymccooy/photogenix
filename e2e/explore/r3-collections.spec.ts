import { test, expect, type Page } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, openTool, tool, cellNames, selectCell, cell, r3shot, browserHead } from './r3-helpers';

const FILES = ['a-ceremony.jpg', 'b-bride.jpg', 'c-glasses.jpg', 'd-ceremony.jpg'];
const ASSET: Record<string, string> = {
  'a-ceremony.jpg': 'couple-ceremony.jpg',
  'b-bride.jpg': 'portrait-bride.jpg',
  'c-glasses.jpg': 'portrait-glasses.jpg',
  'd-ceremony.jpg': 'couple-ceremony.jpg',
};

const colRows = (page: Page) =>
  tool(page, 'library.collections').locator('.pg-list-main').evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()));

test('r3 collections: albums, smart albums, trash', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(4, { timeout: 30_000 });
  await page.waitForTimeout(1000);
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.collections');
  const cols = tool(page, 'library.collections');
  console.log('OBS initial collections', await colRows(page));

  // New album from a 2-photo selection
  await selectCell(page, 'a-ceremony.jpg');
  await selectCell(page, 'c-glasses.jpg', true);
  console.log('OBS selected', await page.locator('.pg-cell.is-selected .pg-cell-name').allInnerTexts());
  await cols.getByRole('button', { name: 'New album' }).click();
  const albumName = cols.getByRole('textbox', { name: 'New album from selection' });
  await albumName.fill('Ceremony keepers');
  await albumName.press('Enter');
  await page.waitForTimeout(300);
  console.log('OBS after new album', await colRows(page));
  expect.soft((await colRows(page)).join('|')).toMatch(/Ceremony keepers\s*2/);

  // Album scope
  await cols.locator('.pg-list-main', { hasText: 'Ceremony keepers' }).click();
  await page.waitForTimeout(300);
  console.log('OBS album scope', await cellNames(page), await browserHead(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['a-ceremony.jpg', 'c-glasses.jpg']);

  // Back to all, add b to the album
  await cols.locator('.pg-list-main', { hasText: 'All photos' }).click();
  await selectCell(page, 'b-bride.jpg');
  const addBtn = cols.locator('.pg-list-row', { hasText: 'Ceremony keepers' }).getByRole('button', { name: 'Add' });
  console.log('OBS add button visible', await addBtn.isVisible());
  await addBtn.click();
  await page.waitForTimeout(200);
  console.log('OBS after add', await colRows(page));
  expect.soft((await colRows(page)).join('|')).toMatch(/Ceremony keepers\s*3/);

  // Remove selected while in the album
  await cols.locator('.pg-list-main', { hasText: 'Ceremony keepers' }).click();
  await page.waitForTimeout(200);
  await selectCell(page, 'c-glasses.jpg');
  await cols.locator('.pg-list-row', { hasText: 'Ceremony keepers' }).getByRole('button', { name: 'Remove' }).click();
  await page.waitForTimeout(300);
  console.log('OBS after remove, album shows', await cellNames(page), 'rows', await colRows(page), 'selected', await page.locator('.pg-cell.is-selected .pg-cell-name').allInnerTexts());
  expect.soft((await cellNames(page)).sort()).toEqual(['a-ceremony.jpg', 'b-bride.jpg']);
  await page.screenshot({ path: r3shot('collections-album') });

  // Smart album: rating >= 3
  await cols.locator('.pg-list-main', { hasText: 'All photos' }).click();
  const smartBtn = cols.getByRole('button', { name: 'Smart album' });
  console.log('OBS smart album disabled with no filter', await smartBtn.isDisabled());
  // click the disabled trigger anyway: does the name field open?
  await smartBtn.click({ force: true });
  await page.waitForTimeout(200);
  const smartFieldOpenedWhileDisabled = await cols.getByRole('textbox', { name: 'New smart album from current filter' }).isVisible().catch(() => false);
  console.log('OBS smart name field opened while button disabled', smartFieldOpenedWhileDisabled);
  if (smartFieldOpenedWhileDisabled) await page.keyboard.press('Escape');

  await selectCell(page, 'a-ceremony.jpg');
  await page.keyboard.press('4');
  await page.waitForTimeout(150);
  await tool(page, 'library.filters').getByRole('radio', { name: '3★' }).or(tool(page, 'library.filters').getByRole('button', { name: '3★' })).first().click();
  await page.waitForTimeout(200);
  console.log('OBS filter >=3', await cellNames(page));
  await smartBtn.click();
  const smartName = cols.getByRole('textbox', { name: 'New smart album from current filter' });
  await smartName.fill('Three stars up');
  await smartName.press('Enter');
  await page.waitForTimeout(200);
  console.log('OBS rows after smart', await colRows(page));
  await tool(page, 'library.filters').getByRole('button', { name: 'Clear filters' }).click();
  await cols.locator('.pg-list-main', { hasText: 'Three stars up' }).click();
  await page.waitForTimeout(200);
  console.log('OBS smart scope', await cellNames(page));
  expect.soft(await cellNames(page)).toEqual(['a-ceremony.jpg']);
  // Live: rate another photo while in all-photos, then check smart album
  await cols.locator('.pg-list-main', { hasText: 'All photos' }).click();
  await selectCell(page, 'd-ceremony.jpg');
  await page.keyboard.press('5');
  await cols.locator('.pg-list-main', { hasText: 'Three stars up' }).click();
  await page.waitForTimeout(200);
  console.log('OBS smart scope after rating d=5', await cellNames(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['a-ceremony.jpg', 'd-ceremony.jpg']);
  // Rate down inside the smart album
  await selectCell(page, 'a-ceremony.jpg');
  await page.keyboard.press('1');
  await page.waitForTimeout(300);
  console.log('OBS smart scope after rating a=1 inside album', await cellNames(page));
  expect.soft(await cellNames(page)).toEqual(['d-ceremony.jpg']);
  await page.screenshot({ path: r3shot('collections-smart') });

  // Delete the smart album while it is the scope
  await cols.getByRole('button', { name: 'Delete Three stars up' }).click();
  await page.waitForTimeout(300);
  console.log('OBS rows after delete', await colRows(page), 'cells', await cellNames(page));
  expect.soft((await colRows(page)).join('|')).not.toContain('Three stars up');
  expect.soft(await page.locator('.pg-cell')).toHaveCount(4);

  // Trash
  await cols.locator('.pg-list-main', { hasText: 'All photos' }).click();
  await selectCell(page, 'b-bride.jpg');
  await selectCell(page, 'c-glasses.jpg', true);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  console.log('OBS after Delete', await cellNames(page), 'rows', await colRows(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['a-ceremony.jpg', 'd-ceremony.jpg']);
  await selectCell(page, 'd-ceremony.jpg');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  console.log('OBS after Backspace', await cellNames(page), 'rows', await colRows(page));
  expect.soft((await colRows(page)).join('|')).toMatch(/Trash\s*3/);
  // album count once members are trashed
  console.log('OBS album row with trashed members', (await colRows(page)).find((r) => r.startsWith('Ceremony')));

  await cols.locator('.pg-list-main', { hasText: 'Trash' }).click();
  await page.waitForTimeout(300);
  console.log('OBS trash scope', await cellNames(page), 'head', await browserHead(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['b-bride.jpg', 'c-glasses.jpg', 'd-ceremony.jpg']);
  await page.screenshot({ path: r3shot('collections-trash') });

  // Restore one via its button
  await cell(page, 'd-ceremony.jpg').hover();
  await cell(page, 'd-ceremony.jpg').getByRole('button', { name: 'Restore' }).click();
  await page.waitForTimeout(300);
  console.log('OBS after restore', await cellNames(page), await colRows(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['b-bride.jpg', 'c-glasses.jpg']);

  // Empty trash: first click arms, second deletes
  const empty = page.getByRole('button', { name: 'Empty trash' });
  await empty.click();
  await page.waitForTimeout(200);
  const armed = page.getByRole('button', { name: /forever/ });
  console.log('OBS armed label', await armed.innerText().catch(() => 'none'), 'cells still', await page.locator('.pg-cell').count());
  expect.soft(await page.locator('.pg-cell')).toHaveCount(2);
  await armed.click();
  await page.waitForTimeout(500);
  console.log('OBS after empty', await cellNames(page), 'rows', await colRows(page), 'head', await browserHead(page));
  expect.soft(await page.locator('.pg-cell')).toHaveCount(0);
  await cols.locator('.pg-list-main', { hasText: 'All photos' }).click();
  await page.waitForTimeout(300);
  console.log('OBS all photos after empty', await cellNames(page), 'rows', await colRows(page));
  expect.soft((await cellNames(page)).sort()).toEqual(['a-ceremony.jpg', 'd-ceremony.jpg']);
  await page.screenshot({ path: r3shot('collections-after-empty') });
  e.dump();
});

test('r3 trash: header when every photo is trashed; empty trash with an active filter', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(4, { timeout: 30_000 });
  await gotoTabR3(page, 'Library');
  const cols = tool(page, 'library.collections');
  // Rate a=5, then trash everything
  await selectCell(page, 'a-ceremony.jpg');
  await page.keyboard.press('5');
  for (const f of FILES.slice(1)) await selectCell(page, f, true);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  await cols.locator('.pg-list-main', { hasText: 'Trash' }).click();
  await page.waitForTimeout(300);
  console.log('OBS all trashed: trash cells', await page.locator('.pg-cell').count(), 'head', JSON.stringify(await browserHead(page)));
  await page.screenshot({ path: r3shot('trash-all') });
  // with filter 5★ in trash scope, empty trash => only visible ones removed?
  await tool(page, 'library.filters').getByRole('radio', { name: '5★' }).or(tool(page, 'library.filters').getByRole('button', { name: '5★' })).first().click();
  await page.waitForTimeout(200);
  console.log('OBS trash with 5★ filter', await cellNames(page));
  await page.getByRole('button', { name: 'Empty trash' }).click();
  console.log('OBS armed text', await page.getByRole('button', { name: /forever/ }).innerText());
  await page.getByRole('button', { name: /forever/ }).click();
  await page.waitForTimeout(300);
  await tool(page, 'library.filters').getByRole('button', { name: 'Clear filters' }).click();
  await page.waitForTimeout(200);
  console.log('OBS trash after empty with filter then clear', await cellNames(page), await colRows(page));
  e.dump();
});
