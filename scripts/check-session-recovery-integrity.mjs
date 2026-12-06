#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  bundleImport,
  completeIdentity,
  loadFabric,
  loadRuntime,
  openFabric,
  userIntentInput,
} from './check-context-conservation.mjs';
import { runLivePermissionEpochRaceMatrix } from './check-live-permission-epoch.mjs';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const mainSource = fs.readFileSync(mainPath, 'utf8');
const failures = [];
let checks = 0;
let mutationsKilled = 0;

async function check(name, probe) {
  checks += 1;
  try {
    await probe();
    console.log(`PASS ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    failures.push({ name, detail });
    console.error(`FAIL ${name}: ${detail}`);
  }
}

function parse(source, fileName = 'fixture.ts') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const syntactic = file.parseDiagnostics.filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(syntactic.length, 0, `${fileName} must parse without TypeScript diagnostics`);
  return file;
}

function findNode(source, predicate, fileName = 'fixture.ts') {
  const file = parse(source, fileName);
  let found;
  const visit = (node) => {
    if (!found && predicate(node, file)) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(file);
  assert.ok(found, `${fileName}: required production syntax node not found`);
  return { file, node: found };
}

async function compileModule(source, label) {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  const diagnosticText = errors.map((item) => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join(' | ');
  assert.equal(errors.length, 0, `${label} must compile without TypeScript diagnostics${diagnosticText ? `: ${diagnosticText}` : ''}`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${Date.now()}-${Math.random()}`);
}

async function loadApprovalResolver(source) {
  const { file, node } = findNode(
    source,
    (candidate, document) => ts.isMethodDeclaration(candidate)
      && candidate.name?.getText(document) === 'activeForApproval',
    'electron/main.ts',
  );
  const body = node.body.getText(file);
  const liveOwner = findNode(
    source,
    (candidate, document) => ts.isMethodDeclaration(candidate)
      && candidate.name?.getText(document) === 'activeTurnIsCurrent',
    'electron/main.ts',
  );
  const liveOwnerBody = liveOwner.node.body.getText(liveOwner.file);
  return compileModule(`
    import path from 'node:path';
    const fileUriToFsPath = (value: string) => value;
    const readSessionWorkspaceDir = (_sessionId: string) => '';
    export function activeTurnIsCurrent(active: any) ${liveOwnerBody}
    export function activeForApproval(params: any) ${body}
  `, 'active-for-approval');
}

function approvalContext(mod, direct, activeByRequest) {
  const context = {
    activeFor: () => direct,
    activeByRequest,
    activeTurnIsCurrent(active) {
      return mod.activeTurnIsCurrent.call(context, active);
    },
  };
  return context;
}

function makeActive(overrides = {}) {
  const ac = new AbortController();
  const active = {
    requestId: 'request-a',
    threadId: 'thread-a',
    turnId: 'turn-a',
    done: false,
    ac,
    inFlightToolLiveness: new Map(),
    payload: { sessionId: 'session-a' },
    emit() {},
    ...overrides,
  };
  return active;
}

async function approvalSnapshot(source, active = makeActive()) {
  const { file, node } = findNode(
    source,
    (candidate, document) => ts.isCallExpression(candidate)
      && ts.isPropertyAccessExpression(candidate.expression)
      && candidate.expression.name.text === 'set'
      && candidate.expression.expression.getText(document) === 'this.pendingCodexApprovalWaits'
      && candidate.arguments[0]?.getText(document) === 'waitKey'
      && ts.isObjectLiteralExpression(candidate.arguments[1]),
    'electron/main.ts',
  );
  const objectText = node.arguments[1].getText(file);
  const mod = await compileModule(`
    export function makeApprovalSnapshot(input: any) {
      const { itemId, method, forceDeny, sessionId, permissionMode, approvalEpoch, active } = input;
      const initialAuthority = { sessionId, mode: permissionMode, epoch: approvalEpoch };
      const approvalServerGeneration = 4;
      return ${objectText};
    }
  `, 'approval-snapshot');
  return mod.makeApprovalSnapshot({
    itemId: 'item-a', method: 'item/commandExecution/requestApproval', forceDeny() {},
    sessionId: 'session-a', permissionMode: 'default', approvalEpoch: 7, active,
  });
}

async function loadForcedDenialFactory(source) {
  const { file, node } = findNode(
    source,
    (candidate) => ts.isVariableDeclaration(candidate)
      && ts.isIdentifier(candidate.name)
      && candidate.name.text === 'forcedDenialSignal'
      && candidate.initializer,
    'electron/main.ts',
  );
  return compileModule(`
    type ApprovalOutcome = { decision: 'accept' | 'decline'; reason: string; timedOut: boolean; basis?: string };
    function encodeCodexDenial(input: { basis: string; reason: string; operatorDecisionObserved?: boolean }): string {
      const observed = input.basis === 'operator-deny' && input.operatorDecisionObserved === true;
      return '[apex-codex-denial:' + input.basis + ':' + (observed ? 'observed' : 'unobserved') + '] ' + String(input.reason || 'approval declined');
    }
    export function makeForcedDenial() {
      let aborts = 0;
      const approvalAc = { signal: { aborted: false }, abort() { aborts += 1; this.signal.aborted = true; } };
      let forceDeny!: (reason: string) => void;
      const forcedDenial = ${node.initializer.getText(file)};
      return { forceDeny, forcedDenial, getAborts: () => aborts };
    }
  `, 'forced-denial-factory');
}

function visitWithin(node, predicate) {
  let found;
  const visit = (candidate) => {
    if (!found && predicate(candidate)) found = candidate;
    if (!found) ts.forEachChild(candidate, visit);
  };
  visit(node);
  return found;
}

function methodRegion(source, methodName) {
  return findNode(
    source,
    (candidate, document) => ts.isMethodDeclaration(candidate)
      && candidate.name?.getText(document) === methodName,
    'electron/main.ts',
  );
}

function terminalRegion(source, event) {
  if (event === 'recovery') {
    const owner = methodRegion(source, 'markActiveTurnsRecovering');
    return { file: owner.file, node: owner.node.body };
  }
  const owner = methodRegion(source, event === 'finally' || event === 'abort' ? 'runChatTurn' : 'onNotification');
  if (event === 'abort') {
    const node = visitWithin(owner.node, (candidate) => ts.isVariableDeclaration(candidate)
      && ts.isIdentifier(candidate.name)
      && candidate.name.text === 'abortHandler'
      && candidate.initializer
      && ts.isArrowFunction(candidate.initializer));
    assert.ok(node, 'electron/main.ts: abortHandler production branch not found');
    return { file: owner.file, node: node.initializer.body };
  }
  if (event === 'finally') {
    const node = visitWithin(owner.node, (candidate) => ts.isTryStatement(candidate)
      && candidate.finallyBlock
      && candidate.finallyBlock.getText(owner.file).includes('this.activeByRequest.delete(payload.requestId)'));
    assert.ok(node, 'electron/main.ts: runChatTurn owner-cleanup finally not found');
    return { file: owner.file, node: node.finallyBlock };
  }
  const expression = event === 'completed' ? "method === 'turn/completed'" : "method === 'error'";
  const node = visitWithin(owner.node, (candidate) => ts.isIfStatement(candidate)
    && candidate.expression.getText(owner.file) === expression);
  assert.ok(node, `electron/main.ts: ${event} production branch not found`);
  return { file: owner.file, node: node.thenStatement };
}

async function loadTerminalRunner(source, event) {
  const region = terminalRegion(source, event);
  const body = region.node.getText(region.file);
  const prefix = event === 'abort'
    ? 'const threadId = active.threadId;'
    : event === 'finally'
      ? 'const ac = active.ac; const payload = active.payload; const threadId = active.threadId; const abortHandler = () => undefined;'
      : '';
  return compileModule(`
    const terminalizeNativeCompactionsForTurn = (..._args: any[]) => undefined;
    const codexTurnCompletionError = (params: any) => params?.turnError || null;
    const markOwnedEphemeralCodexThreadTerminal = (..._args: any[]) => true;
    const ackOwnedEphemeralCodexThreadDeleted = (..._args: any[]) => true;
    const apexCodexHomeForSpawn = () => 'fixture-codex-home';
    export async function run(active: any, params: any = {}, reason = 'bridge recovery') {
      ${prefix}
      ${body}
    }
  `, `approval-terminal-${event}`);
}

function terminalContext(active) {
  let forced = 0;
  return {
    activeByRequest: new Map([[active.requestId, active]]),
    activeByThread: new Map([[active.threadId, active]]),
    activeByTurn: new Map([[active.turnId, active]]),
    forceDenyCodexApprovalWaitsForOwner(owner) { if (owner === active) forced += 1; },
    clearAllCodexToolLiveness() {},
    emitProviderState() {},
    emitReconnectingState() {},
    request: () => Promise.resolve(),
    bridgeIsReady: () => false,
    rawRequest: () => Promise.resolve(),
    loadedThreads: new Set([active.threadId]),
    getForced: () => forced,
    serverGeneration: 1,
  };
}

function mutateTerminalOwnerDeny(source, event) {
  const region = terminalRegion(source, event);
  const call = visitWithin(region.node, (candidate) => ts.isExpressionStatement(candidate)
    && ts.isCallExpression(candidate.expression)
    && ts.isPropertyAccessExpression(candidate.expression.expression)
    && candidate.expression.expression.name.text === 'forceDenyCodexApprovalWaitsForOwner');
  assert.ok(call, `${event}: owner terminal force-deny call not found for mutation`);
  const mutant = `${source.slice(0, call.getStart(region.file))}void active;${source.slice(call.getEnd())}`;
  parse(mutant, `approval-terminal-${event}-mutant.ts`);
  return mutant;
}

async function runTerminalEvent(source, event) {
  const active = makeActive();
  const context = terminalContext(active);
  const runner = await loadTerminalRunner(source, event);
  await runner.run.call(context, active, {}, 'bridge recovery');
  return context.getForced();
}

async function loadToolOnlyApprovalCleanup(source) {
  const owner = methodRegion(source, 'failCodexToolOnly');
  const cleanup = visitWithin(owner.node, (candidate) => {
    if (ts.isForOfStatement(candidate)) {
      return candidate.expression.getText(owner.file) === 'this.pendingCodexApprovalWaits.values()'
        && candidate.statement.getText(owner.file).includes('wait.forceDeny(message)');
    }
    return ts.isExpressionStatement(candidate)
      && ts.isCallExpression(candidate.expression)
      && ts.isPropertyAccessExpression(candidate.expression.expression)
      && candidate.expression.expression.name.text === 'forceDenyCodexApprovalWaitsForOwner';
  });
  assert.ok(cleanup, 'electron/main.ts: tool-only approval cleanup branch not found');
  const matcher = methodRegion(source, 'codexApprovalWaitMatchesOwner');
  const helper = methodRegion(source, 'forceDenyCodexApprovalWaitsForOwner');
  const matcherBody = matcher.node.body.getText(matcher.file);
  const helperBody = helper.node.body.getText(helper.file);
  return compileModule(`
    class Harness {
      pendingCodexApprovalWaits: Map<string, any>;
      constructor(waits: Map<string, any>) { this.pendingCodexApprovalWaits = waits; }
      codexApprovalWaitMatchesOwner(wait: any, active: any, itemId?: string): boolean ${matcherBody}
      forceDenyCodexApprovalWaitsForOwner(active: any, reason: string, itemId?: string): void ${helperBody}
      run(active: any, tool: any, message: string): void { ${cleanup.getText(owner.file)} }
    }
    export function run(active: any, tool: any, message: string, waits: Map<string, any>): void {
      new Harness(waits).run(active, tool, message);
    }
  `, 'tool-only-approval-cleanup');
}

async function runToolOnlyApprovalCollision(source) {
  const mod = await loadToolOnlyApprovalCleanup(source);
  const ownerA = makeActive();
  const ownerB = makeActive({
    requestId: 'request-b', threadId: 'thread-b', turnId: 'turn-b', payload: { sessionId: 'session-b' },
  });
  const calls = [];
  const waitFor = (label, owner) => ({
    itemId: 'same',
    owner,
    ownerRequestId: owner.requestId,
    ownerThreadId: owner.threadId,
    ownerTurnId: owner.turnId,
    ownerSessionId: owner.payload.sessionId,
    forceDeny: () => calls.push(label),
  });
  const waits = new Map([
    ['wait-a', waitFor('a', ownerA)],
    ['wait-b', waitFor('b', ownerB)],
  ]);
  mod.run(ownerA, { id: 'same' }, 'tool stalled', waits);
  return calls;
}

function optionalMethodRegion(source, methodName) {
  const file = parse(source, 'electron/main.ts');
  const node = visitWithin(file, (candidate) => ts.isMethodDeclaration(candidate)
    && candidate.name?.getText(file) === methodName);
  return node ? { file, node } : null;
}

async function loadAwaitingApprovalRenewal(source) {
  const owner = methodRegion(source, 'failCodexToolOnly');
  const awaiting = visitWithin(owner.node, (candidate) => ts.isVariableStatement(candidate)
    && candidate.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name)
      && declaration.name.text === 'awaitingApproval'));
  const scan = visitWithin(owner.node, (candidate) => ts.isIfStatement(candidate)
    && candidate.expression.getText(owner.file) === '!awaitingApproval');
  const renewals = visitWithin(owner.node, (candidate) => ts.isVariableStatement(candidate)
    && candidate.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name)
      && declaration.name.text === 'renewals'));
  const renewal = visitWithin(owner.node, (candidate) => ts.isIfStatement(candidate)
    && candidate.expression.getText(owner.file).includes('CODEX_TOOL_LIVENESS_MAX_RENEWALS'));
  assert.ok(awaiting && scan && renewals && renewal,
    'electron/main.ts: awaiting-approval renewal production branch not found');
  const matcher = optionalMethodRegion(source, 'codexApprovalWaitMatchesOwner');
  const helperMethods = matcher ? `
      codexApprovalWaitMatchesOwner(wait: any, active: any, itemId?: string): boolean ${matcher.node.body.getText(matcher.file)}
  ` : '';
  return compileModule(`
    class Harness {
      pendingCodexApprovalWaits: Map<string, any>;
      scheduled = 0;
      constructor(waits: Map<string, any>) { this.pendingCodexApprovalWaits = waits; }
      ${helperMethods}
      activeTurnIsCurrent(_active: any): boolean { return true; }
      scheduleCodexToolDeadline(_active: any, _id: string): void { this.scheduled += 1; }
      run(active: any, tool: any): any {
        const quietMinutes = 1;
        const liveProcessId = '4242';
        const processAliveOnHost = (_pid: string) => true;
        const CODEX_TOOL_LIVENESS_MAX_RENEWALS = 3;
        const Date = { now: () => 10 };
        const flightLog = (_line: string) => undefined;
        ${awaiting.getText(owner.file)}
        ${scan.getText(owner.file)}
        ${renewals.getText(owner.file)}
        const outcome = (() => { ${renewal.getText(owner.file)} return 'terminated'; })();
        return { outcome, renewed: tool.livenessRenewals === 1 && tool.timeoutRecoveryStartedAt === undefined, scheduled: this.scheduled };
      }
    }
    export function run(active: any, tool: any, waits: Map<string, any>): any {
      return new Harness(waits).run(active, tool);
    }
  `, 'awaiting-approval-renewal');
}

