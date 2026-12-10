/**
 * Plain-language search: asks the server (Gemini) for a one-sentence description and search tags. Only a 512 px JPEG
 * copy leaves the machine, and only when the user starts describing; results are stored on the photo and searched
 * locally (services/catalog/search.ts).
 */
import { postJson } from '../geminiService';

const DESCRIBE_EDGE = 512;

export interface PhotoDescription {
  readonly text: string;
  readonly tags: readonly string[];
}

async function smallJpegBase64(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const s = Math.min(1, DESCRIBE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * s));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * s));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
}

export async function describePhoto(url: string): Promise<PhotoDescription> {
  const res = await postJson<{ description: string; tags: string[] }>('/ai/describe-image', { imageBase64: await smallJpegBase64(url) });
  return { text: res.description, tags: res.tags };
}
