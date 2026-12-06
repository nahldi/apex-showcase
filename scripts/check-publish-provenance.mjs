import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateReleaseHistory } from './release-history.mjs';

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publisherSource = path.join(repoRoot, 'scripts', 'publish-update.mjs');

function fail(message) {
  throw new Error(`check-publish-provenance: ${message}`);
}

function fixturePackageName(specifier) {
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/');
  return specifier.split('/')[0];
}

function copyFixturePackageClosure(fixtureRoot, packageName, copied = new Set()) {
  if (copied.has(packageName)) return;
  copied.add(packageName);
  const source = path.join(repoRoot, 'node_modules', ...packageName.split('/'));
  const destination = path.join(fixtureRoot, 'node_modules', ...packageName.split('/'));
  const packageJsonPath = path.join(source, 'package.json');
  if (!fs.existsSync(packageJsonPath)) fail(`publisher runtime package is missing on disk: ${packageName}`);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.cpSync(source, destination, { recursive: true, errorOnExist: true });
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  for (const dependency of Object.keys(packageJson.dependencies || {})) {
    copyFixturePackageClosure(fixtureRoot, dependency, copied);
  }
}

function copyPublisherModuleImports(fixtureRoot) {
  const publisherText = fs.readFileSync(publisherSource, 'utf8');
  const relativeImports = [...publisherText.matchAll(/^import(?:[\s\S]*?\sfrom\s*)?['"](\.[^'"]+)['"];?$/gm)]
    .map((match) => match[1]);
  if (!relativeImports.length) fail('publish-update.mjs has no relative module imports to mirror');
  for (const specifier of relativeImports) {
    const source = path.resolve(path.dirname(publisherSource), specifier);
    const destination = path.resolve(fixtureRoot, 'scripts', specifier);
    if (!fs.existsSync(source)) fail(`publisher import is missing on disk: ${specifier}`);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
                                                                             
                                                                             
                                                         
    const dependencyText = fs.readFileSync(source, 'utf8');
    const nestedImports = [...dependencyText.matchAll(/^import(?:[\s\S]*?\sfrom\s*)?['"]([^'"]+)['"];?$/gm)]
      .map((match) => match[1]);
    for (const nestedSpecifier of nestedImports) {
      if (nestedSpecifier.startsWith('node:')) continue;
      if (!nestedSpecifier.startsWith('.')) {
        copyFixturePackageClosure(fixtureRoot, fixturePackageName(nestedSpecifier));
        continue;
      }
      const nestedSource = path.resolve(path.dirname(source), nestedSpecifier);
      const nestedDestination = path.resolve(path.dirname(destination), nestedSpecifier);
      if (!fs.existsSync(nestedSource)) fail(`publisher dependency import is missing on disk: ${specifier} -> ${nestedSpecifier}`);
      fs.mkdirSync(path.dirname(nestedDestination), { recursive: true });
      fs.copyFileSync(nestedSource, nestedDestination);
    }
  }
}

function run(root, command, args = []) {
  return execFileSync(command, args, { cwd: root, encoding: 'utf8' }).trim();
}

function git(root, ...args) {
  return run(root, 'git', args);
}

function write(root, relative, content) {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function header(name, version = '1.0.0') {
  return `# ${name}\n\n<!-- APEX:CURRENT-HEAD START -->\n**► CURRENT SHIPPED HEAD = v${version}** old\n<!-- APEX:CURRENT-HEAD END -->\n`;
}

function createFixture(parent, name, packageBody) {
  const root = path.join(parent, name);
  const packageName = `publish-provenance-${name}`;
  fs.mkdirSync(path.join(root, 'scripts', 'lib'), { recursive: true });
  fs.copyFileSync(publisherSource, path.join(root, 'scripts', 'publish-update.mjs'));
                                                                              
                                                                                 
                                                           
  copyPublisherModuleImports(root);
  if (!fs.existsSync(path.join(root, 'scripts', 'lib', 'guard-failure-evidence.mjs'))) {
    fail(`${name} fixture omitted ship-score runtime import guard-failure-evidence.mjs`);
  }
  for (const packageName of ['resedit', 'pe-library']) {
    if (!fs.existsSync(path.join(root, 'node_modules', packageName, 'package.json'))) {
      fail(`${name} fixture omitted packaged smoke runtime dependency ${packageName}`);
    }
  }
  write(root, '.gitignore', '.apex/\nrelease/\n');
  write(root, 'package.json', JSON.stringify({
    name: packageName,
    private: true,
    version: '1.0.0',
    scripts: { 'internal:publish-package': 'node scripts/fake-package.mjs' },
  }, null, 2) + '\n');
  write(root, 'package-lock.json', JSON.stringify({
    name: packageName,
    version: '1.0.0',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: packageName, version: '1.0.0' },
    },
  }, null, 2) + '\n');
  write(root, 'scripts/fake-package.mjs', packageBody);
  write(root, 'scripts/smoke-packaged-runtime.mjs', `import fs from 'node:fs';\nconst exe = process.argv.find((arg) => arg.startsWith('--exe='))?.slice(6);\nif (!exe || !fs.existsSync(exe)) process.exit(2);\n`);
  write(root, 'scripts/check-dev-crash-restart-continuity.mjs', `import fs from 'node:fs';\nimport path from 'node:path';\nconst valueArg = (name) => process.argv.find((arg) => arg.startsWith('--' + name + '='))?.slice(name.length + 3) || '';\nconst exe = valueArg('exe');\nconst receipt = valueArg('receipt');\nconst artifactDigest = valueArg('artifact-digest');\nconst manifestArtifactSha256 = valueArg('manifest-artifact-sha256');\nif (!exe || !fs.existsSync(exe) || !receipt || !/^[0-9a-f]{64}$/i.test(artifactDigest) || !/^[0-9a-f]{64}$/i.test(manifestArtifactSha256)) process.exit(2);\nfs.mkdirSync(path.dirname(receipt), { recursive: true });\nfs.writeFileSync(receipt, JSON.stringify({ schemaVersion: 'crash_restart_continuity_v1', ok: true, artifactDigest, manifestArtifactSha256 }) + '\\n');\n`);
  write(root, 'src/app.js', 'export const version = 1;\n');
  write(root, 'electron/main.ts', 'export const boot = 1;\n');
  write(root, 'ROADMAP-DONE.md', '# Ledger\n\n## v1.0.1 (2026-01-02) — Pending fixture release\n- Pending publication: Fixture release has meaningful public notes.\n- Publishing preserves organized release details.\n\n## v1.0.0 (2026-01-01) — Fixture baseline\n- Baseline release.\n');
  generateReleaseHistory({ root, currentVersion: '1.0.0' });
  write(root, 'OPERATOR-ACTIONS.md', '# operator private notes\nunchanged baseline\n');
  for (const name of ['CLAUDE.md', 'AGENTS.md', 'CODEX.md']) write(root, name, header(name));
  write(root, 'handoff/CAMPAIGN-LIVE-STATE.md', '# Campaign\n');
  write(root, '.apex/AGENTS.md', '# Local agents\n');
  write(root, '.apex/MEMORY.md', '# Local memory\n');
  write(root, '.apex/persona.json', '{}\n');
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 'fixture@example.invalid');
  git(root, 'config', 'user.name', 'Publisher Fixture');
  git(root, 'config', 'core.autocrlf', 'false');
  git(root, 'add', '--', '.');
  git(root, 'commit', '-q', '-m', 'fixture baseline');
  return root;
}