async function runAwaitingApprovalRenewal(source, waitOwner) {
  const mod = await loadAwaitingApprovalRenewal(source);
  const ownerA = makeActive();
  const ownerB = makeActive({
    requestId: 'request-b', threadId: 'thread-b', turnId: 'turn-b', payload: { sessionId: 'session-b' },
  });
  const owner = waitOwner === 'a' ? ownerA : ownerB;
  const tool = {
    id: 'same', name: 'codex_shell', phase: 'tool', livenessRenewals: 0,
    lastProgressAt: 0, timeoutRecoveryStartedAt: 1,
  };
  ownerA.inFlightToolLiveness.set(tool.id, tool);
  const waits = new Map([['wait', {
    itemId: 'same', owner,
    ownerRequestId: owner.requestId,
    ownerThreadId: owner.threadId,
    ownerTurnId: owner.turnId,
    ownerSessionId: owner.payload.sessionId,
    forceDeny() {},
  }]]);
  return mod.run(ownerA, tool, waits);
}

async function loadEmptyTranscriptPredicate(source) {
  const match = source.match(/if\s*\((msgs\.length === 0[^)]*)\)/);
  assert.ok(match, 'electron/main.ts: empty transcript protection condition not found');
  return compileModule(`
    export function shouldSkipEmptyWrite(msgs: unknown[], onDiskBytes: number, ws?: number) {
      return ${match[1]};
    }
  `, 'empty-transcript-predicate');
}

async function loadKimiThinkingFactory(source) {
  const { file, node } = findNode(
    source,
    (candidate, document) => ts.isObjectLiteralExpression(candidate)
      && candidate.properties.some((property) => ts.isPropertyAssignment(property)
        && property.name.getText(document) === 'type'
        && property.initializer.getText(document) === "'thinking'")
      && candidate.properties.some((property) => ts.isPropertyAssignment(property)
        && property.name.getText(document) === 'thinking'
        && property.initializer.getText(document) === 'thinkingAccum'),
    'electron/main.ts',
  );
  return compileModule(`
    export function makeThinking(thinkingAccum: string) { return ${node.getText(file)}; }
  `, 'kimi-thinking-factory');
}

async function loadAnthropicReplayNormalizer(source) {
  const { file, node } = findNode(
    source,
    (candidate) => ts.isFunctionDeclaration(candidate)
      && candidate.name?.text === 'normalizeAnthropicReplayMessages',
    'electron/main.ts',
  );
  return compileModule(`${node.getText(file)}\nexport { normalizeAnthropicReplayMessages };`, 'anthropic-replay-normalizer');
}

