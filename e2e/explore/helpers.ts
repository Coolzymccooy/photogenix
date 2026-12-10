import { expect, type Page, type TestInfo } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

export const SHOTS = path.resolve(__dirname, '../../design/screens/shell-v2/e2e');
export const ASSETS = ['couple-ceremony.jpg', 'portrait-bride.jpg', 'portrait-glasses.jpg'];
const LOG = path.join(SHOTS, 'console-network.jsonl');

export function shot(name: string): string {
  return path.join(SHOTS, `${name}.png`);
}

/** Records console errors, page errors and failed requests for this test into a JSONL file. */
export function watch(page: Page, info: TestInfo): void {
  const rec = (kind: string, text: string) =>
    fs.appendFileSync(LOG, JSON.stringify({ test: info.title, vp: page.viewportSize(), kind, text: text.slice(0, 400) }) + '\n');
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') rec(`console.${m.type()}`, m.text());
  });
  page.on('pageerror', (e) => rec('pageerror', `${e.message}\n${e.stack ?? ''}`));
  page.on('requestfailed', (r) => rec('requestfailed', `${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) rec('http' + r.status(), `${r.request().method()} ${r.url()}`);
  });
}

export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.pg-shell')).toBeVisible({ timeout: 30_000 });
}

/** Drops the sample photos onto the shell as a real DataTransfer drop. */
export async function importPhotos(page: Page, names: readonly string[] = ASSETS): Promise<void> {
  await page.evaluate(async (files) => {
    const dt = new DataTransfer();
    for (const n of files) {
      const blob = await (await fetch(`/design/prototype/assets/${n}`)).blob();
      dt.items.add(new File([blob], n, { type: 'image/jpeg' }));
    }
    const target = document.querySelector('.pg-shell')!;
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, names as string[]);
  await expect(page.locator('.pg-cell')).toHaveCount(names.length, { timeout: 30_000 });
  await expect(page.locator('img[alt="Edited photo"]')).toBeVisible({ timeout: 30_000 });
}

/** Mean RGB of the displayed edited image (drawn at 64 px). */
export async function imageStats(page: Page): Promise<{ src: string; r: number; g: number; b: number; w: number; h: number; sig: number[] }> {
  return page.evaluate(async () => {
    const img = document.querySelector('img[alt="Edited photo"]') as HTMLImageElement;
    if (!img.complete) await new Promise((r) => img.addEventListener('load', r, { once: true }));
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, 64, 64);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    let r = 0, g = 0, b = 0;
    const sig: number[] = [];
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; sig.push((d[i] + d[i + 1] + d[i + 2]) / 3); }
    const n = d.length / 4;
    return { src: img.src.slice(0, 60), r: r / n, g: g / n, b: b / n, w: img.naturalWidth, h: img.naturalHeight, sig };
  });
}

export async function waitImageChange(page: Page, before: { r: number; g: number; b: number; w: number; h: number; sig: number[] }, ms = 8000) {
  const start = Date.now();
  let now = await imageStats(page);
  while (Date.now() - start < ms) {
    now = await imageStats(page);
    const diff = now.sig.reduce((a, v, i) => a + Math.abs(v - before.sig[i]), 0) / now.sig.length;
    if (diff > 1.0 || now.w !== before.w || now.h !== before.h) return { changed: true, now, diff };
    await page.waitForTimeout(250);
  }
  return { changed: false, now, diff: 0 };
}

export async function gotoTab(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label }).click();
  await expect(page.locator('.pg-panel-title > span').first()).toHaveText(label);
}

export async function ensureOpen(page: Page, toolId: string): Promise<void> {
  const toggle = page.locator(`[data-tool-id="${toolId}"] .pg-tool-toggle`);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

export function valueField(page: Page, label: string) {
  return page.getByRole('textbox', { name: `${label} value`, exact: true });
}

export const cellBtn = (page: Page, i: number) => page.locator('.pg-cell').nth(i).locator('button.pg-cell-thumb');
export const selectedCells = (page: Page) => page.locator('.pg-cell.is-selected');
