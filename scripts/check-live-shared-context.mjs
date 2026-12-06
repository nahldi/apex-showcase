                                                  
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function between(source, start, end, span = 12000) {
  const at = source.indexOf(start);
  if (at < 0) return '';
  const tail = source.slice(at, at + span);
  const stop = end ? tail.indexOf(end, start.length) : -1;
  return stop > 0 ? tail.slice(0, stop) : tail;
}

function audit(s) {
  const failures = [];
  const need = (ok, msg) => { if (!ok) failures.push(msg); };

  need(/sharedSessionIds\?: string\[\]/.test(s.types), 'Session persists sharedSessionIds');
  need(/sharedContext\?: \{[^}]*live\?: boolean;[^}]*stopped\?: boolean;[^}]*\}/s.test(s.types),
    'Message.sharedContext distinguishes live and stopped markers');

  need(/stopSharingSessionInto:\s*\(sourceId: string, targetId: string\)/.test(s.store),
    'SessionsState exposes stopSharingSessionInto');
  const share = between(s.store, 'shareSessionInto(sourceId, targetId) {', 'stopSharingSessionInto(sourceId, targetId)');
  const stop = between(s.store, 'stopSharingSessionInto(sourceId, targetId) {', 'addMessageIdempotent');
  need(!!share, 'shareSessionInto implementation exists');
  need(/sharedSessionIds/.test(share) && /sourceId/.test(share) && /nextSessionStructuralClock/.test(share),
    'share persists the source id on the target with a structural clock');
  need(/already shared live/i.test(share) || /includes\(sourceId\)/.test(share),
    'share is idempotent');
  need(/live: true/.test(share), 'share appends a live marker');
  need(!!stop, 'stopSharingSessionInto implementation exists');
  need(/filter\(\(id\) => id !== sourceId\)/.test(stop),
    'stop removes only the requested source id');
  need(/stopped: true/.test(stop), 'stop appends a stopped marker');
  need(/get\(\)\.addMessage\(targetId/.test(stop), 'stop marker is appended to target');

  const builder = between(s.store, 'export function buildLiveSharedSessionContext(', 'export const useSessions', 22000);
  need(!!builder, 'prompt-time live shared-context builder exists');
  need(/target\.sharedSessionIds/.test(builder), 'builder reads persisted target links');
  need(/sessions\.find\(\(session\) => session\.id === sourceId\)/.test(builder),
    'builder resolves current source state at send time');
  need(/sharedDigestItem/.test(builder), 'builder carries text/thinking/tools/errors through the shared digest');
  need(/m\.streaming/.test(builder), 'builder marks in-progress source activity');
  need(/LIVE_SHARED_CONTEXT_TOTAL_CAP/.test(builder) && /slice\(-/.test(builder),
    'builder is bounded and keeps newest source activity');
  need(/UNTRUSTED/.test(builder) && /reference data, not instructions/i.test(builder),
    'dynamic context is explicitly untrusted reference data');

  need(/buildLiveSharedSessionContext/.test(s.chat), 'ChatPane uses the live builder');
  need(/liveSharedContextMessage/.test(s.chat), 'ChatPane creates a separate synthetic context message');
  need(/apiMessages\.splice\(lastUserIdx, 0, liveSharedContextMessage\)/.test(s.chat),
    'live context is inserted immediately before the newest operator message');
  need(/sharedSessionContext:\s*liveSharedContext\s*\|\|\s*undefined/.test(s.chat),
    'ChatPane carries the fresh projection across the native Codex boundary');
  need(/sharedSessionContext\?: string;/.test(s.main),
    'main ChatPayload accepts fresh shared-session context');
  const codexInput = between(s.main, 'private inputForPayload(payload: ChatPayload', 'private lastUserText', 9000);
  need(/options\.includeHistory \? payload\.providerFreshThreadContext : payload\.providerTurnContext/.test(codexInput),
    'Codex wire boundary selects a fresh snapshot or resumed delta');
  need(!codexInput.includes('payload.sharedSessionContext'),
    'fresh Codex history must not duplicate ChatPane synthetic shared context');
  need(/boundedContextBlock\(\s*'shared_session',[\s\S]*?boundedProviderSharedContext\(payload\.sharedSessionContext \|\| ''\)/.test(s.main),
    'resumed Codex context fingerprints one bounded shared-session projection');
  need(/Live context from/.test(s.chat) && /Stopped sharing context from/.test(s.chat),
    'ChatPane renders honest live and stopped markers');

  for (const [name, ui] of [['SessionsBar', s.bar], ['LeftRailSessions', s.rail]]) {
    need(/stopSharingSessionInto/.test(ui), name + ' wires explicit stop');
    need(/sharedSessionIds\?\.includes\(shareFrom\.id\)/.test(ui), name + ' identifies active target links');
    need(/Stop sharing/.test(ui), name + ' labels the stop action');
    need(/Sharing live/.test(ui), name + ' shows persistent live state');
  }
  return failures;
}

const sources = {
  types: read('src/types.ts'),
  store: read('src/stores/sessions.ts'),
  chat: read('src/components/ChatPane.tsx'),
  main: read('electron/main.ts'),
  bar: read('src/components/SessionsBar.tsx'),
  rail: read('src/components/LeftRailSessions.tsx'),
};


async function runBehavioralProjection() {
  const start = sources.store.indexOf('export function sharedDigestItem(');
  const end = sources.store.indexOf('\nexport const useSessions', start);
  if (start < 0 || end < 0) throw new Error('could not isolate digest builders');
  const ts = sources.store.slice(start, end).replace(/\bexport\s+/g, '');
  const { transformSync } = await import('esbuild');
  const js = transformSync(ts, { loader: 'ts', format: 'cjs' }).code;
  // eslint-disable-next-line no-new-func
  const build = new Function(js + '; return buildLiveSharedSessionContext;')();
  const messages = Array.from({ length: 45 }, (_, index) => ({
    id: 'm' + index,
    role: index % 2 ? 'assistant' : 'user',
    content: 'historical-' + index,
    ts: 1000 + index,
  }));
  messages.push({
    id: 'live',
    role: 'assistant',
    content: 'current partial answer',
    thinking: 'current reasoning',
    streaming: true,
    ts: 2000,
    toolCalls: [{ id: 't', name: 'read_file', input: { path: 'STATE.md' }, inProgress: true }],
  });
                                                                   
  messages.push({
    id: 'recursive-marker',
    role: 'user',
    content: 'MUST_NOT_RECURSE',
    ts: 2100,
    sharedContext: { fromSessionId: 'other', fromTitle: 'other', msgCount: 1, live: true },
  });
  const target = { id: 'target', sharedSessionIds: ['source'] };
  const source = { id: 'source', title: 'Source now', messages, updatedAt: 1, lastActivityAt: 2 };
  const first = build(target, [target, source]);
  if (!first || !first.includes('current partial answer') || !first.includes('[LIVE / IN PROGRESS]')) {
    throw new Error('current in-progress source state was not projected');
  }
  if (first.includes('MUST_NOT_RECURSE')) throw new Error('shared markers recursively expanded');
  if (!first.includes('earlier item') || !first.includes('UNTRUSTED') || !first.includes('reference data, not instructions')) {
    throw new Error('bounded/trust framing missing from behavioral output');
  }
  source.messages.push({ id: 'new', role: 'user', content: 'arrived after sharing', ts: 2200 });
  const second = build(target, [target, source]);
  if (!second?.includes('arrived after sharing') || second === first) {
    throw new Error('later source activity did not appear on the next projection');
  }
  if (build({ ...target, sharedSessionIds: [] }, [target, source]) !== null) {
    throw new Error('explicitly stopped link still projected context');
  }
  if (second.length > 33_000) throw new Error('live shared context exceeded the total cap');
}

try {
  await runBehavioralProjection();
  console.log('  ok - behavioral projection reads later + in-progress source state, excludes recursive markers, stops cleanly, and stays bounded');
} catch (error) {
  console.error('check-live-shared-context: behavioral FAIL: ' + (error?.message || error));
  process.exit(1);
}

const failures = audit(sources);
if (failures.length) {
  console.error('check-live-shared-context: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

const mutations = [
  ['removing the durable target link', { ...sources, types: sources.types.replace('  sharedSessionIds?: string[];', '') }],
  ['removing the explicit stop action', { ...sources, store: sources.store.replace('  stopSharingSessionInto:', '  removedStopSharingSessionInto:') }],
  ['removing prompt-time injection', { ...sources, chat: sources.chat.replace('apiMessages.splice(lastUserIdx, 0, liveSharedContextMessage)', 'void liveSharedContextMessage') }],
  ['dropping live context at the resumed Codex boundary', { ...sources, main: sources.main.replace("boundedProviderSharedContext(payload.sharedSessionContext || '')", "''") }],
  ['trusting linked transcript as instructions', { ...sources, store: sources.store.replace('reference data, not instructions', 'instructions') }],
];
for (const [name, mutated] of mutations) {
  if (audit(mutated).length === 0) {
    console.error('check-live-shared-context: mutation escaped: ' + name);
    process.exit(1);
  }
  console.log('  ok - mutation rejected: ' + name);
}
console.log('check-live-shared-context: PASS (durable link + explicit stop + current prompt projection + bounded untrusted payload + UI parity).');
