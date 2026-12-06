#!/usr/bin/env node
                                                             
  
                                                                                 
                                                                                  
                                                                                
                                                                            
                                                                                  

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8').replace(/\r\n/g, '\n');

function balancedFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  return '';
}

function compactResultCallback(source) {
  const marker = "relay.on('session.compact.result', (f) => ";
  const start = source.indexOf(marker);
  if (start < 0) return '';
  const arrow = source.indexOf('(f) =>', start);
  const open = source.indexOf('{', arrow);
  if (arrow < 0 || open < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = open; index < source.length; index++) {
    const char = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(arrow, index + 1);
  }
  return '';
}

function staticFailures(app, css, portal) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const request = balancedFunction(app, 'requestSessionCompact');
  const update = balancedFunction(app, 'updateChatCompactButton');
  const button = balancedFunction(app, 'chatCompactButtonNode');
  const result = compactResultCallback(app);
  const durableTypes = app.slice(app.indexOf('const DURABLE_OUTBOUND_TYPES'), app.indexOf('const relayFrameEncoder'));
  const header = app.slice(app.indexOf("const header = el('div', { class: 'hdr hdr-chat'"), app.indexOf('const plan = planStripNode()', app.indexOf("const header = el('div', { class: 'hdr hdr-chat'")));

  need(button.includes("id: 'chat-compact'") && button.includes("'aria-label': 'Compact now'"),
    'chat header must expose a labelled manual Compact control');
  need(header.includes('chatCompactButtonNode()'), 'manual Compact control must be visible in the chat header');
  need(/\.hdr-btn\s*\{[\s\S]{0,220}?width:\s*44px;[\s\S]{0,120}?height:\s*44px;/.test(css),
    'header controls must retain a 44 by 44 phone touch target');
  need(/\.hdr\.hdr-chat \.hdr-row\s*\{[^}]*gap:\s*6px;/.test(css)
    && /\.hdr\.hdr-chat \.chat-id\s*\{[^}]*flex:\s*1 1 0;[^}]*width:\s*0;/.test(css)
    && /\.hdr\.hdr-chat \.hdr-actions\s*\{[^}]*flex:\s*0 0 auto;[^}]*gap:\s*4px;/.test(css),
  '402px chat header must reserve room for Compact and context controls instead of clipping them');
  need(/relay\.send\('session\.compact', \{ sessionId: sid,[\s\S]{0,120}?id: retryId/.test(request),
    'manual Compact must target the open session through the existing relay IPC');
  need(durableTypes.includes("'session.compact'"), 'manual Compact must survive a socket loss in the durable outbound queue');
  need(result.indexOf('relay.ackOutbound(f.id)') >= 0
    && result.indexOf('relay.ackOutbound(f.id)') < result.indexOf('if (!pendingId'),
  'any desktop Compact receipt must retire the durable request before UI correlation');
  need(/compactRequestCache\.execute\([\s\S]{0,500}?compactSession/.test(portal),
    'desktop Compact dispatch must use the bounded same-id completion cache');
  need(/if \(state\._compactPending\)/.test(request), 'manual Compact must reject a duplicate in-flight request');
  need(/setTimeout\([\s\S]{0,500}?12_000\)/.test(request), 'lost result must recover through a bounded 12 second timeout');
  need(/button\.setAttribute\('aria-busy', pending \? 'true' : 'false'\)/.test(update),
    'pending progress must be exposed to assistive technology');
  need(/button\.classList\.toggle\('error'/.test(update) && /Compaction failed/.test(result),
    'result errors must remain visible and retryable');
  need(/pendingId[\s\S]{0,180}?String\(f\.id\) !== String\(pendingId\)/.test(result),
    'result receipts must correlate to the exact in-flight request');
  need(/#chat-compact\.pending/.test(css) && /#chat-compact\.error/.test(css),
    'pending and error states must have token-based visual feedback');
  need(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,1800}?#chat-compact\.pending svg[\s\S]{0,100}?animation:\s*none\s*!important/.test(css),
    'pending icon motion must stop for reduced-motion users');
  return failures;
}

async function executeDesktopIdempotence() {
  const helperPath = path.join(root, 'electron', 'mobileCompactDedupe.ts');
  if (!existsSync(helperPath)) return ['electron/mobileCompactDedupe.ts is missing'];
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'apex-mobile-compact-dedupe-'));
  try {
    const outfile = path.join(scratch, 'mobileCompactDedupe.mjs');
    await build({ entryPoints: [helperPath], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    const module = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
    assert.equal(typeof module.createMobileCompactRequestCache, 'function', 'createMobileCompactRequestCache export is missing');
    let actionCalls = 0;
    let release;
    const cache = module.createMobileCompactRequestCache({ maxEntries: 2, ttlMs: 60_000 });
    const key = { clientId: 'phone-a', id: 'compact-1', sessionId: 'session-1' };
    const action = () => {
      actionCalls += 1;
      return new Promise((resolve) => { release = resolve; });
    };
    const first = cache.execute(key, action);
    const concurrentReplay = cache.execute(key, action);
    await Promise.resolve();
    assert.equal(actionCalls, 1, 'same-id concurrent replay started a second compaction');
    release({ ok: true });
    assert.deepEqual(await first, { ok: true });
    assert.deepEqual(await concurrentReplay, { ok: true });
    assert.deepEqual(await cache.execute(key, action), { ok: true }, 'completed same-id replay lost its exact receipt');
    assert.equal(actionCalls, 1, 'completed same-id replay started a second compaction');
    assert.deepEqual(await cache.execute({ ...key, id: 'compact-2' }, async () => {
      actionCalls += 1;
      return { ok: false, error: 'fixture refusal' };
    }), { ok: false, error: 'fixture refusal' });
    assert.equal(actionCalls, 2, 'a distinct request id did not own a distinct compaction');
    assert.ok(cache.size() <= 2, 'completion cache exceeded its hard entry cap');
    return [];
  } catch (error) {
    return [`desktop Compact idempotence failed: ${error?.message || String(error)}`];
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function executePhoneStateMachine(app) {
  const requestSource = balancedFunction(app, 'requestSessionCompact');
  const updateSource = balancedFunction(app, 'updateChatCompactButton');
  const resultSource = compactResultCallback(app);
  if (!requestSource || !updateSource || !resultSource) return ['phone compaction functions could not be lifted'];

  const classes = new Set();
  const attributes = new Map();
  const button = {
    disabled: false,
    innerHTML: '',
    classList: {
      toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
  };
  const messages = [{
    id: 'assistant-1',
    role: 'assistant',
    content: 'kept answer',
    toolCalls: [{ id: 'tool-1', name: 'read_file', result: { ok: true, bytes: 42 }, done: true }],
    _roundBase: {
      epoch: 7,
      contentLength: 11,
      thinkingLength: 3,
      contentProjected: 'kept answer',
      thinkingProjected: 'why',
    },
  }];
  const state = {
    openId: 'session-1',
    streaming: false,
    desktop: 'online',
    messages,
    _compactPending: null,
    _compactRetryId: null,
    _compactPendingTimer: null,
    _compactError: '',
  };
  const sent = [];
  const acknowledged = [];
  const toasts = [];
  const timers = new Map();
  let timerId = 0;
  let requestSequence = 0;
  const relay = {
    send(type, payload, withId) {
      sent.push({ type, payload: structuredClone(payload), withId });
      requestSequence += 1;
      return payload?.id || `compact-${requestSequence}`;
    },
    ackOutbound(id) { acknowledged.push(String(id)); },
  };
  const setTimeoutFake = (callback, delayMs) => {
    timerId += 1;
    timers.set(timerId, { callback, delayMs });
    return timerId;
  };
  const clearTimeoutFake = (id) => { timers.delete(id); };
  const factory = new Function('deps', `
    const { state, relay, button, toasts, timers, setTimeoutFake, clearTimeoutFake } = deps;
    const ICON = { refresh: '<refresh/>', spark: '<spark/>' };
    const $ = (selector) => selector === '#chat-compact' ? button : null;
    const showToast = (tone, title, body) => toasts.push({ tone, title, body });
    const markDesktopAlive = () => { state.desktop = 'online'; };
    const setTimeout = setTimeoutFake;
    const clearTimeout = clearTimeoutFake;
    ${updateSource}
    ${requestSource}
    const handleCompactResult = ${resultSource};
    return { requestSessionCompact, handleCompactResult, updateChatCompactButton };
  `);
  let api;
  try {
    api = factory({ state, relay, button, toasts, timers, setTimeoutFake, clearTimeoutFake });
  } catch (error) {
    return ['phone compaction state machine failed to compile: ' + (error?.message || String(error))];
  }
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const transcriptBefore = JSON.stringify(state.messages);

  need(api.requestSessionCompact() === true, 'first manual Compact request must start');
  need(sent.length === 1 && sent[0].type === 'session.compact'
    && sent[0].payload.sessionId === 'session-1' && sent[0].withId === true,
  'first manual Compact request must send one correlated frame for the open session');
  need(state._compactPending === 'compact-1' && attributes.get('aria-busy') === 'true'
    && classes.has('pending') && button.disabled === true,
  'first request must expose visible and accessible pending progress');
  need(api.requestSessionCompact() === false && sent.length === 1,
    'a second tap while pending must not create a duplicate request');
  need(JSON.stringify(state.messages) === transcriptBefore,
    'request must preserve messages, tool receipts, and round bases byte-for-byte');

  api.handleCompactResult({ id: 'wrong-id', ok: true, sessionId: 'session-1' });
  need(state._compactPending === 'compact-1', 'an unrelated result must not settle the in-flight request');
  api.handleCompactResult({ id: 'compact-1', ok: true, sessionId: 'session-1' });
  need(state._compactPending === null && attributes.get('aria-busy') === 'false'
    && toasts.some((toast) => toast.tone === 'success' && toast.title === 'Compaction started'),
  'matching success must clear progress and report acceptance');
  need(acknowledged.includes('compact-1'), 'matching desktop result must retire the durable Compact request');
  need(JSON.stringify(state.messages) === transcriptBefore,
    'success receipt must preserve messages, tool receipts, and round bases byte-for-byte');

  need(api.requestSessionCompact() === true && state._compactPending === 'compact-2',
    'control must be retryable after a settled result');
  api.handleCompactResult({ id: 'compact-2', ok: false, sessionId: 'session-1', error: 'desktop refused fixture' });
  need(state._compactPending === null && state._compactError === 'desktop refused fixture'
    && classes.has('error') && toasts.some((toast) => toast.tone === 'error' && toast.body === 'desktop refused fixture'),
  'matching error must clear progress, show the reason, and leave retry state visible');

  need(api.requestSessionCompact() === true && state._compactPending === 'compact-3',
    'control must retry after a reported error');
  const pendingTimer = [...timers.values()].find((timer) => timer.delayMs === 12_000);
  need(Boolean(pendingTimer), 'request must arm a 12 second fail-safe timer');
  pendingTimer?.callback();
  need(state._compactPending === null && state._compactRetryId === 'compact-3' && /did not answer/i.test(state._compactError),
    'lost receipt timeout must recover the control with an actionable error');
  need(JSON.stringify(state.messages) === transcriptBefore,
    'timeout recovery must preserve messages, tool receipts, and round bases byte-for-byte');
  need(api.requestSessionCompact() === true && state._compactPending === 'compact-3',
    'retry after timeout must reuse the original durable request id');
  need(sent.at(-1)?.payload?.id === 'compact-3', 'retry after timeout minted a duplicate compaction id');
  api.handleCompactResult({ id: 'compact-3', ok: true, sessionId: 'session-1' });
  need(state._compactPending === null && state._compactRetryId === null,
    'matching replay result must clear both pending and retry ownership');
  return failures;
}

function inspect(sources) {
  return [...staticFailures(sources.app, sources.css, sources.portal), ...executePhoneStateMachine(sources.app)];
}

const sources = {
  app: read('mobile-portal/web/app.js'),
  css: read('mobile-portal/web/styles.css'),
  portal: read('electron/mobilePortal.ts'),
};

const failures = [...inspect(sources), ...await executeDesktopIdempotence()];
if (failures.length) {
  console.error(`check-mobile-compaction-control: FAIL (${failures.length})`);
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  const mutants = [
    ['duplicate single-flight guard removed', 'app', 'if (state._compactPending) {', 'if (false) {'],
    ['request deletes the transcript', 'app', "const requestId = relay.send('session.compact'", "state.messages = [];\n  const requestId = relay.send('session.compact'"],
    ['request deletes tool receipts', 'app', "const requestId = relay.send('session.compact'", "state.messages[0].toolCalls = [];\n  const requestId = relay.send('session.compact'"],
    ['request deletes round bases', 'app', "const requestId = relay.send('session.compact'", "delete state.messages[0]._roundBase;\n  const requestId = relay.send('session.compact'"],
    ['result correlation removed', 'app', "if (!pendingId || f.id == null || String(f.id) !== String(pendingId)) return;", "if (!pendingId || f.id == null) return;"],
    ['accessible progress removed', 'app', "button.setAttribute('aria-busy', pending ? 'true' : 'false');", "button.setAttribute('aria-busy', 'false');"],
    ['responsive action width reservation removed', 'css', '.hdr.hdr-chat .hdr-actions { flex: 0 0 auto; gap: 4px; }', '.hdr.hdr-chat .hdr-actions { flex: 1 1 auto; gap: 8px; }'],
    ['reduced-motion stop removed', 'css', '#chat-compact.pending svg { animation: none !important; }', '#chat-compact.pending svg { animation: spin 900ms linear infinite; }'],
    ['durable Compact queue membership removed', 'app', "  'session.compact',", ''],
    ['durable receipt retirement removed', 'app', '  relay.ackOutbound(f.id);', ''],
    ['desktop Compact dedupe removed', 'portal', 'compactRequestCache.execute(', 'compactRequestCache.executeUnsafe('],
    ['timeout retry id removed', 'app', 'state._compactPending = null;\n    state._compactRetryId = requestId;', 'state._compactPending = null;\n    state._compactRetryId = null;'],
  ];
  for (const [label, file, from, to] of mutants) {
    assert.ok(sources[file].includes(from), `mutation anchor missing: ${label}`);
    const mutant = { ...sources, [file]: sources[file].replace(from, to) };
    assert.ok(inspect(mutant).length > 0, `mutation survived: ${label}`);
  }
  console.log(`check-mobile-compaction-control: PASS (visible 44px control, single-flight progress/result/error, transcript and receipt preservation, ${mutants.length} mutants rejected)`);
}
