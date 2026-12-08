import { test, expect, type Page } from '@playwright/test';
import { collectErrors, openFresh, dropPhotos, cell, r3shot } from './r3-helpers';

const FILES = ['a-ceremony.jpg', 'b-bride.jpg', 'c-glasses.jpg', 'd-ceremony-dup.jpg', 'e-bride-dup.jpg'];
const ASSET: Record<string, string> = {
  'a-ceremony.jpg': 'couple-ceremony.jpg',
  'b-bride.jpg': 'portrait-bride.jpg',
  'c-glasses.jpg': 'portrait-glasses.jpg',
  'd-ceremony-dup.jpg': 'couple-ceremony.jpg',
  'e-bride-dup.jpg': 'portrait-bride.jpg',
};

const groups = (page: Page) =>
  page.locator('.pg-cull-group').evaluateAll((gs) =>
    gs.map((g) => [...g.querySelectorAll('.pg-cull-cell')].map((c) => (c.getAttribute('aria-label') ?? '').replace('.jpg', ''))),
  );
const current = (page: Page) => page.locator('.pg-cull-cell.is-selected').getAttribute('aria-label');
const footer = (page: Page) => page.locator('.pg-cull-loupe .pg-viewer-bar').innerText().then((t) => t.replace(/\n/g, ' | '));

