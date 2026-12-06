#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const defaultMainPath = path.join(root, 'electron', 'main.ts');
const defaultSettingsPath = path.join(root, 'src', 'components', 'SettingsPage.tsx');
const defaultSessionsPath = path.join(root, 'src', 'stores', 'sessions.ts');
const defaultPreloadPath = path.join(root, 'electron', 'preload.ts');
const CORE_START = '/* LIVE_PERMISSION_EPOCH_CORE_START */';
const CORE_END = '/* LIVE_PERMISSION_EPOCH_CORE_END */';
const STORE_BOUNDARY_START = '/* LIVE_PERMISSION_STORE_BOUNDARY_START */';
const STORE_BOUNDARY_END = '/* LIVE_PERMISSION_STORE_BOUNDARY_END */';

function parse(source, fileName) {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const errors = file.parseDiagnostics.filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${fileName} must parse without TypeScript diagnostics`);
  return file;
}

function walk(node, visit) {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function named(node, name) {
  return !!node?.name && (
    (ts.isIdentifier(node.name) && node.name.text === name)
    || (ts.isStringLiteral(node.name) && node.name.text === name)
  );
}

function callName(call) {
  if (ts.isIdentifier(call.expression)) return call.expression.text;
  if (ts.isPropertyAccessExpression(call.expression)) return call.expression.name.text;
  return '';
}

function objectHasAuthorityField(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property) => named(property, 'permissionMode') || named(property, 'permissionEpoch'));
}

function sessionHookAliases(file, propertyName) {
  const aliases = new Set();
  walk(file, (node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isObjectBindingPattern(node.name)) return;
    if (!node.initializer || !ts.isCallExpression(node.initializer) || callName(node.initializer) !== 'useSessions') return;
    for (const element of node.name.elements) {
      const imported = element.propertyName?.getText(file) || element.name.getText(file);
      if (imported === propertyName && ts.isIdentifier(element.name)) aliases.add(element.name.text);
    }
  });
  return aliases;
}

function rawAuthorityPatchCalls(source, fileName) {
  const file = parse(source, fileName);
  const updateAliases = sessionHookAliases(file, 'updateSession');
  const hits = [];
  walk(file, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = callName(node);
    if (name !== 'updateSession' && !updateAliases.has(name)) return;
    if (!objectHasAuthorityField(node.arguments[1])) return;
    const position = file.getLineAndCharacterOfPosition(node.getStart(file));
    hits.push(`${fileName}:${position.line + 1}`);
  });
  return hits;
}

function sourceFilesUnder(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFilesUnder(full));
    else if (entry.isFile() && /\.tsx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

async function compileMarkedBlock(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  assert.ok(start >= 0 && end > start, `${label} marker missing`);
  const block = source.slice(start + startMarker.length, end);
  const result = ts.transpileModule(block, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} must compile without TypeScript diagnostics`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${Date.now()}-${Math.random()}`);
}

async function compileStorePermissionMethod(source, label) {
  const file = parse(source, `${label}.ts`);
  let method;
  walk(file, (node) => {
    if (!method && ts.isMethodDeclaration(node) && named(node, 'setPermissionMode') && node.body
      && node.body.getText(file).includes('permission.compareAndSwap')) method = node;
  });
  assert.ok(method?.body, 'session store setPermissionMode method missing');
  const body = source.slice(method.body.getStart(file) + 1, method.body.end - 1);
  const harnessSource = `
    export async function invoke(id, permissionMode, harness) {
      const { get, set, applyStructuralSessionPatch } = harness;
      const window = harness.window;
      ${body}
    }
  `;
  const result = ts.transpileModule(harnessSource, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} store method must compile without TypeScript diagnostics`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${Date.now()}-${Math.random()}`);
}

async function compileCore(source, label = 'live-permission-epoch-core') {
  parse(source, `${label}.ts`);
  const start = source.indexOf(CORE_START);
  const end = source.indexOf(CORE_END);
  assert.ok(start >= 0 && end > start, 'production live permission epoch core marker missing');
  const block = source.slice(start + CORE_START.length, end);
  const result = ts.transpileModule(block, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} must compile without TypeScript diagnostics`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${Date.now()}-${Math.random()}`);
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function baseArgs(mod, core, overrides = {}) {
  return {
    core,
    sessionId: 'session-a',
    requestId: 'request-a',
    threadId: 'thread-a',
    turnId: 'turn-a',
    serverGeneration: 4,
    getServerGeneration: () => 4,
    currentOwnerIdentity: () => ({
      sessionId: 'session-a', requestId: 'request-a', threadId: 'thread-a', turnId: 'turn-a',
    }),
    terminal: new Promise(() => {}),
    ...overrides,
  };
}

async function caseUpgrade(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'default', epoch: 0 }]);
  const modes = [];
  let promptClosed = 0;
  const firstPrompt = deferred();
  const approval = mod.resolveLivePermissionApproval(baseArgs(mod, core, {
    evaluate: async (authority, signal) => {
      modes.push(authority.mode);
      if (authority.mode === 'default') {
        signal.addEventListener('abort', () => { promptClosed += 1; firstPrompt.resolve(); }, { once: true });
        await firstPrompt.promise;
        return { decision: 'decline', reason: 'closed prompt' };
      }
      return { decision: 'accept', reason: 'bypass policy accepted' };
    },
  }));
  await Promise.resolve();
  const changed = core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 0, mode: 'bypassPermissions' });
  assert.equal(changed.ok, true);
  const receipt = await approval;
  assert.deepEqual(modes, ['default', 'bypassPermissions'], 'same pending approval was not re-evaluated under bypass');
  assert.equal(promptClosed, 1, 'default prompt was not closed exactly once');
  assert.equal(receipt.decision, 'accept');
  assert.equal(receipt.mode, 'bypassPermissions');
  assert.equal(receipt.epoch, 1);
}

async function caseDowngrade(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'bypassPermissions', epoch: 8 }]);
  const modes = [];
  const late = deferred();
  const approval = mod.resolveLivePermissionApproval(baseArgs(mod, core, {
    evaluate: async (authority) => {
      modes.push(authority.mode);
      if (authority.mode === 'bypassPermissions') return late.promise;
      return { decision: 'decline', reason: 'current policy requires operator approval' };
    },
  }));
  await Promise.resolve();
  assert.equal(core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 8, mode: 'default' }).ok, true);
  late.resolve({ decision: 'accept', reason: 'stale bypass allow' });
  const receipt = await approval;
  assert.deepEqual(modes, ['bypassPermissions', 'default'], 'downgrade did not re-run current policy');
  assert.equal(receipt.decision, 'decline', 'stale bypass allow reached dispatch');
  assert.equal(receipt.mode, 'default');
  assert.equal(receipt.epoch, 9);
}

async function caseFinalEpochCheck(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'bypassPermissions', epoch: 2 }]);
  let evaluations = 0;
  let finalCheckRace = 0;
  const receipt = await mod.resolveLivePermissionApproval(baseArgs(mod, core, {
    evaluate: async (authority) => {
      evaluations += 1;
      if (evaluations === 1) return { decision: 'accept', reason: 'raced stale allow' };
      return { decision: 'decline', reason: 'fresh default result' };
    },
    beforeFinalCheck: () => {
      if (finalCheckRace++ === 0) {
        core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 2, mode: 'default' });
      }
    },
  }));
  assert.equal(evaluations, 2, 'final epoch check did not re-evaluate a synchronously stale result');
  assert.equal(receipt.decision, 'decline');
  assert.equal(receipt.mode, 'default');
}

async function caseCas(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'default', epoch: 0 }]);
  const first = core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 0, mode: 'plan' });
  const stale = core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 0, mode: 'bypassPermissions', rendererEpoch: 9000 });
  assert.equal(first.ok, true);
  assert.equal(first.epoch, 1);
  assert.equal(stale.ok, false, 'second renderer stale CAS changed authority');
  const accepted = core.compareAndSwap({ sessionId: 'session-a', expectedEpoch: 1, mode: 'bypassPermissions', rendererEpoch: 9000 });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.epoch, 2, 'renderer-supplied epoch changed main monotonic sequence');
  assert.deepEqual(core.get('session-a'), { sessionId: 'session-a', mode: 'bypassPermissions', epoch: 2 });
}

async function caseReceiptBinding(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'default', epoch: 7 }]);
  const receipt = await mod.resolveLivePermissionApproval(baseArgs(mod, core, {
    evaluate: async () => ({ decision: 'decline', reason: 'operator denied' }),
  }));
  assert.deepEqual(receipt, {
    sessionId: 'session-a', requestId: 'request-a', threadId: 'thread-a', turnId: 'turn-a',
    mode: 'default', epoch: 7, serverGeneration: 4, decision: 'decline', reason: 'operator denied',
  });
}

async function caseOwnerGenerationLoss(mod) {
  for (const kind of ['owner', 'generation']) {
    const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'default', epoch: 3 }]);
    const terminal = deferred();
    let settled = 0;
    let owner = { sessionId: 'session-a', requestId: 'request-a', threadId: 'thread-a', turnId: 'turn-a' };
    let generation = 4;
    const approval = mod.resolveLivePermissionApproval(baseArgs(mod, core, {
      currentOwnerIdentity: () => owner,
      getServerGeneration: () => generation,
      terminal: terminal.promise,
      evaluate: async () => new Promise(() => {}),
    })).then((receipt) => { settled += 1; return receipt; });
    if (kind === 'owner') owner = null;
    else generation = 5;
    terminal.resolve(`${kind} lost`);
    const receipt = await approval;
    assert.equal(receipt.decision, 'decline');
    assert.equal(receipt.reason, `${kind} lost`);
    assert.equal(settled, 1, `${kind} loss settled more than once`);
  }
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'default', epoch: 3 }]);
  const receipt = await mod.resolveLivePermissionApproval(baseArgs(mod, core, {
    currentOwnerIdentity: () => ({
      sessionId: 'session-a', requestId: 'request-a', threadId: 'thread-a', turnId: 'turn-b',
    }),
    evaluate: async () => ({ decision: 'accept', reason: 'wrong turn borrowed approval' }),
  }));
  assert.equal(receipt.decision, 'decline', 'approval borrowed another turn with otherwise equal identity');
  assert.equal(receipt.reason, 'approval owner lost');
}

async function caseRestartMerge(mod) {
  const core = new mod.LivePermissionEpochCore([{ sessionId: 'session-a', mode: 'plan', epoch: 12 }]);
  assert.deepEqual(core.merge({ sessionId: 'session-a', mode: 'bypassPermissions', epoch: 4 }), {
    sessionId: 'session-a', mode: 'plan', epoch: 12,
  }, 'restart merge lowered durable epoch');
  assert.deepEqual(core.merge({ sessionId: 'session-a', mode: 'default', epoch: 13 }), {
    sessionId: 'session-a', mode: 'default', epoch: 13,
  });
}

function caseSettingsUsesAuthoritativeReceipt(_mod, sources) {
  const file = parse(sources.settings, 'src/components/SettingsPage.tsx');
  let cowork;
  walk(file, (node) => {
    if (!cowork && ts.isFunctionDeclaration(node) && named(node, 'CoworkTab')) cowork = node;
  });
  assert.ok(cowork?.body, 'Settings CoworkTab function missing');
  const permissionAliases = sessionHookAliases(file, 'setPermissionMode');
  assert.ok(permissionAliases.size > 0, 'Settings must obtain setPermissionMode from the session store');
  let awaitedCall;
  let receiptName = '';
  let readsReceiptOk = false;
  let controlledByAuthority = false;
  walk(cowork.body, (node) => {
    if (ts.isCallExpression(node) && permissionAliases.has(callName(node)) && ts.isAwaitExpression(node.parent)) {
      awaitedCall = node;
      const declaration = node.parent.parent;
      if (ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name)) receiptName = declaration.name.text;
    }
    if (receiptName && ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)
      && node.expression.text === receiptName && node.name.text === 'ok') readsReceiptOk = true;
    if (ts.isJsxAttribute(node) && node.name.text === 'value' && node.initializer
      && node.initializer.getText(file).includes('active?.permissionMode')) controlledByAuthority = true;
  });
  assert.ok(awaitedCall, 'Settings permission change must await the store CAS method');
  assert.ok(receiptName && readsReceiptOk, 'Settings must consume the authoritative CAS receipt');
  assert.equal(controlledByAuthority, true, 'Settings select must remain controlled by authoritative session mode');
  assert.deepEqual(rawAuthorityPatchCalls(sources.settings, 'src/components/SettingsPage.tsx'), [],
    'Settings contains a raw permission authority patch');
}

async function caseGenericPatchBoundary(_mod, sources) {
  const boundary = await compileMarkedBlock(
    sources.sessions,
    STORE_BOUNDARY_START,
    STORE_BOUNDARY_END,
    'live-permission-store-boundary',
  );
  const ordinary = { title: 'still allowed' };
  assert.equal(boundary.assertGenericSessionPatchHasNoPermissionAuthority(ordinary), ordinary);
  assert.throws(
    () => boundary.assertGenericSessionPatchHasNoPermissionAuthority({ permissionMode: 'default' }),
    /permission-authority-requires-cas/,
  );
  assert.throws(
    () => boundary.assertGenericSessionPatchHasNoPermissionAuthority({ permissionEpoch: 99 }),
    /permission-authority-requires-cas/,
  );
  const file = parse(sources.sessions, 'src/stores/sessions.ts');
  let updateMethod;
  walk(file, (node) => {
    if (!updateMethod && ts.isMethodDeclaration(node) && named(node, 'updateSession') && node.body) updateMethod = node;
  });
  assert.ok(updateMethod?.body?.getText(file).includes('assertGenericSessionPatchHasNoPermissionAuthority'),
    'generic updateSession must enforce the permission authority boundary');
}

async function runStorePermissionScenario(source, compareAndSwap) {
  const mod = await compileStorePermissionMethod(source, 'session-store-permission-method');
  let state = {
    sessions: [{
      id: 'session-a', permissionMode: 'bypassPermissions', permissionEpoch: 8,
      updatedAt: 1, lastActivityAt: 1,
    }],
  };
  let persists = 0;
  const harness = {
    window: { api: { permission: { compareAndSwap } } },
    get: () => ({ ...state, persist: () => { persists += 1; } }),
    set: (updater) => { state = { ...state, ...updater(state) }; },
    applyStructuralSessionPatch: (session, patch) => ({ ...session, ...patch }),
  };
  const receipt = await mod.invoke('session-a', 'default', harness);
  return { receipt, session: state.sessions[0], persists };
}

async function caseRejectedReceiptKeepsAuthority(_mod, sources) {
  const rejected = await runStorePermissionScenario(sources.sessions, async () => ({
    ok: false, sessionId: 'session-a', mode: 'bypassPermissions', epoch: 8,
    serverGeneration: 4, error: 'stale-epoch',
  }));
  assert.equal(rejected.receipt.ok, false);
  assert.equal(rejected.session.permissionMode, 'bypassPermissions', 'rejected CAS changed visible mode');
  assert.equal(rejected.session.permissionEpoch, 8);
  assert.equal(rejected.persists, 1, 'authoritative rejection receipt was not persisted');

  const failed = await runStorePermissionScenario(sources.sessions, async () => { throw new Error('ipc down'); });
  assert.equal(failed.receipt.ok, false);
  assert.equal(failed.receipt.error, 'ipc-failed');
  assert.equal(failed.session.permissionMode, 'bypassPermissions', 'IPC rejection changed visible mode');
  assert.equal(failed.session.permissionEpoch, 8);
  assert.equal(failed.persists, 0);
}

function casePreloadStoreIntegration(_mod, sources) {
  const preload = parse(sources.preload, 'electron/preload.ts');
  let invokesCasChannel = false;
  walk(preload, (node) => {
    if (!ts.isCallExpression(node) || callName(node) !== 'invoke') return;
    if (node.arguments[0] && ts.isStringLiteral(node.arguments[0])
      && node.arguments[0].text === 'permission:compare-and-swap') invokesCasChannel = true;
  });
  assert.equal(invokesCasChannel, true, 'preload permission bridge does not invoke CAS channel');

  const store = parse(sources.sessions, 'src/stores/sessions.ts');
  let awaitsBridge = false;
  walk(store, (node) => {
    if (!ts.isAwaitExpression(node) || !ts.isCallExpression(node.expression)) return;
    if (callName(node.expression) === 'compareAndSwap') awaitsBridge = true;
  });
  assert.equal(awaitsBridge, true, 'session store does not await preload CAS bridge');
}

function caseAllPermissionWritersUseCas(_mod, sources) {
  const hits = [];
  for (const filePath of sourceFilesUnder(path.join(root, 'src'))) {
    const source = filePath === defaultSettingsPath ? sources.settings : fs.readFileSync(filePath, 'utf8');
    hits.push(...rawAuthorityPatchCalls(source, path.relative(root, filePath).replace(/\\/g, '/')));
  }
  assert.deepEqual(hits, [], `raw renderer permission authority patches found: ${hits.join(', ')}`);
}

const behaviorCases = [
  ['default to bypass closes prompt and re-evaluates exact pending approval', caseUpgrade],
  ['bypass downgrade invalidates stale zero-prompt result before dispatch', caseDowngrade],
  ['final epoch check rejects a synchronously stale result', caseFinalEpochCheck],
  ['stale second-renderer compare-and-swap is rejected', caseCas],
  ['receipt binds session turn request mode epoch and server generation', caseReceiptBinding],
  ['owner and generation loss deny exactly once', caseOwnerGenerationLoss],
  ['restart and merge cannot lower epoch', caseRestartMerge],
];

const integrationCases = [
  ['Settings awaits and consumes authoritative permission receipt', caseSettingsUsesAuthoritativeReceipt],
  ['generic session patches reject permission authority fields', caseGenericPatchBoundary],
  ['rejected CAS and IPC failure retain prior visible authority', caseRejectedReceiptKeepsAuthority],
  ['preload and store await the permission CAS channel', casePreloadStoreIntegration],
  ['all renderer permission writers route through CAS', caseAllPermissionWritersUseCas],
];

const mutations = [
  ['missing final epoch check', 'if (!livePermissionAuthorityEqual(finalAuthority, authority)) continue;', 'if (false) continue;', caseFinalEpochCheck],
  ['trust renderer epoch', 'const nextEpoch = current.epoch + 1;', 'const nextEpoch = Math.max(current.epoch + 1, Number(command.rendererEpoch || 0));', caseCas],
  ['non-CAS write', 'if (command.expectedEpoch !== current.epoch) {', 'if (false) {', caseCas],
  ['stale downgrade accept', 'if (!livePermissionAuthorityEqual(finalAuthority, authority)) continue;', 'if (finalAuthority.sessionId !== authority.sessionId) continue;', caseFinalEpochCheck],
  ['prompt not closed', (source) => source
    .replace('evaluationAc.abort(new Error(transition.reason));', 'void transition.reason;')
    .replace('evaluationAc.abort(new Error(reason));', 'void reason;'), null, caseUpgrade],
  ['wait identity omission', '&& current.turnId === binding.turnId;', ';', caseOwnerGenerationLoss],
  ['rollback epoch', 'if (incoming.epoch <= current.epoch) return { ...current };', 'if (incoming.epoch < current.epoch) return { ...incoming };', caseRestartMerge],
];

const integrationMutations = [
  {
    name: 'Settings fire-and-forget CAS',
    target: 'settings',
    mutate: (source) => source.replace(
      'const receipt = await setSessionPermissionMode(active.id, permissionMode);',
      'void setSessionPermissionMode(active.id, permissionMode);\n    const receipt = { ok: true, error: undefined };',
    ),
    probe: caseSettingsUsesAuthoritativeReceipt,
  },
  {
    name: 'Settings raw permission patch',
    target: 'settings',
    mutate: (source) => source.replace(
      'const receipt = await setSessionPermissionMode(active.id, permissionMode);',
      'updateSession(active.id, { permissionMode });\n    const receipt = { ok: true, error: undefined };',
    ),
    probe: caseAllPermissionWritersUseCas,
  },
  {
    name: 'generic patch boundary disabled',
    target: 'sessions',
    mutate: (source) => source.replace(
      "if (hasMode || hasEpoch) throw new Error('permission-authority-requires-cas');",
      "if (false) throw new Error('permission-authority-requires-cas');",
    ),
    probe: caseGenericPatchBoundary,
  },
  {
    name: 'rejected receipt applies requested mode',
    target: 'sessions',
    mutate: (source) => {
      const before = 'permissionMode: receipt.mode,';
      const index = source.lastIndexOf(before);
      return index < 0 ? source : `${source.slice(0, index)}permissionMode,${source.slice(index + before.length)}`;
    },
    probe: caseRejectedReceiptKeepsAuthority,
  },
  {
    name: 'preload routes permission change to wrong channel',
    target: 'preload',
    mutate: (source) => source.replace("ipcRenderer.invoke('permission:compare-and-swap', command)", "ipcRenderer.invoke('store:set', command)"),
    probe: casePreloadStoreIntegration,
  },
];

export async function runLivePermissionEpochRaceMatrix(options = {}) {
  const source = options.source ?? fs.readFileSync(defaultMainPath, 'utf8');
  const sources = {
    settings: options.settingsSource ?? fs.readFileSync(defaultSettingsPath, 'utf8'),
    sessions: options.sessionsSource ?? fs.readFileSync(defaultSessionsPath, 'utf8'),
    preload: options.preloadSource ?? fs.readFileSync(defaultPreloadPath, 'utf8'),
  };
  const includeMutations = options.includeMutations !== false;
  const quiet = options.quiet === true;
  const failures = [];
  let checks = 0;
  let mutationsKilled = 0;
  let mod;
  try {
    mod = await compileCore(source);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    for (const [name] of behaviorCases) {
      checks += 1;
      failures.push({ name, detail });
      if (!quiet) console.error(`FAIL ${name}: ${detail}`);
    }
    return { checks, mutationsKilled, failures };
  }
  for (const [name, probe] of behaviorCases) {
    checks += 1;
    try {
      await probe(mod);
      if (!quiet) console.log(`PASS ${name}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.push({ name, detail });
      if (!quiet) console.error(`FAIL ${name}: ${detail}`);
    }
  }
  for (const [name, probe] of integrationCases) {
    checks += 1;
    try {
      await probe(mod, sources);
      if (!quiet) console.log(`PASS ${name}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      failures.push({ name, detail });
      if (!quiet) console.error(`FAIL ${name}: ${detail}`);
    }
  }
  if (includeMutations && failures.length === 0) {
    for (const [name, before, after, probe] of mutations) {
      checks += 1;
      try {
        const mutated = typeof before === 'function'
          ? before(source)
          : (assert.ok(source.includes(before), `${name}: production mutation target missing`), source.replace(before, after));
        assert.notEqual(mutated, source, `${name}: production mutation made no change`);
        parse(mutated, `${name.replace(/\s+/g, '-')}-mutant-main.ts`);
        const mutant = await compileCore(mutated, `${name.replace(/\s+/g, '-')}-mutant`);
        let killed = false;
        try { await probe(mutant); } catch { killed = true; }
        assert.equal(killed, true, `${name} mutant escaped executable behavior`);
        mutationsKilled += 1;
        if (!quiet) console.log(`PASS mutation killed: ${name}`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push({ name: `mutation ${name}`, detail });
        if (!quiet) console.error(`FAIL mutation ${name}: ${detail}`);
      }
    }
    for (const mutation of integrationMutations) {
      checks += 1;
      try {
        const original = sources[mutation.target];
        const mutated = mutation.mutate(original);
        assert.notEqual(mutated, original, `${mutation.name}: production mutation made no change`);
        const extension = mutation.target === 'settings' ? 'tsx' : 'ts';
        parse(mutated, `${mutation.name.replace(/\s+/g, '-')}-mutant.${extension}`);
        const mutantSources = { ...sources, [mutation.target]: mutated };
        let killed = false;
        try { await mutation.probe(mod, mutantSources); } catch { killed = true; }
        assert.equal(killed, true, `${mutation.name} mutant escaped executable integration behavior`);
        mutationsKilled += 1;
        if (!quiet) console.log(`PASS mutation killed: ${mutation.name}`);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        failures.push({ name: `mutation ${mutation.name}`, detail });
        if (!quiet) console.error(`FAIL mutation ${mutation.name}: ${detail}`);
      }
    }
  }
  return { checks, mutationsKilled, failures };
}

async function main() {
  const result = await runLivePermissionEpochRaceMatrix();
  if (result.failures.length) {
    console.error(`check:live-permission-epoch FAILED (${result.failures.length} of ${result.checks} checks; ${result.mutationsKilled} mutations killed)`);
    process.exitCode = 1;
    return;
  }
  console.log(`check:live-permission-epoch passed (${result.checks} checks; ${result.mutationsKilled} mutations killed)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
