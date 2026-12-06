#!/usr/bin/env node
                                                                              
                                                                               
                                                                            
                                                            
                                 
  
                                                                          
                                                                
                                                               
                                                                           
                                                                            
                                             

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-error-log-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function load(rel) {
  const outfile = join(tmp, rel.replace(/[\\/]/g, '_') + '.mjs');
  await build({
    entryPoints: [join(root, rel)],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const { recordAppError, readAppErrors, clearAppErrors, setErrorLogDir } =
    await load('electron/errorLog.ts');

                                                                     
  const dirA = join(tmp, 'logA');
  recordAppError({ kind: 'tool-failure', tool: 'bash', sessionId: 's1', message: 'exit 1' }, { dir: dirA });
  recordAppError({ kind: 'stream-error', provider: 'xai', message: 'x'.repeat(5000), detail: 'y'.repeat(20000) }, { dir: dirA });
  recordAppError({ kind: 'subagent-failure', message: 'worker died', ts: 1234567890 }, { dir: dirA });
  const got = readAppErrors(200, { dir: dirA });
  got.length === 3 && got.every((e) => typeof e.ts === 'number')
    && got[0].kind === 'tool-failure' && got[2].kind === 'subagent-failure' && got[2].ts === 1234567890
    ? ok('EL-01 3 entries recorded + read back chronological (newest last), ts set')
    : fail('EL-01 read-back wrong: ' + JSON.stringify(got.map((e) => [e.kind, e.ts])));
  got[1] && got[1].message.length <= 2100 && got[1].detail.length <= 8100
    ? ok('EL-01b message/detail truncated to caps (2000/8000)')
    : fail('EL-01b caps not applied: msg=' + got[1]?.message.length + ' detail=' + got[1]?.detail?.length);
  readAppErrors(2, { dir: dirA }).length === 2 && readAppErrors(2, { dir: dirA })[1].kind === 'subagent-failure'
    ? ok('EL-01c limit keeps the NEWEST entries')
    : fail('EL-01c limit did not keep the newest entries');

                                               
  appendFileSync(join(dirA, 'error-log.jsonl'), 'this is {not json\n', 'utf8');
  recordAppError({ kind: 'after-garbage', message: 'still fine' }, { dir: dirA });
  let survived;
  try { survived = readAppErrors(200, { dir: dirA }); } catch (e) { survived = null; fail('EL-02 readAppErrors threw: ' + e.message); }
  if (survived) {
    survived.length === 4 && survived[3].kind === 'after-garbage'
      ? ok('EL-02 malformed line skipped; valid entries before/after survive')
      : fail('EL-02 wrong survivor set: ' + JSON.stringify(survived.map((e) => e.kind)));
  }

                                                                                     
  const notADir = join(tmp, 'blocker');
  appendFileSync(notADir, 'i am a file, not a directory', 'utf8');
  let threw = false;
  try { recordAppError({ kind: 'x', message: 'y' }, { dir: join(notADir, 'sub') }); } catch { threw = true; }
                                                              
  try { setErrorLogDir(join(notADir, 'sub2')); recordAppError({ kind: 'x', message: 'y' }); } catch { threw = true; }
  !threw ? ok('EL-03 recordAppError never throws on an unwritable dir (opts.dir AND module dir)')
         : fail('EL-03 recordAppError threw into the caller');
  readAppErrors(10, { dir: join(notADir, 'sub') }).length === 0
    ? ok('EL-03b readAppErrors returns [] on a missing file, no throw')
    : fail('EL-03b readAppErrors did not return [] for missing file');

                                                                             
  const dirB = join(tmp, 'logB');
  mkdirSync(dirB, { recursive: true });
  const fpB = join(dirB, 'error-log.jsonl');
                                                                              
  let seed = '';
  for (let i = 0; i < 1200; i++) seed += JSON.stringify({ ts: i, kind: 'seed', message: 'e' + i }) + '\n';
  appendFileSync(fpB, seed, 'utf8');
  recordAppError({ kind: 'trigger', message: 'rotate now' }, { dir: dirB });
  const lines = readFileSync(fpB, 'utf8').split('\n').filter((l) => l.trim());
  lines.length <= 501 && lines.length >= 400
    ? ok(`EL-04 rotation trimmed 1201 entries to ${lines.length} (bound ~500)`)
    : fail('EL-04 rotation bound wrong: ' + lines.length + ' lines');
  const after = readAppErrors(1000, { dir: dirB });
  after[after.length - 1].kind === 'trigger' && after[0].message === 'e' + (1200 - 500)
    ? ok('EL-04b rotation kept the NEWEST entries (oldest dropped)')
    : fail('EL-04b rotation kept wrong slice: first=' + JSON.stringify(after[0]) + ' last=' + JSON.stringify(after[after.length - 1]));

                                                         
  clearAppErrors({ dir: dirB });
  clearAppErrors({ dir: dirB });                                              
  readAppErrors(10, { dir: dirB }).length === 0
    ? ok('EL-05 clearAppErrors wipes the log (idempotent)')
    : fail('EL-05 clearAppErrors left entries behind');

  if (failures) { console.error(`\ncheck-error-log: ${failures} FAILED`); process.exit(1); }
  console.log('\ncheck-error-log: all checks passed');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
