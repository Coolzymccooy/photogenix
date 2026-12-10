import type { LayerMaskPixels } from '../engineClient';

/** Overlay tint, the customary masking red. It marks image content, not chrome. */
const TINT = [224, 64, 64] as const;
const STRENGTH = 0.55;

/** A mask as a transparent PNG object URL: red where the layer applies. */
export async function maskToUrl({ width, height, alpha }: LayerMaskPixels): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const image = ctx.createImageData(width, height);
  alpha.forEach((a, i) => {
    image.data.set(TINT, i * 4);
    image.data[i * 4 + 3] = a * STRENGTH;
  });
  ctx.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) throw new Error('MASK_ENCODE_FAILED');
  return URL.createObjectURL(blob);
}
