/**
 * Finds the faces to retouch in a photo, on-device: BlazeFace for where the faces are, then the face landmarker for
 * 478 points on each, turned into regions (`faceRegions.ts`). Largest faces first, at most 8.
 */
import type { FaceRetouch } from '../generated/FaceRetouch';
import { detectFaces } from '../review/faceDetector';
import { readFaceMeshes } from '../review/blinkDetector';
import { faceFromMesh, faceWidth } from './faceRegions';

const DETECT_EDGE = 1600;
const MAX_FACES = 8;

export type FindFacesResult =
  | { readonly status: 'found'; readonly faces: readonly FaceRetouch[] }
  | { readonly status: 'none' }
  | { readonly status: 'unavailable' };

async function loadCanvas(url: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  await img.decode();
  const s = Math.min(1, DETECT_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * s));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * s));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function findFaces(url: string): Promise<FindFacesResult> {
  const canvas = await loadCanvas(url);
  const found = await detectFaces(canvas);
  if (found === null) return { status: 'unavailable' };
  const meshes = await readFaceMeshes(canvas, found);
  if (meshes === null) return { status: 'unavailable' };
  const aspect = canvas.width / canvas.height;
  const faces = meshes
    .flatMap((mesh) => (mesh ? [faceFromMesh(mesh, aspect)] : []))
    .sort((a, b) => faceWidth(b) - faceWidth(a))
    .slice(0, MAX_FACES);
  return faces.length > 0 ? { status: 'found', faces } : { status: 'none' };
}
