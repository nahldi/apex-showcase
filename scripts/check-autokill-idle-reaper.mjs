                                                                              
                                                                
import { build } from 'esbuild';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const terminals = read('electron/interactiveTerminal.ts');
const sandbox = read('electron/sandboxBridge.ts');
const fail = (message) => { console.error(`check-autokill-idle-reaper: FAIL - ${message}`); process.exit(1); };

function functionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) fail(`missing pure helper ${name}`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  fail(`could not extract ${name}`);
}

function webhookReapPolicy(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let reaper = null;
  const findReaper = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'reapOrphanedSessionResources') reaper = node;
    if (!reaper) ts.forEachChild(node, findReaper);
  };
  findReaper(sf);
  if (!reaper) return { ok: false };

  let stopCall = null;
  const findStopCall = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'stopWebhook') {
      stopCall = node;
      return;
    }
    if (!stopCall) ts.forEachChild(node, findStopCall);
  };
  ts.forEachChild(reaper, findStopCall);
  let condition = null;
  for (let cursor = stopCall?.parent; cursor && cursor !== reaper; cursor = cursor.parent) {
    if (ts.isIfStatement(cursor)
      && stopCall.getStart(sf) >= cursor.thenStatement.getStart(sf)
      && stopCall.end <= cursor.thenStatement.end) {
      condition = cursor.expression;
      break;
    }
  }
  if (!condition) return { ok: false };

  const expression = condition.getText(sf);
  const allowed = new Set(['webhookServer', 'webhookLastActivityAt', 'now', 'webhookIdleMs']);
  let identifiersArePure = true;
  const inspectIdentifiers = (node) => {
    if (ts.isIdentifier(node) && !allowed.has(node.text)) identifiersArePure = false;
    ts.forEachChild(node, inspectIdentifiers);
  };
  inspectIdentifiers(condition);
  if (!identifiersArePure) return { ok: false };

  let predicate;
  try {
    predicate = Function(
      'webhookServer',
      'webhookLastActivityAt',
      'now',
      'webhookIdleMs',
      'webhookOpenConnections',
      `"use strict"; return Boolean(${expression});`,
    );
  } catch {
    return { ok: false };
  }
  const now = 4_000_000;
  const idleMs = 30 * 60_000;
  return {
    ok: predicate(true, 1, now, idleMs, 1) === true
      && predicate(true, now - 1_000, now, idleMs, 1) === false
      && predicate(false, 1, now, idleMs, 1) === false,
    conditionStart: condition.getStart(sf),
    conditionEnd: condition.end,
    expression,
  };
}

