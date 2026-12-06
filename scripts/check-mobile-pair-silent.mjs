                                                   
  
                                                                               
                                                                              
  
                                                                               
                                                                                 
                                                                
                                                                                
                                             
  
                                                                              
                                                                      
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const app = read('mobile-portal/web/app.js');
const portal = read('electron/mobilePortal.ts');

                                                                               
assert.ok(!/Confirm pairing code/.test(app),
  'the phone shell must not ask the operator to confirm a pairing code');
assert.ok(!/Approve only if Apex desktop also shows/.test(app),
  'the phone shell must not tell the operator to compare a code against the desktop');
assert.ok(/await mobileSecureFrame\.acceptPairChallenge\(frame\);/.test(app),
  'the challenge must still be processed (the grant key derives from it)');

                                                                               
assert.ok(!/dialog\.showMessageBox/.test(portal),
  'the desktop must not open a pairing dialog');
assert.ok(/pairing auto-granted/.test(portal),
  'the desktop must grant an authenticated client directly');

                                                                               
const serialized = /this\._pairQueue = \(this\._pairQueue \|\| Promise\.resolve\(\)\)\s*\.then\(\(\) => this\._handlePairFrame\(relayFrame, ws\)\)/;
assert.ok(serialized.test(app),
  'pair.* frames must run one after another: the handshake is a strict sequence of async steps');
assert.ok(!/void this\._handlePairFrame\(/.test(app),
  'fire-and-forget pair handling is the race that produced "unexpected pairing grant"');

                                                                               
assert.ok(/catch \(grantError\) \{[\s\S]{0,600}beginPairing\(this\._pairNonce\)/.test(app),
  'a grant with no pending request must start a clean pairing instead of stranding the operator');

                                                                               
                                                                                
                                                                             
async function runHandshake({ serialize }) {
  const state = { pending: null, paired: false, error: '' };
  const handle = async (frame) => {
    if (frame.t === 'pair.challenge') {
      await new Promise((resolve) => setTimeout(resolve, 5));                     
      state.pending = frame.requestId;
      return;
    }
    if (frame.t === 'pair.grant') {
      if (state.pending !== frame.requestId) { state.error = 'unexpected pairing grant'; return; }
      state.paired = true;
    }
  };
  let queue = Promise.resolve();
  const dispatch = (frame) => {
    if (!serialize) { void handle(frame); return; }
    queue = queue.then(() => handle(frame)).catch(() => {});
  };
  dispatch({ t: 'pair.challenge', requestId: 'r1' });
  dispatch({ t: 'pair.grant', requestId: 'r1' });
  await queue;
  await new Promise((resolve) => setTimeout(resolve, 20));
  return state;
}

const raced = await runHandshake({ serialize: false });
assert.equal(raced.error, 'unexpected pairing grant',
  'fixture must reproduce the original race when frames are not serialized');
const ordered = await runHandshake({ serialize: true });
assert.equal(ordered.error, '', 'a serialized handshake must not strand the grant');
assert.equal(ordered.paired, true, 'a serialized handshake must complete');

                                                                               
const mutants = [
  ['serialization removed', (s) => s.replace(/this\._pairQueue = \(this\._pairQueue \|\| Promise\.resolve\(\)\)\s*\.then\(\(\) => this\._handlePairFrame\(relayFrame, ws\)\)\s*\.catch\(\(\) => \{\}\);/, 'void this._handlePairFrame(relayFrame, ws);')],
  ['code prompt restored', (s) => s.replace('await mobileSecureFrame.acceptPairChallenge(frame);', "const code = await mobileSecureFrame.acceptPairChallenge(frame);\n        showToast('info', 'Confirm pairing code', 'Approve only if Apex desktop also shows ' + code + '.');")],
  ['self-heal removed', (s) => s.replace(/try \{\s*await mobileSecureFrame\.acceptPairGrant\(frame\);\s*\} catch \(grantError\) \{[\s\S]*?\n        \}/, 'await mobileSecureFrame.acceptPairGrant(frame);')],
];
for (const [label, mutate] of mutants) {
  const mutated = mutate(app);
  assert.notEqual(mutated, app, `mutation anchor missing: ${label}`);
  const stillClean = !/Confirm pairing code/.test(mutated)
    && serialized.test(mutated)
    && !/void this\._handlePairFrame\(/.test(mutated)
    && /catch \(grantError\) \{[\s\S]{0,600}beginPairing\(this\._pairNonce\)/.test(mutated);
  assert.equal(stillClean, false, `teeth: ${label} escaped`);
}

console.log('check-mobile-pair-silent: PASS (no code prompt, serialized handshake, self-healing grant; 3 mutations killed)');
