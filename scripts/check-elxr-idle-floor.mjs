                                                                                       
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
let failures = 0;
const fail = (message) => { console.error('check-elxr-idle-floor: FAIL - ' + message); failures++; };

const max = main.match(/const ELXR_MAX_IDLE_CONTINUES\s*=\s*(\d+)/);
if (!max || Number(max[1]) > 2) fail('ELXR_MAX_IDLE_CONTINUES must be at most 2');

const reSrc = main.match(/const ELXR_IDLE_CONCLUSION_RE = (\/[\s\S]+?\/i);/);
if (!reSrc) {
  fail('could not extract ELXR idle conclusion regex');
} else {
  const idle = (0, eval)(reSrc[1]);
  const phrases = [
    'No agents running.',
    'No agents are running.',
    'Nothing running.',
    'Nothing is running.',
    'Nothing to submit.',
    'Nothing actionable.',
    'Nothing to do.',
    'No worker is active.',
    'No workers remain.',
    'Not spawning.',
    'Waiting on you.',
    'Waiting on responses.',
    'Nothing until I hear back.',
    'Blocked on the operator response.',
  ];
  for (const phrase of phrases) {
    idle.lastIndex = 0;
    if (!idle.test(phrase)) fail('idle regex must match: ' + phrase);
  }
}

const idleStart = main.indexOf('if (!notes.length)');
const idleEnd = main.indexOf('const meta = readSessionMeta(sid)', idleStart);
const idlePath = main.slice(idleStart, idleEnd);
if (!/if \(n > ELXR_MAX_IDLE_CONTINUES\)/.test(idlePath)) fail('no-result branch must enforce the idle continuation floor');
if (!/\} else \{\s*elxrIdleContinues\.delete\(sid\);/.test(idlePath)) fail('notes-present branch must reset elxrIdleContinues');
if (!/if \(hasFreshResumableDurableResults\(sid\)\) clearElxrResting\(sid\);/.test(idlePath)) fail('resumable worker result must still clear resting');
if (!/if \(elxrResting\.has\(sid\) && hasFreshResumableDurableResults\(sid\)\) clearElxrResting\(sid\);/.test(main)) fail('top-level fresh-result wake trigger must stay intact');
if (!/if \(operatorHaltedSessions\.has\(sid\)\) return;/.test(main)) fail('operator Stop must still win');

const keepGateStart = main.indexOf("const concludesIdle = elxrConcludesIdle(lastAssistantText || '');");
const keepGate = main.slice(keepGateStart, keepGateStart + 1200);
if (keepGateStart < 0) {
  fail('could not find the ELXR turn-end keep-working gate');
} else {
  if (!/const activeWorkerCount = \[\.\.\.subagentJobs\.values\(\)\]\.filter\([\s\S]*?parentSessionId === keepSid[\s\S]*?status === 'running'[\s\S]*?\)\.length;/.test(keepGate)) {
    fail('keep-working gate must count active child workers for the session');
  }
  if (!/const stateIdle = activeWorkerCount === 0 && !hasFreshResumableDurableResults\(keepSid\);/.test(keepGate)) {
    fail('keep-working gate must derive stateIdle from zero workers and no resumable result');
  }
  if (!/if \(stateIdle\) \{\s*elxrResting\.add\(keepSid\);/.test(keepGate)) {
    fail('stateIdle must feed the resting branch');
  }
}

if (failures) process.exit(1);
console.log('check-elxr-idle-floor: OK');
