#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE_UNDER_GUARD = '../electron/sessionIndexMerge.ts';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'sessionIndexMerge.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-session-merge-'));

async function loadModule(text) {
  const outfile = join(buildDir, `merge-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'sessionIndexMerge.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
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
  const localA = {
    id: 'a',
    title: 'local title',
    updatedAt: 10,
    lastActivityAt: 20,
    draft: 'newer local draft',
    draftUpdatedAt: 30,
    messages: [{
      id: 'm1',
      role: 'assistant',
      content: 'the longer complete answer',
      usage: { input_tokens: 9, output_tokens: 5 },
      toolCalls: [{ id: 'tool1', name: 'read', inProgress: false, result: 'complete result' }],
    }],
    queued: ['send me'],
    queuedEntries: [{ id: 'queue_1_a', text: 'send me' }],
    checkpoints: [{ id: 'cp1', label: 'before', ts: 1, messages: 1, snapshot: [{ id: 'm1' }] }],
  };
  const localB = { id: 'b', title: 'must survive', updatedAt: 1, lastActivityAt: 1, messages: [] };
  const incomingA = {
    id: 'a',
    title: 'older metadata',
    updatedAt: 9,
    lastActivityAt: 20,
    draft: 'stale draft',
    draftUpdatedAt: 5,
    messages: [{
      id: 'm1',
      role: 'assistant',
      content: 'short',
      usage: { input_tokens: 2, output_tokens: 3 },
      toolCalls: [{ id: 'tool1', name: 'read', inProgress: true }],
    }],
    queuedEntryTombstones: ['queue_1_a'],
    checkpointTombstones: [{ id: 'cp1', deletedAt: 40 }],
  };
  const result = mod.mergeSessionStoreDelta(
    { version: 7, sessions: [localA, localB] },
    { version: 8, sessions: [incomingA] },
    { dirtyIds: ['a'] },
  );
  const a = result.store.sessions.find((session) => session.id === 'a');
  const b = result.store.sessions.find((session) => session.id === 'b');
  if (!a || !b) failures.push('partial delta removed an unrelated canonical session');
  if (result.allDirty || result.changedIds.join(',') !== 'a') failures.push('partial delta metadata is dishonest');
  if (a?.draft !== 'newer local draft') failures.push('older field clock overwrote newer draft');
  if (a?.messages?.[0]?.content !== 'the longer complete answer') failures.push('equal-clock transcript regressed complete content');
  if (a?.messages?.[0]?.usage?.input_tokens !== 9) failures.push('equal-clock usage regressed a monotonic counter');
  if (a?.messages?.[0]?.toolCalls?.[0]?.result !== 'complete result') failures.push('equal-clock tool progress regressed a terminal result');
  if ((a?.queuedEntries || []).length || (a?.queued || []).length) failures.push('queue tombstone did not prevent resurrection');
  if ((a?.checkpoints || []).length) failures.push('checkpoint tombstone did not prevent resurrection');
  if (!a?.checkpointTombstones?.some((item) => item.id === 'cp1')) failures.push('checkpoint tombstone was not retained');
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source)));
  const mutations = [
    ['partial delta became full replacement', (text) => text.replace('const allDirty = !explicitPartial;', 'const allDirty = true;')],
    ['content monotonicity reversed', (text) => text.replace('incomingContent.length >= localContent.length', 'incomingContent.length <= localContent.length')],
    ['queue OR-set merge removed', (text) => text.replace('merged = mergeQueueMetadata(merged, local, incoming);', 'void mergeQueueMetadata;')],
    ['checkpoint OR-set merge removed', (text) => text.replace('merged = mergeCheckpointMetadata(merged, local, incoming);', 'void mergeCheckpointMetadata;')],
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
    console.error('session-index merge boundary guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('session-index merge boundary guard passed (partial isolation + monotonic progress + queue/checkpoint tombstones; 4/4 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
