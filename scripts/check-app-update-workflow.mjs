import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const preload = fs.readFileSync('electron/preload.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const about = fs.readFileSync('src/components/AboutModal.tsx', 'utf8');
const titleBar = fs.readFileSync('src/components/TitleBar.tsx', 'utf8');
const pack = fs.readFileSync('scripts/package.mjs', 'utf8');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(!main.includes('autoUpdater.setFeedURL'), 'app update workflow must not depend on Electron autoUpdater feeds');
assert(main.includes('type AppUpdateManifest'), 'main must define manifest update type');
assert(main.includes("ipcMain.handle('app:updateStatus'"), 'main must expose update status IPC');
assert(main.includes("ipcMain.handle('app:stageUpdate'"), 'main must expose stage update IPC');
assert(main.includes("ipcMain.handle('app:applyUpdate'"), 'main must expose apply update IPC');
assert(main.includes("ipcMain.handle('app:rollbackUpdate'"), 'main must expose rollback update IPC');
assert(main.includes('artifact sha256 mismatch'), 'stage path must verify sha256 when provided');
assert(main.includes('ALLOWED_UPDATE_HOSTS'), 'remote manifests/artifacts must have host pinning');
assert(main.includes("name: 'app_update_check'"), 'agent update check tool missing');
assert(main.includes("app_update_apply: 'high'"), 'agent apply tool must be high risk');
assert(main.includes('rollbackPath'), 'rollback metadata must be persisted');
assert(preload.includes('updateStatus: () => ipcRenderer.invoke'), 'preload must expose updateStatus');
assert(preload.includes('stageUpdate: () => ipcRenderer.invoke'), 'preload must expose stageUpdate');
assert(preload.includes('rollbackUpdate: () => ipcRenderer.invoke'), 'preload must expose rollbackUpdate');
assert(types.includes('rollbackAvailable?: boolean'), 'types must expose rollback availability');
assert(about.includes('Stage update') && about.includes('Restart to update'), 'About modal must stage before apply');
assert(about.includes('Roll back previous build'), 'About modal must expose rollback button');
const updateAwareness = titleBar.slice(
  titleBar.indexOf('// Update awareness:'),
  titleBar.indexOf('const updateReady =', titleBar.indexOf('// Update awareness:')),
);
assert(!updateAwareness.includes('onUpdaterState?.(() => void probe())'),
  'staging progress must not recursively invoke updateStatus on every 100ms event');
assert(/onUpdaterState\?\.\(\(state\)\s*=>[\s\S]*state\.state === 'staged'/.test(updateAwareness),
  'TitleBar must refresh update status only from a terminal updater event');
assert(pack.includes('releaseManifest') && pack.includes('artifactSha256'), 'package script must emit release manifest with artifact hash');
assert(pack.includes("const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))"), 'package script must read package.json');
assert(pack.includes("const DEFAULT_VERSION = pkg.version || '0.1.0'"), 'package script default version must come from package.json');
assert(/manifest-based update check\/stage\/apply \+ rollback/i.test(done), 'done ledger must record update workflow');
assert(!/Remaining: manifest-based update check\/stage\/apply \+ rollback/i.test(roadmap), 'roadmap must not leave completed update workflow as remaining');

console.log('app update workflow contract checks passed');
