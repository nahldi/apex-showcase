                                                                                   
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-notice-freshness-'));
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const equal = (actual, expected, message) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  } else {
    console.log('  ok:', message);
  }
};
const need = (text, re, message) => {
  if (!re.test(text)) fail(message);
  else console.log('  ok:', message);
};
const forbid = (text, re, message) => {
  if (re.test(text)) fail(message);
  else console.log('  ok:', message);
};

try {
  const lifecyclePath = join(root, 'electron', 'subagentLifecycle.ts');
  const outfile = join(tmp, 'subagentLifecycle.mjs');
  await build({
    entryPoints: [lifecyclePath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const L = await import(pathToFileURL(outfile).href);
  for (const name of [
    'createAgentNoticeMetadata',
    'planAgentNoticeConsumption',
    'shouldPurgeAgentNoticeForTerminal',
  ]) {
    if (typeof L[name] !== 'function') fail(`subagentLifecycle.ts must export ${name}`);
  }
  if (failures) process.exit(1);

  const meta = (kind, sourceJobId, sourceGeneration, emittedAt = sourceGeneration) =>
    L.createAgentNoticeMetadata(kind, sourceJobId, sourceGeneration, emittedAt);
  const state = (status, generation) => ({ status, generation });
  const plan = (notices, sourceStates) =>
    L.planAgentNoticeConsumption({ notices, sourceStates });

                                                                           
  const a1 = plan(
    [{ note: 'fallback', metadata: meta('model-fallback', 'job-live', 100, 101) }],
    { 'job-live': state('running', 100) },
  );
  equal(a1.deliverIndexes, [0], 'A1 same-attempt running transient delivers');
  equal(a1.resumableIndexes, [0], 'A1 same-attempt running transient may resume');

                                                                                       
  const a2 = plan([
    { note: 'fallback', metadata: meta('model-fallback', 'job-a', 200, 201) },
    { note: 'terminal [event:job-a:1]', metadata: meta('terminal', 'job-a', 200, 210) },
  ], { 'job-a': state('done', 200) });
  equal(a2.deliverIndexes, [1], 'A2 fallback then finish then drain yields terminal only');
  equal(a2.resumableIndexes, [1], 'A2 canonical terminal can resume exactly once');

                                                                                       
  const a3 = plan([
    { note: 'terminal [event:job-b:1]', metadata: meta('terminal', 'job-b', 300, 310) },
    { note: 'approval', metadata: meta('action-approval', 'job-b', 300, 311) },
  ], { 'job-b': state('error', 300) });
  equal(a3.deliverIndexes, [0], 'A3 terminal then late transient yields terminal only');

                                                                                    
  const a4 = plan(
    [{ note: 'old fallback', metadata: meta('model-fallback', 'job-reused', 400, 401) }],
    { 'job-reused': state('running', 500) },
  );
  equal(a4.deliverIndexes, [], 'A4 old generation is suppressed after same-id continuation');
  equal(a4.resumableIndexes, [], 'A4 old generation cannot auto-resume');

                                                           
  equal(
    plan(
      [{ note: 'new soft limit', metadata: meta('soft-limit', 'job-reused', 500, 501) }],
      { 'job-reused': state('running', 500) },
    ).deliverIndexes,
    [0],
    'A5 current continuation generation delivers',
  );

                                                                                  
  const a6 = plan(
    [{ note: 'approval', metadata: meta('action-approval', 'job-approval', 600, 601) }],
    { 'job-approval': state('running', 601) },
  );
  equal(a6.deliverIndexes, [], 'A6 wrong-generation approval is suppressed');
  equal(a6.resumableIndexes, [], 'A6 wrong-generation approval cannot wake');

                                                                                      
  const a7 = plan([{ note: 'legacy mystery record' }], {});
  equal(a7.deliverIndexes, [0], 'A7 unknown legacy note is preserved for explicit delivery');
  equal(a7.resumableIndexes, [], 'A7 unknown legacy note never auto-resumes by itself');

                                                                                           
  const a8 = plan([
    { note: 'legacy terminal [event:legacy-job:7]' },
    { note: '[worker model-fallback] Background sub-agent "x" (legacy-job) was rerouted a -> b' },
  ], { 'legacy-job': state('running', 700) });
  equal(a8.deliverIndexes, [0], 'A8 legacy terminal survives while legacy transient fails safe');

                                                                           
  const a9 = plan([
    { note: 'stale A', metadata: meta('suspected-stuck', 'job-a', 800, 801) },
    { note: 'terminal B', metadata: meta('terminal', 'job-b', 810, 811) },
    { note: 'live C', metadata: meta('soft-limit', 'job-c', 820, 821) },
    { note: 'terminal D', metadata: meta('terminal', 'job-d', 830, 831) },
  ], {
    'job-a': state('done', 800),
    'job-b': state('done', 810),
    'job-c': state('running', 820),
    'job-d': state('error', 830),
  });
  equal(a9.deliverIndexes, [1, 2, 3], 'A9 unrelated delivery order stays stable');

                                                                                    
  const purgeBatch = [
    { label: 'same transient', metadata: meta('model-fallback', 'job-purge', 900, 901) },
    { label: 'terminal', metadata: meta('terminal', 'job-purge', 900, 902) },
    { label: 'old generation', metadata: meta('soft-limit', 'job-purge', 899, 900) },
    { label: 'unrelated', metadata: meta('action-approval', 'job-other', 900, 903) },
    { label: 'legacy', metadata: undefined },
  ].filter((entry) =>
    !L.shouldPurgeAgentNoticeForTerminal(entry.metadata, 'job-purge', 900));
  equal(
    purgeBatch.map((entry) => entry.label),
    ['terminal', 'old generation', 'unrelated', 'legacy'],
    'A10 terminal purge is exact and stable',
  );

  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  need(main, /interface ActingAgent[\s\S]*?jobId\?: string;[\s\S]*?jobStartedAt\?: number;/,
    'A6 ActingAgent carries canonical job id and generation');
  need(main, /const ctx: ActingAgent = \{[\s\S]*?jobId: opts\.jobId,[\s\S]*?jobStartedAt: opts\.jobStartedAt,/,
    'A6 AsyncLocalStorage context receives exact attempt identity');
  need(main, /notifyParentOfActionApproval[\s\S]*?createAgentNoticeMetadata\([\s\S]*?'action-approval',[\s\S]*?acting\.jobId,[\s\S]*?acting\.jobStartedAt!/,
    'A6 action approval metadata comes from the acting context');
  forbid(main, /notifyParentOfActionApproval[\s\S]{0,1800}?subagentJobs\.values\(\)[\s\S]{0,300}?agentId/,
    'A6 action approval never searches the registry by agentId');

  need(main, /function purgeQueuedTransientNoticesForAttempt[\s\S]*?pendingAgentNotes[\s\S]*?durableAgentResults[\s\S]*?shouldPurgeAgentNoticeForTerminal/,
    'A10 terminal purge covers both live and durable queues');
  need(main, /deliverSubagentResult[\s\S]{0,300}?purgeQueuedTransientNoticesForAttempt\(job\)/,
    'A10 durable terminal finalization purges synchronously');
  need(main, /emitSubagentDoneInline[\s\S]{0,300}?purgeQueuedTransientNoticesForAttempt\(job\)/,
    'A10 inline terminal finalization purges synchronously');
  need(main, /if \(job\.terminalDelivered\) return;/,
    'A10 terminal delivery keeps its idempotent exactly-once latch');
  need(main, /function resolveAgentNoticeMetadataForQueue[\s\S]*?inferred\?\.lifecycle !== 'terminal'[\s\S]*?sourceGeneration: source\.startedAt/,
    'A10 legacy terminal rows hydrate exact generation before entering either queue');
  const terminalAttachmentContract = (source) => {
    const start = source.indexOf('async function deliverSubagentResult');
    const end = source.indexOf('/** Fire the renderer', start);
    const delivery = start >= 0 ? source.slice(start, end > start ? end : start + 24000) : '';
    return /const terminalMetadata = createAgentNoticeMetadata\(\s*'terminal',\s*job\.id,\s*job\.startedAt,\s*job\.endedAt \|\| Date\.now\(\),?\s*\);/.test(delivery)
      && /enqueueAgentNote\(reqId, note, terminalMetadata, \{ suppressAutoResume: policy\.suppressAutoResume \}\)/.test(delivery)
      && /persistDurableAgentResult\([\s\S]{0,320}?metadata: terminalMetadata,/.test(delivery);
  };
  if (!terminalAttachmentContract(main)) {
    fail('A10 terminal delivery must explicitly attach exact metadata to live and durable queues');
  } else {
    console.log('  ok: A10 terminal delivery explicitly attaches exact metadata to both queues');
  }
  for (const [needle, replacement, label] of [
    ["createAgentNoticeMetadata(\n    'terminal',", "createAgentNoticeMetadata(\n    'model-fallback',", 'terminal lifecycle'],
    ['enqueueAgentNote(reqId, note, terminalMetadata,', 'enqueueAgentNote(reqId, note, undefined,', 'live attachment'],
    ['metadata: terminalMetadata,', 'metadata: undefined,', 'durable attachment'],
  ]) {
    if (!main.includes(needle)) {
      fail(`A10 mutation target missing: ${label}`);
    } else if (terminalAttachmentContract(main.replace(needle, replacement))) {
      fail(`A10 mutation survived: ${label}`);
    } else {
      console.log(`  ok: A10 killed ${label} mutation`);
    }
  }

                                                                                              
  need(main, /function formatAgentNoticeBatch[\s\S]*?metadata\?\.lifecycle === 'terminal'[\s\S]*?Worker update\(s\)\/notice\(s\)/,
    'A11 one helper classifies terminal-only versus mixed batches');
  const wrapperCalls = main.match(/formatAgentNoticeBatch\(/g) || [];
  equal(wrapperCalls.length, 4, 'A11 helper is used by definition plus all three injection sites');
  forbid(main, /A background sub-agent you spawned has finished/,
    'A11 old transient-as-finished wrapper is absent');
  forbid(main, /Background sub-agent\(s\) you spawned have finished while this session was idle/,
    'A11 old idle all-finished wrapper is absent');

  need(main, /function currentAgentNoticeSourceStates[\s\S]*?generation: job\.startedAt/,
    'A4 drain policy snapshots status plus current generation');
  need(main, /function takePendingAgentNotes[\s\S]*?planQueuedAgentNoteConsumption/,
    'A2 pending live drain applies freshness');
  need(main, /function takeDurableAgentResults[\s\S]*?planQueuedAgentNoteConsumption/,
    'A2 durable drain applies freshness');
  need(main, /hasFreshPendingAgentNotes[\s\S]*?resumableIndexes/,
    'A7 legacy pending prose cannot synthesize a round');
  need(main, /hasFreshResumableDurableResults[\s\S]*?planQueuedAgentNoteConsumption/,
    'A7 legacy durable prose cannot auto-resume');
  need(main, /job\.startedAt = Math\.max\(Date\.now\(\), job\.startedAt \+ 1\)[\s\S]*?conv\.opts\.jobStartedAt = job\.startedAt/,
    'A4 continuation generation is monotonic and rebound into context');
  for (const kind of ['model-fallback', 'suspected-stuck', 'soft-limit']) {
    need(main, new RegExp(`createAgentNoticeMetadata\\('${kind}', job\\.id, job\\.startedAt`),
      `A1 ${kind} carries exact attempt generation`);
  }

                                                                                
  const lifecycleSource = readFileSync(lifecyclePath, 'utf8').replace(/\r\n/g, '\n');
  const generationNeedle = 'source.generation === metadata.sourceGeneration';
  if (!lifecycleSource.includes(generationNeedle)) {
    fail('A12 generation equality seam is missing');
  } else {
    const mutantPath = join(tmp, 'subagentLifecycle-mutant.ts');
    const mutantOut = join(tmp, 'subagentLifecycle-mutant.mjs');
    writeFileSync(mutantPath, lifecycleSource.replace(generationNeedle, 'true'), 'utf8');
    await build({
      entryPoints: [mutantPath],
      outfile: mutantOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    const M = await import(pathToFileURL(mutantOut).href);
    const mutant = M.planAgentNoticeConsumption({
      notices: [{ note: 'old fallback', metadata: M.createAgentNoticeMetadata('model-fallback', 'job-reused', 400, 401) }],
      sourceStates: { 'job-reused': { status: 'running', generation: 500 } },
    });
    if (JSON.stringify(mutant.deliverIndexes) === JSON.stringify([])) {
      fail('A12 A4 did not kill the generation-compare mutant');
    } else {
      console.log('  ok: A12 generation-compare mutation is killed');
    }
  }

  if (failures) process.exit(1);
  console.log('check-subagent-notice-freshness: PASS (A1-A12)');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
