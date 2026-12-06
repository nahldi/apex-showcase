                                                                                      
  
                                                                                    
                                           
  
                                                                            
                                                               
  
                                                                            
                                 
                                                                              
                                                               





  
                                                                         
                                             

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-ctx-'));
let bundleSeq = 0;

async function bundleFile(rel, tag) {
  const outfile = join(tmp, tag + '.mjs');
  await build({ entryPoints: [join(root, rel)], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
}
async function bundleMutated(mutate) {
  const source = readFileSync(join(electronDir, 'cognitiveTransaction.ts'), 'utf8');
  const mutated = mutate(source);
  if (mutated === source) throw new Error('mutation did not change the source');
  const outfile = join(tmp, `ctx_mutant_${bundleSeq++}.mjs`);
  await build({
    stdin: { contents: mutated, resolveDir: electronDir, sourcefile: 'cognitiveTransaction.ts', loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const T = await bundleFile('electron/cognitiveTransaction.ts', 'ctx');
  for (const fn of ['preflightTransaction', 'planRebase']) {
    if (typeof T[fn] !== 'function') fail(`cognitiveTransaction.ts must export ${fn}`);
  }
  if (failures) process.exit(1);
  ok('case 1: pure surface exported');

  const NOW = 1_700_000_000_000;
  const opts = { nowMs: NOW };
  const policy = { role: 'worker', writableScopes: ['task', 'doc'], maxWriteKeys: 16, maxReadKeys: 32 };
  const snap = (entries, over = {}) => ({
    entries, inFlightWrites: {}, settledEffectKeys: [], snapshotRoot: 'root-1', ...over,
  });
  const tx = (id, over = {}) => ({
    transactionId: id, workerId: `w-${id}`, sessionId: 's-1', role: 'worker',
    readSet: [], writeSet: [], ...over,
  });
  const active = (version) => ({ version, status: 'active' });

                                                                             
                                                                              
                                                                                
  const before = snap({ 'task:a': active(1) });
  const a = tx('t-a', { readSet: [{ key: 'task:a', version: 1 }], writeSet: [{ key: 'task:a', expectedVersion: 1 }] });
  const b = tx('t-b', { readSet: [{ key: 'task:a', version: 1 }], writeSet: [{ key: 'task:a', expectedVersion: 1 }] });
  const aAdm = T.preflightTransaction(a, before, policy, opts);
  if (!aAdm.admitted) fail(`case 2: first worker should be admitted, got ${aAdm.code}`);
  const after = snap({ 'task:a': active(2) });
  const bAdm = T.preflightTransaction(b, after, policy, opts);
  if (bAdm.admitted) fail('case 2: LOST UPDATE - second worker admitted against stale state');
  else if (bAdm.code !== 'stale_read') fail(`case 2: expected stale_read, got ${bAdm.code}`);
  else if (bAdm.rebaseKeys.join() !== 'task:a') fail(`case 2: rebaseKeys wrong: ${bAdm.rebaseKeys}`);
  else ok('case 2: concurrent lost update rejected with the exact rebase key');

                                                                             
  const disjoint = snap({ 'task:left': active(1), 'task:right': active(1) });
  const c = tx('t-c', { readSet: [{ key: 'task:left', version: 1 }], writeSet: [{ key: 'task:left', expectedVersion: 1 }] });
  const d = tx('t-d', { readSet: [{ key: 'task:right', version: 1 }], writeSet: [{ key: 'task:right', expectedVersion: 1 }] });
  if (!T.preflightTransaction(c, disjoint, policy, opts).admitted
    || !T.preflightTransaction(d, disjoint, policy, opts).admitted) {
    fail('case 3: disjoint concurrent writes were not both admitted');
  } else ok('case 3: disjoint concurrent writes both admitted (no false serialization)');

                                                                             
  const missing = T.preflightTransaction(
    tx('t-m', { readSet: [{ key: 'task:gone', version: 1 }] }), snap({}), policy, opts);
  if (missing.code !== 'stale_read' || missing.conflicts[0]?.kind !== 'read_missing') {
    fail(`case 4: expected read_missing, got ${missing.code}/${missing.conflicts[0]?.kind}`);
  } else ok('case 4: reading an absent key is rejected as read_missing');

  const inactive = T.preflightTransaction(
    tx('t-i', { readSet: [{ key: 'task:a', version: 1 }] }),
    snap({ 'task:a': { version: 1, status: 'superseded' } }), policy, opts);
  if (inactive.code !== 'stale_read' || inactive.conflicts[0]?.kind !== 'read_inactive') {
    fail(`case 4b: expected read_inactive, got ${inactive.code}/${inactive.conflicts[0]?.kind}`);
  } else ok('case 4b: reading a superseded key is rejected as read_inactive');

                                                                             
  const create = T.preflightTransaction(
    tx('t-new', { writeSet: [{ key: 'task:new', expectedVersion: null }] }), snap({}), policy, opts);
  if (!create.admitted) fail(`case 5: creating an absent key should be admitted, got ${create.code}`);
  else ok('case 5: expectedVersion null creates an absent key');

  const createExisting = T.preflightTransaction(
    tx('t-new2', { writeSet: [{ key: 'task:new', expectedVersion: null }] }),
    snap({ 'task:new': active(3) }), policy, opts);
  if (createExisting.admitted) fail('case 5b: create-if-absent admitted over an existing key');
  else if (createExisting.code !== 'write_conflict') fail(`case 5b: expected write_conflict, got ${createExisting.code}`);
  else ok('case 5b: create-if-absent rejected when the key exists');

  const createSuperseded = T.preflightTransaction(
    tx('t-new3', { writeSet: [{ key: 'task:new', expectedVersion: null }] }),
    snap({ 'task:new': { version: 3, status: 'superseded' } }), policy, opts);
  if (createSuperseded.admitted) fail('case 5c: create-if-absent admitted over a superseded key (slot is still occupied)');
  else ok('case 5c: a superseded key still occupies its slot against create-if-absent');

                                                                              
  const denied = T.preflightTransaction(
    tx('t-r', { writeSet: [{ key: 'secret:key', expectedVersion: null }] }), snap({}), policy, opts);
  if (denied.code !== 'role_denied') fail(`case 6: expected role_denied, got ${denied.code}`);
  else ok('case 6: out-of-scope write denied by role policy');

                                                                       
  const prefixLeak = T.preflightTransaction(
    tx('t-p', { writeSet: [{ key: 'taskmaster:x', expectedVersion: null }] }), snap({}), policy, opts);
  if (prefixLeak.admitted) fail("case 6b: scope 'task' wrongly authorized key 'taskmaster:x'");
  else ok("case 6b: scope matching is exact-or-colon-delimited, 'task' does not cover 'taskmaster'");

                                                                             
  const claimed = T.preflightTransaction(
    tx('t-late', { writeSet: [{ key: 'task:a', expectedVersion: 1 }] }),
    snap({ 'task:a': active(1) }, { inFlightWrites: { 'task:a': 't-early' } }), policy, opts);
  if (claimed.code !== 'concurrent_write_claim') fail(`case 7: expected concurrent_write_claim, got ${claimed.code}`);
  else if (claimed.conflicts[0]?.heldBy !== 't-early') fail('case 7: holder not reported');
  else ok('case 7: a key claimed by another in-flight transaction is refused, naming the holder');

  const ownClaim = T.preflightTransaction(
    tx('t-own', { writeSet: [{ key: 'task:a', expectedVersion: 1 }] }),
    snap({ 'task:a': active(1) }, { inFlightWrites: { 'task:a': 't-own' } }), policy, opts);
  if (!ownClaim.admitted) fail('case 7b: a transaction was blocked by its own claim');
  else ok('case 7b: a transaction is not blocked by its own in-flight claim');

                                                                             
  const unapproved = T.preflightTransaction(
    tx('t-e', { effects: [{ idempotencyKey: 'send-1', approvalReceiptId: '' }] }), snap({}), policy, opts);
  if (unapproved.admitted) fail('case 8: APPROVAL BYPASS - an unapproved effect was admitted');
  else if (unapproved.code !== 'effect_unapproved') fail(`case 8: expected effect_unapproved, got ${unapproved.code}`);
  else ok('case 8: an effect without an approval receipt is refused');

  const approved = T.preflightTransaction(
    tx('t-e2', { effects: [{ idempotencyKey: 'send-2', approvalReceiptId: 'appr-1' }] }), snap({}), policy, opts);
  if (!approved.admitted) fail(`case 8b: an approved effect should be admitted, got ${approved.code}`);
  else ok('case 8b: an approved effect is admitted');

  const dupEffect = T.preflightTransaction(
    tx('t-e3', { effects: [{ idempotencyKey: 'send-3', approvalReceiptId: 'appr-1' }] }),
    snap({}, { settledEffectKeys: ['send-3'] }), policy, opts);
  if (dupEffect.code !== 'duplicate_effect') fail(`case 8c: expected duplicate_effect, got ${dupEffect.code}`);
  else ok('case 8c: replaying a settled effect is refused');

                                                                             
                                                                            
                                                               
  const both = tx('t-both', {
    readSet: [{ key: 'task:a', version: 1 }],
    writeSet: [{ key: 'task:b', expectedVersion: 5 }],
  });
  const bothSnap = snap({ 'task:a': active(9), 'task:b': active(9) });
  const seen = new Set();
  for (let i = 0; i < 50; i += 1) seen.add(T.preflightTransaction(both, bothSnap, policy, opts).code);
  if (seen.size !== 1 || !seen.has('stale_read')) fail(`case 9: precedence unstable: ${[...seen].join(',')}`);
  else ok('case 9: rejection precedence is deterministic (stale_read before write_conflict)');

                                                                             
  const h1 = T.preflightTransaction(b, after, policy, opts).admissionHash;
  const h2 = T.preflightTransaction(b, after, policy, opts).admissionHash;
  const h3 = T.preflightTransaction(b, snap({ 'task:a': active(3) }), policy, opts).admissionHash;
  if (h1 !== h2) fail('case 10: identical inputs produced different admission hashes');
  else if (h1 === h3) fail('case 10: a different observed version produced the same admission hash');
  else ok('case 10: admissionHash is deterministic and sensitive to observed state');

                                                                             
  const plan = T.planRebase(
    tx('t-rb', { readSet: [{ key: 'task:a', version: 1 }, { key: 'task:b', version: 4 }] }),
    snap({ 'task:a': active(2), 'task:b': active(4) }));
  if (plan.clean) fail('case 11: planRebase reported clean despite a moved key');
  else if (plan.movedKeys.length !== 1 || plan.movedKeys[0].key !== 'task:a' || plan.movedKeys[0].to !== 2) {
    fail(`case 11: wrong rebase plan: ${JSON.stringify(plan.movedKeys)}`);
  } else ok('case 11: planRebase names only the keys that actually moved');

                                                                             
  const bigEntries = {};
  for (let i = 0; i < 50_000; i += 1) bigEntries[`task:k${i}`] = active(1);
  const bigSnap = snap(bigEntries);
  const smallSnap = snap({ 'task:k0': active(1) });
  const probe = tx('t-scale', {
    readSet: [{ key: 'task:k0', version: 1 }], writeSet: [{ key: 'task:k0', expectedVersion: 1 }],
  });
  const timeIt = (s) => {
    for (let i = 0; i < 200; i += 1) T.preflightTransaction(probe, s, policy, opts);
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 2000; i += 1) T.preflightTransaction(probe, s, policy, opts);
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  const smallMs = timeIt(smallSnap);
  const bigMs = timeIt(bigSnap);
  const ratio = bigMs / Math.max(smallMs, 0.001);
  if (ratio > 5) {
    fail(`case 12: cost scales with total state (50,000 entries was ${ratio.toFixed(1)}x a 1-entry snapshot); preflight must be O(readSet+writeSet)`);
  } else ok(`case 12: cost is independent of state size (${ratio.toFixed(2)}x across 1 vs 50,000 entries)`);

                                                                             
  const M1 = await bundleMutated((s) => s.replace(
    'if (!entry || entry.status !== \'active\' || entry.version !== write.expectedVersion) {',
    'if (false) {',
  ));
  const m1 = M1.preflightTransaction(
    tx('t-m1', { writeSet: [{ key: 'task:a', expectedVersion: 1 }] }),
    snap({ 'task:a': active(999) }), policy, opts);
  if (!m1.admitted) fail('case 13: removing the lost-update guard did not change behaviour; this gate proves nothing');
  else ok('case 13: mutant without the write-version guard admits a lost update => this gate would catch it');

  const M2 = await bundleMutated((s) => s.replace(
    'if (!isNonEmptyString(effect.approvalReceiptId)) {',
    'if (false) {',
  ));
  const m2 = M2.preflightTransaction(
    tx('t-m2', { effects: [{ idempotencyKey: 'send-x', approvalReceiptId: '' }] }), snap({}), policy, opts);
  if (!m2.admitted) fail('case 14: removing the approval requirement did not change behaviour; this gate proves nothing');
  else ok('case 14: mutant without the approval requirement admits an unapproved effect => this gate would catch it');

                                                                              
  const src = readFileSync(join(electronDir, 'cognitiveTransaction.ts'), 'utf8');
  const imports = [...src.matchAll(/^\s*import[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
  const illegal = imports.filter((i) => i !== 'node:crypto');
  if (illegal.length) fail(`case 15: illegal imports: ${illegal.join(', ')}`);
  else ok('case 15: imports limited to node:crypto');
                                                                                 
                                           
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  const forbidden = [
    [/\bDate\.now\(|new Date\(/, 'host clock'],
    [/\brequire\(/, 'CommonJS require'],
    [/node:(fs|child_process|net|http|https|os|worker_threads)/, 'host module'],
    [/from\s+'electron'|\bipcMain\b|\bBrowserWindow\b/, 'electron surface'],
  ];
  const hits = forbidden.filter(([re]) => re.test(code)).map(([, label]) => label);
  if (hits.length) fail(`case 15b: module reaches ${hits.join(', ')}`);
  else ok('case 15b: no clock, filesystem, process, network, or electron access in code');
                                 
  if (/\bentries\[[^\]]+\]\s*=|delete\s+snapshot\.|snapshot\.[A-Za-z]+\s*=/.test(code)) {
    fail('case 15c: module appears to mutate the caller snapshot; it must be a pure decision function');
  } else ok('case 15c: module never mutates the supplied snapshot');

} catch (err) {
  fail(`unexpected error: ${err && err.stack ? err.stack : err}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-cognitive-transaction: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-cognitive-transaction: OK (lost-update rejection, approval-bound effects, state-independent cost)');
