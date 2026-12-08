/**
 * Everything culling measures about one photo, in one decode: similarity hash (256 px), the sharpness of its
 * best-focused region and exposure (640 px), faces (1600 px, tiled), the sharpness across the main face's eyes, and
 * whether any face's eyes are shut.
 * Sharpness is brightness-independent.
 */
import { dhash, normalisedSharpness, resizeGray, sharpestRegion, toGray } from '../catalog/imageAnalysis';
import { eyeBand, focusPoint, mainFace, type Rect } from './faces';
import { detectFaces } from './faceDetector';
import { readEyes } from './blinkDetector';
import { eyesClosed } from './eyes';
import { exposureStats, type ReviewData } from './review';

const DETECT_EDGE = 1600;
const MEASURE_EDGE = 640;
const HASH_EDGE = 256;
/** Eye bands wider than this are reduced, which keeps a close-up's skin texture comparable without hiding its blur. */
const BAND_EDGE = 480;

export interface PhotoAnalysis {
  readonly dhash: string;
  readonly sharpness: number;
  readonly review: ReviewData;
}

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image failed to load for analysis'));
    img.src = url;
  });
}

function drawScaled(src: CanvasImageSource, sw: number, sh: number, edge: number): HTMLCanvasElement {
  const s = Math.min(1, edge / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(3, Math.round(sw * s));
  canvas.height = Math.max(3, Math.round(sh * s));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function grayOf(canvas: HTMLCanvasElement, r: Rect = { x: 0, y: 0, w: 1, h: 1 }): { gray: Float32Array; w: number; h: number } {
  const x = Math.floor(r.x * canvas.width);
  const y = Math.floor(r.y * canvas.height);
  const w = Math.max(0, Math.min(canvas.width - x, Math.round(r.w * canvas.width)));
  const h = Math.max(0, Math.min(canvas.height - y, Math.round(r.h * canvas.height)));
  if (w < 3 || h < 3) return { gray: new Float32Array(0), w: 0, h: 0 };
  const data = canvas.getContext('2d', { willReadFrequently: true })?.getImageData(x, y, w, h).data;
  if (!data) return { gray: new Float32Array(0), w: 0, h: 0 };
  return { gray: toGray(data, w, h), w, h };
}

/** Sharpness across the eyes, measured at full detection resolution (reduced only for very large faces). */
function bandSharpness(big: HTMLCanvasElement, band: Rect): number | undefined {
  const g = grayOf(big, band);
  if (g.w < 8 || g.h < 3) return undefined;
  const s = Math.min(1, BAND_EDGE / g.w);
  const bw = Math.max(3, Math.round(g.w * s));
  const bh = Math.max(3, Math.round(g.h * s));
  return normalisedSharpness(resizeGray(g.gray, g.w, g.h, bw, bh), bw, bh);
}

const round1 = (v: number) => Math.round(v * 10) / 10;

export async function analysePhoto(url: string): Promise<PhotoAnalysis> {
  const img = await decode(url);
  const big = drawScaled(img, img.naturalWidth, img.naturalHeight, DETECT_EDGE);
  const measure = drawScaled(big, big.width, big.height, MEASURE_EDGE);
  const { gray, w, h } = grayOf(measure);

  const hs = Math.min(1, HASH_EDGE / Math.max(w, h));
  const sw = Math.max(3, Math.round(w * hs));
  const sh = Math.max(3, Math.round(h * hs));
  const small = resizeGray(gray, w, h, sw, sh);

  const faces = await detectFaces(big).catch((err) => {
    console.warn('[photogenix-faces] detection failed', err);
    return null;
  });
  const main = faces ? mainFace(faces) : undefined;
  const faceSharpness = main ? bandSharpness(big, eyeBand(main)) : undefined;
  const eyes = faces
    ? await readEyes(big, faces).catch((err) => {
        console.warn('[photogenix-eyes] eye check failed', err);
        return null;
      })
    : null;
  const checked = eyes?.filter((e) => e !== undefined) ?? [];

  return {
    dhash: dhash(small, sw, sh),
    sharpness: round1(sharpestRegion(gray, w, h)),
    review: {
      ...exposureStats(gray),
      ...(faces ? { faces: faces.length } : {}),
      ...(main ? { faceBox: main.box, focus: focusPoint(main) } : {}),
      ...(faceSharpness !== undefined ? { faceSharpness: round1(faceSharpness) } : {}),
      ...(eyes ? { eyesChecked: checked.length, eyesClosed: checked.filter(eyesClosed).length } : {}),
    },
  };
}
