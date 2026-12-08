import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { openApp, importPhotos, watch, shot, gotoTab } from './helpers';

async function axe(page: Page, label: string, include?: string) {
  let b = new AxeBuilder({ page });
  if (include) b = b.include(include);
  const r = await b.analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  console.log(`OBS axe ${label}: ${r.violations.length} violations, serious/critical ${bad.length}`);
  for (const v of r.violations) console.log(`OBS   [${v.impact}] ${v.id} (${v.nodes.length}): ${v.help} e.g. ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' ; ')}`);
  return bad;
}

async function audit(page: Page, label: string) {
  return page.evaluate((label) => {
    const vis = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
    };
    const small: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const t = n.textContent?.trim();
      if (!t) continue;
      const el = n.parentElement!;
      if (!vis(el)) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 11) small.push(`${fs}px "${t.slice(0, 30)}" <${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 40)}">`);
    }
    const targets: string[] = [];
    const noname: string[] = [];
    document.querySelectorAll('button, [role="button"], [role="tab"], [role="slider"], input, select, a[href], [role="option"]').forEach((el) => {
      if (!vis(el)) return;
      const r = el.getBoundingClientRect();
      const type = (el as HTMLInputElement).type;
      if (r.width < 24 || r.height < 24) targets.push(`${Math.round(r.width)}x${Math.round(r.height)} ${el.tagName.toLowerCase()}${type ? '[' + type + ']' : ''} "${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || '').trim().slice(0, 25)}" .${el.className.toString().split(' ')[0]}`);
      if (el.tagName === 'BUTTON') {
        const name = (el.getAttribute('aria-label') || el.textContent || '').trim() || (el.getAttribute('aria-labelledby') ? 'x' : '');
        if (!name) noname.push(el.outerHTML.slice(0, 120));
      }
    });
    // long strings
    const long: string[] = [];
    document.querySelectorAll('body *').forEach((el) => {
      if (el.closest('[role="dialog"]')) return;
      const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(' ').trim();
      if (own && own.split(/\s+/).length > 4 && vis(el)) long.push(own.slice(0, 80));
    });
    return { label, small: [...new Set(small)], targets: [...new Set(targets)], noname, long: [...new Set(long)] };
  }, label);
}

test('a11y: axe main + surfaces, text size, targets, names, focus', async ({ page }, info) => {
  watch(page, info);
  await openApp(page);
  await importPhotos(page);
  const report: unknown[] = [];
  const mainBad = await axe(page, 'main (Adjust)');
  report.push(await audit(page, 'main-default-tab'));
  for (const t of ['Library', 'Shape', 'Style', 'Adjust', 'Refine', 'Generate', 'Export']) {
    await gotoTab(page, t);
    report.push(await audit(page, `tab-${t}`));
  }
  await gotoTab(page, 'Library');
  await axe(page, 'Library tab');
  await page.getByRole('button', { name: 'Surfaces' }).click();
  const surfBad = await axe(page, 'surfaces dialog', '[role="dialog"]');
  report.push(await audit(page, 'surfaces'));
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  console.log('OBS AUDIT ' + JSON.stringify(report, null, 1));

  // Focus visibility: tab through first 40 stops
  await page.locator('body').click({ position: { x: 5, y: 890 } }).catch(() => undefined);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const stops: string[] = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el || el === document.body) return 'body';
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
      return `${ring ? 'RING' : 'NO-RING'} ${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20)}"`;
    });
    stops.push(s);
    if (i === 10) await page.screenshot({ path: shot('11-focus-stop-10') });
  }
  console.log('OBS focus stops', JSON.stringify(stops));
  const noRing = stops.filter((s) => s.startsWith('NO-RING'));
  console.log('OBS focus without visible ring', noRing.length, 'of', stops.length);
  expect.soft(mainBad.length, 'main serious/critical axe').toBe(0);
  expect.soft(surfBad.length, 'surfaces serious/critical axe').toBe(0);
});
