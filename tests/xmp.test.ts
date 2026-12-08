import { describe, expect, it } from 'vitest';
import type { EditRecipe } from '../services/generated/EditRecipe';
import type { PortableMetadata } from '../services/catalog/types';
import {
  MAX_XMP_PACKET_BYTES,
  buildXmpSidecar,
  injectXmpIntoJpeg,
  parseXmp,
  readEmbeddedXmp,
  sidecarNameFor,
} from '../services/catalog/xmp';

const RECIPE = {
  schema_version: 2,
  exposure_ev: 0.7,
  contrast: 12,
  temperature_k: 5600,
  tint: -3,
  saturation: 5,
  note: 'a <b> & "c"',
} as unknown as EditRecipe;

const FULL_META: PortableMetadata = {
  rating: 4,
  colorTag: 'green',
  pick: 'pick',
  keywords: ['wedding', 'first dance', 'Smith & Jones'],
  caption: 'The couple\'s "first" dance <live>',
  creator: 'Ada Photographer',
  copyright: '© 2026 Ada & Co',
};

describe('buildXmpSidecar', () => {
  it('writes a complete xpacket with the expected namespaces', () => {
    const xml = buildXmpSidecar(FULL_META, RECIPE);
    expect(xml.startsWith('<?xpacket begin="\uFEFF"')).toBe(true);
    expect(xml.trimEnd().endsWith('<?xpacket end="w"?>')).toBe(true);
    expect(xml).toContain('xmlns:xmp="http://ns.adobe.com/xap/1.0/"');
    expect(xml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
    expect(xml).toContain('xmlns:photogenix="http://ns.tiwaton.co.uk/photogenix/1.0/"');
    expect(xml).toContain('<xmp:Rating>4</xmp:Rating>');
    expect(xml).toContain('<xmp:Label>Green</xmp:Label>');
    expect(xml).toContain('<photogenix:Pick>pick</photogenix:Pick>');
  });

  it('escapes &, <, >, " and \' in values', () => {
    const xml = buildXmpSidecar(FULL_META, RECIPE);
    expect(xml).toContain('<rdf:li>Smith &amp; Jones</rdf:li>');
    expect(xml).toContain('The couple&apos;s &quot;first&quot; dance &lt;live&gt;');
    expect(xml).not.toContain('<live>');
    expect(xml).not.toContain('<b>');
  });

  it('omits absent fields', () => {
    const xml = buildXmpSidecar({ rating: 2 });
    expect(xml).toContain('<xmp:Rating>2</xmp:Rating>');
    for (const tag of ['xmp:Label', 'dc:subject', 'dc:description', 'dc:creator', 'dc:rights', 'photogenix:Pick', 'photogenix:Recipe']) {
      expect(xml).not.toContain(`<${tag}>`);
    }
  });

  it('maps every colour tag to a label that parses back', () => {
    const tags = ['red', 'orange', 'yellow', 'green', 'blue', 'pink', 'purple'] as const;
    for (const colorTag of tags) {
      expect(parseXmp(buildXmpSidecar({ colorTag })).meta.colorTag).toBe(colorTag);
    }
    expect(buildXmpSidecar({ colorTag: 'orange' })).toContain('<xmp:Label>Orange</xmp:Label>');
    expect(buildXmpSidecar({ colorTag: 'pink' })).toContain('<xmp:Label>Pink</xmp:Label>');
  });

  it('writes an unrated reject as Lightroom rating -1', () => {
    const xml = buildXmpSidecar({ pick: 'reject' });
    expect(xml).toContain('<xmp:Rating>-1</xmp:Rating>');
    expect(parseXmp(xml).meta).toEqual({ pick: 'reject' });
  });
});

describe('round trip', () => {
  it('build → parse restores every field and the recipe', () => {
    const { meta, recipe } = parseXmp(buildXmpSidecar(FULL_META, RECIPE));
    expect(meta).toEqual(FULL_META);
    expect(recipe).toEqual(RECIPE);
  });

  it('empty metadata round trips to empty metadata without a recipe', () => {
    expect(parseXmp(buildXmpSidecar({}))).toEqual({ meta: {} });
  });

  it('keeps a reject with a star rating', () => {
    expect(parseXmp(buildXmpSidecar({ rating: 3, pick: 'reject' })).meta).toEqual({ rating: 3, pick: 'reject' });
  });
});

const LIGHTROOM_SAMPLE = `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 7.0-c000 1.000000, 0000/00/00-00:00:00        ">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about=""
    xmlns:xmp="http://ns.adobe.com/xap/1.0/"
    xmlns:tiff="http://ns.adobe.com/tiff/1.0/"
    xmlns:exif="http://ns.adobe.com/exif/1.0/"
    xmlns:dc="http://purl.org/dc/elements/1.1/"
    xmlns:lr="http://ns.adobe.com/lightroom/1.0/"
    xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"
   tiff:Make="Canon"
   tiff:Model="Canon EOS R5"
   xmp:ModifyDate="2026-06-01T12:00:00.00+01:00"
   xmp:Rating="3"
   xmp:Label="Yellow"
   crs:Version="16.0"
   crs:Exposure2012="+0.35"
   crs:Contrast2012="+10">
   <dc:subject>
    <rdf:Bag>
     <rdf:li>Portrait</rdf:li>
     <rdf:li>Bride &amp; Groom</rdf:li>
    </rdf:Bag>
   </dc:subject>
   <dc:description>
    <rdf:Alt>
     <rdf:li xml:lang="fr">Le mariage</rdf:li>
     <rdf:li xml:lang="x-default">The wedding</rdf:li>
    </rdf:Alt>
   </dc:description>
   <dc:creator>
    <rdf:Seq>
     <rdf:li>Jane Doe</rdf:li>
    </rdf:Seq>
   </dc:creator>
   <dc:rights>
    <rdf:Alt>
     <rdf:li xml:lang="x-default">&#169; Jane Doe</rdf:li>
    </rdf:Alt>
   </dc:rights>
   <lr:hierarchicalSubject>
    <rdf:Bag>
     <rdf:li>People|Portrait</rdf:li>
    </rdf:Bag>
   </lr:hierarchicalSubject>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

/** Capture One style: non-default prefixes bound to the standard URIs, element form, workflow label names. */
const CAPTURE_ONE_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<meta:xmpmeta xmlns:meta="adobe:ns:meta/">
  <r:RDF xmlns:r="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <r:Description r:about="" xmlns:ap="http://ns.adobe.com/xap/1.0/" xmlns:elem="http://purl.org/dc/elements/1.1/"
        xmlns:ps="http://ns.adobe.com/photoshop/1.0/" xmlns:xmp="http://example.com/not-xmp/">
      <xmp:Rating>1</xmp:Rating>
      <ap:Rating>5</ap:Rating>
      <ap:Label>approved</ap:Label>
      <ps:Headline>Ignored headline</ps:Headline>
      <elem:subject><r:Bag><r:li>studio</r:li><r:li>product</r:li></r:Bag></elem:subject>
      <elem:creator><r:Seq><r:li>Studio A</r:li><r:li>Assistant B</r:li></r:Seq></elem:creator>
    </r:Description>
  </r:RDF>
</meta:xmpmeta>
<?xpacket end="r"?>`;

describe('parseXmp', () => {
  it('reads a Lightroom Classic sidecar (attribute form)', () => {
    expect(parseXmp(LIGHTROOM_SAMPLE)).toEqual({
      meta: {
        rating: 3,
        colorTag: 'yellow',
        keywords: ['Portrait', 'Bride & Groom'],
        caption: 'The wedding',
        creator: 'Jane Doe',
        copyright: '© Jane Doe',
      },
    });
  });

  it('reads a Capture One sidecar with non-default prefixes (element form)', () => {
    expect(parseXmp(CAPTURE_ONE_SAMPLE).meta).toEqual({
      rating: 5,
      colorTag: 'green',
      keywords: ['studio', 'product'],
      creator: 'Studio A; Assistant B',
    });
  });

  it('accepts element-form simple properties with the standard prefixes', () => {
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
      <rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:Rating>2</xmp:Rating><xmp:Label>PURPLE</xmp:Label></rdf:Description>
      </rdf:RDF></x:xmpmeta>`;
    expect(parseXmp(xml).meta).toEqual({ rating: 2, colorTag: 'purple' });
  });

  it.each([
    ['Select', 'red'],
    ['Second', 'yellow'],
    ['Approved', 'green'],
    ['Review', 'blue'],
    ['To Do', 'purple'],
    ['red', 'red'],
  ])('maps label %s to %s', (label, colorTag) => {
    const xml = `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:a="http://ns.adobe.com/xap/1.0/" a:Label="${label}"/>`;
    expect(parseXmp(xml).meta.colorTag).toBe(colorTag);
  });

  it('ignores unknown labels and out-of-range ratings', () => {
    const xml = `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Label="Mauve" xmp:Rating="9"/>`;
    expect(parseXmp(xml).meta).toEqual({});
  });

  it('maps Lightroom rating -1 to a reject with no rating', () => {
    const xml = `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="-1"/>`;
    expect(parseXmp(xml).meta).toEqual({ pick: 'reject' });
  });

  it('does not bind properties by prefix alone', () => {
    const xml = `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:xmp="urn:other" xmp:Rating="4"/>`;
    expect(parseXmp(xml).meta).toEqual({});
  });

  it('returns partial data from malformed XML without throwing', () => {
    const truncated = buildXmpSidecar(FULL_META, RECIPE).slice(0, buildXmpSidecar(FULL_META, RECIPE).indexOf('<dc:creator>') + 20);
    const result = parseXmp(truncated);
    expect(result.meta.rating).toBe(4);
    expect(result.meta.keywords).toEqual(FULL_META.keywords);
    expect(result.recipe).toBeUndefined();
    expect(() => parseXmp('<<<>>> & </nope> <a b="unterminated')).not.toThrow();
    expect(parseXmp('')).toEqual({ meta: {} });
    expect(parseXmp('not xml at all')).toEqual({ meta: {} });
  });

  it('drops a recipe that is not valid JSON', () => {
    const xml = `<rdf:Description xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:pg="http://ns.tiwaton.co.uk/photogenix/1.0/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="1"><pg:Recipe>{not json</pg:Recipe><pg:Pick>pick</pg:Pick></rdf:Description>`;
    expect(parseXmp(xml)).toEqual({ meta: { rating: 1, pick: 'pick' } });
  });
});

// ------------------------------------------------------------------------------------------------ JPEG

/** SOI, APP0 JFIF, DQT stub, a tiny scan, EOI. */
function minimalJpeg(): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const dqt = [0xff, 0xdb, 0x00, 0x05, 0x00, 0x01, 0x02];
  const sos = [0xff, 0xda, 0x00, 0x04, 0x01, 0x00, 0x12, 0x34];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...dqt, ...sos, 0xff, 0xd9]);
}

