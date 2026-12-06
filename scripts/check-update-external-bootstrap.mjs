import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs');
const smokeLaunchModulePath = path.join(root, 'scripts', 'lib', 'packaged-smoke-launch-tree.mjs');

function fail(message) {
  console.error(`check-update-external-bootstrap: FAIL: ${message}`);
  process.exit(1);
}

if (process.platform !== 'win32') fail('Windows executable proof requires win32');
if (!fs.existsSync(modulePath)) fail('external bootstrap module is missing');
if (!fs.existsSync(smokeLaunchModulePath)) fail('packaged smoke launch-tree module is missing');
const bootstrapModuleSource = fs.readFileSync(modulePath, 'utf8');
assert.doesNotMatch(bootstrapModuleSource, /-File\s+""\$\{[^}]+\}""/,
  'VBS runtime command must carry one quote pair around each PowerShell path');
assert.doesNotMatch(bootstrapModuleSource, /Get-FileHash/,
  'ordinary shortcut bootstrap must not depend on a PowerShell module absent under Windows Script Host');

function assertBoundedForceReap(source) {
  const start = source.indexOf('function Enter-InstallGate(');
  const end = source.indexOf('\nfunction Start-Apex(', start);
  assert.ok(start >= 0 && end > start, 'bootstrap install gate is missing');
  const gate = source.slice(start, end);
  assert.match(gate, /\$reapDeadline\s*=\s*\(Get-Date\)\.AddSeconds\(5\)/,
    'authorized force-reap needs a separate bounded quiescence deadline');
  assert.match(gate, /do\s*\{[\s\S]*Get-Blockers[\s\S]*Stop-Process[\s\S]*Start-Sleep -Milliseconds 200[\s\S]*\}\s*while\s*\(\(Get-Date\) -lt \$reapDeadline\)/,
    'authorized force-reap must retry blocker discovery and wait for post-kill process exit');
}

assertBoundedForceReap(bootstrapModuleSource);
assert.throws(
  () => assertBoundedForceReap(bootstrapModuleSource.replace('Start-Sleep -Milliseconds 200', '')),
  /retry blocker discovery/,
  'one-pass force-reap mutant must be rejected',
);

