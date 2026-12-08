/**
 * Studio design gates (docs/studio-shell-spec.md §10). Run: npm run test:gates
 * Each gate prints its measured number so the report can quote it.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const SAMPLES = ['portrait-bride.jpg', 'couple-ceremony.jpg', 'portrait-glasses.jpg'];
const SHOTS = path.resolve(__dirname, '../../design/screens/shell-v2');
const SIZES = [
  { w: 1440, h: 900 },
  { w: 1920, h: 1080 },
];
const TAB_NAMES = ['Library', 'Tether', 'Shape', 'Style', 'Adjust', 'Retouch', 'Refine', 'Generate', 'Export', 'Deliver'];

async function openWithPhotos(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('.pg-shell');
  await page.evaluate(async (names) => {
    const dt = new DataTransfer();
    for (const n of names) {
      const blob = await (await fetch(`/design/prototype/assets/${n}`)).blob();
      dt.items.add(new File([blob], n, { type: 'image/jpeg' }));
    }
    const shell = document.querySelector('.pg-shell');
    for (const type of ['dragenter', 'dragover', 'drop']) {
      shell?.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, SAMPLES);
  await expect(page.locator('.pg-cell')).toHaveCount(SAMPLES.length);
  await page.waitForSelector('.pg-viewer-stage img[alt="Edited photo"]');
  await page.waitForTimeout(500);
}

async function openTab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).click();
  await expect(page.locator('.pg-panel-title')).toContainText(name);
}

function report(gate: string, value: string): void {
  console.log(`GATE ${gate}: ${value}`);
}

for (const size of SIZES) {
  test.describe(`at ${size.w}×${size.h}`, () => {
    test.use({ viewport: { width: size.w, height: size.h } });

    test('1. no visible text below 11 px on any tab', async ({ page }) => {
      await openWithPhotos(page);
      const offenders: string[] = [];
      for (const tab of TAB_NAMES) {
        await openTab(page, tab);
        const small = await page.evaluate(() => {
          const out: string[] = [];
          document.querySelectorAll('body *').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            const own = [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
            if (!own) return;
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 11) out.push(`${(el.textContent ?? '').trim().slice(0, 24)} (${fs}px)`);
          });
          return out;
        });
        offenders.push(...small.map((s) => `${tab}: ${s}`));
      }
      report('min-text', offenders.length === 0 ? 'none below 11px' : offenders.join('; '));
      expect(offenders).toEqual([]);
    });

    test('2. row pitch and Adjust tab fits without scrolling', async ({ page }) => {
      await openWithPhotos(page);
      await openTab(page, 'Adjust');
      const m = await page.evaluate(() => {
        const heights = (sel: string) => [...document.querySelectorAll(sel)].map((e) => Math.round(e.getBoundingClientRect().height));
        const scroll = document.querySelector('.pg-panel-scroll') as HTMLElement;
        return {
          slider: Math.max(...heights('.pg-slider-row')),
          header: Math.max(...heights('.pg-tool-header')),
          tools: document.querySelectorAll('.pg-tool').length,
          overflow: scroll.scrollHeight - scroll.clientHeight,
        };
      });
      report('rows', `slider ${m.slider}px, header ${m.header}px, Adjust ${m.tools} tools, overflow ${m.overflow}px`);
      expect(m.slider).toBeLessThanOrEqual(24);
      expect(m.header).toBeLessThanOrEqual(24);
      expect(m.tools).toBeGreaterThanOrEqual(15);
      expect(m.overflow).toBeLessThanOrEqual(0);
    });

    test('3. every button is named and at least 24×24', async ({ page }) => {
      await openWithPhotos(page);
      const bad: string[] = [];
      for (const tab of TAB_NAMES) {
        await openTab(page, tab);
        const found = await page.evaluate(() =>
          [...document.querySelectorAll('button, [role="slider"], [role="tab"]')]
            .filter((b) => {
              const r = b.getBoundingClientRect();
              return r.width > 0 && r.height > 0;
            })
            .flatMap((b) => {
              const r = b.getBoundingClientRect();
              const name = b.getAttribute('aria-label') || (b.textContent ?? '').trim();
              const issues: string[] = [];
              if (!name) issues.push('unnamed');
              if (r.width < 24 || r.height < 24) issues.push(`${Math.round(r.width)}×${Math.round(r.height)}`);
              return issues.length ? [`${name || b.outerHTML.slice(0, 40)}: ${issues.join(', ')}`] : [];
            }),
        );
        bad.push(...found.map((f) => `${tab}: ${f}`));
      }
      report('targets', bad.length === 0 ? 'all named, all ≥24×24' : [...new Set(bad)].join('; '));
      expect([...new Set(bad)]).toEqual([]);
    });

    test('4. viewer takes at least 62% of the window', async ({ page }) => {
      await openWithPhotos(page);
      const pct = await page.evaluate(() => {
        const r = document.querySelector('.pg-viewer')!.getBoundingClientRect();
        return Math.round(((r.width * r.height) / (innerWidth * innerHeight)) * 100);
      });
      report('viewer', `${pct}%`);
      expect(pct).toBeGreaterThanOrEqual(62);
    });

    test('5. every catalog tool and registered slider is present', async ({ page }) => {
      await openWithPhotos(page);
      let tools = 0;
      let planned = 0;
      const sliders = new Set<string>();
      for (const tab of TAB_NAMES) {
        await openTab(page, tab);
        // Open every built tool so its sliders render.
        const closed = page.locator('.pg-tool:not(.is-planned):not(.is-open) .pg-tool-toggle');
        while ((await closed.count()) > 0) await closed.first().click();
        const m = await page.evaluate(() => ({
          tools: document.querySelectorAll('.pg-tool').length,
          planned: document.querySelectorAll('.pg-tool.is-planned').length,
          sliders: [...document.querySelectorAll('[data-param-id]')].map((e) => e.getAttribute('data-param-id') ?? ''),
        }));
        tools += m.tools;
        planned += m.planned;
        m.sliders.forEach((s) => sliders.add(s));
      }
      report('catalog', `${tools} tools (${tools - planned} built, ${planned} planned), ${sliders.size} registered sliders`);
      expect(tools).toBeGreaterThanOrEqual(70);
      expect(sliders.size).toBeGreaterThanOrEqual(19);
    });

    test('6. no visible string longer than 4 words outside dialogs', async ({ page }) => {
      await openWithPhotos(page);
      const long: string[] = [];
      for (const tab of TAB_NAMES) {
        await openTab(page, tab);
        const found = await page.evaluate(() => {
          const out: string[] = [];
          document.querySelectorAll('body *').forEach((el) => {
            if (el.closest('[role="dialog"], .pg-cell-name, .pg-viewer-bar.is-bottom, script, style')) return;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return;
            [...el.childNodes]
              .filter((n) => n.nodeType === 3)
              .map((n) => (n.textContent ?? '').trim())
              .filter((t) => t.split(/\s+/).length > 4)
              .forEach((t) => out.push(t.slice(0, 60)));
          });
          return out;
        });
        long.push(...found.map((f) => `${tab}: ${f}`));
      }
      report('text', long.length === 0 ? 'no string over 4 words' : long.join('; '));
      expect(long).toEqual([]);
    });

    test('7. no serious or critical axe violations', async ({ page }) => {
      await openWithPhotos(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      report('axe', serious.length === 0 ? 'no serious/critical' : serious.map((v) => `${v.id} ×${v.nodes.length}`).join(', '));
      expect(serious.map((v) => v.id)).toEqual([]);
    });

    test('8. screenshots of every tab', async ({ page }) => {
      await openWithPhotos(page);
      fs.mkdirSync(SHOTS, { recursive: true });
      for (const tab of TAB_NAMES) {
        await openTab(page, tab);
        await page.screenshot({ path: path.join(SHOTS, `${size.w}-${tab.toLowerCase()}.jpg`), type: 'jpeg', quality: 82 });
      }
      report('screens', `${TAB_NAMES.length} saved to design/screens/shell-v2`);
    });
  });
}
