import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ASSETS } from './helpers';
import { cellBtn, selectedCells } from './helpers';

test('browser: import, names, selection, keys, filters', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await page.screenshot({ path: shot('01-empty') });
  await importPhotos(page);
  const cells = page.locator('.pg-cell');
  for (const n of ASSETS) await expect.soft(page.locator('.pg-cell-name', { hasText: n })).toHaveCount(1);
  const names = await page.locator('.pg-cell-name').allTextContents();
  console.log('OBS names', names);
  const selected = selectedCells(page);
  console.log('OBS selected after import', await selected.count(), await page.locator('.pg-browser-head').innerText());

  // click first cell
  await cellBtn(page, 0).click();
  await expect(selected).toHaveCount(1);
  const id0 = await cells.nth(0).getAttribute('data-item-id');
  await expect(cells.nth(0)).toHaveClass(/is-selected/);
  // arrow nav (focus on body)
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('ArrowRight');
  await expect.soft(cells.nth(1)).toHaveClass(/is-selected/);
  await page.keyboard.press('ArrowDown');
  await expect.soft(cells.nth(2)).toHaveClass(/is-selected/);
  await page.keyboard.press('ArrowLeft');
  await expect.soft(cells.nth(1)).toHaveClass(/is-selected/);
  console.log('OBS head', await page.locator('.pg-browser-head').innerText());
  // footer file name follows selection
  console.log('OBS footer', await page.locator('.pg-viewer-bar.is-bottom').innerText());

  // rating keys on cell 1
  const stars = (i: number) => cells.nth(i).locator('.pg-stars');
  for (const r of ['3', '5', '0']) {
    await page.keyboard.press(r);
    await expect.soft(stars(1)).toHaveAttribute('aria-valuenow', r);
  }
  await page.keyboard.press('4');
  await expect.soft(stars(1)).toHaveAttribute('aria-valuenow', '4');
  // footer rating
  console.log('OBS footer after rate 4', await page.locator('.pg-viewer-bar.is-bottom').innerText());

  // picks
  await page.keyboard.press('p');
  await expect.soft(cells.nth(1).locator('[title="Pick"]')).toHaveCount(1);
  await page.keyboard.press('x');
  await expect.soft(cells.nth(1).locator('[title="Reject"]')).toHaveCount(1);
  await page.keyboard.press('u');
  await expect.soft(cells.nth(1).locator('[title="Reject"], [title="Pick"]')).toHaveCount(0);
  await page.keyboard.press('p');

  // colour tags 6-9
  for (const [k, c] of [['6', 'red'], ['7', 'orange'], ['8', 'yellow'], ['9', 'green']]) {
    await page.keyboard.press(k);
    await expect.soft(cells.nth(1).locator(`.pg-tag-dot[title="${c}"]`)).toHaveCount(1);
  }
  // cell 0: rate 2, tag red; cell 2: reject
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('2');
  await page.keyboard.press('6');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('x');
  await page.screenshot({ path: shot('01-rated') });

  // multi-select with meta click
  await cellBtn(page, 0).click();
  await cellBtn(page, 2).click({ modifiers: ['Meta'] });
  await expect.soft(selected).toHaveCount(2);
  await page.keyboard.press('1');
  console.log('OBS ratings after multi-rate 1', await page.locator('.pg-stars').evaluateAll((e) => e.map((x) => x.getAttribute('aria-valuenow'))));

  // Filters
  await gotoTab(page, 'Library');
  const g = (name: string) => page.getByRole('group', { name });
  await g('Minimum rating').getByRole('button', { name: '3★' }).click();
  console.log('OBS after >=3 filter', await page.locator('.pg-cell-name').allTextContents(), await page.locator('.pg-browser-head').innerText());
  await expect.soft(cells).toHaveCount(1); // only the 4-star one (cell1)
  await page.screenshot({ path: shot('01-filter-rating') });
  await g('Minimum rating').getByRole('button', { name: 'All' }).click();
  await expect.soft(cells).toHaveCount(3);
  await g('Pick filter').getByRole('button', { name: 'Picks' }).click();
  await expect.soft(cells).toHaveCount(1);
  await g('Pick filter').getByRole('button', { name: 'Rejects' }).click();
  await expect.soft(cells).toHaveCount(1);
  await g('Pick filter').getByRole('button', { name: 'Unflagged' }).click();
  await expect.soft(cells).toHaveCount(1);
  await g('Pick filter').getByRole('button', { name: 'All' }).first().click();
  await page.getByRole('button', { name: 'Filter Red' }).click();
  await expect.soft(cells).toHaveCount(1);
  await page.getByRole('button', { name: 'Filter Green' }).click();
  await expect.soft(cells).toHaveCount(2);
  await page.getByRole('button', { name: 'Filter Red' }).click();
  await page.getByRole('button', { name: 'Filter Green' }).click();
  await expect.soft(cells).toHaveCount(3);

  // Search
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search photos' }).fill('bride');
  await expect.soft(cells).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect.soft(cells).toHaveCount(3);

  // star click
  const box = await stars(2).boundingBox();
  await page.mouse.click(box!.x + box!.width * 0.5, box!.y + box!.height / 2);
  console.log('OBS star click middle ->', await stars(2).getAttribute('aria-valuenow'));
  // Metadata tool
  const metaToggle = page.locator('[data-tool-id="library.metadata"] .pg-tool-toggle');
  await metaToggle.click();
  console.log('OBS metadata', await page.locator('[data-tool-id="library.metadata"]').innerText());
  await page.screenshot({ path: shot('01-library-tab') });
  void id0;
});
