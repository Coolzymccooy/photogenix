/**
 * XMP interchange with Lightroom, Capture One and Bridge: build `.xmp` sidecars, parse them (see xmpParse.ts),
 * and embed or read XMP in JPEG APP1 segments (or scan other files such as TIFF/DNG/raw for a packet).
 * All functions are pure and never mutate their inputs.
 */
import type { ColorTag } from '../library';
import type { EditRecipe } from '../generated/EditRecipe';
import type { PortableMetadata } from './types';
import { escapeXml } from './xmlLite';
import { NS } from './xmpParse';

export { parseXmp } from './xmpParse';

/** Lightroom's default label names; orange and pink have no Lightroom default, so they are written verbatim. */
const COLOR_TO_LABEL: Readonly<Record<ColorTag, string>> = {
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  pink: 'Pink',
  purple: 'Purple',
};

const XPACKET_ID = 'W5M0MpCehiHzreSzNTczkc9d';
const XMP_APP1_HEADER = 'http://ns.adobe.com/xap/1.0/\0';
/** Largest XMP packet that fits one APP1 segment, per the XMP specification part 3. */
export const MAX_XMP_PACKET_BYTES = 65502;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');
const HEADER_BYTES = encoder.encode(XMP_APP1_HEADER);

function simple(name: string, value: string): string {
  return `   <${name}>${escapeXml(value)}</${name}>`;
}

function list(name: string, kind: 'Bag' | 'Seq', values: readonly string[]): string {
  const items = values.map((v) => `     <rdf:li>${escapeXml(v)}</rdf:li>`);
  return [`   <${name}>`, `    <rdf:${kind}>`, ...items, `    </rdf:${kind}>`, `   </${name}>`].join('\n');
}

function langAlt(name: string, value: string): string {
  return [`   <${name}>`, '    <rdf:Alt>', `     <rdf:li xml:lang="x-default">${escapeXml(value)}</rdf:li>`, '    </rdf:Alt>', `   </${name}>`].join('\n');
}

function propertyLines(meta: PortableMetadata, recipe?: EditRecipe): readonly string[] {
  // A reject with no star rating is written as Lightroom's reject rating (-1) so Lightroom shows it as rejected.
  const rating = meta.rating ?? (meta.pick === 'reject' ? -1 : undefined);
  const keywords = (meta.keywords ?? []).filter((k) => k.length > 0);
  return [
    rating !== undefined ? simple('xmp:Rating', String(rating)) : null,
    meta.colorTag ? simple('xmp:Label', COLOR_TO_LABEL[meta.colorTag]) : null,
    keywords.length ? list('dc:subject', 'Bag', keywords) : null,
    meta.caption ? langAlt('dc:description', meta.caption) : null,
    meta.creator ? list('dc:creator', 'Seq', [meta.creator]) : null,
    meta.copyright ? langAlt('dc:rights', meta.copyright) : null,
    meta.pick ? simple('photogenix:Pick', meta.pick) : null,
    recipe ? simple('photogenix:Recipe', JSON.stringify(recipe)) : null,
  ].filter((line): line is string => line !== null);
}

