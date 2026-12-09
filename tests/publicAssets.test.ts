import { existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { expect, test } from 'vitest';

test.each([
  ['production', false],
  ['bundled', true],
] as const)('%s build includes LaMa: %s', async (mode, includesLama) => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'photogenix-build-'));
  try {
    mkdirSync(path.join(root, 'public/models/lama'), { recursive: true });
    writeFileSync(path.join(root, 'public/models/lama/lama_fp32.onnx'), 'test fixture');
    writeFileSync(path.join(root, 'public/models/face.task'), 'test fixture');
    writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>Build test</title>');
    await build({ root, mode, configFile: path.resolve('vite.config.mts'), logLevel: 'silent' });
    expect(existsSync(path.join(root, 'dist/models/lama'))).toBe(includesLama);
    expect(existsSync(path.join(root, 'dist/models/face.task'))).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
