                                                                                 
                                                                               
                                                                           
                                                                             
                                       
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fails = 0;
function assert(cond, msg) { if (!cond) { console.error('FAIL: ' + msg); fails++; } }

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const modal = read('src/components/PersonaModal.tsx');
const app = read('src/App.tsx');
const slash = read('src/lib/slashCommands.ts');

                                                                               
assert(/personasFile = path\.join\(userDataDir, 'personas\.json'\)/.test(main), 'personas.json store path must exist');
assert(/interface WorkspacePersona/.test(main), 'WorkspacePersona interface must exist in main');
assert(/function normalizeWsKey/.test(main), 'normalizeWsKey must exist (per-workspace keying)');
assert(/function loadWorkspacePersona/.test(main), 'loadWorkspacePersona must exist');
assert(/function upsertWorkspacePersona/.test(main), 'upsertWorkspacePersona must exist');
assert(/function autoEvolvePersona/.test(main), 'autoEvolvePersona must exist (auto-grow at boundaries)');
                                                                                 
assert(/win32' \? r\.toLowerCase\(\)/.test(main), 'workspace key must be case-normalized on win32');

                                                                               
assert(/function buildPersonaBlock\(workspaceDir\?: string\)/.test(main), 'buildPersonaBlock must take a workspace dir');
assert(/loadWorkspacePersona\(workspaceDir\)/.test(main), 'buildPersonaBlock must load the per-workspace persona');
assert(/THIS IS YOUR EVOLVING IDENTITY/.test(main), 'the self block must tell the session it owns + evolves this identity');
assert(/buildPersonaBlock\(ws\)/.test(main), 'call site must pass the session workspace dir');

                                                                               
assert(/name: 'persona_update'/.test(main), 'persona_update tool must be defined');
assert(/persona_update: 'low'/.test(main), 'persona_update must have a risk level');
assert(/if \(name === 'persona_update'\)/.test(main), 'persona_update dispatch must exist');
assert(/readSessionWorkspaceDir\(sessionId\)/.test(main), 'persona_update must resolve the per-workspace target');

                                                                               
assert((main.match(/autoEvolvePersona\(/g) || []).length >= 3, 'autoEvolvePersona must be wired at session-end paths (def + 2 calls)');

                                                                               
assert(/ipcMain\.handle\('persona:get'/.test(main), 'persona:get IPC must exist');
assert(/ipcMain\.handle\('persona:set'/.test(main), 'persona:set IPC must exist');
assert(/persona: \{/.test(preload) && /'persona:get'/.test(preload) && /'persona:set'/.test(preload), 'preload must bridge persona get/set');

                                                                               
assert(/export interface WorkspacePersona/.test(types), 'WorkspacePersona type must be exported to the renderer');
assert(/persona: \{/.test(types), 'window.api.persona must be typed');
assert(/export function PersonaModal/.test(modal), 'PersonaModal component must exist');
assert(/window\.api\.persona\s*[\s\S]{0,8}\.get/.test(modal) && /window\.api\.persona\.set/.test(modal), 'PersonaModal must use the persona bridge');
assert(/PersonaModal/.test(app) && /personaOpen/.test(app), 'PersonaModal must be mounted in App');
assert(/persona: \(\) => setPersonaOpen\(true\)/.test(app), 'open-modal map must route persona');
assert(/name: '\/persona'/.test(slash), '/persona slash command must exist');

if (fails) { console.error(`\n${fails} persona check(s) failed.`); process.exit(1); }
console.log('check-workspace-persona: OK');
