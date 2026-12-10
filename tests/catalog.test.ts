import { describe, expect, it } from 'vitest';
import type { ProjectItem } from '../types';
import { dhash, hamming, laplacianVariance, resizeGray, sharpnessGrid, toGray } from '../services/catalog/imageAnalysis';
import { groupSimilar } from '../services/catalog/grouping';
import { SORT_ORDERS, sortItems } from '../services/catalog/sort';
import { captureLine, formatShutter, summariseExif } from '../services/catalog/exif';
import {
  addAlbum,
  addKeywords,
  addProject,
  addSmartAlbum,
  addToAlbum,
  applyDescriptive,
  applyPortable,
  defaultCatalog,
  inCollection,
  inProject,
  keywordCounts,
  removeFromAlbum,
  removeKeyword,
  renameProject,
  restore,
  trash,
} from '../services/catalog/catalog';
import { DEFAULT_FILTER, matchesFilter } from '../services/library';
import { createDefaultRecipe } from '../services/variantManager';

const item = (id: string, over: Partial<ProjectItem> = {}): ProjectItem => ({
  id,
  mediaType: 'image',
  originalUrl: `blob:${id}`,
  processedUrl: null,
  status: 'idle',
  history: [],
  checkpoints: [],
  ...over,
});

/** Synthetic greyscale images. */
const gradient = (w: number, h: number, flip = false) =>
  Float32Array.from({ length: w * h }, (_, i) => {
    const x = i % w;
    return flip ? 255 - (x / w) * 255 : (x / w) * 255;
  });
const checker = (w: number, h: number, size: number) =>
  Float32Array.from({ length: w * h }, (_, i) => ((Math.floor((i % w) / size) + Math.floor(i / w / size)) % 2 ? 255 : 0));

describe('image analysis', () => {
  it('converts RGBA to luma', () => {
    expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)).map(Math.round)).toEqual([255, 0]);
  });

  it('box-resizes', () => {
    expect(Array.from(resizeGray([0, 100, 200, 300], 4, 1, 2, 1))).toEqual([50, 250]);
  });

  it('dHash is stable, 16 hex chars, and differs for different images', () => {
    const a = dhash(gradient(64, 48), 64, 48);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(dhash(gradient(64, 48), 64, 48)).toBe(a);
    expect(hamming(a, dhash(gradient(64, 48, true), 64, 48))).toBeGreaterThan(40);
  });

  it('hamming counts bits', () => {
    expect(hamming('0000000000000000', '000000000000000f')).toBe(4);
    expect(hamming('ffffffffffffffff', '0000000000000000')).toBe(64);
    expect(hamming('00', '0000')).toBe(64);
  });

  it('sharp detail scores higher than smooth', () => {
    expect(laplacianVariance(checker(32, 32, 2), 32, 32)).toBeGreaterThan(laplacianVariance(gradient(32, 32), 32, 32) * 100);
    expect(laplacianVariance([1, 2], 2, 1)).toBe(0);
  });

  it('sharpness grid finds the detailed tile', () => {
    const w = 40;
    const h = 40;
    const img = Float32Array.from({ length: w * h }, (_, i) => {
      const x = i % w;
      const y = Math.floor(i / w);
      return x >= 20 && y >= 20 ? ((x + y) % 2 ? 255 : 0) : 128;
    });
    const grid = sharpnessGrid(img, w, h, 2, 2);
    expect(Array.from(grid).indexOf(Math.max(...grid))).toBe(3);
  });
});

