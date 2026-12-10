import { describe, expect, it } from 'vitest';
import { LIMITS, parseResponse, type GalleryRecord } from '../services/deliver/response';

const gallery: GalleryRecord = {
  id: 'gal-1',
  title: 'Ada and Tom',
  client: 'Ada',
  projectId: 'default',
  createdAt: 1,
  expires: '',
  photos: [
    { id: 'p0001', itemId: 'item-a', name: 'IMG_1' },
    { id: 'p0002', itemId: 'item-b', name: 'IMG_2' },
  ],
  prices: { currency: 'GBP', products: [{ id: 'a4', size: 'A4', finish: 'Lustre', price: 1500 }] },
};

const valid = {
  format: 'photogenix-response',
  version: 1,
  galleryId: 'gal-1',
  responseId: 'resp-1234abcd',
  createdAt: '2026-12-10T10:00:00.000Z',
  client: { name: 'Ada', email: 'ada@example.com', note: 'Thank you' },
  favourites: ['p0001'],
  comments: [{ photo: 'p0002', text: 'Brighter, please' }],
  order: [{ photo: 'p0001', product: 'a4', quantity: 2 }],
};

const parse = (change: (r: Record<string, unknown>) => void) => {
  const r = JSON.parse(JSON.stringify(valid)) as Record<string, unknown>;
  change(r);
  return parseResponse(JSON.stringify(r), [gallery]);
};
const error = (change: (r: Record<string, unknown>) => void) => {
  const r = parse(change);
  return r.ok === true ? 'accepted' : r.error;
};

describe('client response files', () => {
  it('reads a valid file', () => {
    const r = parseResponse(JSON.stringify(valid), [gallery]);
    expect(r.ok && r.response).toEqual(valid);
    expect(r.ok && r.gallery.id).toBe('gal-1');
  });

  it('reads a file with a byte order mark and spaces around it (mail apps add both)', () => {
    expect(parseResponse(`\ufeff  ${JSON.stringify(valid)}\n`, [gallery]).ok).toBe(true);
  });

  it('rejects text that is not a response', () => {
    ['', 'hello', '[]', 'null', '"x"', '42', '{}', '{"format":"other"}', '{"a":'].forEach((t) => {
      const r = parseResponse(t, [gallery]);
      expect(r.ok === true ? 'accepted' : r.error).toBe('Not a client response');
    });
  });

  it('rejects oversized files before parsing', () => {
    const r = parseResponse(`{"x":"${'a'.repeat(LIMITS.fileChars)}"}`, [gallery]);
    expect(r.ok === true ? '' : r.error).toBe('Response file too large');
  });

  it('rejects a later version and an unknown gallery', () => {
    expect(error((r) => { r.version = 2; })).toBe('Made by a newer PhotoGenix');
    expect(error((r) => { r.galleryId = 'gal-2'; })).toBe('From an unknown gallery');
    expect(error((r) => { r.galleryId = '__proto__'; })).toBe('From an unknown gallery');
  });

  it('rejects unknown fields at every level, prototype keys included', () => {
    expect(error((r) => { r.extra = 1; })).toBe('Damaged response file');
    expect(error((r) => { (r.client as Record<string, unknown>).admin = true; })).toBe('Damaged response file');
    expect(error((r) => { (r.order as Record<string, unknown>[])[0].price = 1; })).toBe('Damaged response file');
    const hostile = JSON.stringify(valid).replace('{"format"', '{"__proto__":{"polluted":true},"format"');
    expect(parseResponse(hostile, [gallery]).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('rejects photos and products that are not in the gallery', () => {
    expect(error((r) => { r.favourites = ['p9999']; })).toBe('Damaged response file');
    expect(error((r) => { r.favourites = ['item-a']; })).toBe('Damaged response file');
    expect(error((r) => { r.comments = [{ photo: 'constructor', text: 'x' }]; })).toBe('Damaged response file');
    expect(error((r) => { r.order = [{ photo: 'p0001', product: 'toString', quantity: 1 }]; })).toBe('Damaged response file');
  });

  it('rejects wrong types, bad quantities, repeats and bad dates', () => {
    expect(error((r) => { r.favourites = 'p0001'; })).toBe('Damaged response file');
    expect(error((r) => { r.favourites = ['p0001', 'p0001']; })).toBe('Damaged response file');
    expect(error((r) => { r.favourites = [['p0001']]; })).toBe('Damaged response file');
    expect(error((r) => { r.client = null; })).toBe('Damaged response file');
    expect(error((r) => { r.comments = [{ photo: 'p0001', text: { toString: 'x' } }]; })).toBe('Damaged response file');
    [0, -1, 1.5, '2', 100, null, 1e9].forEach((q) =>
      expect(error((r) => { r.order = [{ photo: 'p0001', product: 'a4', quantity: q }]; })).toBe('Damaged response file'),
    );
    expect(error((r) => { r.createdAt = 'yesterday'; })).toBe('Damaged response file');
    expect(error((r) => { r.responseId = '../../x'; })).toBe('Damaged response file');
  });

  it('rejects text and lists beyond their limits', () => {
    expect(error((r) => { (r.client as Record<string, unknown>).name = 'x'.repeat(LIMITS.name + 1); })).toBe('Damaged response file');
    expect(error((r) => { r.comments = [{ photo: 'p0001', text: 'x'.repeat(LIMITS.comment + 1) }]; })).toBe('Damaged response file');
    expect(error((r) => { r.order = Array.from({ length: LIMITS.orderLines + 1 }, () => ({ photo: 'p0001', product: 'a4', quantity: 1 })); })).toBe('Damaged response file');
  });

  it('keeps markup as plain text and strips control and direction-override characters', () => {
    const r = parse((x) => {
      x.client = { name: '<img src=x onerror=alert(1)>', email: '', note: 'a\u0000b\u202ec\nd' };
    });
    expect(r.ok && r.response.client).toEqual({ name: '<img src=x onerror=alert(1)>', email: '', note: 'abc\nd' });
  });
});
