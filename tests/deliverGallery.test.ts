import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import {
  accessHash,
  buildGalleryHtml,
  escapeHtml,
  galleryFiles,
  orderFileName,
  safeName,
  scriptJson,
  validateOptions,
  type GalleryPage,
} from '../services/deliver/gallery';
import { freeName } from '../services/deliver/targets';
import { fitWithin } from '../services/deliver/render';
import galleryJs from '../services/deliver/template/gallery.client.js?raw';

const page: GalleryPage = {
  id: 'gal-1',
  title: 'Ada & Tom <b>"2026"</b>',
  client: `O'Neil </script><script>alert(1)</script>`,
  expires: '2027-01-31',
  replyEmail: 'hello@example.com',
  accessCode: '',
  photos: [
    { id: 'p0001', name: 'IMG_1 <img src=x onerror=alert(2)>', width: 2048, height: 1365 },
    { id: 'p0002', name: 'IMG_2', width: 1365, height: 2048 },
  ],
  prices: { currency: 'GBP', products: [{ id: 'a', size: 'A4 <i>', finish: 'Lustre', price: 1500 }] },
};

const data = (html: string) => {
  const m = /<script type="application\/json" id="gallery-data">([\s\S]*?)<\/script>/.exec(html);
  return JSON.parse(m?.[1] ?? 'null') as Record<string, never> & { photos: { src: string; thumb: string; name: string }[]; codeHash: string };
};

describe('gallery HTML', () => {
  it('escapes everything people typed', () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    const html = buildGalleryHtml(page);
    expect(html).not.toContain('<b>"2026"');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<i>');
    expect(html).toContain('Ada &amp; Tom &lt;b&gt;');
  });

  it('keeps the same text readable inside the page data', () => {
    const d = data(buildGalleryHtml(page));
    expect(d.client).toBe(page.client);
    expect(d.photos[0].name).toBe(page.photos[0].name);
    expect(scriptJson({ a: '</script>\u2028&' })).not.toMatch(/[<>&\u2028]/);
    expect(JSON.parse(scriptJson({ a: '</script>\u2028&' }))).toEqual({ a: '</script>\u2028&' });
  });

  it('a title with replacement patterns is kept literally', () => {
    expect(buildGalleryHtml({ ...page, title: "$& $' $1" })).toContain('<h1>$&amp; $&#39; $1</h1>');
  });

  it('makes no external requests', () => {
    const html = buildGalleryHtml(page);
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/(src|href)="\/\//);
    expect(html).not.toMatch(/@import|url\(/);
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('unsafe');
    expect(csp).toContain("form-action 'none'");
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce).toMatch(/^[A-Za-z0-9]{16,}$/);
    expect(html).toContain(`<script nonce="${nonce}">`);
  });

  it('has no inline handlers or style attributes, which its own policy would block', () => {
    const html = buildGalleryHtml(page);
    expect(html.replace(/<script[\s\S]*?<\/script>/g, '')).not.toMatch(/\son\w+=|\sstyle=/);
  });

  it('its script parses, never writes HTML, and cannot end its own tag', () => {
    expect(() => new vm.Script(galleryJs)).not.toThrow();
    expect(galleryJs).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
    expect(galleryJs).not.toMatch(/<\/script|<!--/i);
    expect(galleryJs).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
  });

  it('asks search engines to stay away and leaks no referrer', () => {
    const html = buildGalleryHtml(page);
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    expect(html).toContain('<html lang="en-GB">');
  });

  it('uses the Gallery Paper tokens', () => {
    const html = buildGalleryHtml(page);
    ['--cg-ground: #FAFAFA', '--cg-surface: #FFFFFF', '--cg-text: #141414', '--cg-accent: #146E78', '--cg-hairline-strong: #8A8A8A'].forEach((t) => expect(html).toContain(t));
  });

  it('never stores the access code itself', () => {
    const html = buildGalleryHtml({ ...page, accessCode: 'swordfish' });
    expect(html).not.toContain('swordfish');
    expect(data(html).codeHash).toBe(accessHash('gal-1', 'swordfish'));
    expect(accessHash('gal-1', 'swordfish')).not.toBe(accessHash('gal-2', 'swordfish'));
    expect(data(buildGalleryHtml(page)).codeHash).toBe('');
  });

  it('the page computes the same access hash', () => {
    const fn = /function accessHash[\s\S]*?\n {2}\}/.exec(galleryJs)?.[0] ?? '';
    const inPage = vm.runInNewContext(`${fn}; accessHash('gal-1', 'Ọlá 2026')`) as string;
    expect(inPage).toBe(accessHash('gal-1', 'Ọlá 2026'));
  });
});

