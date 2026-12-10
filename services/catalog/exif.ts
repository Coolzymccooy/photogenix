/** EXIF capture data on import, via exifr (handles JPEG, HEIC, TIFF/DNG and most raw containers). */
import type { ExifSummary } from './types';

type ExifRecord = Record<string, unknown>;

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

function isoDate(v: unknown): string | undefined {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  return str(v);
}

/** Maps exifr's merged output to our summary. Pure, for testing. */
export function summariseExif(raw: ExifRecord | null | undefined): ExifSummary | undefined {
  if (!raw) return undefined;
  const summary: ExifSummary = {
    cameraMake: str(raw.Make),
    cameraModel: str(raw.Model),
    lens: str(raw.LensModel) ?? str(raw.Lens) ?? str(raw.LensInfo),
    iso: num(raw.ISO) ?? num(raw.ISOSpeedRatings),
    exposureTime: num(raw.ExposureTime),
    fNumber: num(raw.FNumber),
    focalLength: num(raw.FocalLength),
    capturedAt: isoDate(raw.DateTimeOriginal) ?? isoDate(raw.CreateDate),
    width: num(raw.ExifImageWidth) ?? num(raw.ImageWidth),
    height: num(raw.ExifImageHeight) ?? num(raw.ImageHeight),
  };
  const defined = Object.fromEntries(Object.entries(summary).filter(([, v]) => v !== undefined));
  return Object.keys(defined).length > 0 ? (defined as ExifSummary) : undefined;
}

/** Reads EXIF from a file. Returns undefined when the file has none or cannot be parsed (never throws). */
export async function readExif(file: Blob): Promise<ExifSummary | undefined> {
  try {
    const exifr = await import('exifr');
    const raw = (await exifr.parse(file, { tiff: true, exif: true, gps: false, xmp: false, iptc: false })) as ExifRecord | undefined;
    return summariseExif(raw);
  } catch (err) {
    console.warn('[photogenix-exif] could not read EXIF', err);
    return undefined;
  }
}

/** "1/250", "0.5", "2" — for display. */
export function formatShutter(seconds: number | undefined): string | undefined {
  if (seconds === undefined || seconds <= 0) return undefined;
  if (seconds >= 1) return `${Math.round(seconds * 10) / 10} s`;
  return `1/${Math.round(1 / seconds)}`;
}

/** Short capture line for the viewer footer and histogram: ISO 400 · 1/250 · f/2.8 · 85 mm. */
export function captureLine(e: ExifSummary | undefined): readonly string[] {
  if (!e) return [];
  return [
    e.iso !== undefined ? `ISO ${e.iso}` : undefined,
    formatShutter(e.exposureTime),
    e.fNumber !== undefined ? `f/${e.fNumber}` : undefined,
    e.focalLength !== undefined ? `${Math.round(e.focalLength)} mm` : undefined,
  ].filter((s): s is string => Boolean(s));
}
