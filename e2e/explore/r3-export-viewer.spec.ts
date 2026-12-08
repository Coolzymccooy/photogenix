import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import JSZip from 'jszip';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, openTool, tool, selectCell, r3shot } from './r3-helpers';

async function runExport(page: Page, info: { outputPath: (n: string) => string }, tag: string): Promise<{ name: string; bytes: Buffer } | null> {
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+e');
  const dlg = page.getByRole('dialog').filter({ has: page.locator('#export-recipes-title') });
  await expect(dlg).toBeVisible();
  const dlP = page.waitForEvent('download', { timeout: 30_000 }).catch(() => null);
  await dlg.getByRole('button', { name: /^Export \d+ recipe/ }).click();
  const dl = await dlP;
  const status = (await dlg.innerText()).match(/(Exported[^\n]*|Could not[^\n]*|Export failed[^\n]*)/)?.[0];
  console.log(`OBS export ${tag}: download`, dl?.suggestedFilename() ?? 'none', 'status', status);
  await page.keyboard.press('Escape');
  if (!dl) return null;
  const p = info.outputPath(`${tag}-${dl.suggestedFilename()}`);
  await dl.saveAs(p);
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(p) };
}

test('r3 export: XMP embed on/off and sidecar zip', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, ['couple-ceremony.jpg']);
  await expect(page.locator('.pg-cell')).toHaveCount(1, { timeout: 30_000 });
  await selectCell(page, 'couple-ceremony.jpg');
  await page.keyboard.press('4');
  await gotoTabR3(page, 'Library');
  await openTool(page, 'library.metadata');
  const cap = tool(page, 'library.metadata').getByRole('textbox', { name: 'Caption' });
  await cap.fill('Ring exchange');
  await cap.press('Enter');

  await gotoTabR3(page, 'Export');
  const em = tool(page, 'export.metadata');
  const embed = em.getByRole('checkbox', { name: 'Embed in JPEG' });
  const side = em.getByRole('checkbox', { name: 'XMP sidecar' });
  console.log('OBS export metadata defaults', 'embed', await embed.isChecked(), 'sidecar', await side.isChecked());
  if (!(await embed.isChecked())) await embed.check();
  if (await side.isChecked()) await side.uncheck();

  const a = await runExport(page, info, 'embed-on');
  if (a) {
    const s = a.bytes.toString('latin1');
    console.log('OBS embed-on xmpmeta', s.includes('<x:xmpmeta'), 'rating', /xmp:Rating>4</.test(s), 'caption', s.includes('Ring exchange'), 'starts FFD8', a.bytes[0] === 0xff && a.bytes[1] === 0xd8);
    expect.soft(s.includes('<x:xmpmeta')).toBe(true);
    expect.soft(/xmp:Rating>4</.test(s)).toBe(true);
  }
  await page.screenshot({ path: r3shot('export-tab') });

  await gotoTabR3(page, 'Export');
  await embed.uncheck();
  const b = await runExport(page, info, 'embed-off');
  if (b) {
    const s = b.bytes.toString('latin1');
    console.log('OBS embed-off xmpmeta', s.includes('<x:xmpmeta'));
    expect.soft(s.includes('<x:xmpmeta')).toBe(false);
  }

  await gotoTabR3(page, 'Export');
  await side.check();
  const c = await runExport(page, info, 'sidecar');
  if (c) {
    const isZip = c.bytes[0] === 0x50 && c.bytes[1] === 0x4b;
    console.log('OBS sidecar export name', c.name, 'zip', isZip);
    if (isZip) {
      const zip = await JSZip.loadAsync(c.bytes);
      const names = Object.keys(zip.files);
      const xmpName = names.find((n) => n.endsWith('.xmp'));
      const xmp = xmpName ? await zip.file(xmpName)!.async('string') : '';
      console.log('OBS sidecar zip entries', names, 'xmp has rating', /xmp:Rating>4</.test(xmp), 'jpeg has xmp (embed off)', (await zip.file(names.find((n) => /\.jpe?g$/i.test(n)) ?? '')?.async('string'))?.includes('<x:xmpmeta'));
      expect.soft(xmpName).toBeTruthy();
    }
  }
  // persists after reload
  await page.reload();
  await expect(page.locator('.pg-shell')).toBeVisible();
  await page.waitForTimeout(3000);
  await gotoTabR3(page, 'Export');
  console.log('OBS export metadata after reload', 'embed', await tool(page, 'export.metadata').getByRole('checkbox', { name: 'Embed in JPEG' }).isChecked(), 'sidecar', await tool(page, 'export.metadata').getByRole('checkbox', { name: 'XMP sidecar' }).isChecked());
  e.dump();
});

