import fs from 'node:fs';

const main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8');

const fail = (message) => {
  console.error(`check-opus5-worker-default: FAIL — ${message}`);
  process.exitCode = 1;
};
const assert = (condition, message) => {
  if (!condition) fail(message);
};
const sliceBetween = (start, end, label) => {
  const from = main.indexOf(start);
  const to = main.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    fail(`could not locate ${label}`);
    return '';
  }
  return main.slice(from, to);
};

const defaultWorker = sliceBetween(
  'function defaultWorkerModel(',
  'function orchestratorWorkerModelFloor(',
  'defaultWorkerModel',
);
assert(
  /return\s+ascendParent\s*\?\s*['"]gpt-5\.6-sol['"]\s*:\s*['"]claude-opus-5['"]/.test(defaultWorker),
  'defaultWorkerModel must return claude-opus-5 for every non-Ascend parent',
);

const floor = sliceBetween(
  'function orchestratorWorkerModelFloor(',
  'const CODEX_FALLBACK_CONTEXT_WINDOW',
  'orchestratorWorkerModelFloor',
);
assert(
  /id\.includes\(['"]opus-5['"]\)[^\n]*return model/.test(floor),
  'orchestratorWorkerModelFloor must pass an explicit claude-opus-5 worker through unchanged',
);

const pluralSpawn = sliceBetween(
  "name: 'spawn_subagents'",
  "name: 'check_subagents'",
  'spawn_subagents description',
);
const singularSpawn = sliceBetween(
  "name: 'spawn_subagent'",
  "name: 'ask_codex'",
  'spawn_subagent description',
);
for (const [name, source] of [['spawn_subagents', pluralSpawn], ['spawn_subagent', singularSpawn]]) {
  assert(
    /claude-opus-5/.test(source) && /Claude default/i.test(source),
    `${name} must name claude-opus-5 as the Claude default`,
  );
}

const orchestrator = sliceBetween(
  'function orchestratorWorkflowBlock(',
  'function appendOrchestratorWorkflowBlock(',
  'orchestrator workflow prompt',
);
assert(
  /claude-opus-5/.test(orchestrator) && /Claude default\/floor/i.test(orchestrator),
  'the orchestrator prompt must name claude-opus-5 as the Claude default/floor',
);
assert(
  !/Ultracode defaults[^\n]{0,180}Fable 5/i.test(main),
  'stale "Ultracode defaults ... Fable 5" guidance remains',
);
assert(
  !/adversarial-review\s*(?:→|->)\s*Opus 4\.8/i.test(main),
  'stale "adversarial-review -> Opus 4.8" guidance remains',
);
assert(
  main.includes('OPUS5_WORKER_MODEL_INTEGRITY'),
  'the downstream worker-request model-integrity fix marker is missing',
);

const workerLoop = sliceBetween(
  'async function runSubagent(',
  '// ELXR AUTONOMOUS-SUBMIT GATE',
  'runSubagent worker loop',
);
assert(
  /payload:\s*\{\s*\.\.\.payload,\s*model:\s*activeWorkerModel,\s*workerExecution:\s*true\s*\}/.test(workerLoop),
  'runSubagent must pin the active worker model at the final provider request seam',
);

const cyberClassifier = sliceBetween(
  'function isOpus5CyberSafeguardRefusal(',
  'function opus5CyberSafeguardFallbackTarget(',
  'Opus 5 cyber refusal classifier',
);
assert(
  /stopReason\s*!==\s*['"]refusal['"]/.test(cyberClassifier)
    && /details\?\.category/.test(cyberClassifier)
    && !/queue\.(?:shift|push)/.test(cyberClassifier),
  'Opus 5 fallback must require a real refusal with a root cyber category, never nested metadata',
);

if (!process.exitCode) console.log('check-opus5-worker-default: PASS');
