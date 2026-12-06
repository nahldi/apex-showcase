import fs from 'node:fs';

const fail = (message) => {
  console.error(`check-mobile-send-delivery: FAIL - ${message}`);
  process.exit(1);
};
const read = (file) => fs.readFileSync(file, 'utf8');
const need = (source, pattern, message) => {
  if (!(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern))) fail(message);
};

const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const app = read('src/App.tsx');
const drain = read('src/lib/queueDrain.ts');
const pkg = JSON.parse(read('package.json'));

                                                                               
                                                                                 
                                                        
need(portal, /await\s+this\.deps\.sendToSession\(sid, text, mode as any, atts, clientMsgId\)/,
  'message.send must await the renderer-backed delivery result (with clientMsgId idempotency) before send.ack');
need(portal, /if \(!r\.ok\)[\s\S]{0,900}notifyAppError\([\s\S]{0,900}return;[\s\S]{0,1800}send\.ack/,
  'a rejected delivery must emit app.error and return before send.ack');
need(main, /sendToSession:[\s\S]{0,5000}portalRendererRequest\('deliverPrompt'/,
  'main sendToSession must obtain an explicit renderer delivery result');
need(app, /kind === 'deliverPrompt'[\s\S]{0,700}deliverRemotePrompt/,
  'App must handle the renderer delivery request through the real queue/steer path');
need(app, /waitForRemoteSession[\s\S]{0,1200}setTimeout/,
  'cold session-list misses must receive a bounded retry instead of an immediate silent drop');

                                                                                
                                                                                  
                                                                         
need(drain, /ACTIVE_MISMATCH_GRACE_MS\s*=\s*[\d_]+/,
  'queue drain must define a bounded active-handle mismatch grace period');
need(drain, /activeMismatchSince[\s\S]{0,1800}streamManager\.stop\(sessionId\)[\s\S]{0,500}window\.api\.claude\.cancel/,
  'queue drain must reap and cancel a proven stale active handle');
need(drain, /export async function confirmDelivery/,
  'phone delivery must have a bounded queue acceptance/drain confirmation');
const confirmStart = drain.indexOf('export async function confirmDelivery');
const confirmEnd = drain.indexOf('\n}', confirmStart);
const confirmBody = drain.slice(confirmStart, confirmEnd > confirmStart ? confirmEnd + 2 : confirmStart + 1800);
need(confirmBody, /void drainSession\(sessionId\)/,
  'delivery confirmation must kick the queue drain without awaiting the full model turn');
if (/await drainSession\(sessionId\)/.test(confirmBody)) {
  fail('delivery confirmation must not delay send.ack until the full model turn finishes');
}

                                                                                
                                                                                  
need(main, /stopSession:[\s\S]{0,2600}portalRendererRequest\('stopSession'/,
  'phone stop must fall back to the renderer session stream manager');
const stopBlock = app.slice(app.indexOf("kind === 'stopSession'"), app.indexOf("kind === 'newSession'", app.indexOf("kind === 'stopSession'")));
need(stopBlock, /streamManager\.activeReqId\(sid\)[\s\S]*streamManager\.stop\(sid\)/,
  'renderer stop request must resolve and stop the exact session handle');
need(portal, /case 'session\.stop':[\s\S]{0,900}await\s+this\.deps\.stopSession[\s\S]{0,500}notifyAppError/,
  'a rejected phone stop must emit app.error instead of silently no-oping');

if (pkg.scripts?.['check:mobile-send-delivery'] !== 'node scripts/check-mobile-send-delivery.mjs') {
  fail('package.json must register check:mobile-send-delivery');
}

console.log('check-mobile-send-delivery: PASS');
