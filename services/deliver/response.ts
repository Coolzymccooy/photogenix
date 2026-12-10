/**
 * Client response files: the JSON a client's gallery page saves. They come from outside, so everything is checked
 * against the gallery it claims to answer, unknown fields are refused, and prices always come from our own record.
 */
import type { OrderLine, PriceList } from './prices';

/** Shared with the gallery page, so a page never produces a file the app refuses. */
export const LIMITS = Object.freeze({ fileChars: 1_000_000, name: 120, email: 254, note: 2000, comment: 1000, orderLines: 500, quantity: 99 });
export const RESPONSE_FORMAT = 'photogenix-response';
export const RESPONSE_VERSION = 1;

/** What the app remembers about a gallery it exported. Photo ids in a gallery are its own, never catalog ids. */
export interface GalleryRecord {
  readonly id: string;
  readonly title: string;
  readonly client: string;
  readonly projectId: string;
  readonly createdAt: number;
  readonly expires: string;
  readonly photos: readonly { readonly id: string; readonly itemId: string; readonly name: string }[];
  /** Prices as they were when the gallery was made: later changes never reprice an order. */
  readonly prices: PriceList;
}

export interface ClientResponse {
  readonly format: typeof RESPONSE_FORMAT;
  readonly version: typeof RESPONSE_VERSION;
  readonly galleryId: string;
  readonly responseId: string;
  readonly createdAt: string;
  readonly client: { readonly name: string; readonly email: string; readonly note: string };
  readonly favourites: readonly string[];
  readonly comments: readonly { readonly photo: string; readonly text: string }[];
  readonly order: readonly OrderLine[];
}

export type ResponseError =
  | 'Not a client response'
  | 'Response file too large'
  | 'Made by a newer PhotoGenix'
  | 'From an unknown gallery'
  | 'Damaged response file';

export type ParseResult =
  | { readonly ok: true; readonly response: ClientResponse; readonly gallery: GalleryRecord }
  | { readonly ok: false; readonly error: ResponseError };

class Damaged extends Error {}

type Fields = Record<string, unknown>;

const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An object with exactly these fields. JSON.parse makes "__proto__" an own key, so it is refused here too. */
function fields(v: unknown, keys: readonly string[]): Fields {
  if (!isObject(v)) throw new Damaged();
  const own = Object.keys(v);
  if (own.length !== keys.length || !keys.every((k) => own.includes(k))) throw new Damaged();
  return v;
}

function list(v: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(v) || v.length > max) throw new Damaged();
  return v;
}

// Control characters (except tab and newline) and the invisible characters that reorder text on screen.
const UNSAFE_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length > max) throw new Damaged();
  return v.replace(UNSAFE_CHARS, '').trim();
}

const line = (v: unknown, max: number): string => text(v, max).replace(/\s+/g, ' ');

function oneOf(v: unknown, allowed: ReadonlySet<string>): string {
  if (typeof v !== 'string' || !allowed.has(v)) throw new Damaged();
  return v;
}

function readOrderLine(v: unknown, photos: ReadonlySet<string>, products: ReadonlySet<string>): OrderLine {
  const f = fields(v, ['photo', 'product', 'quantity']);
  const quantity = f.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > LIMITS.quantity) throw new Damaged();
  return { photo: oneOf(f.photo, photos), product: oneOf(f.product, products), quantity };
}

function readResponse(raw: Fields, gallery: GalleryRecord): ClientResponse {
  const f = fields(raw, ['format', 'version', 'galleryId', 'responseId', 'createdAt', 'client', 'favourites', 'comments', 'order']);
  const photos = new Set(gallery.photos.map((p) => p.id));
  const products = new Set(gallery.prices.products.map((p) => p.id));
  if (typeof f.responseId !== 'string' || !/^[a-z0-9-]{8,64}$/i.test(f.responseId)) throw new Damaged();
  const isoTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
  if (typeof f.createdAt !== 'string' || !isoTime.test(f.createdAt) || Number.isNaN(Date.parse(f.createdAt))) throw new Damaged();
  const client = fields(f.client, ['name', 'email', 'note']);
  const favourites = list(f.favourites, photos.size).map((p) => oneOf(p, photos));
  if (new Set(favourites).size !== favourites.length) throw new Damaged();
  const comments = list(f.comments, photos.size).map((c) => {
    const cf = fields(c, ['photo', 'text']);
    return { photo: oneOf(cf.photo, photos), text: text(cf.text, LIMITS.comment) };
  });
  return {
    format: RESPONSE_FORMAT,
    version: RESPONSE_VERSION,
    galleryId: gallery.id,
    responseId: f.responseId,
    createdAt: f.createdAt,
    client: { name: line(client.name, LIMITS.name), email: line(client.email, LIMITS.email), note: text(client.note, LIMITS.note) },
    favourites,
    comments,
    order: list(f.order, LIMITS.orderLines).map((l) => readOrderLine(l, photos, products)),
  };
}

export function parseResponse(source: string, galleries: readonly GalleryRecord[]): ParseResult {
  if (source.length > LIMITS.fileChars) return { ok: false, error: 'Response file too large' };
  let raw: unknown;
  try {
    raw = JSON.parse(source.replace(/^\ufeff/, ''));
  } catch {
    return { ok: false, error: 'Not a client response' };
  }
  if (!isObject(raw) || raw.format !== RESPONSE_FORMAT) return { ok: false, error: 'Not a client response' };
  if (typeof raw.version === 'number' && raw.version > RESPONSE_VERSION) return { ok: false, error: 'Made by a newer PhotoGenix' };
  if (raw.version !== RESPONSE_VERSION) return { ok: false, error: 'Damaged response file' };
  const gallery = galleries.find((g) => g.id === raw.galleryId);
  if (!gallery) return { ok: false, error: 'From an unknown gallery' };
  try {
    return { ok: true, response: readResponse(raw, gallery), gallery };
  } catch (err) {
    if (err instanceof Damaged) return { ok: false, error: 'Damaged response file' };
    throw err;
  }
}
