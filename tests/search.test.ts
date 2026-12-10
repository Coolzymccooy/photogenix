import { describe, expect, it } from 'vitest';
import { matchesSearch, searchTerms } from '../services/catalog/search';
import type { ProjectItem } from '../types';

const item = (over: Partial<ProjectItem>): ProjectItem => ({ id: 'x', originalUrl: 'blob:x', mediaType: 'image', ...over }) as ProjectItem;

const bride = item({
  fileName: 'IMG_0042.JPG',
  aiDescription: { text: 'Bride laughing with her father outdoors under oak trees at golden hour.', tags: ['bride', 'father', 'laughing', 'outside', 'trees'] },
  keywords: ['Smith wedding'],
  exif: { cameraMake: 'Canon', cameraModel: 'Canon EOS R5', lens: 'RF 85mm F1.2' },
});

describe('searchTerms', () => {
  it('drops filler words and stems plurals and -ing', () => {
    expect(searchTerms('Photos of the bride laughing with trees')).toEqual(['bride', 'laugh', 'tree']);
  });
});

describe('matchesSearch', () => {
  it('matches a natural phrase word by word, in any order', () => {
    expect(matchesSearch(bride, 'bride laughing outdoors')).toBe(true);
    expect(matchesSearch(bride, 'outdoor laughs bride')).toBe(true);
    expect(matchesSearch(bride, 'show me something taken outside')).toBe(true);
    expect(matchesSearch(bride, 'photos of the bride with her dad')).toBe(false);
  });

  it('matches synonyms the description lists, keywords, file names and the camera', () => {
    expect(matchesSearch(bride, 'outside')).toBe(true);
    expect(matchesSearch(bride, 'smith')).toBe(true);
    expect(matchesSearch(bride, 'img_0042')).toBe(true);
    expect(matchesSearch(bride, 'r5 85mm')).toBe(true);
  });

  it('needs every meaningful word, and an empty query matches everything', () => {
    expect(matchesSearch(bride, 'bride night')).toBe(false);
    expect(matchesSearch(bride, '   ')).toBe(true);
    expect(matchesSearch(bride, 'the of a')).toBe(true);
  });

  it('matches word starts, not the middle of words', () => {
    expect(matchesSearch(bride, 'oak')).toBe(true);
    expect(matchesSearch(bride, 'ride')).toBe(false);
  });

  it('works on photos without a description', () => {
    expect(matchesSearch(item({ fileName: 'beach.jpg' }), 'beach')).toBe(true);
    expect(matchesSearch(item({ fileName: 'beach.jpg' }), 'bride')).toBe(false);
  });
});
