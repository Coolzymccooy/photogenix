/**
 * Finds blemish spots on each face of a photo. Each face is cut from the full-size source and scaled to a canonical
 * width, so a preview and an export see the same spots; the skin mask comes from the face's regions.
 */
import type { FaceRetouch } from '../generated/FaceRetouch';
import { faceBox } from './faceRegions';
import { findSpots, measureCandidates, type SpotInput } from './spots';

/** Faces are measured at this width, whatever the photo's size. */
export const CANONICAL_FACE_PX = 512;
const PAD = 0.08;
/** Protected margins round features, as shares of the face width. */
const EYE_MARGIN = 0.06;
/** Faces narrower than this in the photo are too small for a blemish to show, or to be judged. */
export const MIN_FACE_PX = 150;
const FEATURE_MARGIN = 0.02;

type Pts = readonly (readonly number[])[];

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`photo unavailable (${res.status})`);
  return createImageBitmap(await res.blob());
}

interface FaceCrop {
  readonly input: SpotInput;
  readonly sx: number;
  readonly sy: number;
  readonly scale: number;
  readonly W: number;
  readonly H: number;
}

/** The face cut from the photo at the canonical width, with its skin mask. */
function faceCrop(bitmap: ImageBitmap, face: FaceRetouch): FaceCrop {
  const W = bitmap.width;
  const H = bitmap.height;
  const b = faceBox(face);
  const sx = Math.max(0, (b.x - b.w * PAD) * W);
  const sy = Math.max(0, (b.y - b.h * PAD) * H);
  const sw = Math.min(W - sx, b.w * (1 + 2 * PAD) * W);
  const sh = Math.min(H - sy, b.h * (1 + 2 * PAD) * H);
  const scale = CANONICAL_FACE_PX / (b.w * W);
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));

  const canvas = new OffscreenCanvas(cw, ch);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, cw, ch);
  const px = ctx.getImageData(0, 0, cw, ch).data;

  // Skin: the face outline, minus eyes, brows and lips.
  const maskCanvas = new OffscreenCanvas(cw, ch);
  const m = maskCanvas.getContext('2d', { willReadFrequently: true })!;
  const path = (pts: Pts) => {
    m.beginPath();
    pts.forEach(([x, y], i) => {
      const X = (x * W - sx) * scale;
      const Y = (y * H - sy) * scale;
      if (i === 0) m.moveTo(X, Y);
      else m.lineTo(X, Y);
    });
    m.closePath();
  };
  m.fillStyle = '#fff';
  path(face.outline);
  m.fill();
  // Eyes get a wide margin (corners, lashes, tear ducts); brows and lips a narrow one.
  m.fillStyle = '#000';
  m.strokeStyle = '#000';
  m.lineJoin = 'round';
  const protect = (region: Pts, margin: number) => {
    if (region.length < 3) return;
    path(region);
    m.fill();
    m.lineWidth = margin * 2 * CANONICAL_FACE_PX;
    m.stroke();
  };
  protect(face.left_eye, EYE_MARGIN);
  protect(face.right_eye, EYE_MARGIN);
  for (const region of [face.left_brow, face.right_brow, face.lips_outer, face.nose ?? []]) protect(region, FEATURE_MARGIN);
  const mask = m.getImageData(0, 0, cw, ch).data;

  const n = cw * ch;
  const lum = new Float32Array(n);
  const red = new Float32Array(n);
  const skin = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const r = px[i * 4] / 255;
    const g = px[i * 4 + 1] / 255;
    const bl = px[i * 4 + 2] / 255;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    red[i] = r - g;
    skin[i] = mask[i * 4] > 127 ? 1 : 0;
  }
  return { input: { lum, red, skin, width: cw, height: ch, faceWidthPx: CANONICAL_FACE_PX }, sx, sy, scale, W, H };
}

/** Spots for one face, normalised to the image: [x, y, radius as a share of image width]. */
function spotsForFace(bitmap: ImageBitmap, face: FaceRetouch, amount: number): [number, number, number][] {
  if (faceBox(face).w * bitmap.width < MIN_FACE_PX) return [];
  const { input, sx, sy, scale, W, H } = faceCrop(bitmap, face);
  return findSpots(input, amount).map((s) => [
    Math.round(((sx + s.x / scale) / W) * 1e5) / 1e5,
    Math.round(((sy + s.y / scale) / H) * 1e5) / 1e5,
    Math.round((s.r / scale / W) * 1e5) / 1e5,
  ]);
}

/** Faces with their blemish spots found again (for the faces at `indices`, using each face's own amount). */
export async function detectBlemishes(photoUrl: string, faces: readonly FaceRetouch[], indices: readonly number[]): Promise<FaceRetouch[]> {
  const bitmap = await loadBitmap(photoUrl);
  try {
    return faces.map((f, i) =>
      indices.includes(i) ? { ...f, blemish_spots: f.blemishes > 0 ? spotsForFace(bitmap, f, f.blemishes) : [] } : f,
    );
  } finally {
    bitmap.close();
  }
}

/** Calibration aid: every candidate on a face with its measures, positions normalised to the image. */
export async function measureBlemishCandidates(photoUrl: string, face: FaceRetouch, amount: number) {
  const bitmap = await loadBitmap(photoUrl);
  try {
    const { input, sx, sy, scale, W, H } = faceCrop(bitmap, face);
    return measureCandidates(input, amount).map((c) => ({ ...c, x: (sx + c.x / scale) / W, y: (sy + c.y / scale) / H }));
  } finally {
    bitmap.close();
  }
}
