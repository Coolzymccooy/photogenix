/** The 16 browser sort orders (capability map §4.2). Stable, never mutates the input. */
import type { ProjectItem } from '../../types';
import { COLOR_TAGS } from '../library';

export type SortKey =
  | 'captured'
  | 'imported'
  | 'name'
  | 'rating'
  | 'colour'
  | 'pick'
  | 'type'
  | 'iso'
  | 'aperture'
  | 'shutter'
  | 'focal'
  | 'camera'
  | 'lens'
  | 'pixels'
  | 'sharpness'
  | 'edited';

export const SORT_ORDERS: readonly { key: SortKey; label: string }[] = Object.freeze([
  { key: 'captured', label: 'Capture time' },
  { key: 'imported', label: 'Import order' },
  { key: 'name', label: 'File name' },
  { key: 'rating', label: 'Rating' },
  { key: 'colour', label: 'Colour tag' },
  { key: 'pick', label: 'Pick' },
  { key: 'type', label: 'File type' },
  { key: 'iso', label: 'ISO' },
  { key: 'aperture', label: 'Aperture' },
  { key: 'shutter', label: 'Shutter' },
  { key: 'focal', label: 'Focal length' },
  { key: 'camera', label: 'Camera' },
  { key: 'lens', label: 'Lens' },
  { key: 'pixels', label: 'Pixel count' },
  { key: 'sharpness', label: 'Sharpness' },
  { key: 'edited', label: 'Edited first' },
]);

type Value = number | string | undefined;

const PICK_ORDER = { pick: 0, undefined: 1, reject: 2 } as const;

function hasEdits(item: ProjectItem): boolean {
  const r = item.recipe;
  if ((item.variants?.length ?? 1) > 1) return true;
  if (!r) return false;
  return (
    r.exposure_ev !== 0 || r.contrast !== 0 || r.temperature_k !== 5500 || r.tint !== 0 || r.saturation !== 0 ||
    r.highlights !== 0 || r.shadows !== 0 || r.whites !== 0 || r.blacks !== 0 || r.vibrance !== 0 || r.clarity !== 0 ||
    r.dehaze !== 0 || r.vignette !== 0 || r.sharpen !== 0 || r.denoise !== 0 || r.grain !== 0 || r.rotation_deg !== 0 ||
    r.rotate_90_steps !== 0 || r.flip_h || r.flip_v || r.keystone_v !== 0 || r.keystone_h !== 0 ||
    r.crop_x !== 0 || r.crop_y !== 0 || r.crop_w !== 1 || r.crop_h !== 1
  );
}

function valueOf(item: ProjectItem, key: SortKey): Value {
  const e = item.exif;
  switch (key) {
    case 'captured':
      return e?.capturedAt ? Date.parse(e.capturedAt) : undefined;
    case 'imported':
      return item.importedAt;
    case 'name':
      return (item.fileName ?? '').toLowerCase();
    case 'rating':
      return -(item.rating ?? 0);
    case 'colour':
      return item.colorTag ? COLOR_TAGS.findIndex((t) => t.id === item.colorTag) : undefined;
    case 'pick':
      return PICK_ORDER[String(item.pick) as keyof typeof PICK_ORDER];
    case 'type':
      return item.fileExtension;
    case 'iso':
      return e?.iso;
    case 'aperture':
      return e?.fNumber;
    case 'shutter':
      return e?.exposureTime;
    case 'focal':
      return e?.focalLength;
    case 'camera':
      return [e?.cameraMake, e?.cameraModel].filter(Boolean).join(' ').toLowerCase() || undefined;
    case 'lens':
      return e?.lens?.toLowerCase();
    case 'pixels':
      return e?.width && e?.height ? -(e.width * e.height) : undefined;
    case 'sharpness':
      return item.sharpness === undefined ? undefined : -item.sharpness;
    case 'edited':
      return hasEdits(item) ? 0 : 1;
    default:
      return undefined;
  }
}

function compare(a: Value, b: Value): number {
  if (a === undefined && b === undefined) return 0;
  if (a === undefined) return 1; // missing values sort last
  if (b === undefined) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

export function sortItems(items: readonly ProjectItem[], key: SortKey, descending = false): readonly ProjectItem[] {
  const indexed = items.map((item, i) => ({ item, i, v: valueOf(item, key) }));
  indexed.sort((x, y) => {
    const c = compare(x.v, y.v);
    const dir = descending && x.v !== undefined && y.v !== undefined ? -c : c;
    return dir !== 0 ? dir : x.i - y.i;
  });
  return indexed.map((x) => x.item);
}
