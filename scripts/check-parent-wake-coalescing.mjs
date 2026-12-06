#!/usr/bin/env node
                                                                             
                                                                                 
                                                                      
import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  main: read('electron/main.ts'),
  app: read('src/App.tsx'),
  pkg: read('package.json'),
};

function sliceBetween(text, start, end) {
  const from = text.indexOf(start);
  const to = from >= 0 ? text.indexOf(end, from) : -1;
  return from >= 0 && to > from ? text.slice(from, to) : '';
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const scheduler = sliceBetween(
    s.main,
    'function scheduleParentAutoResume(',
    '// Operator pressed Stop = HALT this session',
  );
  const persistence = sliceBetween(
    s.main,
    'function persistDurableAgentResult(',
    '/** Pull all NOT-yet-drained durable results',
  );
  const resume = sliceBetween(
    s.main,
    'async function maybeAutoResumeSession(',
    '/** Snapshot a job for tool output',
  );
  const redelivery = sliceBetween(
    s.main,
    'function redeliverWakeEnvelopes()',
    '/** Boot recovery',
  );
  const terminal = sliceBetween(
    s.main,
    'async function deliverSubagentResult(',
    '/** ONE-TIME parent wake for a suspected-stuck worker',
  );
  const rendererHelpers = sliceBetween(
    s.app,
    'const clearSupersededContinuationFailures =',
    'export default function App()',
  );
  const resumedHandler = sliceBetween(
    s.app,
    'const offResumed = window.api.claude.onResumedTurn',
    'const offBehaviorEpoch',
  );

  need(/const parentAutoResumeEpochs = new Map<string, ParentAutoResumeEpoch>\(\)/.test(s.main),
    'main must own one parent-keyed auto-resume epoch map');
  need(/timer\?: ReturnType<typeof setTimeout>/.test(s.main)
    && /active: boolean/.test(s.main)
    && /deferredIntent\?: ParentAutoResumeIntent/.test(s.main),
    'the parent epoch must represent one pending timer or one active pass plus a joined deferred intent');
  need(/function mergeParentAutoResumeIntent/.test(s.main)
    && /current\.mode === 'backoff'[\s\S]{0,180}incoming\.mode === 'coalesce'[\s\S]{0,80}return current/.test(s.main),
    'fresh events must join an existing retry/cooldown without pulling it forward');
  need(/incoming\.dueAt > current\.dueAt \? incoming : current/.test(s.main),
    'normal events must use a parent-keyed trailing edge');
  need(/parentAutoResumeEpochs\.get\(sid\)/.test(scheduler)
    && /epoch\.active[\s\S]{0,180}deferredIntent/.test(scheduler)
    && /armParentAutoResumeEpoch\(sid, epoch, incoming\)/.test(scheduler),
    'all scheduler calls must merge into the parent epoch');
  need((s.main.match(/maybeAutoResumeSession\(/g) || []).length === 2,
    'maybeAutoResumeSession may appear only in its definition and the parent scheduler executor');
  need(/scheduleParentAutoResume\(sid\)/.test(redelivery),
    'wake-store redelivery must funnel through the parent scheduler');
  need(/if \(queued && !policy\.suppressAutoResume\) scheduleParentAutoResume\(job\.parentSessionId\)/.test(terminal),
    'terminal worker delivery must funnel through the parent scheduler');
  need(/notifyParentOfSuspectedStuck[\s\S]{0,1200}if \(queued\) scheduleParentAutoResume\(job\.parentSessionId\)/.test(s.main)
    && /notifyParentOfSoftLimit[\s\S]{0,1200}if \(queued\) scheduleParentAutoResume\(job\.parentSessionId\)/.test(s.main),
    'stale/stuck and soft-limit worker notices must funnel through the same scheduler');
  need(/const joinsExistingWakeEpoch = parentAutoResumeEpochs\.has\(sid\)[\s\S]{0,160}autoResumeCooldownUntil\.get\(sid\)/.test(persistence)
    && /if \(!joinsExistingWakeEpoch\) \{[\s\S]{0,140}autoResumeFailStreak\.delete\(sid\)[\s\S]{0,100}autoResumeCooldownUntil\.delete\(sid\)/.test(persistence),
    'fresh work inside a pending/capped epoch must not reset the shared retry budget');
  need(/scheduleParentAutoResume\(sid, \{ delayMs: delay, mode: 'backoff' \}\)/.test(resume),
    'hard failures within the retry budget must rearm the same parent epoch');
  need(/const cooldownUntil = Date\.now\(\) \+ AUTO_RESUME_CAP_COOLDOWN_MS[\s\S]{0,260}scheduleParentAutoResume\(sid,[\s\S]{0,180}mode: 'backoff'/.test(resume),
    'retry-cap exhaustion must leave one eventual cooldown probe in the same epoch');

  need(/const clearSupersededContinuationFailures =/.test(rendererHelpers)
    && /message\.autoContinued && message\.error/.test(rendererHelpers)
    && /removeIds\.add\(continuationWakeMarkerId\(message\.id\)\)/.test(rendererHelpers),
    'renderer must prune superseded retry errors and their paired wake markers');
  need(/const reconcileContinuationAttemptError =/.test(rendererHelpers)
    && /message\.id !== continuationWakeMarkerId\(messageId\)/.test(rendererHelpers)
    && /finalizeMessage\(sessionId, messageId,[\s\S]{0,120}error/.test(rendererHelpers),
    'a failed attempt must remove its request marker while retaining one useful assistant error');
  need(/phase === 'start'[\s\S]{0,260}clearSupersededContinuationFailures\(sessionId, requestId\)/.test(resumedHandler),
    'a new retry attempt must prune older failed attempts before adding its wake marker');
  need(/phase === 'error'[\s\S]{0,180}reconcileContinuationAttemptError\(sessionId, requestId, message\)/.test(resumedHandler),
    'resumed-turn errors must use the marker/error reconciler');
  need(/phase === 'done'[\s\S]{0,260}reconcileContinuationReceiptMessage\(sessionId, requestId, ''\)/.test(resumedHandler),
    'no-bubble completion must still remove its assistant placeholder and wake marker');
  need(/"check:parent-wake-coalescing": "node scripts\/check-parent-wake-coalescing\.mjs"/.test(s.pkg),
    'package.json must register check:parent-wake-coalescing');
  return failures;
}

                                                                                
                                                                                   
                                                                               
const model = {
  timer: null,
  active: false,
  deferred: false,
  arms: 0,
  markers: new Set(),
  errors: new Set(),
};
const scheduleEvent = () => {
  if (model.active) { model.deferred = true; return; }
  if (model.timer === 'backoff') return;
  model.timer = 'coalesce';
  model.arms = 1;
};
for (let i = 0; i < 8; i++) scheduleEvent();
if (model.arms !== 1 || model.timer !== 'coalesce') {
  throw new Error('reference: terminal burst did not coalesce to one parent timer');
}
model.timer = null;
model.active = true;
for (let attempt = 1; attempt <= 6; attempt++) {
  const id = `resume-${attempt}`;
  model.markers.add(id);
  model.errors.clear();
  model.markers.delete(id);
  model.errors.add(id);
  model.deferred = true;
  model.timer = 'backoff';
  scheduleEvent();
  if (model.markers.size !== 0 || model.errors.size !== 1 || model.timer !== 'backoff') {
    throw new Error('reference: capped retry retained duplicate marker/error or reset backoff');
  }
}
model.active = false;

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-parent-wake-coalescing: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const mutants = [
  ['main', 'const parentAutoResumeEpochs = new Map<string, ParentAutoResumeEpoch>();', 'const parentAutoResumeEpochs = new Map<string, ParentAutoResumeEpochBROKEN>();'],
  ['main', "if (incoming.mode === 'coalesce') return current;", "if (incoming.mode === 'coalesce') return incoming;"],
  ['main', 'if (queued && !policy.suppressAutoResume) scheduleParentAutoResume(job.parentSessionId);', 'if (queued && !policy.suppressAutoResume) maybeAutoResumeSession(job.parentSessionId);'],
  ['main', 'const joinsExistingWakeEpoch = parentAutoResumeEpochs.has(sid)', 'const joinsExistingWakeEpoch = false && parentAutoResumeEpochs.has(sid)'],
  ['main', "scheduleParentAutoResume(sid, { delayMs: delay, mode: 'backoff' });", 'void delay;'],
  ['app', 'removeIds.add(continuationWakeMarkerId(message.id));', 'removeIds.add(message.id);'],
  ['app', 'messages: candidate.messages.filter(\n              (message) => message.id !== continuationWakeMarkerId(messageId),\n            ),', 'messages: candidate.messages,'],
  ['app', 'clearSupersededContinuationFailures(sessionId, requestId);', 'void requestId;'],
  ['app', 'reconcileContinuationAttemptError(sessionId, requestId, message);', 'void message;'],
  ['pkg', '"check:parent-wake-coalescing"', '"check:parent-wake-coalescing-removed"'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutant target missing: ${file}:${from}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error(`removal mutant survived: ${file}:${from}`);
}

console.log('parent wake coalescing contract OK');
