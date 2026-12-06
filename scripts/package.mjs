import { packager } from '@electron/packager';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { channelConfig } from './channel-config.mjs';
import { verifyWorkingTreeMatchesCommit, buildSourceBindingRecord } from './lib/release-source-binding.mjs';
import { atomicWriteJsonSync, isPathInside } from './lib/atomic-release.mjs';
import { toCdtTimestamp } from './lib/authority-record.mjs';
import { acquirePackageSingleFlight, writeDevArtifactPointer } from './dev-package-artifact.mjs';
import { captureDevArtifactSourceBinding } from './lib/dev-artifact-freshness.mjs';
import { generateReleaseHistory, validateReleaseHistory } from './release-history.mjs';
import { formatCdtDate } from './sync-memory-headers.mjs';
import {
  acquireVerifiedUvRuntime,
  loadUvRuntimeLock,
  verifyUvRuntimeDirectory,
} from './uv-runtime-acquire.mjs';
import {
  extractUvZipBytes,
  fetchHttpsBytesBounded,
  prepareVerifiedTorResource,
  pruneOwnedRuntimeCache,
  verifyTorResourceDirectory,
} from './package-runtime-acquire.mjs';
import {
  TOR_EXPERT_BUNDLE,
  verifyTorExpertBundleArtifact,
} from '../electron/torExpertBundle.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const DEFAULT_VERSION = pkg.version || '0.1.0';
const PTY_RESOURCE_SRC = path.join(root, 'node_modules', '@homebridge', 'node-pty-prebuilt-multiarch');
const PTY_RESOURCE_NAME = path.basename(PTY_RESOURCE_SRC);
const GENERATED_DIR = path.join(root, '.cab-package');
const CHROME_CONNECTOR_RESOURCE_SRC = path.join(root, 'chrome-connector');
const RELEASE_HISTORY_GENERATED_PATH = path.join(root, 'build', 'generated', 'release-history.json');
const UV_RUNTIME_LOCK_PATH = path.join(root, 'scripts', 'uv-runtime-lock.json');
const PACKAGE_RUNTIME_CACHE_ROOT = path.join(GENERATED_DIR, 'runtime-cache');
const TOR_REQUIRED_PACKAGE_FILES = Object.freeze(['tor/tor.exe', 'data/geoip', 'data/geoip6']);

const RUNTIME_DEPS = [
  '@anthropic-ai/sdk',
  '@homebridge/node-pty-prebuilt-multiarch',
  '@monaco-editor/react',
  '@xterm/addon-fit',
  '@xterm/addon-serialize',
  '@xterm/addon-web-links',
  '@xterm/headless',
  '@xterm/xterm',
  'cron-parser',
  'fast-glob',
  'lucide-react',
  'monaco-editor',
  'nanoid',
  'react',
  'react-dom',
  'react-markdown',
  'react-syntax-highlighter',
  'remark-gfm',
  'zustand',
];

const packageLock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const lockPackages = packageLock.packages || {};

function resolveLockedDependency(fromPackagePath, dependencyName) {
  let cursor = fromPackagePath || '';
  while (true) {
    const candidate = cursor
      ? path.posix.join(cursor, 'node_modules', dependencyName)
      : path.posix.join('node_modules', dependencyName);
    if (lockPackages[candidate]) return candidate;
    const marker = cursor.lastIndexOf('/node_modules/');
    if (marker < 0) break;
    cursor = cursor.slice(0, marker);
  }
  const topLevel = path.posix.join('node_modules', dependencyName);
  return lockPackages[topLevel] ? topLevel : null;
}

                                                                                    
function runtimeDependencyClosure() {
  const allowed = new Set();
  const queue = RUNTIME_DEPS.map((name) => resolveLockedDependency('', name)).filter(Boolean);
  while (queue.length) {
    const packagePath = queue.shift();
    if (!packagePath || allowed.has(packagePath)) continue;
    allowed.add(packagePath);
    const metadata = lockPackages[packagePath] || {};
    const dependencies = {
      ...(metadata.dependencies || {}),
      ...(metadata.optionalDependencies || {}),
    };
    for (const name of Object.keys(dependencies).sort()) {
      const resolved = resolveLockedDependency(packagePath, name);
      if (resolved && !allowed.has(resolved)) queue.push(resolved);
    }
  }
  const missing = RUNTIME_DEPS.filter((name) => !resolveLockedDependency('', name));
  if (missing.length) throw new Error(`Runtime dependency closure is missing from package-lock.json: ${missing.join(', ')}`);
  return allowed;
}

const RUNTIME_PACKAGE_PATHS = runtimeDependencyClosure();

function parseArgs(argv) {
  const values = new Map();
  const flags = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq !== -1) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      values.set(key, next);
      i += 1;
    } else {
      flags.add(key);
    }
  }
  return { values, flags };
}

const cli = parseArgs(process.argv.slice(2));

function option(name, envName, fallback) {
  return cli.values.get(name) || process.env[envName] || fallback;
}

