/** Adjustment layers: sanitising (mirrors engine/core/src/layers/model.rs), list edits, and editing "through" a layer. */
import type { AdjustmentLayer } from '../generated/AdjustmentLayer';
import type { BrushStroke } from '../generated/BrushStroke';
import type { EditRecipe } from '../generated/EditRecipe';
import type { LayerAdjustments } from '../generated/LayerAdjustments';
import type { LayerMask } from '../generated/LayerMask';
import type { RangeMask } from '../generated/RangeMask';
import { createDefaultRecipe, neutralColourTools } from '../variantManager';
import { sanitizeRecipe } from '../webglPreview';

export const MAX_LAYERS = 16;
export const MAX_STROKES = 256;
export const MAX_STROKE_POINTS = 256;
export const MAX_LAYER_NAME = 40;

type SharedKey = Exclude<keyof LayerAdjustments, 'smooth'>;

/** Recipe fields a layer has too: the tools that edit the selected layer instead of the photo. */
export const LAYER_KEYS: readonly SharedKey[] = Object.freeze([
  'exposure_ev',
  'contrast',
  'temperature_k',
  'tint',
  'saturation',
  'vibrance',
  'highlights',
  'shadows',
  'whites',
  'blacks',
  'clarity',
  'dehaze',
  ...(Object.keys(neutralColourTools()) as SharedKey[]),
]);

function pick(from: Partial<EditRecipe>): Omit<LayerAdjustments, 'smooth'> {
  return Object.fromEntries(LAYER_KEYS.map((k) => [k, from[k]])) as Omit<LayerAdjustments, 'smooth'>;
}

export const neutralAdjustments = (): LayerAdjustments => ({ ...pick(createDefaultRecipe()), smooth: 0 });
export const neutralRange = (): RangeMask => ({ luma_min: 0, luma_max: 100, luma_feather: 10, colour: null, colour_tolerance: 30 });
export const emptyMask = (): LayerMask => ({ fill: false, linear: null, radial: null, strokes: [], invert: false, range: neutralRange() });

export function newLayer(name: string, over: Partial<AdjustmentLayer> = {}): AdjustmentLayer {
  return { name, enabled: true, opacity: 100, mask: emptyMask(), adjust: neutralAdjustments(), ...over };
}

/** Whether a layer's adjustments would change nothing. */
export function isNeutral(adjust: LayerAdjustments): boolean {
  const neutral = neutralAdjustments();
  return (Object.keys(neutral) as (keyof LayerAdjustments)[]).every((k) => JSON.stringify(adjust[k]) === JSON.stringify(neutral[k]));
}

