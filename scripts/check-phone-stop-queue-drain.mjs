                                                                                
                                                                                  
import { build } from 'esbuild';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const app = read('src/App.tsx');
const chat = read('src/components/ChatPane.tsx');
const queue = read('src/lib/queueDrain.ts');
const fail = (message) => { console.error(`check-phone-stop-queue-drain: FAIL - ${message}`); process.exit(1); };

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

const tmp = mkdtempSync(path.join(tmpdir(), 'apex-stop-receipt-'));
try {
  const source = `
    type PendingSteer = { text: string; assistantMessageId?: string; mode?: 'note' | 'redirect' };
    type LiveCancelReceipt = { stopped: boolean; unconsumed: string[] };
    const pendingSteers = new Map<string, PendingSteer[]>();
    const activeLoops = new Set<string>();
    const closedSteerRequests = new Set<string>();
    const activeStreams = new Map<string, AbortController>();
    ${functionSource(main, 'takePendingSteersForCancel')}
    ${functionSource(main, 'retireSteerAcceptance')}
    ${functionSource(main, 'cancelLiveRequest')}
    ${functionSource(main, 'enqueueSteer')}
    ${functionSource(queue, 'mergeUnconsumedSteers')}
    export { pendingSteers, activeLoops, closedSteerRequests, activeStreams, takePendingSteersForCancel, cancelLiveRequest, enqueueSteer, mergeUnconsumedSteers };
  `;
  const entry = path.join(tmp, 'harness.ts');
  const out = path.join(tmp, 'harness.mjs');
  writeFileSync(entry, source);
  await build({ entryPoints: [entry], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const H = await import(pathToFileURL(out).href);

  H.pendingSteers.set('live', [
    { text: 'still pending one', assistantMessageId: 'a1' },
    { text: 'still pending two', assistantMessageId: 'a2' },
  ]);
  H.pendingSteers.set('other', [{ text: 'untouched' }]);
  const first = H.takePendingSteersForCancel('live');
  if (JSON.stringify(first) !== JSON.stringify(['still pending one', 'still pending two'])) fail('cancel receipt must contain every still-pending steer in order');
  if (H.pendingSteers.has('live')) fail('taking a cancel receipt must atomically clear that request');
  if (H.takePendingSteersForCancel('live').length !== 0) fail('a second take must be empty (no duplicate delivery)');
  if (H.pendingSteers.get('other')?.[0]?.text !== 'untouched') fail('taking one request must not touch another request');
  const merged = H.mergeUnconsumedSteers(['already queued'], first);
  if (JSON.stringify(merged) !== JSON.stringify(['already queued', 'still pending one', 'still pending two'])) fail('renderer merge must preserve queue + receipt order');

                                                                               
                                                                                
                             
  const controller = new AbortController();
  H.activeStreams.set('race', controller);
  H.activeLoops.add('race');
  if (!H.enqueueSteer('race', 'accepted before stop')) fail('live pre-cancel steer must be accepted');
  const raceReceipt = H.cancelLiveRequest('race');
  if (!raceReceipt.stopped || JSON.stringify(raceReceipt.unconsumed) !== JSON.stringify(['accepted before stop'])) fail('Cancel must atomically retire acceptance and return the pending batch once');
  if (!controller.signal.aborted) fail('Cancel must abort the physical stream after taking the receipt');
  if (H.enqueueSteer('race', 'tail after receipt')) fail('a post-cancel tail steer must be rejected, never accepted into torn-down listeners');
  if (H.cancelLiveRequest('race').unconsumed.length !== 0) fail('a repeated Cancel must not duplicate the consumed receipt');
  if (!H.closedSteerRequests.has('race')) fail('the explicit closing gate must remain set until common unwind cleanup');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

                                                                                
                                                                               
                                                                           
                                                                               
if (!/case 'session\.stop':[\s\S]{0,1000}?await\s+this\.deps\.stopSession\(sid\)/.test(portal)) fail('phone session.stop must call the desktop stopSession dependency');
if (!/ipcMain\.handle\('claude:cancel'[\s\S]{0,500}?cancelLiveRequest\(requestId\)/.test(main)) fail('desktop claude:cancel must use the atomic cancel receipt helper');
if (!/closedSteerRequests\.has\(requestId\)[\s\S]{0,100}?request_closing/.test(main)) fail('steer IPC must reject after the explicit terminal gate closes');
if (!/steerActiveTurn\([\s\S]{0,700}?closedSteerRequests\.has\(active\.requestId\)[\s\S]{0,2600}?closedSteerRequests\.has\(active\.requestId\)/.test(main)) fail('Codex native steer must check the closing gate both before and after its async acknowledgement');
if (/ipcMain\.handle\('claude:cancel'[\s\S]{0,300}?pendingSteers\.delete\(requestId\)[\s\S]{0,200}?\.abort\(\)/.test(main)) fail('desktop cancel must not delete pending steers before taking its receipt');
const phoneStop = main.slice(main.indexOf('stopSession: async (sessionId: string)'), main.indexOf('newSession: async', main.indexOf('stopSession: async (sessionId: string)')));
if (!phoneStop.includes('cancelLiveRequest(requestId)') || !phoneStop.includes("portalRendererRequest('stopSession'") || !phoneStop.includes('unconsumed: cancelReceipt.unconsumed')) fail('phone stop must pass the atomic main cancel receipt to the renderer');
const appStop = app.slice(app.indexOf("kind === 'stopSession'"), app.indexOf("kind === 'newSession'", app.indexOf("kind === 'stopSession'")));
const appQueueAt = appStop.indexOf('queueDrain.queueUnconsumedSteers(sid, reqId');
const appCleanupAt = appStop.indexOf('streamManager.stop(sid)');
const appDrainAt = appStop.indexOf('queueDrain.notifyTurnEnded(sid)');
if (!(appQueueAt >= 0 && appCleanupAt > appQueueAt && appDrainAt > appCleanupAt)) fail('phone stop must queue the receipt before removing listeners and draining');
if (!/cancelStreamPreservingSteers[\s\S]{0,700}?window\.api\.claude\.cancel\(reqId\)[\s\S]{0,500}?queueDrain\.queueUnconsumedSteers[\s\S]{0,500}?streamManager\.stop\(sid\)/.test(chat)) fail('desktop stop/supersede must take+queue the receipt before listener cleanup');
const stallCancel = chat.slice(chat.indexOf('function runSemanticWatchdog()'), chat.indexOf('// Adaptive chunk coalescer.'));
if (!stallCancel.includes('window.api.claude.cancel(reqId).then((receipt)') || !stallCancel.includes('queueDrain.queueUnconsumedSteers(sId, reqId, receipt.unconsumed)')) fail('semantic stall cancellation must preserve the direct receipt while terminal cleanup runs');
if (!/reconcileStaleActiveHandle[\s\S]{0,1400}?claude\.cancel\(reqId\)\.then\(\(receipt\)[\s\S]{0,500}?queueUnconsumedSteers\(sessionId, reqId, receipt\.unconsumed\)/.test(queue)) fail('stale-handle cancellation must preserve its direct receipt too');
const steerListener = chat.slice(chat.indexOf('onSteer(reqId'), chat.indexOf('onToolUse(reqId', chat.indexOf('onSteer(reqId')));
if (!steerListener.includes('queueDrain.queueUnconsumedSteers(sId, reqId, info.unconsumed')) fail('natural terminal steer handback must share the idempotent queue receipt path');

console.log('check-phone-stop-queue-drain: OK (behavioral cancel receipt + phone/desktop wiring)');
