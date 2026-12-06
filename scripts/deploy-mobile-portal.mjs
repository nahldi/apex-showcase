#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inspectMobileAssetRevisions, syncMobileAssetRevisions } from './mobile-asset-revisions.mjs';

const argv = process.argv.slice(2);
const knownFlags = new Set(['--deploy', '--sync-only', '--dry-run', '--check-shell', '--help']);
const unknownFlags = argv.filter((arg) => !knownFlags.has(arg));
if (unknownFlags.length) {
  throw new Error(`unknown argument(s): ${unknownFlags.join(', ')}`);
}

const deployRequested = argv.includes('--deploy');
const syncOnly = argv.includes('--sync-only');
const dryRun = argv.includes('--dry-run');
const checkShell = argv.includes('--check-shell');

if (argv.includes('--help')) {
  console.log('Usage: node scripts/deploy-mobile-portal.mjs (--sync-only | --deploy) [--dry-run]');
  console.log('       node scripts/deploy-mobile-portal.mjs --dry-run');
  console.log('       node scripts/deploy-mobile-portal.mjs --check-shell');
  process.exit(0);
}
if (deployRequested && syncOnly) {
  throw new Error('--deploy and --sync-only are mutually exclusive');
}
if (!deployRequested && !syncOnly && !dryRun && !checkShell) {
  throw new Error('refusing to run without --sync-only, --deploy, --dry-run, or --check-shell');
}

const samePath = (left, right) => {
  const normalize = (value) => resolve(value).replaceAll('/', sep).toLowerCase();
  return normalize(left) === normalize(right);
};
const inside = (root, candidate) => {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
};
const sha256 = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

function requireRealPathExact(expected, label, type = 'directory') {
  if (!existsSync(expected)) {
    throw new Error(`${label} is missing: ${expected}`);
  }
  const info = lstatSync(expected);
  if (info.isSymbolicLink()) {
    throw new Error(`${label} must not be a symlink: ${expected}`);
  }
  if (type === 'directory' ? !info.isDirectory() : !info.isFile()) {
    throw new Error(`${label} must be a ${type}: ${expected}`);
  }
  const canonical = realpathSync(expected);
  if (!samePath(canonical, expected)) {
    throw new Error(`${label} escapes through a symlink: ${expected} -> ${canonical}`);
  }
  return canonical;
}

