/** Deliver tab: a gallery goes out, the client uses it from disk, and their choices come back. */
import { test, expect, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { openFresh, dropPhotos, dropFiles, gotoTabR3, openTool, tool, ratings, r3shot, selectCell } from './r3-helpers';

const PHOTOS = ['couple-ceremony.jpg', 'portrait-bride.jpg', 'portrait-glasses.jpg'];

async function openDeliver(page: Page): Promise<void> {
  await openFresh(page);
  await dropPhotos(page, PHOTOS);
  await expect(page.locator('.pg-cell')).toHaveCount(PHOTOS.length, { timeout: 30_000 });
  await gotoTabR3(page, 'Deliver');
  for (const t of ['galleries', 'favourites', 'orders']) await openTool(page, `deliver.${t}`);
}

async function addPrice(page: Page, size: string, finish: string, price: string): Promise<void> {
  const list = tool(page, 'deliver.orders');
  await list.getByLabel('New size').fill(size);
  await list.getByLabel('New finish').fill(finish);
  await list.getByLabel('New price').fill(price);
  await list.getByRole('button', { name: 'Add price' }).click();
}

async function fillGallery(page: Page, title: string, client: string): Promise<void> {
  const t = tool(page, 'deliver.galleries');
  await t.getByLabel('Photos').selectOption('all');
  await t.getByLabel('Title').fill(title);
  await t.getByLabel('Client').fill(client);
}

/** Saves the gallery as a ZIP and unpacks it, as a client would. */
async function saveGallery(page: Page, dir: string): Promise<{ root: string; files: string[] }> {
  const download = page.waitForEvent('download', { timeout: 90_000 });
  await tool(page, 'deliver.galleries').getByRole('button', { name: 'Save ZIP' }).click();
  const d = await download;
  await expect(tool(page, 'deliver.galleries').getByRole('status')).toHaveText('Gallery saved');
  const zip = await JSZip.loadAsync(fs.readFileSync(await d.path()));
  const files = Object.values(zip.files).filter((f) => !f.dir);
  for (const f of files) {
    const to = path.join(dir, f.name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, await f.async('nodebuffer'));
  }
  return { root: path.join(dir, d.suggestedFilename().replace(/\.zip$/, '')), files: files.map((f) => f.name).sort() };
}

/** Opens the gallery from disk in its own browser, with nothing but files allowed. */
async function openAsClient(browser: Browser, root: string, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const outside: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) outside.push(r.url());
  });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(path.join(root, 'index.html')).href);
  return { page, outside, errors, close: () => context.close() };
}

async function seriousAxe(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);
}