const channel = channelConfig(option('channel', 'CAB_PACKAGE_CHANNEL', 'dev'));
const packageOut = path.resolve(root, option('out', 'CAB_PACKAGE_OUT', channel.outDir));
const packageReleaseRoot = path.resolve(option('release-root', 'CAB_PACKAGE_RELEASE_ROOT', path.join(root, 'release')));
const publishTransaction = String(process.env.APEX_PUBLISH_TRANSACTION || '').trim();
const plan = {
  channel: channel.channel,
  displayName: option('display-name', 'CAB_PACKAGE_DISPLAY_NAME', channel.displayName),
  userDataName: option('user-data-name', 'CAB_PACKAGE_USER_DATA_NAME', channel.userDataName),
  appUserModelId: option('app-user-model-id', 'CAB_PACKAGE_APP_USER_MODEL_ID', channel.appUserModelId),
  name: option('name', 'CAB_PACKAGE_NAME', channel.packageName),
  platform: option('platform', 'CAB_PACKAGE_PLATFORM', 'win32'),
  arch: option('arch', 'CAB_PACKAGE_ARCH', 'x64'),
  out: packageOut,
  releaseManifest: path.resolve(root, option(
    'release-manifest',
    'CAB_PACKAGE_RELEASE_MANIFEST',
    path.join(packageOut, channel.channel === 'prod' ? 'transaction-manifest.json' : 'latest-dev.json'),
  )),
  artifactUrl: option('artifact-url', 'CAB_PACKAGE_ARTIFACT_URL', ''),
  releaseNotes: option('release-notes', 'CAB_PACKAGE_RELEASE_NOTES', ''),
  appVersion: option('app-version', 'CAB_PACKAGE_APP_VERSION', DEFAULT_VERSION),
  dryRun: cli.flags.has('dry-run') || process.env.CAB_PACKAGE_DRY_RUN === '1',
  pruneDebug: !cli.flags.has('no-prune-debug') && process.env.CAB_PACKAGE_PRUNE_DEBUG !== '0',
};

function validateProductionAuthority() {
  if (plan.channel !== 'prod') return;
  const transactionRoot = path.resolve(packageReleaseRoot, 'staged', 'transactions');
  const expectedOut = path.join(transactionRoot, publishTransaction);
  const expectedManifest = path.join(expectedOut, 'transaction-manifest.json');
  if (
    !/^[a-z0-9][a-z0-9._-]{15,160}$/i.test(publishTransaction)
    || path.resolve(plan.out) !== path.resolve(expectedOut)
    || path.resolve(plan.releaseManifest) !== path.resolve(expectedManifest)
    || !isPathInside(transactionRoot, plan.out)
  ) {
    throw new Error(
      'Refusing production packaging outside a publish transaction. '
      + 'Run npm run publish:prod; ordinary build/package commands are DEV-only.',
    );
  }
}

   
                                                                    
  
                                                                           
                                                                            
                                                                              
                                                                                
                                     
  
                                                                               
   
let sourceBinding = null;
function bindReleaseSource() {
  if (plan.channel !== 'prod') return;
  const binding = verifyWorkingTreeMatchesCommit(root, process.env.CAB_PACKAGE_SOURCE_COMMIT || '');
  if (!binding.ok) {
    throw new Error(
      `Refusing production packaging: shipped bytes are not derivable from one immutable source tree.\n  ${binding.reason}\n`
      + 'The artifact digest and sourceCommit would be independent assertions, so provenance could read as valid '
      + 'while the packaged bytes differ from the named commit.',
    );
  }
  sourceBinding = buildSourceBindingRecord(binding);
}

