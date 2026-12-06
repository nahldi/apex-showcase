#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const mainPath = process.env.APEX_MODEL_FALLBACK_OPTOUT_MAIN
  ? path.resolve(process.env.APEX_MODEL_FALLBACK_OPTOUT_MAIN)
  : path.join(ROOT, 'electron/main.ts');
const main = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const types = read('src/types.ts');
const preload = read('electron/preload.ts');

const failures = [];
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};
const between = (source, start, end, label) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    failures.push(`could not locate ${label}`);
    return '';
  }
  return source.slice(from, to);
};

function contract(source, collect = true) {
  const issues = [];
  const need = (condition, message) => {
    if (!condition) issues.push(message);
  };
  const stream = between(
    source,
    'async function callClaudeStream(args: FetchStreamArgs)',
    '// Small visible transcript marker for a mid-stream retry',
    'callClaudeStream',
  );
  const fable = between(
    stream,
    'const fallbackFromFable =',
    '// Opus 5 has exactly one allowed compatibility retry',
    'Fable fallback closure',
  );
  const opus = between(
    stream,
    'const fallbackOpus5CyberSafeguard =',
    'const headers: Record<string, string>',
    'Opus 5 fallback closure',
  );
  const blocker = between(
    stream,
    'const blockModelFallback =',
    '// Fable refusal/retirement compatibility',
    'strict fallback blocker',
  );

  need(/const\s+strictModel\s*=\s*payload\.strictModel\s*===\s*true/.test(stream),
    'strictModel must default false by activating only on === true');
  need(/const\s+allowFableFallback\s*=\s*!strictModel\s*&&/.test(stream),
    'strictModel must disable the ordinary Fable fallback gate');
  need(/if\s*\(strictModel\)\s*return\s+blockModelFallback\(why,\s*kind,\s*model,\s*FABLE_FALLBACK_MODEL\)/.test(fable),
    'Fable fallback closure must terminate through the strict blocker before retrying');
  need(/if\s*\(strictModel\)\s*return\s+blockModelFallback\(why,\s*['"]cyber-safeguard['"],\s*model,\s*OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL\)/.test(opus),
    'Opus 5 fallback closure must terminate through the strict blocker before retrying');
  need(fable.indexOf('blockModelFallback') >= 0 && fable.indexOf('blockModelFallback') < fable.indexOf('callClaudeStream'),
    'Fable strict branch must precede the substituted-model retry');
  need(opus.indexOf('blockModelFallback') >= 0 && opus.indexOf('blockModelFallback') < opus.indexOf('callClaudeStream'),
    'Opus 5 strict branch must precede the substituted-model retry');

  need(/emit\(['"]reset['"],\s*null\)/.test(blocker),
    'strict blocker must reset/discard partial assistant output');
  need(/recordFableFallback\s*\(\s*\{[\s\S]*?outcome:\s*['"]blocked-opt-out['"]/.test(blocker),
    'strict blocker must record a blocked-opt-out fallback log entry');
  need(/fromModel[\s\S]*toModel[\s\S]*why/.test(blocker)
      && /fallback is disabled for this session/i.test(blocker),
    'strict blocker message must name original model, target model, reason, and disabled session state');
  need(!/broadcastCab\s*\(\s*['"]cab:model-fell-back['"]/.test(blocker),
    'strict blocker must not broadcast cab:model-fell-back');
  need(!/callClaudeStream\s*\(/.test(blocker),
    'strict blocker must not retry callClaudeStream');
  need(/return\s*\{[\s\S]*?stopReason:\s*['"]end_turn['"][\s\S]*?finalContent:\s*\[\{\s*type:\s*['"]text['"],\s*text:\s*notice\s*\}\s*as\s*ContentBlock\][\s\S]*?modelUsed:\s*fromModel/.test(blocker),
    'strict blocker must terminate the turn through the clean end path');

  need(/\(allowFableFallback\s*\|\|\s*strictModel\)\s*&&\s*fableShapedReject/.test(stream),
    'HTTP-shaped Fable refusal must enter the strict blocker for logging');
  need(/strictModel\s*\|\|\s*allowFableFallback/.test(stream)
      && /fableStreamKill/.test(stream),
    'mid-stream Fable refusal must enter the strict blocker for logging');
  need(/\(strictModel\s*\|\|\s*allowFableFallback\)[\s\S]{0,180}?stopReason\s*===\s*['"]refusal['"]/.test(stream),
    'hard Fable refusal must enter the strict blocker for logging');
  need(/const\s+fableFbOn\s*=\s*payload\.strictModel\s*!==\s*true\s*&&\s*payload\.fableAutoFallback\s*!==\s*false/.test(source),
    'silent Fable fallback must also honor strictModel');

  if (collect) failures.push(...issues);
  return issues.length === 0;
}

const chatPane = read('src/components/ChatPane.tsx');

                                                                          
function rendererContract(source, collect = true) {
  const issues = [];
  const need = (condition, message) => {
    if (!condition) issues.push(message);
  };
  const toggle = between(
    source,
    'STRICT_MODEL_TOGGLE_START',
    'STRICT_MODEL_TOGGLE_END',
    'strict model toggle block',
  );
  const badge = between(
    source,
    'STRICT_MODEL_BADGE_START',
    'STRICT_MODEL_BADGE_END',
    'strict model badge block',
  );
  need(/const\s+strict\s*=\s*session\.strictModel\s*===\s*true/.test(toggle),
    'toggle must read session.strictModel with unset defaulting to off');
  need(/updateSession\(session\.id,\s*\{\s*strictModel:\s*!strict\s*\}\)/.test(toggle),
    'toggle must persist strictModel through updateSession (same path as fableAutoFallback)');
  need(/updateSession\(session\.id,\s*\{\s*fableAutoFallback:/.test(source),
    'fableAutoFallback persistence anchor must exist (pattern parity)');
  need(/role="switch"/.test(toggle) && /aria-checked=\{strict\}/.test(toggle),
    'toggle must be an accessible switch bound to the strict state');
  need(/Strict model/.test(toggle) && /Never switch models/.test(toggle),
    'toggle copy must be the plain "Strict model" / "Never switch models" wording');
  need(/MiniSwitch on=\{strict\}/.test(toggle),
    'toggle must reuse the existing MiniSwitch primitive');
  need(/min-h-\[44px\]/.test(toggle),
    'toggle row must keep a 44px minimum touch target');
  need(!/animate-|pulse|glow|radar|beam|sweep|spin/i.test(toggle),
    'toggle must not add decorative motion');
  need(/session\.strictModel\s*===\s*true/.test(badge) && /strict/.test(badge),
    'model picker button must show an at-a-glance strict badge when on');
  need(!/animate-|pulse|glow|radar|beam|sweep|spin/i.test(badge),
    'strict badge must not add decorative motion');
  need(/strictModel:\s*\(fresh\.strictModel\s*\?\?\s*s\.strictModel\)\s*===\s*true\s*\?\s*true\s*:\s*undefined/.test(source),
    'claude.chat payload must carry the persisted strictModel flag');
  if (collect) failures.push(...issues);
  return issues.length === 0;
}

assert(/strictModel\?:\s*boolean/.test(between(types, 'export interface Session {', 'export interface SessionProviderState', 'Session type')),
  'Session must persist optional strictModel (unset defaults false)');
assert(/strictModel\?:\s*boolean/.test(between(types, 'claude: {', 'cancel:', 'typed claude chat payload')),
  'typed claude chat payload must carry strictModel');
assert(/chat:\s*\(payload:\s*\{\s*strictModel\?:\s*boolean\s*\}\s*&\s*Record<string,\s*unknown>\)\s*=>\s*ipcRenderer\.invoke\(['"]claude:chat['"],\s*payload\)/.test(preload),
  'preload must forward a typed strictModel chat payload unchanged');
assert(/strictModel\?:\s*boolean/.test(between(main, 'function readSessionMeta(', 'function headlessResumeSystem', 'readSessionMeta')),
  'headless session metadata must read strictModel');
assert(/strictModel:\s*meta\.strictModel/.test(main),
  'headless resume payload must preserve strictModel');
assert(/outcome\?:\s*['"]applied['"]\s*\|\s*['"]blocked-opt-out['"]/.test(main),
  'fallback log schema must distinguish applied from blocked opt-out');
assert(/fableFallbacksForSession\(payload\.sessionId\)[\s\S]{0,160}?filter\(\(fallback\)\s*=>\s*fallback\.outcome\s*!==\s*['"]blocked-opt-out['"]\)/.test(main),
  'blocked opt-out records must remain in the log without being treated as an applied switch');
contract(main);
rendererContract(chatPane);

const rendererMutations = [
  ['renderer: payload strictModel dropped', chatPane.replace(
    /strictModel:\s*\(fresh\.strictModel\s*\?\?\s*s\.strictModel\)\s*===\s*true\s*\?\s*true\s*:\s*undefined,?/,
    '',
  )],
  ['renderer: toggle stops persisting', chatPane.replace(
    'updateSession(session.id, { strictModel: !strict })',
    'void strict',
  )],
  ['renderer: decorative motion added to toggle', chatPane.replace(
    'STRICT_MODEL_TOGGLE_START',
    'STRICT_MODEL_TOGGLE_START animate-pulse',
  )],
];
if (rendererContract(chatPane, false)) {
  for (const [name, mutant] of rendererMutations) {
    assert(mutant !== chatPane, `renderer mutation fixture did not alter source: ${name}`);
    assert(!rendererContract(mutant, false), `renderer mutation survived: ${name}`);
  }
}

const mutations = [
  ['Fable strict return removed', main.replace(
    'if (strictModel) return blockModelFallback(why, kind, model, FABLE_FALLBACK_MODEL);',
    'if (strictModel) void why;',
  )],
  ['Opus strict return removed', main.replace(
    "if (strictModel) return blockModelFallback(why, 'cyber-safeguard', model, OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL);",
    'if (strictModel) void why;',
  )],
  ['blocked log mislabeled applied', main.replace("outcome: 'blocked-opt-out'", "outcome: 'applied'")],
  ['strict blocker broadcasts model change', main.replace(
    "  ) => {\n    emit('reset', null);\n    try {",
    "  ) => {\n    emit('reset', null);\n    broadcastCab('cab:model-fell-back', { model: toModel });\n    try {",
  )],
  ['strict blocker retries substituted model', main.replace(
    "return {\n      stopReason: 'end_turn',\n      stopDetails: null,\n      usage: null,\n      finalContent: [{ type: 'text', text: notice } as ContentBlock],\n      modelUsed: fromModel,\n    };",
    "return callClaudeStream({ ...args, payload: { ...payload, model: toModel } });",
  )],
];
if (contract(main, false)) {
  for (const [name, mutant] of mutations) {
    assert(mutant !== main, `mutation fixture did not alter source: ${name}`);
    assert(!contract(mutant, false), `mutation survived: ${name}`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`check-model-fallback-optout: FAIL — ${failure}`);
  process.exit(1);
}
console.log(`check-model-fallback-optout: PASS (5/5 mutation fixtures killed)`);
