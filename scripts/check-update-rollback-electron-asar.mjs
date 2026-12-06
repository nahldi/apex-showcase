#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { createPackage } from '@electron/asar';
import { buildSync } from 'esbuild';

const root = process.cwd();
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-update-rollback-asar-'));

function writeRawTree(target, marker, asarPath) {
  fs.mkdirSync(path.join(target, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(target, 'Apex.exe'), `exe-${marker}`);
  fs.writeFileSync(path.join(target, 'channel.json'), JSON.stringify({ marker }));
  fs.copyFileSync(asarPath, path.join(target, 'resources', 'app.asar'));
}

function bundleEntry(entryPath, outputPath) {
  buildSync({
    entryPoints: [entryPath],
    outfile: outputPath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron', 'original-fs'],
    logLevel: 'silent',
  });
}

function runElectronCase({ name, bundlePath, fixtureRoot }) {
  const receiptPath = path.join(scratch, `${name}-receipt.json`);
  const harnessPath = path.join(scratch, `${name}-harness.cjs`);
  fs.writeFileSync(harnessPath, `
const path = require('node:path');
const { app } = require('electron');
const rawFs = require('original-fs');
const api = require(${JSON.stringify(bundlePath)});
const fixtureRoot = ${JSON.stringify(fixtureRoot)};
const receiptPath = ${JSON.stringify(receiptPath)};
app.setPath('userData', path.join(fixtureRoot, 'electron-user-data'));
function rawRm(target) {
  return new Promise((resolve, reject) => rawFs.rm(target, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  }, (error) => error ? reject(error) : resolve()));
}
function rawRename(source, destination) {
  return new Promise((resolve, reject) => rawFs.rename(source, destination,
    (error) => error ? reject(error) : resolve()));
}
function rawCopy(source, destination) {
  return new Promise((resolve, reject) => rawFs.cp(source, destination, {
    recursive: true,
    force: true,
    errorOnExist: false,
  }, (error) => error ? reject(error) : resolve()));
}
async function verifyInstall(target) {
  return rawFs.existsSync(path.join(target, 'Apex.exe'))
    && rawFs.existsSync(path.join(target, 'channel.json'))
    && rawFs.existsSync(path.join(target, 'resources', 'app.asar'));
}
app.whenReady().then(async () => {
  const updatesRoot = path.join(fixtureRoot, 'updates');
  const backupRoot = path.join(updatesRoot, 'rollback');
  const input = {
    installRoot: path.join(fixtureRoot, 'install'),
    updatesRoot,
    backupRoot,
    copyDirectory: rawCopy,
    verifyInstall,
  };
  if (typeof api.createRawRollbackFilesystem === 'function') {
    const rawOperations = api.createRawRollbackFilesystem(rawFs);
    input.removeDirectory = rawOperations.removeDirectory;
    input.renamePath = rawOperations.renamePath;
  }
  const result = await api.prepareVerifiedRollbackSlot(input);
  const readMarker = (target) => {
    try { return JSON.parse(rawFs.readFileSync(path.join(target, 'channel.json'), 'utf8')).marker; }
    catch { return null; }
  };
  rawFs.writeFileSync(receiptPath, JSON.stringify({
    result,
    installMarker: readMarker(input.installRoot),
    activeMarker: readMarker(backupRoot),
    nextExists: rawFs.existsSync(backupRoot + '.new'),
    nextAsarExists: rawFs.existsSync(path.join(backupRoot + '.new', 'resources', 'app.asar')),
    previousExists: rawFs.existsSync(backupRoot + '.previous'),
    previousAsarExists: rawFs.existsSync(path.join(backupRoot + '.previous', 'resources', 'app.asar')),
  }));
  app.exit(0);
}).catch((error) => {
  rawFs.writeFileSync(receiptPath, JSON.stringify({ fatal: error && error.stack || String(error) }));
  app.exit(2);
});
`);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawnSync(electronExe, [harnessPath], {
    cwd: root,
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
  assert.equal(child.error, undefined, `${name} Electron harness failed to start: ${child.error?.message || ''}`);
  const receiptText = fs.existsSync(receiptPath) ? fs.readFileSync(receiptPath, 'utf8') : '';
  assert.equal(child.status, 0,
    `${name} Electron harness failed: ${receiptText || child.stderr || child.stdout || 'no child receipt'}`);
  return JSON.parse(receiptText);
}

try {
  assert.equal(fs.existsSync(electronExe), true, `Electron executable is missing: ${electronExe}`);

  const asarInput = path.join(scratch, 'asar-input');
  const asarPath = path.join(scratch, 'fixture.asar');
  fs.mkdirSync(asarInput, { recursive: true });
  fs.writeFileSync(path.join(asarInput, 'package.json'), JSON.stringify({ name: 'rollback-asar-fixture', version: '1.0.0' }));
  fs.writeFileSync(path.join(asarInput, 'marker.txt'), 'raw-asar-file');
  await createPackage(asarInput, asarPath);

  const badFixture = path.join(scratch, 'bad');
  writeRawTree(path.join(badFixture, 'install'), 'current', asarPath);
  writeRawTree(path.join(badFixture, 'updates', 'rollback'), 'known-good', asarPath);
  writeRawTree(path.join(badFixture, 'updates', 'rollback.previous'), 'stale-previous', asarPath);
  const badEntry = path.join(scratch, 'bad-entry.ts');
  const badBundle = path.join(scratch, 'bad-bundle.cjs');
  fs.writeFileSync(badEntry, `export { prepareVerifiedRollbackSlot } from ${JSON.stringify(path.join(root, 'electron', 'updateRollbackRetention.ts'))};`);
  bundleEntry(badEntry, badBundle);
  const bad = runElectronCase({ name: 'bad', bundlePath: badBundle, fixtureRoot: badFixture });
  assert.equal(bad.result?.reason, 'promote_failed',
    `fixture did not reproduce the packaged updater failure: ${JSON.stringify(bad)}`);
  assert.match(String(bad.result?.detail || ''), /^retire_previous:/,
    `failure did not name the exact blocked cleanup operation: ${JSON.stringify(bad)}`);
  assert.equal(bad.installMarker, 'current', 'failed backup promotion mutated the live install fixture');
  assert.equal(bad.activeMarker, 'known-good', 'failed backup promotion replaced the active verified rollback slot');
  assert.equal(bad.previousAsarExists, true, 'Electron ASAR interception did not preserve the stale previous app.asar');
  assert.equal(bad.nextAsarExists, true, 'Electron ASAR interception did not preserve the temporary app.asar');

  const rawHelperPath = path.join(root, 'electron', 'updateRollbackFilesystem.ts');
  assert.equal(fs.existsSync(rawHelperPath), true,
    'raw rollback filesystem helper is missing after reproducing Electron app.asar cleanup failure');

  const goodFixture = path.join(scratch, 'good');
  writeRawTree(path.join(goodFixture, 'install'), 'current', asarPath);
  writeRawTree(path.join(goodFixture, 'updates', 'rollback'), 'known-good', asarPath);
  writeRawTree(path.join(goodFixture, 'updates', 'rollback.previous'), 'stale-previous', asarPath);
  const goodEntry = path.join(scratch, 'good-entry.ts');
  const goodBundle = path.join(scratch, 'good-bundle.cjs');
  fs.writeFileSync(goodEntry, [
    `export { prepareVerifiedRollbackSlot } from ${JSON.stringify(path.join(root, 'electron', 'updateRollbackRetention.ts'))};`,
    `export { createRawRollbackFilesystem } from ${JSON.stringify(rawHelperPath)};`,
  ].join('\n'));
  bundleEntry(goodEntry, goodBundle);
  const good = runElectronCase({ name: 'good', bundlePath: goodBundle, fixtureRoot: goodFixture });
  assert.equal(good.result?.ok, true, `raw filesystem promotion failed: ${JSON.stringify(good)}`);
  assert.equal(good.activeMarker, 'current', 'promoted rollback slot does not contain the exact live install');
  assert.equal(good.nextExists, false, 'temporary rollback slot survived successful promotion');
  assert.equal(good.previousExists, false, 'stale previous rollback slot survived raw cleanup');

  const mainSource = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  assert.match(mainSource, /rawRollbackFilesystem\.removeDirectory/,
    'main updater does not inject raw rollback cleanup into the transaction');
  assert.match(mainSource, /rawRollbackFilesystem\.renamePath/,
    'main updater does not inject raw rollback rename into the transaction');
  assert.match(mainSource, /UPDATE_SLOT_PREPARE_FAIL/,
    'main updater does not preserve exact rollback preparation failures in lifecycle.log');
  assert.match(mainSource, /UPDATE_SLOT_CLEANUP_WARN/,
    'main updater does not preserve non-fatal cleanup residue in lifecycle.log');

  console.log('check-update-rollback-electron-asar: PASS (real Electron failure reproduced, raw cleanup promoted exact slot, mutant killed)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
