import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';
import {
  collectErrors, openFresh, dropFiles, gotoTabR3, openTool, tool, cell, ratings, selectCell, r3shot, withExif, cellNames,
} from './r3-helpers';

const ASSET_DIR = path.resolve(__dirname, '../../design/prototype/assets');

const xmpAttr = (rating: number, label: string, keywords: string[], caption: string) => `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
   xmp:Rating="${rating}"
   xmp:Label="${label}">
   <dc:subject><rdf:Bag>${keywords.map((k) => `<rdf:li>${k}</rdf:li>`).join('')}</rdf:Bag></dc:subject>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${caption}</rdf:li></rdf:Alt></dc:description>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

const xmpElem = (rating: number, label: string, keywords: string[], caption: string) => `<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <xmp:Rating>${rating}</xmp:Rating>
   <xmp:Label>${label}</xmp:Label>
   <dc:subject><rdf:Bag>${keywords.map((k) => `<rdf:li>${k}</rdf:li>`).join('')}</rdf:Bag></dc:subject>
   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${caption}</rdf:li></rdf:Alt></dc:description>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>`;

async function keywordsOf(page: Page, file: string): Promise<string[]> {
  await selectCell(page, file);
  await page.waitForTimeout(150);
  return tool(page, 'library.keywords').locator('.pg-keyword').allInnerTexts();
}

test('r3 import: XMP sidecars applied on drop', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropFiles(page, [
    { name: 'couple-ceremony.jpg', asset: 'couple-ceremony.jpg' },
    { name: 'portrait-bride.jpg', asset: 'portrait-bride.jpg' },
    { name: 'portrait-glasses.jpg', asset: 'portrait-glasses.jpg' },
    { name: 'couple-ceremony.xmp', text: xmpAttr(4, 'Red', ['ceremony', 'vows'], 'First look at the altar') },
    { name: 'portrait-bride.xmp', text: xmpElem(2, 'Green', ['bride', 'portrait'], 'Bride by the window') },
  ]);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await page.waitForTimeout(2000);
  console.log('OBS sidecar ratings', await ratings(page));
  console.log('OBS sidecar tags', await page.locator('.pg-cell').evaluateAll((els) => els.map((e) => (e.querySelector('.pg-tag-dot') as HTMLElement)?.title ?? '-')));
  expect.soft(await cell(page, 'couple-ceremony.jpg').locator('.pg-stars').getAttribute('aria-valuenow')).toBe('4');
  expect.soft(await cell(page, 'portrait-bride.jpg').locator('.pg-stars').getAttribute('aria-valuenow')).toBe('2');
  expect.soft(await cell(page, 'couple-ceremony.jpg').locator('.pg-tag-dot').getAttribute('title')).toBe('red');
  expect.soft(await cell(page, 'portrait-bride.jpg').locator('.pg-tag-dot').getAttribute('title')).toBe('green');
  await gotoTabR3(page, 'Library');
  console.log('OBS import tool text', (await tool(page, 'library.folders').innerText()).replace(/\n/g, ' | '));
  expect.soft(await tool(page, 'library.folders').innerText()).toContain('2 sidecars');
  await openTool(page, 'library.keywords');
  await openTool(page, 'library.metadata');
  const kw1 = await keywordsOf(page, 'couple-ceremony.jpg');
  const cap1 = await tool(page, 'library.metadata').getByRole('textbox', { name: 'Caption' }).inputValue();
  const kw2 = await keywordsOf(page, 'portrait-bride.jpg');
  const cap2 = await tool(page, 'library.metadata').getByRole('textbox', { name: 'Caption' }).inputValue();
  console.log('OBS keywords/caption', kw1, cap1, '|', kw2, cap2);
  expect.soft(kw1.join(',')).toContain('ceremony');
  expect.soft(cap1).toBe('First look at the altar');
  expect.soft(kw2.join(',')).toContain('bride');
  expect.soft(cap2).toBe('Bride by the window');
  await page.screenshot({ path: r3shot('import-sidecars') });

  // Dropping only an .xmp shows an error rather than nothing
  await dropFiles(page, [{ name: 'orphan.xmp', text: xmpElem(1, 'Blue', [], '') }]);
  await page.waitForTimeout(500);
  console.log('OBS only-xmp drop status', (await page.locator('body').innerText()).match(/Unsupported[^\n]*/)?.[0] ?? 'no message');
  e.dump();
});

async function buildLrcat(): Promise<Buffer> {
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run(`
CREATE TABLE AgLibraryRootFolder (id_local INTEGER PRIMARY KEY, absolutePath TEXT, name TEXT);
CREATE TABLE AgLibraryFolder (id_local INTEGER PRIMARY KEY, pathFromRoot TEXT, rootFolder INTEGER);
CREATE TABLE AgLibraryFile (id_local INTEGER PRIMARY KEY, baseName TEXT, extension TEXT, folder INTEGER);
CREATE TABLE Adobe_images (id_local INTEGER PRIMARY KEY, rootFile INTEGER, rating REAL, colorLabels TEXT, pick REAL, masterImage INTEGER, captureTime TEXT);
CREATE TABLE AgLibraryKeyword (id_local INTEGER PRIMARY KEY, name TEXT, parent INTEGER);
CREATE TABLE AgLibraryKeywordImage (id_local INTEGER PRIMARY KEY, image INTEGER, tag INTEGER);
INSERT INTO AgLibraryRootFolder VALUES (1, '/Users/me/Pictures/', 'Pictures');
INSERT INTO AgLibraryFolder VALUES (1, '2026/smith/', 1);
INSERT INTO AgLibraryFile VALUES (1, 'couple-ceremony', 'jpg', 1), (2, 'portrait-bride', 'JPG', 1), (3, 'not-imported', 'jpg', 1);
INSERT INTO Adobe_images (id_local, rootFile, rating, colorLabels, pick, masterImage) VALUES
  (10, 1, 5, 'Yellow', 1, NULL), (11, 2, 1, 'Purple', -1, NULL), (12, 3, 3, 'Red', 0, NULL);
