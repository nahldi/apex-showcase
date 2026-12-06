import fs from 'node:fs';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8').replace(/\r\n/g, '\n'));

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
}

function sourceErrors(source) {
  const errors = [];
  const activeType = between(source, 'type CodexActiveTurn = {', 'type CodexThreadLease = {');
  const activeInit = between(source, 'const active: CodexActiveTurn = {', 'this.activeByRequest.set(payload.requestId, active)');
  const boundary = between(source, 'private async handleCodexDynamicToolCall(msg: any)', 'private async handleCodexDynamicToolCallForActive');
  const scopedHandler = between(source, 'private async handleCodexDynamicToolCallForActive', 'private rendererDynamicCallId');
  const todoScope = between(source, "if (name === 'todo_write')", "if (name === 'set_workspace')");
  const browserAttribution = between(source, 'function emitAgentBrowserActivity', 'interface SubagentWorkflowMeta');
  const approvalAttribution = between(source, 'function notifyParentOfActionApproval', 'function ledgerActionApproval');

  if (!/actingAgent\?: ActingAgent;/.test(activeType)) errors.push('CodexActiveTurn must snapshot an optional ActingAgent');
  if (!/actingAgent:\s*getActingAgent\(\),/.test(activeInit)) errors.push('active turn creation must capture getActingAgent()');
  if (!/const executeForActiveTurn = \(\) => this\.handleCodexDynamicToolCallForActive\(msg, params, active\);/.test(boundary)) errors.push('dynamic callback must bind one active turn');
  if (!/active\.actingAgent\s*\?\s*agentExecContext\.run\(active\.actingAgent, executeForActiveTurn\)\s*:\s*executeForActiveTurn\(\)/s.test(boundary)) errors.push('dynamic callback must restore the matched turn ActingAgent with AsyncLocalStorage.run');
  if (!/runTool\([\s\S]*completeCodexDynamicToolDelivery\(/.test(scopedHandler)) errors.push('runTool and post-tool delivery side effects must stay inside the restored context');
  if (!/const a = getActingAgent\(\);[\s\S]*`\$\{sid\}::agent:\$\{a\.agentId\}`/.test(source)) errors.push('todoKeyFor must derive worker keys from ActingAgent');
  if (!/const acting = getActingAgent\(\);[\s\S]*const sid = todoKeyFor\(baseSid\);[\s\S]*lastTodos\.set\(sid, todos\);[\s\S]*if \(!acting\)/.test(todoScope)) errors.push('worker todo storage must be scoped and only main may broadcast');
  if (!/getActingAgent\(\)/.test(browserAttribution)) errors.push('browser attribution must still read ActingAgent');
  if (!/getActingAgent\(\)/.test(approvalAttribution)) errors.push('approval attribution must still read ActingAgent');
  return errors;
}

function requireCleanSource(source, label) {
  const errors = sourceErrors(source);
  assert.deepEqual(errors, [], `${label}: ${errors.join('; ')}`);
}

requireCleanSource(main, 'production source');
assert.equal(
  pkg.scripts?.['check:todo-plan-isolation'],
  'node scripts/check-todo-plan-isolation.mjs',
  'package.json must register the todo-plan isolation guard',
);

const captureNeedle = '      actingAgent: getActingAgent(),\n';
assert.ok(main.includes(captureNeedle), 'capture mutation target must exist');
const captureMutation = main.replace(captureNeedle, '');
assert.ok(sourceErrors(captureMutation).length > 0, 'guard must kill removal of the logical-turn snapshot');

const restoreNeedle = `    return active.actingAgent
      ? agentExecContext.run(active.actingAgent, executeForActiveTurn)
      : executeForActiveTurn();`;
assert.ok(main.includes(restoreNeedle), 'restoration mutation target must exist');
const restoreMutation = main.replace(restoreNeedle, '    return executeForActiveTurn();');
assert.ok(sourceErrors(restoreMutation).length > 0, 'guard must kill removal of callback context restoration');

const agentContext = new AsyncLocalStorage();
const lastTodos = new Map([['parent-session', [{ content: 'parent plan', status: 'in_progress' }]]]);
const broadcasts = [];
const observations = [];

const actor = () => agentContext.getStore()?.agentId;
const todoKeyFor = (sid) => {
  const acting = agentContext.getStore();
  return acting ? `${sid}::agent:${acting.agentId}` : sid;
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function mockRunTool(tag, sessionId, plan, delayMs) {
  observations.push({ phase: 'approval', tag, actor: actor() });
  await wait(delayMs);
  observations.push({ phase: 'browser', tag, actor: actor() });
  const acting = agentContext.getStore();
  const key = todoKeyFor(sessionId);
  lastTodos.set(key, plan);
  if (!acting) broadcasts.push(sessionId);
  return `stored:${key}`;
}

async function mockDelivery(tag) {
  await Promise.resolve();
  observations.push({ phase: 'side-effect', tag, actor: actor() });
}

async function dispatchDynamicCallback(activeTurn, tag, sessionId, plan, delayMs) {
  const executeForActiveTurn = async () => {
    const result = await mockRunTool(tag, sessionId, plan, delayMs);
    await mockDelivery(tag);
    return result;
  };
  return activeTurn.actingAgent
    ? agentContext.run(activeTurn.actingAgent, executeForActiveTurn)
    : executeForActiveTurn();
}

const captureTurn = (actingAgent) => actingAgent
  ? agentContext.run(actingAgent, () => ({ actingAgent: agentContext.getStore() }))
  : { actingAgent: agentContext.getStore() };
const workerA = captureTurn({ agentId: 'worker-A', parentSessionId: 'parent-session' });
const workerB = captureTurn({ agentId: 'worker-B', parentSessionId: 'parent-session' });
const mainTurn = captureTurn(undefined);

const [resultA, resultB, resultMain] = await Promise.all([
  dispatchDynamicCallback(workerA, 'worker-A', 'parent-session', [{ content: 'A plan', status: 'in_progress' }], 12),
  dispatchDynamicCallback(workerB, 'worker-B', 'parent-session', [{ content: 'B plan', status: 'in_progress' }], 1),
  dispatchDynamicCallback(mainTurn, 'main', 'main-session', [{ content: 'main plan', status: 'in_progress' }], 6),
]);

assert.equal(resultA, 'stored:parent-session::agent:worker-A');
assert.equal(resultB, 'stored:parent-session::agent:worker-B');
assert.equal(resultMain, 'stored:main-session');
assert.deepEqual(lastTodos.get('parent-session'), [{ content: 'parent plan', status: 'in_progress' }], 'workers must not overwrite the parent plan');
assert.deepEqual(lastTodos.get('parent-session::agent:worker-A'), [{ content: 'A plan', status: 'in_progress' }]);
assert.deepEqual(lastTodos.get('parent-session::agent:worker-B'), [{ content: 'B plan', status: 'in_progress' }]);
assert.deepEqual(broadcasts, ['main-session'], 'workers must never enter the main todo broadcast branch');
for (const phase of ['approval', 'browser', 'side-effect']) {
  assert.equal(observations.find((entry) => entry.phase === phase && entry.tag === 'worker-A')?.actor, 'worker-A', `worker A ${phase} attribution crossed contexts`);
  assert.equal(observations.find((entry) => entry.phase === phase && entry.tag === 'worker-B')?.actor, 'worker-B', `worker B ${phase} attribution crossed contexts`);
  assert.equal(observations.find((entry) => entry.phase === phase && entry.tag === 'main')?.actor, undefined, `main ${phase} must remain unscoped`);
}

console.log('Codex worker tool context contract OK: source=pass runtime=pass mutations=2/2');
