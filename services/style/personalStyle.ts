/**
 * Personal style: learns a photographer's look from photos they have already edited. Each setting is averaged, and an
 * average that varies a lot from photo to photo (exposure, usually) is pulled back towards neutral, because a setting
 * that changes every time is a correction for that photo rather than part of the look. Photos are also grouped by how
 * bright the scene was, from EXIF, so a style can treat daylight and a dark church differently. All local.
 */
import type { EditRecipe } from '../generated/EditRecipe';
import type { ExifSummary } from '../catalog/types';
import { evalCurve, isStraight } from '../colour/curve';
import { createDefaultRecipe } from '../variantManager';
import { sanitizeRecipe } from '../webglPreview';
import { balanceSetting, balanceVector, LOOK_BALANCE, LOOK_BANDS, LOOK_CURVES, LOOK_KEYS, LOOK_NUMBERS, type Rgb } from './blendRecipe';

export type Lighting = 'daylight' | 'indoor' | 'low';
export const LIGHTINGS: readonly { readonly id: Lighting; readonly label: string }[] = Object.freeze([
  { id: 'daylight', label: 'Daylight' },
  { id: 'indoor', label: 'Indoor' },
  { id: 'low', label: 'Low light' },
]);

/** Fewest edited photos a style, or one lighting condition of it, is learned from. */
export const MIN_PHOTOS = 3;

export interface LearnedLook {
  readonly count: number;
  /** Look settings to apply (geometry and retouch are never part of a style). */
  readonly settings: Partial<EditRecipe>;
  /** Standard deviation of each numeric setting across the photos. */
  readonly spread: Readonly<Record<string, number>>;
}

export interface PersonalStyle {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly all: LearnedLook;
  readonly byLight: Partial<Record<Lighting, LearnedLook>>;
}

export interface EditedPhoto {
  readonly recipe?: EditRecipe;
  readonly exif?: ExifSummary;
}

/** Scene brightness from the exposure (EV at ISO 100); undefined when EXIF does not say. */
export function lightingOf(exif: ExifSummary | undefined): Lighting | undefined {
  const { fNumber, exposureTime, iso } = exif ?? {};
  if (!fNumber || !exposureTime || !iso || fNumber <= 0 || exposureTime <= 0 || iso <= 0) return undefined;
  const ev = Math.log2(fNumber ** 2 / exposureTime) - Math.log2(iso / 100);
  if (ev >= 11) return 'daylight';
  return ev >= 6 ? 'indoor' : 'low';
}

const neutral = createDefaultRecipe();

/** True when any part of the photo's look has been changed. */
export function isEdited(recipe: EditRecipe | undefined): recipe is EditRecipe {
  return Boolean(recipe) && LOOK_KEYS.some((k) => JSON.stringify(recipe?.[k] ?? neutral[k]) !== JSON.stringify(neutral[k]));
}

const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

function meanAndSpread(v: readonly number[]): { mean: number; spread: number } {
  const m = mean(v);
  return { mean: m, spread: Math.sqrt(mean(v.map((x) => (x - m) ** 2))) };
}

/** How much of an average to trust: 1 when every photo agrees, towards 0 when they scatter around neutral. */
const trust = (change: number, spread: number) => (change === 0 ? 0 : change ** 2 / (change ** 2 + spread ** 2));

function learnNumber(values: readonly number[], def: number): { value: number; spread: number } {
  const s = meanAndSpread(values.map((v) => v - def));
  return { value: def + s.mean * trust(s.mean, s.spread), spread: s.spread };
}

const CURVE_SAMPLES = 9;

function learnCurve(curves: readonly EditRecipe['curve_rgb'][]): [number, number][] {
  if (curves.every((c) => c.length < 2)) return [];
  const points = Array.from({ length: CURVE_SAMPLES }, (_, i): [number, number] => {
    const x = i / (CURVE_SAMPLES - 1);
    return [x, learnNumber(curves.map((c) => evalCurve(c, x)), x).value];
  });
  return isStraight(points) ? [] : points;
}

