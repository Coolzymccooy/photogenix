import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import JSZip from 'jszip';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, openTool, tool, cellNames, selectCell, r3shot } from './r3-helpers';

const FILES = ['couple-ceremony.jpg', 'portrait-bride.jpg', 'portrait-glasses.jpg'];
const chips = (page: Page) => tool(page, 'library.keywords').locator('.pg-keyword').allInnerTexts();
const libRows = (page: Page) => tool(page, 'library.keywords').locator('[aria-label="Keyword library"] .pg-list-main').allInnerTexts();

test('r3 keywords: batch add, counts, remove, library filter', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.keywords');
  const kw = tool(page, 'library.keywords');
  await selectCell(page, 'couple-ceremony.jpg');
  await selectCell(page, 'portrait-bride.jpg', true);
  const input = kw.getByRole('textbox', { name: 'Add keywords to selected photos' });
  await input.fill('Smith wedding, ceremony ,  , bride');
  await input.press('Enter');
  await page.waitForTimeout(200);
  console.log('OBS chips after add on 2', await chips(page));
  await selectCell(page, 'portrait-bride.jpg');
  await input.fill('portrait, BRIDE');
  await kw.getByRole('button', { name: 'Add' }).click();
  await page.waitForTimeout(200);
  console.log('OBS bride chips (dup case BRIDE)', await chips(page));
  await selectCell(page, 'couple-ceremony.jpg');
  await selectCell(page, 'portrait-bride.jpg', true);
  const multi = await chips(page);
  console.log('OBS chips on multi', multi);
  console.log('OBS library rows', await libRows(page));
  expect.soft(multi.some((c) => /portrait\s*1/.test(c))).toBe(true);
  expect.soft(multi.some((c) => /Smith wedding\s*2/.test(c))).toBe(true);
  // Remove one keyword from both
  await kw.getByRole('button', { name: 'Remove ceremony' }).click();
  await page.waitForTimeout(200);
  console.log('OBS chips after remove ceremony', await chips(page), 'library', await libRows(page));
  expect.soft((await chips(page)).join('|')).not.toContain('ceremony');
  // Library click filters
  await kw.locator('[aria-label="Keyword library"] .pg-list-main', { hasText: 'portrait' }).click();
  await page.waitForTimeout(300);
  console.log('OBS library filter portrait', await cellNames(page), 'keyword select', await page.getByRole('combobox', { name: 'Keyword filter' }).inputValue());
  expect.soft(await cellNames(page)).toEqual(['portrait-bride.jpg']);
  await page.screenshot({ path: r3shot('keywords') });
  // Toggle off
  await kw.locator('[aria-label="Keyword library"] .pg-list-main', { hasText: 'portrait' }).click();
  await page.waitForTimeout(300);
  console.log('OBS after toggle off', await cellNames(page));
  expect.soft(await page.locator('.pg-cell')).toHaveCount(3);
  // Case mismatch toggle: set filter via select to a value, click library row with different case
  e.dump();
});

