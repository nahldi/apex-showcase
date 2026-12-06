                                       
                                                                                                                                                                                                                                          
                                                                                 
                                                                         
                                                                     
  
                                                                                 
                                                                               
                                                                            
                                                                                    
                                                                                 
                                                                                   
                                                                                   
                                                                                    
                                                                                
                                                         
                                                                                  
                                                                               
                                                                                  
                                                                          
                                                                                 
                                                                                  
                                                                    
                                                                                    
                                                                                    
                                                                                    
                                                                                  
                                                                                 
  
                                                                                
                                                         
                                                                                                                                                                                                                                          
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TS = path.join(ROOT, 'electron', 'mobilePortal.ts');
const COMPACT_DEDUPE_TS = path.join(ROOT, 'electron', 'mobileCompactDedupe.ts');

                                                                                     
                                                                                    
                                                                                  
const peerModuleCache = new Map();
function loadPeerElectronModule(id) {
  const base = String(id).replace(/^\.\//, '').replace(/\.js$/, '');
  if (!/^[A-Za-z0-9_-]+$/.test(base)) return null;
  if (peerModuleCache.has(base)) return peerModuleCache.get(base);
  const file = path.join(ROOT, 'electron', `${base}.ts`);
  if (!fs.existsSync(file)) { peerModuleCache.set(base, null); return null; }
  const peer = { exports: {} };
  peerModuleCache.set(base, peer.exports);
  const peerCode = transformSync(fs.readFileSync(file, 'utf8'), {
    loader: 'ts', format: 'cjs', target: 'node18',
  }).code;
  new Function('module', 'exports', 'require', peerCode)(
    peer, peer.exports, (nested) => loadPeerElectronModule(nested) ?? createRequire(import.meta.url)(nested),
  );
  peerModuleCache.set(base, peer.exports);
  return peer.exports;
}

const failures = [];
const ok = (name) => console.log(`  \u2713 ${name}`);
function check(name, cond, detail) {
  if (cond) { ok(name); return true; }
  failures.push(`${name}${detail ? ' — ' + detail : ''}`);
  console.log(`  \u2717 ${name}${detail ? ' — ' + detail : ''}`);
  return false;
}

                                                                                                                    
function loadPortal() {
  const src = fs.readFileSync(TS, 'utf8');
  const { code } = transformSync(src, { loader: 'ts', format: 'cjs', target: 'node18' });
  const mod = { exports: {} };
  const realReq = createRequire(import.meta.url);
  const compactDedupeSource = fs.readFileSync(COMPACT_DEDUPE_TS, 'utf8');
  const compactDedupeCode = transformSync(compactDedupeSource, {
    loader: 'ts',
    format: 'cjs',
    target: 'node18',
  }).code;
  const compactDedupeModule = { exports: {} };
  new Function('module', 'exports', compactDedupeCode)(compactDedupeModule, compactDedupeModule.exports);
  check(
    'real mobile compact dedupe helper loads',
    typeof compactDedupeModule.exports.createMobileCompactRequestCache === 'function',
  );
                                                                                   
                                                                               
  const req = (id) => {
    if (id === './grokOAuth') return { onGrokOAuthProgress: () => () => {} };
    if (id === './kimiOAuth') return { onKimiOAuthProgress: () => () => {} };
    if (id === './durableFs.js') return { atomicReplaceFileSync: () => {} };
    if (id === './mobileHistoryFragments.js') {
      const jsonBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');
      const chunkMobileHistoryMessages = (messages) => {
        const budget = 600 * 1024;
        const fragmentChars = 400 * 1024;
        const expanded = [];
        for (let ordinal = 0; ordinal < messages.length; ordinal++) {
          const message = messages[ordinal];
          if (jsonBytes(message) <= budget - 8_192) { expanded.push(message); continue; }
          const encoded = Buffer.from(JSON.stringify(message), 'utf8').toString('base64');
          const total = Math.max(1, Math.ceil(encoded.length / fragmentChars));
          const key = `${ordinal}:${message?.id || 'message'}`;
          for (let index = 0; index < total; index++) {
            expanded.push({ __apexHistoryFragment: {
              key, index, total,
              data: encoded.slice(index * fragmentChars, (index + 1) * fragmentChars),
            } });
          }
        }
        const chunks = [];
        let current = [];
        let bytes = 2;
        for (const record of expanded) {
          const recordBytes = jsonBytes(record);
          if (current.length && bytes + recordBytes + 1 > budget) {
            chunks.push(current);
            current = [];
            bytes = 2;
          }
          current.push(record);
          bytes += recordBytes + 1;
        }
        if (current.length) chunks.push(current);
        return chunks.length ? chunks : [[]];
      };
      const mobileHistoryFallbackHead = (messages) => {
        const output = [];
        let bytes = 2;
        for (let i = messages.length - 1; i >= 0 && output.length < 30; i--) {
          const recordBytes = jsonBytes(messages[i]);
          if (recordBytes > 400 * 1024) continue;
          if (output.length && bytes + recordBytes > 400 * 1024) break;
          output.unshift(messages[i]);
          bytes += recordBytes + 1;
        }
        return output;
      };
      return { chunkMobileHistoryMessages, mobileHistoryFallbackHead };
    }
    if (id === './mobileCompactDedupe.js') return compactDedupeModule.exports;
    if (id === './relayTokenRotation.js') {
      const peer = loadPeerElectronModule(id);
      if (!peer?.RelayTokenRotation) throw new Error('relayTokenRotation.ts did not export RelayTokenRotation');
      return peer;
    }
    if (id === './mobileSecureFrame.js') {
      return {
        mintMobileRelayTicket: async ({ accessToken }) => ({
          ticket: `fixture.${accessToken}`,
          expiresAt: Date.now() + 30_000,
          pairingSecret: 'fixture-secret',
          epoch: 1,
          desktopDeviceId: 'desktop-fixture',
          phoneDeviceId: 'phone-fixture',
        }),
        MobileSecureFrameChannel: class MobileSecureFrameChannel {
          open(value) {
            try { return { payload: JSON.parse(String(value)), senderDeviceId: 'phone-fixture' }; }
            catch { return null; }
          }
          seal(frame) { return JSON.stringify(frame); }
        },
      };
    }
    return realReq(id);
  };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, req);
  if (!mod.exports.MobilePortal) throw new Error('MobilePortal export not found after transpile');
  return mod.exports.MobilePortal;
}