test('r3 cull view: groups, badges, keys, focus, close', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(5, { timeout: 30_000 });
  await page.waitForTimeout(4000);

  // Open via toolbar
  await page.getByRole('button', { name: /^Cull/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await expect(dlg).toBeVisible();
  await expect.soft(dlg.getByText(/Analysing/)).toHaveCount(0, { timeout: 20_000 });
  console.log('OBS counts', await dlg.getByLabel('Cull counts').innerText());
  console.log('OBS groups', JSON.stringify(await groups(page)));
  const g = await groups(page);
  const flat = g.map((x) => x.map((s) => s.replace(', sharpest', '')).sort().join('+'));
  expect.soft(flat).toContain('a-ceremony+d-ceremony-dup');
  expect.soft(flat).toContain('b-bride+e-bride-dup');
  console.log('OBS sharpest badges', await dlg.locator('.pg-cull-badge').count(), 'in groups', await dlg.locator('.pg-cull-group').evaluateAll((gs) => gs.map((x) => x.querySelectorAll('.pg-cull-badge').length)));
  await page.screenshot({ path: r3shot('cull-open') });

  // Make the first cell current
  await dlg.locator('.pg-cull-cell').first().click();
  const order: string[] = [];
  order.push((await current(page)) ?? '');
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('ArrowRight');
    order.push((await current(page)) ?? '');
  }
  console.log('OBS → walk', order);
  await page.keyboard.press('ArrowLeft');
  console.log('OBS ← from end', await current(page));
  // ↑/↓ between groups
  await dlg.locator('.pg-cull-cell').first().click();
  const down: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('ArrowDown');
    down.push((await current(page)) ?? '');
  }
  await page.keyboard.press('ArrowUp');
  console.log('OBS ↓ walk', down, '↑ then', await current(page));

  // Rating / pick / colour on current
  await dlg.locator('.pg-cull-cell').first().click();
  const first = ((await current(page)) ?? '').replace(', sharpest', '');
  await page.keyboard.press('4');
  await page.keyboard.press('p');
  await page.keyboard.press('6');
  console.log('OBS after 4 p 6', await footer(page));
  expect.soft(await footer(page)).toContain('4★');
  expect.soft(await footer(page)).toContain('Pick');
  await page.keyboard.press('x');
  console.log('OBS after x', await footer(page), 'rejected class', await dlg.locator('.pg-cull-cell.is-selected').getAttribute('class'));
  await page.keyboard.press('u');
  console.log('OBS after u', await footer(page));
  expect.soft(await footer(page)).toContain('Unflagged');
  await page.keyboard.press('0');
  console.log('OBS after 0', await footer(page));
  expect.soft(await footer(page)).toContain('0★');
  await page.keyboard.press('5');
  await page.keyboard.press('p');
  for (const k of ['7', '8', '9', '-', '=', '\\']) {
    await page.keyboard.press(k);
    await page.waitForTimeout(50);
  }
  console.log('OBS tag dot on current after colour keys', await dlg.locator('.pg-cull-cell.is-selected .pg-tag-dot').getAttribute('style'));

  // Focus zoom
  const loupe = page.getByTestId('cull-loupe');
  console.log('OBS focus before', await loupe.getAttribute('data-focus'));
  await page.waitForTimeout(800);
  await page.keyboard.press('f');
  await page.waitForTimeout(500);
  console.log('OBS focus after F', await loupe.getAttribute('data-focus'), 'button pressed', await dlg.getByRole('button', { name: /Focus zoom/ }).getAttribute('aria-pressed'));
  expect.soft(await loupe.getAttribute('data-focus')).toBe('on');
  await page.screenshot({ path: r3shot('cull-focus') });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(600);
  console.log('OBS focus after moving to next photo', await loupe.getAttribute('data-focus'));
  await page.keyboard.press('f');
  await page.waitForTimeout(200);
  expect.soft(await loupe.getAttribute('data-focus')).toBe('off');

  // All mode
  await dlg.getByRole('group', { name: 'Grouping' }).getByRole('button', { name: 'All' }).click();
  await page.waitForTimeout(200);
  console.log('OBS All mode counts', await dlg.getByLabel('Cull counts').innerText(), 'badges', await dlg.locator('.pg-cull-badge').count());
  expect.soft(await dlg.locator('.pg-cull-group')).toHaveCount(5);
  await dlg.getByRole('group', { name: 'Grouping' }).getByRole('button', { name: 'Similar' }).click();

  // Esc closes
  await page.keyboard.press('Escape');
  await expect.soft(dlg).toBeHidden();
  console.log('OBS browser shows rating for', first, await cell(page, first).locator('.pg-stars').getAttribute('aria-valuenow'), 'pick badge', await cell(page, first).locator('.pg-cell-badge').evaluateAll((b) => b.map((x) => (x as HTMLElement).title)));
  expect.soft(await cell(page, first).locator('.pg-stars').getAttribute('aria-valuenow')).toBe('5');
  // keys after close go back to studio (should not still be captured by cull)
  await page.keyboard.press('3');
  await page.waitForTimeout(150);
  console.log('OBS studio key 3 after close: selected rating', await page.locator('.pg-cell.is-selected .pg-stars').getAttribute('aria-valuenow'));

  // ⌘L opens, Done closes
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+l');
  await expect.soft(dlg).toBeVisible();
  console.log('OBS ⌘L opened', await dlg.isVisible());
  // Escape while focus is in a field? n/a. Done button
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect.soft(dlg).toBeHidden();
  // ⌘L while a text input has focus should not open (optional)
  await page.screenshot({ path: r3shot('cull-closed') });
  e.dump();
});

test('r3 cull view: with a filter active and in trash scope; Delete key in cull', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES, (n) => ASSET[n]);
  await expect(page.locator('.pg-cell')).toHaveCount(5, { timeout: 30_000 });
  await page.waitForTimeout(3000);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+l');
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await expect(dlg).toBeVisible();
  // Delete key inside cull: nothing should go to trash silently
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  console.log('OBS cull Delete key: photos in cull', await dlg.locator('.pg-cull-cell').count());
  // Tab focus inside dialog
  await page.keyboard.press('Tab');
  console.log('OBS focus after Tab in cull', await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.slice(0, 20)} inDialog=${Boolean(document.activeElement?.closest('[role=dialog]'))}`));
  // Rate many quickly then reject current with a pick filter active in studio
  await page.keyboard.press('Escape');
  e.dump();
});
