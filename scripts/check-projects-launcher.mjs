                                                                                
                                                                         
                                                                                
                                                                               
                                                                           
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (p) => readFileSync(path.join(root, p), 'utf8');
const launchers = R('src/lib/projectLaunchers.ts');
const app = R('src/App.tsx');
const bar = R('src/components/SessionsBar.tsx');
const modal = R('src/components/ProjectsModal.tsx');
const main = R('electron/main.ts');
const fail = (m) => { console.error(`check-projects-launcher: FAIL - ${m}`); process.exit(1); };

                                                                   
if (!/export const BUILTIN_LAUNCHERS/.test(launchers)) fail('projectLaunchers.ts must export BUILTIN_LAUNCHERS');
if (!/id: 'elxr'/.test(launchers) || !/id: 'vantage'/.test(launchers)) {
  fail('BUILTIN_LAUNCHERS must include both elxr and vantage');
}

                                                                                  
                                                                                    
if (!/BUILTIN_LAUNCHERS/.test(bar)) fail('the Apps menu must still render the built-in dashboards (ELXR/VANTAGE)');
if (!/aria-label="Open Grok"/.test(bar)) fail('the Grok studio entry (aria-label="Open Grok") must remain');
if (/Add a project|Manage projects/.test(bar)) fail('the Apps menu must NOT contain the Projects section anymore (operator removed it)');
if (/onLaunchProjectWorkspace/.test(bar)) fail('SessionsBar must no longer wire onLaunchProjectWorkspace (Projects removed from the Apps menu)');

                                                                              
                                                                                   
                                              
if (/const launchProjectWorkspace = useCallback/.test(app)) fail('App.tsx should no longer define launchProjectWorkspace (Projects removed from the Apps menu)');
if (!/setProjectsOpen\(true\)/.test(app)) fail('Projects must still be reachable (setProjectsOpen) from elsewhere (e.g. the left rail)');

                                                                                      
if (!/window\.api\.workspace\.pick\(\)/.test(modal)) fail('ProjectsModal must still offer a workspace folder picker');
if (!/projects\.update\([\s\S]{0,80}workspaceDir/.test(modal)) fail('ProjectsModal must still persist workspaceDir via projects.update');

                                                                         
if (!/patch\.workspaceDir/.test(main)) fail('projects:update must still whitelist workspaceDir');

console.log('check-projects-launcher: OK');
