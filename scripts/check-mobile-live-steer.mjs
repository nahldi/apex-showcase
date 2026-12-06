                                                                               
                                                                             
                                                                            
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => { throw new Error(`check-mobile-live-steer: ${message}`); };
const need = (source, expected, message) => {
  const ok = expected instanceof RegExp ? expected.test(source) : source.includes(expected);
  if (!ok) fail(message);
};

const phone = read('mobile-portal/web/app.js');
const portal = read('electron/mobilePortal.ts');
const app = read('src/App.tsx');
const main = read('electron/main.ts');
const thinkingSelector = read('src/components/chat/ThinkingSelector.tsx');
const sw = read('mobile-portal/web/sw.js');
const html = read('mobile-portal/web/index.html');
                                                              
                                                                             
                                                    
const deployRoot = String(process.env.APEX_PORTAL_DEPLOY_ROOT || '').trim();
const readDeployed = (name) => (deployRoot
  ? fs.readFileSync(path.join(deployRoot, name), 'utf8').replace(/\r\n/g, '\n')
  : null);
const deployPhone = readDeployed('app.js');
const deploySw = readDeployed('sw.js');
const deployHtml = readDeployed('index.html');

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) fail(`missing function ${name}`);
  const signatureEnd = source.indexOf(') {', start);
  if (signatureEnd < 0) fail(`missing function body for ${name}`);
  const bodyStart = signatureEnd + 2;
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) { if (char === '*' && next === '/') { blockComment = false; index += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; index += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; index += 1; continue; }
    if (char === '\'' || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  fail(`unterminated function ${name}`);
}

const providerModels = {
  claude: 'claude-opus-4-8',
  codex: 'gpt-5.6-sol',
  xai: 'grok-4.5',
};

const onPrimarySource = functionSource(phone, 'onPrimary');
const sendLiveSteerSource = functionSource(phone, 'sendLiveSteer');

function executePrimary(provider, patch = {}, source = onPrimarySource) {
  const calls = [];
  const { composerValue = `ordinary-${provider}`, ...statePatch } = patch;
  const state = {
    streaming: true,
    steer: true,
    pendingAtts: [],
    openModel: providerModels[provider],
    ...statePatch,
  };
  const context = {
    state,
    composerInput: { value: composerValue },
    handleSlashSubmit: () => false,
    onSteerNow: () => calls.push('steer'),
    queueTyped: () => calls.push('queue'),
    onSend: () => calls.push('send'),
    codexSteerQueues: () => provider === 'codex',                                         
    showToast: () => calls.push('toast'),
  };
  vm.runInNewContext(`(${source})()`, context);
  return calls;
}

function primarySteerViolation(provider, source = onPrimarySource) {
  const calls = executePrimary(provider, {}, source);
  return calls.join(',') === 'steer'
    ? null
    : `${provider} text-only primary action must steer; got ${calls.join(',')}`;
}

function executeSteer(provider, attachments = [], liveSteerSource = sendLiveSteerSource) {
  const frames = [];
  const queued = [];
  const deliveryWaits = [];
  const state = {
    streaming: true,
    steer: true,
    pendingAtts: attachments.slice(),
    openModel: providerModels[provider],
    openId: `session-${provider}`,
    activeTurnId: `turn-${provider}`,
    desktop: 'online',
    messages: [],
    queue: [],
  };
  const context = {
    state,
    composerInput: { value: attachments.length ? '' : `steer-${provider}` },
    codexSteerQueues: () => provider === 'codex',
    queueTyped: () => queued.push('queue'),
    showToast: () => {},
    haptic: () => {},
    sendMessageFrame: (payload) => { frames.push(payload); return 'frame-1'; },
    beginDeliveryWait: (deliveryId, options) => deliveryWaits.push({ deliveryId, options }),
    localMsg: (message) => message,
    appendMessage: (message) => { state.messages.push(message); return message; },
    appendChronologicalUserTurn: (message) => { state.messages.push(message); return message; },
    appendProvisionalAssistantSegment: () => {
      const message = { role: 'assistant', content: '', _provisional: true, _closed: false };
      state.messages.push(message);
      return message;
    },
    setComposerStreaming: () => {},
    autoGrow: () => {},
    renderAttChips: () => {},
    updateSendEnabled: () => {},
    renderQueueChips: () => {},
    renderThread: () => {},
                                                                             
                                                                                  
    renderThreadIncremental: () => {},
    Math,
    Date,
  };
  vm.runInNewContext(`${liveSteerSource}\n;(${functionSource(phone, 'onSteerNow')})()`, context);
  return { frames, queued, deliveryWaits, state };
}

                                                              
need(phone, /localStorage\.getItem\('apex\.sendMode'\) !== 'queue'/,
  'default sendMode must be steer unless explicitly set to queue');
need(phone, /function onPrimary\(\) \{[\s\S]*?if \(state\.streaming\) \{[\s\S]*?if \(!state\.steer \|\| hasAtts\) \{[\s\S]*?queueTyped\(\);[\s\S]*?return;[\s\S]*?\}[\s\S]*?onSteerNow\(\);/,
  'onPrimary must steer any provider when streaming text-only steer mode is active');
if (phone.includes('codexSteerQueues')) fail('provider hard-block codexSteerQueues must be removed');
for (const provider of Object.keys(providerModels)) {
  const violation = primarySteerViolation(provider);
  if (violation) fail(violation);
  const live = executeSteer(provider);
  if (live.frames.length !== 1 || live.frames[0].mode !== 'steer'
      || live.frames[0].turnId !== `turn-${provider}` || live.frames[0].liveRequestId !== `turn-${provider}`) {
    fail(`${provider} text-only sendLiveSteer must emit one same-turn mode:steer frame`);
  }
  if (live.deliveryWaits.length !== 1 || live.deliveryWaits[0].deliveryId !== 'frame-1'
      || !live.deliveryWaits[0].options.ackTypes.includes('send.ack')) {
    fail(`${provider} text-only sendLiveSteer must register one send.ack delivery wait`);
  }
}
const queuedTextMutant = onPrimarySource.replace('    onSteerNow();', '    queueTyped();');
if (queuedTextMutant === onPrimarySource) fail('mutation setup could not replace ordinary text steer path');
if (!primarySteerViolation('codex', queuedTextMutant)) {
  fail('mutation survived: ordinary in-flight text can bypass the steer path');
}
const wrongModeMutant = sendLiveSteerSource.replace("mode: 'steer'", "mode: 'send'");
if (wrongModeMutant === sendLiveSteerSource) fail('mutation setup could not replace sendLiveSteer mode');
if (executeSteer('codex', [], wrongModeMutant).frames[0]?.mode === 'steer') {
  fail('mutation survived: sendLiveSteer can emit a new-turn frame');
}
if (executePrimary('codex', { steer: false }).join(',') !== 'queue') fail('explicit Queue mode must remain queued for Codex');
if (executePrimary('codex', { pendingAtts: [{}] }).join(',') !== 'queue') fail('Codex attachments must remain queued at a turn boundary');
const attachmentSteer = executeSteer('codex', [{}]);
if (attachmentSteer.frames.length !== 0 || attachmentSteer.state.queue.length !== 1) {
  fail('attachment-bearing Codex steer must stay in the local next-turn queue');
}
for (const stale of ['Codex cannot live-inject yet', 'Queued for Codex', 'Steer queues next Codex turn']) {
  if (phone.includes(stale)) fail(`stale provider steer copy remains: ${stale}`);
}

                                 
need(phone, /function sendLiveSteer\(text, atts,[\s\S]*?mode:\s*'steer'[\s\S]*?liveRequestId:\s*state\.activeTurnId/,
  'sendLiveSteer payload must include liveRequestId/activeTurnId');
need(phone, /function onSteerNow\(\) \{[\s\S]*?sendLiveSteer\(text, \[\],/,
  'onSteerNow must use the shared sendLiveSteer helper');
need(phone, /function onSteerNow\(\) \{[\s\S]*?state\.streaming = true;[\s\S]*?setComposerStreaming\(true\);/,
  'onSteerNow must keep streaming true after a live steer');
need(phone, /function queueTyped\(\)/, 'next-turn queue must still exist');

                                                                                 
need(portal, /case 'message\.send':/, 'mobilePortal must handle message.send');
need(portal, /let mode: 'send' \| 'steer' = \(f as any\)\.mode === 'steer' \? 'steer' : 'send'/,
  'message.send mode must remain mutable');
need(portal, /if \(mode !== 'steer' && !hasAtts && liveTurnId && text\.trim\(\)\) \{\s*mode = 'steer';\s*\}/,
  'relay must force text-only sends to steer while a live turn is open');
need(portal, /send\.ack'[\s\S]{0,220}?liveRequestId:\s*liveTurnId/,
  'send.ack for steer must echo liveRequestId/turnId');
need(app, /if \(mode === 'steer'\) \{[\s\S]*?cab:remote-steer/,
  'App.tsx must dispatch mode=steer through cab:remote-steer');
need(app, /window\.api\.mobile\.onRemotePrompt/,
  'App.tsx must still listen for remote prompts');
need(main, /codexBridge\.isActiveRequest\(requestId\)[\s\S]{0,900}?codexBridge\.steerActiveTurn\(requestId, text, \{ assistantMessageId, mode \}\)[\s\S]{0,220}?native\.accepted[\s\S]{0,300}?codex_queue_only/,
  'desktop must remain native-first with queue fallback when Codex steer is late/unsupported');
need(main, /opts: \{ assistantMessageId\?: string; mode\?: 'note' \| 'redirect' \}/,
  'Codex native steer must preserve note/redirect semantics');

                                                              
need(phone, /if \(m\._provisional \|\| m\.thinking \|\| m\.thinkingStartedAt != null \|\| m\._thinkStart != null \|\| m\.thinkingMs != null\)/,
  'thinking pill must render for provisional and clock-only/redacted reasoning');
need(phone, /const isLiveThinking = !!\(streaming && m\.thinkingMs == null && thinkStart\)/,
  'live thinking label must require a clock anchor');
need(phone, /thinkingPhase \? 'Thinking…' : 'Working…'/,
  'clock-only placeholder must distinguish thinking from working');

                                                                  
const fastModelLine = phone.match(/^const FAST_MODEL_RE = .+;$/m)?.[0] || '';
need(fastModelLine, 'const FAST_MODEL_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;',
  'phone Fast eligibility must be exactly Opus 5 + Opus 4.8');
if (/4-(?:7|6)/.test(fastModelLine)) fail('phone must not offer Fast for Opus 4.7 or 4.6');
const fastCalls = [];
const fastWaits = [];
const fastToasts = [];
const fastState = {
  openId: 'fast-session',
  openModel: 'claude-opus-5',
  openFast: false,
  openFastMode: false,
  openEffort: 'max',
  sessions: [{ id: 'fast-session', fast: false }],
};
const fastContext = {
  state: fastState,
  relay: {
    send: (type, payload, requireAck) => {
      const id = `fast-${fastCalls.length + 1}`;
      fastCalls.push({ id, type, payload, requireAck });
      return id;
    },
  },
  beginDeliveryWait: (id, options) => fastWaits.push({ id, options }),
  canonicalEffort: (value) => value,
  normalizedFastFlags: (_model, fast, fastMode) => ({ fast: !!fast, fastMode: !!fastMode }),
  updateChatHeaderChips: () => {},
  showToast: (...args) => fastToasts.push(args),
};
const fastHelpers = `
const SESSION_FIELD_WIRE = { fast: ['session.setFast', 'fast'] };
const sessionFieldPending = new Map();
const RELAY_SEND_OVERSIZE = 'oversize';
const RELAY_QUEUE_FULL = 'queue-full';
${functionSource(phone, 'sessionFieldKey')}
${functionSource(phone, 'adoptSessionFieldReceipt')}
${functionSource(phone, 'requestOpenSessionField')}
${functionSource(phone, 'setOpenFastMode')}
`;
vm.runInNewContext(`${fastHelpers}\nsetOpenFastMode(true);`, fastContext);
if (fastState.openFast !== false || fastState.sessions[0].fast !== false) {
  fail('Fast state changed before the desktop receipt');
}
fastWaits[0]?.options.onAck({ t: 'session.field.result', sessionId: 'fast-session', kind: 'fast', fast: true });
vm.runInNewContext('setOpenFastMode(false);', fastContext);
fastWaits[1]?.options.onAck({ t: 'session.field.result', sessionId: 'fast-session', kind: 'fast', fast: false });
if (fastState.openEffort !== 'max') fail('Fast toggle mutated the selected effort');
if (fastState.openFast !== false || fastState.sessions[0].fast !== false) {
  fail('Fast state did not follow the acknowledged desktop receipts');
}
if (fastCalls.length !== 2 || fastCalls.some((call) => call.type !== 'session.setFast'
    || call.requireAck !== true || Object.keys(call.payload).sort().join(',') !== 'fast,sessionId')) {
  fail('Fast toggle must request acknowledged session.setFast updates only');
}
if (fastToasts.filter((args) => args[0] === 'ok' && /Fast mode (?:on|off)/.test(args[1])).length !== 2) {
  fail('Fast toggle must confirm only after the desktop acknowledges the field update');
}
                                                                                        
need(thinkingSelector, 'Quickest replies · keeps the selected reasoning level',
  'desktop Fast copy must say the selected reasoning level is preserved');
if (thinkingSelector.includes('safe low reasoning fallback')) fail('stale low-reasoning Fast copy remains');

                                                        
const cacheMatch = sw.match(/const CACHE = 'apex-portal-v(\d+)'/);
if (!cacheMatch || Number(cacheMatch[1]) < 108) fail('sw.js CACHE must be >= v108');
const bustMatch = html.match(/app\.js\?b=([a-f0-9]{12})/);
if (!bustMatch) fail('index.html app.js cache-bust must be a content hash');
const appHash = createHash('sha256').update(phone).digest('hex').slice(0, 12);
if (bustMatch[1] !== appHash || !sw.includes(`/app.js?b=${appHash}`)) {
  fail('source index/SW must carry the exact app.js content hash');
}
if (deployRoot && (phone !== deployPhone || sw !== deploySw || html !== deployHtml)) {
  fail('mobile source/deploy app.js/index.html/sw.js must be byte-identical');
}

console.log('check-mobile-live-steer: ok');
