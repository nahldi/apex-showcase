#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const source = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const buildRoot = mkdtempSync(path.join(os.tmpdir(), 'apex-settings-guard-build-'));

function extractFunction(input, signature) {
  const start = input.indexOf(signature);
  assert.ok(start >= 0, `production function missing: ${signature}`);
  const open = input.indexOf('{', start);
  assert.ok(open > start, `production function has no body: ${signature}`);
  let depth = 0;
  for (let index = open; index < input.length; index += 1) {
    if (input[index] === '{') depth += 1;
    else if (input[index] === '}') {
      depth -= 1;
      if (depth === 0) return input.slice(start, index + 1);
    }
  }
  throw new Error(`production function is unterminated: ${signature}`);
}

function extractOptionalFunction(input, signature, fallback) {
  return input.includes(signature) ? extractFunction(input, signature) : fallback;
}

function productionHarnessSource(main) {
  const sameDurableFile = extractFunction(main, 'function sameDurableFile(');
  const quarantine = extractFunction(main, 'function quarantineCorruptSettings(');
  const initialize = extractFunction(main, 'function initializeSettingsDurability(');
  const readJson = extractFunction(main, 'function readJson');
  const writeJson = extractFunction(main, 'function writeJson(');
  const listSettingsBackups = extractOptionalFunction(
    main,
    'function listSettingsBackups(',
    'function listSettingsBackups(): string[] { return []; }',
  );
  const backupSettingsSnapshot = extractOptionalFunction(
    main,
    'function backupSettingsSnapshot(',
    "function backupSettingsSnapshot(): void { throw new Error('missing settings backup writer'); }",
  );
  const recoverSettingsFromBackup = extractOptionalFunction(
    main,
    'function recoverSettingsFromBackup(',
    'function recoverSettingsFromBackup(): string | null { return null; }',
  );
  return `
    import nodeFs from 'node:fs';
    import path from 'node:path';
    const userDataDir = process.env.APEX_SETTINGS_DURABILITY_TEST_ROOT!;
    const settingsFile = path.join(userDataDir, 'settings.json');
    const settingsBackupDir = path.join(userDataDir, 'settings-backups');
    const settingsRecoveryMarker = settingsFile + '.recovery-required';
    const SETTINGS_BACKUP_KEEP = 12;
    let settingsBackupSeq = 0;
    const fs = Object.assign({}, nodeFs, {
      readFileSync(file: string, ...args: unknown[]) {
        if (
          process.env.APEX_SETTINGS_DURABILITY_FAIL_READ === '1'
          && path.resolve(String(file)) === path.resolve(settingsFile)
        ) {
          const error = new Error('EBUSY: temporary settings read lock') as NodeJS.ErrnoException;
          error.code = 'EBUSY';
          throw error;
        }
        return (nodeFs.readFileSync as (...values: unknown[]) => unknown)(file, ...args);
      },
    });
    let settingsWritesBlocked = fs.existsSync(settingsRecoveryMarker);
    let settingsReadUnavailable = false;
    function recoverStoreIfCorrupt() { return null; }
    function atomicReplaceFileSync(file: string, payload: string | Buffer): void {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, payload);
    }
    function atomicWriteSync(file: string, payload: string | Buffer): void {
      fs.writeFileSync(file, payload);
    }
    ${sameDurableFile}
    ${listSettingsBackups}
    ${backupSettingsSnapshot}
    ${recoverSettingsFromBackup}
    ${quarantine}
    ${initialize}
    ${readJson}
    ${writeJson}
    initializeSettingsDurability();
    export { readJson, writeJson, initializeSettingsDurability };
  `;
}

