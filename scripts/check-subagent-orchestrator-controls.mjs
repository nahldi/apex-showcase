                                                                                   
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const pkg = readFileSync(join(root, 'package.json'), 'utf8').replace(/\r\n/g, '\n');

function segment(source, marker, length = 9000) {
  const at = source.indexOf(marker);
  return at < 0 ? '' : source.slice(at, at + length);
}

function validate(source, packageSource) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };

                                                                              
                                                                           
  const singularSchema = segment(source, "name: 'spawn_subagent'", 6500);
  const pluralSchema = segment(source, "name: 'spawn_subagents'", 6500);
  need(!/max_runtime_minutes|max_tool_calls|token_budget|max_rounds/.test(singularSchema + pluralSchema), 'worker cap input returned to callable schema');
  need(singularSchema.includes('no Apex wall-clock, tool-count, token, or round limit') && pluralSchema.includes('no Apex wall-clock, tool-count, token, or round limit'), 'uncapped worker contract missing from schema descriptions');
  const checkSchema = segment(source, "name: 'check_subagents'", 1600);
  need(checkSchema.includes('status (queued/running/done/interrupted/error)'),
    'check_subagents public status union is stale');

  const singularHandler = segment(source, "if (name === 'spawn_subagent')", 7000);
  const pluralHandler = segment(source, "if (name === 'spawn_subagents')", 7000);
  need(!/max_runtime_minutes|max_tool_calls|token_budget|max_rounds/.test(singularHandler) && singularHandler.includes('clearInteractiveWorkerCaps(opts);'), 'singular handler can accept a worker cap');
  need(!/max_runtime_minutes|max_tool_calls|token_budget|max_rounds/.test(pluralHandler) && pluralHandler.includes('clearInteractiveWorkerCaps(opts);'), 'plural handler can accept a worker cap');

  const run = segment(source, 'async function runSubagent', 52000);
  const timerStart = run.indexOf('let runtimeCapTimer: NodeJS.Timeout | null = setTimeout(() => {');
  const timerEnd = timerStart >= 0 ? run.indexOf('}, Math.max(1, runtimeCapMs', timerStart) : -1;
  const timerBlock = timerStart >= 0 && timerEnd > timerStart ? run.slice(timerStart, timerEnd) : '';
  const typed = timerBlock.indexOf("lifecycleRequestStop(localTermination, 'runtime-cap', detail)");
  const checkpoint = timerBlock.indexOf('checkpointPartial(true, surfaced);', typed);
  const settle = timerBlock.indexOf("opts.requestStop?.('runtime-cap', detail, { settle: true })", checkpoint);
  const abort = timerBlock.indexOf('if (!ac.signal.aborted) ac.abort();', settle);
  need(timerStart >= 0 && !!timerBlock, 'generic hard runtime timer removed');
  need(typed >= 0 && checkpoint > typed && settle > checkpoint && abort > settle, 'generic runtime timer lost typed/checkpoint/settle/abort order');
  need(run.includes('clearTimeout(runtimeCapTimer)'), 'generic runtime timer is not cleared on exit');

  const routineSchema = segment(source, "name: 'schedule_task'", 4500);
  const routineHandler = segment(source, "if (name === 'schedule_task')", 7500);
  need(routineSchema.includes('max_runtime_minutes'), 'routine runtime schema removed');
  need(routineHandler.includes('runtimeMinutesRaw = input.max_runtime_minutes') && routineHandler.includes('maxRuntimeMs,'), 'routine runtime handler removed');

  const capScrubber = segment(source, 'function clearInteractiveWorkerCaps', 1200);
  for (const field of ['maxRuntimeMs', 'maxToolCalls', 'tokenBudget', 'maxRounds', 'hardBudgets']) {
    need(capScrubber.includes(`opts.${field} = undefined;`), `worker cap scrubber does not clear ${field}`);
  }
  const preallocate = segment(source, 'function preallocateQueuedSubagentJob', 7500);
  need(preallocate.includes('clearInteractiveWorkerCaps(opts);') && !preallocate.includes('describeConfiguredCaps'), 'queued worker caps are not cleared');
  const launch = segment(source, 'function launchSubagentJob', 16000);
  need(launch.includes('clearInteractiveWorkerCaps(opts);'), 'worker launch can inherit a cap');
  need(launch.includes('delete (job as SubagentJob & { caps?: unknown }).caps;'), 'worker launch does not strip legacy cap display');
  need(!launch.includes('describeConfiguredCaps') && !launch.includes('clampBackgroundSubagentRuntimeMs'), 'worker launch can reactivate cap metadata');
  need(launch.includes('requestSubagentStop(job, kind, detail, options)'), 'launch wrapper does not share typed stop path');
  need(launch.includes('physicallyActiveWorkers.add(id)') && launch.includes('physicallyActiveWorkers.delete(id)'), 'physical-active accounting changed');

  const providerCaps = segment(source, 'const ORCH_WORKER_CAPS', 2200);
  need(providerCaps.includes('claude: 2') && providerCaps.includes('openai: 2') && providerCaps.includes('xai: 4') && providerCaps.includes('moonshot: 2'), 'provider worker ceilings changed');
  const admission = segment(source, 'function queuedWorkerCapacityError', 4000);
  need(admission.includes('orchestratorWorkerCap(provider)') && admission.includes('providerRunning >= cap'), 'provider-cap admission truth removed');
  const stopSchema = segment(source, "name: 'stop_subagent'", 1600);
  need(stopSchema.includes("required: ['job_id']"), 'stop_subagent schema missing');
  const stopHandler = segment(source, "if (name === 'stop_subagent')", 2200);
  need(stopHandler.includes('if (!sessionId || job.parentSessionId !== sessionId)'), 'foreign-session scoping removed');
  need(stopHandler.includes("job.status !== 'running'"), 'terminal-job rejection removed');
  need(stopHandler.includes("requestSubagentStop(job, 'operator', reason, { settle: true })"), 'stop_subagent omits settle:true');
  need(stopHandler.includes('JSON.stringify(subagentJobView(job)'), 'stop_subagent does not return canonical job view');

  const settleTerminal = segment(source, 'function settleSubagentJobError', 3500);
  need(settleTerminal.includes("job.status = neutralInterruption ? 'interrupted' : 'error';"),
    'deliberate stop does not settle as interrupted');
  const hydrateSnapshot = segment(source, 'function hydrateSubagentSnapshot', 3500);
  need(hydrateSnapshot.includes("value.status !== 'done' && value.status !== 'error' && value.status !== 'interrupted'"),
    'interrupted worker snapshots are dropped during hydration');
  const launchCompletion = segment(source, 'runSubagent(prompt, model, permissionMode, opts, parentSessionId)', 2600);
  const typedSettleAt = launchCompletion.indexOf("if (job.status === 'running' && job.termination)");
  const successAt = launchCompletion.indexOf("job.status = 'done'");
  need(typedSettleAt >= 0 && successAt > typedSettleAt,
    'late provider success can overwrite a typed stop');
  const jobView = segment(source, 'function subagentJobView', 3000);
  need(jobView.includes("j.status === 'interrupted'")
      && jobView.includes('interruption: resolveTerminalReason(')
      && jobView.includes("resumable: j.termination?.kind !== 'parent-session-deleted'")
      && !/j\.status === 'interrupted'[\s\S]{0,200}\berror:/.test(jobView),
    'check/await job view does not expose interrupted as a neutral resumable terminal');
  const delivery = segment(source, 'async function deliverSubagentResult', 15000);
  need(delivery.includes("job.status === 'error' || job.status === 'interrupted'")
      && delivery.includes("job.status === 'interrupted'")
      && delivery.includes('? canonicalReason + partialBlock + pendingNotesBlock')
      && delivery.includes("job.status === 'error' && (!job.termination"),
    'wake delivery does not preserve interrupted reason/partial without classifying it as failure');
  need(delivery.includes('status: job.status,'),
    'renderer wake view does not retain the neutral interrupted status');

  need(source.includes("const MAIN_ORCHESTRATOR_ONLY_TOOL_NAMES = new Set(['spawn_subagent', 'spawn_subagents', 'stop_subagent']);"), 'worker stop-tool filter removed');
  need((source.match(/filterMainOrchestratorOnlyTools\(/g) || []).length >= 4, 'worker offer filter is not applied to every provider');
  need(run.includes("block.name === 'stop_subagent'"), 'worker call-time stop filter removed');

  const resume = segment(source, "if (name === 'message_subagent')", 8500);
  const resetFields = [
    'job.termination = undefined;',
    'job.terminalDelivered = false;',
    'job.suspectedStuck = undefined;',
    'job.softLimit = undefined;',
    'job.error = undefined;',
    'job.result = undefined;',
    'job.killed = false;',
    'job.partialPath = undefined;',
    'job.partialTail = undefined;',
    "job.status = 'running'; job.notified = false; job.endedAt = undefined;",
  ];
  need(resetFields.every((field) => resume.includes(field)), 'resume attempt state is not fully reset');
  need(resume.includes('job.startedAt = Math.max(Date.now(), job.startedAt + 1);'), 'resume generation is not monotonically incremented');
  need(resume.includes('job.lastProgressAt = job.startedAt;'), 'resume progress clock is not rebound to the fresh generation');
  need(
    resume.includes('conv.opts.jobId = job.id;') &&
      resume.includes('conv.opts.jobStartedAt = job.startedAt;'),
    'resume context is not rebound to the fresh job generation',
  );
  const resetAt = resume.indexOf('job.termination = undefined;');
  const generationAt = resume.indexOf('job.startedAt = Math.max(Date.now(), job.startedAt + 1);');
  const contextAt = resume.indexOf('conv.opts.jobStartedAt = job.startedAt;');
  const launchAt = resume.indexOf('getSubagentWakeStore().recordLaunch({');
  const runAt = resume.indexOf('await runSubagent(');
  need(
    resetAt >= 0 && generationAt > resetAt && contextAt > generationAt &&
      launchAt > contextAt && runAt > launchAt,
    'resume reset/generation/context/durable-launch/run order changed',
  );
  need(resume.includes('clearInteractiveWorkerCaps(conv.opts);'), 'resume does not explicitly clear every legacy worker cap');
  need(resume.includes('delete (job as SubagentJob & { caps?: unknown }).caps;'), 'resume does not strip legacy cap metadata');
  need(!resume.includes('describeConfiguredCaps(conv.opts)') && !resume.includes('clampBackgroundSubagentRuntimeMs(conv.opts.maxRuntimeMs)'), 'resume can reactivate legacy cap metadata');
  need(run.includes('const interactiveWorker = !!opts.jobId;') && run.includes('if (interactiveWorker) clearInteractiveWorkerCaps(opts);'), 'runSubagent final worker-cap seam removed');
  need(/interactiveWorker\s*\?\s*Number\.POSITIVE_INFINITY/.test(run), 'job-backed worker round ceiling returned');

  need(source.includes('S=<OK|BLOCK>;D=<files/none>;V=<checks>;B=<none/blocker>'), 'compact handoff contract removed');
  need(packageSource.includes('"check:subagent-orchestrator-controls": "node scripts/check-subagent-orchestrator-controls.mjs"'), 'guard is not registered');
  return errors;
}

