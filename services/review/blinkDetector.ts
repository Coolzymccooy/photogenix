/**
 * On-device closed-eye scores (MediaPipe face landmarker with blendshapes, 3.7 MB, Apache-2.0), loaded from the app's
 * own origin like the face detector. Each face BlazeFace found is cropped and scored on its own, which keeps small
 * faces in group shots big enough for the landmarker. If the model cannot load, callers get `null` and carry on.
 */
import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import type { Face, Point } from './faces';
import { eyeReading, eyesJudgeable, faceCrop, type EyeReading } from './eyes';

const BASE = `${import.meta.env.BASE_URL ?? '/'}models/mediapipe`;
/** The landmarker works on a 256 px crop internally; feeding it more only costs time. */
const CROP_EDGE = 256;

let landmarker: Promise<FaceLandmarker | null> | null = null;

function loadLandmarker(): Promise<FaceLandmarker | null> {
  landmarker ??= (async () => {
    try {
      const { FaceLandmarker: FL, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
      return await FL.createFromOptions(vision, {
        baseOptions: { modelAssetPath: `${BASE}/face_landmarker.task`, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.5,
        outputFaceBlendshapes: true,
      });
    } catch (err) {
      console.warn('[photogenix-eyes] face landmarker unavailable; culling continues without eye checks', err);
      return null;
    }
  })();
  return landmarker;
}

/**
 * An eye reading for each face, in the order given. A face that is too small, or that the landmarker could not read,
 * gets `undefined`. Returns `null` when the model is unavailable.
 */
export async function readEyes(canvas: HTMLCanvasElement, faces: readonly Face[]): Promise<readonly (EyeReading | undefined)[] | null> {
  if (faces.length === 0) return [];
  const lm = await loadLandmarker();
  if (!lm) return null;
  const W = canvas.width;
  const H = canvas.height;
  const scratch = document.createElement('canvas');
  scratch.width = CROP_EDGE;
  scratch.height = CROP_EDGE;
  const ctx = scratch.getContext('2d');
  if (!ctx) return null;
  return faces.map((face) => {
    if (!eyesJudgeable(face, W)) return undefined;
    const c = faceCrop(face, W / H);
    ctx.clearRect(0, 0, CROP_EDGE, CROP_EDGE);
    ctx.drawImage(canvas, c.x * W, c.y * H, c.w * W, c.h * H, 0, 0, CROP_EDGE, CROP_EDGE);
    const result = lm.detect(scratch);
    return eyeReading(result.faceBlendshapes?.[0]?.categories ?? [], result.faceLandmarks?.[0] ?? []);
  });
}

/**
 * The landmarker's 478 points for each face, mapped back to the whole image (normalised 0-1), for retouch.
 * A face too small to read gets `undefined`. Returns `null` when the model is unavailable.
 */
export async function readFaceMeshes(canvas: HTMLCanvasElement, faces: readonly Face[]): Promise<readonly (readonly Point[] | undefined)[] | null> {
  if (faces.length === 0) return [];
  const lm = await loadLandmarker();
  if (!lm) return null;
  const W = canvas.width;
  const H = canvas.height;
  const scratch = document.createElement('canvas');
  scratch.width = CROP_EDGE;
  scratch.height = CROP_EDGE;
  const ctx = scratch.getContext('2d');
  if (!ctx) return null;
  return faces.map((face) => {
    if (!eyesJudgeable(face, W)) return undefined;
    const c = faceCrop(face, W / H);
    ctx.clearRect(0, 0, CROP_EDGE, CROP_EDGE);
    ctx.drawImage(canvas, c.x * W, c.y * H, c.w * W, c.h * H, 0, 0, CROP_EDGE, CROP_EDGE);
    const points = lm.detect(scratch).faceLandmarks?.[0];
    return points && points.length >= 468 ? points.map((p) => ({ x: c.x + p.x * c.w, y: c.y + p.y * c.h })) : undefined;
  });
}