/** Build a complete standalone `.xmp` packet. Absent fields are omitted. */
export function buildXmpSidecar(meta: PortableMetadata, recipe?: EditRecipe): string {
  return [
    `<?xpacket begin="﻿" id="${XPACKET_ID}"?>`,
    `<x:xmpmeta xmlns:x="${NS.x}" x:xmptk="PhotoGenix">`,
    ` <rdf:RDF xmlns:rdf="${NS.rdf}">`,
    '  <rdf:Description rdf:about=""',
    `    xmlns:xmp="${NS.xmp}"`,
    `    xmlns:dc="${NS.dc}"`,
    `    xmlns:photoshop="${NS.photoshop}"`,
    `    xmlns:photogenix="${NS.photogenix}">`,
    ...propertyLines(meta, recipe),
    '  </rdf:Description>',
    ' </rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ].join('\n');
}

/** `IMG_0001.CR3` → `IMG_0001.xmp`; a name without an extension gets `.xmp` appended. Directories are kept. */
export function sidecarNameFor(fileName: string): string {
  const slash = Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\'));
  const dot = fileName.lastIndexOf('.');
  // A leading dot (".hidden") marks a hidden file, not an extension.
  return dot > slash + 1 ? `${fileName.slice(0, dot)}.xmp` : `${fileName}.xmp`;
}

// ---------------------------------------------------------------------------------------------- JPEG segments

interface Segment {
  readonly marker: number;
  readonly start: number;
  readonly end: number;
}

function startsWithAt(bytes: Uint8Array, needle: Uint8Array, at: number): boolean {
  return at + needle.length <= bytes.length && needle.every((b, i) => bytes[at + i] === b);
}

function indexOfBytes(bytes: Uint8Array, needle: Uint8Array, from = 0): number {
  for (let i = from; i <= bytes.length - needle.length; i += 1) {
    if (bytes[i] === needle[0] && startsWithAt(bytes, needle, i)) return i;
  }
  return -1;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

function isXmpSegment(bytes: Uint8Array, seg: Segment): boolean {
  return seg.marker === 0xe1 && startsWithAt(bytes, HEADER_BYTES, seg.start + 4);
}

function isExifSegment(bytes: Uint8Array, seg: Segment): boolean {
  return seg.marker === 0xe1 && startsWithAt(bytes, encoder.encode('Exif\0'), seg.start + 4);
}

/** Header segments between SOI and the start of scan (SOS), plus the offset where the scan begins. */
function readSegments(bytes: Uint8Array): { readonly segments: readonly Segment[]; readonly scanStart: number } {
  const segments: Segment[] = [];
  let pos = 2;
  while (pos + 1 < bytes.length && bytes[pos] === 0xff) {
    let markerAt = pos + 1;
    while (markerAt < bytes.length && bytes[markerAt] === 0xff) markerAt += 1; // fill bytes
    const marker = bytes[markerAt];
    if (marker === 0xda || marker === 0xd9 || marker === undefined) return { segments, scanStart: pos };
    const length = ((bytes[markerAt + 1] ?? 0) << 8) | (bytes[markerAt + 2] ?? 0);
    const end = markerAt + 1 + length;
    if (length < 2 || end > bytes.length) throw new Error('Malformed JPEG: a segment runs past the end of the file.');
    segments.push({ marker, start: pos, end });
    pos = end;
  }
  return { segments, scanStart: pos };
}

function buildXmpSegment(packetBytes: Uint8Array): Uint8Array {
  const length = 2 + HEADER_BYTES.length + packetBytes.length;
  return Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff, ...HEADER_BYTES, ...packetBytes]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((offset, p) => {
    out.set(p, offset);
    return offset + p.length;
  }, 0);
  return out;
}

/**
 * Return a new JPEG with `xmpPacket` in an APP1 segment placed after SOI and any leading APP0 / APP1-Exif
 * segments. An existing XMP APP1 segment is replaced. The input array is never modified.
 */
export function injectXmpIntoJpeg(jpeg: Uint8Array, xmpPacket: string): Uint8Array<ArrayBuffer> {
  if (!isJpeg(jpeg)) throw new Error('Not a JPEG: the data does not start with the FFD8 start-of-image marker.');
  const packetBytes = encoder.encode(xmpPacket);
  if (packetBytes.length > MAX_XMP_PACKET_BYTES) {
    throw new Error(`XMP packet is ${packetBytes.length} bytes; a JPEG APP1 segment holds at most ${MAX_XMP_PACKET_BYTES}.`);
  }
  const { segments, scanStart } = readSegments(jpeg);
  const kept = segments.filter((seg) => !isXmpSegment(jpeg, seg));
  const leading = kept.findIndex((seg) => !(seg.marker === 0xe0 || isExifSegment(jpeg, seg)));
  const insertAt = leading < 0 ? kept.length : leading;
  const slice = (seg: Segment): Uint8Array => jpeg.slice(seg.start, seg.end);
  return concat([
    jpeg.slice(0, 2),
    ...kept.slice(0, insertAt).map(slice),
    buildXmpSegment(packetBytes),
    ...kept.slice(insertAt).map(slice),
    jpeg.slice(scanStart),
  ]);
}

function readJpegXmp(bytes: Uint8Array): string | null {
  try {
    const seg = readSegments(bytes).segments.find((s) => isXmpSegment(bytes, s));
    return seg ? decoder.decode(bytes.subarray(seg.start + 4 + HEADER_BYTES.length, seg.end)).replace(/\0+$/, '') : null;
  } catch {
    return null;
  }
}

/** Scan any file for an XMP packet, preferring the full `<?xpacket …?>` wrapper when it surrounds the meta. */
function scanForXmp(bytes: Uint8Array): string | null {
  const start = indexOfBytes(bytes, encoder.encode('<x:xmpmeta'));
  if (start < 0) return null;
  const closeTag = encoder.encode('</x:xmpmeta>');
  const close = indexOfBytes(bytes, closeTag, start);
  if (close < 0) return null;
  const end = close + closeTag.length;
  const packetBegin = indexOfBytes(bytes, encoder.encode('<?xpacket begin'), Math.max(0, start - 256));
  const packetEndAt = indexOfBytes(bytes, encoder.encode('<?xpacket end'), end);
  const packetEnd = packetEndAt >= 0 ? indexOfBytes(bytes, encoder.encode('?>'), packetEndAt) : -1;
  const wrapped = packetBegin >= 0 && packetBegin < start && packetEnd >= 0 && packetEnd - end < 4096;
  return decoder.decode(wrapped ? bytes.subarray(packetBegin, packetEnd + 2) : bytes.subarray(start, end));
}

/** The XMP packet embedded in a JPEG APP1 segment, or found by scanning other files (TIFF, DNG, raw); else null. */
export function readEmbeddedXmp(bytes: Uint8Array): string | null {
  return (isJpeg(bytes) ? readJpegXmp(bytes) : null) ?? scanForXmp(bytes);
}