const errors = validate(main, pkg);
if (errors.length) {
  for (const error of errors) console.error('FAIL:', error);
  process.exit(1);
}

function assertMutation(label, changed, expected) {
  if (changed === main) {
    console.error('FAIL: mutation anchor stale:', label);
    process.exit(1);
  }
  const caught = validate(changed, pkg).some((error) => error.includes(expected));
  if (!caught) {
    console.error('FAIL: mutation escaped guard:', label);
    process.exit(1);
  }
  console.log('  mutation caught:', label);
}

function mutant(label, from, to, expected) {
  assertMutation(label, main.replace(from, to), expected);
}

function mutantSegment(label, marker, length, from, to, expected) {
  const at = main.indexOf(marker);
  if (at < 0) return assertMutation(label, main, expected);
  const end = Math.min(main.length, at + length);
  const original = main.slice(at, end);
  const changed = original.replace(from, to);
  assertMutation(label, changed === original ? main : main.slice(0, at) + changed + main.slice(end), expected);
}

mutant('generic timer removed',
  'let runtimeCapTimer: NodeJS.Timeout | null = setTimeout(() => {',
  'let runtimeCapTimer: NodeJS.Timeout | null = null; /* mutant removed timer */',
  'generic hard runtime timer removed');
mutantSegment('generic timer becomes soft',
  'let runtimeCapTimer: NodeJS.Timeout | null = setTimeout(() => {', 3000,
  'if (!ac.signal.aborted) ac.abort();',
  "opts.onSoftLimit?.('runtime', detail); /* mutant soft runtime */",
  'generic runtime timer lost');
