import { expect, test } from 'vitest';
import { sanitizeFaces } from '../services/webglPreview';

test('Even defaults to zero and clamps invalid and out-of-range values', () => {
  const outline: [number, number][] = [[0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
  const faces = [undefined, NaN, -10, 125, 40].map((skin_tone_even) => ({ outline, skin_tone_even }));
  expect(sanitizeFaces(faces).map((face) => face.skin_tone_even)).toEqual([0, 0, 0, 100, 40]);
});
