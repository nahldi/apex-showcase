#!/usr/bin/env node
                                                                          
                                                                                
                                                                             

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok  ${label}`);
    return;
  }
  failures += 1;
  console.error(`FAIL  ${label}${detail ? `\n      ${detail}` : ''}`);
}

async function loadProductionComparators() {
  const result = await build({
    stdin: {
      contents: [
        "export { sessionsListEqual, sessionOneEqual, stateSessionsChurnEqual } from './src/stores/sessions.ts';",
      ].join('\n'),
      resolveDir: root,
      sourcefile: 'perf-subscription-guard-entry.ts',
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0]?.text;
  if (!code) throw new Error('esbuild produced no comparator bundle');
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const { sessionsListEqual, sessionOneEqual, stateSessionsChurnEqual } = await loadProductionComparators();

const messageA = {
  id: 'message-a',
  role: 'assistant',
  content: 'before',
  streaming: true,
  usage: { input_tokens: 10 },
};
const messageB = { id: 'message-b', role: 'assistant', content: 'stable', streaming: false };
const sessionA = { id: 'session-a', title: 'A', messages: [messageA] };
const sessionB = { id: 'session-b', title: 'B', messages: [messageB] };
const previousSessions = [sessionA, sessionB];

                                                                                
                                                                                
const contentOnlySessions = [
  { ...sessionA, messages: [{ ...messageA, content: 'before + streamed token' }] },
  sessionB,
];
check(
  'sessionsListEqual ignores a streamed content append in session A',
  sessionsListEqual(previousSessions, contentOnlySessions) === true,
);
check(
  'sessionOneEqual ignores a streamed content append in its own shell',
  sessionOneEqual(previousSessions[0], contentOnlySessions[0]) === true,
);

const previousState = {
  sessions: previousSessions,
  activeId: 'session-b',
  streamingSessions: { 'session-a': true },
};
const contentOnlyState = { ...previousState, sessions: contentOnlySessions };
check(
  'SessionsBar whole-state equality ignores another session token',
  stateSessionsChurnEqual(previousState, contentOnlyState) === true,
);

                                                                               
                                                                                
const streamingBadges = { 'session-a': true, 'session-b': true, 'session-c': true };
let concurrentSessions = [
  sessionA,
  { ...sessionB, messages: [{ ...messageB, streaming: true }] },
  {
    id: 'session-c',
    title: 'C',
    messages: [{ id: 'message-c', role: 'assistant', content: 'stable', streaming: true }],
  },
];
let listInvalidations = 0;
let barInvalidations = 0;
let shellInvalidations = 0;
for (let frame = 0; frame < 120; frame++) {
  for (let sessionIndex = 0; sessionIndex < concurrentSessions.length; sessionIndex++) {
    const before = concurrentSessions;
    const target = before[sessionIndex];
    const messages = target.messages.slice();
    const tailIndex = messages.length - 1;
    messages[tailIndex] = { ...messages[tailIndex], content: `${messages[tailIndex].content}.` };
    const after = before.slice();
    after[sessionIndex] = { ...target, messages };
    if (!sessionsListEqual(before, after)) listInvalidations += 1;
    if (!stateSessionsChurnEqual(
      { sessions: before, activeId: 'session-a', streamingSessions: streamingBadges },
      { sessions: after, activeId: 'session-a', streamingSessions: streamingBadges },
    )) barInvalidations += 1;
    for (let paneIndex = 0; paneIndex < before.length; paneIndex++) {
      if (!sessionOneEqual(before[paneIndex], after[paneIndex])) shellInvalidations += 1;
    }
    concurrentSessions = after;
  }
}
check('three concurrent streams cause zero App/list invalidations', listInvalidations === 0);
check('three concurrent streams cause zero SessionsBar invalidations', barInvalidations === 0);
check('three concurrent streams cause zero ChatPane shell invalidations', shellInvalidations === 0);

                                                                     
const changedTailId = [
  { ...sessionA, messages: [{ ...messageA, id: 'replacement-message' }] },
  sessionB,
];
const finalizedTail = [
  { ...sessionA, messages: [{ ...messageA, streaming: false }] },
  sessionB,
];
check('same-length tail replacement invalidates the session list', sessionsListEqual(previousSessions, changedTailId) === false);
check('stream finalization invalidates the session list', sessionsListEqual(previousSessions, finalizedTail) === false);
check('message add invalidates the session list', sessionsListEqual(previousSessions, [
  { ...sessionA, messages: [...sessionA.messages, { id: 'message-c', role: 'user', content: 'next' }] },
  sessionB,
]) === false);
check('title change invalidates the session list', sessionsListEqual(previousSessions, [
  { ...sessionA, title: 'Renamed' },
  sessionB,
]) === false);
check('session reorder invalidates the session list', sessionsListEqual(previousSessions, [sessionB, sessionA]) === false);
check('active session change invalidates SessionsBar state', stateSessionsChurnEqual(previousState, {
  ...previousState,
  activeId: 'session-a',
}) === false);
check('streaming badge change invalidates SessionsBar state', stateSessionsChurnEqual(previousState, {
  ...previousState,
  streamingSessions: { 'session-a': false },
}) === false);

                                                                              
                                     
const app = read('src/App.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const chatPane = read('src/components/ChatPane.tsx');
const sessionsStore = read('src/stores/sessions.ts');
const packageJson = JSON.parse(read('package.json'));
const aggregateRunner = read('scripts/_run-all-guards.mjs');
const listEqualStart = sessionsStore.indexOf('export function sessionsListEqual');
const listEqualEnd = listEqualStart >= 0 ? sessionsStore.indexOf('export function sessionOneEqual', listEqualStart) : -1;
const listEqualSource = listEqualStart >= 0 && listEqualEnd > listEqualStart
  ? sessionsStore.slice(listEqualStart, listEqualEnd)
  : '';
const workspacePillStart = sessionsBar.indexOf('function WorkspacePill');
const workspacePillEnd = workspacePillStart >= 0 ? sessionsBar.indexOf('\nfunction ', workspacePillStart + 1) : -1;
const workspacePill = workspacePillStart >= 0
  ? sessionsBar.slice(workspacePillStart, workspacePillEnd > workspacePillStart ? workspacePillEnd : undefined)
  : '';

check(
  'App shell uses sessionsListEqual for its broad sessions selector',
  /useSessions\(\(s\) => s\.sessions,\s*sessionsListEqual\)/.test(app),
);
check(
  'SessionsBar uses stateSessionsChurnEqual for its broad state selector',
  /useSessions\(\(s\) => s,\s*stateSessionsChurnEqual\)/.test(sessionsBar),
);
check(
  'WorkspacePill broad sessions selector uses sessionsListEqual',
  /useSessions\(\(s\) => s\.sessions,\s*sessionsListEqual\)/.test(workspacePill),
  'a selector without an equality function re-renders on every token from every session',
);
check(
  'ChatPane shell uses its content-churn-immune session comparator',
  /const session = useSessions\([\s\S]{0,220}chatPaneSessionEqual\);/.test(chatPane),
);
check(
  'ChatPane transcript owns the narrow live messages selector',
  /const liveMessages = useSessions\([\s\S]{0,260}\.messages[\s\S]{0,120}EMPTY_MESSAGES/.test(chatPane),
);
check(
  'message comparison is constant-time and never scans transcript usage/content',
  listEqualSource.includes('if (xm === ym) continue;')
    && listEqualSource.includes("xl?.id")
    && listEqualSource.includes("xl?.streaming")
    && !listEqualSource.includes('latestAssistantUsage')
    && !listEqualSource.includes('.content'),
);
check(
  'package exposes the focused perf isolation guard',
  packageJson.scripts?.['check:perf-subscription-isolation'] === 'node scripts/check-perf-subscription-isolation.mjs',
);
check(
  'the aggregate check auto-discovers every check: script',
  aggregateRunner.includes("k.startsWith('check:')"),
);

if (failures > 0) {
  console.error(`\ncheck-perf-subscription-isolation: ${failures} check(s) FAILED`);
  process.exit(1);
}

console.log('\ncheck-perf-subscription-isolation: all green');