validateProductionAuthority();
bindReleaseSource();
const buildId = publishTransaction
  || `${plan.channel}-${Date.now()}-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
                                                                                               
const channelManifestPath = path.join(GENERATED_DIR, 'builds', buildId, 'channel.json');
const RELEASE_HISTORY_RESOURCE_SRC = path.join(GENERATED_DIR, 'builds', buildId, 'release-history.json');
const PACKAGE_RUNTIME_RESOURCE_ROOT = path.join(GENERATED_DIR, 'builds', buildId, 'runtime-resources');
const UV_RUNTIME_RESOURCE_SRC = path.join(PACKAGE_RUNTIME_RESOURCE_ROOT, 'uv');
const TOR_EXPERT_BUNDLE_RESOURCE_SRC = path.join(PACKAGE_RUNTIME_RESOURCE_ROOT, 'tor');

function ignore(p) {
  if (!p) return false;
  if (p === '') return false;
  const allow = [
    /^[\/\\]?dist([\/\\]|$)/,
    /^[\/\\]?dist-electron([\/\\]|$)/,
    /^[\/\\]?build([\/\\]|$)/,
    /^[\/\\]?package\.json$/,
  ];
  if (allow.some((r) => r.test(p))) return false;
  if (p.startsWith('/node_modules') || p.startsWith('\\node_modules') || p.startsWith('node_modules')) {
    const stripped = p.replace(/^[\/\\]?/, '').replaceAll('\\', '/');
    if (stripped === 'node_modules') return false;
    for (const packagePath of RUNTIME_PACKAGE_PATHS) {
      if (stripped === packagePath || stripped.startsWith(packagePath + '/')) return false;
    }
    return true;
  }
  return true;
}

function iconForPlatform(platform) {
  if (platform === 'win32') {
    const ico = path.join(root, 'build', 'icon.ico');
    return fs.existsSync(ico) ? ico : undefined;
  }
  if (platform === 'darwin') {
    const icns = path.join(root, 'build', 'icon.icns');
    return fs.existsSync(icns) ? icns : undefined;
  }
  const png = path.join(root, 'build', 'icon.png');
  return fs.existsSync(png) ? png : undefined;
}

function validatePlan() {
  const warnings = [];
  const errors = [];
  for (const dir of ['dist', 'dist-electron', 'build']) {
    const full = path.join(root, dir);
    if (!fs.existsSync(full)) warnings.push(`${dir}/ is missing. Run the build steps before packaging.`);
  }
  if (!fs.existsSync(path.join(root, 'package.json'))) errors.push('package.json is missing.');
  if (!fs.existsSync(path.join(root, 'ROADMAP-DONE.md'))) errors.push('ROADMAP-DONE.md is missing.');
  if (!fs.existsSync(PTY_RESOURCE_SRC)) errors.push(`PTY resource is missing: ${PTY_RESOURCE_SRC}`);
  if (!fs.existsSync(UV_RUNTIME_LOCK_PATH)) errors.push(`uv runtime lock is missing: ${UV_RUNTIME_LOCK_PATH}`);
  if (!fs.existsSync(path.join(root, 'electron', 'torExpertBundle.ts'))) errors.push('Tor Expert Bundle verifier is missing.');
  if (plan.platform === 'darwin' && !iconForPlatform('darwin')) {
    warnings.push('build/icon.icns is missing. The raw macOS folder can be created, but it will use the default Electron icon.');
  }
  return { warnings, errors };
}

function printPlan({ warnings, errors }) {
  console.log('Package dry run');
  console.log('  root: ' + root);
  console.log('  channel: ' + plan.channel);
  console.log('  name: ' + plan.name);
  console.log('  display name: ' + plan.displayName);
  console.log('  userData: ' + plan.userDataName);
  console.log('  appUserModelId: ' + plan.appUserModelId);
  console.log('  platform: ' + plan.platform);
  console.log('  arch: ' + plan.arch);
  console.log('  out: ' + plan.out);
  console.log('  asar: true');
  console.log('  prune PTY debug symbols: ' + (plan.pruneDebug ? 'yes' : 'no'));
  console.log('  extra resource: ' + PTY_RESOURCE_SRC);
  console.log('  extra resource: ' + CHROME_CONNECTOR_RESOURCE_SRC);
  console.log('  generated extra resource: ' + RELEASE_HISTORY_RESOURCE_SRC);
  console.log('  verified runtime resource: ' + UV_RUNTIME_RESOURCE_SRC);
  console.log('  verified runtime resource: ' + TOR_EXPERT_BUNDLE_RESOURCE_SRC);
  console.log('  channel manifest: ' + channelManifestPath);
  console.log('  release manifest: ' + plan.releaseManifest);
  console.log('  icon: ' + (iconForPlatform(plan.platform) || 'Electron default'));
  console.log('  note: raw Electron folder only. Signing, notarization, installers, and GitHub Releases are separate release work.');
  for (const warning of warnings) console.warn('  warning: ' + warning);
  for (const error of errors) console.error('  error: ' + error);
}

function gitCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    }).trim();
  } catch (error) {
    throw new Error(`Could not resolve package provenance with git rev-parse HEAD: ${fileError(error)}`);
  }
}

function writeChannelManifest(runtimeResources = null) {
  const manifest = {
    schemaVersion: 2,
    channel: plan.channel,
    packageName: plan.name,
    displayName: plan.displayName,
    userDataName: plan.userDataName,
    appUserModelId: plan.appUserModelId,
    version: plan.appVersion,
    buildId,
    sourceCommit: gitCommit(),
                                                                              
                                                                              
    ...(sourceBinding ? { sourceBinding } : {}),
    ...(runtimeResources?.enabled ? {
      runtimeResources: {
        uv: {
          version: runtimeResources.uvLock.version,
          target: runtimeResources.uvTarget,
          archiveSha256: runtimeResources.uvArchiveSha256,
          resourceSha256: runtimeResources.uvResource.sha256,
          bytes: runtimeResources.uvResource.bytes,
          files: runtimeResources.uvResource.files,
        },
        tor: {
          bundleVersion: TOR_EXPERT_BUNDLE.bundleVersion,
          archiveSha256: runtimeResources.torVerification.sha256,
          signer: runtimeResources.torVerification.signer,
          resourceSha256: runtimeResources.torResource.sha256,
          bytes: runtimeResources.torResource.bytes,
          files: runtimeResources.torResource.files,
        },
      },
    } : {}),
    packagedAt: toCdtTimestamp(),
    ...(String(process.env.APEX_MANAGED_ROUTE_SERVICE_URL || '').trim()
      ? { managedRouteServiceUrl: String(process.env.APEX_MANAGED_ROUTE_SERVICE_URL).trim() }
      : {}),
  };
  atomicWriteJsonSync(channelManifestPath, manifest);
  return manifest;
}

function executablePath(outputDir) {
  if (plan.platform === 'win32') return path.join(outputDir, `${plan.name}.exe`);
  if (plan.platform === 'darwin') {
    return outputDir.endsWith('.app') ? outputDir : path.join(outputDir, `${plan.name}.app`);
  }
  return path.join(outputDir, plan.name);
}

function isSubpath(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function inspectExactWindowsProcess(executable) {
  const target = path.resolve(executable);
  if (process.platform !== 'win32') return `process inspection unavailable on ${process.platform}; target=${target}`;
  const command = [
    '$target = [IO.Path]::GetFullPath($env:APEX_PACKAGE_PROCESS_TARGET)',
    '$rows = @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and [IO.Path]::GetFullPath($_.ExecutablePath) -ieq $target } | ForEach-Object { [PSCustomObject]@{ pid = $_.ProcessId; path = $_.ExecutablePath } })',
    'if ($rows.Count -eq 0) { Write-Output "[]" } else { $rows | ConvertTo-Json -Compress }',
  ].join('; ');
  try {
    const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, APEX_PACKAGE_PROCESS_TARGET: target },
    }).trim();
    const parsed = JSON.parse(raw || '[]');
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows.length
      ? rows.map((row) => `pid=${row.pid} path=${row.path}`).join(', ')
      : `none at exact path ${target}`;
  } catch (error) {
    return `lookup failed for exact path ${target}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function fileError(error) {
  if (!(error instanceof Error)) return String(error);
  const code = typeof error.code === 'string' ? `${error.code}: ` : '';
  return code + error.message;
}

