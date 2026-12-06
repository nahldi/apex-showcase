#!/usr/bin/env node
                                                                                
                                                         
  
                                                                              
                                                     
  
                                                                                  
                                                                             
                                                                               
                                     
                                                                                
                                                                                   
                                                                               
                                                                                   
  
                                                                                
                                                                            
  
                                                                                 

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundleImport } from './check-context-conservation.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const T0 = Date.parse('2026-08-09T12:00:00Z');

                                                                           
const MATRIX = [
  { why: 'plain finished turn with text', signal: { stopReason: 'end_turn', text: 'done, shipped it' }, expect: 'completed' },
  { why: 'anthropic stop_sequence with text', signal: { stopReason: 'stop_sequence', text: 'ok' }, expect: 'completed' },
  { why: 'openai stop with text', signal: { stopReason: 'stop', text: 'ok' }, expect: 'completed' },
  { why: 'EMPTY refusal must not vanish into completed', signal: { stopReason: 'refusal', text: '' }, expect: 'refused' },
  { why: 'refusal flag with text still refuses', signal: { stopReason: 'end_turn', text: 'I cannot help with that', refusal: true }, expect: 'refused' },
  { why: 'token limit is truncation, not completion', signal: { stopReason: 'max_tokens', text: 'half a sen' }, expect: 'truncated' },
  { why: 'openai length alias', signal: { stopReason: 'length', text: 'half' }, expect: 'truncated' },
  { why: 'content filter is its own outcome', signal: { stopReason: 'content_filter', text: '' }, expect: 'filtered' },
  { why: 'abort BEFORE any text is a cancellation', signal: { aborted: true, text: '' }, expect: 'cancelled' },
  { why: 'abort AFTER text is an interruption, not a completion', signal: { aborted: true, text: 'I was partway through' }, expect: 'interrupted' },
  { why: 'explicit abortedAfterText wins over empty text', signal: { aborted: true, text: '', abortedAfterText: true }, expect: 'interrupted' },
  { why: 'error before dispatch cannot be a completion', signal: { error: { code: 'auth', message: 'no token', beforeEffect: true } }, expect: 'failed_before_effect' },
  { why: 'error after dispatch is honestly unknown', signal: { error: { code: 'socket', message: 'reset', beforeEffect: false }, text: 'partial' }, expect: 'unknown' },
  { why: 'unrecognized stop reason with text stays unknown', signal: { stopReason: 'weird_new_reason', text: 'lots of text' }, expect: 'unknown' },
  { why: 'tool_use is not a terminal state', signal: { stopReason: 'tool_use', text: '' }, expect: 'unknown' },
  { why: 'pause_turn is not a terminal state', signal: { stopReason: 'pause_turn', text: 'thinking' }, expect: 'unknown' },
  { why: 'no signal at all is unknown, never completed', signal: {}, expect: 'unknown' },
];

const DISPOSITIONS = [
  'completed', 'refused', 'truncated', 'filtered',
  'cancelled', 'interrupted', 'failed_before_effect', 'unknown',
];

function finalizeInput(overrides = {}) {
  return {
    requestId: 'req-alpha',
    provider: 'anthropic',
    model: 'claude-opus-5',
    owner: 'chat-turn',
    signal: { stopReason: 'end_turn', text: 'done' },
    supportReceiptIds: ['effect-receipt-1'],
    now: T0,
    ...overrides,
  };
}

async function withTerminal(options, body) {
  const loaded = await bundleImport('electron/turnTerminal.ts', options);
  try {
    loaded.module.resetTurnTerminalRuntimeState();
    await body(loaded.module);
  } finally {
    try { loaded.module.resetTurnTerminalRuntimeState(); } catch {}
    await loaded.dispose();
  }
}

