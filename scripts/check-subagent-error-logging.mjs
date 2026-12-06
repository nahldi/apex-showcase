#!/usr/bin/env node
                                                               
                                                                              
                                                                             
                                                                                  
                                                                                        
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const pkgUrl = new URL('../package.json', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'));

function functionText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function inspect(source, packageJson = pkg) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const runSubagent = functionText(source, 'runSubagent');
  const settle = functionText(source, 'settleSubagentJobError');
  const terminalizeQueued = functionText(source, 'terminalizeQueuedSubagentJob');

  need(!!runSubagent, 'runSubagent must exist');
  const toolOkAt = runSubagent.indexOf('const toolOk');
  const toolWindow = toolOkAt >= 0 ? runSubagent.slice(toolOkAt, toolOkAt + 2_400) : '';
  need(toolOkAt >= 0, 'runSubagent must classify tool results with toolOk');
  need(/if\s*\(!toolOk\)[\s\S]*?recordAppError\(\{[\s\S]*?kind:\s*'tool-error'/.test(toolWindow),
    'worker tool errors must call recordAppError(kind: tool-error) beside toolOk');
  need(/sessionId:\s*parentSessionId/.test(toolWindow) && /provider:\s*'subagent'/.test(toolWindow),
    'worker tool error entry must route to the parent session and subagent provider');
  need(/ctx\.agentId/.test(toolWindow) && /ctx\.agentType/.test(toolWindow) && /ctx\.title/.test(toolWindow),
    'worker tool error attribution must include agent id, type, and title');
  need(/slice\(0,\s*300\)/.test(toolWindow) && /slice\(0,\s*2_000\)/.test(toolWindow),
    'worker tool error message/detail must be bounded to 300/2000 chars');

  need(!!settle, 'settleSubagentJobError must be the terminal-error transition chokepoint');
  need(/job\.status\s*!==\s*'queued'\s*&&\s*job\.status\s*!==\s*'running'/.test(settle),
    'terminal settlement must accept queued/running jobs and reject late/double transitions');
  need(!!terminalizeQueued, 'terminalizeQueuedSubagentJob must exist');
  need(/settleSubagentJobError\(job,\s*reason\)/.test(terminalizeQueued),
    'queued admission terminalizer must use the terminal-error chokepoint');
  need(!/job\.status\s*=\s*'error'/.test(terminalizeQueued),
    'queued admission terminalizer must not assign error status directly');
  const neutralSet = source.match(/const NEUTRAL_SUBAGENT_STOP_KINDS[\s\S]*?\]\);/)?.[0] || '';
  for (const kind of ['operator', 'engine-stop', 'app-exit', 'parent-session-deleted']) {
    need(neutralSet.includes(`'${kind}'`), `${kind} must settle as a neutral interruption`);
  }
  need(/const neutralInterruption\s*=\s*!!terminalKind\s*&&\s*NEUTRAL_SUBAGENT_STOP_KINDS\.has\(terminalKind\)/.test(settle),
    'terminal settlement must classify deliberate lifecycle stops through the neutral set');
  need(/job\.status\s*=\s*neutralInterruption\s*\?\s*'interrupted'\s*:\s*'error'/.test(settle) &&
       /job\.error\s*=\s*resolveTerminalReason/.test(settle),
    'terminal settlement must preserve the canonical reason while separating interrupted from error');
  need(/if\s*\(!neutralInterruption\)\s*observeOfflineFailure\(rawError\)/.test(settle),
    'neutral lifecycle stops must not feed offline/provider failure tracking');
  need(/terminalKind\s*===\s*'runtime-cap'/.test(settle) &&
       /terminalKind\s*===\s*'provider-cap'/.test(settle) &&
       /terminalKind\s*===\s*'provider-error'/.test(settle),
    'terminal app logging must include runtime-cap, provider-cap, and provider-error');
  need(/!terminalKind\s*&&\s*!isBareCancelText\(rawMessage\)/.test(settle),
    'untyped thrown errors must log while bare Cancelled/AbortError stays excluded');
  need(!/terminalKind\s*===\s*'operator'/.test(settle),
    'operator stops must not be classified as app errors');
  need(/!job\.appErrorLogged/.test(settle) && /job\.appErrorLogged\s*=\s*true/.test(settle),
    'terminal app logging must have a per-attempt idempotency latch');
  need(/recordAppError\(\{[\s\S]*?kind:\s*'subagent-error'/.test(settle),
    'terminal settlement must call recordAppError(kind: subagent-error)');
  need(/job\.agentId/.test(settle) && /job\.agentType/.test(settle) && /job\.title/.test(settle),
    'terminal error attribution must include agent id, type, and title');

  const directAssignments = source.match(/job\.status\s*=\s*'error'/g) || [];
  need(directAssignments.length === 0,
    `all worker terminal-error transitions must use the neutral-aware chokepoint (found ${directAssignments.length} direct assignments)`);
  need((source.match(/job\.status\s*=\s*neutralInterruption\s*\?/g) || []).length === 1,
    'the neutral-aware worker terminal assignment must have one chokepoint');
  const settleCalls = source.match(/settleSubagentJobError\(/g) || [];
  need(settleCalls.length >= 5,
    `all four former transition sites must call the chokepoint (found ${Math.max(0, settleCalls.length - 1)} calls)`);
  need(/job\.appErrorLogged\s*=\s*false/.test(source),
    'a resumed fresh attempt must reset the terminal-error logging latch');
  need(packageJson.scripts?.['check:subagent-error-logging'] === 'node scripts/check-subagent-error-logging.mjs',
    'package script check:subagent-error-logging must be registered');
  return failures;
}

function removeRecordCall(source, functionName) {
  const fn = functionText(source, functionName);
  if (!fn) throw new Error(`missing function ${functionName}`);
  const localStart = fn.indexOf('recordAppError({');
  if (localStart < 0) throw new Error(`missing recordAppError call in ${functionName}`);
  const closing = /\n\s*\}\);/.exec(fn.slice(localStart));
  if (!closing) throw new Error(`could not bound recordAppError call in ${functionName}`);
  const localEnd = localStart + closing.index + closing[0].length;
  const absoluteStart = source.indexOf(fn) + localStart;
  const absoluteEnd = source.indexOf(fn) + localEnd;
  return source.slice(0, absoluteStart) + 'void 0;' + source.slice(absoluteEnd);
}

const positiveFailures = inspect(main);
if (positiveFailures.length) {
  for (const failure of positiveFailures) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive worker error-log contract');

const mutations = [
  {
    name: 'tool-error recordAppError removed',
    source: removeRecordCall(main, 'runSubagent'),
    catches: (failures) => failures.some((f) => f.includes('worker tool errors must call')),
  },
  {
    name: 'terminal recordAppError removed',
    source: removeRecordCall(main, 'settleSubagentJobError'),
    catches: (failures) => failures.some((f) => f.includes('terminal settlement must call')),
  },
  {
    name: 'queued terminalizer restores direct error assignment',
    source: (() => {
      const fn = functionText(main, 'terminalizeQueuedSubagentJob');
      const mutated = fn.replace(
        'settleSubagentJobError(job, reason);',
        "job.status = 'error';\n  job.error = reason;\n  job.endedAt = Date.now();\n  persistSubagentJobRecord(job);",
      );
      return main.replace(fn, mutated);
    })(),
    catches: (failures) => failures.some((f) =>
      f.includes('queued admission terminalizer must use') ||
      f.includes('must not assign error status directly') ||
      f.includes('all worker terminal-error transitions must use one chokepoint')),
  },
  {
    name: 'bare-cancel exclusion removed',
    source: main.replace('!terminalKind && !isBareCancelText(rawMessage)', '!terminalKind'),
    catches: (failures) => failures.some((f) => f.includes('bare Cancelled/AbortError stays excluded')),
  },
  ...['operator', 'engine-stop', 'app-exit', 'parent-session-deleted'].map((kind) => ({
    name: `neutral stop kind removed: ${kind}`,
    source: main.replace(`  '${kind}',\n`, ''),
    catches: (failures) => failures.some((f) => f.includes(`${kind} must settle as a neutral interruption`)),
  })),
  {
    name: 'neutral interruption relabeled as error',
    source: main.replace(
      "job.status = neutralInterruption ? 'interrupted' : 'error';",
      "job.status = 'error';",
    ),
    catches: (failures) => failures.some((f) => f.includes('separating interrupted from error')),
  },
  {
    name: 'neutral interruption feeds offline failure tracking',
    source: main.replace(
      'if (!neutralInterruption) observeOfflineFailure(rawError);',
      'observeOfflineFailure(rawError);',
    ),
    catches: (failures) => failures.some((f) => f.includes('must not feed offline/provider failure tracking')),
  },
];

for (const mutation of mutations) {
  if (mutation.source === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = inspect(mutation.source);
  if (!mutation.catches(failures)) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

console.log('check-subagent-error-logging: PASS');
