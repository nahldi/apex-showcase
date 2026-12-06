                                           
  
                                                                         
                                                                            
                                                                           
                                                                    
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

async function importTypescriptModule(rel) {
  const source = read(rel);
  const result = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      isolatedModules: true,
      removeComments: false,
    },
    fileName: path.join(root, rel),
    reportDiagnostics: true,
  });
  const diagnostics = result.diagnostics || [];
  assert.equal(
    diagnostics.length,
    0,
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'),
  );
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(url);
}

const state = await importTypescriptModule('src/lib/memoryCenterState.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const modal = read('src/components/MemoryModal.tsx');
const center = read('src/components/MemoryCenter.tsx');
const types = read('src/types.ts');

const failures = [];
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function sourceHas(source, needle, message) {
  assert.ok(source.includes(needle), message || `missing source contract: ${needle}`);
}

function sourceMatches(source, re, message) {
  assert.ok(re.test(source), message || `missing source contract: ${re}`);
}

const centerAst = ts.createSourceFile(
  path.join(root, 'src/components/MemoryCenter.tsx'),
  center,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const mainAst = ts.createSourceFile(
  path.join(root, 'electron/main.ts'),
  main,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);

function nodeCalls(node, calleeName) {
  let found = false;
  const visit = (child) => {
    if (
      ts.isCallExpression(child) &&
      ts.isIdentifier(child.expression) &&
      child.expression.text === calleeName
    ) found = true;
    if (!found) ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function callNodes(node, calleeName) {
  const found = [];
  const visit = (child) => {
    if (
      ts.isCallExpression(child) &&
      ts.isIdentifier(child.expression) &&
      child.expression.text === calleeName
    ) found.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function namedFunction(name, sourceFile = centerAst) {
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  assert.ok(found, `renderer function ${name} must exist`);
  return found;
}

function ipcMainHandler(channel, sourceFile = mainAst) {
  let found = null;
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'ipcMain' &&
      node.expression.name.text === 'handle' &&
      ts.isStringLiteral(node.arguments[0]) &&
      node.arguments[0].text === channel
    ) found = node.arguments[1] || null;
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function advertisedBrainHandlersExist(sourceFile = mainAst) {
  return state.REQUIRED_BRAIN_HANDLER_CAPABILITIES.every((channel) => !!ipcMainHandler(channel, sourceFile));
}

function parseCenterMutation(name, text) {
  return ts.createSourceFile(`MemoryCenter.${name}.tsx`, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function foregroundSearchCleanupIsRequestOwned(functionName, setterName, sourceFile = centerAst) {
  const fn = namedFunction(functionName, sourceFile);
  let finallyBlock = null;
  const visit = (node) => {
    if (!finallyBlock && ts.isTryStatement(node) && node.finallyBlock) finallyBlock = node.finallyBlock;
    if (!finallyBlock) ts.forEachChild(node, visit);
  };
  visit(fn);
  if (!finallyBlock) return false;
  const setterCalls = callNodes(finallyBlock, setterName);
  const finallySource = finallyBlock.getText(sourceFile);
  return (
    setterCalls.some((call) => call.arguments[0]?.kind === ts.SyntaxKind.FalseKeyword) &&
    nodeCalls(finallyBlock, 'shouldClearForegroundSearch') &&
    finallySource.includes('foregroundToken') &&
    finallySource.includes('latestForegroundToken') &&
    !nodeCalls(finallyBlock, 'isMemoryRequestCurrent')
  );
}

function brainTransientLoadUiOk(sourceFile = centerAst) {
  const source = sourceFile.getFullText();
  return (
    nodeCalls(namedFunction('loadBrain', sourceFile), 'resolveBrainReadinessAfterLoad') &&
    source.includes('brainLoadError') &&
    source.includes('Could not refresh writeback status:') &&
    source.includes('Retry')
  );
}

function subscriptionDispatcherCall(subscriptionName, dispatcherName, sourceFile = centerAst) {
  let found = null;
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === subscriptionName &&
      node.arguments[0] &&
      nodeCalls(node.arguments[0], dispatcherName)
    ) {
      found = callNodes(node.arguments[0], dispatcherName)[0] || null;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function callHasIdentifierArgument(call, index, name) {
  const arg = call?.arguments[index];
  return !!arg && ts.isIdentifier(arg) && arg.text === name;
}

function refreshControllerWiringOk(sourceFile = centerAst) {
  const calls = callNodes(namedFunction('refreshAllMemoryTruth', sourceFile), 'dispatchMemoryTruthRefresh');
  if (calls.length !== 1) return false;
  const callbacks = calls[0].arguments[2];
  if (!callbacks || !ts.isObjectLiteralExpression(callbacks)) return false;
  const props = new Map(callbacks.properties.flatMap((prop) => {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) return [];
    return [[prop.name.text, prop.initializer]];
  }));
  const audit = props.get('loadAuditStatus');
  const overview = props.get('loadOverview');
  const brain = props.get('refreshBrainSearch');
  const legacy = props.get('refreshLegacySearch');
  return (
    !!audit && ts.isIdentifier(audit) && audit.text === 'loadBrain' &&
    !!overview && ts.isIdentifier(overview) && overview.text === 'refresh' &&
    !!brain && nodeCalls(brain, 'runBrainSearch') &&
    !!legacy && nodeCalls(legacy, 'runSearch')
  );
}

                                                                                
                                                                                 
test('monotonic overview and Brain request ordering', () => {
  const order = state.createMemoryRequestOrder();
  const oldOverview = state.beginMemoryRequest(order, 'overview');
  const oldBrain = state.beginMemoryRequest(order, 'brain');
  const newOverview = state.beginMemoryRequest(order, 'overview');
  const newBrain = state.beginMemoryRequest(order, 'brain');
  assert.equal(state.isMemoryRequestCurrent(order, 'overview', oldOverview), false);
  assert.equal(state.isMemoryRequestCurrent(order, 'brain', oldBrain), false);
  assert.equal(state.isMemoryRequestCurrent(order, 'overview', newOverview), true);
  assert.equal(state.isMemoryRequestCurrent(order, 'brain', newBrain), true);
  state.invalidateMemoryRequests(order, ['overview', 'brain']);
  assert.equal(state.isMemoryRequestCurrent(order, 'overview', newOverview), false);
  assert.equal(state.isMemoryRequestCurrent(order, 'brain', newBrain), false);
});

await testAsync('real commit gate drops deferred out-of-order completions', async () => {
  const order = state.createMemoryRequestOrder();
  const commits = [];
  let resolveOld;
  let resolveNew;
  const oldValue = new Promise((resolve) => { resolveOld = resolve; });
  const newValue = new Promise((resolve) => { resolveNew = resolve; });
  const run = async (promise) => {
    const token = state.beginMemoryRequest(order, 'brain');
    const value = await promise;
    state.commitMemoryRequestIfCurrent(order, 'brain', token, true, () => commits.push(value));
  };
  const oldRun = run(oldValue);
  const newRun = run(newValue);
  resolveNew('new');
  await newRun;
  resolveOld('old');
  await oldRun;
  assert.deepEqual(commits, ['new']);
  const current = state.beginMemoryRequest(order, 'brain');
  assert.equal(state.commitMemoryRequestIfCurrent(order, 'brain', current, false, () => commits.push('unmounted')), false);
  assert.deepEqual(commits, ['new']);
});

test('search ordering rejects stale sequence and changed query', () => {
  assert.equal(
    state.shouldApplySearchResult({ seq: 1, latestSeq: 2, issuedQuery: 'alpha', currentQuery: 'alpha' }),
    false,
  );
  assert.equal(
    state.shouldApplySearchResult({ seq: 2, latestSeq: 2, issuedQuery: 'alpha', currentQuery: 'beta' }),
    false,
  );
  assert.equal(
    state.shouldApplySearchResult({ seq: 2, latestSeq: 2, issuedQuery: ' alpha ', currentQuery: 'alpha' }),
    true,
  );
});

                                                                                 
test('memory event refresh plan covers audit status overview and both searches', () => {
  const plan = state.memoryEventRefreshPlan(' brain query ', ' legacy query ');
  assert.deepEqual(plan.scopes, ['audit', 'status', 'overview', 'brainSearch', 'legacySearch']);
  assert.equal(plan.brainSearchQuery, 'brain query');
  assert.equal(plan.legacySearchQuery, 'legacy query');
  const blank = state.memoryEventRefreshPlan(' ', ' ');
  assert.deepEqual(blank.scopes, ['audit', 'status', 'overview', 'brainSearch', 'legacySearch']);
  assert.equal(blank.brainSearchQuery, null);
  assert.equal(blank.legacySearchQuery, null);
});

await testAsync('real event controllers refresh every truth surface', async () => {
  const calls = [];
  const callbacks = {
    loadAuditStatus: async () => { calls.push('audit/status'); },
    loadOverview: async () => { calls.push('overview/core'); },
    refreshBrainSearch: async (query) => { calls.push(`brain:${query}`); },
    refreshLegacySearch: async (query) => { calls.push(`legacy:${query}`); },
  };
  const refresh = () => state.dispatchMemoryTruthRefresh('brain q', 'legacy q', callbacks);
  let appliedMode = null;
  state.dispatchMemoryModeEvent('episodes', (mode) => { appliedMode = mode; }, refresh);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(appliedMode, 'episodes');
  assert.deepEqual(calls.sort(), ['audit/status', 'brain:brain q', 'legacy:legacy q', 'overview/core'].sort());
  calls.length = 0;
  let appliedEntry = undefined;
  state.dispatchMemoryWriteEvent(null, (entry) => { appliedEntry = entry; }, refresh);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(appliedEntry, null);
  assert.deepEqual(calls.sort(), ['audit/status', 'brain:brain q', 'legacy:legacy q', 'overview/core'].sort());
});

test('auto-write event reducer patches full entries and leaves refresh-only events untouched', () => {
  const before = [{ id: 'a', claim: 'old', pinned: false }];
  assert.deepEqual(state.applyAutoWriteEvent(before, null), before);
  assert.deepEqual(
    state.applyAutoWriteEvent(before, { id: 'a', claim: 'new', pinned: true }),
    [{ id: 'a', claim: 'new', pinned: true }],
  );
  assert.deepEqual(
    state.applyAutoWriteEvent(before, { id: 'b', claim: 'second' }),
    [{ id: 'b', claim: 'second' }, ...before],
  );
});

                                                                              
                                                                             
test('record locks canonicalize auto and semantic episode aliases', () => {
  const locks = new Set();
  const auto = state.canonicalRecordActionKeys({
    surface: 'auto',
    id: 'audit-1',
    target: 'episode-7',
    claim: 'same durable episode',
  });
  const semantic = state.canonicalRecordActionKeys({
    surface: 'episode',
    id: 'episode-7',
    claim: 'same durable episode',
  });
  const begun = state.tryBeginActionKeys(locks, auto);
  assert.equal(begun.ok, true);
  assert.equal(state.actionKeysBusy(begun.next, semantic), true);
  assert.equal(state.tryBeginActionKeys(begun.next, semantic).ok, false);
});

test('record locks canonicalize KV, core index/text, and native path aliases', () => {
  const kvAuto = state.canonicalRecordActionKeys({ surface: 'auto', target: 'project:theme' });
  const kvHit = state.canonicalRecordActionKeys({ surface: 'kv', scope: 'project', key: 'theme' });
  assert.ok(kvAuto.some((key) => kvHit.includes(key)), 'KV aliases must overlap');

  const coreRow = state.canonicalRecordActionKeys({
    surface: 'core', index: 2, claim: '- [fact] durable line', workspaceDir: 'C:\\Work\\Apex',
  });
  const coreHit = state.canonicalRecordActionKeys({
    surface: 'core', key: 'entry 2', fullText: '- [fact] durable line', workspaceDir: 'c:/work/apex/',
  });
  assert.ok(coreRow.some((key) => coreHit.includes(key)), 'core aliases must overlap');

  const pathA = state.canonicalRecordActionKeys({ surface: 'core', source: 'C:\\Work\\Apex\\.apex\\MEMORY.md' });
  const pathB = state.canonicalRecordActionKeys({ surface: 'core', source: 'c:/work/apex/.apex/memory.md/' });
  assert.ok(pathA.some((key) => pathB.includes(key)), 'native paths must normalize');
  const uncA = state.canonicalRecordActionKeys({ surface: 'core', source: '\\\\Server\\Share\\MEMORY.md' });
  const uncB = state.canonicalRecordActionKeys({ surface: 'core', source: '//server/share/memory.md/' });
  assert.ok(uncA.some((key) => uncB.includes(key)), 'UNC paths must normalize');
  const uri = state.canonicalRecordActionKeys({ surface: 'core', source: 'file:///C:/Work/Apex/.apex/MEMORY.md' });
  assert.ok(pathA.some((key) => uri.includes(key)), 'file URIs must normalize to native paths');
});

test('alias locks release all keys and unrelated records remain concurrent', () => {
  const a = state.canonicalRecordActionKeys({ surface: 'episode', id: 'a' });
  const b = state.canonicalRecordActionKeys({ surface: 'episode', id: 'b' });
  const begun = state.tryBeginActionKeys(new Set(), a);
  assert.equal(state.tryBeginActionKeys(begun.next, b).ok, true);
  const released = state.endActionKeys(begun.next, begun.keys);
  assert.equal(state.actionKeysBusy(released, a), false);
});

test('partial preload/IPC contracts fail closed', () => {
  const complete = Object.fromEntries(state.REQUIRED_BRAIN_METHODS.map((name) => [name, () => undefined]));
  const capabilities = {
    version: state.BRAIN_CONTRACT_VERSION,
    capabilities: [...state.REQUIRED_BRAIN_HOST_CAPABILITIES],
  };
  assert.equal(state.isBrainContractComplete(complete), true);
  assert.equal(state.brainContractReady({ api: complete, capabilities, statusLoaded: true, auditLoaded: true }), true);
  assert.equal(state.brainContractReady({ api: complete, capabilities, statusLoaded: false, auditLoaded: true }), false);
  assert.equal(state.brainContractReady({ api: { ...complete, pin: undefined }, capabilities, statusLoaded: true, auditLoaded: true }), false);
  assert.equal(state.brainContractReady({ api: complete, capabilities: null, statusLoaded: true, auditLoaded: true }), false);
  assert.equal(
    state.brainContractReady({
      api: complete,
      capabilities: { ...capabilities, capabilities: capabilities.capabilities.filter((name) => name !== 'memory:pin') },
      statusLoaded: true,
      auditLoaded: true,
    }),
    false,
  );
});

test('preload memory events reject malformed runtime payloads', () => {
  assert.equal(state.validateAutoModePayload('on'), 'on');
  assert.equal(state.validateAutoModePayload('ON'), null);
  assert.equal(state.validateAutoModePayload('bogus'), null);
  assert.deepEqual(state.validateAutoWriteChangePayload(null), { ok: true, entry: null });
  assert.deepEqual(state.validateAutoWriteChangePayload(undefined), { ok: false });
  assert.deepEqual(state.validateAutoWriteChangePayload({}), { ok: false });
  assert.deepEqual(state.validateAutoWriteChangePayload({ id: 7 }), { ok: false });
  const valid = {
    id: 'audit-1', ts: 123, sessionId: 'session-1', workspaceDir: 'C:/work',
    hook: 'turn-end', surface: 'episode', target: 'episode-7', claim: 'durable fact',
  };
  assert.deepEqual(state.validateAutoWriteChangePayload(valid), { ok: true, entry: valid });
  assert.deepEqual(state.validateAutoWriteChangePayload({ ...valid, pinned: 'yes' }), { ok: false });
});

test('anchored numeric parsing rejects numeric prefixes and exponent syntax', () => {
  assert.equal(state.parseBoundedInteger('500', 20, 1, 500), 500);
  assert.equal(state.parseBoundedInteger('500junk', 20, 1, 500), 20);
  assert.equal(state.parseBoundedInteger('1e2', 20, 1, 500), 20);
  assert.equal(state.parseBoundedInteger(12.5, 20, 1, 500), 20);
  assert.equal(state.parseBoundedInteger('900', 20, 1, 500), 500);
  assert.equal(state.MEMORY_AUDIT_REQUEST_LIMIT, 500);
});

test('counter fallback never undercounts a truncated or unknown sample', () => {
  const host = state.resolveHonestCounters({ writes24h: 27, undone24h: 3, sampleSize: 20 });
  assert.deepEqual([host.writes24h, host.undone24h, host.known], [27, 3, true]);
  const unknown = state.resolveHonestCounters({ sampleSize: 20, rowWrites24h: 20, rowUndone24h: 1 });
  assert.deepEqual([unknown.writes24h, unknown.undone24h, unknown.known], [null, null, false]);
  const complete = state.resolveHonestCounters({
    sampleSize: 2, allowRowDerive: true, rowWrites24h: 2, rowUndone24h: 1,
  });
  assert.deepEqual([complete.writes24h, complete.undone24h, complete.known], [2, 1, true]);
});

test('destructive controls expose busy state and deterministic focus recovery', () => {
  const idle = state.memoryActionControlState(state.MEMORY_CENTER_A11Y.coreEvict, false);
  const active = state.memoryActionControlState(state.MEMORY_CENTER_A11Y.kvDelete, true);
  assert.equal(state.a11yControlOk(idle), true);
  assert.equal(state.a11yControlOk(active), true);
  assert.equal(active.ariaBusy, true);
  assert.equal(active.disabled, true);
  assert.equal(state.focusRecoveryIndex(1, 3), 1);
  assert.equal(state.focusRecoveryIndex(2, 3), 1);
  assert.equal(state.focusRecoveryIndex(0, 1), null);
});

test('mutation busy ends before slow refresh and pin fails closed', () => {
  assert.equal(state.mutationBusyEndsBeforeRefresh(['begin', 'end', 'refresh']), true);
  assert.equal(state.mutationBusyEndsBeforeRefresh(['begin', 'refresh', 'end']), false);
  assert.equal(state.pinFailsClosedWhenHostMissing(undefined), true);
  assert.equal(state.pinFailsClosedWhenHostMissing(() => undefined), false);
});

                                                                               
test('main owns the complete Memory Center IPC contract', () => {
  for (const channel of [
    'memoryCenter:overview', 'memoryCenter:search', 'memoryCenter:coreEdit',
    'memoryCenter:kvDelete', 'memoryCenter:export', 'memoryCenter:import',
  ]) sourceHas(main, `ipcMain.handle('${channel}'`);
  sourceHas(main, "runSemanticTool('memory_search_semantic'");
  sourceHas(main, 'editCoreMemory(ws, action');
  sourceHas(main, 'appendProjectMemoryLine(ws');
  sourceHas(main, "format !== 'apex-memory-export'");
  sourceHas(main, 'sanitized.entry.ts > cur.ts');
  sourceHas(main, 'have.has(episode.id)');
  const manifestHandler = ipcMainHandler('memory:brainCapabilities');
  assert.ok(manifestHandler, 'main must expose the authoritative Brain capability manifest before renderer actions can enable');
  const manifestSource = manifestHandler.getText(mainAst);
  assert.ok(
    manifestSource.includes('BRAIN_CONTRACT_VERSION') || /\bversion\s*:\s*1\b/.test(manifestSource),
    'Brain manifest must return contract version 1',
  );
  if (!manifestSource.includes('REQUIRED_BRAIN_HOST_CAPABILITIES')) {
    for (const capability of state.REQUIRED_BRAIN_HOST_CAPABILITIES) {
      assert.ok(manifestSource.includes(`'${capability}'`) || manifestSource.includes(`"${capability}"`), `Brain manifest missing ${capability}`);
    }
  }
  for (const capability of state.REQUIRED_BRAIN_HANDLER_CAPABILITIES) {
    assert.ok(ipcMainHandler(capability), `Brain manifest advertises ${capability} without a real ipcMain.handle`);
  }
});

test('preload bridges and validates the event contract', () => {
  for (const channel of [
    'memoryCenter:overview', 'memoryCenter:search', 'memoryCenter:coreEdit',
    'memoryCenter:kvDelete', 'memoryCenter:export', 'memoryCenter:import',
    'memory:brainCapabilities',
    'memory:auto-mode-changed', 'memory:auto-writes-changed',
  ]) sourceHas(preload, channel);
  sourceHas(preload, 'validateAutoModePayload');
  sourceHas(preload, 'validateBrainCapabilityManifest');
  sourceHas(preload, 'validateAutoWriteChangePayload');
  sourceHas(preload, 'parseBoundedInteger');
  sourceMatches(preload, /removeListener\(\s*['"]memory:auto-mode-changed['"]/);
  sourceMatches(preload, /removeListener\(\s*['"]memory:auto-writes-changed['"]/);
});

test('renderer structurally uses executable event and race controllers', () => {
  const refreshCommits = callNodes(namedFunction('refresh'), 'commitMemoryRequestIfCurrent');
  assert.equal(refreshCommits.length, 2, 'refresh success and error branches must each use the commit gate');
  assert.equal(refreshCommits.some((call) => nodeCalls(call, 'setOv')), true, 'refresh success gate must own setOv');
  assert.equal(refreshCommits.some((call) => nodeCalls(call, 'onErr')), true, 'refresh error gate must own onErr');
  const brainCommits = callNodes(namedFunction('loadBrain'), 'commitMemoryRequestIfCurrent');
  assert.equal(
    brainCommits.some((call) => nodeCalls(call, 'brainContractReady')),
    true,
    'loadBrain final truth commit must own readiness and state writes',
  );
  assert.equal(refreshControllerWiringOk(), true, 'full refresh must wire all four real renderer callbacks');
  for (const action of ['undoWrite', 'promoteEntry', 'evictCoreByMatch', 'evictCore', 'replaceCore', 'deleteKv']) {
    assert.equal(nodeCalls(namedFunction(action), 'restoreMemoryActionFocus'), true, `${action} must restore focus`);
  }
  const modeDispatch = subscriptionDispatcherCall('onModeChanged', 'dispatchMemoryModeEvent');
  const writeDispatch = subscriptionDispatcherCall('onWritesChanged', 'dispatchMemoryWriteEvent');
  assert.equal(callHasIdentifierArgument(modeDispatch, 2, 'refreshAllMemoryTruth'), true);
  assert.equal(callHasIdentifierArgument(writeDispatch, 2, 'refreshAllMemoryTruth'), true);
  sourceHas(center, 'canonicalRecordActionKeys');
  sourceHas(center, 'memoryActionControlState');
  sourceHas(center, 'restoreMemoryActionFocus');
  assert.equal(center.includes("if (tab !== 'brain') return;"), false, 'memory events must refresh every active Memory Center tab');
  sourceHas(center, 'aria-busy={coreEvictState.ariaBusy || undefined}');
  sourceHas(center, 'aria-busy={kvDeleteState.ariaBusy || undefined}');
  sourceHas(center, 'aria-live="polite"');
  sourceHas(center, 'onSubmit={(event) =>');
  sourceHas(center, 'brainReady !== true');
  sourceHas(modal, 'window.api.memory.exportAll()');
  sourceHas(modal, 'window.api.memory.importAll()');
});

test('renderer mutation probes break event dispatch and async commit structure', () => {
  const parseMutation = (name, text) =>
    ts.createSourceFile(`MemoryCenter.${name}.tsx`, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  const noRefreshSuccess = parseMutation(
    'no-refresh-success',
    center.replace(
      "commitMemoryRequestIfCurrent(requestOrderRef.current, 'overview', seq, mountedRef.current, () => {\n        setOv(next);",
      "removedCommitGate(requestOrderRef.current, 'overview', seq, mountedRef.current, () => {\n        setOv(next);",
    ),
  );
  assert.equal(
    callNodes(namedFunction('refresh', noRefreshSuccess), 'commitMemoryRequestIfCurrent')
      .some((call) => nodeCalls(call, 'setOv')),
    false,
  );

  const noBrainFinal = parseMutation(
    'no-brain-final',
    center.replace(
      "commitMemoryRequestIfCurrent(requestOrderRef.current, 'brain', seq, mountedRef.current, () => {\n      if (rows)",
      "removedCommitGate(requestOrderRef.current, 'brain', seq, mountedRef.current, () => {\n      if (rows)",
    ),
  );
  assert.equal(
    callNodes(namedFunction('loadBrain', noBrainFinal), 'commitMemoryRequestIfCurrent')
      .some((call) => nodeCalls(call, 'brainContractReady')),
    false,
  );

  const noModeRefresh = parseMutation(
    'no-mode-refresh',
    center.replace(
      /(dispatchMemoryModeEvent\([\s\S]*?)(refreshAllMemoryTruth)(,\s*\);)/,
      '$1async () => undefined$3',
    ),
  );
  assert.equal(
    callHasIdentifierArgument(
      subscriptionDispatcherCall('onModeChanged', 'dispatchMemoryModeEvent', noModeRefresh),
      2,
      'refreshAllMemoryTruth',
    ),
    false,
  );

  const noWriteRefresh = parseMutation(
    'no-write-refresh',
    center.replace(
      /(dispatchMemoryWriteEvent<MemoryAutoWrite>\([\s\S]*?)(refreshAllMemoryTruth)(,\s*\);)/,
      '$1async () => undefined$3',
    ),
  );
  assert.equal(
    callHasIdentifierArgument(
      subscriptionDispatcherCall('onWritesChanged', 'dispatchMemoryWriteEvent', noWriteRefresh),
      2,
      'refreshAllMemoryTruth',
    ),
    false,
  );

  const partialRefresh = parseMutation(
    'partial-refresh',
    center.replace('loadOverview: refresh,', 'loadOverview: async () => undefined,'),
  );
  assert.equal(refreshControllerWiringOk(partialRefresh), false);
});

test('foreground search cleanup survives background sequence races for Brain and legacy', () => {
  for (const channel of ['brainSearch', 'legacySearch']) {
    const order = state.createMemoryRequestOrder();
    const foreground = state.beginMemoryRequest(order, channel);
    state.beginMemoryRequest(order, channel);
    assert.equal(
      state.isMemoryRequestCurrent(order, channel, foreground),
      false,
      `${channel} foreground result must be stale after a background refresh`,
    );
    assert.equal(
      state.shouldClearForegroundSearch({
        mounted: true,
        isBackground: false,
        foregroundToken: 1,
        latestForegroundToken: 1,
      }),
      true,
      `${channel} foreground request must still clear its spinner`,
    );
    assert.equal(state.shouldClearForegroundSearch({
      mounted: false, isBackground: false, foregroundToken: 1, latestForegroundToken: 1,
    }), false);
    assert.equal(state.shouldClearForegroundSearch({
      mounted: true, isBackground: true, foregroundToken: null, latestForegroundToken: 1,
    }), false);
    assert.equal(state.shouldClearForegroundSearch({
      mounted: true, isBackground: false, foregroundToken: 1, latestForegroundToken: 2,
    }), false, `${channel} older foreground request must not clear a newer foreground spinner`);
    assert.equal(state.shouldClearForegroundSearch({
      mounted: true, isBackground: false, foregroundToken: 2, latestForegroundToken: 2,
    }), true, `${channel} latest foreground request owns spinner cleanup`);
  }
});

test('renderer cleanup mutations reject sequence-gated Brain and legacy finally blocks', () => {
  assert.equal(foregroundSearchCleanupIsRequestOwned('runBrainSearch', 'setBSearching', centerAst), true);
  assert.equal(foregroundSearchCleanupIsRequestOwned('runSearch', 'setSearching', centerAst), true);
  const oldBrain = parseCenterMutation(
    'old-brain-cleanup',
    center.replace(
      /if \(shouldClearForegroundSearch\(\{\s*mounted: mountedRef\.current,\s*isBackground,\s*foregroundToken,\s*latestForegroundToken: brainSearchForegroundRef\.current,\s*\}\)\) \{\s*setBSearching\(false\);/,
      "if (isMemoryRequestCurrent(requestOrderRef.current, 'brainSearch', seq) && mountedRef.current && !isBackground) {\n        setBSearching(false);",
    ),
  );
  const oldLegacy = parseCenterMutation(
    'old-legacy-cleanup',
    center.replace(
      /if \(shouldClearForegroundSearch\(\{\s*mounted: mountedRef\.current,\s*isBackground,\s*foregroundToken,\s*latestForegroundToken: legacySearchForegroundRef\.current,\s*\}\)\) \{\s*setSearching\(false\);/,
      "if (isMemoryRequestCurrent(requestOrderRef.current, 'legacySearch', seq) && mountedRef.current && !isBackground) {\n        setSearching(false);",
    ),
  );
  assert.equal(foregroundSearchCleanupIsRequestOwned('runBrainSearch', 'setBSearching', oldBrain), false);
  assert.equal(foregroundSearchCleanupIsRequestOwned('runSearch', 'setSearching', oldLegacy), false);
});

test('transient Brain loads preserve readiness and render an honest retry state', () => {
  assert.equal(state.resolveBrainReadinessAfterLoad(true, true, true), true);
  assert.equal(state.resolveBrainReadinessAfterLoad(null, true, true), null);
  assert.equal(state.resolveBrainReadinessAfterLoad(true, false, false), false);
  assert.equal(state.resolveBrainReadinessAfterLoad(false, true, false), true);
  assert.equal(brainTransientLoadUiOk(centerAst), true);
  const misleading = parseCenterMutation(
    'misleading-transient-load',
    center.replace(
      'resolveBrainReadinessAfterLoad(previousReady, ready, transientError != null)',
      'ready',
    ),
  );
  assert.equal(brainTransientLoadUiOk(misleading), false);
});

test('advertised Brain handler mutation fails when memory:pin is deleted', () => {
  assert.equal(advertisedBrainHandlersExist(mainAst), true);
  const withoutPinText = main.replace(
    "ipcMain.handle('memory:pin', (_e, input: MemoryMutationPayload) => pinMemoryEntry(input || {}));",
    '// mutation: memory:pin handler deleted while manifest remains',
  );
  assert.notEqual(withoutPinText, main, 'memory:pin mutation must change main source');
  const withoutPin = ts.createSourceFile(
    path.join(root, 'electron/main.without-pin.ts'),
    withoutPinText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  assert.equal(advertisedBrainHandlersExist(withoutPin), false);
});

test('shared types expose durable truth and optional action aliases', () => {
  for (const field of ['promoted?: boolean', 'promotedAt?: number', 'fullText?: string', 'target?: string']) {
    sourceHas(types, field);
  }
  sourceHas(types, 'brainCapabilities?: () => Promise<MemoryBrainCapabilityManifest>');
  sourceHas(types, 'onAutoWritesChanged?: (cb: (entry: MemoryAutoWrite | null) => void) => () => void');
});

const BAD = /[\u2013\u2014\u2018\u2019\u201c\u201d]/;
test('owned Memory Center surfaces stay ASCII', () => {
  assert.equal(BAD.test(center), false);
  assert.equal(BAD.test(read('src/lib/memoryCenterState.ts')), false);
  assert.equal(BAD.test(read('scripts/check-memory-center.mjs')), false);
});

if (failures.length) {
  for (const failure of failures) console.error(`check:memory-center FAIL: ${failure}`);
  console.error(`check:memory-center SUMMARY passed=${passed} failed=${failures.length}`);
  process.exit(1);
}

console.log(`check:memory-center OK (${passed} executable contracts)`);
