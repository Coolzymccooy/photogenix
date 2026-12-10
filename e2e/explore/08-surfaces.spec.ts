import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab, ensureOpen } from './helpers';
import { cellBtn, selectedCells } from './helpers';

test.setTimeout(240_000);
test('control surfaces: learn, absolute, relative, note->rate 3', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await page.getByRole('button', { name: 'Surfaces' }).click();
  const dlg = page.getByRole('dialog', { name: 'Control surfaces' });
  await expect(dlg).toBeVisible();
  await page.screenshot({ path: shot('08-surfaces-open') });
  const exRow = dlg.locator('tr[data-binding-target="adjust.exposure.exposure"]');
  await exRow.getByRole('button', { name: 'Learn' }).click();
  await expect.soft(exRow.getByRole('button', { name: 'Move a control' })).toBeVisible();
  const hasSim = await page.evaluate(() => typeof (window as any).__pgSurface?.simulate);
  console.log('OBS simulate', hasSim);
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 100]));
  await expect.soft(exRow.locator('td').nth(1)).toContainText('CC 16');
  console.log('OBS row after learn', await exRow.innerText());
  console.log('OBS last input', await dlg.getByTestId('surface-last-input').innerText());
  await page.screenshot({ path: shot('08-surfaces-learned') });
  // rate 3 learn with note
  const r3 = dlg.locator('tr[data-binding-target="browser.rate.3"]');
  await r3.scrollIntoViewIfNeeded();
  await r3.getByRole('button', { name: 'Learn' }).click();
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0x90, 40, 127]));
  await expect.soft(r3.locator('td').nth(1)).toContainText('Note 40');
  // Escape closes?
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const stillOpen = await dlg.isVisible();
  console.log('OBS dialog open after Escape', stillOpen);
  expect.soft(stillOpen, 'Esc closes Surfaces dialog (Close button tooltip says Esc)').toBe(false);
  if (stillOpen) await dlg.getByRole('button', { name: 'Close' }).click();
  await gotoTab(page, 'Adjust');
  await ensureOpen(page, 'adjust.exposure');
  const field = page.locator('[data-param-id="adjust.exposure.exposure"] input[type="text"]');
  // absolute moves
  const vals: string[] = [];
  const overlays: (string | null)[] = [];
  for (const v of [127, 0, 64, 90]) {
    await page.evaluate((v) => (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, v]), v);
    await page.waitForTimeout(80);
    overlays.push(await page.locator('.pg-value-overlay').textContent().catch(() => null));
    vals.push(await field.inputValue());
  }
  console.log('OBS absolute CC values', vals, 'overlays', overlays);
  expect.soft(vals[0]).toMatch(/^\+?5/);
  expect.soft(vals[1]).toMatch(/^-5/);
  expect.soft(overlays[3] ?? '').toContain('Exposure');
  await page.screenshot({ path: shot('08-overlay') });
  // relative mode
  await page.getByRole('button', { name: 'Surfaces' }).click();
  await dlg.locator('tr[data-binding-target="adjust.exposure.exposure"]').getByRole('button', { name: 'Rel' }).click();
  await dlg.getByRole('button', { name: 'Close' }).click();
  const r0 = Number(await field.inputValue());
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 3]));
  await page.waitForTimeout(100);
  const r1 = Number(await field.inputValue());
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 126]));
  await page.waitForTimeout(100);
  const r2 = Number(await field.inputValue());
  console.log('OBS relative', r0, '->+3', r1, '->-2', r2);
  expect.soft(r1).toBeCloseTo(r0 + 0.15, 2);
  expect.soft(r2).toBeCloseTo(r1 - 0.1, 2);
  // quick bursts: do rapid relative events accumulate? (stale closure check)
  const q0 = Number(await field.inputValue());
  await page.evaluate(() => { for (let i = 0; i < 10; i++) (window as any).__pgSurface.simulate('X-Touch Mini', [0xb0, 16, 1]); });
  await page.waitForTimeout(300);
  const q1 = Number(await field.inputValue());
  console.log('OBS 10 rapid +1 relative events', q0, '->', q1, '(expected +0.5)');
  expect.soft(q1).toBeCloseTo(q0 + 0.5, 2);
  // note -> rate 3
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0x90, 40, 127]));
  await page.waitForTimeout(150);
  const sel = selectedCells(page).locator('.pg-stars');
  console.log('OBS rating after note', await sel.getAttribute('aria-valuenow'));
  await expect.soft(sel).toHaveAttribute('aria-valuenow', '3');
  // note-off velocity 0 ignored
  await page.evaluate(() => (window as any).__pgSurface.simulate('X-Touch Mini', [0x90, 40, 0]));
  // persistence of bindings after reload
  await page.reload();
  await expect(page.locator('.pg-shell')).toBeVisible();
  await page.getByRole('button', { name: 'Surfaces' }).click();
  console.log('OBS after reload exposure binding', await dlg.locator('tr[data-binding-target="adjust.exposure.exposure"]').innerText());
  console.log('OBS MIDI row', await dlg.locator('.pg-row').first().innerText());
  console.log('OBS items after reload', await page.locator('.pg-cell').count());
});
