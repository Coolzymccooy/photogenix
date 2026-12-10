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

const TARGET = 'wasm32-unknown-unknown';

/** Whether this Rust can compile for the browser: the target is a separate download. */
function hasTarget() {
  try {
    const dir = execFileSync('rustc', ['--print', 'target-libdir', '--target', TARGET], { encoding: 'utf8' }).trim();
    return fs.existsSync(dir);
  } catch {
    return false;
  }
}

/** Build machines (Vercel's, for one) come with Rust but not the browser target, so it is added when missing. */
function ensureTarget() {
  if (hasTarget()) return;
  console.log(`[photogenix] Adding the Rust ${TARGET} target`);
  try {
    execFileSync('rustup', ['target', 'add', TARGET], { cwd: root, stdio: 'inherit' });
  } catch {
    console.error(`[photogenix] Rust cannot build for the browser here. Run \`rustup target add ${TARGET}\` and build again.`);
    process.exit(1);
  }
}

if (hasCargo()) {
  ensureTarget();
  execFileSync('cargo', ['build', '-p', 'photogenix-engine-wasm', '--target', TARGET, '--release'], { cwd: root, stdio: 'inherit' });
  fs.mkdirSync(publicWasmDir, { recursive: true });
  fs.copyFileSync(wasmTarget, publicWasmDest);
  console.log(`[photogenix] Copied WASM engine -> ${path.relative(root, publicWasmDest)}`);
} else if (fs.existsSync(publicWasmDest)) {
  console.log('[photogenix] Using prebuilt public/wasm/photogenix_engine_wasm.wasm');
} else if (process.env.PHOTOGENIX_ALLOW_NO_WASM === '1') {
  console.warn('[photogenix] Building without the WASM engine, as asked: photos will show unedited.');
} else {
  // A failed build keeps the last good site live; one without the engine would be an editor that cannot edit.
  console.error(
    `[photogenix] Rust/Cargo is required to build public/wasm/photogenix_engine_wasm.wasm. Install Rust + \`rustup target add ${TARGET}\` and re-run \`npm run build\`.`
  );
  process.exit(1);
}
