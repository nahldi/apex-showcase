import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const sharedTypes = fs.readFileSync('src/types.ts', 'utf8').replace(/\r\n/g, '\n');

function extractNode(source, kind, name) {
  const ast = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found;
  const visit = (node) => {
    if (kind(node) && node.name?.getText(ast) === name) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(found, `${name} must exist`);
  return found.getText(ast);
}

const rolloverSource = extractNode(main, ts.isFunctionDeclaration, 'codexActiveSkillRolloverNeeded');
const ensureSource = extractNode(main, ts.isMethodDeclaration, 'ensureThread')
  .replace(/^private async ensureThread/, 'async function ensureThread');
const compiled = ts.transpileModule(
  `${rolloverSource}\n${ensureSource}\nthis.rollover = codexActiveSkillRolloverNeeded; this.ensureThread = ensureThread;`,
  { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } },
).outputText;

const context = {
  console,
  CODEX_INPUT_SANITIZE_EPOCH: 2,
  OPENAI_HOST_BEHAVIOR_EPOCH: 2,
  agentBehaviorEpochMismatch: () => false,
  offeredToolAliasesFromPersisted: () => new Map(),
  fingerprintForDynamicToolBindings: () => 'tools-v1',
};
vm.createContext(context);
vm.runInContext(compiled, context);

assert.equal(context.rollover(undefined, ''), true,
  'legacy thread must roll once even when current is empty because it may retain a removed skill');
assert.equal(context.rollover(undefined, 'skills-v1'), true, 'legacy thread must roll when active skills now exist');
assert.equal(context.rollover('skills-v1', 'skills-v1'), false, 'unchanged active skill set must resume');
assert.equal(context.rollover('skills-v1', 'skills-v2'), true, 'changed body/mode/mtime fingerprint must roll');
assert.equal(context.rollover('skills-v1', ''), true, 'removing the active skill set must roll');
assert.equal(context.rollover('', ''), false, 'persisted empty baseline must prevent repeat rollover');

function bridgeWithCalls() {
  const calls = [];
  return {
    calls,
    loadedThreads: new Set(),
    codexThreadMissesLocalProviderTurns: () => false,
    codexThreadCatalogChanged: () => false,
    permissionConfig: () => ({ approvalPolicy: 'never', approvalsReviewer: 'none', sandbox: 'workspace-write' }),
    cwdForPayload: (payload) => payload.cwd || 'C:/workspace',
    dynamicToolCatalogForPayload: () => ({ tools: [], apexNameByOfferedName: new Map() }),
    rollbackThread: async () => ({ ok: false }),
    unarchiveThread: async () => ({ supported: false, ok: false }),
    request: async (method, params) => {
      calls.push({ method, params });
      if (method === 'thread/resume') return { thread: { id: params.threadId } };
      if (method === 'thread/start') return { thread: { id: 'thread-new' } };
      throw new Error(`unexpected method ${method}`);
    },
  };
}

const skillBlock = (version) => `<skill name="always-one" origin="user" mode="always" mtime="${version}" auto_activated="true">\nBODY_${version}\n</skill>`;
const baseState = {
  mode: 'codex-app-server',
  codexThreadId: 'thread-old',
  toolCatalogFingerprint: 'tools-v1',
  inputSanitizeEpoch: 2,
  hostBehaviorEpoch: 2,
  offeredToolAliases: {},
};
const basePayload = {
  model: 'gpt-5.6-sol',
  requestId: 'request-1',
  sessionId: 'session-1',
  cwd: 'C:/workspace',
  messages: [],
  persistThread: true,
  system: `HOST\n${skillBlock(1)}`,
  activeSkillFingerprint: 'skills-v1',
};

const freshBridge = bridgeWithCalls();
const freshLease = await context.ensureThread.call(freshBridge, basePayload);
assert.equal(freshLease.startedNew, true, 'fresh Codex payload must start a thread');
assert.equal(freshBridge.calls[0].method, 'thread/start');
assert.equal(String(freshBridge.calls[0].params.developerInstructions).split('BODY_1').length - 1, 1,
  'fresh thread developerInstructions must contain the active body exactly once');

const resumeBridge = bridgeWithCalls();
const resumeLease = await context.ensureThread.call(resumeBridge, {
  ...basePayload,
  providerState: { openai: { ...baseState, activeSkillFingerprint: 'skills-v1' } },
});
assert.equal(resumeLease.startedNew, false, 'unchanged active skills must resume the existing thread');
assert.deepEqual(resumeBridge.calls.map((call) => call.method), ['thread/resume'],
  'unchanged active skills must not duplicate context through a replacement thread');

const changedBridge = bridgeWithCalls();
const changedSystem = `HOST\n${skillBlock(2)}`;
const changedLease = await context.ensureThread.call(changedBridge, {
  ...basePayload,
  system: changedSystem,
  activeSkillFingerprint: 'skills-v2',
  providerState: { openai: { ...baseState, activeSkillFingerprint: 'skills-v1' } },
});
assert.equal(changedLease.startedNew, true, 'changed active skills must force a linked rollover');
assert.deepEqual(changedBridge.calls.map((call) => call.method), ['thread/start']);
assert.equal(changedBridge.calls[0].params.parentThreadId, 'thread-old', 'replacement must preserve Codex lineage');
assert.equal(String(changedBridge.calls[0].params.developerInstructions).split('BODY_2').length - 1, 1,
  'replacement developerInstructions must contain the changed body exactly once');

const legacyEmptyBridge = bridgeWithCalls();
const legacyEmptyLease = await context.ensureThread.call(legacyEmptyBridge, {
  ...basePayload,
  system: 'HOST',
  activeSkillFingerprint: '',
  providerState: { openai: { ...baseState, activeSkillFingerprint: undefined } },
});
assert.equal(legacyEmptyLease.startedNew, true, 'legacy baseline plus current empty set must roll once');
assert.deepEqual(legacyEmptyBridge.calls.map((call) => call.method), ['thread/start']);
assert.equal(legacyEmptyLease.activeSkillFingerprint, '', 'replacement lease must persist the empty baseline');

assert.match(main, /activeSkillFingerprint:\s*active\.activeSkillFingerprint/,
  'provider_state must persist the exact active-skill baseline captured by the lease');
assert.match(main, /activeSkillFingerprint:\s*threadLease\.activeSkillFingerprint/,
  'active turn must retain the lease-bound active-skill baseline');
assert.match(main, /activeSkillFingerprint:\s*skillFingerprint/,
  'fresh and resumed leases must expose their active-skill baseline');
const openAiState = sharedTypes.match(/export interface OpenAIProviderState\s*\{([\s\S]*?)\n\}/)?.[1] || '';
assert.match(openAiState, /activeSkillFingerprint\?: string/,
  'renderer provider-state contract must retain the active-skill rollover baseline');
assert.match(openAiState, /hostBehaviorEpoch\?: number/,
  'renderer provider-state contract must retain the host behavior epoch');

console.log('codex skill rollover guard: OK');
