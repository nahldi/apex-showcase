#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  readdirSync, readlinkSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncMobileAssetRevisions } from './mobile-asset-revisions.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const helperPath = join(root, 'scripts', 'deploy-mobile-portal.mjs');
const helper = readFileSync(helperPath, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const EXPECTED_ASSETS = ['bootstrap.js', 'app.js', 'sw.js', 'index.html', 'styles.css', '.cachebust.json', 'manifest.webmanifest', '_headers'];

function validate(source, scripts = pkg.scripts ?? {}) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  const listStart = source.indexOf('const requiredAssets = [');
  const listEnd = source.indexOf('];', listStart);
  const listed = listStart >= 0 && listEnd > listStart
    ? [...source.slice(listStart, listEnd).matchAll(/'([^']+)'/g)].map((match) => match[1])
    : [];
  need(JSON.stringify(listed) === JSON.stringify(EXPECTED_ASSETS), 'allowlist is not the exact eight shell assets');
  need(!listed.some((asset) => asset === 'config.js' || asset.startsWith('icon-') || asset.includes('vendor')), 'deploy-owned config/icons/vendor entered the allowlist');
  need(source.includes("const knownFlags = new Set(['--deploy', '--sync-only', '--dry-run', '--check-shell', '--help']);"), 'explicit mode flags changed');
  need(source.includes('if (deployRequested && syncOnly)'), 'mutually-exclusive mode check removed');
  need(source.includes('if (!deployRequested && !syncOnly && !dryRun && !checkShell)'), 'no-mode refusal removed');
  need(source.includes('function resolveGitBashExecutable()'), 'Git Bash executable discovery removed');
  need(/spawnSync\(\s*resolveGitBashExecutable\(\)/.test(source), 'deployment does not execute the resolved Git Bash path');
  need(!/spawnSync\(\s*['"]bash['"]/.test(source), 'deployment resolves bare bash and can enter WSL');
  const shellExit = source.indexOf('if (checkShell) {');
  const repoResolution = source.indexOf('const repoRoot = realpathSync(');
  need(shellExit >= 0 && repoResolution > shellExit && source.slice(shellExit, repoResolution).includes('process.exit(0);'),
    'check-shell mode does not exit before project and deploy-tree work');

  const dryStart = source.indexOf('if (dryRun) {');
  const copyStart = source.indexOf("for (const asset of assets) {\n  const source = join(sourceRoot, asset);", dryStart);
  const dryBlock = dryStart >= 0 && copyStart > dryStart ? source.slice(dryStart, copyStart) : '';
  need(dryStart >= 0 && copyStart > dryStart && dryBlock.includes('process.exit(0);'), 'dry-run does not exit before mutation');
  need(!/(?:copyFileSync|renameSync|rmSync|mkdirSync|spawnSync)\s*\(/.test(dryBlock), 'dry-run contains a mutating operation');

  const deletes = [...source.matchAll(/rmSync\s*\(/g)].length;
  need(deletes === 1 && source.includes('if (existsSync(temp)) rmSync(temp, { force: true });'), 'delete scope exceeds temporary-file cleanup');
  need(!source.includes('rmSync(target') && !source.includes('recursive: true'), 'deploy target deletion is possible');
  need(source.includes('} finally {\n    if (existsSync(temp)) rmSync(temp, { force: true });\n  }'), 'temporary file cleanup is not guaranteed by finally');

  const verifyStart = source.indexOf("for (const asset of assets) {\n  const sourceHash = sha256(join(sourceRoot, asset));");
  const verifyEnd = source.indexOf('if (syncOnly) {', verifyStart);
  const deployStart = source.indexOf('const deploy = spawnSync(');
  need(verifyStart >= 0 && verifyEnd > verifyStart && deployStart > verifyEnd, 'deploy can start before post-sync hash verification');
  need(source.slice(verifyStart, verifyEnd).includes('sourceHash !== deployHash'), 'post-sync hash equality check removed');
  need(source.includes('--project-name=${deployProject} --branch=main --commit-dirty=true'), 'production deploy is not pinned to the main branch');
  need(scripts['mobile:sync'] === 'node scripts/deploy-mobile-portal.mjs --sync-only', 'mobile:sync is missing or not explicit');
  need(scripts['mobile:deploy'] === 'node scripts/deploy-mobile-portal.mjs --deploy', 'mobile:deploy is missing or not explicit');
  need(scripts['check:mobile-deploy-helper'] === 'node scripts/check-mobile-deploy-helper.mjs', 'helper guard is not registered');
  return errors;
}

const errors = validate(helper);
if (errors.length) {
  for (const error of errors) console.error('FAIL:', error);
  process.exit(1);
}

function treeSnapshot(start) {
  if (!existsSync(start)) throw new Error('deploy root missing: ' + start);
  const rows = [];
  const visit = (candidate) => {
    const info = lstatSync(candidate);
    const rel = relative(start, candidate).replaceAll('\\', '/');
    if (info.isSymbolicLink()) { rows.push(['link', rel, readlinkSync(candidate)]); return; }
    if (info.isDirectory()) {
      rows.push(['dir', rel, info.mode]);
      for (const name of readdirSync(candidate).sort()) visit(join(candidate, name));
      return;
    }
    const hash = createHash('sha256').update(readFileSync(candidate)).digest('hex');
    rows.push(['file', rel, info.mode, info.size, info.mtimeMs, hash]);
  };
  visit(start);
  return JSON.stringify(rows);
}

function mutant(label, mutate, expected) {
  const changed = mutate(helper);
  if (changed === helper) throw new Error(`mutation anchor stale: ${label}`);
  if (!validate(changed).some((error) => error.includes(expected))) throw new Error(`mutation escaped guard: ${label}`);
  console.log('  mutation caught:', label);
}

const fixtureRoot = mkdtempSync(join(tmpdir(), 'apex-mobile-deploy-'));
try {
  const fixtureProject = join(fixtureRoot, 'project');
  const fixtureScripts = join(fixtureProject, 'scripts');
  const fixtureSourceRoot = join(fixtureProject, 'mobile-portal', 'web');
  const fixtureDeployRepo = join(fixtureRoot, 'pages-deploy-repo');
  const fixtureDeployRoot = join(fixtureDeployRepo, 'apex-portal', 'web');
  const fixtureHelperPath = join(fixtureScripts, 'deploy-mobile-portal.mjs');
  mkdirSync(fixtureScripts, { recursive: true });
  mkdirSync(fixtureDeployRoot, { recursive: true });
  mkdirSync(join(fixtureDeployRepo, 'shared'), { recursive: true });
  cpSync(join(root, 'mobile-portal', 'web'), fixtureSourceRoot, { recursive: true });
  const fixtureRevision = syncMobileAssetRevisions(fixtureSourceRoot);
  if (fixtureRevision.failures.length) throw new Error(`could not normalize fixture revisions: ${fixtureRevision.failures.join(', ')}`);
  cpSync(helperPath, fixtureHelperPath);
  cpSync(join(root, 'scripts', 'mobile-asset-revisions.mjs'), join(fixtureScripts, 'mobile-asset-revisions.mjs'));
  writeFileSync(join(fixtureDeployRepo, 'shared', 'load-secrets.sh'), 'return 0\n');

  const before = treeSnapshot(fixtureDeployRoot);
  const dry = spawnSync(process.execPath, [fixtureHelperPath, '--sync-only', '--dry-run'], {
    cwd: fixtureProject, encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  if (dry.status !== 0 || !dry.stdout.includes('DRY RUN')) throw new Error(`executable dry-run failed: ${(dry.stderr || dry.stdout).trim()}`);
  const after = treeSnapshot(fixtureDeployRoot);
  if (after !== before) throw new Error('executable dry-run mutated the deploy tree');

  const shell = spawnSync(process.execPath, [fixtureHelperPath, '--check-shell'], {
    cwd: fixtureProject, encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  if (shell.status !== 0 || !shell.stdout.includes('SHELL OK')) {
    throw new Error(`executable shell discovery failed: ${(shell.stderr || shell.stdout).trim()}`);
  }
  if (process.platform === 'win32') {
    const poisoned = spawnSync(process.execPath, [fixtureHelperPath, '--check-shell'], {
      cwd: fixtureProject,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, APEX_GIT_BASH: 'C:\\Windows\\System32\\bash.exe' },
    });
    if (poisoned.status !== 0 || /Windows\\System32\\bash\.exe/i.test(poisoned.stdout || '')) {
      throw new Error(`poisoned WSL bash was not rejected: ${(poisoned.stderr || poisoned.stdout).trim()}`);
    }
  }

  for (const args of [[], ['--deploy', '--sync-only', '--dry-run']]) {
    const probe = spawnSync(process.execPath, [fixtureHelperPath, ...args], {
      cwd: fixtureProject, encoding: 'utf8', windowsHide: true, timeout: 15_000,
    });
    if (probe.status === 0) throw new Error(`invalid or implicit mode accepted: ${args.join(' ') || '<none>'}`);
  }

  mutant('allowlist expansion', (s) => s.replace("  '_headers',\n];", "  '_headers',\n  'config.js',\n];"), 'exact eight');
  mutant('check-shell flag removed', (s) => s.replace("'--check-shell', ", ''), 'explicit mode flags');
  mutant('bare WSL-prone bash', (s) => s.replace('resolveGitBashExecutable(),', "'bash',"), 'bare bash');
  mutant('implicit mode', (s) => s.replace(
    'if (!deployRequested && !syncOnly && !dryRun && !checkShell)',
    'if (false && !deployRequested && !syncOnly && !dryRun && !checkShell)',
  ), 'no-mode refusal');
  mutant('dry-run mutation', (s) => s.replace('console.log(`deploy-mobile-portal: DRY RUN', "copyFileSync('x', 'y');\n  console.log(`deploy-mobile-portal: DRY RUN"), 'dry-run contains');
  mutant('target delete', (s) => s.replace('if (existsSync(temp)) rmSync(temp, { force: true });', "rmSync(target, { force: true });\n    if (existsSync(temp)) rmSync(temp, { force: true });"), 'delete scope');
  mutant('temp cleanup removed', (s) => s.replace('if (existsSync(temp)) rmSync(temp, { force: true });', 'void temp;'), 'temporary file cleanup');
  mutant('deploy before hashes', (s) => {
    const marker = 'const deploy = spawnSync(';
    return s.replace(marker, 'const lateDeploy = spawnSync(').replace(
      "for (const asset of assets) {\n  const sourceHash = sha256(join(sourceRoot, asset));",
      marker + "'bash', [], {});\nfor (const asset of assets) {\n  const sourceHash = sha256(join(sourceRoot, asset));",
    );
  }, 'before post-sync hash');
  mutant('preview branch drift', (s) => s.replace('--branch=main ', ''), 'main branch');
  console.log('mobile deploy helper: ok');
} finally {
  rmSync(fixtureRoot, { recursive: true, force: true });
}
