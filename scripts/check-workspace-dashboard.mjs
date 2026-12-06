                                                                                  
                                                                                
                                                                                     
                                                                                 
                                                                                      
                                                        
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:workspace-dashboard FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

                                                                                 
const main = read('electron/main.ts');
if (!/const dashboardsFile = path\.join\(userDataDir, 'dashboards\.json'\)/.test(main)) fail('main.ts missing the dashboards.json registry file');
if (!/interface DashboardRec\b/.test(main)) fail('main.ts missing DashboardRec');
if (!/function dashboardsRead\(\)/.test(main) || !/function dashboardsWrite\(/.test(main)) fail('main.ts missing dashboardsRead/dashboardsWrite');
if (!/function dashboardFind\(/.test(main)) fail('main.ts missing dashboardFind (keyed by workspaceDir)');
if (!/function emitDashboardsChanged\(\)/.test(main)) fail('main.ts missing emitDashboardsChanged');
if (!/const DASHBOARD_HTML_CAP =/.test(main)) fail('main.ts must cap dashboard html size');
if (!/function dashboardMirrorToWorkspace\(/.test(main)) fail('main.ts must mirror the html into the workspace (.apex/dashboard.html) so it belongs to the workspace');
                                                                                    
                                                                                      
if (!/name: 'dashboard'/.test(main)) fail('main.ts missing the dashboard tool definition');
const def = main.slice(main.indexOf("name: 'dashboard'"));
for (const a of ['get', 'set', 'rename', 'remove', 'list']) if (!def.slice(0, 2600).includes(`'${a}'`)) fail(`dashboard tool schema must offer the '${a}' action`);
if (!/function dashNewId\(/.test(main)) fail('main.ts missing dashNewId (unique id per dashboard so a workspace can hold multiple)');
if (!/function dashboardsForWorkspace\(/.test(main)) fail('main.ts missing dashboardsForWorkspace (list multiple dashboards per workspace)');
if (!/if \(name === 'dashboard'\)/.test(main)) fail('main.ts missing the dashboard tool dispatch');
const disp = (main.match(/if \(name === 'dashboard'\)\s*\{[\s\S]*?\n {4}\}/) || [''])[0];
if (!/readSessionWorkspaceDir\(sessionId\)/.test(disp)) fail('the dashboard tool must operate on the SESSION workspace (readSessionWorkspaceDir)');
if (!/dashBasename\(ws\)/.test(disp)) fail('the dashboard tool must default the name to the workspace folder basename');
if (!/DASHBOARD_HTML_CAP/.test(disp)) fail("the dashboard tool set action must enforce the html cap");
if (!/emitDashboardsChanged\(\)/.test(disp)) fail('the dashboard tool must emit dashboards:changed on set/rename/remove');
                                                                                       
for (const ch of ['dashboards:list', 'dashboards:get', 'dashboards:rename', 'dashboards:remove', 'dashboards:create', 'dashboards:importFile', 'dashboards:duplicate']) {
  if (!new RegExp(`ipcMain\\.handle\\('${ch.replace(':', ':')}'`).test(main)) fail(`main.ts missing IPC handler ${ch}`);
}
                                                                                   
if (!/ipcMain\.handle\('dashboards:rename',\s*\(_e,\s*id:/.test(main)) fail('dashboards:rename must be id-keyed');
if (!/ipcMain\.handle\('dashboards:remove',\s*\(_e,\s*id:/.test(main)) fail('dashboards:remove must be id-keyed');

                                                                                
const preload = read('electron/preload.ts');
if (!/dashboards:\s*\{/.test(preload)) fail('preload.ts missing the dashboards bridge');
for (const ch of ['dashboards:list', 'dashboards:get', 'dashboards:rename', 'dashboards:remove', 'dashboards:create', 'dashboards:importFile', 'dashboards:duplicate', 'dashboards:changed']) {
  if (!preload.includes(ch)) fail(`preload.ts dashboards bridge missing ${ch}`);
}

                                                                                 
const types = read('src/types.ts');
if (!/export interface Dashboard \{/.test(types)) fail('types.ts missing the Dashboard interface');
if (!/appView\?:\s*'vantage' \| 'elxr' \| 'dashboard'/.test(types)) fail("types.ts Session.appView must include 'dashboard'");
if (!/dashboards:\s*\{[\s\S]{0,1400}list:\s*\(\)\s*=>[\s\S]{0,1400}onChanged:/.test(types)) fail('types.ts window.api.dashboards contract missing');
for (const m of ['create:', 'importFile:', 'duplicate:']) if (!new RegExp(`dashboards:\\s*\\{[\\s\\S]{0,1400}${m}`).test(types)) fail(`types.ts window.api.dashboards missing ${m} (operator create/upload)`);

                                                                                 
const app = read('src/App.tsx');
if (!/const openDashboard = useCallback\(/.test(app)) fail('App.tsx missing openDashboard (open-or-focus a dashboard app-view)');
if (!/appView:\s*'dashboard'/.test(app)) fail('App.tsx openDashboard must create an appView:dashboard session');
if (!/<DashboardView workspaceDir=\{activeAppViewWorkspace\}/.test(app)) fail('App.tsx render switch must render <DashboardView> for the dashboard app-view');
if (!/onOpenDashboard=\{openDashboard\}/.test(app)) fail('App.tsx must wire onOpenDashboard to the SessionsBar');

                                                                                  
const view = read('src/components/dashboard/DashboardView.tsx');
if (!/sandbox="allow-scripts"/.test(view)) fail('DashboardView must render the html in a sandboxed iframe (allow-scripts)');
if (/sandbox="[^"]*allow-same-origin/.test(view)) fail('DashboardView sandbox attribute must NOT include allow-same-origin (that would let dashboard html reach Apex)');
if (!/dashboards\?\.onChanged/.test(view)) fail('DashboardView must live-reload on dashboards:changed');
if (!/srcDoc=\{withDashboardCsp\(dashboard\.html\)\}/.test(view)) fail('DashboardView must render CSP-wrapped dashboard html via srcDoc');

                                                                                  
const bar = read('src/components/SessionsBar.tsx');
if (!/window\.api\.dashboards\?\.list/.test(bar)) fail('SessionsBar must load the dashboards list');
if (!/window\.api\.dashboards\?\.onChanged/.test(bar)) fail('SessionsBar must refresh the dashboards list on change');
if (!/dashboards\.map\(\(d\)/.test(bar)) fail('SessionsBar must render the workspace dashboards in the Dashboards section');
if (!/onContextMenu=\{openCtx\}/.test(bar)) fail('SessionsBar dashboard rows must support right-click (ContextMenu)');
if (!/renameDashboard\(d\)/.test(bar) || !/removeDashboard\(d\)/.test(bar)) fail('SessionsBar dashboard context menu must offer Rename + Remove');
if (!/duplicateDashboard\(d\)/.test(bar)) fail('SessionsBar dashboard context menu must offer Duplicate');
if (!/onOpenDashboard\?\.\(d\.id, d\.name\)/.test(bar)) fail('SessionsBar must open a dashboard by id + name (multiple per workspace)');
                                                         
if (!/newDashboard\(\)/.test(bar) || !/dashboards(\?\.|\.)\s*create/.test(bar)) fail('SessionsBar must offer New dashboard (dashboards.create)');
if (!/uploadHtml\(\)/.test(bar) || !/dashboards(\?\.|\.)\s*importFile/.test(bar)) fail('SessionsBar must offer Upload HTML (dashboards.importFile)');
                                               
                                                                                   
if (/Add a project|Manage projects/.test(bar)) fail('SessionsBar Apps menu must NOT contain the Projects section anymore');

                                                                         
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-workspace-dashboard.mjs'))) fail('this guard contains an em/en dash');
if (DASH_RE.test(view)) fail('DashboardView.tsx contains an em/en dash (house rule)');

console.log('check:workspace-dashboard OK');
