import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const preload = fs.readFileSync('electron/preload.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const modal = fs.readFileSync('src/components/PluginsModal.tsx', 'utf8');
const preview = fs.readFileSync('src/components/DXTPreviewModal.tsx', 'utf8');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(main.includes('PLUGIN_STATE_FILE'), 'missing host-owned plugin state file constant');
assert(main.includes('function readPluginState'), 'missing plugin state reader');
assert(main.includes('function writePluginState'), 'missing plugin state writer');
assert(main.includes("ipcMain.handle('plugins:previewUpdate'"), 'missing previewUpdate IPC');
assert(main.includes("'plugins:commitUpdatePreview'"), 'missing commitUpdatePreview IPC');
assert(main.includes("path.basename(stagedResolved).startsWith('cab-plugin-update-')"), 'update commit must reject non-update staging dirs');
assert(main.includes('expectedCurrentManifestHash'), 'update preview must carry expected current manifest hash');
assert(main.includes('current manifest changed since preview'), 'commit must reject stale previews');
assert(main.includes('plugin missing or deleted since preview'), 'commit must fail if plugin was deleted');
assert(main.includes('await withPluginOpLock'), 'plugin update/delete/toggle paths must share per-plugin lock helper');
assert(main.includes('writeFileAtomic'), 'manifest replacement must be atomic');
assert(main.includes('cab-plugin-update-'), 'temp update prefix missing');
assert(main.includes('sourceUrl'), 'host-owned sourceUrl missing from plugin list/update flow');
assert(!/mcp_(?!_)/.test(main.match(/previewUpdate[\s\S]{0,2500}commitUpdatePreview/)?.[0] || ''), 'update flow must not add single-underscore mcp tools');

assert(preload.includes('previewUpdate:'), 'preload missing previewUpdate');
assert(preload.includes('commitUpdatePreview:'), 'preload missing commitUpdatePreview');
assert(types.includes('sourceUrl?: string'), 'types missing sourceUrl');
assert(types.includes('previewUpdate:'), 'types missing previewUpdate');
assert(types.includes('commitUpdatePreview:'), 'types missing commitUpdatePreview');
assert(types.includes("mode?: 'install' | 'update'"), 'preview type missing mode');

assert(modal.includes('updatePlugin('), 'PluginsModal missing update action');
assert(modal.includes('busyUpdateName'), 'PluginsModal missing update busy state');
assert(modal.includes('commitUpdatePreview'), 'PluginsModal confirm must route update commit');
assert(modal.includes('p.sourceUrl'), 'PluginsModal must display/enable host-owned sourceUrl');
assert(modal.includes('RefreshCw'), 'PluginsModal update icon missing');
assert(preview.includes('Update plugin?'), 'preview modal missing update title');
assert(preview.includes('Current version'), 'preview modal missing current version');
assert(preview.includes('Next version'), 'preview modal missing next version');

assert(!/Auto-update plugins/.test(roadmap), 'plugin update item still in live roadmap');
assert(/Auto-update plugins/.test(done), 'done ledger missing plugin update entry');

console.log('plugin update contract checks passed');
