import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const main = fs.readFileSync(mainPath, 'utf8');

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = from < 0 ? -1 : source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
}

function failuresFor(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const policy = section(
    source,
    'const CORE_BEHAVIOR_RULES =',
    'const DEFAULT_GLOBAL_STANDING_ORDERS',
  );
  const operatorBlock = section(
    source,
    'function operatorStandingOrdersBlock(): string',
    'const POST_COMPACTION_RECALL_BLOCK_MAX_CHARS',
  );
  const subagent = section(
    source,
    'function composeSubagentSystemPrompt',
    '/** Keep the newest complete Markdown memory entries.',
  );

  need(policy.length > 0, 'immutable CORE_BEHAVIOR_RULES block is missing');
  for (const [token, label] of [
    ['Complete every requested item fully.', 'done means done'],
    ['verify the result yourself before declaring done', 'self-verification'],
    ['reversible, low-cost, and inside the current scope', 'safe action default'],
    ['When the user asks a question, answer the question.', 'question boundary'],
    ['Speed (Opus 5 only)', 'Opus-only speed rule'],
    ['No two subagents may touch the same files or overlapping scope.', 'disjoint delegation'],
    ['ASD-STE100 Simplified Technical English', 'communication standard'],
    ['Correctness and completeness > speed', 'priority order'],
  ]) {
    need(policy.includes(token), `core behavior policy is missing ${label}`);
  }

  need(operatorBlock.includes('CORE_BEHAVIOR_RULES'),
    'operator standing-orders block must include immutable core behavior rules');
  need(!/if\s*\(\s*!rules\s*\)\s*return\s+['"]{2}/.test(operatorBlock),
    'empty mutable standing orders must not disable core behavior rules');
  need(operatorBlock.includes('<operator_standing_orders>') && operatorBlock.includes('</operator_standing_orders>'),
    'core behavior must stay inside the deduped operator_standing_orders block');
  need(subagent.includes('operatorStandingOrdersBlock()'),
    'subagents and workers must receive the shared operator behavior block');

  for (const seam of [
    section(source, 'function appendOrchestratorWorkflowBlock', 'function providerOrchestratorTurnInput'),
    section(source, 'function providerOrchestratorTurnInput', 'function enrichedCodexPayload'),
    section(source, 'function enrichedCodexPayload', '// Turn a raw Claude failure'),
  ]) {
    need(seam.includes('operatorStandingOrdersBlock()'),
      'every main-provider prompt seam must receive the shared operator behavior block');
  }
  return failures;
}

const failures = failuresFor(main);
if (failures.length) {
  console.error(`check-core-behavior-policy: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const mutants = [
  main.replace(/const CORE_BEHAVIOR_RULES\s*=\s*`[\s\S]*?`;\r?\n/, ''),
  main.replace("  const rules = readGlobalStandingOrders().trim();", "  const rules = readGlobalStandingOrders().trim();\n  if (!rules) return '';"),
  main.replace(
    /const standingOrders = systemBlockOnceIn\(systemPrompt, typeof operatorStandingOrdersBlock === 'function' \? operatorStandingOrdersBlock\(\) : ''\);/,
    "const standingOrders = '';",
  ),
];
for (const [index, mutant] of mutants.entries()) {
  assert.notEqual(mutant, main, `mutation ${index + 1} must change production source`);
  assert.ok(failuresFor(mutant).length > 0, `mutation ${index + 1} must be rejected`);
}

console.log('check-core-behavior-policy: PASS (all main providers and workers; empty mutable rules safe; 3 mutants killed)');