describe('gallery files', () => {
  it('lists one page, and a photo and thumbnail for each picture the page names', () => {
    const files = galleryFiles(page).map((f) => f.path);
    expect(files).toEqual(['index.html', 'photos/0001.jpg', 'thumbs/0001.jpg', 'photos/0002.jpg', 'thumbs/0002.jpg']);
    const d = data(buildGalleryHtml(page));
    d.photos.forEach((p) => {
      expect(files).toContain(p.src);
      expect(files).toContain(p.thumb);
    });
  });

  it('makes safe folder and file names from any title', () => {
    expect(safeName('Ada & Tom / 2026')).toBe('Ada-Tom-2026');
    expect(safeName('../../etc/passwd')).toBe('etc-passwd');
    expect(safeName('Ọmọ́wùnmí')).toBe('Ọmọ́wùnmí'.normalize('NFC'));
    expect(safeName('CON')).toBe('CON-');
    expect(safeName('???')).toBe('gallery');
    expect(safeName('x'.repeat(300)).length).toBeLessThanOrEqual(80);
  });

  it('names ordered files by order line', () => {
    expect(orderFileName(1, 'IMG_1234.CR3', { size: '8 × 10 in', finish: 'Lustre' }, 2)).toBe('01_IMG_1234_8-x-10-in_Lustre_x2.jpg');
    expect(orderFileName(12, 'a/b:c.jpg', { size: 'A4', finish: '' }, 1)).toBe('12_a-b-c_A4_x1.jpg');
  });
});

describe('gallery options', () => {
  const ok = { title: 'Wedding', client: 'Ada', expires: '', replyEmail: '', photos: 3 };
  it('needs photos and a title', () => {
    expect(validateOptions(ok, '2026-12-10')).toBeNull();
    expect(validateOptions({ ...ok, photos: 0 }, '2026-12-10')).toBe('Choose some photos');
    expect(validateOptions({ ...ok, title: '  ' }, '2026-12-10')).toBe('Add a title');
  });
  it('refuses a past expiry and a bad email', () => {
    expect(validateOptions({ ...ok, expires: '2026-12-09' }, '2026-12-10')).toBe('Expiry is past');
    expect(validateOptions({ ...ok, expires: '2026-12-10' }, '2026-12-10')).toBeNull();
    expect(validateOptions({ ...ok, replyEmail: 'a@b?cc=c@d.e' }, '2026-12-10')).toBe('Check the email');
    expect(validateOptions({ ...ok, replyEmail: 'a@b.co' }, '2026-12-10')).toBeNull();
  });
});

describe('export targets', () => {
  it('never reuses a folder that is already there', async () => {
    const taken = new Set(['Wedding', 'Wedding-2']);
    expect(await freeName('Wedding', async (n) => taken.has(n))).toBe('Wedding-3');
    expect(await freeName('Party', async (n) => taken.has(n))).toBe('Party');
  });

  it('fits photos inside the web size without enlarging', () => {
    expect(fitWithin(6000, 4000, 2048)).toEqual({ width: 2048, height: 1365 });
    expect(fitWithin(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(10000, 2, 2048)).toEqual({ width: 2048, height: 1 });
  });
});
