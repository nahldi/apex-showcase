                                                                                       
                                                                                  
                                                                                           
                                                                                         
                                                                               
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const worker = rd('electron/streamWorker.ts');
const client = rd('electron/streamWorkerClient.ts');
const main = rd('electron/main.ts');
const vite = rd('vite.config.ts');
const settings = rd('src/components/SettingsPage.tsx');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                     
need(/process as unknown as \{ parentPort/.test(worker), 'worker must use process.parentPort (utilityProcess)');
need(/const r = await fetch\(url, \{ method: 'POST', headers, body, signal: ac\.signal \}\)/.test(worker), 'worker must fetch the request');
need(/post\(\{ t: 'head', id, ok: r\.ok, status: r\.status/.test(worker), 'worker must post the head (ok/status/headers)');
need(/post\(\{ t: 'bytes', id, chunk: new Uint8Array\(value\) \}\)/.test(worker), 'worker must stream raw bytes back');
need(/msg\.t === 'cancel'/.test(worker), 'worker must handle cancel (abort)');
need(/post\(\{ t: 'cancelled', id, started \}\)/.test(worker), 'worker must acknowledge cancellation after fetch settles');
need(/finally \{[\s\S]*?controllers\.delete\(id\);[\s\S]*?post\(\{ t: 'cancelled'/.test(worker),
  'cancellation acknowledgement must come from the fetch terminal path');

                                                      
need(/export const WORKER_UNAVAILABLE/.test(client), 'client must export WORKER_UNAVAILABLE');
need(/class WorkerResponse/.test(client), 'client must build a WorkerResponse');
need(/getReader: \(\) => \(\{[\s\S]*?read: \(\)/.test(client), 'WorkerResponse.body.getReader().read must exist');
need(/async text\(\): Promise<string> \{[\s\S]*?if \(!this\.ended\) await new Promise/.test(client),
  'text() must AWAIT the terminal signal before returning the error body');
need(/reject\(new Error\(WORKER_UNAVAILABLE\)\)/.test(client), 'workerFetch must reject WORKER_UNAVAILABLE when the worker cannot fork/head');
need(/headTimer = setTimeout/.test(client), 'workerFetch must time out a missing head (fall back cleanly)');
need(/beginCancel\('head-timeout'\)/.test(client), 'missing head must begin cancellation instead of immediately falling back');
need(/msg\.t === 'cancelled'[\s\S]*?finishCancel\(\)/.test(client), 'client must await the worker cancellation acknowledgement');
need(/removeEventListener\('abort', onAbort\)/.test(client), 'client must remove the abort listener on every terminal path');
need(/WORKER_CANCEL_TIMEOUT/.test(client), 'failed cancellation barrier must not permit inline fallback');

                                                                                                    
need(/import \{ configureStreamWorker, workerFetch, disposeStreamWorker, WORKER_UNAVAILABLE \} from '\.\/streamWorkerClient\.js'/.test(main), 'main must import the stream-worker client');
need(/utilityProcess,/.test(main), 'main must import utilityProcess from electron');
need(/configureStreamWorker\(/.test(main) && /streamWorker\.mjs'/.test(main), 'main must configure the worker with the built module path');
need(/let streamWorkerFlag = readJson<\{ agentStreamWorker\?: boolean \}>\(settingsFile, \{\}\)\.agentStreamWorker === true;/.test(main),
  'the stream-worker flag must default OFF (=== true)');
need(/if \(streamWorkerEnabled\(\)\) \{[\s\S]*?workerFetch\(reqUrl, headers[\s\S]*?WORKER_UNAVAILABLE[\s\S]*?fetch\(reqUrl/.test(main),
  'fetchWithRetry must use the worker when enabled + fall back to inline fetch on WORKER_UNAVAILABLE');
need(/refreshStreamWorkerFlag\(\)/.test(main), 'settings:set must refresh the cached flag when agentStreamWorker changes');
need(/disposeStreamWorker\(\)/.test(main), 'before-quit must dispose the stream worker');

                                                       
need(/entry: 'electron\/streamWorker\.ts'/.test(vite) && /streamWorker\.mjs'/.test(vite), 'vite must build electron/streamWorker.ts -> dist-electron/streamWorker.mjs');

                   
need(/label="Stream responses in a worker process"/.test(settings) && /agentStreamWorker: v/.test(settings), 'Settings must expose the stream-worker toggle');

if (fails.length) {
  console.error('check-stream-worker: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-stream-worker: OK');