describe('similarity groups', () => {
  it('groups consecutive look-alikes and picks the sharpest', () => {
    const items = [
      item('a', { dhash: '0000000000000000', sharpness: 10 }),
      item('b', { dhash: '0000000000000003', sharpness: 40 }),
      item('c', { dhash: 'ffffffffffffffff', sharpness: 5 }),
      item('d', { dhash: 'fffffffffffffff0', sharpness: 2 }),
      item('e'),
    ];
    const groups = groupSimilar(items);
    expect(groups.map((g) => g.itemIds)).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(groups[0].bestId).toBe('b');
  });

  it('groups look-alikes that are not next to each other', () => {
    const groups = groupSimilar([item('a', { dhash: '0000000000000000' }), item('b', { dhash: 'ffffffffffffffff' }), item('c', { dhash: '0000000000000001' })]);
    expect(groups.map((g) => g.itemIds)).toEqual([['a', 'c'], ['b']]);
  });

  it('bursts tolerate more difference', () => {
    const t = (s: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, s)).toISOString();
    const a = item('a', { dhash: '0000000000000000', exif: { capturedAt: t(0) } });
    const b = item('b', { dhash: '00000000000fffff', exif: { capturedAt: t(1) } }); // 20 bits apart
    const c = item('c', { dhash: '00000000000fffff', exif: { capturedAt: t(30) } });
    expect(groupSimilar([a, b]).length).toBe(2); // 20 > burst limit 18
    const b2 = { ...b, dhash: '000000000000ffff' }; // 16 bits
    expect(groupSimilar([a, b2]).length).toBe(1);
    expect(groupSimilar([a, { ...c, dhash: '000000000000ffff' }]).length).toBe(2); // not a burst: 16 > 10
  });
});

