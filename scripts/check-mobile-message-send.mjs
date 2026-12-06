                                                                            
                                                                              
                                
  
                                                
                                                                                       
                                                                                    
                                                                                        
                                                                                               
                                                                                   
                                                                               
                                                                                          
                                                                                           
                                                                                           
                                                                
                                                                                         
                                                                                         
  
                                                                                     
                                                                                          
                                                                                        
                                                                                        
                                                                                          
                                                                                    
  
                                                                                         
import fs from 'node:fs';

const fail = (m) => { console.error(`check-mobile-message-send: FAIL — ${m}`); process.exit(1); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const app = read('mobile-portal/web/app.js');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const appTsx = read('src/App.tsx');
const chat = read('src/components/ChatPane.tsx');

                                                                        
need(app, /const payload = \{ sessionId: state\.openId, text, mode: 'send' \};/,
  "app.js onSend must build { sessionId: state.openId, text, mode:'send' }");
need(app, /relay\.send\('message\.send', payload, true\)/,
  "app.js sendMessageFrame must put the message.send frame on the wire");

                                                                                 
need(portal, /case 'message\.send':/, "mobilePortal must handle the message.send frame");
need(portal, /this\.deps\.sendToSession\(sid, text, mode as any, atts, clientMsgId\)/,
  'mobilePortal message.send must forward sid/text/mode/atts + clientMsgId (idempotency) to deps.sendToSession');
const sliceBracedBlock = (src, marker) => {
  const markerAt = src.indexOf(marker);
  if (markerAt < 0) return '';
  const openAt = src.indexOf('{', markerAt + marker.length);
  if (openAt < 0) return '';
  let depth = 0;
  for (let i = openAt; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}' && --depth === 0) return src.slice(openAt + 1, i);
  }
  return '';
};

