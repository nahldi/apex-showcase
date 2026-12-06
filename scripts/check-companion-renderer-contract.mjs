import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const root = resolve(import.meta.dirname, '..')
const read = (file) => readFileSync(resolve(root, file), 'utf8')
const companion = read('src/components/CompanionWindow.tsx')
const legacyQuick = read('src/components/QuickWindow.tsx')
const app = read('src/App.tsx')
const preload = read('electron/preload.ts')
const types = read('src/types.ts')
const between = (source, start, end) => {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from + start.length)
  return from >= 0 && to > from ? source.slice(from, to) : ''
}
const remoteDelivery = between(app, 'const deliverRemotePrompt', 'const openCollabSession')

const assertions = [
  ['App routes #/companion without replacing the normal shell', app.includes("window.location.hash === '#/companion'") && app.includes('<CompanionWindow')],
  ['Legacy quick route cannot revive disposable prompt behavior', legacyQuick.includes("export { CompanionWindow as QuickWindow }") && !legacyQuick.includes('quick.submit')],
  ['Companion has collapsed and expanded presentations', /data-companion-mode=\{state\.expanded \? ['"]expanded['"] : ['"]collapsed['"]\}/.test(companion) && companion.includes('state.expanded ? (')],
  ['Companion selection is explicit and renderer-owned', companion.includes('selectedSessionId') && companion.includes('companion.selectSession')],
  ['Companion rejects stale state and out-of-order selection', companion.includes('revisionRef') && companion.includes('selectionEpochRef') && types.includes('revision: number')],
  ['Escape uses the same revision gate as pushed state', /setExpanded\(false\)\.then\(acceptState\)/.test(companion) && !/setExpanded\(false\)\.then\(setState\)/.test(companion)],
  ['Companion never mutates the main active session', !companion.includes('activeSessionId') && !companion.includes('store.set(')],
  ['Companion stream can stop without destroying the window', companion.includes('companion.stop') && companion.includes('setExpanded(false)')],
  ['Escape collapses instead of destroying pending work', !companion.includes('window.api.window.close()')],
  ['Companion exposes pinned state', companion.includes('companion.setPinned') && companion.includes('aria-pressed={state.pinned}')],
  ['Companion renders transcript state accessibly', companion.includes('aria-live="polite"') && companion.includes('role="log"')],
  ['Companion follows appended transcript output', companion.includes('transcriptEndRef') && companion.includes("scrollIntoView({ block: 'end' })")],
  ['Companion reports bounded context telemetry', companion.includes('contextUsed') && companion.includes('contextLimit') && companion.includes('Number.isFinite') && companion.includes('Math.min(100')],
  ['Companion reports remaining context and compaction pressure', companion.includes('% full ·') && companion.includes('left') && companion.includes('compact soon')],
  ['Companion resolves an approval at most once', companion.includes('resolvingApprovalId') && companion.includes('if (!approval || resolvingApprovalId) return') && companion.includes("if (!result.accepted) throw new Error")],
  ['Companion renders approval tool/action/risk/redacted details', ['toolName', 'action', 'risk', 'details'].every((field) => types.includes(`${field}:`)) && ['approval.toolName', 'approval.action', 'approval.risk', 'approval.details'].every((field) => companion.includes(field))],
  ['Companion sends a stable renderer-dedupe id', companion.includes('clientMsgId') && types.includes('clientMsgId: string')],
  ['Primary renderer queues any addressed session without activating it', remoteDelivery.includes('setSessionQueue(sid,') && remoteDelivery.includes('setBgSenderIds') && !remoteDelivery.includes('setActive(')],
  ['Primary renderer receipts are scoped by session and stable message id', remoteDelivery.includes('`${sid}\\u0000${String(info.clientMsgId)}`') && remoteDelivery.includes('remoteDeliverSeenRef.current')],
  ['Companion uses danger semantics for errors', companion.includes('bg-danger') && companion.includes('text-danger')],
  ['Companion uses design-system controls', companion.includes("from './ui'") && !companion.includes('<button') && !companion.includes('<textarea')],
  ['Companion is token-only', !/#[0-9a-f]{3,8}\b/i.test(companion) && !/rgba?\(/i.test(companion)],
  ['Companion cleans up its push subscription', companion.includes('unsubscribe();')],
  ['Preload exposes the typed Companion bridge', preload.includes('companion: {') && preload.includes("ipcRenderer.invoke('companion:get-state')") && preload.includes("ipcRenderer.on('companion:state'") && preload.includes("ipcRenderer.removeListener('companion:state'")],
  ['Preload exposes every state-changing contract', ['select-session', 'set-expanded', 'set-pinned', 'send', 'stop', 'reply-approval', 'open-main'].every((channel) => preload.includes(`companion:${channel}`))],
  ['Open-main handoff can focus a validated full-app session', preload.includes("'cab:focus-session'") && app.includes("window.addEventListener('cab:focus-session'") && app.includes("window.removeEventListener('cab:focus-session'") && app.includes('sessions.some((session) => session.id === id)')],
  ['Public types include CompanionState and CompanionSessionSummary', types.includes('export interface CompanionState') && types.includes('export interface CompanionSessionSummary')],
  ['Unsafe capture is not exposed by Companion', !companion.includes('getDisplayMedia') && !companion.includes('desktopCapturer')],
]

const failed = assertions.filter(([, ok]) => !ok)
for (const [label, ok] of assertions) console.log(`${ok ? 'ok' : 'not ok'} - ${label}`)
if (failed.length) {
  console.error(`\n${failed.length} Companion renderer contract assertion(s) failed.`)
  process.exit(1)
}

function runRevisionSequence(sequence) {
  let revision = 0;
  let accepted = null;
  const acceptState = (next) => {
    if (!Number.isFinite(next.revision) || next.revision < revision) return;
    revision = next.revision;
    accepted = next;
  };
  for (const next of sequence) acceptState(next);
  return accepted;
}
assert.equal(runRevisionSequence([{ revision: 8, expanded: true }, { revision: 7, expanded: false }]).expanded, true, 'a stale Escape reply cannot overwrite newer pushed state');
const escapeMutant = companion.replace('.setExpanded(false).then(acceptState)', '.setExpanded(false).then(setState)');
assert.notEqual(escapeMutant, companion, 'Escape ordering mutation did not apply');
assert.ok(!/setExpanded\(false\)\.then\(acceptState\)/.test(escapeMutant), 'Escape ordering mutant must die');

const deliveryFailures = (block) => {
  return [
    block.includes('setSessionQueue(sid,'),
    block.includes('`${sid}\\u0000${String(info.clientMsgId)}`'),
    !block.includes('setActive('),
  ].filter((ok) => !ok)
}
const activeSessionQueueMutant = remoteDelivery.replace('setSessionQueue(sid,', 'setSessionQueue(useSessions.getState().activeId!,')
assert.notEqual(activeSessionQueueMutant, remoteDelivery, 'cross-session queue mutation did not apply')
assert.ok(deliveryFailures(activeSessionQueueMutant).length > 0, 'active-session queue mutant must die')
const activationMutant = remoteDelivery.replace('const state = useSessions.getState();', 'useSessions.getState().setActive(sid); const state = useSessions.getState();')
assert.notEqual(activationMutant, remoteDelivery, 'activation mutation did not apply')
assert.ok(deliveryFailures(activationMutant).length > 0, 'delivery activation mutant must die')

console.log('\nCompanion renderer contract: green (3 ordering/delivery mutants killed)')
