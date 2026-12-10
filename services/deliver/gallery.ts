/**
 * Client gallery pages: one self-contained index.html (its CSS, script and data inline) plus photos/ and thumbs/.
 * It opens from disk or any web host and asks for nothing from anywhere else: the page's own content security policy
 * refuses every other request. Text people typed is escaped here and only ever set as text by the page's script.
 */
import galleryCss from './template/gallery.css?raw';
import galleryJs from './template/gallery.client.js?raw';
import { priceLabel, type PriceList } from './prices';
import { LIMITS, RESPONSE_FORMAT, RESPONSE_VERSION } from './response';

export interface GalleryPage {
  readonly id: string;
  readonly title: string;
  readonly client: string;
  /** Last day the page shows photos, as YYYY-MM-DD; empty = no end. */
  readonly expires: string;
  readonly replyEmail: string;
  readonly accessCode: string;
  readonly photos: readonly { readonly id: string; readonly name: string; readonly width: number; readonly height: number }[];
  readonly prices: PriceList;
}

const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** JSON that cannot end, or start, a tag inside a <script> element. */
export const scriptJson = (v: unknown): string =>
  JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * Keeps the code itself out of the page source, nothing more: the photos sit next to the page and can be opened
 * without it. Not security, and never described as such. The page has its own copy (template/gallery.client.js).
 */
export function accessHash(galleryId: string, code: string): string {
  const s = `${galleryId}\n${code.trim().normalize('NFC')}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/* ---------- files and names ---------- */

const photoFile = (index: number): string => `${String(index + 1).padStart(4, '0')}.jpg`;
export const photoPath = (index: number): string => `photos/${photoFile(index)}`;
export const thumbPath = (index: number): string => `thumbs/${photoFile(index)}`;
export const galleryPhotoId = (index: number): string => `p${String(index + 1).padStart(4, '0')}`;

/** Every file of a gallery, in the order its photos appear. */
export function galleryFiles(page: Pick<GalleryPage, 'photos'>): readonly { readonly path: string }[] {
  return [{ path: 'index.html' }, ...page.photos.flatMap((_, i) => [{ path: photoPath(i) }, { path: thumbPath(i) }])];
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** A file or folder name that is safe on macOS, Windows and Linux. Letters in any language are kept. */
export function safeName(name: string, fallback = 'gallery'): string {
  const clean = name
    .normalize('NFC')
    .replace(/×/g, 'x')
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  if (!clean) return fallback;
  return RESERVED.test(clean) ? `${clean}-` : clean;
}

export function orderFileName(lineNumber: number, photoName: string, product: { size: string; finish: string }, quantity: number): string {
  const parts = [safeName(photoName.replace(/\.[^.]+$/, ''), 'photo'), safeName(product.size, 'print'), ...(product.finish ? [safeName(product.finish, 'finish')] : [])];
  return `${String(lineNumber).padStart(2, '0')}_${parts.join('_')}_x${quantity}.jpg`;
}

/* ---------- checks before export ---------- */

export interface GalleryOptions {
  readonly title: string;
  readonly expires: string;
  readonly replyEmail: string;
  readonly photos: number;
}

const EMAIL = /^[^\s@<>"'?&,;:/]+@[^\s@<>"'?&,;:/]+\.[^\s@<>"'?&,;:/]+$/;

/** What stops a gallery being made, in a few words; null when it can be. */
export function validateOptions(o: GalleryOptions, today: string): string | null {
  if (o.photos === 0) return 'Choose some photos';
  if (!o.title.trim()) return 'Add a title';
  if (o.expires && o.expires < today) return 'Expiry is past';
  if (o.replyEmail.trim() && !EMAIL.test(o.replyEmail.trim())) return 'Check the email';
  return null;
}

/** Today as YYYY-MM-DD where the photographer is. */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- the page ---------- */

function randomNonce(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function pageData(page: GalleryPage) {
  return {
    format: RESPONSE_FORMAT,
    version: RESPONSE_VERSION,
    id: page.id,
    title: page.title,
    client: page.client,
    expires: page.expires,
    replyEmail: page.replyEmail,
    codeHash: page.accessCode.trim() ? accessHash(page.id, page.accessCode) : '',
    file: `${safeName(page.title)}-choices.json`,
    currency: page.prices.currency,
    products: page.prices.products.map((p) => ({ id: p.id, label: priceLabel(p), price: p.price })),
    photos: page.photos.map((p, i) => ({ id: p.id, name: p.name, src: photoPath(i), thumb: thumbPath(i), width: p.width, height: p.height })),
    limits: LIMITS,
  };
}

const longDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

export function buildGalleryHtml(page: GalleryPage): string {
  const nonce = randomNonce();
  const title = escapeHtml(page.title);
  const meta = [page.client && `For ${escapeHtml(page.client)}`, page.expires && `Open until ${escapeHtml(longDate(page.expires))}`].filter(Boolean).join(' · ');
  // `file:` lets the photos load when the page is opened straight from disk, where some browsers do not count as 'self'.
  const csp = `default-src 'none'; img-src 'self' file:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="format-detection" content="telephone=no">
<title>${title}</title>
<style nonce="${nonce}">
${galleryCss}</style>
</head>
<body>
<header class="head">
<div class="head-text">
<h1>${title}</h1>
${meta ? `<p class="meta">${meta}</p>` : ''}
</div>
<div class="filters" id="filters" role="group" aria-label="Show" hidden>
<button type="button" id="show-all" aria-pressed="true">All</button>
<button type="button" id="show-favourites" aria-pressed="false">Favourites</button>
</div>
</header>
<main id="main">
<noscript><p class="notice">Turn on JavaScript to see these photos.</p></noscript>
</main>
<footer class="bar" id="bar" hidden></footer>
<p class="sr-only" id="live" role="status" aria-live="polite"></p>
<script type="application/json" id="gallery-data">${scriptJson(pageData(page))}</script>
<script nonce="${nonce}">
${galleryJs}</script>
</body>
</html>
`;
}
