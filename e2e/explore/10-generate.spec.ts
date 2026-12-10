import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab } from './helpers';

test('generate tab: rows select and cloud fails gracefully', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  await gotoTab(page, 'Generate');
  const rows = page.locator('[data-tool-id="generate.tools"] button[aria-pressed]');
  const labels = await rows.allInnerTexts();
  console.log('OBS generate rows', labels.map((l) => l.replace(/\n/g, ' ')));
  await page.screenshot({ path: shot('10-generate') });
  // pick a row that is Cloud and has no input/preset requirement
  let chosen = -1;
  for (let i = 0; i < Math.min(await rows.count(), 40); i++) {
    const r = rows.nth(i);
    if (!(await r.innerText()).includes('Cloud')) continue;
    await r.click();
    await expect.soft(r).toHaveAttribute('aria-pressed', 'true');
    const opts = page.getByTestId('generate-options');
    const apply = opts.getByRole('button', { name: /Apply/ });
    if ((await apply.count()) && (await apply.isEnabled())) { chosen = i; break; }
  }
  console.log('OBS chosen cloud tool', chosen >= 0 ? labels[chosen] : 'none enabled');
  if (chosen >= 0) {
    await page.screenshot({ path: shot('10-generate-selected') });
    await page.getByTestId('generate-options').getByRole('button', { name: /Apply/ }).click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: shot('10-generate-working') });
    // wait up to 60s for a result or error
    const start = Date.now();
    let alerts: string[] = [];
    await page.waitForTimeout(3000);
    console.log('OBS 3s after Apply: busy', await page.locator('.pg-viewer-stage [role="status"]').allInnerTexts(), 'alerts', await page.locator('[role="alert"]').allInnerTexts());
    while (Date.now() - start < 60000) {
      alerts = await page.locator('[role="alert"]').allInnerTexts();
      const busy = await page.locator('.pg-viewer-stage [role="status"]').count();
      if (alerts.length || !busy) break;
      await page.waitForTimeout(1000);
    }
    console.log('OBS cloud result alerts', alerts, 'secs', (Date.now() - start) / 1000, 'variants', await page.locator('.pg-cell-badge').allInnerTexts());
    await page.screenshot({ path: shot('10-generate-result') });
    expect.soft(await page.locator('.pg-shell').isVisible(), 'no crash').toBe(true);
    for (const a of alerts) expect.soft(a.split(/\s+/).length, `short error: ${a}`).toBeLessThan(16);
  }
  // Heal row: coordinate based
  const heal = rows.filter({ hasText: 'Click' }).first();
  if (await heal.count()) {
    await heal.click();
    console.log('OBS heal active cursor', await page.locator('[data-cursor-tool][aria-pressed="true"]').getAttribute('data-cursor-tool'));
  }
  // a local tool
  const local = rows.filter({ hasText: 'Local' }).first();
  if (await local.count()) {
    await local.click();
    const ap = page.getByTestId('generate-options').getByRole('button', { name: /Apply/ });
    console.log('OBS local tool', await local.innerText(), 'apply enabled', (await ap.count()) ? await ap.isEnabled() : 'no button');
  }
});
