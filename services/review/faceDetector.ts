/**
 * On-device face detection (MediaPipe BlazeFace short range, 230 KB, Apache-2.0). The runtime and model load from the
 * app's own origin (`scripts/stage-mediapipe.cjs`), so it works offline and nothing leaves the machine.
 * BlazeFace short range is built for faces that fill much of its 128 px input, so group shots are also searched in
 * overlapping tiles and the results merged. If the detector cannot load, callers get `null` and carry on without faces.
 */
import type { FaceDetector } from '@mediapipe/tasks-vision';
import type { Face } from './faces';
import { keepDetection, mergeFaces, tileGrid, type Tile } from './faceTiles';

const BASE = `${import.meta.env.BASE_URL ?? '/'}models/mediapipe`;

let detector: Promise<FaceDetector | null> | null = null;

function loadDetector(): Promise<FaceDetector | null> {
  detector ??= (async () => {
    try {
      const { FaceDetector: FD, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
      return await FD.createFromOptions(vision, {
        baseOptions: { modelAssetPath: `${BASE}/blaze_face_short_range.tflite`, delegate: 'CPU' },
        runningMode: 'IMAGE',
        minDetectionConfidence: 0.6,
      });
    } catch (err) {
      console.warn('[photogenix-faces] face detector unavailable; culling continues without faces', err);
      return null;
    }
  })();
  return detector;
}

/** Faces in one tile of the canvas, mapped back to whole-image normalised coordinates. */
function detectTile(fd: FaceDetector, src: HTMLCanvasElement, tile: Tile, scratch: HTMLCanvasElement): Face[] {
  const W = src.width;
  const H = src.height;
  const sx = Math.round(tile.x * W);
  const sy = Math.round(tile.y * H);
  const sw = Math.max(1, Math.round(tile.w * W));
  const sh = Math.max(1, Math.round(tile.h * H));
  scratch.width = sw;
  scratch.height = sh;
  scratch.getContext('2d')?.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
  return fd.detect(scratch).detections.flatMap((d) => {
    const b = d.boundingBox;
    if (!b || !keepDetection(tile, b.width / sw)) return [];
    const toImage = (px: number, py: number) => ({ x: (sx + px) / W, y: (sy + py) / H });
    // BlazeFace keypoints (normalised to the tile): 0 the subject's right eye, 1 the left eye.
    const [right, left] = d.keypoints ?? [];
    return [
      {
        box: { x: (sx + b.originX) / W, y: (sy + b.originY) / H, w: b.width / W, h: b.height / H },
        score: d.categories[0]?.score ?? 0,
        ...(left && right ? { leftEye: toImage(left.x * sw, left.y * sh), rightEye: toImage(right.x * sw, right.y * sh) } : {}),
      },
    ];
  });
}

/** Faces in an already-drawn canvas, in normalised coordinates; `null` when detection is unavailable. */
export async function detectFaces(canvas: HTMLCanvasElement): Promise<readonly Face[] | null> {
  const fd = await loadDetector();
  if (!fd) return null;
  const scratch = document.createElement('canvas');
  const found = tileGrid(canvas.width, canvas.height).flatMap((tile) => detectTile(fd, canvas, tile, scratch));
  return mergeFaces(found);
}
