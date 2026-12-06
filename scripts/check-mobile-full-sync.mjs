#!/usr/bin/env node
                                                                                    
                                                                                        

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function sliceBetween(source, startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  if (start < 0) return '';
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}

function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  if (start < 0) return '';
  let index = source.indexOf('{', start);
  let depth = 0;
  for (; index < source.length; index++) {
    if (source[index] === '{') depth++;
    else if (source[index] === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  return '';
}

function audit({ app, portal, styles }) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };

  const params = extractFunction(app, 'sessionOpenParams');
  need(/function sessionOpenParams\(id,\s*authoritative\s*=\s*false\)/.test(params),
    'sessionOpenParams distinguishes authoritative requests from routine catch-up');
  need(/wantFull:\s*wantAuthority\s*\?\s*1\s*:\s*\(\(id\s*&&\s*state\.histComplete\[id\]\)\s*\?\s*0\s*:\s*1\)/.test(params),
    'wantFull forces authority only explicitly; routine complete chats stay cheap');
  need(/authoritative:\s*wantAuthority\s*\?\s*1\s*:\s*0/.test(params),
    'session.open carries an explicit authoritative mode bit');
  need(!/wantFull:\s*1\s*,/.test(params), 'wantFull must never become unconditionally 1');

  const pairedActivation = sliceBetween(app, '_activatePaired(socket) {', 'scheduleReconnect() {');
  const foreground = sliceBetween(app, 'resync() {', 'expectPong(');
  const openChat = extractFunction(app, 'openChat');
  need(/sessionOpenParams\(state\.openId,\s*true\)/.test(pairedActivation),
    'authenticated socket reconnect requests desktop-authoritative history');
  need(/sessionOpenParams\(state\.openId,\s*true\)/.test(foreground),
    'visibility restore requests desktop-authoritative history');
  need(/sessionOpenParams\(id,\s*true\)/.test(openChat),
    'explicit chat open requests desktop-authoritative history');

  const portalOpen = sliceBetween(portal, "case 'session.open':", "case 'session.close':");
  need(/const requestedAuthoritative = \(f as any\)\.authoritative === 1;/.test(portalOpen),
    'relay reads the explicit authoritative request bit');
  need(/const wantFull = requestedAuthoritative \|\| !!\(f as any\)\.wantFull \|\| !!this\.liveTurn\.get\(sid\);/.test(portalOpen),
    'relay forces the existing bounded full-history path for authority/live recovery');
  need(/const authoritative = requestedAuthoritative && !partial && h\.complete !== false;/.test(portalOpen),
    'relay labels a reply authoritative only when complete and non-lossy');
  need(/\bauthoritative,/.test(portalOpen),
    'relay includes authoritative in session.history metadata');

  const history = extractFunction(app, 'applySessionHistory');
  need(/const authoritativeFrame = !!f\.authoritative && usedWhole && !isPartial && f\.complete === true;/.test(history),
    'client trusts authority only after the whole complete payload is present');
  need(/activeAssistantId:\s*frameActiveAssistantId,\s*authoritative:\s*authoritativeFrame/.test(history),
    'client passes authority into the live-aware reconciliation path');

  const reconcile = extractFunction(app, 'reconcileHistory');
  need(/const authoritative = !!\(opts && opts\.authoritative\);/.test(reconcile),
    'reconcileHistory has an explicit authoritative mode');
  need(/if \(!incoming\.length\)[\s\S]{0,320}authoritative[\s\S]{0,320}_local[\s\S]{0,320}!m\._closed/.test(reconcile),
    'authoritative empty history drops stale settled rows but preserves in-flight rows');
  need(/return authoritative \? incoming : \(incoming\.length >= local\.length \? preserveLocalProse/.test(reconcile),
    'authoritative non-empty history replaces a longer stale settled cache');
  need(/const preservationSource = authoritative[\s\S]{0,320}!m\._closed/.test(reconcile),
    'authoritative reconciliation preserves prose/clocks only for the live assistant');

  const compactNode = extractFunction(app, 'chatCompactButtonNode');
  need(/el\('button', \{ class: 'hdr-btn icon',[\s\S]{0,420}onclick: \(\) => \{ haptic\(\); requestSessionCompact\(\); \}[\s\S]{0,220}html: ICON\.[A-Za-z]+,[\s\S]{0,140}'aria-label': 'Compact now'/.test(compactNode),
    'chat header compact control uses the sibling html-icon+haptic pattern');
  need(/id: 'chat-compact'/.test(compactNode),
    'chat header compact control has a stable update target');
  need(/chatCompactButtonNode\(\)/.test(sliceBetween(app, "el('div', { class: 'hdr-actions' }", 'chatContextMeterNode()')),
    'compact control is first-class in the chat header');
  const compactUpdate = extractFunction(app, 'updateChatCompactButton');
  need(/state\._compactPending/.test(compactUpdate) && /state\._compactError/.test(compactUpdate) && /aria-busy/.test(compactUpdate),
    'compact header exposes pending, working, and error state');
  const compactResult = sliceBetween(app, "relay.on('session.compact.result'", "relay.on('app.error'");
  need(/state\._compactError\s*=\s*f\.error/.test(compactResult) && /updateChatCompactButton\(\)/.test(compactResult),
    'desktop compact failure becomes an honest persistent header error state');

  need(/function sharedContextMeta\(/.test(app) && /function sharedContextNode\(/.test(app),
    'shared-context messages have a labeled phone pill renderer');
  need(/Shared from/.test(extractFunction(app, 'sharedContextNode')),
    'shared-context pill names its source session');
  need(/\.shared-context-pill/.test(styles),
    'shared-context pill has portal styling');

  return failures;
}

function behavior(app) {
  const required = ['plausibleThinkingStart', 'newestAssistantIndexByTimestamp', 'preserveLocalProse', 'reconcileHistory'];
  const chunks = required.map((name) => extractFunction(app, name));
  if (chunks.some((chunk) => !chunk)) return ['real reconciliation helpers are not extractable'];
  const reconcile = new Function('state', chunks.join('\n') + '\nreturn reconcileHistory;')({ streaming: false });
  const U = (content, local = false) => ({ role: 'user', content, _local: local, ts: 1000 });
  const A = (content, closed, id, extra = {}) => ({ role: 'assistant', content, _closed: closed, id, thinking: '', toolCalls: [], ts: 1000, ...extra });
  const shape = (rows) => rows.map((m) => m.role + ':' + m.content + ':' + (m._closed === false ? 'live' : 'settled'));
  const failures = [];
  const equal = (label, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(label + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
  };

  const stale = [U('desktop-kept'), A('valid', true, 'a1'), U('dead local'), A('dead retry', true, 'dead')];
  const truth = [U('desktop-kept'), A('valid', true, 'a1')];
  equal('routine catch-up keeps the fuller local cache',
    shape(reconcile(stale, truth, false, { authoritative: false })), shape(stale));
  equal('authoritative sync deletes stale settled rows',
    shape(reconcile(stale, truth, false, { authoritative: true })), shape(truth));
  equal('authoritative empty truth clears settled cache',
    shape(reconcile(stale, [], false, { authoritative: true })), []);

  const epoch = Date.now() - 5000;
  const liveLocal = [
    U('stale'), A('dead', true, 'dead'), U('send', true),
    A('full live prose', false, 'live', { thinking: 'full thought', thinkingStartedAt: epoch, _thinkStart: epoch }),
  ];
  const liveTruth = [
    U('send'),
    A('lag', false, 'live', { thinking: '', thinkingStartedAt: epoch + 1000, _thinkStart: epoch + 1000 }),
  ];
  const liveResult = reconcile(liveLocal, liveTruth, false, {
    authoritative: true, activeStreaming: true, activeAssistantId: 'live',
  });
  equal('authoritative sync keeps only truth plus in-flight turn',
    shape(liveResult), ['user:send:settled', 'assistant:full live prose:live']);
  const liveAssistant = liveResult.find((m) => m.id === 'live');
  if (!liveAssistant || liveAssistant.thinking !== 'full thought' ||
      liveAssistant.thinkingStartedAt !== epoch || liveAssistant._thinkStart !== epoch) {
    failures.push('authoritative sync dropped live assistant prose/thinking epoch');
  }
  return failures;
}

const sources = {
  app: read('mobile-portal/web/app.js'),
  portal: read('electron/mobilePortal.ts'),
  styles: read('mobile-portal/web/styles.css'),
};

const failures = [...audit(sources), ...behavior(sources.app)];
for (const failure of failures) console.error('  FAIL - ' + failure);
if (failures.length) {
  console.error('\ncheck-mobile-full-sync: ' + failures.length + ' FAILURE(S)');
  process.exit(1);
}

const mutations = [
  ['open stops requesting authority', { app: sources.app.replaceAll('sessionOpenParams(id, true)', 'sessionOpenParams(id, false)') }],
  ['reconnect stops requesting authority', { app: sources.app.replace('sessionOpenParams(state.openId, true)', 'sessionOpenParams(state.openId, false)') }],
  ['routine catch-up becomes unconditionally full', { app: sources.app.replace(/wantFull:\s*wantAuthority\s*\?\s*1\s*:\s*\(\(id\s*&&\s*state\.histComplete\[id\]\)\s*\?\s*0\s*:\s*1\)/, 'wantFull: 1') }],
  ['relay ignores requested authority', { portal: sources.portal.replace('const wantFull = requestedAuthoritative ||', 'const wantFull = false ||') }],
  ['relay labels lossy history authoritative', { portal: sources.portal.replace('requestedAuthoritative && !partial && h.complete !== false', 'requestedAuthoritative') }],
  ['client stops passing authority to reconcile', { app: sources.app.replace('authoritative: authoritativeFrame', 'authoritative: false') }],
  ['authority keeps stale local rows', { app: sources.app.replace('return authoritative ? incoming : (incoming.length >= local.length ? preserveLocalProse', 'return authoritative ? local : (incoming.length >= local.length ? preserveLocalProse') }],
  ['compact icon becomes escaped child text', { app: sources.app.replace("html: ICON.spark, 'aria-label': 'Compact now'", "brokenChild: ICON.spark, 'aria-label': 'Compact now'") }],
  ['compact failure no longer updates header state', { app: sources.app.replace('state._compactError = f.error', 'state._compactError = null') }],
  ['shared context loses its labeled pill', { app: sources.app.replace('function sharedContextNode(', 'function removedSharedContextNode(') }],
];

for (const [name, patch] of mutations) {
  const mutant = { ...sources, ...patch };
  const rejected = [...audit(mutant), ...behavior(mutant.app)].length > 0;
  assert.ok(rejected, 'mutation must be rejected: ' + name);
  console.log('  ok - mutation rejected: ' + name);
}

console.log('\ncheck-mobile-full-sync: PASS (' + mutations.length + '/' + mutations.length + ' required mutations rejected).');
