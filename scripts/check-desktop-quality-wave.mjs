#!/usr/bin/env node
                              
  
                                                                  
                                                                                 
                                                    
                                                                            
                                                                      
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const activity = read('src/components/ActivityPanel.tsx');
const roster = read('src/components/GlobalAgentRoster.tsx');
const workflow = read('src/components/WorkflowPanel.tsx');

let failed = 0;
let passed = 0;
const check = (name, ok, hint = '') => {
  if (ok) {
    passed += 1;
    console.log('  ok  ' + name);
    return;
  }
  failed += 1;
  console.error('FAIL  ' + name + (hint ? '\n      ' + hint : ''));
};

function functionSource(source, name) {
  const start = source.indexOf('function ' + name + '(');
  if (start < 0) return '';
  const bodyStart = source.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = bodyStart; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (lineComment) {
      if (char === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') {
      lineComment = true;
      index += 1;
      continue;
    }
    if (char === '/' && next === '*') {
      blockComment = true;
      index += 1;
      continue;
    }
    if (char === '\'' || char === '"' || char === String.fromCharCode(96)) {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}' && --depth === 0) return source.slice(start, index + 1);
  }
  return '';
}

function compileHelper(source, name, signature, args, rewrites = [], prelude = '', globals = {}) {
  let body = functionSource(source, name);
  if (!body) throw new Error('missing helper ' + name);
  body = body.replace(signature, 'function ' + name + '(' + args + ') {');
  for (const [pattern, replacement] of rewrites) body = body.replace(pattern, replacement);
  return vm.runInNewContext(
    prelude + '\n' + body + '\n' + name,
    { Map, Set, Date, Math, ...globals },
    { filename: name + '.sim.js' },
  );
}