function countXmpSegments(bytes: Uint8Array): number {
  const text = new TextDecoder('latin1').decode(bytes);
  return text.split('http://ns.adobe.com/xap/1.0/\0').length - 1;
}

describe('injectXmpIntoJpeg / readEmbeddedXmp', () => {
  const packet = buildXmpSidecar(FULL_META, RECIPE);

  it('embeds a packet after APP0 that reads back unchanged', () => {
    const jpeg = minimalJpeg();
    const out = injectXmpIntoJpeg(jpeg, packet);
    expect(Array.from(out.slice(0, 2))).toEqual([0xff, 0xd8]);
    expect(Array.from(out.slice(2, 4))).toEqual([0xff, 0xe0]);
    expect(Array.from(out.slice(20, 22))).toEqual([0xff, 0xe1]);
    expect(Array.from(out.slice(-10))).toEqual(Array.from(jpeg.slice(-10)));
    expect(readEmbeddedXmp(out)).toBe(packet);
    expect(parseXmp(readEmbeddedXmp(out) ?? '').meta).toEqual(FULL_META);
  });

  it('places the segment after an APP1 Exif segment', () => {
    const exif = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
    const base = minimalJpeg();
    const jpeg = Uint8Array.from([...base.slice(0, 20), ...exif, ...base.slice(20)]);
    const out = injectXmpIntoJpeg(jpeg, packet);
    expect(Array.from(out.slice(20, 30))).toEqual(exif);
    expect(new TextDecoder('latin1').decode(out.slice(34, 63))).toBe('http://ns.adobe.com/xap/1.0/\0');
  });

  it('replaces an existing XMP segment, leaving exactly one', () => {
    const once = injectXmpIntoJpeg(minimalJpeg(), buildXmpSidecar({ rating: 1 }));
    const twice = injectXmpIntoJpeg(once, packet);
    expect(countXmpSegments(twice)).toBe(1);
    expect(readEmbeddedXmp(twice)).toBe(packet);
  });

  it('never mutates the input array', () => {
    const jpeg = minimalJpeg();
    const before = Array.from(jpeg);
    const out = injectXmpIntoJpeg(jpeg, packet);
    expect(Array.from(jpeg)).toEqual(before);
    expect(out).not.toBe(jpeg);
  });

  it('throws on non-JPEG input', () => {
    expect(() => injectXmpIntoJpeg(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]), packet)).toThrow(/Not a JPEG/);
    expect(() => injectXmpIntoJpeg(new Uint8Array(0), packet)).toThrow(/Not a JPEG/);
  });

  it('throws when the packet is too large for one segment', () => {
    const big = 'x'.repeat(MAX_XMP_PACKET_BYTES + 1);
    expect(() => injectXmpIntoJpeg(minimalJpeg(), big)).toThrow(/at most 65502/);
    expect(() => injectXmpIntoJpeg(minimalJpeg(), 'x'.repeat(MAX_XMP_PACKET_BYTES))).not.toThrow();
  });

  it('returns null for a JPEG without XMP and for empty input', () => {
    expect(readEmbeddedXmp(minimalJpeg())).toBeNull();
    expect(readEmbeddedXmp(new Uint8Array(0))).toBeNull();
  });

  it('scans non-JPEG files (TIFF/DNG/raw) for an embedded packet', () => {
    const encoder = new TextEncoder();
    const tiffLike = Uint8Array.from([0x49, 0x49, 0x2a, 0x00, 0x00, 0x01, ...encoder.encode(packet), 0x00, 0xff, 0x10]);
    expect(readEmbeddedXmp(tiffLike)).toBe(packet);
    const bare = '<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>';
    expect(readEmbeddedXmp(Uint8Array.from([0x4d, 0x4d, ...encoder.encode(bare), 0x00]))).toBe(bare);
  });
});

describe('sidecarNameFor', () => {
  it.each([
    ['IMG_0001.CR3', 'IMG_0001.xmp'],
    ['photo.final.NEF', 'photo.final.xmp'],
    ['scan', 'scan.xmp'],
    ['shoots/2026/IMG_0002.dng', 'shoots/2026/IMG_0002.xmp'],
    ['shoots.v2/raw', 'shoots.v2/raw.xmp'],
    ['C:\\Photos\\DSC_1.ARW', 'C:\\Photos\\DSC_1.xmp'],
    ['.hidden', '.hidden.xmp'],
  ])('%s → %s', (input, expected) => {
    expect(sidecarNameFor(input)).toBe(expected);
  });
});
