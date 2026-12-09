import { expect, test } from 'vitest';
import { sanitizeRecipe } from '../services/webglPreview';

test('defaults to Auto and preserves an explicit Linear base curve', () => {
  expect(sanitizeRecipe({}).base_curve).toBe('auto');
  expect(sanitizeRecipe({ base_curve: 'linear' }).base_curve).toBe('linear');
});
