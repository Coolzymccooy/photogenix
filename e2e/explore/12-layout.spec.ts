import { test, expect } from '@playwright/test';
import { openApp, importPhotos, watch, shot, gotoTab } from './helpers';

for (const [w, h] of [[1440, 900], [1920, 1080], [1280, 800]] as const) {
  test(`layout ${w}x${h}`, async ({ page }, info) => {
    await page.setViewportSize({ width: w, height: h });
    watch(page, info);
    await openApp(page);
    await importPhotos(page);
    await gotoTab(page, 'Adjust');
    await page.waitForTimeout(1500);
    const m = await page.evaluate(() => {
      const r = (s: string) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };
      const overflow: string[] = [];
      document.querySelectorAll('.pg-toolbar *, .pg-viewer-bar *, .pg-browser-head *, .pg-tabs *').forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.width && (b.right > innerWidth + 0.5 || b.left < -0.5)) overflow.push(`${el.tagName} ${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)} right=${Math.round(b.right)}`);
      });
      const clipped: string[] = [];
      document.querySelectorAll('.pg-toolbar, .pg-viewer-bar, .pg-browser-head').forEach((el) => {
        if ((el as HTMLElement).scrollWidth > (el as HTMLElement).clientWidth + 1) clipped.push(`${el.className} scrollW=${(el as HTMLElement).scrollWidth} clientW=${(el as HTMLElement).clientWidth}`);
      });
      return {
        doc: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight },
        toolbar: r('.pg-toolbar'), panel: r('.pg-panel'), viewer: r('.pg-viewer'), stage: r('.pg-viewer-stage'), browser: r('.pg-browser'),
        cursor: r('.pg-cursor-tools'), overflow: overflow.slice(0, 15), clipped,
      };
    });
    const ratio = m.stage ? (m.stage.w * m.stage.h) / (w * h) : 0;
    console.log(`OBS layout ${w}x${h}`, JSON.stringify(m), 'stage/window', ratio.toFixed(3));
    await page.screenshot({ path: shot(`12-layout-${w}x${h}`) });
    expect.soft(m.doc.sw, 'no horizontal page scroll').toBeLessThanOrEqual(w);
    expect.soft(m.overflow, 'nothing off-screen').toEqual([]);
  });
}
