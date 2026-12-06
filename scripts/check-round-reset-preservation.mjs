#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const mainSource = fs.readFileSync(mainPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const sourceFile = parse(mainSource, 'electron/main.ts');
const workflowPath = path.join(root, 'src', 'components', 'WorkflowPanel.tsx');
const workflowSource = fs.readFileSync(workflowPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const workflowFile = parse(workflowSource, 'src/components/WorkflowPanel.tsx');
const appPath = path.join(root, 'src', 'App.tsx');
const appSource = fs.readFileSync(appPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const appFile = parse(appSource, 'src/App.tsx');
const sessionsPath = path.join(root, 'src', 'stores', 'sessions.ts');
const sessionsSource = fs.readFileSync(sessionsPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const sessionsFile = parse(sessionsSource, 'src/stores/sessions.ts');
const sessionMergePath = path.join(root, 'electron', 'sessionIndexMerge.ts');
const sessionMergeSource = fs.readFileSync(sessionMergePath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const chatPanePath = path.join(root, 'src', 'components', 'ChatPane.tsx');
const chatPaneSource = fs.readFileSync(chatPanePath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const preloadPath = path.join(root, 'electron', 'preload.ts');
const preloadSource = fs.readFileSync(preloadPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const preloadFile = parse(preloadSource, 'electron/preload.ts');
const mobilePortalHostPath = path.join(root, 'electron', 'mobilePortal.ts');
const mobilePortalHostSource = fs.readFileSync(mobilePortalHostPath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const mobilePortalHostFile = parse(mobilePortalHostSource, 'electron/mobilePortal.ts');
const mobilePath = path.join(root, 'mobile-portal', 'web', 'app.js');
const mobileSource = fs.readFileSync(mobilePath, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const mobileFile = parse(mobileSource, 'mobile-portal/web/app.js');
const rendererTypesSource = fs.readFileSync(path.join(root, 'src', 'types.ts'), 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const electronDeclarationsSource = fs.readFileSync(path.join(root, 'node_modules', 'electron', 'electron.d.ts'), 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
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

function parse(source, fileName) {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind);
  const errors = file.parseDiagnostics.filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${fileName} must parse without TypeScript diagnostics`);
  return file;
}

function visit(node, callback) {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}

function unwrap(node) {
  let current = node;
  while (current && (ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isAwaitExpression(current))) {
    current = current.expression;
  }
  return current;
}

function callName(node) {
  if (!ts.isCallExpression(node)) return '';
  const expression = unwrap(node.expression);
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return '';
}

function propertyName(node) {
  if (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) {
    if (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) return node.name.text;
  }
  if (ts.isShorthandPropertyAssignment(node)) return node.name.text;
  return '';
}

function namedFunction(name) {
  let found = null;
  visit(sourceFile, (node) => {
    if (!found && ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
  });
  assert.ok(found?.body, `missing production function ${name}`);
  return found;
}

function topLevelFunction(file, name) {
  const found = file.statements.find((statement) => ts.isFunctionDeclaration(statement)
    && statement.name?.text === name);
  assert.ok(found?.body, `missing top-level ${name}`);
  return found;
}

async function assertRendererQuitFlushBarrier(
  mainText = mainSource,
  appText = appSource,
  label = 'production-renderer-quit-flush',
) {
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const acceptedNode = topLevelFunction(parsedMain, 'rendererQuitFlushAccepted');
  const acceptedModule = await compileFixture(
    acceptedNode.getText(parsedMain).replace(/^function\s+/, 'export function '),
    `${label}-receipt`,
  );
  const accepts = acceptedModule.rendererQuitFlushAccepted;
  assert.equal(accepts(0, []), true, `${label}: no live renderer must not block quit`);
  assert.equal(accepts(2, [{ ok: true }, { ok: true }]), true,
    `${label}: durable all-renderer receipts were rejected`);
  assert.equal(accepts(2, [{ ok: true }, { ok: false }]), false,
    `${label}: one false renderer receipt was accepted`);
  assert.equal(accepts(2, [{ ok: true }]), false,
    `${label}: one missing renderer receipt was accepted`);

  const flushNode = topLevelFunction(parsedMain, 'flushRendererSessionsBeforeQuit');
  const flushText = flushNode.getText(parsedMain);
  assert.match(flushText, /liveAppRenderersForQuit\(\)/,
    `${label}: quit flush does not inventory every live app renderer`);
  assert.match(flushText, /Promise\.all\(/,
    `${label}: quit flush does not await every registered renderer receipt`);
  assert.doesNotMatch(flushText, /targets\.slice\(/,
    `${label}: quit flush truncates the registered renderer inventory`);
  assert.match(flushText, /portalRendererRequest\(\s*['"]flushBeforeQuit['"]/,
    `${label}: quit flush does not request the renderer durability barrier`);
  assert.match(flushText, /rendererQuitFlushAccepted\(/,
    `${label}: quit flush bypasses the fail-closed receipt classifier`);

  const appHandlerStart = appText.indexOf("} else if (kind === 'flushBeforeQuit') {");
  assert.ok(appHandlerStart >= 0, `${label}: App has no flushBeforeQuit portal request`);
  const appHandlerEnd = appText.indexOf('} else if (kind ===', appHandlerStart + 1);
  const appHandler = appText.slice(appHandlerStart, appHandlerEnd >= 0 ? appHandlerEnd : undefined);
  assert.match(appHandler, /data\s*=\s*\{\s*ok:\s*await forcePersist(?:Now|UntilQuiet)\(\)\s*\}\s*;/,
    `${label}: App does not await the final session durability receipt`);

  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  assert.ok(quitStart >= 0, `${label}: main before-quit owner is missing`);
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /await runQuitSessionPersistenceTransaction\([\s\S]{0,300}?flushRendererSessionsBeforeQuit/,
    `${label}: before-quit does not await renderer durability through the quit transaction`);
  const transactionText = topLevelFunction(parsedMain, 'runQuitSessionPersistenceTransaction').getText(parsedMain);
  const firstFlush = transactionText.indexOf('await flushRenderers()');
  const quiesce = transactionText.indexOf('await quiesceProducers()');
  const secondFlush = transactionText.indexOf('await flushRenderers()', firstFlush + 1);
  const closeCall = transactionText.indexOf('closePersistence()');
  assert.ok(firstFlush >= 0 && quiesce > firstFlush && secondFlush > quiesce && closeCall > secondFlush,
    `${label}: renderer flush, producer drain, final flush, and store close are not strictly ordered`);
}

async function assertFailedQuitPreservesAutoResumeOwnership(
  mainText = mainSource,
  label = 'production-failed-quit-ownership',
) {
  const parsedMain = parse(mainText, 'failed-quit-ownership.ts');
  const transactionText = topLevelFunction(parsedMain, 'runQuitSessionPersistenceTransaction').getText(parsedMain);
  const flushAwait = transactionText.indexOf('await flushRenderers()');
  const quiesceAt = transactionText.indexOf('quiesceProducers()');
  assert.ok(flushAwait >= 0 && quiesceAt > flushAwait,
    'failed renderer flush already destroyed auto-resume epochs or controllers');

  const actionNode = topLevelFunction(parsedMain, 'quitPersistenceOutcomeAction');
  const actionModule = await compileFixture(
    `type QuitSessionPersistenceOutcome = 'preflight-failed' | 'producer-drain-failed' | 'final-flush-failed' | 'close-failed' | 'committed';\n${actionNode.getText(parsedMain).replace(/^function\s+/, 'export function ')}`,
    `${label}-outcome-action`,
  );
  const action = actionModule.quitPersistenceOutcomeAction;
  assert.equal(action('preflight-failed', false), 'cancel',
    `${label}: reversible preflight failure did not reopen unchanged ownership`);
  assert.equal(action('producer-drain-failed', true), 'retry',
    `${label}: producer-drain failure reopened after quiescence began`);
  assert.equal(action('final-flush-failed', true), 'retry',
    `${label}: final-flush failure reopened after producer ownership was stopped`);
  assert.equal(action('preflight-failed', true), 'retry',
    `${label}: a retrying committed quit treated a later flush failure as reversible`);
  assert.equal(action('committed', true), 'commit',
    `${label}: committed persistence transaction did not terminate quit retry`);

  const quiesceText = topLevelFunction(parsedMain, 'quiesceSessionProducersForQuit').getText(parsedMain);
  assert.match(quiesceText, /abortAccountUsageProbes\(\)/,
    'producer quiescence does not own account probe teardown');
  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /settleQuitPersistenceUntilTerminal\(/,
    `${label}: before-quit does not delegate reversible versus committed failure to the bounded terminal owner`);
  assert.doesNotMatch(quitText, /persistenceOutcome !== 'committed'[\s\S]{0,260}?isQuittingForReal = false/,
    `${label}: every non-committed outcome still reopens admission after destructive quiescence`);
}

async function assertQuitTerminalLifecycle(
  mainText = mainSource,
  label = 'production-quit-terminal-lifecycle',
) {
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const outcomeType = "type QuitSessionPersistenceOutcome = 'preflight-failed' | 'producer-drain-failed' | 'final-flush-failed' | 'close-failed' | 'committed';";
  const transactionNode = topLevelFunction(parsedMain, 'runQuitSessionPersistenceTransaction');
  const transactionModule = await compileFixture(
    `${outcomeType}\n${transactionNode.getText(parsedMain).replace(/^export\s+/, '').replace(/^async\s+function\s+/, 'export async function ')}`,
    `${label}-transaction`,
  );
  const events = [];
  const closeFailure = await transactionModule.runQuitSessionPersistenceTransaction(
    async () => { events.push('flush'); return true; },
    async () => { events.push('quiesce'); return true; },
    async () => { events.push('close'); throw new Error('close failed'); },
  );
  assert.deepEqual({ closeFailure, events }, {
    closeFailure: 'close-failed',
    events: ['flush', 'quiesce', 'flush', 'close'],
  }, `${label}: rejected persistence close was misclassified as committed`);

  const actionNode = topLevelFunction(parsedMain, 'quitPersistenceOutcomeAction');
  const settleNode = topLevelFunction(parsedMain, 'settleQuitPersistenceUntilTerminal');
  const terminalModule = await compileFixture(
    `${outcomeType}\n${actionNode.getText(parsedMain)}\n${settleNode.getText(parsedMain).replace(/^export\s+/, '').replace(/^async\s+function\s+/, 'export async function ')}`,
    `${label}-bounded-settlement`,
  );
  const settle = terminalModule.settleQuitPersistenceUntilTerminal;
  const immediate = await settle(async () => ({ outcome: 'preflight-failed', quiescenceStarted: false }), async () => {}, 4);
  assert.deepEqual(immediate, { status: 'cancelled', outcome: 'preflight-failed', attempts: 1 },
    `${label}: reversible preflight failure did not cancel immediately`);
  const waits = [];
  let attempt = 0;
  const recovered = await settle(async () => {
    attempt += 1;
    return { outcome: attempt < 3 ? 'final-flush-failed' : 'committed', quiescenceStarted: true };
  }, async (delayMs) => { waits.push(delayMs); }, 4);
  assert.deepEqual({ recovered, waits }, {
    recovered: { status: 'committed', outcome: 'committed', attempts: 3 },
    waits: [250, 500],
  }, `${label}: bounded retry did not preserve ownership through a recoverable failure`);
  let failedAttempts = 0;
  const exhausted = await settle(async () => {
    failedAttempts += 1;
    return { outcome: 'close-failed', quiescenceStarted: true };
  }, async () => {}, 3);
  assert.deepEqual({ exhausted, failedAttempts }, {
    exhausted: { status: 'cancelled', outcome: 'close-failed', attempts: 3 },
    failedAttempts: 3,
  }, `${label}: permanent close failure did not terminate after the exact retry bound`);

  const quiesceText = topLevelFunction(parsedMain, 'quiesceSessionProducersForQuit').getText(parsedMain);
  assert.match(quiesceText, /quiesceParentAutoResumeForQuit\(\)/,
    `${label}: producer prepare does not retain auto-resume ownership`);
  assert.doesNotMatch(quiesceText, /stopParentAutoResumeForQuit\(\)/,
    `${label}: reversible producer prepare destroys auto-resume ownership`);
  assert.doesNotMatch(quiesceText, /codexBridge\.stopForQuit\(\)/,
    `${label}: reversible producer prepare permanently disables Codex`);
  const restoreText = topLevelFunction(parsedMain, 'restoreSessionProducersAfterQuitCancellation').getText(parsedMain);
  assert.match(restoreText, /resumeParentAutoResumeAfterQuitCancellation\(\)/,
    `${label}: terminal cancellation does not restore deferred auto-resume ownership`);
  assert.match(restoreText, /elxrDaemonResumeIfArmed\(\)/,
    `${label}: terminal cancellation does not restore an armed ELXR timer`);
  const elxrResumeText = topLevelFunction(parsedMain, 'elxrDaemonResumeIfArmed').getText(parsedMain);
  assert.doesNotMatch(elxrResumeText, /elxrDaemonStopTimer\(\)/,
    `${label}: ELXR restoration reuses destructive operator-stop semantics`);

  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /await settleQuitPersistenceUntilTerminal\(/,
    `${label}: before-quit bypasses the bounded terminal owner`);
  assert.doesNotMatch(quitText, /while \(true\)/,
    `${label}: before-quit still owns an infinite persistence retry loop`);
  assert.doesNotMatch(quitText, /closeSessionPersistenceForQuit\(\)[\s\S]{0,180}?\.catch\(/,
    `${label}: close rejection is swallowed before the transaction classifies it`);
  const settleAt = quitText.indexOf('await settleQuitPersistenceUntilTerminal(');
  const finalAutoResumeStopAt = quitText.indexOf('stopParentAutoResumeForQuit()', settleAt);
  const finalCodexStopAt = quitText.indexOf('await codexBridge.stopForQuit()', settleAt);
  assert.ok(settleAt >= 0 && finalAutoResumeStopAt > settleAt && finalCodexStopAt > settleAt,
    `${label}: irreversible provider teardown is not downstream of durable commit`);
  assert.match(quitText, /await restoreSessionProducersAfterQuitCancellation\(\)/,
    `${label}: terminal cancellation reopens admission without restoring prepared producers`);
}

async function assertQuitStoreAdmissionCut(
  mainText = mainSource,
  label = 'production-quit-store-admission-cut',
) {
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const beginNode = topLevelFunction(parsedMain, 'beginSessionPersistenceCloseForQuit');
  const reopenNode = topLevelFunction(parsedMain, 'reopenSessionPersistenceAfterFailedClose');
  const module = await compileFixture(
    `let sessionPersistenceQuitting = false;\n${beginNode.getText(parsedMain).replace(/^function\s+/, 'export function ')}\n${reopenNode.getText(parsedMain).replace(/^function\s+/, 'export function ')}\nexport function persistenceClosing() { return sessionPersistenceQuitting; }`,
    `${label}-gate`,
  );
  assert.equal(module.beginSessionPersistenceCloseForQuit(), true,
    `${label}: first close owner could not claim store admission`);
  assert.equal(module.persistenceClosing(), true,
    `${label}: claimed close did not reject later renderer writes`);
  assert.equal(module.beginSessionPersistenceCloseForQuit(), false,
    `${label}: a second close owner entered the same persistence cut`);
  module.reopenSessionPersistenceAfterFailedClose();
  assert.equal(module.persistenceClosing(), false,
    `${label}: failed pre-drain close did not reopen renderer persistence`);
  assert.equal(module.beginSessionPersistenceCloseForQuit(), true,
    `${label}: reopened persistence could not form a later exact close cut`);

  const closeText = topLevelFunction(parsedMain, 'closeSessionPersistenceForQuit').getText(parsedMain);
  const claimAt = closeText.indexOf('beginSessionPersistenceCloseForQuit()');
  const firstAwaitAt = closeText.indexOf('await ');
  const reopenAt = closeText.indexOf('reopenSessionPersistenceAfterFailedClose()');
  const physicalCloseAt = closeText.indexOf('sessionStoreClient.close(');
  assert.ok(claimAt >= 0 && firstAwaitAt > claimAt,
    `${label}: store admission is claimed only after close begins awaiting stale work`);
  assert.ok(reopenAt > claimAt && physicalCloseAt > reopenAt,
    `${label}: pre-drain failure cannot reopen admission before physical close begins`);
  const storeSetStart = mainText.indexOf("ipcMain.handle('store:set'");
  const storeSetEnd = mainText.indexOf("ipcMain.handle('", storeSetStart + 20);
  const storeSetText = mainText.slice(storeSetStart, storeSetEnd >= 0 ? storeSetEnd : undefined);
  const admissionAt = storeSetText.indexOf('const admittedBeforeQuitClose = !sessionPersistenceQuitting');
  const tailAt = storeSetText.indexOf('storeSetCommitTail.then(');
  const durableNoopAt = storeSetText.indexOf("return { ok: true, durable: true, skipped: 'quit-closed' as const }");
  assert.ok(admissionAt >= 0 && tailAt > admissionAt && durableNoopAt > tailAt,
    `${label}: store admission is not snapshotted before the ordered commit tail and durable late-write receipt`);
}

async function assertWindowsSessionEndDurability(
  mainText = mainSource,
  label = 'production-windows-session-end-durability',
) {
  assert.match(electronDeclarationsSource, /On Windows, this event will not be emitted if the app is closed due to[\s\S]{0,120}?shutdown\/restart[\s\S]{0,80}?logout/,
    `${label}: installed Electron contract no longer proves the before-quit gap`);
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const helperNode = topLevelFunction(parsedMain, 'requestWindowsSessionEndDurability');
  const module = await compileFixture(
    `let codexQuitBarrierComplete = false;\nlet windowsSessionEndQuitRequested = false;\nlet admissionCloses = 0;\nfunction closeSessionProducerAdmissionForQuit() { admissionCloses += 1; }\n${helperNode.getText(parsedMain).replace(/^function\s+/, 'export function ')}\nexport function setCommitted(value: boolean) { codexQuitBarrierComplete = value; }\nexport function readAdmissionCloses() { return admissionCloses; }`,
    `${label}-owner`,
  );
  let prevented = 0;
  let scheduled = 0;
  const event = { preventDefault() { prevented += 1; } };
  const immediate = (work) => work();
  assert.equal(module.requestWindowsSessionEndDurability(event, () => { scheduled += 1; }, immediate), true,
    `${label}: first Windows session-end event did not take durability ownership`);
  assert.equal(module.requestWindowsSessionEndDurability(event, () => { scheduled += 1; }, immediate), true,
    `${label}: duplicate window event did not join the existing durability owner`);
  assert.deepEqual({ prevented, scheduled }, { prevented: 2, scheduled: 1 },
    `${label}: duplicate window events did not delay both closes under one app quit request`);
  assert.equal(module.readAdmissionCloses(), 2,
    `${label}: Windows session end did not synchronously close producer admission`);
  module.setCommitted(true);
  assert.equal(module.requestWindowsSessionEndDurability(event, () => { scheduled += 1; }, immediate), false,
    `${label}: already committed quit still blocks Windows session termination`);
  assert.deepEqual({ prevented, scheduled }, { prevented: 2, scheduled: 1 },
    `${label}: committed quit mutated session-end ownership`);

  const registerText = topLevelFunction(parsedMain, 'registerAppWindow').getText(parsedMain);
  assert.match(registerText, /if \(\s*process\.platform\s*===\s*['"]win32['"]\s*\)[\s\S]{0,220}?w\.on\(['"]query-session-end['"]/,
    `${label}: every registered Apex renderer does not own the Windows session-end bridge`);
  assert.match(registerText, /requestWindowsSessionEndDurability\([\s\S]{0,160}?app\.quit\(\)/,
    `${label}: Windows query event does not route through normal app quit`);
  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /terminal\.status !== ['"]committed['"][\s\S]{0,320}?windowsSessionEndQuitRequested = false/,
    `${label}: cancelled durability does not rearm a later Windows session-end request`);
}

async function assertProvisionalQuitWakeOwnership(
  mainText = mainSource,
  label = 'production-provisional-quit-wake',
) {
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const mergeNode = topLevelFunction(parsedMain, 'mergeParentAutoResumeIntent');
  const retainNode = topLevelFunction(parsedMain, 'retainParentAutoResumeIntentWhileQuitting');
  const module = await compileFixture(
    `type ParentAutoResumeScheduleMode = 'coalesce' | 'backoff';\ninterface ParentAutoResumeIntent { mode: ParentAutoResumeScheduleMode; dueAt: number; }\ninterface ParentAutoResumeEpoch { active: boolean; timer?: unknown; timerIntent?: ParentAutoResumeIntent; deferredIntent?: ParentAutoResumeIntent; }\n${mergeNode.getText(parsedMain)}\n${retainNode.getText(parsedMain).replace(/^function\s+/, 'export function ')}`,
    `${label}-retain`,
  );
  const retain = module.retainParentAutoResumeIntentWhileQuitting;
  const idle = { active: false, timerIntent: { mode: 'coalesce', dueAt: 10 } };
  retain(idle, { mode: 'coalesce', dueAt: 20 });
  assert.deepEqual(idle.timerIntent, { mode: 'coalesce', dueAt: 20 },
    `${label}: provisional quit discarded a newer armed wake intent`);
  const active = { active: true, deferredIntent: { mode: 'coalesce', dueAt: 10 } };
  retain(active, { mode: 'backoff', dueAt: 50 });
  assert.deepEqual(active.deferredIntent, { mode: 'backoff', dueAt: 50 },
    `${label}: provisional quit discarded a wake that arrived during active work`);

  const armText = topLevelFunction(parsedMain, 'armParentAutoResumeEpoch').getText(parsedMain);
  assert.match(armText, /if \(isQuittingForReal\)\s*\{[\s\S]{0,160}?retainParentAutoResumeIntentWhileQuitting\(epoch, incoming\);[\s\S]{0,60}?return;/,
    `${label}: active completion clears its deferred wake through a no-op arm during provisional quit`);
  const timerStart = armText.indexOf('setTimeout(() => {');
  const quitCheck = armText.indexOf('if (isQuittingForReal) {', timerStart);
  const clearIntent = armText.indexOf('current.timerIntent = undefined', timerStart);
  assert.ok(quitCheck >= 0 && clearIntent > quitCheck,
    `${label}: timer callback consumes its exact wake intent before observing provisional quit`);
  const scheduleText = topLevelFunction(parsedMain, 'scheduleParentAutoResume').getText(parsedMain);
  assert.match(scheduleText, /if \(isQuittingForReal\)[\s\S]{0,180}?retainParentAutoResumeIntentWhileQuitting\(/,
    `${label}: wake scheduled during provisional quit is dropped instead of retained`);
  const resumeText = topLevelFunction(parsedMain, 'resumeParentAutoResumeAfterQuitCancellation').getText(parsedMain);
  assert.match(resumeText, /parentAutoResumeEpochs[\s\S]{0,500}?armParentAutoResumeEpoch\(/,
    `${label}: failed preflight does not rearm retained parent wake epochs`);
  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  const reopen = quitText.indexOf('isQuittingForReal = false');
  const restore = quitText.indexOf('await restoreSessionProducersAfterQuitCancellation()');
  const restoreText = topLevelFunction(parsedMain, 'restoreSessionProducersAfterQuitCancellation').getText(parsedMain);
  assert.ok(reopen >= 0 && restore > reopen,
    `${label}: preflight cancellation does not restore wake ownership after reopening admission`);
  assert.match(restoreText, /resumeParentAutoResumeAfterQuitCancellation\(\)/,
    `${label}: cancellation restore helper omits retained parent wake epochs`);
}

function assertQuitProducerAdmissionGate(mainText = mainSource) {
  const parsedMain = parse(mainText, 'quit-producer-admission.ts');
  topLevelFunction(parsedMain, 'sessionProducerAdmissionOpen');
  const requireGateBefore = (owner, needle) => {
    const ownerText = topLevelFunction(parsedMain, owner).getText(parsedMain);
    const gate = ownerText.search(/if \(!sessionProducerAdmissionOpen\(\)\)/);
    const admission = ownerText.indexOf(needle);
    assert.ok(gate >= 0 && admission > gate,
      `${owner}: producer ownership registers before the quit admission gate`);
  };
  requireGateBefore('runSubagent', 'subagentAborts.set(');
  requireGateBefore('runAutonomousRoutineOnce', 'autonomousStreams.set(');
  requireGateBefore('runMobileStream', 'mobileStreams.set(');
  requireGateBefore('maybeAutoResumeSession', 'resumingSessions.add(');

  const requireHandlerGateBefore = (handler, needle, endNeedle) => {
    const start = mainText.indexOf(handler);
    const end = mainText.indexOf(endNeedle, start + handler.length);
    assert.ok(start >= 0 && end > start, `missing quit-gated handler ${handler}`);
    const text = mainText.slice(start, end);
    const gate = text.search(/if \(!sessionProducerAdmissionOpen\(\)\)/);
    const admission = text.indexOf(needle);
    assert.ok(gate >= 0 && admission > gate,
      `${handler}: producer ownership registers before the quit admission gate`);
  };
  requireHandlerGateBefore("ipcMain.handle('claude:chat'", 'activeStreams.set(', "ipcMain.handle(\n  'autonomous:run'");
  requireHandlerGateBefore("'claude:sideChat'", 'activeStreams.set(', "ipcMain.handle('claude:chat'");
  requireHandlerGateBefore("'autonomous:run'", 'autonomousStreams.set(', '// Mobile relay server');
}

async function assertQuitAdmissionReservations(
  mainText = mainSource,
  label = 'production-quit-admission-reservations',
) {
  const file = parse(mainText, `${label}-main.ts`);
  const openNode = topLevelFunction(file, 'sessionProducerAdmissionOpen');
  const beginNode = topLevelFunction(file, 'beginSessionProducerAdmission');
  const stillNode = topLevelFunction(file, 'sessionProducerAdmissionStillOpen');
  const releaseNode = topLevelFunction(file, 'releaseSessionProducerAdmission');
  const closeNode = topLevelFunction(file, 'closeSessionProducerAdmissionForQuit');
  const module = await compileFixture(
    `let isQuittingForReal = false;\nlet sessionProducerAdmissionGeneration = 0;\nlet nextSessionProducerAdmissionId = 0;\nconst pendingSessionProducerAdmissions = new Map<number, number>();\n${openNode.getText(file)}\n${beginNode.getText(file)}\n${stillNode.getText(file)}\n${releaseNode.getText(file)}\n${closeNode.getText(file)}\nexport function runScenario() {\n  const stale = beginSessionProducerAdmission();\n  closeSessionProducerAdmissionForQuit();\n  const staleAccepted = stale == null ? false : sessionProducerAdmissionStillOpen(stale);\n  if (stale != null) releaseSessionProducerAdmission(stale);\n  isQuittingForReal = false;\n  const fresh = beginSessionProducerAdmission();\n  const freshAccepted = fresh == null ? false : sessionProducerAdmissionStillOpen(fresh);\n  if (fresh != null) releaseSessionProducerAdmission(fresh);\n  return { staleAccepted, freshAccepted, pending: pendingSessionProducerAdmissions.size, generation: sessionProducerAdmissionGeneration };\n}`,
    `${label}-core`,
  );
  assert.deepEqual(module.runScenario(), {
    staleAccepted: false,
    freshAccepted: true,
    pending: 0,
    generation: 1,
  }, `${label}: asynchronous admission is not generation-fenced or released`);

  const fireText = topLevelFunction(file, 'fireRoutineNow').getText(file);
  const fireBegin = fireText.indexOf('beginSessionProducerAdmission()');
  const fireQuota = fireText.indexOf('await consumeRoutineDailyRun(');
  const fireRecheck = fireText.indexOf('sessionProducerAdmissionStillOpen(', fireQuota);
  const fireMutation = fireText.indexOf('r.lastRun =', fireQuota);
  const fireRelease = fireText.lastIndexOf('releaseSessionProducerAdmission(');
  assert.ok(fireBegin >= 0 && fireQuota > fireBegin && fireRecheck > fireQuota
    && fireRelease > fireRecheck && fireMutation > fireRelease,
  `${label}: fireRoutineNow crosses quota await without a fenced reservation and cleanup`);

  const autonomousStart = mainText.indexOf("'autonomous:run'");
  const autonomousEnd = mainText.indexOf('// Mobile relay server', autonomousStart);
  const autonomousText = mainText.slice(autonomousStart, autonomousEnd);
  const autonomousBegin = autonomousText.indexOf('beginSessionProducerAdmission()');
  const autonomousQuota = autonomousText.indexOf('await consumeRoutineDailyRun(');
  const autonomousRecheck = autonomousText.indexOf('sessionProducerAdmissionStillOpen(', autonomousQuota);
  const autonomousOwner = autonomousText.indexOf('autonomousStreams.set(', autonomousQuota);
  const autonomousRelease = autonomousText.lastIndexOf('releaseSessionProducerAdmission(');
  assert.ok(autonomousBegin >= 0 && autonomousQuota > autonomousBegin && autonomousRecheck > autonomousQuota
    && autonomousRelease > autonomousRecheck && autonomousOwner > autonomousRelease,
  `${label}: autonomous:run crosses quota await without a fenced reservation and cleanup`);

  const settledText = topLevelFunction(file, 'sessionProducersSettledForQuit').getText(file);
  assert.match(settledText, /pendingSessionProducerAdmissions\.size\s*===\s*0/,
    `${label}: quit drain ignores pre-registration asynchronous admissions`);
  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /closeSessionProducerAdmissionForQuit\(\)/,
    `${label}: before-quit does not invalidate the admission generation synchronously`);
}

function assertQuitSpecificElxrPreservation(mainText = mainSource) {
  const parsedMain = parse(mainText, 'quit-elxr-preservation.ts');
  const helperText = topLevelFunction(parsedMain, 'quiesceElxrDaemonForQuit').getText(parsedMain);
  assert.match(helperText, /clearInterval\(/, 'quit-specific ELXR quiescence leaves its timer admitted');
  assert.match(helperText, /elxrDaemonRt\.abort[\s\S]{0,160}?\.abort\(/,
    'quit-specific ELXR quiescence does not abort the active lease');
  assert.doesNotMatch(helperText, /elxrDaemonStopTimer|engine-stop|elxrWorkMandate\.delete|durableAgentResults\.delete|resumingSessions\.(?:delete|clear)/,
    'quit-specific ELXR quiescence destroys mandate, queue, or physical task ownership');
  const quiesceText = topLevelFunction(parsedMain, 'quiesceSessionProducersForQuit').getText(parsedMain);
  assert.match(quiesceText, /quiesceElxrDaemonForQuit\(\)/,
    'session quiescence does not use the quit-specific ELXR path');
  assert.doesNotMatch(quiesceText, /elxrDaemonStopTimer\(\)/,
    'session quiescence reuses destructive operator Stop semantics');
  const settledText = topLevelFunction(parsedMain, 'sessionProducersSettledForQuit').getText(parsedMain);
  assert.match(settledText, /resumingSessions\.size\s*===\s*0/,
    'quit settled predicate omits physical auto-resume task ownership');
}

function addQuitElxrPhysicalLatchDeletion(mainText = mainSource) {
  const file = parse(mainText, 'mutant-quit-elxr-physical-latch.ts');
  const node = topLevelFunction(file, 'quiesceElxrDaemonForQuit');
  const original = node.getText(file);
  const mutated = original.replace(
    'try { elxrDaemonRt.abort.abort(); } catch {}',
    'try { elxrDaemonRt.abort.abort(); resumingSessions.clear(); } catch {}',
  );
  assert.notEqual(mutated, original, 'quit ELXR physical-latch mutant did not alter helper');
  return mainText.slice(0, node.getStart(file)) + mutated + mainText.slice(node.end);
}

async function assertDurableAgentResultsDiskOwnership(
  mainText = mainSource,
  label = 'production-durable-agent-results-disk',
) {
  const file = parse(mainText, `${label}-main.ts`);
  const parseNode = topLevelFunction(file, 'parseDurableAgentResultsSnapshot');
  const module = await compileFixture(
    `interface DurableAgentResult { jobId: string; resultHash: string; note: string; parentRequestId?: string; ts: number; metadata?: unknown; suppressAutoResume?: boolean; }\nconst DURABLE_RESULTS_PER_SESSION_CAP = 120;\n${parseNode.getText(file).replace(/^function\s+/, 'export function ')}`,
    `${label}-parse`,
  );
  const parsed = module.parseDurableAgentResultsSnapshot({
    version: 1,
    sessions: [
      ['session-a', [
        { jobId: 'decision-a', resultHash: 'hash-a', note: 'APPROVED', ts: 10 },
        { jobId: 'fallback-a', resultHash: 'hash-b', note: 'FALLBACK', ts: 11 },
      ]],
      ['session-b', [
        { jobId: 'approval-b', resultHash: 'hash-c', note: 'APPROVAL', ts: 12, suppressAutoResume: true },
      ]],
      ['', [{ jobId: 'bad', resultHash: 'bad', note: 'BAD', ts: 1 }]],
      ['session-c', [{ jobId: '', resultHash: 'bad', note: 'BAD', ts: 1 }]],
    ],
  });
  assert.deepEqual([...parsed.entries()].map(([sid, rows]) => [sid, rows.map((row) => row.jobId)]), [
    ['session-a', ['decision-a', 'fallback-a']],
    ['session-b', ['approval-b']],
  ], `${label}: disk parser dropped valid notice families or admitted invalid ownership`);

  assert.match(mainText, /const DURABLE_AGENT_RESULTS_FILE\s*=\s*path\.join\(userDataDir,\s*['"]durable-agent-results\.json['"]\)/,
    `${label}: generic notice queue has no stable userData file`);
  assert.match(mainText, /const durableAgentResults\s*=\s*loadDurableAgentResultsSnapshot\(\)/,
    `${label}: boot initializes the generic notice queue as an empty Map`);
  const persistText = topLevelFunction(file, 'persistDurableAgentResultsSnapshot').getText(file);
  assert.match(persistText, /writeJson\(DURABLE_AGENT_RESULTS_FILE/,
    `${label}: queue snapshot does not use the crash-safe JSON writer`);
  const enqueueText = topLevelFunction(file, 'persistDurableAgentResult').getText(file);
  assert.match(enqueueText, /if \(!persistDurableAgentResultsSnapshot\(\)\)/,
    `${label}: generic notice enqueue has no disk transition`);
  const takeText = topLevelFunction(file, 'takeDurableAgentResults').getText(file);
  assert.match(takeText, /persistDurableAgentResultsSnapshot\(\)/,
    `${label}: queue drain leaves stale disk ownership`);
  const requeueText = topLevelFunction(file, 'requeueDurableAgentResults').getText(file);
  assert.match(requeueText, /persistDurableAgentResultsSnapshot\(\)/,
    `${label}: failed delivery requeue is memory-only`);
  const quiesceText = topLevelFunction(file, 'quiesceSessionProducersForQuit').getText(file);
  assert.match(quiesceText, /if \(!persistDurableAgentResultsSnapshot\(\)\) return false/,
    `${label}: clean quit can commit without serializing undelivered generic notices`);
  const rearmText = topLevelFunction(file, 'rearmPersistedDurableAgentResults').getText(file);
  assert.match(rearmText, /durableAgentResults\.keys\(\)[\s\S]{0,300}?scheduleParentAutoResume\(/,
    `${label}: boot-loaded generic notices have no wake owner`);
  const bootText = topLevelFunction(file, 'bootRecoverSubagentWake').getText(file);
  assert.match(bootText, /rearmPersistedDurableAgentResults\(\)/,
    `${label}: boot recovery never rearms the persisted generic queue`);
}

async function assertForcePersistFailureRearms(
  storeText = sessionsSource,
  label = 'production-force-persist-retry',
) {
  const parsedStore = parse(storeText, `${label}-sessions.ts`);
  const forceNode = topLevelFunction(parsedStore, 'forcePersistNow');
  const fixture = `
let persistTimer: any = null;
let persistSlowTimer: any = null;
let persistTrailing = false;
let persistInFlight: Promise<void> | null = null;
let releasePersistIdle: (() => void) | null = null;
let nextResult = true;
let trailingDuringFlush = false;
let dirty = false;
let scheduled = 0;
function markSessionDirty(_sessionId?: string): void { dirty = true; }
async function flushPersist(): Promise<boolean> {
  dirty = false;
  if (trailingDuringFlush) { persistTrailing = true; dirty = true; }
  if (!nextResult) dirty = true;
  return nextResult;
}
function schedulePersist(): void { scheduled += 1; }
${forceNode.getText(parsedStore)}
export async function runScenario(result: boolean, trailing: boolean) {
  persistTimer = 1;
  persistSlowTimer = 2;
  persistTrailing = false;
  persistInFlight = null;
  nextResult = result;
  trailingDuringFlush = trailing;
  dirty = false;
  scheduled = 0;
  const accepted = await forcePersistNow('session-a');
  return {
    accepted,
    dirty,
    scheduled,
    timersCleared: persistTimer === null && persistSlowTimer === null,
  };
}`;
  const module = await compileFixture(fixture, label);
  assert.deepEqual(await module.runScenario(false, false), {
    accepted: false,
    dirty: true,
    scheduled: 1,
    timersCleared: true,
  }, `${label}: rejected forced flush restored dirty data without retry ownership`);
  assert.deepEqual(await module.runScenario(true, false), {
    accepted: true,
    dirty: false,
    scheduled: 0,
    timersCleared: true,
  }, `${label}: clean forced flush scheduled an unnecessary retry`);
  assert.deepEqual(await module.runScenario(true, true), {
    accepted: true,
    dirty: true,
    scheduled: 1,
    timersCleared: true,
  }, `${label}: trailing mutation lost its retry owner`);
}

function removeForcePersistRetrySchedule(storeText = sessionsSource) {
  const parsedStore = parse(storeText, 'mutant-force-persist-retry-source.ts');
  const forceNode = topLevelFunction(parsedStore, 'forcePersistNow');
  const start = forceNode.getStart(parsedStore);
  const original = forceNode.getText(parsedStore);
  const mutated = original.replace('schedulePersist();', 'void schedulePersist;');
  assert.notEqual(mutated, original, 'force persist retry mutant did not alter production helper');
  return storeText.slice(0, start) + mutated + storeText.slice(forceNode.end);
}

async function assertQuitRendererPersistenceQuiet(
  storeText = sessionsSource,
  appText = appSource,
  label = 'production-quit-renderer-quiet',
) {
  const parsedStore = parse(storeText, `${label}-sessions.ts`);
  const settleNode = topLevelFunction(parsedStore, 'settleSessionPersistenceUntilQuiet');
  const module = await compileFixture(
    settleNode.getText(parsedStore).replace(/^async\s+function\s+/, 'export async function '),
    `${label}-settle`,
  );
  const settle = module.settleSessionPersistenceUntilQuiet;

  let live = 'A';
  let disk = '';
  let dirty = true;
  let passes = 0;
  const accepted = await settle(async () => {
    passes += 1;
    const snapshot = live;
    dirty = false;
    if (passes === 1) {
      live = 'B';
      dirty = true;
    }
    disk = snapshot;
    return true;
  }, () => !dirty, 4);
  assert.deepEqual({ accepted, live, disk, dirty, passes }, {
    accepted: true,
    live: 'B',
    disk: 'B',
    dirty: false,
    passes: 2,
  }, `${label}: quit accepted the first snapshot while a trailing mutation remained`);

  let boundedPasses = 0;
  const bounded = await settle(async () => { boundedPasses += 1; return true; }, () => false, 3);
  assert.deepEqual({ bounded, boundedPasses }, { bounded: false, boundedPasses: 3 },
    `${label}: continuously mutating renderer did not return a bounded false receipt`);
  let failedPasses = 0;
  const failed = await settle(async () => { failedPasses += 1; return false; }, () => false, 3);
  assert.deepEqual({ failed, failedPasses }, { failed: false, failedPasses: 1 },
    `${label}: rejected disk write was retried or accepted inside one quit receipt`);

  const forceQuietText = topLevelFunction(parsedStore, 'forcePersistUntilQuiet').getText(parsedStore);
  assert.match(forceQuietText, /settleSessionPersistenceUntilQuiet\(/,
    `${label}: renderer quit helper bypasses the bounded settlement core`);
  for (const state of ['dirtySessionIds', 'removedSessionIds', 'persistAllDirty', 'persistTrailing', 'persistInFlight']) {
    assert.match(forceQuietText, new RegExp(state),
      `${label}: renderer quiet predicate omits ${state}`);
  }
  const handlerStart = appText.indexOf("} else if (kind === 'flushBeforeQuit') {");
  const handlerEnd = appText.indexOf('} else if (kind ===', handlerStart + 1);
  const handler = appText.slice(handlerStart, handlerEnd >= 0 ? handlerEnd : undefined);
  assert.match(handler, /await forcePersistUntilQuiet\(\)/,
    `${label}: App reports ordinary one-write force persistence as a quiescent quit receipt`);
}

async function assertQuitProducerQuiescentCut(
  mainText = mainSource,
  label = 'production-quit-quiescent-cut',
) {
  const parsedMain = parse(mainText, `${label}-main.ts`);
  const transactionNode = topLevelFunction(parsedMain, 'runQuitSessionPersistenceTransaction');
  const transactionModule = await compileFixture(
    `type QuitSessionPersistenceOutcome = 'preflight-failed' | 'producer-drain-failed' | 'final-flush-failed' | 'close-failed' | 'committed';\n${transactionNode.getText(parsedMain).replace(/^async\s+function\s+/, 'export async function ')}`,
    `${label}-transaction`,
  );
  const runTransaction = transactionModule.runQuitSessionPersistenceTransaction;
  const runCase = async (flushResults, producerDrained) => {
    const events = [];
    let flushIndex = 0;
    const outcome = await runTransaction(
      async () => { events.push(`flush-${flushIndex + 1}`); return flushResults[flushIndex++]; },
      async () => { events.push('drain'); return producerDrained; },
      async () => { events.push('close'); },
    );
    return { outcome, events };
  };
  assert.deepEqual(await runCase([false], true), {
    outcome: 'preflight-failed',
    events: ['flush-1'],
  }, `${label}: failed preflight stopped producers or closed persistence`);
  assert.deepEqual(await runCase([true], false), {
    outcome: 'producer-drain-failed',
    events: ['flush-1', 'drain'],
  }, `${label}: failed producer drain reached final flush or store close`);
  assert.deepEqual(await runCase([true, false], true), {
    outcome: 'final-flush-failed',
    events: ['flush-1', 'drain', 'flush-2'],
  }, `${label}: failed final flush still closed persistence`);
  assert.deepEqual(await runCase([true, true], true), {
    outcome: 'committed',
    events: ['flush-1', 'drain', 'flush-2', 'close'],
  }, `${label}: successful quit did not form the exact quiescent durability cut`);

  const quiesceText = topLevelFunction(parsedMain, 'quiesceSessionProducersForQuit').getText(parsedMain);
  const settledText = topLevelFunction(parsedMain, 'sessionProducersSettledForQuit').getText(parsedMain);
  for (const owner of ['activeStreams', 'subagentAborts', 'autonomousStreams', 'mobileStreams']) {
    assert.match(quiesceText, new RegExp(`for \\(const \\[\\, controller\\] of ${owner}\\)`),
      `${label}: producer quiescence does not abort ${owner}`);
    assert.match(settledText, new RegExp(`${owner}\\.size`),
      `${label}: producer quiescence does not await ${owner}`);
  }
  assert.match(settledText, /resumingSessions\.size\s*===\s*0/,
    `${label}: producer quiescence does not await live auto-resume task owners`);
  assert.doesNotMatch(quiesceText, /codexBridge\.stopForQuit\(\)/,
    `${label}: reversible producer quiescence permanently tears down Codex before durability commits`);

  const quitStart = mainText.lastIndexOf("app.on('before-quit', (event) => {");
  const quitEnd = mainText.indexOf('\n});', quitStart);
  const quitText = mainText.slice(quitStart, quitEnd >= 0 ? quitEnd + 4 : undefined);
  assert.match(quitText, /await runQuitSessionPersistenceTransaction\(/,
    `${label}: before-quit bypasses the quiescent persistence transaction`);
  assert.doesNotMatch(quitText, /Promise\.allSettled\(\[[\s\S]{0,800}?closeSessionPersistenceForQuit\(\)/,
    `${label}: store close still races producer shutdown`);
}

async function assertClaudeResetOrderingBehavior(helperOverride) {
  const helper = helperOverride
    || topLevelFunction(preloadFile, 'createClaudeResetOrderer').getText(preloadFile);
  const module = await compileFixture(helper.replace(/^export\s+/, 'export '), 'production-claude-reset-orderer');
  const orderer = module.createClaudeResetOrderer();
  let releaseReset;
  const resetGate = new Promise((resolve) => { releaseReset = resolve; });
  const events = [];
  orderer.reset('request-a', async () => {
    events.push('reset-start');
    await resetGate;
    events.push('reset-durable');
  });
  orderer.after('request-a', () => { events.push('retry-chunk'); });
  orderer.after('request-a', () => { events.push('retry-done'); });
  orderer.after('request-b', () => { events.push('other-request'); });
  assert.deepEqual(events, ['reset-start', 'other-request'],
    'retry events ran before the request-scoped reset durability barrier');
  releaseReset();
  await orderer.idle('request-a');
  assert.deepEqual(events,
    ['reset-start', 'other-request', 'reset-durable', 'retry-chunk', 'retry-done'],
    'retry events did not preserve transport order after reset durability');

  let hotPathSynchronous = false;
  orderer.after('request-c', () => { hotPathSynchronous = true; });
  assert.equal(hotPathSynchronous, true,
    'ordinary token delivery without a reset must stay synchronous');

  orderer.reset('request-d', async () => { throw new Error('synthetic reset rejection'); });
  orderer.after('request-d', () => { events.push('after-rejection'); });
  await orderer.idle('request-d');
  assert.equal(events.at(-1), 'after-rejection',
    'a rejected reset callback permanently blocked later request events');
}

async function assertClaudeListenerDisposalBehavior() {
  const activeHelper = topLevelFunction(preloadFile, 'createActiveClaudeCallback').getText(preloadFile);
  const orderHelper = topLevelFunction(preloadFile, 'createClaudeResetOrderer').getText(preloadFile);
  const module = await compileFixture(
    `${activeHelper.replace(/^export\s+/, 'export ')}\n${orderHelper.replace(/^export\s+/, 'export ')}`,
    'production-claude-listener-disposal',
  );
  const orderer = module.createClaudeResetOrderer();
  const events = [];
  let releaseReset;
  const gate = new Promise((resolve) => { releaseReset = resolve; });
  const reset = module.createActiveClaudeCallback(async () => {
    events.push('reset-start');
    await gate;
    events.push('reset-durable');
  });
  const thinking = module.createActiveClaudeCallback(() => events.push('late-thinking'));
  orderer.reset('request', () => reset.run());
  orderer.after('request', () => thinking.run());
  thinking.deactivate();
  releaseReset();
  await orderer.idle('request');
  assert.deepEqual(events, ['reset-start', 'reset-durable'],
    'a queued callback mutated renderer state after its listener was disposed');
}

function assertClaudeResetOrderingWiring(source = preloadSource) {
  const steerStart = source.indexOf('onSteer: (id: string');
  const steerEnd = source.indexOf('listModels:', steerStart);
  assert.ok(steerStart >= 0 && steerEnd > steerStart, 'preload Claude steer listener missing');
  assert.match(source.slice(steerStart, steerEnd), /claudeResetOrderer\.after\(id,/,
    'preload onSteer bypasses the request reset barrier');
  assert.match(source.slice(steerStart, steerEnd), /createActiveClaudeCallback\(cb\)[\s\S]{0,500}?active\.deactivate\(\)/,
    'preload onSteer cleanup leaves a queued steer live');
  const resetStart = source.indexOf('onReset: (id: string');
  const doneStart = source.indexOf('onDone: (id: string', resetStart);
  assert.ok(resetStart >= 0 && doneStart > resetStart, 'preload Claude reset listener missing');
  const resetSlice = source.slice(resetStart, doneStart);
  assert.match(resetSlice, /claudeResetOrderer\.reset\(id,\s*\(\)\s*=>\s*active\.run\(\)\)/,
    'preload reset listener must track the async renderer rollback');
  assert.match(resetSlice, /createActiveClaudeCallback\(cb\)[\s\S]{0,500}?active\.deactivate\(\)/,
    'preload onReset cleanup leaves a queued rollback live');
  for (const [name, next] of [
    ['onChunk', 'onThinking'],
    ['onThinking', 'onReset'],
    ['onDone', 'onError'],
    ['onError', 'onToolUse'],
    ['onToolUse', 'onToolResult'],
    ['onToolResult', 'onUsage'],
    ['onUsage', 'onHeartbeat'],
  ]) {
    const start = source.indexOf(`${name}: (id: string`);
    const end = source.indexOf(`${next}:`, start);
    assert.ok(start >= 0 && end > start, `preload ${name} listener missing`);
    assert.match(source.slice(start, end), /claudeResetOrderer\.after\(id,/,
      `preload ${name} bypasses the request reset barrier`);
    assert.match(source.slice(start, end), /createActiveClaudeCallback\(cb\)/,
      `preload ${name} lacks a disposal latch for queued callbacks`);
    assert.match(source.slice(start, end), /active\.deactivate\(\)/,
      `preload ${name} cleanup leaves queued callbacks live`);
  }
  assert.match(rendererTypesSource, /onReset:\s*\(id:\s*string,\s*cb:\s*\(\)\s*=>\s*void\s*\|\s*Promise<void>\)/,
    'renderer bridge type must expose the awaited reset callback contract');
}

function assertChatPaneDurableResetStructure(source = chatPaneSource) {
  const resetStart = source.indexOf('onReset(reqId');
  const doneStart = source.indexOf('onDone(reqId', resetStart);
  assert.ok(resetStart >= 0 && doneStart > resetStart, 'ChatPane reset listener missing');
  const resetSlice = source.slice(resetStart, doneStart);
  assert.match(resetSlice, /await\s+pendingToolCheckpoint/,
    'ChatPane reset must wait for the completed-tool boundary');
  assert.match(resetSlice, /await\s+rollbackToRoundBase\(\)/,
    'ChatPane reset must await its authoritative rollback');
  const rollbackStart = source.indexOf('const rollbackToRoundBase =');
  assert.ok(rollbackStart >= 0, 'ChatPane rollback helper missing');
  const rollbackSlice = source.slice(rollbackStart, rollbackStart + 1800);
  assert.match(rollbackSlice, /await\s+useSessions\.getState\(\)\.resetMessageStream\(/,
    'ChatPane rollback must use the store force-persist barrier');
  assert.match(rollbackSlice, /toolCallCount:\s*roundBase\.toolCallCount/,
    'ChatPane rollback must restore the exact committed tool prefix');
  assert.doesNotMatch(rollbackSlice, /useSessions\.setState|\.persist\(sId\)/,
    'ChatPane rollback must not bypass the authoritative store reset transaction');
}

function assertDurabilityFailureStopsStream(
  chatSource = chatPaneSource,
  preloadText = preloadSource,
  typeText = rendererTypesSource,
) {
  const helperStart = chatSource.indexOf('const failClosedStreamDurability = async');
  assert.ok(helperStart >= 0, 'ChatPane lacks one fail-closed durability terminal helper');
  const helper = chatSource.slice(helperStart, helperStart + 900);
  assert.match(helper, /window\.api\.claude\.cancelNow\(reqId\)/,
    'durability failure cannot cancel the backend without deadlocking on its own reset orderer');
  assert.match(helper, /queueDrain\.queueUnconsumedSteers\(sId,\s*reqId,\s*receipt\?\.unconsumed\s*\|\|\s*\[\]\)/,
    'fail-closed durability cancellation discards operator steers not yet injected');
  assert.match(helper, /await finishTerminalStream\(\{\s*error:/,
    'durability failure does not finalize and deactivate the renderer stream');

  const resetStart = chatSource.indexOf('window.api.claude.onReset(reqId');
  const resetEnd = chatSource.indexOf('window.api.claude.onDone(reqId', resetStart);
  const reset = chatSource.slice(resetStart, resetEnd);
  assert.match(reset, /const toolCheckpointDurable = await pendingToolCheckpoint/,
    'reset does not consume the tool-checkpoint durability Boolean');
  assert.match(reset, /if \(!toolCheckpointDurable\)[\s\S]{0,180}?failClosedStreamDurability/,
    'reset releases retry bytes after a false tool-checkpoint receipt');
  assert.match(reset, /const resetDurable = [\s\S]{0,120}?rollbackToRoundBase\(\)/,
    'reset does not consume the rollback durability Boolean');
  assert.match(reset, /if \(!resetDurable\)[\s\S]{0,180}?failClosedStreamDurability/,
    'reset releases retry bytes after a false rollback receipt');

  const resultStart = chatSource.indexOf('window.api.claude.onToolResult(reqId');
  const resultEnd = chatSource.indexOf('window.api.claude.onUsage(reqId', resultStart);
  const result = chatSource.slice(resultStart, resultEnd);
  assert.match(result, /const toolCheckpointDurable = await pendingToolCheckpoint/,
    'tool result does not consume its durability Boolean');
  const failAt = result.indexOf('failClosedStreamDurability');
  const captureAt = result.indexOf('captureRoundBase()');
  assert.ok(failAt >= 0 && captureAt > failAt,
    'tool result advances the committed round base before rejecting failed durability');

  const claudeStart = preloadText.indexOf('claude: {');
  const cancelNowStart = preloadText.indexOf('cancelNow:', claudeStart);
  const stopAfter = preloadText.indexOf('stopAfterTool:', claudeStart);
  assert.ok(cancelNowStart >= 0 && cancelNowStart < stopAfter,
    'preload lacks a reset-orderer-safe immediate backend cancellation path');
  assert.match(preloadText.slice(cancelNowStart, stopAfter), /ipcRenderer\.invoke\('claude:cancel',\s*requestId\)/,
    'preload immediate cancel does not own the real backend request');
  assert.match(typeText, /cancelNow:\s*\(requestId:\s*string\)/,
    'renderer API type omits fail-closed immediate cancellation');
}

function assertExactStoreToolPrefixStructure(source = sessionsSource) {
  const resetStart = source.indexOf('resetMessageStream(sessionId, messageId');
  assert.ok(resetStart >= 0, 'sessions store reset method missing');
  const resetSlice = source.slice(resetStart, resetStart + 2200);
  assert.match(resetSlice, /typeof\s+baseline\.toolCallCount\s*===\s*'number'/,
    'store reset must recognize an exact committed tool-prefix receipt');
  assert.match(resetSlice, /m\.toolCalls\?\.slice\(0,\s*Math\.max\(0,\s*Math\.min\(/,
    'store reset must restore the exact committed tool prefix');
}

function resumedTurnRendererCallback() {
  let found = null;
  visit(appFile, (node) => {
    if (found || !ts.isCallExpression(node) || callName(node) !== 'onResumedTurn') return;
    const callback = unwrap(node.arguments[0]);
    if (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) found = callback;
  });
  assert.ok(found?.body, 'missing App onResumedTurn callback');
  return found;
}

function autonomousRunHandler() {
  let found = null;
  visit(sourceFile, (node) => {
    if (found || !ts.isCallExpression(node) || callName(node) !== 'handle') return;
    const [channel, handler] = node.arguments;
    if (!ts.isStringLiteral(channel) || channel.text !== 'autonomous:run') return;
    if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) found = handler;
  });
  assert.ok(found?.body, 'missing autonomous:run production handler');
  return found;
}

function emitCallbackFor(owner, label) {
  const matches = [];
  visit(owner, (node) => {
    if (!ts.isCallExpression(node) || callName(node) !== 'callClaudeStream') return;
    const config = unwrap(node.arguments[0]);
    if (!config || !ts.isObjectLiteralExpression(config)) return;
    const emit = config.properties.find((property) => propertyName(property) === 'emit');
    const callback = emit && ts.isPropertyAssignment(emit) ? unwrap(emit.initializer) : null;
    if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) return;
    if (!branchForKind(callback, 'reset')) return;
    matches.push({ call: node, callback });
  });
  assert.equal(matches.length, 1, `${label} must own exactly one reset-consuming callClaudeStream site`);
  return { label, owner, ...matches[0] };
}

function branchForValue(callback, variable, value, file = sourceFile) {
  const matches = [];
  visit(callback.body, (node) => {
    if (!ts.isIfStatement(node)) return;
    const condition = node.expression.getText(file);
    const quoted = [`'${value}'`, `"${value}"`, `\`${value}\``];
    if (condition.includes(variable) && quoted.some((token) => condition.includes(token))) {
      matches.push(node.thenStatement);
    }
  });
  assert.equal(matches.length, 1, `callback must have one ${variable}=${value} branch`);
  return matches[0];
}

function branchForKind(callback, kind) {
  return branchForValue(callback, 'kind', kind, sourceFile);
}

function nearestLoop(node) {
  let current = node.parent;
  while (current && !ts.isWhileStatement(current) && !ts.isForStatement(current)
    && !ts.isForOfStatement(current) && !ts.isDoStatement(current)) current = current.parent;
  assert.ok(current && ts.isBlock(current.statement), 'stream call must be inside a block-bodied round loop');
  return current;
}

function directLoopStatement(node, loop) {
  let current = node;
  while (current.parent && current.parent !== loop.statement) current = current.parent;
  assert.equal(current.parent, loop.statement, 'stream call must belong to a direct round-loop statement');
  return current;
}

function assignmentParts(node) {
  if (!ts.isBinaryExpression(node)) return null;
  const left = unwrap(node.left);
  if (!ts.isIdentifier(left)) return null;
  return { target: left.text, operator: node.operatorToken.kind, value: unwrap(node.right), node };
}

function assignmentsIn(node) {
  const out = [];
  visit(node, (candidate) => {
    const assignment = assignmentParts(candidate);
    if (assignment) out.push(assignment);
  });
  return out;
}

function callsIn(node, name) {
  const out = [];
  visit(node, (candidate) => {
    if (ts.isCallExpression(candidate) && (!name || callName(candidate) === name)) out.push(candidate);
  });
  return out;
}

function referencedIdentifiers(node) {
  const names = new Set();
  if (!node) return names;
  visit(node, (candidate) => {
    if (ts.isIdentifier(candidate)) names.add(candidate.text);
  });
  return names;
}

function snapshotBinding(site, target) {
  const loop = nearestLoop(site.call);
  const callStatement = directLoopStatement(site.call, loop);
  const candidates = [];
  for (const statement of loop.statement.statements) {
    if (statement === callStatement || statement.pos >= callStatement.pos) break;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const name = ts.isIdentifier(declaration.name) ? declaration.name.text : '';
        const init = unwrap(declaration.initializer);
        if (name && init && ts.isIdentifier(init) && init.text === target) candidates.push(name);
      }
    }
    if (ts.isExpressionStatement(statement)) {
      const assignment = assignmentParts(statement.expression);
      if (assignment && assignment.operator === ts.SyntaxKind.EqualsToken
        && ts.isIdentifier(assignment.value) && assignment.value.text === target) {
        candidates.push(assignment.target);
      }
    }
  }
  assert.ok(candidates.length > 0,
    `${site.label} must snapshot ${target} from its current value at each round start`);
  const reset = branchForKind(site.callback, 'reset');
  const restores = assignmentsIn(reset).filter((item) => item.target === target
    && item.operator === ts.SyntaxKind.EqualsToken);
  assert.equal(restores.length, 1, `${site.label} reset must assign ${target} exactly once`);
  const restoredFrom = restores[0].value;
  assert.ok(ts.isIdentifier(restoredFrom) && candidates.includes(restoredFrom.text),
    `${site.label} reset must restore ${target} to its same-round snapshot, not empty or another snapshot`);
  return restoredFrom.text;
}

function assertChunkAppend(site, target) {
  const chunk = branchForKind(site.callback, 'chunk');
  const appends = assignmentsIn(chunk).filter((item) => item.target === target
    && (item.operator === ts.SyntaxKind.PlusEqualsToken
      || (item.operator === ts.SyntaxKind.EqualsToken
        && ts.isCallExpression(item.value)
        && callName(item.value) === 'appendBoundedRoundText'
        && item.value.arguments[0]?.getText(sourceFile) === target)));
  assert.equal(appends.length, 1, `${site.label} chunk must append to ${target} exactly once`);
}

function assertCumulativeBehavior(site, targets) {
  for (const target of targets) {
    assertChunkAppend(site, target);
    const snapshot = snapshotBinding(site, target);
    const state = {
      env: {
        [target]: '',
        [snapshot]: '',
        assembled: '',
        assembledText: '',
        resumedProse: '',
        phoneStreamed: '',
        roundProse: '',
        textBuf: '',
        thinkBuf: '',
        kind: '',
        data: '',
        wf: true,
      },
      mobile: '',
      desktop: '',
    };
    const beginRound = () => { state.env[snapshot] = state.env[target]; };
    const emit = (kind, data = '') => {
      state.env.kind = kind;
      state.env.data = data;
      execStatement(branchForKind(site.callback, kind), state);
    };
    beginRound();
    emit('chunk', 'round-one|');
    beginRound();
    emit('chunk', 'failed-attempt|');
    emit('reset');
    emit('chunk', 'retry|');
    assert.equal(state.env[target], 'round-one|retry|',
      `${site.label} executable rollback lost committed prose or retained failed-attempt prose`);
  }
}

function statementsAfterStream(site) {
  const loop = nearestLoop(site.call);
  const callStatement = directLoopStatement(site.call, loop);
  const index = loop.statement.statements.indexOf(callStatement);
  assert.ok(index >= 0, `${site.label} stream statement missing from its round loop`);
  return loop.statement.statements.slice(index + 1);
}

function emptyResetTargets(site) {
  const reset = branchForKind(site.callback, 'reset');
  return new Set(assignmentsIn(reset)
    .filter((item) => item.operator === ts.SyntaxKind.EqualsToken
      && ts.isStringLiteral(item.value) && item.value.text === '')
    .map((item) => item.target));
}

function workerProjectionStrategy(site) {
  snapshotBinding(site, 'progressTailBuf');
  snapshotBinding(site, 'progressTailRev');
  const resetClears = emptyResetTargets(site);
  assert.ok(resetClears.has('textBuf') && resetClears.has('thinkBuf') && resetClears.has('roundAttemptProgress'),
    `${site.label} reset must discard current-attempt text, thoughts, and recovery prose`);
  const eager = new Set(['scheduleFlush', 'flushBufs', 'wfEmit', 'checkpointPartial']);
  const eagerCalls = callsIn(site.callback.body).map(callName).filter((name) => eager.has(name));
  if (eagerCalls.length === 0) {
    const chunk = branchForKind(site.callback, 'chunk');
    const staged = assignmentsIn(chunk)
      .filter((item) => item.operator === ts.SyntaxKind.PlusEqualsToken && item.target !== 'assembled')
      .map((item) => item.target);
    assert.ok(staged.length > 0, `${site.label} buffered strategy must stage current-attempt prose`);
    const cleared = emptyResetTargets(site);
    assert.ok(staged.some((name) => cleared.has(name)), `${site.label} buffered reset must discard attempt prose`);
    const postCalls = statementsAfterStream(site).flatMap((statement) => callsIn(statement).map(callName));
    assert.ok(postCalls.includes('flushBufs'), `${site.label} buffered strategy must flush only after validation`);
    return 'buffered';
  }

  const reset = branchForKind(site.callback, 'reset');
  const resetSignals = callsIn(reset, 'wfEmit').filter((call) => {
    const phase = unwrap(call.arguments[0]);
    const metadata = call.arguments[1]?.getText(sourceFile) || '';
    return ts.isStringLiteral(phase) && phase.text === 'reset' && /\bround\b/.test(metadata);
  });
  assert.ok(resetSignals.length > 0,
    `${site.label} eager projection must emit a typed round-scoped workflow reset`);
  const restore = assignmentsIn(reset).find((item) => item.target === 'assembled'
    && item.operator === ts.SyntaxKind.EqualsToken);
  assert.ok(restore, `${site.label} eager projection must restore assembled before rollback sinks run`);
  const checkpoint = callsIn(reset, 'checkpointPartial').find((call) => call.pos > restore.node.end);
  assert.ok(checkpoint, `${site.label} eager projection must rewrite its partial checkpoint to round base`);
  return 'rollback';
}

function assertDurableLogBuffer(site, target) {
  assert.equal(callsIn(site.callback.body, 'appendAutonomousLog').length, 0,
    `${site.label} must not append tentative prose or tool events to its durable log from emit`);
  const chunk = branchForKind(site.callback, 'chunk');
  const staged = assignmentsIn(chunk)
    .filter((item) => item.operator === ts.SyntaxKind.PlusEqualsToken && item.target !== target)
    .map((item) => item.target);
  assert.ok(staged.length > 0, `${site.label} must stage current-attempt log text`);
  const cleared = emptyResetTargets(site);
  const buffer = staged.find((name) => cleared.has(name));
  assert.ok(buffer, `${site.label} reset must discard its current-attempt log buffer`);
  const loop = nearestLoop(site.call);
  const callStatement = directLoopStatement(site.call, loop);
  const startsEmpty = loop.statement.statements.some((statement) => {
    if (statement.pos >= callStatement.pos) return false;
    if (ts.isVariableStatement(statement)) {
      return statement.declarationList.declarations.some((declaration) => {
        const init = unwrap(declaration.initializer);
        return ts.isIdentifier(declaration.name) && declaration.name.text === buffer
          && !!init && ts.isStringLiteral(init) && init.text === '';
      });
    }
    if (!ts.isExpressionStatement(statement)) return false;
    const assignment = assignmentParts(statement.expression);
    return assignment?.target === buffer && assignment.operator === ts.SyntaxKind.EqualsToken
      && ts.isStringLiteral(assignment.value) && assignment.value.text === '';
  });
  assert.ok(startsEmpty, `${site.label} must start each round with an empty attempt-log buffer`);
  const flushes = statementsAfterStream(site).flatMap((statement) => callsIn(statement, 'appendAutonomousLog'));
  assert.ok(flushes.some((call) => call.arguments.some((argument) => referencedIdentifiers(argument).has(buffer))),
    `${site.label} must append the staged log only after callClaudeStream validates the attempt`);
}

function evalExpr(node, env) {
  const value = unwrap(node);
  if (!value) return undefined;
  if (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) return value.text;
  if (ts.isNumericLiteral(value)) return Number(value.text);
  if (value.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (value.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (value.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isIdentifier(value)) return env[value.text];
  if (ts.isTypeOfExpression(value)) return typeof evalExpr(value.expression, env);
  if (ts.isConditionalExpression(value)) {
    return evalExpr(value.condition, env) ? evalExpr(value.whenTrue, env) : evalExpr(value.whenFalse, env);
  }
  if (ts.isPropertyAccessExpression(value)) {
    const base = evalExpr(value.expression, env);
    return base == null ? undefined : base[value.name.text];
  }
  if (ts.isObjectLiteralExpression(value)) {
    const object = {};
    for (const property of value.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : '';
      if (name) object[name] = evalExpr(property.initializer, env);
    }
    return object;
  }
  if (ts.isBinaryExpression(value)) {
    const left = evalExpr(value.left, env);
    if (value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return left && evalExpr(value.right, env);
    if (value.operatorToken.kind === ts.SyntaxKind.BarBarToken) return left || evalExpr(value.right, env);
    if (value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return left ?? evalExpr(value.right, env);
    const right = evalExpr(value.right, env);
    if (value.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) return left === right;
    if (value.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) return left !== right;
    if (value.operatorToken.kind === ts.SyntaxKind.PlusToken) return String(left ?? '') + String(right ?? '');
  }
  if (ts.isCallExpression(value) && callName(value) === 'String') return String(evalExpr(value.arguments[0], env) ?? '');
  if (ts.isCallExpression(value) && callName(value) === 'appendBoundedRoundText') {
    return String(evalExpr(value.arguments[0], env) ?? '') + String(evalExpr(value.arguments[1], env) ?? '');
  }
  return undefined;
}

function execExpression(node, state) {
  const expression = unwrap(node);
  const assignment = assignmentParts(expression);
  if (assignment) {
    const next = evalExpr(assignment.value, state.env);
    if (assignment.operator === ts.SyntaxKind.EqualsToken) state.env[assignment.target] = next;
    else if (assignment.operator === ts.SyntaxKind.PlusEqualsToken) {
      state.env[assignment.target] = String(state.env[assignment.target] ?? '') + String(next ?? '');
    }
    return;
  }
  if (!ts.isCallExpression(expression)) return;
  const name = callName(expression);
  if (name === 'forwardResumedTurn') {
    const phase = evalExpr(expression.arguments[1], state.env);
    const payload = evalExpr(expression.arguments[3], state.env);
    const baseline = payload && typeof payload === 'object'
      ? payload.baseline ?? payload.text ?? ''
      : payload ?? '';
    if (phase === 'reset') state.mobile = String(baseline);
    if (phase === 'chunk') state.mobile += String(payload ?? '');
    return;
  }
  if (name === 'resetMessageStream') {
    const baseline = evalExpr(expression.arguments[2], state.env);
    state.desktop = String(baseline && typeof baseline === 'object' ? baseline.content ?? '' : baseline ?? '');
    state.desktopThinking = String(baseline && typeof baseline === 'object' ? baseline.thinking ?? '' : '');
    return;
  }
  if (name === 'appendToMessage') {
    state.desktop += String(evalExpr(expression.arguments[2], state.env) ?? '');
    return;
  }
  if (name === 'finalizeMessage') {
    const detail = evalExpr(expression.arguments[2], state.env);
    if (detail && typeof detail === 'object' && typeof detail.content === 'string') state.desktop = detail.content;
  }
}

function execStatement(node, state) {
  if (ts.isBlock(node)) {
    for (const statement of node.statements) execStatement(statement, state);
    return;
  }
  if (ts.isVariableStatement(node)) {
    for (const declaration of node.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) state.env[declaration.name.text] = evalExpr(declaration.initializer, state.env);
    }
    return;
  }
  if (ts.isExpressionStatement(node)) {
    execExpression(node.expression, state);
    return;
  }
  if (ts.isIfStatement(node)) {
    if (evalExpr(node.expression, state.env)) execStatement(node.thenStatement, state);
    else if (node.elseStatement) execStatement(node.elseStatement, state);
    return;
  }
  if (ts.isTryStatement(node)) execStatement(node.tryBlock, state);
}

function assertWorkflowPhase(source, label, phase) {
  const start = source.indexOf('interface WorkflowEvent');
  assert.ok(start >= 0, `${label} missing WorkflowEvent interface`);
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, `${label} WorkflowEvent interface is malformed`);
  const body = source.slice(start, end);
  assert.match(body, new RegExp(`['"]${phase}['"]`), `${label} WorkflowEvent phase must include ${phase}`);
}

async function loadWorkflowReducer() {
  const reducer = topLevelFunction(workflowFile, 'reduceEvent').getText(workflowFile);
  const fixture = String.raw`
const TOOL_CAP = 60;
const STEER_CAP = 30;
function capTail(value: string): string { return value.slice(-4000); }
function motionPhaseFromWorkflow(): string { return 'working'; }
export ${reducer}`;
  const module = await compileFixture(fixture, 'production-workflow-reducer');
  assert.equal(typeof module.reduceEvent, 'function', 'production WorkflowPanel reducer must compile');
  return module.reduceEvent;
}

async function assertWorkflowBackfillCapPressure(source, label) {
  const file = parse(source, `${label}.ts`);
  const recentHelper = topLevelFunction(file, 'workflowRecentWithRoundAnchors').getText(file);
  const recentModule = await compileFixture(
    `type WorkflowEvent = { agentId: string; phase: string; round?: number; text?: string; snapshot?: unknown; ts: number };\n${recentHelper}`,
    label,
  );
  const anchors = new Map([
    ['worker-a:2', { agentId: 'worker-a', phase: 'snapshot', round: 2, ts: 20, snapshot: {} }],
    ['worker-b:2', { agentId: 'worker-b', phase: 'snapshot', round: 2, ts: 21, snapshot: {} }],
  ]);
  const tail = [
    { agentId: 'worker-a', phase: 'reset', round: 2, ts: 22 },
    { agentId: 'worker-a', phase: 'text', round: 2, text: 'A2|', ts: 23 },
    { agentId: 'worker-b', phase: 'reset', round: 2, ts: 24 },
    { agentId: 'worker-b', phase: 'text', round: 2, text: 'B2|', ts: 25 },
  ];
  const recovered = recentModule.workflowRecentWithRoundAnchors(tail, anchors, 4);
  assert.deepEqual(recovered.slice(-tail.length).map((event) => [event.agentId, event.phase, event.text]),
    tail.map((event) => [event.agentId, event.phase, event.text]),
    `${label} must preserve the complete retained event tail after snapshot backfill`);
  assert.ok(recovered.length <= 8,
    `${label} must stay bounded by the retained tail plus the bounded anchor map`);
}

async function assertWorkflowRollbackBehavior() {
  assertWorkflowPhase(mainSource, 'main', 'round');
  assertWorkflowPhase(mainSource, 'main', 'reset');
  assertWorkflowPhase(mainSource, 'main', 'snapshot');
  assertWorkflowPhase(rendererTypesSource, 'renderer', 'round');
  assertWorkflowPhase(rendererTypesSource, 'renderer', 'reset');
  assertWorkflowPhase(rendererTypesSource, 'renderer', 'snapshot');
  const reduceEvent = await loadWorkflowReducer();
  let agents = new Map();
  let tsValue = 1;
  const fold = (phase, detail = {}) => {
    agents = reduceEvent(agents, {
      agentId: 'worker-a',
      title: 'Worker A',
      phase,
      ts: tsValue++,
      ...detail,
    });
    return agents.get('worker-a');
  };
  fold('start');
  fold('round', { round: 1 });
  fold('text', { text: 'round-one|' });
  fold('thinking', { text: 'think-one|' });
  fold('tool', { round: 1, callId: 1, tool: 'read_file' });
  fold('tool_result', { round: 1, callId: 1, tool: 'read_file', toolResult: 'ok', ok: true });
  fold('round', { round: 2 });
  fold('text', { text: 'failed-attempt|' });
  fold('thinking', { text: 'failed-thought|' });
  const afterStaleReset = fold('reset', { round: 1 });
  assert.equal(afterStaleReset.output, 'round-one|failed-attempt|',
    'WorkflowPanel must ignore a reset for a non-current round');
  const afterReset = fold('reset', { round: 2 });
  assert.equal(afterReset.output, 'round-one|', 'WorkflowPanel reset must restore round-start output');
  assert.equal(afterReset.thoughts, 'think-one|', 'WorkflowPanel reset must restore round-start thoughts');
  assert.equal(afterReset.tools.length, 1, 'WorkflowPanel reset lost a completed prior-round tool');
  assert.equal(afterReset.tools[0].pending, false, 'WorkflowPanel reset reopened a completed prior-round tool');
  fold('text', { text: 'retry|' });
  fold('thinking', { text: 'retry-thought|' });
  const finalState = agents.get('worker-a');
  assert.equal(finalState.output, 'round-one|retry|', 'WorkflowPanel retry prose must commit once');
  assert.equal(finalState.thoughts, 'think-one|retry-thought|', 'WorkflowPanel retry thoughts must commit once');

  const recentHelper = topLevelFunction(sourceFile, 'workflowRecentWithRoundAnchors').getText(sourceFile);
  const recentModule = await compileFixture(
    `type WorkflowEvent = { agentId: string; phase: string; round?: number; text?: string; snapshot?: unknown; ts: number };\n${recentHelper}`,
    'production-workflow-round-anchor-backfill',
  );
  const anchor = {
    agentId: 'worker-b',
    phase: 'snapshot',
    round: 2,
    ts: 10,
    snapshot: {
      output: 'ROUND1',
      thoughts: 'THOUGHT1',
      tools: [],
      browser: [],
      steer: [],
    },
  };
  const truncatedTail = [
    { agentId: 'worker-b', phase: 'text', round: 2, text: 'BAD', ts: 11 },
    { agentId: 'worker-b', phase: 'reset', round: 2, ts: 12 },
    { agentId: 'worker-b', phase: 'text', round: 2, text: 'GOOD', ts: 13 },
    { agentId: 'worker-b', phase: 'done', round: 2, ts: 14 },
  ];
  const recovered = recentModule.workflowRecentWithRoundAnchors(
    truncatedTail,
    new Map([['worker-b:2', anchor]]),
    600,
  );
  agents = new Map();
  for (const event of recovered) agents = reduceEvent(agents, event);
  assert.equal(agents.get('worker-b').output, 'ROUND1GOOD',
    'workflow backfill lost committed prose or retained discarded attempt prose');
  assert.equal(agents.get('worker-b').thoughts, 'THOUGHT1',
    'workflow backfill lost committed reasoning when its round marker was evicted');

  const bareRoundTail = [
    { agentId: 'worker-b', phase: 'round', round: 2, ts: 10 },
    ...truncatedTail,
  ];
  const recoveredBareRound = recentModule.workflowRecentWithRoundAnchors(
    bareRoundTail,
    new Map([['worker-b:2', anchor]]),
    600,
  );
  assert.equal(recoveredBareRound[0]?.phase, 'snapshot',
    'a bare surviving round marker must not suppress its committed snapshot anchor');
  agents = new Map();
  for (const event of recoveredBareRound) agents = reduceEvent(agents, event);
  assert.equal(agents.get('worker-b').output, 'ROUND1GOOD',
    'workflow replay from a bare round marker lost the prior committed round');

  const cappedAnchors = new Map([
    ['worker-a:2', {
      agentId: 'worker-a', phase: 'snapshot', round: 2, ts: 20,
      snapshot: { output: 'A1|', thoughts: '', tools: [], browser: [], steer: [] },
    }],
    ['worker-b:2', {
      agentId: 'worker-b', phase: 'snapshot', round: 2, ts: 21,
      snapshot: { output: 'B1|', thoughts: '', tools: [], browser: [], steer: [] },
    }],
  ]);
  const cappedTail = [
    { agentId: 'worker-a', phase: 'reset', round: 2, ts: 22 },
    { agentId: 'worker-a', phase: 'text', round: 2, text: 'A2|', ts: 23 },
    { agentId: 'worker-b', phase: 'reset', round: 2, ts: 24 },
    { agentId: 'worker-b', phase: 'text', round: 2, text: 'B2|', ts: 25 },
  ];
  const recoveredAtCap = recentModule.workflowRecentWithRoundAnchors(cappedTail, cappedAnchors, 4);
  assert.ok(recoveredAtCap.length <= 8,
    'workflow snapshot backfill must remain bounded by retained events plus bounded anchors');
  agents = new Map();
  for (const event of recoveredAtCap) agents = reduceEvent(agents, event);
  assert.equal(agents.get('worker-a')?.output, 'A1|A2|',
    'workflow snapshot backfill discarded another agent retry event to stay inside the tail cap');
  assert.equal(agents.get('worker-b')?.output, 'B1|B2|',
    'workflow snapshot backfill lost the second agent retry event');
}

function assertDesktopResetBehavior(payload) {
  const callback = resumedTurnRendererCallback();
  const reset = branchForValue(callback, 'phase', 'reset', appFile);
  const state = {
    env: {
      data: payload,
      text: undefined,
      sessionId: 'session',
      requestId: 'request',
    },
    mobile: '',
    desktop: 'round-one|failed-attempt|',
    desktopThinking: 'think-one|failed-thought|',
  };
  execStatement(reset, state);
  assert.equal(state.desktop, 'round-one|',
    'App resumed-turn reset must restore the committed desktop baseline');
  assert.equal(state.desktopThinking, 'think-one|',
    'App resumed-turn reset must restore committed reasoning');
  assert.equal(payload.thinkingBaseline, 'think-one|',
    'App resumed-turn reset must receive the committed thinking baseline');
  assert.equal(payload.hadThinkingBaseline, true,
    'App resumed-turn reset must carry committed redacted reasoning presence');
  assert.match(reset.getText(appFile), /thinkingBaseline/,
    'App resumed-turn reset must pass the thinking baseline into the store transaction');
  assert.match(reset.getText(appFile), /hadThinkingBaseline/,
    'App resumed-turn reset must pass reasoning presence into the store transaction');
  assert.doesNotMatch(reset.getText(appFile), /appendThinking\s*\(/,
    'App resumed-turn reset must not restart the reasoning clock outside the rollback transaction');
}

function assertAutoResumeMobileBehavior(site) {
  const targets = ['resumedProse', 'resumedThinking', 'resumedHadThinking', 'phoneStreamed'];
  const snapshots = Object.fromEntries(targets.map((target) => [target, snapshotBinding(site, target)]));
  for (const target of ['resumedProse', 'phoneStreamed']) assertChunkAppend(site, target);
  const thinkingAppends = assignmentsIn(branchForKind(site.callback, 'thinking')).filter((item) =>
    item.target === 'resumedThinking'
      && (item.operator === ts.SyntaxKind.PlusEqualsToken
        || (item.operator === ts.SyntaxKind.EqualsToken
          && ts.isCallExpression(item.value)
          && callName(item.value) === 'appendBoundedRoundText'
          && item.value.arguments[0]?.getText(sourceFile) === 'resumedThinking')));
  assert.equal(thinkingAppends.length, 1,
    `${site.label} thinking must append to the durable round baseline exactly once`);
  const thinkingPresence = assignmentsIn(branchForKind(site.callback, 'thinking')).filter((item) =>
    item.target === 'resumedHadThinking' && item.operator === ts.SyntaxKind.EqualsToken
      && item.value.kind === ts.SyntaxKind.TrueKeyword);
  assert.equal(thinkingPresence.length, 1,
    `${site.label} must record redacted or readable reasoning presence independently of text`);
  const state = {
    env: {
      resumedProse: '',
      resumedThinking: '',
      resumedHadThinking: false,
      phoneStreamed: '',
      roundProse: '',
      kind: '',
      data: '',
      sid: 'session',
      requestId: 'request',
    },
    mobile: '',
    desktop: '',
  };
  const beginRound = () => {
    for (const target of targets) state.env[snapshots[target]] = state.env[target];
  };
  const emit = (kind, data = '') => {
    state.env.kind = kind;
    state.env.data = data;
    execStatement(branchForKind(site.callback, kind), state);
  };
  beginRound();
  emit('chunk', 'round-one|');
  emit('thinking', 'think-one|');
  beginRound();
  emit('chunk', 'failed-attempt|');
  emit('thinking', 'failed-thought|');
  emit('reset');
  emit('chunk', 'retry|');
  emit('thinking', 'retry-thought|');
  assert.equal(state.env.resumedProse, 'round-one|retry|',
    `${site.label} final durable receipt must preserve round one and commit retry prose once`);
  assert.equal(state.env.phoneStreamed, 'round-one|retry|',
    `${site.label} phone accounting must roll back only the failed attempt`);
  assert.equal(state.env.resumedThinking, 'think-one|retry-thought|',
    `${site.label} desktop reasoning must roll back only the failed attempt`);
  assert.equal(state.mobile, 'round-one|retry|',
    `${site.label} resettable mobile stream must reset and replay committed round prose before retry prose`);
  assert.doesNotMatch(state.mobile, /failed-attempt/, `${site.label} forwarded failed-attempt prose to mobile`);
  const desktopCalls = callsIn(branchForKind(site.callback, 'reset'), 'emitDesktopResumedTurn');
  assert.equal(desktopCalls.length, 1, `${site.label} reset must notify desktop exactly once`);
  const desktopPayload = evalExpr(desktopCalls[0].arguments[3], state.env);
  const desktopBaseline = desktopPayload && typeof desktopPayload === 'object'
    ? desktopPayload.baseline ?? desktopPayload.text ?? ''
    : desktopPayload ?? '';
  assert.equal(desktopBaseline, 'round-one|', `${site.label} desktop reset must carry committed round baseline`);
  assert.equal(desktopPayload?.thinkingBaseline, 'think-one|',
    `${site.label} desktop reset must carry committed thinking baseline`);
  assert.equal(desktopPayload?.hadThinkingBaseline, true,
    `${site.label} desktop reset must carry committed reasoning presence`);
  return desktopPayload;
}

async function assertTentativeToolRollbackBehavior() {
  const helper = topLevelFunction(sessionsFile, 'rollbackTentativeToolCalls').getText(sessionsFile);
  const verify = async (source, label) => {
    const module = await compileFixture(
      `type ToolCall = { id: string; inProgress?: boolean };\nexport ${source}`,
      label,
    );
    const completed = { id: 'committed', inProgress: false };
    const legacyCompleted = { id: 'legacy' };
    const pending = { id: 'failed-attempt', inProgress: true };
    assert.deepEqual(module.rollbackTentativeToolCalls([completed, pending, legacyCompleted]),
      [completed, legacyCompleted], 'reset must remove only tentative tool calls');
  };
  await verify(helper, 'production-tentative-tool-rollback');
  const mutant = helper.replace('toolCall.inProgress !== true', 'toolCall.inProgress === true');
  assert.notEqual(mutant, helper, 'tentative tool rollback mutant did not alter production helper');
  let killed = false;
  try { await verify(mutant, 'mutant-tentative-tool-rollback'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill tentative tool retention mutant');
  mutationsKilled += 1;
  const resetStart = sessionsSource.indexOf('resetMessageStream(sessionId, messageId');
  assert.ok(resetStart >= 0, 'sessions store reset method missing');
  const resetSlice = sessionsSource.slice(resetStart, resetStart + 1600);
  assert.match(resetSlice, /rollbackTentativeToolCalls\(m\.toolCalls\)/,
    'sessions store reset must apply tentative tool rollback to the target message');
  assert.match(resetSlice, /thinking:\s*baseline\.thinking/,
    'sessions store reset must restore committed thinking in the same transaction');
  assert.match(resetSlice, /thinkingStartedAt:\s*baseline\.hadThinking\s*\?/,
    'sessions store reset must preserve a committed redacted-thinking epoch');
}

function assertResetDurabilityStructure(source = sessionsSource) {
  const resetStart = source.indexOf('resetMessageStream(sessionId, messageId');
  assert.ok(resetStart >= 0, 'sessions store reset method missing');
  const resetSlice = source.slice(resetStart, resetStart + 2200);
  assert.match(resetSlice, /markSessionDirty\(sessionId\)/,
    'sessions store reset must mark the structural rollback dirty');
  assert.match(resetSlice, /forcePersistNow\(sessionId\)/,
    'sessions store reset must start an immediate durability barrier');
}

async function assertResetCanonicalMergeBehavior(storeSource = sessionsSource, label = 'production-reset-canonical-merge') {
  const resetStart = storeSource.indexOf('resetMessageStream(sessionId, messageId');
  assert.ok(resetStart >= 0, `${label} reset method missing`);
  const resetSlice = storeSource.slice(resetStart, resetStart + 2200);
  const advancesActivity = /lastActivityAt:\s*nextSessionActivityClock\(x\)/.test(resetSlice);
  const module = await compileFixture(sessionMergeSource, label);
  const failedTool = { id: 'failed-tool', name: 'write', inProgress: true };
  const canonical = {
    sessions: [{
      id: 'session',
      updatedAt: 100,
      lastActivityAt: 100,
      messages: [{ id: 'assistant', role: 'assistant', content: 'BASE|BAD', toolCalls: [failedTool] }],
    }],
  };
  const incomingReset = {
    sessions: [{
      id: 'session',
      updatedAt: 100,
      lastActivityAt: advancesActivity ? 101 : 100,
      messages: [{ id: 'assistant', role: 'assistant', content: 'BASE|', toolCalls: [] }],
    }],
  };
  const merged = module.mergeSessionStoreDelta(
    canonical,
    incomingReset,
    { dirtyIds: ['session'] },
    { liveSessionIds: new Set(['session']) },
  ).store.sessions[0];
  assert.equal(merged.messages[0].content, 'BASE|',
    `${label} canonical merge resurrected rejected prose after a durable reset`);
  assert.equal(merged.messages[0].toolCalls?.length || 0, 0,
    `${label} canonical merge resurrected a tentative tool after a durable reset`);
}

function removeResetActivityClock(source) {
  const resetStart = source.indexOf('resetMessageStream(sessionId, messageId');
  assert.ok(resetStart >= 0, 'reset activity-clock mutant cannot find reset method');
  const suffix = source.slice(resetStart);
  const changed = suffix.replace(
    'lastActivityAt: nextSessionActivityClock(x),',
    'lastActivityAt: x.lastActivityAt,',
  );
  assert.notEqual(changed, suffix, 'reset activity-clock mutant did not alter reset method');
  return source.slice(0, resetStart) + changed;
}

function assertInitialRoundBoundaryStructure() {
  const chatStart = chatPaneSource.indexOf('let assistantId =');
  assert.ok(chatStart >= 0, 'ChatPane assistant admission missing');
  const chatAdmission = chatPaneSource.slice(chatStart, chatStart + 2600);
  assert.match(chatAdmission, /streamRoundBase:\s*\{[\s\S]{0,220}epoch:\s*0[\s\S]{0,220}contentLength:\s*0[\s\S]{0,220}thinkingLength:\s*0/,
    'interactive assistant admission must persist an empty epoch-zero round boundary');

  const callback = resumedTurnRendererCallback();
  const startBranch = branchForValue(callback, 'phase', 'start', appFile).getText(appFile);
  assert.match(startBranch, /streamRoundBase:\s*\{[\s\S]{0,220}epoch:\s*0[\s\S]{0,220}contentLength:\s*0[\s\S]{0,220}thinkingLength:\s*0/,
    'auto-resume assistant admission must persist an empty epoch-zero round boundary');
  const toolResultBranch = branchForValue(callback, 'phase', 'tool_result', appFile).getText(appFile);
  assert.match(toolResultBranch, /await\s+state\.checkpointToolResult\(/,
    'auto-resume tool settlement must cross the durable round checkpoint barrier');

  const steerStart = chatPaneSource.indexOf('const nextId = carried || nanoid()');
  assert.ok(steerStart >= 0, 'ChatPane steered continuation admission missing');
  const steerAdmission = chatPaneSource.slice(steerStart, steerStart + 2600);
  assert.match(steerAdmission,
    /addMessage\(sId,\s*\{[\s\S]{0,1600}streamRoundBase:\s*\{[\s\S]{0,220}epoch:\s*0[\s\S]{0,220}contentLength:\s*0[\s\S]{0,220}thinkingLength:\s*0/,
    'steered continuation assistant admission must persist an empty epoch-zero round boundary');
}

function assertWorkflowAnchorBounds(source = mainSource) {
  const start = source.indexOf('function emitWorkflowEvent');
  assert.ok(start >= 0, 'workflow emitter missing');
  const slice = source.slice(start, start + 2600);
  assert.match(source, /const WORKFLOW_ANCHOR_CAP\s*=\s*600/,
    'workflow snapshot anchors need an explicit hard count bound');
  assert.match(slice, /retainCurrentWorkflowRoundAnchor\(workflowRoundAnchors,\s*full,\s*snapshot,\s*WORKFLOW_ANCHOR_CAP\)/,
    'workflow emitter must replace and bound current snapshot anchors');
  assert.match(slice, /(?:done|error)[\s\S]{0,320}workflowProjectionByAgent\.delete\(full\.agentId\)/,
    'terminal workflow events must release the live projection');
}

async function assertWorkflowActiveAnchorRetention() {
  const retain = topLevelFunction(sourceFile, 'retainCurrentWorkflowRoundAnchor').getText(sourceFile);
  const release = topLevelFunction(sourceFile, 'releaseWorkflowRoundAnchors').getText(sourceFile);
  const module = await compileFixture(
    `${retain}\n${release}\nexport { retainCurrentWorkflowRoundAnchor, releaseWorkflowRoundAnchors };`,
    'production-workflow-active-anchor-retention',
  );
  const anchors = new Map();
  module.retainCurrentWorkflowRoundAnchor(anchors, {
    agentId: 'slow', round: 1, phase: 'round', ts: 1,
  }, { output: 'SLOW-COMMITTED' }, 600);
  for (let round = 1; round <= 600; round++) {
    module.retainCurrentWorkflowRoundAnchor(anchors, {
      agentId: 'fast', round, phase: 'round', ts: round + 1,
    }, { output: `FAST-${round}` }, 600);
  }
  assert.equal(anchors.has('slow:1'), true,
    'historical fast-worker rounds evicted a still-live slow-worker reset anchor');
  assert.equal(anchors.has('fast:600'), true,
    'fast worker lost its current reset anchor');
  assert.equal(anchors.size, 2,
    'workflow retained historical anchors instead of one current anchor per live agent');
  module.releaseWorkflowRoundAnchors(anchors, 'fast');
  assert.equal(anchors.has('fast:600'), false,
    'terminal worker retained its reset anchor');
  assert.equal(anchors.has('slow:1'), true,
    'terminal cleanup removed another worker anchor');
  const emit = namedFunction('emitWorkflowEvent').getText(sourceFile);
  assert.match(emit, /retainCurrentWorkflowRoundAnchor\(/,
    'workflow emitter bypasses current-anchor replacement');
  assert.match(emit, /releaseWorkflowRoundAnchors\(workflowRoundAnchors,\s*full\.agentId\)/,
    'workflow terminal path does not release its active anchor');
}

function phoneRoundHelperSources() {
  return {
    normalize: topLevelFunction(mobileFile, 'normalizeAssistantRoundBase').getText(mobileFile),
    capture: topLevelFunction(mobileFile, 'captureAssistantRoundBase').getText(mobileFile),
    rollback: topLevelFunction(mobileFile, 'rollbackAssistantToRoundBase').getText(mobileFile),
    select: topLevelFunction(mobileFile, 'selectAssistantRoundBase').getText(mobileFile),
    reconcile: topLevelFunction(mobileFile, 'preserveLocalProse').getText(mobileFile),
  };
}

async function compilePhoneRoundHelpers(label, overrides = {}) {
  const sources = { ...phoneRoundHelperSources(), ...overrides };
  const fixture = [
    'function plausibleThinkingStart() { return true; }',
    `export ${sources.normalize}`,
    `export ${sources.capture}`,
    `export ${sources.rollback}`,
    `export ${sources.select}`,
    `export ${sources.reconcile}`,
  ].join('\n');
  return compileFixture(fixture, label);
}

async function assertPhoneRoundRollbackBehavior() {
  const { normalize, capture, rollback } = phoneRoundHelperSources();
  const verify = async (normalizeSource, rollbackSource, label) => {
    const module = await compilePhoneRoundHelpers(label, {
      normalize: normalizeSource,
      capture,
      rollback: rollbackSource,
    });
    const assistant = {
      content: 'round-one|',
      thinking: 'think-one|',
      thinkingStartedAt: 100,
      thinkingMs: 40,
      toolCalls: [{ callId: 'committed', done: true, summary: 'ok' }],
    };
    module.captureAssistantRoundBase(assistant);
    assert.equal(Object.hasOwn(assistant._roundBase, 'content'), false,
      'phone round marker must not duplicate unbounded assistant prose');
    const reconciled = {
      ...assistant,
      toolCalls: assistant.toolCalls.map((toolCall) => ({ ...toolCall })),
      _roundBase: JSON.parse(JSON.stringify(assistant._roundBase)),
    };
    reconciled.content += 'failed-attempt|';
    reconciled.thinking += 'failed-thought|';
    reconciled.toolCalls.push({ callId: 'failed-attempt', done: false });
    module.rollbackAssistantToRoundBase(reconciled);
    assert.equal(reconciled.content, 'round-one|', 'phone reset lost committed prose');
    assert.equal(reconciled.thinking, 'think-one|', 'phone reset lost committed thinking');
    assert.equal(reconciled.thinkingStartedAt, 100, 'phone reset changed committed reasoning epoch');
    assert.equal(reconciled.thinkingMs, 40, 'phone reset changed committed reasoning duration');
    assert.deepEqual(reconciled.toolCalls, [{ callId: 'committed', done: true, summary: 'ok' }],
      'phone reset retained a failed-attempt tool or lost a committed tool');
    const cold = {
      ...assistant,
      content: assistant.content.slice(0, 5),
      thinking: assistant.thinking.slice(0, 5),
      toolCalls: assistant.toolCalls.map((toolCall) => ({ ...toolCall })),
    };
    cold._roundBase = module.normalizeAssistantRoundBase(assistant._roundBase, cold);
    cold.content += 'BAD';
    cold.thinking += 'BAD';
    module.rollbackAssistantToRoundBase(cold);
    assert.equal(cold.content, assistant.content.slice(0, 5),
      'cold-cache rollback retained failed prose beyond the serialized baseline');
    assert.equal(cold.thinking, assistant.thinking.slice(0, 5),
      'cold-cache rollback retained failed thinking beyond the serialized baseline');
    assert.equal(cold.toolCalls.length, 1,
      'cold-cache rollback lost the represented committed tool boundary');

  };
  await verify(normalize, rollback, 'production-phone-round-rollback');
  const mutant = rollback.replace(
    'assistant.toolCalls = (assistant.toolCalls || []).slice(0, toolCount);',
    'assistant.toolCalls = assistant.toolCalls || [];',
  );
  assert.notEqual(mutant, rollback, 'phone tool rollback mutant did not alter production helper');
  let killed = false;
  try { await verify(normalize, mutant, 'mutant-phone-round-rollback'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill phone failed-attempt tool retention mutant');
  mutationsKilled += 1;
  const cacheMutant = normalize.replace(
    'Number(roundBase.projectedToolCount ?? roundBase.toolCallCount ?? legacyToolCount)',
    '0',
  );
  assert.notEqual(cacheMutant, normalize, 'phone cold-cache bounds mutant did not alter production helper');
  killed = false;
  try { await verify(cacheMutant, rollback, 'mutant-phone-cold-cache-bounds'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill phone cold-cache rollback bounds mutant');
  mutationsKilled += 1;
  assert.match(mobileSource, /case 'reset'[\s\S]{0,900}rollbackAssistantToRoundBase\(a\)/,
    'normal phone reset must invoke round rollback');
  assert.match(mobileSource, /case 'tool_result'[\s\S]{0,900}captureAssistantRoundBase\(a\)/,
    'normal phone tool settlement must advance the round baseline');
  const persistSource = topLevelFunction(mobileFile, 'persistOpenThread').getText(mobileFile);
  const normSource = topLevelFunction(mobileFile, 'normMsg').getText(mobileFile);
  const reconcileSource = topLevelFunction(mobileFile, 'preserveLocalProse').getText(mobileFile);
  assert.match(persistSource, /_roundBase/,
    'phone cold-cache persistence must retain the round marker');
  assert.match(normSource, /_roundBase/,
    'phone cold-cache normalization must restore the round marker');
  assert.match(reconcileSource, /_roundBase/,
    'phone live reconciliation must retain the same-id round marker');
  const historyStart = appSource.indexOf('const built = await Promise.all(historyMessages.map(async');
  assert.ok(historyStart >= 0, 'renderer phone history builder missing');
  const historySlice = appSource.slice(historyStart, historyStart + 6500);
  assert.match(historySlice, /callId:\s*t\.id/,
    'renderer phone history must preserve canonical tool ids');
  assert.match(historySlice, /contentProjected:\s*capMid\(content,\s*40_000\)/,
    'renderer phone history must project the authoritative prose boundary');
  assert.match(historySlice, /thinkingProjected:\s*capTail\(thinking,\s*1_500\)/,
    'renderer phone history must project the authoritative thinking boundary');
  assert.match(historySlice, /projectedToolCount:\s*toolCallCount/,
    'renderer phone history must project the authoritative tool boundary');
  const checkpointStart = sessionsSource.indexOf('async checkpointToolResult');
  const checkpointSlice = sessionsSource.slice(checkpointStart, checkpointStart + 4200);
  assert.match(checkpointSlice, /streamRoundBase/,
    'durable tool receipt must checkpoint the authoritative round boundary');
  assert.match(mainSource, /contentProjected:\s*capMid\(content,\s*40_000\)/,
    'main-process phone history fallback must project the prose boundary');
  assert.match(mainSource, /thinkingProjected:\s*capTail\(thinking,\s*1_500\)/,
    'main-process phone history fallback must project the thinking boundary');
  assert.match(mainSource, /projectedToolCount:\s*Math\.max\(0,\s*Math\.min\(/,
    'main-process phone history fallback must project the tool boundary');
}

async function assertPhoneDuplicateStartBehavior() {
  const helper = topLevelFunction(mobileFile, 'shouldAcceptResumedStart').getText(mobileFile);
  const module = await compileFixture(`export ${helper}`, 'production-phone-resumed-start');
  const finalized = new Set(['resume-pass-one']);
  assert.equal(module.shouldAcceptResumedStart(finalized, 'resume-pass-one'), false,
    'a delayed duplicate start re-opened a finalized phone turn');
  assert.equal(module.shouldAcceptResumedStart(finalized, 'resume-pass-two'), true,
    'a distinct new outer pass was rejected');
  const handlerStart = mobileSource.indexOf("relay.on('resumed.turn'");
  const handlerEnd = mobileSource.indexOf("relay.on('", handlerStart + 20);
  const handler = mobileSource.slice(handlerStart, handlerEnd < 0 ? handlerStart + 5000 : handlerEnd);
  assert.match(handler, /if \(!shouldAcceptResumedStart\(state\.finalizedTurnIds,\s*turnId\)\) return/,
    'phone resumed start must reject finalized replay before clearing the bubble');
  assert.doesNotMatch(handler, /finalizedTurnIds\.delete/,
    'phone resumed start still re-arms a finalized same-id turn');

  const mutant = helper.replace('return !finalizedTurnIds.has(turnId);', 'return true;');
  assert.notEqual(mutant, helper, 'phone duplicate-start mutant did not alter production helper');
  const mutantModule = await compileFixture(`export ${mutant}`, 'mutant-phone-resumed-start');
  assert.equal(mutantModule.shouldAcceptResumedStart(finalized, 'resume-pass-one'), true,
    'phone duplicate-start mutant control did not re-open a finalized turn');
  mutationsKilled += 1;
}

function assertPhoneResetCacheDurability(source = mobileSource) {
  const resumedStart = source.indexOf("relay.on('resumed.turn'");
  assert.ok(resumedStart >= 0, 'resumed phone turn handler missing');
  const resumedResetStart = source.indexOf("if (f.phase === 'reset')", resumedStart);
  assert.ok(resumedResetStart >= resumedStart, 'resumed phone reset branch missing');
  const resumedReset = source.slice(resumedResetStart, resumedResetStart + 750);

  const applyStart = source.indexOf('function applyDelta(f)');
  assert.ok(applyStart >= 0, 'normal phone delta handler missing');
  const normalResetStart = source.indexOf("case 'reset':", applyStart);
  assert.ok(normalResetStart >= applyStart, 'normal phone reset branch missing');
  const normalReset = source.slice(normalResetStart, normalResetStart + 550);
  assert.deepEqual({
    resumed: /cacheOpenMessages\(\)/.test(resumedReset),
    normal: /cacheOpenMessages\(\)/.test(normalReset),
  }, { resumed: true, normal: true },
  'normal and resumed phone resets must synchronously replace the persisted open-thread cache');
}

function removePhoneResetCache(source, anchor) {
  const start = source.indexOf(anchor);
  assert.ok(start >= 0, `phone reset cache mutant cannot find ${anchor}`);
  const call = source.indexOf('cacheOpenMessages();', start);
  assert.ok(call >= start && call - start < 900,
    `phone reset cache mutant cannot find bounded cache call after ${anchor}`);
  return source.slice(0, call) + 'void 0;' + source.slice(call + 'cacheOpenMessages();'.length);
}

function capMidForPhone(value, limit) {
  if (value.length <= limit) return value;
  const half = Math.floor((limit - 1) / 2);
  return `${value.slice(0, half)}\u2026${value.slice(-half)}`;
}

function capTailForPhone(value, limit) {
  return value.length > limit ? `\u2026${value.slice(-limit)}` : value;
}

async function assertPhoneProjectedProseBehavior() {
  const verify = async (overrides, label) => {
    const module = await compilePhoneRoundHelpers(label, overrides);
    const committedContent = 'C'.repeat(50_000);
    const committedThinking = 'T'.repeat(2_000);
    const projected = {
      content: capMidForPhone(`${committedContent}BAD`, 40_000),
      thinking: capTailForPhone(`${committedThinking}BAD`, 1_500),
      thinkingStartedAt: 200,
      thinkingMs: 80,
      toolCalls: [],
    };
    projected._roundBase = module.normalizeAssistantRoundBase({
      v: 2,
      epoch: 7,
      contentFullLength: committedContent.length,
      thinkingFullLength: committedThinking.length,
      contentProjected: capMidForPhone(committedContent, 40_000),
      thinkingProjected: capTailForPhone(committedThinking, 1_500),
      projectedToolCount: 0,
      thinkingStartedAt: 200,
      thinkingMs: 80,
    }, projected);
    module.rollbackAssistantToRoundBase(projected, 7);
    assert.ok(projected.content === capMidForPhone(committedContent, 40_000),
      'projected phone rollback retained a failed capMid suffix or deleted committed text');
    assert.ok(projected.thinking === capTailForPhone(committedThinking, 1_500),
      'projected phone rollback retained a failed capTail suffix or deleted committed reasoning');
  };
  await verify({}, 'production-phone-projected-prose');
  const budgetModule = await compilePhoneRoundHelpers('production-phone-budgeted-thinking');
  const incoming = [{
    id: 'assistant-thinking-budget',
    role: 'assistant',
    content: 'committed',
    thinking: '',
    toolCalls: [],
    _roundBase: {
      v: 2,
      epoch: 70,
      contentProjected: 'committed',
      contentFullLength: 'committed'.length,
      thinkingLength: 15,
      thinkingFullLength: 15,
      projectedToolCount: 0,
      toolCallCount: 0,
    },
  }];
  const local = [{
    id: 'assistant-thinking-budget',
    role: 'assistant',
    content: 'committed',
    thinking: 'THINK-PRIORFAILED-ATTEMPT',
    toolCalls: [],
    _roundBase: {
      v: 2,
      epoch: 69,
      contentProjected: 'committed',
      thinkingProjected: 'THINK-PRIOR',
      contentFullLength: 'committed'.length,
      thinkingFullLength: 'THINK-PRIOR'.length,
      projectedToolCount: 0,
      toolCallCount: 0,
    },
  }];
  const mutantIncomingFixture = structuredClone(incoming);
  const mutantLocalFixture = structuredClone(local);
  const reconciled = budgetModule.preserveLocalProse(incoming, local, {
    streaming: true,
    assistantId: 'assistant-thinking-budget',
  })[0];
  budgetModule.rollbackAssistantToRoundBase(reconciled, 70);
  assert.equal(reconciled.thinking, 'THINK-PRIOR',
    'reset retained failed reasoning after history budget shed the newer thinking projection');
  const select = phoneRoundHelperSources().select;
  const thinkingRebindMutant = select.replace(
    'selectedIsIncoming && localPreference.thinking',
    'false && localPreference.thinking',
  );
  assert.notEqual(thinkingRebindMutant, select,
    'phone thinking-projection rebind mutant did not alter production helper');
  const thinkingMutantModule = await compilePhoneRoundHelpers(
    'mutant-phone-budgeted-thinking-rebind',
    { select: thinkingRebindMutant },
  );
  const mutantThinking = thinkingMutantModule.preserveLocalProse(
    mutantIncomingFixture,
    mutantLocalFixture,
    { streaming: true, assistantId: 'assistant-thinking-budget' },
  )[0];
  thinkingMutantModule.rollbackAssistantToRoundBase(mutantThinking, 70);
  assert.notEqual(mutantThinking.thinking, 'THINK-PRIOR',
    'phone thinking-projection rebind mutant unexpectedly preserved the committed projection');
  mutationsKilled += 1;
  const rollback = phoneRoundHelperSources().rollback;
  const mutant = rollback.replace(
    "typeof base.contentProjected === 'string'",
    'false',
  );
  assert.notEqual(mutant, rollback, 'phone projection mutant did not alter production helper');
  let killed = false;
  try { await verify({ rollback: mutant }, 'mutant-phone-projected-prose'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill phone projection bypass mutant');
  mutationsKilled += 1;
}

async function assertPhoneProjectedToolBehavior() {
  const module = await compilePhoneRoundHelpers('production-phone-projected-tools');
  const committedTools = Array.from({ length: 60 }, (_, index) => ({
    callId: `committed-${index + 1}`,
    done: true,
  }));
  const projected = {
    content: 'round-one|BAD',
    thinking: '',
    toolCalls: [...committedTools, { callId: 'failed-attempt', done: false }],
  };
  projected._roundBase = module.normalizeAssistantRoundBase({
    v: 2,
    epoch: 4,
    contentFullLength: 'round-one|'.length,
    thinkingFullLength: 0,
    contentProjected: 'round-one|',
    thinkingProjected: '',
    projectedToolCount: committedTools.length,
    contentLength: 'round-one|'.length,
    thinkingLength: 0,
    toolCallIds: committedTools.map((toolCall) => toolCall.callId),
  }, projected);
  module.rollbackAssistantToRoundBase(projected, 4);
  assert.equal(projected.content, 'round-one|', 'projected phone tool rollback retained failed prose');
  assert.equal(projected.toolCalls.length, committedTools.length,
    'projected phone rollback truncated committed tools or retained a failed attempt');
  assert.equal(projected.toolCalls.at(-1)?.callId, 'committed-60',
    'projected phone rollback lost the last represented committed tool');

  const localTools = Array.from({ length: 50 }, (_, index) => ({
    callId: `cached-${index + 1}`,
    done: true,
  }));
  const incoming = [{
    id: 'assistant-budget',
    role: 'assistant',
    content: 'committed',
    thinking: '',
    toolCalls: [],
    _roundBase: {
      v: 2,
      epoch: 70,
      contentProjected: 'committed',
      thinkingProjected: '',
      projectedToolCount: 0,
      toolCallCount: 3_500,
    },
  }];
  const local = [{
    id: 'assistant-budget',
    role: 'assistant',
    content: 'committed',
    thinking: '',
    toolCalls: localTools,
    _roundBase: {
      v: 2,
      epoch: 69,
      contentProjected: 'committed',
      thinkingProjected: '',
      projectedToolCount: 50,
      toolCallCount: 50,
    },
  }];
  const mutantIncomingFixture = structuredClone(incoming);
  const mutantLocalFixture = structuredClone(local);
  const reconciled = module.preserveLocalProse(incoming, local, {
    streaming: true,
    assistantId: 'assistant-budget',
  })[0];
  assert.equal(reconciled.toolCalls.length, 50,
    'history-budget reconciliation lost represented committed tools');
  assert.equal(reconciled._roundBase?.projectedToolCount, 50,
    'newer history marker failed to bind to restored represented tools');
  module.rollbackAssistantToRoundBase(reconciled, 70);
  assert.equal(reconciled.toolCalls.length, 50,
    'reset after history-budget reconciliation deleted represented committed tools');
  const select = phoneRoundHelperSources().select;
  const toolRebindMutant = select.replace(
    'selectedIsIncoming && localPreference.tools',
    'false && localPreference.tools',
  );
  assert.notEqual(toolRebindMutant, select,
    'phone represented-tool rebind mutant did not alter production helper');
  const toolMutantModule = await compilePhoneRoundHelpers(
    'mutant-phone-budgeted-tool-rebind',
    { select: toolRebindMutant },
  );
  const mutantTools = toolMutantModule.preserveLocalProse(
    mutantIncomingFixture,
    mutantLocalFixture,
    { streaming: true, assistantId: 'assistant-budget' },
  )[0];
  toolMutantModule.rollbackAssistantToRoundBase(mutantTools, 70);
  assert.notEqual(mutantTools.toolCalls.length, 50,
    'phone represented-tool rebind mutant unexpectedly preserved the cached committed prefix');
  mutationsKilled += 1;
}

async function assertPhoneMarkerEpochBehavior() {
  const verify = async (overrides, label) => {
    const module = await compilePhoneRoundHelpers(label, overrides);
  const localNewer = [{
    id: 'assistant',
    role: 'assistant',
    content: 'round-two|failed|',
    thinking: '',
    toolCalls: [{ callId: 'one', done: true }, { callId: 'two', done: true }],
    _roundBase: {
      v: 2,
      epoch: 2,
      contentProjected: 'round-two|',
      thinkingProjected: '',
      projectedToolCount: 2,
    },
  }];
  const staleHistory = [{
    id: 'assistant',
    role: 'assistant',
    content: 'round-one|',
    thinking: '',
    toolCalls: [{ callId: 'one', done: true }],
    _roundBase: {
      v: 2,
      epoch: 1,
      contentProjected: 'round-one|',
      thinkingProjected: '',
      projectedToolCount: 1,
    },
  }];
  const reconciled = module.preserveLocalProse(staleHistory, localNewer, {
    streaming: true,
    assistantId: 'assistant',
  });
  assert.equal(reconciled[0]._roundBase?.epoch, 2,
    'delayed history overwrote the newer live round marker');
  module.rollbackAssistantToRoundBase(reconciled[0], 2);
  assert.equal(reconciled[0].content, 'round-two|',
    'reset after delayed history deleted the latest committed round');
  assert.equal(reconciled[0].toolCalls.length, 2,
    'reset after delayed history deleted a committed tool boundary');
  };
  await verify({}, 'production-phone-marker-epoch');
  const projectionModule = await compilePhoneRoundHelpers('production-phone-newer-projection');
  const incomingNewer = [{
    id: 'assistant-newer-projection',
    role: 'assistant',
    content: 'round-one|round-two|',
    thinking: 'think-one|think-two|',
    toolCalls: [],
    _roundBase: {
      v: 2,
      epoch: 2,
      contentProjected: 'round-one|round-two|',
      thinkingProjected: 'think-one|think-two|',
      contentFullLength: 'round-one|round-two|'.length,
      thinkingFullLength: 'think-one|think-two|'.length,
      projectedToolCount: 0,
      toolCallCount: 0,
    },
  }];
  const localOlder = [{
    id: 'assistant-newer-projection',
    role: 'assistant',
    content: 'round-one|round-two|FAILED|',
    thinking: 'think-one|think-two|FAILED|',
    toolCalls: [],
    _roundBase: {
      v: 2,
      epoch: 1,
      contentProjected: 'round-one|',
      thinkingProjected: 'think-one|',
      contentFullLength: 'round-one|'.length,
      thinkingFullLength: 'think-one|'.length,
      projectedToolCount: 0,
      toolCallCount: 0,
    },
  }];
  const projected = projectionModule.preserveLocalProse(incomingNewer, localOlder, {
    streaming: true,
    assistantId: 'assistant-newer-projection',
  })[0];
  assert.equal(projected._roundBase?.epoch, 2,
    'local prose preference discarded the newer authoritative round epoch');
  projectionModule.rollbackAssistantToRoundBase(projected, 2);
  assert.equal(projected.content, 'round-one|round-two|',
    'local prose preference replaced a valid newer content projection with an older round');
  assert.equal(projected.thinking, 'think-one|think-two|',
    'local thinking preference replaced a valid newer thinking projection with an older round');
  const select = phoneRoundHelperSources().select;
  const projectionPreferenceMutant = select.replace(
    "    && typeof selected.contentProjected !== 'string'\n",
    '',
  );
  assert.notEqual(projectionPreferenceMutant, select,
    'phone newer-projection mutant did not alter production helper');
  const projectionMutantModule = await compilePhoneRoundHelpers(
    'mutant-phone-newer-projection-preference',
    { select: projectionPreferenceMutant },
  );
  const mutantProjected = projectionMutantModule.preserveLocalProse(
    structuredClone(incomingNewer),
    structuredClone(localOlder),
    { streaming: true, assistantId: 'assistant-newer-projection' },
  )[0];
  projectionMutantModule.rollbackAssistantToRoundBase(mutantProjected, 2);
  assert.notEqual(mutantProjected.content, 'round-one|round-two|',
    'phone newer-projection mutant unexpectedly preserved the current round');
  mutationsKilled += 1;
  const mutant = select.replace('incomingEpoch > localEpoch', 'incomingEpoch < localEpoch');
  assert.notEqual(mutant, select, 'phone marker epoch mutant did not alter production helper');
  let killed = false;
  try { await verify({ select: mutant }, 'mutant-phone-marker-epoch'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill delayed older marker mutant');
  mutationsKilled += 1;
}

async function assertPhoneCaptureEpochBehavior() {
  const verify = async (overrides, label) => {
  const module = await compilePhoneRoundHelpers(label, overrides);
  const assistant = {
    content: 'round-one|',
    thinking: '',
    toolCalls: [{ callId: 'one', done: true }],
  };
  module.captureAssistantRoundBase(assistant);
  assert.equal(assistant._roundBase?.epoch, 1, 'first phone tool settlement did not create epoch one');
  module.captureAssistantRoundBase(assistant);
  assert.equal(assistant._roundBase?.epoch, 1, 'duplicate phone tool-result replay advanced the epoch');
  assistant.toolCalls.push({ callId: 'two', done: true });
  module.captureAssistantRoundBase(assistant);
  assert.equal(assistant._roundBase?.epoch, 2, 'new phone tool settlement did not advance the epoch');
  };
  await verify({}, 'production-phone-capture-epoch');
  const capture = phoneRoundHelperSources().capture;
  const mutant = capture.replace('same && Number(previous.epoch) > 0', 'false');
  assert.notEqual(mutant, capture, 'phone duplicate-result epoch mutant did not alter production helper');
  let killed = false;
  try { await verify({ capture: mutant }, 'mutant-phone-capture-epoch'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill duplicate tool-result epoch mutant');
  mutationsKilled += 1;
}

async function assertSettledToolPrefixBehavior() {
  const helper = topLevelFunction(sessionsFile, 'settledToolPrefixCount').getText(sessionsFile);
  const verifyPrefix = async (source, label) => {
  const module = await compileFixture(`type ToolCall = any;\n${source}`, label);
  assert.equal(module.settledToolPrefixCount([
    { id: 'A', inProgress: true },
    { id: 'B', inProgress: false },
  ]), 0, 'out-of-order parallel completion advanced a non-prefix boundary');
  assert.equal(module.settledToolPrefixCount([
    { id: 'old', inProgress: false },
    { id: 'A', inProgress: true },
    { id: 'B', inProgress: false },
  ]), 1, 'pending parallel tool did not stop the committed prefix');
  assert.equal(module.settledToolPrefixCount([
    { id: 'A', inProgress: false },
    { id: 'B', inProgress: false },
  ]), 2, 'fully settled parallel tools did not advance the boundary');
  };
  await verifyPrefix(helper, 'production-settled-tool-prefix');
  const prefixMutant = helper.replace('if (toolCall.inProgress === true) break;', 'if (false) break;');
  assert.notEqual(prefixMutant, helper, 'settled-prefix mutant did not alter production helper');
  let killed = false;
  try { await verifyPrefix(prefixMutant, 'mutant-settled-tool-prefix'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill out-of-order completion mutant');
  mutationsKilled += 1;
  const nextHelper = topLevelFunction(sessionsFile, 'nextMessageStreamRoundBase').getText(sessionsFile);
  const nextModule = await compileFixture(
    `type Message = any; type MessageStreamRoundBase = any;\n${helper}\n${nextHelper}`,
    'production-message-round-base',
  );
  const message = {
    content: 'round-one|',
    thinking: '',
    toolCalls: [{ id: 'one', inProgress: false }],
  };
  const first = nextModule.nextMessageStreamRoundBase(message, undefined);
  const duplicate = nextModule.nextMessageStreamRoundBase(message, first);
  assert.equal(first.epoch, 1, 'first durable tool settlement did not create epoch one');
  assert.equal(duplicate.epoch, first.epoch, 'duplicate durable tool settlement advanced the epoch');
  message.toolCalls.push({ id: 'two', inProgress: false });
  const second = nextModule.nextMessageStreamRoundBase(message, duplicate);
  assert.equal(second.epoch, first.epoch + 1, 'new durable tool settlement did not advance the epoch');

  const partial = nextModule.nextMessageStreamRoundBase({
    content: 'tool round',
    thinking: '',
    toolCalls: [
      { id: 'A', inProgress: false },
      { id: 'B', inProgress: true },
    ],
  }, {
    v: 2,
    epoch: 0,
    contentLength: 0,
    thinkingLength: 0,
    toolCallCount: 0,
  });
  assert.equal(partial.toolCallCount, 1,
    'a durable completed prefix was withheld behind a later pending parallel tool');
  assert.equal(partial.contentLength, 'tool round'.length,
    'a durable completed prefix did not retain its provider-round prose');
  const partialPrefixMutant = nextHelper.replace(
    '&& settledPrefix <= previousToolCallCount',
    '&& true',
  );
  assert.notEqual(partialPrefixMutant, nextHelper,
    'partial-prefix integration mutant did not alter production helper');
  const partialMutantModule = await compileFixture(
    `type Message = any; type MessageStreamRoundBase = any;\n${helper}\n${partialPrefixMutant}`,
    'mutant-message-round-base-partial-prefix',
  );
  const partialMutant = partialMutantModule.nextMessageStreamRoundBase({
    content: 'tool round',
    thinking: '',
    toolCalls: [
      { id: 'A', inProgress: false },
      { id: 'B', inProgress: true },
    ],
  }, {
    v: 2,
    epoch: 0,
    contentLength: 0,
    thinkingLength: 0,
    toolCallCount: 0,
  });
  assert.equal(partialMutant.toolCallCount, 0,
    'partial-prefix integration mutant unexpectedly advanced the committed prefix');
  mutationsKilled += 1;

  const settlementHelper = topLevelFunction(sessionsFile, 'shouldAdvanceToolReceiptBoundary').getText(sessionsFile);
  const settlementModule = await compileFixture(
    `type ToolCall = any;\n${settlementHelper}`,
    'production-tool-settlement-idempotence',
  );
  assert.equal(settlementModule.shouldAdvanceToolReceiptBoundary(undefined), true,
    'a result with no prior tool row must create its boundary');
  assert.equal(settlementModule.shouldAdvanceToolReceiptBoundary({ id: 'A', inProgress: true }), true,
    'a pending-to-completed transition must advance its boundary');
  assert.equal(settlementModule.shouldAdvanceToolReceiptBoundary({ id: 'A', inProgress: false }), false,
    'a delayed duplicate completed result must not advance the boundary');
  assert.equal(settlementModule.shouldAdvanceToolReceiptBoundary({ id: 'A', result: 'done' }), false,
    'a legacy completed result must remain idempotent');
  const delayedSettlementMutant = settlementHelper.replace(
    "return !existing || (existing.inProgress !== false && typeof existing.result !== 'string');",
    'return true;',
  );
  assert.notEqual(delayedSettlementMutant, settlementHelper,
    'delayed-settlement mutant did not alter production helper');
  const delayedMutantModule = await compileFixture(
    `type ToolCall = any;\n${delayedSettlementMutant}`,
    'mutant-tool-settlement-idempotence',
  );
  assert.equal(delayedMutantModule.shouldAdvanceToolReceiptBoundary({ id: 'A', inProgress: false }), true,
    'delayed-settlement mutant control did not reopen a completed boundary');
  mutationsKilled += 1;
  const checkpointStart = sessionsSource.indexOf('async checkpointToolResult');
  const checkpointSlice = sessionsSource.slice(checkpointStart, checkpointStart + 1600);
  assert.match(checkpointSlice, /shouldAdvanceToolReceiptBoundary\(existingCall\)/,
    'checkpointToolResult must reject duplicate settlement before recomputing the round boundary');
}

async function assertAutoResumeAccumulatorBounds(source = mainSource) {
  const file = parse(source, 'auto-resume-accumulators.ts');
  const helper = topLevelFunction(file, 'appendBoundedRoundText').getText(file);
  const verify = async (source, label) => {
  const module = await compileFixture(source, label);
  const bounded = module.appendBoundedRoundText('A'.repeat(900), 'B'.repeat(900), 1024);
  assert.ok(bounded.length <= 1024, 'bounded round accumulator exceeded its hard character cap');
  assert.match(bounded, /^A+/, 'bounded round accumulator lost all committed head context');
  assert.match(bounded, /B+$/, 'bounded round accumulator lost the latest attempt tail');
  assert.match(bounded, /omitted/i, 'bounded round accumulator hid truncation from the operator');
  };
  await verify(helper, 'production-bounded-round-text');
  const mutant = helper.replace(
    'return next.slice(0, head) + marker + next.slice(next.length - tail);',
    'return next;',
  );
  assert.notEqual(mutant, helper, 'bounded accumulator mutant did not alter production helper');
  let killed = false;
  try { await verify(mutant, 'mutant-unbounded-round-text'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill unbounded accumulator mutant');
  mutationsKilled += 1;
  const autoResumeSource = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  assert.doesNotMatch(autoResumeSource,
    /(?:resumedProse|resumedThinking|roundProse|phoneStreamed)\s*\+=/,
    'auto-resume still has an unbounded cumulative string append');
  assert.match(autoResumeSource, /appendBoundedRoundText\(/,
    'auto-resume must route cumulative output through the bounded accumulator');
  assert.doesNotMatch(autoResumeSource, /pendingAckText|consumedAckText/,
    'auto-resume must not retain duplicate worker-note bodies for ACK bookkeeping');
  assert.match(autoResumeSource, /pendingAckIds\s*=\s*new Set/,
    'auto-resume must track pending worker receipts by bounded event id');
  assert.match(autoResumeSource, /consumedAckIds\s*=\s*new Set/,
    'auto-resume must track consumed worker receipts by bounded event id');
}

function assertAutoResumeRetainedHistoryStructure(source = mainSource) {
  const file = parse(source, 'auto-resume-history.ts');
  const body = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  assert.match(body, /loopMessages[\s\S]{0,120}?=\s*pruneRetainedMessages\(payload\.messages\.slice\(\)\)/,
    'auto-resume must bound reconstructed history before its first provider round');
  assert.match(body, /if \(live\.length\)[\s\S]{0,1600}?loopMessages\s*=\s*pruneRetainedMessages\(loopMessages\)/,
    'auto-resume must prune newly injected worker-note bodies');
  assert.match(body,
    /loopMessages\s*=\s*pruneRetainedMessages\(\[\.\.\.loopMessages,[\s\S]{0,400}?background round performed no action/,
    'auto-resume no-action rounds must prune retained provider history');
  assert.match(body,
    /loopMessages\s*=\s*pruneRetainedMessages\(\[\.\.\.loopMessages,\s*\{ role: 'user', content: toolResults \}\]\)/,
    'auto-resume tool rounds must prune image-bearing provider history');
}

function assertAutoResumeToolProjectionStructure(source = mainSource) {
  const file = parse(source, 'auto-resume-tool-projection.ts');
  const body = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  const toolStart = body.indexOf('const result = await runTool(');
  const toolEnd = body.indexOf('appendBoundedToolResultMedia(toolResults,', toolStart);
  assert.ok(toolStart >= 0 && toolEnd > toolStart, 'auto-resume tool result block missing');
  const toolSlice = body.slice(toolStart, toolEnd + 300);
  assert.match(toolSlice, /const \{ apiContent, uiResult \} = expandToolResultForClaude\(result, cap\)/,
    'auto-resume must decode image results once into provider and bounded UI forms');
  assert.match(toolSlice, /emitDesktopResumedTurn\([\s\S]{0,260}?result:\s*uiResult/,
    'auto-resume must never send raw image base64 through desktop IPC');
  assert.doesNotMatch(toolSlice, /Number\.MAX_SAFE_INTEGER/,
    'auto-resume desktop tool preview bypasses its text and image bound');
}

async function assertToolResultMediaHardBound(source = mainSource, label = 'production-tool-result-media-bound') {
  const file = parse(source, `${label}.ts`);
  const imageHelper = topLevelFunction(file, 'boundToolResultImages').getText(file);
  const retainedHelper = topLevelFunction(file, 'boundRetainedToolResultMedia').getText(file);
  const module = await compileFixture(
    `${imageHelper}\n${retainedHelper}\nexport { boundToolResultImages, boundRetainedToolResultMedia };`,
    label,
  );
  const images = Array.from({ length: 64 }, (_, index) => ({
    media_type: 'image/jpeg',
    data: String(index).padStart(3, '0') + 'x'.repeat(997),
  }));
  const sampled = module.boundToolResultImages(images, 8_000, 8);
  assert.ok(sampled.length <= 8, 'one tool result retained too many media frames');
  assert.ok(sampled.reduce((sum, image) => sum + image.data.length, 0) <= 8_000,
    'one tool result exceeded its aggregate media cap');
  assert.equal(sampled[0].data.slice(0, 3), '000', 'media sampler lost the timeline start');
  assert.equal(sampled.at(-1).data.slice(0, 3), '063', 'media sampler lost the timeline end');

  const currentToolTurn = [{
    role: 'user',
    content: [{
      type: 'tool_result',
      tool_use_id: 'watch',
      content: images.map((image) => ({
        type: 'image',
        source: { type: 'base64', media_type: image.media_type, data: image.data },
      })),
    }],
  }];
  const bounded = module.boundRetainedToolResultMedia(currentToolTurn, 5_000);
  const nested = bounded[0].content[0].content;
  const retainedChars = nested
    .filter((block) => block.type === 'image')
    .reduce((sum, block) => sum + block.source.data.length, 0);
  assert.ok(retainedChars <= 5_000,
    'current synthetic tool-result media bypassed the retained-history hard cap');
  assert.ok(nested.some((block) => block.type === 'text' && /omitted/i.test(block.text)),
    'aggregate media cap hid omitted frames from the model');
  assert.equal(currentToolTurn[0].content[0].content.length, 64,
    'media cap mutated the reusable source transcript');

  const recencyFixture = [
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old-a', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'A'.repeat(6) } }] }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old-b', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'B'.repeat(6) } }] }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'new', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'N'.repeat(2) } }] }] },
  ];
  const recencyBounded = module.boundRetainedToolResultMedia(recencyFixture, 12);
  const newest = recencyBounded.at(-1)?.content?.[0]?.content?.[0];
  assert.equal(newest?.type, 'image',
    'aggregate media budget retained stale frames while evicting the latest screenshot');
  assert.equal(newest?.source?.data, 'NN',
    'aggregate media budget changed the latest retained screenshot');

  const pruneBody = topLevelFunction(file, 'pruneRetainedMessages').getText(file);
  assert.match(pruneBody, /boundRetainedToolResultMedia\(messages/,
    'shared retained-history valve does not cap current synthetic tool-result media');
}

async function assertToolResultBatchPeakBound(source = mainSource, label = 'production-tool-result-batch-bound') {
  const file = parse(source, `${label}.ts`);
  const retainedHelper = topLevelFunction(file, 'boundRetainedToolResultMedia').getText(file);
  const appendHelper = topLevelFunction(file, 'appendBoundedToolResultMedia').getText(file);
  const module = await compileFixture(
    `type ContentBlock = any;\n${retainedHelper}\n${appendHelper}\nexport { appendBoundedToolResultMedia };`,
    label,
  );
  let batch = [];
  for (let index = 0; index < 100; index += 1) {
    batch = module.appendBoundedToolResultMedia(batch, {
      type: 'tool_result',
      tool_use_id: `tool-${index}`,
      content: [{
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/jpeg',
          data: `${String(index).padStart(3, '0')}:${'x'.repeat(997)}`,
        },
      }],
    }, 5_000);
    const retainedChars = batch.flatMap((block) => Array.isArray(block?.content) ? block.content : [])
      .filter((block) => block?.type === 'image' || block?.type === 'document')
      .reduce((sum, block) => sum + String(block?.source?.data || '').length, 0);
    assert.ok(retainedChars <= 5_000,
      `${label} exceeded its aggregate media cap while accumulating one provider round`);
  }
  const retainedIds = batch.flatMap((block) => Array.isArray(block?.content) ? block.content : [])
    .filter((block) => block?.type === 'image')
    .map((block) => String(block?.source?.data || '').slice(0, 3));
  assert.ok(retainedIds.includes('099'),
    `${label} spent its media budget on stale frames and evicted the latest screenshot`);

  const rawPushes = source.match(/toolResults\.push\(\{\s*type:\s*'tool_result'/g) || [];
  assert.equal(rawPushes.length, 0,
    `${label} has ${rawPushes.length} same-round tool-result pushes that bypass the aggregate peak bound`);
  const boundedAppends = source.match(/appendBoundedToolResultMedia\(toolResults,/g) || [];
  assert.ok(boundedAppends.length >= 10,
    `${label} must route every same-round tool-result accumulator through one shared hard bound`);
}

function assertToolResultBatchPeakWiring(source = mainSource) {
  const rawPushes = source.match(/toolResults\.push\(\{\s*type:\s*'tool_result'/g) || [];
  assert.equal(rawPushes.length, 0,
    `same-round media peak has ${rawPushes.length} raw tool-result accumulator pushes`);
  const boundedAppends = source.match(/appendBoundedToolResultMedia\(toolResults,/g) || [];
  assert.ok(boundedAppends.length >= 10,
    'every same-round tool-result accumulator must use the shared hard bound while appending');
}

async function assertParallelToolSlotPeakBound(source = mainSource, label = 'production-parallel-tool-slot-bound') {
  const file = parse(source, `${label}.ts`);
  const retainedHelper = topLevelFunction(file, 'boundRetainedToolResultMedia').getText(file);
  const slotHelper = topLevelFunction(file, 'setBoundedToolResultSlot').getText(file);
  const module = await compileFixture(
    `type ContentBlock = any;\n${retainedHelper}\n${slotHelper}\nexport { setBoundedToolResultSlot };`,
    label,
  );
  const slots = Array.from({ length: 100 }, () => null);
  for (let index = 0; index < slots.length; index += 1) {
    module.setBoundedToolResultSlot(slots, index, {
      type: 'tool_result',
      tool_use_id: `parallel-${index}`,
      content: [{
        type: 'image',
        source: { type: 'base64', media_type: 'image/jpeg', data: `${String(index).padStart(3, '0')}:${'x'.repeat(997)}` },
      }],
    }, 5_000);
    const retainedChars = slots.flatMap((block) => Array.isArray(block?.content) ? block.content : [])
      .filter((block) => block?.type === 'image' || block?.type === 'document')
      .reduce((sum, block) => sum + String(block?.source?.data || '').length, 0);
    assert.ok(retainedChars <= 5_000,
      `${label} exceeded the aggregate media cap before Promise.all settled`);
  }
  assert.equal(slots.length, 100, `${label} changed positional tool-result cardinality`);
  for (let index = 0; index < slots.length; index += 1) {
    assert.equal(slots[index]?.tool_use_id, `parallel-${index}`,
      `${label} broke tool_use to tool_result positional pairing at slot ${index}`);
  }
  assert.equal(slots.at(-1)?.content?.[0]?.type, 'image',
    `${label} evicted the newest positional screenshot`);
  const interactiveStart = source.indexOf('const slots: Array<ContentBlock | null>');
  const interactiveEnd = source.indexOf('const toolResults: ContentBlock[] = slots.map', interactiveStart);
  const interactive = source.slice(interactiveStart, interactiveEnd);
  assert.match(interactive, /setBoundedToolResultSlot\(\s*slots,\s*idx,/,
    `${label} interactive parallel result bypasses the append-time slot cap`);
  assert.doesNotMatch(interactive, /slots\[idx\]\s*=/,
    `${label} still assigns an unbounded media result directly into a parallel slot`);
}

async function assertMobileOpenGenerationOwnership(source = mobilePortalHostSource) {
  const file = parse(source, 'mobile-open-generation.ts');
  const begin = topLevelFunction(file, 'beginMobileSessionOpen').getText(file);
  const owns = topLevelFunction(file, 'ownsMobileSessionOpen').getText(file);
  const module = await compileFixture(
    `type MobileSessionOpenEpoch = { next: number; active: Map<string, number> };\n${begin}\n${owns}\nexport { beginMobileSessionOpen, ownsMobileSessionOpen };`,
    'production-mobile-open-generation',
  );
  const state = { next: 0, active: new Map() };
  const stale = module.beginMobileSessionOpen(state, 'session-a');
  const current = module.beginMobileSessionOpen(state, 'session-a');
  assert.notEqual(stale, current, 'overlapping mobile opens reused one generation');
  assert.equal(module.ownsMobileSessionOpen(state, 'session-a', stale), false,
    'late stale mobile history still owns the session reply');
  assert.equal(module.ownsMobileSessionOpen(state, 'session-a', current), true,
    'newest mobile history lost its reply ownership');
  const openStart = source.indexOf("case 'session.open':");
  const openEnd = source.indexOf("case '", openStart + 20);
  const open = source.slice(openStart, openEnd);
  assert.match(open, /const openGeneration = beginMobileSessionOpen\(this\.sessionOpenEpoch,\s*sid\)/,
    'mobile session open does not claim a unique generation');
  const awaited = open.indexOf('await this.deps.getHistory');
  const ownership = open.indexOf('ownsMobileSessionOpen(this.sessionOpenEpoch, sid, openGeneration)', awaited);
  const flush = open.indexOf('this.flushBufferedDeltas', awaited);
  assert.ok(awaited >= 0 && ownership > awaited && flush > ownership,
    'mobile history response mutates replay or opening state before rejecting stale ownership');
  assert.match(open, /if \(!ownsMobileSessionOpen\(this\.sessionOpenEpoch,\s*sid,\s*openGeneration\)\) return/,
    'mobile history response does not fail closed on stale open ownership');
  assert.ok((open.match(/if \(!ownsMobileSessionOpen\(this\.sessionOpenEpoch,\s*sid,\s*openGeneration\)\) return/g) || []).length >= 2,
    'mobile history preparation or capture can outlive a newer open generation');
}

function assertMobileOpenHistoryBeforeReplay(source = mobilePortalHostSource) {
  const openStart = source.indexOf("case 'session.open':");
  const openEnd = source.indexOf("case '", openStart + 20);
  const open = source.slice(openStart, openEnd);
  const chunksAt = open.indexOf('const chunks = histChunk ? this.chunkHistory(msgs) : null;');
  const finalReplyAt = open.lastIndexOf("this.reply(f, 'session.history'");
  const flushAt = open.indexOf('this.flushBufferedDeltas(sid, sinceSequence, replayFence)');
  assert.ok(chunksAt >= 0 && finalReplyAt > chunksAt && flushAt > finalReplyAt,
    'session.open replays live deltas before its captured history frame');
  const resumedStart = source.indexOf('  forwardResumedTurn(sessionId:');
  const resumed = source.slice(resumedStart, resumedStart + 2_200);
  assert.match(resumed, /this\.openingSessions\.has\(sessionId\)[\s\S]{0,260}?this\.bufferDelta\(sessionId,/,
    'headless resumed turns bypass session-open replay buffering');
}

async function assertMobileSessionOpenReplayFence(
  source = mobilePortalHostSource,
  rendererSource = appSource,
  hostSource = mainSource,
) {
  const file = parse(source, 'mobile-session-open-replay-fence.ts');
  const helper = topLevelFunction(file, 'bufferedDeltasAfterHistoryFence').getText(file);
  const module = await compileFixture(String.raw`
interface Frame { v?: number; t: string; id?: string; [k: string]: unknown; }
interface BufferedDelta { frame: Frame; ts: number; sequence: number; epoch: number; }
${helper.replace(/^export\s+/, 'export ')}
`, 'production-mobile-session-open-replay-fence');
  const entries = [
    { sequence: 1, ts: 10, frame: { t: 'delta', kind: 'chunk', text: 'B' } },
    { sequence: 2, ts: 11, frame: { t: 'delta', kind: 'chunk', text: 'C' } },
    { sequence: 3, ts: 12, frame: { t: 'delta', kind: 'done' } },
  ];
  const replay = module.bufferedDeltasAfterHistoryFence(entries, 1, 0);
  assert.deepEqual(replay.map((entry) => entry.sequence), [2, 3],
    'history replay duplicated a frame already covered by its snapshot fence');
  assert.equal(replay.map((entry) => String(entry.frame.text || '')).join(''), 'C',
    'history replay lost the first frame newer than its snapshot fence');

  const openStart = source.indexOf("case 'session.open':");
  const openEnd = source.indexOf("case '", openStart + 20);
  const open = source.slice(openStart, openEnd);
  const prepareAt = open.indexOf('await this.deps.prepareHistory(sid)');
  const awaitAt = open.indexOf('await this.deps.getHistory');
  const fenceAt = open.indexOf('const historyFence =', 0);
  const liveAt = open.indexOf('const capturedLiveTurnId =', 0);
  const finishedAt = open.indexOf('const capturedLastFinished =', 0);
  assert.ok(prepareAt >= 0 && fenceAt > prepareAt && liveAt > fenceAt && finishedAt > liveAt && awaitAt > finishedAt,
    'session.open captures transcript and lifecycle ownership after its asynchronous history request');
  assert.match(open, /this\.deps\.getHistory\(sid,\s*histChunk\s*&&\s*wantFull,\s*historyFence,\s*true\)/,
    'renderer history request is not bound to the captured replay fence');
  assert.match(open, /const replayFence = h\.replayFence === historyFence \? historyFence : 0/,
    'history response can claim coverage without echoing the exact requested replay fence');
  assert.match(open, /this\.flushBufferedDeltas\(sid,\s*sinceSequence,\s*replayFence\)/,
    'session.open replays buffered frames without its verified snapshot fence');
  assert.doesNotMatch(open.slice(awaitAt), /const liveTurnId = this\.liveTurn\.get\(sid\)/,
    'session.open mixes post-await live state into an older transcript snapshot');
  assert.match(open, /const liveTurnId = capturedLiveTurnId/,
    'session.open does not use its captured live-turn state');
  assert.match(open, /const lastFinished = capturedLastFinished/,
    'session.open does not use its captured finished-turn state');
  const closeStart = source.indexOf("case 'session.close':");
  const closeEnd = source.indexOf("case '", closeStart + 20);
  const close = source.slice(closeStart, closeEnd);
  assert.doesNotMatch(close, /mobileReplaySequence\.delete|mobileReplayEpoch\.delete/,
    'session.close reuses replay cursor values while the phone retains its boot-scoped cursor');

  const retainedSequenceReplay = module.bufferedDeltasAfterHistoryFence([
    { sequence: 106, epoch: 2, ts: 20, frame: { t: 'delta', kind: 'chunk', text: 'after-close' } },
    { sequence: 107, epoch: 2, ts: 21, frame: { t: 'delta', kind: 'done' } },
  ], 105, 100);
  assert.deepEqual(retainedSequenceReplay.map((entry) => entry.sequence), [106, 107],
    'boot-scoped cursor rejected frames created after a retained close/reopen fence');

  const hostGetHistory = hostSource.indexOf('getHistory: async (sessionId: string');
  const hostGetHistoryEnd = hostSource.indexOf('\n    },', hostGetHistory);
  const hostHistory = hostSource.slice(hostGetHistory, hostGetHistoryEnd);
  assert.match(hostHistory, /prepared\?: boolean/,
    'main history bridge cannot distinguish prepared capture from hydration');
  assert.match(hostHistory, /portalRendererRequest\('history', \{ sessionId, full: !!full, replayFence, prepared \}\)/,
    'main history bridge drops the prepared snapshot contract');
  assert.match(hostSource, /prepareHistory:\s*async \(sessionId: string\)[\s\S]{0,300}?portalRendererRequest\('prepareHistory', \{ sessionId \}/,
    'main portal dependencies do not hydrate full history before capture ownership');
  const hostHistoryAllEnd = hostSource.indexOf('getCapabilities: async', hostGetHistory);
  const hostHistoryAll = hostSource.slice(hostGetHistory, hostHistoryAllEnd);
  assert.match(hostHistoryAll, /partial:\s*replayFence != null \? true : !full \|\| !complete/,
    'unwatermarked disk fallback can still claim destructive transcript authority');
  const hostFile = parse(hostSource, 'main-disk-history-replay-fence.ts');
  const fallbackNode = topLevelFunction(hostFile, 'diskHistoryMessagesForReplayFence');
  const fallbackModule = await compileFixture(
    fallbackNode.getText(hostFile).replace(/^function\s+/, 'export function '),
    'production-disk-history-replay-fence',
  );
  const diskMessages = [{ id: 'assistant-a', content: 'AB' }];
  assert.deepEqual(fallbackModule.diskHistoryMessagesForReplayFence(undefined, diskMessages), diskMessages,
    'ordinary unfenced disk history lost its transcript body');
  assert.deepEqual(fallbackModule.diskHistoryMessagesForReplayFence(10, diskMessages), [],
    'fenced disk history seeded unwatermarked content that buffered replay can append twice');
  assert.match(hostHistoryAll, /messages:\s*diskHistoryMessagesForReplayFence\(replayFence,\s*built\)/,
    'disk fallback bypasses the fenced metadata-only projection');

  const rendererHistoryStart = rendererSource.indexOf("} else if (kind === 'history') {");
  const rendererHistoryEnd = rendererSource.indexOf("} else if (kind === '", rendererHistoryStart + 30);
  const rendererHistory = rendererSource.slice(rendererHistoryStart, rendererHistoryEnd);
  assert.match(rendererHistory, /const prepared = payload\?\.prepared === true/,
    'renderer history handler cannot prove hydration completed before its fence');
  assert.match(rendererHistory, /if \(wantFull && !prepared\)/,
    'prepared renderer snapshot still awaits hydration after its replay fence');

  const forwardUserStart = source.indexOf('  forwardUserMessage(');
  const forwardUserEnd = source.indexOf('  forwardResumedTurn(', forwardUserStart);
  const forwardUser = source.slice(forwardUserStart, forwardUserEnd);
  assert.match(forwardUser, /this\.openingSessions\.has\(sessionId\)[\s\S]{0,180}?this\.bufferDelta\(sessionId,\s*frame,/,
    'desktop user messages bypass session-open replay ownership');
}

async function assertLateHistoryChunkCannotEraseReplay(source = mobileSource) {
  const file = parse(source, 'phone-history-chunk-supersession.js');
  const helper = topLevelFunction(file, 'historyFrameAfterLiveReplay').getText(file);
  const module = await compileFixture(`export ${helper}`, 'production-phone-history-chunk-supersession');
  const pending = {
    histId: 'history-a',
    want: 2,
    superseded: true,
    frame: {
      sessionId: 'session-a',
      authoritative: true,
      complete: true,
      partial: false,
      messages: [{ id: 'old' }],
    },
  };
  const repaired = module.historyFrameAfterLiveReplay(pending, [{ id: 'old' }, { id: 'new' }]);
  assert.equal(repaired, undefined,
    'superseded full-history chunks can still overlay longer rejected prose onto a newer retry');
  const current = module.historyFrameAfterLiveReplay({ ...pending, superseded: false }, [{ id: 'old' }, { id: 'new' }]);
  assert.equal(current.authoritative, true,
    'current full-history reconstruction lost its authoritative upgrade');
  assert.equal(current.messages.length, 2, 'current full-history reconstruction lost messages');
  const chunkStart = source.indexOf("relay.on('history.chunk'");
  const chunkEnd = source.indexOf("relay.on('", chunkStart + 20);
  const chunk = source.slice(chunkStart, chunkEnd);
  assert.match(chunk, /const completedFrame = historyFrameAfterLiveReplay\(pending,\s*whole\)[\s\S]{0,160}?if \(completedFrame\) applySessionHistory\(completedFrame\)/,
    'history chunk completion bypasses its live-replay supersession fence');
  const applyStart = source.indexOf('function applyDelta(f)');
  const apply = source.slice(applyStart, applyStart + 500);
  assert.match(apply, /markPendingWholeSuperseded\(f\.sessionId\)/,
    'ordinary live deltas do not supersede a pending whole-history frame');
  const resumedStart = source.indexOf("relay.on('resumed.turn'");
  const resumedEnd = source.indexOf("relay.on('", resumedStart + 20);
  const resumed = source.slice(resumedStart, resumedEnd);
  assert.match(resumed, /markPendingWholeSuperseded\(f\.sessionId\)/,
    'headless resumed-turn deltas do not supersede a pending whole-history frame');
}

function assertAutoResumeAbortOwnership(source = mainSource) {
  const file = parse(source, 'auto-resume-stop-ownership.ts');
  const resume = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  const outer = resume.indexOf('while (true)');
  const take = resume.indexOf('takeDurableAgentResults(sid)', outer);
  assert.ok(outer >= 0 && take > outer, 'auto-resume outer pass or durable drain missing');
  const passHead = resume.slice(outer, take);
  assert.match(passHead, /if \(ac\.signal\.aborted \|\| operatorHaltedSessions\.has\(sid\)\) break/,
    'aborted auto-resume can drain and requeue the same durable batch forever');
}

function assertAutoResumeQuitOwnership(source = mainSource) {
  const file = parse(source, 'auto-resume-quit-ownership.ts');
  const resume = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  const outer = resume.indexOf('while (true)');
  const admission = resume.slice(0, outer);
  assert.match(admission, /if \(!sessionProducerAdmissionOpen\(\)\) return/,
    'auto-resume entry admits provider work after quit intent');
  const schedule = topLevelFunction(file, 'scheduleParentAutoResume').getText(file);
  const arm = topLevelFunction(file, 'armParentAutoResumeEpoch').getText(file);
  assert.match(schedule, /if \(isQuittingForReal\)[\s\S]{0,180}?retainParentAutoResumeIntentWhileQuitting\([\s\S]{0,100}?return/,
    'auto-resume scheduler drops rather than defers new intent after quit intent');
  assert.match(arm, /if \(isQuittingForReal\)[\s\S]{0,160}?retainParentAutoResumeIntentWhileQuitting\([\s\S]{0,80}?return/,
    'an armed auto-resume timer can enter during the quit barrier without retaining its owner');
  const stopHelper = topLevelFunction(file, 'stopParentAutoResumeForQuit').getText(file);
  assert.match(stopHelper, /parentAutoResumeEpochs\.clear\(\)/,
    'quit cleanup leaves auto-resume timers or deferred intents owned');
  assert.match(stopHelper, /autoResumeControllersBySession[\s\S]{0,500}?controller\.abort\(/,
    'quit cleanup leaves admitted auto-resume controllers running');
  const transaction = topLevelFunction(file, 'runQuitSessionPersistenceTransaction').getText(file);
  const rendererFlush = transaction.indexOf('await flushRenderers()');
  const stopOwnership = transaction.indexOf('await quiesceProducers()');
  assert.ok(rendererFlush >= 0 && stopOwnership > rendererFlush,
    'quit destroys auto-resume ownership before renderer durability commits');
}

async function assertWorkflowTerminalSnapshotMaterialization(source = mainSource) {
  const file = parse(source, 'workflow-terminal-snapshot.ts');
  const clone = topLevelFunction(file, 'cloneWorkflowSnapshot').getText(file);
  const helper = topLevelFunction(file, 'workflowTerminalSnapshotEvent').getText(file);
  const module = await compileFixture(
    `type WorkflowSnapshot = any; type WorkflowProjection = any; type WorkflowEvent = any;\n${clone}\n${helper}\nexport { workflowTerminalSnapshotEvent };`,
    'production-workflow-terminal-snapshot',
  );
  const terminal = module.workflowTerminalSnapshotEvent({
    agentId: 'slow', phase: 'done', round: 2, ts: 900,
  }, {
    output: 'COMMITTED|RETRY|',
    thoughts: '',
    tools: [],
    browser: [],
    steer: [],
    currentRound: 2,
  });
  assert.equal(terminal?.phase, 'snapshot',
    'terminal workflow did not materialize its final projection before releasing live ownership');
  assert.equal(terminal?.snapshot?.output, 'COMMITTED|RETRY|',
    'terminal workflow snapshot lost committed or successful retry output');
  const emit = topLevelFunction(file, 'emitWorkflowEvent').getText(file);
  const materialize = emit.indexOf('workflowTerminalSnapshotEvent(');
  const release = emit.indexOf('releaseWorkflowRoundAnchors(');
  assert.ok(materialize >= 0 && release > materialize,
    'workflow terminal releases its only anchor before materializing a replay snapshot');
  assert.match(emit, /workflowEventLog\.push\(terminalSnapshot\)/,
    'workflow terminal snapshot is not persisted in the bounded replay log');
}

async function assertStopDrainsAcceptedResetEvents(preloadText = preloadSource) {
  const file = parse(preloadText, 'preload-stop-drain.ts');
  const helper = topLevelFunction(file, 'waitForClaudeResetOrdererIdle').getText(file);
  const module = await compileFixture(helper, 'production-preload-stop-drain');
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let finished = false;
  const waiting = module.waitForClaudeResetOrdererIdle({ idle: async () => {
    await gate;
    finished = true;
  } }, 'request-a', 100);
  await Promise.resolve();
  assert.equal(finished, false, 'Stop idle barrier did not wait for accepted retry events');
  release();
  assert.equal(await waiting, true, 'Stop idle barrier timed out despite a drained reset queue');
  assert.equal(finished, true, 'Stop returned before accepted retry events drained');
  const started = Date.now();
  assert.equal(await module.waitForClaudeResetOrdererIdle({ idle: () => new Promise(() => {}) }, 'hung', 5), false,
    'Stop idle barrier did not report its bounded timeout');
  assert.ok(Date.now() - started < 250, 'Stop idle barrier exceeded its bounded timeout');
  const claudeStart = preloadText.indexOf('claude: {');
  const cancelStart = preloadText.indexOf('cancel:', claudeStart);
  const cancelEnd = preloadText.indexOf('stopAfterTool:', cancelStart);
  const cancelSlice = preloadText.slice(cancelStart, cancelEnd);
  assert.match(cancelSlice, /await waitForClaudeResetOrdererIdle\(claudeResetOrderer,\s*requestId/,
    'renderer Stop deactivates accepted callbacks before the reset orderer drains');
}

async function assertStopTimeoutRevokesResetOwnership(
  preloadText = preloadSource,
  chatPaneText = chatPaneSource,
) {
  const file = parse(chatPaneText, 'chatpane-reset-terminal-ownership.tsx', ts.ScriptKind.TSX);
  const helper = topLevelFunction(file, 'streamResetStillOwned').getText(file);
  const module = await compileFixture(helper, 'production-reset-terminal-ownership');
  const base = {
    resetGeneration: 4,
    currentGeneration: 4,
    requestId: 'request-a',
    activeRequestId: 'request-a',
    cleanedUp: false,
    messageExists: true,
  };
  assert.equal(module.streamResetStillOwned(base), true, 'live reset lost its request ownership');
  assert.equal(module.streamResetStillOwned({ ...base, cleanedUp: true }), false,
    'cleaned terminal stream still owns delayed reset work');
  assert.equal(module.streamResetStillOwned({ ...base, currentGeneration: 5 }), false,
    'older reset generation survived terminal ownership advance');
  assert.equal(module.streamResetStillOwned({ ...base, activeRequestId: undefined }), false,
    'unregistered request still owns delayed reset work');
  const resetStart = chatPaneText.indexOf('offFns.push(window.api.claude.onReset(reqId');
  const resetEnd = chatPaneText.indexOf('offFns.push(window.api.claude.onDone(reqId', resetStart);
  const reset = chatPaneText.slice(resetStart, resetEnd);
  assert.match(reset, /const ownsReset = \(\) => streamResetStillOwned\(/,
    'reset callback does not bind its request ownership predicate');
  assert.ok((reset.match(/ownsReset\(\)/g) || []).length >= 3,
    'reset callback does not recheck ownership after every awaited boundary');
  assert.match(reset, /const resetGeneration = streamOwnershipGeneration/,
    'reset callback does not capture its exact request generation');
  assert.match(chatPaneText, /streamOwnershipGeneration\s*\+=\s*1/,
    'terminal cleanup does not revoke delayed reset ownership');

  const claudeStart = preloadText.indexOf('claude: {');
  const cancelStart = preloadText.indexOf('cancel:', claudeStart);
  const cancelEnd = preloadText.indexOf('stopAfterTool:', cancelStart);
  const cancelSlice = preloadText.slice(cancelStart, cancelEnd);
  assert.match(cancelSlice, /const resetCallbacksDrained = await waitForClaudeResetOrdererIdle/,
    'preload discards the bounded reset-orderer drain receipt');
  assert.match(cancelSlice, /return \{ \.\.\.receipt, resetCallbacksDrained \}/,
    'Stop caller cannot distinguish a drained queue from a bounded timeout');
}

async function assertPhoneResumedRawBound(source = mobileSource) {
  const file = parse(source, 'phone-resumed-raw-bound.js');
  const helper = topLevelFunction(file, 'appendBoundedResumedRaw').getText(file);
  const module = await compileFixture(`const RESUMED_RAW_MAX_CHARS = 64 * 1024;\nexport ${helper}`, 'production-phone-resumed-raw-bound');
  let raw = '';
  for (let round = 0; round < 400; round += 1) {
    raw = module.appendBoundedResumedRaw(raw, 'x'.repeat(64 * 1024));
  }
  assert.ok(raw.length <= 66 * 1024, `phone resumed raw projection grew to ${raw.length} chars`);
  assert.match(raw, /earlier resumed output omitted/,
    'bounded phone resumed raw projection hides its omission');
  const start = source.indexOf("relay.on('resumed.turn'");
  const end = source.indexOf("relay.on('", start + 20);
  const resumed = source.slice(start, end);
  assert.match(resumed, /a\._raw = appendBoundedResumedRaw\(a\._raw \|\| a\.content \|\| '',\s*f\.text \|\| ''\)/,
    'resumed phone chunks bypass the raw hard bound');
  assert.match(resumed, /delete a\._raw/,
    'resumed phone terminal completion retains its hidden raw accumulator');
  assert.match(resumed, /a\._raw = appendBoundedResumedRaw\('',\s*typeof f\.text === 'string' \? f\.text : ''\)/,
    'resumed phone reset installs an unbounded baseline');
}

function assertLongLivedAggregateBounds(source = mainSource) {
  const file = parse(source, 'long-lived-aggregate-bounds.ts');
  const owners = [
    ['worker', topLevelFunction(file, 'runSubagent').getText(file), /assembled\s*\+=/],
    ['routine', autonomousRunHandler().getText(sourceFile), /assembledText\s*\+=/],
    ['ELXR', topLevelFunction(file, 'elxrRunLeasedJob').getText(file), /assembled\s*\+=/],
  ];
  const unboundedOwners = owners
    .filter(([, body, unbounded]) => unbounded.test(body))
    .map(([label]) => label);
  assert.deepEqual(unboundedOwners, [],
    `live prose aggregates remain unbounded: ${unboundedOwners.join(', ')}`);
  for (const [label, body] of owners) {
    assert.match(body, /appendBoundedRoundText\(/,
      `${label} does not route live aggregate growth through the shared hard bound`);
  }
}

async function assertResumedThinkingBehavior(
  storeSource = sessionsSource,
  appText = appSource,
  typeText = rendererTypesSource,
  preloadText = preloadSource,
  mainText = mainSource,
) {
  const storeFile = parse(storeSource, 'thinking-store.ts');
  const helper = topLevelFunction(storeFile, 'appendBoundedStreamingThinking').getText(storeFile);
  const module = await compileFixture(helper, 'production-bounded-stream-thinking');
  const bounded = module.appendBoundedStreamingThinking('A'.repeat(40_000), 'B'.repeat(40_000));
  assert.ok(bounded.length <= 64 * 1024,
    'auto-resume thinking exceeded its persisted renderer cap');
  assert.match(bounded, /^A+/, 'bounded auto-resume thinking lost all committed head context');
  assert.match(bounded, /B+$/, 'bounded auto-resume thinking lost the latest tail');
  assert.match(bounded, /omitted/i, 'bounded auto-resume thinking hid truncation');
  assert.equal(module.appendBoundedStreamingThinking('prior', ''), 'prior',
    'empty redacted-thinking clock signal changed readable reasoning text');

  const appAst = parse(appText, 'thinking-App.tsx');
  let callback = null;
  visit(appAst, (node) => {
    if (callback || !ts.isCallExpression(node) || callName(node) !== 'onResumedTurn') return;
    const candidate = unwrap(node.arguments[0]);
    if (ts.isArrowFunction(candidate) || ts.isFunctionExpression(candidate)) callback = candidate;
  });
  assert.ok(callback?.body, 'missing App onResumedTurn callback');
  const startBranch = branchForValue(callback, 'phase', 'start', appAst).getText(appAst);
  assert.doesNotMatch(startBranch, /thinkingStartedAt:\s*ts/,
    'auto-resume start falsely creates a reasoning clock before a thinking signal');
  const thinkingBranch = branchForValue(callback, 'phase', 'thinking', appAst).getText(appAst);
  assert.match(thinkingBranch, /state\.appendThinking\(sessionId,\s*requestId,\s*thinkingText\)/,
    'desktop auto-resume drops readable or redacted thinking signals');
  assert.match(typeText,
    /phase:\s*'start'\s*\|\s*'thinking'\s*\|\s*'tool_use'/,
    'desktop resumed-turn type omits thinking');
  assert.match(preloadText,
    /phase:\s*'start'\s*\|\s*'thinking'\s*\|\s*'tool_use'/,
    'preload resumed-turn contract omits thinking');
  const mainFile = parse(mainText, 'thinking-main.ts');
  const emitter = topLevelFunction(mainFile, 'emitDesktopResumedTurn').getText(mainFile);
  assert.match(emitter, /phase\s*===\s*'thinking'[\s\S]{0,220}?\{ text:/,
    'main desktop thinking event must use the typed text field');
}

async function assertAutoResumeOuterPassIdentity(source = mainSource, label = 'production-auto-resume-pass-identity') {
  const file = parse(source, `${label}.ts`);
  const helper = topLevelFunction(file, 'autoResumePassRequestId').getText(file);
  const module = await compileFixture(helper, label);
  const first = module.autoResumePassRequestId('session', 'run', 1);
  const second = module.autoResumePassRequestId('session', 'run', 2);
  const third = module.autoResumePassRequestId('session', 'run', 3);
  assert.equal(new Set([first, second, third]).size, 3,
    `${label} must produce a distinct identity for every outer pass`);
  assert.equal(module.autoResumePassRequestId('session', 'run', 2), second,
    `${label} must keep one outer pass identity stable across provider retries`);

  const resume = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  const outerWhile = resume.indexOf('while (true)');
  const requestDeclaration = resume.indexOf('const requestId = autoResumePassRequestId', outerWhile);
  assert.ok(outerWhile >= 0 && requestDeclaration > outerWhile,
    `${label} must allocate requestId inside the durable outer pass loop`);
  const callSlice = resume.slice(requestDeclaration, requestDeclaration + 220);
  assert.match(callSlice, /autoResumePassRequestId\(sid,\s*resumeRunEpoch,\s*\+\+resumePass\)/,
    `${label} must monotonically advance the outer pass identity`);
}

async function assertAutoResumeCancelOwnership(source = mainSource, label = 'production-auto-resume-cancel-owner') {
  const file = parse(source, `${label}.ts`);
  const helper = topLevelFunction(file, 'resolveRequestSessionId').getText(file);
  const module = await compileFixture(helper, label);
  const requestId = 'resume-elxr-session-with-hyphens-m1abc-1';
  const recent = new Map([[requestId, {
    sessionId: 'elxr-session-with-hyphens',
    expiresAt: 10_000,
  }]]);
  assert.equal(module.resolveRequestSessionId(requestId, new Map(), recent, 1_000),
    'elxr-session-with-hyphens',
    `${label} lost request ownership after the live map was torn down`);
  assert.equal(module.resolveRequestSessionId(requestId, new Map(), recent, 11_000), undefined,
    `${label} trusted an expired request-owner tombstone`);
  assert.equal(module.resolveRequestSessionId('ordinary', new Map([['session', 'ordinary']]), recent, 1_000),
    'session',
    `${label} lost a currently live request owner`);
  const autoResume = topLevelFunction(file, 'maybeAutoResumeSession').getText(file);
  assert.match(autoResume, /rememberAutoResumeRequestOwner\(requestId,\s*sid\)/,
    `${label} does not preserve request ownership through terminal event latency`);
  const cancelStart = source.indexOf("ipcMain.handle('claude:cancel'");
  const cancelEnd = source.indexOf("ipcMain.handle('", cancelStart + 30);
  const cancelSlice = source.slice(cancelStart, cancelEnd);
  assert.match(cancelSlice, /resolveRequestSessionId\(requestId,\s*sessionLiveRequest,\s*autoResumeRequestOwners\)/,
    `${label} cancel does not consume authoritative request ownership`);
  assert.doesNotMatch(cancelSlice, /replace\(\/\^resume-/,
    `${label} cancel still guesses a hyphenated session id from request text`);
  const stopStart = source.indexOf('function requestStopAfterCurrentTool');
  const stopEnd = source.indexOf("ipcMain.handle('claude:stopAfterTool'", stopStart);
  const stopSlice = source.slice(stopStart, stopEnd);
  assert.match(stopSlice, /resolveRequestSessionId\(requestId,\s*sessionLiveRequest,\s*autoResumeRequestOwners\)/,
    `${label} stop-after-tool does not consume authoritative request ownership`);
  assert.doesNotMatch(stopSlice, /replace\(\/\^resume-/,
    `${label} stop-after-tool still guesses a hyphenated session id from request text`);
}

async function assertBootRecoveryBoundaryBehavior() {
  const helper = topLevelFunction(sessionsFile, 'reconcileInterruptedMessageOnBoot').getText(sessionsFile);
  const verify = async (source, label) => {
  const module = await compileFixture(`type Message = any;\n${source}`, label);
  const completed = { id: 'committed', inProgress: false, result: 'ok' };
  const pending = { id: 'failed-attempt', inProgress: true };
  const message = {
    id: 'assistant',
    role: 'assistant',
    content: 'round-one|BAD',
    thinking: 'think-one|BAD',
    thinkingStartedAt: 100,
    thinkingMs: 40,
    toolCalls: [completed, pending],
    streaming: true,
    ts: 90,
    streamRoundBase: {
      contentLength: 'round-one|'.length,
      thinkingLength: 'think-one|'.length,
      thinkingStartedAt: 100,
      thinkingMs: 40,
      toolCallCount: 1,
    },
  };
  const recovered = module.reconcileInterruptedMessageOnBoot(message, 500);
  assert.equal(recovered.content, 'round-one|', 'boot recovery committed rejected attempt prose');
  assert.equal(recovered.thinking, 'think-one|', 'boot recovery committed rejected attempt reasoning');
  assert.deepEqual(recovered.toolCalls, [completed], 'boot recovery committed a tentative tool call');
  assert.equal(recovered.interruptedDraft?.content, 'BAD',
    'boot recovery did not preserve rejected prose in an explicit recovery draft');
  assert.equal(recovered.interruptedDraft?.thinking, 'BAD',
    'boot recovery did not preserve rejected reasoning in an explicit recovery draft');
  assert.deepEqual(recovered.interruptedDraft?.toolCalls, [pending],
    'boot recovery did not preserve rejected tool state in an explicit recovery draft');
  };
  await verify(helper, 'production-boot-round-rollback');
  const mutant = helper.replace('if (roundBase) {', 'if (false && roundBase) {');
  assert.notEqual(mutant, helper, 'boot round-base mutant did not alter production helper');
  let killed = false;
  try { await verify(mutant, 'mutant-boot-round-rollback'); } catch { killed = true; }
  assert.ok(killed, 'oracle failed to kill boot poison-commit mutant');
  mutationsKilled += 1;
}

function assertChatPaneReasoningBoundary(source = chatPaneSource) {
  const start = source.indexOf('let roundBase:');
  assert.ok(start >= 0, 'ChatPane round base missing');
  const slice = source.slice(start, start + 3600);
  assert.match(slice, /thinkingStartedAt/,
    'ChatPane round base must snapshot the committed reasoning epoch');
  assert.match(slice, /thinkingMs/,
    'ChatPane round base must snapshot the committed reasoning duration');
  assert.match(slice, /thinkingStartedAt:\s*roundBase\.thinkingStartedAt/,
    'ChatPane rollback must restore the round reasoning epoch');
  assert.match(slice, /thinkingMs:\s*roundBase\.thinkingMs/,
    'ChatPane rollback must restore the round reasoning duration');
  assert.match(slice, /thinkClockStarted\s*=\s*roundBase\.thinkingStartedAt\s*!=\s*null/,
    'ChatPane rollback must restore its local reasoning-clock latch');
}

async function assertMobileReplayLifecycleBehavior(
  source = mobilePortalHostSource,
  label = 'production-mobile-replay-lifecycle',
) {
  const file = parse(source, `${label}.ts`);
  const helper = topLevelFunction(file, 'compactBufferedMobileDeltas').getText(file);
  const fenced = topLevelFunction(file, 'bufferedDeltasAfterHistoryFence').getText(file);
  const module = await compileFixture(String.raw`
interface Frame { v?: number; t: string; id?: string; [k: string]: unknown; }
interface BufferedDelta { frame: Frame; ts: number; sequence?: number; epoch?: number; }
${helper.replace(/^export\s+/, 'export ')}
${fenced.replace(/^export\s+/, 'export ')}
`, label);
  const expectedRetry = Array.from({ length: 256 }, (_, index) => `retry-${index}|`).join('');
  const entries = [
    {
      frame: {
        v: 1,
        t: 'delta',
        sessionId: 'session-a',
        kind: 'reset',
        turnId: 'turn-a',
        msgId: 'message-a',
      },
      ts: 1,
    },
    ...Array.from({ length: 256 }, (_, index) => ({
      frame: {
        v: 1,
        t: 'delta',
        sessionId: 'session-a',
        kind: 'chunk',
        turnId: 'turn-a',
        msgId: 'message-a',
        text: `retry-${index}|`,
      },
      ts: index + 2,
    })),
  ];
  const frozen = JSON.parse(JSON.stringify(entries));
  const compacted = module.compactBufferedMobileDeltas(entries, 256);
  assert.ok(compacted.length <= 256, 'mobile replay exceeds its 256-frame session cap');
  const resetIndex = compacted.findIndex((entry) => entry.frame?.kind === 'reset');
  const firstRetryIndex = compacted.findIndex((entry) => entry.frame?.kind === 'chunk');
  assert.ok(resetIndex >= 0, 'mobile replay evicted the only reset lifecycle frame');
  assert.ok(firstRetryIndex > resetIndex, 'mobile replay delivered retry text before its reset');
  assert.equal(
    compacted.filter((entry) => entry.frame?.kind === 'chunk').map((entry) => entry.frame.text || '').join(''),
    expectedRetry,
    'mobile replay lost retry text instead of coalescing its token burst',
  );
  assert.deepEqual(entries, frozen, 'mobile replay compaction mutated the caller-owned queue');

  const alternating = [frozen[0], ...Array.from({ length: 300 }, (_, index) => ({
    frame: {
      v: 1,
      t: 'delta',
      sessionId: 'session-a',
      kind: index % 2 === 0 ? 'chunk' : 'thinking',
      turnId: 'turn-a',
      msgId: 'message-a',
      text: `${index}|`,
    },
    ts: index + 2,
  }))];
  const boundedAlternating = module.compactBufferedMobileDeltas(alternating, 256);
  assert.ok(boundedAlternating.length <= 256, 'alternating replay exceeds its frame cap');
  assert.ok(boundedAlternating.some((entry) => entry.frame?.kind === 'reset'),
    'alternating token pressure evicted the only reset lifecycle frame');
  assert.equal(
    boundedAlternating.filter((entry) => entry.frame?.kind === 'chunk').map((entry) => entry.frame.text || '').join(''),
    alternating.filter((entry) => entry.frame?.kind === 'chunk').map((entry) => entry.frame.text || '').join(''),
    'alternating replay lost valid content admitted after reset',
  );
  assert.equal(
    boundedAlternating.filter((entry) => entry.frame?.kind === 'thinking').map((entry) => entry.frame.text || '').join(''),
    alternating.filter((entry) => entry.frame?.kind === 'thinking').map((entry) => entry.frame.text || '').join(''),
    'alternating replay lost valid reasoning admitted after reset',
  );

  const crossFence = module.compactBufferedMobileDeltas([
    { sequence: 1, epoch: 0, ts: 50, frame: { t: 'delta', sessionId: 'session-a', kind: 'chunk', turnId: 'turn-a', msgId: 'message-a', text: 'covered|' } },
    { sequence: 2, epoch: 1, ts: 50, frame: { t: 'delta', sessionId: 'session-a', kind: 'chunk', turnId: 'turn-a', msgId: 'message-a', text: 'new|' } },
  ], 256);
  const crossFenceReplay = module.bufferedDeltasAfterHistoryFence(crossFence, 1, 1);
  assert.equal(crossFenceReplay.map((entry) => entry.frame.text || '').join(''), 'new|',
    'replay compaction merged covered text across a snapshot epoch');
}

function assertMobileReplayLifecycleWiring(source = mobilePortalHostSource) {
  const start = source.indexOf('private bufferDelta(');
  const end = source.indexOf('private flushBufferedDeltas', start);
  assert.ok(start >= 0 && end > start, 'mobile replay buffer method missing');
  const slice = source.slice(start, end);
  assert.match(slice, /compactBufferedMobileDeltas\(entries,\s*256\)/,
    'mobile replay buffer bypasses lifecycle-aware compaction');
  assert.doesNotMatch(slice, /entries\.splice\(0,\s*entries\.length\s*-\s*256\)/,
    'mobile replay buffer still uses blind tail trimming');
}

async function compileFixture(source, label) {
  const file = parse(source, `${label}.ts`);
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} must transpile without TypeScript diagnostics`);
  assert.ok(file.statements.length > 0, `${label} fixture must contain code`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${label}-${Date.now()}-${Math.random()}`);
}

const CONTROL_FIXTURE = String.raw`
export async function runFixture(provider: (round: number, emit: (kind: string, data?: string) => void) => Promise<{ toolResult?: string }>) {
  let assembled = '';
  let roundSnapshot = '';
  let wrongSnapshot = '';
  let durable = '';
  const completedTools: string[] = [];
  for (let round = 0; round < 2; round += 1) {
    roundSnapshot = assembled;
    let attemptLog = '';
    const outcome = await provider(round, (kind, data = '') => {
      if (kind === 'reset') {
        assembled = roundSnapshot;
        attemptLog = '';
      } else if (kind === 'chunk') {
        assembled += data;
        attemptLog += data;
      }
    });
    if (outcome.toolResult) completedTools.push(outcome.toolResult);
    durable += attemptLog;
  }
  void wrongSnapshot;
  return { assembled, durable, completedTools };
}`;

async function assertFixtureBehavior(source, label) {
  const { runFixture } = await compileFixture(source, label);
  const result = await runFixture(async (round, emit) => {
    if (round === 0) {
      emit('chunk', 'round-one|');
      return { toolResult: 'round-one-tool-result' };
    } else {
      emit('chunk', 'failed-attempt|');
      emit('reset');
      emit('chunk', 'retry|');
      return {};
    }
  });
  assert.deepEqual(result, {
    assembled: 'round-one|retry|',
    durable: 'round-one|retry|',
    completedTools: ['round-one-tool-result'],
  }, `${label} did not preserve committed prose exactly once across retry reset`);
}

async function assertMutationTeeth() {
  await assertFixtureBehavior(CONTROL_FIXTURE, 'round-reset-control');
  const mutants = [
    ['empty reset', CONTROL_FIXTURE.replace('assembled = roundSnapshot;', "assembled = '';" )],
    ['missing snapshot advance', CONTROL_FIXTURE.replace('roundSnapshot = assembled;', 'void assembled;')],
    ['wrong snapshot', CONTROL_FIXTURE.replace('assembled = roundSnapshot;', 'assembled = wrongSnapshot;')],
    ['forward failed attempt prose', CONTROL_FIXTURE.replace('attemptLog += data;', 'attemptLog += data; durable += data;')],
  ];
  for (const [name, source] of mutants) {
    assert.notEqual(source, CONTROL_FIXTURE, `mutant did not alter fixture: ${name}`);
    let killed = false;
    try {
      await assertFixtureBehavior(source, `round-reset-mutant-${mutationsKilled}`);
    } catch {
      killed = true;
    }
    assert.ok(killed, `oracle failed to kill compiler-valid mutant: ${name}`);
    mutationsKilled += 1;
  }

  await assertWorkflowBackfillCapPressure(mainSource, 'workflow-backfill-cap-control');
  const capPressureMutant = mainSource.replace(
    'return [...prefix, ...tail];',
    'const eventBudget = Math.max(0, cap - prefix.length);\n  return [...prefix, ...tail.slice(-eventBudget)];',
  );
  assert.notEqual(capPressureMutant, mainSource, 'workflow cap-pressure mutant did not alter production source');
  let capPressureKilled = false;
  try {
    await assertWorkflowBackfillCapPressure(capPressureMutant, 'workflow-backfill-cap-mutant');
  } catch {
    capPressureKilled = true;
  }
  assert.ok(capPressureKilled, 'oracle failed to kill snapshot-prefix event-budget mutant');
  mutationsKilled += 1;
}

async function assertStructuralMutationTeeth() {
  const mutants = [
    ['reset dirty mark', () => assertResetDurabilityStructure(
      sessionsSource.replace('markSessionDirty(sessionId);\n    const durable = await forcePersistNow(sessionId);',
        'void sessionId;\n    const durable = await forcePersistNow(sessionId);'),
    )],
    ['reset force barrier', () => assertResetDurabilityStructure(
      sessionsSource.replace(
        'markSessionDirty(sessionId);\n    const durable = await forcePersistNow(sessionId);',
        'markSessionDirty(sessionId);\n    const durable = true;',
      ),
    )],
    ['reset canonical activity clock', async () => assertResetCanonicalMergeBehavior(
      removeResetActivityClock(sessionsSource),
      'mutant-reset-canonical-activity-clock',
    )],
    ['workflow anchor cap', () => assertWorkflowAnchorBounds(
      mainSource.replace('const WORKFLOW_ANCHOR_CAP = 600;', 'const WORKFLOW_ANCHOR_CAP = Number.POSITIVE_INFINITY;'),
    )],
    ['workflow terminal release', () => assertWorkflowAnchorBounds(
      mainSource.replace('workflowProjectionByAgent.delete(full.agentId);', 'void full.agentId;'),
    )],
    ['ChatPane reasoning latch', () => assertChatPaneReasoningBoundary(
      chatPaneSource.replace('thinkClockStarted = roundBase.thinkingStartedAt != null;', 'thinkClockStarted = true;'),
    )],
    ['resumed phone reset cache', () => assertPhoneResetCacheDurability(
      removePhoneResetCache(mobileSource, "if (f.phase === 'reset')"),
    )],
    ['normal phone reset cache', () => assertPhoneResetCacheDurability(
      removePhoneResetCache(mobileSource, "case 'reset':"),
    )],
    ['auto-resume outer pass identity', async () => assertAutoResumeOuterPassIdentity(
      mainSource.replace('++resumePass)', 'resumePass)'),
      'mutant-auto-resume-pass-identity',
    )],
    ['preload async reset tracking', async () => {
      const helper = topLevelFunction(preloadFile, 'createClaudeResetOrderer').getText(preloadFile);
      await assertClaudeResetOrderingBehavior(helper.replace(
        'track(id, Promise.resolve(result).then(() => undefined));',
        'void Promise.resolve(result);',
      ));
    }],
    ['preload reset listener bypass', () => assertClaudeResetOrderingWiring(
      preloadSource.replace(
        'claudeResetOrderer.reset(id, () => active.run())',
        'active.run()',
      ),
    )],
    ['preload done listener bypass', () => assertClaudeResetOrderingWiring(
      preloadSource.replace(
        'claudeResetOrderer.after(id, () => active.run(info))',
        'active.run(info)',
      ),
    )],
    ['preload steer listener bypass', () => assertClaudeResetOrderingWiring(
      preloadSource.replace(
        'claudeResetOrderer.after(id, () => active.run(info))',
        'active.run(info)',
      ),
    )],
    ['ChatPane floating rollback', () => assertChatPaneDurableResetStructure(
      chatPaneSource.replace(
        'const resetDurable = messageStillExists() ? await rollbackToRoundBase() : true;',
        'const resetDurable = messageStillExists() ? (void rollbackToRoundBase(), true) : true;',
      ),
    )],
    ['ChatPane store bypass', () => assertChatPaneDurableResetStructure(
      chatPaneSource.replace(
        'await useSessions.getState().resetMessageStream(',
        'await useSessions.getState().persist(',
      ),
    )],
    ['store exact tool prefix', () => assertExactStoreToolPrefixStructure(
      sessionsSource.replace("typeof baseline.toolCallCount === 'number'", 'false'),
    )],
    ['auto-resume ACK body retention', async () => assertAutoResumeAccumulatorBounds(
      mainSource.replace(
        "let pendingAckIds = new Set<string>(extractEventIds(notes.join('\\n')));",
        "let pendingAckText = notes.join('\\n');",
      ),
    )],
    ['auto-resume initial history prune', () => assertAutoResumeRetainedHistoryStructure(
      mainSource.replace(
        'pruneRetainedMessages(payload.messages.slice())',
        'payload.messages.slice()',
      ),
    )],
    ['auto-resume tool image IPC', () => assertAutoResumeToolProjectionStructure(
      mainSource.replace(
        'result: uiResult,',
        "result: previewToolValue(result, Number.MAX_SAFE_INTEGER),",
      ),
    )],
    ['auto-resume thinking bound', async () => assertResumedThinkingBehavior(
      sessionsSource.replace(
        'return next.slice(0, head) + marker + next.slice(next.length - tail);',
        'return next;',
      ),
    )],
    ['auto-resume false thinking clock', async () => assertResumedThinkingBehavior(
      sessionsSource,
      appSource.replace('streaming: true,\n          autoContinued:', 'streaming: true,\n          thinkingStartedAt: ts,\n          autoContinued:'),
    )],
    ['auto-resume dropped thinking phase', async () => assertResumedThinkingBehavior(
      sessionsSource,
      appSource.replace("} else if (phase === 'thinking') {", "} else if (phase === 'missing-thinking') {"),
    )],
    ['mobile replay blind tail trim', async () => {
      const mutant = mobilePortalHostSource.replace(
        'compactBufferedMobileDeltas(entries, 256)',
        'entries.slice(-256)',
      );
      assert.notEqual(mutant, mobilePortalHostSource, 'mobile replay tail-trim mutant did not alter production source');
      await assertMobileReplayLifecycleBehavior(mutant, 'mutant-mobile-replay-tail-trim');
      assertMobileReplayLifecycleWiring(mutant);
    }],
    ['mobile replay snapshot epoch merge', async () => assertMobileReplayLifecycleBehavior(
      mobilePortalHostSource.replace(
        'const identity = `${entry.epoch || 0}:${textKey}`;',
        'const identity = textKey;',
      ),
      'mutant-mobile-replay-snapshot-epoch-merge',
    )],
    ['mobile replay trusts unverified fence', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource.replace(
        'const replayFence = h.replayFence === historyFence ? historyFence : 0;',
        'const replayFence = historyFence;',
      ),
    )],
    ['mobile replay cursor reset on close', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource.replace(
        'this.deltaReplay.delete(sid);\n        return;',
        'this.deltaReplay.delete(sid);\n        this.mobileReplaySequence.delete(sid);\n        return;',
      ),
    )],
    ['mobile hydration after capture fence', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource.replace(
        'try { await this.deps.prepareHistory(sid); } catch {}',
        'try { void this.deps.prepareHistory(sid); } catch {}',
      ),
    )],
    ['mobile fenced disk fallback authority', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource,
      appSource,
      mainSource.replace(
        'partial: replayFence != null ? true : !full || !complete,',
        'partial: !full || !complete,',
      ),
    )],
    ['mobile fenced disk fallback body overlap', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource,
      appSource,
      mainSource.replace(
        'if (replayFence != null) return [];',
        'if (false && replayFence != null) return [];',
      ),
    )],
    ['mobile desktop user bypasses open buffer', async () => assertMobileSessionOpenReplayFence(
      mobilePortalHostSource.replace(
        'if (this.openingSessions.has(sessionId)) this.bufferDelta(sessionId, frame, eventTs, replayStamp);\n      else this.send(frame);',
        'this.send(frame);',
      ),
    )],
    ['Stop reset-orderer drain bypass', async () => assertStopDrainsAcceptedResetEvents(
      preloadSource.replace(
        'await waitForClaudeResetOrdererIdle(claudeResetOrderer, requestId);',
        'void waitForClaudeResetOrdererIdle(claudeResetOrderer, requestId);',
      ),
    )],
    ['Stop timeout drain receipt discard', async () => assertStopTimeoutRevokesResetOwnership(
      preloadSource.replace(
        'const resetCallbacksDrained = await waitForClaudeResetOrdererIdle(claudeResetOrderer, requestId);',
        'await waitForClaudeResetOrdererIdle(claudeResetOrderer, requestId); const resetCallbacksDrained = true;',
      ),
    )],
    ['Stop timeout generation bypass', async () => assertStopTimeoutRevokesResetOwnership(
      preloadSource,
      chatPaneSource.replace(
        '&& input.resetGeneration === input.currentGeneration',
        '&& true',
      ),
    )],
    ['phone resumed raw unbounded', async () => assertPhoneResumedRawBound(
      mobileSource.replace(
        'if (next.length <= RESUMED_RAW_MAX_CHARS) return next;',
        'if (true || next.length <= RESUMED_RAW_MAX_CHARS) return next;',
      ),
    )],
    ['phone resumed terminal retains raw', async () => assertPhoneResumedRawBound(
      mobileSource.replace('delete a._raw;', 'void a._raw;'),
    )],
    ['fail-closed steer receipt drop', () => assertDurabilityFailureStopsStream(
      chatPaneSource.replace(
        'queueDrain.queueUnconsumedSteers(sId, reqId, receipt?.unconsumed || []);',
        'void receipt;',
      ),
    )],
    ['false reset durability admission', () => assertDurabilityFailureStopsStream(
      chatPaneSource.replace('if (!resetDurable) {', 'if (false && !resetDurable) {'),
    )],
    ['workflow terminal snapshot release', async () => assertWorkflowTerminalSnapshotMaterialization(
      mainSource.replace(
        'if (terminalSnapshot) workflowEventLog.push(terminalSnapshot);',
        'void terminalSnapshot;',
      ),
    )],
    ['worker live aggregate append', () => assertLongLivedAggregateBounds(
      mainSource.replace(
        'assembled = appendBoundedRoundText(assembled, data, LONG_LIVED_AGGREGATE_MAX_CHARS);',
        'assembled += data;',
      ),
    )],
    ['oldest-first retained media budget', async () => assertToolResultMediaHardBound(
      mainSource.replace(
        'for (let messageIndex = out.length - 1; messageIndex >= 0; messageIndex--) {',
        'for (let messageIndex = 0; messageIndex < out.length; messageIndex++) {',
      ),
      'mutant-oldest-first-retained-media',
    )],
    ['same-round aggregate media bypass', () => assertToolResultBatchPeakWiring(
      mainSource.replace(
        "appendBoundedToolResultMedia(toolResults, {\n          type: 'tool_result',",
        "toolResults.push({\n          type: 'tool_result',",
      ),
    )],
    ['parallel tool slot direct assignment', async () => assertParallelToolSlotPeakBound(
      mainSource.replace(
        "setBoundedToolResultSlot(\n              slots,\n              idx,\n              { type: 'tool_result', tool_use_id: block.id, content: resultContent },\n            );",
        "slots[idx] = { type: 'tool_result', tool_use_id: block.id, content: resultContent };",
      ),
      'mutant-parallel-tool-slot-direct-assignment',
    )],
    ['aborted auto-resume outer drain', () => assertAutoResumeAbortOwnership(
      mainSource.replace(
        'if (ac.signal.aborted || operatorHaltedSessions.has(sid)) break;',
        'if (false && (ac.signal.aborted || operatorHaltedSessions.has(sid))) break;',
      ),
    )],
    ['quit auto-resume entry admission', () => assertAutoResumeQuitOwnership(
      mainSource.replace(
        'if (!sessionProducerAdmissionOpen()) return;\n  // Explicit operator Stop',
        'if (false && !sessionProducerAdmissionOpen()) return;\n  // Explicit operator Stop',
      ),
    )],
    ['quit renderer false receipt accepted', async () => assertRendererQuitFlushBarrier(
      mainSource.replace(
        "&& (receipt as { ok?: unknown }).ok === true);",
        "&& (receipt as { ok?: unknown }).ok !== undefined);",
      ),
      appSource,
      'mutant-quit-renderer-false-receipt',
    )],
    ['quit renderer request bypass', async () => assertRendererQuitFlushBarrier(
      mainSource.replace(
        "portalRendererRequest('flushBeforeQuit', {}, 6_000, targetWindow)",
        'Promise.resolve({ ok: true })',
      ),
      appSource,
      'mutant-quit-renderer-request-bypass',
    )],
    ['quit renderer inventory truncation', async () => assertRendererQuitFlushBarrier(
      mainSource.replace('targets.map((targetWindow) =>', 'targets.slice(0, 1).map((targetWindow) =>'),
      appSource,
      'mutant-quit-renderer-inventory-truncation',
    )],
    ['quit renderer fire-and-forget persist', async () => assertRendererQuitFlushBarrier(
      mainSource,
      appSource.replace(
        'data = { ok: await forcePersistUntilQuiet() };',
        'void forcePersistUntilQuiet(); data = { ok: true };',
      ),
      'mutant-quit-renderer-floating-persist',
    )],
    ['quit store close races renderer flush', async () => assertRendererQuitFlushBarrier(
      mainSource.replace(
        "if (!(await flushRenderers())) return 'preflight-failed';",
        "void closePersistence();\n  if (!(await flushRenderers())) return 'preflight-failed';",
      ),
      appSource,
      'mutant-quit-store-close-race',
    )],
    ['quit continues after failed renderer flush', async () => assertQuitProducerQuiescentCut(
      mainSource.replace(
        "if (!(await flushRenderers())) return 'preflight-failed';",
        "if (!(await flushRenderers())) void 0;",
      ),
      'mutant-quit-renderer-failure-fallthrough',
    )],
    ['quit destroys ownership before renderer flush', async () => assertFailedQuitPreservesAutoResumeOwnership(
      mainSource.replace(
        "if (!(await flushRenderers())) return 'preflight-failed';",
        "void quiesceProducers();\n  if (!(await flushRenderers())) return 'preflight-failed';",
      ),
    )],
    ['failed force persist drops retry ownership', async () => {
      const mutant = removeForcePersistRetrySchedule();
      await assertForcePersistFailureRearms(mutant, 'mutant-force-persist-retry-drop');
    }],
    ['quit omits final renderer flush', async () => assertQuitProducerQuiescentCut(
      mainSource.replace(
        'if (!(await flushRenderers())) return \'final-flush-failed\';',
        'if (false && !(await flushRenderers())) return \'final-flush-failed\';',
      ),
      'mutant-quit-final-flush-bypass',
    )],
    ['quit ignores producer drain failure', async () => assertQuitProducerQuiescentCut(
      mainSource.replace(
        'if (!(await quiesceProducers())) return \'producer-drain-failed\';',
        'if (false && !(await quiesceProducers())) return \'producer-drain-failed\';',
      ),
      'mutant-quit-producer-drain-bypass',
    )],
    ['stale overlapping mobile open', async () => assertMobileOpenGenerationOwnership(
      mobilePortalHostSource.replace(
        'if (!ownsMobileSessionOpen(this.sessionOpenEpoch, sid, openGeneration)) return;',
        'if (false && !ownsMobileSessionOpen(this.sessionOpenEpoch, sid, openGeneration)) return;',
      ),
    )],
    ['mobile replay before history', () => assertMobileOpenHistoryBeforeReplay(
      mobilePortalHostSource.replace(
        'this.flushBufferedDeltas(sid, sinceSequence, replayFence);',
        'void replayFence;',
      ),
    )],
    ['late superseded whole overlay', async () => assertLateHistoryChunkCannotEraseReplay(
      mobileSource.replace(
        'if (pending.superseded) return undefined;',
        'if (false && pending.superseded) return undefined;',
      ),
    )],
  ];
  if (mainSource.includes('function quitPersistenceOutcomeAction')) {
    mutants.push(
      ['post-quiescence failure reopens admission', async () => assertFailedQuitPreservesAutoResumeOwnership(
        mainSource.replace(
          "if (outcome === 'final-flush-failed') return 'retry';",
          "if (outcome === 'final-flush-failed') return 'cancel';",
        ),
        'mutant-post-quiescence-reopen',
      )],
      ['provisional timer consumes wake', async () => assertProvisionalQuitWakeOwnership(
        mainSource.replace(
          'if (isQuittingForReal) {\n      current.timer = undefined;\n      return;',
          'if (false && isQuittingForReal) {\n      current.timer = undefined;\n      return;',
        ),
        'mutant-provisional-timer-consumes-wake',
      )],
      ['provisional schedule drops wake', async () => assertProvisionalQuitWakeOwnership(
        mainSource.replace(
          'retainParentAutoResumeIntentWhileQuitting(epoch, incoming);',
          'void incoming;',
        ),
        'mutant-provisional-schedule-drops-wake',
      )],
      ['active completion drops deferred wake during provisional quit', async () => assertProvisionalQuitWakeOwnership(
        mainSource.replace(
          'if (isQuittingForReal) {\n    retainParentAutoResumeIntentWhileQuitting(epoch, incoming);\n    return;\n  }',
          'if (isQuittingForReal) return;',
        ),
        'mutant-active-completion-drops-deferred-wake',
      )],
      ['quit chat admission bypass', () => assertQuitProducerAdmissionGate(
        mainSource.replace(
          "if (!sessionProducerAdmissionOpen()) return { ok: false, error: 'Apex is quitting' };",
          "if (false && !sessionProducerAdmissionOpen()) return { ok: false, error: 'Apex is quitting' };",
        ),
      )],
      ['quit reuses destructive ELXR stop', () => assertQuitSpecificElxrPreservation(
        mainSource.replace('quiesceElxrDaemonForQuit();', 'elxrDaemonStopTimer();'),
      )],
      ['quit deletes physical resume latch', () => assertQuitSpecificElxrPreservation(
        addQuitElxrPhysicalLatchDeletion(),
      )],
    );
  }
  if (mainSource.includes('function settleQuitPersistenceUntilTerminal')) {
    mutants.push(
      ['quit close failure is falsely committed', async () => assertQuitTerminalLifecycle(
        mainSource.replace(
          "try { await closePersistence(); } catch { return 'close-failed'; }",
          'try { await closePersistence(); } catch {}',
        ),
        'mutant-quit-close-failure-committed',
      )],
      ['quit terminal retry ignores its attempt bound', async () => assertQuitTerminalLifecycle(
        mainSource.replace(
          'const limit = Math.max(1, Math.min(16, Math.trunc(maxAttempts) || 1));',
          'const limit = 16;',
        ),
        'mutant-quit-unbounded-terminal-retry',
      )],
      ['quit prepare destroys auto-resume ownership', async () => assertQuitTerminalLifecycle(
        mainSource.replace(
          'quiesceParentAutoResumeForQuit();',
          'stopParentAutoResumeForQuit();',
        ),
        'mutant-quit-destructive-prepare',
      )],
      ['quit cancellation drops producer restoration', async () => assertQuitTerminalLifecycle(
        mainSource.replace(
          'resumeParentAutoResumeAfterQuitCancellation();',
          'void 0;',
        ),
        'mutant-quit-cancellation-drops-owners',
      )],
    );
  }
  if (mainSource.includes('function beginSessionPersistenceCloseForQuit')) {
    mutants.push(
      ['quit store admission gate does not latch', async () => assertQuitStoreAdmissionCut(
        mainSource.replace(
          'sessionPersistenceQuitting = true;\n  return true;',
          'return true;',
        ),
        'mutant-quit-store-gate-no-latch',
      )],
      ['quit store admission waits before claiming', async () => assertQuitStoreAdmissionCut(
        mainSource.replace(
          'if (!beginSessionPersistenceCloseForQuit()) return;',
          'await Promise.resolve();\n  if (!beginSessionPersistenceCloseForQuit()) return;',
        ),
        'mutant-quit-store-gate-after-await',
      )],
      ['quit pre-drain failure leaves persistence closed', async () => assertQuitStoreAdmissionCut(
        mainSource.replace(
          'reopenSessionPersistenceAfterFailedClose();',
          'void 0;',
        ),
        'mutant-quit-store-gate-not-reopened',
      )],
    );
  }
  if (mainSource.includes('function requestWindowsSessionEndDurability')) {
    mutants.push(
      ['Windows session end does not delay close', async () => assertWindowsSessionEndDurability(
        mainSource.replace(
          'if (codexQuitBarrierComplete) return false;\n  event.preventDefault();',
          'if (codexQuitBarrierComplete) return false;\n  void event;',
        ),
        'mutant-windows-session-end-no-delay',
      )],
      ['Windows session end schedules duplicate quits', async () => assertWindowsSessionEndDurability(
        mainSource.replace(
          'if (windowsSessionEndQuitRequested) return true;',
          'if (false && windowsSessionEndQuitRequested) return true;',
        ),
        'mutant-windows-session-end-duplicate-quit',
      )],
      ['Windows session end listener is main-window-only', async () => assertWindowsSessionEndDurability(
        mainSource.replace(
          "if (process.platform === 'win32') {\n      w.on('query-session-end'",
          "if (false && process.platform === 'win32') {\n      w.on('query-session-end'",
        ),
        'mutant-windows-session-end-listener-disabled',
      )],
    );
  }
  if (sessionsSource.includes('function settleSessionPersistenceUntilQuiet')) {
    mutants.push(
      ['quit accepts first durable snapshot with trailing mutation', async () => assertQuitRendererPersistenceQuiet(
        sessionsSource.replace('if (isQuiet()) return true;', 'return true;'),
        appSource,
        'mutant-quit-first-snapshot-accepted',
      )],
      ['quit accepts rejected renderer persistence', async () => assertQuitRendererPersistenceQuiet(
        sessionsSource.replace('if (!durable) return false;', 'if (!durable) return true;'),
        appSource,
        'mutant-quit-rejected-persist-accepted',
      )],
      ['quit uses ordinary force receipt', async () => assertQuitRendererPersistenceQuiet(
        sessionsSource,
        appSource.replace('data = { ok: await forcePersistUntilQuiet() };', 'data = { ok: await forcePersistNow() };'),
        'mutant-quit-ordinary-force-receipt',
      )],
    );
  }
  if (mainSource.includes('function parseDurableAgentResultsSnapshot')) {
    mutants.push(
      ['generic notice enqueue omits disk transition', async () => assertDurableAgentResultsDiskOwnership(
        mainSource.replace(
          'durableAgentResults.set(sid, arr);\n  if (!persistDurableAgentResultsSnapshot())',
          'durableAgentResults.set(sid, arr);\n  if (false && !persistDurableAgentResultsSnapshot())',
        ),
        'mutant-generic-notice-enqueue-memory-only',
      )],
      ['quit skips generic notice snapshot', async () => assertDurableAgentResultsDiskOwnership(
        mainSource.replace(
          'if (!persistDurableAgentResultsSnapshot()) return false;',
          'if (false && !persistDurableAgentResultsSnapshot()) return false;',
        ),
        'mutant-quit-skips-generic-notice-snapshot',
      )],
      ['boot skips generic notice rearm', async () => assertDurableAgentResultsDiskOwnership(
        mainSource.replace('rearmPersistedDurableAgentResults();', 'void rearmPersistedDurableAgentResults;'),
        'mutant-boot-skips-generic-notice-rearm',
      )],
    );
  }
  if (mainSource.includes('function beginSessionProducerAdmission')) {
    mutants.push(
      ['routine quota continuation ignores stale admission', async () => assertQuitAdmissionReservations(
        mainSource.replace(
          'const admissionOpen = sessionProducerAdmissionStillOpen(admission);',
          'const admissionOpen = true;',
        ),
        'mutant-routine-stale-admission',
      )],
      ['quit drain ignores admission reservations', async () => assertQuitAdmissionReservations(
        mainSource.replace(
          'pendingSessionProducerAdmissions.size === 0',
          'pendingSessionProducerAdmissions.size >= 0',
        ),
        'mutant-quit-drain-admission-reservations',
      )],
      ['quit does not invalidate admission generation', async () => assertQuitAdmissionReservations(
        mainSource.replace('sessionProducerAdmissionGeneration += 1;', 'sessionProducerAdmissionGeneration += 0;'),
        'mutant-quit-admission-generation-stable',
      )],
    );
  }

  for (const [name, probe] of mutants) {
    let killed = false;
    try { await probe(); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill structural mutant: ${name}`);
    mutationsKilled += 1;
  }
}

const sites = {
  worker: emitCallbackFor(namedFunction('runSubagent'), 'worker'),
  autoResume: emitCallbackFor(namedFunction('maybeAutoResumeSession'), 'auto-resume'),
  routine: emitCallbackFor(autonomousRunHandler(), 'routine'),
  elxr: emitCallbackFor(namedFunction('elxrRunLeasedJob'), 'ELXR'),
};

await check('all four A9 reset consumers are bound to production call sites', async () => {
  assert.deepEqual(Object.keys(sites), ['worker', 'autoResume', 'routine', 'elxr']);
  assert.equal(new Set(Object.values(sites).map((site) => site.call.pos)).size, 4,
    'A9 consumer inventory must resolve to four distinct production calls');
});

await check('preload orders retry events behind the async reset barrier', async () => {
  await assertClaudeResetOrderingBehavior();
  await assertClaudeListenerDisposalBehavior();
  assertClaudeResetOrderingWiring();
});

await check('Stop drains accepted reset-ordered events before listener cleanup', async () => {
  await assertStopDrainsAcceptedResetEvents();
});

await check('Stop timeout revokes every delayed reset callback before terminal cleanup', async () => {
  await assertStopTimeoutRevokesResetOwnership();
});

await check('ChatPane reset uses the authoritative durable store transaction', async () => {
  assertChatPaneDurableResetStructure();
});

await check('false reset or tool-checkpoint durability stops the stream fail closed', async () => {
  assertDurabilityFailureStopsStream();
});

await check('worker preserves committed rounds across buffered or rollback-aware projection', async () => {
  assertCumulativeBehavior(sites.worker, ['assembled']);
  const strategy = workerProjectionStrategy(sites.worker);
  if (strategy === 'rollback') await assertWorkflowRollbackBehavior();
});

await check('auto-resume preserves receipt prose and reset-replays committed mobile prose', async () => {
  assertCumulativeBehavior(sites.autoResume, ['resumedProse', 'phoneStreamed']);
  const desktopPayload = assertAutoResumeMobileBehavior(sites.autoResume);
  assertDesktopResetBehavior(desktopPayload);
});

await check('store reset rolls back tentative tools and committed reasoning atomically', async () => {
  await assertTentativeToolRollbackBehavior();
  assertExactStoreToolPrefixStructure();
});

await check('store reset starts an immediate durability barrier', async () => {
  assertResetDurabilityStructure();
});

await check('store reset wins canonical merge against rejected prose and tentative tools', async () => {
  await assertResetCanonicalMergeBehavior();
});

await check('every live assistant starts with a durable empty round boundary', async () => {
  assertInitialRoundBoundaryStructure();
});

await check('workflow reset anchors and live projections stay hard bounded', async () => {
  assertWorkflowAnchorBounds();
  await assertWorkflowActiveAnchorRetention();
});

await check('workflow terminal replay materializes the final committed projection', async () => {
  await assertWorkflowTerminalSnapshotMaterialization();
});

await check('phone reset preserves warm live and cold-cache round state', async () => {
  await assertPhoneRoundRollbackBehavior();
});

await check('phone rejects a delayed duplicate start for a finalized pass', async () => {
  await assertPhoneDuplicateStartBehavior();
});

await check('phone resumed turns keep no unbounded hidden raw transcript', async () => {
  await assertPhoneResumedRawBound();
});

await check('phone reset replaces the persisted open-thread cache', async () => {
  assertPhoneResetCacheDurability();
});

await check('mobile replay preserves reset under reconnect token pressure', async () => {
  await assertMobileReplayLifecycleBehavior();
  assertMobileReplayLifecycleWiring();
});

await check('overlapping mobile opens reject late stale history ownership', async () => {
  await assertMobileOpenGenerationOwnership();
});

await check('mobile session open sends captured history before replaying live deltas', async () => {
  assertMobileOpenHistoryBeforeReplay();
});

await check('mobile session open replays only frames newer than its exact capture fence', async () => {
  await assertMobileSessionOpenReplayFence();
});

await check('late full-history chunks cannot erase newer replayed turns', async () => {
  await assertLateHistoryChunkCannotEraseReplay();
});

await check('phone reset assigns exact capMid and capTail committed projections', async () => {
  await assertPhoneProjectedProseBehavior();
});

await check('phone reset preserves every represented committed tool by prefix count', async () => {
  await assertPhoneProjectedToolBehavior();
});

await check('phone reconciliation rejects delayed older round markers', async () => {
  await assertPhoneMarkerEpochBehavior();
});

await check('phone round capture advances epochs only for new committed boundaries', async () => {
  await assertPhoneCaptureEpochBehavior();
});

await check('parallel tool completion advances only the contiguous settled prefix', async () => {
  await assertSettledToolPrefixBehavior();
});

await check('auto-resume accumulators and reset baselines remain explicitly bounded', async () => {
  await assertAutoResumeAccumulatorBounds();
  assertLongLivedAggregateBounds();
});

await check('auto-resume provider history and image IPC remain bounded', async () => {
  assertAutoResumeRetainedHistoryStructure();
  assertAutoResumeToolProjectionStructure();
  await assertToolResultMediaHardBound();
  await assertToolResultBatchPeakBound();
});

await check('every same-round tool-result accumulator enforces its peak media bound', async () => {
  assertToolResultBatchPeakWiring();
});

await check('interactive parallel tool slots enforce the media bound before settlement', async () => {
  await assertParallelToolSlotPeakBound();
});

await check('aborted auto-resume exits before draining another durable batch', async () => {
  assertAutoResumeAbortOwnership();
});

await check('quit revokes scheduled and active auto-resume ownership', async () => {
  assertAutoResumeQuitOwnership();
});

await check('clean quit flushes renderer sessions before main rejects store writes', async () => {
  await assertRendererQuitFlushBarrier();
});

await check('failed clean quit preserves background ownership before commit', async () => {
  await assertFailedQuitPreservesAutoResumeOwnership();
});

await check('failed preflight restores every provisional parent wake owner', async () => {
  await assertProvisionalQuitWakeOwnership();
});

await check('quit admission stays closed across producer drain and store close', async () => {
  assertQuitProducerAdmissionGate();
});

await check('quit admission reservations fence every pre-registration await', async () => {
  await assertQuitAdmissionReservations();
});

await check('quit-specific ELXR quiescence preserves durable work and task latches', async () => {
  assertQuitSpecificElxrPreservation();
});

await check('generic durable agent notices survive clean exit and boot rearm', async () => {
  await assertDurableAgentResultsDiskOwnership();
});

await check('failed forced persistence restores retry scheduling ownership', async () => {
  await assertForcePersistFailureRearms();
});

await check('quit renderer receipt settles every trailing persistence generation', async () => {
  await assertQuitRendererPersistenceQuiet();
});

await check('quit drains producers before its final renderer flush and store close', async () => {
  await assertQuitProducerQuiescentCut();
});

await check('quit failure reaches a bounded reversible terminal state', async () => {
  await assertQuitTerminalLifecycle();
});

await check('quit store admission linearizes before asynchronous drain', async () => {
  await assertQuitStoreAdmissionCut();
});

await check('Windows session end routes through the durable app quit owner', async () => {
  await assertWindowsSessionEndDurability();
});

await check('auto-resume persists bounded thinking only after a real signal', async () => {
  await assertResumedThinkingBehavior();
});

await check('auto-resume outer passes own distinct durable identities', async () => {
  await assertAutoResumeOuterPassIdentity();
  await assertAutoResumeCancelOwnership();
});

await check('boot recovery restores the last durable round and preserves rejected draft bytes', async () => {
  await assertBootRecoveryBoundaryBehavior();
});

await check('ChatPane reset restores the exact committed reasoning epoch', async () => {
  assertChatPaneReasoningBoundary();
});

await check('routine preserves committed rounds and excludes failed prose from durable log', async () => {
  assertCumulativeBehavior(sites.routine, ['assembledText']);
  assertDurableLogBuffer(sites.routine, 'assembledText');
});

await check('ELXR preserves committed rounds and excludes failed prose from durable log', async () => {
  assertCumulativeBehavior(sites.elxr, ['assembled']);
  assertDurableLogBuffer(sites.elxr, 'assembled');
});

await check('oracle kills reset rollback and failed-forwarding mutants', async () => {
  await assertMutationTeeth();
  await assertStructuralMutationTeeth();
});

const sourceHash = createHash('sha256').update(fs.readFileSync(import.meta.filename)).digest('hex');
if (failures.length) {
  console.error(`check:round-reset-preservation FAILED (${failures.length} of ${checks} cases; ${mutationsKilled} mutations killed; sha256 ${sourceHash})`);
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.detail}`);
  process.exit(1);
}

console.log(`check:round-reset-preservation passed (${checks} cases; ${mutationsKilled} mutations killed; sha256 ${sourceHash})`);