function invokePublisherWithEnv(root, extraEnv, ...args) {
  return spawnSync(process.execPath, ['scripts/publish-update.mjs', ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
                                                                               
                                                                               
    env: { ...process.env, APEX_SKIP_SHIP_SCORE: '1', ...extraEnv },
  });
}

function invokePublisher(root, ...args) {
  return invokePublisherWithEnv(root, {}, ...args);
}

const normalPackage = `
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { digestOutputTree } from './lib/publish-receipt.mjs';
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const out = path.resolve(process.env.CAB_PACKAGE_OUT);
const artifactPath = path.join(out, 'Apex-win32-x64');
fs.mkdirSync(artifactPath, { recursive: true });
const windowsRoot = process.env.SystemRoot || process.env.WINDIR;
if (!windowsRoot) throw new Error('fixture cannot resolve the Windows system root');
fs.copyFileSync(path.join(windowsRoot, 'System32', 'notepad.exe'), path.join(artifactPath, 'Apex.exe'));
fs.writeFileSync(process.env.CAB_PACKAGE_RELEASE_MANIFEST, JSON.stringify({ version: pkg.version, sourceCommit, artifactPath, artifactSha256: 'f'.repeat(64), releaseNotes: process.env.CAB_PACKAGE_RELEASE_NOTES }) + '\\n');
const handoff = {
  schemaVersion: 1,
  transactionId: process.env.APEX_PUBLISH_TRANSACTION,
  version: pkg.version,
  sourceCommit,
  buildReceipt: { receiptId: 'fixture:build', receiptDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64), outputDigest: 'c'.repeat(64), cacheHit: false },
  packageReceipt: { executionCount: 1, artifactDigest: digestOutputTree(artifactPath), manifestDigest: 'd'.repeat(64), elapsedMs: 1, outputLeaseBeforeDigest: 'c'.repeat(64), outputLeaseAfterDigest: 'c'.repeat(64) },
};
handoff.receiptDigest = crypto.createHash('sha256').update(JSON.stringify(handoff)).digest('hex');
fs.writeFileSync(path.join(out, 'build-receipt.json'), JSON.stringify(handoff) + '\\n');
`;

const concurrentFailPackage = `
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
fs.writeFileSync('concurrent.txt', 'concurrent writer landed\\n');
execFileSync('git', ['add', '--', 'concurrent.txt']);
execFileSync('git', ['commit', '-q', '-m', 'concurrent fixture commit']);
process.exit(7);
`;

const stagedOnlyConcurrentPackage = `
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { digestOutputTree } from './lib/publish-receipt.mjs';
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const out = path.resolve(process.env.CAB_PACKAGE_OUT);
const artifactPath = path.join(out, 'Apex-win32-x64');
fs.mkdirSync(artifactPath, { recursive: true });
const windowsRoot = process.env.SystemRoot || process.env.WINDIR;
if (!windowsRoot) throw new Error('fixture cannot resolve the Windows system root');
fs.copyFileSync(path.join(windowsRoot, 'System32', 'notepad.exe'), path.join(artifactPath, 'Apex.exe'));
fs.writeFileSync(process.env.CAB_PACKAGE_RELEASE_MANIFEST, JSON.stringify({ version: pkg.version, sourceCommit, artifactPath, artifactSha256: 'f'.repeat(64), releaseNotes: process.env.CAB_PACKAGE_RELEASE_NOTES }) + '\\n');
const handoff = {
  schemaVersion: 1,
  transactionId: process.env.APEX_PUBLISH_TRANSACTION,
  version: pkg.version,
  sourceCommit,
  buildReceipt: { receiptId: 'fixture:build', receiptDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64), outputDigest: 'c'.repeat(64), cacheHit: false },
  packageReceipt: { executionCount: 1, artifactDigest: digestOutputTree(artifactPath), manifestDigest: 'd'.repeat(64), elapsedMs: 1, outputLeaseBeforeDigest: 'c'.repeat(64), outputLeaseAfterDigest: 'c'.repeat(64) },
};
handoff.receiptDigest = crypto.createHash('sha256').update(JSON.stringify(handoff)).digest('hex');
fs.writeFileSync(path.join(out, 'build-receipt.json'), JSON.stringify(handoff) + '\\n');
fs.writeFileSync('electron/main.ts', 'export const boot = 99;\\n');
execFileSync('git', ['add', '--', 'electron/main.ts']);
`;

