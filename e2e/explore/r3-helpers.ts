/** Release 3 (library and cull) exploratory helpers. Test-only code. */
import { expect, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';

export const R3_SHOTS = path.resolve(__dirname, '../../design/screens/shell-v2/e2e');
export const r3shot = (name: string) => path.join(R3_SHOTS, `r3-${name}.png`);

export interface DropFile {
  name: string;
  /** Fetch a sample photo from /design/prototype/assets/<asset>. */
  asset?: string;
  text?: string;
  base64?: string;
  type?: string;
}

/** Collects console errors and page errors; call `dump()` at the end to print them. */
export function collectErrors(page: Page, info: TestInfo) {
  const errs: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(`console.error: ${m.text().slice(0, 300)}`);
  });
  page.on('pageerror', (e) => errs.push(`pageerror: ${e.message.slice(0, 300)}`));
  return {
    errs,
    dump: () => console.log(`OBS [${info.title}] errors (${errs.length}):\n  ${errs.join('\n  ')}`),
  };
}

export async function openFresh(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.pg-shell')).toBeVisible({ timeout: 30_000 });
}

/** Drops files onto the shell as a real DataTransfer drop. */
export async function dropFiles(page: Page, files: readonly DropFile[]): Promise<void> {
  await page.evaluate(async (fs) => {
    const dt = new DataTransfer();
    for (const f of fs) {
      let blob: Blob;
      if (f.asset) blob = await (await fetch(`/design/prototype/assets/${f.asset}`)).blob();
      else if (f.base64) blob = new Blob([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))]);
      else blob = new Blob([f.text ?? '']);
      dt.items.add(new File([blob], f.name, { type: f.type ?? (f.name.endsWith('.xmp') ? '' : 'image/jpeg') }));
    }
    const target = document.querySelector('.pg-shell')!;
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, files as DropFile[]);
}

export async function dropPhotos(page: Page, names: readonly string[], assetFor: (n: string) => string = (n) => n): Promise<void> {
  await dropFiles(page, names.map((n) => ({ name: n, asset: assetFor(n) })));
}

export const cellNames = (page: Page) => page.locator('.pg-cell-name').evaluateAll((els) => els.map((e) => (e as HTMLElement).title || e.textContent || ''));
export const cell = (page: Page, fileName: string) => page.locator(`.pg-cell:has(.pg-cell-name[title="${fileName}"])`);
export const ratings = (page: Page) =>
  page.locator('.pg-cell').evaluateAll((els) =>
    els.map((e) => `${(e.querySelector('.pg-cell-name') as HTMLElement)?.title}:${e.querySelector('.pg-stars')?.getAttribute('aria-valuenow')}`),
  );

export async function selectCell(page: Page, fileName: string, multi = false): Promise<void> {
  await cell(page, fileName).locator('button.pg-cell-thumb').click({ modifiers: multi ? ['Meta'] : [] });
}

export async function gotoTabR3(page: Page, label: string): Promise<void> {
  await page.getByRole('tab', { name: label, exact: true }).click();
  await expect(page.locator('.pg-panel-title > span').first()).toHaveText(label);
}

export async function openTool(page: Page, toolId: string): Promise<void> {
  const toggle = page.locator(`[data-tool-id="${toolId}"] .pg-tool-toggle`);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

export const tool = (page: Page, toolId: string) => page.locator(`[data-tool-id="${toolId}"]`);

/** Reads the current React-visible item state via the DOM of the browser list. */
export async function browserHead(page: Page): Promise<string> {
  return (await page.locator('.pg-browser-head').innerText()).replace(/\s+/g, ' ').trim();
}

/* ---------------- EXIF builder ---------------- */

type Entry = { tag: number; type: number; count: number; data: Buffer };
const ascii = (tag: number, s: string): Entry => {
  const b = Buffer.from(s + '\0', 'latin1');
  return { tag, type: 2, count: b.length, data: b };
};
const short = (tag: number, v: number): Entry => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(v);
  return { tag, type: 3, count: 1, data: b };
};
const long = (tag: number, v: number): Entry => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return { tag, type: 4, count: 1, data: b };
};
const rational = (tag: number, n: number, d: number): Entry => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(n);
  b.writeUInt32LE(d, 4);
  return { tag, type: 5, count: 1, data: b };
};

