#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RELEASE_TRANSACTION_CRASH_STEPS } from './lib/release-transaction.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publisher = path.join(root, 'scripts', 'publish-update.mjs');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-release-transaction-'));
const publisherSource = fs.readFileSync(publisher, 'utf8');
const packageSource = fs.readFileSync(path.join(root, 'scripts', 'package.mjs'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let assertions = 0;
let lockHolder = null;

function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}

function fixture(name) {
  const dir = path.join(tempRoot, name);
  fs.mkdirSync(path.join(dir, 'prod'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'prod', 'latest-prod.json'), JSON.stringify({
    manifestVersion: 2,
    channel: 'prod',
    version: '1.0.0',
    transactionId: 'old-transaction',
    artifactPath: path.join(dir, 'staged', 'transactions', 'old', 'Apex-win32-x64'),
  }, null, 2) + '\n');
  return dir;
}

function invoke(releaseRoot, action, extra = [], env = {}) {
  return spawnSync(process.execPath, [
    publisher,
    '--transaction-test-root', releaseRoot,
    '--transaction-test-action', action,
    ...extra,
  ], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, ...env },
    timeout: 15_000,
  });
}

function combined(result) {
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}

function readPointer(releaseRoot) {
  return JSON.parse(fs.readFileSync(path.join(releaseRoot, 'prod', 'latest-prod.json'), 'utf8'));
}

function assertNoHalfPublishedPointer(releaseRoot, context) {
  const pointer = readPointer(releaseRoot);
  check(pointer.version === '1.0.0' || pointer.version === '1.0.1', `${context}: pointer version is coherent`);
  if (pointer.version === '1.0.1') {
    check(/-05:00$/.test(String(pointer.publishedAt || '')), `${context}: live pointer timestamp uses fixed CDT`);
    check(typeof pointer.transactionId === 'string' && pointer.transactionId.startsWith('fixture-'), `${context}: new pointer names its transaction`);
    check(fs.existsSync(pointer.artifactPath), `${context}: published pointer artifact exists`);
    check(pointer.releaseTransaction?.transactionId === pointer.transactionId, `${context}: live receipt binds the transaction`);
    check(pointer.releaseTransaction?.outcome === 'published', `${context}: live receipt records published outcome`);
    check(/^[0-9a-f]{64}$/i.test(String(pointer.releaseTransaction?.digests?.artifactManifest || '')),
      `${context}: live receipt carries artifact-manifest digest`);
    check(/^[0-9a-f]{64}$/i.test(String(pointer.releaseTransaction?.digests?.closeoutArtifact || '')),
      `${context}: live receipt carries closeout-artifact digest`);
    check(pointer.releaseTransaction?.guardReceipt === 'fixture-guard:pass', `${context}: live receipt carries guard result`);
    check(pointer.releaseTransaction?.smokeReceipt === 'fixture-smoke:passed', `${context}: live receipt carries smoke result`);
    const immutable = JSON.parse(fs.readFileSync(path.join(path.dirname(pointer.artifactPath), 'transaction-manifest.json'), 'utf8'));
    check(/-05:00$/.test(String(immutable.publishedAt || '')), `${context}: immutable manifest timestamp uses fixed CDT`);
    check(immutable.releaseTransaction?.outcome === 'complete', `${context}: immutable receipt records complete outcome`);
    check(immutable.releaseTransaction?.steps?.includes('ledger_projected'), `${context}: immutable receipt records ledger projection`);
  }
}

async function waitForPath(target, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(target)) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`timed out waiting for ${target}`);
}