const MobilePortal = loadPortal();
const SID = 'local_test_session';
const TURN = 'req_turn_A';
const bytesOf = (o) => Buffer.byteLength(JSON.stringify(o), 'utf8');

function reassembleDeliveredHistory(records) {
  const ordered = [];
  const groups = new Map();
  for (let position = 0; position < records.length; position++) {
    const record = records[position];
    const fragment = record && record.__apexHistoryFragment;
    if (!fragment) {
      ordered.push({ position, record });
      continue;
    }
    const key = String(fragment.key || '');
    const index = Number(fragment.index);
    const total = Number(fragment.total);
    if (!key || !Number.isInteger(index) || !Number.isInteger(total) || index < 0 || index >= total || total < 1) continue;
    const group = groups.get(key) || { position, total, parts: new Array(total) };
    group.parts[index] = String(fragment.data || '');
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.parts.some((part) => typeof part !== 'string')) continue;
    try {
      ordered.push({
        position: group.position,
        record: JSON.parse(Buffer.from(group.parts.join(''), 'base64').toString('utf8')),
      });
    } catch {}
  }
  return ordered.sort((a, b) => a.position - b.position).map((item) => item.record);
}

                                                                               
                                                                                    
function inFlightAssistant(thinkStart) {
  const toolCalls = [];
  for (let i = 0; i < 200; i++) {
    toolCalls.push({ id: 'tc' + i, name: i % 3 === 0 ? 'codex_shell' : 'read_file', seq: i, inProgress: i === 199, summary: 'x'.repeat(3200) });
  }
  return {
    id: 'asst_live', role: 'assistant', ts: thinkStart, streaming: true,
    thinkingStartedAt: thinkStart, thinkingMs: null,
    content: 'got it — I am treating that as a correction, not a polish note.',
    thinking: 'reasoning-summary labels…', toolCalls,
  };
}

                                                                                  
                                                                                   
                                   
function makePortal() {
  const calls = { getHistory: [], sendToSession: [], stopSession: [] };
  const THINK = 5_000_000;                                             
  const deps = {
    getHistory: (sid, full) => {
      calls.getHistory.push({ sid, full: !!full });
      if (!full) {
                                                                                  
        return { messages: [{ id: 'u0', role: 'user', content: 'prev' }], complete: false, partial: true, model: 'gpt-5.6-sol', effort: 'xhigh' };
      }
      return {
        messages: [{ id: 'u0', role: 'user', content: 'prev' }, inFlightAssistant(THINK)],
        complete: true, partial: false, model: 'gpt-5.6-sol', effort: 'xhigh',
      };
    },
    sendToSession: (sid, text, mode, atts) => { calls.sendToSession.push({ sid, text, mode, atts }); return { ok: true }; },
    listSessions: async () => [{ id: SID }],
    stopSession: async (sid) => { calls.stopSession.push({ sid, path: 'renderer' }); return { ok: true }; },
    getTodos: () => [],
    getLastFinished: () => undefined,
    onStatus: () => {},
    subscribeBrowser: () => () => {},
  };
  const portal = new MobilePortal(deps);
  const frames = [];
  portal.status = 'live';                                                                
  portal.ws = { readyState: 1, send: () => {} };
  portal.send = (fr) => { frames.push(fr); };                                
  return { portal, frames, calls, THINK };
}

                                                                                                                   
(function s1() {
  console.log('\nS1 watcher present -> live deltas forward');
  const { portal, frames } = makePortal();
  portal.watched.add(SID);
  portal.liveTurn.set(SID, TURN);
  const T0 = 1_000_000;
  portal.forwardDelta(SID, 'chunk', 'hello', TURN, 'asst_live');
  portal.forwardDelta(SID, 'tool_use', { name: 'read_file' }, TURN, 'asst_live');
  portal.forwardDelta(SID, 'thinking', { thinkingStartedAt: T0 }, TURN, 'asst_live');
  const deltas = frames.filter((f) => f.t === 'delta');
  check('chunk delta forwarded', deltas.some((f) => f.kind === 'chunk'));
  check('tool_use remapped to tool delta', deltas.some((f) => f.kind === 'tool'));
  check('thinking delta forwarded', deltas.some((f) => f.kind === 'thinking'));
  check('reasoning clock seeded from desktop epoch', portal.liveThinkStart.get(SID) === T0,
    'got ' + portal.liveThinkStart.get(SID));
})();

                                                                                                  
(function s2() {
  console.log('\nS2 watcher removed mid-turn -> bandwidth gate holds');
  const { portal, frames } = makePortal();
  portal.liveTurn.set(SID, TURN);
                                                                 
  for (let i = 0; i < 200; i++) portal.forwardDelta(SID, 'tool', { name: 'codex_shell', seq: i }, TURN, 'asst_live');
  portal.forwardDelta(SID, 'thinking', { thinkingStartedAt: 9 }, TURN, 'asst_live');
  check('no deltas leak while unwatched (gate preserved)', frames.length === 0, 'leaked ' + frames.length + ' frames');
  check('unwatched delta still tracks assistant identity', portal.liveAssistantId.get(SID) === 'asst_live',
    'assistant=' + portal.liveAssistantId.get(SID));
  check('unwatched delta still tracks authoritative thinking epoch', portal.liveThinkStart.get(SID) === 9,
    'epoch=' + portal.liveThinkStart.get(SID));
})();

                                                                                               
(async function s3() {
  console.log('\nS3 reconnect/open mid-turn -> full chunk-safe catch-up');
  const { portal, frames, calls, THINK } = makePortal();
  portal.liveTurn.set(SID, TURN);                             
                                                                              
  await portal.handle({ v: 1, t: 'session.open', id: 'r_open', sessionId: SID, histChunk: true, wantFull: false });

  const fetchedFull = calls.getHistory.some((c) => c.full === true);
  check('mid-turn open FORCES a full history fetch (self-heal)', fetchedFull,
    'getHistory calls: ' + JSON.stringify(calls.getHistory));

  const hist = frames.find((f) => f.t === 'session.history');
  check('session.history reply present', !!hist);
  check('catch-up is NOT meta-only partial', hist && hist.partial === false, 'partial=' + (hist && hist.partial));
  check('reply carries live streaming + active turn identity', hist && hist.streaming === true && hist.turnId === TURN,
    'streaming=' + (hist && hist.streaming) + ' turnId=' + (hist && hist.turnId));
  check('reply identifies the current assistant segment', hist && hist.assistantId === 'asst_live',
    'assistantId=' + (hist && hist.assistantId));
  check('reply re-attaches authoritative thinkingStartedAt', hist && hist.thinkingStartedAt === THINK,
    'got ' + (hist && hist.thinkingStartedAt));

                                                                                  
  const chunkFrames = frames.filter((f) => f.t === 'history.chunk');
  let delivered = (hist && Array.isArray(hist.messages)) ? hist.messages.slice() : [];
  if (chunkFrames.length) {
    const byId = {};
    for (const c of chunkFrames) { (byId[c.histId] ||= []).push(c); }
    const set = Object.values(byId)[0].sort((a, b) => a.idx - b.idx);
    delivered = set.flatMap((c) => c.messages);
  }
  delivered = reassembleDeliveredHistory(delivered);
  const live = delivered.find((m) => m && m.role === 'assistant' && m.id === 'asst_live');
  check('catch-up includes the in-flight assistant message', !!live);
  check('  …with its latest 200 toolCalls', !!live && Array.isArray(live.toolCalls) && live.toolCalls.length === 200,
    'toolCalls=' + (live && live.toolCalls && live.toolCalls.length));
  check('  …with its in-flight content', !!live && typeof live.content === 'string' && live.content.includes('correction'));
  check('  …with its thinkingStartedAt', !!live && live.thinkingStartedAt === THINK);

  const over = frames.filter((f) => bytesOf(f) > 990_000);
  check('every emitted frame is under the ~1MiB relay cap (chunk-safe)', over.length === 0,
    over.length + ' oversized frame(s)');
  check('big full history rode MULTIPLE history.chunk frames (never one giant frame)', chunkFrames.length > 1,
    'chunkFrames=' + chunkFrames.length);

                                                                             
                                                                            
                                                                                 
                                                             
  const raced = makePortal();
  raced.portal.liveTurn.set(SID, TURN);
  raced.portal.liveAssistantId.set(SID, 'asst_new_not_snapshotted');
  raced.portal.liveThinkStart.set(SID, THINK);
  raced.portal.deps.getLastFinished = () => ({ turnId: 'turn_prev', assistantId: 'asst_prev' });
  raced.portal.deps.getHistory = () => ({
    messages: [{ id: 'asst_prev', role: 'assistant', content: 'finished', thinkingStartedAt: 100, thinkingMs: 50 }],
    complete: true, partial: false,
  });
  await raced.portal.handle({ v: 1, t: 'session.open', id: 'r_race', sessionId: SID, histChunk: true, wantFull: false });
  const racedHist = raced.frames.find((f) => f.t === 'session.history');
  check('lagging full snapshot cannot replace known live assistant identity',
    racedHist && racedHist.assistantId === 'asst_new_not_snapshotted',
    'assistantId=' + (racedHist && racedHist.assistantId));
  check('lagging full snapshot cannot revive the finished assistant clock',
    racedHist && racedHist.thinkingStartedAt === THINK,
    'thinkingStartedAt=' + (racedHist && racedHist.thinkingStartedAt));
})().then(s4);

                                                                                         
async function s4() {
  console.log('\nS4 steer a live turn -> authoritative refresh, truthful epoch');
  const { portal, frames, calls } = makePortal();
  const PRE = 4_000_000;                                     
  const POST = 4_600_000;                                                      
  portal.liveTurn.set(SID, TURN);
  portal.liveAssistantId.set(SID, 'asst_pre_steer');
  portal.liveThinkStart.set(SID, PRE);

  await portal.handle({ v: 1, t: 'message.send', id: 'r_steer', sessionId: SID, text: 'stop copying that lens', mode: 'steer' });

  const su = frames.find((f) => f.t === 'session.updated');
  check('steer emits an authoritative session.updated', !!su);
  check('  …with streaming + the SAME active turn identity (no second turn)',
    su && su.streaming === true && su.turnId === TURN, 'turnId=' + (su && su.turnId));
  check('accepted steer preserves the accurate pre-injection epoch',
    su && su.thinkingStartedAt === PRE, 'thinkingStartedAt=' + (su && su.thinkingStartedAt));
  check('live turn identity unchanged (no duplicate turn created)', portal.liveTurn.get(SID) === TURN);
  check('steer/queue/stop path intact (injected as steer, not queued send)',
    calls.sendToSession.length === 1 && calls.sendToSession[0].mode === 'steer',
    JSON.stringify(calls.sendToSession));

                                                                               
                                                                             
                                                                                 
  portal.watched.add(SID);
  portal.forwardDelta(SID, 'steer', {
    injected: true,
    text: 'stop copying that lens',
    assistantMessageId: 'asst_post_steer',
  }, TURN, 'asst_post_steer');
  const steerDelta = frames.find((f) => f.t === 'delta' && f.kind === 'steer');
  check('injected steer lifecycle reaches the phone',
    steerDelta && steerDelta.injected === true &&
    steerDelta.text === 'stop copying that lens' &&
    steerDelta.msgId === 'asst_post_steer' &&
    steerDelta.assistantMessageId === 'asst_post_steer',
    JSON.stringify(steerDelta));
  check('confirmed segment transition retires the old epoch without inventing a new one',
    portal.liveAssistantId.get(SID) === 'asst_post_steer' && !portal.liveThinkStart.has(SID),
    'assistant=' + portal.liveAssistantId.get(SID) + ' epoch=' + portal.liveThinkStart.get(SID));

                                                                               
  portal.forwardDelta(SID, 'thinking', { thinkingStartedAt: POST }, TURN, 'asst_post_steer');
  check('post-steer epoch re-seeds from the desktop-authoritative delta',
    portal.liveThinkStart.get(SID) === POST, 'got ' + portal.liveThinkStart.get(SID));

                                                                           
                                                                          
  portal.forwardDelta(SID, 'reset', null, TURN, 'asst_post_steer');
  portal.forwardDelta(SID, 'thinking', { thinkingStartedAt: POST + 1000 }, TURN, 'asst_post_steer');
  const sameIdResetFrame = [...frames].reverse().find((f) => f.t === 'delta' && f.kind === 'thinking');
  check('same-id reset preserves the authoritative segment epoch',
    portal.liveThinkStart.get(SID) === POST && sameIdResetFrame?.thinkingStartedAt === POST,
    'tracked=' + portal.liveThinkStart.get(SID) + ' frame=' + sameIdResetFrame?.thinkingStartedAt);

                                                                                     
  const { portal: p2, frames: f2, calls: c2 } = makePortal();
  await p2.handle({ v: 1, t: 'session.stop', id: 'r_stop', sessionId: SID });
  const stopResult = f2.find((f) => f.t === 'session.stop.result');
  check('session.stop forwards through the desktop renderer path exactly once',
    c2.stopSession.length === 1 && c2.stopSession[0].sid === SID && c2.stopSession[0].path === 'renderer',
    JSON.stringify(c2.stopSession));
  check('session.stop returns a correlated accepted result',
    stopResult && stopResult.id === 'r_stop' && stopResult.ok === true && stopResult.stopped === true,
    JSON.stringify(stopResult));

  await s5();
  s6();
  finish();
}

                                                                                          
async function s5() {
  console.log('\nS5 offline lifecycle -> reconnect/open catches up truthfully');
  const started = makePortal();
  started.portal.status = 'reconnecting';
  started.portal.watched.clear();
  started.portal.notifySessionUpdated(SID, { streaming: true, turnId: TURN, thinkingStartedAt: started.THINK });
  started.portal.forwardDelta(SID, 'thinking', { text: 'offline reason', thinkingStartedAt: started.THINK }, TURN, 'asst_offline');
  check('offline start tracks active turn', started.portal.liveTurn.get(SID) === TURN,
    'turn=' + started.portal.liveTurn.get(SID));
  check('offline thinking tracks assistant identity + epoch',
    started.portal.liveAssistantId.get(SID) === 'asst_offline' && started.portal.liveThinkStart.get(SID) === started.THINK,
    'assistant=' + started.portal.liveAssistantId.get(SID) + ' epoch=' + started.portal.liveThinkStart.get(SID));
  check('offline mutations emit no relay frames', started.frames.length === 0, 'frames=' + started.frames.length);

  started.portal.status = 'live';
  await started.portal.handle({ v: 1, t: 'session.open', id: 'offline_start_open', sessionId: SID, histChunk: true, wantFull: false });
  const liveHistory = started.frames.find((f) => f.t === 'session.history');
  check('start offline -> reconnect/open returns full live state',
    liveHistory && liveHistory.partial === false && liveHistory.streaming === true && liveHistory.turnId === TURN,
    JSON.stringify(liveHistory && { partial: liveHistory.partial, streaming: liveHistory.streaming, turnId: liveHistory.turnId }));
  check('start offline -> reconnect/open preserves authoritative epoch',
    liveHistory && liveHistory.thinkingStartedAt === started.THINK,
    'epoch=' + (liveHistory && liveHistory.thinkingStartedAt));

  const ended = makePortal();
  ended.portal.status = 'reconnecting';
  ended.portal.notifySessionUpdated(SID, { streaming: true, turnId: TURN, thinkingStartedAt: ended.THINK });
  ended.portal.forwardDelta(SID, 'thinking', { thinkingStartedAt: ended.THINK }, TURN, 'asst_offline');
  ended.portal.notifySessionUpdated(SID, { streaming: false, turnId: TURN });
  check('end offline clears active relay state before reconnect',
    !ended.portal.liveTurn.has(SID) && !ended.portal.liveAssistantId.has(SID) && !ended.portal.liveThinkStart.has(SID),
    'turn=' + ended.portal.liveTurn.get(SID) + ' assistant=' + ended.portal.liveAssistantId.get(SID) + ' epoch=' + ended.portal.liveThinkStart.get(SID));
  ended.portal.status = 'live';
  await ended.portal.handle({ v: 1, t: 'session.open', id: 'offline_end_open', sessionId: SID, histChunk: true, wantFull: false });
  const idleHistory = ended.frames.find((f) => f.t === 'session.history');
  check('end offline -> reconnect/open returns idle state',
    idleHistory && idleHistory.streaming === false && idleHistory.turnId == null && idleHistory.thinkingStartedAt == null,
    JSON.stringify(idleHistory && { streaming: idleHistory.streaming, turnId: idleHistory.turnId, thinkingStartedAt: idleHistory.thinkingStartedAt }));
}

                                                                                                                                                       
function s6() {
  console.log('\nS6 thinking deltas preserve clock truth');
  const bare = makePortal();
  bare.portal.watched.add(SID);
  bare.portal.liveTurn.set(SID, TURN);
  bare.portal.forwardDelta(SID, 'thinking', 'reasoning without desktop epoch', TURN, 'asst_clock');
  const bareFrame = bare.frames.find((f) => f.t === 'delta' && f.kind === 'thinking');
  check('string thinking delta stays clockless without desktop epoch',
    bareFrame && bareFrame.thinkingStartedAt == null && !bare.portal.liveThinkStart.has(SID),
    'frame=' + (bareFrame && bareFrame.thinkingStartedAt) + ' tracked=' + bare.portal.liveThinkStart.get(SID));

  const timed = makePortal();
  timed.portal.watched.add(SID);
  timed.portal.liveTurn.set(SID, TURN);
  timed.portal.forwardDelta(SID, 'thinking', { text: 'first', thinkingStartedAt: 1000 }, TURN, 'asst_clock');
  timed.portal.forwardDelta(SID, 'thinking', { text: 'repeat', thinkingStartedAt: 2000 }, TURN, 'asst_clock');
  const epochs = timed.frames.filter((f) => f.t === 'delta' && f.kind === 'thinking').map((f) => f.thinkingStartedAt);
  check('repeated thinking delta cannot reset the segment epoch',
    timed.portal.liveThinkStart.get(SID) === 1000 && epochs.length === 2 && epochs.every((v) => v === 1000),
    'tracked=' + timed.portal.liveThinkStart.get(SID) + ' frames=' + JSON.stringify(epochs));
}

function finish() {
  console.log('');
  if (failures.length) {
    console.error(`FAIL check:mobile-reconnect-live-turn — ${failures.length} assertion(s) red:`);
    for (const f of failures) console.error('  - ' + f);
    process.exit(1);
  }
  console.log('PASS check:mobile-reconnect-live-turn — reconnect/rewatch mid-turn self-heals to a full chunk-safe catch-up; steer refresh is authoritative + epoch-truthful.');
  process.exit(0);
}