test('r3 navigator and grid', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, ['couple-ceremony.jpg']);
  await expect(page.locator('img[alt="Edited photo"]')).toBeVisible({ timeout: 30_000 });
  await gotoTabR3(page, 'Refine');
  await openTool(page, 'refine.navigator');
  const nav = tool(page, 'refine.navigator').getByRole('button', { name: /click to move/ });
  console.log('OBS navigator img', await nav.locator('img').count(), 'natural', await nav.locator('img').evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`));
  const rect = async () => ((await nav.locator('span[aria-hidden="true"]').count()) === 0 ? 'none' : nav.locator('span[aria-hidden="true"]').evaluate((s: HTMLElement) => `${s.style.left},${s.style.top},${s.style.width},${s.style.height}`));
  console.log('OBS rect at fit', await rect());
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+Equal');
  await page.keyboard.press('Meta+Equal');
  await page.waitForTimeout(500);
  const r1 = await rect();
  console.log('OBS rect after zoom x2', r1);
  expect.soft(r1).not.toBe('none');
  const box = await nav.boundingBox();
  if (box) await page.mouse.click(box.x + box.width * 0.9, box.y + box.height * 0.85);
  await page.waitForTimeout(500);
  const r2 = await rect();
  console.log('OBS rect after navigator click bottom-right', r2);
  expect.soft(r2).not.toBe(r1);
  if (box) await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.1);
  await page.waitForTimeout(500);
  console.log('OBS rect after navigator click top-left', await rect());
  await page.screenshot({ path: r3shot('navigator') });
  // navigator click while fitted
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+0');
  await page.waitForTimeout(300);
  console.log('OBS rect after fit', await rect());
  if (box) await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.waitForTimeout(500);
  console.log('OBS rect after click when fitted', await rect());

  // grid
  await gotoTabR3(page, 'Shape');
  await openTool(page, 'shape.grid');
  const gt = tool(page, 'shape.grid');
  const lines = () =>
    page.locator('.pg-viewer').evaluate((v) => {
      const d = [...v.querySelectorAll('div.pointer-events-none[aria-hidden="true"]')].find((x) => x.querySelector(':scope > span.h-px'));
      return d ? d.querySelectorAll(':scope > span').length : 0;
    });
  console.log('OBS grid lines off', await lines());
  const counts: Record<string, number> = {};
  for (const t of ['Thirds', 'Golden', '4×4', '8×8']) {
    await gt.getByRole('group', { name: 'Grid type' }).getByRole('button', { name: t }).click();
    await page.waitForTimeout(150);
    counts[t] = await lines();
  }
  console.log('OBS grid lines per type', JSON.stringify(counts));
  expect.soft(counts).toEqual({ Thirds: 4, Golden: 4, '4×4': 6, '8×8': 14 });
  await page.screenshot({ path: r3shot('grid-8x8') });
  await gt.getByRole('group', { name: 'Show grid' }).getByRole('button', { name: 'Off' }).click();
  await page.waitForTimeout(150);
  console.log('OBS grid lines after Off', await lines());
  e.dump();
});
