#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-rollback-retention-'));
const updatesRoot = path.join(scratch, 'updates');
const installRoot = path.join(scratch, 'install');

function writeTree(root, marker) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'Apex.exe'), `exe-${marker}`);
  fs.writeFileSync(path.join(root, 'channel.json'), JSON.stringify({ marker }));
}

function readMarker(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'channel.json'), 'utf8')).marker;
}

try {
  writeTree(installRoot, 'current-a');
  writeTree(path.join(updatesRoot, 'rollback'), 'rollback-a');
  writeTree(path.join(updatesRoot, 'rollback-redo'), 'redo-old');

  const loaded = await bundleImport('electron/updateRollbackRetention.ts');
  assert.equal(typeof loaded.module.planRollbackTransaction, 'function');
  assert.equal(typeof loaded.module.prepareVerifiedRollbackSlot, 'function');

  const rollbackSlot = path.join(updatesRoot, 'rollback');
  const redoSlot = path.join(updatesRoot, 'rollback-redo');
  assert.deepEqual(loaded.module.planRollbackTransaction({ updatesRoot, sourceRoot: rollbackSlot, recovery: false }), {
    sourceRoot: rollbackSlot,
    backupRoot: redoSlot,
    skipBackup: false,
  });
  assert.deepEqual(loaded.module.planRollbackTransaction({ updatesRoot, sourceRoot: redoSlot, recovery: false }), {
    sourceRoot: redoSlot,
    backupRoot: rollbackSlot,
    skipBackup: false,
  });
  assert.deepEqual(loaded.module.planRollbackTransaction({ updatesRoot, sourceRoot: redoSlot, recovery: true }), {
    sourceRoot: redoSlot,
    backupRoot: redoSlot,
    skipBackup: true,
  });

  const legacySlot = path.join(updatesRoot, 'rollback-before-rollback-legacy');
  assert.throws(() => loaded.module.planRollbackTransaction({ updatesRoot, sourceRoot: legacySlot, recovery: false }), /exact fixed slot/);
  assert.throws(() => loaded.module.planRollbackTransaction({
    updatesRoot,
    sourceRoot: path.join(scratch, 'outside'),
    recovery: false,
  }), /inside updates root/);

                                                                                  
  const receipt = await loaded.module.prepareRollbackRedo({
    installRoot,
    updatesRoot,
    async copyDirectory(source, destination) { fs.cpSync(source, destination, { recursive: true, force: false }); },
    async verifyInstall(root) {
      return fs.existsSync(path.join(root, 'Apex.exe')) && fs.existsSync(path.join(root, 'channel.json'));
    },
  });
  assert.equal(receipt.ok, true);
  assert.equal(readMarker(path.join(updatesRoot, 'rollback-redo')), 'current-a', 'redo slot must contain exact pre-rollback install');
  assert.equal(readMarker(path.join(updatesRoot, 'rollback')), 'rollback-a', 'rollback slot must survive redo preparation');
  assert.equal(fs.existsSync(path.join(updatesRoot, 'rollback-redo.new')), false, 'temporary redo must be retired');
  assert.equal(fs.readdirSync(updatesRoot).filter((name) => /^rollback-before-rollback-/.test(name)).length, 0);

  writeTree(installRoot, 'current-b');
  const failed = await loaded.module.prepareRollbackRedo({
    installRoot,
    updatesRoot,
    async copyDirectory(source, destination) { fs.cpSync(source, destination, { recursive: true, force: false }); },
    async verifyInstall() { return false; },
  });
  assert.equal(failed.ok, false);
  assert.equal(readMarker(path.join(updatesRoot, 'rollback-redo')), 'current-a', 'failed replacement must preserve previous verified redo');
  assert.equal(fs.existsSync(path.join(updatesRoot, 'rollback-redo.new')), false, 'failed new slot must be cleaned');

  fs.renameSync(path.join(updatesRoot, 'rollback-redo'), path.join(updatesRoot, 'rollback-redo.previous'));
  writeTree(installRoot, 'current-c');
  const recovered = await loaded.module.prepareRollbackRedo({
    installRoot,
    updatesRoot,
    async copyDirectory() { throw new Error('crash-cut copy failure'); },
    async verifyInstall(root) { return fs.existsSync(path.join(root, 'Apex.exe')); },
  });
  assert.equal(recovered.ok, false);
  assert.equal(readMarker(path.join(updatesRoot, 'rollback-redo')), 'current-a', 'crash-cut previous slot must be restored before new work');

  writeTree(installRoot, 'good-live');
  writeTree(path.join(updatesRoot, 'rollback'), 'known-good-backup');
  const liveBefore = fs.readFileSync(path.join(installRoot, 'channel.json'));
  const backupBefore = fs.readFileSync(path.join(updatesRoot, 'rollback', 'channel.json'));
  const partial = await loaded.module.prepareVerifiedRollbackSlot({
    installRoot,
    updatesRoot,
    backupRoot: path.join(updatesRoot, 'rollback'),
    async copyDirectory(_source, destination) {
      fs.mkdirSync(destination, { recursive: true });
      fs.writeFileSync(path.join(destination, 'Apex.exe'), 'partial-corrupt-backup');
      throw new Error('injected partial backup copy failure');
    },
    async verifyInstall(root) {
      return fs.existsSync(path.join(root, 'Apex.exe')) && fs.existsSync(path.join(root, 'channel.json'));
    },
  });
  assert.equal(partial.ok, false);
  assert.equal(partial.reason, 'copy_failed');
  assert.deepEqual(fs.readFileSync(path.join(installRoot, 'channel.json')), liveBefore,
    'backup creation failure must leave the live install byte-identical');
  assert.deepEqual(fs.readFileSync(path.join(updatesRoot, 'rollback', 'channel.json')), backupBefore,
    'backup creation failure must preserve the prior verified rollback slot');
  assert.equal(fs.existsSync(path.join(updatesRoot, 'rollback.new')), false, 'partial temporary backup must be removed');

  const overlapCases = [
    {
      name: 'same root',
      install: path.join(scratch, 'overlap-same'),
      updates: path.join(scratch, 'overlap-same'),
    },
    {
      name: 'updates inside install',
      install: path.join(scratch, 'overlap-install-parent'),
      updates: path.join(scratch, 'overlap-install-parent', 'updates'),
    },
    {
      name: 'install inside updates',
      install: path.join(scratch, 'overlap-updates-parent', 'install'),
      updates: path.join(scratch, 'overlap-updates-parent'),
    },
  ];
  for (const overlapCase of overlapCases) {
    writeTree(overlapCase.install, `sentinel-${overlapCase.name}`);
    const sentinelBefore = fs.readFileSync(path.join(overlapCase.install, 'channel.json'));
    let copyCalls = 0;
    let removeCalls = 0;
    const overlapReceipt = await loaded.module.prepareVerifiedRollbackSlot({
      installRoot: overlapCase.install,
      updatesRoot: overlapCase.updates,
      backupRoot: path.join(overlapCase.updates, 'rollback'),
      async copyDirectory() { copyCalls += 1; },
      async verifyInstall() { return true; },
      async removeDirectory() { removeCalls += 1; },
    });
    assert.equal(overlapReceipt.reason, 'unsafe_root', `${overlapCase.name} must fail closed`);
    assert.match(String(overlapReceipt.detail || ''), /must be disjoint/,
      `${overlapCase.name} must explain the destructive boundary`);
    assert.equal(copyCalls, 0, `${overlapCase.name} must reject before copy`);
    assert.equal(removeCalls, 0, `${overlapCase.name} must reject before cleanup`);
    assert.deepEqual(fs.readFileSync(path.join(overlapCase.install, 'channel.json')), sentinelBefore,
      `${overlapCase.name} must preserve live sentinel bytes`);
    assert.equal(fs.existsSync(`${path.join(overlapCase.updates, 'rollback')}.new`), false,
      `${overlapCase.name} must not create a temporary slot`);
  }

  let postPromoteChecks = 0;
  const postPromote = await loaded.module.prepareVerifiedRollbackSlot({
    installRoot,
    updatesRoot,
    backupRoot: path.join(updatesRoot, 'rollback'),
    async copyDirectory(source, destination) { fs.cpSync(source, destination, { recursive: true, force: false }); },
    async verifyInstall(root) {
      if (root.endsWith('rollback')) {
        postPromoteChecks += 1;
        return false;
      }
      return fs.existsSync(path.join(root, 'Apex.exe')) && fs.existsSync(path.join(root, 'channel.json'));
    },
  });
  assert.equal(postPromote.reason, 'promote_failed');
  assert.equal(postPromoteChecks, 1, 'fixture must fail the exact post-promote verification boundary');
  assert.equal(readMarker(path.join(updatesRoot, 'rollback')), 'known-good-backup',
    'post-promote verification failure must restore the prior verified slot to its active name');
  assert.equal(fs.existsSync(path.join(updatesRoot, 'rollback.previous')), false,
    'restored prior slot must not remain stranded under the previous name');

  const restoreFailureUpdatesRoot = path.join(scratch, 'restore-failure-updates');
  const restoreFailureInstallRoot = path.join(scratch, 'restore-failure-install');
  const restoreFailureBackupRoot = path.join(restoreFailureUpdatesRoot, 'rollback');
  writeTree(restoreFailureInstallRoot, 'restore-failure-current');
  writeTree(restoreFailureBackupRoot, 'restore-failure-known-good');
  let renameCalls = 0;
  const restoreFailure = await loaded.module.prepareVerifiedRollbackSlot({
    installRoot: restoreFailureInstallRoot,
    updatesRoot: restoreFailureUpdatesRoot,
    backupRoot: restoreFailureBackupRoot,
    async copyDirectory(source, destination) { fs.cpSync(source, destination, { recursive: true, force: false }); },
    async verifyInstall(root) {
      return fs.existsSync(path.join(root, 'Apex.exe')) && fs.existsSync(path.join(root, 'channel.json'));
    },
    async renamePath(source, destination) {
      renameCalls += 1;
      if (renameCalls >= 2) throw new Error(renameCalls === 2 ? 'injected promote failure' : 'injected restore failure');
      fs.renameSync(source, destination);
    },
  });
  assert.equal(restoreFailure.reason, 'promote_failed');
  assert.match(String(restoreFailure.detail || ''), /promote_next: injected promote failure/,
    'promotion failure must name the failed operation');
  assert.match(String(restoreFailure.detail || ''), /restore_previous: injected restore failure/,
    'failed recovery must remain visible instead of being swallowed');
  assert.equal(fs.existsSync(restoreFailureBackupRoot), false,
    'fixture must exercise the missing active slot after failed restore');
  assert.equal(readMarker(`${restoreFailureBackupRoot}.previous`), 'restore-failure-known-good',
    'failed restore must preserve the known-good previous slot for the next recovery attempt');

  const warningUpdatesRoot = path.join(scratch, 'warning-updates');
  const warningInstallRoot = path.join(scratch, 'warning-install');
  const warningBackupRoot = path.join(warningUpdatesRoot, 'rollback');
  writeTree(warningInstallRoot, 'warning-current');
  writeTree(warningBackupRoot, 'warning-known-good');
  let previousRemoveCalls = 0;
  const cleanupWarning = await loaded.module.prepareVerifiedRollbackSlot({
    installRoot: warningInstallRoot,
    updatesRoot: warningUpdatesRoot,
    backupRoot: warningBackupRoot,
    async copyDirectory(source, destination) { fs.cpSync(source, destination, { recursive: true, force: false }); },
    async verifyInstall(root) {
      return fs.existsSync(path.join(root, 'Apex.exe')) && fs.existsSync(path.join(root, 'channel.json'));
    },
    async removeDirectory(target) {
      if (target.endsWith('rollback.previous')) {
        previousRemoveCalls += 1;
        if (previousRemoveCalls === 2) throw new Error('injected final cleanup lock');
      }
      fs.rmSync(target, { recursive: true, force: true });
    },
    async renamePath(source, destination) { fs.renameSync(source, destination); },
  });
  assert.equal(cleanupWarning.ok, true, 'post-promote cleanup warning must not discard a verified backup');
  assert.match(String(cleanupWarning.detail || ''), /^retire_previous_after_promote:/,
    'post-promote cleanup warning must name the exact retained slot operation');
  assert.equal(readMarker(warningBackupRoot), 'warning-current',
    'post-promote cleanup warning must retain the newly verified active backup');
  assert.equal(readMarker(`${warningBackupRoot}.previous`), 'warning-known-good',
    'post-promote cleanup warning must preserve the older recovery slot');

  if (process.platform === 'win32') {
    const outside = path.join(scratch, 'outside-sentinel');
    writeTree(outside, 'outside-safe');
    fs.rmSync(path.join(updatesRoot, 'rollback-redo'), { recursive: true, force: true });
    fs.symlinkSync(outside, path.join(updatesRoot, 'rollback-redo'), 'junction');
    const unsafe = await loaded.module.prepareVerifiedRollbackSlot({
      installRoot,
      updatesRoot,
      backupRoot: path.join(updatesRoot, 'rollback-redo'),
      async copyDirectory() { throw new Error('must not copy through junction'); },
      async verifyInstall() { return true; },
    });
    assert.equal(unsafe.reason, 'unsafe_root');
    assert.equal(readMarker(outside), 'outside-safe', 'junction rejection must preserve outside sentinel bytes');
  }

  const source = fs.readFileSync('electron/main.ts', 'utf8');
  const bootstrapSource = fs.readFileSync('scripts/lib/external-update-bootstrap.mjs', 'utf8');
  assert.doesNotMatch(source, /rollback-before-rollback-/);
  assert.match(source, /planRollbackTransaction\s*\(/);
  assert.match(source, /skipBackup/);
  assert.match(source, /recovery:\s*false/);
  assert.doesNotMatch(source, /prepareRollbackRedo\s*\(/,
    'live rollback must not pre-copy over the selected source slot');
  assert.match(source, /prepareVerifiedRollbackSlot\s*\(/,
    'every live apply direction must prepare a verified rollback slot before quit');
  assert.match(source, /UPDATE_SLOT_PREPARE_FAIL[\s\S]{0,180}prepared\.reason/,
    'failed rollback preparation must leave a bounded lifecycle receipt');
  assert.match(source, /UPDATE_SLOT_CLEANUP_WARN/,
    'non-fatal post-promote cleanup residue must remain observable');
  assert.match(source, /hashDirectoryOffMain\(\{ source: root, signal \}\)[\s\S]{0,80}expectedTreeHash/,
    'the promoted rollback slot must hash-match the exact live tree copied by the worker (under the apply deadline signal)');
  assert.match(source, /writeExternalUpdateTransactionResponsive\s*\(\{/,
    'live apply and rollback must arm the external transaction only after the verified backup exists');
  assert.match(bootstrapSource, /rollback backup does not match current install manifest/,
    'transaction creation must reject a partial or stale backup before quit');
  assert.match(bootstrapSource, /transaction backup is not a fixed slot/,
    'outliving bootstrap must reject every backup path outside the two fixed slots');
  assert.match(bootstrapSource, /manifest tree contains reparse entry/,
    'full-tree manifests must reject reparse entries before any promotion');
  assert.match(bootstrapSource, /Copy-VerifiedCandidate \$backupDir \$rescue \$txn\.installManifest/,
    'catastrophic recovery must restore a fully verified rescue sibling, never copy over live');
  assert.match(bootstrapSource, /Move-Item -LiteralPath \$previous -Destination \$installDir/,
    'an interrupted promotion must restore the exact previous directory by rename');
                                                                              
                                                                            
                                                                               
                               
  assert.match(bootstrapSource, /function Save-PreviousAsRollback[\s\S]{0,700}backupMode.{0,60}bootstrap-rename.{0,120}Remove-ExactPlainDirectory \$Previous/,
    'the sibling retirement helper must delete the sibling for pre-copied transactions');
  assert.match(bootstrapSource, /Remove-ExactPlainDirectory \$BackupDir\s*[\r\n]+\s*Move-Item -LiteralPath \$Previous -Destination \$BackupDir/,
    'fast-apply retirement must rename the displaced install into the rollback slot');
  assert.match(bootstrapSource, /Save-PreviousAsRollback \$txn \$previous \$backupDir\s*[\r\n]+\s*Remove-Item -LiteralPath \$transactionFile/,
    'successful promotion must retire the transient sibling before completing the transaction');

  console.log('check-update-rollback-retention: PASS (fixed rollback and redo slots, full manifests, sibling rescue, failure preserves recovery)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
