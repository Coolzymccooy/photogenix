// Licence gate: fails when anything PhotoGenix ships carries a licence a paid, closed-source product cannot use.
// Covers npm production packages (package-lock.json), Rust crates linked into the desktop app and WASM engine
// (cargo tree, normal dependencies only) and AI model files (licences/models.json). Policy: licences/policy.json.
// Usage: node scripts/licence-gate.cjs        (exit 1 and a list of problems when something fails)
const { existsSync, readFileSync, readdirSync, statSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join, resolve, relative } = require('node:path');
const os = require('node:os');

const ROOT = resolve(__dirname, '..');
const CARGO_ROOTS = ['photogenix', 'photogenix-engine-wasm'];

function loadPolicy(root = ROOT) {
  return JSON.parse(readFileSync(join(root, 'licences/policy.json'), 'utf8'));
}

/** Splits an SPDX expression into tokens. Legacy "MIT/Apache-2.0" separators count as OR. */
function tokenize(expr) {
  return expr
    .replace(/\s*\/\s*/g, ' OR ')
    .replace(/([()])/g, ' $1 ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Whether an SPDX licence expression is acceptable: an OR needs one acceptable side, an AND needs both.
 * A `WITH` exception only widens a licence, so the base licence decides. Unknown and empty licences fail.
 */
function expressionAllowed(expr, allowed) {
  if (!expr || !expr.trim()) return false;
  const tokens = tokenize(expr);
  let i = 0;
  const peek = () => tokens[i];
  const primary = () => {
    const t = tokens[i++];
    if (t === '(') {
      const v = orExpr();
      if (tokens[i++] !== ')') throw new Error(`unbalanced brackets in "${expr}"`);
      return v;
    }
    if (t === undefined || t === ')' || /^(AND|OR|WITH)$/i.test(t)) throw new Error(`unexpected "${t}" in "${expr}"`);
    if (peek() && /^WITH$/i.test(peek())) i += 2;
    return allowed.has(t.replace(/\+$/, ''));
  };
  const andExpr = () => {
    let v = primary();
    while (peek() && /^AND$/i.test(peek())) {
      i += 1;
      v = primary() && v;
    }
    return v;
  };
  const orExpr = () => {
    let v = andExpr();
    while (peek() && /^OR$/i.test(peek())) {
      i += 1;
      v = andExpr() || v;
    }
    return v;
  };
  const result = orExpr();
  if (i !== tokens.length) throw new Error(`trailing "${tokens.slice(i).join(' ')}" in "${expr}"`);
  return result;
}

function nameMatches(pattern, name) {
  if (!pattern.includes('*')) return pattern === name;
  const re = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
  return re.test(name);
}

/** Checks one package; returns a problem string or null. */
function judge(pkg, policy) {
  const allowed = new Set(policy.allowed);
  const exception = policy.exceptions.find((e) => e.ecosystem === pkg.ecosystem && nameMatches(e.name, pkg.name));
  if (exception) {
    // An exception holds only while the package declares what was reviewed; an upstream change must be reviewed again.
    const declared = exception.declared ?? exception.licence;
    return pkg.licence === declared
      ? null
      : `${pkg.ecosystem} ${pkg.name}@${pkg.version}: declares "${pkg.licence}", but its reviewed exception expects "${declared}"`;
  }
  let ok;
  try {
    ok = expressionAllowed(pkg.licence, allowed);
  } catch (err) {
    return `${pkg.ecosystem} ${pkg.name}@${pkg.version}: ${err.message}`;
  }
  return ok ? null : `${pkg.ecosystem} ${pkg.name}@${pkg.version}: licence "${pkg.licence || 'none declared'}" is not allowed`;
}

function packageJsonLicence(dir) {
  const file = join(dir, 'package.json');
  if (!existsSync(file)) return '';
  const pj = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof pj.license === 'string') return pj.license;
  if (Array.isArray(pj.licenses)) return pj.licenses.map((l) => l.type).join(' OR ');
  return '';
}

/** npm packages that ship (not dev-only), with licences from the lockfile or, when it has none, package.json. */
function npmPackages(root = ROOT) {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  return Object.entries(lock.packages)
    .filter(([key, v]) => key && !v.dev && !v.link)
    .map(([key, v]) => ({
      ecosystem: 'npm',
      name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: v.version ?? '?',
      licence: v.license || packageJsonLicence(join(root, key)),
    }));
}

function cargoBinary() {
  const home = join(os.homedir(), '.cargo/bin/cargo');
  return existsSync(home) ? home : 'cargo';
}

/** Crates linked into the shipped binaries (normal dependencies only; build tools and tests do not ship). */
function cargoPackages(root = ROOT) {
  const seen = new Map();
  for (const pkg of CARGO_ROOTS) {
    const out = execFileSync(
      cargoBinary(),
      ['tree', '-p', pkg, '-e', 'normal', '--prefix', 'none', '--format', '{p}|{l}', '--offline'],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    for (const line of out.split('\n')) {
      const m = /^(\S+) v(\S+)( \(([^)]*)\))?.*\|(.*)$/.exec(line.trim());
      if (!m) continue;
      const [, name, version, , source, licence] = m;
      if (source && source.startsWith(root)) continue; // our own workspace crates
      // cargo marks a crate it has already printed with a trailing "(*)".
      seen.set(`${name}@${version}`, { ecosystem: 'cargo', name, version, licence: licence.replace(/\(\*\)\s*$/, '').trim() });
    }
  }
  return [...seen.values()];
}

function walkModels(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? [p, ...walkModels(p)] : [p];
  });
}