test('a gallery goes out, the client chooses and orders, and it comes back', async ({ page, browser }, info) => {
  await openDeliver(page);
  await addPrice(page, 'A4', 'Lustre', '15');
  await addPrice(page, '8 × 10 in', '', '19.99');
  await fillGallery(page, 'Ada & Tom <b>', 'Ada');
  await tool(page, 'deliver.galleries').getByLabel('Watermark').fill('Proof');
  const { root, files } = await saveGallery(page, info.outputPath('gallery'));
  expect(files).toEqual(['index.html', ...['photos', 'thumbs'].flatMap((d) => [1, 2, 3].map((n) => `${d}/000${n}.jpg`))].map((f) => `${path.basename(root)}/${f}`));

  // The client, on a phone, with the page open from disk.
  const client = await openAsClient(browser, root);
  const c = client.page;
  await expect(c.getByRole('heading', { level: 1 })).toHaveText('Ada & Tom <b>');
  await expect(c.locator('.photo')).toHaveCount(3);
  const firstThumb = c.locator('.thumb img').first();
  await expect.poll(() => firstThumb.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(100);
  expect(await seriousAxe(c)).toEqual([]);
  expect(await c.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await c.screenshot({ path: r3shot('r8-gallery-phone') });

  // Keyboard only: favourite the first photo, open the second, comment, order.
  await c.getByRole('button', { name: 'Favourite couple-ceremony' }).focus();
  await c.keyboard.press('Enter');
  await expect(c.getByRole('button', { name: 'Favourite couple-ceremony' })).toHaveAttribute('aria-pressed', 'true');
  await c.getByRole('button', { name: 'Open couple-ceremony' }).focus();
  await c.keyboard.press('Enter');
  const viewer = c.getByRole('dialog');
  await expect(viewer).toBeVisible();
  await c.keyboard.press('ArrowRight');
  await expect(viewer.getByRole('heading')).toHaveText('portrait-bride (2 of 3)');
  await expect.poll(() => viewer.locator('.stage img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(500);
  await viewer.getByRole('button', { name: 'Favourite', exact: true }).click();
  // Arrow keys still move after a control in the side panel was used.
  await c.keyboard.press('ArrowRight');
  await c.keyboard.press('ArrowLeft');
  await expect(viewer.getByRole('heading')).toHaveText('portrait-bride (2 of 3)');
  await viewer.getByLabel('Comment').fill('Lovely <script>alert(1)</script>');
  await viewer.getByLabel('Print').selectOption({ label: 'A4, Lustre, £15.00' });
  await viewer.getByLabel('Quantity').fill('3');
  await viewer.getByRole('button', { name: 'Add to order' }).click();
  await expect(viewer.getByRole('status')).toHaveText('Added to order');
  await viewer.getByLabel('Print').selectOption({ label: '8 × 10 in, £19.99' });
  await viewer.getByRole('button', { name: /Add to order|Added/ }).click();
  expect(await seriousAxe(c)).toEqual([]);
  await c.screenshot({ path: r3shot('r8-gallery-photo') });
  await c.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(c.getByRole('button', { name: 'Open portrait-bride' })).toBeFocused();

  await c.getByRole('button', { name: 'Order' }).click();
  await expect(c.getByRole('dialog').locator('.total')).toContainText('£64.99');
  await expect(c.getByRole('dialog')).toContainText('No payment is taken here');
  expect(await seriousAxe(c)).toEqual([]);
  await c.keyboard.press('Escape');

  await c.reload();
  await expect(c.locator('#summary')).toHaveText('2 favourites · 1 comment · 4 prints, £64.99');
  await c.getByRole('button', { name: 'Send choices' }).click();
  await c.getByLabel('Your name').fill('Ada Obi');
  await c.getByLabel('Message').fill('Thank you');
  expect(await seriousAxe(c)).toEqual([]);
  const dl = c.waitForEvent('download');
  await c.getByRole('button', { name: 'Download file' }).click();
  const responseFile = info.outputPath('choices.json');
  await (await dl).saveAs(responseFile);
  expect(client.outside, 'requests outside the gallery').toEqual([]);
  expect(client.errors).toEqual([]);
  await client.close();

  // Back in the app.
  const fav = tool(page, 'deliver.favourites');
  await fav.locator('input[type=file]').setInputFiles(responseFile);
  const entry = fav.getByRole('region', { name: 'Ada Obi' });
  await expect(entry).toContainText('2 favourites');
  await expect(entry).toContainText('Lovely <script>alert(1)</script>');
  await expect(entry.locator('li[data-favourite="true"]')).toHaveCount(2);

  await selectCell(page, 'portrait-bride.jpg');
  await page.keyboard.press('2');
  const starsBefore = await ratings(page);
  await entry.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect.poll(() => ratings(page)).toEqual(['couple-ceremony.jpg:5', 'portrait-bride.jpg:5', 'portrait-glasses.jpg:0']);
  await entry.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => ratings(page)).toEqual(starsBefore);
  await entry.getByLabel('Apply favourites as').selectOption('album');
  await entry.getByRole('button', { name: 'Apply', exact: true }).click();
  await gotoTabR3(page, 'Library');
  await expect(tool(page, 'library.collections').getByRole('button', { name: /Ada Obi favourites/ }).first()).toContainText('2');
  await gotoTabR3(page, 'Deliver');

  const order = tool(page, 'deliver.orders').getByRole('region', { name: 'Ada Obi order' });
  await expect(order.getByTestId('order-total')).toHaveText('£64.99');
  await page.screenshot({ path: r3shot('r8-deliver-tab') });
  expect(await seriousAxe(page)).toEqual([]);
  await order.getByRole('button', { name: 'Summary…' }).click();
  const sheet = page.getByRole('dialog', { name: 'Ada & Tom <b>' });
  await expect(sheet).toContainText('£45.00');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#root')).toBeHidden();
  await expect(sheet.getByRole('table')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Print' })).toBeHidden();
  await page.screenshot({ path: r3shot('r8-order-print') });
  // A long order runs on to more pages instead of being cut off.
  await sheet.locator('tbody').evaluate((b: HTMLTableSectionElement) => {
    for (let i = 0; i < 100; i += 1) b.append(b.rows[0].cloneNode(true));
  });
  const pages = (await page.pdf()).toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0;
  expect(pages).toBeGreaterThan(2);
  await page.emulateMedia({ media: null });
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);

  const filesDownload = page.waitForEvent('download', { timeout: 60_000 });
  await order.getByRole('button', { name: 'Save files' }).click();
  const zip = await JSZip.loadAsync(fs.readFileSync(await (await filesDownload).path()));
  expect(Object.keys(zip.files).sort()).toEqual(['01_portrait-bride_A4_Lustre_x3.jpg', '02_portrait-bride_8-x-10-in_x1.jpg']);

  // Everything is still there after a reload, and the response can be deleted.
  await page.waitForTimeout(1200);
  await page.reload();
  await gotoTabR3(page, 'Deliver');
  const again = tool(page, 'deliver.favourites').getByRole('region', { name: 'Ada Obi' });
  await expect(again.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
  await again.getByRole('button', { name: "Delete Ada Obi's response" }).click();
  await again.getByRole('button', { name: 'Delete, keep marks', exact: true }).click();
  await expect(again).toHaveCount(0);
});

test('hostile and unknown response files are refused', async ({ page }) => {
  await openDeliver(page);
  await fillGallery(page, 'Gallery', 'Ada');
  const alert = page.getByRole('alert');
  const cases: [string, string][] = [
    ['not json', 'Not a client response'],
    ['{"format":"photogenix-response","version":1,"galleryId":"nope"}', 'From an unknown gallery'],
    ['{"__proto__":{"x":1},"format":"photogenix-response","version":99}', 'Made by a newer PhotoGenix'],
    ['x'.repeat(3_000_001), 'Response file too large'],
  ];
  for (const [text, error] of cases) {
    await dropFiles(page, [{ name: 'choices.json', text, type: 'application/json' }]);
    await expect(alert).toContainText(error);
    await alert.getByRole('button', { name: 'Dismiss' }).click();
  }
  await expect(tool(page, 'deliver.favourites').locator('.pg-deliver-client')).toHaveCount(0);
  await expect(page.locator('.pg-cell')).toHaveCount(PHOTOS.length);
});

test('an access code, a closed gallery and a folder', async ({ page, browser }, info) => {
  // The browser's own private file system stands in for the folder the user would pick.
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showDirectoryPicker = () => navigator.storage.getDirectory();
  });
  await openDeliver(page);
  const t = tool(page, 'deliver.galleries');
  await fillGallery(page, 'Studio', '');
  await t.getByRole('textbox', { name: 'Access code' }).fill('swordfish');
  await expect(t.getByText('Deters casual viewing only')).toBeVisible();
  await t.getByRole('button', { name: 'About access code' }).hover();
  await expect(page.getByRole('tooltip')).toContainText('open them without the code');
  await t.getByRole('button', { name: 'Low resolution' }).click();
  await t.getByLabel('Expires', { exact: true }).fill('2099-12-31');
  const { root } = await saveGallery(page, info.outputPath('coded'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  expect(html).not.toContain('swordfish');

  const client = await openAsClient(browser, root, { width: 1280, height: 800 });
  const c = client.page;
  await expect(c.locator('.photo')).toHaveCount(0);
  await expect(c.getByText('Open until 31 December 2099')).toBeVisible();
  await c.getByLabel('Access code').fill('wrong');
  await c.keyboard.press('Enter');
  await expect(c.getByRole('alert')).toHaveText('That code did not work');
  await c.getByLabel('Access code').fill('swordfish');
  await c.keyboard.press('Enter');
  await expect(c.locator('.photo')).toHaveCount(3);
  await expect(c.getByRole('button', { name: 'Order' })).toHaveCount(0);
  await c.getByRole('button', { name: 'Open couple-ceremony' }).click();
  await c.screenshot({ path: r3shot('r8-gallery-desktop') });
  await client.close();

  fs.writeFileSync(path.join(root, 'index.html'), html.replace('"expires":"2099-12-31"', '"expires":"2020-01-01"'));
  const closed = await openAsClient(browser, root);
  await expect(closed.page.getByText('This gallery has closed')).toBeVisible();
  await expect(closed.page.locator('.photo')).toHaveCount(0);
  await closed.close();

  // Twice into the same place: the second never replaces the first.
  const names = () => page.evaluate(async () => {
    const out: string[] = [];
    for await (const name of (await navigator.storage.getDirectory() as unknown as { keys: () => AsyncIterable<string> }).keys()) out.push(name);
    return out.sort();
  });
  for (let i = 0; i < 2; i += 1) {
    await t.getByRole('button', { name: 'Save folder…' }).click();
    await expect.poll(async () => (await names()).length, { timeout: 60_000 }).toBe(i + 1);
    await expect(t.getByRole('status')).toHaveText('Gallery saved', { timeout: 60_000 });
    await expect(t.getByRole('button', { name: 'Save folder…' })).toBeEnabled();
  }
  expect(await names()).toEqual(['Studio', 'Studio-2']);
});
