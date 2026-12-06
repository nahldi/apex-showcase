#!/usr/bin/env node

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveDevArtifact } from './dev-package-artifact.mjs';
import {
  captureDevArtifactSourceBinding,
  devArtifactMatchesCandidate,
} from './lib/dev-artifact-freshness.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const releaseRoot = path.join(root, 'release', 'dev');
const latestPath = path.join(releaseRoot, 'latest-dev.json');
const totalDeadline = Date.now() + 8 * 60_000;

const checks = [
  ['mobile relay live reconnect', 'scripts/check-mobile-relay-live-reconnect.mjs', 120_000, /check-mobile-relay-live-reconnect: PASS/],
  ['runtime mobile security', 'scripts/check-runtime-mobile-security-repairs.mjs', 90_000, /check-runtime-mobile-security-repairs: PASS/],
  ['VANTAGE backend ownership', 'scripts/check-vantage-backend-ownership.mjs', 120_000, /ALL VANTAGE BACKEND OWNERSHIP CHECKS PASSED/],
  ['palette ranking', 'scripts/check-palette-ranking.mjs', 90_000, /check:palette-ranking PASS/],
  ['Claude API-key contract', 'scripts/check-claude-oauth-subscription.mjs', 90_000, /check-claude-oauth-subscription: PASS/],
  ['error surfacing', 'scripts/check-error-surfacing.mjs', 90_000, /check:error-surfacing OK/],
  ['renderer failure truth', 'scripts/check-renderer-failure-truth.mjs', 90_000, /check-renderer-failure-truth: PASS/],
  ['modal route contract', 'scripts/shot-modals.mjs', 90_000, /shot-modals: PASS source contract/],
  ['update restart liveness', 'scripts/check-update-restart-liveness.mjs', 120_000, /check-update-restart-liveness: PASS/],
  ['TypeScript', 'node_modules/typescript/bin/tsc', 180_000, null, ['-b', '--pretty', 'false']],
];

function readJson(file, label) {
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${label} is unreadable: ${error instanceof Error ? error.message : String(error)}`);
  }
  assert.ok(value && typeof value === 'object' && !Array.isArray(value), `${label} must be a JSON object`);
  return value;
}

function sha256Bytes(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function sha256File(file) {
  return sha256Bytes(fs.readFileSync(file));
}

function normalizedPath(value) {
  return path.resolve(String(value || '')).replaceAll('\\', '/').toLowerCase();
}

function remainingBefore(deadline, stage) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error(`readiness deadline expired ${stage}`);
  return remaining;
}

function collectPlainFiles(directory, deadline) {
  const files = [];
  const visit = (current) => {
    remainingBefore(deadline, `while enumerating ${current}`);
    const entries = fs.readdirSync(current, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      remainingBefore(deadline, `while enumerating ${current}`);
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Dev artifact contains a linked entry: ${full}`);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) files.push(full);
      else throw new Error(`Dev artifact contains a non-plain entry: ${full}`);
    }
  };
  visit(directory);
  return files;
}

export function hashReadable(input, hash, deadline, label) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let settled = false;
    const timer = setTimeout(() => {
      input.destroy(new Error(`readiness deadline expired while hashing ${label}`));
    }, remainingBefore(deadline, `before hashing ${label}`));
    const settle = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    input.on('data', (chunk) => {
      hash.update(chunk);
      bytes += chunk.length;
    });
    input.on('error', (error) => settle(reject, error));
    input.on('end', () => settle(resolve, bytes));
    input.on('close', () => {
      if (!settled) settle(reject, new Error(`artifact stream closed before hashing completed: ${label}`));
    });
  });
}