mutant('stop omits settle:true',
  "requestSubagentStop(job, 'operator', reason, { settle: true });",
  "requestSubagentStop(job, 'operator', reason);",
  'stop_subagent omits settle:true');
mutant('deliberate stop relabeled error',
  "job.status = neutralInterruption ? 'interrupted' : 'error';",
  "job.status = 'error';",
  'deliberate stop does not settle as interrupted');
mutantSegment('interrupted snapshot hydration removed',
  'function hydrateSubagentSnapshot', 3500,
  " && value.status !== 'interrupted'",
  '',
  'interrupted worker snapshots are dropped during hydration');
mutantSegment('typed stop overwritten by late provider success',
  'runSubagent(prompt, model, permissionMode, opts, parentSessionId)', 2600,
  "if (job.status === 'running' && job.termination) {",
  'if (false) {',
  'late provider success can overwrite');
mutantSegment('interrupted job view mislabeled error',
  'function subagentJobView', 3000,
  'interruption: resolveTerminalReason(',
  'error: resolveTerminalReason(',
  'check/await job view does not expose interrupted');
mutantSegment('interrupted partial dropped from wake',
  'async function deliverSubagentResult', 15000,
  "job.status === 'error' || job.status === 'interrupted'",
  "job.status === 'error'",
  'wake delivery does not preserve interrupted');
