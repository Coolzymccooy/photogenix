import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { join } from 'path';
import os from 'os';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const gate = require('../scripts/licence-gate.cjs') as {
  expressionAllowed: (expr: string, allowed: Set<string>) => boolean;
  judge: (pkg: { ecosystem: string; name: string; version: string; licence: string }, policy: unknown) => string | null;
  npmPackages: () => { ecosystem: string; name: string; licence: string }[];
  cargoPackages: () => { ecosystem: string; name: string; licence: string }[];
  modelProblems: (root?: string) => string[];
  runGate: () => { checked: number; problems: string[] };
  loadPolicy: () => { allowed: string[]; exceptions: { name: string }[] };
};

const policy = gate.loadPolicy();
const allowed = new Set(policy.allowed);
const pkg = (licence: string, name = 'x') => ({ ecosystem: 'npm', name, version: '1.0.0', licence });

describe('licence expressions', () => {
  it('accepts permissive licences, alone or offered as a choice', () => {
    for (const e of ['MIT', 'Apache-2.0 OR MIT', 'MIT/Apache-2.0', '(MIT OR GPL-3.0-or-later)', 'Apache-2.0 WITH LLVM-exception', '(MIT OR Apache-2.0) AND Unicode-3.0']) {
      expect(gate.expressionAllowed(e, allowed), e).toBe(true);
    }
  });

  it('refuses copyleft, non-commercial, unknown and missing licences', () => {
    for (const e of ['GPL-3.0-only', 'AGPL-3.0-or-later', 'LGPL-2.1-only', 'MIT AND GPL-2.0-only', 'CC-BY-NC-4.0', 'SSPL-1.0', 'UNLICENSED', 'SEE LICENSE IN LICENSE', '']) {
      expect(gate.judge(pkg(e), policy), e).not.toBeNull();
    }
  });

  it('reports a malformed expression instead of passing it', () => {
    expect(gate.judge(pkg('MIT OR (Apache-2.0'), policy)).toMatch(/unbalanced/);
  });
});

describe('exceptions', () => {
  it('cover only the reviewed licence; an upstream change needs a new review', () => {
    const libvips = { ecosystem: 'npm', name: '@img/sharp-libvips-darwin-arm64', version: '1.2.0' };
    expect(gate.judge({ ...libvips, licence: 'LGPL-3.0-or-later' }, policy)).toBeNull();
    expect(gate.judge({ ...libvips, licence: 'GPL-3.0-only' }, policy)).toMatch(/reviewed exception/);
  });

  it('records LibRaw, which the raw crate compiles in although its metadata says MIT', () => {
    const libraw = policy.exceptions.find((e) => e.name === 'rsraw-sys') as unknown as { declared: string; licence: string } | undefined;
    expect(libraw).toMatchObject({ declared: 'MIT', licence: 'CDDL-1.0' });
  });
});

describe('models', () => {
  it('fails a model file that is not listed with an allowed licence', () => {
    const root = mkdtempSync(join(os.tmpdir(), 'pg-licences-'));
    mkdirSync(join(root, 'licences'));
    mkdirSync(join(root, 'public/models/face'), { recursive: true });
    writeFileSync(join(root, 'licences/policy.json'), JSON.stringify(policy));
    writeFileSync(join(root, 'public/models/face/codeformer.pth'), 'x');
    writeFileSync(join(root, 'public/models/face/ok.task'), 'x');
    writeFileSync(
      join(root, 'licences/models.json'),
      JSON.stringify({
        models: [
          { path: 'public/models/face/ok.task', licence: 'Apache-2.0', source: 'https://example.test/ok' },
          { path: 'public/models/face/gone.onnx', licence: 'S-Lab-NC', source: 'https://example.test/gone' },
        ],
      }),
    );
    const problems = gate.modelProblems(root);
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/codeformer\.pth: not listed/),
        expect.stringMatching(/gone\.onnx: licence "S-Lab-NC" is not allowed/),
        expect.stringMatching(/gone\.onnx: listed but missing/),
      ]),
    );
    expect(problems.some((p) => p.includes('ok.task'))).toBe(false);
  });

  it('lets a large fetched model be absent, but only with a checked sha256', () => {
    const root = mkdtempSync(join(os.tmpdir(), 'pg-licences-'));
    mkdirSync(join(root, 'licences'));
    writeFileSync(join(root, 'licences/policy.json'), JSON.stringify(policy));
    writeFileSync(
      join(root, 'licences/models.json'),
      JSON.stringify({
        models: [
          { path: 'public/models/big/a.onnx', licence: 'Apache-2.0', source: 'https://example.test/a', committed: false, sha256: 'a'.repeat(64) },
          { path: 'public/models/big/b.onnx', licence: 'Apache-2.0', source: 'https://example.test/b', committed: false },
        ],
      }),
    );
    const problems = gate.modelProblems(root);
    expect(problems).toEqual([expect.stringMatching(/b\.onnx: a fetched model needs its sha256/)]);
  });
});

describe('what PhotoGenix ships today', () => {
  it('reads licences for shipped npm packages, including ones the lockfile leaves blank', () => {
    const npm = gate.npmPackages();
    expect(npm.find((p) => p.name === 'busboy')?.licence).toBe('MIT');
    expect(npm.some((p) => p.name === 'vitest')).toBe(false); // dev-only tools do not ship
  });

  it('passes the policy: npm, Rust crates and models', () => {
    const crates = gate.cargoPackages();
    expect(crates.find((c) => c.name === 'rsraw-sys')).toBeDefined();
    expect(crates.some((c) => c.name === 'photogenix-engine')).toBe(false); // our own crates
    const { checked, problems } = gate.runGate();
    expect(problems).toEqual([]);
    expect(checked).toBeGreaterThan(400);
  }, 60_000);
});