async function hashDirectory(directory, deadline) {
  const rootDirectory = fs.realpathSync(directory);
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  let files = 0;
  for (const file of collectPlainFiles(rootDirectory, deadline)) {
    const relative = path.relative(rootDirectory, file).replaceAll('\\', '/');
    hash.update(relative);
    hash.update('\0');
    bytes += await hashReadable(fs.createReadStream(file), hash, deadline, relative);
    hash.update('\0');
    files += 1;
  }
  remainingBefore(deadline, 'after hashing the Dev artifact');
  return { sha256: hash.digest('hex'), bytes, files };
}

function gitHead() {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
  }).trim();
}

function requireGuardFiles() {
  const files = checks.map(([, relative]) => relative);
  for (const relative of files) {
    const full = path.join(root, relative);
    assert.ok(fs.existsSync(full), `required readiness guard is missing: ${relative}`);
    assert.ok(fs.statSync(full).isFile(), `required readiness guard is not a file: ${relative}`);
  }
  return new Map(files.map((relative) => [relative, sha256File(path.join(root, relative))]));
}

function assertGuardFilesUnchanged(before) {
  for (const [relative, digest] of before) {
    const full = path.join(root, relative);
    assert.ok(fs.existsSync(full), `readiness guard disappeared during the run: ${relative}`);
    assert.equal(sha256File(full), digest, `readiness guard changed during the run: ${relative}`);
  }
}

function pointerReceipt(artifact, latest, channel) {
  const pointer = artifact.pointer;
  assert.equal(artifact.source, 'pointer', 'Dev readiness requires the durable current-dev.json pointer');
  assert.equal(pointer?.schemaVersion, 1, 'current-dev.json schemaVersion must be 1');
  assert.equal(latest.manifestVersion, 1, 'latest-dev.json manifestVersion must be 1');
  assert.equal(latest.channel, 'dev', 'latest-dev.json must name the dev channel');
  assert.equal(latest.artifactKind, 'directory', 'latest-dev.json must name a directory artifact');
  assert.equal(channel.schemaVersion, 2, 'packaged channel.json schemaVersion must be 2');
  assert.equal(channel.channel, 'dev', 'packaged channel.json must name the dev channel');
  assert.equal(normalizedPath(latest.artifactPath), normalizedPath(artifact.artifactPath), 'latest manifest points at a different Dev artifact');
  assert.equal(pointer.buildId, latest.buildId, 'current pointer and latest manifest buildId differ');
  assert.equal(pointer.buildId, channel.buildId, 'current pointer and packaged channel buildId differ');
  assert.equal(pointer.sourceCommit, latest.sourceCommit, 'current pointer and latest manifest sourceCommit differ');
  assert.equal(pointer.sourceCommit, channel.sourceCommit, 'current pointer and packaged channel sourceCommit differ');
  assert.equal(latest.version, channel.version, 'latest manifest and packaged channel version differ');
  assert.match(String(pointer.buildId || ''), /^dev-[a-z0-9-]+$/i, 'Dev buildId is missing or malformed');
  assert.match(String(latest.artifactSha256 || ''), /^[0-9a-f]{64}$/i, 'latest artifact digest is missing or malformed');
  assert.ok(Number.isSafeInteger(latest.artifactSize) && latest.artifactSize > 0, 'latest artifact byte count is invalid');
  assert.ok(Number.isSafeInteger(latest.artifactFileCount) && latest.artifactFileCount > 0, 'latest artifact file count is invalid');
}

function sourceReceipt(artifact) {
  const head = gitHead();
  assert.equal(artifact.pointer?.sourceCommit, head, 'Dev artifact is stale: sourceCommit does not match git HEAD');
  const candidate = captureDevArtifactSourceBinding(root);
  assert.ok(
    devArtifactMatchesCandidate(artifact.pointer, candidate),
    `Dev artifact is stale: candidate source binding ${candidate.runtimeDirtyDigest} does not match current-dev.json`,
  );
  return candidate;
}

function outputTail(result) {
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim();
  return output.split(/\r?\n/).filter(Boolean).slice(-8).join('\n');
}

