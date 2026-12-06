                                                                      
                                                                               
                                             
  
            
                                                                                  
                                                                                 
                                                                                  
                                      
                                                      
                                                                  
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const fail = (m) => { throw new Error('check-mobile-thinking-clock: ' + m); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const app = read('src/App.tsx');
const portal = read('electron/mobilePortal.ts');
const phone = read('mobile-portal/web/app.js');
const sw = read('mobile-portal/web/sw.js');
const html = read('mobile-portal/web/index.html');

                                                                                                                                                                              
need(app, /thinkingStartedAt:\s*typeof\s*\(m as any\)\.thinkingStartedAt\s*===\s*'number'/,
  'App.tsx history snapshot must serialize thinkingStartedAt for the phone');
need(app, /thinkingMs:\s*typeof\s*\(m as any\)\.thinkingMs\s*===\s*'number'/,
  'App.tsx history snapshot must still serialize thinkingMs');
need(portal, /thinkingStartedAt\?:\s*number;/,
  'mobilePortal HistoryMsg/SessionMetaLite must declare thinkingStartedAt');
need(portal, /private liveThinkStart = new Map<string, number>\(\)/,
  'mobilePortal must track liveThinkStart per session');

                                                                                                                                                                                        
need(portal, /kind === 'thinking'[\s\S]{0,900}?payload\.thinkingStartedAt/,
  'forwardDelta thinking frames must stamp thinkingStartedAt');
need(portal, /t:\s*'session\.updated'[\s\S]{0,260}?thinkingStartedAt/,
  'session.updated must re-attach thinkingStartedAt when known');
need(portal, /thinkStart != null \? \{ thinkingStartedAt: thinkStart \}/,
  'session.open/history meta must include thinkingStartedAt for live turns');
need(portal, /liveThinkStart\.set\(sid,\s*liveAsst\.thinkingStartedAt\)/,
  'session.open must seed liveThinkStart from history when present');
need(portal, /liveThinkStart\.delete\(sessionId\)/,
  'streaming:false must clear liveThinkStart');

                                                                                                                                                  
need(phone, /function adoptThinkingStartedAt\(/,
  'phone must define adoptThinkingStartedAt');
need(phone, /function applySessionThinkingStart\(/,
  'phone must define applySessionThinkingStart');
need(phone, /adoptThinkingStartedAt\(a,\s*f\.thinkingStartedAt\)/,
  'thinking delta path must adopt the desktop epoch');
if (/case 'thinking':[\s\S]{0,500}?_thinkStart\s*=\s*Date\.now\(\)/.test(phone)) {
  fail('phone thinking delta must not invent Date.now when the desktop epoch is absent');
}
if (/case 'reset':[\s\S]{0,420}?thinkingStartedAt\s*=\s*null/.test(phone)) {
  fail('same-assistant retry/reset must preserve the authoritative reasoning epoch');
}
need(phone, /applySessionThinkingStart\(f\.thinkingStartedAt\)/,
  'session.updated must apply authoritative thinkingStartedAt');
need(phone, /applySessionThinkingStart\(meta\.thinkingStartedAt\)/,
  'session.history/open path must apply meta.thinkingStartedAt');
need(phone, /s\.thinkingStartedAt != null && \(m\.thinkingStartedAt == null \|\| s\.thinkingStartedAt < m\.thinkingStartedAt\)/,
  'heal-in-place must prefer the earliest thinkingStartedAt');
need(phone, /loc\.thinkingStartedAt != null && \(m\.thinkingStartedAt == null \|\| loc\.thinkingStartedAt < m\.thinkingStartedAt\)/,
  'preserveLocalProse must prefer the earliest thinkingStartedAt');
                                                             
if (/if \(loc\.thinkingStartedAt != null && m\.thinkingStartedAt == null\) m\.thinkingStartedAt = loc\.thinkingStartedAt;/.test(phone)
  && !/loc\.thinkingStartedAt < m\.thinkingStartedAt/.test(phone)) {
  fail('preserveLocalProse still only adopts local start when snapshot is empty (must prefer earliest)');
}

                                                                                                                                                                                                      
need(sw, /const CACHE = 'apex-portal-v\d+'/, 'sw.js must declare CACHE version');
const cacheM = sw.match(/const CACHE = 'apex-portal-v(\d+)'/);
if (!cacheM || Number(cacheM[1]) < 99) fail('sw.js CACHE must be >= v99 after this fix');
need(html, /app\.js\?b=(?:pwa\d+|[a-f0-9]{12})/, 'index.html must cache-bust app.js');
need(html, /styles\.css\?b=pwa\d+/, 'index.html must cache-bust styles.css');
const bustM = html.match(/app\.js\?b=(?:pwa(\d+)|([a-f0-9]{12}))/);
if (!bustM || (!bustM[2] && Number(bustM[1]) < 4)) fail('index.html app.js cache-bust must be >= pwa4 or a content hash');

                                                                                                                                                    
const adoptStart = phone.indexOf('function adoptThinkingStartedAt(');
const applyStart = phone.indexOf('function applySessionThinkingStart(');
if (adoptStart < 0 || applyStart < 0) fail('could not locate adopt/apply helpers for executable check');
                                                                                      
const afterAdopt = phone.slice(adoptStart);
const adoptEndRel = afterAdopt.indexOf('\nfunction applySessionThinkingStart(');
if (adoptEndRel < 0) fail('could not bound adoptThinkingStartedAt');
const adoptSrc = afterAdopt.slice(0, adoptEndRel);

const sandbox = {
  state: {
    openId: 's1',
    sessions: [{ id: 's1', thinkingStartedAt: null }],
    messages: [],
    streaming: true,
  },
  Number,
  console,
};
vm.createContext(sandbox);
const plausibleStart = phone.indexOf('function plausibleThinkingStart(');
if (plausibleStart < 0) fail('could not locate plausibleThinkingStart for executable check');
const plausibleTail = phone.slice(plausibleStart);
const plausibleEnd = plausibleTail.indexOf('\nfunction ');
const plausibleSrc = plausibleTail.slice(0, plausibleEnd);
vm.runInContext(plausibleSrc + '\n' + adoptSrc + '\nthis.adoptThinkingStartedAt = adoptThinkingStartedAt;', sandbox);

const msg = { thinkingStartedAt: 2000, _thinkStart: 2000 };
const ok1 = sandbox.adoptThinkingStartedAt(msg, 1000);
if (!ok1) fail('adoptThinkingStartedAt should accept a finite positive epoch');
if (msg.thinkingStartedAt !== 1000) fail('adopt must prefer the EARLIER desktop epoch (got ' + msg.thinkingStartedAt + ')');
if (msg._thinkStart !== 1000) fail('adopt must keep _thinkStart locked to the earliest epoch');
const ok2 = sandbox.adoptThinkingStartedAt(msg, 5000);
if (msg.thinkingStartedAt !== 1000) fail('a later start must not overwrite an earlier authoritative clock');
const ok3 = sandbox.adoptThinkingStartedAt(msg, 'nope');
if (ok3) fail('non-numeric start must be rejected');
const ok4 = sandbox.adoptThinkingStartedAt(msg, -5);
if (ok4) fail('non-positive start must be rejected');
if (sandbox.state.sessions[0].thinkingStartedAt !== 1000) {
  fail('session meta must mirror the earliest authoritative thinkingStartedAt');
}

console.log('check-mobile-thinking-clock: ok');
