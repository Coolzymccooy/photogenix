/** Release 4 assisted review: faces, focus zoom to the eyes, blur and exposure issues, best of group, Pick best. */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { collectErrors, dropFiles, openFresh, r3shot } from './r3-helpers';

/** Drops the bride portrait plus blurred and over-brightened copies made in the page with canvas filters. */
async function dropVariants(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const src = await createImageBitmap(await (await fetch('/design/prototype/assets/portrait-bride.jpg')).blob());
    const variant = async (name: string, filter: string) => {
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const ctx = c.getContext('2d')!;
      ctx.filter = filter;
      ctx.drawImage(src, 0, 0);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.92));
      return new File([blob], name, { type: 'image/jpeg' });
    };
    const dt = new DataTransfer();
    for (const f of [await variant('bride-sharp.jpg', 'none'), await variant('bride-blurred.jpg', 'blur(8px)'), await variant('bride-bright.jpg', 'brightness(3)')]) {
      dt.items.add(f);
    }
    const target = document.querySelector('.pg-shell')!;
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
}

const label = (page: Page, name: string) => page.locator(`.pg-cull-cell[aria-label^="${name}"]`).getAttribute('aria-label');
const footer = (page: Page) => page.locator('.pg-cull-loupe .pg-viewer-bar').innerText().then((t) => t.replace(/\n/g, ' | '));

test('r4 assisted review: faces, issues, best of group, pick best, focus on the eyes', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropVariants(page);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });

  await page.getByRole('button', { name: /^Cull/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await expect(dlg.getByText(/^Analysing/)).toHaveCount(0, { timeout: 30_000 });

  // One group: the sharp original is best; the blurred copy has a soft face; the bright copy is too bright.
  await expect(dlg.locator('.pg-cull-group')).toHaveCount(1);
  expect(await label(page, 'bride-sharp')).toContain('best in group');
  expect(await label(page, 'bride-blurred')).toContain('face soft');
  expect(await label(page, 'bride-bright')).toContain('too bright');

  await dlg.locator('.pg-cull-cell[aria-label^="bride-sharp"]').click();
  expect(await footer(page)).toContain('1 face');

  // Focus zoom goes to the eyes, with the face outlined.
  await page.keyboard.press('f');
  await expect(dlg.getByTestId('cull-loupe')).toHaveAttribute('data-focus', 'face');
  await expect(dlg.locator('.pg-cull-facebox')).toHaveCount(1);
  await page.screenshot({ path: r3shot('r4-focus-face').replace('.png', '.jpg'), type: 'jpeg', quality: 70 });
  await page.keyboard.press('f');
  await expect(dlg.locator('.pg-cull-facebox')).toHaveCount(0);

  // The issues view shows only the photos with problems, and moves the current photo onto one of them.
  await dlg.locator('.pg-cull-cell[aria-label^="bride-sharp"]').click();
  await dlg.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Issues 2$/ }).click();
  await expect(dlg.locator('.pg-cull-cell')).toHaveCount(2);
  await expect(dlg.locator('.pg-cull-cell.is-selected')).toHaveCount(1);
  expect(await footer(page)).not.toContain('bride-sharp');
  await dlg.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'All' }).click();

  // Pick best flags the best of each group only.
  await dlg.getByRole('button', { name: 'Pick best 1' }).click();
  await expect(dlg.getByLabel('Cull counts')).toContainText('1 picks');
  await expect(dlg.locator('.pg-cull-cell[aria-label^="bride-sharp"] [aria-label="Pick"]')).toHaveCount(1);

  // Pick best never overturns a reject: with every photo rejected there is nothing to pick.
  for (const name of ['bride-sharp', 'bride-blurred', 'bride-bright']) {
    await dlg.locator(`.pg-cull-cell[aria-label^="${name}"]`).click();
    if (name === 'bride-sharp') await page.keyboard.press('u');
    await page.keyboard.press('x');
  }
  await expect(dlg.getByLabel('Cull counts')).toContainText('0 picks · 3 rejects');
  await expect(dlg.getByRole('button', { name: 'Pick best 0' })).toBeDisabled();
  await expect(dlg.locator('.pg-cull-badge')).toHaveCount(0);

  e.dump();
  expect(e.errs.filter((x) => !x.includes('XNNPACK'))).toEqual([]);
});

test('r4 assisted review: a portrait with shut eyes is flagged, its open-eyed twin is not', async ({ page }, info) => {
  const e = collectErrors(page, info);
  const closed = readFileSync(path.resolve(__dirname, '../fixtures/glasses-eyes-closed.jpg')).toString('base64');
  await openFresh(page);
  await dropFiles(page, [
    { name: 'glasses-open.jpg', asset: 'portrait-glasses.jpg' },
    { name: 'glasses-shut.jpg', base64: closed },
  ]);
  await expect(page.locator('.pg-cell')).toHaveCount(2, { timeout: 30_000 });

  await page.getByRole('button', { name: /^Cull/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await expect(dlg.getByText(/^Analysing/)).toHaveCount(0, { timeout: 30_000 });

  expect(await label(page, 'glasses-shut')).toContain('eyes closed');
  expect(await label(page, 'glasses-open')).not.toContain('eyes closed');
  await dlg.locator('.pg-cull-cell[aria-label^="glasses-shut"]').click();
  expect(await footer(page)).toContain('Eyes closed');
  await page.screenshot({ path: r3shot('r4-eyes-closed').replace('.png', '.jpg'), type: 'jpeg', quality: 70 });

  e.dump();
  expect(e.errs.filter((x) => !x.includes('XNNPACK'))).toEqual([]);
});
