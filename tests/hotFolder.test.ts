import { describe, expect, it } from 'vitest';
import {
  createWatchState,
  diffPoll,
  fileExtension,
  folderNameFromPath,
  HOT_FOLDER_EXTENSIONS,
  isHiddenOrTempName,
  isHotFolderCandidate,
  isHotFolderSupported,
  mimeTypeFor,
  type ObservedFile,
} from '../services/hotFolder';

const file = (name: string, size: number, lastModified = 1000): ObservedFile => ({ name, size, lastModified });

describe('hot folder name filters', () => {
  it('accepts photo and sidecar extensions in any case', () => {
    for (const name of ['a.jpg', 'B.JPEG', 'c.CR3', 'd.nef', 'e.dng', 'f.heic', 'g.tiff', 'h.xmp', 'i.Png', 'j.3fr']) {
      expect(isHotFolderCandidate(name), name).toBe(true);
    }
  });

  it('rejects other types, hidden files and temp names', () => {
    for (const name of ['', 'notes.txt', 'clip.mp4', 'noext', 'jpg', '.hidden.jpg', '._a.jpg', '~a.jpg',
      'a.jpg.tmp', 'a.JPG.PART', '.DS_Store', 'trailing.']) {
      expect(isHotFolderCandidate(name), name).toBe(false);
    }
    expect(isHiddenOrTempName('~lock')).toBe(true);
    expect(isHiddenOrTempName('photo.jpg')).toBe(false);
  });

  it('covers the App.tsx photo extensions plus xmp', () => {
    for (const ext of ['dng', 'raw', 'x3f', 'heif', 'tif', 'avif', 'gif', 'bmp', 'webp', 'xmp']) {
      expect(HOT_FOLDER_EXTENSIONS.has(ext), ext).toBe(true);
    }
  });

  it('derives extension, MIME type and folder name', () => {
    expect(fileExtension('IMG_1.JPG')).toBe('jpg');
    expect(fileExtension('.bashrc')).toBe('');
    expect(mimeTypeFor('a.JPG')).toBe('image/jpeg');
    expect(mimeTypeFor('a.dng')).toBe('image/x-adobe-dng');
    expect(mimeTypeFor('a.cr3')).toBe('application/octet-stream');
    expect(mimeTypeFor('a.xmp')).toBe('application/rdf+xml');
    expect(folderNameFromPath('/Users/me/Shoot/')).toBe('Shoot');
    expect(folderNameFromPath('C:\\Card\\DCIM')).toBe('DCIM');
  });

  it('reports unsupported outside a browser', () => {
    expect(isHotFolderSupported()).toBe(false);
  });
});

describe('diffPoll', () => {
  it('treats files present at start as seen', () => {
    const state = createWatchState([file('old.jpg', 10)]);
    const result = diffPoll(state, [file('old.jpg', 10)]);
    expect(result.ready).toEqual([]);
    const again = diffPoll(result.state, [file('old.jpg', 20, 2000)]);
    expect(again.ready).toEqual([]);
  });

  it('delivers a new file only after two identical polls', () => {
    const start = createWatchState([]);
    const first = diffPoll(start, [file('a.cr3', 100)]);
    expect(first.ready).toEqual([]);
    const growing = diffPoll(first.state, [file('a.cr3', 500, 1100)]);
    expect(growing.ready).toEqual([]);
    const settled = diffPoll(growing.state, [file('a.cr3', 500, 1100)]);
    expect(settled.ready).toEqual(['a.cr3']);
    const later = diffPoll(settled.state, [file('a.cr3', 500, 1100)]);
    expect(later.ready).toEqual([]);
  });

  it('waits when only lastModified changes, and never delivers empty files', () => {
    const first = diffPoll(createWatchState([]), [file('a.jpg', 100, 1), file('empty.jpg', 0)]);
    const touched = diffPoll(first.state, [file('a.jpg', 100, 2), file('empty.jpg', 0)]);
    expect(touched.ready).toEqual([]);
    const settled = diffPoll(touched.state, [file('a.jpg', 100, 2), file('empty.jpg', 0)]);
    expect(settled.ready).toEqual(['a.jpg']);
  });

  it('ignores unsupported and temp names', () => {
    const listing = [file('a.jpg.part', 10), file('.b.jpg', 10), file('c.txt', 10)];
    const first = diffPoll(createWatchState([]), listing);
    const second = diffPoll(first.state, listing);
    expect(second.ready).toEqual([]);
    expect(second.state.pending.size).toBe(0);
  });

  it('re-imports a name that disappears and returns', () => {
    const seen = createWatchState([file('a.jpg', 10)]);
    const gone = diffPoll(seen, []);
    expect(gone.state.seen.has('a.jpg')).toBe(false);
    const back = diffPoll(gone.state, [file('a.jpg', 12)]);
    expect(diffPoll(back.state, [file('a.jpg', 12)]).ready).toEqual(['a.jpg']);
  });

  it('does not mutate its inputs', () => {
    const state = createWatchState([file('old.jpg', 10)]);
    const listing = Object.freeze([file('new.jpg', 10)]);
    const first = diffPoll(state, listing);
    diffPoll(first.state, listing);
    expect([...state.seen]).toEqual(['old.jpg']);
    expect(state.pending.size).toBe(0);
    expect(first.state.pending.get('new.jpg')).toEqual({ size: 10, lastModified: 1000 });
  });
});
