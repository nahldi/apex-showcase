                                                                                
                                                                                 
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const helperSource = path.join(root, 'electron', 'apexOwnedStateHygiene.ts');
const mainSource = path.join(root, 'electron', 'main.ts');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-state-hygiene-guard-'));
let passed = 0;

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok: ${name}`);
  } catch (error) {
    console.error(`  not ok: ${name}`);
    console.error(`    ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}

function age(file, now, deltaMs) {
  const at = new Date(now - deltaMs);
  fs.utimesSync(file, at, at);
}

function writeSized(file, bytes) {
  fs.writeFileSync(file, Buffer.alloc(bytes, 0x61));
}

function normalized(file) {
  const resolved = path.resolve(file);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function snapshotTree(treeRoot) {
  if (!fs.existsSync(treeRoot)) return 'missing';
  const rows = [];
  const pending = [treeRoot];
  while (pending.length) {
    const file = pending.pop();
    const stat = fs.lstatSync(file);
    rows.push([path.relative(treeRoot, file), stat.isDirectory() ? 'd' : 'f', stat.size, stat.mtimeMs]);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      for (const name of fs.readdirSync(file)) pending.push(path.join(file, name));
    }
  }
  return JSON.stringify(rows.sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

function removeExactProbe(packageRoot, name, expected) {
  const target = path.join(packageRoot, name);
  if (!fs.existsSync(target)) return { name, removed: false, nodes: 0 };
  assert.equal(normalized(path.dirname(target)), normalized(packageRoot), `${name}: target escaped .cab-package`);
  const actual = [];
  const pending = [target];
  while (pending.length) {
    const file = pending.pop();
    const stat = fs.lstatSync(file);
    assert.equal(stat.isSymbolicLink(), false, `${name}: reparse/symlink found at ${file}`);
    assert.equal(normalized(fs.realpathSync.native(file)), normalized(file), `${name}: realpath escaped at ${file}`);
    const relative = path.relative(target, file).replaceAll('\\', '/');
    actual.push(relative || '.');
    if (stat.isDirectory()) for (const child of fs.readdirSync(file)) pending.push(path.join(file, child));
    else assert.equal(stat.isFile(), true, `${name}: unsupported node at ${file}`);
  }
  assert.deepEqual(actual.sort(), [...expected].sort(), `${name}: exact node shape changed`);
  fs.rmSync(target, { recursive: true, force: false });
  assert.equal(fs.existsSync(target), false, `${name}: cleanup did not complete`);
  return { name, removed: true, nodes: actual.length };
}

function cleanupRepositoryProbeResidue() {
  const packageRoot = path.join(root, '.cab-package');
  const packageStat = fs.lstatSync(packageRoot);
  assert.equal(packageStat.isDirectory(), true, '.cab-package is not a directory');
  assert.equal(packageStat.isSymbolicLink(), false, '.cab-package is a reparse/symlink');
  assert.equal(normalized(fs.realpathSync.native(packageRoot)), normalized(packageRoot), '.cab-package realpath mismatch');
  const runtimeCache = path.join(packageRoot, 'runtime-cache');
  const builds = path.join(packageRoot, 'builds');
  const protectedBefore = [snapshotTree(runtimeCache), snapshotTree(builds)];
  const removed = [
    removeExactProbe(packageRoot, 'tor-no-clean-probe', ['.', 'data', 'tor', 'tor/tor.exe']),
    removeExactProbe(packageRoot, 'tar-probe', ['.', 'data', 'data/geoip', 'data/geoip6', 'tor', 'tor/tor.exe']),
  ];
  assert.deepEqual([snapshotTree(runtimeCache), snapshotTree(builds)], protectedBefore, 'runtime-cache or builds changed during probe cleanup');
  console.log(`  cleanup: ${removed.map((item) => `${item.name} removed=${item.removed} nodes=${item.nodes}`).join('; ')}`);
  console.log('  cleanup: runtime-cache and builds snapshots unchanged');
}

try {
  if (process.argv.includes('--cleanup-repository-probes')) cleanupRepositoryProbeResidue();
  assert.equal(fs.existsSync(helperSource), true, 'electron/apexOwnedStateHygiene.ts is missing');
  const helperText = fs.readFileSync(helperSource, 'utf8');
  assert.doesNotMatch(helperText, /runtime-cache|\.cab-package|['"]builds['"]/, 'production janitor must never target package caches or builds');
  const outfile = path.join(scratch, 'apexOwnedStateHygiene.mjs');
  await build({
    entryPoints: [helperSource],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const hygiene = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  const cleanup = hygiene.cleanupApexOwnedState;
  assert.equal(typeof cleanup, 'function', 'cleanupApexOwnedState export is missing');
  assert.equal(typeof hygiene.writeApexTransientOwnershipManifest, 'function', 'transient ownership writer is missing');

  const now = Date.now();
  const tempRoot = path.join(scratch, 'temp');
  const userDataRoot = path.join(scratch, 'userData');
  const crashReportsRoot = path.join(scratch, 'Crashpad', 'reports');
  const executableRoot = path.join(scratch, 'program');
  const outsideRoot = path.join(scratch, 'outside');
  for (const dir of [tempRoot, userDataRoot, crashReportsRoot, executableRoot, outsideRoot]) fs.mkdirSync(dir, { recursive: true });

  const stalePreview = path.join(tempRoot, 'cab-dxt-preview-old');
  const stalePlugin = path.join(tempRoot, 'cab-plugin-update-old');
  const staleOther = path.join(tempRoot, 'apex-gif-old');
  const freshPreview = path.join(tempRoot, 'cab-dxt-preview-fresh');
  const unrelated = path.join(tempRoot, 'cab-user-owned-old');
  for (const dir of [stalePreview, stalePlugin, staleOther, freshPreview, unrelated]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'payload.txt'), dir);
  }
  for (const file of [stalePreview, path.join(stalePreview, 'payload.txt'), stalePlugin, path.join(stalePlugin, 'payload.txt')]) age(file, now, 2 * 60 * 60_000);
  for (const file of [staleOther, path.join(staleOther, 'payload.txt'), unrelated, path.join(unrelated, 'payload.txt')]) age(file, now, 8 * 60 * 60_000);
  for (const dir of [stalePreview, stalePlugin, staleOther]) {
    hygiene.writeApexTransientOwnershipManifest(dir, { ownerPid: 99001, createdAtMs: now - 8 * 60 * 60_000 });
  }

  const outsideSentinel = path.join(outsideRoot, 'must-survive.txt');
  fs.writeFileSync(outsideSentinel, 'owned by nobody else');
  const outerLink = path.join(tempRoot, 'cab-dxt-preview-reparse');
  fs.symlinkSync(outsideRoot, outerLink, process.platform === 'win32' ? 'junction' : 'dir');
  const innerLinkDir = path.join(tempRoot, 'cab-plugin-update-inner-reparse');
  fs.mkdirSync(innerLinkDir);
  fs.symlinkSync(outsideRoot, path.join(innerLinkDir, 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  age(innerLinkDir, now, 2 * 60 * 60_000);
  hygiene.writeApexTransientOwnershipManifest(innerLinkDir, { ownerPid: 99002, createdAtMs: now - 8 * 60 * 60_000 });

  const durableNames = ['sessions', 'context-fabric', 'store-backups', '.agent', 'release'];
  for (const name of durableNames) {
    const dir = path.join(userDataRoot, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'keep.txt'), name);
  }
  for (const name of ['tokens.bin', 'accounts.bin', 'episodes.jsonl', 'store.json']) {
    fs.writeFileSync(path.join(userDataRoot, name), name);
  }
  const staleAtomic = path.join(userDataRoot, '.settings.json.123.456.tmp');
  fs.writeFileSync(staleAtomic, 'stale');
  age(staleAtomic, now, 8 * 60 * 60_000);

  for (let i = 0; i < 8; i += 1) {
    const file = path.join(crashReportsRoot, `dump-${i}.dmp`);
    writeSized(file, 32);
    age(file, now, (8 - i) * 1000);
  }
  fs.mkdirSync(path.join(crashReportsRoot, 'not-a-file.dmp'));
  const oldHeap = path.join(userDataRoot, 'old.heapsnapshot');
  const freshHeap = path.join(executableRoot, 'fresh.heapsnapshot');
  writeSized(oldHeap, 64);
  writeSized(freshHeap, 64);
  age(oldHeap, now, 8 * 60 * 60_000);

  const result = cleanup({ tempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false });

  const legacyTempRoot = path.join(scratch, 'legacy-context-temp');
  fs.mkdirSync(legacyTempRoot);
  const legacyPrefixes = [
    'apex-context-effects-',
    'apex-context-fabric-',
    'apex-context-model-matrix-',
    'apex-context-receipt-tool-',
    'apex-context-sidecar-pack-',
  ];
  const legacyExactRoots = legacyPrefixes.map((prefix, index) => {
    const dir = path.join(legacyTempRoot, `${prefix}Ab12x${index}`);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'payload.txt'), prefix);
    age(dir, now, 2 * 60 * 60_000);
    return dir;
  });
  const legacyLarge = legacyExactRoots.at(-1);
  for (let i = 0; i < 10_005; i += 1) {
    fs.writeFileSync(path.join(legacyLarge, `entry-${String(i).padStart(5, '0')}`), 'x');
  }
  age(legacyLarge, now, 2 * 60 * 60_000);
  const legacyFresh = path.join(legacyTempRoot, 'apex-context-effects-Fr3sh1');
  const legacyNearMiss = path.join(legacyTempRoot, 'apex-context-fabric-integration-Ab12xY');
  for (const dir of [legacyFresh, legacyNearMiss]) {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'keep');
  }
  age(legacyNearMiss, now, 2 * 60 * 60_000);
  const legacyOutsideSentinel = path.join(outsideRoot, 'legacy-context-must-survive.txt');
  fs.writeFileSync(legacyOutsideSentinel, 'not Apex-owned');
  const legacyOuterLink = path.join(legacyTempRoot, 'apex-context-fabric-LiNk12');
  fs.symlinkSync(outsideRoot, legacyOuterLink, process.platform === 'win32' ? 'junction' : 'dir');
  const legacyFirstResult = cleanup({ tempRoot: legacyTempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false });
  const legacyLargeSurvivedFirstPass = fs.existsSync(legacyLarge);
  const legacySecondResult = cleanup({ tempRoot: legacyTempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false });

  const saturatedTempRoot = path.join(scratch, 'saturated-temp');
  fs.mkdirSync(saturatedTempRoot);
  for (let i = 0; i < 4096; i += 1) {
    fs.writeFileSync(path.join(saturatedTempRoot, `unrelated-${String(i).padStart(4, '0')}`), 'x');
  }
  const saturatedStale = path.join(saturatedTempRoot, 'cab-dxt-preview-z-stale');
  fs.mkdirSync(saturatedStale);
  fs.writeFileSync(path.join(saturatedStale, 'payload.txt'), 'stale');
  age(saturatedStale, now, 2 * 60 * 60_000);
  age(path.join(saturatedStale, 'payload.txt'), now, 2 * 60 * 60_000);
  hygiene.writeApexTransientOwnershipManifest(saturatedStale, { ownerPid: 99003, createdAtMs: now - 2 * 60 * 60_000 });
  const saturatedResult = cleanup({ tempRoot: saturatedTempRoot, userDataRoot, crashReportsRoot, executableRoot, now, isProcessAlive: () => false });

  check('stale Apex temp directories are removed by explicit basename policy', () => {
    assert.equal(fs.existsSync(stalePreview), false);
    assert.equal(fs.existsSync(stalePlugin), false);
    assert.equal(fs.existsSync(staleOther), false);
  });
  check('fresh and unrelated temp state survives', () => {
    assert.equal(fs.existsSync(freshPreview), true);
    assert.equal(fs.existsSync(unrelated), true);
  });
  check('outer and nested reparse points are skipped without touching targets', () => {
    assert.equal(fs.existsSync(outerLink), true);
    assert.equal(fs.existsSync(innerLinkDir), true);
    assert.equal(fs.readFileSync(outsideSentinel, 'utf8'), 'owned by nobody else');
    assert.ok(result.skippedUnsafe >= 2);
  });
  check('only exact stale atomic-write temp names are removed from userData', () => {
    assert.equal(fs.existsSync(staleAtomic), false);
    for (const name of durableNames) assert.equal(fs.readFileSync(path.join(userDataRoot, name, 'keep.txt'), 'utf8'), name);
    for (const name of ['tokens.bin', 'accounts.bin', 'episodes.jsonl', 'store.json']) assert.equal(fs.readFileSync(path.join(userDataRoot, name), 'utf8'), name);
  });
  check('crash reports retain only five newest regular dumps', () => {
    const dumps = fs.readdirSync(crashReportsRoot).filter((name) => name.endsWith('.dmp') && fs.lstatSync(path.join(crashReportsRoot, name)).isFile());
    assert.deepEqual(dumps.sort(), ['dump-3.dmp', 'dump-4.dmp', 'dump-5.dmp', 'dump-6.dmp', 'dump-7.dmp']);
    assert.equal(fs.existsSync(path.join(crashReportsRoot, 'not-a-file.dmp')), true);
  });
  check('old heapsnapshots are removed while fresh snapshots survive', () => {
    assert.equal(fs.existsSync(oldHeap), false);
    assert.equal(fs.existsSync(freshHeap), true);
  });
  check('cleanup result is bounded and reports its work', () => {
    assert.ok(result.removedEntries >= 8);
    assert.ok(result.scannedEntries <= 10_000);
  });
  check('unrelated directory entries cannot starve an owned stale target', () => {
    assert.equal(fs.existsSync(saturatedStale), false);
    assert.ok(saturatedResult.scannedEntries <= 100_000, `scan exceeded hard ceiling: ${saturatedResult.scannedEntries}`);
  });

  check('root scan budget and owned-candidate budget stay independent', () => {
    const validate = (source) => {
      assert.match(source, /const MAX_ROOT_SCAN_ENTRIES = 100_000;/, 'root scan hard ceiling is missing');
      assert.match(source, /if \(!include\(entry\.name\)\) continue;/, 'unrelated root entries consume the owned-candidate budget');
    };
    validate(helperText);
    const mutant = helperText.replace('if (!include(entry.name)) continue;', 'if (false) continue;');
    assert.throws(() => validate(mutant), /unrelated root entries consume/, 'starvation mutation survived');
  });

  check('legacy Context guard roots require exact stale six-character names and clean in bounded passes', () => {
    assert.equal(legacyLargeSurvivedFirstPass, true, 'large legacy tree ignored the per-pass tree ceiling');
    assert.ok(legacyFirstResult.removedEntries <= 10_000, `first pass removed too many entries: ${legacyFirstResult.removedEntries}`);
    assert.ok(legacySecondResult.removedEntries <= 10_000, `second pass removed too many entries: ${legacySecondResult.removedEntries}`);
    for (const dir of legacyExactRoots) assert.equal(fs.existsSync(dir), false, `${path.basename(dir)} survived two cleanup passes`);
    assert.equal(fs.existsSync(legacyFresh), true, 'fresh exact legacy root was removed');
    assert.equal(fs.existsSync(legacyNearMiss), true, 'unknown same-prefix root was removed');
    assert.equal(fs.existsSync(legacyOuterLink), true, 'exact-name reparse root was followed or removed');
    assert.equal(fs.readFileSync(legacyOutsideSentinel, 'utf8'), 'not Apex-owned');
  });

  check('Context guard temp producers pair ownership sidecars with finally cleanup', () => {
    const producers = [
      ['check-context-exact-once.mjs', 'apex-context-effects-', 'root', 'helper'],
      ['check-context-exact-once.mjs', 'apex-context-unavailable-', 'unavailableParent', 'helper'],
      ['check-context-exact-once.mjs', 'apex-context-effect-intent-', 'intentRoot', 'helper'],
      ['check-context-exact-once.mjs', 'apex-context-effect-crash-', 'crashRoot', 'helper'],
      ['check-context-exact-once.mjs', 'apex-context-intent-retry-', 'retryRoot', 'helper'],
      ['check-context-fabric.mjs', 'apex-context-fabric-', 'workDir', 'direct'],
      ['check-context-fabric-integration.mjs', 'apex-context-fabric-integration-', 'workDir', 'direct'],
      ['check-context-model-matrix.mjs', 'apex-context-model-matrix-', 'root', 'direct'],
      ['check-context-receipt-agent-tool.mjs', 'apex-context-receipt-tool-', 'runtimeRoot', 'direct'],
      ['check-context-sidecar-compaction.mjs', 'apex-context-sidecar-pack-', 'root', 'direct'],
    ];
    for (const [name, prefix, variable, mode] of producers) {
      const source = fs.readFileSync(path.join(root, 'scripts', name), 'utf8');
      const escapedVariable = variable.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (mode === 'helper') {
        assert.match(
          source,
          new RegExp(`${escapedVariable}\\s*=\\s*await createOwnedContextTemp\\(['"]${escapedPrefix}['"]\\)`),
          `${name} does not create ${prefix} through the owned helper`,
        );
        assert.match(
          source,
          new RegExp(`finally\\s*\\{[\\s\\S]*?removeOwnedContextTemp\\(${escapedVariable}\\)`),
          `${name} does not clean ${prefix} through finally`,
        );
        continue;
      }
      assert.match(
        source,
        new RegExp(`${escapedVariable}\\s*=\\s*await mkdtemp\\(path\\.join\\(os\\.tmpdir\\(\\), ['"]${escapedPrefix}['"]\\)\\);?[\\s\\S]{0,160}writeApexTransientOwnershipManifest\\(${escapedVariable}\\)`),
        `${name} does not bind ${prefix} to its own ownership sidecar`,
      );
      assert.match(
        source,
        new RegExp(`finally\\s*\\{[\\s\\S]*?rm\\(${escapedVariable},[\\s\\S]{0,240}removeApexTransientOwnershipManifest\\(${escapedVariable}\\)`),
        `${name} does not clean ${prefix} root and sidecar from finally`,
      );
    }
    const exactOnce = fs.readFileSync(path.join(root, 'scripts', 'check-context-exact-once.mjs'), 'utf8');
    assert.match(exactOnce, /async function createOwnedContextTemp[\s\S]*?mkdtemp[\s\S]*?writeApexTransientOwnershipManifest/);
    assert.match(exactOnce, /async function removeOwnedContextTemp[\s\S]*?rm\([\s\S]*?removeApexTransientOwnershipManifest/);
  });

  const main = fs.readFileSync(mainSource, 'utf8');
  check('main owns one shared cleanup adapter and runs it at maintenance plus quit', () => {
    assert.match(main, /import \{ cleanupApexOwnedState \} from '\.\/apexOwnedStateHygiene\.js'/);
    assert.match(main, /function runApexOwnedStateHygiene\(now = Date\.now\(\)\)/);
    assert.ok((main.match(/runApexOwnedStateHygiene\((?:now)?\);/g) || []).length >= 2, 'cleanup must run from maintenance and before-quit');
  });
  check('legacy unsafe recursive temp cleanup is absent', () => {
    assert.doesNotMatch(main, /cab-dxt-preview-[\s\S]{0,500}fs\.statSync\(full\)[\s\S]{0,160}fs\.rmSync\(full, \{ recursive: true/);
    assert.doesNotMatch(main, /const prefixes = \['cab-codex-'[\s\S]{0,700}fs\.statSync\(full\)[\s\S]{0,160}fs\.rmSync\(full, \{ recursive: true/);
  });

  console.log(`check-apex-owned-state-hygiene: PASS ${passed}/13`);
} catch (error) {
  console.error('check-apex-owned-state-hygiene: FAIL');
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
} finally {
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
}
