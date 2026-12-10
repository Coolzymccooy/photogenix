import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach((r) => rmSync(r, { recursive: true, force: true })));

interface Machine {
  readonly cargo?: boolean;
  readonly rustup?: boolean;
  readonly target?: boolean;
  readonly env?: Record<string, string>;
}

/** Runs the real build script on a pretend machine whose Rust tools only record what they were asked to do. */
function buildOn({ cargo = true, rustup = true, target = true, env = {} }: Machine) {
  const root = mkdtempSync(path.join(tmpdir(), 'pg-wasm-'));
  roots.push(root);
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'log');
  const libdir = path.join(root, 'rustlib-wasm');
  for (const d of [bin, path.join(root, 'scripts')]) mkdirSync(d);
  writeFileSync(log, '');
  if (target) mkdirSync(libdir);
  copyFileSync(path.resolve('scripts/build-wasm.cjs'), path.join(root, 'scripts/build-wasm.cjs'));
  const tool = (name: string, body: string) => {
    writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`);
    chmodSync(path.join(bin, name), 0o755);
  };
  const out = path.join(root, 'target/wasm32-unknown-unknown/release');
  if (cargo) {
    tool('cargo', `[ "$1" = "--version" ] && exit 0\n[ -d "${libdir}" ] || exit 101\n/bin/mkdir -p "${out}"\necho wasm > "${out}/photogenix_engine_wasm.wasm"`);
    tool('rustc', `echo "${libdir}"`);
  }
  if (rustup) tool('rustup', `/bin/mkdir -p "${libdir}"`);
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/build-wasm.cjs')], { env: { PATH: bin, ...env }, encoding: 'utf8' });
  const called = readFileSync(log, 'utf8').split('\n').filter((l) => l && !l.includes('--version') && !l.startsWith('rustc'));
  return { code: run.status, output: run.stdout + run.stderr, called, built: existsSync(path.join(root, 'public/wasm/photogenix_engine_wasm.wasm')) };
}

const BUILD = 'cargo build -p photogenix-engine-wasm --target wasm32-unknown-unknown --release';

// The pretend tools are shell scripts.
describe.skipIf(process.platform === 'win32')('building the browser engine', () => {
  it('adds the missing browser target first, as on Vercel', () => {
    const r = buildOn({ target: false, env: { VERCEL: '1' } });
    expect(r.called).toEqual(['rustup target add wasm32-unknown-unknown', BUILD]);
    expect([r.code, r.built]).toEqual([0, true]);
  });

  it('just builds when the target is there', () => {
    const r = buildOn({});
    expect(r.called).toEqual([BUILD]);
    expect([r.code, r.built]).toEqual([0, true]);
  });

  it('says what is missing when it cannot add the target', () => {
    const r = buildOn({ target: false, rustup: false });
    expect(r.code).toBe(1);
    expect(r.output).toContain('rustup target add wasm32-unknown-unknown');
    expect(r.called).toEqual([]);
  });

  it('never publishes a site without its engine', () => {
    expect(buildOn({ cargo: false, env: { VERCEL: '1' } }).code).toBe(1);
    expect(buildOn({ cargo: false, env: { PHOTOGENIX_ALLOW_NO_WASM: '1' } }).code).toBe(0);
  });
});
