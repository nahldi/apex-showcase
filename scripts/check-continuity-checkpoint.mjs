#!/usr/bin/env node
                                                                               
                                                                                   
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const digestSource = readFileSync(new URL('../electron/continuityDigest.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(pkg.scripts?.['check:continuity-checkpoint'] === 'node scripts/check-continuity-checkpoint.mjs',
  'package.json must register check:continuity-checkpoint');
need(/export function formatContinuityDigestPostlude\(/.test(digestSource),
  'continuityDigest must export a deterministic postlude formatter');
need(/CONTINUITY_POSTLUDE_MAX_CHARS/.test(digestSource) && /source=apex-continuity-digest/.test(digestSource),
  'continuity postlude must be bounded and source-stamped');

const todoStart = main.lastIndexOf("if (name === 'todo_write')");
const todoBody = todoStart >= 0 ? main.slice(todoStart, todoStart + 5_000) : '';
need(/continuityDigestStore\.update\(baseSid/.test(todoBody) && /continuityDigestStore\.flushNow\(baseSid\)/.test(todoBody),
  'todo_write must immediately update and flush its session digest');
need(/function hydrateLastTodosFromDigest\(/.test(main), 'lazy todo hydration helper must exist');
need(/agent:getTodos[\s\S]{0,500}hydrateLastTodosFromDigest/.test(main),
  'agent:getTodos must lazily hydrate todos from the digest after restart');

const catchAnchor = "const visibleError = livenessExpiredReason";
const errorBody = main.slice(main.indexOf(catchAnchor), main.indexOf(catchAnchor) + 5_000);
const updateAt = errorBody.indexOf('continuityDigestStore.update');
const flushAt = errorBody.indexOf('continuityDigestStore.flushNow');
const emitAt = errorBody.indexOf("safeEmit('error'");
need(updateAt >= 0 && flushAt > updateAt && emitAt > flushAt,
  'terminal stream errors must update+flush continuity before the visible error settles');
need(/formatContinuityDigestPostlude/.test(main) && /compactionContinuityPostlude/.test(main),
  'compaction must append the deterministic continuity digest postlude');

try {
  const js = ts.transpileModule(digestSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const realRequire = (id) => {
    if (id === './durableFs.js') return { writeAllSync: (fd, data, offset = 0) => {
      const fs = require('node:fs');
      let written = 0;
      const bytes = Buffer.from(data);
      while (written < bytes.length) written += fs.writeSync(fd, bytes, written, bytes.length - written, offset + written);
    } };
    return require(id);
  };
  new Function('require', 'module', 'exports', js)(realRequire, module, module.exports);
  const { ContinuityDigestStore, formatContinuityDigestPostlude } = module.exports;
  const root = mkdtempSync(join(tmpdir(), 'apex-continuity-check-'));
  try {
    const store = new ContinuityDigestStore(root, { debounceMs: 60_000 });
    store.update('s1', { title: 'T', goal: 'G', status: 'active', todos: [{ content: 'ship', status: 'in_progress' }] });
    store.flushNow('s1');
    const reloaded = new ContinuityDigestStore(root).readDigest('s1');
    need(reloaded?.todos?.[0]?.content === 'ship', 'flushNow must persist todos for restart hydration');
    const a = formatContinuityDigestPostlude(reloaded);
    const b = formatContinuityDigestPostlude(reloaded);
    need(a === b, 'continuity postlude must be deterministic for identical input');
    need(a.length <= 8_000, 'continuity postlude must remain bounded to 8000 chars');
    need(a.includes('source=apex-continuity-digest') && a.includes('todos:'),
      'continuity postlude must carry source provenance and structured todos');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
} catch (error) {
  failures.push(`continuity module execution failed: ${error instanceof Error ? error.message : String(error)}`);
}

if (process.argv.includes('--typescript')) {
  const host = ts.createSolutionBuilderHost(ts.sys, undefined, (diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    const where = diagnostic.file && typeof diagnostic.start === 'number'
      ? (() => { const pos = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start); return `${diagnostic.file.fileName}:${pos.line + 1}:${pos.character + 1}: `; })()
      : '';
    console.error(where + message);
  });
  const builder = ts.createSolutionBuilder(host, ['tsconfig.json'], { pretty: false });
  need(builder.build() === 0, 'TypeScript solution build must pass');
}

if (failures.length) {
  for (const failure of failures) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('check-continuity-checkpoint: PASS' + (process.argv.includes('--typescript') ? ' + TypeScript' : ''));
