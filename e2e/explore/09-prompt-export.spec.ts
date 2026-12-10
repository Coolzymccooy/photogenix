import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen } from './helpers';

test('prompt bar and export dialog', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+k');
  const bar = page.getByRole('region', { name: 'Natural-language edit bar' });
  await expect.soft(bar).toBeVisible();
  const input = page.getByRole('textbox', { name: 'Describe slider edit' });
  const focused = await input.evaluate((e) => e === document.activeElement);
  console.log('OBS prompt input focused on open', focused);
  await page.screenshot({ path: shot('09-prompt-open') });
  await input.fill('warmer by 400K, lift shadows, slight vignette');
  await page.waitForTimeout(300);
  console.log('OBS prompt bar text', (await bar.innerText()).replace(/\n/g, ' | ').slice(0, 400));
  await input.press('Enter');
  await page.waitForTimeout(500);
  console.log('OBS after prompt Enter, bar visible', await bar.isVisible(), 'tab', await page.locator('.pg-panel-title > span').first().innerText());
  await ensureOpen(page, 'adjust.white-balance');
  console.log('OBS kelvin after prompt', await page.locator('[data-param-id="adjust.white_balance.kelvin"] input[type="text"]').inputValue());
  await ensureOpen(page, 'adjust.hdr');
  console.log('OBS shadow after prompt', await page.locator('[data-param-id="adjust.hdr.shadow"] input[type="text"]').inputValue());
  if (!(await bar.isVisible())) await page.keyboard.press('Meta+k');
  if (await bar.isVisible()) {
    await input.focus();
    await page.keyboard.press('Escape');
    await expect.soft(bar).toBeHidden();
  }
  // Esc when focus is NOT in input
  await page.keyboard.press('Meta+k');
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Escape');
  console.log('OBS prompt visible after Esc with focus outside input', await bar.isVisible());
  if (await bar.isVisible()) await page.keyboard.press('Meta+k');

  // Export
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Meta+e');
  const dialog = page.getByRole('dialog');
  await page.waitForTimeout(500);
  const dlgCount = await dialog.count();
  console.log('OBS export dialogs', dlgCount);
  const anyModal = page.locator('text=/Export/i').first();
  await page.screenshot({ path: shot('09-export-open') });
  const txt = dlgCount ? await dialog.first().innerText() : await page.locator('body').innerText();
  console.log('OBS export text', txt.replace(/\n/g, ' | ').slice(0, 600));
  void anyModal;
  // try exporting with download
  const btn = page.getByRole('button', { name: /^(Export|Download|Export 1|Export selected)/i }).last();
  const dlP = page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  if (await btn.isVisible().catch(() => false)) {
    console.log('OBS clicking', await btn.innerText());
    await btn.click().catch((e) => console.log('OBS click fail', e.message));
  }
  const dl = await dlP;
  console.log('OBS download', dl ? dl.suggestedFilename() : 'none');
  await page.screenshot({ path: shot('09-export-after') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  console.log('OBS export open after Esc', dlgCount ? await dialog.first().isVisible() : 'n/a');
  await expect.soft(dialog).toHaveCount(0);
});
