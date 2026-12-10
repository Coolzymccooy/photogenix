import { describe, expect, it } from 'vitest';
import type { ProjectItem } from '../types';
import { applyMark, handOver, keepMarks, planMark, undoAlbum, undoMark } from '../services/deliver/apply';
import type { GalleryRecord } from '../services/deliver/response';
import { photosFor } from '../services/deliver/sources';
import { defaultCatalog, addAlbum } from '../services/catalog/catalog';

const item = (id: string, extra: Partial<ProjectItem> = {}): ProjectItem => ({ id, mediaType: 'image', originalUrl: 'blob:x', processedUrl: null, status: 'idle', history: [], checkpoints: [], ...extra });
const gallery = {
  id: 'g',
  photos: [{ id: 'p1', itemId: 'a', name: '' }, { id: 'p2', itemId: 'b', name: '' }, { id: 'p3', itemId: 'gone', name: '' }],
} as unknown as GalleryRecord;

describe('applying favourites', () => {
  it('rates favourites, leaves the rest, and undoes in one step', () => {
    const items = [item('a', { rating: 2 }), item('b'), item('c', { rating: 1 })];
    const plan = planMark(items, gallery, ['p1', 'p2', 'p3'], { kind: 'rating', rating: 5 });
    expect(plan.missing).toBe(1);
    const after = applyMark(items, plan);
    expect(after.map((i) => i.rating)).toEqual([5, 5, 1]);
    expect(after[2]).toBe(items[2]);
    expect(items[0].rating).toBe(2);
    expect(undoMark(after, plan).map((i) => i.rating)).toEqual([2, undefined, 1]);
  });

  it('tags favourites and undoes the tags', () => {
    const items = [item('a', { colorTag: 'red' }), item('b')];
    const plan = planMark(items, gallery, ['p1', 'p2'], { kind: 'tag', tag: 'green' });
    const after = applyMark(items, plan);
    expect(after.map((i) => i.colorTag)).toEqual(['green', 'green']);
    expect(undoMark(after, plan).map((i) => i.colorTag)).toEqual(['red', undefined]);
  });

  it('undo keeps what the photographer changed afterwards', () => {
    const items = [item('a', { rating: 2 }), item('b', { rating: 3 })];
    const plan = planMark(items, gallery, ['p1', 'p2'], { kind: 'rating', rating: 5 });
    const edited = applyMark(items, plan).map((i) => (i.id === 'a' ? { ...i, rating: 4 } : i));
    expect(undoMark(edited, plan).map((i) => i.rating)).toEqual([4, 3]);
  });

  it("undoing one client's favourites leaves another client's, in either order", () => {
    const five = { kind: 'rating', rating: 5 } as const;
    const start = [item('a', { rating: 3 })];
    const ada = planMark(start, gallery, ['p1'], five, 1);
    const afterAda = applyMark(start, ada);
    const ben = planMark(afterAda, gallery, ['p1'], five, 2);
    const both = applyMark(afterAda, ben);
    // Ada first: Ben's stars stay, and Ben's undo now goes back to the original three.
    expect(undoMark(both, ada, [ben])[0].rating).toBe(5);
    const benLater = handOver(ada, ben, [ben]);
    expect(undoMark(both, benLater)[0].rating).toBe(3);
    // Ben first: back to Ada's five, then to three.
    const noBen = undoMark(both, ben, [ada]);
    expect(noBen[0].rating).toBe(5);
    expect(handOver(ben, ada, [ada])).toBe(ada);
    expect(undoMark(noBen, ada)[0].rating).toBe(3);
  });

  it('marks kept from a deleted response survive an earlier undo', () => {
    const five = { kind: 'rating', rating: 5 } as const;
    const start = [item('a', { rating: 3 }), item('b', { rating: 1 })];
    const ada = planMark(start, gallery, ['p1', 'p2'], five, 1);
    const ben = planMark(applyMark(start, ada), gallery, ['p1'], five, 2);
    const both = applyMark(applyMark(start, ada), ben);
    // Ben's response is deleted, keeping his stars on a; undoing Ada then only takes hers off b.
    expect(undoMark(both, keepMarks(ben, ada)).map((i) => i.rating)).toEqual([5, 1]);
    // Deleting the earlier one leaves the later undo alone: it goes back to Ada's kept stars.
    expect(keepMarks(ada, ben)).toBe(ben);
    expect(undoMark(both, ben)[0].rating).toBe(5);
    const tags = planMark(start, gallery, ['p1'], { kind: 'tag', tag: 'green' }, 0);
    expect(keepMarks(ben, tags)).toBe(tags);
  });

  it('counts a photo in the trash as missing', () => {
    const plan = planMark([item('a', { trashedAt: 1 }), item('b')], gallery, ['p1', 'p2'], { kind: 'rating', rating: 5 });
    expect(plan.before.map((b) => b.id)).toEqual(['b']);
    expect(plan.missing).toBe(1);
  });

  it('undoing an album keeps photos added to it later', () => {
    const c = addAlbum(defaultCatalog(1), 'Ada favourites', ['a', 'b']);
    const id = c.collections[0].id;
    expect(undoAlbum(c, id, ['a', 'b']).collections).toEqual([]);
    const grown = { ...c, collections: [{ ...c.collections[0], itemIds: ['a', 'b', 'z'] }] };
    expect(undoAlbum(grown, id, ['a', 'b']).collections[0].itemIds).toEqual(['z']);
    expect(undoAlbum(defaultCatalog(1), id, ['a']).collections).toEqual([]);
  });
});

describe('choosing photos', () => {
  const items = [item('a', { rating: 5 }), item('b', { rating: 3 }), item('c', { trashedAt: 1, rating: 5 }), item('d', { mediaType: 'video' }), item('e', { projectId: 'other', rating: 5 })];
  const catalog = addAlbum(defaultCatalog(1), 'Best', ['b', 'c']);
  it('takes a selection, album, rating or everything, never trash, video or another project', () => {
    const ids = (source: string, selected: string[] = []) => photosFor(source, items, catalog, selected).map((i) => i.id);
    expect(ids('selection', ['b', 'a', 'd'])).toEqual(['a', 'b']);
    expect(ids(`album:${catalog.collections[0].id}`)).toEqual(['b']);
    expect(ids('rating:4')).toEqual(['a']);
    expect(ids('all')).toEqual(['a', 'b']);
    expect(ids('album:gone')).toEqual([]);
  });
});
