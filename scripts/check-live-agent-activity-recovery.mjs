#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import tsPackage from 'typescript';
import { bundleImport } from './check-context-conservation.mjs';

const ts = tsPackage.default ?? tsPackage;
const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
};

const source = {
  receipt: read('electron/agentFailureReceipt.ts'),
  payload: read('electron/resumedTurnPayload.ts'),
  types: read('src/types.ts'),
  preload: read('electron/preload.ts'),
  main: read('electron/main.ts'),
  motion: read('src/components/motion/motionState.ts'),
  toolBlock: read('src/components/chat/ToolCallBlock.tsx'),
  renderer: read('src/lib/resumedTurnFailure.ts'),
  masker: read('src/lib/secretMask.ts'),
  broker: read('electron/tools/appDiagnostics.ts'),
  fabric: read('electron/contextFabricRuntime.ts'),
  settlement: read('electron/contextFabricSettlement.ts'),
};

function contractFailures(s) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(s.receipt.length > 0, 'missing electron/agentFailureReceipt.ts');
  need(s.payload.length > 0, 'missing pure electron/resumedTurnPayload.ts builder');
  need(s.renderer.length > 0, 'missing pure renderer failure formatter');
  need(/export interface AgentFailureReceipt|export type AgentFailureReceipt/.test(s.types), 'missing AgentFailureReceipt renderer contract');
  need(/error\?:\s*AgentFailureReceipt/.test(s.types), 'ResumedTurnEvent.error is not structured');
  need(/error\?:\s*AgentFailureReceipt/.test(s.preload), 'preload resumed-turn error is not structured');
  need(/export function normalizeAgentFailure/.test(s.receipt), 'missing normalizeAgentFailure export');
  need(/export function buildResumedTurnPayload/.test(s.payload), 'missing buildResumedTurnPayload export');
  need(/buildResumedTurnPayload\(/.test(s.main), 'main does not use pure resumed-turn payload builder');
  need(/formatResumedTurnFailure\(/.test(s.main + s.renderer + read('src/App.tsx')), 'renderer does not consume structured failure receipt');
  for (const field of ['incidentId', 'kind', 'code', 'message', 'retryable', 'sessionId', 'requestId', 'phase', 'bootId', 'at']) {
    need(new RegExp(`\\b${field}\\b`).test(s.receipt), `failure receipt omits ${field}`);
  }
  for (const kind of ['provider', 'host', 'operator', 'diagnostic']) {
    need(s.receipt.includes(`'${kind}'`) || s.receipt.includes(`"${kind}"`), `failure classifier omits ${kind}`);
  }
  need(/transportOutcome/.test(s.motion) && /diagnosticHealth/.test(s.motion), 'Activity lacks orthogonal execution and diagnostic health');
  need(/unhealthy diagnostic|diagnostic found|diagnostic health/i.test(s.toolBlock + s.motion), 'unhealthy diagnostic has no explicit UI');
  need(/export (?:interface|type) ContextFabricAckReceipt/.test(s.fabric), 'Context Fabric ACK has no typed receipt');
  need(/accepted_unsettled/.test(s.fabric) && /retrySafe/.test(s.fabric) && /deliveryId/.test(s.fabric), 'typed ACK omits accepted_unsettled identity or retry safety');
  need(/acknowledgeProviderViewReceipt[\s\S]{0,180}Promise<ContextFabricAckReceipt>/.test(s.fabric), 'typed acknowledgeProviderViewReceipt is missing');
  need(/AcceptedUnsettledDeliveryGate/.test(s.settlement + s.main), 'accepted_unsettled has no durable delivery gate');
  need(/accepted_unsettled[\s\S]{0,1600}quarantin/i.test(s.settlement + s.main), 'accepted_unsettled is not durably quarantined');
  need(/retrySafe:\s*false/.test(s.fabric + s.settlement + s.main), 'accepted_unsettled is not marked retrySafe:false');
  for (const family of ['github_pat_', 'gh[pousr]', 'xox', 'AKIA', 'ASIA', 'xai-']) {
    need(new RegExp(family).test(s.masker), `shared secret masker omits ${family}`);
  }
  need(/maskSecrets/.test(s.receipt) && /maskSecrets/.test(s.broker ?? ''), 'failure and diagnostic paths do not share one masker');
  need(/terminalCheckpointFlights/.test(s.main) && /terminalCheckpointCommitted/.test(s.main), 'terminal finalizer has no pending-append join and durable-append ownership');
  return failures;
}

for (const [name, mutate] of [
  ['drop-payload-builder', (s) => ({ ...s, payload: '' })],
  ['restore-string-error', (s) => ({ ...s, types: s.types.replace(/error\?:\s*AgentFailureReceipt/, 'error?: string') })],
  ['drop-preload-type', (s) => ({ ...s, preload: s.preload.replace(/error\?:\s*AgentFailureReceipt/, 'error?: string') })],
  ['collapse-health', (s) => ({ ...s, motion: s.motion.replaceAll('diagnosticHealth', 'transportOutcome') })],
  ['drop-retry-safety', (s) => ({ ...s, fabric: s.fabric.replaceAll('retrySafe', 'unsafe') })],
]) {
  const ideal = {
    ...source,
    receipt: `export function normalizeAgentFailure(){ maskSecrets() }; incidentId kind code message retryable sessionId requestId phase bootId at 'provider' 'host' 'operator' 'diagnostic'`,
    payload: `export function buildResumedTurnPayload(){}`,
    types: `export interface AgentFailureReceipt{}; export interface ResumedTurnEvent { error?: AgentFailureReceipt }`,
    preload: `type AgentFailureReceipt={}; const cb=(x:{error?: AgentFailureReceipt})=>x`,
    main: `const terminalCheckpointFlights=new Map(); const terminalCheckpointCommitted=new Set(); buildResumedTurnPayload(); formatResumedTurnFailure(); if (ack.status === 'accepted_unsettled') { quarantine(ack.deliveryId); return { retrySafe: false }; }`,
    motion: `const transportOutcome='success'; const diagnosticHealth='error'; const label='diagnostic health';`,
    toolBlock: `const label='Unhealthy diagnostic found';`,
    renderer: `export function formatResumedTurnFailure(){}`,
    fabric: `export interface ContextFabricAckReceipt { status:'accepted_unsettled'; retrySafe:boolean; deliveryId:string } async function acknowledgeProviderViewReceipt():Promise<ContextFabricAckReceipt>{return {} as any}`,
    settlement: `export class AcceptedUnsettledDeliveryGate { quarantine(){ return 'accepted_unsettled' } }`,
    masker: `github_pat_ ghp gho ghu ghs ghr xox AKIA ASIA xai-`,
    broker: `maskSecrets()`,
  };
  assert.equal(contractFailures(ideal).length, 0, 'oracle ideal fixture must pass');
  assert.ok(contractFailures(mutate(structuredClone(ideal))).length > 0, `oracle mutant survived: ${name}`);
}

const staticFailures = contractFailures(source);
if (staticFailures.length) {
  console.error(`check-live-agent-activity-recovery: FAIL (${staticFailures.length})`);
  for (const failure of staticFailures) console.error(`- ${failure}`);
  process.exit(1);
}

const loaded = [];
try {
  const receipt = await bundleImport('electron/agentFailureReceipt.ts'); loaded.push(receipt);
  const payload = await bundleImport('electron/resumedTurnPayload.ts'); loaded.push(payload);
  const renderer = await bundleImport('src/lib/resumedTurnFailure.ts'); loaded.push(renderer);
  const motion = await bundleImport('src/components/motion/motionState.ts'); loaded.push(motion);

  const secret = 'sk-ant-abcdefghijklmnopqrstuvwxyz';
  const circular = { message: 'circular host failure', code: 'EHOST', retryable: false };
  circular.self = circular;
  const cases = [
    { name: 'Error', value: Object.assign(new Error('provider timeout'), { code: 'ETIMEDOUT', retryable: true }), kind: 'provider', code: 'ETIMEDOUT', retryable: true },
    { name: 'string', value: 'operator cancelled the turn', kind: 'operator', code: 'operator-stop', retryable: false },
    { name: 'circular', value: circular, kind: 'host', code: 'EHOST', retryable: false },
    { name: 'cause', value: new Error('outer failure', { cause: Object.assign(new Error('inner reset'), { code: 'ECONNRESET' }) }), kind: 'host', code: 'host-error', retryable: false },
    { name: 'oversize', value: new Error(`host ${'x'.repeat(20_000)}`), kind: 'host', code: 'host-error', retryable: false },
    { name: 'secret', value: Object.assign(new Error(`provider rejected ${secret}`), { code: 'EAUTH' }), kind: 'provider', code: 'EAUTH', retryable: false },
  ];
  for (const row of cases) {
    const event = payload.module.buildResumedTurnPayload({
      sessionId: 'session-exact', requestId: 'request-exact', phase: 'error',
      data: { error: row.value }, bootId: 'boot-exact', at: 1_786_478_400_000,
    });
    const wire = JSON.stringify(event);
    assert.ok(Buffer.byteLength(wire, 'utf8') <= 8 * 1024, `${row.name}: wire receipt must be bounded`);
    assert.ok(!wire.includes(secret), `${row.name}: wire receipt must redact secrets`);
    const roundTrip = JSON.parse(wire);
    assert.equal(roundTrip.error.kind, row.kind, `${row.name}: exact kind`);
    assert.equal(roundTrip.error.code, row.code, `${row.name}: exact code`);
    assert.equal(roundTrip.error.retryable, row.retryable, `${row.name}: exact retryability`);
    assert.deepEqual([roundTrip.error.sessionId, roundTrip.error.requestId, roundTrip.error.bootId], ['session-exact', 'request-exact', 'boot-exact']);
    const shown = renderer.module.formatResumedTurnFailure(roundTrip.error);
    assert.ok(shown.includes(roundTrip.error.message), `${row.name}: renderer preserves exact normalized message`);
    assert.notEqual(shown.trim(), '{}', `${row.name}: renderer never shows empty object`);
  }
  const secretFamilies = [
    'ghp_123456789012345678901234567890123456',
    `github_pat_${'A'.repeat(60)}`,
    'gho_123456789012345678901234567890123456',
    'ghu_123456789012345678901234567890123456',
    'ghs_123456789012345678901234567890123456',
    'ghr_123456789012345678901234567890123456',
    'xoxb-1234567890-abcdefghijklmnop',
    'AKIA1234567890ABCDEF',
    'ASIA1234567890ABCDEF',
    `aws_secret_access_key=${'a'.repeat(40)}`,
    'Bearer abcdefghijklmnopqrstuvwxyz012345',
    'xai-abcdefghijklmnopqrstuvwxyz',
  ];
  const nested = new Error('outer host failure', { cause: { message: `nested ${secretFamilies.join(' ')}`, cause: new Error(secretFamilies[0]) } });
  const nestedEvent = payload.module.buildResumedTurnPayload({ sessionId: 'session-secret', requestId: 'request-secret', phase: 'error', data: { error: nested }, bootId: 'boot-secret', at: 1_786_478_400_001 });
  const nestedWire = JSON.stringify(nestedEvent);
  for (const raw of secretFamilies) assert.ok(!nestedWire.includes(raw), `shared masker leaked ${raw.slice(0, 12)}`);
  assert.ok(Buffer.byteLength(nestedWire, 'utf8') <= 8 * 1024, 'nested secret receipt remains bounded');

  const healthy = motion.module.classifyToolOutcome({ name: 'read_file', result: '{"ok":true}' });
  assert.deepEqual(healthy, { transportOutcome: 'success', diagnosticHealth: 'unknown' });
  const normalFailure = motion.module.classifyToolOutcome({ name: 'file_read', result: '{"ok":false,"error":"denied"}' });
  assert.equal(normalFailure.transportOutcome, 'failure', 'normal ok:false remains an execution failure');
  const doctor = motion.module.classifyToolOutcome({
    name: 'app_doctor',
    result: '<UNTRUSTED_TOOL_OUTPUT>\n{"ok":false,"worstSeverity":"error","counts":{"error":5}}\n</UNTRUSTED_TOOL_OUTPUT>',
  });
  assert.deepEqual(doctor, { transportOutcome: 'success', diagnosticHealth: 'error' }, 'app_doctor success and unhealthy state stay orthogonal');
  assert.match(motion.module.toolOutcomePresentation({ name: 'app_doctor', result: '{"ok":false,"worstSeverity":"error"}' }).label, /diagnostic/i);

  const lifecycle = await bundleImport('electron/turnTerminal.ts'); loaded.push(lifecycle);
  lifecycle.module.resetTurnTerminalRuntimeState();
  lifecycle.module.setTruthfulTerminalEnabled(true);
  const fnSource = extractFunction(source.main, 'finalizeTurnCheckpoint');
  assert.ok(fnSource, 'finalizeTurnCheckpoint must remain a top-level function');
  const checkpoints = [];
  const errors = [];
  const context = {
    __finalize: lifecycle.module.finalizeTurn,
    __truthful: lifecycle.module.isTruthfulTerminalEnabled,
    __projection: lifecycle.module.checkpointStatusFor,
    __appendPlan: [true],
    __append: async (_sessionId, row) => { checkpoints.push(row); await new Promise((resolve) => setImmediate(resolve)); return context.__appendPlan.length ? context.__appendPlan.shift() : true; },
    __error: (row) => errors.push(row),
  };
  vm.createContext(context);
  const wrapped = `
const finalizeTurn = (...a:any[]) => globalThis.__finalize(...a);
const isTruthfulTerminalEnabled = () => globalThis.__truthful();
const checkpointStatusFor = (...a:any[]) => globalThis.__projection(...a);
const contextFabricRuntime = { appendAssistantCheckpoint: (...a:any[]) => globalThis.__append(...a) };
const recordAppError = (...a:any[]) => globalThis.__error(...a);
const terminalCheckpointFlights = new Map<string, Promise<boolean>>();
const terminalCheckpointCommitted = new Set<string>();
${fnSource}
globalThis.__run = finalizeTurnCheckpoint;`;
  const output = ts.transpileModule(wrapped, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
  vm.runInContext(output, context, { timeout: 1_000 });
  const terminalInput = { requestId: 'concurrent-request', provider: 'openai', model: 'gpt-5.6-sol', signal: { stopReason: 'end_turn', text: 'one answer' }, text: 'one answer' };
  await Promise.all([
    context.__run('session', { ...terminalInput, owner: 'chat-turn' }),
    context.__run('session', { ...terminalInput, owner: 'codex-bridge' }),
  ]);
  assert.equal(checkpoints.length, 1, 'concurrent chat and Codex callers append one terminal checkpoint');
  assert.equal(lifecycle.module.listTerminals('concurrent-request').length, 1, 'one terminal receipt exists');
  assert.equal(errors.length, 0, 'equivalent concurrent owners create no conflict');

  lifecycle.module.resetTurnTerminalRuntimeState();
  terminalCheckpointReset(context);
  checkpoints.length = 0;
  context.__appendPlan = [false, true];
  const retryInput = { ...terminalInput, requestId: 'append-retry-request' };
  assert.equal(await context.__run('session', { ...retryInput, owner: 'chat-turn' }), false, 'failed durable append stays false');
  assert.equal(await context.__run('session', { ...retryInput, owner: 'codex-bridge' }), true, 'equivalent retry joins or retries durable append');
  assert.equal(checkpoints.length, 2, 'append=false does not turn equivalent retry into a false success');
  assert.equal(lifecycle.module.listTerminals('append-retry-request').length, 1, 'append retry keeps one terminal receipt');

  console.log(`check-live-agent-activity-recovery: PASS (${cases.length} failure shapes, Activity semantics, concurrent finalizer, 5 mutants killed)`);
} finally {
  for (const item of loaded.reverse()) await item.dispose?.();
}

function terminalCheckpointReset(context) {
  vm.runInContext('terminalCheckpointFlights.clear(); terminalCheckpointCommitted.clear();', context);
}

function extractFunction(text, name) {
  const file = ts.createSourceFile('main.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declaration = file.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === name);
  return declaration ? declaration.getText(file) : '';
}