function runGuard(script) {
  const result = spawnSync(process.execPath, ['--unhandled-rejections=strict', path.join(root, 'scripts', script)], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  assert.equal(result.status, 0, `${script} exit=${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
}

await check('A4 completed turn cannot own a later approval', async () => {
  const mod = await loadApprovalResolver(mainSource);
  const completed = makeActive({ done: true });
  const context = approvalContext(mod, completed, new Map([[completed.requestId, completed]]));
  assert.equal(mod.activeForApproval.call(context, { turnId: completed.turnId }), null,
    'activeForApproval returned a completed turn as owner');
  if (mainSource.includes('this.activeTurnIsCurrent(direct)')) {
    const mutantSource = mainSource.replace('return !!active && !active.done && ', 'return !!active && ');
    assert.notEqual(mutantSource, mainSource, 'completed-owner mutation anchor not found');
    parse(mutantSource, 'completed-owner-mutant.ts');
    const mutant = await loadApprovalResolver(mutantSource);
    const mutantContext = approvalContext(mutant, completed, new Map([[completed.requestId, completed]]));
    assert.equal(mutant.activeForApproval.call(mutantContext, { turnId: completed.turnId }), completed,
      'completed-owner mutant unexpectedly survived its fixture');
    mutationsKilled += 1;
  }
});

await check('A4 live exact owner remains attributable', async () => {
  const mod = await loadApprovalResolver(mainSource);
  const live = makeActive();
  const context = approvalContext(mod, live, new Map([[live.requestId, live]]));
  assert.equal(mod.activeForApproval.call(context, { turnId: live.turnId }), live);
});

await check('A4 aborted direct owner is rejected and abort mutant is killed', async () => {
  const mod = await loadApprovalResolver(mainSource);
  const aborted = makeActive();
  aborted.ac.abort(new Error('operator aborted'));
  const context = approvalContext(mod, aborted, new Map([[aborted.requestId, aborted]]));
  assert.equal(mod.activeForApproval.call(context, { turnId: aborted.turnId }), null,
    'activeForApproval returned an aborted direct owner');
  const mutantSource = mainSource.replace('!active.ac.signal.aborted && ', '');
  parse(mutantSource, 'aborted-owner-mutant.ts');
  const mutant = await loadApprovalResolver(mutantSource);
  const mutantContext = approvalContext(mutant, aborted, new Map([[aborted.requestId, aborted]]));
  assert.equal(mutant.activeForApproval.call(mutantContext, { turnId: aborted.turnId }), aborted,
    'aborted-owner mutant unexpectedly survived its fixture');
  mutationsKilled += 1;
});

await check('A4 stale request-map direct owner is rejected and identity mutant is killed', async () => {
  const mod = await loadApprovalResolver(mainSource);
  const stale = makeActive();
  const replacement = makeActive({ requestId: stale.requestId, turnId: 'turn-replacement' });
  const context = approvalContext(mod, stale, new Map([[stale.requestId, replacement]]));
  assert.equal(mod.activeForApproval.call(context, { turnId: stale.turnId }), null,
    'activeForApproval returned a direct owner no longer mapped by request identity');
  const mutantSource = mainSource.replace(' && this.activeByRequest.get(active.requestId) === active', '');
  parse(mutantSource, 'request-identity-owner-mutant.ts');
  const mutant = await loadApprovalResolver(mutantSource);
  const mutantContext = approvalContext(mutant, stale, new Map([[stale.requestId, replacement]]));
  assert.equal(mutant.activeForApproval.call(mutantContext, { turnId: stale.turnId }), stale,
    'request-identity mutant unexpectedly survived its fixture');
  mutationsKilled += 1;
});

await check('A4 explicit stale ids fail closed without sole-live fallback borrowing', async () => {
  const mod = await loadApprovalResolver(mainSource);
  const stale = makeActive({ done: true, requestId: 'request-stale', turnId: 'turn-stale', threadId: 'thread-stale' });
  const unrelated = makeActive({ requestId: 'request-live', turnId: 'turn-live', threadId: 'thread-live' });
  const context = approvalContext(mod, stale, new Map([[unrelated.requestId, unrelated]]));
  for (const params of [{ turnId: stale.turnId }, { threadId: stale.threadId }]) {
    assert.equal(mod.activeForApproval.call(context, params), null,
      'explicit stale owner id borrowed the unrelated sole-live turn');
  }
  const idlessContext = approvalContext(mod, null, new Map([[unrelated.requestId, unrelated]]));
  assert.equal(mod.activeForApproval.call(idlessContext, {}), unrelated,
    'legitimate idless sole-live fallback stopped working');
  const mutantSource = mainSource.replace(
    'if (hasExplicitOwnerIdentity) return null;',
    'if (false && hasExplicitOwnerIdentity) return null;',
  );
  assert.notEqual(mutantSource, mainSource, 'explicit-id fail-closed mutation anchor not found');
  parse(mutantSource, 'explicit-owner-id-mutant.ts');
  const mutant = await loadApprovalResolver(mutantSource);
  const mutantContext = approvalContext(mutant, stale, new Map([[unrelated.requestId, unrelated]]));
  assert.equal(mutant.activeForApproval.call(mutantContext, { turnId: stale.turnId }), unrelated,
    'explicit-id fail-closed mutant unexpectedly survived its fixture');
  mutationsKilled += 1;
});

await check('A4 pending approval wait stores full exact owner identity', async () => {
  const active = makeActive();
  const snapshot = await approvalSnapshot(mainSource, active);
  assert.equal(snapshot.owner, active, 'pending approval wait lost owner object identity');
  assert.equal(snapshot.ownerRequestId, active.requestId, 'pending approval wait lost owner request id');
  assert.equal(snapshot.ownerThreadId, active.threadId, 'pending approval wait lost owner thread id');
  assert.equal(snapshot.ownerTurnId, active.turnId, 'pending approval wait lost owner turn id');
  assert.equal(snapshot.ownerSessionId, active.payload.sessionId, 'pending approval wait lost owner session id');
  const mutantSource = mainSource.replace('ownerRequestId: active.requestId,', "ownerRequestId: 'stale-request',");
  assert.notEqual(mutantSource, mainSource, 'pending-wait owner identity mutation anchor not found');
  parse(mutantSource, 'pending-wait-owner-mutant.ts');
  const mutant = await approvalSnapshot(mutantSource, active);
  assert.notEqual(mutant.ownerRequestId, active.requestId,
    'pending-wait owner identity mutant unexpectedly survived its fixture');
  mutationsKilled += 1;
});

await check('A4 forced denial aborts and settles exactly once', async () => {
  const { makeForcedDenial } = await loadForcedDenialFactory(mainSource);
  const fixture = makeForcedDenial();
  fixture.forceDeny('terminal owner');
  fixture.forceDeny('duplicate terminal owner');
  const outcome = await fixture.forcedDenial;
  assert.equal(outcome.decision, 'decline');
                                                                     
  assert.equal(outcome.reason, '[apex-codex-denial:timeout:unobserved] terminal owner');
  assert.equal(fixture.getAborts(), 1, 'forced denial did not abort its underlying approval exactly once');
  const mutantSource = mainSource.replace(
    'if (!approvalAc.signal.aborted) approvalAc.abort(new Error(outcome.reason))',
    'void outcome.reason',
  );
  assert.notEqual(mutantSource, mainSource, 'forced-denial abort mutation anchor not found');
  parse(mutantSource, 'forced-denial-abort-mutant.ts');
  const mutant = await loadForcedDenialFactory(mutantSource);
  const mutantFixture = mutant.makeForcedDenial();
  mutantFixture.forceDeny('terminal owner');
  await mutantFixture.forcedDenial;
  assert.equal(mutantFixture.getAborts(), 0,
    'forced-denial abort mutant unexpectedly retained settlement cancellation');
  mutationsKilled += 1;
});

await check('A4 tool-only recovery scopes duplicate item ids by full owner identity', async () => {
  const calls = await runToolOnlyApprovalCollision(mainSource);
  assert.deepEqual(calls, ['a'],
    `tool-only recovery crossed session ownership: calls=${JSON.stringify(calls)}`);
  const mutantSource = mainSource.replace(
    'this.forceDenyCodexApprovalWaitsForOwner(active, message, tool.id);',
    'for (const wait of this.pendingCodexApprovalWaits.values()) { if (wait.itemId === tool.id) wait.forceDeny(message); }',
  );
  assert.notEqual(mutantSource, mainSource, 'cross-session owner-match mutation anchor not found');
  parse(mutantSource, 'tool-only-owner-match-mutant.ts');
  const mutantCalls = await runToolOnlyApprovalCollision(mutantSource);
  assert.deepEqual(mutantCalls, ['a', 'b'],
    'item-only cleanup mutant unexpectedly retained exact owner scoping');
  mutationsKilled += 1;
});

await check('A4 awaiting-approval full-owner renewal ignores foreign equal item and blocks own wait', async () => {
  const foreign = await runAwaitingApprovalRenewal(mainSource, 'b');
  const own = await runAwaitingApprovalRenewal(mainSource, 'a');
  assert.deepEqual({ foreign, own }, {
    foreign: { outcome: undefined, renewed: true, scheduled: 1 },
    own: { outcome: 'terminated', renewed: false, scheduled: 0 },
  }, `awaiting-approval ownership mismatch: ${JSON.stringify({ foreign, own })}`);
  const mutantSource = mainSource.replace(
    'this.codexApprovalWaitMatchesOwner(wait, active, tool.id)',
    'wait.itemId === tool.id',
  );
  assert.notEqual(mutantSource, mainSource, 'awaiting-approval item-only mutation anchor not found');
  parse(mutantSource, 'awaiting-approval-item-only-mutant.ts');
  const mutantForeign = await runAwaitingApprovalRenewal(mutantSource, 'b');
  assert.deepEqual(mutantForeign, { outcome: 'terminated', renewed: false, scheduled: 0 },
    'item-only awaiting-approval mutant unexpectedly retained owner-scoped renewal');
  mutationsKilled += 1;
});

for (const [event, label] of [
  ['completed', 'completion'],
  ['error', 'error'],
  ['abort', 'abort'],
  ['recovery', 'recovery'],
  ['finally', 'finally'],
]) {
  await check(`A4 pending approval force-denies once on owner ${label}`, async () => {
    assert.equal(await runTerminalEvent(mainSource, event), 1,
      `${label} path left the owner approval pending or denied it more than once`);
    const mutantSource = mutateTerminalOwnerDeny(mainSource, event);
    assert.equal(await runTerminalEvent(mutantSource, event), 0,
      `${label} caller mutant unexpectedly retained terminal settlement`);
    mutationsKilled += 1;
  });
}

await check('A5 live permission epoch race matrix uses production core', async () => {
  const result = await runLivePermissionEpochRaceMatrix({ source: mainSource, includeMutations: false, quiet: true });
  assert.equal(result.failures.length, 0, result.failures.map((failure) => `${failure.name}: ${failure.detail}`).join(' | '));
});

await check('A6 interrupted turn and worker continuation conserve durable results', async () => {
  runGuard('check-interrupted-turn-recovery.mjs');
  runGuard('check-subagent-durable-resume.mjs');
});

function parseContextFabricBlock(block) {
  const match = /^<context_fabric>\n([\s\S]+)\n<\/context_fabric>$/.exec(block);
  assert.ok(match, 'bounded provider view must retain the context_fabric envelope');
  return JSON.parse(match[1]);
}

function receiptAtomCount(body) {
  if (body?.v === 2) {
    assert.ok(Array.isArray(body.m) && Array.isArray(body.m[3]) && body.m[3].length === 5,
      'bounded v2 view needs five committed conservation partitions');
    return body.m[3].reduce((sum, entry) => {
      assert.ok(Array.isArray(entry) && Number.isInteger(entry[0]), 'v2 partition entry lost its exact count');
      assert.match(String(entry[1] || ''), /^[A-Za-z0-9_-]{43}$/, 'v2 partition entry lost its 256-bit root');
      return sum + entry[0];
    }, 0);
  }
  const partition = body?.conservationReceipt?.partition;
  assert.ok(partition && typeof partition === 'object', 'bounded view needs a conservation partition');
  const names = ['included', 'omittedRecoverable', 'inactive', 'erased'];
  for (const name of names) {
    assert.ok(partition[name] && Number.isInteger(partition[name].count), `bounded view lost ${name} classification`);
  }
  return names.reduce((sum, name) => sum + partition[name].count, 0);
}

function decodeV2PageAtom(body) {
  assert.equal(body?.v, 2, 'expected compact context delivery protocol v2');
  assert.ok(Array.isArray(body.p) && body.p.length > 0, 'v2 page must carry an explicit atom tuple');
  const tuple = body.p[0];
  assert.ok(Array.isArray(tuple) && tuple.length >= 6, 'v2 atom tuple is incomplete');
  const atom = {
    atomIdHash: tuple[0],
    fragmentIndex: tuple[1],
    fragmentCount: tuple[2],
    contentHash: tuple[3],
    fragmentHash: tuple[4],
    data: tuple[5],
    encoding: tuple[6],
    handle: tuple[7],
  };
  for (const name of ['atomIdHash', 'contentHash', 'fragmentHash']) {
    assert.match(String(atom[name] || ''), /^[A-Za-z0-9_-]{43}$/, `v2 ${name} must retain 256 bits`);
  }
  assert.ok(Number.isInteger(atom.fragmentIndex) && Number.isInteger(atom.fragmentCount));
  assert.equal(typeof atom.data, 'string');
  if (atom.encoding !== 'context_ref') {
    const fragmentBytes = Buffer.from(atom.data, 'base64');
    const actual = createHash('sha256').update(fragmentBytes).digest('base64url');
    assert.equal(actual, atom.fragmentHash, 'each v2 wire fragment must verify independently');
  }
  return atom;
}

async function runA7HardBoundFixture(loadOptions = {}, runtimeOptions = { maxProviderViewChars: 1_024 }) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-context-bound-'));
  const loaded = await loadRuntime(loadOptions);
  const errors = [];
  const runtime = new loaded.module.ContextFabricRuntime({
    rootDir: temp,
    ...runtimeOptions,
    onError: (error) => errors.push(error instanceof Error ? error.message : String(error)),
  });
  try {
    const constraints = Array.from({ length: 80 }, (_, index) =>
      `constraint-${index}: preserve bounded atom ${'x'.repeat(48)}`);
    assert.equal(await runtime.appendUserIntent('bound-session', {
      requestId: 'request-root',
      text: 'Conserve every recoverable atom under the hard provider bound.',
      constraints,
    }), true);
    for (let index = 0; index < 80; index += 1) {
      assert.equal(await runtime.appendAssistantCheckpoint('bound-session', {
        requestId: `request-interrupted-${index}`,
        status: 'interrupted',
        text: `Interrupted continuation ${index}`,
        openLoops: [`resume-loop-${index}-${'y'.repeat(48)}`],
      }), true);
    }
    const profile = loaded.module.buildContextFabricProviderProfile('anthropic', 'claude-opus-5');
    const input = { requestId: 'request-resume', recentDialogue: [], forceReplay: true };
    const first = await runtime.prepareProviderView('bound-session', profile, input);
    const retry = await runtime.prepareProviderView('bound-session', profile, input);
    const acknowledged = await runtime.acknowledgeProviderView(first.delivery);
    const afterAck = await runtime.prepareProviderView('bound-session', profile, input);
    return { first, retry, acknowledged, afterAck, errors };
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}

function assertA7HardBoundFixture(result) {
  const { first, retry, acknowledged, afterAck, errors } = result;
  assert.equal(first.available, true,
    `conserved view became unavailable: ${errors.join(' | ') || 'no error receipt'}`);
  assert.ok(first.block.length > 0 && first.block.length <= 1_024, `invalid bounded block length ${first.block.length}`);
  assert.ok(Buffer.byteLength(first.block, 'utf8') <= 1_024,
    `bounded block exceeds UTF-8 byte limit: ${Buffer.byteLength(first.block, 'utf8')}`);
  assert.ok(first.delivery, 'bounded conserved view needs a durable delivery receipt');
  const body = parseContextFabricBlock(first.block);
  assert.equal(receiptAtomCount(body), 225,
    'bounded view must classify the normalized 64 constraints plus 160 checkpoint atoms');
  const omittedCount = body.v === 2 ? body.m[3][2][0] : body.conservationReceipt.partition.omittedRecoverable.count;
  assert.ok(omittedCount > 0,
    'hard-bound capsule must classify absent active atoms as omitted-recoverable');
  const decoded = body.v === 2 ? Buffer.from(decodeV2PageAtom(body).data, 'base64').toString('utf8') : JSON.stringify(body);
  const inlineInterruption = decoded.includes('Interrupted continuation 79') || decoded.includes('resume-loop-79-');
  const recovery = body.v === 2 ? { method: body.x?.[0], handle: body.x?.[1], instruction: body.x?.[2] } : body.recovery;
  const supportedRecovery = recovery
    && /^context:\/\/sha256\/[a-f0-9]{64}$/i.test(String(recovery.handle || ''))
    && recovery.method === 'retrieveAtom'
    && typeof recovery.instruction === 'string'
    && recovery.instruction.length > 0;
  assert.ok(inlineInterruption || supportedRecovery,
    'latest interruption must remain inline or have an explicit supported recovery reference');
  assert.equal(first.delivery.fromExclusive, 0, 'hard-bound delivery must start at the current accepted cursor');
  assert.equal(first.delivery.throughInclusive, 0, 'hard-bound delivery cannot advance across absent source atoms');
  assert.equal(body.v === 2 ? body.q?.[1] : body.deltaCursor?.throughInclusive, 0,
    'wire cursor cannot claim absent events');
  assert.equal(retry.block, first.block, 'retry before ACK must be byte-identical');
  assert.equal(retry.delivery?.viewHash, first.delivery.viewHash, 'retry before ACK must retain the exact view hash');
  assert.equal(acknowledged, true, 'no-advance delivery ACK must settle cleanly');
  assert.equal(afterAck.delivery?.fromExclusive, 0, 'post-ACK replay must still start at the unadvanced cursor');
}

await check('A7 Context Fabric hard bound retains a deliverable conserved view', async () => {
  assertA7HardBoundFixture(await runA7HardBoundFixture());
});

await check('A7a durable source identity survives close and reopen without weakening collisions', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-source-identity-'));
  const loaded = await loadFabric();
  const input = {
    kind: 'user_intent',
    requestId: 'durable-source-request',
    provenance: { actor: 'user', source: 'chat', sourceEventId: 'durable-source-event' },
    data: { goal: 'Durable source replay.', constraints: ['restart-idempotence'] },
  };
  let fabric;
  try {
    fabric = await loaded.module.ContextFabric.open({
      directory: temp, sessionId: 'durable-source-session',
      now: () => Date.parse('2026-08-10T16:00:00.000Z'),
    });
    const first = await fabric.append(input);
    await fabric.close();
    fabric = await loaded.module.ContextFabric.open({
      directory: temp, sessionId: 'durable-source-session',
      now: () => Date.parse('2026-08-10T16:00:01.000Z'),
    });
    const replay = await fabric.append(input);
    assert.equal(replay.id, first.id, 'omitted sourceTime replay must reuse durable source time');
    await assert.rejects(
      fabric.append({ ...input, data: { goal: 'Changed semantic content.', constraints: ['restart-idempotence'] } }),
      /identity\/content collision/,
      'changed semantic content under the same source identity must still collide',
    );
    await assert.rejects(
      fabric.append({ ...input, sourceTime: '2026-08-10T16:00:02.000Z' }),
      /identity\/content collision/,
      'explicit caller-supplied differing sourceTime must still collide',
    );
  } finally {
    await fabric?.close().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a runtime owns no ephemeral source-time anchor state or literal NUL byte', async () => {
  const runtimePath = path.join(root, 'electron', 'contextFabricRuntime.ts');
  const runtimeSource = fs.readFileSync(runtimePath, 'utf8');
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-anchor-cleanup-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp });
  const capturedAnchors = runtime.sourceTimeAnchors;
  try {
    assert.equal(await runtime.appendUserIntent('anchor-session', {
      requestId: 'anchor-request', text: 'Ledger owns source-time replay identity.',
    }), true);
    await runtime.commitSessionDeletion('anchor-session', {
      deletionId: 'anchor-session-delete', userDataDir: temp,
      scope: { kind: 'session', sessionId: 'anchor-session' },
      allAtoms: true, replicas: [], policyVersion: 'context-fabric-test-v1',
    });
    if (capturedAnchors instanceof Map) {
      assert.equal(capturedAnchors.size, 0, 'session deletion left sourceTimeAnchors residue');
    }
    assert.equal(Object.hasOwn(runtime, 'sourceTimeAnchors'), false,
      'runtime must not own an ephemeral sourceTimeAnchors map');
    assert.equal(runtimeSource.includes(String.fromCharCode(0)), false,
      'runtime source must not contain a literal NUL byte');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a default 8000 construction still emits v2 within its 1024-byte wire cap', async () => {
  assertA7HardBoundFixture(await runA7HardBoundFixture({}, {}));
});

async function runA7AtomClassification(loadOptions = {}) {
  const loaded = await loadFabric(loadOptions);
  const opened = await openFabric(loaded.module.ContextFabric, { sessionId: 'a7-atom-classification' });
  try {
    const constraints = Array.from({ length: 64 }, (_, index) => `ATOM_${String(index).padStart(3, '0')}_${'z'.repeat(48)}`);
    await opened.fabric.append(userIntentInput({
      identity: completeIdentity({ requestId: 'a7-atoms' }),
      goal: 'A7 atom classification',
      constraints,
    }));
    const view = opened.fabric.compileProviderView({ profile: 'openai', budget: 256 });
    const rendered = JSON.stringify({
      semanticFloor: view.semanticFloor,
      stableTruth: view.stableTruth,
      deltaEvents: view.deltaEvents,
      evidence: view.evidence,
      recentDialogue: view.recentDialogue,
    });
    return { view, marker40Inline: rendered.includes('ATOM_040_') };
  } finally {
    await opened.dispose();
    await loaded.dispose();
  }
}

function assertA7AtomClassification(result) {
  assert.equal(result.marker40Inline, false, 'fixture must omit ATOM_040 from the compiled view');
  const partition = result.view.conservationReceipt.partition;
  assert.equal(partition.included.count + partition.omittedRecoverable.count, 65,
    'atom-level receipt must conserve the goal plus all 64 constraints');
  assert.ok(partition.included.count > 0,
    'a literal visible goal must remain explicitly included instead of false-omitted');
  assert.ok(partition.omittedRecoverable.count > 0,
    'an absent atom from a visible event must be omitted-recoverable, never falsely inline');
}

await check('A7 conservation classification is atom-level, not event-level', async () => {
  assertA7AtomClassification(await runA7AtomClassification());
});

await check('A7a ADR 0042 explicit atom page core is executable before integration', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-core-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    const sharedPrefix = 'p'.repeat(96);
    assert.equal(await runtime.appendUserIntent('a7a-core', {
      requestId: 'a7a-root',
      text: `Newest kernel ${'😀'.repeat(120)}`,
      constraints: [
        `${sharedPrefix}-kept`,
        `${sharedPrefix}-omitted`,
        'escaped-quote-"-slash-\\-newline-\n',
      ],
    }), true);
    const consumer = {
      ...completeIdentity({ requestId: 'a7a-request', provider: 'openai', model: 'gpt-5.6-sol' }),
      consumerId: 'a7a-persistent',
      projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
    const view = await runtime.prepareProviderView('a7a-core', profile, {
      requestId: 'a7a-request', consumer, forceReplay: true, compactionEpoch: 0,
    });
    assert.equal(view.available, true, 'ADR 0042 core must remain available');
    assert.ok(Buffer.byteLength(view.block, 'utf8') <= 1_024, 'ADR 0042 core must enforce the UTF-8 byte cap');
    assert.equal(view.delivery?.protocolVersion, 2, 'prepared delivery must use protocol v2');
    assert.equal(view.delivery?.retentionMode, 'persistent_thread');
    assert.match(String(view.delivery?.baseDebtRoot || ''), /^[a-f0-9]{64}$/i);
    assert.match(String(view.delivery?.pageAtomRoot || ''), /^[a-f0-9]{64}$/i);
    assert.equal(view.delivery?.byteLength, Buffer.byteLength(view.block, 'utf8'));
    const body = parseContextFabricBlock(view.block);
    assert.equal(body.v, 2);
    decodeV2PageAtom(body);
    assert.match(String(body.m?.[0] || ''), /^[A-Za-z0-9_-]{43}$/,
      'final wire must commit the exact partition root');
    for (const [index, name] of ['included', 'referenced', 'debt', 'inactive', 'erased'].entries()) {
      assert.match(String(body.m?.[3]?.[index]?.[1] || ''), /^[A-Za-z0-9_-]{43}$/,
        `final wire must commit ${name} partition with 256 bits`);
    }
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

function findPreparedV2(rootDir) {
  const matches = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (entry.name.endsWith('.prepared.json')) {
        const value = JSON.parse(fs.readFileSync(target, 'utf8'));
        if (value?.schemaVersion === 2 && value?.kind === 'context-fabric-prepared-page') matches.push({ path: target, value });
      }
    }
  };
  visit(rootDir);
  assert.equal(matches.length, 1, `expected one active v2 prepared page, found ${matches.length}`);
  return matches[0];
}

function findJsonRecords(rootDir, predicate) {
  const matches = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(target);
      else if (entry.name.endsWith('.json')) {
        try {
          const value = JSON.parse(fs.readFileSync(target, 'utf8'));
          if (predicate(value, target)) matches.push({ path: target, value });
        } catch {}
      }
    }
  };
  visit(rootDir);
  return matches;
}

function committedCanonicalCount(prepared) {
  const partition = prepared.partition;
  return ['included', 'referenced', 'debt', 'inactive', 'erased'].reduce((sum, name) => {
    assert.ok(Number.isInteger(partition[name]?.count));
    assert.match(String(partition[name]?.root || ''), /^[a-f0-9]{64}$/i);
    return sum + partition[name].count;
  }, 0);
}

await check('A7a persistent debt retries, restarts, CASes, and drains exactly', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-persistent-'));
  const loaded = await loadRuntime();
  const consumer = {
    ...completeIdentity({ requestId: 'persistent-request', provider: 'openai', model: 'gpt-5.6-sol' }),
    consumerId: 'a7a-persistent-drain',
    projectionEpoch: 1,
  };
  const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
  let runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    assert.equal(await runtime.appendUserIntent('persistent-session', {
      requestId: 'persistent-root',
      text: 'Persistent debt must drain without losing an atom.',
      constraints: Array.from({ length: 8 }, (_, index) => `persistent-${index}-${'q'.repeat(80)}`),
    }), true);
    const input = { requestId: 'persistent-request', consumer, forceReplay: true, compactionEpoch: 0 };
    const first = await runtime.prepareProviderView('persistent-session', profile, input);
    const retry = await runtime.prepareProviderView('persistent-session', profile, input);
    assert.equal(retry.block, first.block, 'pre-ACK retry must be byte-identical');
    assert.equal(retry.delivery?.deliveryId, first.delivery?.deliveryId, 'pre-ACK retry must preserve page identity');
    const preparedRecord = findPreparedV2(temp);
    const prepared = preparedRecord.value;
    assert.equal(committedCanonicalCount(prepared), first.delivery?.canonicalAtomCount,
      'prepared commitments must conserve the canonical atom count without copying every id');

    await runtime.flushAndCloseAll();
    runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
    const reopened = await runtime.prepareProviderView('persistent-session', profile, input);
    assert.equal(reopened.block, first.block, 'restart before ACK must reproduce exact bytes');
    assert.equal(reopened.delivery?.deliveryId, first.delivery?.deliveryId, 'restart before ACK must preserve page id');
    assert.equal(await runtime.acknowledgeProviderView(reopened.delivery), true, 'exact persistent page ACK must succeed');
    assert.equal(await runtime.acknowledgeProviderView(reopened.delivery), true, 'duplicate exact ACK must be idempotent');
    fs.writeFileSync(preparedRecord.path, JSON.stringify(prepared) + '\n', 'utf8');
    const afterCrashCut = await runtime.prepareProviderView('persistent-session', profile, input);
    assert.notEqual(afterCrashCut.delivery?.deliveryId, reopened.delivery?.deliveryId,
      'state-written prepared-unlink crash must finalize stale page instead of replaying it');

    let page = await runtime.prepareProviderView('persistent-session', profile, input);
    assert.notEqual(page.block, first.block, 'post-ACK page must progress instead of replaying settled debt');
    const forged = { ...page.delivery, baseDebtRoot: '0'.repeat(64) };
    assert.equal(await runtime.acknowledgeProviderView(forged), false, 'stale debt-root ACK must fail CAS');
    const foreign = page.delivery ? { ...page.delivery, consumer: { ...page.delivery.consumer, consumerId: 'foreign' } } : undefined;
    assert.equal(await runtime.acknowledgeProviderView(foreign), false, 'foreign consumer ACK must fail');
    const abandonedRoot = page.delivery?.baseDebtRoot;
    assert.equal(await runtime.abandonProviderView(page.delivery), true, 'prepared page abandon must succeed');
    page = await runtime.prepareProviderView('persistent-session', profile, input);
    assert.equal(page.delivery?.baseDebtRoot, abandonedRoot, 'abandon must not clear debt');

    let acknowledgements = 0;
    let previousRoot = page.delivery?.baseDebtRoot;
    while (page.delivery && acknowledgements < 512) {
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true);
      acknowledgements += 1;
      const next = await runtime.prepareProviderView('persistent-session', profile, input);
      if (next.delivery) {
        assert.notEqual(next.delivery.baseDebtRoot, previousRoot, 'accepted page must change persistent debt root');
        previousRoot = next.delivery.baseDebtRoot;
      }
      page = next;
    }
    assert.ok(acknowledgements > 1 && acknowledgements < 512, `persistent debt failed to drain: ${acknowledgements} pages`);
    assert.equal(page.hasMore, false, 'persistent debt must reach zero');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a same-base pages CAS, equal-content atoms stay distinct, and final fragments conserve identity', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-cas-fragment-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  const consumer = {
    ...completeIdentity({ requestId: 'cas-request', provider: 'openai', model: 'gpt-5.6-sol' }),
    consumerId: 'a7a-cas-fragment', projectionEpoch: 1,
  };
  const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
  try {
    await runtime.appendUserIntent('cas-session', {
      requestId: 'cas-root',
      text: `LONG_ATOM_${'u'.repeat(900)}`,
      constraints: ['EQUAL_CONTENT', 'EQUAL_CONTENT', 'QUERY_A', 'QUERY_B'],
    });
    const fabric = await runtime.fabric('cas-session');
    const canonical = fabric.listDeliveryAtoms();
    const equal = canonical.filter((atom) => atom.contentJson === JSON.stringify('EQUAL_CONTENT'));
    assert.equal(equal.length, 2);
    assert.notEqual(equal[0].atomIdHash, equal[1].atomIdHash,
      'equal content at two canonical positions needs two independently accountable atom ids');

    const [first, second] = await Promise.all([
      runtime.prepareProviderView('cas-session', profile, {
        requestId: 'cas-request', consumer, query: 'QUERY_A', forceReplay: true,
      }),
      runtime.prepareProviderView('cas-session', profile, {
        requestId: 'cas-request-2', consumer, query: 'QUERY_B', forceReplay: true,
      }),
    ]);
    const firstRecord = findPreparedV2(temp);
    assert.equal(first.delivery?.baseDebtRoot, second.delivery?.baseDebtRoot,
      'concurrent prepares must retain one base debt root');
    assert.equal(first.delivery?.deliveryId, second.delivery?.deliveryId,
      'one-active-page invariant must singleflight concurrent query variants');
    assert.equal(first.block, second.block, 'concurrent prepare retry must be byte-identical');
    assert.equal(findJsonRecords(temp, (value) => value?.kind === 'context-fabric-prepared-page').length, 1,
      'one consumer cannot hold two active prepared pages');
    assert.equal(await runtime.acknowledgeProviderView(first.delivery), true);
    assert.equal(await runtime.acknowledgeProviderView(second.delivery), true,
      'the same singleflight page ACK must be idempotent');

    let sawFinalFragment = false;
    for (let pageNumber = 0; pageNumber < 32; pageNumber += 1) {
      const page = await runtime.prepareProviderView('cas-session', profile, {
        requestId: `fragment-${pageNumber}`, consumer, query: 'LONG_ATOM', forceReplay: true,
      });
      if (!page.delivery) break;
      const atom = decodeV2PageAtom(parseContextFabricBlock(page.block));
      const byteCount = Buffer.from(atom.data, 'base64').length;
      if (atom.fragmentIndex > 0 && atom.fragmentIndex + byteCount === atom.fragmentCount) {
        const prepared = findPreparedV2(temp).value;
        assert.equal(prepared.partition.referenced.count, 1,
          'final continuation fragment must remain one referenced canonical atom');
        assert.equal(committedCanonicalCount(prepared), page.delivery.canonicalAtomCount,
          'final-wire conservation commitments must remain a total partition');
        sawFinalFragment = true;
      }
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true);
      if (sawFinalFragment) break;
    }
    assert.equal(sawFinalFragment, true, 'oversized persistent atom never reached a verifiable final fragment');
    assert.ok(firstRecord.value.partition, 'crash-cut fixture must retain the original exact manifest');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a ACK binds final-wire atom identity to the truthful sidecar partition', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-wire-forgery-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('forgery-session', {
      requestId: 'forgery-root', text: 'Truthful sidecar atom', constraints: ['wire-id-binding'],
    });
    const consumer = {
      ...completeIdentity({ requestId: 'forgery-request', provider: 'openai', model: 'gpt-5.6-sol' }),
      consumerId: 'a7a-wire-forgery', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
    await runtime.prepareProviderView('forgery-session', profile, {
      requestId: 'forgery-request', consumer, forceReplay: true,
    });
    const record = findPreparedV2(temp);
    for (const [label, mutate] of [
      ['atom id', (body) => { body.p[0][0] = 'A'.repeat(43); }],
      ['partition root', (body) => { body.m[0] = 'A'.repeat(43); }],
      ['debt roots', (body) => { body.d[0] = 'A'.repeat(43); }],
      ['frontiers', (body) => { body.q[0] += 1; }],
    ]) {
      const forged = structuredClone(record.value);
      const body = parseContextFabricBlock(forged.block);
      mutate(body);
      forged.block = `<context_fabric>\n${JSON.stringify(body)}\n</context_fabric>`;
      forged.delivery.viewHash = createHash('sha256').update(forged.block).digest('hex');
      forged.delivery.byteLength = Buffer.byteLength(forged.block, 'utf8');
      forged.delivery.pageAtomRoot = createHash('sha256').update(JSON.stringify(body.p[0])).digest('hex');
      delete forged.delivery.deliveryId;
      forged.delivery.deliveryId = createHash('sha256').update(JSON.stringify(forged.delivery)).digest('hex');
      fs.writeFileSync(record.path, JSON.stringify(forged) + '\n', 'utf8');
      assert.equal(await runtime.acknowledgeProviderView(forged.delivery), false,
        `forged wire ${label} must fail ACK against truthful durable state`);
    }
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a oldest debt cannot starve under continuous relevance injection', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-fairness-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  const consumer = {
    ...completeIdentity({ requestId: 'fair-request', provider: 'openai', model: 'gpt-5.6-sol' }),
    consumerId: 'a7a-fairness', projectionEpoch: 1,
  };
  const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
  try {
    await runtime.appendUserIntent('fair-session', {
      requestId: 'fair-root', text: 'OLDEST_DEBT_TARGET', constraints: ['HOT_RELEVANT_0'],
    });
    const fabric = await runtime.fabric('fair-session');
    const target = fabric.listDeliveryAtoms().find((atom) => atom.contentJson.includes('OLDEST_DEBT_TARGET'));
    assert.ok(target);
    let targetOfferedAt = -1;
    for (let pageNumber = 0; pageNumber < 12; pageNumber += 1) {
      const page = await runtime.prepareProviderView('fair-session', profile, {
        requestId: `fair-${pageNumber}`, consumer, query: 'HOT_RELEVANT', forceReplay: true,
      });
      const offered = decodeV2PageAtom(parseContextFabricBlock(page.block));
      if (Buffer.from(offered.atomIdHash, 'base64url').toString('hex') === target.atomIdHash) {
        targetOfferedAt = pageNumber;
      }
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true);
      if (targetOfferedAt >= 0) break;
      await runtime.appendAssistantCheckpoint('fair-session', {
        requestId: `fair-hot-${pageNumber}`, status: 'interrupted',
        text: `HOT_RELEVANT_${pageNumber + 1}`, openLoops: [`HOT_RELEVANT_LOOP_${pageNumber + 1}`],
      });
    }
    assert.ok(targetOfferedAt >= 0 && targetOfferedAt < 12,
      `oldest debt starved under continuous relevance injection: offeredAt=${targetOfferedAt}`);
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a debt sidecars are bounded metadata and remain canonically rebuildable', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-quota-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('quota-session', {
      requestId: 'quota-root', text: 'Quota root', constraints: [],
    });
    const fabric = await runtime.fabric('quota-session');
    await fabric.appendMany(Array.from({ length: 1_050 }, (_, index) => ({
      kind: 'assistant_checkpoint',
      provenance: { actor: 'assistant', source: 'quota-fixture', sourceEventId: `quota-${index}` },
      data: {
        summary: `quota-summary-${index}`,
        claims: [],
        openLoops: [`quota-loop-${index}`],
        resolvedLoops: [],
        evidenceRefs: [],
      },
    })));
    const consumer = {
      ...completeIdentity({ requestId: 'quota-request', provider: 'openai', model: 'gpt-5.6-sol' }),
      consumerId: 'a7a-quota', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
    await runtime.prepareProviderView('quota-session', profile, {
      requestId: 'quota-request', consumer, forceReplay: true,
    });
    const states = findJsonRecords(temp, (_value, target) => target.endsWith('.state.json'));
    assert.equal(states.length, 1);
    const stateText = fs.readFileSync(states[0].path, 'utf8');
    assert.ok(Buffer.byteLength(stateText, 'utf8') <= 128 * 1_024,
      `debt optimization sidecar exceeded quota: ${Buffer.byteLength(stateText, 'utf8')} bytes`);
    for (const atom of states[0].value.atoms) {
      assert.equal('contentJson' in atom, false, 'debt sidecar duplicated unbounded canonical atom content');
      assert.equal('retrievalHandle' in atom, false, 'debt sidecar duplicated canonical resolver content');
    }
    const canonicalIds = fabric.listDeliveryAtoms().filter((atom) => atom.state === 'active').map((atom) => atom.atomIdHash).sort();
    if (states[0].value.rebuildAll === true) {
      assert.deepEqual(states[0].value.atoms, [], 'quota fallback cannot retain a second unbounded atom-id copy');
      const prepared = findPreparedV2(temp).value;
      assert.equal(states[0].value.debtRoot, prepared.delivery.baseDebtRoot,
        'quota fallback must conservatively rebuild the exact prepared debt root');
      assert.ok(canonicalIds.length > 128, 'quota fixture must exceed the bounded optimization limit');
    } else {
      const stateIds = states[0].value.atoms.map((atom) => atom.atomIdHash).sort();
      assert.deepEqual(stateIds, canonicalIds, 'bounded debt metadata must rebuild against the exact canonical ledger set');
    }
    const preparedRecord = findPreparedV2(temp);
    assert.ok(fs.statSync(preparedRecord.path).size <= 128 * 1_024,
      `prepared sidecar exceeded quota: ${fs.statSync(preparedRecord.path).size} bytes`);
    let page = { delivery: preparedRecord.value.delivery };
    const roots = new Set();
    for (let index = 0; index < 12 && page.delivery; index += 1) {
      roots.add(page.delivery.baseDebtRoot);
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true);
      page = await runtime.prepareProviderView('quota-session', profile, {
        requestId: `quota-drain-${index}`, consumer, forceReplay: true,
      });
    }
    assert.ok(roots.size > 1 || (page.delivery?.nextDebtCount ?? canonicalIds.length) < canonicalIds.length
      || (page.delivery?.throughInclusive ?? 0) > 0,
    'quota fallback must eventually settle oldest debt instead of replaying one root forever');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a quota rebuild fallback eventually settles oldest persistent debt', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-rebuild-progress-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('rebuild-session', {
      requestId: 'rebuild-root', text: 'Rebuild progress root', constraints: [],
    });
    const fabric = await runtime.fabric('rebuild-session');
    await fabric.appendMany(Array.from({ length: 64 }, (_, index) => ({
      kind: 'assistant_checkpoint',
      provenance: { actor: 'assistant', source: 'rebuild-fixture', sourceEventId: `rebuild-${index}` },
      data: {
        summary: `rebuild-summary-${index}`, claims: [], openLoops: [`rebuild-loop-${index}`],
        resolvedLoops: [], evidenceRefs: [],
      },
    })));
    const consumer = {
      ...completeIdentity({ requestId: 'rebuild-request', provider: 'openai', model: 'gpt-5.6-sol' }),
      consumerId: 'a7a-rebuild-progress', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'), consumer };
    let page = await runtime.prepareProviderView('rebuild-session', profile, {
      requestId: 'rebuild-request', consumer, forceReplay: true,
    });
    assert.equal(page.delivery?.canonicalAtomCount, 129, 'fixture must enter quota rebuild fallback with 129 atoms');
    assert.equal(page.delivery?.nextDebtCount, 128, 'first prepared rebuild page must already settle one atom');
    const roots = new Set();
    for (let index = 0; index < 12 && page.delivery; index += 1) {
      roots.add(page.delivery.baseDebtRoot);
      const accepted = await runtime.acknowledgeProviderView(page.delivery);
      if (!accepted) {
        const prepared = findPreparedV2(temp).value;
        const states = findJsonRecords(temp, (_value, target) => target.endsWith('.state.json'));
        assert.fail(`rebuild ACK failed at page ${index}: deliveryId=${page.delivery.deliveryId}, base=${page.delivery.baseDebtRoot}, next=${page.delivery.nextDebtRoot}, debt=${page.delivery.nextDebtCount}, state=${JSON.stringify(states[0]?.value)}, preparedNext=${JSON.stringify(prepared.nextState)}, body=${JSON.stringify(parseContextFabricBlock(page.block))}`);
      }
      page = await runtime.prepareProviderView('rebuild-session', profile, {
        requestId: `rebuild-drain-${index}`, consumer, forceReplay: true,
      });
    }
    assert.ok(roots.size > 1 || (page.delivery?.nextDebtCount ?? 129) < 129
      || (page.delivery?.throughInclusive ?? 0) > 0,
    `rebuild fallback replayed unresolved debt forever: roots=${roots.size}, debt=${page.delivery?.nextDebtCount}, through=${page.delivery?.throughInclusive}`);
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7 legacy v1 branch retains literal final-wire atom receipt truth', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7-v1-truth-'));
  const loaded = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (source) => source.replace(
        'if (this.protocolVersion === CONTEXT_FABRIC_DELIVERY_PROTOCOL_VERSION) {',
        'if (false) {',
      ),
    },
  });
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 8_000 });
  try {
    const fabric = await runtime.fabric('v1-session');
    await fabric.append(userIntentInput({
      identity: completeIdentity({ requestId: 'v1-root', provider: 'openai', model: 'gpt-5.6-sol' }),
      goal: 'VISIBLE_UNIQUE_GOAL',
      claims: [{ key: 'VISIBLE_UNIQUE_CLAIM', value: 'VISIBLE_UNIQUE_VALUE' }],
    }));
    await fabric.append({
      kind: 'todo',
      provenance: { actor: 'assistant', source: 'v1-truth-fixture', sourceEventId: 'visible-todo-source' },
      data: { todoId: 'visible-todo', text: 'VISIBLE_TODO_SUMMARY', status: 'pending' },
    });
    const profile = loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol');
    const prepared = await runtime.prepareProviderView('v1-session', profile, {
      requestId: 'v1-request', forceReplay: true,
    });
    assert.ok(prepared.block.includes('VISIBLE_UNIQUE_GOAL'), 'fixture goal must be literal on final v1 wire');
    const body = parseContextFabricBlock(prepared.block);
    assert.ok(prepared.block.includes('VISIBLE_UNIQUE_CLAIM'), 'fixture claim must be literal on final v1 wire');
    assert.ok(prepared.block.includes('VISIBLE_TODO_SUMMARY'), 'fixture todo summary must be literal on final v1 wire');
    assert.equal(body.conservationReceipt.partition.included.count, 3,
      'literal final-wire goal, claim, and todo summary must all be classified inline');
    assert.equal(body.conservationReceipt.partition.omittedRecoverable.count, 0,
      'literal final-wire atom cannot be reported as false-omitted');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a stateless ACK clears no cross-request debt', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-stateless-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('stateless-session', {
      requestId: 'stateless-root', text: `Stateless oversized atom ${'s'.repeat(900)}`, constraints: [],
    });
    const consumer = {
      ...completeIdentity({ requestId: 'stateless-request', provider: 'anthropic', model: 'claude-opus-5' }),
      consumerId: 'a7a-stateless', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('anthropic', 'claude-opus-5'), consumer };
    const first = await runtime.prepareProviderView('stateless-session', profile, {
      requestId: 'stateless-request', consumer, forceReplay: true,
    });
    assert.equal(await runtime.acknowledgeProviderView(first.delivery), true);
    assert.equal(await runtime.acknowledgeProviderView(first.delivery), true,
      'stateless duplicate ACK must resolve from a durable request-scoped acceptance receipt');
    const accepted = findJsonRecords(temp, (value) => value?.kind === 'context-fabric-accepted-ledger');
    assert.equal(accepted.length, 1, 'stateless ACK must durably record exact request-scoped acceptance');
    assert.equal(accepted[0].value.receipts.length, 1);
    const second = await runtime.prepareProviderView('stateless-session', profile, {
      requestId: 'stateless-request-2', consumer, forceReplay: true,
    });
    assert.equal(second.delivery?.baseDebtRoot, first.delivery?.baseDebtRoot,
      'stateless ACK must not clear cross-request debt');
    assert.equal(second.delivery?.nextDebtRoot, second.delivery?.baseDebtRoot,
      'stateless prepared page must retain the full durable debt root');
    const firstBody = parseContextFabricBlock(first.block);
    const secondBody = parseContextFabricBlock(second.block);
    const firstAtom = decodeV2PageAtom(firstBody);
    const secondAtom = decodeV2PageAtom(secondBody);
    assert.equal(firstAtom.fragmentIndex, 0, 'first stateless offer must begin at byte zero');
    assert.equal(secondAtom.atomIdHash, firstAtom.atomIdHash);
    assert.ok(secondAtom.fragmentIndex > firstAtom.fragmentIndex,
      'later stateless request must auto-schedule a later embedded fragment');
    assert.equal(await runtime.acknowledgeProviderView(second.delivery), true);
    assert.equal(await runtime.acknowledgeProviderView(first.delivery), true,
      'durable stateless acceptance must remain idempotent after a later request ACK');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a stateless oversized atoms auto-schedule complete embedded fragments', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-resolver-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('resolver-session', {
      requestId: 'resolver-root', text: `Resolver atom ${'r'.repeat(900)}`, constraints: [],
    });
    const consumer = {
      ...completeIdentity({ requestId: 'resolver-request', provider: 'anthropic', model: 'claude-opus-5' }),
      consumerId: 'a7a-resolver', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('anthropic', 'claude-opus-5'), consumer };
    const chunks = [];
    let expectedTotal = -1;
    let expectedHash = '';
    for (let index = 0; index < 32; index += 1) {
      const prepared = await runtime.prepareProviderView('resolver-session', profile, {
        requestId: `resolver-request-${index}`, consumer, forceReplay: true,
      });
      const atom = decodeV2PageAtom(parseContextFabricBlock(prepared.block));
      assert.equal(atom.encoding, undefined, 'wire must not advertise a nonexistent context_ref resolver');
      assert.equal(atom.fragmentIndex, chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      expectedTotal = atom.fragmentCount;
      expectedHash = atom.contentHash;
      chunks.push(Buffer.from(atom.data, 'base64'));
      assert.equal(await runtime.acknowledgeProviderView(prepared.delivery), true);
      if (Buffer.concat(chunks).length === expectedTotal) break;
    }
    const assembled = Buffer.concat(chunks);
    assert.equal(assembled.length, expectedTotal, 'embedded stateless fragment schedule did not finish');
    assert.equal(createHash('sha256').update(assembled).digest('base64url'), expectedHash,
      'assembled embedded fragments must match the advertised content hash');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a delivery atoms exclude provider cursor bookkeeping', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-cursor-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  try {
    await runtime.appendUserIntent('cursor-session', {
      requestId: 'cursor-root', text: 'Semantic atom.', constraints: [],
    });
    const fabric = await runtime.fabric('cursor-session');
    const identity = completeIdentity({ requestId: 'cursor-bookkeeping', provider: 'openai', model: 'gpt-5.6-sol' });
    await fabric.append({
      kind: 'provider_cursor',
      requestId: identity.requestId,
      identity,
      provenance: {
        actor: 'system', source: 'provider-accepted', provider: 'openai', model: 'gpt-5.6-sol',
        sourceEventId: 'cursor-bookkeeping-source',
      },
      data: { provider: 'openai', seq: 1, opaqueCursor: 'not-semantic-context' },
    });
    assert.equal(fabric.listDeliveryAtoms().some((atom) => atom.kind === 'provider_cursor'), false,
      'provider cursor bookkeeping cannot become provider-visible semantic debt');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7a v2 imports or represents recent dialogue during existing-session bootstrap', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-bootstrap-'));
  const loaded = await loadRuntime();
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp, maxProviderViewChars: 1_024 });
  const marker = `PRE_FABRIC_DIALOGUE_${createHash('sha256').update(temp).digest('hex').slice(0, 16)}`;
  try {
    await runtime.appendUserIntent('bootstrap-session', {
      requestId: 'bootstrap-root', text: 'CURRENT_USER_BOOTSTRAP_MARKER', constraints: [],
    });
    const consumer = {
      ...completeIdentity({ requestId: 'bootstrap-request', provider: 'anthropic', model: 'claude-opus-5' }),
      consumerId: 'bootstrap-consumer', projectionEpoch: 1,
    };
    const profile = { ...loaded.module.buildContextFabricProviderProfile('anthropic', 'claude-opus-5'), consumer };
    const prepared = await runtime.prepareProviderView('bootstrap-session', profile, {
      requestId: 'bootstrap-request', consumer, forceReplay: true,
      recentDialogue: [
        { role: 'user', text: 'CURRENT_USER_BOOTSTRAP_MARKER' },
        { role: 'assistant', text: marker },
      ],
    });
    const body = parseContextFabricBlock(prepared.block);
    const inline = decodeV2PageAtom(body);
    const decoded = Buffer.from(inline.data, 'base64').toString('utf8');
    const fabric = await runtime.fabric('bootstrap-session');
    const imported = fabric.listDeliveryAtoms().some((atom) => atom.contentJson.includes(marker));
    assert.ok(decoded.includes(marker) || imported,
      'bounded v2 rollout cannot discard recent dialogue that predates the Fabric ledger');
    assert.equal(fabric.listDeliveryAtoms().filter((atom) => atom.contentJson.includes('CURRENT_USER_BOOTSTRAP_MARKER')).length, 1,
      'bootstrap import cannot duplicate the current user atom already present in the canonical ledger');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
});

await check('A7b callers handle rejected ACKs and abandon pre-reconnect pages', async () => {
  const sourceFile = parse(mainSource, 'electron/main.ts');
  const discarded = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'acknowledgeProviderView') {
      let parent = node.parent;
      if (ts.isAwaitExpression(parent)) parent = parent.parent;
      if (ts.isExpressionStatement(parent)) discarded.push(node.getStart(sourceFile));
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  assert.deepEqual(discarded, [], `provider ACK Boolean is discarded at offsets ${discarded.join(',')}`);
  const reprepareStart = mainSource.indexOf('const previousThreadId = active.threadId;');
  const reconnectStart = mainSource.lastIndexOf(
    'if (!providerAccepted) await abandonContextFabricTurn(fabricView);',
    reprepareStart,
  );
  const reconnectEnd = mainSource.indexOf('continue;', reprepareStart);
  assert.ok(reconnectStart >= 0 && reconnectEnd > reconnectStart, 'OpenAI reconnect cleanup fixture lost its anchor');
  const reconnect = mainSource.slice(reconnectStart, reconnectEnd);
  assert.ok(
    reconnect.indexOf('await abandonContextFabricTurn(fabricView)')
      < reconnect.indexOf('await this.ensureThreadWithRecovery'),
    'OpenAI thread replacement must abandon the old consumer prepared page before reprepare');
});

async function assertStatelessRetargetLineageSafety(loadOptions = {}) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-stateless-retarget-'));
  const loaded = await loadRuntime(loadOptions);
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp });
  try {
    assert.equal(runtime.maxProviderViewChars, 8_000, 'production default keeps the legacy 8,000 configuration');
    assert.equal(runtime.protocolVersion, 2, 'production default delivery protocol remains v2');
    const oversizedText = `STATELESS_RETARGET_PREFIX_${'s'.repeat(900)}_STATELESS_RETARGET_SUFFIX`;
    await runtime.appendUserIntent('stateless-retarget-session', {
      requestId: 'stateless-retarget-root', text: oversizedText, constraints: [],
    });
    const consumerA = {
      ...completeIdentity({
        requestId: 'stateless-request-a', provider: 'anthropic', model: 'claude-opus-5',
        accountHash: 'account-a', threadHash: 'thread-a', generation: 1,
      }),
      consumerId: 'stateless-consumer-a', projectionEpoch: 1,
    };
    const profileA = {
      ...loaded.module.buildContextFabricProviderProfile('anthropic', 'claude-opus-5'),
      consumer: consumerA,
    };
    const firstA = await runtime.prepareProviderView('stateless-retarget-session', profileA, {
      requestId: 'stateless-request-a-0', consumer: consumerA, forceReplay: true,
    });
    assert.equal(firstA.delivery?.protocolVersion, 2, 'production default bound must use v2');
    const firstAtomA = decodeV2PageAtom(parseContextFabricBlock(firstA.block));
    assert.equal(firstAtomA.fragmentIndex, 0, 'source A must begin the oversized atom at byte zero');
    assert.equal(await runtime.acknowledgeProviderView(firstA.delivery), true,
      'source A must ACK only its first fragment');
    const secondA = await runtime.prepareProviderView('stateless-retarget-session', profileA, {
      requestId: 'stateless-request-a-1', consumer: consumerA, forceReplay: true,
    });
    const secondAtomA = decodeV2PageAtom(parseContextFabricBlock(secondA.block));
    assert.equal(secondAtomA.fragmentIndex, 48,
      'source A second offer must reproduce the audited nonzero fragment offset');

    const consumerB = {
      ...completeIdentity({
        requestId: 'stateless-request-b', provider: 'xai', model: 'grok-4',
        accountHash: 'account-b', threadHash: 'thread-b', generation: 2,
      }),
      consumerId: 'stateless-consumer-b', projectionEpoch: 2,
    };
    await assert.rejects(
      runtime.retargetPreparedDelivery(secondA.delivery, {
        consumer: consumerB,
        fallback: { provider: 'xai', model: 'grok-4', outcome: 'fallback' },
      }),
      /(?:lineage|frontier).*(?:differs|recompile)|(?:differs|recompile).*(?:lineage|frontier)/i,
      'different stateless consumer lineage must reject retarget for canonical reprepare',
    );
    assert.equal(await runtime.abandonProviderView(secondA.delivery), true,
      'rejected source fragment must remain abandonable before target reprepare');

    const profileB = {
      ...loaded.module.buildContextFabricProviderProfile('xai', 'grok-4'),
      consumer: consumerB,
    };
    const chunks = [];
    let expectedTotal = -1;
    let expectedHash = '';
    for (let index = 0; index < 32; index += 1) {
      const page = await runtime.prepareProviderView('stateless-retarget-session', profileB, {
        requestId: `stateless-request-b-${index}`, consumer: consumerB, forceReplay: true,
      });
      const atom = decodeV2PageAtom(parseContextFabricBlock(page.block));
      assert.equal(atom.fragmentIndex, chunks.reduce((sum, chunk) => sum + chunk.length, 0),
        'fresh target B fragment schedule must begin at zero and remain contiguous');
      expectedTotal = atom.fragmentCount;
      expectedHash = atom.contentHash;
      chunks.push(Buffer.from(atom.data, 'base64'));
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true,
        'target B must ACK each independently prepared fragment');
      if (Buffer.concat(chunks).length === expectedTotal) break;
    }
    const assembled = Buffer.concat(chunks);
    assert.equal(assembled.length, expectedTotal, 'target B must reconstruct the complete canonical atom');
    assert.equal(createHash('sha256').update(assembled).digest('base64url'), expectedHash,
      'target B reconstructed bytes must match the canonical content hash');
    assert.ok(assembled.toString('utf8').includes(oversizedText),
      'target B must receive the canonical prefix and suffix, not only source A offset 48');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}

await check('A7a default v2 cross-lineage stateless retarget reparses canonical fragments', async () => {
  await assertStatelessRetargetLineageSafety();
  await assert.rejects(
    assertStatelessRetargetLineageSafety({
      mutations: {
        'electron/contextFabricRuntime.ts': (source) => {
          const mutated = source.replace('if (!sameConsumerLineage) {', 'if (false) {');
          assert.notEqual(mutated, source, 'stateless lineage-check mutation anchor must apply');
          return mutated;
        },
      },
    }),
    /different stateless consumer lineage must reject retarget/,
    'removing the shared lineage check must lose stateless fragment safety',
  );
  mutationsKilled += 1;
});

async function assertPersistentRetargetLineageSafety(loadOptions = {}) {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'apex-o3-a7a-persistent-retarget-'));
  const loaded = await loadRuntime(loadOptions);
  const runtime = new loaded.module.ContextFabricRuntime({ rootDir: temp });
  try {
    const fabric = await runtime.fabric('persistent-retarget-session');
    await fabric.append(userIntentInput({
      sourceEventId: 'persistent-retarget-root',
      identity: completeIdentity({ requestId: 'persistent-retarget-root' }),
      goal: 'PERSISTENT_RETARGET_ATOM_0',
      constraints: ['PERSISTENT_RETARGET_ATOM_1', 'PERSISTENT_RETARGET_ATOM_2'],
    }));
    const canonicalAtomIds = fabric.listDeliveryAtoms()
      .map((atom) => Buffer.from(atom.atomIdHash, 'hex').toString('base64url'))
      .sort();
    assert.equal(canonicalAtomIds.length, 3, 'persistent retarget fixture must contain exactly three canonical atoms');

    const consumerA = {
      ...completeIdentity({
        requestId: 'persistent-request-a', provider: 'openai', model: 'gpt-5.6-sol',
        accountHash: 'account-a', threadHash: 'thread-a', generation: 1,
      }),
      consumerId: 'persistent-consumer-a', projectionEpoch: 1,
    };
    const profileA = {
      ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-sol'),
      consumer: consumerA,
    };
    const inputA = { requestId: 'persistent-request-a', consumer: consumerA, forceReplay: true };
    const firstA = await runtime.prepareProviderView('persistent-retarget-session', profileA, inputA);
    assert.equal(await runtime.acknowledgeProviderView(firstA.delivery), true,
      'source A must settle exactly its first prepared atom');
    const secondA = await runtime.prepareProviderView('persistent-retarget-session', profileA, inputA);
    assert.ok(secondA.delivery, 'source A must retain a second persistent prepared page');
    const sameLineage = await runtime.retargetPreparedDelivery(secondA.delivery, {
      consumer: { ...consumerA },
      fallback: { provider: 'openai', model: 'gpt-5.6-sol', outcome: 'retry' },
    });
    for (const field of ['viewHash', 'baseDebtRoot', 'nextDebtRoot', 'pageAtomRoot', 'partitionRoot', 'byteLength']) {
      assert.equal(sameLineage[field], secondA.delivery[field],
        `equal persistent lineage must preserve prepared ${field}`);
    }

    const consumerB = {
      ...completeIdentity({
        requestId: 'persistent-request-b', provider: 'openai', model: 'gpt-5.6-terra',
        accountHash: 'account-b', threadHash: 'thread-b', generation: 2,
      }),
      consumerId: 'persistent-consumer-b', projectionEpoch: 2,
    };
    await assert.rejects(
      runtime.retargetPreparedDelivery(sameLineage, {
        consumer: consumerB,
        fallback: { provider: 'openai', model: 'gpt-5.6-terra', outcome: 'fallback' },
      }),
      /lineage frontier differs|frontier differs/i,
      'different persistent consumer lineage must reject retarget for canonical reprepare',
    );
    assert.equal(await runtime.abandonProviderView(sameLineage), true,
      'rejected source page must remain abandonable before target reprepare');

    const profileB = {
      ...loaded.module.buildContextFabricProviderProfile('openai', 'gpt-5.6-terra'),
      consumer: consumerB,
    };
    const inputB = { requestId: 'persistent-request-b', consumer: consumerB, forceReplay: true };
    const targetAtomIds = new Set();
    for (let pageIndex = 0; pageIndex < 8; pageIndex += 1) {
      const page = await runtime.prepareProviderView('persistent-retarget-session', profileB, inputB);
      assert.ok(page.delivery, 'target B must receive a persistent page until canonical debt drains');
      targetAtomIds.add(decodeV2PageAtom(parseContextFabricBlock(page.block)).atomIdHash);
      assert.equal(await runtime.acknowledgeProviderView(page.delivery), true,
        'target B must acknowledge each independently prepared page');
      if ((page.delivery.nextDebtCount ?? 0) === 0) break;
    }
    assert.deepEqual([...targetAtomIds].sort(), canonicalAtomIds,
      'target B must receive every canonical atom, including atoms settled only by source A');
  } finally {
    await runtime.flushAndCloseAll().catch(() => undefined);
    await loaded.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}

await check('A7a persistent retarget cannot inherit a foreign settled frontier', async () => {
  await assertPersistentRetargetLineageSafety();
  for (const [label, mutate] of [
    ['retention-only-lineage-check', (source) => {
      const sharedGuard = source.replace(
        'if (!sameConsumerLineage) {',
        'if (targetRetentionMode !== delivery.retentionMode) {',
      );
      return sharedGuard !== source ? sharedGuard : source.replace(
        "if (targetRetentionMode === 'persistent_thread' && !samePersistentConsumer) {",
        'if (targetRetentionMode !== delivery.retentionMode) {',
      );
    }],
  ]) {
    await assert.rejects(
      assertPersistentRetargetLineageSafety({
        mutations: {
          'electron/contextFabricRuntime.ts': (source) => {
            const mutated = mutate(source);
            assert.notEqual(mutated, source, `${label} mutation anchor must apply`);
            return mutated;
          },
        },
      }),
      /different persistent consumer lineage must reject retarget/,
      `${label} mutant must lose persistent lineage safety`,
    );
    mutationsKilled += 1;
  }
});

await check('A8 no-progress and tool timeout retain bounded recovery state', async () => {
  runGuard('check-codex-tool-progress.mjs');
});

await check('A9 provider-neutral thinking replay never forwards unsigned thinking to Claude', async () => {
  const { makeThinking } = await loadKimiThinkingFactory(mainSource);
  const { normalizeAnthropicReplayMessages } = await loadAnthropicReplayNormalizer(mainSource);
  const kimiBlock = makeThinking('reasoned but unsigned');
  const lifecycle = await bundleImport('electron/subagentLifecycle.ts');
  try {
    const repaired = lifecycle.module.repairToolFlow([
      { role: 'assistant', content: [kimiBlock] },
      { role: 'user', content: [{ type: 'text', text: 'continue under Claude' }] },
    ]);
    const normalized = normalizeAnthropicReplayMessages(repaired);
    const replayed = normalized.flatMap((message) => Array.isArray(message.content) ? message.content : []);
    assert.equal(replayed.some((block) => block.type === 'thinking'
      && String(block.signature || '').length === 0), false,
    'Anthropic wire normalization preserved unsigned Kimi thinking for Claude replay');
  } finally {
    await lifecycle.dispose();
  }
});

await check('A10 empty renderer payload cannot truncate a non-empty transcript', async () => {
  const { shouldSkipEmptyWrite } = await loadEmptyTranscriptPredicate(mainSource);
  assert.equal(shouldSkipEmptyWrite([], 64, undefined), true);
  assert.equal(shouldSkipEmptyWrite([], 0, undefined), false);
  assert.equal(shouldSkipEmptyWrite([{ id: 'm1' }], 64, undefined), false);
  const mutantSource = mainSource.replace('msgs.length === 0 && onDiskBytes > 0 && !ws', 'msgs.length === 0 && !ws');
  parse(mutantSource, 'zero-byte-mutant.ts');
  const mutant = await loadEmptyTranscriptPredicate(mutantSource);
  assert.equal(mutant.shouldSkipEmptyWrite([], 0, undefined), true,
    'zero-byte guard mutant did not exercise the destructive branch');
  mutationsKilled += 1;
});

if (failures.length) {
  console.error(`check:session-recovery-integrity FAILED (${failures.length} of ${checks} cases; ${mutationsKilled} mutations killed)`);
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.detail}`);
  process.exit(1);
}

console.log(`check:session-recovery-integrity passed (${checks} cases; ${mutationsKilled} mutations killed)`);
