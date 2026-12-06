#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function plainFile(file, label) {
  let stat;
  try { stat = fs.lstatSync(file); }
  catch (error) { throw new Error(`${label} is unavailable: ${error?.code || error}`); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} is not a plain file`);
}

function plainDirectory(dir, label) {
  let stat;
  try { stat = fs.lstatSync(dir); }
  catch (error) { throw new Error(`${label} is unavailable: ${error?.code || error}`); }
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${label} is not a plain directory`);
}

function plainDirectoryInside(rootDir, targetDir, label) {
  const rootPath = path.resolve(rootDir);
  const targetPath = path.resolve(targetDir);
  plainDirectory(rootPath, `${label} root`);
  const relative = path.relative(rootPath, targetPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`${label} escapes the staged transaction root`);
  }
  let cursor = rootPath;
  for (const segment of relative.split(path.sep)) {
    cursor = path.join(cursor, segment);
    plainDirectory(cursor, label);
  }
  const canonicalRoot = fs.realpathSync(rootPath);
  const canonicalTarget = fs.realpathSync(targetPath);
  const canonicalRelative = path.relative(canonicalRoot, canonicalTarget);
  if (!canonicalRelative || canonicalRelative.startsWith('..') || path.isAbsolute(canonicalRelative)) {
    throw new Error(`${label} canonical path escapes the staged transaction root`);
  }
  return targetPath;
}

function digestDirectory(dir) {
  const hash = crypto.createHash('sha256');
  let files = 0;
  let bytes = 0;
  const walk = (current, depth) => {
    if (depth > 128) throw new Error('installed tree exceeds the verification depth bound');
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      const relative = path.relative(dir, full).replace(/\\/g, '/');
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) throw new Error(`installed tree contains a symbolic link: ${relative}`);
      if (stat.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (!stat.isFile()) throw new Error(`installed tree contains an unsupported entry: ${relative}`);
      const data = fs.readFileSync(full);
      hash.update(relative);
      hash.update('\0');
      hash.update(data);
      hash.update('\0');
      files += 1;
      bytes += data.length;
    }
  };
  walk(path.resolve(dir), 0);
  return { sha256: hash.digest('hex'), files, bytes };
}

export function verifyInstalledProd({ manifestPath, installDir, transactionsRoot, expectedSourceCommit, expectedVersion }) {
  plainFile(manifestPath, 'published manifest');
  plainDirectory(installDir, 'installed Apex root');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const artifactDir = plainDirectoryInside(transactionsRoot, String(manifest?.artifactPath || ''), 'published staged artifact');
  const channelPath = path.join(installDir, 'resources', 'channel.json');
  const executablePath = path.join(installDir, 'Apex.exe');
  const appBundlePath = path.join(installDir, 'resources', 'app.asar');
  plainFile(channelPath, 'installed channel receipt');
  plainFile(executablePath, 'installed Apex executable');
  plainFile(appBundlePath, 'installed app bundle');
  const channel = JSON.parse(fs.readFileSync(channelPath, 'utf8'));
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(manifest?.manifestVersion === 2 && manifest?.channel === 'prod', 'published manifest is not the prod v2 channel');
  need(channel?.channel === 'prod', 'installed channel is not prod');
  need(channel?.version === manifest?.version, 'installed version does not match the published version');
  need(channel?.buildId === manifest?.buildId, 'installed build id does not match the published build');
  need(channel?.sourceCommit === manifest?.sourceCommit, 'installed source commit does not match the published source');
  need(manifest?.sourceCommit === expectedSourceCommit, 'published source commit does not match the expected release source');
  need(manifest?.version === expectedVersion, 'published version does not match the expected release version');
  const stagedDigest = digestDirectory(artifactDir);
  need(stagedDigest.sha256 === manifest?.artifactSha256, 'staged artifact digest does not match the published manifest');
  need(stagedDigest.files === manifest?.artifactFileCount, 'staged artifact file count does not match the published manifest');
  need(stagedDigest.bytes === manifest?.artifactSize, 'staged artifact byte count does not match the published manifest');
  const digest = digestDirectory(installDir);
  need(digest.sha256 === manifest?.artifactSha256, 'installed directory digest does not match the published artifact');
  need(digest.files === manifest?.artifactFileCount, 'installed file count does not match the published artifact');
  need(digest.bytes === manifest?.artifactSize, 'installed byte count does not match the published artifact');
  return { failures, manifest, channel, digest, stagedDigest, artifactDir, executablePath, appBundlePath };
}