mutant('foreign-session scope removed',
  'if (!sessionId || job.parentSessionId !== sessionId)',
  'if (!sessionId && job.parentSessionId !== sessionId)',
  'foreign-session scoping removed');
mutant('worker filter removed',
  "const MAIN_ORCHESTRATOR_ONLY_TOOL_NAMES = new Set(['spawn_subagent', 'spawn_subagents', 'stop_subagent']);",
  "const MAIN_ORCHESTRATOR_ONLY_TOOL_NAMES = new Set(['spawn_subagent', 'spawn_subagents']);",
  'worker stop-tool filter removed');
mutantSegment('worker launch cap restored',
  'function launchSubagentJob', 16000,
  'clearInteractiveWorkerCaps(opts);',
  'opts.tokenBudget = 25_000;',
  'worker launch can inherit');
mutant('provider lane cap falsified',
  'openai: 2,',
  'openai: 3,',
  'provider worker ceilings changed');
mutantSegment('singular runtime schema restored',
  "name: 'spawn_subagent'", 6500,
  '        max_chars: {',
  "        max_runtime_minutes: { type: 'number' },\n        max_chars: {",
  'worker cap input returned');
mutantSegment('plural runtime handler restored',
  "if (name === 'spawn_subagents')", 7000,
  'clearInteractiveWorkerCaps(opts);',
  'opts.maxToolCalls = Number((task as any).max_tool_calls);',
  'plural handler can accept');
mutantSegment('resume legacy cap renewed',
  "if (name === 'message_subagent')", 8500,
  'clearInteractiveWorkerCaps(conv.opts);',
  'conv.opts.maxRounds = 8;',
  'resume does not explicitly clear');
mutantSegment('worker tool scrub removed',
  'function clearInteractiveWorkerCaps', 1200,
  'opts.maxToolCalls = undefined;',
  'void opts.maxToolCalls;',
  'worker cap scrubber does not clear');
mutantSegment('final worker scrub removed',
  'async function runSubagent', 52_000,
  'if (interactiveWorker) clearInteractiveWorkerCaps(opts);',
  'if (interactiveWorker) void opts;',
  'final worker-cap seam removed');
mutantSegment('worker round ceiling restored',
  'async function runSubagent', 52_000,
  '? Number.POSITIVE_INFINITY',
  '? 100_000',
  'round ceiling returned');
mutant('compact contract removed',
  'S=<OK|BLOCK>;D=<files/none>;V=<checks>;B=<none/blocker>',
  'legacy verbose handoff',
  'compact handoff contract removed');
mutant('resume terminal latch survives',
  'job.terminalDelivered = false;',
  'job.terminalDelivered = true;',
  'resume attempt state is not fully reset');
mutant('resume status survives',
  "job.status = 'running'; job.notified = false; job.endedAt = undefined;",
  "job.status = 'done'; job.notified = true;",
  'resume attempt state is not fully reset');
mutant('resume generation reuses prior attempt',
  'job.startedAt = Math.max(Date.now(), job.startedAt + 1);',
  'job.startedAt = job.startedAt;',
  'resume generation is not monotonically incremented');
mutant('resume context keeps stale generation',
  'conv.opts.jobStartedAt = job.startedAt;',
  'conv.opts.jobStartedAt = undefined;',
  'resume context is not rebound to the fresh job generation');

console.log('subagent orchestrator controls: ok');