export function promotePackagedOutput(stagedOutputDir, canonicalOutputDir, options = {}) {
  const fsOps = options.fsOps || fs;
  const platform = options.platform || process.platform;
  const inspectProcess = options.inspectProcess || inspectExactWindowsProcess;
  const staged = path.resolve(stagedOutputDir);
  const canonical = path.resolve(canonicalOutputDir);
  const processExecutable = path.resolve(options.processExecutable || path.join(canonical, `${path.basename(canonical)}.exe`));
  const token = String(options.token || `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`)
    .replace(/[^a-z0-9._-]/gi, '_');
  const canonicalParent = path.dirname(canonical);
  const retired = path.join(canonicalParent, `.${path.basename(canonical)}.retired-${token}`);

  if (staged === canonical || isSubpath(staged, canonical) || isSubpath(canonical, staged)) {
    throw new Error(`Refusing overlapping package promotion paths: staged=${staged}; canonical=${canonical}`);
  }
  if (path.basename(staged) !== path.basename(canonical)) {
    throw new Error(`Refusing package promotion with mismatched output names: staged=${staged}; canonical=${canonical}`);
  }
  if (!fsOps.existsSync(staged) || !fsOps.statSync(staged).isDirectory()) {
    throw new Error(`Staged package output is missing or not a directory: ${staged}`);
  }
  fsOps.mkdirSync(canonicalParent, { recursive: true });
  if (fsOps.existsSync(retired)) {
    throw new Error(`Refusing to overwrite retirement path: ${retired}`);
  }

  const exactProcessResult = () => {
    if (platform !== 'win32') return `not a Windows promotion; target=${processExecutable}`;
    try {
      return inspectProcess(processExecutable);
    } catch (error) {
      return `lookup failed for exact path ${processExecutable}: ${fileError(error)}`;
    }
  };
  const promotionError = (error, detail) => {
    const processResult = exactProcessResult();
    const nextAction = /^pid=\d+\b/i.test(processResult)
      ? 'Close only the listed Apex Dev process before the next intentional package run.'
      : 'No exact Apex Dev process owns the canonical executable. Another process holds the output tree; do not retry in a loop until that handle is identified or released.';
    return new Error(
      `Dev package canonical promotion failed: ${fileError(error)}. New artifact preserved at ${staged}. `
      + `Canonical target: ${canonical}. Exact process result: ${processResult}. ${detail} ${nextAction}`,
    );
  };

  let movedPrevious = false;
  if (fsOps.existsSync(canonical)) {
    try {
      fsOps.renameSync(canonical, retired);
      movedPrevious = true;
    } catch (error) {
      throw promotionError(error, 'Previous canonical output remains unchanged.');
    }
  }

  try {
    fsOps.renameSync(staged, canonical);
  } catch (error) {
    let rollbackDetail = 'No previous canonical output existed.';
    if (movedPrevious) {
      try {
        fsOps.renameSync(retired, canonical);
        rollbackDetail = 'Previous canonical output restored.';
      } catch (rollbackError) {
        rollbackDetail = `Rollback also failed: ${fileError(rollbackError)}. Previous output remains at ${retired}.`;
      }
    }
    throw promotionError(error, rollbackDetail);
  }

  let cleanupWarning = null;
  if (movedPrevious) {
    try {
      fsOps.rmSync(retired, { recursive: true, force: true });
    } catch (error) {
      cleanupWarning = `Previous Dev output remains at ${retired}: ${fileError(error)}. Exact process result: ${exactProcessResult()}.`;
    }
  }
  return {
    outputDir: canonical,
    retiredOutputDir: movedPrevious && fsOps.existsSync(retired) ? retired : null,
    cleanupWarning,
  };
}

function walkFiles(dir, visit) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, visit);
    else if (entry.isFile()) visit(full);
  }
}

function hashDirectory(dir) {
  const h = crypto.createHash('sha256');
  let bytes = 0;
  let files = 0;
  const rootDir = fs.realpathSync(dir);
  walkFiles(rootDir, (file) => {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    const data = fs.readFileSync(file);
    h.update(rel);
    h.update('\0');
    h.update(data);
    h.update('\0');
    bytes += data.length;
    files += 1;
  });
  return { sha256: h.digest('hex'), bytes, files };
}

function writeReleaseManifest(outputDir, channelManifest, artifact) {
  fs.mkdirSync(path.dirname(plan.releaseManifest), { recursive: true });
  const manifest = {
    manifestVersion: 1,
    channel: plan.channel,
    version: plan.appVersion,
    buildId: channelManifest.buildId,
    sourceCommit: channelManifest.sourceCommit,
    ...(channelManifest.sourceBinding ? { sourceBinding: channelManifest.sourceBinding } : {}),
    ...(channelManifest.runtimeResources ? { runtimeResources: channelManifest.runtimeResources } : {}),
    publishedAt: toCdtTimestamp(),
    releaseNotes: plan.releaseNotes || `Raw-folder ${plan.displayName} build ${channelManifest.buildId}`,
    artifactKind: 'directory',
    artifactSha256: artifact.sha256,
    artifactSize: artifact.bytes,
    artifactFileCount: artifact.files,
    ...(plan.artifactUrl ? { artifactUrl: plan.artifactUrl } : { artifactPath: outputDir }),
  };
  atomicWriteJsonSync(plan.releaseManifest, manifest);
  return manifest;
}

function ptyResourceDirs(outputDir) {
  const candidates = [
    path.join(outputDir, 'resources', PTY_RESOURCE_NAME),
    path.join(outputDir, 'Contents', 'Resources', PTY_RESOURCE_NAME),
    path.join(outputDir, `${plan.name}.app`, 'Contents', 'Resources', PTY_RESOURCE_NAME),
  ];
  return candidates.filter((candidate, index) => (
    fs.existsSync(candidate) && candidates.indexOf(candidate) === index
  ));
}

