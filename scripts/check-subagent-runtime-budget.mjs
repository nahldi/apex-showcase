#!/usr/bin/env node
                                                                                
                                                                       
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}

function segment(source, anchor, chars = 5000) {
  const start = source.indexOf(anchor);
  return start < 0 ? '' : source.slice(start, start + chars);
}

function numericConstant(source, name) {
  const match = new RegExp(`const ${name}\\s*=\\s*([^;]+);`).exec(source);
  if (!match) return undefined;
  try { return Function(`return (${match[1].replace(/_/g, '')})`)(); } catch { return undefined; }
}

function runtimeModel(source) {
  const min = numericConstant(source, 'MIN_SUBAGENT_RUNTIME_MINUTES');
  const max = numericConstant(source, 'MAX_SUBAGENT_RUNTIME_MINUTES');
  const fromMs = functionSource(source, 'clampBackgroundSubagentRuntimeMs');
  if (!Number.isFinite(min) || !Number.isFinite(max) || !fromMs) return null;
  const strip = (value) => value
    .replace(/:\s*unknown/g, '')
    .replace(/:\s*number\s*\|\s*undefined/g, '')
    .replace(/:\s*number/g, '');
  try {
    return Function(`
      const MIN_SUBAGENT_RUNTIME_MINUTES = ${min};
      const MAX_SUBAGENT_RUNTIME_MINUTES = ${max};
      ${strip(fromMs)}
      return { clampBackgroundSubagentRuntimeMs };
    `)();
  } catch { return null; }
}