try {
  check(Array.isArray(RELEASE_TRANSACTION_CRASH_STEPS) && RELEASE_TRANSACTION_CRASH_STEPS.length >= 6,
    'transaction exposes a bounded crash matrix');
  const lockAt = publisherSource.indexOf('acquireReleaseLock({ releaseRoot');
  const preflightAt = publisherSource.indexOf('// Freeze the release input BEFORE');
  const beginAt = publisherSource.indexOf('beginReleaseTransaction({');
  const packageAt = publisherSource.indexOf("execSync('npm run internal:publish-package'");
  const promoteAt = publisherSource.indexOf('promoteReleaseTransaction(releaseRoot');
  const retentionAt = publisherSource.lastIndexOf('prunePublishedTransactions(transactionsRoot, transactionId)');
  const ledgerAt = publisherSource.indexOf('markReleaseTransactionLedgerProjected(');
  const completeAt = publisherSource.indexOf('completeReleaseTransaction(releaseRoot)', ledgerAt);
  check(lockAt >= 0 && lockAt < preflightAt, 'production lease is acquired before release input mutation');
  check(beginAt >= 0 && beginAt < packageAt, 'production journal is written before artifact staging');
  check(promoteAt > packageAt && retentionAt > promoteAt, 'production pointer CAS precedes retention');
  check(ledgerAt > retentionAt && completeAt > ledgerAt, 'production journal covers ledger projection and closeout');
  check(packageSource.includes("option('release-root', 'CAB_PACKAGE_RELEASE_ROOT'"),
    'packager accepts the publisher-injected release root');
  check(/import \{ toCdtTimestamp \} from ['"]\.\/lib\/authority-record\.mjs['"]/.test(packageSource)
    && /packagedAt:\s*toCdtTimestamp\(\)/.test(packageSource)
    && /publishedAt:\s*toCdtTimestamp\(\)/.test(packageSource),
  'packager writes channel and release timestamps in fixed CDT');
  check(packageJson.scripts?.['publish:prod'] === 'node scripts/run-low-impact.mjs -- npm run internal:publish-prod',
    'operator publish CLI remains unchanged');

                                                                                   
  const lockRoot = fixture('lock');
  lockHolder = spawn(process.execPath, [
    publisher,
    '--transaction-test-root', lockRoot,
    '--transaction-test-action', 'hold-lock',
    '--transaction-test-hold-ms', '10000',
  ], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  await waitForPath(path.join(lockRoot, '.publish.lock'));
  const started = Date.now();
  const contender = invoke(lockRoot, 'try-lock');
  const elapsed = Date.now() - started;
  check(contender.status === 73, `second lock caller exits 73, got ${contender.status}`);
  check(elapsed < 2_000, `second lock caller fails fast, elapsed ${elapsed}ms`);
  check(/release lock busy.*owner pid/i.test(combined(contender)), 'lock refusal names the owner pid');
  lockHolder.kill('SIGKILL');
  await new Promise((resolve) => lockHolder.once('exit', resolve));
  const takeover = invoke(lockRoot, 'try-lock');
  check(takeover.status === 0, `dead-owner lock is taken over, got ${takeover.status}`);
  check(/stale lock takeover/i.test(combined(takeover)), 'stale takeover prints a receipt');

                                                                              
                                                                                
  for (const step of RELEASE_TRANSACTION_CRASH_STEPS) {
    const crashRoot = fixture(`crash-${step}`);
    const crashed = invoke(crashRoot, 'publish', ['--transaction-test-crash-after', step]);
    check(crashed.status === 86, `${step}: injected crash exits 86, got ${crashed.status}`);
    check(fs.existsSync(path.join(crashRoot, '.publish-journal.json')), `${step}: crash leaves the journal`);
    const recovered = invoke(crashRoot, 'recover');
    check(recovered.status === 0, `${step}: recovery exits 0, got ${recovered.status}: ${combined(recovered)}`);
    check(/RECOVERY RECEIPT/.test(combined(recovered)), `${step}: recovery prints an explicit receipt`);
    check(!fs.existsSync(path.join(crashRoot, '.publish-journal.json')), `${step}: recovery retires the active journal`);
    assertNoHalfPublishedPointer(crashRoot, step);
  }

                                                                                
                                                                               
  const tamperRoot = fixture('tampered-closeout');
  const tamperCrash = invoke(tamperRoot, 'publish', ['--transaction-test-crash-after', 'closed_out']);
  check(tamperCrash.status === 86, `tamper setup exits at closed_out, got ${tamperCrash.status}`);
  const tamperJournal = JSON.parse(fs.readFileSync(path.join(tamperRoot, '.publish-journal.json'), 'utf8'));
  const tamperManifestPath = path.resolve(tamperRoot, tamperJournal.transactionManifestRelative);
  const tamperManifest = JSON.parse(fs.readFileSync(tamperManifestPath, 'utf8'));
  tamperManifest.releaseNotes += '\nmutated after closeout';
  fs.writeFileSync(tamperManifestPath, JSON.stringify(tamperManifest, null, 2) + '\n');
  const tamperedRecovery = invoke(tamperRoot, 'recover');
  check(tamperedRecovery.status === 76, `tampered closeout recovery exits 76, got ${tamperedRecovery.status}`);
  check(/changed before pointer promotion|residue preserved/i.test(combined(tamperedRecovery)),
    'tampered closeout recovery reports preserved residue');
  check(fs.existsSync(path.join(tamperRoot, '.publish-journal.json')), 'tampered closeout journal remains for inspection');
  assertNoHalfPublishedPointer(tamperRoot, 'tampered-closeout');

                                                                              
                                                            
  const casRoot = fixture('cas');
  const cas = invoke(casRoot, 'cas-mismatch');
  check(cas.status === 75, `CAS mismatch exits 75, got ${cas.status}`);
  check(/compare-and-swap mismatch/i.test(combined(cas)), 'CAS mismatch is explicit');
  const competing = readPointer(casRoot);
  check(competing.version === '9.9.9' && competing.transactionId === 'competing-writer',
    'CAS abort preserves the competing pointer byte-for-byte');

                                                                            
                                                                        
  const artifactTamperRoot = fixture('artifact-tamper-before-promote');
  const pointerBeforeArtifactTamper = fs.readFileSync(
    path.join(artifactTamperRoot, 'prod', 'latest-prod.json'),
  );
  const artifactTamper = invoke(artifactTamperRoot, 'artifact-tamper-before-promote');
  check(artifactTamper.status === 76, `post-smoke artifact tamper exits 76, got ${artifactTamper.status}`);
  check(/artifact.*digest changed|residue preserved/i.test(combined(artifactTamper)),
    'post-smoke artifact tamper reports exact digest rejection');
  check(fs.readFileSync(path.join(artifactTamperRoot, 'prod', 'latest-prod.json')).equals(pointerBeforeArtifactTamper),
    'post-smoke artifact tamper preserves the prior pointer byte-for-byte');
  check(fs.existsSync(path.join(artifactTamperRoot, '.publish-journal.json')),
    'post-smoke artifact tamper preserves transaction residue for inspection');

                                                                                
                                                               
  const mutantRoot = fixture('mutant');
  fs.writeFileSync(path.join(mutantRoot, '.publish-journal.json'), '{"schemaVersion":"broken"}\n');
  const mutant = invoke(mutantRoot, 'recover');
  check(mutant.status !== 0, 'broken recovery input makes the recovery guard command fail');
  check(/unknown transaction residue|invalid release transaction journal/i.test(combined(mutant)),
    'broken recovery input reports unknown residue');
  check(fs.existsSync(path.join(mutantRoot, '.publish-journal.json')), 'broken recovery residue is preserved');

  console.log(`check-release-transaction: PASS (${assertions} assertions, ${RELEASE_TRANSACTION_CRASH_STEPS.length} crash cuts, lock/CAS/mutant killed)`);
} finally {
  if (lockHolder && lockHolder.exitCode == null && lockHolder.signalCode == null) {
    try { lockHolder.kill('SIGKILL'); } catch {}
    await Promise.race([
      new Promise((resolve) => lockHolder.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 2_000)),
    ]);
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
