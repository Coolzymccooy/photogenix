/** Mixing two looks: what the Amount slider of Match look and Personal style does. Pure. */
import type { EditRecipe } from '../generated/EditRecipe';
import type { NumericRecipeKey } from '../controls/paramRegistry';
import { evalCurve, isStraight, type CurvePoint } from '../colour/curve';
import { sanitizeRecipe } from '../webglPreview';

/** Numeric settings that belong to a look. Crop, rotation and retouch belong to the photo, so they never move. */
export const LOOK_NUMBERS: readonly NumericRecipeKey[] = Object.freeze([
  'exposure_ev', 'contrast', 'temperature_k', 'tint', 'saturation', 'highlights', 'shadows', 'whites', 'blacks',
  'vibrance', 'clarity', 'dehaze', 'vignette', 'sharpen', 'denoise', 'grain',
  'levels_in_black', 'levels_in_white', 'levels_gamma', 'levels_out_black', 'levels_out_white',
  'bw_red', 'bw_yellow', 'bw_green', 'bw_cyan', 'bw_blue', 'bw_magenta',
] as const);

export const LOOK_CURVES = Object.freeze(['curve_rgb', 'curve_red', 'curve_green', 'curve_blue'] as const);
export const LOOK_BANDS = Object.freeze(['hsl_hue', 'hsl_saturation', 'hsl_lightness'] as const);
export const LOOK_BALANCE = Object.freeze([
  ['cb_shadow_hue', 'cb_shadow_amount'],
  ['cb_mid_hue', 'cb_mid_amount'],
  ['cb_highlight_hue', 'cb_highlight_amount'],
] as const);

export const LOOK_KEYS: readonly (keyof EditRecipe)[] = Object.freeze([
  ...LOOK_NUMBERS, ...LOOK_CURVES, ...LOOK_BANDS, ...LOOK_BALANCE.flat(), 'bw_enabled',
] as const);

export type Rgb = readonly [number, number, number];

const luma = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Fully saturated colour of a hue, as the engine's `hue_colour`. */
function hueColour(hue: number): Rgb {
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const table: readonly Rgb[] = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]];
  return table[Math.min(5, Math.floor(h))];
}

/** A colour balance setting as a luma-neutral push; mixing pushes mixes settings without hue wrap-around trouble. */
export function balanceVector(hue: number, amount: number): Rgb {
  const c = hueColour(hue);
  const y = luma(c);
  return [0, 1, 2].map((i) => ((c[i] - y) * amount) / 100) as unknown as Rgb;
}

/** The colour balance setting behind a luma-neutral push. */
export function balanceSetting(v: Rgb): { readonly hue: number; readonly amount: number } {
  const max = Math.max(...v);
  const d = max - Math.min(...v);
  if (d < 1e-6) return { hue: 0, amount: 0 };
  const [r, g, b] = v;
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: (h * 60 + 360) % 360, amount: Math.min(100, d * 100) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function blendCurves(a: readonly CurvePoint[], b: readonly CurvePoint[], t: number): [number, number][] {
  if (a.length < 2 && b.length < 2) return [];
  const own = [...new Set([0, 1, ...a.map((p) => p[0]), ...b.map((p) => p[0])])].sort((x, y) => x - y);
  // The engine keeps 16 points at least 0.01 apart; a busier union is sampled evenly instead.
  const fits = own.length <= 16 && own.every((x, i) => i === 0 || x - own[i - 1] >= 0.01);
  const xs = fits ? own : Array.from({ length: 16 }, (_, i) => i / 15);
  const pts = xs.map((x): [number, number] => [x, lerp(evalCurve(a, x), evalCurve(b, x), t)]);
  return isStraight(pts) ? [] : pts;
}

/** `base` moved `amount` percent of the way to `target`'s look. 0 is `base` itself; 100 is `target`'s look exactly. */
export function blendLook(base: EditRecipe, target: EditRecipe, amount: number): EditRecipe {
  const t = Math.min(1, Math.max(0, amount / 100));
  if (t === 0) return base;
  const pick = (keys: readonly (keyof EditRecipe)[]) => Object.fromEntries(keys.map((k) => [k, target[k]]));
  if (t === 1) return sanitizeRecipe({ ...base, ...pick(LOOK_KEYS) });
  const numbers = Object.fromEntries(LOOK_NUMBERS.map((k) => [k, lerp(base[k], target[k], t)]));
  const curves = Object.fromEntries(LOOK_CURVES.map((k) => [k, blendCurves(base[k], target[k], t)]));
  const bands = Object.fromEntries(LOOK_BANDS.map((k) => [k, base[k].map((v, i) => lerp(v, target[k][i], t))]));
  const balance = Object.fromEntries(
    LOOK_BALANCE.flatMap(([hueKey, amountKey]) => {
      const a = balanceVector(base[hueKey], base[amountKey]);
      const b = balanceVector(target[hueKey], target[amountKey]);
      const s = balanceSetting([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]);
      return [[hueKey, s.hue], [amountKey, s.amount]];
    }),
  );
  return sanitizeRecipe({ ...base, ...numbers, ...curves, ...bands, ...balance, bw_enabled: t >= 0.5 ? target.bw_enabled : base.bw_enabled });
}

/**
 * A look worked out from `before`, carried onto `latest` when the photo was edited meanwhile: only the settings the
 * look moved come across. A colour balance hue and its amount travel together, as one setting.
 */
export function rebaseLook(before: EditRecipe, target: EditRecipe, latest: EditRecipe): EditRecipe {
  const moved = (k: keyof EditRecipe) => JSON.stringify(before[k]) !== JSON.stringify(target[k]);
  const balance = LOOK_BALANCE.filter((pair) => pair.some(moved)).flat();
  const keys = [...LOOK_KEYS.filter(moved), ...balance];
  return { ...latest, ...Object.fromEntries(keys.map((k) => [k, target[k]])) };
}
