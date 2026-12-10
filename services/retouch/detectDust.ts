/** Finds dust on a photo: measured at one size whatever the photo's own, so a preview and an export agree. */
import type { FaceRetouch } from '../generated/FaceRetouch';
import { DUST_MAX_RADIUS, findDust, type DustSpot } from './dust';
import { faceBox } from './faceRegions';

const LONG_EDGE = 1600;

export async function detectDust(photoUrl: string, faces: readonly FaceRetouch[]): Promise<{ spots: DustSpot[]; aspect: number }> {
  const res = await fetch(photoUrl);
  if (!res.ok) throw new Error(`photo unavailable (${res.status})`);
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  const plane = (c: number) => Float32Array.from({ length: w * h }, (_, i) => px[i * 4 + c] / 255);
  const skip = faces.map((f) => {
    const b = faceBox(f);
    return { x: b.x * w, y: b.y * h, w: b.w * w, h: b.h * h };
  });
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  const spots = findDust({ red: plane(0), green: plane(1), blue: plane(2), width: w, height: h, skip }).map(
    (s): DustSpot => [round(s.x / w), round(s.y / h), round(Math.min(DUST_MAX_RADIUS, s.r / w))],
  );
  return { spots, aspect: w / h };
}
