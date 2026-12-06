#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { execFileSync, spawnSync } from 'node:child_process';

const root = process.cwd();
const manifestPath = path.join(root, 'release', 'prod', 'latest-prod.json');
const packagePath = path.join(root, 'package.json');
const lockPath = path.join(root, 'package-lock.json');
const LEGACY_V665 = Object.freeze({
  version: '6.6.5',
  sourceCommit: '93fc80819e33e4d6ef7940c9e56a5c2848f5e1dc',
  livePublishedAt: '2026-08-16T16:02:51.224Z',
  immutablePublishedAt: '2026-08-16T16:01:49.980Z',
});
const FIXED_CDT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{3})?-05:00$/;

function isValidFixedCdtTimestamp(value) {
  const text = String(value || '');
  const match = FIXED_CDT_PATTERN.exec(text);
  if (!match || !Number.isFinite(Date.parse(text))) return false;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12
    && day >= 1 && day <= daysInMonth[month - 1]
    && hour <= 23 && minute <= 59 && second <= 59;
}

function isExactLegacyV665Receipt(manifest, expectedPublishedAt) {
  return manifest?.version === LEGACY_V665.version
    && manifest?.sourceCommit === LEGACY_V665.sourceCommit
    && manifest?.publishedAt === expectedPublishedAt;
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

function metadataFailures(manifest, pkg, lock, headerTexts) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(manifest?.manifestVersion === 2, 'manifestVersion must be 2');
  need(manifest?.channel === 'prod', 'manifest channel must be prod');
  need(manifest?.version === pkg?.version, 'manifest/package version mismatch');
  need(lock?.version === pkg?.version && lock?.packages?.['']?.version === pkg?.version, 'package-lock version mismatch');
  need(/^prod-[0-9]+\.[0-9]+\.[0-9]+-[0-9a-f]{12}-/.test(String(manifest?.buildId || '')), 'buildId is not provenance-shaped');
  need(/^[0-9a-f]{40}$/i.test(String(manifest?.sourceCommit || '')), 'sourceCommit must be a full git SHA');
  need(manifest?.artifactKind === 'directory', 'artifactKind must be directory');
  need(/^[0-9a-f]{64}$/i.test(String(manifest?.artifactSha256 || '')), 'artifact hash must be SHA-256');
  need(Number.isSafeInteger(manifest?.artifactSize) && manifest.artifactSize > 0, 'artifact size must be positive');
  need(Number.isSafeInteger(manifest?.artifactFileCount) && manifest.artifactFileCount > 0, 'artifact file count must be positive');
  const fixedCdtPublishedAt = isValidFixedCdtTimestamp(manifest?.publishedAt);
  const knownLegacyUtcReceipt = isExactLegacyV665Receipt(manifest, LEGACY_V665.livePublishedAt);
  need(fixedCdtPublishedAt || knownLegacyUtcReceipt, 'publishedAt must be fixed-CDT ISO time');
  const notes = String(manifest?.releaseNotes || '');
  need(notes.includes(`# Apex v${pkg?.version}`), 'release notes must name the published version');
  need(notes.includes('## Changes') && notes.includes('## Security'), 'release notes must include Changes and Security');
  need(notes !== `Apex prod v${pkg?.version}`, 'bare fallback release notes are not enough');
  for (const [name, text] of Object.entries(headerTexts)) {
    need(text.includes(`CURRENT SHIPPED HEAD = v${pkg?.version} @ ${manifest?.sourceCommit}`), name + ' is not pinned to exact published source');
  }
  const receipt = manifest?.releaseTransaction;
                                                                         
                                                                              
                       
  if (receipt != null) {
    need(receipt?.schemaVersion === 'release_transaction_v1', 'release transaction receipt schema mismatch');
    need(receipt?.transactionId === manifest?.transactionId, 'release transaction receipt id mismatch');
    need(receipt?.version === manifest?.version && receipt?.sourceCommit === manifest?.sourceCommit,
      'release transaction receipt provenance mismatch');
    need(receipt?.outcome === 'published', 'live release transaction outcome must be published');
    need(typeof receipt?.guardReceipt === 'string' && receipt.guardReceipt.length > 0,
      'release transaction guard receipt is missing');
    need(typeof receipt?.smokeReceipt === 'string' && receipt.smokeReceipt.length > 0,
      'release transaction smoke receipt is missing');
                                                                                     
    need(receipt?.crashContinuityReceipt?.schemaVersion === 'crash_restart_continuity_v1'
      && receipt?.crashContinuityReceipt?.status === 'passed'
      && receipt?.crashContinuityReceipt?.artifactDigest === receipt?.buildReceipt?.artifactDigest
      && receipt?.crashContinuityReceipt?.manifestArtifactSha256 === manifest?.artifactSha256
      && /^[0-9a-f]{64}$/i.test(String(receipt?.crashContinuityReceipt?.receiptDigest || '')),
    'release transaction crash continuity receipt is missing or not artifact-bound');
    need(Array.isArray(receipt?.steps) && receipt.steps.includes('closed_out') && receipt.steps.includes('pointer_promoted'),
      'release transaction receipt is missing closeout or promotion steps');
    need(/^[0-9a-f]{64}$/i.test(String(receipt?.digests?.artifactManifest || '')),
      'release transaction artifact-manifest digest is missing');
    need(/^[0-9a-f]{64}$/i.test(String(receipt?.digests?.closeoutArtifact || '')),
      'release transaction closeout-artifact digest is missing');
  }
  return failures;
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const headers = Object.fromEntries(['CLAUDE.md', 'AGENTS.md', 'CODEX.md'].map((name) => [
  name,
  fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n'),
]));

const failures = metadataFailures(manifest, pkg, lock, headers);
const artifactPath = path.resolve(String(manifest.artifactPath || ''));
const transactionsRoot = path.resolve(root, 'release', 'staged', 'transactions');
const rel = path.relative(transactionsRoot, artifactPath);
if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) failures.push('artifact path escapes immutable transactions root');
else if (!fs.existsSync(path.join(artifactPath, 'Apex.exe'))) failures.push('staged Apex.exe is missing');
else {
  const actual = hashDirectory(artifactPath);
  if (actual.sha256 !== manifest.artifactSha256) failures.push('artifact SHA-256 does not match served directory');
  if (actual.bytes !== manifest.artifactSize) failures.push('artifact byte count does not match manifest');
  if (actual.files !== manifest.artifactFileCount) failures.push('artifact file count does not match manifest');
  if (manifest.releaseTransaction) {
    const transactionManifestPath = path.join(path.dirname(artifactPath), 'transaction-manifest.json');
    if (!fs.existsSync(transactionManifestPath)) failures.push('immutable transaction manifest is missing');
    else {
      const transactionManifest = JSON.parse(fs.readFileSync(transactionManifestPath, 'utf8'));
      const immutableFixedCdt = isValidFixedCdtTimestamp(transactionManifest.publishedAt);
      const immutableKnownLegacy = isExactLegacyV665Receipt(transactionManifest, LEGACY_V665.immutablePublishedAt);
      if (!immutableFixedCdt && !immutableKnownLegacy) failures.push('immutable transaction publishedAt is not fixed CDT');
      const transactionReceipt = transactionManifest.releaseTransaction;
      if (transactionReceipt?.transactionId !== manifest.transactionId) failures.push('immutable transaction receipt id mismatch');
      if (transactionReceipt?.outcome !== 'complete') failures.push('immutable transaction receipt is not complete');
      if (!transactionReceipt?.steps?.includes('ledger_projected') || !transactionReceipt?.steps?.includes('complete')) {
        failures.push('immutable transaction receipt lacks ledger projection or completion');
      }
      if (!/^[0-9a-f]{64}$/i.test(String(transactionReceipt?.digests?.newPointer || ''))) {
        failures.push('immutable transaction receipt lacks the promoted pointer digest');
      }
    }
  }
}

