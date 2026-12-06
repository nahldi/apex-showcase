                                                                                
  
                                                                        
                                                                              
                                                                          
                                                                            
                                                                                  
                                                                            
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-mobile-attachment-chunking: FAIL - ${msg}`); process.exit(1); };

const portal = read('electron/mobilePortal.ts');
const app = read('mobile-portal/web/app.js');
const sw = read('mobile-portal/web/sw.js');

                                  
if (!/private uploads = new Map<string, \{[^}]*parts: string\[\][^}]*\}>\(\)/.test(portal)) {
  fail('mobilePortal must hold an uploads buffer Map keyed by uploadId');
}
if (!/case 'att\.chunk':/.test(portal)) {
  fail("mobilePortal must handle the 'att.chunk' frame to buffer attachment slices");
}
if (!/private reassembleAttachments\(/.test(portal) || !/this\.reassembleAttachments\(raw\)/.test(portal)) {
  fail('message.send must reassemble chunked attachments via reassembleAttachments()');
}
if (!/private pruneUploads\(/.test(portal)) {
  fail('mobilePortal must prune abandoned uploads on a TTL (pruneUploads)');
}
                                                                                    
if (!/u\.received === u\.total/.test(portal)) {
  fail('reassembleAttachments must only forward an attachment whose slices all arrived');
}
                                                                                
if (!/attachmentChunking: true/.test(portal)) {
  fail('mobilePortal capabilities frame must advertise attachmentChunking: true');
}

                          
if (!/function sendMessageFrame\(payload\)/.test(app)) {
  fail('app.js must define sendMessageFrame() to route message.send through chunking');
}
if (!/relay\.send\('att\.chunk',/.test(app)) {
  fail('app.js must stream large attachments as att.chunk frames');
}
                                                                                             
if (!/!state\.attachmentChunking/.test(app)) {
  fail('sendMessageFrame must fall back to inline when the desktop lacks attachmentChunking');
}
if (!/state\.attachmentChunking = !!f\.attachmentChunking/.test(app)) {
  fail('capabilities handler must record the desktop attachmentChunking flag');
}
                                                                                
                                                                             
                                                                                   
const inlineSends = (app.match(/relay\.send\('message\.send'/g) || []).length;
if (inlineSends !== 2) {
  fail(`expected exactly 2 relay.send('message.send') literals (both inside sendMessageFrame); found ${inlineSends} — a send path bypassed the chunker`);
}
const routed = (app.match(/sendMessageFrame\(payload\)/g) || []).length;
if (routed < 5) {
  fail(`expected the 5 send paths (send/steer/queue-flush/queue-chip x2) to call sendMessageFrame; found ${routed}`);
}

                                                                          
const m = sw.match(/apex-portal-v(\d+)/);
if (!m || Number(m[1]) < 37) {
  fail(`service-worker cache must be bumped to >= apex-portal-v37 so the chunking app.js ships (found ${m ? m[0] : 'none'})`);
}

console.log('check-mobile-attachment-chunking: OK');
