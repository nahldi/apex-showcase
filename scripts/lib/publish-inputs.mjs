import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const FUNCTIONAL_DOCS = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'CODEX.md',
  'DESIGN.md',
  'PRE-SHIP-CHECKLIST.md',
  'ROADMAP-DONE.md',
  'RULES.md',
]);

const ROOT_BUILD_FILES = new Set([
  'index.html',
  'package.json',
  'package-lock.json',
  'postcss.config.js',
  'tailwind.config.js',
  'tailwind.config.ts',
  'tsconfig.json',
  'tsconfig.app.json',
  'tsconfig.node.json',
  'vite.config.js',
  'vite.config.ts',
]);

                                                                             
                                                                              
                                                                
const RUNTIME_BUILD_SCRIPTS = new Set([
  'scripts/apply-staged-update-external.mjs',
  'scripts/sync-memory-headers.mjs',
  'scripts/lib/dev-artifact-freshness.mjs',
  'scripts/lib/external-update-bootstrap.mjs',
]);

function normalizeRelative(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function normalizedViteMode(value) {
  const mode = String(value || 'production').trim();
  if (!/^[a-z0-9_-]+$/i.test(mode) || mode === 'local') throw new Error(`invalid Vite build mode: ${mode || '(empty)'}`);
  return mode;
}

export function viteEnvironmentNames(modeValue = 'production') {
  const mode = normalizedViteMode(modeValue);
  return Object.freeze(['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`]);
}

export function viteEnvironmentPaths(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const paths = [];
  for (const relativePath of viteEnvironmentNames(options.mode)) {
    const absolutePath = path.join(root, relativePath);
    if (!fs.existsSync(absolutePath)) continue;
    const stat = fs.lstatSync(absolutePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error(`Vite env input must be a regular non-link file: ${relativePath}`);
    }
    paths.push(relativePath);
  }
  return paths;
}

function isRuntimeSource(relativePath) {
  return /^(?:electron|src|public|resources|assets|brand|chrome-connector|mobile-portal|skills)\//.test(relativePath)
    || ROOT_BUILD_FILES.has(relativePath)
    || /^(?:tsconfig(?:\.[^/]+)?\.json|vite\.config\.[cm]?[jt]s)$/.test(relativePath);
}

function isBuildScript(relativePath) {
  if (!relativePath.startsWith('scripts/')) return false;
  if (RUNTIME_BUILD_SCRIPTS.has(relativePath)) return true;
  if (/^scripts\/(?:check|verify|diag|smoke)-/.test(relativePath)) return false;
  if (/^scripts\/_/.test(relativePath)) return false;
  return /^(?:scripts\/(?:package|package-runtime-acquire|uv-runtime-acquire|publish-package|build-icon|channel-config|dev-package-artifact|release-history)\.mjs|scripts\/uv-runtime-lock\.json|scripts\/lib\/(?:atomic-release|publish-[^/]*|release-[^/]*|guard-failure[^/]*|owned-process[^/]*)\.mjs)$/.test(relativePath);
}

export function selectPublishStagePaths(options = {}) {
  const stage = String(options.stage || '').trim();
  if (stage !== 'verification' && stage !== 'build') throw new Error(`unknown publish input stage: ${stage || '(empty)'}`);
  const trackedPaths = [...new Set((options.trackedPaths || []).map(normalizeRelative).filter(Boolean))].sort();
  const viteEnvironment = new Set(viteEnvironmentNames(options.mode));
  return trackedPaths.filter((relativePath) => {
    if (stage === 'build') return viteEnvironment.has(relativePath) || isRuntimeSource(relativePath) || isBuildScript(relativePath) || relativePath === 'ROADMAP-DONE.md';
    if (isRuntimeSource(relativePath)) return true;
    if (relativePath.startsWith('scripts/')) return true;
    if (FUNCTIONAL_DOCS.has(relativePath)) return true;
    if (/^[^/]+\.md$/i.test(relativePath)) return true;
    if (relativePath.startsWith('docs/adr/')) return true;
    if (/^(?:package-lock\.json|package\.json|tsconfig(?:\.[^/]+)?\.json|vite\.config\.[cm]?[jt]s)$/.test(relativePath)) return true;
    return false;
  });
}

function appendPath(hash, root, absolutePath, relativePath) {
  const normalized = normalizeRelative(relativePath);
  const stat = fs.lstatSync(absolutePath);
  if (stat.isSymbolicLink()) {
    hash.update(`link\0${normalized}\0${fs.readlinkSync(absolutePath)}\0`);
    return;
  }
  if (stat.isDirectory()) {
    hash.update(`dir\0${normalized}\0`);
    for (const entry of fs.readdirSync(absolutePath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      appendPath(hash, root, path.join(absolutePath, entry.name), normalized ? `${normalized}/${entry.name}` : entry.name);
    }
    return;
  }
  if (!stat.isFile()) throw new Error(`publish stage input is not a regular file: ${normalized}`);
  hash.update(`file\0${normalized}\0${stat.mode}\0${stat.size}\0`);
  hash.update(fs.readFileSync(absolutePath));
  hash.update('\0');
}

export function digestPublishStagePaths(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const paths = [...new Set((options.paths || []).map(normalizeRelative).filter(Boolean))].sort();
  const hash = crypto.createHash('sha256');
  for (const relativePath of paths) {
    const absolutePath = path.resolve(root, relativePath);
    if (absolutePath !== root && !absolutePath.startsWith(`${root}${path.sep}`)) {
      throw new Error(`publish stage input escapes root: ${relativePath}`);
    }
    appendPath(hash, root, absolutePath, relativePath);
  }
  return hash.digest('hex');
}

export function digestPublishIndexPaths(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const paths = [...new Set((options.paths || []).map(normalizeRelative).filter(Boolean))].sort();
  const selected = new Set(paths);
  const records = new Map();
  const raw = execFileSync('git', ['ls-files', '-s', '-z'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  for (const record of raw.split('\0').filter(Boolean)) {
    const separator = record.indexOf('\t');
    if (separator < 0) continue;
    const relativePath = normalizeRelative(record.slice(separator + 1));
    if (selected.has(relativePath)) records.set(relativePath, record.slice(0, separator));
  }
  const hash = crypto.createHash('sha256');
  for (const relativePath of paths) {
    hash.update(relativePath);
    hash.update('\0');
    hash.update(records.get(relativePath) || 'untracked');
    hash.update('\0');
  }
  return hash.digest('hex');
}
