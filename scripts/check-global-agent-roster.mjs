#!/usr/bin/env node
                             
  
                                                                                
                                                                           
                               
                                                                           
                                                                             
                                                                           
                                                                            
                                                                        
                                                                                
                                      
                                                                               
                                                                                
                                                                                 
                                                             
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const app = read('src/App.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const roster = read('src/components/GlobalAgentRoster.tsx');

let failed = 0;
const check = (name, ok, hint) => {
  if (ok) { console.log(`  ok  ${name}`); return; }
  failed++;
  console.error(`FAIL  ${name}${hint ? `\n      ${hint}` : ''}`);
};

                                                                                                                      
check(
  "main: 'agents:global-roster' IPC handler registered",
  main.includes("ipcMain.handle('agents:global-roster'"),
);

                                                                             
                                                                
const fnStart = main.indexOf('function globalAgentRoster()');
const fnEnd = fnStart >= 0 ? main.indexOf("ipcMain.handle('agents:global-roster'", fnStart) : -1;
const fnBody = fnStart >= 0 && fnEnd > fnStart ? main.slice(fnStart, fnEnd) : '';
check('main: globalAgentRoster() aggregate function exists', fnBody.length > 0);
check(
  'main: aggregate reads the authoritative subagentJobs registry',
  fnBody.includes('subagentJobs.values()'),
);
check(
  'main: aggregate filters through exact physical liveness',
  /\.filter\(\(job\) => physicallyActiveWorkers\.has\(job\.id\)\)/.test(fnBody),
);
check(
  'main: aggregate is CROSS-SESSION (no parentSessionId equality filter in the aggregate)',
  fnBody.length > 0 && !/parentSessionId\s*===/.test(fnBody),
  'the global roster must NOT be narrowed to a single session — that is what the per-session count is for',
);
check(
  'main: aggregate resolves human sessionTitle (falls back to id)',
  fnBody.includes('sessionTitle') && fnBody.includes('titleById'),
);
for (const field of ['jobId', 'parentSessionId', 'title', 'model', 'provider', 'effort', 'elapsedMs']) {
  check(`main: aggregate entry carries ${field}`, fnBody.includes(field));
}

                                                                                                                    
check(
  "main: pushGlobalAgentRoster broadcasts 'agents:global-roster-changed' to ALL windows",
  /function pushGlobalAgentRoster[\s\S]{0,600}BrowserWindow\.getAllWindows\(\)[\s\S]{0,200}agents:global-roster-changed/.test(main),
);
check(
  'main: pushWorkerCount (every spawn/finish path) triggers the global push',
  /function pushWorkerCount[\s\S]{0,400}pushGlobalAgentRoster\(\)/.test(main),
  'the live update must ride the SAME start/finish emit path as the existing per-session count',
);

                                                                                                                                                                                      
check(
  "preload: agents.globalRoster invokes 'agents:global-roster'",
  preload.includes("ipcRenderer.invoke('agents:global-roster')"),
);
check(
  "preload: agents.onGlobalRoster subscribes to 'agents:global-roster-changed'",
  preload.includes("ipcRenderer.on('agents:global-roster-changed'") &&
    preload.includes("ipcRenderer.removeListener('agents:global-roster-changed'"),
);

                                                                                                                                                                            
check(
  'types: GlobalAgentRosterEntry exported',
  types.includes('export interface GlobalAgentRosterEntry'),
);
check(
  'types: window.api.agents namespace typed (globalRoster + onGlobalRoster)',
  /agents:\s*{[\s\S]{0,400}globalRoster[\s\S]{0,400}onGlobalRoster/.test(types),
);

                                                                                                            
check(
  'SessionsBar: imports GlobalAgentRoster',
  /import GlobalAgentRoster from '\.\/GlobalAgentRoster'/.test(sessionsBar),
);
check('SessionsBar: renders the horizontal roster trigger', sessionsBar.includes('<GlobalAgentRoster />'));
check('SessionsBar: renders the vertical roster trigger', sessionsBar.includes('<GlobalAgentRoster vertical />'));
check(
  'App: does not mount a second floating GlobalAgentRoster over chat controls',
  !app.includes('<GlobalAgentRoster') && !/import GlobalAgentRoster/.test(app),
);

                                                                                                                    
check(
  'roster: consumes the live push (onGlobalRoster subscription)',
  roster.includes('onGlobalRoster'),
);
check(
  'roster: snapshot fetch via globalRoster()',
  roster.includes('globalRoster()'),
);
check(
  'roster: short-interval poll fallback exists',
  /setInterval\([^)]*POLL_MS\)/.test(roster) || /setInterval\(fetchNow/.test(roster),
);
check(
  'roster: hidden only when nothing to show (0 running AND no recent failures); recent failures stay visible',
  /count === 0 && failedShown\.length === 0\) return null/.test(roster),
);
check(
  'roster: groups by session and shows model/provider + live elapsed',
  roster.includes('parentSessionId') &&
    roster.includes('providerLabel') &&
    roster.includes('formatElapsed'),
);

if (failed) {
  console.error(`\ncheck-global-agent-roster: ${failed} check(s) FAILED`);
  process.exit(1);
}
console.log('check-global-agent-roster: all green');