function prunePtyDebugArtifacts(outputDirs) {
  if (!plan.pruneDebug) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const outputDir of outputDirs) {
    for (const resourceDir of ptyResourceDirs(outputDir)) {
      const realOutput = fs.realpathSync(outputDir);
      const realResource = fs.realpathSync(resourceDir);
      if (!isSubpath(realOutput, realResource)) {
        throw new Error(`Refusing debug cleanup outside package output: ${resourceDir}`);
      }

      walkFiles(resourceDir, (file) => {
        if (path.extname(file).toLowerCase() !== '.pdb') return;
        const stat = fs.statSync(file);
        fs.unlinkSync(file);
        count += 1;
        bytes += stat.size;
      });
    }
  }
  return { count, bytes };
}

function validatePackagedReleaseHistory(outputDir) {
  const candidates = [
    path.join(outputDir, 'resources', 'release-history.json'),
    path.join(outputDir, 'Contents', 'Resources', 'release-history.json'),
    path.join(outputDir, `${plan.name}.app`, 'Contents', 'Resources', 'release-history.json'),
  ];
  const emitted = candidates.find((candidate) => fs.existsSync(candidate));
  if (!emitted) throw new Error(`Packaged release-history.json is missing under ${outputDir}`);
  const history = validateReleaseHistory(JSON.parse(fs.readFileSync(emitted, 'utf8')));
  if (history.currentVersion !== plan.appVersion || history.releases.length < 1) {
    throw new Error(`Packaged release history is stale or empty (current=${history.currentVersion}, package=${plan.appVersion})`);
  }
  return emitted;
}

function directorySnapshot(dir) {
  const resourceRoot = path.resolve(dir);
  const rootStat = fs.lstatSync(resourceRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || fs.realpathSync(resourceRoot) !== resourceRoot) {
    throw new Error(`Packaged runtime resource is not a plain directory: ${resourceRoot}`);
  }
  const entries = [];
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  let files = 0;
  const pending = [resourceRoot];
  while (pending.length) {
    const current = pending.pop();
    for (const name of fs.readdirSync(current).sort().reverse()) {
      const full = path.join(current, name);
      const stat = fs.lstatSync(full);
      const relative = path.relative(resourceRoot, full).replaceAll('\\', '/');
      if (stat.isSymbolicLink()) throw new Error(`Packaged runtime resource contains a link: ${relative}`);
      if (stat.isDirectory()) {
        entries.push({ kind: 'directory', path: relative });
        pending.push(full);
        continue;
      }
      if (!stat.isFile()) throw new Error(`Packaged runtime resource contains a non-file entry: ${relative}`);
      const data = fs.readFileSync(full);
      const sha256 = crypto.createHash('sha256').update(data).digest('hex');
      entries.push({ kind: 'file', path: relative, bytes: data.length, sha256 });
      hash.update(relative);
      hash.update('\0');
      hash.update(data);
      hash.update('\0');
      bytes += data.length;
      files += 1;
    }
  }
  entries.sort((left, right) => left.path.localeCompare(right.path) || left.kind.localeCompare(right.kind));
  return { entries, bytes, files, sha256: hash.digest('hex') };
}

function assertExactResourceCopy(sourceDir, copiedDir, label) {
  const source = directorySnapshot(sourceDir);
  const copied = directorySnapshot(copiedDir);
  if (JSON.stringify(copied.entries) !== JSON.stringify(source.entries) || copied.sha256 !== source.sha256) {
    throw new Error(`${label} packaged bytes differ from the verified resource source`);
  }
  return copied;
}

function packagedResourceDirectory(outputDir, resourceName) {
  const candidates = [
    path.join(outputDir, 'resources', resourceName),
    path.join(outputDir, 'Contents', 'Resources', resourceName),
    path.join(outputDir, `${plan.name}.app`, 'Contents', 'Resources', resourceName),
  ];
  const emitted = candidates.find((candidate) => fs.existsSync(candidate));
  if (!emitted) throw new Error(`Packaged ${resourceName} runtime resource is missing under ${outputDir}`);
  return emitted;
}

export function validatePackagedRuntimeResources(outputDir, prepared) {
  if (!prepared.enabled) return null;
  const uvDir = packagedResourceDirectory(outputDir, 'uv');
  const torDir = packagedResourceDirectory(outputDir, 'tor');
  const uvCopy = assertExactResourceCopy(UV_RUNTIME_RESOURCE_SRC, uvDir, 'uv runtime');
  const torCopy = assertExactResourceCopy(TOR_EXPERT_BUNDLE_RESOURCE_SRC, torDir, 'Tor runtime');
  verifyUvRuntimeDirectory(path.join(uvDir, prepared.uvTarget), prepared.uvTarget, prepared.uvLock);
  verifyTorResourceDirectory(torDir, TOR_REQUIRED_PACKAGE_FILES);
  return { uvDir, torDir, uvCopy, torCopy };
}