function writeIfd(entries: Entry[], start: number): Buffer {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const head = Buffer.alloc(2 + sorted.length * 12 + 4);
  head.writeUInt16LE(sorted.length);
  let dataOff = start + head.length;
  const datas: Buffer[] = [];
  sorted.forEach((e, i) => {
    const o = 2 + i * 12;
    head.writeUInt16LE(e.tag, o);
    head.writeUInt16LE(e.type, o + 2);
    head.writeUInt32LE(e.count, o + 4);
    if (e.data.length <= 4) e.data.copy(head, o + 8);
    else {
      head.writeUInt32LE(dataOff, o + 8);
      const padded = e.data.length % 2 ? Buffer.concat([e.data, Buffer.alloc(1)]) : e.data;
      datas.push(padded);
      dataOff += padded.length;
    }
  });
  return Buffer.concat([head, ...datas]);
}

export interface ExifSpec {
  make: string;
  model: string;
  lens: string;
  iso: number;
  fNumber: number;
  exposureDen: number;
  focal: number;
  dateTime: string; // "2026:06:20 14:03:05"
}

export function buildExifTiff(s: ExifSpec): Buffer {
  const exifEntries = [
    rational(0x829a, 1, s.exposureDen),
    rational(0x829d, Math.round(s.fNumber * 10), 10),
    short(0x8827, s.iso),
    ascii(0x9003, s.dateTime),
    rational(0x920a, s.focal, 1),
    ascii(0xa434, s.lens),
  ];
  // IFD0 size is needed for the Exif pointer; compute with a placeholder first.
  const ifd0Entries = (ptr: number) => [ascii(0x010f, s.make), ascii(0x0110, s.model), long(0x8769, ptr)];
  const probe = writeIfd(ifd0Entries(0), 8);
  const exifStart = 8 + probe.length;
  const ifd0 = writeIfd(ifd0Entries(exifStart), 8);
  const exif = writeIfd(exifEntries, exifStart);
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
  return Buffer.concat([header, ifd0, exif]);
}

/** Inserts an Exif APP1 after SOI (and after APP0 when present). */
export function withExif(jpeg: Buffer, s: ExifSpec): Buffer {
  const tiff = buildExifTiff(s);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const seg = Buffer.alloc(4);
  seg.writeUInt16BE(0xffe1);
  seg.writeUInt16BE(payload.length + 2, 2);
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + jpeg.readUInt16BE(4);
  return Buffer.concat([jpeg.subarray(0, at), seg, payload, jpeg.subarray(at)]);
}

/* ---------------- design checks ---------------- */

export async function designScan(page: Page, rootSelector: string, insideDialogOk: boolean) {
  return page.evaluate(
    ({ rootSelector, insideDialogOk }) => {
      const root = document.querySelector(rootSelector);
      if (!root) return { small: ['root missing'], targets: [], words: [] };
      const small: string[] = [];
      const words: string[] = [];
      root.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const texts = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => (n.textContent ?? '').trim()).filter(Boolean);
        if (!texts.length) return;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 11) small.push(`${texts.join(' ').slice(0, 30)} (${fs}px)`);
        if (!insideDialogOk && el.closest('[role="dialog"], .pg-cell-name, .pg-viewer-bar.is-bottom')) return;
        texts.filter((t) => t.split(/\s+/).length > 4).forEach((t) => words.push(t.slice(0, 70)));
      });
      const targets = [...root.querySelectorAll('button, [role="slider"], [role="tab"], [role="button"], input, select')]
        .filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (b as HTMLInputElement).type !== 'hidden';
        })
        .flatMap((b) => {
          const r = b.getBoundingClientRect();
          const id = b.id;
          const labelled = id ? document.querySelector(`label[for="${id}"]`)?.textContent : undefined;
          const name = b.getAttribute('aria-label') || labelled || (b.closest('label')?.textContent ?? '').trim() || (b.textContent ?? '').trim() || b.getAttribute('title');
          const issues: string[] = [];
          if (!name) issues.push('unnamed');
          if (r.width < 24 || r.height < 24) issues.push(`${Math.round(r.width)}x${Math.round(r.height)}`);
          return issues.length ? [`${b.tagName.toLowerCase()} "${(name || b.outerHTML.slice(0, 50)).slice(0, 40)}": ${issues.join(', ')}`] : [];
        });
      return { small: [...new Set(small)], targets: [...new Set(targets)], words: [...new Set(words)] };
    },
    { rootSelector, insideDialogOk },
  );
}
