                                                                                     
                                                                               
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (p) => readFileSync(path.join(root, p), 'utf8');
const lib = R('src/lib/sessionWorkspaceGroups.ts');
const store = R('src/stores/sessions.ts');
const sidebar = R('src/components/LeftSidebar.tsx');
const bar = R('src/components/SessionsBar.tsx');
const fail = (m) => { console.error(`check-workspace-grouping: FAIL - ${m}`); process.exit(1); };

                              
for (const fn of ['groupSessionsByWorkspaceDir', 'normalizeWorkspaceKey', 'workspaceLabel']) {
  if (!new RegExp(`export function ${fn}\\b`).test(lib)) fail(`sessionWorkspaceGroups.ts must export ${fn}`);
}
                                   
if (!/\(a\.key === ''[\s\S]{0,40}\(b\.key === ''/.test(lib)) fail('the no-workspace group must sort LAST');

                                 
if (!/workspaceGroupCollapsed: Record<string, boolean>;/.test(store)) fail('store must declare workspaceGroupCollapsed');
if (!/groupSessionsByWorkspace: boolean;/.test(store)) fail('store must declare groupSessionsByWorkspace');
if (!/setWorkspaceGroupCollapsed\(key, collapsed\)/.test(store)) fail('store must implement setWorkspaceGroupCollapsed');
if (!/setGroupSessionsByWorkspace\(on\)/.test(store)) fail('store must implement setGroupSessionsByWorkspace');
if (!/settings\.workspaceGroupCollapsed/.test(store) || !/settings\.groupSessionsByWorkspace === true/.test(store)) {
  fail('load() must read workspaceGroupCollapsed + groupSessionsByWorkspace from settings');
}

                                                                         
if (!/groupSessionsByWorkspaceDir/.test(sidebar)) fail('LeftSidebar must use groupSessionsByWorkspaceDir');
if (!/groupSessionsByWorkspace/.test(sidebar)) fail('LeftSidebar must gate the section on groupSessionsByWorkspace');
if (!/setWorkspaceGroupCollapsed/.test(sidebar)) fail('LeftSidebar must wire collapse via setWorkspaceGroupCollapsed');

                           
if (!/setGroupSessionsByWorkspace/.test(bar)) fail('SessionsBar must offer a Group-by-workspace toggle');

console.log('check-workspace-grouping: OK');