const tmp = mkdtempSync(path.join(tmpdir(), 'apex-idle-leases-'));
try {
  const entry = path.join(tmp, 'harness.ts');
  const out = path.join(tmp, 'harness.mjs');
  writeFileSync(entry, `interface HeadlessConnectionLease { kind: 'fetch' | 'sse' | 'websocket'; openedAt: number; lastActivityAt: number }\n${functionSource(main, 'parseEstablishedTcpPorts')}\n${functionSource(main, 'backgroundProcessPortHint')}\n${functionSource(main, 'headlessConnectionLeaseIsActive')}\nexport { parseEstablishedTcpPorts, backgroundProcessPortHint, headlessConnectionLeaseIsActive };`);
  await build({ entryPoints: [entry], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const H = await import(pathToFileURL(out).href);
  const ports = H.parseEstablishedTcpPorts(`
    TCP    127.0.0.1:5173     127.0.0.1:55123    ESTABLISHED     1234
    TCP    0.0.0.0:8799       0.0.0.0:0          LISTENING       5678
    TCP    [::1]:9333         [::1]:55124        ESTABLISHED     7777
    UDP    0.0.0.0:5353       *:*                                42
  `);
  if (!ports.has(5173) || !ports.has(9333)) fail('established TCP local ports must acquire a live connection lease');
  if (ports.has(8799) || ports.has(5353)) fail('a listener/UDP row alone must not masquerade as active use');
  if (H.backgroundProcessPortHint('npm run dev -- --port 5173') !== 5173 || H.backgroundProcessPortHint('PORT=8799 node server.js') !== 8799) fail('declared server ports must be discoverable even before output');
  if (H.backgroundProcessPortHint('echo 5173') !== undefined) fail('an arbitrary number must not become a process connection lease');
  const now = 10_000_000;
  const idleMs = 15 * 60_000;
  if (!H.headlessConnectionLeaseIsActive(now, idleMs, { kind: 'websocket', openedAt: now - 60 * 60_000, lastActivityAt: now - 10 * 60_000 })) fail('recent WebSocket frames must keep a quiet headless browser leased');
  if (!H.headlessConnectionLeaseIsActive(now, idleMs, { kind: 'sse', openedAt: now - 60 * 60_000, lastActivityAt: now - 29 * 60_000 })) fail('recent SSE chunks must receive the finite 30-minute connection grace');
  if (H.headlessConnectionLeaseIsActive(now, idleMs, { kind: 'websocket', openedAt: now - 4 * 60 * 60_000, lastActivityAt: now - 31 * 60_000 })) fail('a forgotten quiet socket must not keep a headless browser forever');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const reapStart = main.indexOf('function reapOrphanedSessionResources(): void');
const reapEnd = main.indexOf('\nlet orphanReapTimer:', reapStart);
const reap = reapStart >= 0 && reapEnd > reapStart ? main.slice(reapStart, reapEnd) : '';
if (!reap) fail('reapOrphanedSessionResources must exist');
if (!/autoKillIdle:\s*d\.autoKillIdle !== false/.test(main)) fail('auto-kill must default ON');
if (!/orphanReapTimer\s*=\s*setInterval\(reapOrphanedSessionResources,\s*120_000\)/.test(main)) fail('the shared sweep must be armed every two minutes');
if (!/startOrphanReaper\(\);/.test(main)) fail('the shared sweep must be started at boot');

if (!/for \(const \[id, bp\] of bgProcesses\)[\s\S]{0,500}?bp\.pinned[\s\S]{0,500}?establishedTcpPorts\.has\(bp\.port\)[\s\S]{0,500}?bp\.lastActivityAt[\s\S]{0,400}?treeKill\(bp\.child\)/.test(reap)) fail('process_start needs explicit-pin, connection, and control-activity leases');
if (!/bp\.lastOutputAt\s*=\s*Date\.now\(\)/.test(main) || /bp\.out = \(bp\.out \+ s\)[^\n]+bp\.lastActivityAt = Date\.now\(\)/.test(main)) fail('background output must be tracked without renewing the control-idle lease forever');
if (!/name === 'process_logs'[\s\S]{0,300}?bp\.lastActivityAt = Date\.now\(\)/.test(main)) fail('explicit process_logs use must renew the process lease');
const processList = main.slice(main.indexOf("if (name === 'process_list')"), main.indexOf("if (name === 'process_logs')"));
if (!processList || /lastActivityAt\s*=/.test(processList)) fail('process_list must be observational and must not renew any process lease');
if (!/terminalRegistry\.closeIdle\(idleMs\)/.test(reap)) fail('interactive terminals must participate in the shared sweep');
if (!/record\.attachers\.size > 0/.test(terminals) || !/record\.waiters\.size > 0/.test(terminals)) fail('attached terminals and terminals with live waiters must be exempt');
const webhookPolicy = webhookReapPolicy(main);
if (!webhookPolicy.ok) fail(`idle webhook listeners must be reaped even with a held-open socket, while recent activity and a stopped server remain exempt (predicate: ${webhookPolicy.expression || 'not found'})`);
if (webhookPolicy.conditionStart == null) fail('mutation setup could not locate the webhook idle predicate');
const heldSocketMutation = main.slice(0, webhookPolicy.conditionStart)
  + `webhookOpenConnections === 0 && (${webhookPolicy.expression})`
  + main.slice(webhookPolicy.conditionEnd);
if (webhookReapPolicy(heldSocketMutation).ok) fail('mutation tooth failed: a held-open socket was allowed to make the idle webhook listener immortal');
if (!/server\.on\('connection'[\s\S]{0,300}?webhookOpenConnections/.test(main)) fail('webhook listener must still track open connections for shutdown/accounting');
if (!/reapIdleMobileMirror\(now, idleMs\)/.test(reap) || !/server\.getConnections/.test(main)) fail('mobile_mirror must use the shared sweep with connection leases');
if (!/sandboxBridge\.reapIdle\(idleMs\)/.test(reap) || !/activeExecs\s*>\s*0/.test(sandbox)) fail('sandbox containers must use shared sweep and preserve active execs');
if (!/for \(const \[hkey, slot\] of headlessBrowsers\)[\s\S]{0,1200}?slot\.lastActivityAt[\s\S]{0,1200}?sessionLiveRequest\.has\(slot\.sessionId\)[\s\S]{0,1200}?headlessSlotHasActiveConnection\(slot, now, idleMs\)[\s\S]{0,1200}?isLoading\(\)[\s\S]{0,1200}?headlessBrowsers\.delete\(hkey\)/.test(reap)) fail('live-session headless pools need activity/loading/connection/live-turn-aware idle reaping');
if (!/Network\.webSocketCreated[\s\S]{0,900}?Network\.webSocketFrameReceived[\s\S]{0,900}?Network\.webSocketClosed/.test(main)) fail('headless connection tracker must observe WebSocket open/frame/close lifecycle');
if (!/text\/event-stream[\s\S]{0,600}?Network\.dataReceived[\s\S]{0,500}?Network\.loadingFinished/.test(main)) fail('headless connection tracker must observe SSE/fetch response activity and completion');
if (!/installHeadlessConnectionTracking\(backgroundWindow\)/.test(main)) fail('every hidden BrowserWindow must install connection tracking before navigation');
if (!/shouldEvictConversation\(c\.busy,\s*now - c\.lastUsedAt/.test(main) || !/filter\(\(c\) => !c\.busy\)/.test(main)) fail('busy message_subagent conversations must be protected from TTL and cap eviction');

console.log('check-autokill-idle-reaper: OK (behavioral connection parser + lease wiring)');
