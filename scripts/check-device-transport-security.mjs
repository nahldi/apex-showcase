#!/usr/bin/env node
                                                                                
  
                                                                               
                                                                                 
                                                                               
                                                                                   
                                                         
  
                                                                    
                                                                              
                                                                
                                                                                   
                                                                               
                                                    
                                                                                 
                                   
                                                                              
                                                 
                                                                                  
                
  
                                                                         
                                                                     

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = join(root, 'electron', 'secureFrame.ts');
const src = readFileSync(modulePath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
{
  const verifyAt = src.indexOf('export function verifyFrame(');
  const body = src.slice(verifyAt, src.indexOf('\n}', src.indexOf('return { ok: true, payload', verifyAt)));
  const authAt = body.indexOf('decipher.final()');
  const parseAt = body.indexOf('JSON.parse(plaintext');
  expect(authAt > 0 && parseAt > authAt,
    'the payload is parsed only AFTER cryptographic authentication succeeds',
    'JSON parsing happens before authentication, so an unauthenticated frame reaches the parser');
  for (const [label, needle] of [
    ['epoch', "reason: 'unknown_epoch'"],
    ['role', "reason: 'role_mismatch'"],
    ['receiver', "reason: 'receiver_mismatch'"],
    ['replay', "reason: 'replayed_counter'"],
    ['rollback', "reason: 'rollback_counter'"],
    ['expiry', "reason: 'expired'"],
  ]) {
    const at = body.indexOf(needle);
    expect(at > 0 && at < authAt, `${label} is checked before the payload is opened`,
      `${label} is not checked before the payload is opened`);
  }
}

                                                                                
const tmp = mkdtempSync(join(tmpdir(), 'apex-secure-frame-'));
try {
  const bundle = join(tmp, 'secureFrame.mjs');
  execFileSync(process.execPath, [
    join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'), modulePath,
    '--bundle', '--format=esm', '--platform=node', `--outfile=${bundle}`, '--log-level=silent',
  ], { cwd: root });
  const m = await import(`file://${bundle.replace(/\\/g, '/')}`);

  const secret = crypto.randomBytes(32);
  const base = {
    pairingSecret: secret,
    senderDeviceId: 'phone-1',
    receiverDeviceId: 'desktop-1',
    role: 'phone-to-desktop',
    epoch: 3,
    opId: 'op-abc',
    expiresAt: 10_000,
  };
  const peer = { epoch: 3, lastCounter: 0 };
  const verifyArgs = {
    pairingSecret: secret,
    expectedReceiverDeviceId: 'desktop-1',
    expectedRole: 'phone-to-desktop',
    peer,
    now: 1_000,
  };

  const good = m.sealFrame({ ...base, counter: 1, payload: { kind: 'steer', text: 'hello' } });
  const opened = m.verifyFrame({ ...verifyArgs, frame: good });
  expect(opened.ok === true && opened.payload?.text === 'hello',
    'a correctly sealed frame opens and yields its payload',
    `a valid frame was refused: ${opened.reason} ${opened.detail || ''}`);
  expect(opened.opId === 'op-abc', 'the stable operation id survives, so a retry is not a new effect');

                         
  const advanced = m.acceptCounter(peer, 1);
  const replay = m.verifyFrame({ ...verifyArgs, peer: advanced, frame: good });
  expect(replay.ok === false && replay.reason === 'replayed_counter',
    'a captured frame replayed verbatim is refused',
    'a replayed frame was accepted, so any captured control frame could be re-sent');
  const older = m.sealFrame({ ...base, counter: 0, payload: { kind: 'steer' } });
  const rolled = m.verifyFrame({ ...verifyArgs, peer: { epoch: 3, lastCounter: 5 }, frame: older });
  expect(rolled.ok === false && rolled.reason === 'rollback_counter', 'a rewound counter is refused');

                                                                           
  for (const [label, mutate] of [
    ['role swap', (f) => ({ ...f, role: 'desktop-to-phone' })],
    ['receiver retarget', (f) => ({ ...f, receiverDeviceId: 'desktop-2' })],
    ['counter renumber', (f) => ({ ...f, counter: 9 })],
    ['operation id swap', (f) => ({ ...f, opId: 'op-other' })],
    ['expiry extension', (f) => ({ ...f, expiresAt: 99_999 })],
    ['sender spoof', (f) => ({ ...f, senderDeviceId: 'phone-evil' })],
  ]) {
    const tampered = mutate(m.sealFrame({ ...base, counter: 2, payload: { kind: 'approve' } }));
    const res = m.verifyFrame({ ...verifyArgs, peer: { epoch: 3, lastCounter: 1 }, frame: tampered });
    expect(res.ok === false, `${label} is refused`, `${label} was ACCEPTED, so the envelope is not bound to the ciphertext`);
  }

                         
  const flipped = m.sealFrame({ ...base, counter: 3, payload: { kind: 'run' } });
  const raw = Buffer.from(flipped.ciphertext, 'base64');
  raw[0] ^= 0xff;
  const bitflip = m.verifyFrame({ ...verifyArgs, peer: { epoch: 3, lastCounter: 2 }, frame: { ...flipped, ciphertext: raw.toString('base64') } });
  expect(bitflip.ok === false && bitflip.reason === 'auth_failed', 'a flipped ciphertext bit fails authentication');

                                                                                            
  const k1 = m.deriveDirectionalKey(secret, 'phone-to-desktop', 3);
  const k2 = m.deriveDirectionalKey(secret, 'desktop-to-phone', 3);
  expect(!k1.equals(k2), 'each direction derives a DIFFERENT key',
    'both directions share a key, so a captured frame can be replayed back the other way');
  const k3 = m.deriveDirectionalKey(secret, 'phone-to-desktop', 4);
  expect(!k1.equals(k3), 'each epoch derives a different key, so rotation invalidates old frames');

                                            
  const rotated = m.rotateEpoch({ epoch: 3, lastCounter: 7 });
  const stale = m.verifyFrame({ ...verifyArgs, peer: rotated, frame: m.sealFrame({ ...base, counter: 8, payload: {} }) });
  expect(rotated.epoch === 4 && rotated.lastCounter === 0, 'rotation advances the epoch and resets the counter');
  expect(stale.ok === false && stale.reason === 'unknown_epoch',
    'a frame minted under the previous epoch is refused after rotation',
    'rotation did not invalidate older frames, so revocation is eventual rather than immediate');

  const revoked = m.verifyFrame({ ...verifyArgs, peer: { epoch: 3, lastCounter: 0, revoked: true }, frame: m.sealFrame({ ...base, counter: 1, payload: {} }) });
  expect(revoked.ok === false, 'a revoked device is refused outright');

            
  const expired = m.verifyFrame({ ...verifyArgs, now: 20_000, frame: m.sealFrame({ ...base, counter: 4, payload: {} }) });
  expect(expired.ok === false && expired.reason === 'expired', 'an expired frame is refused');

                                                                        
  for (const bad of [null, 'string', 42, {}, { v: 1 }, { ...good, ciphertext: 'x'.repeat(5 * 1024 * 1024) }]) {
    const res = m.verifyFrame({ ...verifyArgs, frame: bad });
    expect(res.ok === false, `malformed input (${typeof bad}) is refused by shape`, 'malformed input was not refused');
  }

                          
  expect(m.peerShareAdmission({ peerId: 'a', currentPeers: 0, pendingSignals: 0, signalBytes: 10, creationsThisMinute: 0 }).ok === true,
    'a normal peer share is admitted');
  expect(m.peerShareAdmission({ peerId: 'x'.repeat(500), currentPeers: 0, pendingSignals: 0, signalBytes: 1, creationsThisMinute: 0 }).ok === false,
    'an oversized peer id is refused');
  expect(m.peerShareAdmission({ peerId: 'a', currentPeers: 99, pendingSignals: 0, signalBytes: 1, creationsThisMinute: 0 }).ok === false,
    'the peer count is capped');
  expect(m.peerShareAdmission({ peerId: 'a', currentPeers: 0, pendingSignals: 0, signalBytes: 1, creationsThisMinute: 999 }).ok === false,
    'the share creation rate is capped, so a flood needs no credential to be stopped');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-device-transport-security: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-device-transport-security: PASS (${relative(root, modulePath)}; authenticate before parse, bound envelope, directional keys, monotonic replay state)`);
