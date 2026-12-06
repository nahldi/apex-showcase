#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE_UNDER_GUARD = '../electron/coldStore.ts';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'coldStore.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-cold-store-'));

async function loadModule(text) {
  const outfile = join(buildDir, `cold-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'coldStore.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

async function contract(mod) {
  const failures = [];
  const testRoot = mkdtempSync(join(tmpdir(), 'apex-cold-runtime-'));
  try {
    const plainUser = join(testRoot, 'plain-user');
    mkdirSync(plainUser);
    const plain = mod.resolveColdStoreRoot(plainUser);
    if (plain.root !== resolve(plainUser) || plain.isFallback) failures.push('default root is not userData');

    const configuredUser = join(testRoot, 'configured-user');
    const configuredA = join(testRoot, 'configured-a');
    const configuredB = join(testRoot, 'configured-b');
    mkdirSync(configuredUser);
    const chosen = mod.resolveColdStoreRoot(configuredUser, configuredA);
    if (chosen.root !== resolve(configuredA) || chosen.isFallback) failures.push('writable configured root was not selected');
    const roots = mod.getColdStoreReadRoots(chosen.root);
    if (roots[0] !== resolve(configuredA) || !roots.includes(resolve(configuredUser))) failures.push('configured root lost its userData read alias');
    const sticky = mod.resolveColdStoreRoot(configuredUser, configuredB);
    if (sticky.root !== resolve(configuredA)) failures.push('process switched cold-store write roots after selection');

    const fallbackUser = join(testRoot, 'fallback-user');
    const blocked = join(testRoot, 'not-a-directory');
    mkdirSync(fallbackUser);
    writeFileSync(blocked, 'block mkdir', 'utf8');
    const fallback = mod.resolveColdStoreRoot(fallbackUser, blocked);
    if (fallback.root !== resolve(fallbackUser) || !fallback.isFallback) failures.push('unusable configured root did not fail over truthfully');
    const fallbackReads = mod.getColdStoreReadRoots(fallback.root);
    if (!fallbackReads.includes(resolve(blocked))) failures.push('fallback forgot the configured root as a read alias');
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source)));
  const mutations = [
    ['stickiness removed', (text) => text.replace('if (sticky) return { ...sticky };', 'if (false && sticky) return { ...sticky };')],
    ['fallback lied', (text) => text.replace('{ root: userRoot, isFallback: true }', '{ root: userRoot, isFallback: false }')],
    ['fallback alias dropped', (text) => text.replace('[configuredRoot]);', '[]);')],
  ];
  for (const [label, mutate] of mutations) {
    const changed = mutate(source);
    if (changed === source) {
      failures.push(`mutation setup failed: ${label}`);
      continue;
    }
    if ((await contract(await loadModule(changed))).length === 0) failures.push(`mutation survived: ${label}`);
  }
  if (failures.length) {
    console.error('cold-store boundary guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('cold-store boundary guard passed (writability + sticky write root + read aliases + truthful fallback; 3/3 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
