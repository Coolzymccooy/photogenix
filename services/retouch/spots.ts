/**
 * Blemish spots on a face: small, roundish areas darker or redder than the skin around them. Pure maths on arrays,
 * so it is unit tested; `detectBlemishes.ts` builds the arrays from a face crop. Sizes are shares of the face width,
 * so the same spot is found whatever the photo's resolution.
 */

export interface SpotInput {
  /** Display luminance 0-1, row-major. */
  readonly lum: Float32Array;
  /** Red minus green (display values), for red spots. */
  readonly red: Float32Array;
  /** 1 where the pixel is skin that may be healed. */
  readonly skin: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly faceWidthPx: number;
}

/** A spot to heal: centre and radius in pixels (the radius includes a margin for the fill). */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export const SPOT_LIMITS = Object.freeze({
  /** Spot radius range, as shares of the face width. */
  minRadius: 0.004,
  maxRadius: 0.02,
  /** Size of the surrounding skin a spot is compared with. */
  surround: 0.03,
  /** Keeps spots clear of eyes, brows, lips and the face edge. */
  edgeMargin: 0.01,
  /**
   * Darkness thresholds at amount 0 and 100, as a share of the surrounding skin's luminance: relative, so the same
   * spot counts the same on light and deep skin tones.
   */
  darkAt0: 0.25,
  darkAt100: 0.1,
  /** Redness thresholds (red minus green, above the surrounding skin). */
  redAt0: 0.12,
  redAt100: 0.05,
  /** Darker than this share is a nostril or a deep shadow, not a blemish. */
  tooDark: 0.6,
  /**
   * Busy surroundings (hair, glasses frames, stubble, eyeliner) are not skin: a spot whose surroundings carry more
   * fine detail than this (mean step from a 2 px average, as a share of the surrounding luminance) is skipped.
   * Smooth shading across a forehead or chin is not fine detail, so it does not count. Calibrated 2026-12-09 on
   * real portraits: painted spots measured 0.008-0.017; hairlines, brows and sunglasses 0.013-0.049.
   */
  maxTexture: 0.02,
  /**
   * On textured skin (pores, fine bumps, sheen: deep skin tones show this most, relative to their luminance) a spot
   * still counts when its darkness is at least this many times the texture round it.
   */
  minSignalToTexture: 5,
  maxAspect: 2.5,
  minFill: 0.45,
  /** More than `crowdCount` spots within `crowdRadius` is texture (stubble, pores), not blemishes. */
  /**
   * A blemish has even skin all round it; an edge (eyeliner wing, glasses frame, hair over a cheek) has something dark
   * on one side. The ring at `ringScale` radii round a spot must be skin, and once smooth shading is removed its
   * luminance (5 px averages) must not spread by more than `maxRingSpread` of its mean.
   */
  ringScale: 2.5,
  maxRingSpread: 0.15,
  /** Nothing on the ring may be this share as dark as the spot itself. */
  ringDarkShare: 0.5,
  /** Ring samples that may fall outside the skin (near a protected feature) before the spot is skipped. */
  maxRingOutside: 3,
  crowdRadius: 0.06,
  crowdCount: 5,
  maxSpots: 60,
  /** The healed area reaches this many times the spot's radius, plus a pixel. */
  healScale: 1.6,
});

