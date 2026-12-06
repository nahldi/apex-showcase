                                                                                   
                                                                                       
                                                                                    
                                                                                   
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(path.join(root, 'mobile-portal/web/styles.css'), 'utf8').replace(/\r\n/g, '\n');
const portal = fs.readFileSync(path.join(root, 'electron/mobilePortal.ts'), 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const need = (c, m) => { if (!c) { console.error('FAIL:', m); fails++; } };

function inspectQueueContract(source) {
  const sendStart = source.indexOf('  send(t, payload = {}, withId = false) {');
  const queueStart = source.indexOf('  _queueOutbound(frame) {', sendStart);
  const flushStart = source.indexOf('  _flushOutbound() {', queueStart);
  const ackStart = source.indexOf('  ackOutbound(deliveryId) {', flushStart);
  const statusStart = source.indexOf('  setStatus(s) {', ackStart);
  const sendBody = source.slice(sendStart, queueStart);
  const queueBody = source.slice(queueStart, flushStart);
  const flushBody = source.slice(flushStart, ackStart);
  const ackBody = source.slice(ackStart, statusStart);
  const queueAt = sendBody.indexOf('if (durable && !this._queueOutbound(frame))');
  const wireAt = sendBody.indexOf('if (this.ws && this.ws.readyState === 1)');
  return {
    sections: sendStart >= 0 && queueStart > sendStart && flushStart > queueStart && ackStart > flushStart,
    queueFirst: queueAt >= 0 && wireAt > queueAt,
    frameCap: /const OUTBOUND_MAX_FRAMES = 96;/.test(source)
      && /this\._outbound\.length >= OUTBOUND_MAX_FRAMES/.test(queueBody),
    byteCaps: /const RELAY_MAX_FRAME_BYTES = 990 \* 1024;/.test(source)
      && /const OUTBOUND_MAX_BYTES = 24 \* 1024 \* 1024;/.test(source)
      && /relayFrameEncoder\.encode\(json\)\.length/.test(source)
      && /queuedBytes \+ encoded\.bytes > OUTBOUND_MAX_BYTES/.test(queueBody),
    noEviction: !/\._outbound\.(?:shift|pop|splice)\(/.test(queueBody),
    queueReencodes: /const encoded = encodeRelayFrame\(frame\);/.test(queueBody),
    flushReencodes: /const encoded = encodeRelayFrame\(frame\);/.test(flushBody)
      && /this\._putOnWire\(frame, this\.ws\)/.test(flushBody),
    correlatedAck: /String\(frame && frame\.id \|\| ''\) !== id/.test(ackBody)
      && /String\(frame && frame\.deliveryId \|\| ''\) !== id/.test(ackBody),
  };
}

const contract = inspectQueueContract(app);
need(contract.sections, 'send/queue/flush/ack sections must remain discoverable');
need(contract.queueFirst, 'durable frames must enter the retransmit queue before the first socket write');
need(contract.frameCap && contract.byteCaps, 'queue must enforce both frame-count and UTF-8 byte caps');
need(contract.noEviction, 'a full queue must reject the new frame without evicting retained work');
need(contract.queueReencodes && contract.flushReencodes,
  'queue and reconnect flush must independently re-encode and recheck every frame');
need(contract.correlatedAck, 'only the correlated terminal ACK may remove a retained frame');
need(/ws\.onopen\s*=/.test(app) && /this\._flushOutbound\(\)/.test(app),
  'ws.onopen must flush the outbound queue on reconnect');

                                                                                      
const mutants = [
  app.replace('if (durable && !this._queueOutbound(frame)) return RELAY_QUEUE_FULL;', 'if (false) return RELAY_QUEUE_FULL;'),
  app.replace('const OUTBOUND_MAX_FRAMES = 96;', 'const OUTBOUND_MAX_FRAMES = Infinity;'),
  app.replace('relayFrameEncoder.encode(json).length', 'json.length'),
  app.replace('return false;\n    }\n    this._outbound.push(frame);', 'this._outbound.shift();\n    }\n    this._outbound.push(frame);'),
  app.replace("String(frame && frame.id || '') !== id", 'true'),
];
for (const [index, mutant] of mutants.entries()) {
  const verdict = inspectQueueContract(mutant);
  need(Object.values(verdict).some((ok) => !ok), `queue contract mutation ${index + 1} must be rejected`);
}

const sendStart = app.indexOf('  send(t, payload = {}, withId = false) {');
const queueStart = app.indexOf('  _queueOutbound(frame) {', sendStart);
const statusStart = app.indexOf('  setStatus(s) {', queueStart);
const deliveryStart = app.indexOf('const deliveryPending = new Map();', statusStart);
const deliveryEnd = app.indexOf("relay.on('delivery.ack'", deliveryStart);
try {
  const helperStart = app.indexOf('const RELAY_MAX_FRAME_BYTES');
  const helperEnd = app.indexOf('const relay =', helperStart);
  const methods = app.slice(sendStart, statusStart);
  const context = {
    TextEncoder, setTimeout: () => 1, clearTimeout: () => {},
    diagLog: () => {},
    showToast: () => {},
    globalThis: {},
  };
  context.globalThis = context;
  vm.createContext(context);
  new vm.Script(`${app.slice(helperStart, helperEnd)}
    mobileSecureFrame.seal = async (frame) => JSON.stringify({ secure_frame_v1: true, payload: frame });
    const __relay = {
      ws: { readyState: 1, sent: [], send(value) { this.sent.push(value); } },
      _outbound: [],
      _paired: true,
      clientId: 'fixture',
      seq: 0,
      nextRequestId() { return this.clientId + ':' + (++this.seq); },
      scheduleReconnect() {},
      ${methods}
      setStatus() {}
    };
    const relay = __relay;
    ${app.slice(deliveryStart, deliveryEnd)}
    globalThis.__mobileQueue = __relay;
    globalThis.__encodeRelayFrame = encodeRelayFrame;
    globalThis.__settleDeliveryFrame = settleDeliveryFrame;
  `).runInContext(context);
  const queue = context.__mobileQueue;
  const encode = context.__encodeRelayFrame;
  need(encode({ text: 'é'.repeat(600 * 1024) }).ok === false,
    'frame guard must measure UTF-8 bytes, not JavaScript characters');
  need(queue._queueOutbound({ v: 1, t: 'message.send', text: 'x'.repeat(1024 * 1024) }) === false && queue._outbound.length === 0,
    'oversize disconnected frame must never enter the queue');

  const deliveryId = queue.send('message.send', { sessionId: 's1', text: 'wire me' });
  await queue._secureSendChain;
  need(typeof deliveryId === 'string' && queue._outbound.length === 1 && queue.ws.sent.length === 1,
    'an online durable send must be retained before it is put on the wire');
  context.__settleDeliveryFrame({ t: 'send.ack', id: 'unrelated', ok: true, accepted: true });
  need(queue._outbound.length === 1, 'an unrelated complete ACK must not remove retained work');
  context.__settleDeliveryFrame({ t: 'send.ack', id: deliveryId, ok: true, accepted: true });
  need(queue._outbound.length === 0, 'the matching complete ACK must retire its retained frame');

  queue.clearOutbound();
  for (let i = 0; i < 96; i++) {
    need(queue._queueOutbound({ v: 1, t: 'message.send', id: 'cap-' + i, text: 'ok' }) === true,
      'frame-cap fixture must accept the first 96 retained frames');
  }
  const firstRetained = queue._outbound[0];
  need(queue._queueOutbound({ v: 1, t: 'message.send', id: 'cap-over', text: 'no' }) === false
      && queue._outbound.length === 96 && queue._outbound[0] === firstRetained,
    'the 97th frame must be rejected without evicting the oldest retained send');

  queue.clearOutbound();
  const mutable = { v: 1, t: 'message.send', text: 'ok' };
  need(queue._queueOutbound(mutable) === true, 'valid disconnected frame should enter the queue');
  mutable.text = 'x'.repeat(1024 * 1024);
  const wireCountBeforeRejectedFlush = queue.ws.sent.length;
  queue._flushOutbound();
  await queue._secureSendChain;
  need(queue.ws.sent.length === wireCountBeforeRejectedFlush,
    'flush must not put a queued frame on the wire after it becomes oversize');
} catch (error) {
  need(false, `executable queue contract fixture failed: ${error instanceof Error ? error.message : String(error)}`);
}
                                                                           
need(/\.msg-att\s*\{[^}]*max-height:/.test(css), '.msg-att must bound with max-height (natural aspect), not a fixed crop');
need(!/\.msg-att\s*\{[^}]*height:\s*240px/.test(css), '.msg-att must NOT hard-crop every image to height:240px');
                                                                                             
need(/portalLog\?\.\(`message\.send OK/.test(portal), 'relay must portalLog a message.send OK');
need(/portalLog\?\.\(`message\.send REJECT/.test(portal), 'relay must portalLog a message.send REJECT with reason');

                                                                              
const lifecycle = spawnSync(process.execPath, [path.join(root, 'scripts/check-mobile-detached-stream-lifecycle.mjs')], {
  cwd: root,
  encoding: 'utf8',
  timeout: 90000,
  maxBuffer: 1024 * 1024,
  windowsHide: true,
});
need(lifecycle.status === 0,
  `detached stream lifecycle guard failed: ${(lifecycle.stderr || lifecycle.stdout || '').trim()}`);

if (fails) { console.error(`check-mobile-send-queue: FAIL (${fails})`); process.exit(1); }
console.log('check-mobile-send-queue: PASS (queue+flush, bounded, image aspect, disk observability)');