function gitBashCandidates() {
  if (process.platform !== 'win32') return ['bash'];
  const candidates = [];
  const configured = String(process.env.APEX_GIT_BASH || '').trim();
  if (configured && isAbsolute(configured)) candidates.push(configured);
  const programFiles = String(process.env.ProgramFiles || 'C:\\Program Files');
  const localAppData = String(process.env.LOCALAPPDATA || '');
  candidates.push(
    join(programFiles, 'Git', 'bin', 'bash.exe'),
    join(programFiles, 'Git', 'usr', 'bin', 'bash.exe'),
  );
  if (localAppData) candidates.push(join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe'));
  const whereGit = spawnSync('where.exe', ['git.exe'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5_000,
  });
  if (whereGit.status === 0) {
    for (const gitExe of String(whereGit.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)) {
      candidates.push(resolve(dirname(gitExe), '..', 'bin', 'bash.exe'));
    }
  }
  return [...new Set(candidates.map((candidate) => resolve(candidate)))];
}

function resolveGitBashExecutable() {
  const failures = [];
  for (const candidate of gitBashCandidates()) {
    if (process.platform === 'win32') {
      if (/\\Windows\\System32\\bash\.exe$/i.test(candidate)) {
        failures.push(`${candidate}: WSL launcher is not Git Bash`);
        continue;
      }
      if (!existsSync(candidate) || !lstatSync(candidate).isFile()) {
        failures.push(`${candidate}: missing`);
        continue;
      }
    }
    const probe = spawnSync(candidate, ['--version'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 5_000,
    });
    if (probe.status === 0 && /GNU bash/i.test(`${probe.stdout || ''}${probe.stderr || ''}`)) {
      return process.platform === 'win32' ? realpathSync(candidate) : candidate;
    }
    failures.push(`${candidate}: GNU Bash probe failed`);
  }
  throw new Error(`Git Bash is required for mobile deployment. Checked: ${failures.join('; ')}`);
}

if (checkShell) {
  console.log(`deploy-mobile-portal: SHELL OK ${resolveGitBashExecutable()}`);
  process.exit(0);
}

const repoRoot = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const expectedSourceRoot = resolve(repoRoot, 'mobile-portal', 'web');
                                                                                
                                                                                  
                                                                                   
const configuredDeployRepo = String(process.env.APEX_PORTAL_DEPLOY_REPO || '').trim();
if (!configuredDeployRepo) {
  throw new Error('set APEX_PORTAL_DEPLOY_REPO to the checkout holding your Cloudflare Pages project (see mobile-portal/DEPLOY.md)');
}
const deployProject = String(process.env.APEX_PORTAL_DEPLOY_PROJECT || 'apex-portal').trim();
const deploySubdir = String(process.env.APEX_PORTAL_DEPLOY_SUBDIR || 'apex-portal/web').trim();
const deployLoaderRel = String(process.env.APEX_PORTAL_DEPLOY_SECRETS || 'shared/load-secrets.sh').trim();
const portalOrigin = String(process.env.APEX_PORTAL_ORIGIN || 'https://portal.example.com').replace(/\/+$/, '');
const expectedDeployRepo = resolve(configuredDeployRepo);
const expectedDeployRoot = resolve(expectedDeployRepo, ...deploySubdir.split(/[\\/]+/));
const expectedLoader = resolve(expectedDeployRepo, ...deployLoaderRel.split(/[\\/]+/));

const sourceRoot = requireRealPathExact(expectedSourceRoot, 'mobile portal source');
const revisionState = dryRun
  ? inspectMobileAssetRevisions(sourceRoot)
  : syncMobileAssetRevisions(sourceRoot);
if (revisionState.failures.length) {
  throw new Error('mobile asset revision drift: ' + revisionState.failures.join(', '));
}
if (revisionState.changed) {
  console.log('deploy-mobile-portal: refreshed cache pins to ' + revisionState.appRev);
}
const deployRepo = requireRealPathExact(expectedDeployRepo, 'Pages deploy repo');
if (!samePath(deployRepo, expectedDeployRepo)) {
  throw new Error(`deploy repo must be exactly the configured checkout: ${expectedDeployRepo}`);
}
const deployRoot = requireRealPathExact(expectedDeployRoot, 'mobile portal deploy root');
const credentialsLoader = requireRealPathExact(
  expectedLoader,
  'Cloudflare credentials loader',
  'file',
);
if (!inside(deployRepo, deployRoot) || !inside(deployRepo, credentialsLoader)) {
  throw new Error('deploy root or credentials loader escapes the configured deploy repo');
}

const requiredAssets = [
  'bootstrap.js',
  'app.js',
  'sw.js',
  'index.html',
  'styles.css',
  '.cachebust.json',
  'manifest.webmanifest',
  '_headers',
];
const assets = requiredAssets;
for (const asset of assets) {
  const source = resolve(sourceRoot, asset);
  if (!inside(sourceRoot, source)) {
    throw new Error(`source asset escapes mobile portal source: ${asset}`);
  }
  requireRealPathExact(source, `required source asset ${asset}`, 'file');
}

function assertSafeDestination(relativeAsset, createParents) {
  const target = resolve(deployRoot, relativeAsset);
  if (!inside(deployRoot, target)) {
    throw new Error(`destination asset escapes deploy root: ${relativeAsset}`);
  }

  const relativeParent = relative(deployRoot, dirname(target));
  const segments = relativeParent === '' ? [] : relativeParent.split(sep);
  let cursor = deployRoot;
  for (const segment of segments) {
    cursor = join(cursor, segment);
    if (existsSync(cursor)) {
      const info = lstatSync(cursor);
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new Error(`destination parent is unsafe: ${relative(deployRoot, cursor)}`);
      }
      if (!samePath(realpathSync(cursor), cursor)) {
        throw new Error(`destination parent escapes through a symlink: ${relative(deployRoot, cursor)}`);
      }
    } else if (createParents) {
      mkdirSync(cursor);
    }
  }

  if (existsSync(target)) {
    const info = lstatSync(target);
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error(`destination asset is unsafe: ${relativeAsset}`);
    }
    if (!samePath(realpathSync(target), target)) {
      throw new Error(`destination asset escapes through a symlink: ${relativeAsset}`);
    }
  }
  return target;
}