test('r3 metadata: batch edit, mixed, persist, XMP export round-trip', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.metadata');
  const md = tool(page, 'library.metadata');
  await selectCell(page, 'couple-ceremony.jpg');
  console.log('OBS single meta', (await md.locator('.pg-meta-grid').innerText()).replace(/\n/g, ' | '));
  const cap = md.getByRole('textbox', { name: 'Caption' });
  await cap.fill('Vows at St Mary');
  await cap.press('Enter');
  await page.keyboard.press('4');
  await selectCell(page, 'portrait-bride.jpg');
  await cap.fill('Bride getting ready');
  await cap.press('Tab');
  await selectCell(page, 'couple-ceremony.jpg');
  await selectCell(page, 'portrait-bride.jpg', true);
  await selectCell(page, 'portrait-glasses.jpg', true);
  console.log('OBS multi meta', (await md.locator('.pg-meta-grid').innerText()).replace(/\n/g, ' | '));
  console.log('OBS multi caption value', JSON.stringify(await cap.inputValue()), 'placeholder', await cap.getAttribute('placeholder'));
  expect.soft(await cap.getAttribute('placeholder')).toBe('Mixed');
  const creator = md.getByRole('textbox', { name: 'Creator' });
  const copyright = md.getByRole('textbox', { name: 'Copyright' });
  await creator.fill('Jane Photographer');
  await creator.press('Enter');
  await copyright.fill('© 2026 Jane Photographer Ltd');
  await copyright.press('Enter');
  await page.waitForTimeout(300);
  console.log('OBS creator after batch', await creator.inputValue(), 'placeholder', await creator.getAttribute('placeholder'));
  await selectCell(page, 'portrait-glasses.jpg');
  console.log('OBS glasses creator', await creator.inputValue(), 'copyright', await copyright.inputValue(), 'caption', JSON.stringify(await cap.inputValue()));
  expect.soft(await creator.inputValue()).toBe('Jane Photographer');
  await page.screenshot({ path: r3shot('metadata') });

  // Escape cancels a draft
  await cap.fill('typo draft');
  await cap.press('Escape');
  await page.waitForTimeout(100);
  console.log('OBS caption after Esc', JSON.stringify(await cap.inputValue()));

  // Export single → .xmp
  await selectCell(page, 'couple-ceremony.jpg');
  const dl1P = page.waitForEvent('download', { timeout: 10_000 });
  await md.getByRole('button', { name: 'Export XMP sidecars' }).click();
  const dl1 = await dl1P;
  const p1 = info.outputPath(dl1.suggestedFilename());
  await dl1.saveAs(p1);
  const x1 = fs.readFileSync(p1, 'utf8');
  console.log('OBS single xmp name', dl1.suggestedFilename(), 'len', x1.length);
  console.log('OBS single xmp has', { rating: /xmp:Rating>4</.test(x1), caption: x1.includes('Vows at St Mary'), creator: x1.includes('Jane Photographer'), copyright: x1.includes('© 2026') });
  expect.soft(dl1.suggestedFilename()).toBe('couple-ceremony.xmp');
  // Round trip: drop the xmp onto a fresh import of the same photo name in a new project would be heavy; parse with the app's own parser instead
  const parsed = await page.evaluate(async (xml) => {
    const path = '/services/catalog/xmpParse.ts';
    const m = (await import(/* @vite-ignore */ path)) as { parseXmp: (x: string) => unknown };
    return m.parseXmp(xml);
  }, x1).catch((err) => ({ err: String(err) }));
  console.log('OBS parsed single xmp', JSON.stringify(parsed).slice(0, 400));

  // Multi → zip
  await selectCell(page, 'portrait-bride.jpg', true);
  await selectCell(page, 'portrait-glasses.jpg', true);
  const dl2P = page.waitForEvent('download', { timeout: 10_000 });
  await md.getByRole('button', { name: 'Export XMP sidecars' }).click();
  const dl2 = await dl2P;
  const p2 = info.outputPath(dl2.suggestedFilename());
  await dl2.saveAs(p2);
  const zip = await JSZip.loadAsync(fs.readFileSync(p2));
  const names = Object.keys(zip.files);
  console.log('OBS zip', dl2.suggestedFilename(), names);
  expect.soft(names.sort()).toEqual(['couple-ceremony.xmp', 'portrait-bride.xmp', 'portrait-glasses.xmp']);
  const bride = await zip.file('portrait-bride.xmp')?.async('string');
  console.log('OBS zip bride has caption', bride?.includes('Bride getting ready'), 'creator', bride?.includes('Jane Photographer'));

  // Re-import round trip: new project, drop photo + exported sidecar
  await openTool(page, 'library.projects');
  await tool(page, 'library.projects').getByRole('button', { name: 'New project' }).click();
  const np = tool(page, 'library.projects').getByRole('textbox', { name: 'New project' });
  await np.fill('Round trip');
  await np.press('Enter');
  await page.waitForTimeout(300);
  await page.evaluate(async (xml) => {
    const dt = new DataTransfer();
    const blob = await (await fetch('/design/prototype/assets/couple-ceremony.jpg')).blob();
    dt.items.add(new File([blob], 'couple-ceremony.jpg', { type: 'image/jpeg' }));
    dt.items.add(new File([xml], 'couple-ceremony.xmp'));
    const t = document.querySelector('.pg-shell')!;
    for (const type of ['dragenter', 'dragover', 'drop']) t.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, x1);
  await expect(page.locator('.pg-cell')).toHaveCount(1, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await selectCell(page, 'couple-ceremony.jpg');
  console.log('OBS round trip rating', await page.locator('.pg-cell .pg-stars').getAttribute('aria-valuenow'), 'caption', await cap.inputValue(), 'creator', await creator.inputValue());
  expect.soft(await page.locator('.pg-cell .pg-stars').getAttribute('aria-valuenow')).toBe('4');
  expect.soft(await cap.inputValue()).toBe('Vows at St Mary');

  // persistence: reload and check the first project captions
  await page.waitForTimeout(8000);
  await page.reload();
  await expect(page.locator('.pg-shell')).toBeVisible();
  await page.waitForTimeout(5000);
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.projects');
  await tool(page, 'library.projects').locator('.pg-list-main').first().click();
  await page.waitForTimeout(500);
  await openTool(page, 'library.metadata');
  await selectCell(page, 'portrait-bride.jpg');
  console.log('OBS after reload bride caption', await cap.inputValue(), 'creator', await creator.inputValue());
  expect.soft(await cap.inputValue()).toBe('Bride getting ready');
  e.dump();
});
