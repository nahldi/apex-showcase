                                                                                      
                                                                             
import fs from 'node:fs';

const fail = (message) => {
  console.error(`check-procs-exited-reap: FAIL - ${message}`);
  process.exit(1);
};
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const main = fs.readFileSync('electron/main.ts', 'utf8');
const preload = fs.readFileSync('electron/preload.ts', 'utf8');
const activity = fs.readFileSync('src/components/ActivityPanel.tsx', 'utf8');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

function exitedSweepBlock(source) {
  const match = source.match(/\/\/ 0\) EXITED background process entries[\s\S]*?(?=\s*const akCfg = readProcsConfig\(\);)/);
  assert(match, 'the session-independent exited-process sweep must exist before idle/config reaping');
  return match[0];
}

function inspectMain(source) {
  assert(/interface BgProcess \{[^\n]*exitedAt\?: number;/.test(source), 'BgProcess must record exitedAt');
  assert(/const EXITED_REAP_MS = 120_000;/.test(source), 'EXITED_REAP_MS must be exactly 120_000ms');
  assert(
    /child\.on\('exit', \(code\) => \{[\s\S]{0,320}?bp\.exitCode = code \?\? -1;[\s\S]{0,120}?bp\.exitedAt = Date\.now\(\);[\s\S]{0,240}?broadcastProcsChanged\(\)/.test(source),
    'the child exit handler must stamp exitedAt and broadcast after exitCode',
  );

  const sweep = exitedSweepBlock(source);
  assert(/for \(const \[id, bp\] of bgProcesses\)/.test(sweep), 'exited sweep must iterate bgProcesses');
  assert(/if \(bp\.exitCode === null \|\| !bp\.exitedAt\) continue;/.test(sweep), 'exited sweep must explicitly preserve running and unstamped entries');
  assert(/if \(now - bp\.exitedAt <= EXITED_REAP_MS\) continue;/.test(sweep), 'exited sweep must preserve the two-minute grace window');
  assert(/bgProcesses\.delete\(id\);/.test(sweep), 'expired exited entries must be deleted');
  assert(/if \(exitedReaped\)[\s\S]{0,240}?broadcastProcsChanged\(\)/.test(sweep), 'a non-empty exited reap must broadcast the changed registry');
  assert(!/bp\.pinned/.test(sweep), 'pin must not exempt dead processes from exited reaping');
}

try {
  inspectMain(main);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

                                                                                    
for (const [label, mutate] of [
  ['exitedAt stamp', (source) => source.replace('bp.exitedAt = Date.now();', '')],
  ['reaper delete', (source) => {
    const sweep = exitedSweepBlock(source);
    return source.replace(sweep, sweep.replace('bgProcesses.delete(id);', ''));
  }],
]) {
  const mutated = mutate(main);
  if (mutated === main) fail(`mutation setup could not remove ${label}`);
  let rejected = false;
  try { inspectMain(mutated); } catch { rejected = true; }
  if (!rejected) fail(`mutation removing ${label} was not rejected`);
}

assert(
  /ipcMain\.handle\('procs:clearExited',[\s\S]{0,520}?if \(bp\.exitCode === null\) continue;[\s\S]{0,180}?bgProcesses\.delete\(id\);[\s\S]{0,260}?broadcastProcsChanged\(\);[\s\S]{0,160}?return \{ ok: true, cleared \};/.test(main),
  'procs:clearExited must delete only exited bg entries, broadcast, and return its cleared count',
);
assert(/clearExited: \(\) => ipcRenderer\.invoke\('procs:clearExited'\)/.test(preload), 'preload must bridge procs.clearExited');
assert(/const finishedProcs = rows\.filter\(\(r\) => r\.status === 'exited'\);/.test(activity), 'Activity must derive the finished-process count');
assert(/clearFinished[\s\S]{0,420}?\.clearExited\(\)[\s\S]{0,240}?refresh\(\)/.test(activity), 'Clear finished must invoke the IPC and refresh the list');
assert(/finishedProcs\.length > 0 \?[\s\S]{0,1200}?Clear finished/.test(activity), 'Clear finished control must render only when an exited row exists');
assert(/sectionHeader\(\s*'procs',\s*'Background processes',\s*runningProcs\.length,/.test(activity), 'the Background processes badge must show only the running count');
assert(/finishedProcs\.length\} finished/.test(activity), 'the header must separately label the finished count');
assert(pkg.scripts?.['check:procs-exited-reap'] === 'node scripts/check-procs-exited-reap.mjs', 'package.json must register check:procs-exited-reap');

                                                                                    
                                                                                        
const rawGrace = main.match(/const EXITED_REAP_MS = ([\d_]+);/)?.[1];
if (!rawGrace) fail('could not read EXITED_REAP_MS for behavior simulation');
const graceMs = Number(rawGrace.replaceAll('_', ''));
const now = 1_000_000;
const entries = new Map([
  ['old-exited', { exitCode: 0, exitedAt: now - graceMs - 1, pinned: false }],
  ['old-exited-pinned', { exitCode: 1, exitedAt: now - graceMs - 50, pinned: true }],
  ['recent-exited', { exitCode: 0, exitedAt: now - graceMs }],
  ['running', { exitCode: null, exitedAt: now - graceMs - 500, status: 'running' }],
  ['idle-running', { exitCode: null, exitedAt: undefined, status: 'idle' }],
]);
for (const [id, bp] of entries) {
  if (bp.exitCode === null || !bp.exitedAt) continue;
  if (now - bp.exitedAt <= graceMs) continue;
  entries.delete(id);
}
assert(!entries.has('old-exited'), 'simulation: old exited process must be reaped');
assert(!entries.has('old-exited-pinned'), 'simulation: pin must not retain a dead process');
assert(entries.has('recent-exited'), 'simulation: recent exited process must keep its grace window');
assert(entries.has('running'), 'simulation: running process must never be reaped by exited sweep');
assert(entries.has('idle-running'), 'simulation: idle/running process must never be reaped by exited sweep');

console.log('check-procs-exited-reap: PASS');
