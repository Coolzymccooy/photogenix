/**
 * Tolerant XMP reader for packets written by Lightroom, Capture One, Bridge and PhotoGenix itself.
 * Properties are matched by namespace URI, never by prefix, and may appear as attributes on rdf:Description
 * or as child elements (plain text or rdf:Bag / rdf:Seq / rdf:Alt lists). Unknown properties are ignored and
 * malformed input yields whatever could be read.
 */
import type { ColorTag } from '../library';
import type { EditRecipe } from '../generated/EditRecipe';
import type { PortableMetadata } from './types';
import { XML_NS, allElements, isElement, parseXmlLite, textOf, type XmlElement } from './xmlLite';

export const NS = {
  x: 'adobe:ns:meta/',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  xmp: 'http://ns.adobe.com/xap/1.0/',
  dc: 'http://purl.org/dc/elements/1.1/',
  photoshop: 'http://ns.adobe.com/photoshop/1.0/',
  photogenix: 'http://ns.tiwaton.co.uk/photogenix/1.0/',
} as const;

/**
 * xmp:Label values, compared case-insensitively.
 * - Lightroom / Bridge defaults: Red, Yellow, Green, Blue, Purple. PhotoGenix adds Orange and Pink.
 * - Bridge's alternative label set and Capture One-style workflow names:
 *   "Select" = red, "Second" = yellow, "Approved" = green, "Review" = blue, "To Do" = purple.
 */
const LABEL_TO_COLOR: Readonly<Record<string, ColorTag>> = {
  red: 'red',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  blue: 'blue',
  pink: 'pink',
  purple: 'purple',
  select: 'red',
  second: 'yellow',
  approved: 'green',
  review: 'blue',
  'to do': 'purple',
  todo: 'purple',
};

type PropKey = 'rating' | 'label' | 'subject' | 'description' | 'creator' | 'rights' | 'pick' | 'recipe';

const PROPS: Readonly<Record<string, PropKey>> = {
  [`${NS.xmp}|Rating`]: 'rating',
  [`${NS.xmp}|Label`]: 'label',
  [`${NS.dc}|subject`]: 'subject',
  [`${NS.dc}|description`]: 'description',
  [`${NS.dc}|creator`]: 'creator',
  [`${NS.dc}|rights`]: 'rights',
  [`${NS.photogenix}|Pick`]: 'pick',
  [`${NS.photogenix}|Recipe`]: 'recipe',
};

/** Raw values per property: a single string, or the items of an rdf list. First occurrence wins. */
type RawProps = Readonly<Partial<Record<PropKey, readonly string[]>>>;

const LIST_KINDS = new Set(['Bag', 'Seq', 'Alt']);

function isRdf(el: XmlElement, local: string): boolean {
  return el.uri === NS.rdf && el.local === local;
}

/** Items of an rdf list; for rdf:Alt the x-default item (or the first) comes first. */
function listItems(list: XmlElement): readonly string[] {
  const items = list.children.filter(isElement).filter((el) => isRdf(el, 'li'));
  const ordered =
    list.local === 'Alt'
      ? [...items.filter((li) => li.attrs.get(`${XML_NS}|lang`) === 'x-default'), ...items.filter((li) => li.attrs.get(`${XML_NS}|lang`) !== 'x-default')]
      : items;
  return ordered.map((li) => textOf(li).trim()).filter((t) => t.length > 0);
}

function elementValues(el: XmlElement): readonly string[] {
  const list = el.children.filter(isElement).find((c) => c.uri === NS.rdf && LIST_KINDS.has(c.local));
  if (list) return listItems(list);
  const resource = el.attrs.get(`${NS.rdf}|resource`);
  const text = (resource ?? textOf(el)).trim();
  return text ? [text] : [];
}

function collectProps(elements: readonly XmlElement[]): RawProps {
  const fromAttrs = elements
    .filter((el) => isRdf(el, 'Description'))
    .flatMap((el) => Array.from(el.attrs, ([key, value]): [PropKey | undefined, readonly string[]] => [PROPS[key], [value.trim()]]));
  const fromElements = elements.map((el): [PropKey | undefined, readonly string[]] => [PROPS[`${el.uri}|${el.local}`], elementValues(el)]);
  return [...fromAttrs, ...fromElements].reduce<RawProps>((acc, [key, values]) => {
    if (!key || acc[key] !== undefined || values.length === 0 || values.every((v) => !v)) return acc;
    return { ...acc, [key]: values };
  }, {});
}

function parseRating(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\s*-?\d+(\.\d+)?\s*$/.test(raw)) return undefined;
  return Number(raw);
}

function parsePick(raw: string | undefined): PortableMetadata['pick'] {
  const value = raw?.trim().toLowerCase();
  return value === 'pick' || value === 'reject' ? value : undefined;
}

function parseRecipe(raw: string | undefined): EditRecipe | undefined {
  if (!raw) return undefined;
  try {
    const value: unknown = JSON.parse(raw);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as EditRecipe) : undefined;
  } catch {
    return undefined;
  }
}

function toMeta(props: RawProps): PortableMetadata {
  const rating = parseRating(props.rating?.[0]);
  const validRating = rating !== undefined && rating >= 0 && rating <= 5 ? Math.round(rating) : undefined;
  const pick = parsePick(props.pick?.[0]) ?? (rating === -1 ? 'reject' : undefined);
  const colorTag = props.label ? LABEL_TO_COLOR[props.label[0].trim().toLowerCase().replace(/\s+/g, ' ')] : undefined;
  return {
    ...(validRating !== undefined ? { rating: validRating } : {}),
    ...(colorTag ? { colorTag } : {}),
    ...(pick ? { pick } : {}),
    ...(props.subject ? { keywords: props.subject } : {}),
    ...(props.description ? { caption: props.description[0] } : {}),
    ...(props.creator ? { creator: props.creator.join('; ') } : {}),
    ...(props.rights ? { copyright: props.rights[0] } : {}),
  };
}

/** Read portable metadata (and a PhotoGenix recipe, when present) from an XMP packet. Never throws. */
export function parseXmp(xml: string): { meta: PortableMetadata; recipe?: EditRecipe } {
  try {
    const props = collectProps(allElements(parseXmlLite(typeof xml === 'string' ? xml : '')));
    const recipe = parseRecipe(props.recipe?.[0]);
    return recipe ? { meta: toMeta(props), recipe } : { meta: toMeta(props) };
  } catch {
    return { meta: {} };
  }
}
