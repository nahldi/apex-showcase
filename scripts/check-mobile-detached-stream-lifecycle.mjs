import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(path.join(root, '.apex-mobile-stream-test-'));
const outfile = path.join(temp, 'mobileServer.mjs');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const boundedFetch = (url, init = {}) => globalThis.fetch(url, {
  ...init,
  signal: AbortSignal.timeout(10000),
});

let handle = null;
try {
  const source = readFileSync(path.join(root, 'electron/mobileServer.ts'), 'utf8').replace(/\r\n/g, '\n');
  need(/const STREAM_ATTACH_TTL_MS = \d[\d_]*/.test(source), 'unattached active streams need an expiry');
  need(/const COMPLETED_STREAM_TTL_MS = \d[\d_]*/.test(source), 'completed stream delivery cache needs an expiry');
  need(/streams\.size \+ completedStreams\.size >= MAX_MANAGED_STREAMS/.test(source),
    'active and completed maps need one shared count cap');
  need(/sub\.bufferBytes \+ event\.bytes > MAX_PREATTACH_BYTES/.test(source),
    'each unattached or completed delivery buffer needs a byte cap');
  need(/sub\.attachTimer = setTimeout\([\s\S]*?removeActiveStream\(streamId, current, \{ cancel: true \}\)/.test(source),
    'unattached TTL must delete state and cancel backend work');

  await build({
    entryPoints: [path.join(root, 'electron/mobileServer.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const { startMobileServer } = await import(pathToFileURL(outfile).href);
  let sequence = 0;
  const callbacks = new Map();
  const cancelled = [];

  handle = await startMobileServer({
    port: 0,
    bindHost: '127.0.0.1',
    listSessions: () => [],
    startStream: (prompt, _opts, cb) => {
      const id = `test-${++sequence}`;
      if (prompt === 'sync') {
        cb('chunk', 'early chunk');
        cb('done', null);
      } else if (prompt === 'oversize') {
        cb('chunk', 'x'.repeat(1024 * 1024));
      } else if (prompt === 'buffer-overflow') {
        for (let i = 0; i < 300; i++) cb('chunk', `part ${i}`);
      } else {
        callbacks.set(id, cb);
      }
      return id;
    },
    cancelStream: (id) => { cancelled.push(id); },
  });

  const base = `http://127.0.0.1:${handle.port}`;
  const headers = { Authorization: `Bearer ${handle.pairingToken}` };
  const prompt = async (text) => {
    const response = await boundedFetch(`${base}/mobile/api/prompt`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: text }),
    });
    const body = await response.json();
    need(response.ok, `prompt ${text} should succeed, got ${response.status}`);
    return body.streamId;
  };
  const stream = (id) => boundedFetch(`${base}/mobile/api/stream/${id}`, { headers });

  const syncId = await prompt('sync');
  const syncResponse = await stream(syncId);
  const syncText = await syncResponse.text();
  need(syncResponse.status === 200, 'synchronous completion should remain attachable');
  need(syncText.includes('event: chunk') && syncText.includes('data: early chunk'), 'synchronous first chunk must not be lost');
  need(syncText.includes('event: done'), 'synchronous done event must not be lost');
  need((await stream(syncId)).status === 404, 'completed stream must be deleted after one delivery');

  const liveId = await prompt('live');
  const liveResponse = await stream(liveId);
  callbacks.get(liveId)('chunk', 'attached chunk');
  callbacks.get(liveId)('done', null);
  const liveText = await liveResponse.text();
  need(liveText.includes('attached chunk') && liveText.includes('event: done'), 'attached stream should deliver and finish');
  need((await stream(liveId)).status === 404, 'attached done must delete active state');

  const cancelId = await prompt('cancel');
  const cancelResponse = await boundedFetch(`${base}/mobile/api/cancel`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ streamId: cancelId }),
  });
  const cancelBody = await cancelResponse.json();
  need(cancelBody.ok === true && cancelBody.cancelled === true, 'cancel endpoint should report managed cancellation');
  need(cancelled.includes(cancelId), 'cancel endpoint must abort backend work');
  need((await stream(cancelId)).status === 404, 'cancel endpoint must delete unattached state');

  const oversizeId = await prompt('oversize');
  const oversizeResponse = await stream(oversizeId);
  const oversizeText = await oversizeResponse.text();
  need(oversizeText.includes('event: error') && oversizeText.includes('size limit'), 'oversize early event should become a bounded terminal error');
  need(cancelled.includes(oversizeId), 'oversize early event must abort backend work');

  const overflowId = await prompt('buffer-overflow');
  const overflowResponse = await stream(overflowId);
  const overflowText = await overflowResponse.text();
  need(overflowText.includes('event: error') && overflowText.includes('size limit'), 'early event-count overflow should become a bounded terminal error');
  need(cancelled.includes(overflowId), 'early event-count overflow must abort backend work');

  const revokedId = await prompt('revoke');
  need(handle.terminateStreamsForToken(handle.pairingToken) === 1, 'token revocation should delete its active stream');
  need(cancelled.includes(revokedId), 'token revocation must abort backend work');
  need((await stream(revokedId)).status === 404, 'revoked stream state must no longer be retrievable');

  await handle.close();
  handle = null;

  const closeCancelled = [];
  handle = await startMobileServer({
    port: 0,
    bindHost: '127.0.0.1',
    listSessions: () => [],
    startStream: () => 'close-active',
    cancelStream: (id) => { closeCancelled.push(id); },
  });
  const closeBase = `http://127.0.0.1:${handle.port}`;
  const closeHeaders = { Authorization: `Bearer ${handle.pairingToken}`, 'Content-Type': 'application/json' };
  const closePrompt = await boundedFetch(`${closeBase}/mobile/api/prompt`, {
    method: 'POST',
    headers: closeHeaders,
    body: JSON.stringify({ prompt: 'hold until close' }),
  });
  need(closePrompt.ok, 'close test prompt should start');
  const closeStream = await boundedFetch(`${closeBase}/mobile/api/stream/close-active`, {
    headers: { Authorization: `Bearer ${handle.pairingToken}` },
  });
  await handle.close();
  handle = null;
  need(closeCancelled.includes('close-active'), 'server close must cancel every active detached stream');
  need((await closeStream.text()).includes('server stopping'), 'server close should terminate an attached phone response cleanly');
} catch (error) {
  failures.push(error instanceof Error ? (error.stack || error.message) : String(error));
} finally {
  if (handle) {
    try { await handle.close(); } catch {}
  }
  rmSync(temp, { recursive: true, force: true });
}

if (failures.length) {
  console.error('check-mobile-detached-stream-lifecycle: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-mobile-detached-stream-lifecycle: OK');