for (const asset of assets) {
  assertSafeDestination(asset, false);
  sha256(join(sourceRoot, asset));
}

if (dryRun) {
  const action = deployRequested ? 'sync and deploy' : 'sync only';
  console.log(`deploy-mobile-portal: DRY RUN - validated ${assets.length} assets; would ${action}`);
  process.exit(0);
}

for (const asset of assets) {
  const source = join(sourceRoot, asset);
  const target = assertSafeDestination(asset, true);
  const temp = join(
    dirname(target),
    `.${asset.split(sep).at(-1)}.apex-${process.pid}-${randomUUID()}.tmp`,
  );
  if (!inside(deployRoot, temp) || existsSync(temp)) {
    throw new Error(`could not allocate a safe temporary destination for: ${asset}`);
  }
  try {
    copyFileSync(source, temp, constants.COPYFILE_EXCL);
    if (sha256(source) !== sha256(temp)) {
      throw new Error(`temporary copy hash mismatch: ${asset}`);
    }
    renameSync(temp, target);
  } finally {
    if (existsSync(temp)) rmSync(temp, { force: true });
  }
}

for (const asset of assets) {
  const sourceHash = sha256(join(sourceRoot, asset));
  const deployHash = sha256(assertSafeDestination(asset, false));
  if (sourceHash !== deployHash) {
    throw new Error(`post-copy SHA-256 mismatch: ${asset}`);
  }
}

if (syncOnly) {
  console.log(`deploy-mobile-portal: SYNC OK - verified SHA-256 for ${assets.length} assets`);
  process.exit(0);
}

const deploy = spawnSync(
  resolveGitBashExecutable(),
  [
    '-lc',
    `set +x; source ./${deployLoaderRel} >/dev/null 2>&1 || { echo "credentials loader failed" >&2; exit 1; }; exec npx --no-install wrangler pages deploy ./${deploySubdir} --project-name=${deployProject} --branch=main --commit-dirty=true`,
  ],
  {
    cwd: deployRepo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  },
);
if (deploy.stdout) process.stdout.write(deploy.stdout);
if (deploy.stderr) process.stderr.write(deploy.stderr);
if (deploy.error) {
  throw new Error(`Cloudflare Pages deploy could not start: ${deploy.error.message}`);
}
if (deploy.status !== 0) {
  throw new Error(`Cloudflare Pages deploy failed with exit code ${deploy.status ?? 'unknown'}`);
}

                                                                             
                                                                                 
                                                                          
const liveAssets = assets.filter((asset) => asset !== '_headers');
const expected = new Map(liveAssets.map((asset) => [asset, sha256(join(sourceRoot, asset))]));
let pending = new Map(expected);
let lastErrors = new Map();
for (let attempt = 1; attempt <= 8 && pending.size; attempt += 1) {
  const checks = await Promise.all([...pending].map(async ([asset, expectedHash]) => {
    try {
      const pathname = asset.split('/').map(encodeURIComponent).join('/');
      const response = await fetch(portalOrigin + '/' + pathname + '?verify=' + Date.now(), {
        headers: { 'cache-control': 'no-cache' },
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const actualHash = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
      if (actualHash !== expectedHash) {
        throw new Error('hash ' + actualHash.slice(0, 12) + ' != ' + expectedHash.slice(0, 12));
      }
      return { asset, ok: true };
    } catch (error) {
      return { asset, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }));
  for (const check of checks) {
    if (check.ok) {
      pending.delete(check.asset);
      lastErrors.delete(check.asset);
    } else {
      lastErrors.set(check.asset, check.error);
    }
  }
  if (pending.size) await new Promise((resolveWait) => setTimeout(resolveWait, 2_000 * attempt));
}
if (pending.size) {
  const detail = [...pending.keys()].map((asset) => asset + ': ' + (lastErrors.get(asset) || 'not converged')).join('; ');
  throw new Error('live mobile portal did not converge: ' + detail);
}
console.log('deploy-mobile-portal: DEPLOY OK - ' + liveAssets.length + ' live assets byte-verified');
