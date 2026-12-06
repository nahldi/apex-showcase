#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const checks = [
  'check-context-conservation.mjs',
  'check-context-model-matrix.mjs',
  'check-context-inspector.mjs',
  'check-context-inspector-audit.mjs',
  'check-context-poisoning.mjs',
  'check-context-supersession.mjs',
  'check-context-compaction-gauntlet.mjs',
  'check-context-deletion-redaction.mjs',
  'check-context-token-efficiency.mjs',
  'check-context-exact-once.mjs',
  'check-context-causal-dependencies.mjs',
  'check-context-proof-obligations.mjs',
];

let failed = 0;
for (const name of checks) {
  const result = spawnSync(process.execPath, [path.join(scriptsDir, name)], {
    cwd: path.resolve(scriptsDir, '..'),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim();
  if (result.status === 0) {
    console.log(`PASS ${name}${output ? `\n${output}` : ''}`);
    continue;
  }
  failed += 1;
  const timeout = result.error?.code === 'ETIMEDOUT' ? ' (deadline exceeded)' : '';
  console.error(`FAIL ${name}${timeout}${output ? `\n${output}` : ''}`);
}

if (failed) {
  console.error(`context intelligence: ${failed}/${checks.length} checks failed`);
  process.exit(1);
}
console.log(`context intelligence: all ${checks.length} checks pass`);
