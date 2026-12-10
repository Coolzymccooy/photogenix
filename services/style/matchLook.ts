/**
 * Match look: finds the slider values that make one photo look like another. The photo is rendered by the real engine
 * at each step and measured, so every setting it returns is an ordinary, editable slider. Deterministic, on-device.
 */
import type { EditRecipe } from '../generated/EditRecipe';
import { whiteBalanceGains } from '../colour/autoAdjust';
import { evalCurve, type CurvePoint } from '../colour/curve';
import { balanceSetting, balanceVector, LOOK_BALANCE, type Rgb } from './blendRecipe';
import { LOOK_QUANTILES, lookDistance, measureLook, srgbToLinear, type LookStats } from './lookStats';

export interface RenderedPixels {
  readonly rgba: Uint8Array | Uint8ClampedArray;
}

export type LookRenderer = (recipe: EditRecipe) => Promise<RenderedPixels>;

/** Looks closer than this are the same look, so nothing moves. */
const SAME_LOOK = 0.004;
/** A later step is kept only when it brings the photo at least this much closer. */
const WORTH_KEEPING = 0.001;
const BASE_PASSES = 6;
const FINE_PASSES = 2;

/**
 * How far one match may move each setting from where it was. Two photos never show the same things, so a full
 * statistical match copies scene content (a green garden, a grey wall) as if it were the look. These bounds keep the
 * result a believable edit; matching again goes further.
 */
const LIMITS = Object.freeze({
  ev: 1.5,
  contrast: 30,
  saturation: 30,
  kelvin: 2000,
  /** Looks differ mostly from warm to cool; a big green-magenta difference is nearly always scene content. */
  tint: 15,
  curveShift: 0.05,
  balance: 12,
  hue: 10,
  /** Reds and oranges are skin: their hue barely moves. */
  skinHue: 4,
  bandSaturation: 15,
  /** A colour must cover this share of both photos before the colour editor moves it. */
  bandShare: 0.03,
  monochrome: 0.006,
});

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const around = (v: number, d: number) => clamp(v, -d, d);

/** The recipe a look is measured with: retouch, sharpening, noise and grain change detail, not the look. */
export function measuringRecipe(recipe: EditRecipe): EditRecipe {
  return { ...recipe, faces: [], sharpen: 0, denoise: 0, grain: 0 };
}

export async function measureRendered(render: LookRenderer, recipe: EditRecipe): Promise<LookStats> {
  return measureLook((await render(measuringRecipe(recipe))).rgba);
}

const at = (s: LookStats, q: (typeof LOOK_QUANTILES)[number]) => s.quantiles[LOOK_QUANTILES.indexOf(q)];
/** Stops from mid-grey, the units exposure and contrast work in. */
const stops = (display: number) => Math.log2(Math.max(srgbToLinear(display), 0.0015) / 0.18);

/** `value` kept within `limit` of where the match started. */
const near = (value: number, start: number, limit: number) => clamp(value, start - limit, start + limit);

/**
 * Kelvin and tint whose gains are nearest to the current ones moved by `shift` (log red/green, log blue/green),
 * within reach of where the match started.
 */
function solveWhiteBalance(recipe: EditRecipe, start: EditRecipe, shift: readonly [number, number]): Pick<EditRecipe, 'temperature_k' | 'tint'> {
  const ratios = (k: number, t: number) => {
    const [r, g, b] = whiteBalanceGains(k, t);
    return [Math.log(r / g), Math.log(b / g)] as const;
  };
  const now = ratios(recipe.temperature_k, recipe.tint);
  const want = [now[0] + shift[0], now[1] + shift[1]];
  let best = { temperature_k: recipe.temperature_k, tint: recipe.tint, err: Infinity };
  for (let k = Math.max(2000, start.temperature_k - LIMITS.kelvin); k <= Math.min(12000, start.temperature_k + LIMITS.kelvin); k += 25) {
    for (let t = Math.max(-100, start.tint - LIMITS.tint); t <= Math.min(100, start.tint + LIMITS.tint); t += 1) {
      const r = ratios(k, t);
      const err = (r[0] - want[0]) ** 2 + (r[1] - want[1]) ** 2;
      if (err < best.err) best = { temperature_k: k, tint: t, err };
    }
  }
  return { temperature_k: best.temperature_k, tint: best.tint };
}

