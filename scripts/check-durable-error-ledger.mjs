#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'tokenUsageLedger.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-token-ledger-'));

async function loadModule(text) {
  const outfile = join(buildDir, `ledger-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: {
      contents: text + "\nexport { setErrorLogDir, readAppErrors } from './errorLog.ts';\n",
      sourcefile: 'tokenUsageLedger.ts',
      resolveDir: join(root, 'electron'),
      loader: 'ts',
    },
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
  const testRoot = mkdtempSync(join(tmpdir(), 'apex-ledger-failure-'));
  const usageDir = join(testRoot, 'usage');
  const errorDir = join(testRoot, 'errors');
  try {
    mkdirSync(usageDir, { recursive: true });
                                                            
    mkdirSync(join(usageDir, 'token-usage.json'));
    mod.setErrorLogDir(errorDir);
    mod.setTokenUsageDir(usageDir);
    mod.recordTurnTokens({ provider: 'openai', input: 7, output: 3 });
    mod.flushTokenUsage();

    const errors = mod.readAppErrors(10, { dir: errorDir });
    if (!errors.some((entry) => entry.kind === 'token-usage-persist' && entry.severity === 'error')) {
      failures.push('persistence failure did not reach the durable error ledger');
    }
    const leftovers = readdirSync(usageDir).filter((name) => name.includes('.tmp-'));
    if (leftovers.length) failures.push(`failed write left temp files: ${leftovers.join(', ')}`);
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source)));
  const mutations = [
    ['durable error call removed', (text) => text.replace('recordAppError({', 'void ({')],
    ['failed temp cleanup removed', (text) => text.replace('if (tmp) fs.rmSync(tmp, { force: true });', 'if (false) fs.rmSync(tmp, { force: true });')],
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
    console.error('durable token-ledger error guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('durable token-ledger error guard passed (rename failure is logged and temp-clean; 2/2 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
