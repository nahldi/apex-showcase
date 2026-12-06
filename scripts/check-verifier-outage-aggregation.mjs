#!/usr/bin/env node
                                                                            
                                                                                  
                                                                                  
                                                                                 
                 
  
                                                                                   
                                                                                  
                                                                                  
                                                                               
                                                        
  
                        
                                                                                
                                                                                 
                                                 
                                                                                
                             
                                                                           
                                                                              
                                                                      
                                                                          
                                                                               
                           
                                                                          

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');             

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-verifier-outage-'));

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generatedEntry = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generatedEntry = join(root, 'electron', `__actionApproval_outage_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generatedEntry;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generatedEntry) {
      try { rmSync(generatedEntry, { force: true }); } catch {}
    }
  }
}

                                                                                        
function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };

  const windowMs = mod.VERIFIER_OUTAGE_RECORD_WINDOW_MS;
  check(windowMs === 30 * 60_000, `the aggregation window is 30 minutes (got ${windowMs}ms)`);

  const windows = new Map();
  const t0 = 1_700_000_000_000;
  const key = 'all-unavailable::local_A::all';

  const first = mod.noteVerifierOutage(windows, key, t0);
  check(first.record === true && first.suppressed === 0,
    'the FIRST all-unavailable failure of an outage is recorded');

                                                                             
  let last = null;
  for (let i = 1; i <= 40; i++) last = mod.noteVerifierOutage(windows, key, t0 + i * 30_000);
  check(last.record === false, 'repeat probes inside the window do NOT record');
  check(last.suppressed === 40, `the suppression counter increments (got ${last.suppressed})`);
  check(last.firstAt === t0, 'the folded repeats still point at when the outage opened');

  const afterWindow = mod.noteVerifierOutage(windows, key, t0 + windowMs + 1);
  check(afterWindow.record === true, 'after the window elapses the outage records again');
  check(afterWindow.suppressed === 40,
    `the re-record carries the folded count so the audit stays true (got ${afterWindow.suppressed})`);
  const immediatelyAfter = mod.noteVerifierOutage(windows, key, t0 + windowMs + 2);
  check(immediatelyAfter.record === false && immediatelyAfter.suppressed === 1,
    'the counter resets after a record and starts folding again');

                                      
  const other = mod.noteVerifierOutage(windows, 'all-unavailable::local_B::all', t0 + 60_000);
  check(other.record === true, 'a DIFFERENT session records its own first outage entry');
  const otherProvider = mod.noteVerifierOutage(windows, 'transport::local_A::openai', t0 + 60_000);
  check(otherProvider.record === true, 'a different provider stream records its own first entry');

                                
  const closed = mod.clearVerifierOutage(windows, key);
  check(closed !== null && closed.firstAt === t0,
    'recovery returns the open window so the folded count can be reported once');
  check(mod.clearVerifierOutage(windows, key) === null,
    'clearing an already-closed window reports nothing');
  const afterRecovery = mod.noteVerifierOutage(windows, key, t0 + windowMs + 3);
  check(afterRecovery.record === true && afterRecovery.suppressed === 0,
    'the NEXT outage after a recovery records immediately');

  return problems;
}

try {
  const mod = await bundleImport();
  const problems = runCorpus(mod);
  if (problems.length) fail(`${problems.length} outage-aggregation expectation(s) failed`);

                                                                              
  const broken = await bundleImport((src) => {
    const out = src.replace(
      '  if (now - open.lastRecordedAt < span) {',
      '  if (false && now - open.lastRecordedAt < span) {',
    );
    if (out === src) throw new Error('aggregation anchor not found for negative test');
    return out;
  });
  const brokenProblems = runCorpus(broken, { quiet: true });
  brokenProblems.some((m) => /do NOT record|suppression counter/.test(m))
    ? ok('negative test: a build that records every repeat FAILS this guard')
    : fail('negative test USELESS: removing the aggregation did not trip the corpus');

                                                                              
  const main = read(join(root, 'electron', 'main.ts'));

  const cooldown = /const ACTION_VERIFIER_FAILURE_COOLDOWN_MS = ([^;]+);/.exec(main);
  if (!cooldown) {
    fail('ACTION_VERIFIER_FAILURE_COOLDOWN_MS is gone; the per-provider circuit cannot be checked');
  } else {
    const ms = Function(`"use strict"; return (${cooldown[1].replace(/_/g, '')});`)();
    ms >= 5 * 60_000
      ? ok(`the per-provider transport cooldown is ${ms / 60_000}min (>= 5min, so a laggy machine stops re-probing every action)`)
      : fail(`the transport cooldown is ${ms}ms; a timeout-class failure must cool down for at least 5 minutes`);
  }

  const hookBody = /onAllTransportsUnavailable: \(reason\) => \{([\s\S]*?)\n    \},/.exec(main)?.[1] || '';
  /verifierReasonIsCachedCircuit\(reason\)/.test(hookBody)
    ? ok('the cached-circuit suppression is still in place (per-action spam stays suppressed)')
    : fail('onAllTransportsUnavailable lost its cached-circuit check');
  const aggregates = (body, kind) =>
    new RegExp(`verifierOutageEntry\\('${kind}', opts\\.sessionId,`).test(body)
    && /if \(!outage\) return;/.test(body)
    && /detail: outage\.detail\./.test(body);
  aggregates(hookBody, 'all-unavailable')
    ? ok('onAllTransportsUnavailable aggregates through the outage window and records its detail')
    : fail('onAllTransportsUnavailable does not aggregate repeats');

  const entryBody = /function verifierOutageEntry\(([\s\S]*?)\n\}/.exec(main)?.[1] || '';
  /noteVerifierOutage\(/.test(entryBody) && /if \(!outage\.record\) return null;/.test(entryBody)
    ? ok('the entry builder folds repeats through noteVerifierOutage')
    : fail('the outage entry builder no longer folds repeats');
  /verifierOutageSuffix\(outage\.suppressed, outage\.firstAt\)/.test(entryBody)
    ? ok('the recorded outage entry carries the suppressed-repeat count')
    : fail('the recorded outage entry does not report how many repeats it folded');

  const transportBody = /onTransportFailure: \(reason\) => \{([\s\S]*?)\n    \},/.exec(main)?.[1] || '';
  aggregates(transportBody, 'transport')
    ? ok('onTransportFailure aggregates too, so the warn+error PAIR cannot repeat')
    : fail('onTransportFailure still records one warn per probe');

  /noteVerifierTransportRecovered\(sessionId, provider\);/.test(main)
    ? ok('a successful verifier call closes the outage window')
    : fail('nothing closes the outage window when a verifier answers again');
  const recoveryBody = /function noteVerifierTransportRecovered\([\s\S]*?\n\}/.exec(main)?.[0] || '';
  const recoveryKeysBody = /function verifierOutageRecoveryKeys\([\s\S]*?\n\}/.exec(main)?.[0] || '';
  /verifierOutageRecoveryKeys\(sessionId, provider\)/.test(recoveryBody)
    ? ok('provider recovery consumes the shared recovery-key set')
    : fail('provider recovery bypasses the shared recovery-key set');
  /verifierOutageKey\('transport', sessionId, ''\)/.test(recoveryKeysBody)
    ? ok('provider recovery also closes the generic chain-level transport window')
    : fail('provider recovery leaves the generic chain-level transport outage stale');
  /verifierOutageKey\('transport', sessionId, provider \+ ':'\)/.test(recoveryKeysBody)
    ? ok('provider recovery also closes its provider-specific transport window')
    : fail('provider recovery leaves its provider-specific transport outage stale');

                                                           
  /onDegradedAllowAudit: async \(record: DegradedVerifierAuditRecord\) => ledgerActionApprovalStrict\(/.test(main)
    ? ok('degraded-allow still requires the strict durable ledger append (semantics unchanged)')
    : fail('the degraded-allow audit contract changed; ERR-HYG-6 must not touch allow/deny semantics');
  /onOperatorEscalation: \(req: RiskVerifyRequest, reason: string\) =>/.test(main)
    ? ok('operator escalation is still offered where it was (semantics unchanged)')
    : fail('the operator-escalation hook changed; ERR-HYG-6 must not touch allow/deny semantics');

} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-verifier-outage-aggregation: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-verifier-outage-aggregation: all checks passed');