/* ---------- sanitising ---------- */

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const num = (v: unknown, lo: number, hi: number, fallback: number) => (finite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const list = <T>(v: readonly T[] | null | undefined): readonly T[] => (Array.isArray(v) ? v : []);
const point = (p: unknown): [number, number] | null =>
  Array.isArray(p) && finite(p[0]) && finite(p[1]) ? [num(p[0], -2, 3, 0), num(p[1], -2, 3, 0)] : null;

function sanitizeStroke(s: Partial<BrushStroke>): BrushStroke | null {
  const pts = list(s.points).map(point).filter((p): p is [number, number] => p !== null);
  if (pts.length === 0) return null;
  const n = pts.length;
  return {
    points:
      n <= MAX_STROKE_POINTS ? pts : Array.from({ length: MAX_STROKE_POINTS }, (_, i) => pts[Math.floor((i * (n - 1)) / (MAX_STROKE_POINTS - 1))]),
    radius: num(s.radius, 0.001, 0.5, 0.05),
    hardness: num(s.hardness, 0, 100, 50),
    flow: num(s.flow, 0, 100, 100),
    erase: Boolean(s.erase),
  };
}

function sanitizeMask(m: Partial<LayerMask> | undefined): LayerMask {
  const [start, end] = [point(m?.linear?.start), point(m?.linear?.end)];
  const r = m?.radial;
  const centre = point(r?.centre);
  const radius = r && Array.isArray(r.radius) && r.radius.every(finite) ? r.radius : null;
  const range = m?.range;
  const lumaMin = num(range?.luma_min, 0, 100, 0);
  const colour = range?.colour;
  return {
    fill: Boolean(m?.fill),
    linear: start && end && (start[0] !== end[0] || start[1] !== end[1]) ? { start, end } : null,
    radial:
      centre && radius
        ? {
            centre,
            radius: [num(radius[0], 0.001, 4, 0.1), num(radius[1], 0.001, 4, 0.1)],
            angle: num(r?.angle, -360, 360, 0),
            feather: num(r?.feather, 0, 100, 50),
          }
        : null,
    strokes: list(m?.strokes).map(sanitizeStroke).filter((s): s is BrushStroke => s !== null).slice(0, MAX_STROKES),
    invert: Boolean(m?.invert),
    range: {
      luma_min: lumaMin,
      luma_max: Math.max(lumaMin, num(range?.luma_max, 0, 100, 100)),
      luma_feather: num(range?.luma_feather, 0, 100, 10),
      colour:
        Array.isArray(colour) && colour.length === 3 && colour.every(finite)
          ? (colour.map((v) => num(v, 0, 1, 0)) as [number, number, number])
          : null,
      colour_tolerance: num(range?.colour_tolerance, 0, 100, 30),
    },
  };
}

export function sanitizeAdjustments(a: Partial<LayerAdjustments> | undefined): LayerAdjustments {
  return { ...pick(sanitizeRecipe((a ?? {}) as Partial<EditRecipe>)), smooth: num(a?.smooth, 0, 100, 0) };
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;
export const cleanName = (name: unknown): string => [...String(name ?? '').replace(CONTROL, '')].slice(0, MAX_LAYER_NAME).join('');

/** Mirrors Rust `sanitize_layers`. */
export function sanitizeLayers(layers: readonly Partial<AdjustmentLayer>[] | undefined): AdjustmentLayer[] {
  return list(layers)
    .slice(0, MAX_LAYERS)
    .map((l) => ({
      name: cleanName(l.name),
      enabled: l.enabled !== false,
      opacity: num(l.opacity, 0, 100, 100),
      mask: sanitizeMask(l.mask),
      adjust: sanitizeAdjustments(l.adjust),
    }));
}

/* ---------- list edits (pure) ---------- */

export function updateLayer(recipe: EditRecipe, index: number, change: (l: AdjustmentLayer) => AdjustmentLayer): EditRecipe {
  return { ...recipe, layers: recipe.layers.map((l, i) => (i === index ? change(l) : l)) };
}

export const updateMask = (recipe: EditRecipe, index: number, change: Partial<LayerMask>): EditRecipe =>
  updateLayer(recipe, index, (l) => ({ ...l, mask: { ...l.mask, ...change } }));

/** `null` when the photo already has every layer it may have. */
export function addLayer(recipe: EditRecipe, layer: AdjustmentLayer): EditRecipe | null {
  return recipe.layers.length >= MAX_LAYERS ? null : { ...recipe, layers: [...recipe.layers, layer] };
}

export const removeLayer = (recipe: EditRecipe, index: number): EditRecipe => ({ ...recipe, layers: recipe.layers.filter((_, i) => i !== index) });

/** Moves a layer up (+1, applied later) or down (-1). */
export function moveLayer(recipe: EditRecipe, index: number, dir: 1 | -1): EditRecipe {
  const to = index + dir;
  if (to < 0 || to >= recipe.layers.length) return recipe;
  const without = recipe.layers.filter((_, i) => i !== index);
  return { ...recipe, layers: [...without.slice(0, to), recipe.layers[index], ...without.slice(to)] };
}

/** "Layer 1", "Layer 2"…: the first not taken. */
export function nextLayerName(layers: readonly AdjustmentLayer[]): string {
  const taken = new Set(layers.map((l) => l.name));
  const n = Array.from({ length: layers.length + 1 }, (_, i) => i + 1).find((i) => !taken.has(`Layer ${i}`));
  return `Layer ${n}`;
}

/* ---------- editing through a layer ---------- */

/** The recipe as the Adjust tools see it while a layer is selected: the layer's values in place of the photo's. */
export function viewThroughLayer(recipe: EditRecipe, index: number): EditRecipe {
  const layer = recipe.layers[index];
  return layer ? { ...recipe, ...pick(layer.adjust) } : recipe;
}

/** Puts an edited view back: the fields a layer has go to the layer, everything else to the photo. */
export function foldIntoLayer(recipe: EditRecipe, index: number, edited: EditRecipe): EditRecipe {
  if (!recipe.layers[index]) return edited;
  return updateLayer({ ...edited, ...pick(recipe) }, index, (l) => ({ ...l, adjust: { ...l.adjust, ...pick(edited) } }));
}