if (/^[0-9a-f]{40}$/i.test(String(manifest.sourceCommit || ''))) {
  const commit = spawnSync('git', ['cat-file', '-e', manifest.sourceCommit + '^{commit}'], { cwd: root, windowsHide: true });
  if (commit.status !== 0) failures.push('manifest sourceCommit is not a local commit');
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', manifest.sourceCommit, 'HEAD'], { cwd: root, windowsHide: true });
  if (ancestor.status !== 0) failures.push('manifest sourceCommit is not an ancestor of HEAD');
}
const dirty = execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: root, encoding: 'utf8' }).trim();
if (dirty) failures.push('working tree is not clean after publish');

const alternateSource = 'f'.repeat(40);
const alternateHeaders = Object.fromEntries(Object.entries(headers).map(([name, text]) => [
  name,
  text.replace(manifest.sourceCommit, alternateSource),
]));
const mutants = [
  ['version mismatch', { ...manifest, version: '0.0.0' }, pkg, lock, headers],
  ['plain artifact hash', { ...manifest, artifactSha256: 'not-a-hash' }, pkg, lock, headers],
  ['bare notes', { ...manifest, releaseNotes: `Apex prod v${pkg.version}` }, pkg, lock, headers],
  ['stale header', manifest, pkg, lock, { ...headers, 'AGENTS.md': headers['AGENTS.md'].replace(manifest.sourceCommit, '0'.repeat(40)) }],
  ['UTC publication time', { ...manifest, publishedAt: '2026-08-17T00:01:02.003Z', sourceCommit: alternateSource }, pkg, lock, alternateHeaders],
  ['invalid calendar publication time', { ...manifest, publishedAt: '2026-99-99T99:99:99-05:00', sourceCommit: alternateSource }, pkg, lock, alternateHeaders],
  ['legacy publication time bypass', { ...manifest, publishedAt: 'not-a-timestamp' }, pkg, lock, headers],
];
for (const [label, m, p, l, h] of mutants) {
  if (metadataFailures(m, p, l, h).length === 0) failures.push('mutation survived: ' + label);
}
for (const publishedAt of [undefined, 'not-a-timestamp', '2026-08-16T16:02:51.223Z']) {
  if (isExactLegacyV665Receipt({
    version: LEGACY_V665.version,
    sourceCommit: LEGACY_V665.sourceCommit,
    publishedAt,
  }, LEGACY_V665.livePublishedAt)) failures.push('mutation survived: legacy publication time exception');
}

if (failures.length) {
  console.error('release closeout FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`release closeout passed (v${manifest.version}, ${manifest.artifactFileCount} files, hash/source/headers/notes/clean tree; ${mutants.length + 3}/${mutants.length + 3} mutations killed)`);