function validate(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const model = runtimeModel(source);

                                                                           
                                                      
  need(!!model, 'generic runtime clamp model is executable');
  if (model) {
    try {
      need(model.clampBackgroundSubagentRuntimeMs(undefined) === undefined, 'generic omitted cap must stay undefined');
      need(model.clampBackgroundSubagentRuntimeMs(300_000) === 300_000, 'generic internal cap clamp must still work');
    } catch (error) {
      failures.push(`runtime clamp execution failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const run = segment(source, 'async function runSubagent', 52_000);
  need(/let runtimeCapTimer: NodeJS\.Timeout \| null = setTimeout/.test(run), 'generic runtime timer removed');
  need(/lifecycleRequestStop\(localTermination, 'runtime-cap'/.test(run), 'generic runtime cap lost typed stop');
  const clearCaps = functionSource(source, 'clearInteractiveWorkerCaps');
  for (const field of ['maxRuntimeMs', 'maxToolCalls', 'tokenBudget', 'maxRounds', 'hardBudgets']) {
    need(new RegExp(`opts\\.${field} = undefined`).test(clearCaps), `worker cap scrubber does not clear ${field}`);
  }
  need(/const interactiveWorker = !!opts\.jobId/.test(run), 'runSubagent does not identify job-backed workers');
  need(/if \(interactiveWorker\) clearInteractiveWorkerCaps\(opts\)/.test(run), 'runSubagent final seam does not scrub worker caps');
  need(/interactiveWorker\s*\?\s*Number\.POSITIVE_INFINITY/.test(run), 'job-backed workers still have a round ceiling');
  const routineSchema = segment(source, "name: 'schedule_task'", 4500);
  const routineHandler = segment(source, "if (name === 'schedule_task')", 7500);
  need(/max_runtime_minutes/.test(routineSchema), 'routine runtime-cap schema removed');
  need(/runtimeMinutesRaw = input\.max_runtime_minutes/.test(routineHandler), 'routine runtime-cap handler removed');

  const warnMs = numericConstant(source, 'SUBAGENT_STALL_WARN_MS');
  const terminateMs = numericConstant(source, 'SUBAGENT_STALL_TERMINATE_MS');
  need(Number.isFinite(warnMs) && Number.isFinite(terminateMs), 'named stall constants must exist');
  need(warnMs === 10 * 60_000, 'stall warning must remain 10m');
  need(terminateMs === 30 * 60_000, 'hard stall must remain 30m');
  const warn = functionSource(source, 'warnForSubagentStall');
  need(/STILL RUNNING; the orchestrator decides/.test(warn), 'warning must say the worker keeps running');
  need(!/(?:requestStop|lifecycleRequestStop|checkpointPartial|\.abort\()/.test(warn), 'warning path became fatal');
  const terminate = functionSource(source, 'terminateForHardStall');
  const checkpointAt = terminate.indexOf('checkpointPartial(true, surfaced)');
  const typedAt = terminate.indexOf("lifecycleRequestStop(localTermination, 'idle-stall'");
  const settleAt = terminate.indexOf("opts.requestStop?.('idle-stall', detail, { settle: true })");
  need(checkpointAt >= 0 && typedAt > checkpointAt && settleAt > typedAt, 'hard stall lost checkpoint/typed-stop order');
  need(/if \(!ac\.signal\.aborted\) ac\.abort\(\)/.test(terminate), 'hard stall must abort the dead stream');
  need(/lastLiveProgressAt/.test(run) && /SUBAGENT_STALL_TERMINATE_MS/.test(run), 'stall watchdog is not progress-based');
  need(/clearInterval\(stallWatchdogTimer\)/.test(run), 'stall watchdog must be reaped');

  const pluralSchema = segment(source, "name: 'spawn_subagents'", 6500);
  const singularSchema = segment(source, "name: 'spawn_subagent'", 6500);
  for (const [label, schema] of [['spawn_subagents', pluralSchema], ['spawn_subagent', singularSchema]]) {
    need(!!schema, `${label} schema missing`);
    need(!/max_runtime_minutes|max_tool_calls|token_budget|max_rounds/.test(schema), `${label} still exposes a worker cap`);
    need(/no Apex wall-clock, tool-count, token, or round limit/i.test(schema), `${label} must promise no worker execution caps`);
    need(/(?:hard 30-minute stall|30-minute hard stall)/i.test(schema), `${label} lost hard-stall disclosure`);
  }

  const pluralHandler = segment(source, "if (name === 'spawn_subagents')", 7000);
  const singularHandler = segment(source, "if (name === 'spawn_subagent')", 7000);
  for (const [label, handler] of [['spawn_subagents', pluralHandler], ['spawn_subagent', singularHandler]]) {
    need(!/max_runtime_minutes|max_tool_calls|token_budget|max_rounds/.test(handler), `${label} handler still reads a legacy worker cap`);
    need(/clearInteractiveWorkerCaps\(opts\)/.test(handler), `${label} does not force uncapped worker opts`);
  }

  const preallocate = functionSource(source, 'preallocateQueuedSubagentJob');
  need(/clearInteractiveWorkerCaps\(opts\)/.test(preallocate), 'queued worker does not clear every legacy cap');
  need(!/describeConfiguredCaps|\bcaps\s*:/.test(preallocate), 'queued worker still materializes caps');

  const launch = functionSource(source, 'launchSubagentJob');
  need(/clearInteractiveWorkerCaps\(opts\)/.test(launch), 'worker launch does not clear every legacy cap');
  need(/delete \(job as SubagentJob & \{ caps\?: unknown \}\)\.caps/.test(launch), 'worker launch does not strip legacy caps');
  need(!/clampBackgroundSubagentRuntimeMs|describeConfiguredCaps|job\.caps\s*=/.test(launch), 'worker launch can reactivate or surface caps');

  const serializable = functionSource(source, 'serializableSubagentOpts');
  const restored = functionSource(source, 'restoredSubagentOpts');
  const sanitize = functionSource(source, 'sanitizeInterruptedWorkerDescriptor');
  need(!/maxRuntimeMs|maxToolCalls|tokenBudget|maxRounds|hardBudgets/.test(serializable), 'worker snapshots still persist a cap');
  for (const field of ['maxRuntimeMs', 'maxToolCalls', 'tokenBudget', 'maxRounds', 'hardBudgets']) {
    need(new RegExp(`${field}: undefined`).test(restored), `worker snapshot restore does not strip ${field}`);
  }
  need(!/value\?\.(?:maxRuntimeMs|maxToolCalls|tokenBudget|maxRounds|hardBudgets)/.test(restored), 'worker snapshot restore can reactivate a legacy cap');
  need(!/rawOpts\.(?:maxRuntimeMs|maxToolCalls|tokenBudget|maxRounds|hardBudgets)/.test(sanitize), 'interrupted-worker recovery can reactivate a legacy cap');

  const hydrate = functionSource(source, 'hydrateSubagentSnapshot');
  need(/delete restoredValue\.caps/.test(hydrate) && /delete restoredValue\.maxRuntimeMs/.test(hydrate), 'legacy snapshot job cap fields are not stripped');
  const recoveryResume = segment(source, 'function resumeInterruptedWorker', 11_000);
  need(/clearInteractiveWorkerCaps\(opts\)/.test(recoveryResume), 'interrupted-worker resume does not clear every legacy cap');

  const messageResume = segment(source, "if (name === 'message_subagent')", 9000);
  need(/clearInteractiveWorkerCaps\(conv\.opts\)/.test(messageResume), 'message_subagent resume does not explicitly clear every legacy cap');
  need(/delete \(job as SubagentJob & \{ caps\?: unknown \}\)\.caps/.test(messageResume), 'message_subagent resume does not strip legacy caps');
  need(!/clampBackgroundSubagentRuntimeMs\(conv\.opts\.maxRuntimeMs\)|describeConfiguredCaps\(conv\.opts\)/.test(messageResume), 'message_subagent resume can renew a legacy deadline');

  const jobType = segment(source, 'interface SubagentJob', 5000);
  const durableType = segment(source, 'interface DurableSubagentJobRecord', 1800);
  const jobView = functionSource(source, 'subagentJobView');
  const roster = functionSource(source, 'activeWorkerRosterForSession');
  need(!/\bcaps\??\s*:/.test(jobType), 'worker job type still has a caps field');
  need(!/\bcaps\s*:/.test(durableType), 'durable worker record still has a caps field');
  need(!/\bcaps\s*:|j\.caps/.test(jobView), 'worker job view still surfaces caps');
  need(!/deadlineAt|job\.caps/.test(roster), 'worker roster still derives a deadline');
  return failures;
}

const failures = validate(main);
for (const failure of failures) console.error(`FAIL: ${failure}`);
function mutateSegment(source, marker, chars, from, to) {
  const start = source.indexOf(marker);
  if (start < 0) return source;
  const end = Math.min(source.length, start + chars);
  const original = source.slice(start, end);
  const changed = original.replace(from, to);
  return changed === original ? source : source.slice(0, start) + changed + source.slice(end);
}

const mutations = [
  {
    name: 'plural schema cap restored',
    source: mutateSegment(main, "name: 'spawn_subagents'", 6500, "max_chars: { type: 'number'", "max_runtime_minutes: { type: 'number' }, max_chars: { type: 'number'"),
  },
  {
    name: 'singular schema cap restored',
    source: mutateSegment(main, "name: 'spawn_subagent'", 6500, '        max_chars: {', "        max_runtime_minutes: { type: 'number' },\n        max_chars: {"),
  },
  {
    name: 'plural handler reads legacy cap',
    source: mutateSegment(main, "if (name === 'spawn_subagents')", 7000, 'clearInteractiveWorkerCaps(opts);', 'opts.maxToolCalls = Number((task as any).max_tool_calls);'),
  },
  {
    name: 'singular handler reads legacy cap',
    source: mutateSegment(main, "if (name === 'spawn_subagent')", 7000, 'clearInteractiveWorkerCaps(opts);', 'opts.tokenBudget = Number(input.token_budget);'),
  },
  {
    name: 'queued cap reactivated',
    source: mutateSegment(main, 'function preallocateQueuedSubagentJob', 7000, 'clearInteractiveWorkerCaps(opts);', 'opts.maxRounds = 40;'),
  },
  {
    name: 'launch cap reactivated',
    source: mutateSegment(main, 'function launchSubagentJob', 15000, 'clearInteractiveWorkerCaps(opts);', 'opts.maxRuntimeMs = 60_000;'),
  },
  {
    name: 'snapshot cap persisted',
    source: mutateSegment(main, 'function serializableSubagentOpts', 2200, '    effort: opts.effort,', '    effort: opts.effort,\n    maxRuntimeMs: opts.maxRuntimeMs,'),
  },
  {
    name: 'snapshot cap restored',
    source: mutateSegment(main, 'function restoredSubagentOpts', 2200, 'maxToolCalls: undefined,', 'maxToolCalls: Number(value?.maxToolCalls),'),
  },
  {
    name: 'interrupted descriptor cap restored',
    source: mutateSegment(main, 'function sanitizeInterruptedWorkerDescriptor', 7000, '  const opts: Record<string, unknown> = {', '  void rawOpts.maxRuntimeMs;\n  const opts: Record<string, unknown> = {'),
  },
  {
    name: 'snapshot legacy cap survives',
    source: mutateSegment(main, 'function hydrateSubagentSnapshot', 6500, '      delete restoredValue.caps;', '      // legacy caps kept'),
  },
  {
    name: 'interrupted resume cap renewed',
    source: mutateSegment(main, 'function resumeInterruptedWorker', 11000, 'clearInteractiveWorkerCaps(opts);', 'opts.tokenBudget = 10_000;'),
  },
  {
    name: 'message resume cap renewed',
    source: mutateSegment(main, "if (name === 'message_subagent')", 9000, 'clearInteractiveWorkerCaps(conv.opts);', 'conv.opts.maxRounds = 12;'),
  },
  {
    name: 'runtime cap scrub removed',
    source: mutateSegment(main, 'function clearInteractiveWorkerCaps', 1200, 'opts.maxRuntimeMs = undefined;', 'void opts.maxRuntimeMs;'),
  },
  {
    name: 'tool cap scrub removed',
    source: mutateSegment(main, 'function clearInteractiveWorkerCaps', 1200, 'opts.maxToolCalls = undefined;', 'void opts.maxToolCalls;'),
  },
  {
    name: 'token cap scrub removed',
    source: mutateSegment(main, 'function clearInteractiveWorkerCaps', 1200, 'opts.tokenBudget = undefined;', 'void opts.tokenBudget;'),
  },
  {
    name: 'round cap scrub removed',
    source: mutateSegment(main, 'function clearInteractiveWorkerCaps', 1200, 'opts.maxRounds = undefined;', 'void opts.maxRounds;'),
  },
  {
    name: 'hard-budget scrub removed',
    source: mutateSegment(main, 'function clearInteractiveWorkerCaps', 1200, 'opts.hardBudgets = undefined;', 'void opts.hardBudgets;'),
  },
  {
    name: 'final worker scrubber removed',
    source: mutateSegment(main, 'async function runSubagent', 52_000, 'if (interactiveWorker) clearInteractiveWorkerCaps(opts);', 'if (interactiveWorker) void opts;'),
  },
  {
    name: 'worker round ceiling restored',
    source: mutateSegment(main, 'async function runSubagent', 52_000, '? Number.POSITIVE_INFINITY', '? 100_000'),
  },
  {
    name: 'generic runtime timer removed',
    source: mutateSegment(main, 'async function runSubagent', 52000, 'let runtimeCapTimer: NodeJS.Timeout | null = setTimeout', 'let runtimeCapTimer: NodeJS.Timeout | null = null; /* timer removed */ void setTimeout'),
  },
  {
    name: 'hard stall checkpoint removed',
    source: mutateSegment(main, 'function terminateForHardStall', 4000, 'checkpointPartial(true, surfaced);', '/* checkpoint removed */'),
  },
];
for (const mutation of mutations) {
  if (mutation.source === main) failures.push(`mutation anchor missing: ${mutation.name}`);
  else if (validate(mutation.source).length === 0) failures.push(`mutation escaped: ${mutation.name}`);
}

if (failures.length) {
  console.error(`check-subagent-runtime-budget: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('check-subagent-runtime-budget: uncapped worker seams + 21 mutation teeth passed');
