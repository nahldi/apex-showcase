#!/usr/bin/env node
                                                                                      
  
                                                                                 
                                                                                
                                                                            
                                                                                  
                                                                           
                                                                                   
  
                                                                              
                                                            

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAXIMUM_ALLOWED_GUARD_DRIFT, validateGuardFloor } from './lib/guard-floor.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const runnerPath = join(root, 'scripts', '_run-all-guards.mjs');
const source = readFileSync(runnerPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
                                                                             
                                            
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
expect(/child\.once\('close', \(code, signal\) => resolve\(\{ code, signal \}\)\)/.test(source),
  'runner captures the close SIGNAL, not just the exit code');
expect(/finish\(error \|\| signal \|\| timedOut \|\| aborting \|\| !normalExit \? 1 : code\)/.test(source),
  'a signal-terminated or abnormally-exited guard is scored as failure');
expect(!/finish\([^)]*\(code \|\| 0\)\)/.test(source),
  'runner no longer coerces a null exit code to success');
expect(/const normalExit = !signal && typeof code === 'number';/.test(source),
  'runner requires a numeric exit status for success');

                                                                               
                                                                               
                                                                              
                                                              
expect(/guard-floor\.json/.test(source), 'runner reads a committed guard floor from outside the derived list');
expect(/validateGuardFloor\(\{ registeredCount: ks\.length, floor: committedGuardFloor \}\)/.test(source), 'runner validates floor shrinkage and upward drift before child launch');
expect(/Refusing to report success/.test(source), 'runner fails closed when the floor itself is unreadable or invalid');
{
  const floorRaw = readFileSync(join(root, 'scripts', 'guard-floor.json'), 'utf8');
  const floor = JSON.parse(floorRaw);
  const registered = Object.keys(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts)
    .filter((k) => k.startsWith('check:')).length;
  expect(Number.isInteger(floor.minimumGuards) && floor.minimumGuards > 0,
    'the committed guard floor is a positive integer');
  expect(registered >= floor.minimumGuards,
    `the real registered count (${registered}) is at or above the committed floor (${floor.minimumGuards})`);
  expect(Number.isInteger(floor.maximumGuardDrift) && floor.maximumGuardDrift >= 0 && floor.maximumGuardDrift <= MAXIMUM_ALLOWED_GUARD_DRIFT,
    `the allowed floor drift (${floor.maximumGuardDrift}) is bounded by ${MAXIMUM_ALLOWED_GUARD_DRIFT}`);
  expect(/^[0-9a-f]{64}$/.test(String(floor.executionPolicyDigest || '')),
    'the independent floor pins the complete guard execution policy');
  expect(registered - floor.minimumGuards <= floor.maximumGuardDrift,
    `the floor (${floor.minimumGuards}) tracks the real count (${registered}) closely enough to protect it`,
    `the floor (${floor.minimumGuards}) trails the real count (${registered}) by more than ${floor.maximumGuardDrift}; raise it or it protects nothing`);
  expect(!validateGuardFloor({ registeredCount: registered + floor.maximumGuardDrift + 1, floor }).ok,
    'the root validator rejects excessive upward drift before any guard can start');
  expect(!validateGuardFloor({ registeredCount: floor.minimumGuards - 1, floor }).ok,
    'the root validator rejects a shrunken inventory before any guard can start');
}

                                                                               
                                                                              
                                                  
const tmp = mkdtempSync(join(tmpdir(), 'apex-guard-integrity-'));
try {
                                                                              
                                                                            
                                                                            
                                                      
  const victim = join(tmp, 'killed-guard.mjs');
  writeFileSync(victim, [
    "// Prints a PASS-looking line, then waits to be killed WITHOUT asserting anything.",
    "console.log('pretending to pass');",
    "setInterval(() => {}, 1000);",
    '',
  ].join('\n'), 'utf8');

  const result = await new Promise((resolve) => {
    const child = spawn(process.execPath, [victim], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += String(d); });
    child.stderr.on('data', (d) => { out += String(d); });
    child.once('error', (error) => resolve({ error }));
    child.once('close', (code, signal) => resolve({ code, signal, out }));
    setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 400);
  });

                                                                  
  const buggyScore = result.error || result.timedOut ? 1 : (result.code || 0);
  const fixedNormalExit = !result.signal && typeof result.code === 'number';
  const fixedScore = result.error || result.signal || !fixedNormalExit ? 1 : result.code;

  if (result.signal || result.code !== 0) {
    expect(fixedScore !== 0, `fixed scoring fails a signal-killed guard (signal=${String(result.signal)} code=${String(result.code)})`);
                                                                                
                                                                             
                                                                         
                                                             
    if (result.signal) {
      expect(buggyScore === 0, 'the ORIGINAL scoring would have passed this signal-killed guard (bug reproduced)');
    } else {
      ok(`platform reported code=${String(result.code)} with no signal; signal path asserted structurally above`);
    }
  } else {
    expect(false, 'the victim guard exited 0, so this test proved nothing');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-guard-runner-integrity: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-guard-runner-integrity: PASS (${relative(root, runnerPath)})`);