export async function preparePackagedRuntimeResources() {
  if (plan.platform !== 'win32' || plan.arch !== 'x64') {
    return { enabled: false, extraResources: [] };
  }
  const cacheRoot = path.join(PACKAGE_RUNTIME_CACHE_ROOT, `${plan.channel}-${plan.platform}-${plan.arch}`);
  const uvCacheDir = path.join(cacheRoot, 'uv');
  const torCacheDir = path.join(cacheRoot, 'tor');
  const uvTarget = `${plan.platform}-${plan.arch}`;
  const uvLock = loadUvRuntimeLock(UV_RUNTIME_LOCK_PATH);
  if (JSON.stringify(TOR_EXPERT_BUNDLE.requiredFiles) !== JSON.stringify(TOR_REQUIRED_PACKAGE_FILES)) {
    throw new Error('Tor Expert Bundle package layout drifted from the host runtime contract');
  }
  fs.mkdirSync(PACKAGE_RUNTIME_RESOURCE_ROOT, { recursive: true });
  try {
    const acquiredUv = await acquireVerifiedUvRuntime({
      lock: uvLock,
      target: uvTarget,
      cacheDir: uvCacheDir,
      fetchBytes: fetchHttpsBytesBounded,
      extractArchive: extractUvZipBytes,
    });
    pruneOwnedRuntimeCache(uvCacheDir, [path.basename(acquiredUv.runtimeDir)]);
    const uvTargetDir = path.join(UV_RUNTIME_RESOURCE_SRC, uvTarget);
    fs.mkdirSync(uvTargetDir, { recursive: true });
    const uvManifestTarget = {};
    for (const command of ['uv', 'uvx']) {
      const fileName = `${command}.exe`;
      const source = acquiredUv.files[fileName]?.file;
      if (!source) throw new Error(`verified uv runtime is missing ${fileName}`);
      const destination = path.join(uvTargetDir, fileName);
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
      uvManifestTarget[command] = {
        file: fileName,
        sha256: uvLock.targets[uvTarget].files[fileName].sha256,
      };
    }
    atomicWriteJsonSync(path.join(UV_RUNTIME_RESOURCE_SRC, 'runtime-manifest.json'), {
      schemaVersion: 'apex_uv_runtime_v1',
      version: uvLock.version,
      targets: { [uvTarget]: uvManifestTarget },
    });
    verifyUvRuntimeDirectory(uvTargetDir, uvTarget, uvLock);

    const acquiredTor = await prepareVerifiedTorResource({
      manifest: { ...TOR_EXPERT_BUNDLE, requiredFiles: TOR_REQUIRED_PACKAGE_FILES },
      cacheDir: torCacheDir,
      targetDir: TOR_EXPERT_BUNDLE_RESOURCE_SRC,
      fetchBytes: fetchHttpsBytesBounded,
      verifyArtifact: (input) => verifyTorExpertBundleArtifact(input),
    });
    const uvResource = directorySnapshot(UV_RUNTIME_RESOURCE_SRC);
    const torResource = directorySnapshot(TOR_EXPERT_BUNDLE_RESOURCE_SRC);
    return {
      enabled: true,
      extraResources: [UV_RUNTIME_RESOURCE_SRC, TOR_EXPERT_BUNDLE_RESOURCE_SRC],
      uvTarget,
      uvLock,
      uvArchiveSha256: uvLock.targets[uvTarget].sha256,
      uvCacheHit: acquiredUv.cacheHit,
      torCacheHit: acquiredTor.cacheHit,
      torArchiveBytes: acquiredTor.archiveBytes,
      torVerification: acquiredTor.verification,
      uvResource,
      torResource,
    };
  } catch (error) {
    if (fs.existsSync(PACKAGE_RUNTIME_RESOURCE_ROOT)) {
      assertPlainTree(fs, PACKAGE_RUNTIME_RESOURCE_ROOT, process.platform);
      fs.rmSync(PACKAGE_RUNTIME_RESOURCE_ROOT, { recursive: true, force: false });
    }
    throw error;
  }
}

export function cleanupPackagedRuntimeResourceStage() {
  if (!fs.existsSync(PACKAGE_RUNTIME_RESOURCE_ROOT)) return;
  const buildRoot = path.join(GENERATED_DIR, 'builds');
  if (!isSubpath(buildRoot, PACKAGE_RUNTIME_RESOURCE_ROOT) || path.basename(PACKAGE_RUNTIME_RESOURCE_ROOT) !== 'runtime-resources') {
    throw new Error(`Refusing runtime resource cleanup outside package build root: ${PACKAGE_RUNTIME_RESOURCE_ROOT}`);
  }
  assertPlainTree(fs, PACKAGE_RUNTIME_RESOURCE_ROOT, process.platform);
  fs.rmSync(PACKAGE_RUNTIME_RESOURCE_ROOT, { recursive: true, force: false });
}

function createDevStagingRoot() {
  fs.mkdirSync(plan.out, { recursive: true });
  return fs.mkdtempSync(path.join(plan.out, '.package-stage-'));
}

const DEV_STAGE_PREFIX = '.package-stage-';