const failPackage = `
process.exit(7);
`;

const mutatedOutputLeasePackage = normalPackage.replace(
  "outputLeaseAfterDigest: 'c'.repeat(64)",
  "outputLeaseAfterDigest: 'e'.repeat(64)",
);

function seedTransaction(root, name, options = {}) {
  const transactionDir = path.join(root, 'release', 'staged', 'transactions', name);
  fs.mkdirSync(transactionDir, { recursive: true });
  if (options.manifest === false) return transactionDir;
  if (options.invalidJson) {
    write(root, path.relative(root, path.join(transactionDir, 'transaction-manifest.json')), '{not-json');
    return transactionDir;
  }
  const artifactPath = options.artifactPath || path.join(transactionDir, 'Apex-win32-x64');
  if (options.createArtifact !== false) {
    fs.mkdirSync(artifactPath, { recursive: true });
    fs.writeFileSync(path.join(artifactPath, 'Apex.exe'), 'old fixture');
  }
  write(
    root,
    path.relative(root, path.join(transactionDir, 'transaction-manifest.json')),
    JSON.stringify({ version: '0.9.9', sourceCommit: '111111111111', artifactPath }) + '\n',
  );
  return transactionDir;
}

function generatedBytes(root) {
  return Object.fromEntries(
    ['package.json', 'package-lock.json', 'CHANGELOG.md', 'build/generated/release-history.json', 'CLAUDE.md', 'AGENTS.md', 'CODEX.md', 'handoff/CAMPAIGN-LIVE-STATE.md']
      .map((relative) => [relative, fs.readFileSync(path.join(root, relative))]),
  );
}

function assertGeneratedBytes(root, before, context) {
  for (const [relative, bytes] of Object.entries(before)) {
    if (!fs.readFileSync(path.join(root, relative)).equals(bytes)) {
      fail(`${context} mutated ${relative}`);
    }
  }
}

function assertPackageLockMatchesPackage(root, context) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) {
    fail(
      `${context} version mismatch: package.json=${pkg.version}, ` +
      `package-lock.json=${lock.version}, package-lock root=${lock.packages?.['']?.version}`,
    );
  }
  return pkg.version;
}

