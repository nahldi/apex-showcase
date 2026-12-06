import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const assert = (cond, msg) => {
  if (!cond) {
    console.error(msg);
    process.exit(1);
  }
};

const packageJson = read('package.json');
const packager = read('scripts/package.mjs');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const settings = read('src/components/SettingsPage.tsx');

assert(/"check:chrome-connector": "node scripts\/check-chrome-connector\.mjs"/.test(packageJson), 'package.json must expose check:chrome-connector');
assert(/CHROME_CONNECTOR_RESOURCE_SRC/.test(packager), 'packager must name the Chrome connector resource source');
const extraResourceList = packager.match(/const packagerOptions\s*=\s*\{[\s\S]*?extraResource:\s*\[([^\]]*)\]/)?.[1];
assert(extraResourceList, 'packager must pass an extraResource list to Electron Packager');
const extraResources = extraResourceList.split(',').map((entry) => entry.trim()).filter(Boolean);
assert(extraResources.includes('CHROME_CONNECTOR_RESOURCE_SRC'), 'packager must ship chrome-connector as an extra resource');
assert(extraResources.filter((entry) => entry === 'CHROME_CONNECTOR_RESOURCE_SRC').length === 1, 'packager must ship chrome-connector exactly once');
for (const file of ['manifest.json', 'popup.html', 'popup.js', 'icon.png']) {
  assert(fs.existsSync(path.join(root, 'chrome-connector', file)), `packaged chrome-connector source is missing ${file}`);
}
assert(/function chromeConnectorDir\(\)/.test(main), 'main must resolve the Chrome connector folder for dev and packaged builds');
assert(/ipcMain\.handle\('app:openChromeConnector'/.test(main), 'main must expose app:openChromeConnector');
assert(/openChromeConnector: \(\) => ipcRenderer\.invoke\('app:openChromeConnector'\)/.test(preload), 'preload must expose app.openChromeConnector');
assert(/openChromeConnector: \(\) => Promise<\{ ok: boolean; path\?: string; error\?: string \}>/.test(types), 'types must include app.openChromeConnector');
assert(/cab:open-modal', \{ detail: 'cookie-sync'/.test(settings), 'Chrome settings tab must open the import-cookie modal');
assert(/window\.api\.app\.openChromeConnector\(\)/.test(settings), 'Chrome settings tab must open the connector folder');

console.log('chrome connector contract OK');
