import { describe, expect, it } from 'vitest';
import { pairKey } from '../services/catalog/importMetadata';
import { routeHotFolderFiles } from '../services/catalog/hotFolderPairing';
import { uniqueNames } from '../services/saveFile';

const f = (name: string, webkitRelativePath = '') => ({ name, webkitRelativePath });

describe('sidecar pairing keys (Codex #12)', () => {
  it('keeps folders apart and matches photo to sidecar in the same folder', () => {
    expect(pairKey(f('IMG_0001.jpg', 'shoot/day1/IMG_0001.jpg'))).toBe(pairKey(f('IMG_0001.xmp', 'shoot/day1/IMG_0001.xmp')));
    expect(pairKey(f('IMG_0001.jpg', 'shoot/day1/IMG_0001.jpg'))).not.toBe(pairKey(f('IMG_0001.xmp', 'shoot/day2/IMG_0001.xmp')));
  });
  it('flat selections pair by base name', () => {
    expect(pairKey(f('IMG_0001.CR3'))).toBe(pairKey(f('img_0001.XMP')));
  });
});

describe('hot folder sidecars across batches (Codex #12)', () => {
  const none = new Set<string>();
  it('holds a sidecar until its photo arrives, then imports them together', () => {
    const first = routeHotFolderFiles([f('IMG_1.xmp')], new Map(), none);
    expect(first.toImport).toEqual([]);
    expect([...first.pending.keys()]).toEqual(['img_1']);
    const second = routeHotFolderFiles([f('IMG_1.CR3')], first.pending, none);
    expect(second.toImport.map((x) => x.name)).toEqual(['IMG_1.CR3', 'IMG_1.xmp']);
    expect(second.pending.size).toBe(0);
  });
  it('applies a late sidecar to a photo imported earlier', () => {
    const r = routeHotFolderFiles([f('IMG_2.xmp')], new Map(), new Set(['img_2']));
    expect(r.lateSidecars.map((x) => x.name)).toEqual(['IMG_2.xmp']);
    expect(r.toImport).toEqual([]);
    expect(r.pending.size).toBe(0);
  });
  it('pairs within one batch and leaves unrelated sidecars pending', () => {
    const r = routeHotFolderFiles([f('A.jpg'), f('A.xmp'), f('B.xmp')], new Map(), none);
    expect(r.toImport.map((x) => x.name)).toEqual(['A.jpg', 'A.xmp']);
    expect([...r.pending.keys()]).toEqual(['b']);
  });
});

describe('unique archive names (Codex #12)', () => {
  it('never lets a later entry replace an earlier one', () => {
    expect(uniqueNames(['IMG_0001.xmp', 'img_0001.xmp', 'IMG_0001.xmp', 'README'])).toEqual([
      'IMG_0001.xmp',
      'img_0001 (2).xmp',
      'IMG_0001 (3).xmp',
      'README',
    ]);
  });
});