describe('sort orders', () => {
  const items = [
    item('a', { fileName: 'IMG_10.jpg', rating: 2, importedAt: 3, exif: { iso: 800, capturedAt: '2026-01-01T10:00:02Z' } }),
    item('b', { fileName: 'IMG_9.jpg', rating: 5, importedAt: 1, exif: { iso: 100, capturedAt: '2026-01-01T10:00:01Z' } }),
    item('c', { fileName: 'img_1.jpg', importedAt: 2, pick: 'reject' }),
  ];
  it('offers 16 orders', () => expect(SORT_ORDERS).toHaveLength(16));
  it('sorts by name naturally, missing values last, never mutating', () => {
    expect(sortItems(items, 'name').map((i) => i.id)).toEqual(['c', 'b', 'a']);
    expect(sortItems(items, 'iso').map((i) => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortItems(items, 'captured').map((i) => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortItems(items, 'rating').map((i) => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortItems(items, 'imported', true).map((i) => i.id)).toEqual(['a', 'c', 'b']);
    expect(sortItems(items, 'pick').map((i) => i.id)).toEqual(['a', 'b', 'c']);
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });
  it('edited first', () => {
    const edited = item('x', { recipe: { ...createDefaultRecipe(), exposure_ev: 1 } });
    expect(sortItems([item('y', { recipe: createDefaultRecipe() }), edited], 'edited')[0].id).toBe('x');
  });
});

describe('exif', () => {
  it('summarises exifr output and drops empties', () => {
    const s = summariseExif({
      Make: 'Canon',
      Model: 'Canon EOS R5',
      LensModel: 'RF85mm F1.2 L USM',
      ISO: 400,
      ExposureTime: 0.004,
      FNumber: 1.8,
      FocalLength: 85,
      DateTimeOriginal: new Date(Date.UTC(2026, 5, 1, 14, 0, 0)),
      ExifImageWidth: 8192,
      ExifImageHeight: 5464,
    });
    expect(s).toMatchObject({ iso: 400, fNumber: 1.8, capturedAt: '2026-06-01T14:00:00.000Z', width: 8192 });
    expect(summariseExif({})).toBeUndefined();
    expect(summariseExif(null)).toBeUndefined();
  });
  it('formats capture info', () => {
    expect(formatShutter(0.004)).toBe('1/250');
    expect(formatShutter(2)).toBe('2 s');
    expect(captureLine({ iso: 400, exposureTime: 0.004, fNumber: 2.8, focalLength: 85.4 })).toEqual(['ISO 400', '1/250', 'f/2.8', '85 mm']);
  });
});

describe('catalog', () => {
  it('projects: add, rename, membership', () => {
    const c = addProject(defaultCatalog(1), 'Smith wedding', 2);
    expect(c.projects).toHaveLength(2);
    expect(c.activeProjectId).toBe(c.projects[1].id);
    expect(renameProject(c, c.projects[1].id, '  ').projects[1].name).toBe('Smith wedding');
    expect(inProject(item('a'), 'default')).toBe(true);
    expect(inProject(item('a', { projectId: 'x' }), 'default')).toBe(false);
  });

  it('albums and smart albums', () => {
    let c = addAlbum(defaultCatalog(), 'Ceremony', ['a', 'a']);
    const id = c.collections[0].id;
    c = addToAlbum(c, id, ['b']);
    expect(c.collections[0].itemIds).toEqual(['a', 'b']);
    c = removeFromAlbum(c, id, ['a']);
    expect(inCollection(item('b'), c.collections[0])).toBe(true);
    expect(inCollection(item('a'), c.collections[0])).toBe(false);
    c = addSmartAlbum(c, '4 stars', { ...DEFAULT_FILTER, minRating: 4 });
    expect(inCollection(item('z', { rating: 5 }), c.collections[1])).toBe(true);
    expect(inCollection(item('z', { rating: 3 }), c.collections[1])).toBe(false);
  });

  it('keywords merge case-insensitively and count', () => {
    const a = addKeywords(item('a', { keywords: ['Bride'] }), ['bride', ' first  dance ', '']);
    expect(a.keywords).toEqual(['Bride', 'first dance']);
    expect(removeKeyword(a, 'BRIDE').keywords).toEqual(['first dance']);
    expect(keywordCounts([a, item('b', { keywords: ['bride'] })])).toEqual([
      { keyword: 'Bride', count: 2 },
      { keyword: 'first dance', count: 1 },
    ]);
  });

  it('batch metadata and imported metadata', () => {
    const a = applyDescriptive(item('a', { caption: 'old' }), { caption: '', creator: ' Ana ' });
    expect(a.caption).toBeUndefined();
    expect(a.creator).toBe('Ana');
    const b = applyPortable(item('b', { keywords: ['x'] }), { rating: 4, colorTag: 'green', keywords: ['y'] });
    expect(b).toMatchObject({ rating: 4, colorTag: 'green', keywords: ['x', 'y'] });
  });

  it('trash and restore', () => {
    const t = trash(item('a'), 5);
    expect(t.trashedAt).toBe(5);
    expect(restore(t).trashedAt).toBeUndefined();
  });

  it('filters by keyword, camera and caption search', () => {
    const it2 = item('a', { keywords: ['Rings'], caption: 'Exchange at the altar', exif: { cameraMake: 'Canon', cameraModel: 'Canon EOS R5' } });
    expect(matchesFilter(it2, { ...DEFAULT_FILTER, keyword: 'rings' })).toBe(true);
    expect(matchesFilter(it2, { ...DEFAULT_FILTER, camera: 'Canon EOS R5' })).toBe(true);
    expect(matchesFilter(it2, { ...DEFAULT_FILTER, search: 'altar' })).toBe(true);
    expect(matchesFilter(it2, { ...DEFAULT_FILTER, keyword: 'dress' })).toBe(false);
  });
});

describe('Release 3 review fixes', () => {
  it('camera name drops a repeated brand (Nikon, Canon) but keeps a missing one', async () => {
    const { cameraName } = await import('../services/library');
    expect(cameraName(item('a', { exif: { cameraMake: 'NIKON CORPORATION', cameraModel: 'NIKON Z 9' } }))).toBe('NIKON Z 9');
    expect(cameraName(item('b', { exif: { cameraMake: 'Canon', cameraModel: 'Canon EOS R5' } }))).toBe('Canon EOS R5');
    expect(cameraName(item('c', { exif: { cameraMake: 'SONY', cameraModel: 'ILCE-7M4' } }))).toBe('SONY ILCE-7M4');
  });

  it('permanently deleted photos leave every album', async () => {
    const { forgetItems } = await import('../services/catalog/catalog');
    const c = addAlbum(defaultCatalog(), 'Keepers', ['a', 'b']);
    expect(forgetItems(c, ['b']).collections[0].itemIds).toEqual(['a']);
  });
});
