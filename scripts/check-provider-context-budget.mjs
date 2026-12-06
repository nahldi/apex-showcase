#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = {
  main: readFileSync(join(root, 'electron', 'main.ts'), 'utf8'),
  chat: readFileSync(join(root, 'src', 'components', 'ChatPane.tsx'), 'utf8'),
  budget: readFileSync(join(root, 'electron', 'toolResultBudget.ts'), 'utf8'),
};
let failures = 0;
let assertions = 0;
const check = (condition, message) => {
  assertions++;
  if (!condition) { failures++; console.error('FAIL:', message); }
};

function violations(src) {
  const out = [];
  const has = (which, needle, label) => {
    if (!src[which].includes(needle)) out.push(label);
  };
  has('budget', 'export const INLINE_TOOL_RESULT_MAX_CHARS = 16_000;', 'shared 16k result cap');
  has('budget', 'return { text: (head + marker + tail).slice(0, maxChars)', 'marker inside hard cap');
  has('main', 'const TOOL_RESULT_CAP = INLINE_TOOL_RESULT_MAX_CHARS;', 'Claude shared result cap');
  has('main', 'budgetToolResult(text, {', 'provider result spill budget');
  has('main', "budgetLiveToolResultText(s, 'subagent-tool-result')", 'subagent result spill budget');
  if (!/emitDesktopResumedTurn\(sid, 'tool_result', requestId,[\s\S]{0,500}?result: uiResult,/.test(src.main)) {
    out.push('resumed preview spill budget');
  }
  has('main', "budgetLiveToolResultText(s, 'desktop-resumed-tool-result')", 'resumed provider result spill budget');
  has('main', "budgetLiveToolResultText(s, 'autonomous-tool-result')", 'autonomous result spill budget');
  has('main', "budgetLiveToolResultText(s, 'mobile-tool-result')", 'mobile result spill budget');
  has('main', "budgetLiveToolResultText(s, 'elxr-daemon-tool-result')", 'ELXR daemon result spill budget');
  has('main', "budgetLiveToolResultText(s, 'elxr-inbox-tool-result')", 'ELXR inbox result spill budget');
  if (/previewToolValue\(result,\s*(?:100_000|60_000)\)/.test(src.main)
    || /const cap = \(s: string\) =>\s*(?:\r?\n\s*)?s\.length > (?:100_000|60_000)/.test(src.main)) {
    out.push('no residual large live result caps');
  }
  has('main', 'const SKILL_AUTO_PROMPT_MAX_CHARS = 24_000;', '24k auto-skill cap');
  has('main', 'const SKILL_CATALOG_PROMPT_MAX_CHARS = 8_000;', '8k catalog cap');
  has('main', 'const SKILL_LEDGER_PROMPT_MAX_CHARS = 3_000;', '3k skill-ledger cap');
  has('main', 'const SKILL_CATALOG_CAP = 16;', 'ranked catalog description cap');
  has('main', 'Math.min(8_000, remaining)', 'per-skill body cap');
  has('main', 'const PROVIDER_TURN_CONTEXT_MAX_CHARS = 16_000;', '16k volatile envelope');
  has('main', 'const providerContextBlocks: ProviderContextBlock[] = [', 'central delta context composer');
  has('main', '<apex_turn_context note=', 'bounded volatile wrapper');
  has('main', 'const replacingPriorOpenAIThread = !resumed && !!payload.providerState?.openai?.codexThreadId;', 'replacement-only governance recovery');
  has('main', 'if (!replacingPriorOpenAIThread || providerForPayloadMain(payload) === \'claude\') return [];', 'resumed governance exact-once');
  has('main', 'jobs: compact,', 'compact default worker polling');
  has('main', 'if (ids) {', 'exact-id worker retrieval');
  has('main', 'wp.profile.trim().slice(0, 3000)', 'persona profile cap');
  has('main', 'wp.notes.slice(-4)', 'persona note count cap');
  if ((src.chat.match(/if \(sysProvider === 'claude'\) \{/g) || []).length !== 2) out.push('renderer routed-provider split');
  if (src.chat.includes('ASCEND_ORCHESTRATOR_PROMPT')) out.push('duplicate renderer Ascend prompt removed');
  return out;
}

const baseline = violations(files);
check(baseline.length === 0, 'production source satisfies every context budget invariant: ' + baseline.join(', '));

const mutations = [
  ['budget', '16_000', '160_000', 'shared 16k result cap'],
  ['budget', '.slice(0, maxChars)', '', 'marker inside hard cap'],
  ['main', 'const TOOL_RESULT_CAP = INLINE_TOOL_RESULT_MAX_CHARS;', 'const TOOL_RESULT_CAP = 100_000;', 'Claude shared result cap'],
  ['main', "budgetLiveToolResultText(s, 'subagent-tool-result')", 's', 'subagent result spill budget'],
  ['main', 'result: uiResult,', 'result: previewToolValue(result, 100_000),', 'resumed preview spill budget'],
  ['main', "budgetLiveToolResultText(s, 'desktop-resumed-tool-result')", 's', 'resumed provider result spill budget'],
  ['main', "budgetLiveToolResultText(s, 'autonomous-tool-result')", 's', 'autonomous result spill budget'],
  ['main', "budgetLiveToolResultText(s, 'mobile-tool-result')", 's', 'mobile result spill budget'],
  ['main', "budgetLiveToolResultText(s, 'elxr-daemon-tool-result')", 's', 'ELXR daemon result spill budget'],
  ['main', "budgetLiveToolResultText(s, 'elxr-inbox-tool-result')", 's', 'ELXR inbox result spill budget'],
  ['main', "budgetLiveToolResultText(s, 'mobile-tool-result')", 's.length > 100_000 ? s.slice(0, 100_000) : s', 'no residual large live result caps'],
  ['main', 'const SKILL_AUTO_PROMPT_MAX_CHARS = 24_000;', 'const SKILL_AUTO_PROMPT_MAX_CHARS = 120_000;', '24k auto-skill cap'],
  ['main', 'const SKILL_CATALOG_PROMPT_MAX_CHARS = 8_000;', 'const SKILL_CATALOG_PROMPT_MAX_CHARS = 24_000;', '8k catalog cap'],
  ['main', 'const SKILL_LEDGER_PROMPT_MAX_CHARS = 3_000;', 'const SKILL_LEDGER_PROMPT_MAX_CHARS = 16_000;', '3k skill-ledger cap'],
  ['main', 'const PROVIDER_TURN_CONTEXT_MAX_CHARS = 16_000;', 'const PROVIDER_TURN_CONTEXT_MAX_CHARS = 160_000;', '16k volatile envelope'],
  ['main', 'const providerContextBlocks: ProviderContextBlock[] = [', 'const providerContextBlocks = [] as ProviderContextBlock[]; //', 'central delta context composer'],
  ['main', 'if (!replacingPriorOpenAIThread || providerForPayloadMain(payload) === \'claude\') return [];', 'if (providerForPayloadMain(payload) === \'claude\') return [];', 'resumed governance exact-once'],
  ['main', 'const replacingPriorOpenAIThread = !resumed && !!payload.providerState?.openai?.codexThreadId;', 'const replacingPriorOpenAIThread = !!payload.providerState?.openai?.codexThreadId;', 'replacement-only governance recovery'],
  ['main', 'jobs: compact,', 'jobs: mine,', 'compact default worker polling'],
  ['main', 'wp.notes.slice(-4)', 'wp.notes.slice(-60)', 'persona note count cap'],
  ['chat', "if (sysProvider === 'claude') {", 'if (true) {', 'renderer routed-provider split'],
];
for (const [which, from, to, expected] of mutations) {
  const current = files[which];
  check(current.includes(from), 'mutation anchor exists: ' + expected);
  const mutated = { ...files, [which]: current.replace(from, to) };
  check(violations(mutated).includes(expected), 'mutation rejected: ' + expected);
}

console.log('check-provider-context-budget: ' + (assertions - failures) + '/' + assertions + ' assertions passed; ' + mutations.length + ' mutations exercised');
process.exit(failures ? 1 : 0);
