/**
 * Face regions for retouch, built from the MediaPipe face landmarker's 478 points (468 face mesh + 10 iris).
 * Points are normalised to the whole image (0-1). Pure, so the region shapes are unit tested.
 */
import type { FaceRetouch } from '../generated/FaceRetouch';
import type { Point } from '../review/faces';

/** Face mesh indices, each list in order round its shape. */
export const MESH = Object.freeze({
  outline: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  // The subject's own left and right.
  leftEye: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466],
  rightEye: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
  leftLowerLid: [263, 249, 390, 373, 374, 380, 381, 382, 362],
  rightLowerLid: [33, 7, 163, 144, 145, 153, 154, 155, 133],
  leftBrow: [300, 293, 334, 296, 336, 285, 295, 282, 283, 276],
  rightBrow: [70, 63, 105, 66, 107, 55, 65, 52, 53, 46],
  lipsOuter: [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146],
  lipsInner: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
  leftIris: [473, 474, 475, 476, 477],
  /** Points round the nose tip, wings and nostrils; the region is their convex hull. */
  nose: [4, 1, 19, 94, 2, 98, 97, 326, 327, 294, 278, 344, 440, 275, 45, 220, 115, 48, 64],
  rightIris: [468, 469, 470, 471, 472],
});

/** How far below the lower lid the under-eye area reaches, as a share of the eye's width. */
const UNDER_EYE_DEPTH = 0.45;
const DECIMALS = 1e4;

const round = (v: number) => Math.round(v * DECIMALS) / DECIMALS;
const pick = (mesh: readonly Point[], idx: readonly number[]): [number, number][] =>
  idx.map((i) => [round(mesh[i].x), round(mesh[i].y)]);

/** Iris as [centre x, centre y, radius as a share of image width]; `aspect` is image width over height. */
function iris(mesh: readonly Point[], idx: readonly number[], aspect: number): [number, number, number] {
  const [c, ...ring] = idx.map((i) => mesh[i]);
  const r = ring.reduce((s, p) => s + Math.hypot(p.x - c.x, (p.y - c.y) / aspect), 0) / ring.length;
  return [round(c.x), round(c.y), round(r)];
}

/**
 * The area under one eye: the lower lid, then the same points pushed away from the eye (perpendicular to the line
 * between its corners, towards the cheek) by a share of the eye's width, in reverse so the polygon closes.
 */
function underEye(mesh: readonly Point[], lid: readonly number[], aspect: number): [number, number][] {
  const pts = lid.map((i) => mesh[i]);
  const [a, b] = [pts[0], pts[pts.length - 1]];
  // Work in pixel-proportional space (x scaled by aspect) so "perpendicular" is true on screen.
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Of the two perpendiculars, the one pointing down the image.
  let [nx, ny] = [-dy / len, dx / len];
  if (ny < 0) [nx, ny] = [-nx, -ny];
  const push = len * UNDER_EYE_DEPTH;
  const lower = pts.map((p) => ({ x: p.x + (nx * push) / aspect, y: p.y + ny * push }));
  return [...pts, ...lower.reverse()].map((p) => [round(Math.min(1, Math.max(0, p.x))), round(Math.min(1, Math.max(0, p.y)))]);
}

/** Convex hull (monotone chain), in order round the shape. Hull maths uses pixel-proportional x (`aspect`). */
export function convexHull(points: readonly [number, number][], aspect = 1): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * aspect * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]) * aspect;
  const half = (list: [number, number][]) =>
    list.reduce<[number, number][]>((h, p) => {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      return [...h, p];
    }, []);
  const lower = half(pts);
  const upper = half([...pts].reverse());
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** A face's regions with every slider at 0. `aspect` is the image's width over its height. */
export function faceFromMesh(mesh: readonly Point[], aspect: number): FaceRetouch {
  return {
    outline: pick(mesh, MESH.outline),
    left_eye: pick(mesh, MESH.leftEye),
    right_eye: pick(mesh, MESH.rightEye),
    left_iris: mesh.length > 477 ? iris(mesh, MESH.leftIris, aspect) : [0, 0, 0],
    right_iris: mesh.length > 477 ? iris(mesh, MESH.rightIris, aspect) : [0, 0, 0],
    left_brow: pick(mesh, MESH.leftBrow),
    right_brow: pick(mesh, MESH.rightBrow),
    lips_outer: pick(mesh, MESH.lipsOuter),
    lips_inner: pick(mesh, MESH.lipsInner),
    left_under_eye: underEye(mesh, MESH.leftLowerLid, aspect),
    right_under_eye: underEye(mesh, MESH.rightLowerLid, aspect),
    nose: convexHull(pick(mesh, MESH.nose), aspect),
    skin_smooth: 0,
    under_eye: 0,
    eye_whites: 0,
    iris: 0,
    teeth_whiten: 0,
    blemishes: 0,
    skin_tone_even: 0,
    blemish_spots: [],
  };
}

/** The settings a face carries, apart from its regions. */
export type FaceSettingKey = 'skin_tone_even' | 'skin_smooth' | 'under_eye' | 'eye_whites' | 'iris' | 'teeth_whiten' | 'blemishes';

/** Faces with one setting changed: on the face at `index`, or on every face when `index` is 'all'. */
export function withFaceSetting(
  faces: readonly FaceRetouch[],
  index: number | 'all',
  key: FaceSettingKey,
  value: number,
): FaceRetouch[] {
  return faces.map((f, i) => (index === 'all' || i === index ? { ...f, [key]: value } : f));
}

/** Width of a face (share of image width), for sorting largest first. */
export function faceWidth(face: FaceRetouch): number {
  const xs = face.outline.map((p) => p[0]);
  return xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
}

/** Bounding box of a face's outline (normalised), for its thumbnail. */
export function faceBox(face: FaceRetouch): { x: number; y: number; w: number; h: number } {
  const xs = face.outline.map((p) => p[0]);
  const ys = face.outline.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
