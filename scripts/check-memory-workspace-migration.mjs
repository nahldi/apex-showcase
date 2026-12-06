#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleImport } from './check-context-conservation.mjs';

const MODULE = 'electron/memoryWorkspaceMigration.ts';
const MAIN = 'electron/main.ts';
const MARKER = 'export const LEGACY_MEMORY_QUARANTINE = true as const';
let mutationsKilled = 0;

function assertMainWiring(source) {
  assert.match(source, /import \{ claimLegacyMemoryEntry, readWorkspaceMemoryEntry \} from '\.\/memoryWorkspaceMigration\.js';/,
    'main must import both workspace migration decisions');
  const putStart = source.indexOf("if (name === 'memory_put') {");
  const getStart = source.indexOf("if (name === 'memory_get') {", putStart);
  const listStart = source.indexOf("if (name === 'memory_list') {", getStart);
  assert.ok(putStart >= 0 && getStart > putStart && listStart > getStart, 'main memory dispatch blocks are missing');
  const put = source.slice(putStart, getStart);
  const get = source.slice(getStart, listStart);
  assert.match(put, /claimLegacyMemoryEntry\(m\.scopes\[scope\], key, agentMemoryWsKey\(sessionId\)\)/,
    'memory_put must route explicit legacy recovery through the conflict-safe claim helper');
  assert.match(get, /readWorkspaceMemoryEntry\(m\.scopes\[scope\], key, agentMemoryWsKey\(sessionId\)\)/,
    'memory_get must route workspace reads through the quarantine helper');
  assert.doesNotMatch(get, /return legacy\.value/,
    'memory_get must not retain an unowned legacy fallback around the helper');
}

function fixture() {
  return {
    notes: {
      value: 'release decisions belong to workspace alpha',
      ts: 1786550400000,
      source: 'manual',
      importance: 0.9,
    },
    'workspace-beta\u0000owned': {
      value: 'beta only',
      workspaceKey: 'workspace-beta',
      ts: 1786550400001,
    },
  };
}

function runContract(mod) {
  assert.equal(mod.LEGACY_MEMORY_QUARANTINE, true, 'production helper must expose its behavior-gating quarantine capability');
  const original = fixture();
  const before = structuredClone(original);

  for (const workspace of ['workspace-alpha', 'workspace-beta', 'workspace-gamma']) {
    const read = mod.readWorkspaceMemoryEntry(original, 'notes', workspace);
    assert.equal(read.status, 'quarantined', `unowned legacy row leaked into ${workspace}`);
    assert.equal(Object.hasOwn(read, 'value'), false, 'quarantine response must never carry the legacy value');
    assert.equal(read.claimable, true, 'unowned operator memory must remain recoverable');
  }
  assert.deepEqual(original, before, 'read isolation must not mutate the memory store');

  const claimed = mod.claimLegacyMemoryEntry(original, 'notes', 'workspace-alpha');
  assert.equal(claimed.status, 'claimed');
  assert.equal(claimed.sourceKey, 'workspace-alpha\u0000notes');
  assert.equal(claimed.entries.notes, undefined, 'legacy row must disappear only after its owned copy exists');
  assert.deepEqual(claimed.entries['workspace-alpha\u0000notes'], {
    ...before.notes,
    workspaceKey: 'workspace-alpha',
  }, 'claim must preserve value and metadata while stamping ownership');
  assert.deepEqual(original, before, 'claim helper must be atomic and leave its input untouched');

  const ownerRead = mod.readWorkspaceMemoryEntry(claimed.entries, 'notes', 'workspace-alpha');
  assert.equal(ownerRead.status, 'found');
  assert.equal(ownerRead.value, before.notes.value);
  const foreignRead = mod.readWorkspaceMemoryEntry(claimed.entries, 'notes', 'workspace-gamma');
  assert.equal(foreignRead.status, 'missing', 'claimed row must not cross into another workspace');
  assert.equal(Object.hasOwn(foreignRead, 'value'), false);

  const conflictInput = fixture();
  conflictInput['workspace-alpha\u0000notes'] = { value: 'new owner value', workspaceKey: 'workspace-alpha' };
  const conflictBefore = structuredClone(conflictInput);
  const conflict = mod.claimLegacyMemoryEntry(conflictInput, 'notes', 'workspace-alpha');
  assert.equal(conflict.status, 'conflict', 'claim must fail closed when the target key already exists');
  assert.deepEqual(conflict.entries, conflictBefore, 'conflict must preserve both legacy and owned values');

  const foreignClaimInput = fixture();
  foreignClaimInput.notes.workspaceKey = 'workspace-beta';
  const foreignClaimBefore = structuredClone(foreignClaimInput);
  const foreignClaim = mod.claimLegacyMemoryEntry(foreignClaimInput, 'notes', 'workspace-alpha');
  assert.equal(foreignClaim.status, 'foreign', 'claim must not move a row stamped for another workspace');
  assert.deepEqual(foreignClaim.entries, foreignClaimBefore, 'foreign claim must preserve the operator data');

  const stampedLegacy = fixture();
  stampedLegacy.notes.workspaceKey = 'workspace-alpha';
  const stampedOwner = mod.readWorkspaceMemoryEntry(stampedLegacy, 'notes', 'workspace-alpha');
  const stampedForeign = mod.readWorkspaceMemoryEntry(stampedLegacy, 'notes', 'workspace-beta');
  assert.equal(stampedOwner.status, 'found', 'stamped legacy owner must remain readable during migration');
  assert.equal(stampedOwner.value, before.notes.value);
  assert.equal(stampedForeign.status, 'quarantined', 'stamped legacy row must be withheld from foreign workspaces');
  assert.equal(Object.hasOwn(stampedForeign, 'value'), false);
}