/** One step of exposure, contrast, white balance and saturation towards the reference. */
function stepBase(recipe: EditRecipe, start: EditRecipe, src: LookStats, ref: LookStats): EditRecipe {
  const spread = (s: LookStats) => Math.max(0.3, stops(at(s, 0.9)) - stops(at(s, 0.1)));
  const wanted = Math.log2(clamp(spread(ref) / spread(src), 0.7, 1.4)) * 80;
  const contrast = Math.round(clamp(near(recipe.contrast + wanted, start.contrast, LIMITS.contrast), -100, 100));
  const gain = 2 ** ((contrast - recipe.contrast) / 100);
  const gamma = 2 ** (contrast / 100);
  const evMove = (stops(at(ref, 0.5)) - stops(at(src, 0.5)) * gain) / gamma;
  const exposure_ev = Math.round(clamp(near(recipe.exposure_ev + evMove, start.exposure_ev, LIMITS.ev), -5, 5) * 100) / 100;

  const lit = [...src.linear, ...ref.linear].every((m) => m > 1e-4);
  const ratio = (s: LookStats, c: 0 | 2) => Math.log(s.linear[c] / s.linear[1]);
  const shift = [0, 2].map((c) => (ratio(ref, c as 0 | 2) - ratio(src, c as 0 | 2)) / gamma) as [number, number];
  const monochrome = ref.colourfulness < LIMITS.monochrome;
  const readable = lit && !monochrome && src.colourfulness >= LIMITS.monochrome && shift.some((v) => Math.abs(v) > 0.004);
  const wb = readable ? solveWhiteBalance(recipe, start, shift) : {};

  const colour = clamp(ref.colourfulness / Math.max(src.colourfulness, 1e-4), 0.5, 2);
  const wantedSaturation = ((1 + recipe.saturation / 100) * colour - 1) * 100;
  const saturation = monochrome
    ? -100
    : src.colourfulness < 1e-4
      ? recipe.saturation
      : Math.round(clamp(near(wantedSaturation, start.saturation, LIMITS.saturation), -100, 100));
  return { ...recipe, ...wb, exposure_ev, contrast, saturation };
}

