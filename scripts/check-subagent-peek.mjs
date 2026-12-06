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
function between(source, startAnchor, endAnchor) {
  const start = source.indexOf(startAnchor);
  if (start < 0) return '';
  const end = source.indexOf(endAnchor, start + startAnchor.length);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

function validate(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/const SUBAGENT_PEEK_MAX_ENTRIES = 400;/.test(source), 'ring count cap must be 400');
  need(/const SUBAGENT_PEEK_MAX_BYTES = 128 \* 1024;/.test(source), 'ring byte cap must be 128 KiB');
  need(/const subagentPeekBuffers = new Map<string, SubagentPeekBuffer>\(\)/.test(source), 'per-job ring map missing');
  const append = segment(source, 'function appendSubagentPeekEvent', 3500);
  need(/events\.length > SUBAGENT_PEEK_MAX_ENTRIES/.test(append), 'ring does not enforce entry cap');
  need(/totalBytes > SUBAGENT_PEEK_MAX_BYTES/.test(append), 'ring does not enforce byte cap');
  need(/events\.shift\(\)/.test(append), 'ring does not drop oldest entries');
  need(/Buffer\.byteLength/.test(append), 'ring byte accounting is not UTF-8-aware');

  const wfEmit = segment(source, 'const wfEmit =', 1700);
  need(/appendSubagentPeekEvent\(opts\.jobId/.test(wfEmit), 'peek feed is not wired inside the same wfEmit path');
  need(/emitWorkflowEvent\(/.test(wfEmit), 'wfEmit no longer feeds the Activity panel');
  need(/wfEmit\('thinking'/.test(source) && /wfEmit\('text'/.test(source), 'thinking/text are not captured through wfEmit');
  need(/wfEmit\('tool'/.test(source) && /wfEmit\('tool_result'/.test(source), 'tool activity is not captured through wfEmit');
  need(/wfEmit\('round'/.test(source) && /wfEmit\('steer'/.test(source), 'round/steer activity is not captured through wfEmit');

  const schema = segment(source, "name: 'peek_subagent'", 3500);
  need(/job_id/.test(schema) && /tail/.test(schema) && /include_thinking/.test(schema), 'peek_subagent schema is incomplete');
  need(/default 40/i.test(schema) && /max 200/i.test(schema), 'peek tail bounds are undocumented');
  need(/untrusted/i.test(schema), 'worker output is not described as untrusted');

  const handler = between(source, "if (name === 'peek_subagent')", "if (name === 'stop_subagent')");
  need(/const ownsJob = !!sessionId && job\.parentSessionId === sessionId/.test(handler) && /if \(!ownsJob\)/.test(handler), 'peek ownership check missing');
  need(/Math\.min\(200, Math\.max\(1, Number\(input\.tail\) \|\| 40\)\)/.test(handler), 'peek tail is not clamped 1..200/default 40');
  need(/include_thinking !== false/.test(handler), 'peek thinking default is not true');
  need(/last_progress_ms_ago/.test(handler) && /current_round/.test(handler), 'peek status metadata is incomplete');

  need(/MAIN_ORCHESTRATOR_ONLY_TOOL_NAMES\.add\('peek_subagent'\)/.test(source), 'workers are offered peek_subagent');
  const callGate = segment(source, "block.name === 'spawn_subagent'", 800);
  need(/block\.name === 'peek_subagent'/.test(callGate), 'worker call-time recursion gate missing');
  need(/peek_subagent:\s*'low'/.test(source), 'main-side read-only/low-risk metadata missing');
  need(/subagentPeekBuffers\.delete\(jobId\)/.test(source), 'peek ring is not freed when a job is reaped');
  return failures;
}

const failures = validate(main);
const mutations = [
  ['byte cap', main.replace('buffer.totalBytes > SUBAGENT_PEEK_MAX_BYTES', 'false /* byte cap removed */')],
  ['ownership', (() => {
    const handler = between(main, "if (name === 'peek_subagent')", "if (name === 'stop_subagent')");
    return handler ? main.replace(handler, handler.replace('const ownsJob = !!sessionId && job.parentSessionId === sessionId;', 'const ownsJob = true; /* ownership removed */')) : main;
  })()],
  ['worker recursion', main.replace("MAIN_ORCHESTRATOR_ONLY_TOOL_NAMES.add('peek_subagent');", '/* recursion gate removed */')],
];
for (const [name, source] of mutations) {
  if (source === main) failures.push(`mutation anchor missing: ${name}`);
  else if (validate(source).length === 0) failures.push(`mutation escaped: ${name}`);
}
if (failures.length) {
  for (const failure of failures) console.error(`FAIL: ${failure}`);
  console.error(`check-subagent-peek: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log('check-subagent-peek: 21 checks + 3 mutation teeth passed');