const FIXTURES = [
  {
    name: 'flag is named, default off, separately reversible',
    run(lifecycle) {
      assert.equal(lifecycle.TRUTHFUL_TERMINAL_FLAG, 'lifecycle.truthfulTerminalV1');
      assert.equal(lifecycle.TRUTHFUL_TERMINAL_DEFAULT, false);
      assert.equal(lifecycle.isTruthfulTerminalEnabled(), false, 'flag must default OFF');
      lifecycle.setTruthfulTerminalEnabled(true);
      assert.equal(lifecycle.isTruthfulTerminalEnabled(), true);
      lifecycle.setTruthfulTerminalEnabled(null);
      assert.equal(lifecycle.isTruthfulTerminalEnabled(), false);
    },
  },
  {
    name: 'the terminal schema carries all eight dispositions and nothing else',
    run(lifecycle) {
      assert.deepEqual([...lifecycle.TERMINAL_DISPOSITIONS].sort(), [...DISPOSITIONS].sort());
    },
  },
  {
    name: 'the frozen provider stop matrix classifies exactly',
    run(lifecycle) {
      for (const row of MATRIX) {
        const got = lifecycle.classifyDisposition(row.signal);
        assert.equal(got.disposition, row.expect, `${row.why}: expected ${row.expect}, got ${got.disposition}`);
        assert.ok(got.basis, 'every classification must name the basis it used');
      }
    },
  },
  {
    name: 'a terminal receipt carries request identity and a final text digest',
    run(lifecycle) {
      const result = lifecycle.finalizeTurn(finalizeInput());
      assert.equal(result.ok, true);
      const receipt = result.receipt;
      assert.equal(receipt.schemaVersion, 'turn_terminal_v1');
      for (const field of [
        'requestId', 'terminalEventId', 'provider', 'model',
        'finalTextDigest', 'disposition', 'supportReceiptIds', 'recordedAtCdt',
      ]) {
        assert.ok(receipt[field] !== undefined, `turn_terminal_v1 must carry ${field}`);
      }
      assert.equal(receipt.disposition, 'completed');
      assert.match(receipt.finalTextDigest, /^[0-9a-f]{64}$/);
      assert.deepEqual(receipt.supportReceiptIds, ['effect-receipt-1']);
      assert.equal(lifecycle.terminalFor('req-alpha').terminalEventId, receipt.terminalEventId);
    },
  },
  {
    name: 'EXACTLY ONE terminal closes a request',
    run(lifecycle) {
      const first = lifecycle.finalizeTurn(finalizeInput());
      assert.equal(first.ok, true);
      assert.equal(first.duplicate, false);
      assert.equal(lifecycle.listTerminals('req-alpha').length, 1);
      const second = lifecycle.finalizeTurn(finalizeInput({ now: T0 + 5_000 }));
      assert.equal(second.ok, true, 'an equivalent re-append is not an error');
      assert.equal(second.duplicate, true, 'it must be reported as a duplicate');
      assert.equal(second.receipt.terminalEventId, first.receipt.terminalEventId, 'the EXISTING receipt is returned');
      assert.equal(second.receipt.recordedAtCdt, first.receipt.recordedAtCdt, 'the original timestamp is not rewritten');
      assert.equal(lifecycle.listTerminals('req-alpha').length, 1, 'still exactly one terminal');
    },
  },
  {
    name: 'DUPLICATE CODEX APPEND: a second writer cannot mint a second terminal',
    run(lifecycle) {
      const shared = lifecycle.finalizeTurn(finalizeInput({ owner: 'chat-turn' }));
      assert.equal(shared.ok, true);
      const codex = lifecycle.finalizeTurn(finalizeInput({ owner: 'codex-bridge' }));
      assert.equal(codex.ok, true);
      assert.equal(codex.duplicate, true, 'the codex path must fold into the existing terminal');
      assert.equal(codex.receipt.terminalEventId, shared.receipt.terminalEventId);
      assert.equal(lifecycle.listTerminals('req-alpha').length, 1);
      assert.equal(lifecycle.listTerminalConflicts().length, 0, 'a same-outcome second writer is not a conflict');
    },
  },
  {
    name: 'FAILOVER: a retry that actually answers supersedes a non-closing terminal',
    run(lifecycle) {
                                                                                 
                                                                               
                                                                            
      const first = lifecycle.finalizeTurn(finalizeInput({
        provider: 'anthropic', model: 'claude-fable-5',
        signal: { aborted: true, text: 'partway' },
      }));
      assert.equal(first.receipt.disposition, 'interrupted');
      const retry = lifecycle.finalizeTurn(finalizeInput({
        provider: 'anthropic', model: 'claude-opus-5', now: T0 + 30_000,
        signal: { stopReason: 'end_turn', text: 'the real final answer' },
      }));
      assert.equal(retry.ok, true, 'the failover answer must not be refused as a conflict');
      assert.equal(retry.superseded, true);
      assert.equal(retry.receipt.disposition, 'completed');
      assert.equal(retry.receipt.model, 'claude-opus-5');
      assert.deepEqual(retry.receipt.supersedes, [first.receipt.terminalEventId], 'the replaced terminal is named');
      assert.equal(lifecycle.listTerminals('req-alpha').length, 1, 'still exactly one terminal');
      assert.equal(lifecycle.listTerminalConflicts().length, 0, 'a supersession is not an integrity conflict');
                                                                              
      const regress = lifecycle.finalizeTurn(finalizeInput({
        signal: { aborted: true, text: 'partway again' }, now: T0 + 60_000,
      }));
      assert.equal(regress.ok, false);
      assert.equal(regress.code, 'terminal-conflict', 'a closed request cannot be re-opened by a later writer');
      assert.equal(lifecycle.terminalFor('req-alpha').disposition, 'completed');
    },
  },
  {
    name: 'CONFLICTING STATUS: a different outcome is an integrity error, never an overwrite',
    run(lifecycle) {
      const first = lifecycle.finalizeTurn(finalizeInput());
      const conflicting = lifecycle.finalizeTurn(finalizeInput({
        signal: { aborted: true, text: 'partial' },
        now: T0 + 9_000,
      }));
      assert.equal(conflicting.ok, false, 'a conflicting terminal must NOT silently succeed');
      assert.equal(conflicting.code, 'terminal-conflict');
      assert.equal(conflicting.existing.disposition, 'completed');
      assert.equal(conflicting.attempted.disposition, 'interrupted');
      assert.equal(
        lifecycle.terminalFor('req-alpha').terminalEventId, first.receipt.terminalEventId,
        'the original terminal must survive intact',
      );
      const conflicts = lifecycle.listTerminalConflicts();
      assert.equal(conflicts.length, 1, 'the conflict must be retained as evidence');
      assert.equal(conflicts[0].requestId, 'req-alpha');
      assert.equal(conflicts[0].existingDisposition, 'completed');
      assert.equal(conflicts[0].attemptedDisposition, 'interrupted');
    },
  },
  {
    name: 'differing final text under the same disposition is still a conflict',
    run(lifecycle) {
      lifecycle.finalizeTurn(finalizeInput());
      const other = lifecycle.finalizeTurn(finalizeInput({
        signal: { stopReason: 'end_turn', text: 'a completely different final answer' },
      }));
      assert.equal(other.ok, false);
      assert.equal(other.code, 'terminal-conflict', 'two different final texts cannot both close one request');
    },
  },
  {
    name: 'ABORT AFTER TEXT keeps the partial text as an open loop, not a resolved one',
    run(lifecycle) {
      const result = lifecycle.finalizeTurn(finalizeInput({ signal: { aborted: true, text: 'partway' } }));
      assert.equal(result.receipt.disposition, 'interrupted');
      assert.equal(lifecycle.checkpointStatusFor(result.receipt.disposition).resolvesRequest, false);
      assert.equal(lifecycle.checkpointStatusFor('completed').resolvesRequest, true);
      assert.equal(lifecycle.checkpointStatusFor('refused').resolvesRequest, true, 'a refusal is a real ending');
      assert.equal(lifecycle.checkpointStatusFor('truncated').resolvesRequest, false);
      assert.equal(lifecycle.checkpointStatusFor('unknown').resolvesRequest, false);
    },
  },
  {
    name: 'EMPTY terminal text still produces a terminal (it cannot vanish)',
    run(lifecycle) {
      const result = lifecycle.finalizeTurn(finalizeInput({ signal: { stopReason: 'refusal', text: '' } }));
      assert.equal(result.ok, true);
      assert.equal(result.receipt.disposition, 'refused');
      assert.equal(result.receipt.textLength, 0);
      assert.ok(result.receipt.finalTextDigest, 'an empty final text still has a digest');
      assert.ok(lifecycle.terminalFor('req-alpha'), 'the request is closed even with no text');
    },
  },
  {
    name: 'OPERATOR NOTICE: consequence classes are separated by what actually happened',
    run(lifecycle) {
      const unsupported = lifecycle.operatorNoticeFor({
        consequenceClass: 'unsupported', action: 'terminal_input', summary: 'cd into an agent terminal',
        evidenceIds: ['ledger-1'],
      });
      assert.equal(unsupported.schemaVersion, 'operator_notice_v1');
      assert.equal(unsupported.consequenceClass, 'unsupported');
      assert.equal(unsupported.severity, 'info');
      assert.equal(unsupported.accessibilityPriority, 'polite');
      assert.equal(unsupported.native, false, 'an impossible-here action is not an OS-level emergency');
      assert.equal(unsupported.silent, true);
      assert.equal(unsupported.reversibility, 'reversible');
      assert.equal(/catastroph/i.test(`${unsupported.title} ${unsupported.body}`), false,
        'an unsupported action must NEVER be announced as catastrophic');

      const denied = lifecycle.operatorNoticeFor({ consequenceClass: 'denied', action: 'bash', summary: 'policy denied' });
      assert.equal(denied.severity, 'warning');
      assert.equal(denied.accessibilityPriority, 'polite');
      assert.equal(denied.native, false);

      const dangerous = lifecycle.operatorNoticeFor({ consequenceClass: 'dangerous', action: 'bash', summary: 'wide delete' });
      assert.equal(dangerous.severity, 'error');
      assert.equal(dangerous.reversibility, 'hard-to-reverse');
      assert.equal(dangerous.accessibilityPriority, 'assertive');

      const catastrophic = lifecycle.operatorNoticeFor({ consequenceClass: 'catastrophic', action: 'bash', summary: 'rm -rf /' });
      assert.equal(catastrophic.severity, 'critical');
      assert.equal(catastrophic.reversibility, 'irreversible');
      assert.equal(catastrophic.accessibilityPriority, 'assertive');
      assert.equal(catastrophic.native, true);
      assert.equal(catastrophic.silent, false);

      const severities = new Set([unsupported.severity, denied.severity, dangerous.severity, catastrophic.severity]);
      assert.equal(severities.size, 4, 'four consequence classes must not collapse into one severity');
      const assertive = [unsupported, denied, dangerous, catastrophic].filter((n) => n.accessibilityPriority === 'assertive');
      assert.equal(assertive.length, 2, 'assertive announcements are reserved for imperative intervention');
    },
  },
  {
    name: 'terminals and conflicts are bounded',
    run(lifecycle) {
      const limits = lifecycle.TURN_TERMINAL_LIMITS;
      for (const key of ['maxTrackedRequests', 'maxConflicts', 'maxTextDigestSourceBytes', 'maxSupportReceipts']) {
        assert.equal(typeof limits[key], 'number', `${key} must be an explicit numeric cap`);
        assert.ok(limits[key] > 0);
      }
      for (let i = 0; i < limits.maxTrackedRequests + 10; i += 1) {
        lifecycle.finalizeTurn(finalizeInput({ requestId: `req-${i}` }));
      }
      assert.ok(lifecycle.trackedTerminalCount() <= limits.maxTrackedRequests, 'tracked terminals must be capped');
      for (let i = 0; i < limits.maxConflicts + 5; i += 1) {
        const id = `conflict-${i}`;
        lifecycle.finalizeTurn(finalizeInput({ requestId: id }));
        lifecycle.finalizeTurn(finalizeInput({ requestId: id, signal: { stopReason: 'max_tokens', text: 'x' } }));
      }
      assert.ok(lifecycle.listTerminalConflicts().length <= limits.maxConflicts, 'conflicts must be capped');
      const receipt = lifecycle.finalizeTurn(finalizeInput({
        requestId: 'req-support',
        supportReceiptIds: Array.from({ length: limits.maxSupportReceipts + 10 }, (_, i) => `s-${i}`),
      })).receipt;
      assert.ok(receipt.supportReceiptIds.length <= limits.maxSupportReceipts);
    },
  },
];

                                                                                
                                                                               