INSERT INTO AgLibraryKeyword VALUES (1, NULL, NULL), (2, 'reception', 1), (3, 'first dance', 1);
INSERT INTO AgLibraryKeywordImage VALUES (1, 10, 2), (2, 10, 3), (3, 11, 2);
`);
  const out = Buffer.from(db.export());
  db.close();
  return out;
}

test('r3 import: Lightroom catalog applies to matching names; non-Lightroom sqlite errors', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropFiles(page, ['couple-ceremony.jpg', 'portrait-bride.jpg', 'portrait-glasses.jpg'].map((n) => ({ name: n, asset: n })));
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await gotoTabR3(page, 'Library');
  const dir = info.outputPath('lr');
  fs.mkdirSync(dir, { recursive: true });
  const lrPath = path.join(dir, 'Smith.lrcat');
  fs.writeFileSync(lrPath, await buildLrcat());

  const chooser = page.waitForEvent('filechooser');
  await tool(page, 'library.folders').getByRole('button', { name: /Lightroom/ }).click();
  const fc = await chooser;
  await fc.setFiles(lrPath);
  await page.waitForTimeout(2500);
  console.log('OBS LR ratings', await ratings(page));
  console.log('OBS LR tags', await page.locator('.pg-cell').evaluateAll((els) => els.map((e) => (e.querySelector('.pg-tag-dot') as HTMLElement)?.title ?? '-')));
  console.log('OBS LR picks', await page.locator('.pg-cell').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('.pg-cell-badge')].map((b) => (b as HTMLElement).title).join('+') || '-')));
  console.log('OBS import tool text', (await tool(page, 'library.folders').innerText()).replace(/\n/g, ' | '));
  expect.soft(await cell(page, 'couple-ceremony.jpg').locator('.pg-stars').getAttribute('aria-valuenow')).toBe('5');
  expect.soft(await cell(page, 'portrait-bride.jpg').locator('.pg-stars').getAttribute('aria-valuenow')).toBe('1');
  expect.soft(await cell(page, 'portrait-glasses.jpg').locator('.pg-stars').getAttribute('aria-valuenow')).toBe('0');
  expect.soft(await cell(page, 'couple-ceremony.jpg').locator('.pg-cell-badge[title="Pick"]')).toHaveCount(1);
  expect.soft(await cell(page, 'portrait-bride.jpg').locator('.pg-cell-badge[title="Reject"]')).toHaveCount(1);
  await openTool(page, 'library.keywords');
  await selectCell(page, 'couple-ceremony.jpg');
  const kws = await tool(page, 'library.keywords').locator('.pg-keyword').allInnerTexts();
  console.log('OBS LR keywords', kws);
  expect.soft(kws.join(',')).toContain('first dance');
  await page.screenshot({ path: r3shot('import-lightroom') });

  // Non-Lightroom sqlite
  const SQL = await initSqlJs();
  const db = new SQL.Database();
  db.run('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes VALUES (1, "hello");');
  const badPath = path.join(dir, 'notes.lrcat');
  fs.writeFileSync(badPath, Buffer.from(db.export()));
  db.close();
  const chooser2 = page.waitForEvent('filechooser');
  await tool(page, 'library.folders').getByRole('button', { name: /Lightroom/ }).click();
  await (await chooser2).setFiles(badPath);
  await page.waitForTimeout(1500);
  const body = await page.locator('body').innerText();
  console.log('OBS non-LR error shown', /Not a Lightroom catalog/.test(body), /Could not read that catalog/.test(body));
  expect.soft(body).toContain('Not a Lightroom catalog');
  await page.screenshot({ path: r3shot('import-lightroom-bad') });

  // Random bytes named .lrcat
  const junk = path.join(dir, 'junk.lrcat');
  fs.writeFileSync(junk, Buffer.from('this is not sqlite at all'));
  const chooser3 = page.waitForEvent('filechooser');
  await tool(page, 'library.folders').getByRole('button', { name: /Lightroom/ }).click();
  await (await chooser3).setFiles(junk);
  await page.waitForTimeout(1500);
  const body2 = await page.locator('body').innerText();
  console.log('OBS junk error', body2.match(/(Not a Lightroom catalog|Could not read that catalog)/)?.[0] ?? 'none');
  e.dump();
});

test('r3 import: EXIF read; camera and lens filters; capture-time sort', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  const mk = (asset: string, spec: Parameters<typeof withExif>[1]) => withExif(fs.readFileSync(path.join(ASSET_DIR, asset)), spec).toString('base64');
  await dropFiles(page, [
    { name: 'IMG_0003.jpg', base64: mk('couple-ceremony.jpg', { make: 'Canon', model: 'Canon EOS R5', lens: 'RF24-70mm F2.8 L IS USM', iso: 800, fNumber: 2.8, exposureDen: 250, focal: 35, dateTime: '2026:06:20 14:03:05' }) },
    { name: 'IMG_0001.jpg', base64: mk('portrait-bride.jpg', { make: 'NIKON CORPORATION', model: 'NIKON Z 9', lens: 'NIKKOR Z 85mm f/1.2 S', iso: 100, fNumber: 1.2, exposureDen: 1000, focal: 85, dateTime: '2026:06:20 16:30:00' }) },
    { name: 'IMG_0002.jpg', base64: mk('portrait-glasses.jpg', { make: 'Canon', model: 'Canon EOS R5', lens: 'RF85mm F1.2 L USM', iso: 400, fNumber: 1.8, exposureDen: 500, focal: 85, dateTime: '2026:06:20 11:00:00' }) },
  ]);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await page.waitForTimeout(2000);
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.metadata');
  await selectCell(page, 'IMG_0001.jpg');
  await page.waitForTimeout(300);
  const meta = (await tool(page, 'library.metadata').locator('.pg-meta-grid').innerText()).replace(/\n/g, ' | ');
  console.log('OBS metadata single', meta);
  expect.soft(meta).toContain('NIKON Z 9');
  expect.soft(meta).toContain('85mm');
  const camSel = page.getByRole('combobox', { name: 'Camera filter' });
  const lensSel = page.getByRole('combobox', { name: 'Lens filter' });
  console.log('OBS camera options', await camSel.locator('option').allInnerTexts(), 'disabled', await camSel.isDisabled());
  console.log('OBS lens options', await lensSel.locator('option').allInnerTexts());
  await camSel.selectOption({ label: 'Canon EOS R5' });
  await page.waitForTimeout(300);
  console.log('OBS camera filter Canon', await cellNames(page), 'head', await page.locator('.pg-browser-head').innerText());
  expect.soft((await cellNames(page)).sort()).toEqual(['IMG_0002.jpg', 'IMG_0003.jpg']);
  await lensSel.selectOption({ label: 'RF85mm F1.2 L USM' });
  await page.waitForTimeout(300);
  console.log('OBS +lens filter', await cellNames(page));
  expect.soft(await cellNames(page)).toEqual(['IMG_0002.jpg']);
  await tool(page, 'library.filters').getByRole('button', { name: 'Clear filters' }).click();
  await page.waitForTimeout(300);
  expect.soft(await page.locator('.pg-cell')).toHaveCount(3);
  const sort = page.locator('#sort-order');
  const order: Record<string, string[]> = {};
  for (const k of ['captured', 'iso', 'aperture', 'shutter', 'focal', 'camera', 'lens', 'name']) {
    await sort.selectOption(k);
    await page.waitForTimeout(150);
    order[k] = await cellNames(page);
  }
  console.log('OBS EXIF sorts', JSON.stringify(order));
  expect.soft(order.captured).toEqual(['IMG_0002.jpg', 'IMG_0003.jpg', 'IMG_0001.jpg']);
  expect.soft(order.iso).toEqual(['IMG_0001.jpg', 'IMG_0002.jpg', 'IMG_0003.jpg']);
  expect.soft(order.name).toEqual(['IMG_0001.jpg', 'IMG_0002.jpg', 'IMG_0003.jpg']);
  await page.screenshot({ path: r3shot('import-exif') });
  e.dump();
});
