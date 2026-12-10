// Fetches the LaMa inpainting model (208 MB, Apache-2.0) used for blemish and stray-hair removal, and checks it
// against the sha256 reviewed on 2026-12-09 (licences/models.json). Too large for git, so each machine fetches it once.
// Usage: node scripts/fetch-lama.cjs
const { createHash } = require('node:crypto');
const { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const root = resolve(__dirname, '..');
const entry = JSON.parse(readFileSync(resolve(root, 'licences/models.json'), 'utf8')).models.find((m) => m.path.endsWith('lama_fp32.onnx'));
const target = resolve(root, entry.path);

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

async function main() {
  if (existsSync(target) && sha(target) === entry.sha256) {
    console.log('[lama] model present and verified');
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  const partial = `${target}.partial`;
  const res = await fetch(entry.source);
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(partial));
  const got = sha(partial);
  if (got !== entry.sha256) {
    rmSync(partial);
    throw new Error(`sha256 ${got} does not match the reviewed ${entry.sha256}`);
  }
  renameSync(partial, target);
  console.log('[lama] model downloaded and verified');
}

main().catch((err) => {
  console.error(`[lama] ${err.message}`);
  process.exit(1);
});