function runCheck(label, relative, timeoutMs, successPattern, args = []) {
  const remaining = totalDeadline - Date.now();
  assert.ok(remaining > 0, `readiness deadline expired before ${label}`);
  const timeout = Math.max(1, Math.min(timeoutMs, remaining));
  const started = Date.now();
  const result = spawnSync(process.execPath, [relative, ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  const elapsedMs = Date.now() - started;
  if (result.error || !Object.is(result.status, 0)) {
    const cause = result.error?.message || `exit ${result.status}`;
    throw new Error(`${label} failed (${cause}, ${elapsedMs} ms)\n${outputTail(result)}`.trim());
  }
  const combinedOutput = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (successPattern && (!successPattern.test(combinedOutput) || /\bskipp(?:ed|ing)\b/i.test(combinedOutput))) {
    throw new Error(`${label} did not produce its required success receipt\n${outputTail(result)}`.trim());
  }
  const tail = outputTail(result).split(/\r?\n/).slice(-2).join(' | ');
  console.log(`  PASS ${label} (${elapsedMs} ms)${tail ? `: ${tail}` : ''}`);
}

async function main() {
  const guardDigests = requireGuardFiles();
  assert.ok(fs.existsSync(latestPath), 'release/dev/latest-dev.json is missing');
  const artifact = resolveDevArtifact(root, { strictPointer: true });
  const asarPath = path.join(artifact.artifactPath, 'resources', 'app.asar');
  const channelPath = path.join(artifact.artifactPath, 'resources', 'channel.json');
  assert.ok(fs.existsSync(artifact.executablePath), 'pointed Apex Dev executable is missing');
  assert.ok(fs.existsSync(asarPath), 'pointed Apex Dev app.asar is missing');
  assert.ok(fs.existsSync(channelPath), 'pointed Apex Dev channel.json is missing');

  const pointerDigest = sha256File(artifact.pointerPath);
  const latestDigest = sha256File(latestPath);
  const latest = readJson(latestPath, 'release/dev/latest-dev.json');
  const channel = readJson(channelPath, 'packaged resources/channel.json');
  pointerReceipt(artifact, latest, channel);

  const packaged = await hashDirectory(artifact.artifactPath, totalDeadline);
  assert.equal(packaged.sha256, latest.artifactSha256, 'Dev artifact bytes do not match latest-dev.json');
  assert.equal(packaged.bytes, latest.artifactSize, 'Dev artifact byte count does not match latest-dev.json');
  assert.equal(packaged.files, latest.artifactFileCount, 'Dev artifact file count does not match latest-dev.json');
  console.log(
    `  PASS Dev artifact ${latest.buildId} (${packaged.files} files, ${packaged.bytes} bytes, sha256 ${packaged.sha256})`,
  );
  const sourceBinding = sourceReceipt(artifact);

  for (const check of checks) runCheck(...check);

  const endArtifact = resolveDevArtifact(root, { strictPointer: true });
  assert.equal(sha256File(endArtifact.pointerPath), pointerDigest, 'current-dev.json changed during the readiness run');
  assert.equal(sha256File(latestPath), latestDigest, 'latest-dev.json changed during the readiness run');
  assert.equal(normalizedPath(endArtifact.artifactPath), normalizedPath(artifact.artifactPath), 'active Dev artifact changed during the readiness run');
  const endBinding = sourceReceipt(endArtifact);
  assert.deepEqual(endBinding, sourceBinding, 'candidate source changed during the readiness run');
  assertGuardFilesUnchanged(guardDigests);

  console.log(
    `check-apex-dev-public-readiness: PASS (${checks.length} focused checks, build ${latest.buildId}, source ${sourceBinding.runtimeDirtyDigest})`,
  );
}

const isDirectExecution = Boolean(
  process.argv[1]
  && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)),
);
if (isDirectExecution) {
  main().catch((error) => {
    console.error(`check-apex-dev-public-readiness: FAIL: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