/** Sum over a (2r+1) square around each pixel, edges clamped: two separable running sums. */
export function boxSum(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    let s = 0;
    for (let k = -r; k <= r; k += 1) s += src[y * w + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x += 1) {
      tmp[y * w + x] = s;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x += 1) {
    let s = 0;
    for (let k = -r; k <= r; k += 1) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y += 1) {
      out[y * w + x] = s;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

export interface Blob {
  texture: number;
  area: number;
  sx: number;
  sy: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  maxDark: number;
  contrast: number;
}

/** Connected groups (8-neighbour) of candidate pixels. */
export function blobs(candidate: Uint8Array, dark: Float32Array, score: Float32Array, texture: Float32Array, w: number, h: number): Blob[] {
  const seen = new Uint8Array(w * h);
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start += 1) {
    if (!candidate[start] || seen[start]) continue;
    const b: Blob = { texture: 0, area: 0, sx: 0, sy: 0, minX: w, maxX: 0, minY: h, maxY: 0, maxDark: 0, contrast: 0 };
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      b.area += 1;
      b.sx += x;
      b.sy += y;
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minY = Math.min(b.minY, y);
      b.maxY = Math.max(b.maxY, y);
      b.maxDark = Math.max(b.maxDark, dark[i]);
      b.contrast += score[i];
      b.texture += texture[i];
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (candidate[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * True when the ring round a spot is skin and evenly lit (see `ringScale`). Light falling across a face makes one side
 * of the ring brighter in a smooth wave; that wave (the first harmonic) is fitted and removed, so only abrupt changes,
 * such as the edge of eyeliner, a frame or hair, count against the spot.
 */
function evenRing(input: SpotInput, cx: number, cy: number, r: number, smooth: Float32Array, spotDark: number): boolean {
  const { skin, width: w, height: h } = input;
  const radius = Math.max(5, r * SPOT_LIMITS.ringScale + 2);
  const samples: { a: number; v: number }[] = [];
  let outside = 0;
  for (let k = 0; k < RING_SAMPLES; k += 1) {
    const a = (k / RING_SAMPLES) * Math.PI * 2;
    const x = Math.round(cx + Math.cos(a) * radius);
    const y = Math.round(cy + Math.sin(a) * radius);
    if (x < 0 || y < 0 || x >= w || y >= h || !skin[y * w + x]) outside += 1;
    else samples.push({ a, v: smooth[y * w + x] });
  }
  if (outside > SPOT_LIMITS.maxRingOutside) return false;
  const n = samples.length;
  const mean = samples.reduce((t, s) => t + s.v, 0) / n;
  if (mean <= 1e-3) return false;
  const c = (2 / n) * samples.reduce((t, s) => t + (s.v - mean) * Math.cos(s.a), 0);
  const sn = (2 / n) * samples.reduce((t, s) => t + (s.v - mean) * Math.sin(s.a), 0);
  // Robust spread (10th to 90th percentile), so a stray pore or glint on the ring does not count as an edge.
  const residual = samples.map((s) => s.v - mean - c * Math.cos(s.a) - sn * Math.sin(s.a)).sort((p, q) => p - q);
  // A blemish is the darkest thing near it: anything on the ring half as dark as the spot (a frame, eyeliner, a
  // hair) means the spot is part of a feature, however few samples it covers.
  if (-residual[0] / mean >= SPOT_LIMITS.ringDarkShare * spotDark) return false;
  const lo = residual[Math.floor(0.1 * (n - 1))];
  const hi = residual[Math.ceil(0.9 * (n - 1))];
  return (hi - lo) / mean <= SPOT_LIMITS.maxRingSpread;
}

const RING_SAMPLES = 24;

/** Every candidate with its measures, before any filter: for calibration on real photos. */
export function measureCandidates(input: SpotInput, amount: number) {
  return findSpotsInternal(input, amount, true);
}

/** Blemish spots for one face. `amount` 0-100: how readily a spot counts. */
export function findSpots(input: SpotInput, amount: number): Spot[] {
  return findSpotsInternal(input, amount, false) as Spot[];
}

function findSpotsInternal(input: SpotInput, amount: number, debug: boolean) {
  const { lum, red, skin, width: w, height: h, faceWidthPx: fw } = input;
  const L = SPOT_LIMITS;
  const a = Math.min(1, Math.max(0, amount / 100));
  if (a <= 0) return [];
  const tDark = L.darkAt0 + (L.darkAt100 - L.darkAt0) * a;
  const tRed = L.redAt0 + (L.redAt100 - L.redAt0) * a;

  // Mean of the surrounding skin only, so face edges and eyes do not darken it.
  const R = Math.max(2, Math.round(fw * L.surround));
  const skinF = Float32Array.from(skin);
  const weight = boxSum(skinF, w, h, R);
  const meanLum = boxSum(lum.map((v, i) => v * skin[i]), w, h, R);
  const meanRed = boxSum(red.map((v, i) => v * skin[i]), w, h, R);
  const local = boxSum(lum, w, h, 2);
  const smooth = local.map((v) => v / 25);
  const e = Math.max(1, Math.round(fw * L.edgeMargin));
  const inner = boxSum(skinF, w, h, e);
  const full = (2 * e + 1) ** 2;

  const candidate = new Uint8Array(w * h);
  const dark = new Float32Array(w * h);
  const score = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    if (inner[i] < full - 0.5 || weight[i] <= 0) continue;
    const around = meanLum[i] / weight[i];
    dark[i] = around > 1e-3 ? (around - lum[i]) / around : 0;
    const reddish = red[i] - meanRed[i] / weight[i];
    if (dark[i] > tDark || reddish > tRed) {
      candidate[i] = 1;
      score[i] = Math.max(dark[i] / tDark, reddish / tRed);
    }
  }

  // Texture of the skin round each spot: fine detail measured away from the candidates (and a 2 px ring), so a
  // spot's own edge does not count as texture.
  const near = boxSum(Float32Array.from(candidate), w, h, 2);
  const clear = Float32Array.from(skin, (v, i) => (v && near[i] < 0.5 ? 1 : 0));
  const clearWeight = boxSum(clear, w, h, R);
  const fine = boxSum(lum.map((v, i) => Math.abs(v - local[i] / 25) * clear[i]), w, h, R);
  const texture = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    if (!candidate[i]) continue;
    const around = meanLum[i] / weight[i];
    texture[i] = clearWeight[i] > 0 && around > 1e-3 ? fine[i] / clearWeight[i] / around : 1;
  }

  const all = blobs(candidate, dark, score, texture, w, h);
  if (debug) {
    return all.map((b) => ({
      x: b.sx / b.area,
      y: b.sy / b.area,
      r: Math.sqrt(b.area / Math.PI) / fw,
      dark: b.maxDark,
      texture: b.texture / b.area,
      fill: b.area / ((b.maxX - b.minX + 1) * (b.maxY - b.minY + 1)),
      evenRing: evenRing(input, b.sx / b.area, b.sy / b.area, Math.sqrt(b.area / Math.PI), smooth, b.maxDark),
    }));
  }
  const accepted = all.flatMap((b) => {
    const r = Math.sqrt(b.area / Math.PI);
    const bw = b.maxX - b.minX + 1;
    const bh = b.maxY - b.minY + 1;
    const ok =
      r >= fw * L.minRadius &&
      r <= fw * L.maxRadius &&
      b.maxDark < L.tooDark &&
      (b.texture / b.area <= L.maxTexture || b.maxDark >= L.minSignalToTexture * (b.texture / b.area)) &&
      Math.max(bw, bh) / Math.min(bw, bh) <= L.maxAspect &&
      b.area / (bw * bh) >= L.minFill;
    return ok && evenRing(input, b.sx / b.area, b.sy / b.area, r, smooth, b.maxDark) ? [{ x: b.sx / b.area, y: b.sy / b.area, r: r * L.healScale + 1, contrast: b.contrast }] : [];
  });

  const crowd = fw * L.crowdRadius;
  return accepted
    .filter((s) => accepted.filter((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) <= crowd).length < L.crowdCount)
    .sort((p, q) => q.contrast - p.contrast)
    .slice(0, L.maxSpots)
    .map(({ x, y, r }) => ({ x, y, r }));
}

