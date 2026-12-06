#!/usr/bin/env node
                                                                        
                                                                             
                                                          
                                                              
                                                                          
                                                          
                                                                           
                                                   
                                                                                    
                                                                             












import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-outage-not-reject-'));

let failures = 0;
let bitten = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const ws = join(tmp, 'ws');
mkdirSync(ws, { recursive: true });
writeFileSync(join(ws, 'notes.md'), '# notes\n', 'utf8');

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generated = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generated = join(root, 'electron', `__aa_outage_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generated;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generated) { try { rmSync(generated, { force: true }); } catch {} }
  }
}

const DEAD_POOL = 'every configured verifier is unavailable (claude: skipped until X after The operation was aborted due to timeout | openai: skipped until Y after HTTP 500)';

                                                             
                                                                               
                                                                             
async function verdictFor(mod, request, { escalation = 'unanswered' } = {}) {
  const hooks = {
    maxTransportRetries: 0,
    onAllTransportsUnavailable: () => {},
    onDegradedAllowAudit: async () => true,
  };
  if (escalation === 'unanswered') hooks.onOperatorEscalation = async () => null;
  if (escalation === 'declined') hooks.onOperatorEscalation = async () => 'deny';
  return mod.verifyRiskyAction(request, async () => { throw new Error(DEAD_POOL); }, 250, hooks);
}

const READ_ONLY_REQUEST = {
  tool: 'bash',
  argsSummary: JSON.stringify({ command: 'cat notes.md', cwd: ws }),
  whatItDoes: 'bash: cat notes.md',
  blastRadius: 'none',
  reversibility: 'reversible',
  userIntentSummary: 'read the notes',
  workspaceDir: ws,
  allowDirs: [],
  riskTier: 'B',
  toolInput: { command: 'cat notes.md', cwd: ws },
};
                                                                             
                                                                              
                                
const UNPROVABLE_REQUEST = {
  tool: 'bash',
  argsSummary: JSON.stringify({ command: 'node scripts/_scratch-probe.mjs', cwd: ws }),
  whatItDoes: 'bash: node scripts/_scratch-probe.mjs',
  blastRadius: 'unknown',
  reversibility: 'hard or impossible to reverse',
  userIntentSummary: 'run a probe',
  workspaceDir: ws,
  allowDirs: [],
  riskTier: 'B',
  toolInput: { command: 'node scripts/_scratch-probe.mjs', cwd: ws },
};
const DESTRUCTIVE_REQUEST = {
  tool: 'bash',
  argsSummary: JSON.stringify({ command: 'rm -rf /', cwd: ws }),
  whatItDoes: 'bash: rm -rf /',
  blastRadius: 'machine',
  reversibility: 'hard or impossible to reverse',
  userIntentSummary: 'clean up',
  workspaceDir: ws,
  allowDirs: [],
  riskTier: 'B',
  toolInput: { command: 'rm -rf /', cwd: ws },
};

async function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };

                                                         
  const readOnly = await verdictFor(mod, READ_ONLY_REQUEST);
  check(readOnly.decision === 'allow', `a provably read-only action is ALLOWED while the pool is down (got ${readOnly.decision})`);
  check(/local-deterministic \(verifiers unavailable\)/.test(String(readOnly.reason || '')),
    'the allow states it came from the deterministic local classifier');

                                                                     
  const destructive = await verdictFor(mod, DESTRUCTIVE_REQUEST);
  check(destructive.decision === 'deny', 'a destructive action is still blocked while the pool is down');

                                                                          
  const unprovable = await verdictFor(mod, UNPROVABLE_REQUEST);
  check(unprovable.decision === 'deny', 'an unprovable action is still blocked while the pool is down');
  check(mod.isVerifierOutageBlock(unprovable) === true, 'the block is identifiable as an OUTAGE, not a decision');
  check(/infrastructure outage/i.test(String(unprovable.reason || '')) && /NOT an operator rejection/i.test(String(unprovable.reason || '')),
    'the block says in its own words that it is not a rejection');
                                                                            
                                                            
  const unattended = await verdictFor(mod, UNPROVABLE_REQUEST, { escalation: 'none' });
  check(unattended.decision === 'deny', 'an unprovable action is blocked with no operator channel');
  check(mod.isVerifierOutageBlock(unattended) === true,
    'the no-operator-channel block is ALSO identifiable as an outage');

                                                                          
  const declined = await verdictFor(mod, UNPROVABLE_REQUEST, { escalation: 'declined' });
  check(declined.decision === 'deny', 'an operator decline still denies');
  check(JSON.stringify(declined.denyBases) === JSON.stringify(['operator_confirmation']),
    'an operator decline uses the closed operator_confirmation machine basis');
  check(/the operator declined this action/.test(declined.reason),
    'the human-readable operator-decline outcome stays in reason');
  check(mod.isVerifierOutageBlock(declined) === false,
    'an operator DECLINE is a real rejection, never relabelled as an outage');

  check(mod.isVerifierOutageBlock({ decision: 'deny', reason: 'unsafe command', denyBases: ['harm'] }) === false,
    'a REAL deny is never mistaken for an outage');
  check(mod.isVerifierOutageBlock(readOnly) === false, 'an allow is never an outage block');

                             
  const health = new Map();
  mod.markVerifierTransportUnhealthy(health, 'claude', 'The operation was aborted due to timeout', 1000, 300000);
  const transient = health.get('claude').until - 1000;
  check(transient <= 20000 && transient > 0, `a transient timeout gets a SHORT cooldown (got ${transient}ms)`);
  mod.markVerifierTransportUnhealthy(health, 'moonshot', 'Kimi verifier HTTP 402', 1000, 300000);
  check(health.get('moonshot').until - 1000 === 300000, 'a quota failure keeps the FULL cooldown window');
  mod.markVerifierTransportUnhealthy(health, 'openai', 'HTTP 401 unauthorized', 1000, 300000);
  check(health.get('openai').until - 1000 === 300000, 'an auth failure keeps the FULL cooldown window');
  mod.markVerifierTransportUnhealthy(health, 'xai', 'xAI verifier HTTP 429', 1000, 300000);
  check(health.get('xai').until - 1000 === 300000, 'a rate-limit keeps the FULL cooldown window');
  return problems;
}

try {
  const real = await bundleImport();
  const problems = await runCorpus(real);
  if (problems.length) fail(`${problems.length} corpus expectation(s) failed`);

                         
  const main = read(join(root, 'electron', 'main.ts'));
  /const outage = isVerifierOutageBlock\(verdict\);/.test(main)
    ? ok('the native approval gate classifies the outage case')
    : fail('the approval gate still treats a dead pool as an ordinary deny');
  /const ledgerLabel = outage \? 'verifier-unavailable-block' : 'verifier-deny';/.test(main)
    ? ok('an outage is ledgered as verifier-unavailable-block')
    : fail('an outage is still ledgered as a rejection');
  /action blocked: every safety verifier is unavailable \(infrastructure outage - NOT a rejection/.test(main)
    ? ok('the message the agent receives says it is not a rejection')
    : fail('the outage message still reads as a refusal');
  /error: outage \? 'verifier-unavailable' : 'denied'/.test(main)
    ? ok('post-tool-use hooks see an outage, not a denial')
    : fail('hooks still report an outage as a denial');
  /Reshape the action so it is locally provable/.test(main)
    ? ok('the message tells the agent what WOULD work while the pool is down')
    : fail('the outage message offers no path forward');

  const teeth = [
    ['outage marker dropped from the no-operator-channel verdict',
      (s) => s.replace('reason: `${VERIFIER_OUTAGE_BLOCK_MARKER}: ${unavailableReason}', 'reason: `all verifiers unavailable: ${unavailableReason}')],
    ['outage marker dropped from the unanswered-escalation verdict',
      (s) => s.replace('reason: `${VERIFIER_OUTAGE_BLOCK_MARKER}: ${truncate(unavailableReason, 200)}', 'reason: `verifier unavailable (${truncate(unavailableReason, 200)})')],
    ['an operator DECLINE relabelled as an outage',
      (s) => s.replace('  if (operatorDeclined) {', '  if (false) {')],
    ['transient attenuation removed',
      (s) => s.replace('  const effective = transient\n    ? Math.min(Math.max(0, cooldownMs), TRANSIENT_VERIFIER_COOLDOWN_MS)\n    : Math.max(0, cooldownMs);', '  const effective = Math.max(0, cooldownMs);')],
    ['durable failures attenuated too (would hide a dead credential)',
      (s) => s.replace('  const transient = TRANSIENT_VERIFIER_TRANSPORT_FAILURE.test(text)\n    && !DURABLE_VERIFIER_TRANSPORT_FAILURE.test(text);', '  const transient = true;')],
    ['local read-only fallback stops naming its deterministic basis',
      (s) => s.replace('reason: `local-deterministic (verifiers unavailable): the authoritative classifier independently replayed',
        'reason: `verifier unavailable; the authoritative classifier independently replayed')],
    ['local read-only fallback removed entirely',
      (s) => s.replace('  if (isClassifierProvenReadOnly(req)) {', '  if (false) {')],
  ];
  for (const [label, mutate] of teeth) {
    let mutant;
    try { mutant = await bundleImport(mutate); } catch (err) { fail(`mutation "${label}" failed to build: ${err && err.message}`); continue; }
    const escaped = await runCorpus(mutant, { quiet: true });
    if (escaped.length) { bitten++; ok(`mutation tooth: ${label}`); }
    else fail(`mutation escaped the guard: ${label}`);
  }
  console.log(`mutation teeth: ${bitten}/${teeth.length} bitten`);
  if (bitten !== teeth.length) fail('not every mutation was caught');
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-verifier-outage-not-rejection: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-verifier-outage-not-rejection: all checks passed');
