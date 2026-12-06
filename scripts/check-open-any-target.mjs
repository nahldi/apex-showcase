import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const preload = fs.readFileSync('electron/preload.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const browser = fs.readFileSync('src/components/BrowserPane.tsx', 'utf8').replace(/\r\n/g, '\n');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(main.includes("ipcMain.handle('workspace:openPath'"), 'main must expose workspace:openPath');
assert(main.includes("shell.openPath(p)"), 'workspace:openPath must use Electron shell.openPath');
assert(main.includes('showMessageBox') && main.includes('Open file or app'), 'picker must branch file/app vs folder');
assert(main.includes("properties: ['openFile']"), 'file/app picker must use openFile without openDirectory');
assert(main.includes("properties: ['openDirectory']"), 'folder picker must keep openDirectory path');
assert(main.includes(".lnk") && main.includes(".url"), 'picker must classify Windows shortcuts and URL files');

assert(preload.includes('openPath: (p: string)') && preload.includes("ipcRenderer.invoke('workspace:openPath'"), 'preload must expose workspace.openPath');
assert(types.includes('openPath: (p: string) => Promise<{ ok: boolean; error?: string }>'), 'types must expose workspace.openPath');
                                                                                 
                                                                                 
                                                                                     
                                                                                    
assert(browser.includes('openPickedExecutable(r.path)'), 'BrowserPane folder button must route picked targets through openPickedExecutable (embed .exe / fallback openPath)');
assert(browser.includes('window.api.workspace.openPath(p)'), 'openPickedExecutable must fall back to openPath for non-embeddable targets');
assert(!browser.includes("if (r.kind === 'exe') {\n                  window.api.workspace.openInExplorer"), 'BrowserPane must not launch exe via openInExplorer');
assert(!/Open any local target from BrowserPane/.test(roadmap), 'completed open-any-target item must be pruned from live roadmap');
assert(/open any local target/.test(done), 'done ledger must record open-any-target fix');

console.log('open-any-target contract checks passed');