function assertSmokeShortcutIsolation() {
  const mainSource = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  const ensureStart = mainSource.indexOf('function ensureExternalUpdateBootstrapAtBoot(');
  const ensureEnd = mainSource.indexOf('\nfunction chromeConnectorDir(', ensureStart);
  const ensureSource = mainSource.slice(ensureStart, ensureEnd);
  const smokeSource = fs.readFileSync(path.join(root, 'scripts', 'smoke-packaged-runtime.mjs'), 'utf8');
  const continuitySource = fs.readFileSync(path.join(root, 'scripts', 'check-dev-crash-restart-continuity.mjs'), 'utf8');
  const publishSource = fs.readFileSync(path.join(root, 'scripts', 'publish-update.mjs'), 'utf8');
  const smokeLaunchSource = fs.readFileSync(smokeLaunchModulePath, 'utf8');
  const identityStart = mainSource.indexOf('const APP_CHANNEL_INFO = loadAppChannelInfo()');
  const identityEnd = mainSource.indexOf('// Single-instance lock', identityStart);
  const identitySource = mainSource.slice(identityStart, identityEnd);
  const createWindowStart = mainSource.indexOf('function createWindow()');
  const createWindowEnd = mainSource.indexOf('\nfunction registerAppWindow(', createWindowStart);
  const createWindowSource = mainSource.slice(createWindowStart, createWindowEnd);
  const nativeRegistrationStart = mainSource.indexOf('function ensureNativeCookieHostRegistration()');
  const nativeRegistrationEnd = mainSource.indexOf('\nfunction consumePendingNativeCookieStages(', nativeRegistrationStart);
  const nativeRegistrationSource = mainSource.slice(nativeRegistrationStart, nativeRegistrationEnd);
  const whenReadyStart = mainSource.indexOf('app.whenReady().then(async () =>');
  const whenReadyEnd = mainSource.indexOf('\n  // Migrate production entry points', whenReadyStart);
  const whenReadySource = mainSource.slice(whenReadyStart, whenReadyEnd);
  assert.match(smokeSource, /APEX_PACKAGED_SMOKE:\s*'1'/,
    'packaged smoke must identify its isolated runtime before the app boots');
  assert.match(ensureSource, /process\.env\.APEX_PACKAGED_SMOKE\s*===\s*'1'/,
    'packaged smoke must not install persistent launchers or real user shortcuts');
  assert.ok(ensureSource.indexOf('process.env.APEX_PACKAGED_SMOKE') < ensureSource.indexOf('installExternalUpdateBootstrap('),
    'smoke isolation must gate bootstrap installation before any persistent write');
  assert.match(continuitySource, /APEX_PACKAGED_SMOKE:\s*'1'/,
    'crash continuity must identify its isolated packaged runtime before the app boots');
  assert.ok(identitySource.includes("process.env.APEX_PACKAGED_SMOKE === '1'")
    && identitySource.includes('release[\\\\/]staged'),
    'staged packaged tests must have a path-bound non-production identity');
  assert.match(identitySource, /app\.setName\(\s*IS_PACKAGED_TEST_RUNTIME\s*\?\s*'CAB Runtime Probe'\s*:\s*APP_CHANNEL_INFO\.packageName\s*\)/,
    'staged packaged tests must use a fully neutral Windows app name');
  const appUserModelIdCalls = identitySource.match(/app\.setAppUserModelId\(/g) || [];
  assert.equal(appUserModelIdCalls.length, 1,
    'Apex must set exactly one explicit Windows app identity');
  assert.match(identitySource, /app\.setAppUserModelId\(IS_PACKAGED_TEST_RUNTIME\s*\?\s*'io\.github\.nahldi\.apex\.runtimeprobe'\s*:\s*APP_CHANNEL_INFO\.appUserModelId\s*\)/,
    'staged packaged tests must claim a fully neutral Windows app identity');
  assert.match(identitySource, /if\s*\(!IS_PACKAGED_TEST_RUNTIME\)[\s\S]*setAsDefaultProtocolClient/,
    'staged packaged tests must not register production URL handlers');
  assert.match(createWindowSource, /const testBackground\s*=\s*process\.env\.APEX_TEST_BACKGROUND\s*===\s*'1'\s*\|\|\s*IS_PACKAGED_TEST_RUNTIME/,
    'every staged packaged test must keep the main window hidden');
  assert.match(createWindowSource, /skipTaskbar:\s*IS_PACKAGED_TEST_RUNTIME/,
    'every staged packaged test must stay out of the Windows taskbar');
  assert.match(nativeRegistrationSource, /IS_PACKAGED_TEST_RUNTIME/,
    'packaged smoke must reject persistent Chrome native-host registration at the registration seam');
  assert.match(nativeRegistrationSource, /APP_CHANNEL_INFO\.channel\s*!==\s*'prod'/,
    'packaged Dev must not replace the installed production Chrome native-host registration');
  assert.match(whenReadySource, /app\.isPackaged\s*&&\s*!IS_PACKAGED_TEST_RUNTIME/,
    'packaged smoke boot must skip persistent Chrome native-host registration');
  const launchSnapshot = publishSource.indexOf('persistentLaunchSurfaceBeforePackagedTests = snapshotPersistentLaunchSurface()');
  const continuityLaunch = publishSource.indexOf('check-dev-crash-restart-continuity.mjs');
  const packagedSmokeLaunch = publishSource.indexOf('smoke-packaged-runtime.mjs');
  const launchAssertion = publishSource.indexOf('assertPersistentLaunchSurfaceStable(persistentLaunchSurfaceBeforePackagedTests)');
  assert.ok(launchSnapshot >= 0 && launchSnapshot < continuityLaunch,
    'publisher must snapshot real shortcuts and launcher state before crash continuity');
  assert.match(publishSource, /PERSISTENT_LAUNCH_SURFACE_SETTLE_MS\s*=\s*25_000/,
    'publisher must allow delayed Windows shortcut retargeting to settle');
  const settleWait = publishSource.indexOf('await assertPersistentLaunchSurfaceStable(persistentLaunchSurfaceBeforePackagedTests)');
  assert.ok(launchAssertion > packagedSmokeLaunch,
    'publisher must reject any packaged test that mutates real shortcuts or launcher state');
  assert.ok(settleWait > packagedSmokeLaunch && settleWait < launchAssertion,
    'publisher must inspect shortcuts only after the delayed Windows shell settle window');
  assert.match(publishSource, /setTimeout\(resolve, 1_000\)[\s\S]*snapshotPersistentLaunchSurface\(\)/,
    'publisher must poll the persistent launch surface throughout the bounded Windows settle window');
  assert.match(publishSource, /changedPath[\s\S]*before:[\s\S]*after:/,
    'publisher mutation failures must name the changed persistent launch entry');
  assert.match(smokeLaunchSource, /const SMOKE_EXECUTABLE = 'CabRuntimeProbe\.exe'/,
    'disposable launch tree must use a fully neutral executable name');
  assert.match(smokeLaunchSource, /ProductName:\s*'CAB Runtime Probe'/,
    'disposable launch tree must neutralize the copied executable product metadata');
  assert.match(smokeLaunchSource, /neutralizePackagedSmokeExecutableIdentity\(receipt\.executablePath\)/,
    'disposable launch tree must rewrite and verify the copied executable metadata');
  assert.match(bootstrapModuleSource, /const wscriptPath = assertPlainFile\(path\.join\(systemRoot, 'System32', 'wscript\.exe'\)/,
    'persistent shortcuts must use the verified absolute Windows Script Host path');
  assert.match(bootstrapModuleSource, /IsPathRooted\(\$saved\.TargetPath\)/,
    'shortcut creation must reject a location-relative target before promotion');
  assert.match(publishSource, /packagedSmokeLaunch\s*=\s*createPackagedSmokeLaunchTree\([\s\S]*const packagedExe\s*=\s*packagedSmokeLaunch\.executablePath/,
    'publisher must launch both packaged probes from the disposable tree receipt');
  assert.match(publishSource, /sourceExecutableName:\s*'Apex\.exe'/,
    'publisher must bind the disposable probe to the production artifact executable name');
  assert.match(publishSource, /`--smoke-launch-root=\$\{packagedSmokeLaunch\.launchRoot\}`/,
    'crash continuity must bind its executable to the exact disposable smoke root');
  assert.match(publishSource, /removePackagedSmokeLaunchTree\(packagedSmokeLaunch\)/,
    'publisher must remove its disposable smoke launch tree');
  assert.match(publishSource, /readNativeCookieHostRegistry[\s\S]*snapshotPersistentLaunchSurface/,
    'publisher launch-surface snapshot must include Chrome native-host registry state');
  assert.match(continuitySource, /smoke-launch-root[\s\S]*CabRuntimeProbe\.exe/,
    'crash continuity must accept only the exact neutral executable under its bound root');
}

assertSmokeShortcutIsolation();

const {
  installExternalUpdateBootstrap,
  writeExternalUpdateTransaction,
  writeExternalUpdateTransactionResponsive,
} = await import(`${new URL(`file:///${modulePath.replaceAll('\\', '/')}`).href}?t=${Date.now()}`);
const {
  createPackagedSmokeLaunchTree,
  prunePackagedSmokeLaunchTrees,
  readPackagedSmokeExecutableIdentity,
  removePackagedSmokeLaunchTree,
} = await import(`${new URL(`file:///${smokeLaunchModulePath.replaceAll('\\', '/')}`).href}?t=${Date.now()}`);
const retentionLoaded = await bundleImport('electron/updateArtifactRetention.ts');
const retention = retentionLoaded.module;

function writeTree(dir, marker) {
  fs.mkdirSync(path.join(dir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'locales'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Apex.exe'), `exe-${marker}`);
  fs.writeFileSync(path.join(dir, 'resources', 'app.asar'), `asar-${marker}`);
  fs.writeFileSync(path.join(dir, 'resources', 'channel.json'), JSON.stringify({ marker }));
  fs.writeFileSync(path.join(dir, 'locales', 'en-US.pak'), `locale-${marker}`);
}

function marker(dir) {
  return fs.readFileSync(path.join(dir, 'resources', 'app.asar'), 'utf8');
}

function rejectedTransactions(dir) {
  return fs.readdirSync(dir).filter((name) => /^bootstrap-rejected-.*\.json$/i.test(name));
}

function runBootstrap(receipt, throughOrdinaryVbs = false) {
  fs.rmSync(receipt.receiptPath, { force: true });
  let executable = 'powershell.exe';
  let args = [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', receipt.scriptPath, '-ConfigPath', receipt.configPath,
  ];
  if (throughOrdinaryVbs) {
    const ordinarySource = fs.readFileSync(receipt.vbsPath, 'utf8');
    assert.match(ordinarySource, /sh\.Run ".+", 0, False/,
      'ordinary shortcut VBS must use the generated hidden fire-and-forget command');
    const waitSource = ordinarySource.replace(
      /sh\.Run (".+"), 0, False/,
      'exitCode = sh.Run($1, 0, True)\r\nWScript.Quit exitCode',
    );
    const waitPath = `${receipt.vbsPath}.guard-wait.vbs`;
    fs.writeFileSync(waitPath, waitSource, 'utf8');
    executable = 'cscript.exe';
    args = ['//nologo', waitPath];
  }
  const result = spawnSync(executable, args, { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  if (result.status !== 0) {
    fail(`bootstrap exited ${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
  }
  if (throughOrdinaryVbs && (!fs.existsSync(receipt.receiptPath) || fs.existsSync(receipt.transactionPath))) {
    fail('ordinary VBS launch did not durably settle its transaction');
  }
}

function runInjectedPromotionFailure({ bootstrap, updatesDir, inject, label }) {
  const originalScript = fs.readFileSync(bootstrap.scriptPath, 'utf8');
  const promoteLine = '  Move-Item -LiteralPath $candidate -Destination $installDir';
  assert.equal(originalScript.split(promoteLine).length, 2,
    'bootstrap must contain exactly one candidate promotion boundary');
  const injectedScript = originalScript.replace(promoteLine, inject);
  const scriptPath = path.join(path.dirname(bootstrap.scriptPath), `${label}.ps1`);
  fs.writeFileSync(scriptPath, injectedScript, 'utf8');
  const config = JSON.parse(fs.readFileSync(bootstrap.configPath, 'utf8'));
  config.scriptSha256 = crypto.createHash('sha256').update(injectedScript, 'utf8').digest('hex');
  const configPath = path.join(path.dirname(bootstrap.configPath), `${label}.json`);
  fs.writeFileSync(configPath, JSON.stringify(config), 'utf8');
  const result = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', scriptPath, '-ConfigPath', configPath,
  ], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  const receiptPath = path.join(updatesDir, 'bootstrap-receipt.json');
  const receipt = fs.existsSync(receiptPath)
    ? JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
    : null;
  return { result, receipt };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-update-bootstrap-'));
try {
  const updatesDir = path.join(tmp, 'userData', 'updates');
  const launcherRoot = path.join(tmp, 'localAppData', 'ApexBootstrap', 'prod');
  const installDir = path.join(tmp, 'release', 'prod', 'Apex-win32-x64');
  const sourceDir = path.join(updatesDir, 'staged-prod-fixture', 'package', 'Apex-win32-x64');
  const backupDir = path.join(updatesDir, 'rollback');
  fs.mkdirSync(updatesDir, { recursive: true });

                                                                               
                                                  
  const reverseInstall = path.join(tmp, 'overlap-reverse', 'install');
  const reverseUpdates = path.join(reverseInstall, 'updates');
  const reverseSource = path.join(reverseUpdates, 'staged-prod-reverse', 'package');
  const reverseBackup = path.join(reverseUpdates, 'rollback');
  const reverseLauncher = path.join(tmp, 'overlap-reverse-launcher');
  writeTree(reverseInstall, 'reverse-live');
  writeTree(reverseSource, 'reverse-new');
  writeTree(reverseBackup, 'reverse-live');
  const reverseSentinel = path.join(reverseInstall, 'overlap-sentinel.txt');
  fs.writeFileSync(reverseSentinel, 'reverse-must-survive');
  assert.throws(() => installExternalUpdateBootstrap({
    launcherRoot: reverseLauncher,
    installDir: reverseInstall,
    updatesDir: reverseUpdates,
    executableName: 'Apex.exe',
    displayName: 'Apex',
    channel: 'prod',
    launchExecutable: false,
  }), /overlap/i, 'config writer must reject updates nested inside install');
  assert.equal(fs.existsSync(reverseLauncher), false,
    'overlap rejection must happen before launcher-root creation');
  await assert.rejects(writeExternalUpdateTransactionResponsive({
    updatesDir: reverseUpdates,
    sourceDir: reverseSource,
    installDir: reverseInstall,
    backupDir: reverseBackup,
    executableName: 'Apex.exe',
    channel: 'prod',
    mode: 'update',
  }), /overlap/i, 'responsive transaction writer must reject updates nested inside install');
  assert.equal(fs.readFileSync(reverseSentinel, 'utf8'), 'reverse-must-survive');
  assert.equal(fs.existsSync(path.join(reverseUpdates, 'bootstrap-transaction.json')), false);

  const forwardUpdates = path.join(tmp, 'overlap-forward', 'updates');
  const forwardInstall = path.join(forwardUpdates, 'live-install');
  const forwardSource = path.join(forwardUpdates, 'staged-prod-forward', 'package');
  const forwardBackup = path.join(forwardUpdates, 'rollback');
  writeTree(forwardInstall, 'forward-live');
  writeTree(forwardSource, 'forward-new');
  writeTree(forwardBackup, 'forward-live');
  const forwardSentinel = path.join(forwardInstall, 'overlap-sentinel.txt');
  fs.writeFileSync(forwardSentinel, 'forward-must-survive');
  assert.throws(() => writeExternalUpdateTransaction({
    updatesDir: forwardUpdates,
    sourceDir: forwardSource,
    installDir: forwardInstall,
    backupDir: forwardBackup,
    executableName: 'Apex.exe',
    channel: 'prod',
    mode: 'update',
  }), /overlap/i, 'transaction writer must reject install nested inside updates');
  assert.equal(fs.readFileSync(forwardSentinel, 'utf8'), 'forward-must-survive');
  assert.equal(fs.existsSync(path.join(forwardUpdates, 'bootstrap-transaction.json')), false);

  const exactRoot = path.join(tmp, 'overlap-exact');
  const exactSource = path.join(exactRoot, 'staged-prod-exact', 'package');
  const exactBackup = path.join(exactRoot, 'rollback');
  writeTree(exactRoot, 'exact-live');
  writeTree(exactSource, 'exact-new');
  writeTree(exactBackup, 'exact-live');
  const exactSentinel = path.join(exactRoot, 'overlap-sentinel.txt');
  fs.writeFileSync(exactSentinel, 'exact-must-survive');
  assert.throws(() => writeExternalUpdateTransaction({
    updatesDir: exactRoot,
    sourceDir: exactSource,
    installDir: exactRoot,
    backupDir: exactBackup,
    executableName: 'Apex.exe',
    channel: 'prod',
    mode: 'update',
  }), /overlap/i, 'transaction writer must reject exact install/update alias');
  assert.equal(fs.readFileSync(exactSentinel, 'utf8'), 'exact-must-survive');
  assert.equal(fs.existsSync(path.join(exactRoot, 'bootstrap-transaction.json')), false);

                                                                                
  const smokeArtifact = path.join(tmp, 'smoke-artifact');
  const smokeLaunchRoot = path.join(tmp, 'smoke-launch');
  writeTree(smokeArtifact, 'identity-source');
  const fixtureExecutable = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'notepad.exe');
  assert.equal(fs.existsSync(fixtureExecutable), true, 'Windows version-resource fixture is missing');
  fs.copyFileSync(fixtureExecutable, path.join(smokeArtifact, 'Apex.exe'));
  const sourceExeBefore = fs.readFileSync(path.join(smokeArtifact, 'Apex.exe'));
  const sourceAsarBefore = fs.readFileSync(path.join(smokeArtifact, 'resources', 'app.asar'));
  const smokeLaunch = createPackagedSmokeLaunchTree({ artifactPath: smokeArtifact, launchRoot: smokeLaunchRoot });
  assert.equal(path.basename(smokeLaunch.executablePath), 'CabRuntimeProbe.exe');
  assert.equal(fs.existsSync(path.join(smokeLaunchRoot, 'Apex.exe')), false,
    'disposable smoke tree must never expose an Apex.exe image');
  assert.deepEqual(readPackagedSmokeExecutableIdentity(smokeLaunch.executablePath), {
    CompanyName: 'CAB Runtime Probe',
    FileDescription: 'CAB Runtime Probe',
    InternalName: 'CabRuntimeProbe',
    OriginalFilename: 'CabRuntimeProbe.exe',
    ProductName: 'CAB Runtime Probe',
  });
  assert.equal(fs.readFileSync(smokeLaunch.executablePath).equals(sourceExeBefore), false,
    'smoke executable bytes must carry neutral metadata instead of the Apex product identity');
  assert.equal(fs.readFileSync(path.join(smokeLaunchRoot, 'resources', 'app.asar')).equals(sourceAsarBefore), true);
  fs.writeFileSync(smokeLaunch.executablePath, 'mutated-smoke-copy');
  assert.equal(fs.readFileSync(path.join(smokeArtifact, 'Apex.exe')).equals(sourceExeBefore), true,
    'smoke executable must be a copy, never a hardlink to the signed artifact');
  removePackagedSmokeLaunchTree(smokeLaunch);
  assert.equal(fs.existsSync(smokeLaunchRoot), false, 'smoke launch tree cleanup must be exact');
  const staleLaunchParent = path.join(tmp, 'stale-smoke-launches');
  const staleLaunch = createPackagedSmokeLaunchTree({
    artifactPath: smokeArtifact,
    launchRoot: path.join(staleLaunchParent, 'old-transaction'),
  });
  assert.equal(fs.existsSync(staleLaunch.executablePath), true);
  assert.deepEqual(prunePackagedSmokeLaunchTrees(staleLaunchParent), { removed: 1, skipped: 0 });
  assert.equal(fs.existsSync(staleLaunchParent), false, 'stale owned smoke trees must not accumulate');
  const outsideSmokeRoot = path.join(tmp, 'outside-smoke-sentinel');
  const redirectedSmokeParent = path.join(tmp, 'redirected-smoke-parent');
  fs.mkdirSync(outsideSmokeRoot);
  fs.writeFileSync(path.join(outsideSmokeRoot, 'sentinel.txt'), 'outside-must-survive');
  fs.symlinkSync(outsideSmokeRoot, redirectedSmokeParent, 'junction');
  assert.throws(
    () => createPackagedSmokeLaunchTree({
      artifactPath: smokeArtifact,
      launchRoot: path.join(redirectedSmokeParent, 'escaped-launch'),
    }),
    /canonical|reparse|plain directory/,
    'smoke launch creation must reject a parent redirected through a junction',
  );
  assert.equal(fs.readFileSync(path.join(outsideSmokeRoot, 'sentinel.txt'), 'utf8'), 'outside-must-survive');
  assert.equal(fs.existsSync(path.join(outsideSmokeRoot, 'escaped-launch')), false,
    'rejected smoke creation must not write through a junction');
  const writeDeepSmokeArtifact = (name, directoryCount) => {
    const artifact = path.join(tmp, name);
    fs.mkdirSync(artifact);
    fs.copyFileSync(fixtureExecutable, path.join(artifact, 'Apex.exe'));
    let cursor = artifact;
    for (let depth = 0; depth < directoryCount; depth += 1) {
      cursor = path.join(cursor, `d${depth}`);
      fs.mkdirSync(cursor);
    }
    fs.writeFileSync(path.join(cursor, 'bottom.txt'), 'depth-boundary');
    return artifact;
  };
  const boundarySmokeArtifact = writeDeepSmokeArtifact('boundary-smoke-artifact', 63);
  const boundarySmokeLaunch = createPackagedSmokeLaunchTree({
    artifactPath: boundarySmokeArtifact,
    launchRoot: path.join(tmp, 'boundary-smoke-launch'),
  });
  removePackagedSmokeLaunchTree(boundarySmokeLaunch);
  assert.equal(fs.existsSync(boundarySmokeLaunch.launchRoot), false,
    'deepest accepted smoke source must still clean exactly');
  const deepSmokeArtifact = writeDeepSmokeArtifact('deep-smoke-artifact', 64);
  const deepSmokeLaunch = path.join(tmp, 'deep-smoke-launch');
  assert.throws(
    () => createPackagedSmokeLaunchTree({ artifactPath: deepSmokeArtifact, launchRoot: deepSmokeLaunch }),
    /depth bound/,
    'over-depth smoke source must fail closed',
  );
  assert.equal(fs.existsSync(deepSmokeLaunch), false,
    'every smoke create failure must remove its exact owned launch root');
  assert.deepEqual(
    [...retention.stagedRootsToPreserve(updatesDir, [sourceDir, path.join(updatesDir, 'staged-second', 'package')])].sort(),
    [path.join(updatesDir, 'staged-prod-fixture'), path.join(updatesDir, 'staged-second')]
      .map((entry) => process.platform === 'win32' ? entry.toLowerCase() : entry)
      .sort(),
    'nested state and transaction paths must retain their exact top-level staged owners across boot cleanup',
  );
  assert.equal(
    retention.ownedStagedRoot(updatesDir, path.join(updatesDir, 'staged-direct')),
    path.join(updatesDir, 'staged-direct'),
    'a direct top-level staged package root must survive the same cleanup contract',
  );
  assert.equal(retention.ownedStagedRoot(updatesDir, path.join(updatesDir, 'staged')), null);
  assert.equal(retention.ownedStagedRoot(updatesDir, path.join(updatesDir, 'staged-escape', '..', 'rollback')), null);
  assert.equal(retention.ownedStagedRoot(updatesDir, path.join(tmp, 'outside', 'staged-escape', 'package')), null);
  writeTree(installDir, 'old');
  writeTree(sourceDir, 'new');
  writeTree(backupDir, 'old');

  const bootstrap = installExternalUpdateBootstrap({
    launcherRoot,
    installDir,
    updatesDir,
    executableName: 'Apex.exe',
    displayName: 'Apex',
    channel: 'prod',
    launchExecutable: false,
  });
  assert.ok(fs.existsSync(bootstrap.scriptPath), 'content-addressed external script must exist');
  assert.ok(fs.existsSync(bootstrap.vbsPath), 'no-console VBS launcher must exist');
  assert.ok(!bootstrap.scriptPath.startsWith(installDir + path.sep), 'bootstrap must live outside mutable install');

                                                                            
                                                          
  const runtimeOverlapInstall = path.join(tmp, 'runtime-overlap-install');
  const runtimeOverlapUpdates = path.join(runtimeOverlapInstall, 'updates');
  const runtimeOverlapPrevious = `${runtimeOverlapInstall}.apex-previous`;
  writeTree(runtimeOverlapInstall, 'runtime-overlap-live');
  fs.mkdirSync(runtimeOverlapUpdates, { recursive: true });
  writeTree(runtimeOverlapPrevious, 'runtime-overlap-previous');
  const runtimeOverlapConfig = {
    ...JSON.parse(fs.readFileSync(bootstrap.configPath, 'utf8')),
    installDir: runtimeOverlapInstall,
    updatesDir: runtimeOverlapUpdates,
    launchExecutable: false,
  };
  const runtimeOverlapConfigPath = path.join(tmp, 'runtime-overlap-config.json');
  fs.writeFileSync(runtimeOverlapConfigPath, JSON.stringify(runtimeOverlapConfig));
  const runtimeOverlapResult = spawnSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden',
    '-File', bootstrap.scriptPath, '-ConfigPath', runtimeOverlapConfigPath,
  ], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  assert.notEqual(runtimeOverlapResult.status, 0,
    'bootstrap runtime must reject updates nested inside install');
  assert.equal(marker(runtimeOverlapInstall), 'asar-runtime-overlap-live');
  assert.equal(marker(runtimeOverlapPrevious), 'asar-runtime-overlap-previous',
    'runtime overlap rejection must preserve the recovery sibling');

  const runPromotionFailureCase = (name, corruptPrevious) => {
    const caseRoot = path.join(tmp, name);
    const caseInstall = path.join(caseRoot, 'install');
    const caseUpdates = path.join(caseRoot, 'updates');
    const caseSource = path.join(caseUpdates, `staged-prod-${name}`, 'package');
    const caseBackup = path.join(caseUpdates, 'rollback');
    const caseLauncher = path.join(caseRoot, 'bootstrap');
    fs.mkdirSync(caseUpdates, { recursive: true });
    writeTree(caseInstall, `${name}-old`);
    writeTree(caseSource, `${name}-new`);
    writeTree(caseBackup, `${name}-old`);
    const caseBootstrap = installExternalUpdateBootstrap({
      launcherRoot: caseLauncher,
      installDir: caseInstall,
      updatesDir: caseUpdates,
      executableName: 'Apex.exe',
      displayName: 'Apex',
      channel: 'prod',
      launchExecutable: false,
    });
    writeExternalUpdateTransaction({
      updatesDir: caseUpdates,
      sourceDir: caseSource,
      installDir: caseInstall,
      backupDir: caseBackup,
      executableName: 'Apex.exe',
      channel: 'prod',
      mode: 'update',
    });
    const inject = corruptPrevious
      ? "  Set-Content -LiteralPath (Join-Path $previous 'resources\\app.asar') -Value 'guard-corrupt-previous'\n  throw 'injected second rename failure'"
      : "  throw 'injected second rename failure'";
    return {
      caseInstall,
      caseUpdates,
      ...runInjectedPromotionFailure({
        bootstrap: caseBootstrap,
        updatesDir: caseUpdates,
        inject,
        label: `${name}-injected`,
      }),
    };
  };

                                                                                
                                         
  const recoverablePromotion = runPromotionFailureCase('promote-failure-recoverable', false);
  assert.equal(recoverablePromotion.result.status, 0,
    recoverablePromotion.result.stderr || recoverablePromotion.result.stdout);
  assert.equal(marker(recoverablePromotion.caseInstall), 'asar-promote-failure-recoverable-old');
  assert.equal(recoverablePromotion.receipt?.outcome, 'restored-previous-after-error');
  assert.equal(fs.existsSync(`${recoverablePromotion.caseInstall}.apex-previous`), false);
  assert.equal(fs.existsSync(path.join(recoverablePromotion.caseUpdates, 'bootstrap-transaction.json')), false,
    'verified same-run restore must disarm the failed transaction');

                                                                              
                                                                           
  const blockedPromotion = runPromotionFailureCase('promote-failure-blocked', true);
  assert.equal(blockedPromotion.result.status, 2,
    'failed previous-tree verification must leave a nonzero recovery-pending receipt');
  assert.equal(blockedPromotion.receipt?.outcome, 'recovery-pending');
  assert.equal(fs.existsSync(path.join(blockedPromotion.caseUpdates, 'bootstrap-transaction.json')), true,
    'failed restore must leave the durable transaction armed');
  assert.equal(fs.existsSync(`${blockedPromotion.caseInstall}.apex-previous`), true,
    'failed restore must preserve previous bytes for later recovery');
  assert.equal(rejectedTransactions(blockedPromotion.caseUpdates).length, 0,
    'validated in-progress transaction must never be quarantined as rejected');

                                                                               
  const directSource = path.join(updatesDir, 'staged-prod-direct', 'package');
  writeTree(directSource, 'direct-shape');
  const directTxn = writeExternalUpdateTransaction({ updatesDir, sourceDir: directSource, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  assert.equal(directTxn.sourceDir, directSource);
  fs.rmSync(path.join(updatesDir, 'bootstrap-transaction.json'), { force: true });
  fs.rmSync(path.join(updatesDir, 'staged-prod-direct'), { recursive: true, force: true });

                                                                                      
  writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  runBootstrap(bootstrap, true);
  const firstReceipt = fs.existsSync(path.join(updatesDir, 'bootstrap-receipt.json'))
    ? fs.readFileSync(path.join(updatesDir, 'bootstrap-receipt.json'), 'utf8') : 'missing receipt';
  assert.equal(marker(installDir), 'asar-new', firstReceipt);
  assert.equal(fs.existsSync(`${installDir}.apex-previous`), false, 'verified rollback slot makes sibling retention redundant after commit');
  assert.equal(marker(sourceDir), 'asar-new', 'verified source must remain intact');
  let receipt = JSON.parse(fs.readFileSync(path.join(updatesDir, 'bootstrap-receipt.json'), 'utf8'));
  assert.equal(receipt.outcome, 'promoted');

                                 
  fs.rmSync(installDir, { recursive: true, force: true });
  fs.cpSync(backupDir, installDir, { recursive: true });
  fs.rmSync(`${installDir}.apex-failed`, { recursive: true, force: true });

                                                                                                   
  writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  fs.cpSync(sourceDir, `${installDir}.apex-next`, { recursive: true, force: true });
  fs.renameSync(installDir, `${installDir}.apex-previous`);
  runBootstrap(bootstrap);
  assert.equal(marker(installDir), 'asar-old');
  receipt = JSON.parse(fs.readFileSync(path.join(updatesDir, 'bootstrap-receipt.json'), 'utf8'));
  assert.equal(receipt.outcome, 'restored-previous');

                                                                                         
  fs.rmSync(sourceDir, { recursive: true, force: true });
  writeTree(sourceDir, 'newer');
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(installDir, backupDir, { recursive: true });
  writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  fs.cpSync(sourceDir, `${installDir}.apex-next`, { recursive: true, force: true });
  fs.renameSync(installDir, `${installDir}.apex-previous`);
  fs.renameSync(`${installDir}.apex-next`, installDir);
  fs.writeFileSync(path.join(installDir, 'resources', 'app.asar'), 'truncated');
  runBootstrap(bootstrap, true);
  assert.equal(marker(installDir), 'asar-old');
  receipt = JSON.parse(fs.readFileSync(path.join(updatesDir, 'bootstrap-receipt.json'), 'utf8'));
  assert.equal(receipt.outcome, 'restored-previous');
  assert.equal(fs.existsSync(`${installDir}.apex-failed`), false, 'failed sibling must be removed after verified restore');

                                                                                           
  fs.rmSync(sourceDir, { recursive: true, force: true });
  writeTree(sourceDir, 'final');
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(installDir, backupDir, { recursive: true });
  writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  fs.mkdirSync(`${installDir}.apex-next`, { recursive: true });
  fs.writeFileSync(path.join(`${installDir}.apex-next`, 'partial.bin'), 'partial');
  runBootstrap(bootstrap);
  assert.equal(marker(installDir), 'asar-final');
  assert.equal(fs.existsSync(path.join(installDir, 'partial.bin')), false);

                                                                                    
  fs.rmSync(sourceDir, { recursive: true, force: true });
  writeTree(sourceDir, 'metadata-new');
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(installDir, backupDir, { recursive: true });
  fs.writeFileSync(path.join(updatesDir, 'state.json'), JSON.stringify({ staged: true }));
  writeExternalUpdateTransaction({
    updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update',
    rollbackState: { toBuildId: 'metadata-new' }, clearStagedState: true,
  });
  fs.cpSync(sourceDir, `${installDir}.apex-next`, { recursive: true, force: true });
  fs.rmSync(`${installDir}.apex-previous`, { recursive: true, force: true });
  fs.renameSync(installDir, `${installDir}.apex-previous`);
  fs.renameSync(`${installDir}.apex-next`, installDir);
  runBootstrap(bootstrap);
  assert.equal(marker(installDir), 'asar-metadata-new');
  assert.equal(JSON.parse(fs.readFileSync(path.join(updatesDir, 'rollback.json'), 'utf8')).toBuildId, 'metadata-new');
  assert.equal(fs.existsSync(path.join(updatesDir, 'state.json')), false, 'recovered promotion must clear staged state');

                                                                           
                                                                             
                                                                        
  fs.rmSync(sourceDir, { recursive: true, force: true });
  writeTree(sourceDir, 'legacy-first-hop-new');
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(installDir, backupDir, { recursive: true });
  writeExternalUpdateTransaction({
    updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update',
    rollbackState: { toBuildId: 'legacy-first-hop-new' }, clearStagedState: true,
  });
  fs.rmSync(installDir, { recursive: true, force: true });
  fs.cpSync(sourceDir, installDir, { recursive: true });
  fs.rmSync(path.dirname(path.dirname(sourceDir)), { recursive: true, force: true });
  runBootstrap(bootstrap);
  assert.equal(marker(installDir), 'asar-legacy-first-hop-new');
  assert.equal(JSON.parse(fs.readFileSync(path.join(updatesDir, 'rollback.json'), 'utf8')).toBuildId, 'legacy-first-hop-new');
  assert.equal(fs.existsSync(path.join(updatesDir, 'bootstrap-transaction.json')), false,
    'matching new live install must finalize even after the old janitor removed the source');

                                                                                   
  fs.writeFileSync(path.join(updatesDir, 'bootstrap-transaction.json'), '{malformed');
  runBootstrap(bootstrap);
  receipt = JSON.parse(fs.readFileSync(path.join(updatesDir, 'bootstrap-receipt.json'), 'utf8'));
  assert.equal(receipt.outcome, 'rejected-live-retained');
  assert.equal(marker(installDir), 'asar-legacy-first-hop-new');
  assert.equal(fs.existsSync(path.join(updatesDir, 'bootstrap-transaction.json')), false,
    'malformed transaction must be disarmed after rejection');
  assert.ok(rejectedTransactions(updatesDir).length >= 1,
    'malformed transaction evidence must move to rejected quarantine');

                                                                                
  writeTree(`${installDir}.apex-failed`, 'scratch-failed');
  writeTree(`${installDir}.apex-next`, 'scratch-next');
  writeTree(`${installDir}.apex-previous`, 'scratch-previous');
  runBootstrap(bootstrap);
  assert.equal(fs.existsSync(`${installDir}.apex-failed`), false);
  assert.equal(fs.existsSync(`${installDir}.apex-next`), false);
  assert.equal(fs.existsSync(`${installDir}.apex-previous`), false, 'persistent recovery lives only in the verified AppData rollback slot');

                                                           
  fs.rmSync(sourceDir, { recursive: true, force: true });
  writeTree(sourceDir, 'escape-source');
  fs.rmSync(backupDir, { recursive: true, force: true });
  fs.cpSync(installDir, backupDir, { recursive: true });
  const outsideInstall = path.join(tmp, 'outside-install');
  writeTree(outsideInstall, 'outside');
  const txnPath = path.join(updatesDir, 'bootstrap-transaction.json');
  const rejectedBeforeEscape = rejectedTransactions(updatesDir).length;
  const malicious = writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  malicious.installDir = outsideInstall;
  fs.writeFileSync(txnPath, JSON.stringify(malicious));
  runBootstrap(bootstrap);
  assert.equal(marker(outsideInstall), 'asar-outside');
  assert.equal(marker(installDir), 'asar-legacy-first-hop-new');
  assert.equal(fs.existsSync(txnPath), false, 'rejected transaction must not remain armed');
  assert.equal(rejectedTransactions(updatesDir).length, rejectedBeforeEscape + 1,
    'rejected transaction must move to quarantine for inspection');

                                                                                 
  const rejectedBeforeReparse = rejectedTransactions(updatesDir).length;
  writeExternalUpdateTransaction({ updatesDir, sourceDir, installDir, backupDir, executableName: 'Apex.exe', channel: 'prod', mode: 'update' });
  const outside = path.join(tmp, 'outside');
  writeTree(outside, 'outside-junction');
  fs.symlinkSync(outside, `${installDir}.apex-next`, 'junction');
  runBootstrap(bootstrap);
  assert.equal(marker(installDir), 'asar-legacy-first-hop-new');
  assert.equal(marker(outside), 'asar-outside-junction');
  assert.equal(fs.existsSync(txnPath), false, 'unsafe reparse transaction must not remain armed');
  assert.equal(rejectedTransactions(updatesDir).length, rejectedBeforeReparse + 1,
    'unsafe reparse transaction evidence must move to quarantine');
  fs.rmSync(`${installDir}.apex-next`, { force: true });

                                                                                   
  const responsiveSource = path.join(updatesDir, 'staged-prod-responsive', 'package');
  const responsiveBackup = path.join(updatesDir, 'rollback');
  fs.rmSync(responsiveSource, { recursive: true, force: true });
  writeTree(responsiveSource, 'responsive-new');
  fs.writeFileSync(path.join(responsiveSource, 'payload.bin'), Buffer.alloc(32 * 1024 * 1024, 0x31));
  fs.writeFileSync(path.join(installDir, 'payload.bin'), Buffer.alloc(32 * 1024 * 1024, 0x30));
  fs.rmSync(responsiveBackup, { recursive: true, force: true });
  fs.cpSync(installDir, responsiveBackup, { recursive: true });
  let ticks = 0;
  let lastTick = Date.now();
  let maxGap = 0;
  const heartbeat = setInterval(() => {
    const now = Date.now();
    maxGap = Math.max(maxGap, now - lastTick);
    lastTick = now;
    ticks += 1;
  }, 10);
  await writeExternalUpdateTransactionResponsive({
    updatesDir, sourceDir: responsiveSource, installDir, backupDir: responsiveBackup,
    executableName: 'Apex.exe', channel: 'prod', mode: 'update',
  });
  clearInterval(heartbeat);
  assert.ok(ticks >= 2, `responsive manifest heartbeat ran only ${ticks} times`);
  assert.ok(maxGap < 150, `responsive manifest blocked event loop for ${maxGap}ms`);
  fs.rmSync(txnPath, { force: true });

                                                                                  
  const firstHopRoot = path.join(tmp, 'first-hop');
  const firstHopInstall = path.join(firstHopRoot, 'release', 'prod', 'Apex-win32-x64');
  const firstHopArtifact = path.join(firstHopRoot, 'published', 'Apex-win32-x64');
  const firstHopUpdates = path.join(firstHopRoot, 'userData', 'updates');
  const firstHopLauncher = path.join(firstHopRoot, 'bootstrap');
  const firstHopDesktop = path.join(firstHopRoot, 'Desktop');
  const firstHopStart = path.join(firstHopRoot, 'StartMenu');
  for (const dir of [firstHopDesktop, firstHopStart, firstHopUpdates]) fs.mkdirSync(dir, { recursive: true });
  writeTree(firstHopInstall, 'b74fcb-live');
  writeTree(firstHopArtifact, 'next-release');
  fs.writeFileSync(path.join(firstHopInstall, 'resources', 'channel.json'), JSON.stringify({ channel: 'prod', buildId: 'prod-6.4.9-b74fcb', sourceCommit: 'b74fcb23018f23ab938030ec6002ea4ca0e0487d' }));
  fs.writeFileSync(path.join(firstHopArtifact, 'resources', 'channel.json'), JSON.stringify({ channel: 'prod', buildId: 'prod-6.4.10-next', sourceCommit: '1111111111111111111111111111111111111111' }));
  const firstHopManifest = path.join(firstHopRoot, 'latest-prod.json');
  fs.writeFileSync(firstHopManifest, JSON.stringify({
    channel: 'prod', artifactKind: 'directory', artifactPath: firstHopArtifact,
    buildId: 'prod-6.4.10-next', sourceCommit: '1111111111111111111111111111111111111111',
  }));
  const firstHopResult = spawnSync(process.execPath, [
    path.join(root, 'scripts', 'apply-staged-update-external.mjs'), '--prepare-only',
    '--expect-current-source', 'b74fcb23018f23ab938030ec6002ea4ca0e0487d',
    '--manifest', firstHopManifest, '--install-dir', firstHopInstall, '--updates-dir', firstHopUpdates,
    '--launcher-root', firstHopLauncher, '--desktop-dir', firstHopDesktop, '--start-menu-dir', firstHopStart,
  ], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  assert.equal(firstHopResult.status, 0, firstHopResult.stderr || firstHopResult.stdout);
  const firstHopTxn = JSON.parse(fs.readFileSync(path.join(firstHopUpdates, 'bootstrap-transaction.json'), 'utf8'));
  assert.equal(firstHopTxn.installManifest.files.some((entry) => entry.path === 'resources/app.asar'), true);
  assert.equal(marker(firstHopInstall), 'asar-b74fcb-live', 'first-hop preparation must not mutate live install');
  assert.equal(fs.existsSync(path.join(firstHopDesktop, 'Apex.lnk')), true);
  const inspectShortcut = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    '$ws = New-Object -ComObject WScript.Shell',
    `$lnk = $ws.CreateShortcut('${firstHopDesktop.replaceAll("'", "''")}\\Apex.lnk')`,
    '[pscustomobject]@{ TargetPath = $lnk.TargetPath; IsRooted = [System.IO.Path]::IsPathRooted($lnk.TargetPath) } | ConvertTo-Json -Compress',
  ].join('\n')], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  assert.equal(inspectShortcut.status, 0, inspectShortcut.stderr || inspectShortcut.stdout);
  const shortcutShape = JSON.parse(inspectShortcut.stdout.trim());
  assert.equal(shortcutShape.IsRooted, true, 'published shortcut target must be absolute');
  assert.equal(path.resolve(shortcutShape.TargetPath).toLowerCase(),
    path.join(process.env.SystemRoot || process.env.WINDIR, 'System32', 'wscript.exe').toLowerCase(),
    'published shortcut must target the exact Windows Script Host executable');
  const bootstrapSource = fs.readFileSync(path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs'), 'utf8');
  assert.doesNotMatch(bootstrapSource, /first-hop refused while the live Apex install is still running|assertNoRunningInstallProcess/,
    'first-hop preparation must safely arm while the shipped app remains live; the bootstrap itself owns the no-force install gate');

  const shortcutSource = fs.readFileSync(path.join(root, 'scripts', 'install-shortcut.mjs'), 'utf8');
  assert.match(shortcutSource, /installExternalUpdateBootstrap/);
  assert.match(shortcutSource, /wscript\.exe/i);
  const mainSource = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  assert.match(mainSource, /ensureExternalUpdateBootstrapAtBoot/);
  assert.doesNotMatch(mainSource.slice(mainSource.indexOf('function spawnApplyHelper('), mainSource.indexOf('async function appUpdateApply')), /robocopy\s+\$from\s+\$to\s+\/MIR/i);
  console.log('check-update-external-bootstrap: OK (canonical overlap sentinels; injected promotion recovery; fully neutral disposable runtime identity; no production Windows identity or taskbar surface; delayed shortcut isolation; b74fcb first hop; legacy reconciliation; responsive manifests; metadata replay; bounded siblings; escaped and reparse fail-closed)');
} finally {
  await retentionLoaded.dispose();
  if (process.env.APEX_KEEP_BOOTSTRAP_FIXTURE === '1') console.error(`fixture kept: ${tmp}`);
  else fs.rmSync(tmp, { recursive: true, force: true });
}
