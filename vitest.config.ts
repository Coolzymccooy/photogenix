import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Without this Vitest empties stylesheets, including the gallery's `?raw` import.
    css: true,
  },
});
