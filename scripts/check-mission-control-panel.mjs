#!/usr/bin/env node
                                                                            
                                                                             
                                                                    
                                                                         
                                                                           
                                                                           
                                                               
                                                                           
                                                                 
                                                                           
                             
                                                                      
                                                                            
                                                                    
                                                                           
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

let failures = 0;
function assert(cond, msg) {
  if (cond) {
    console.log(`  ok - ${msg}`);
  } else {
    console.error(`  FAIL - ${msg}`);
    failures++;
  }
}

                                                                                                                           
const panelPath = 'src/components/MissionControlPanel.tsx';
assert(existsSync(path.join(root, panelPath)), `${panelPath} exists`);
const panel = existsSync(path.join(root, panelPath)) ? read(panelPath) : '';

                                                                               
assert(/window\.api\.workflow\.recent\(\)/.test(panel), 'panel backfills via window.api.workflow.recent()');
assert(/window\.api\.workflow\.onEvent\(/.test(panel), 'panel subscribes via window.api.workflow.onEvent()');
assert(/window\.api\.agents\?\.globalRoster\(\)/.test(panel), 'panel seeds lanes via window.api.agents.globalRoster()');
                           
assert(/window\.api\.orchestrator\?\.headroom\(\)/.test(panel), 'panel reads window.api.orchestrator.headroom()');
                                                                   
assert(/window\.api\.activity\b/.test(panel) && /listErrors/.test(panel), 'panel reads app errors via window.api.activity.listErrors()');
                                                                                            
assert(
  /Work Swarm/.test(panel)
    && /Recent handoffs/.test(panel)
    && /Provider headroom/.test(panel)
    && /Recent problems/.test(panel),
  'panel renders live swarm, handoff, headroom, and failure sections',
);

                                                                                               
assert(/const\s+timer\s*=\s*setInterval\(refresh,\s*POLL_MS\)/.test(panel), 'panel polls on an interval while open');
assert(/clearInterval\(timer\)/.test(panel), 'panel clears its poll interval on unmount');
assert(
  /offWorkflow\?\.\(\)/.test(panel) && /offRoster\?\.\(\)/.test(panel),
  'panel unsubscribes workflow and roster live feeds on unmount',
);

                                                                                           
const app = read('src/App.tsx');
assert(/import\s*\{\s*MissionControlPanel\s*\}\s*from\s*'\.\/components\/MissionControlPanel'/.test(app), 'App.tsx imports MissionControlPanel');
assert(/missionControl:\s*\(\)\s*=>[^\n]*openMissionControlWindow/.test(app), "App.tsx openMap 'missionControl' opens the pop-out window");
assert(/'mission-control':\s*\(\)\s*=>[^\n]*openMissionControlWindow/.test(app), "App.tsx openMap 'mission-control' alias opens the pop-out window");
assert(
  /window\.location\.hash\s*===\s*'#\/mission'/.test(app)
    && /<MissionControlPanel\s+onClose=\{\(\)\s*=>\s*window\.close\(\)\}/.test(app),
  'App.tsx renders MissionControlPanel standalone at #/mission (onClose closes the window)',
);
assert(!/setMissionControlOpen/.test(app), 'the old in-app drawer state is fully removed from App.tsx');

                                                                                                                         
const sessionsBar = read('src/components/SessionsBar.tsx');
assert(
  /aria-label="Open Mission Control"/.test(sessionsBar) && /openMissionControlWindow/.test(sessionsBar),
  'SessionsBar Apps launcher opens the Mission Control pop-out window',
);
const slash = read('src/lib/slashCommands.ts');
assert(/'\/mission'/.test(slash) && /openMissionControlWindow/.test(slash), '/mission slash command opens the pop-out window');
assert(!/openModal\('mission-control'\)/.test(slash), '/mission no longer routes through the drawer openModal path');

                                                                                         
                                                                            
                                                                        
const main = read('electron/main.ts');
for (const channel of ['agents:global-roster', 'orchestrator:headroom', 'errors:list']) {
  assert(new RegExp(`ipcMain\\.handle\\('${channel}'`).test(main), `electron/main.ts registers ipcMain.handle('${channel}')`);
}
                                                               
const types = read('src/types.ts');
assert(/globalRoster:\s*\(\)\s*=>\s*Promise<GlobalAgentRosterEntry\[\]>/.test(types), 'window.api.agents.globalRoster typed in src/types.ts');
assert(/headroom:\s*\(sessionId\?:\s*string\)\s*=>\s*Promise<ProviderHeadroom\[\]>/.test(types), 'window.api.orchestrator.headroom typed in src/types.ts');
assert(/listErrors\?:\s*\(opts\?:/.test(types), 'window.api.activity.listErrors typed in src/types.ts');

                                                                                                            
const sessionsStore = read('src/stores/sessions.ts');
const unloadStart = sessionsStore.indexOf("window.addEventListener('beforeunload'");
const unloadBlock = unloadStart >= 0 ? sessionsStore.slice(unloadStart, unloadStart + 1_200) : '';
const hydrationGuard = unloadBlock.indexOf('if (!useSessions.getState().loaded) return;');
const unloadFlush = unloadBlock.indexOf('void forcePersistNow();');
assert(
  hydrationGuard >= 0 && unloadFlush > hydrationGuard,
  'unhydrated pop-out unload returns before forcePersistNow can write an empty session store',
);

if (failures > 0) {
  console.error(`\ncheck-mission-control-panel: ${failures} assertion(s) FAILED`);
  process.exit(1);
}
console.log('\ncheck-mission-control-panel: all assertions passed');
