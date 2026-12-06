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

                                                                                
expect(/function composerPayloadFingerprint\(sessionId, text, atts\)/.test(source),
  'phone derives a payload fingerprint for retry identity',
  'composerPayloadFingerprint is missing; retry identity cannot be decided');
expect(/state\._unconfirmedSend = \{\s*\n?\s*id: p\.id,/.test(source),
  'rollback retains the unconfirmed delivery id',
  'rollback drops the delivery id, so a retry mints a new one and duplicates the turn');
expect(/const deliveryId = reusableId \|\| relay\.nextRequestId\(\);/.test(source),
  'send reuses the retained id when the payload is unchanged',
  'send always mints a fresh delivery id');
expect(/state\._unconfirmedSend = null;/.test(source), 'the retained id is cleared somewhere');
{
  const finishAt = source.indexOf('function finishComposerAckWait(');
  const finishBody = finishAt >= 0 ? source.slice(finishAt, finishAt + 500) : '';
  expect(/state\._unconfirmedSend = null;/.test(finishBody),
    'a confirmed delivery clears the retained retry identity',
    'a confirmed send leaves a stale retry identity behind');
}
{
  const resetAt = source.indexOf('function resetOpenChatStreamingState(');
  const resetBody = resetAt >= 0 ? source.slice(resetAt, resetAt + 700) : '';
  expect(/state\._unconfirmedSend = null;/.test(resetBody),
    'switching chats drops the retained retry identity',
    'the retained retry identity outlives its chat');
}

                                                                                
const fnAt = source.indexOf('function composerPayloadFingerprint(');
const fnEnd = source.indexOf('\n}', fnAt);
const fingerprintSrc = fnAt >= 0 && fnEnd > fnAt ? source.slice(fnAt, fnEnd + 2) : '';
expect(fingerprintSrc.length > 0, 'the fingerprint function body could be extracted');

                                                                              
                                                                               
                                                                                 
                                                                                 
                                                                                
expect(/^function composerPayloadFingerprint\(/.test(fingerprintSrc),
  'the extracted slice is exactly the fingerprint declaration',
  'the extracted slice is not anchored to the fingerprint function; refusing to execute it');
if (!/^function composerPayloadFingerprint\(/.test(fingerprintSrc)) {
  console.error('check-mobile-resend-identity: refusing to execute an unanchored slice');
  process.exit(1);
}
// eslint-disable-next-line no-new-func
const composerPayloadFingerprint = new Function(`${fingerprintSrc}; return composerPayloadFingerprint;`)();

                                                                              
                                                                            
                                                         
const horizonMatch = /const UNCONFIRMED_SEND_REUSE_MS = (\d+);/.exec(source);
expect(!!horizonMatch, 'the retry identity has an explicit reuse horizon',
  'no reuse horizon: a stale id could dedupe away a deliberate repeat');
const REUSE_MS = horizonMatch ? Number(horizonMatch[1]) : 0;
expect(REUSE_MS > 0 && REUSE_MS <= 600000,
  `the reuse horizon is bounded and sane (${REUSE_MS}ms)`,
  `the reuse horizon ${REUSE_MS}ms is unbounded or implausible`);
expect(/withinRetryHorizon/.test(source), 'the send path enforces the reuse horizon',
  'the send path ignores the reuse horizon');

                                                                
const resolveDeliveryId = (unconfirmed, fingerprint, mintFresh, now = Date.now()) => {
  const withinRetryHorizon = !!unconfirmed
    && typeof unconfirmed.at === 'number'
    && (now - unconfirmed.at) <= REUSE_MS;
  const reusableId = withinRetryHorizon && unconfirmed.id && unconfirmed.fingerprint === fingerprint
    ? unconfirmed.id
    : '';
  return reusableId || mintFresh();
};

const SESSION = 's-1';
const atts = [{ name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA' }];
const original = { text: 'ship the release', atts };
const d1 = 'd1';
const unconfirmed = { id: d1, fingerprint: composerPayloadFingerprint(SESSION, original.text, original.atts), at: Date.now() };

                                                                    
const unchangedId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint(SESSION, original.text, original.atts), () => 'd2');
expect(unchangedId === d1,
  'an unchanged retry reuses the original delivery id (no duplicate turn)',
  `an unchanged retry minted ${unchangedId}; the same message would run twice`);

                                                                                  
const editedId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint(SESSION, 'ship the release now', original.atts), () => 'd2');
expect(editedId === 'd2',
  'an edited retry mints a fresh id, so a real correction is not swallowed',
  'an edited message reused the old id and would be dropped as a duplicate');

                                                      
const attId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint(SESSION, original.text, []), () => 'd2');
expect(attId === 'd2', 'dropping an attachment mints a fresh id');
const swappedId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint(SESSION, original.text, [{ name: 'other.png', dataUrl: 'data:image/png;base64,AAAA' }]), () => 'd2');
expect(swappedId === 'd2', 'swapping an attachment mints a fresh id');

                                                              
const otherSessionId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint('s-2', original.text, original.atts), () => 'd2');
expect(otherSessionId === 'd2', 'the same text in another chat mints a fresh id');

                                                       
expect(resolveDeliveryId(null, composerPayloadFingerprint(SESSION, 'anything', []), () => 'd9') === 'd9',
  'an ordinary first send always mints a fresh id');

                                                                             
const paddedId = resolveDeliveryId(unconfirmed, composerPayloadFingerprint(SESSION, `  ${original.text}  `, original.atts), () => 'd2');
expect(paddedId === d1, 'surrounding whitespace does not defeat the retry identity');

                                                              
const expired = { id: d1, fingerprint: unconfirmed.fingerprint, at: Date.now() - (REUSE_MS + 1000) };
expect(resolveDeliveryId(expired, composerPayloadFingerprint(SESSION, original.text, original.atts), () => 'd2') === 'd2',
  'a retry past the horizon mints a fresh id, so a deliberate repeat is not swallowed',
  'an expired retry identity was reused and would swallow a deliberate repeat');
expect(resolveDeliveryId({ id: d1, fingerprint: unconfirmed.fingerprint }, composerPayloadFingerprint(SESSION, original.text, original.atts), () => 'd2') === 'd2',
  'a retry identity with no timestamp is not reused (fails closed)');

if (failures) {
  console.error(`check-mobile-resend-identity: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-mobile-resend-identity: PASS (${relative(root, appPath)})`);