let loaded;
try {
  loaded = await bundleImport(MODULE);
  runContract(loaded.module);
} catch (error) {
  console.error(`check:memory-workspace-migration FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await loaded?.dispose().catch(() => undefined);
}

if (!process.exitCode) {
  const source = await readFile(path.resolve(import.meta.dirname, '..', MODULE), 'utf8');
  const mainSource = await readFile(path.resolve(import.meta.dirname, '..', MAIN), 'utf8');
  assert.ok(source.includes(MARKER), 'legacy memory quarantine marker is missing');
  assertMainWiring(mainSource);
  const mutated = await bundleImport(MODULE, {
    mutations: { [MODULE]: (text) => text.replace(MARKER, 'export const LEGACY_MEMORY_QUARANTINE = false as const') },
  });
  try {
    assert.throws(() => runContract(mutated.module), /quarantine|leaked|behavior-gating/i);
    mutationsKilled += 1;
  } finally {
    await mutated.dispose();
  }
  for (const [label, from, to] of [
    ['read helper unwired', 'readWorkspaceMemoryEntry(m.scopes[scope], key, agentMemoryWsKey(sessionId))', 'readWorkspaceMemoryEntry_UNWIRED(m.scopes[scope], key, agentMemoryWsKey(sessionId))'],
    ['claim helper unwired', 'claimLegacyMemoryEntry(m.scopes[scope], key, agentMemoryWsKey(sessionId))', 'claimLegacyMemoryEntry_UNWIRED(m.scopes[scope], key, agentMemoryWsKey(sessionId))'],
  ]) {
    assert.ok(mainSource.includes(from), `${label} mutation fixture is stale`);
    assert.throws(() => assertMainWiring(mainSource.replace(from, to)), /must route/i, `${label} mutant survived`);
    mutationsKilled += 1;
  }
  assert.equal(mutationsKilled, 3, 'legacy memory isolation mutant survived');
  const self = await readFile(new URL(import.meta.url), 'utf8');
  assert.equal(/[\u2013\u2014]/u.test(self), false, 'guard contains forbidden dash characters');
  console.log('check:memory-workspace-migration OK (10 behaviors, 3/3 mutants killed, production wired)');
}