function runContractFixture() {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-prod-readiness-'));
  try {
    const installDir = path.join(fixture, 'Apex-win32-x64');
    const transactionsRoot = path.join(fixture, 'release', 'staged', 'transactions');
    const artifactDir = path.join(transactionsRoot, 'prod-9.9.9-fixture', 'Apex-win32-x64');
    const resources = path.join(installDir, 'resources');
    const artifactResources = path.join(artifactDir, 'resources');
    fs.mkdirSync(resources, { recursive: true });
    fs.mkdirSync(artifactResources, { recursive: true });
    const channel = {
      channel: 'prod',
      version: '9.9.9',
      buildId: 'prod-9.9.9-fixture',
      sourceCommit: 'a'.repeat(40),
    };
    fs.writeFileSync(path.join(installDir, 'Apex.exe'), 'fixture executable');
    fs.writeFileSync(path.join(resources, 'app.asar'), 'fixture app bundle');
    fs.writeFileSync(path.join(resources, 'channel.json'), JSON.stringify(channel));
    fs.cpSync(installDir, artifactDir, { recursive: true });
    const digest = digestDirectory(installDir);
    const manifestPath = path.join(fixture, 'latest-prod.json');
    const manifest = {
      manifestVersion: 2,
      channel: 'prod',
      ...channel,
      artifactPath: artifactDir,
      artifactSha256: digest.sha256,
      artifactFileCount: digest.files,
      artifactSize: digest.bytes,
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const verify = () => verifyInstalledProd({
      manifestPath,
      installDir,
      transactionsRoot,
      expectedSourceCommit: channel.sourceCommit,
      expectedVersion: channel.version,
    });
    assert.deepEqual(verify().failures, []);

    fs.writeFileSync(path.join(resources, 'channel.json'), JSON.stringify({ ...channel, sourceCommit: 'b'.repeat(40) }));
    assert.ok(verify().failures.some((value) => value.includes('source commit')),
      'source-commit mutation survived');
    fs.writeFileSync(path.join(resources, 'channel.json'), JSON.stringify(channel));
    fs.appendFileSync(path.join(resources, 'app.asar'), 'tamper');
    assert.ok(verify().failures.some((value) => value.includes('directory digest')),
      'artifact-byte mutation survived');
    fs.writeFileSync(path.join(resources, 'app.asar'), 'fixture app bundle');
    fs.rmSync(artifactDir, { recursive: true, force: true });
    assert.throws(verify, /published staged artifact/, 'missing staged artifact mutation survived');
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
  console.log('check-apex-prod-public-readiness: PASS (contract fixture; source and artifact mutants killed)');
}

if (process.argv.includes('--live')) {
  const argument = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3) || '';
  const expectedSourceCommit = argument('expected-source-commit');
  const expectedVersion = argument('expected-version');
  if (!/^[0-9a-f]{40}$/i.test(expectedSourceCommit) || !/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
    console.error('check-apex-prod-public-readiness: FAIL');
    console.error(' - --live requires --expected-source-commit=<40 hex> and --expected-version=<x.y.z>');
    process.exit(2);
  }
  const manifestPath = path.join(root, 'release', 'prod', 'latest-prod.json');
  const installDir = path.join(root, 'release', 'prod', 'Apex-win32-x64');
  const transactionsRoot = path.join(root, 'release', 'staged', 'transactions');
  const result = verifyInstalledProd({ manifestPath, installDir, transactionsRoot, expectedSourceCommit, expectedVersion });
  if (result.failures.length) {
    console.error('check-apex-prod-public-readiness: FAIL');
    for (const failure of result.failures) console.error(` - ${failure}`);
    process.exit(1);
  }
  console.log(
    `check-apex-prod-public-readiness: PASS live v${result.manifest.version} ` +
    `(${result.digest.files} files, ${result.digest.bytes} bytes, ${result.digest.sha256.slice(0, 12)})`,
  );
} else {
  runContractFixture();
}
