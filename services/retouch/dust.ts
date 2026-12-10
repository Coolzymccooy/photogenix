/**
 * Sensor dust: small, soft, colourless dark discs on smooth areas (skies, backdrops). Pure maths on arrays, so it is
 * unit tested; `detectDust.ts` builds the arrays from a photo. Deliberately cautious: a missed spot is one click to
 * add, a wrongly healed detail may go unnoticed. Sizes are shares of the photo's long edge.
 */
import { blobs, boxSum, type Spot } from './spots';

export interface DustInput {
  /** Display values 0-1, row-major. */
  readonly red: Float32Array;
  readonly green: Float32Array;
  readonly blue: Float32Array;
  readonly width: number;
  readonly height: number;
  /** Boxes to leave alone (faces), in pixels. */
  readonly skip?: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[];
}

/** A stored spot: centre x and y, and radius as a share of image width, normalised to the uncropped photo. */
export type DustSpot = [number, number, number];

/** The engine's limits (recipe.rs MAX_DUST_SPOTS, MAX_DUST_RADIUS). */
export const DUST_MAX_SPOTS = 200;
export const DUST_MAX_RADIUS = 0.03;

const L = Object.freeze({
  minRadius: 0.0015,
  maxRadius: 0.012,
  /** The surroundings a pixel is compared with. */
  surround: 0.025,
  /** Darkness, as a share of the surrounding luminance: where a spot starts, and what is too dark to be dust. */
  dark: 0.02,
  tooDark: 0.3,
  /**
   * How far the centre must drop below the ring round the spot. Dust is back to the sky's own brightness there; the
   * mottling of a painted backdrop is not. Calibrated 2026-12-10: mottling on real portraits measured up to 0.043
   * against the wider surroundings (22 photos, none with dust).
   */
  minDepth: 0.045,
  /** Surroundings darker than this hide dust, and noise there looks like it. */
  minSurround: 0.12,
  /** Fine detail allowed in the surroundings (mean step from a 3 px average, as a share of luminance). */
  maxTexture: 0.012,
  minSignalToTexture: 4,
  /** Share of the surroundings that must be free of other dark marks. */
  minClear: 0.75,
  maxAspect: 1.6,
  minFill: 0.6,
  /** The three channels must darken alike, within this share of the spot's darkness (plus a little for JPEG noise). */
  maxTint: 0.5,
  tintNoise: 0.02,
  /** The ring round a spot must be even once smooth shading is removed. */
  ringScale: 2.5,
  maxRingSpread: 0.025,
  ringDarkShare: 0.35,
  crowdRadius: 0.05,
  crowdCount: 6,
  healScale: 1.7,
});
const RING_SAMPLES = 32;

const LUMA = [0.2126, 0.7152, 0.0722] as const;

/**
 * True when a spot stands out from the ring round it, and the ring lies inside the photo and is evenly lit, apart
 * from one smooth wave of shading.
 */
function standsAlone(smooth: Float32Array, w: number, h: number, cx: number, cy: number, r: number, spotDark: number): boolean {
  const radius = r * L.ringScale + 3;
  if (cx - radius < 0 || cy - radius < 0 || cx + radius > w - 1 || cy + radius > h - 1) return false;
  const ring = Array.from({ length: RING_SAMPLES }, (_, k) => {
    const a = (k / RING_SAMPLES) * Math.PI * 2;
    return { a, v: smooth[Math.round(cy + Math.sin(a) * radius) * w + Math.round(cx + Math.cos(a) * radius)] };
  });
  const mean = ring.reduce((t, s) => t + s.v, 0) / RING_SAMPLES;
  if (1 - smooth[Math.round(cy) * w + Math.round(cx)] / mean < L.minDepth) return false;
  const wave = (f: (a: number) => number) => (2 / RING_SAMPLES) * ring.reduce((t, s) => t + (s.v - mean) * f(s.a), 0);
  const [c, s] = [wave(Math.cos), wave(Math.sin)];
  const rest = ring.map((p) => (p.v - mean - c * Math.cos(p.a) - s * Math.sin(p.a)) / mean).sort((p, q) => p - q);
  if (-rest[0] >= L.ringDarkShare * spotDark) return false;
  return rest[Math.ceil(0.9 * (RING_SAMPLES - 1))] - rest[Math.floor(0.1 * (RING_SAMPLES - 1))] <= L.maxRingSpread;
}

/** How unevenly the spot darkens the three channels at its centre (0 for dust). */
function tint(channels: readonly Float32Array[], averages: readonly Float32Array[], around: number, at: number): number {
  const drops = channels.map((_, k) => {
    const base = averages[k][at] / around;
    return base > 1e-3 ? 1 - channels[k][at] / base : 0;
  });
  return Math.max(...drops) - Math.min(...drops);
}