const messageSendStart = portal.indexOf("case 'message.send':");
const messageSendEnd = portal.indexOf("case '", messageSendStart + 1);
const messageSendCase = portal.slice(messageSendStart, messageSendEnd);
const inspectSendFailure = (src) => {
  const branch = sliceBracedBlock(src, 'if (!r.ok)');
  if (!branch) return 'could not parse the message.send if (!r.ok) failure branch';
  const rejectionAt = branch.search(/this\.reply\(f, 'delivery\.ack',\s*\{\s*ok:\s*false,\s*accepted:\s*false,/);
  const toastAt = branch.search(/this\.reply\(f, 'toast',\s*\{/);
  const returnAt = branch.search(/\breturn\s*;/);
  if (rejectionAt < 0) return 'message.send failure must emit correlated delivery.ack with ok:false and accepted:false';
  if (toastAt < 0) return 'message.send failure must emit a visible toast';
  if (returnAt < 0 || rejectionAt > returnAt || toastAt > returnAt) return 'message.send rejection and toast must both happen before return';
  return '';
};

const sendFailureError = inspectSendFailure(messageSendCase);
if (sendFailureError) fail(sendFailureError);

                                                                                      
                                                                                 
const sendFailureBranch = sliceBracedBlock(messageSendCase, 'if (!r.ok)');
const mutatedCase = (branch) => `if (!r.ok) {${branch}}`;
const withoutRejection = mutatedCase(sendFailureBranch.replace(/this\.reply\(f, 'delivery\.ack',\s*\{[\s\S]*?\}\);/, ''));
const withoutToast = mutatedCase(sendFailureBranch.replace(/this\.reply\(f, 'toast',\s*\{[^}]*\}\);/, ''));
if (!inspectSendFailure(withoutRejection)) fail('internal mutation: removing delivery.ack was not detected');
if (!inspectSendFailure(withoutToast)) fail('internal mutation: removing toast was not detected');

                                                                           
need(main, /const payload = \{[\s\S]{0,500}sessionId: sid,[\s\S]{0,300}prompt: t,[\s\S]{0,300}mode: mode === 'steer'/,
  'main.ts sendToSession must build the exact sid/prompt/mode renderer payload');
need(main, /portalRendererRequest\('deliverPrompt', payload, 6_000\)/,
  'main.ts sendToSession must wait for the renderer-backed deliverPrompt receipt');

                                                                                      
                                                                               
need(appTsx, /onRemotePrompt\(async \(\{ sessionId, prompt, mode, liveRequestId, attachments \}\) => \{/,
  'App.tsx must register window.api.mobile.onRemotePrompt');
need(appTsx, /onRemotePrompt\(async[\s\S]{0,200}const state = useSessions\.getState\(\);/,
  'onRemotePrompt must read the LIVE session store (useSessions.getState) — no stale closure');
need(appTsx, /if \(!sessionId \|\| !state\.sessions\.some\(\(s\) => s\.id === sessionId\)\) return;/,
  'onRemotePrompt must DROP an unknown session id (never misroute / never create a session)');
need(appTsx, /if \(state\.activeId === sessionId\) \{[\s\S]{0,320}dispatchEvent\(new CustomEvent\('cab:remote-steer'[\s\S]{0,160}dispatchEvent\(new CustomEvent\('cab:remote-send'/,
  'onRemotePrompt ACTIVE path must dispatch cab:remote-steer (steer) / cab:remote-send (send)');
need(appTsx, /queueDrain\.notifyTurnEnded\(sessionId\);\s*\}\);/,
  'onRemotePrompt NON-active path must enqueue + notifyTurnEnded (background drain, no view switch)');

                                                                                 
need(chat, /window\.addEventListener\('cab:remote-send', onAutoSend\);/, "ChatPane must bind cab:remote-send");
need(chat, /window\.addEventListener\('cab:remote-steer', onRemoteSteer\);/, "ChatPane must bind cab:remote-steer");
need(chat, /async function steerText\(/, 'ChatPane must define steerText');
need(chat, /if \(!accepted\) \{[\s\S]{0,420}setSessionQueue\(sid[\s\S]{0,120}queueDrain\.notifyTurnEnded\(sid\);/,
  'steerText must fall back to enqueue+drain when a steer is not accepted (force-to-steer must never vanish)');

                                                                                       
                                                                       
const s = main.search(/sendToSession: (?:async )?\(sessionId: string, text: string, mode:/);
if (s < 0) fail('could not locate main.ts sendToSession(sessionId,text,mode,attachments) to verify the window-race fix');
                                                                                      
                                                                                     
                           
const endRel = main.indexOf('\n    },', s);
const body = main.slice(s, endRel > s ? endRel : s + 3300);
const createIdx = body.indexOf('createWindow()');
const sendIdx = body.indexOf("webContents.send('cab:remote-prompt'");
const deferred = /did-finish-load|mobile-portal:renderer-ready|pendingRemotePrompt|renderer-?ready/i.test(body);
                                                                                       
                                                                             
if (createIdx >= 0 && sendIdx >= 0 && sendIdx > createIdx && !deferred) {
  fail(
    'WINDOW-RECREATE RACE (root cause) is unfixed: main.ts sendToSession calls createWindow() then ' +
    "SYNCHRONOUSLY sends cab:remote-prompt — the fresh renderer has not bound ipcRenderer.on('cab:remote-prompt') " +
    'yet, so a phone send to a closed/crashed desktop is LOST while the phone still gets send.ack.\n' +
    '  FIX (apply in electron/main.ts sendToSession, ~line 42291): capture the payload, and when the window ' +
    'had to be created (or webContents.isLoading()), DEFER the send instead of firing it now. Recommended ' +
    "deterministic form — buffer + flush on a renderer-ready handshake:\n" +
    "    const remotePayload = { sessionId: sid, prompt: t, mode: mode === 'steer' ? 'steer' : 'send', liveRequestId: sessionLiveRequest.get(sid) ?? null, attachments: atts.length ? atts : undefined };\n" +
    '    const hadWindow = !!win && !win.isDestroyed();\n' +
    '    if (!hadWindow) createWindow();\n' +
    '    const deliver = () => { try { win?.webContents.send(\'cab:remote-prompt\', remotePayload); } catch {} };\n' +
    '    if (!hadWindow || win?.webContents.isLoading()) { pendingRemotePrompts.push(deliver); }\n' +
    '    else deliver();\n' +
    "  and flush the buffer when the renderer signals ready: ipcMain.on('mobile-portal:renderer-ready', () => { const q = pendingRemotePrompts.splice(0); for (const f of q) f(); });\n" +
    '  wire preload mobile.notifyReady -> ipcRenderer.send(\'mobile-portal:renderer-ready\') and call it once from App.tsx onRemotePrompt setup.\n' +
    '  (Heuristic single-file alternative: win?.webContents.once(\'did-finish-load\', () => setTimeout(deliver, 1200)).)',
  );
}

console.log('check-mobile-message-send: PASS');
