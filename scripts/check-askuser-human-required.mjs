#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { bundleImport } from './check-context-conservation.mjs';

const MODULE = 'electron/askUserBypass.ts';
const MAIN = 'electron/main.ts';
const MARKER = 'export const HUMAN_REQUIRED_BYPASS_GUARD = true as const';
let mutationsKilled = 0;

function assertMainWiring(source) {
  assert.match(source, /import \{ resolveBypassInteractivePrompt \} from '\.\/askUserBypass\.js';/,
    'main must import the bypass prompt decision helper');
  const start = source.indexOf("if (name === 'ask_user' || name === 'show_diff') {");
  const end = source.indexOf("if (name === 'todo_write') {", start);
  assert.ok(start >= 0 && end > start, 'main interactive prompt dispatch block is missing');
  const dispatch = source.slice(start, end);
  assert.match(dispatch, /resolveBypassInteractivePrompt\(permissionMode, name, input\)/,
    'interactive dispatch must invoke the human-required decision before rendering');
  assert.match(dispatch, /if \(bypassDecision\.handled\) return JSON\.stringify\(bypassDecision\.result \|\| \{\}\);/,
    'interactive dispatch must return the helper decision before opening a widget');
  assert.doesNotMatch(dispatch, /if \(input\.human_required === true\)/,
    'main must not keep a second inline human-required policy that can drift from the helper');
}

function runContract(mod) {
  assert.equal(mod.HUMAN_REQUIRED_BYPASS_GUARD, true, 'production helper must expose its behavior-gating human-required capability');
  for (const permissionMode of ['bypassPermissions', 'dontAsk']) {
    const required = mod.resolveBypassInteractivePrompt(permissionMode, 'ask_user', {
      kind: 'confirm', title: 'Bind workspace', human_required: true,
    });
    assert.equal(required.handled, true, `${permissionMode} must resolve human_required without opening a fake approval path`);
    assert.equal(required.result?.error, 'human_required');
    assert.match(String(required.result?.note), /no human|not.*confirmed|do not treat/i);
    assert.notEqual(required.result?.confirmed, true, 'human_required must never fabricate confirmation');

    const ordinary = mod.resolveBypassInteractivePrompt(permissionMode, 'ask_user', {
      kind: 'confirm', title: 'Routine approval', human_required: false,
    });
    assert.deepEqual(ordinary, { handled: true, result: { confirmed: true, auto: 'bypass' } });

    const diff = mod.resolveBypassInteractivePrompt(permissionMode, 'show_diff', { title: 'Review diff' });
    assert.deepEqual(diff, { handled: true, result: { approved: true, auto: 'bypass' } });

    for (const kind of ['ask', 'choice', 'form']) {
      const information = mod.resolveBypassInteractivePrompt(permissionMode, 'ask_user', { kind, title: 'Need information' });
      assert.deepEqual(information, { handled: false }, `${kind} needs real information and must still surface`);
    }
  }

  const normal = mod.resolveBypassInteractivePrompt('default', 'ask_user', {
    kind: 'confirm', title: 'Normal permission', human_required: true,
  });
  assert.deepEqual(normal, { handled: false }, 'normal permission mode must surface the prompt');
}

let loaded;
try {
  loaded = await bundleImport(MODULE);
  runContract(loaded.module);
} catch (error) {
  console.error(`check:askuser-human-required FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await loaded?.dispose().catch(() => undefined);
}

if (!process.exitCode) {
  const source = await readFile(path.resolve(import.meta.dirname, '..', MODULE), 'utf8');
  const mainSource = await readFile(path.resolve(import.meta.dirname, '..', MAIN), 'utf8');
  assert.ok(source.includes(MARKER), 'human-required behavior marker is missing');
  assertMainWiring(mainSource);
  const mutated = await bundleImport(MODULE, {
    mutations: { [MODULE]: (text) => text.replace(MARKER, 'export const HUMAN_REQUIRED_BYPASS_GUARD = false as const') },
  });
  try {
    assert.throws(() => runContract(mutated.module), /human-required|fabricate|behavior-gating/i);
    mutationsKilled += 1;
  } finally {
    await mutated.dispose();
  }
  const call = 'resolveBypassInteractivePrompt(permissionMode, name, input)';
  assert.ok(mainSource.includes(call), 'main wiring mutation fixture is stale');
  assert.throws(
    () => assertMainWiring(mainSource.replace(call, 'resolveBypassInteractivePrompt_UNWIRED(permissionMode, name, input)')),
    /must invoke/i,
    'unwired interactive dispatch mutant survived',
  );
  mutationsKilled += 1;
  assert.equal(mutationsKilled, 2, 'human-required bypass mutant survived');
  const self = await readFile(new URL(import.meta.url), 'utf8');
  assert.equal(/[\u2013\u2014]/u.test(self), false, 'guard contains forbidden dash characters');
  console.log('check:askuser-human-required OK (13 behaviors, 2/2 mutants killed, production wired)');
}
