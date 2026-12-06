                                                                                      
  
                                                                              
                                                                                
                                                                             
                                                                                   
                                     
  
                                                                               
                                                               
                                                                             
                                                                              
                                                                             
                                        

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-subcancel-'));
try {
  const bundle = async (rel) => {
    const outfile = join(tmp, rel.replace(/[\\/]/g, '_') + '.mjs');
    await build({
      entryPoints: [join(root, rel)],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return import(pathToFileURL(outfile).href);
  };
  const bundleSource = async (source, tag) => {
    const src = join(tmp, `${tag}.ts`);
    const out = join(tmp, `${tag}.mjs`);
    writeFileSync(src, source);
    await build({ entryPoints: [src], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return import(pathToFileURL(out).href);
  };
  const L = await bundle('electron/subagentLifecycle.ts');
  const W = await bundle('electron/subagentWake.ts');

                                                                        
                                                                                  
                                          
  for (const fn of ['requestStop', 'resolveTerminalReason', 'terminalDeliveryPolicy', 'shouldForceStopWorker', 'shouldEvictConversation', 'partialArtifactRelPath', 'buildPartialArtifactMarkdown', 'partialPreview', 'isBareCancelText', 'describeConfiguredCaps', 'shouldCheckpointPartial', 'hasPartialWorkToCheckpoint', 'hasDanglingToolUse', 'closeDanglingToolUse', 'suspectedStuckNote', 'canAutoResume', 'shouldResumeAfterRedelivery', 'suppressesAutoResume']) {
    if (typeof L[fn] !== 'function') { fail(`subagentLifecycle.ts must export ${fn}`); }
  }
  if (failures) process.exit(1);
  ok('pure lifecycle surface exported (incl. the resume state machine)');

                                                                                  
                                                                                
                                                                       
  if (L.shouldForceStopWorker({ status: 'running', ageMs: 10 * 60_000, hasStopRequest: false, parentSessionDeleted: false }))
    fail('case 1: a running worker with a live parent and no stop request must keep running (parent abort detaches, not kills)');
  else ok('case 1: detached parent abort leaves the child running');

                                                                             
  if (L.shouldForceStopWorker({ status: 'running', ageMs: 47 * 60_000, hasStopRequest: false, parentSessionDeleted: false }))
    fail('case 2: a 47-minute healthy worker must NOT be killed (the 45-min age reaper class)');
  else ok('case 2: 47-min healthy worker is not killed');

                                                                                    
                                                                           
  if (L.shouldForceStopWorker({ status: 'running', ageMs: 6 * 60 * 60_000, hasStopRequest: false, parentSessionDeleted: false }))
    fail('case 3: even a 6-hour worker must not be killed on age alone');
  if (!L.shouldForceStopWorker({ status: 'running', ageMs: 30_000, hasStopRequest: true, parentSessionDeleted: false }))
    fail('case 3: a typed stop request must stop a worker regardless of (young) age');
  if (!L.shouldForceStopWorker({ status: 'running', ageMs: 30_000, hasStopRequest: false, parentSessionDeleted: true }))
    fail('case 3: a deleted parent session must stop the worker');
  ok('case 3: age != zombie; only stop request / parent-gone stop a worker');

                                                                                      
                                                                             
                                                                                 
  if (L.canAutoResume([])) fail('case 3b: an EMPTY fresh-results set must never auto-resume');
  if (L.canAutoResume([{ suppressAutoResume: true }, { suppressAutoResume: true }]))
    fail('case 3b: a wholly-suppressed (deliberate-stop) batch must never auto-resume');
  if (!L.canAutoResume([{ suppressAutoResume: true }, { suppressAutoResume: false }]))
    fail('case 3b: a batch with >=1 resumable result must be allowed to auto-resume');
  if (L.shouldResumeAfterRedelivery({ queuedAny: true, resumableAny: false, hasFreshResumable: true }))
    fail('case 3b: a newly-queued wholly-suppressed lease must NOT resume (no untyped freshness fallback)');
  if (!L.shouldResumeAfterRedelivery({ queuedAny: true, resumableAny: true, hasFreshResumable: false }))
    fail('case 3b: a newly-queued resumable lease must resume');
  if (L.shouldResumeAfterRedelivery({ queuedAny: false, resumableAny: true, hasFreshResumable: false }))
    fail('case 3b: nothing newly queued + no fresh resumable in the queue must NOT resume');
  if (!L.shouldResumeAfterRedelivery({ queuedAny: false, resumableAny: false, hasFreshResumable: true }))
    fail('case 3b: nothing newly queued but a fresh resumable already queued must resume');
  if (!L.suppressesAutoResume('operator') || !L.suppressesAutoResume('engine-stop') || !L.suppressesAutoResume('parent-session-deleted'))
    fail('case 3b: operator / engine-stop / parent-session-deleted are deliberate → must suppress auto-resume');
  if (L.suppressesAutoResume('provider-cap') || L.suppressesAutoResume('provider-error') || L.suppressesAutoResume('app-exit'))
    fail('case 3b: provider-cap / provider-error / app-exit are FAILURES → must stay resumable (switch provider / retry / recover)');
  ok('case 3b: resume state machine executed — deliberate stops suppress, failures stay resumable');

                                                                               
                                                                                 
                                                                                
  const cap = L.requestStop(null, 'runtime-cap', 'hard runtime deadline reached (15m)');
  if (!cap.accepted) fail('case 4: first runtime-cap stop must be accepted');
  if (!/15m/i.test(cap.termination.reason)) fail(`case 4: runtime-cap reason must name the deadline, got "${cap.termination.reason}"`);
  if (L.isBareCancelText(cap.termination.reason)) fail('case 4: a typed runtime-cap reason must never be bare Cancelled');
  if (L.resolveTerminalReason(cap.termination, new Error('Cancelled')) !== cap.termination.reason)
    fail('case 4: transport AbortError must not replace the typed runtime-cap reason');
  const capPolicy = L.terminalDeliveryPolicy({ termination: cap.termination, parentAddressable: true });
  if (!capPolicy.deliver || capPolicy.suppressAutoResume)
    fail('case 4: a runtime-cap must deliver + remain resumable');
  ok('case 4: runtime-cap is typed, terminal, durable, and resumable');

                                                                                   
                                                                              
  const first = L.requestStop(null, 'operator', 'killed via the Workflow worker-kill control');
  const second = L.requestStop(first.termination, 'provider-error', 'AbortError');
  if (second.accepted) fail('case 5: a later stop request must NOT overwrite the first typed cause');
  if (second.termination !== first.termination) fail('case 5: the surviving termination must be the FIRST one');
  const surfaces = [
    L.resolveTerminalReason(second.termination, new Error('Cancelled')),
    L.resolveTerminalReason(second.termination, 'canceled'),
    L.resolveTerminalReason(second.termination, undefined),
  ];
  if (new Set(surfaces).size !== 1 || surfaces[0] !== first.termination.reason)
    fail(`case 5: all surfaces must show the SAME first typed reason, got ${JSON.stringify(surfaces)}`);
  ok('case 5: overwrite race preserves the first typed reason across all surfaces');

                                                                                 
                                                                                 
  const prev = L.partialPreview('x'.repeat(5000));
  if (!prev || prev.length > 720) fail('case 6: partial preview must be non-empty and bounded');
  const rel = L.partialArtifactRelPath('job-7/../..\\evil id');
  if (!/^subagent-output\/[A-Za-z0-9._-]+\.partial\.md$/.test(rel))
    fail(`case 6: artifact path must be sanitized under subagent-output/, got "${rel}"`);
                                                                              
  const relDirect = L.partialArtifactRelPath('direct-wf-abc123');
  if (!/^subagent-output\/direct-wf-abc123\.partial\.md$/.test(relDirect))
    fail(`case 6: a direct-caller partial key must resolve to a valid artifact path, got "${relDirect}"`);
  const md = L.buildPartialArtifactMarkdown({
    jobId: 'job-7', title: 'long research lane', model: 'claude-opus-4-8',
    startedAt: Date.now() - 46 * 60_000, now: Date.now(),
    assembled: 'A'.repeat(500_000), toolCalls: 12, tokens: 34567,
    terminalReason: 'stopped by a provider usage cap: openai usage-limit',
  });
  if (md.length > 450_000) fail('case 6: partial artifact must be bounded (tail-kept)');
  if (!md.includes('job-7') || !md.includes('usage-limit')) fail('case 6: artifact must carry job id + terminal reason');
  if (!md.includes('earlier chars trimmed')) fail('case 6: over-budget artifact must state that it trimmed the head');
  if (!md.includes('34567')) fail('case 6: artifact must carry the token counter');
  ok('case 6: partial handoff has a bounded preview + sanitized artifact path (job + direct keys)');

                                                                     
  if (L.hasPartialWorkToCheckpoint({ assembled: '', toolCalls: 0, progressTail: '', toolSummaries: [] }))
    fail('case 6b: an empty run (no prose, no tools, no tail) must NOT checkpoint (no phantom artifact)');
  if (!L.hasPartialWorkToCheckpoint({ assembled: '', toolCalls: 3, progressTail: '', toolSummaries: ['grep(x) -> ok'] }))
    fail('case 6b: a tool-only run must count as checkpointable work');
  if (!L.hasPartialWorkToCheckpoint({ assembled: '', toolCalls: 0, progressTail: 'thinking about the plan…', toolSummaries: [] }))
    fail('case 6b: a run with only a streamed progress tail must count as checkpointable work');
  const toolMd = L.buildPartialArtifactMarkdown({
    jobId: 'job-tool', title: 'tool-only lane', startedAt: Date.now() - 60_000, now: Date.now(),
    assembled: '', toolCalls: 2, tokens: 10,
    progressTail: 'deciding which files to read',
    toolSummaries: ['read_file(main.ts) -> ok in 12ms', 'grep(pattern) -> ok in 4ms'],
  });
  if (!toolMd.includes('read_file(main.ts)') || !toolMd.includes('Completed tool calls'))
    fail('case 6b: the artifact of a tool-only run must include the completed tool summaries');
  if (!toolMd.includes('deciding which files to read'))
    fail('case 6b: the artifact must include the progress tail when there is no assistant prose');
  ok('case 6b: tool-only / progress-tail work is checkpointable and lands in the artifact');

                                                             
  const dangling = [
    { role: 'user', content: 'go' },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'x', input: {} }, { type: 'tool_use', id: 'b', name: 'y', input: {} }] },
  ];
  if (!L.hasDanglingToolUse(dangling)) fail('case 6c: a trailing assistant tool_use must be detected as dangling');
  const repaired = L.closeDanglingToolUse(dangling, [{ type: 'tool_result', tool_use_id: 'a', content: 'done-a' }]);
  const tail = repaired[repaired.length - 1];
  if (tail.role !== 'user' || !Array.isArray(tail.content)) fail('case 6c: repair must append a user tool_result turn');
  else {
    const ids = tail.content.map((b) => b.tool_use_id).sort();
    if (ids.join(',') !== 'a,b') fail(`case 6c: every dangling tool_use id must get a tool_result, got ${ids}`);
    const bBlock = tail.content.find((b) => b.tool_use_id === 'b');
    if (!/interrupted/i.test(String(bBlock.content))) fail('case 6c: an uncompleted tool_use must get a synthesized interrupted result');
    const aBlock = tail.content.find((b) => b.tool_use_id === 'a');
    if (aBlock.content !== 'done-a') fail('case 6c: a COMPLETED tool result must be kept as-is');
  }
  if (L.hasDanglingToolUse([{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'text only' }]))
    fail('case 6c: a normal assistant text tail must NOT be flagged dangling');
  ok('case 6c: dangling tool_use tail is repaired into a valid resumable thread');

                                                                                      
  const stuckNote = L.suspectedStuckNote({ id: 'job-9', title: 'slow lane' }, 12);
  if (!/still running/i.test(stuckNote) || !/message_subagent/.test(stuckNote) || !stuckNote.includes('job-9'))
    fail('case 6d: the suspected-stuck note must say the worker is STILL RUNNING and how to steer/stop it');
  ok('case 6d: suspected-stuck note is a non-terminal orchestrator hand-off');

                                                                                     
  const opPolicy = L.terminalDeliveryPolicy({ termination: first.termination, parentAddressable: true });
  if (!opPolicy.deliver) fail('case 7: an operator stop must still DELIVER to the parent');
  if (!opPolicy.suppressAutoResume) fail('case 7: an operator stop must suppress headless auto-resume');
  if (opPolicy.orphanForOperator) fail('case 7: an addressable parent is not an orphan case');
  ok('case 7: operator stop delivers + persists but does not auto-resume');

                                                                          
                                                                                   
  const provTerm = L.requestStop(null, 'provider-error', 'stream disconnected: 529 overloaded').termination;
  const provCapTerm = L.requestStop(null, 'provider-cap', 'anthropic usage-limit (resets tomorrow)').termination;
  for (const t of [provTerm, provCapTerm, null]) {
    const p = L.terminalDeliveryPolicy({ termination: t, parentAddressable: true });
    if (!p.deliver || p.suppressAutoResume)
      fail('case 8: a failure/provider-cap terminal must deliver AND allow the headless wake (no suppression)');
  }
  ok('case 8: failure + provider-cap wakes durable-deliver and can headless-wake the parent');

                                                                                  
                                                                            
                                                                    
  {
    const store = new W.SubagentWakeStore(() => {}, undefined);
    const parent = { kind: 'session', sessionId: 's-crash' };
    store.recordLaunch({
      jobId: 'job-crash', agentId: 'wf-crash', title: 'interrupted lane', parent,
      model: 'claude-opus-4-8', startedAt: Date.now() - 20 * 60_000, attempt: 1,
      checkpointPath: 'C:/ud/subagent-output/job-crash.partial.md',
      lastProgressAt: Date.now() - 60_000,
    });
    const interrupted = store.bootRecoverInterrupted();
    const envs = store.leaseForTarget(W.agentTargetKey(parent));
    if (interrupted.length !== 1) fail(`case 9: boot recovery must return exactly one interrupted record for Resume/Dismiss, got ${interrupted.length}`);
    else if (interrupted[0].checkpointPath !== 'C:/ud/subagent-output/job-crash.partial.md')
      fail('case 9: the explicit interrupted record must retain its partial checkpoint path');
    if (envs.length !== 0) fail(`case 9: physical interruption must not synthesize an auto-replay envelope, got ${envs.length}`);
    if (store.snapshot().running.length !== 0) fail('case 9: wake-store running mirrors must clear after attribution');
    ok('case 9: physical interruption stays explicit Resume/Dismiss with no provider auto-replay');
  }

                                                                                  
  {
    const store = new W.SubagentWakeStore(() => {}, undefined);
    const parent = { kind: 'session', sessionId: 's-scrub' };
    store.recordLaunch({
      jobId: 'job-scrub', agentId: 'wf-scrub', title: 'tool-only lane', parent,
      model: 'claude-opus-4-8', startedAt: Date.now() - 5 * 60_000, attempt: 1,
      checkpointPath: 'C:/ud/subagent-output/job-scrub.partial.md',
      lastProgressAt: Date.now() - 30_000,
    });
    const scrubbed = store.scrubMissingCheckpoints(() => false);                   
    if (scrubbed !== 1) fail(`case 9b: a missing checkpoint claim must be scrubbed, got ${scrubbed}`);
    const interrupted = store.bootRecoverInterrupted();
    const envs = store.leaseForTarget(W.agentTargetKey(parent));
    if (interrupted.length !== 1) fail('case 9b: boot recovery must still return one explicit interrupted record');
    else if (interrupted[0].checkpointPath) fail('case 9b: the interrupted record must NOT advertise a partial artifact that was never written');
    if (envs.length !== 0) fail('case 9b: scrubbed physical interruption must not become an auto-replay envelope');
    ok('case 9b: never-written checkpoint claims are scrubbed from explicit recovery (no phantom artifact advertised)');
  }

                                                                                     
  {
    const store = new W.SubagentWakeStore(() => {}, undefined);
    const parent = { kind: 'session', sessionId: 's-ack' };
    const env = store.enqueue({
      jobId: 'job-ack', agentId: 'wf-ack', attempt: 1, parent, status: 'error',
      title: 'lane', body: 'done [event:job-ack:1]', partialPath: 'C:/ud/subagent-output/job-ack.partial.md',
    });
    const acked = store.ack([env.eventId]);
    if (!Array.isArray(acked) || acked.length !== 1) fail('case 9c: ack must return the acked envelopes');
    else if (acked[0].partialPath !== 'C:/ud/subagent-output/job-ack.partial.md')
      fail('case 9c: the acked envelope must carry its partialPath for cleanup');
    if (store.ack(['nonexistent']).length !== 0) fail('case 9c: acking an unknown id must return []');
    ok('case 9c: ack returns acked envelopes (partial-artifact cleanup hook)');
  }

                                                                                   
  const THIRTY = 30 * 60_000;
  if (L.shouldEvictConversation(true, THIRTY + 1, THIRTY)) fail('case 10: a BUSY conversation must not be evicted at 30 min');
  if (L.shouldEvictConversation(true, 6 * 60 * 60_000, THIRTY)) fail('case 10: a BUSY conversation must not be evicted at ANY age');
  if (!L.shouldEvictConversation(false, THIRTY + 1, THIRTY)) fail('case 10: an IDLE conversation past the limit must still be evicted');
  ok('case 10: busy conversation survives eviction; idle one does not');

                                                                           
  for (const raw of ['Cancelled', 'canceled', 'CANCELLED.', 'AbortError', 'The operation was aborted', new Error('Cancelled'), '']) {
    const shown = L.resolveTerminalReason(null, raw);
    if (L.isBareCancelText(shown)) fail(`case 11: untyped abort "${String(raw)}" surfaced as bare cancel: "${shown}"`);
    if (!/partial output|interrupted/i.test(shown)) fail(`case 11: the normalized fallback must be honest about interruption, got "${shown}"`);
  }
  const real = L.resolveTerminalReason(null, new Error('ENOENT: no such file'));
  if (!real.includes('ENOENT')) fail('case 11: a REAL error message must pass through untouched');
  ok('case 11: legacy abort fallback never surfaces bare Cancelled');

                                                                                                                                   
  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const body = (name) => {
    const i = main.indexOf(name);
    return i < 0 ? '' : main.slice(i, i + 6000);
  };
                                                                                 
                                                                                  
                                    



  const rsub = (() => {
    const i = main.indexOf('async function runSubagent');
    if (i < 0) return '';
    const next = main.slice(i + 1).search(/\n(?:export )?(?:async )?function [A-Za-z_$]/);
    return next < 0 ? main.slice(i) : main.slice(i, i + 1 + next);
  })();

  const wired = [
    [/from '\.\/subagentLifecycle\.js'/, 'main.ts imports subagentLifecycle'],
    [/function requestSubagentStop\(/, 'requestSubagentStop helper exists (single idempotent stop path)'],
    [/lifecycleRequestStop\(job\.termination, kind, detail\)/, 'requestSubagentStop delegates first-cause-wins to the pure module'],
    [/function settleSubagentJobError[\s\S]{0,800}job\.error = resolveTerminalReason\(job\.termination, rawError\)/, 'the single terminal-error chokepoint resolves the typed reason (no unconditional overwrite)'],
    [/requestSubagentStop\(job, 'operator'/, 'operator kill goes through the typed stop path'],
    [/requestSubagentStop\(j, 'parent-session-deleted'/, 'deleted-parent reap goes through the typed stop path'],
    [/requestSubagentStop\(job, 'engine-stop'/, 'engine stop goes through the typed stop path'],
    [/opts\.requestStop\?\.\(kind, detail\)/, 'recordTypedStop must mirror the typed cause out to the job via opts.requestStop'],
    [/const persistWorkerConversation = \(\) => \{/, 'shared success/failure conversation finalizer exists'],
    [/checkpointPartial\(true, surfaced\)/, 'the failure path finalizes the bounded partial artifact'],
    [/const policy = terminalDeliveryPolicy\(\{ termination: job\.termination, parentAddressable \}\)/, 'delivery is decided by the typed policy'],
    [/suppressAutoResume: policy\.suppressAutoResume \|\| undefined/, 'the wake envelope carries the suppressAutoResume policy'],
    [/if \(!env\.suppressAutoResume\) resumableAny = true/, 'the redelivery pump honors suppressAutoResume'],
    [/stop_kind: j\.termination\.kind, stop_reason: j\.termination\.reason/, 'check_subagents shows the typed stop kind + canonical reason'],
    [/partial_output_path: j\.partialPath/, 'check_subagents shows the partial artifact path'],
  ];
  for (const [re, why] of wired) {
    if (!re.test(main)) fail(`wiring: ${why}`);
  }
  if (!failures) ok('wiring: main.ts runs on the typed lifecycle policy');

                                                                                
                                                                             
                                                                   
  const sourceRegion = (source, start, end) => {
    const from = source.indexOf(start);
    if (from < 0) return '';
    const to = source.indexOf(end, from + start.length);
    return to < 0 ? '' : source.slice(from, to);
  };
  const interactiveCapContractFailures = (source) => {
    const problems = [];
    const need = (condition, message) => { if (!condition) problems.push(message); };
    const multiSchema = sourceRegion(source, "    name: 'spawn_subagents',", "    name: 'check_subagents',");
    const singleSchema = sourceRegion(source, "    name: 'spawn_subagent',", "    name: 'ask_codex',");
    const multiHandler = sourceRegion(source, "    if (name === 'spawn_subagents') {", "    if (name === 'check_subagents') {");
    const singleHandler = sourceRegion(source, "    if (name === 'spawn_subagent') {", "    if (name === 'note_get') {");
    const launch = sourceRegion(source, 'function launchSubagentJob(', '\nfunction queuedWorkerCapacityError(');
    const jobView = sourceRegion(source, 'function subagentJobView(', '\nfunction composeSubagentSystemPrompt(');
    const regions = { multiSchema, singleSchema, multiHandler, singleHandler, launch, jobView };
    for (const [name, region] of Object.entries(regions)) need(!!region, `missing source region: ${name}`);

    const schemaCap = /\b(?:max_runtime(?:_ms|_minutes)?|maxRuntimeMs|max_tool_calls|maxToolCalls|token_budget|tokenBudget|max_rounds|maxRounds|hardBudgets)\s*:/;
    need(!schemaCap.test(multiSchema), 'spawn_subagents schema must not advertise a finite worker cap');
    need(!schemaCap.test(singleSchema), 'spawn_subagent schema must not advertise a finite worker cap');

    const finiteAssignment = /opts\.(?:maxRuntimeMs|maxToolCalls|tokenBudget|maxRounds|hardBudgets)\s*=\s*(?!undefined\b)/;
    need(!finiteAssignment.test(multiHandler), 'spawn_subagents handler must not restore a finite worker cap');
    need(!finiteAssignment.test(singleHandler), 'spawn_subagent handler must not restore a finite worker cap');
    need(/clearInteractiveWorkerCaps\(opts\);/.test(multiHandler), 'spawn_subagents must scrub legacy caps before admission');
    need(/clearInteractiveWorkerCaps\(opts\);/.test(singleHandler), 'spawn_subagent must scrub legacy caps before admission');
    need(/clearInteractiveWorkerCaps\(opts\);/.test(launch), 'launchSubagentJob must fail closed by scrubbing legacy caps');

    const displayedCap = /(?:\bcaps|\bmax_runtime(?:_ms|_minutes)?|\bmaxRuntimeMs)\s*:/;
    need(!displayedCap.test(multiHandler), 'spawn_subagents launch results must not display caps/max_runtime');
    need(!displayedCap.test(singleHandler), 'spawn_subagent launch result must not display caps/max_runtime');
    need(!displayedCap.test(jobView), 'subagent job views must not display caps/max_runtime');
    need(!/job\.caps/.test(multiHandler + singleHandler + jobView), 'no interactive result surface may spread legacy job.caps');
    return problems;
  };

  const capContractProblems = interactiveCapContractFailures(main);
  if (capContractProblems.length) fail(`interactive no-cap contract: ${capContractProblems.join('; ')}`);
  const interactiveCapMutants = [
    ['finite launch cap', main.replace('        clearInteractiveWorkerCaps(opts);', '        clearInteractiveWorkerCaps(opts); opts.maxRuntimeMs = 60_000;')],
    ['finite cap schema', main.replace("        prompt: { type: 'string', description: 'Self-contained task description for the sub-agent.' },", "        prompt: { type: 'string', description: 'Self-contained task description for the sub-agent.' },\n        max_runtime_minutes: { type: 'number' },")],
    ['finite cap display', main.replace('            status: job.status,\n          });', '            status: job.status,\n            caps: { max_runtime_ms: 60_000 },\n          });')],
  ];
  for (const [name, mutant] of interactiveCapMutants) {
    if (mutant === main) fail(`interactive no-cap mutation anchor missing: ${name}`);
    else if (interactiveCapContractFailures(mutant).length === 0) fail(`interactive no-cap mutation escaped: ${name}`);
  }
  if (!failures) ok(`interactive launch schemas/results expose no caps (${interactiveCapMutants.length} mutation teeth)`);

                                                                                
  if (!/let runtimeCapTimer: NodeJS\.Timeout \| null = setTimeout\(\(\) => \{/.test(rsub))
    fail('#1: runSubagent must install a real runtime deadline timer');
  if (!/lifecycleRequestStop\(localTermination, 'runtime-cap', detail\)/.test(rsub))
    fail('#1: the deadline must record a typed runtime-cap');
  if (!/checkpointPartial\(true, surfaced\)/.test(rsub) || !/opts\.requestStop\?\.\('runtime-cap', detail, \{ settle: true \}\)/.test(rsub))
    fail('#1: runtime-cap must checkpoint before immediate settle');
  if (!/if \(!ac\.signal\.aborted\) ac\.abort\(\)/.test(rsub))
    fail('#1: runtime-cap must abort the live stream/tool');
  if (!/clearTimeout\(runtimeCapTimer\)/.test(rsub))
    fail('#1: runtime timer must clear on every exit');
  if (!/const checkSoftLimits = \(\) => \{/.test(rsub) || !/noteSoftLimit\('tool'/.test(rsub) || !/noteSoftLimit\('token'/.test(rsub))
    fail('#1: tool/token soft-limit signaling must remain');
  if (/noteSoftLimit\('runtime'/.test(rsub))
    fail('#1: runtime must not regress to a soft limit');
  if (!failures) ok('#1: runtime hard-stops; tool/token budgets remain advisory');

                                                                                        
                                                                              
  if (!/classifyWorkerFailure\(rawMsg\)/.test(rsub))
    fail('#2: runSubagent must classify a provider failure (classifyWorkerFailure) for DIRECT callers');
  if (!/recordTypedStop\('provider-cap'/.test(rsub))
    fail('#2: a provider usage/rate/quota cap must be recorded as a TYPED provider-cap local termination');
  if (!/if \(!opts\.getTermination && localTermination\) \{\n\s*throw new Error\(surfaced\);/.test(rsub))
    fail('#2: a direct caller with ANY typed cause must rethrow the CANONICAL reason (never a raw string / bare Cancelled)');
  if (!failures) ok('#2: provider caps are typed inside runSubagent — every caller gets a durable reason');

                                                                                              
  if (!/const partialKey = opts\.jobId \|\| `direct-\$\{ctx\.agentId\}`/.test(rsub))
    fail('#3: partial preservation must NOT be jobId-gated — direct callers key by `direct-<agentId>`');
  if (!/if \(!opts\.jobId && wroteCheckpoint\) \{ try \{ fs\.unlinkSync\(partialPath\)/.test(rsub))
    fail('#3: a successful direct run must clean up its partial (no artifact accumulation)');
  {
    const routineErr = (main.match(/\\n\[ERROR\] \$\{msg\}\\n/g) || []).length;
    if (routineErr < 2) fail(`#3: BOTH runSubagent-backed routine shortcuts (run_routine + routine_trigger) must write an [ERROR] log on ANY failure (found ${routineErr})`);
  }
  if (!failures) ok('#3: direct runs checkpoint a durable partial; routine shortcuts write [ERROR] on failure');

                                                                                            
  if (!/ac\.signal\.addEventListener\('abort', \(\) => \{ try \{ checkpointPartial\(true\)/.test(rsub))
    fail('#4: an abort must SYNCHRONOUSLY flush the partial (before the settle path reads job.partialPath)');
  {
    const rss = body('function requestSubagentStop');
    if (!/if \(o\?\.settle && settleSubagentJobError\(job, termination\.reason, o\.settleAt \?\? Date\.now\(\)\)\) \{/.test(rss))
      fail('#4: a settle:true stop must transition once and deliver immediately');
    if (!/if \(!job\.partialPath && fs\.existsSync\(cp\)\) job\.partialPath = cp;/.test(rss))
      fail('#4: the settle path must surface the freshest on-disk partial onto the job BEFORE deliverSubagentResult latches');
                                                                            
    const iResolve = rss.indexOf('job.partialPath = cp;');
    const iDeliver = rss.indexOf('deliverSubagentResult(job)');
    if (iResolve < 0 || iDeliver < 0 || iResolve > iDeliver)
      fail('#4: the partial must be surfaced BEFORE deliverSubagentResult in the settle path (delivery latches permanently)');
  }
  if (!failures) ok('#4: immediate settlement wakes the parent WITH the freshest partial (no settle-before-checkpoint race)');

                                                                                            
  {
    const est = body('function elxrDaemonStopTimer');
    if (!/elxrWorkMandate\.delete\(elxrSid\); elxrIdleContinues\.delete\(elxrSid\)/.test(est))
      fail('#5: elxrDaemonStopTimer must clear elxrWorkMandate + elxrIdleContinues so a stopped engine is not auto-resumed');
                                                                              
    const iClear = est.indexOf('elxrWorkMandate.delete(elxrSid)');
    const iAbort = est.indexOf("requestSubagentStop(job, 'engine-stop'");
    if (iClear < 0 || iAbort < 0 || iClear > iAbort)
      fail('#5: the mandate clear must happen BEFORE aborting the engine\'s workers');
  }
  if (!failures) ok('#5: a deliberate engine stop deletes the work mandate — it stays stopped');

                                                                                                                 
  if (!/interface DurableAgentResult \{[\s\S]*?suppressAutoResume\?: boolean;[\s\S]*?\}/.test(main))
    fail('resume#1: DurableAgentResult must carry a suppressAutoResume field');
  if (!/function hasFreshResumableDurableResults\(/.test(main))
    fail('resume#1: a resumable-only durable-results predicate must exist');
  {
    const mars = body('async function maybeAutoResumeSession');
    if (!/if \(!hasFreshResumableDurableResults\(sid\) && !elxrWorkMandate\.has\(sid\)\) return;/.test(mars))
      fail('resume#1: maybeAutoResumeSession must bail when only suppressed (deliberate-stop) results are queued');
  }
  const resumeQueueContracts = (source) => ({
    immediate: /persistDurableAgentResult\(job\.parentSessionId, note, job\.id, job\.parentRequestId, \{\s*suppressAutoResume: policy\.suppressAutoResume,\s*metadata: terminalMetadata,\s*\}\)/.test(source),
    leftover: /const leftoverEntries = takePendingAgentNotes\(turnPayload\.requestId\);[\s\S]{0,1800}?const entry = leftoverEntries\[i\];[\s\S]{0,400}?const suppress = entry\.suppressAutoResume \|\| noteSuppressesAutoResume\(entry\.note\);[\s\S]{0,600}?\{ suppressAutoResume: suppress, metadata: entry\.metadata \},/.test(source),
  });
  const resumeContracts = resumeQueueContracts(main);
  if (!resumeContracts.immediate)
    fail('resume#1: immediate durable queue must carry typed suppression + exact terminal metadata');
  if (!/persistDurableAgentResult\(sid, env\.body, env\.jobId, undefined, \{ suppressAutoResume: !!env\.suppressAutoResume \}\)/.test(main))
    fail('resume#1: the redelivery pump must stamp suppressAutoResume onto the re-queued result');
  if (!resumeContracts.leftover)
    fail('resume#1: leftover replay must preserve typed suppression, prose fallback, and notice metadata');

  const resumeQueueMutants = [
    {
      label: 'immediate suppression',
      contract: 'immediate',
      source: main.replace(
        '      suppressAutoResume: policy.suppressAutoResume,\n      metadata: terminalMetadata,',
        '      suppressAutoResume: false,\n      metadata: terminalMetadata,',
      ),
    },
    {
      label: 'immediate metadata',
      contract: 'immediate',
      source: main.replace(
        '      suppressAutoResume: policy.suppressAutoResume,\n      metadata: terminalMetadata,',
        '      suppressAutoResume: policy.suppressAutoResume,',
      ),
    },
    {
      label: 'leftover typed suppression',
      contract: 'leftover',
      source: main.replace(
        'const suppress = entry.suppressAutoResume || noteSuppressesAutoResume(entry.note);',
        'const suppress = noteSuppressesAutoResume(entry.note);',
      ),
    },
    {
      label: 'leftover metadata',
      contract: 'leftover',
      source: main.replace(
        '{ suppressAutoResume: suppress, metadata: entry.metadata },',
        '{ suppressAutoResume: suppress },',
      ),
    },
  ];
  for (const mutant of resumeQueueMutants) {
    if (mutant.source === main)
      fail(`resume#1 mutation: could not inject ${mutant.label} mutant (guard stale vs runtime)`);
    else if (resumeQueueContracts(mutant.source)[mutant.contract])
      fail(`resume#1 mutation: dropping ${mutant.label} did not flip the guard red`);
  }
  {
    const i = main.indexOf('function deliverSubagentResult');
    const dsr = i < 0 ? '' : main.slice(i, i + 14000);
    if (!/if \(job\.terminalDelivered\) return;/.test(dsr) || !/job\.terminalDelivered = true;/.test(dsr))
      fail('deliver#2: deliverSubagentResult must retain its idempotent terminalDelivered latch');
    const iEnqueue = dsr.indexOf('const persisted = store.enqueue({');
    const iLatch = dsr.indexOf('job.terminalDelivered = true;');
    if (iEnqueue < 0 || iLatch <= iEnqueue)
      fail('deliver#2: terminalDelivered must advance only AFTER durable envelope persistence');
                                                                                  
                                                                                  
                                                            


    if (!/catch \(error\) \{[\s\S]{0,4000}deliverSubagentResult\(job\)[\s\S]{0,200}return;/.test(dsr))
      fail('deliver#2: envelope persistence failure must retry the exact finalizer without latching');
                                                                                     
                                             
    if (!/SUBAGENT_ENVELOPE_RETRY_MAX_ATTEMPTS/.test(main) || !/subagentEnvelopeRetryDelayMs\(/.test(main))
      fail('deliver#2: the fail-closed envelope retry must be bounded (attempt cap + backoff)');
    if (!/subagentEnvelopeRetryNotified\.has\(targetKey\)/.test(dsr))
      fail('deliver#2: the retry must notify at most once per target, not once per tick');
    if (!/if \(job\.status === 'queued' \|\| job\.status === 'running'\) return;/.test(dsr))
      fail('deliver#2: deliverSubagentResult must only fire for terminal jobs (queued and running are both non-terminal)');
  }
  if (!/const physicallyActiveWorkers = new Set<string>\(\)/.test(main))
    fail('cap#2: physically-running workers must be tracked so a settled-but-streaming job still counts against the cap');
  if (!/if \(job\.status !== 'running'\) \{\n {8}if \(!job\.result && out && out\.trim\(\)\) job\.result = out;\n {8}return;/.test(main))
    fail('cap#2: a late success must NOT overwrite an already-settled terminal job (first cause wins)');
  if (!/function sessionExistsAnywhere\(/.test(main))
    fail('orphan#3: a session-existence probe (disk + snapshot + live) must exist');
  {
    const rd = body('function redeliverWakeEnvelopes');
    if (!/const existence = sessionExistsAnywhere\(sid\);[\s\S]*?if \(existence === 'unknown'\) continue;[\s\S]*?if \(existence === 'no'\) \{[\s\S]*?markOrphanedForTarget\(targetKey, 'deleted'\)/.test(rd))
      fail('orphan#3: boot redelivery must ORPHAN (not resume) a worker whose parent session no longer exists');
  }
  if (!/opts\.onSuspectedStuck\?\.\(emptyRoundStreak\)/.test(main))
    fail('stall#4: the empty-round watchdog must FLAG suspected-stuck (onSuspectedStuck), not stop the worker');
  if (!/function notifyParentOfSuspectedStuck\(/.test(main))
    fail('stall#4: a one-time parent wake for a suspected-stuck worker must exist');
  if (!/suspected_stuck:/.test(main))
    fail('stall#4: check_subagents must surface the non-terminal suspected_stuck flag');
  {
    const seg = main.slice(main.indexOf("if (name === 'message_subagent')"), main.indexOf("if (name === 'message_subagent')") + 6000);
    if (!/job\.termination = undefined;/.test(seg) || !/job\.terminalDelivered = false;/.test(seg))
      fail('resume#5: message_subagent resume must clear the prior termination + finalizer latch (per-attempt)');
    if (!/const resumeMessages = repairToolFlow\(conv\.messages/.test(seg))
      fail('resume#5: message_subagent resume must repair the whole tool flow before replay');
  }
  {
    const pwc = body('const persistWorkerConversation');
    if (!/const dangling = hasDanglingToolUse\(messages\)/.test(pwc) || !/repairToolFlow\(messages,/.test(pwc))
      fail('resume#5: persistWorkerConversation must never persist a dangling tool_use (repair before save)');
  }
  {
    if (!/let wroteCheckpoint = false;/.test(rsub))
      fail('artifact#6: runSubagent must track whether a checkpoint was ACTUALLY written');
    if (!/const writtenCheckpointPath = \(\) => \(wroteCheckpoint && partialPath \? partialPath : undefined\)/.test(rsub))
      fail('artifact#6: only a written checkpoint path may be advertised via onProgress');
    if (!/hasPartialWorkToCheckpoint\(\{ assembled, toolCalls, progressTail: progressTailBuf, toolSummaries \}\)/.test(rsub))
      fail('artifact#6: checkpointPartial must refuse to write when there is no real partial work');
  }
  if (!failures) ok('integration wiring: prior blockers #1-#6 remain caught in the real main.ts wiring');

                                                                                      
                                                                                
                                                                                 
                                                                                  
                                               
  {
    const realLifecycle = readFileSync(join(root, 'electron/subagentLifecycle.ts'), 'utf8');
    const mutated = realLifecycle.replace(
      '  return input.hasStopRequest || input.parentSessionDeleted;',
      '  if (input.ageMs > 45 * 60_000) return true; /* MUTANT: age-killer */\n  return input.hasStopRequest || input.parentSessionDeleted;',
    );
    if (mutated === realLifecycle) {
      fail('mutation test: could not inject the age-killer into shouldForceStopWorker (harness stale vs real source)');
    } else {
      const M = await bundleSource(mutated, 'mutant-lifecycle');
      const mutantKills = M.shouldForceStopWorker({ status: 'running', ageMs: 47 * 60_000, hasStopRequest: false, parentSessionDeleted: false });
      const realKeeps = !L.shouldForceStopWorker({ status: 'running', ageMs: 47 * 60_000, hasStopRequest: false, parentSessionDeleted: false });
      if (!mutantKills)
        fail('mutation test: the harness FAILED to detect an injected age-killer in the REAL source (case-2 has no teeth)');
      else if (!realKeeps)
        fail('mutation test: sanity — the SHIPPED source must keep the 47-min worker (it did not)');
      else
        ok('mutation test: an injected age-kill in the REAL lifecycle source flips the harness RED (teeth proven)');
    }
  }

                                                                                     
                                                                                  
                                                 
  {
    const realLifecycle = readFileSync(join(root, 'electron/subagentLifecycle.ts'), 'utf8');
    const mutated = realLifecycle.replace(
      "export function suppressesAutoResume(kind: SubagentStopKind): boolean {",
      "export function suppressesAutoResume(kind: SubagentStopKind): boolean {\n  if (kind === 'provider-cap') return true; /* MUTANT: silences the provider-cap wake */",
    );
    if (mutated === realLifecycle) {
      fail('mutation test 2: could not inject the provider-cap suppressor (harness stale vs real source)');
    } else {
      const M = await bundleSource(mutated, 'mutant-suppress');
      const mutantSuppresses = M.terminalDeliveryPolicy({ termination: M.requestStop(null, 'provider-cap', 'usage-limit').termination, parentAddressable: true }).suppressAutoResume;
      if (!mutantSuppresses)
        fail('mutation test 2: the harness FAILED to detect a provider-cap wake being silenced (case-8 has no teeth)');
      else
        ok('mutation test 2: silencing the provider-cap wake in the REAL source flips the harness RED (teeth proven)');
    }
  }

                                                                                   
                                                                           
                                                                           
                                                                                
                                                                                
                                                                      
  {
    const marker = L.DELIBERATE_STOP_NOTE_MARKER;
    if (typeof L.noteSuppressionDecision !== 'function' || typeof L.deliberateStopNoteStamp !== 'function' || typeof marker !== 'string' || !marker) {
      fail('E-1: lifecycle must export noteSuppressionDecision + deliberateStopNoteStamp + DELIBERATE_STOP_NOTE_MARKER');
    } else {
      const stamp = L.deliberateStopNoteStamp(true);
      if (!stamp.includes(marker)) fail('E-1: deliberateStopNoteStamp(true) must carry the deliberate marker');
      if (L.deliberateStopNoteStamp(false) !== '') fail('E-1: a non-deliberate stop must NOT be stamped');
                                                                                         
      if (!L.noteSuppressionDecision(`worker stopped by the operator${stamp}`, () => [], () => false))
        fail('E-1(a): a TOKENLESS deliberate-stop note must resolve SUPPRESSED (fail-open regression: it would auto-resume a deliberate stop)');
                                                                           
      if (!L.noteSuppressionDecision(`worker stopped\n\n[event:job-e1:1]${stamp}`, () => { throw new Error('store exploded'); }, () => false))
        fail('E-1(b): a THROWING token extract must resolve SUPPRESSED for a deliberate-stop note');
      if (!L.noteSuppressionDecision(`worker stopped\n\n[event:job-e1:1]${stamp}`, () => ['job-e1:1'], () => { throw new Error('lookup exploded'); }))
        fail('E-1(b): a THROWING suppression lookup must resolve SUPPRESSED for a deliberate-stop note');
      if (!L.noteSuppressionDecision('note [event:x:1]', () => ['x:1'], () => { throw new Error('boom'); }))
        fail('E-1(b): a throwing lookup is INDETERMINATE and must fail CLOSED even without the marker');
                                                                                   
      if (!L.noteSuppressionDecision(`worker stopped\n\n[event:job-e1:1]${stamp}`, () => ['job-e1:1'], () => undefined))
        fail('E-1(c): a MISSING store entry must resolve SUPPRESSED for a deliberate-stop note');
      if (!L.noteSuppressionDecision('note [event:x:1]', () => ['x:1'], () => undefined))
        fail('E-1(c): an unmarked tokened note with a missing envelope is INDETERMINATE and must fail CLOSED');
                                                                           
      if (L.noteSuppressionDecision('plain progress note, no token', () => [], () => false))
        fail('E-1: a plain tokenless benign note must stay resumable (over-suppression)');
      if (L.noteSuppressionDecision('done [event:ok:1]', () => ['ok:1'], () => false))
        fail('E-1: a tokened note positively known non-suppressed must stay resumable (over-suppression)');
      if (!L.noteSuppressionDecision('done [event:stop:1]', () => ['stop:1'], () => true))
        fail('E-1: a tokened note whose envelope is marked suppressAutoResume must suppress');
      if (!failures) ok('E-1: fail-closed suppression — deliberate/tokenless, throwing lookup, and missing entry ALL resolve SUPPRESSED; benign stays resumable');
    }

                                                                         
                                                                         
    if (!/function noteSuppressesAutoResume\(text: string \| undefined \| null\): boolean \{[\s\S]{0,600}?return noteSuppressionDecision\(/.test(main))
      fail('E-1 wiring: main.ts noteSuppressesAutoResume must delegate to the pure fail-closed noteSuppressionDecision');
    const dsrE1 = (() => { const i = main.indexOf('function deliverSubagentResult'); return i < 0 ? '' : main.slice(i, i + 20000); })();
    if (!/const deliberateStamp = deliberateStopNoteStamp\(policy\.suppressAutoResume\)/.test(dsrE1))
      fail('E-1 wiring: deliverSubagentResult must stamp the deliberate marker from the TYPED policy (recorded at stop-request time)');
    const stampCount = (dsrE1.match(/\$\{wakeToken\}\$\{deliberateStamp\}/g) || []).length;
    if (stampCount < 2)
      fail(`E-1 wiring: BOTH the wake-envelope body and the injected note must carry the deliberate stamp (found ${stampCount} of 2)`);
    if (!failures) ok('E-1 wiring: marker stamped onto envelope + note at composition; noteSuppressesAutoResume runs the fail-closed decision');
  }

                                                                                 
                                                                              
                                                                             
                                    
  {
    const realLifecycle = readFileSync(join(root, 'electron/subagentLifecycle.ts'), 'utf8').replace(/\r\n/g, '\n');
    const stamp = L.deliberateStopNoteStamp(true);
                                                                                 
    const mutatedA = realLifecycle.replace(
      '      return suppress === undefined || suppress === true; // missing entry = indeterminate → suppressed',
      '      return suppress === true; /* MUTANT: fail-open on missing entry */',
    );
                                                                              
    const mutatedB = realLifecycle.replace(
      '  if (s.includes(DELIBERATE_STOP_NOTE_MARKER)) return true; // deliberate → suppressed, by construction',
      '  if (s.includes(DELIBERATE_STOP_NOTE_MARKER)) return false; /* MUTANT: deliberate marker ignored */',
    );
    if (mutatedA === realLifecycle || mutatedB === realLifecycle) {
      fail('mutation test 3: could not inject the E-1 fail-open mutants (harness stale vs real source)');
    } else {
      const MA = await bundleSource(mutatedA, 'mutant-e1-failopen');
      const MB = await bundleSource(mutatedB, 'mutant-e1-marker');
      const mutantAResumes = !MA.noteSuppressionDecision('note [event:x:1]', () => ['x:1'], () => undefined);
      const mutantBResumes = !MB.noteSuppressionDecision(`worker stopped by the operator${stamp}`, () => [], () => false);
      const realSuppressesA = L.noteSuppressionDecision('note [event:x:1]', () => ['x:1'], () => undefined);
      const realSuppressesB = L.noteSuppressionDecision(`worker stopped by the operator${stamp}`, () => [], () => false);
      if (!mutantAResumes)
        fail('mutation test 3: the harness FAILED to detect the missing-entry fail-open revert in the REAL source (E-1(c) has no teeth)');
      else if (!mutantBResumes)
        fail('mutation test 3: the harness FAILED to detect the ignored deliberate marker in the REAL source (E-1(a) has no teeth)');
      else if (!realSuppressesA || !realSuppressesB)
        fail('mutation test 3: sanity — the SHIPPED source must suppress both E-1 probes (it did not)');
      else
        ok('mutation test 3: reverting either E-1 fail-closed branch in the REAL source flips the harness RED (teeth proven)');
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-subagent-cancellation: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-subagent-cancellation: all lifecycle cases pass');