let reduceStop;
let countActive;
let reconcileActivity;
let applyActivitySnapshot;
let settleWorkflow;
let activityFocus;
let rosterFocus;
try {
  reduceStop = compileHelper(
    roster,
    'reduceRosterStopPhases',
    /^function reduceRosterStopPhases\([^]*?\): Map<string, RosterStopPhase> \{/,
    'previous, action',
  );
  countActive = compileHelper(
    roster,
    'countActiveRosterAgents',
    /^function countActiveRosterAgents\([^]*?\): number \{/,
    'roster, stopPhases',
  );
  reconcileActivity = compileHelper(
    activity,
    'reconcileActivityAgentsWithRoster',
    /^function reconcileActivityAgentsWithRoster\([^]*?\): Map<string, AgentSummary> \{/,
    'previous, roster, now = Date.now()',
    [
      [/new Set<string>\(\)/g, 'new Set()'],
      [/let next: Map<string, AgentSummary> \| null = null;/g, 'let next = null;'],
    ],
  );
  applyActivitySnapshot = compileHelper(
    activity,
    'applyActivityRosterSnapshot',
    /^function applyActivityRosterSnapshot\([^]*?\): Map<string, AgentSummary> \{/,
    'previous, rosterSnapshot, now = Date.now()',
    [],
    '',
    { reconcileActivityAgentsWithRoster: reconcileActivity },
  );
  settleWorkflow = compileHelper(
    workflow,
    'settleWorkflowAgentStopped',
    /^function settleWorkflowAgentStopped\([^]*?\): Map<string, AgentState> \{/,
    'previous, agentId, endedAt = Date.now()',
    [],
    'const capFinishedAgents = (map) => map;',
  );
  activityFocus = compileHelper(
    activity,
    'nextActivityDialogFocus',
    /^function nextActivityDialogFocus\([^]*?\): HTMLElement \| null \{/,
    'dialog, activeElement, backwards',
    [[/querySelectorAll<HTMLElement>/g, 'querySelectorAll']],
  );
  rosterFocus = compileHelper(
    roster,
    'nextRosterDialogFocus',
    /^function nextRosterDialogFocus\([^]*?\): HTMLElement \| null \{/,
    'dialog, activeElement, backwards',
    [[/querySelectorAll<HTMLElement>/g, 'querySelectorAll']],
  );
  check('actual source helpers compile in the executable oracle', true);
} catch (error) {
  check('actual source helpers compile in the executable oracle', false, String(error));
}

if (reduceStop && countActive) {
  const empty = new Map();
  const pending = reduceStop(empty, { type: 'request', jobId: 'job-a' });
  const duplicate = reduceStop(pending, { type: 'request', jobId: 'job-a' });
  const accepted = reduceStop(pending, { type: 'accept', jobId: 'job-a' });
  const rejected = reduceStop(pending, { type: 'reject', jobId: 'job-a' });
  const pruned = reduceStop(accepted, { type: 'prune', liveJobIds: new Set() });
  const lateAccepted = reduceStop(pruned, { type: 'accept', jobId: 'job-a' });
  check('Stop request enters pending, not accepted', pending.get('job-a') === 'pending');
  check('repeated pending Stop is reducer-idempotent', duplicate === pending && duplicate.size === 1);
  check('accept and reject are distinct terminal transitions',
    accepted.get('job-a') === 'accepted' && rejected.size === 0);
  check('accepted Stop is excluded from active count immediately',
    countActive([{ jobId: 'job-a' }, { jobId: 'job-b' }], accepted) === 1);
  check('authoritative roster removal prunes accepted bookkeeping', pruned.size === 0);
  check('late acceptance cannot resurrect a pruned worker phase', lateAccepted === pruned && lateAccepted.size === 0);
}

if (reconcileActivity) {
  const running = new Map([['agent-a', {
    agentId: 'agent-a',
    title: 'A',
    status: 'running',
    startedTs: 10,
    lastTs: 10,
  }]]);
  const successfulEmpty = reconcileActivity(running, [], 50);
  const unavailableRoster = applyActivitySnapshot(running, null, 50);
  const successfulLive = reconcileActivity(running, [{
    agentId: 'agent-a',
    jobId: 'job-a',
    title: 'A',
    startedAt: 10,
  }], 50);
  const seeded = reconcileActivity(new Map(), [{
    agentId: 'agent-b',
    jobId: 'job-b',
    title: 'B',
    startedAt: 20,
  }], 50);
  check('successful empty Activity roster settles stale event row',
    successfulEmpty.get('agent-a')?.status === 'stopped');
  check('roster error path does not impersonate an empty snapshot',
    unavailableRoster.get('agent-a')?.status === 'running');
  check('successful live Activity roster preserves running row',
    successfulLive.get('agent-a')?.status === 'running');
  check('Activity roster seeds a worker missing from event history',
    seeded.get('agent-b')?.status === 'running');
}

if (settleWorkflow) {
  const running = new Map([['agent-a', {
    agentId: 'agent-a',
    status: 'running',
    motionPhase: 'thinking',
    startedTs: 10,
    lastTs: 10,
  }]]);
  const settled = settleWorkflow(running, 'agent-a', 50);
  const repeated = settleWorkflow(settled, 'agent-a', 60);
  check('Workflow accepted Stop settles parent-owned status immediately',
    settled.get('agent-a')?.status === 'stopped'
      && settled.get('agent-a')?.motionPhase === 'stopped'
      && [...settled.values()].filter((agent) => agent.status === 'running').length === 0);
  check('Workflow settlement is idempotent', repeated === settled);
}

function fakeDialog(items) {
  const dialog = {
    hidden: false,
    getAttribute: () => null,
    querySelectorAll: () => items,
    contains: (element) => element === dialog || items.includes(element),
  };
  return dialog;
}
function fakeFocusItem(name) {
  return { name, hidden: false, getAttribute: () => null };
}
function verifyFocusModel(label, nextFocus) {
  const first = fakeFocusItem('first');
  const middle = fakeFocusItem('middle');
  const last = fakeFocusItem('last');
  const outside = fakeFocusItem('outside');
  const dialog = fakeDialog([first, middle, last]);
  const empty = fakeDialog([]);
  check(label + ' traps forward Tab at the last control', nextFocus(dialog, last, false) === first);
  check(label + ' traps backward Tab at the first control', nextFocus(dialog, first, true) === last);
  check(label + ' repairs focus that starts outside', nextFocus(dialog, outside, false) === first);
  check(label + ' focuses the dialog when it has no controls', nextFocus(empty, outside, false) === empty);
}
if (activityFocus) verifyFocusModel('Activity dialog', activityFocus);
if (rosterFocus) verifyFocusModel('Global roster dialog', rosterFocus);

check(
  'Activity distinguishes roster failure from successful empty and listens live',
  /rosterSnapshot: GlobalAgentRosterEntry\[\] \| null = null/.test(activity)
    && /applyActivityRosterSnapshot\(map, rosterSnapshot\)/.test(activity)
    && /onGlobalRoster\(\(snapshot\)/.test(activity)
    && /setAgents\(\(previous\) => reconcileActivityAgentsWithRoster\(previous, snapshot\)\)/.test(activity),
);
check(
  'Activity repeat Stop is ref-gated before its await',
  /if \(stoppingAgentsRef\.current\.has\(agentId\)\) return;[\s\S]{0,500}killSubagent\(agentId\)/.test(activity),
);
check(
  'Global roster renders pending and accepted as different states',
  /isStopPending = stopPhase === 'pending'/.test(roster)
    && /isStopAccepted = stopPhase === 'accepted'/.test(roster)
    && /disabled: isStopPending/.test(roster)
    && /isStopAccepted \? 'stopped' : isStopPending \? 'sending stop…'/.test(roster),
);
check(
  'Global roster dialog wires focus entry, containment, and restoration',
  /ref=\{triggerRef\}/.test(roster)
    && /ref=\{rosterDialogRef\}/.test(roster)
    && /aria-modal="true"/.test(roster)
    && /nextRosterDialogFocus\(dialog, document\.activeElement, e\.shiftKey\)/.test(roster)
    && /previousFocusRef\.current\?\.focus/.test(roster),
);
check(
  'Workflow propagates accepted Stop into the parent map',
  /onStopAccepted\(agent\.agentId\)/.test(workflow)
    && /settleWorkflowAgentStopped\(previous, agentId\)/.test(workflow)
    && /onStopAccepted=\{onStopAccepted\}/.test(workflow),
);
check(
  'Workflow repeat Stop is ref-gated before its await',
  /stopPhaseRef\.current === 'pending'[\s\S]{0,220}killSubagent\(agent\.agentId\)/.test(workflow),
);
check(
  'all Stop failures remain screen-reader visible',
  /agentStopError/.test(activity)
    && /role="alert"/.test(activity)
    && /role=\{stopError \? 'alert'/.test(roster)
    && /stopState\?\.phase === 'error'[\s\S]{0,120}role="alert"/.test(workflow),
);
check(
  'motion cues retain reduced-motion fallbacks',
  /motion-reduce:animate-none/.test(activity)
    && /motion-reduce:animate-none/.test(roster)
    && /prefers-reduced-motion: reduce/.test(workflow),
);

if (failed) {
  console.error('\ncheck-desktop-quality-wave: ' + failed + ' failed, ' + passed + ' passed');
  process.exit(1);
}
console.log('check-desktop-quality-wave: ' + passed + '/' + passed + ' green');