/** Curve input that gives `y` on the current curve. */
function inverseCurve(points: readonly CurvePoint[], y: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (evalCurve(points, mid) < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const CURVE_GAP = 0.04;
/** Most the curve's lift may change per unit of input: steeper bends would break up smooth skies and backdrops. */
const CURVE_STEEPNESS = 0.4;

/** Bends the RGB curve so the photo's brightness spread lands nearer the reference's. */
function stepCurve(recipe: EditRecipe, _start: EditRecipe, src: LookStats, ref: LookStats): EditRecipe {
  if (src.quantiles.every((q, i) => Math.abs(q - ref.quantiles[i]) < 0.01)) return recipe;
  const old = recipe.curve_rgb;
  const inner = src.quantiles
    .map((q, i) => ({ x: inverseCurve(old, q), lift: around(ref.quantiles[i] - q, LIMITS.curveShift) * 0.9 }))
    .reduce<{ x: number; lift: number }[]>((acc, p) => {
      const last = acc[acc.length - 1];
      const tooClose = p.x < CURVE_GAP || p.x > 1 - CURVE_GAP || (last && p.x - last.x < CURVE_GAP);
      return tooClose ? acc : [...acc, p];
    }, []);
  const points = [{ x: 0, lift: 0 }, ...inner, { x: 1, lift: 0 }];
  // The lift ramps gently from one point to the next, in both directions.
  const eased = points
    .reduce<typeof points>((acc, p) => {
      const last = acc[acc.length - 1];
      return [...acc, last ? { ...p, lift: near(p.lift, last.lift, (p.x - last.x) * CURVE_STEEPNESS) } : p];
    }, [])
    .reduceRight<typeof points>((acc, p) => {
      const next = acc[0];
      const lift = p.x === 1 ? 0 : p.lift;
      return [{ ...p, lift: next ? near(lift, next.lift, (next.x - p.x) * CURVE_STEEPNESS) : lift }, ...acc];
    }, []);
  // A tone curve only ever rises.
  const rising = eased.reduce<[number, number][]>((acc, { x, lift }) => {
    const floor = acc.length > 0 ? acc[acc.length - 1][1] : 0;
    return [...acc, [Math.round(x * 1000) / 1000, Math.round(clamp(evalCurve(old, x) + lift, floor, 1) * 1000) / 1000]];
  }, []);
  return { ...recipe, curve_rgb: rising };
}

/** The engine moves a pixel this far (display units) at amount 100. */
const BALANCE_STRENGTH = 0.2;

function stepBalance(recipe: EditRecipe, start: EditRecipe, src: LookStats, ref: LookStats): EditRecipe {
  const moved = LOOK_BALANCE.flatMap(([hueKey, amountKey], z) => {
    const origin = balanceVector(start[hueKey], start[amountKey]);
    const now = balanceVector(recipe[hueKey], recipe[amountKey]);
    const weight = Math.min(1, 4 * Math.min(src.zoneShare[z], ref.zoneShare[z]));
    const push = now.map((v, c) => v - origin[c] + ((ref.casts[z][c] - src.casts[z][c]) / BALANCE_STRENGTH) * 0.5 * weight) as unknown as Rgb;
    const scale = Math.min(1, LIMITS.balance / Math.max(1e-6, balanceSetting(push).amount));
    const s = balanceSetting(push.map((v, c) => origin[c] + v * scale) as unknown as Rgb);
    const amount = Math.round(s.amount);
    return amount < 2 ? [[hueKey, 0], [amountKey, 0]] : [[hueKey, Math.round(s.hue) % 360], [amountKey, amount]];
  });
  return { ...recipe, ...Object.fromEntries(moved) };
}

type Bands = EditRecipe['hsl_hue'];

/** Nudges the colours both photos share. */
function stepColours(recipe: EditRecipe, start: EditRecipe, src: LookStats, ref: LookStats): EditRecipe {
  const move = (values: Bands, from: Bands, limit: (i: number) => number, f: (i: number) => number) =>
    values.map((v, i) =>
      src.bands[i].share < LIMITS.bandShare || ref.bands[i].share < LIMITS.bandShare
        ? v
        : Math.round(clamp(near(v + f(i), from[i], limit(i)), -100, 100)),
    ) as Bands;
  return {
    ...recipe,
    hsl_hue: move(recipe.hsl_hue, start.hsl_hue, (i) => (i < 2 ? LIMITS.skinHue : LIMITS.hue), (i) => ((ref.bands[i].hue - src.bands[i].hue) / 30) * 60),
    hsl_saturation: move(recipe.hsl_saturation, start.hsl_saturation, () => LIMITS.bandSaturation, (i) =>
      (ref.bands[i].saturation / Math.max(0.05, src.bands[i].saturation) - 1) * 60,
    ),
  };
}

interface Candidate {
  readonly recipe: EditRecipe;
  readonly stats: LookStats;
  readonly distance: number;
}

/** The settings that make the photo behind `render` look like `reference`, starting from `recipe`. */
export async function matchLook(render: LookRenderer, recipe: EditRecipe, reference: LookStats): Promise<EditRecipe> {
  const evaluate = async (r: EditRecipe): Promise<Candidate> => {
    const stats = await measureRendered(render, r);
    return { recipe: r, stats, distance: lookDistance(stats, reference) };
  };

  const asIs = await evaluate(recipe);
  if (asIs.distance < SAME_LOOK) return recipe;
  const colourReference = reference.colourfulness >= LIMITS.monochrome;
  // A colour look cannot be reached while the photo is in black and white.
  const start = recipe.bw_enabled && colourReference ? await evaluate({ ...recipe, bw_enabled: false }) : asIs;

  let at0 = start;
  let best = start;
  for (let i = 0; i < BASE_PASSES; i += 1) {
    at0 = await evaluate(stepBase(at0.recipe, start.recipe, at0.stats, reference));
    if (at0.distance < best.distance) best = at0;
  }
  for (const step of [stepCurve, stepBalance, stepColours]) {
    for (let i = 0; i < FINE_PASSES; i += 1) {
      const next = await evaluate(step(best.recipe, start.recipe, best.stats, reference));
      if (next.distance > best.distance - WORTH_KEEPING) break;
      best = next;
    }
  }
  return best.recipe;
}