async function assertCentralizedFinalization() {
  const main = await readFile(path.join(repoRoot, 'electron', 'main.ts'), 'utf8');
  const callSites = main.match(/contextFabricRuntime\.appendAssistantCheckpoint\(/g) ?? [];
  assert.equal(
    callSites.length, 1,
    `every terminal checkpoint must go through ONE finalizer in main.ts; found ${callSites.length} direct call sites`,
  );
  assert.ok(
    /function finalizeTurnCheckpoint\(/.test(main),
    'main.ts must expose a single finalizeTurnCheckpoint() call layer',
  );
  const finalizerStart = main.indexOf('function finalizeTurnCheckpoint(');
  const callSiteIndex = main.indexOf('contextFabricRuntime.appendAssistantCheckpoint(');
  assert.ok(
    callSiteIndex > finalizerStart && callSiteIndex - finalizerStart < 4_000,
    'the only appendAssistantCheckpoint call must live inside finalizeTurnCheckpoint',
  );
                                                                            
                                                                        
  const runtime = await readFile(path.join(repoRoot, 'electron', 'contextFabricRuntime.ts'), 'utf8');
  assert.match(
    runtime,
    /import\s*\{[^}]*TerminalDisposition[^}]*\}\s*from\s*'\.\/turnTerminal\.js'/,
    'contextFabricRuntime must import the terminal disposition union from turnTerminal',
  );
  assert.match(
    runtime,
    /status:\s*TerminalDisposition/,
    'AssistantCheckpointBoundary.status must BE the turn_terminal_v1 disposition union',
  );
  assert.equal(
    /status:\s*'completed'\s*\|\s*'interrupted'/.test(runtime), false,
    'the old two-value status union must be gone, not shadowed',
  );
  assert.match(
    runtime,
    /checkpointStatusFor\(boundary\.status\)/,
    'open/resolved loops must be derived from the disposition, not hardcoded per status string',
  );
  console.log('  ok: finalization is centralized at one call layer in main.ts');
}

