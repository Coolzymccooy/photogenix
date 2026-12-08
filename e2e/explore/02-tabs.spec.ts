import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot } from './helpers';

const SPEC: Record<string, string[]> = {
  Library: ['Catalog', 'Folders', 'Collections', 'Filters', 'Metadata', 'Keywords', 'Import', 'Hot folder'],
  Tether: ['Camera', 'Capture settings', 'Focus', 'Live view', 'Next capture', 'Adjustments on capture', 'Overlay', 'Exposure evaluation'],
  Shape: ['Crop', 'Rotation', 'Keystone', 'Lens correction', 'Grid and guides'],
  Style: ['Base characteristics', 'Styles and presets', 'Copy', 'Match look'],
  Adjust: ['Histogram', 'Layers', 'Style brushes', 'White balance', 'Exposure', 'High dynamic range', 'Levels', 'Curve', 'Colour editor', 'Colour balance', 'Black and white', 'Clarity', 'Dehaze', 'Vignetting', 'Auto adjust'],
  Retouch: ['People', 'Face skin', 'Stray hair', 'Eyes', 'Teeth', 'Body skin', 'Skin tone', 'Liquify'],
  Refine: ['Navigator', 'Focus loupe', 'Sharpening', 'Noise reduction', 'Film grain', 'Dust and spots', 'Purple fringing', 'Moiré'],
  Generate: ['Background', 'Object erase', 'Relight', 'Expand', 'Restyle', 'Composite'],
  // Location, naming, format and size are set per recipe inside the Recipes dialog (spec §6, 2026-12-08).
  Export: ['Recipes', 'Watermark', 'Metadata', 'Content credentials', 'Proofing'],
  Deliver: ['Client galleries', 'Find me', 'Favourites', 'Orders and prints'],
};

test('tabs and tools: presence, planned, expand/collapse, alt solo', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  const missing: string[] = [];
  for (const [tab, tools] of Object.entries(SPEC)) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    const panelText = await page.locator('.pg-panel-scroll').innerText();
    for (const t of tools) if (!panelText.toLowerCase().includes(t.toLowerCase())) missing.push(`${tab}: ${t}`);
    const headers = await page.locator('.pg-tool').evaluateAll((els) =>
      els.map((e) => ({ id: e.getAttribute('data-tool-id'), status: e.getAttribute('data-tool-status'), h: (e.querySelector('.pg-tool-header') as HTMLElement).getBoundingClientRect().height })),
    );
    console.log('OBS', tab, headers.length, 'tools; header heights', [...new Set(headers.map((h) => h.h))]);
    // planned cannot open
    const planned = page.locator('.pg-tool[data-tool-status="planned"]');
    const np = await planned.count();
    for (let i = 0; i < np; i++) {
      const p = planned.nth(i);
      await p.locator('.pg-tool-toggle').click({ force: true });
      await expect.soft(p.locator('.pg-tool-body')).toHaveCount(0);
      await expect.soft(p.locator('.pg-tool-state')).toHaveText('Planned');
    }
    await page.screenshot({ path: shot(`02-tab-${tab.toLowerCase()}`) });
  }
  console.log('OBS missing tools vs spec §6:', JSON.stringify(missing));

  // Adjust: expand/collapse + alt solo
  await page.getByRole('tab', { name: 'Adjust' }).click();
  const hdr = page.locator('[data-tool-id="adjust.hdr"] .pg-tool-toggle');
  const exp = page.locator('[data-tool-id="adjust.exposure"] .pg-tool-toggle');
  const hdrState = await hdr.getAttribute('aria-expanded');
  await hdr.click();
  await expect.soft(hdr).toHaveAttribute('aria-expanded', hdrState === 'true' ? 'false' : 'true');
  await hdr.click();
  await expect.soft(hdr).toHaveAttribute('aria-expanded', hdrState ?? 'false');
  await page.locator('[data-tool-id="adjust.clarity"] .pg-tool-toggle').click({ modifiers: ['Alt'] });
  const openIds = await page.locator('.pg-tool.is-open').evaluateAll((e) => e.map((x) => x.getAttribute('data-tool-id')));
  console.log('OBS open after alt-click clarity', openIds);
  expect.soft(openIds).toEqual(['adjust.clarity']);
  await expect.soft(exp).toHaveAttribute('aria-expanded', 'false');
  await page.screenshot({ path: shot('02-adjust-alt-solo') });
  // Collapse all, count visible collapsed tools without scrolling
  await page.locator('[data-tool-id="adjust.clarity"] .pg-tool-toggle').click();
  const fit = await page.evaluate(() => {
    const sc = document.querySelector('.pg-panel-scroll')!.getBoundingClientRect();
    return [...document.querySelectorAll('.pg-tool')].filter((t) => t.getBoundingClientRect().bottom <= sc.bottom + 0.5).length;
  });
  console.log('OBS adjust collapsed tools fully visible at 900 high:', fit);
  // Tab switch keyboard ⌥1..⌥0 (⌘0 is Fit)
  await page.locator('.pg-viewer-bar.is-bottom').click();
  await page.keyboard.press('Alt+Digit3');
  await expect.soft(page.getByRole('tab', { name: 'Shape' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Alt+Digit0');
  await expect.soft(page.getByRole('tab', { name: 'Deliver' })).toHaveAttribute('aria-selected', 'true');
  expect.soft(missing, 'tools missing vs spec').toEqual([]);
});