function samePath(left, right, platform = process.platform) {
  const normalize = (value) => {
    const resolved = path.resolve(value);
    return platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

function assertPlainPath(fsOps, target, description, platform) {
  const resolved = path.resolve(target);
  const stat = fsOps.lstatSync(resolved);
  if (stat.isSymbolicLink() || !samePath(fsOps.realpathSync(resolved), resolved, platform)) {
    throw new Error(`Refusing Dev stage cleanup through a symlink or reparse path (${description}): ${resolved}`);
  }
  return stat;
}

function assertPlainTree(fsOps, rootDir, platform) {
  const pending = [path.resolve(rootDir)];
  while (pending.length) {
    const current = pending.pop();
    const stat = assertPlainPath(fsOps, current, 'stage tree', platform);
    if (!stat.isDirectory()) continue;
    for (const entry of fsOps.readdirSync(current, { withFileTypes: true })) {
      pending.push(path.join(current, entry.name));
    }
  }
}

function assertDevArtifactPath(fsOps, artifactPath, releaseRoot, description, platform, expectedOutputName) {
  const resolved = path.resolve(artifactPath);
  if (!isSubpath(releaseRoot, resolved) || path.basename(resolved) !== expectedOutputName) {
    throw new Error(`Refusing escaped Dev artifact pointer (${description}): ${resolved}`);
  }
  const relativeParts = path.relative(releaseRoot, resolved).split(path.sep).filter(Boolean);
  let cursor = releaseRoot;
  for (const part of relativeParts) {
    cursor = path.join(cursor, part);
    assertPlainPath(fsOps, cursor, `${description} artifact`, platform);
  }
  const outputStat = fsOps.lstatSync(resolved);
  if (!outputStat.isDirectory()) throw new Error(`Malformed ${description} Dev artifact (not a directory): ${resolved}`);
  const executablePath = path.join(resolved, 'Apex Dev.exe');
  const executableStat = assertPlainPath(fsOps, executablePath, `${description} executable`, platform);
  if (!executableStat.isFile()) throw new Error(`Malformed ${description} Dev executable: ${executablePath}`);
  return resolved;
}

function readDevCleanupPointer(fsOps, pointerPath, releaseRoot, kind, platform, expectedOutputName) {
  const pointerStat = assertPlainPath(fsOps, pointerPath, `${kind} pointer`, platform);
  if (!pointerStat.isFile()) throw new Error(`Malformed ${kind} Dev pointer (not a file): ${pointerPath}`);
  let pointer;
  try {
    pointer = JSON.parse(fsOps.readFileSync(pointerPath, 'utf8'));
  } catch (error) {
    throw new Error(`Malformed ${kind} Dev pointer ${pointerPath}: ${fileError(error)}`);
  }
  if (!pointer || typeof pointer.artifactPath !== 'string' || !pointer.artifactPath.trim()) {
    throw new Error(`Malformed ${kind} Dev pointer payload: ${pointerPath}`);
  }
  if (kind === 'current') {
    const expectedExecutable = path.join(path.resolve(pointer.artifactPath), 'Apex Dev.exe');
    if (
      pointer.schemaVersion !== 1
      || typeof pointer.executablePath !== 'string'
      || !samePath(pointer.executablePath, expectedExecutable, platform)
    ) {
      throw new Error(`Malformed current Dev executable path: ${pointerPath}`);
    }
  } else if (pointer.manifestVersion !== 1 || pointer.channel !== 'dev' || pointer.artifactKind !== 'directory') {
    throw new Error(`Malformed latest Dev release manifest: ${pointerPath}`);
  }

  return assertDevArtifactPath(fsOps, pointer.artifactPath, releaseRoot, kind, platform, expectedOutputName);
}

export function pruneInactiveDevStages(releaseDir, currentOutputDir, options = {}) {
  const fsOps = options.fsOps || fs;
  const platform = options.platform || process.platform;
  const releaseRoot = path.resolve(releaseDir);
  const currentOutput = path.resolve(currentOutputDir);
  const expectedOutputName = path.basename(currentOutput);
  const canonical = path.join(releaseRoot, expectedOutputName);
  assertPlainPath(fsOps, releaseRoot, 'release/dev root', platform);
  const verifiedCurrentOutput = assertDevArtifactPath(
    fsOps,
    currentOutput,
    releaseRoot,
    'current build',
    platform,
    expectedOutputName,
  );

  const protectedOutputs = [
    verifiedCurrentOutput,
    readDevCleanupPointer(fsOps, path.join(releaseRoot, 'current-dev.json'), releaseRoot, 'current', platform, expectedOutputName),
    readDevCleanupPointer(fsOps, path.join(releaseRoot, 'latest-dev.json'), releaseRoot, 'latest', platform, expectedOutputName),
  ];
  const protectedStages = new Set();
  for (const output of protectedOutputs) {
    if (samePath(output, canonical, platform)) continue;
    const stageRoot = path.dirname(output);
    if (path.basename(stageRoot).startsWith(DEV_STAGE_PREFIX) && samePath(path.dirname(stageRoot), releaseRoot, platform)) {
      protectedStages.add(platform === 'win32' ? stageRoot.toLowerCase() : stageRoot);
    } else {
      throw new Error(`Refusing unexpected Dev stage artifact layout: ${output}`);
    }
  }

  const prune = [];
  for (const entry of fsOps.readdirSync(releaseRoot, { withFileTypes: true })) {
    if (!entry.name.startsWith(DEV_STAGE_PREFIX)) continue;
    const stageRoot = path.join(releaseRoot, entry.name);
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error(`Refusing non-directory or linked Dev stage cleanup candidate: ${stageRoot}`);
    }
    assertPlainTree(fsOps, stageRoot, platform);
    const key = platform === 'win32' ? stageRoot.toLowerCase() : stageRoot;
    if (!protectedStages.has(key)) prune.push(stageRoot);
  }

  for (const stageRoot of prune) fsOps.rmSync(stageRoot, { recursive: true, force: false });
  return { pruned: prune, preserved: [...protectedStages] };
}

async function main() {
  const validation = validatePlan();
  if (plan.dryRun) {
    printPlan(validation);
    process.exitCode = validation.errors.length ? 1 : 0;
    return;
  }
  if (validation.errors.length) {
    printPlan(validation);
    process.exitCode = 1;
    return;
  }
  for (const warning of validation.warnings) console.warn('Warning: ' + warning);
  const releasePackageLock = acquirePackageSingleFlight(plan.out, plan.channel);
  try {
  const devSourceBinding = plan.channel === 'dev' ? captureDevArtifactSourceBinding(root) : null;
  const generatedHistory = generateReleaseHistory({
    root,
    jsonPath: RELEASE_HISTORY_RESOURCE_SRC,
    currentVersion: plan.appVersion,
    pending: plan.releaseNotes
      ? { version: plan.appVersion, notes: plan.releaseNotes, date: formatCdtDate() }
      : undefined,
  });
  if (!generatedHistory.history.releases.length) throw new Error('Generated release history is empty');
  validateReleaseHistory(generatedHistory.history);
  fs.mkdirSync(path.dirname(RELEASE_HISTORY_GENERATED_PATH), { recursive: true });
  fs.copyFileSync(RELEASE_HISTORY_RESOURCE_SRC, RELEASE_HISTORY_GENERATED_PATH);
  const runtimeResources = await preparePackagedRuntimeResources();
  const channelManifest = writeChannelManifest(runtimeResources);
  if (runtimeResources.enabled) {
    console.log(
      `Verified runtime resources: uv ${runtimeResources.uvLock.version} `
      + `(${runtimeResources.uvCacheHit ? 'cache hit' : 'downloaded'}, ${runtimeResources.uvResource.bytes} copied byte(s)); `
      + `Tor ${TOR_EXPERT_BUNDLE.bundleVersion} (${runtimeResources.torCacheHit ? 'cache hit' : 'downloaded'}, `
      + `${runtimeResources.torArchiveBytes} archive byte(s), ${runtimeResources.torResource.bytes} selected byte(s))`,
    );
  }

  const devStagingRoot = plan.channel === 'dev' ? createDevStagingRoot() : null;
  const packagingOut = devStagingRoot || plan.out;
  const icon = iconForPlatform(plan.platform);
  const packagerOptions = {
    dir: root,
    out: packagingOut,
    name: plan.name,
    platform: plan.platform,
    arch: plan.arch,
    overwrite: true,
    asar: true,
    prune: false,
    extraResource: [
      PTY_RESOURCE_SRC,
      channelManifestPath,
      CHROME_CONNECTOR_RESOURCE_SRC,
      RELEASE_HISTORY_RESOURCE_SRC,
      ...(runtimeResources.enabled ? [UV_RUNTIME_RESOURCE_SRC, TOR_EXPERT_BUNDLE_RESOURCE_SRC] : []),
    ],
    ignore,
    appCopyright: plan.name,
    appVersion: plan.appVersion,
  };

  if (icon) packagerOptions.icon = icon;
  if (plan.platform === 'win32') {
    packagerOptions.win32metadata = {
      CompanyName: plan.displayName,
      FileDescription: plan.displayName,
      OriginalFilename: `${plan.name}.exe`,
      ProductName: plan.displayName,
      InternalName: plan.name.replace(/[^a-z0-9]/gi, ''),
    };
  }

  console.log(`Packaging ${plan.name} (${plan.channel}) for ${plan.platform}-${plan.arch}...`);
  if (devStagingRoot) console.log('Unique Dev staging root: ' + devStagingRoot);

  let out;
  try {
    out = await packager(packagerOptions);
  } catch (error) {
    if (devStagingRoot) {
      try {
        fs.rmSync(devStagingRoot, { recursive: true, force: true });
      } catch (cleanupError) {
        console.warn(`Could not remove failed Dev staging root ${devStagingRoot}: ${fileError(cleanupError)}`);
      }
    }
    throw error;
  }

  const pruned = prunePtyDebugArtifacts(out);
  if (plan.pruneDebug) {
    console.log(`Pruned PTY debug symbols: ${pruned.count} file(s), ${pruned.bytes} byte(s)`);
  }

  if (devStagingRoot) {
    if (out.length !== 1) {
      throw new Error(`Expected one staged Dev output, got ${out.length}. New artifacts preserved under ${devStagingRoot}.`);
    }
    const stagedExe = executablePath(out[0]);
    if (!fs.existsSync(stagedExe)) {
      throw new Error(`Staged Dev executable is missing: ${stagedExe}. New artifact preserved at ${out[0]}.`);
    }
    const canonicalOutputDir = path.join(plan.out, path.basename(out[0]));
    try {
      const promotion = promotePackagedOutput(out[0], canonicalOutputDir, {
        platform: plan.platform,
        processExecutable: executablePath(canonicalOutputDir),
      });
      out = [promotion.outputDir];
      if (promotion.cleanupWarning) console.warn('Dev promotion cleanup warning: ' + promotion.cleanupWarning);
      try {
        fs.rmdirSync(devStagingRoot);
      } catch (error) {
        console.warn(`Dev staging container remains at ${devStagingRoot}: ${fileError(error)}`);
      }
    } catch (error) {
      console.warn(`Dev canonical output is locked; activating the immutable staged artifact instead. ${fileError(error)}`);
      out = [out[0]];
    }
  }

  console.log('Output:');
  for (const outputPath of out) console.log('  ' + outputPath);

  const exe = executablePath(out[0]);
  if (fs.existsSync(exe)) {
    console.log('\nExecutable ready: ' + exe);
  }
  const packagedReleaseHistory = validatePackagedReleaseHistory(out[0]);
  console.log('Packaged release history: ' + packagedReleaseHistory);
  const packagedRuntimes = validatePackagedRuntimeResources(out[0], runtimeResources);
  if (packagedRuntimes) {
    console.log(
      `Packaged uv runtime: ${packagedRuntimes.uvCopy.files} file(s), ${packagedRuntimes.uvCopy.bytes} byte(s), `
      + `sha256 ${packagedRuntimes.uvCopy.sha256}`,
    );
    console.log(
      `Packaged Tor runtime: ${packagedRuntimes.torCopy.files} file(s), ${packagedRuntimes.torCopy.bytes} byte(s), `
      + `sha256 ${packagedRuntimes.torCopy.sha256}`,
    );
  }
  const artifact = hashDirectory(out[0]);
  const releaseManifest = writeReleaseManifest(out[0], channelManifest, artifact);
  const devPointer = plan.channel === 'dev'
    ? writeDevArtifactPointer(root, out[0], { ...channelManifest, sourceBinding: devSourceBinding })
    : null;
  const devRetention = devPointer ? pruneInactiveDevStages(plan.out, out[0]) : null;
  console.log('Channel manifest: ' + channelManifestPath);
  console.log('Channel build id: ' + channelManifest.buildId);
  console.log('Release manifest: ' + plan.releaseManifest);
  if (devPointer) console.log('Active Dev artifact pointer: ' + devPointer.pointerPath);
  if (devRetention) console.log(`Pruned inactive Dev stages: ${devRetention.pruned.length}`);
  console.log('Artifact sha256: ' + releaseManifest.artifactSha256);
  } finally {
    try {
      cleanupPackagedRuntimeResourceStage();
    } finally {
      releasePackageLock();
    }
  }
}

const isDirectExecution = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) await main();
