                                                                 
                                                                                  
                                                                              
                                                                             
                                                                         
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:mem-killswitch FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'electron/preload.ts'), 'utf8');
const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const store = fs.readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8');

                                                                                
                                                                 
if (!/const MEM_RESTART_HARD_PCT = Number\(process\.env\.APEX_MEM_RESTART_PCT\) \|\| 82/.test(main)) fail('must define an env-overridable MEM_RESTART_HARD_PCT (default 82)');
if (!/usedPct >= MEM_RESTART_HARD_PCT\) heapHighStreak\+\+; else heapHighStreak = 0/.test(main)) fail('hard watermark must drive a consecutive-beat streak counter');
if (!/heapHighStreak >= 2 && !memRestartLatched/.test(main)) fail('restart must require a 2-beat debounce AND the once-per-launch latch (memRestartLatched)');
if (!/memRestartLatched = true/.test(main)) fail('must set the once-per-launch latch before triggering');

                                                               
if (!/globalThis as any\)\.gc/.test(main) || !/SOFT-GC/.test(main)) fail('must have a soft-GC tier (globalThis.gc) that logs SOFT-GC');

                                                                                 
                                                                               
if (!/function triggerMemPressureRestart\(\)/.test(main)) fail('must have triggerMemPressureRestart()');
const fn = (main.match(/function triggerMemPressureRestart\(\)[\s\S]{0,1400}?\}, 1800\);/) || [''])[0];
if (!fn) fail('could not extract triggerMemPressureRestart body');
const iPersist = fn.indexOf("cab:force-persist-now");
const iRelaunch = fn.indexOf('app.relaunch(');
const iQuit = fn.indexOf('app.quit(');
if (iPersist < 0) fail('must broadcast cab:force-persist-now to renderers');
if (iRelaunch < 0 || iQuit < 0) fail('must call app.relaunch() then app.quit()');
if (!(iPersist < iRelaunch)) fail('must force-persist BEFORE app.relaunch (else the live session is lost)');
if (!(iRelaunch < iQuit)) fail('app.relaunch() must precede app.quit()');
if (!/memRestartInFlight/.test(fn)) fail('triggerMemPressureRestart must be re-entrancy guarded');

                                                                                     
if (!/'cab:force-persist-now'/.test(preload)) fail('preload CAB_CHANNELS must include cab:force-persist-now');
if (!/addEventListener\('cab:force-persist-now'/.test(app)) fail('App.tsx must listen for cab:force-persist-now');
if (!/forcePersistNow\(/.test(app)) fail('App.tsx handler must call forcePersistNow()');
if (!/removeEventListener\('cab:force-persist-now'/.test(app)) fail('App.tsx must remove the cab:force-persist-now listener on cleanup');
if (!/export async function forcePersistNow\(sessionId\?: string\): Promise<boolean>/.test(store)) fail('sessions.ts must export async forcePersistNow()');
if (!/if \(persistInFlight\) \{[\s\S]{0,500}await persistInFlight/.test(store)) fail('forcePersistNow must serialize behind any older in-flight snapshot');
if (!/const p = flushPersist\(\);[\s\S]{0,300}durable = await p;[\s\S]{0,80}return durable;/.test(store)) fail('forcePersistNow must await and return the current whole-store flush result');
if (!/finally \{[\s\S]{0,500}if \(!durable \|\| persistTrailing\)[\s\S]{0,120}schedulePersist\(\)/.test(store)) fail('forcePersistNow must reschedule failed or trailing mutations');

                                           
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(fs.readFileSync(path.join(root, 'scripts/check-mem-killswitch.mjs'), 'utf8'))) fail('this guard contains an em/en dash');

console.log('check:mem-killswitch OK');