async function importHarness(main, label, userDataDir) {
  const outfile = path.join(buildRoot, `${label}-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: {
      contents: productionHarnessSource(main),
      sourcefile: `settings-durability-${label}.ts`,
      loader: 'ts',
      resolveDir: root,
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  process.env.APEX_SETTINGS_DURABILITY_TEST_ROOT = userDataDir;
  return import(`${pathToFileURL(outfile).href}?run=${Math.random().toString(36).slice(2)}`);
}

async function exercise(main, label, expectBlocked) {
  const dir = mkdtempSync(path.join(os.tmpdir(), `apex-settings-durability-${label}-`));
  const settingsFile = path.join(dir, 'settings.json');
  try {
    writeFileSync(settingsFile, '{"apiKey":"secret",');
    const mod = await importHarness(main, label, dir);
    const backups = readdirSync(dir).filter((name) => /^settings\.corrupt\..*\.bak$/.test(name));
    assert.equal(backups.length, 1, `${label}: corrupt settings must be quarantined exactly once`);
    assert.equal(readFileSync(path.join(dir, backups[0]), 'utf8'), '{"apiKey":"secret",', `${label}: quarantine must preserve exact bytes`);
    assert.equal(existsSync(settingsFile), false, `${label}: corrupt live settings must be moved aside`);
    assert.equal(existsSync(settingsFile + '.recovery-required'), true, `${label}: recovery marker must persist`);

    let blocked = false;
    try { mod.writeJson(settingsFile, { theme: 'dark' }); }
    catch (error) { blocked = /settings write blocked/.test(String(error?.message || error)); }
    assert.equal(blocked, expectBlocked, `${label}: production writeJson block result changed`);
    assert.equal(existsSync(settingsFile), !expectBlocked, `${label}: settings file publication result changed`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function exerciseTransientRead(main, label) {
  const dir = mkdtempSync(path.join(os.tmpdir(), `apex-settings-transient-${label}-`));
  const settingsFile = path.join(dir, 'settings.json');
  const original = '{"theme":"dark","zoom":1.1}';
  try {
    writeFileSync(settingsFile, original);
    process.env.APEX_SETTINGS_DURABILITY_FAIL_READ = '1';
    const mod = await importHarness(main, `transient-${label}`, dir);
    delete process.env.APEX_SETTINGS_DURABILITY_FAIL_READ;

    let unavailableWriteBlocked = false;
    try { mod.writeJson(settingsFile, { theme: 'unsafe-partial' }); }
    catch (error) { unavailableWriteBlocked = /temporarily unreadable/.test(String(error?.message || error)); }
    assert.equal(unavailableWriteBlocked, true, `${label}: a fallback read must block writes until a successful retry`);
    assert.equal(existsSync(settingsFile), true, `${label}: temporary read failure must preserve settings.json`);
    assert.equal(readFileSync(settingsFile, 'utf8'), original, `${label}: temporary read failure must preserve exact bytes`);
    assert.equal(existsSync(settingsFile + '.recovery-required'), false, `${label}: temporary read failure must not create a recovery marker`);
    assert.equal(readdirSync(dir).some((name) => /^settings\.corrupt\./.test(name)), false, `${label}: temporary read failure must not quarantine settings`);
    assert.equal(mod.readJson(settingsFile, {}).theme, 'dark', `${label}: settings must remain readable after the lock clears`);
    mod.writeJson(settingsFile, { theme: 'light' });
    assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).theme, 'light', `${label}: later settings writes must remain available`);
  } finally {
    delete process.env.APEX_SETTINGS_DURABILITY_FAIL_READ;
    rmSync(dir, { recursive: true, force: true });
  }
}

async function exerciseBackupRecovery(main, label) {
  const dir = mkdtempSync(path.join(os.tmpdir(), `apex-settings-backup-${label}-`));
  const settingsFile = path.join(dir, 'settings.json');
  const backupDir = path.join(dir, 'settings-backups');
  try {
    mkdirSync(backupDir, { recursive: true });
    writeFileSync(settingsFile, '{"theme":');
    writeFileSync(path.join(backupDir, 'settings.2026-08-15T12-00-00-000Z.fixture.json'), '{"theme":"ember","zoom":1.2}');
    const mod = await importHarness(main, `backup-${label}`, dir);
    assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).theme, 'ember', `${label}: newest valid settings backup must restore confirmed corruption`);
    assert.equal(existsSync(settingsFile + '.recovery-required'), false, `${label}: successful backup recovery must clear the recovery marker`);

    for (const name of readdirSync(backupDir)) rmSync(path.join(backupDir, name), { force: true });
    writeFileSync(settingsFile, '{"theme":"operator-current","zoom":1.25}');
    const before = readFileSync(settingsFile, 'utf8');
    mod.writeJson(settingsFile, { theme: 'light', zoom: 1 });
    const backups = readdirSync(backupDir).filter((name) => /^settings\..*\.json$/.test(name));
    assert.ok(backups.some((name) => readFileSync(path.join(backupDir, name), 'utf8') === before), `${label}: settings writes must preserve the previous valid bytes first`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

try {
  assert.match(source, /const settingsRecoveryMarker = settingsFile \+ '\.recovery-required';/, 'durable recovery marker missing');
  assert.match(source, /let settingsWritesBlocked = fs\.existsSync\(settingsRecoveryMarker\);/, 'write block must survive restart');
  assert.match(source, /let settingsReadUnavailable = false;/, 'temporary read latch missing');
  assert.match(source, /recoverSettingsFromBackup\(\)/, 'settings must call its schema-correct recovery helper');
  assert.match(source, /backupSettingsSnapshot\(\)/, 'settings writes must snapshot the previous valid settings first');
  assert.match(source, /if \(sameDurableFile\(file, settingsFile\) && settingsWritesBlocked\)/, 'production writeJson must test the quarantine latch');

  await exercise(source, 'live', true);
  await exerciseTransientRead(source, 'live');
  await exerciseBackupRecovery(source, 'live');

  const transientMutant = source.replace('if (error instanceof SyntaxError) {', 'if (true) {');
  assert.notEqual(transientMutant, source, 'transient-read mutation anchor missing');
  let transientMutantKilled = false;
  try { await exerciseTransientRead(transientMutant, 'transient-mutation'); }
  catch { transientMutantKilled = true; }
  assert.equal(transientMutantKilled, true, 'transient read mutation escaped the guard');

  const backupMutant = source.replace('  if (sameDurableFile(file, settingsFile)) backupSettingsSnapshot();\n', '');
  assert.notEqual(backupMutant, source, 'settings backup mutation anchor missing');
  let backupMutantKilled = false;
  try { await exerciseBackupRecovery(backupMutant, 'backup-mutation'); }
  catch { backupMutantKilled = true; }
  assert.equal(backupMutantKilled, true, 'settings backup mutation escaped the guard');

  const block = "  if (sameDurableFile(file, settingsFile) && settingsWritesBlocked) {\n    throw new Error('settings write blocked: corrupt settings are quarantined pending recovery');\n  }\n";
  assert.ok(source.includes(block), 'negative mutation anchor missing: production writeJson block');
  const mutant = source.replace(block, '');
  await exercise(mutant, 'missing-write-block-mutant', false);

  console.log('check-settings-durability: PASS (corruption quarantine, transient read preservation, schema-correct backup recovery, write gate, 3 mutants killed)');
} finally {
  delete process.env.APEX_SETTINGS_DURABILITY_TEST_ROOT;
  rmSync(buildRoot, { recursive: true, force: true });
}
