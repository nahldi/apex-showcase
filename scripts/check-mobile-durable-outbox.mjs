#!/usr/bin/env node
                                                                                 
  
                                                                             
                                                                          
                                                                               
                                                                                 
                                                                               
                                                            
  
                                                                              
                                                                            
                                                                            
                                                                               
                                                                                 
                                                                                
                  
  
                                                                                 
                                                                

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const appPath = join(root, 'mobile-portal', 'web', 'app.js');
const source = readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
expect(/const OUTBOX_LS_KEY = 'apex\.outbox\.v1';/.test(source),
  'the outbox has a versioned durable key',
  'no versioned outbox key; queued work is page-memory only');
expect(/function renderQueueChips\(\) \{[\s\S]{0,400}?persistOutbox\(\);/.test(source),
  'every queue render persists, so the durable copy tracks what the operator sees',
  'renderQueueChips does not persist; the visible queue and the durable one can diverge');
expect(/async function boot\(\) \{[\s\S]{0,400}?loadOutbox\(\);/.test(source),
  'boot restores queued work before anything else',
  'boot does not restore the outbox, so a reload still loses queued messages');
expect(/localStorage\.removeItem\(OUTBOX_LS_KEY\);/.test(source),
  'signing out clears queued message text from the device',
  'queued text survives sign-out and is readable by the next account on the device');
{
                                                                             
  const flushAt = source.indexOf('function flushQueue()');
  const flushBody = source.slice(flushAt, source.indexOf('\n}', flushAt));
  expect(/_priorDeliveryId/.test(flushBody) && /state\._unconfirmedSend = \{/.test(flushBody),
    'the open-chat flush retries a restored queue under its original delivery id',
    'the open-chat flush mints a new delivery id for restored work, so a lost ack duplicates the turn');
  const bgAt = source.indexOf('function flushQueueFor(');
  const bgBody = source.slice(bgAt, source.indexOf('\n}', bgAt));
  expect(/_priorDeliveryId/.test(bgBody) && /state\._unconfirmedSend = \{/.test(bgBody),
    'the background flush applies the same identity rule',
    'the background flush mints a new delivery id for restored work');
}

                                                                               
                                                                               
                                                                               
                                                                                 
                                                                               
function lift(names) {
  const parts = [];
  for (const name of names) {
    const at = source.indexOf(`function ${name}(`);
    if (at === -1) throw new Error(`check-mobile-durable-outbox: cannot find ${name} in app.js`);
                                                                                 
                                    
    const end = source.indexOf('\n}', at);
    parts.push(source.slice(at, end + 2));
  }
  return parts.join('\n');
}

const CONSTANTS = ['OUTBOX_LS_KEY', 'OUTBOX_MAX_SESSIONS', 'OUTBOX_MAX_ITEMS_PER_SESSION', 'OUTBOX_MAX_BYTES']
  .map((name) => {
    const m = new RegExp(`^const ${name} = (.+?);`, 'm').exec(source);
    if (!m) throw new Error(`check-mobile-durable-outbox: cannot find const ${name}`);
    return `const ${name} = ${m[1]};`;
  }).join('\n');

function makeHarness({ quotaFull = false, maxBytes = null, preLoaded = true } = {}) {
  const store = new Map();
  const toasts = [];
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (quotaFull) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      if (maxBytes != null && String(v).length > maxBytes) { throw new Error('QuotaExceededError'); }
      store.set(k, String(v));
    },
    removeItem: (k) => { store.delete(k); },
  };
  const factory = new Function('localStorage', 'showToast', 'stateRef', 'preLoaded', `
    ${CONSTANTS}
    let outboxDurable = true;
    let outboxLoaded = preLoaded;
    const state = stateRef;
    ${lift(['outboxRecordFor', 'persistOutbox', 'loadOutbox'])}
    return { persistOutbox, loadOutbox, outboxState: () => outboxDurable, loadedState: () => outboxLoaded };
  `);
  const state = { openId: null, queue: [], queuesBySession: {} };
  const api = factory(localStorage, (kind, title, body) => toasts.push({ kind, title, body }), state, preLoaded);
  return { ...api, state, store, toasts, localStorage };
}

                                                                            
{
  const a = makeHarness();
  a.state.openId = 's1';
  a.state.queue = [{ id: 'qA', text: 'ship the fix', atts: [] }];
  a.persistOutbox();
  expect(a.store.has('apex.outbox.v1'), 'a queued message is written to durable storage',
    'the queued message was never persisted');

                                                                                 
                                                          
  const b = makeHarness();
  b.store.set('apex.outbox.v1', a.store.get('apex.outbox.v1'));
  b.loadOutbox();
  const restored = b.state.queuesBySession.s1;
  expect(Array.isArray(restored) && restored.length === 1 && restored[0].text === 'ship the fix',
    'the queued message survives a page death and returns with its text',
    'the queued message did not survive the reload');
  expect(restored && restored[0].id === 'qA',
    'the OPERATION id is stable across the restart',
    'the operation id changed across the restart, so a retry cannot be recognised');
  expect(b.toasts.some((t) => /Restored queued/i.test(t.title)),
    'the operator is told their queued work came back',
    'recovery is silent, so the operator cannot tell whether anything survived');
}

                                                                     
{
  const a = makeHarness();
  a.state.openId = 's1';
  a.state.queue = [{ id: 'qA', text: 'run the deploy', atts: [], _deliveryId: 'd-77' }];
  a.persistOutbox();
  const b = makeHarness();
  b.store.set('apex.outbox.v1', a.store.get('apex.outbox.v1'));
  b.loadOutbox();
  const item = b.state.queuesBySession.s1[0];
  expect(item._priorDeliveryId === 'd-77',
    'the dead attempt id is preserved so a retry is recognised as the same operation',
    'the attempt id was lost; a retry would mint a new id and could run the message twice');
  expect(item._deliveryId === undefined,
    'the restored item is NOT marked in-flight, so it is eligible to send again',
    'the restored item still looks in-flight and would never retry');
}

                                                                                    
{
  const a = makeHarness();
  a.state.openId = 's1';
  const huge = 'data:image/jpeg;base64,' + 'A'.repeat(200000);
  a.state.queue = [{ id: 'qA', text: 'look', atts: [{ name: 'photo.jpg', dataUrl: huge }] }];
  a.persistOutbox();
  const raw = a.store.get('apex.outbox.v1');
  expect(!raw.includes('AAAAAAAAAA'), 'attachment BYTES are never written to durable storage',
    'attachment bytes were persisted; one photo would exhaust the origin quota');
  const b = makeHarness();
  b.store.set('apex.outbox.v1', raw);
  b.loadOutbox();
  const item = b.state.queuesBySession.s1[0];
  expect(Array.isArray(item._lostAttachments) && item._lostAttachments.includes('photo.jpg'),
    'the restored item names the attachment that did not survive',
    'the attachment vanished with no record, so the operator would send a caption alone believing the image was attached');
  expect(b.toasts.some((t) => /re-add/i.test(t.body || '')),
    'the operator is told attachments must be re-added');
}

                                                                              
                                                                      
{
  const a = makeHarness({ quotaFull: true });
  a.state.openId = 's1';
  a.state.queue = [{ id: 'qA', text: 'x', atts: [] }];
  a.persistOutbox();
  expect(a.toasts.some((t) => t.kind === 'warn' && /memory-only/i.test(t.title)),
    'a refused durable write is surfaced to the operator',
    'quota exhaustion is swallowed, so the operator believes queued work is safe when it is not');
  expect(a.outboxState() === false, 'the outbox marks itself non-durable after a refusal');
  a.persistOutbox();
  expect(a.toasts.length === 1, 'the warning is stated once, not on every keystroke',
    'the quota warning repeats and becomes noise the operator learns to dismiss');
}

                                                                            
                                    
{
  const a = makeHarness();
  a.state.queuesBySession = {};
  for (let i = 0; i < 40; i += 1) a.state.queuesBySession[`s${i}`] = [{ id: `q${i}`, text: 'x', atts: [] }];
  a.persistOutbox();
  const parsed = JSON.parse(a.store.get('apex.outbox.v1'));
  expect(Object.keys(parsed.sessions).length <= 20,
    'the number of persisted sessions is bounded',
    `persisted ${Object.keys(parsed.sessions).length} sessions with no ceiling`);

  const b = makeHarness();
  b.state.openId = 's1';
  b.state.queue = Array.from({ length: 200 }, (_u, i) => ({ id: `q${i}`, text: 'y', atts: [] }));
  b.persistOutbox();
  const bParsed = JSON.parse(b.store.get('apex.outbox.v1'));
  expect(bParsed.sessions.s1.length <= 50, 'the number of persisted items per session is bounded',
    `persisted ${bParsed.sessions.s1.length} items with no ceiling`);

  const c = makeHarness();
  c.state.openId = 's1';
  c.state.queue = [{ id: 'q1', text: 'z'.repeat(40000), atts: [] }];
  c.persistOutbox();
  const cRaw = c.store.get('apex.outbox.v1');
  expect(!cRaw || JSON.parse(cRaw).sessions.s1[0].text.length <= 16000,
    'a very long queued message is capped before it is persisted',
    'an unbounded message body is written to a shared 5MB origin quota');
}

                                                                             
                                               
{
  const a = makeHarness();
  a.state.openId = 's1';
  a.state.queue = [{ id: 'qA', text: 'x', atts: [] }];
  a.persistOutbox();
  a.state.queue = [];
  a.persistOutbox();
  expect(!a.store.has('apex.outbox.v1'),
    'draining the queue clears the durable record',
    'a drained queue leaves a stale record that would resurrect as phantom queued work');
}

                                                                            
                                                                                
                                                                                 
                                                                        
{
  const a = makeHarness();
  a.state.openId = 's1';
  a.state.queue = [{ id: 'qA', text: 'survive the boot', atts: [] }];
  a.persistOutbox();
  const saved = a.store.get('apex.outbox.v1');

  const b = makeHarness({ preLoaded: false });
  b.store.set('apex.outbox.v1', saved);
  b.persistOutbox();                                                             
  expect(b.store.get('apex.outbox.v1') === saved,
    'a render before the outbox is read leaves the durable record intact',
    'an early render deleted the durable record, destroying queued work at boot');
  b.loadOutbox();
  expect(b.state.queuesBySession.s1 && b.state.queuesBySession.s1.length === 1,
    'the work is still there to restore afterwards',
    'the queued work was gone by the time loadOutbox ran');
  expect(b.loadedState() === true, 'loading marks the outbox as read so later drains can clear it');
}

                                                                      
{
  const a = makeHarness();
  a.store.set('apex.outbox.v1', '{not json');
  a.loadOutbox();
  expect(Object.keys(a.state.queuesBySession).length === 0, 'a corrupt record restores nothing');
  const b = makeHarness();
  b.store.set('apex.outbox.v1', JSON.stringify({ v: 99, sessions: { s1: [{ id: 'q', text: 'x' }] } }));
  b.loadOutbox();
  expect(Object.keys(b.state.queuesBySession).length === 0,
    'a record from a future schema version is not guessed at');
}

if (failures) {
  console.error(`check-mobile-durable-outbox: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-mobile-durable-outbox: PASS (${relative(root, appPath)}; stable operation id, preserved attempt id, bounded and visible)`);