/** Problems with model files: unlisted files, disallowed licences, listed files that are missing. */
function modelProblems(root = ROOT, policy = loadPolicy(root)) {
  const manifest = JSON.parse(readFileSync(join(root, 'licences/models.json'), 'utf8')).models;
  const allowed = new Set(policy.allowed);
  const problems = [];
  const covered = (file) => manifest.some((m) => file === m.path || file.startsWith(`${m.path}/`));
  for (const abs of walkModels(join(root, 'public/models'))) {
    const rel = relative(root, abs).split('\\').join('/');
    if (statSync(abs).isDirectory()) continue;
    if (!covered(rel)) problems.push(`model ${rel}: not listed in licences/models.json`);
  }
  for (const m of manifest) {
    if (!m.licence || !expressionAllowed(m.licence, allowed)) problems.push(`model ${m.path}: licence "${m.licence}" is not allowed`);
    if (!m.source) problems.push(`model ${m.path}: no source recorded`);
    const isRuntimeCopy = m.source && m.source.startsWith('npm:');
    const fetched = m.committed === false; // too large for git: fetched by a script, may be absent
    if (fetched && !/^[0-9a-f]{64}$/.test(m.sha256 ?? '')) problems.push(`model ${m.path}: a fetched model needs its sha256`);
    if (!isRuntimeCopy && !fetched && !existsSync(join(root, m.path))) problems.push(`model ${m.path}: listed but missing`);
  }
  return problems;
}

function runGate(root = ROOT, { cargo = true } = {}) {
  const policy = loadPolicy(root);
  const packages = [...npmPackages(root), ...(cargo ? cargoPackages(root) : [])];
  const problems = [
    ...packages.map((p) => judge(p, policy)).filter(Boolean),
    ...modelProblems(root, policy),
  ];
  return { checked: packages.length, problems };
}

module.exports = { expressionAllowed, judge, npmPackages, cargoPackages, modelProblems, runGate, loadPolicy };

if (require.main === module) {
  const { checked, problems } = runGate();
  if (problems.length > 0) {
    console.error(`[licences] ${problems.length} problem(s) in ${checked} packages and the models:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`[licences] ${checked} packages and all models pass licences/policy.json`);
}
