import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { collectErrors, openFresh, dropPhotos, gotoTabR3, openTool, tool, selectCell, r3shot, designScan } from './r3-helpers';

const FILES = ['couple-ceremony.jpg', 'portrait-bride.jpg', 'portrait-glasses.jpg'];

test('r3 design: Library tab tools and Cull view; hot folder renders', async ({ page }, info) => {
  const e = collectErrors(page, info);
  await openFresh(page);
  await dropPhotos(page, FILES);
  await expect(page.locator('.pg-cell')).toHaveCount(3, { timeout: 30_000 });
  await page.waitForTimeout(2500);
  await selectCell(page, 'couple-ceremony.jpg');
  await page.keyboard.press('4');
  await gotoTabR3(page, 'Library');
  for (const id of ['library.projects', 'library.folders', 'library.collections', 'library.filters', 'library.keywords', 'library.metadata', 'library.hot-folder']) await openTool(page, id);
  // give it content: keywords, album, smart album requires filter
  await selectCell(page, 'portrait-bride.jpg', true);
  const kw = tool(page, 'library.keywords').getByRole('textbox', { name: 'Add keywords to selected photos' });
  await kw.fill('ceremony, family formals');
  await kw.press('Enter');
  await tool(page, 'library.collections').getByRole('button', { name: 'New album' }).click();
  const an = tool(page, 'library.collections').getByRole('textbox', { name: 'New album from selection' });
  await an.fill('Family');
  await an.press('Enter');
  await page.waitForTimeout(300);

  // Hot folder
  const hf = tool(page, 'library.hot-folder');
  console.log('OBS hot folder text', (await hf.innerText()).replace(/\n/g, ' | '), 'Choose button', await hf.getByRole('button', { name: 'Choose' }).count());

  await page.screenshot({ path: r3shot('design-library'), fullPage: false });
  const panel = await designScan(page, '.pg-panel-scroll', false);
  const browser = await designScan(page, '.pg-browser', false);
  console.log('OBS LIBRARY small text', JSON.stringify(panel.small));
  console.log('OBS LIBRARY targets', JSON.stringify(panel.targets));
  console.log('OBS LIBRARY >4 words', JSON.stringify(panel.words));
  console.log('OBS BROWSER small', JSON.stringify(browser.small), 'targets', JSON.stringify(browser.targets), 'words', JSON.stringify(browser.words));
  // row heights in library tools
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('.pg-panel-scroll .pg-list-row, .pg-panel-scroll .pg-row')].map((r) => `${(r.textContent ?? '').trim().slice(0, 16)}=${Math.round(r.getBoundingClientRect().height)}`),
  );
  console.log('OBS LIBRARY row heights', rows.join(' '));

  const axeLib = await new AxeBuilder({ page }).include('.pg-shell').analyze();
  const seriousLib = axeLib.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  console.log('OBS AXE library', JSON.stringify(seriousLib.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' :: ' + n.failureSummary?.split('\n').slice(1, 2).join(''))})), null, 1));

  // Metadata single photo + multi with "Mixed"
  await selectCell(page, 'couple-ceremony.jpg');
  const metaScan = await designScan(page, '[data-tool-id="library.metadata"]', false);
  console.log('OBS METADATA single', JSON.stringify(metaScan));

  // Cull view
  await page.getByRole('button', { name: /^Cull/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Cull' });
  await expect(dlg).toBeVisible();
  await page.waitForTimeout(1500);
  const cull = await designScan(page, '.pg-cull', true);
  console.log('OBS CULL small', JSON.stringify(cull.small));
  console.log('OBS CULL targets', JSON.stringify(cull.targets));
  const axeCull = await new AxeBuilder({ page }).include('.pg-cull').analyze();
  const seriousCull = axeCull.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  console.log('OBS AXE cull', JSON.stringify(seriousCull.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, nodes: v.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' :: ' + n.failureSummary?.split('\n').slice(1, 2).join(''))})), null, 1));
  console.log('OBS AXE cull all ids', axeCull.violations.map((v) => `${v.id}:${v.impact}`).join(', '));
  await page.screenshot({ path: r3shot('design-cull') });
  // focus visible on cull cells?
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const cs = getComputedStyle(a);
    return `${a.tagName} ${a.getAttribute('aria-label')} outline=${cs.outlineStyle} ${cs.outlineWidth} box=${cs.boxShadow}`;
  });
  console.log('OBS cull focus style', outline);
  e.dump();
});
