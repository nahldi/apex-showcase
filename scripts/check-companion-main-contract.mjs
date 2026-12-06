import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';

const main = readFileSync(resolve(import.meta.dirname, '..', 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const between = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  return from >= 0 && to > from ? source.slice(from, to) : '';
};

function failures(source) {
  const companionBlock = between(source, 'type CompanionBounds', 'function appIconPath');
  const containmentIndex = companionBlock.indexOf('installPrivilegedRendererContainment(quickWin');
  const loadIndex = companionBlock.indexOf('quickWin.loadURL(url)');
  const send = between(source, "ipcMain.handle('companion:send'", "ipcMain.handle('companion:stop'");
  const stop = between(source, "ipcMain.handle('companion:stop'", "ipcMain.handle('companion:reply-approval'");
  const approval = between(source, "ipcMain.handle('companion:reply-approval'", "ipcMain.handle('companion:open-main'");
  const openMain = between(source, "ipcMain.handle('companion:open-main'", 'function appIconPath');
                                                                              
                                                                                 
  const toggle = between(source, 'function toggleQuickWindow()', "ipcMain.handle('companion:get-state'");
  const channels = ['get-state', 'select-session', 'set-expanded', 'set-pinned', 'send', 'stop', 'reply-approval', 'open-main'];
  const permissionSlot = between(source, 'interface PermissionSlot', 'const PERMISSION_TTL_MS');
  const permissionResolver = between(source, 'function resolvePermissionResponse', "ipcMain.handle('permission:respond'");
  const deliveryTarget = between(source, 'function companionDeliveryWindow', 'async function deliverCompanionPrompt');
  const selectedTail = between(source, 'function companionSelectedSessionTail', 'function companionSessionTelemetry');
  const statePoll = between(source, 'function buildCompanionState', 'function currentCompanionState');
  const pinHelper = between(source, 'function setCompanionPinned', 'function registerCompanionShortcut');
  const checks = [
    ['all Companion IPC channels exist', channels.every((channel) => source.includes(`ipcMain.handle('companion:${channel}'`))],
    ['dead Companion list-sessions IPC stays removed', !source.includes("ipcMain.handle('companion:list-sessions'")],
    ['Companion loads its own contained route', companionBlock.includes("privilegedRendererShellUrl('/companion')") && containmentIndex >= 0 && loadIndex > containmentIndex],
    ['window restores its persisted topmost state and stays absent from taskbar', /alwaysOnTop:\s*companionPinned/.test(toggle) && /skipTaskbar:\s*true/.test(toggle)],
    ['collapsed presentation does not activate', toggle.includes('showInactive()')],
    ['blur collapses instead of closing', toggle.includes("quickWin.on('blur'") && toggle.includes('setCompanionExpanded(false, false)') && !between(toggle, "quickWin.on('blur'", "quickWin.on('closed'").includes('.close(')],
    ['selection stays independent from main active session', !between(source, "ipcMain.handle('companion:select-session'", "ipcMain.handle('companion:set-expanded'").includes('setActive')],
    ['IPC is bound to the Companion webContents', source.includes('event.sender === quickWin.webContents') && send.includes('isCompanionSender(event)')],
    ['send is receipt-backed, deduplicated, and retryable after rejection', send.includes('deliverCompanionPrompt') && send.includes('clientMsgId') && companionBlock.includes('clientMsgId: messageId') && companionBlock.includes('if (!result.accepted)') && companionBlock.includes('companionPendingSend.delete(duplicateKey)') && !send.includes("webContents.send('cab:remote-prompt'")],
    ['delivery is owned only by the primary renderer queue', deliveryTarget.includes('return win') && !deliveryTarget.includes('sessionWindows') && companionBlock.includes('portalRendererRequest')],
    ['send cannot activate or create the main window', !/win\.(show|focus)\s*\(/.test(send) && !/createWindow|setActive/.test(send)],
    ['stop uses the selected live request', stop.includes('sessionLiveRequest.get(sessionId)') && stop.includes('cancelLiveRequest(requestId)')],
    ['approval reuses first-response-wins resolver', approval.includes('requestId') && approval.includes('resolvePermissionResponse')],
    ['approval slot carries secret-safe display metadata', permissionSlot.includes('display: PermissionDisplayMetadata') && source.includes('details: maskSecrets(previewToolValue(input, 800)).masked') && companionBlock.includes('approval?.[1].display')],
    ['external approval resolution dismisses the main popup once', permissionResolver.includes('slot.cb(decision)') && source.includes('dismissPermissionPrompt') && source.includes('if (slot.dismissed) return')],
    ['approval ownership is bound to the selected session', source.includes('sessionId?: string;') && source.includes('sessionId,\n      display: permissionDisplayMetadata') && source.includes("appGateMeta: NativeAppPromptMeta | undefined = { appId: '', sensitive: false, sessionId }") && /sessionId: active\.payload\.sessionId,\s*display: permissionDisplayMetadata/.test(source) && companionBlock.includes('slot.sessionId === session.id') && approval.includes('slot.sessionId !== companionSelectedSessionId')],
    ['question metadata is session-owned and always cleaned up', source.includes('const pendingWidgetMeta = new Map') && source.includes('pendingWidgetMeta.set(id, { sessionId: opts.sessionId, kind, spec })') && source.includes('pendingWidgetMeta.delete(id)')],
    ['thinking and question phases are reachable from durable state', companionBlock.includes("? 'thinking' : content ? 'reply' : 'running'") && companionBlock.includes("approval ? 'approval' : widget ? 'question'")],
    ['ask replies resolve the pending widget exactly once', source.includes('if (done) return; done = true;') && send.includes("pendingWidget[1].kind !== 'ask'") && send.includes('pendingWidgets.get(pendingWidget[0])') && send.includes('resolveWidget({ answer: text })')],
    ['only explicit open-main activates Apex', /win\.show\(\)/.test(openMain) && /win\.focus\(\)/.test(openMain) && openMain.includes("'cab:focus-session'")],
    ['pin, expansion, selection, and bounds persist', ['pinned', 'expanded', 'selectedSessionId', 'bounds'].every((field) => source.includes(field)) && source.includes('persistCompanionState')],
    ['pin and unpin apply the persisted always-on-top value', pinHelper.includes('setAlwaysOnTop(companionPinned)') && pinHelper.includes('persistCompanionState({ pinned: companionPinned })')],
    ['state polling uses metadata plus one signature-cached selected tail', companionBlock.includes("readJson<{ sessions?: any[] }>(storeFile") && selectedTail.includes('companionTailCache.signature === signature') && selectedTail.includes('sessionStore.readTail(sessionId') && statePoll.includes('companionSelectedSessionTail(selected.id)') && !statePoll.includes('readWholeStoreCompat') && !statePoll.includes('readSessionMessages')],
    ['non-streaming completed replies settle idle', companionBlock.includes("streaming ? livePhase : 'idle'")],
    ['screen capture sources are never exposed by Companion', !companionBlock.includes('desktopCapturer') && !companionBlock.includes('getSources(')],
  ];
  return checks.filter(([, ok]) => !ok).map(([label]) => label);
}

const failed = failures(main);
for (const label of failed) console.error(`not ok - ${label}`);
if (failed.length) process.exit(1);

const compile = (candidate) => ts.transpileModule(candidate, {
  compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
}).outputText;
const redactorBlock = between(main, 'function redactToolPreview', 'function toolFailed');
const metadataBlock = between(main, 'function permissionDisplayMetadata', 'function dismissPermissionPrompt');
const secretMaskSource = readFileSync(resolve(import.meta.dirname, '..', 'src/lib/secretMask.ts'), 'utf8').replace(/\r\n/g, '\n');
const secretMaskJs = ts.transpileModule(secretMaskSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { maskSecrets } = await import(`data:text/javascript;base64,${Buffer.from(secretMaskJs).toString('base64')}`);
                                                                                
                                                                                
                                                                                
                        
const toolImageSource = readFileSync(resolve(import.meta.dirname, '..', 'electron/toolImageResult.ts'), 'utf8').replace(/\r\n/g, '\n');
const toolImageJs = ts.transpileModule(toolImageSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { transformToolResultText } = await import(`data:text/javascript;base64,${Buffer.from(toolImageJs).toString('base64')}`);
assert.equal(typeof transformToolResultText, 'function', 'toolImageResult.ts must export transformToolResultText');
const metadataFactory = new Function('maskSecrets', 'transformToolResultText', `${compile(redactorBlock + metadataBlock)}; return permissionDisplayMetadata;`);
const metadata = metadataFactory(maskSecrets, transformToolResultText)('http_request', { url: 'https://example.test/', apiKey: 'raw-secret' }, 'high');
assert.equal(metadata.toolName, 'http_request');
assert.equal(metadata.risk, 'high');
assert.ok(metadata.action.includes('http request'));
assert.ok(!metadata.details.includes('raw-secret'), 'Companion permission details must redact secrets');

const dismissBlock = between(main, 'function dismissPermissionPrompt', 'function resolvePermissionResponse');
const dismissalHarness = (candidate) => {
  const events = [];
  const publishCompanionState = () => events.push('publish');
  const win = { isDestroyed: () => false, webContents: { send: (channel, payload) => events.push(`${channel}:${payload.id}`) } };
  const run = new Function('win', 'publishCompanionState', `${compile(candidate)}; return dismissPermissionPrompt;`)(win, publishCompanionState);
  const slot = { dismissed: false };
  run('permission-1', slot);
  run('permission-1', slot);
  return events;
};
assert.deepEqual(dismissalHarness(dismissBlock), ['permission:dismiss:permission-1', 'publish'], 'permission dismissal must emit exactly once');
const dismissalMutant = dismissBlock.replace('if (slot.dismissed) return;', '');
assert.notDeepEqual(dismissalHarness(dismissalMutant), ['permission:dismiss:permission-1', 'publish'], 'dismissal idempotency mutant must die');

const deliveryTargetSource = between(main, 'function companionDeliveryWindow', 'async function deliverCompanionPrompt');
const deliveryTargetFactory = new Function('win', 'sessionWindows', `${compile(deliveryTargetSource)}; return companionDeliveryWindow;`);
const primary = { isDestroyed: () => false };
const detached = { isDestroyed: () => false };
assert.equal(deliveryTargetFactory(primary, new Map([['s1', detached]]))(), primary, 'Companion delivery must ignore detached session renderers');
assert.equal(deliveryTargetFactory({ isDestroyed: () => true }, new Map([['s1', detached]]))(), null, 'Companion delivery must fail honestly without the primary renderer');

const tailSource = between(main, 'function companionSelectedSessionTail', 'function companionSessionTelemetry');
const buildTailHarness = (candidate) => {
  const calls = [];
  let signature = { main: '10:1', wal: '0:0' };
  const fs = { statSync: (file) => {
    const value = file.endsWith('.wal') ? signature.wal : signature.main;
    const [size, mtimeMs] = value.split(':').map(Number);
    if (!size) throw new Error('missing');
    return { size, mtimeMs };
  } };
  const path = { join: (...parts) => parts.join('/') };
  const sessionStore = { sessionsDir: '/sessions', readTail: (id, count) => { calls.push(`${id}:${count}`); return { messages: [{ id: calls.length }], total: 1, startIndex: 0 }; } };
  const factory = new Function('fs', 'path', 'sessionStore', `let companionTailCache = { sessionId: null, signature: '', messages: [] }; ${compile(candidate)}; return { run: companionSelectedSessionTail };`);
  return { ...factory(fs, path, sessionStore), calls, mutateDisk: (mainSig, walSig = '0:0') => { signature = { main: mainSig, wal: walSig }; } };
};
const tailHarness = buildTailHarness(tailSource);
assert.deepEqual(tailHarness.run('s1'), [{ id: 1 }]);
assert.deepEqual(tailHarness.run('s1'), [{ id: 1 }]);
assert.deepEqual(tailHarness.calls, ['s1:24'], 'unchanged polling must not reparse the selected JSONL');
tailHarness.mutateDisk('20:2');
assert.deepEqual(tailHarness.run('s1'), [{ id: 2 }]);
assert.deepEqual(tailHarness.calls, ['s1:24', 's1:24'], 'a changed tail must refresh exactly once');

const runtimeSource = between(main, 'function companionSessionRuntime', 'function buildCompanionState');
const runtimeFactory = new Function('sessionLiveRequest', 'pendingPermissions', 'pendingWidgetMeta', 'companionSummaryCache', 'companionTextContent', `${compile(runtimeSource)}; return companionSessionRuntime;`);
const runtimeFor = (live) => runtimeFactory(new Map(live ? [['s1', 'r1']] : []), new Map(), new Map(), new Map(), (value) => typeof value === 'string' ? value : '')({ id: 's1' }, [{ role: 'assistant', content: 'finished' }]);
assert.equal(runtimeFor(false).phase, 'idle', 'completed assistant output must not keep pulsing');
assert.equal(runtimeFor(true).phase, 'reply', 'live assistant output may show Replying');

const pinSource = between(main, 'function setCompanionPinned', 'function registerCompanionShortcut');
const pinEvents = [];
const pinWindow = { isDestroyed: () => false, setAlwaysOnTop: (value) => pinEvents.push(value) };
const pinFactory = new Function('quickWin', 'persistCompanionState', 'publishCompanionState', `let companionPinned = false; let companionRevision = 0; ${compile(pinSource)}; return setCompanionPinned;`);
const setPinned = pinFactory(pinWindow, (patch) => pinEvents.push(`persist:${patch.pinned}`), () => pinEvents.push('publish'));
setPinned(true);
setPinned(false);
assert.deepEqual(pinEvents, ['persist:true', true, 'publish', 'persist:false', false, 'publish'], 'pin transitions must update BrowserWindow both ways');

const mutants = [
  ['containment removed', main.replace('installPrivilegedRendererContainment(quickWin', 'REMOVED_CONTAINMENT(quickWin')],
  ['send steals focus', main.replace('deliverCompanionPrompt(sid, text, clientMsgId)', '(win.show(), deliverCompanionPrompt(sid, text, clientMsgId))')],
  ['stream collapse destroys window', main.replace('if (!companion.isDestroyed() && !companionPinned) setCompanionExpanded(false, false);', 'if (!companion.isDestroyed() && !companionPinned) quickWin.close();')],
  ['approval loses session ownership', main.replace('slot.sessionId === session.id', 'pendingPermissions.size === 1')],
  ['thinking collapses into running', main.replace("? 'thinking' : content ? 'reply' : 'running'", "? 'running' : content ? 'reply' : 'running'")],
  ['widget metadata leaks after finish', main.replace('pendingWidgetMeta.delete(id);', '')],
  ['ask reply bypasses first-response-wins widget resolver', main.replace('resolveWidget({ answer: text });', 'dispatchCompanionPrompt(sid, text);')],
  ['Companion selection mutates the main active tab', main.replace('companionSelectedSessionId = sessionId;', 'setActive(sessionId); companionSelectedSessionId = sessionId;')],
  ['permission details removed', main.replace('display: PermissionDisplayMetadata;', '')],
  ['permission details expose raw input', main.replace('details: maskSecrets(previewToolValue(input, 800)).masked', 'details: previewToolValue(input, 800)')],
  ['permission dismissal loses idempotency', main.replace('if (slot.dismissed) return;', '')],
  ['receipt id dropped', main.replace('clientMsgId: messageId,', 'clientMsgId: undefined,')],
  ['rejected receipt poisons stable-id retries', main.replace('if (!result.accepted) {', 'if (false) {')],
  ['delivery targets detached renderer', main.replace('return win && !win.isDestroyed() ? win : null;', "return sessionWindows.get('selected') || win;")],
  ['selected tail cache bypassed', main.replace('if (companionTailCache.sessionId === sessionId && companionTailCache.signature === signature)', 'if (false)')],
  ['completed reply keeps pulsing', main.replace("streaming ? livePhase : 'idle'", "streaming ? livePhase : latest?.role === 'assistant' ? 'reply' : 'idle'")],
  ['unpin stays always on top', main.replace('setAlwaysOnTop(companionPinned)', 'setAlwaysOnTop(true)')],
];
for (const [name, mutant] of mutants) {
  if (mutant === main || failures(mutant).length === 0) throw new Error(`mutant survived: ${name}`);
}
console.log(`Companion main contract: green (${mutants.length + 1} mutants killed)`);
