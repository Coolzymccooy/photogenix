/**
 * Metadata gathered at import: EXIF capture data, XMP embedded in the file, and XMP sidecars imported alongside
 * (IMG_0001.CR3 + IMG_0001.xmp). Sidecar values win over embedded ones, as in Lightroom and Capture One.
 */
import type { ExifSummary, PortableMetadata } from './types';
import { readExif } from './exif';
import { parseXmp, readEmbeddedXmp } from './xmp';

/** Base name without extension, lowercased: the key that pairs a photo with its sidecar. */
export function baseKey(fileName: string): string {
  const name = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = name.lastIndexOf('.');
  return (dot > 0 ? name.slice(0, dot) : name).toLowerCase();
}

/**
 * Pairs a photo with its sidecar: folder (from `webkitRelativePath` on folder imports, empty for flat selections) plus
 * base name, so day1/IMG_0001 and day2/IMG_0001 never share metadata.
 */
export function pairKey(file: { name: string; webkitRelativePath?: string }): string {
  const rel = file.webkitRelativePath ?? '';
  const slash = rel.lastIndexOf('/');
  const dir = slash >= 0 ? rel.slice(0, slash).toLowerCase() : '';
  return `${dir}/${baseKey(file.name)}`;
}

export function isSidecar(file: { name: string }): boolean {
  return file.name.toLowerCase().endsWith('.xmp');
}

export async function readSidecars(files: readonly File[]): Promise<ReadonlyMap<string, PortableMetadata>> {
  const entries = await Promise.all(
    files.filter(isSidecar).map(async (f) => {
      try {
        return [pairKey(f), parseXmp(await f.text()).meta] as const;
      } catch (err) {
        console.warn('[photogenix-import] unreadable sidecar', f.name, err);
        return null;
      }
    }),
  );
  return new Map(entries.filter((e): e is readonly [string, PortableMetadata] => e !== null));
}

/** XMP packets sit near the start of JPEG and most raw files; 1 MB covers them without reading whole raws. */
const EMBEDDED_SCAN_BYTES = 1024 * 1024;

async function readEmbedded(file: File): Promise<PortableMetadata | undefined> {
  try {
    const head = new Uint8Array(await file.slice(0, EMBEDDED_SCAN_BYTES).arrayBuffer());
    const xml = readEmbeddedXmp(head);
    return xml ? parseXmp(xml).meta : undefined;
  } catch {
    return undefined;
  }
}

export interface ImportedMetadata {
  readonly exif?: ExifSummary;
  readonly meta?: PortableMetadata;
}

const hasAny = (m: PortableMetadata | undefined): m is PortableMetadata => Boolean(m && Object.values(m).some((v) => v !== undefined));

export async function readImportMetadata(file: File, sidecar: PortableMetadata | undefined): Promise<ImportedMetadata> {
  const [exif, embedded] = await Promise.all([readExif(file), readEmbedded(file)]);
  const merged = { ...(embedded ?? {}), ...(sidecar ?? {}) };
  return { exif, meta: hasAny(merged) ? merged : undefined };
}
