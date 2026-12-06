#!/usr/bin/env node
import { build } from 'esbuild';
import fs from 'node:fs';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE_UNDER_GUARD = '../electron/durableFs.ts';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'durableFs.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-durable-fs-'));

async function loadModule(text) {
  const outfile = join(buildDir, `durable-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'durableFs.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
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
  const testRoot = mkdtempSync(join(tmpdir(), 'apex-durable-runtime-'));
  const originalWrite = fs.writeSync;
  const originalFsync = fs.fsyncSync;
  const originalRename = fs.renameSync;
  try {
    const partialPath = join(testRoot, 'partial.bin');
    const fd = fs.openSync(partialPath, 'w+');
    try {
      fs.writeSync = (handle, buffer, offset, length, position) =>
        originalWrite(handle, buffer, offset, Math.min(length, 2), position);
      const count = mod.writeAllSync(fd, Buffer.from('abcdef', 'utf8'));
      if (count !== 6) failures.push(`short-write loop reported ${count}, expected 6`);
    } finally {
      fs.writeSync = originalWrite;
      fs.closeSync(fd);
    }
    if (readFileSync(partialPath, 'utf8') !== 'abcdef') failures.push('short-write loop truncated the payload');

    const zeroPath = join(testRoot, 'zero.bin');
    const zeroFd = fs.openSync(zeroPath, 'w+');
    try {
      fs.writeSync = () => 0;
      let threw = false;
      try { mod.writeAllSync(zeroFd, 'x'); } catch { threw = true; }
      if (!threw) failures.push('zero-progress write did not throw');
    } finally {
      fs.writeSync = originalWrite;
      fs.closeSync(zeroFd);
    }

    const target = join(testRoot, 'state.json');
    fs.writeFileSync(target, 'old', 'utf8');
    let fsyncs = 0;
    fs.fsyncSync = (handle) => { fsyncs += 1; return originalFsync(handle); };
    mod.atomicReplaceFileSync(target, 'new');
    fs.fsyncSync = originalFsync;
    if (readFileSync(target, 'utf8') !== 'new' || fsyncs !== 1) failures.push('atomic replace did not fsync exactly once before commit');

    fs.writeFileSync(target, 'last-known-good', 'utf8');
    fs.renameSync = (from, to) => {
      if (to === target) throw new Error('forced rename failure');
      return originalRename(from, to);
    };
    let renameThrew = false;
    try { mod.atomicReplaceFileSync(target, 'uncommitted'); } catch { renameThrew = true; }
    fs.renameSync = originalRename;
    if (!renameThrew) failures.push('forced rename failure did not escape');
    if (readFileSync(target, 'utf8') !== 'last-known-good') failures.push('rename failure destroyed the last-known-good target');
    const leftovers = readdirSync(testRoot).filter((name) => name.startsWith(basename(target) + '.') && name.endsWith('.tmp'));
    if (leftovers.length) failures.push('atomic replace left temp files after failure');
  } catch (error) {
    failures.push(`runtime probe threw: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    fs.writeSync = originalWrite;
    fs.fsyncSync = originalFsync;
    fs.renameSync = originalRename;
    rmSync(testRoot, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source)));
  const mutations = [
    ['short-write loop collapsed', (text) => text.replace('while (written < data.length)', 'if (written < data.length)')],
    ['fsync removed', (text) => text.replace('fs.fsyncSync(fd);', 'void fd;')],
    ['target deleted before commit', (text) => text.replace('fs.renameSync(tmp, file);', 'fs.unlinkSync(file); fs.renameSync(tmp, file);')],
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
    console.error('durable-fs boundary guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('durable-fs boundary guard passed (short writes + fsync + atomic failure preservation; 3/3 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
