/**
 * Plain-language library search. A query such as "photos of the bride laughing outside" is reduced to its meaningful
 * words, and a photo matches when every one of them starts a word in its searchable text: file name, caption,
 * keywords, camera and lens, and the description and tags Gemini wrote (Release 4). Pure and local; only describing
 * a photo uses the network.
 */
import type { ProjectItem } from '../../types';

const FILLER = new Set([
  'a', 'an', 'the', 'of', 'with', 'and', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'is', 'are', 'her', 'his',
  'their', 'my', 'some', 'any', 'all', 'show', 'find', 'me', 'photo', 'photos', 'picture', 'pictures', 'image',
  'images', 'shot', 'shots', 'that', 'where', 'who', 'which', 'something', 'someone', 'somebody', 'anything',
  'anyone', 'thing', 'things', 'there', 'this', 'these', 'those', 'it', 'its', 'be', 'being', 'was', 'were', 'very',
  'just', 'taken', 'looking', 'having', 'has', 'have', 'or', 'as', 'into', 'out', 'up',
]);

/** Reduces a word to a crude stem so "laughing", "laughs" and "laugh" meet. */
export function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && word.endsWith('es') && /(ch|sh|x|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  return word;
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean);

/** The meaningful, stemmed words of a query. */
export function searchTerms(query: string): readonly string[] {
  return words(query).filter((w) => !FILLER.has(w)).map(stem);
}

function searchableWords(item: ProjectItem): readonly string[] {
  const e = item.exif;
  return words(
    [
      item.fileName,
      item.caption,
      ...(item.keywords ?? []),
      e?.cameraMake,
      e?.cameraModel,
      e?.lens,
      item.aiDescription?.text,
      ...(item.aiDescription?.tags ?? []),
    ]
      .filter(Boolean)
      .join(' '),
  ).map(stem);
}

export function matchesSearch(item: ProjectItem, query: string): boolean {
  const terms = searchTerms(query);
  if (terms.length === 0) return true;
  const hay = searchableWords(item);
  return terms.every((t) => hay.some((w) => w.startsWith(t)));
}
