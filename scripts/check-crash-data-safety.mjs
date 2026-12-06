                                                                                 
                       
                                                                                
                                                                              
                                                                                    
                                                                                
                                                                                 
                                                                                    
                                                  
                                                                                                          
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const client = readFileSync(path.join(root, 'electron/sessionStoreClient.ts'), 'utf8').replace(/\r\n/g, '\n');
const crashRecorderPath = path.join(root, 'electron/crashRecorder.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                   
need(!/appendSwitch\('ignore-gpu-blocklist'\)/.test(main), 'ignore-gpu-blocklist must be GONE — it forced GPU past Chromium\'s crash-prone-driver blocklist and TDR-crashed the renderer');
need(/app\.disableHardwareAcceleration\(\)/.test(main), 'the app must disable hardware acceleration when the GPU is unstable');
need(/gpu-health\.json/.test(main), 'GPU crash health must be persisted (gpu-health.json) to drive the adaptive disable');
need(/ghForced \|\| ghRecent\.length >= 3/.test(main), 'boot must disable GPU when forced OR 3+ render crashes landed in 24h');
need(/function recordGpuCrash\(\)/.test(main), 'a recordGpuCrash helper must persist render crashes toward the adaptive disable');
need(/if \(details\.reason === 'crashed'\) recordGpuCrash\(\);/.test(main), 'the render-process-gone handler must feed genuine crashes into the GPU-health counter');

                                            
need(/byteSize\(id: string\): Promise<number>/.test(client), 'sessionStoreClient must expose Promise-based byteSize for the awaited truncation guard');
need(
  /const onDiskBytes = await sessionStoreClient\.byteSize\(id\);[\s\S]{0,160}if \(msgs\.length === 0 && onDiskBytes > 0 && !ws\) \{[\s\S]{0,160}continue;/.test(main),
  'store:set must REFUSE an empty write over a populated session JSONL (never let a crash-relaunch zero history)',
);

                                                                                
need(existsSync(crashRecorderPath), 'electron/crashRecorder.ts must provide an executable crash logger');
const recordCrashBlock = (main.match(/function recordCrash\(kind: string, detail: string\): void \{[\s\S]{0,500}?\n\}/) || [''])[0];
need(/crashRecorder\.record\(kind, detail\)/.test(recordCrashBlock), 'recordCrash must delegate to the guarded crash recorder');
need(!/console\.error/.test(recordCrashBlock), 'recordCrash must never call raw console.error');
need(/guardDiagnosticStream\(process\.stdout/.test(main), 'stdout must have a broken-pipe guard before runtime logging');

async function loadRecorder(entry, outfile) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

class ControlledBrokenStream extends EventEmitter {
  writes = [];
  unhandled = [];
  write(value) {
    this.writes.push(String(value));
    queueMicrotask(() => {
      const error = Object.assign(new Error('broken pipe'), { code: 'EPIPE' });
      if (this.listenerCount('error')) this.emit('error', error);
      else this.unhandled.push(error);
    });
    return true;
  }
}

async function exerciseCrashRecorder(mod, scratch) {
  const stream = new ControlledBrokenStream();
  const logFile = path.join(scratch, 'crash.log');
  let reports = 0;
  let recorder;
  recorder = mod.createCrashRecorder({
    logFile,
    diagnosticStream: stream,
    reportAppError: () => {
      reports += 1;
      recorder.record('nested', 'must not recurse');
    },
  });
  assert.equal(recorder.record('uncaughtException', 'first failure'), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stream.unhandled.length, 0, 'EPIPE escaped the diagnostic stream guard');
  assert.equal(stream.writes.length, 1, 'first crash did not make exactly one diagnostic write');
  assert.equal(reports, 1, 'app error projection was not called exactly once');
  assert.equal(readFileSync(logFile, 'utf8').trim().split(/\r?\n/).length, 1, 'reentrant reporter duplicated the crash file row');
  assert.equal(recorder.record('unhandledRejection', 'second failure'), true);
  assert.equal(stream.writes.length, 1, 'latched EPIPE allowed another diagnostic write');
  assert.equal(readFileSync(logFile, 'utf8').trim().split(/\r?\n/).length, 2, 'later crash was not preserved in the file');
  return stream;
}

if (existsSync(crashRecorderPath)) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'apex-crash-recorder-'));
  try {
    const recorder = await loadRecorder(crashRecorderPath, path.join(scratch, 'crash-recorder.mjs'));
    await exerciseCrashRecorder(recorder, path.join(scratch, 'live'));

    const source = readFileSync(crashRecorderPath, 'utf8');
    const anchor = "stream.on('error', handleStreamError);";
    need(source.includes(anchor), 'crash recorder mutation anchor is missing');
    if (source.includes(anchor)) {
      const mutantEntry = path.join(scratch, 'crash-recorder-mutant.ts');
      writeFileSync(mutantEntry, source.replace(anchor, '/* mutant: no asynchronous stream error guard */'));
      const mutant = await loadRecorder(mutantEntry, path.join(scratch, 'crash-recorder-mutant.mjs'));
      let mutantFailed = false;
      try {
        const mutantScratch = path.join(scratch, 'mutant');
        const stream = await exerciseCrashRecorder(mutant, mutantScratch);
        mutantFailed = stream.unhandled.length > 0;
      } catch {
        mutantFailed = true;
      }
      need(mutantFailed, 'mutation escaped guard: removing the asynchronous EPIPE listener still passed');
    }
  } catch (error) {
    need(false, `crash recorder executable contract failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (fails.length) {
  console.error('check-crash-data-safety: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-crash-data-safety: OK');