/** The look of a group of edited photos. */
export function learnLook(recipes: readonly EditRecipe[]): LearnedLook {
  if (recipes.length === 0) throw new Error('No edited photos');
  const full = recipes.map((r) => sanitizeRecipe(r));
  const numbers = LOOK_NUMBERS.map((k) => [k, learnNumber(full.map((r) => r[k]), neutral[k])] as const);
  const bands = LOOK_BANDS.map((k) => [k, neutral[k].map((def, i) => learnNumber(full.map((r) => r[k][i]), def).value)] as const);
  const balance = LOOK_BALANCE.flatMap(([hueKey, amountKey]) => {
    const pushes = full.map((r) => balanceVector(r[hueKey], r[amountKey]));
    const centre = [0, 1, 2].map((c) => mean(pushes.map((p) => p[c])));
    const size = Math.hypot(...centre);
    const spread = Math.sqrt(mean(pushes.map((p) => p.reduce((t, v, c) => t + (v - centre[c]) ** 2, 0))));
    const s = balanceSetting(centre.map((v) => v * trust(size, spread)) as unknown as Rgb);
    return [[hueKey, s.hue], [amountKey, s.amount]] as const;
  });
  return {
    count: full.length,
    settings: {
      ...Object.fromEntries(numbers.map(([k, s]) => [k, s.value])),
      ...Object.fromEntries(LOOK_CURVES.map((k) => [k, learnCurve(full.map((r) => r[k]))])),
      ...Object.fromEntries(bands),
      ...Object.fromEntries(balance),
      bw_enabled: full.filter((r) => r.bw_enabled).length * 2 > full.length,
    },
    spread: Object.fromEntries(numbers.map(([k, s]) => [k, s.spread])),
  };
}

/** Learns a named style from the edited photos among `photos`; null when there are too few of them. */
export function learnStyle(name: string, photos: readonly EditedPhoto[], now = Date.now()): PersonalStyle | null {
  const edited = photos.filter((p): p is EditedPhoto & { recipe: EditRecipe } => isEdited(p.recipe));
  if (edited.length < MIN_PHOTOS) return null;
  const groups = LIGHTINGS.flatMap(({ id }) => {
    const group = edited.filter((p) => lightingOf(p.exif) === id);
    return group.length >= MIN_PHOTOS ? [[id, learnLook(group.map((p) => p.recipe))] as const] : [];
  });
  return {
    id: crypto.randomUUID(),
    name: name.trim() || 'My style',
    createdAt: now,
    all: learnLook(edited.map((p) => p.recipe)),
    byLight: Object.fromEntries(groups),
  };
}

/** A photo's recipe with the style applied in full; the style's own answer for that photo's light when it has one. */
export function applyStyle(recipe: EditRecipe, style: PersonalStyle, exif?: ExifSummary): EditRecipe {
  const light = lightingOf(exif);
  const look = (light && style.byLight[light]) ?? style.all;
  return sanitizeRecipe({ ...recipe, ...look.settings });
}

/* ---------- storage ---------- */

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function readLook(raw: unknown): LearnedLook | null {
  if (!isObject(raw) || !isObject(raw.settings)) return null;
  const clean = sanitizeRecipe({ ...neutral, ...(raw.settings as Partial<EditRecipe>) });
  return {
    count: typeof raw.count === 'number' ? raw.count : 0,
    settings: Object.fromEntries(LOOK_KEYS.map((k) => [k, clean[k]])),
    spread: isObject(raw.spread) ? (raw.spread as Record<string, number>) : {},
  };
}

/** Styles read back from the catalog; anything unreadable is dropped. */
export function sanitizeStyles(raw: unknown): readonly PersonalStyle[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s): PersonalStyle[] => {
    if (!isObject(s) || typeof s.id !== 'string' || typeof s.name !== 'string') return [];
    const all = readLook(s.all);
    if (!all) return [];
    const lights = isObject(s.byLight) ? s.byLight : {};
    const byLight = LIGHTINGS.flatMap(({ id }) => {
      const look = readLook(lights[id]);
      return look ? [[id, look] as const] : [];
    });
    return [{ id: s.id, name: s.name, createdAt: typeof s.createdAt === 'number' ? s.createdAt : 0, all, byLight: Object.fromEntries(byLight) }];
  });
}