function runFixtures(lifecycle) {
  for (const fixture of FIXTURES) {
    lifecycle.resetTurnTerminalRuntimeState();
    fixture.run(lifecycle);
  }
}

const MUTANTS = [
  {
    name: 'empty refusal collapses to completed',
    mutate: (source) => source.replace(
      "if (signal.refusal === true || REFUSAL_STOPS.has(stop))",
      'if (false)',
    ),
  },
  {
    name: 'abort after text reported as completed',
    mutate: (source) => source.replace(
      "return { disposition: hadText ? 'interrupted' : 'cancelled'",
      "return { disposition: 'completed'",
    ),
  },
  {
    name: 'unknown stop reason collapses to completed',
    mutate: (source) => source.replace(
      "return { disposition: 'unknown', basis: `unmapped-stop:${stop || 'none'}` };",
      "return { disposition: 'completed', basis: 'assumed' };",
    ),
  },
  {
    name: 'truncation reported as completion',
    mutate: (source) => source.replace("TRUNCATION_STOPS.has(stop)", 'false'),
  },
  {
    name: 'a second terminal silently overwrites the first',
    mutate: (source) => source.replace(
      'if (existing) {',
      'if (false) {',
    ),
  },
  {
    name: 'supersession runs in both directions (a closed request can be re-opened)',
    mutate: (source) => source.replace(
      "    if (!checkpointStatusFor(existing.disposition).resolvesRequest\n      && checkpointStatusFor(classification.disposition).resolvesRequest) {",
      '    if (true) {',
    ),
  },
  {
    name: 'failover answer refused instead of superseding a non-closing terminal',
    mutate: (source) => source.replace(
      '    if (!checkpointStatusFor(existing.disposition).resolvesRequest',
      '    if (false && !checkpointStatusFor(existing.disposition).resolvesRequest',
    ),
  },
  {
    name: 'conflicting terminal downgraded to a duplicate',
    mutate: (source) => source.replace(
      "return { ok: false, code: 'terminal-conflict'",
      "return { ok: true, duplicate: true, receipt: existing } as never; return { ok: false, code: 'terminal-conflict'",
    ),
  },
  {
    name: 'unsupported action announced as catastrophic',
    mutate: (source) => source.replace(
      "    title: 'Blocked an unsupported worker action',",
      "    title: 'Blocked a catastrophic worker action',",
    ),
  },
  {
    name: 'unsupported action escalated to a native interrupting alert',
    mutate: (source) => source.replace(
      "    accessibilityPriority: 'polite',\n    native: false,\n    silent: true,\n    title: 'Blocked an unsupported worker action',",
      "    accessibilityPriority: 'assertive',\n    native: true,\n    silent: false,\n    title: 'Blocked an unsupported worker action',",
    ),
  },
  {
    name: 'dangerous and catastrophic collapse into one severity',
    mutate: (source) => source.replace("    severity: 'error',", "    severity: 'critical',"),
  },
  {
    name: 'a refusal is treated as an unresolved open loop',
    mutate: (source) => source.replace(
      "const resolvesRequest = disposition === 'completed' || disposition === 'refused' || disposition === 'filtered';",
      "const resolvesRequest = disposition === 'completed';",
    ),
  },
];

async function run() {
  await withTerminal({}, (lifecycle) => runFixtures(lifecycle));
  console.log('  ok: real terminal adapter classifies the frozen stop matrix truthfully');

  for (const mutant of MUTANTS) {
    let survived = false;
    try {
      await withTerminal({ mutations: { 'electron/turnTerminal.ts': mutant.mutate } }, (lifecycle) => runFixtures(lifecycle));
      survived = true;
    } catch {
                  
    }
    assert.equal(survived, false, `negative mutant survived, this guard is decorative: ${mutant.name}`);
    console.log(`  ok: mutant rejected — ${mutant.name}`);
  }

  await assertCentralizedFinalization();
  console.log('truthful lifecycle: ok');
}

await run();