assertPackageLockMatchesPackage(repoRoot, 'repository package metadata');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-publish-provenance-'));
try {
  const source = fs.readFileSync(publisherSource, 'utf8');
  const generatedPathsSource = source.match(/const RELEASE_GENERATED_PATHS\s*=\s*\[([\s\S]*?)\];/)?.[1] || '';
  if (!/['"]package-lock\.json['"]/.test(generatedPathsSource)) {
    fail('publisher generated release paths omit package-lock.json');
  }
  if (!/lock\.version\s*=\s*version/.test(source) ||
      !/lock\.packages\[['"]{2}\]\.version\s*=\s*version/.test(source)) {
    fail('publisher source does not update both package-lock.json version fields');
  }
  const notesPreflightIndex = source.indexOf('Release notes preflight FAILED');
  const firstVersionWriteIndex = source.indexOf('fs.writeFileSync(pkgPath');
  if (notesPreflightIndex < 0 || firstVersionWriteIndex < 0 || notesPreflightIndex > firstVersionWriteIndex) {
    fail('meaningful release-notes preflight is not ordered before version mutation');
  }
  const defaultNotesSource = source.slice(
    source.indexOf('function defaultReleaseNotes'),
    source.indexOf('// Map an index in a CRLF-normalized view'),
  );
  if (/releaseNotesFromCommits\(/.test(defaultNotesSource) || /return ['`]Apex prod v/.test(defaultNotesSource)) {
    fail('default release notes can still fall back to commits or a bare title');
  }
  if (!/const canonicalNotes = defaultReleaseNotes\(targetVersion\)/.test(source) ||
      !/notesPayloadIsMeaningful\(targetVersion, suppliedNotes\)/.test(source)) {
    fail('explicit --notes can bypass the canonical meaningful-ledger preflight');
  }

  const atomicPublishIndex = source.indexOf('promoteReleaseTransaction(releaseRoot');
  const retentionCallIndex = source.lastIndexOf('prunePublishedTransactions(transactionsRoot, transactionId)');
  if (atomicPublishIndex < 0 || retentionCallIndex <= atomicPublishIndex) {
    fail('transaction retention is not ordered strictly after compare-and-swap latest-prod.json publication');
  }
  if (!/const PROD_TRANSACTION_RETENTION = 2;/.test(source)) {
    fail('publisher retention is not locked to current plus one prior transaction');
  }
  const retentionSource = source.slice(
    source.indexOf('const PROD_TRANSACTION_NAME'),
    source.indexOf('// Narrow test seam:'),
  );
  for (const [pattern, label] of [
    [/path\.dirname\(resolvedDir\) !== resolvedTransactionsRoot/, 'direct-child containment'],
    [/isPathInside\(resolvedTransactionsRoot, resolvedDir\)/, 'transactions-root containment'],
    [/JSON\.parse\(fs\.readFileSync\(path\.join\(resolvedDir, 'transaction-manifest\.json'\)/, 'manifest parsing'],
    [/isPathInside\(resolvedDir, artifactPath\)/, 'artifact containment'],
    [/fs\.lstatSync\(artifactPath\)/, 'artifact existence and directory validation'],
    [/entry\.name === currentTransactionId/, 'current transaction preservation'],
    [/console\.warn\(\x60release retention:/, 'nonfatal cleanup warning'],
  ]) {
    if (!pattern.test(retentionSource)) fail('publisher retention omits ' + label);
  }

                                                                                 
                                                                             
                                                                                
                                                         
  const safe = createFixture(tempRoot, 'safe', normalPackage);
  const safeLedgerBase = '# shipped ledger\n\n## v1.0.1 (2026-01-02) — Fixture release\n- Fixture release has meaningful public notes.\n- Publishing preserves organized release details.\n\n## v1.0.0 (2026-01-01) — Existing release\n- Existing release detail.\n';
  write(safe, 'ROADMAP-DONE.md', safeLedgerBase);
  git(safe, 'add', '--', 'ROADMAP-DONE.md');
  git(safe, 'commit', '-q', '-m', 'add existing release ledger');
  write(safe, 'src/app.js', 'export const version = 2;\n');
  git(safe, 'add', '--', 'src/app.js');
  const unrelatedBytes = '# operator private notes\nunchanged baseline\nlocal user addition\n';
  write(safe, 'OPERATOR-ACTIONS.md', unrelatedBytes);
  const dirtyLedgerBytes = safeLedgerBase + 'local unrelated addition\n';
  write(safe, 'ROADMAP-DONE.md', dirtyLedgerBytes);

  const oldestTransaction = seedTransaction(safe, 'prod-0.9.7-111111111111-1700000000001-aaaaaaaaaaaa');
  const middleTransaction = seedTransaction(safe, 'prod-0.9.8-222222222222-1700000000002-bbbbbbbbbbbb');
  const newestPriorTransaction = seedTransaction(safe, 'prod-0.9.9-333333333333-1700000000003-cccccccccccc');
  const invalidManifestTransaction = seedTransaction(
    safe,
    'prod-0.9.9-444444444444-1700000000004-dddddddddddd',
    { invalidJson: true },
  );
  const incompleteTransaction = seedTransaction(
    safe,
    'prod-0.9.9-555555555555-1700000000005-eeeeeeeeeeee',
    { manifest: false },
  );
  const missingArtifactTransaction = seedTransaction(
    safe,
    'prod-0.9.9-777777777777-1700000000007-777777777777',
    { createArtifact: false },
  );
  const escapedArtifactTransaction = seedTransaction(
    safe,
    'prod-0.9.9-666666666666-1700000000006-ffffffffffff',
    { artifactPath: path.join(safe, 'release', 'prod'), createArtifact: false },
  );
  const unknownTransaction = path.join(safe, 'release', 'staged', 'transactions', 'operator-notes');
  fs.mkdirSync(unknownTransaction, { recursive: true });
  write(safe, 'release/staged/transactions/operator-notes/keep.txt', 'keep unknown\n');
  write(safe, 'release/staged/Apex-win32-x64/root-package.txt', 'keep root staged package\n');
  write(safe, 'release/dev/dev-sentinel.txt', 'keep dev\n');
  write(safe, 'release/prod/prod-sentinel.txt', 'keep prod sibling\n');

  const safeRun = invokePublisher(safe, '--notes', 'Ship the complete fixture with organized public release details.\n- Status: verified, pending publish. This entry does not claim v1.0.1 has been published.');
  if (safeRun.status !== 0) fail(`safe staged fixture failed: ${(safeRun.stderr || safeRun.stdout).trim()}`);
  if (assertPackageLockMatchesPackage(safe, 'published fixture package metadata') !== '1.0.1') {
    fail('default publish did not bump package and lock metadata to 1.0.1');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(safe, 'release', 'prod', 'latest-prod.json'), 'utf8'));
  if (/pending publish|not claim v1\.0\.1 has been published/i.test(String(manifest.releaseNotes || ''))) {
    fail('served release notes retained pre-publication status after pointer promotion');
  }
  if (manifest.releaseTransaction?.crashContinuityReceipt?.artifactDigest !== manifest.releaseTransaction?.buildReceipt?.artifactDigest
      || manifest.releaseTransaction?.crashContinuityReceipt?.manifestArtifactSha256 !== manifest.artifactSha256) {
    fail('crash continuity receipt is not bound to publisher and served artifact digests');
  }
  if (manifest.releaseTransaction?.transactionId !== manifest.transactionId
      || manifest.releaseTransaction?.outcome !== 'published'
      || !manifest.releaseTransaction?.steps?.includes('pointer_promoted')) {
    fail('live manifest is missing the published release transaction receipt');
  }
  const currentTransaction = path.join(safe, 'release', 'staged', 'transactions', manifest.transactionId);
  if (!fs.existsSync(currentTransaction)) fail('retention deleted the newly published current transaction');
  const immutableManifest = JSON.parse(fs.readFileSync(path.join(currentTransaction, 'transaction-manifest.json'), 'utf8'));
  if (immutableManifest.releaseTransaction?.transactionId !== manifest.transactionId
      || immutableManifest.releaseTransaction?.outcome !== 'complete'
      || !immutableManifest.releaseTransaction?.steps?.includes('ledger_projected')
      || !immutableManifest.releaseTransaction?.digests?.newPointer) {
    fail('immutable transaction manifest is missing the complete closeout receipt');
  }
  if (!fs.existsSync(newestPriorTransaction)) fail('retention deleted the newest prior valid transaction');
  if (fs.existsSync(oldestTransaction) || fs.existsSync(middleTransaction)) {
    fail('retention did not reduce valid prod transactions to current plus newest prior');
  }
  for (const [preservedPath, label] of [
    [invalidManifestTransaction, 'invalid-manifest transaction'],
    [incompleteTransaction, 'incomplete transaction'],
    [missingArtifactTransaction, 'missing-artifact transaction'],
    [escapedArtifactTransaction, 'out-of-bound artifact transaction'],
    [unknownTransaction, 'unknown transaction directory'],
    [path.join(safe, 'release', 'staged', 'Apex-win32-x64', 'root-package.txt'), 'root staged package'],
    [path.join(safe, 'release', 'dev', 'dev-sentinel.txt'), 'release/dev'],
    [path.join(safe, 'release', 'prod', 'prod-sentinel.txt'), 'release/prod sibling'],
  ]) {
    if (!fs.existsSync(preservedPath)) fail('retention removed protected ' + label);
  }
  const committed = git(safe, 'show', '--pretty=format:', '--name-only', manifest.sourceCommit).split(/\r?\n/).filter(Boolean).sort();
  const expected = [
    'AGENTS.md',
    'CHANGELOG.md',
    'CLAUDE.md',
    'CODEX.md',
    'build/generated/release-history.json',
    'handoff/CAMPAIGN-LIVE-STATE.md',
    'package-lock.json',
    'package.json',
    'src/app.js',
  ].sort();
  if (JSON.stringify(committed) !== JSON.stringify(expected)) {
    fail(`release commit paths differ: ${JSON.stringify(committed)}`);
  }
  const generatedHistory = JSON.parse(fs.readFileSync(path.join(safe, 'build', 'generated', 'release-history.json'), 'utf8'));
  if (generatedHistory.currentVersion !== '1.0.1' || !generatedHistory.releases?.length) {
    fail('release commit contains stale or empty generated release history');
  }
  if (fs.readFileSync(path.join(safe, 'OPERATOR-ACTIONS.md'), 'utf8') !== unrelatedBytes) {
    fail('unrelated document bytes changed');
  }
  if (fs.readFileSync(path.join(safe, 'ROADMAP-DONE.md'), 'utf8') !== dirtyLedgerBytes) {
    fail('pre-dirty ROADMAP-DONE.md bytes changed');
  }
  const remainingUnstaged = git(safe, 'diff', '--name-only').split(/\r?\n/).filter(Boolean);
  const remainingStaged = git(safe, 'diff', '--cached', '--name-only').split(/\r?\n/).filter(Boolean);
  if (!remainingUnstaged.includes('OPERATOR-ACTIONS.md') || remainingStaged.includes('OPERATOR-ACTIONS.md')) {
    fail('unrelated document did not remain unstaged');
  }
  if (!remainingUnstaged.includes('ROADMAP-DONE.md') || remainingStaged.includes('ROADMAP-DONE.md')) {
    fail('pre-dirty ROADMAP-DONE.md did not remain unstaged');
  }
  const head = git(safe, 'rev-parse', 'HEAD');
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', manifest.sourceCommit, head], { cwd: safe });
  if (ancestor.status !== 0) fail('artifact sourceCommit is not an ancestor of the generated-status follow-up');
  for (const name of ['CLAUDE.md', 'AGENTS.md', 'CODEX.md']) {
    const text = fs.readFileSync(path.join(safe, name), 'utf8');
    if (!text.includes(`CURRENT SHIPPED HEAD = v1.0.1 @ ${manifest.sourceCommit}`)) {
      fail(`${name} was not pinned to the exact published sourceCommit`);
    }
  }
  const localPersona = JSON.parse(fs.readFileSync(path.join(safe, '.apex', 'persona.json'), 'utf8'));
  if (localPersona?._apexGroundTruth?.sha !== manifest.sourceCommit) {
    fail('ignored local persona was not synced to the published sourceCommit');
  }
  if (git(safe, 'ls-files', '.apex')) fail('ignored local .apex memory leaked into a release commit');
  if (/\bgit\s+add\s+-A\b/.test(source) || /\['add',\s*'-A'\]/.test(source)) {
    fail('publisher must never use git add -A');
  }
  if (!/\['commit',\s*'--only',[\s\S]*?'--',\s*\.\.\.followupPaths\]/.test(source)) {
    fail('ledger/status follow-up commit is not path-limited to the computed generated paths');
  }

                                                                            
                                                                           
  const mismatchedLock = createFixture(tempRoot, 'mismatched-lock', normalPackage);
  const mismatchedLockJson = JSON.parse(fs.readFileSync(path.join(mismatchedLock, 'package-lock.json'), 'utf8'));
  mismatchedLockJson.packages[''].version = '0.9.9';
  write(mismatchedLock, 'package-lock.json', JSON.stringify(mismatchedLockJson, null, 2) + '\n');
  git(mismatchedLock, 'add', '--', 'package-lock.json');
  git(mismatchedLock, 'commit', '-q', '-m', 'fixture mismatched lock metadata');
  const mismatchedHead = git(mismatchedLock, 'rev-parse', 'HEAD');
  const mismatchedGenerated = generatedBytes(mismatchedLock);
  const mismatchedRun = invokePublisher(mismatchedLock, '--notes', 'Reject publication when package metadata versions disagree.');
  if (mismatchedRun.status === 0) fail('publisher accepted mismatched package-lock.json source metadata');
  if (git(mismatchedLock, 'rev-parse', 'HEAD') !== mismatchedHead) fail('lock mismatch rejection moved HEAD');
  assertGeneratedBytes(mismatchedLock, mismatchedGenerated, 'lock mismatch rejection');

                                                                           
                                                                     
  for (const [name, supplied] of [['tiny', 'x'], ['flag-shaped', '--no-bump']]) {
    const fixture = createFixture(tempRoot, name + '-supplied-notes', normalPackage);
    const beforeHead = git(fixture, 'rev-parse', 'HEAD');
    const beforeGenerated = generatedBytes(fixture);
    const runResult = invokePublisher(fixture, '--notes', supplied);
    if (runResult.status === 0) fail(name + ' supplied notes bypassed meaningful-note validation');
    if (!String(runResult.stderr || runResult.stdout).includes('Release notes preflight FAILED')) {
      fail(name + ' supplied notes did not report the release-notes preflight');
    }
    if (git(fixture, 'rev-parse', 'HEAD') !== beforeHead) fail(name + ' supplied-notes rejection moved HEAD');
    assertGeneratedBytes(fixture, beforeGenerated, name + ' supplied-notes rejection');
  }

                                                                          
                                                                       
  const statusOnlyNotes = createFixture(tempRoot, 'status-only-public-notes', normalPackage);
  write(statusOnlyNotes, 'ROADMAP-DONE.md', '# Ledger\n\n## v1.0.1 (2026-01-02) - Target\n- Status: verified, pending publish. This entry does not claim v1.0.1 has been published.\n\n## v1.0.0 (2026-01-01) - Baseline\n- Baseline release detail.\n');
  git(statusOnlyNotes, 'add', '--', 'ROADMAP-DONE.md');
  git(statusOnlyNotes, 'commit', '-q', '-m', 'replace target with status-only public notes');
  const statusOnlyHead = git(statusOnlyNotes, 'rev-parse', 'HEAD');
  const statusOnlyGenerated = generatedBytes(statusOnlyNotes);
  const statusOnlyRun = invokePublisher(statusOnlyNotes);
  if (statusOnlyRun.status === 0) fail('publisher accepted a Changes section emptied by public-note sanitization');
  if (!String(statusOnlyRun.stderr || statusOnlyRun.stdout).includes('Release notes preflight FAILED')) {
    fail('status-only public notes did not report the release-notes preflight');
  }
  if (git(statusOnlyNotes, 'rev-parse', 'HEAD') !== statusOnlyHead) fail('status-only public-notes rejection moved HEAD');
  assertGeneratedBytes(statusOnlyNotes, statusOnlyGenerated, 'status-only public-notes rejection');

                                                                              
                                                                             
  const missingNotes = createFixture(tempRoot, 'missing-release-notes', normalPackage);
  write(missingNotes, 'ROADMAP-DONE.md', '# Ledger\n\n## v1.0.0 (2026-01-01) — Baseline\n- Baseline release detail.\n');
  git(missingNotes, 'add', '--', 'ROADMAP-DONE.md');
  git(missingNotes, 'commit', '-q', '-m', 'remove pending target notes');
  const missingNotesHead = git(missingNotes, 'rev-parse', 'HEAD');
  const missingNotesGenerated = generatedBytes(missingNotes);
  const missingNotesRun = invokePublisher(missingNotes, '--notes', 'Apex prod v1.0.1');
  if (missingNotesRun.status === 0) fail('publisher accepted a bare title without canonical target notes');
  if (!String(missingNotesRun.stderr || missingNotesRun.stdout).includes('Release notes preflight FAILED')) {
    fail('missing canonical notes did not report the release-notes preflight');
  }
  if (git(missingNotes, 'rev-parse', 'HEAD') !== missingNotesHead) fail('missing-notes rejection moved HEAD');
  assertGeneratedBytes(missingNotes, missingNotesGenerated, 'missing-notes rejection');

                                                                           
                                                                      
  const fallbackNotes = createFixture(tempRoot, 'fallback-release-notes', normalPackage);
  write(fallbackNotes, 'ROADMAP-DONE.md', '# Ledger\n\n## v1.0.1 (2026-01-02) — Target\n- Evidence: checks pass.\n\n## v1.0.0 (2026-01-01) — Baseline\n- Baseline release detail.\n');
  git(fallbackNotes, 'add', '--', 'ROADMAP-DONE.md');
  git(fallbackNotes, 'commit', '-q', '-m', 'replace target with internal-only evidence');
  const fallbackNotesHead = git(fallbackNotes, 'rev-parse', 'HEAD');
  const fallbackGenerated = generatedBytes(fallbackNotes);
  const fallbackRun = invokePublisher(fallbackNotes, '--notes', 'A detailed supplied note that must not bypass canonical history');
  if (fallbackRun.status === 0) fail('publisher accepted canonical notes that sanitize to fallback');
  if (git(fallbackNotes, 'rev-parse', 'HEAD') !== fallbackNotesHead) fail('fallback-notes rejection moved HEAD');
  assertGeneratedBytes(fallbackNotes, fallbackGenerated, 'fallback-notes rejection');

                                                                             
                                                                                
  const preRecorded = createFixture(tempRoot, 'pre-recorded-release', normalPackage);
  write(preRecorded, 'src/app.js', 'export const version = 2;\n');
  git(preRecorded, 'add', '--', 'src/app.js');
  const preRecordedRun = invokePublisher(preRecorded);
  if (preRecordedRun.status !== 0) fail('pre-recorded target failed to publish: ' + String(preRecordedRun.stderr || preRecordedRun.stdout).trim());
  const finalizedLedger = fs.readFileSync(path.join(preRecorded, 'ROADMAP-DONE.md'), 'utf8');
  if ((finalizedLedger.match(/^## v1\.0\.1\b/gm) || []).length !== 1) fail('pre-recorded publish duplicated the target heading');
  if (finalizedLedger.includes('- Pending publication:')) fail('pre-recorded target remained pending after publication');
  if ((finalizedLedger.match(/Release evidence: published from release commit/g) || []).length !== 1) {
    fail('pre-recorded target did not receive exactly one release receipt');
  }
  if (!finalizedLedger.includes('Publishing preserves organized release details.')) {
    fail('pre-recorded publish lost the organized feature bullets');
  }
  const republishRun = invokePublisher(preRecorded, '--no-bump');
  if (republishRun.status !== 0) fail('no-bump republish failed: ' + String(republishRun.stderr || republishRun.stdout).trim());
  const republishedLedger = fs.readFileSync(path.join(preRecorded, 'ROADMAP-DONE.md'), 'utf8');
  if ((republishedLedger.match(/^## v1\.0\.1\b/gm) || []).length !== 1) fail('no-bump republish duplicated the target heading');
  if ((republishedLedger.match(/Release evidence: published from release commit/g) || []).length !== 1) {
    fail('no-bump republish duplicated the stable release receipt');
  }

                                                                                
                                                                               
  const dirtyTracked = createFixture(tempRoot, 'dirty-tracked-runtime', normalPackage);
  const dirtyTrackedHead = git(dirtyTracked, 'rev-parse', 'HEAD');
  const dirtyTrackedGenerated = generatedBytes(dirtyTracked);
  write(dirtyTracked, 'src/app.js', 'export const version = 2;\n');
  git(dirtyTracked, 'add', '--', 'src/app.js');
  write(dirtyTracked, 'electron/main.ts', 'export const boot = 2;\n');
  const dirtyTrackedRun = invokePublisher(dirtyTracked, '--notes', 'Reject dirty runtime changes before any version metadata mutation.');
  if (dirtyTrackedRun.status === 0) fail('tracked unstaged runtime fixture published instead of aborting');
  if (git(dirtyTracked, 'rev-parse', 'HEAD') !== dirtyTrackedHead) fail('tracked runtime abort moved HEAD');
  assertGeneratedBytes(dirtyTracked, dirtyTrackedGenerated, 'tracked runtime abort');

  const dirtyUntracked = createFixture(tempRoot, 'dirty-untracked-runtime', normalPackage);
  const dirtyUntrackedHead = git(dirtyUntracked, 'rev-parse', 'HEAD');
  const dirtyUntrackedGenerated = generatedBytes(dirtyUntracked);
  write(dirtyUntracked, 'src/app.js', 'export const version = 2;\n');
  git(dirtyUntracked, 'add', '--', 'src/app.js');
  write(dirtyUntracked, 'src/untracked-runtime.ts', 'export const hidden = true;\n');
  const dirtyUntrackedRun = invokePublisher(dirtyUntracked, '--notes', 'Reject dirty runtime changes before any version metadata mutation.');
  if (dirtyUntrackedRun.status === 0) fail('untracked runtime fixture published instead of aborting');
  if (git(dirtyUntracked, 'rev-parse', 'HEAD') !== dirtyUntrackedHead) fail('untracked runtime abort moved HEAD');
  assertGeneratedBytes(dirtyUntracked, dirtyUntrackedGenerated, 'untracked runtime abort');
  if (!fs.existsSync(path.join(dirtyUntracked, 'src', 'untracked-runtime.ts'))) {
    fail('untracked runtime abort removed user work');
  }

                                                                            
                                                                                
                                                                               
  const noCommitDirty = createFixture(tempRoot, 'no-commit-dirty', normalPackage);
  const noCommitDirtyHead = git(noCommitDirty, 'rev-parse', 'HEAD');
  write(noCommitDirty, 'src/app.js', 'export const version = 2;\n');
  const noCommitDirtyRun = invokePublisher(noCommitDirty, '--no-commit', '--no-bump');
  if (noCommitDirtyRun.status === 0) fail('--no-commit accepted a dirty tree');
  if (git(noCommitDirty, 'rev-parse', 'HEAD') !== noCommitDirtyHead) fail('--no-commit dirty abort moved HEAD');

  const noCommitBump = createFixture(tempRoot, 'no-commit-bump', normalPackage);
  const noCommitPkgBefore = fs.readFileSync(path.join(noCommitBump, 'package.json'), 'utf8');
  const noCommitBumpRun = invokePublisher(noCommitBump, '--no-commit');
  if (noCommitBumpRun.status === 0) fail('--no-commit accepted an implicit version bump');
  if (fs.readFileSync(path.join(noCommitBump, 'package.json'), 'utf8') !== noCommitPkgBefore) {
    fail('--no-commit bump rejection mutated package.json');
  }

  const noCommitClean = createFixture(tempRoot, 'no-commit-clean', normalPackage);
  const noCommitCleanHead = git(noCommitClean, 'rev-parse', 'HEAD');
  const noCommitCleanRun = invokePublisher(noCommitClean, '--no-commit', '--no-bump');
  if (noCommitCleanRun.status !== 0) fail(`clean --no-commit failed: ${(noCommitCleanRun.stderr || noCommitCleanRun.stdout).trim()}`);
  const noCommitManifest = JSON.parse(fs.readFileSync(path.join(noCommitClean, 'release', 'prod', 'latest-prod.json'), 'utf8'));
  if (git(noCommitClean, 'rev-parse', 'HEAD') !== noCommitCleanHead || noCommitManifest.sourceCommit !== noCommitCleanHead) {
    fail('clean --no-commit did not preserve truthful HEAD provenance');
  }

                                                                               
                                                                                
  const preRenameFailure = createFixture(tempRoot, 'pre-rename-retention', normalPackage);
  write(preRenameFailure, 'src/app.js', 'export const version = 2;\n');
  git(preRenameFailure, 'add', '--', 'src/app.js');
  const preRenameTransactions = [
    seedTransaction(preRenameFailure, 'prod-0.9.7-111111111111-1700000000001-aaaaaaaaaaaa'),
    seedTransaction(preRenameFailure, 'prod-0.9.8-222222222222-1700000000002-bbbbbbbbbbbb'),
    seedTransaction(preRenameFailure, 'prod-0.9.9-333333333333-1700000000003-cccccccccccc'),
  ];
  const preRenameRun = invokePublisherWithEnv(
    preRenameFailure,
    { APEX_TEST_RELEASE_FAIL_BEFORE_RENAME: '1' },
    '--no-bump',
    '--notes',
    'Keep prior update transactions when publication fails before pointer rename.',
  );
  if (preRenameRun.status === 0) fail('pre-rename failure injection unexpectedly published');
  if (preRenameTransactions.some((transactionDir) => !fs.existsSync(transactionDir))) {
    fail('retention pruned a prior transaction before atomic publication');
  }

                                                                             
                                                                             
  const mutatedOutputLease = createFixture(tempRoot, 'mutated-output-lease', mutatedOutputLeasePackage);
  write(mutatedOutputLease, 'src/app.js', 'export const version = 2;\n');
  git(mutatedOutputLease, 'add', '--', 'src/app.js');
  const mutatedOutputLeaseRun = invokePublisher(
    mutatedOutputLease,
    '--no-bump',
    '--notes',
    'Keep prior update transactions when publication fails before pointer rename.',
  );
  if (mutatedOutputLeaseRun.status === 0) fail('publisher accepted a mismatched build-output package lease');
  if (!/build-output package lease/i.test(String(mutatedOutputLeaseRun.stderr || mutatedOutputLeaseRun.stdout))) {
    fail(`mismatched build-output fixture did not reach the exact package lease rejection: ${String(mutatedOutputLeaseRun.stderr || mutatedOutputLeaseRun.stdout).trim()}`);
  }
  if (fs.existsSync(path.join(mutatedOutputLease, 'release', 'prod', 'latest-prod.json'))) {
    fail('mismatched build-output package lease changed the live pointer');
  }

                                                                           
                                                                               
                                                                 
  const rollback = createFixture(tempRoot, 'exact-rollback', failPackage);
  const rollbackParent = git(rollback, 'rev-parse', 'HEAD');
  write(rollback, 'src/app.js', 'export const version = 2;\n');
  git(rollback, 'add', '--', 'src/app.js');
  const priorArtifactBytes = Buffer.from('prior staged artifact bytes\n');
  const priorManifestBytes = Buffer.from(JSON.stringify({
    version: '0.9.9',
    sourceCommit: rollbackParent,
    marker: 'prior manifest bytes',
  }, null, 2) + '\n');
  const priorArtifactPath = path.join(rollback, 'release', 'staged', 'Apex-win32-x64', 'old.txt');
  const priorManifestPath = path.join(rollback, 'release', 'prod', 'latest-prod.json');
  fs.mkdirSync(path.dirname(priorArtifactPath), { recursive: true });
  fs.mkdirSync(path.dirname(priorManifestPath), { recursive: true });
  fs.writeFileSync(priorArtifactPath, priorArtifactBytes);
  fs.writeFileSync(priorManifestPath, priorManifestBytes);
  const rollbackRun = invokePublisher(rollback, '--no-bump', '--notes', 'Restore the exact prior update channel after a package failure.');
  if (rollbackRun.status === 0) fail('failed-build rollback fixture unexpectedly published');
  if (git(rollback, 'rev-parse', 'HEAD') !== rollbackParent) fail('failed build did not restore the exact parent HEAD');
  if (!fs.readFileSync(priorArtifactPath).equals(priorArtifactBytes)) fail('failed build did not restore prior staged artifact bytes');
  if (!fs.readFileSync(priorManifestPath).equals(priorManifestBytes)) fail('failed build did not restore prior manifest bytes');
  const rollbackStaged = git(rollback, 'diff', '--cached', '--name-only').split(/\r?\n/).filter(Boolean);
  if (!rollbackStaged.includes('src/app.js')) fail('failed build soft reset did not preserve the reviewed staged source');
  const leakedBackups = fs.readdirSync(path.join(rollback, 'release')).filter((name) => name.startsWith('staged.prepublish-'));
  if (leakedBackups.length) fail(`failed build leaked staging backup(s): ${leakedBackups.join(', ')}`);

                                                                         
                                                                         
                                                                         
  const stagedOnly = createFixture(tempRoot, 'staged-only-concurrency', stagedOnlyConcurrentPackage);
  const stagedOnlyParent = git(stagedOnly, 'rev-parse', 'HEAD');
  write(stagedOnly, 'src/app.js', 'export const version = 2;\n');
  git(stagedOnly, 'add', '--', 'src/app.js');
  const stagedOnlyRun = invokePublisher(stagedOnly, '--no-bump', '--notes', 'Reject staged concurrent runtime changes before update publication.');
  if (stagedOnlyRun.status === 0) fail('staged-only concurrent runtime change was accepted');
  if (git(stagedOnly, 'rev-parse', 'HEAD') !== stagedOnlyParent) {
    fail('staged-only concurrency failure did not restore the exact parent HEAD');
  }
  const stagedOnlyPaths = git(stagedOnly, 'diff', '--cached', '--name-only').split(/\r?\n/).filter(Boolean).sort();
  if (!stagedOnlyPaths.includes('src/app.js') || !stagedOnlyPaths.includes('electron/main.ts')) {
    fail(`staged-only concurrency failure did not preserve both index entries: ${JSON.stringify(stagedOnlyPaths)}`);
  }
  if (fs.existsSync(path.join(stagedOnly, 'release', 'prod', 'latest-prod.json')) ||
      fs.existsSync(path.join(stagedOnly, 'release', 'staged', 'Apex-win32-x64'))) {
    fail('staged-only concurrency failure left a newly published channel behind');
  }

                                                                              
                                                                               
  const concurrent = createFixture(tempRoot, 'concurrent', concurrentFailPackage);
  write(concurrent, 'src/app.js', 'export const version = 2;\n');
  git(concurrent, 'add', '--', 'src/app.js');
  const concurrentRun = invokePublisher(concurrent, '--no-bump', '--notes', 'Keep active workspace changes intact when an update cannot finish safely.');
  if (concurrentRun.status === 0) fail('concurrent build-failure fixture unexpectedly published');
  const concurrentHeadSubject = git(concurrent, 'log', '-1', '--pretty=%s');
  if (concurrentHeadSubject !== 'concurrent fixture commit') {
    fail(`publisher reset a concurrent commit instead of preserving HEAD (head=${JSON.stringify(concurrentHeadSubject)}, output=${JSON.stringify(String(concurrentRun.stderr || concurrentRun.stdout).trim())})`);
  }

  console.log('check-publish-provenance: OK (meaningful canonical notes preflight + single-heading finalization, package-lock equality/update/staging, scoped index, dirty-doc preservation, split dirty-runtime aborts, no-commit truth, exact-SHA rollback, byte-exact channel restore, build-output package lease binding, concurrent HEAD/index preservation, exact sourceCommit status, path-limited follow-up, post-atomic keep-2 transaction retention with containment and fail-closed preservation)');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
