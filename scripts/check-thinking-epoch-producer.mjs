import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const ast = ts.createSourceFile('main.ts', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

function functionText(name) {
  let found;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(found, `${name} must exist`);
  return found.getText(ast);
}

const resetSource = functionText('resetMobileThinkingEpoch');
const producerSource = functionText('mobileThinkingDataForRelay');
const compiled = ts.transpileModule(
  `${resetSource}\n${producerSource}\nthis.resetEpoch = resetMobileThinkingEpoch; this.forRelay = mobileThinkingDataForRelay;`,
  { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
).outputText;
const context = {};
vm.createContext(context);
vm.runInContext(compiled, context);

const state = {};
context.resetEpoch(state, 'assistant-1');
const first = context.forRelay(state, 'thinking', 'alpha', 'assistant-1', 1_000);
assert.deepEqual({ ...first }, { text: 'alpha', thinkingStartedAt: 1_000 },
  'first real thinking delta must mint the authoritative segment epoch');
const second = context.forRelay(state, 'thinking', { text: 'beta' }, 'assistant-1', 9_000);
assert.deepEqual({ ...second }, { text: 'beta', thinkingStartedAt: 1_000 },
  'repeated deltas must reuse the first epoch');
const reset = { retry: true };
assert.equal(context.forRelay(state, 'reset', reset, 'assistant-1', 9_500), reset,
  'same-assistant retry reset must preserve its renderer-neutral relay payload');
const afterRetry = context.forRelay(state, 'thinking', 'beta-2', 'assistant-1', 10_000);
assert.deepEqual({ ...afterRetry }, { text: 'beta-2', thinkingStartedAt: 1_000 },
  'same-assistant retry must preserve the original epoch, including reconnect/session.updated recovery');

const chunk = { text: 'answer' };
assert.equal(context.forRelay(state, 'chunk', chunk, 'assistant-1', 10_000), chunk,
  'non-thinking relay data must preserve its original shape');

const steer = { injected: true, text: 'redirect', assistantMessageId: 'assistant-2' };
assert.equal(context.forRelay(state, 'steer', steer, 'assistant-2', 11_000), steer,
  'confirmed steer data must remain unchanged');
const afterSteer = context.forRelay(state, 'thinking', 'gamma', 'assistant-2', 12_000);
assert.deepEqual({ ...afterSteer }, { text: 'gamma', thinkingStartedAt: 12_000 },
  'confirmed steer must start a fresh assistant-segment epoch');

context.forRelay(state, 'done', { stopReason: 'end_turn' }, 'assistant-2', 13_000);
assert.equal(state.thinkingStartedAt, undefined, 'turn end must clear the live epoch');
const nextTurn = context.forRelay(state, 'thinking', 'delta', 'assistant-3', 14_000);
assert.deepEqual({ ...nextTurn }, { text: 'delta', thinkingStartedAt: 14_000 },
  'new assistant identity must never inherit the prior segment epoch');
context.forRelay(state, 'error', 'Cancelled', 'assistant-3', 15_000);
assert.equal(state.thinkingStartedAt, undefined, 'error end must clear the live epoch');

assert.match(main, /const portalData = mobileThinkingDataForRelay\(/,
  'safeEmit must derive a mobile-only thinking payload at the fan-out choke point');
assert.match(main, /mobilePortal\?\.forwardDelta\([^;]*portalData[^;]*\)/,
  'mobile relay must receive the enriched payload');
assert.match(main, /kind === 'thinking'[\s\S]{0,500}notifySessionUpdated\([\s\S]{0,300}thinkingStartedAt:/,
  'first thinking delta must publish its epoch through session.updated for reconnect recovery');
assert.match(main, /event\.sender\.send\(`claude:\$\{kind\}:\$\{payload\.requestId\}`, data\)/,
  'renderer must keep the original provider event payload shape');
assert.match(main, /resetMobileThinkingEpoch\(mobileThinkingEpoch, turnPayload\.assistantMessageId\)[\s\S]{0,500}notifySessionUpdated\(/,
  'turn start must reset the producer before publishing live session state');

console.log('thinking epoch producer guard: OK');