/** Dust spots in a photo, in its pixels; the radius covers the soft edge. */
export function findDust(input: DustInput): Spot[] {
  const { width: w, height: h } = input;
  const n = w * h;
  const long = Math.max(w, h);
  const R = Math.max(4, Math.round(long * L.surround));
  const raw = [input.red, input.green, input.blue];
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i += 1) lum[i] = LUMA[0] * raw[0][i] + LUMA[1] * raw[1][i] + LUMA[2] * raw[2][i];

  // boxSum repeats the edge pixels, so every window holds the same number of samples.
  const full = (2 * R + 1) ** 2;
  const local = boxSum(lum, w, h, 1).map((v) => v / 9);
  const around = boxSum(lum, w, h, R).map((v) => v / full);

  const candidate = new Uint8Array(n);
  const dark = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    if (around[i] < L.minSurround) continue;
    dark[i] = 1 - local[i] / around[i];
    if (dark[i] > L.dark) candidate[i] = 1;
  }

  const near = boxSum(Float32Array.from(candidate), w, h, 2);
  const clear = Float32Array.from(near, (v) => (v < 0.5 ? 1 : 0));
  const clearSum = boxSum(clear, w, h, R);
  const fine = boxSum(lum.map((v, i) => Math.abs(v - local[i]) * clear[i]), w, h, R);
  const texture = new Float32Array(n);
  for (let i = 0; i < n; i += 1) if (candidate[i]) texture[i] = clearSum[i] > 0 ? fine[i] / clearSum[i] / around[i] : 1;

  const colour = raw.map((p) => boxSum(p, w, h, 1).map((v) => v / 9));
  const colourAround = raw.map((p) => boxSum(p, w, h, R));
  const smooth = boxSum(lum, w, h, 2).map((v) => v / 25);

  const found = blobs(candidate, dark, dark, texture, w, h).flatMap((b) => {
    const r = Math.sqrt(b.area / Math.PI);
    const [x, y] = [b.sx / b.area, b.sy / b.area];
    const at = Math.round(y) * w + Math.round(x);
    const [bw, bh] = [b.maxX - b.minX + 1, b.maxY - b.minY + 1];
    const grain = b.texture / b.area;
    const ok =
      r >= long * L.minRadius &&
      r <= long * L.maxRadius &&
      b.maxDark < L.tooDark &&
      grain <= L.maxTexture &&
      b.maxDark >= L.minSignalToTexture * grain &&
      clearSum[at] / full >= L.minClear &&
      Math.max(bw, bh) / Math.min(bw, bh) <= L.maxAspect &&
      b.area / (bw * bh) >= L.minFill &&
      tint(colour, colourAround, full, at) <= L.maxTint * b.maxDark + L.tintNoise &&
      !(input.skip ?? []).some((s) => x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h) &&
      standsAlone(smooth, w, h, x, y, r, b.maxDark);
    return ok ? [{ x, y, r: r * L.healScale + 1, dark: b.maxDark }] : [];
  });

  const crowd = long * L.crowdRadius;
  return found
    .filter((s) => found.filter((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) <= crowd).length < L.crowdCount)
    .sort((p, q) => q.dark - p.dark)
    .slice(0, DUST_MAX_SPOTS)
    .map(({ x, y, r }) => ({ x, y, r }));
}

/** Smallest click target for a spot, as a share of image width. */
const MIN_CLICK_RADIUS = 0.008;

/** Distance between two points as a share of image width; `aspect` is the photo's width over height. */
const distance = (ax: number, ay: number, bx: number, by: number, aspect: number) => Math.hypot(ax - bx, (ay - by) / aspect);

/** A click on the photo: removes the spot under it, or adds one. */
export function toggleDust(spots: readonly DustSpot[], at: { x: number; y: number }, radius: number, aspect: number): DustSpot[] {
  const hits = spots
    .map((s, i) => ({ i, d: distance(s[0], s[1], at.x, at.y, aspect), reach: Math.max(s[2], MIN_CLICK_RADIUS) }))
    .filter((s) => s.d <= s.reach)
    .sort((a, b) => a.d - b.d);
  if (hits.length > 0) return spots.filter((_, i) => i !== hits[0].i);
  if (spots.length >= DUST_MAX_SPOTS) return [...spots];
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return [...spots, [round(at.x), round(at.y), round(Math.min(DUST_MAX_RADIUS, radius))]];
}

/** The spots already there, plus the found ones that do not overlap them. */
export function mergeDust(spots: readonly DustSpot[], found: readonly DustSpot[], aspect: number): DustSpot[] {
  const fresh = found.filter((f) => !spots.some((s) => distance(s[0], s[1], f[0], f[1], aspect) <= Math.max(s[2], f[2])));
  return [...spots, ...fresh].slice(0, DUST_MAX_SPOTS);
}
