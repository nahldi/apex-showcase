                                                                                        
                                                                                    
                                                       
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-wake-deadletter-'));
let checks = 0;

function need(value, message) {
  checks += 1;
  if (!value) throw new Error(`O${checks}: ${message}`);
}

async function bundle(entry, name) {
  const outfile = join(tmp, `${name}.mjs`);
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?${Date.now()}-${name}`);
}

function enqueue(store, jobId, now) {
  return store.enqueue({
    jobId,
    agentId: `wf-${jobId}`,
    attempt: 1,
    parent: { kind: 'session', sessionId: 'session-deadletter' },
    status: 'done',
    title: jobId,
    body: `result ${jobId}\n\n[event:${jobId}:1]`,
    now,
  });
}

function runOracle(W) {
  need(typeof W.SubagentWakeStore === 'function', 'real wake module must export SubagentWakeStore');
  need(Number.isInteger(W.MAX_DELIVERY_ATTEMPTS) && W.MAX_DELIVERY_ATTEMPTS === 8, 'delivery cap must be the bounded value 8');

  const store = new W.SubagentWakeStore(() => {});
  const targetKey = W.agentTargetKey({ kind: 'session', sessionId: 'session-deadletter' });
  const first = enqueue(store, 'job-exhausted', 1_000);
  need(first, 'test envelope must enqueue');

  let now = 2_000;
  for (let failure = 0; failure < W.MAX_DELIVERY_ATTEMPTS; failure += 1) {
    const leased = store.leaseForTarget(targetKey, now);
    need(leased.length === 1 && leased[0].eventId === first.eventId, `failure ${failure + 1}: envelope must lease exactly once`);
    const released = store.release([first.eventId], {
      now,
      retry: false,
      error: 'simulated continuation failure',
      failureKind: 'oracle',
    });
    need(released.length === 1 && released[0].attempts === failure + 1, `failure ${failure + 1}: release must increment attempts`);
    now += 1;
  }

  need(!store.deliverableTargets(now).some((row) => row.targetKey === targetKey), 'an envelope at the cap must be non-deliverable before the sweep');
  const dead = store.deadLetterExhausted(now);
  need(dead.length === 1 && dead[0].eventId === first.eventId, 'sweep must return the newly dead-lettered envelope');
  const retained = store.envelopesForJob('job-exhausted')[0];
  need(retained?.orphaned === true, 'exhausted envelope must be retained as orphaned');
  need(retained?.orphanReason === 'max-retries-exceeded', 'exhausted envelope must carry the distinct dead-letter reason');
  need(!store.deliverableTargets(now).some((row) => row.targetKey === targetKey), 'dead-lettered target must remain non-deliverable');
  need(store.deadLetterExhausted(now + 1).length === 0, 'dead-letter sweep must be idempotent so notifications are one-shot');

  const fresh = enqueue(store, 'job-fresh', now + 2);
  need(fresh?.attempts === 0, 'fresh envelope must start below the cap');
  const freshLease = store.leaseForTarget(targetKey, now + 2);
  need(freshLease.length === 1 && freshLease[0].eventId === fresh.eventId, 'cap must be per-envelope: a fresh result for the same target stays deliverable');
}

try {
  const wakePath = join(root, 'electron', 'subagentWake.ts');
  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

  const real = await bundle(wakePath, 'real');
  runOracle(real);

  const deadLetterCall = main.indexOf('const exhausted = store.deadLetterExhausted();');
  const deliverableCall = main.indexOf('targets = store.deliverableTargets();');
  need(deadLetterCall >= 0 && deadLetterCall < deliverableCall, 'retry pump must dead-letter exhausted envelopes before selecting deliverable targets');
  const integration = main.slice(deadLetterCall, main.indexOf('// Archived-parent policy', deadLetterCall));
  need((integration.match(/pushAppNotification\s*\(/g) || []).length === 1, 'dead-letter integration must issue exactly one notification call per grouped target');
  need(/could not be auto-continued after repeated errors/.test(integration), 'notification must explain repeated continuation errors');
  need(/retained in the wake store/.test(integration), 'notification must say worker results were retained');
  need(/no more automatic resume attempts/.test(integration), 'notification must say auto-resume has stopped');
  need(pkg.scripts?.['check:wake-deadletter'] === 'node scripts/check-wake-deadletter.mjs', 'package.json must register check:wake-deadletter');

  const source = readFileSync(wakePath, 'utf8');
  const mutated = source.replaceAll('e.attempts >= MAX_DELIVERY_ATTEMPTS', 'false');
  need(mutated !== source, 'mutation setup must remove the production cap predicates');
  const mutantPath = join(tmp, 'subagentWake-mutant.ts');
  writeFileSync(mutantPath, mutated);
  const mutant = await bundle(mutantPath, 'mutant');
  let mutationRejected = false;
  try {
    runOracle(mutant);
  } catch {
    mutationRejected = true;
  }
  need(mutationRejected, 'mutation removing the delivery cap must be rejected by this oracle');

  console.log(`check-wake-deadletter: PASS (${checks} assertions)`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
