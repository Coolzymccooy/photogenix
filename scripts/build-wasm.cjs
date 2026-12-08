#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const wasmTarget = path.join(
  root,
  'target',
  'wasm32-unknown-unknown',
  'release',
  'photogenix_engine_wasm.wasm'
);
const publicWasmDir = path.join(root, 'public', 'wasm');
const publicWasmDest = path.join(publicWasmDir, 'photogenix_engine_wasm.wasm');

function hasCargo() {
  try {
    execFileSync('cargo', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

if (hasCargo()) {
  execFileSync(
    'cargo',
    [
      'build',
      '-p',
      'photogenix-engine-wasm',
      '--target',
      'wasm32-unknown-unknown',
      '--release',
    ],
    { cwd: root, stdio: 'inherit' }
  );
  fs.mkdirSync(publicWasmDir, { recursive: true });
  fs.copyFileSync(wasmTarget, publicWasmDest);
  console.log(`[photogenix] Copied WASM engine -> ${path.relative(root, publicWasmDest)}`);
} else if (fs.existsSync(publicWasmDest)) {
  console.log('[photogenix] Using prebuilt public/wasm/photogenix_engine_wasm.wasm');
} else if (process.env.VERCEL || process.env.PHOTOGENIX_ALLOW_NO_WASM === '1') {
  console.warn(
    '[photogenix] Cargo not available in this build container; skipping WASM build (Develop preview falls back to unedited image).'
  );
} else {
  console.error(
    '[photogenix] Rust/Cargo is required to build public/wasm/photogenix_engine_wasm.wasm. Install Rust + `rustup target add wasm32-unknown-unknown` and re-run `npm run build`.'
  );
  process.exit(1);
}
