import fs from 'node:fs';

const read = (path) => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const app = read('src/App.tsx');
const modal = read('src/components/TerminalModal.tsx');
const activity = read('src/components/ActivityPanel.tsx');

const failures = [];
const has = (source, pattern, message) => {
  if (!(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern))) failures.push(message);
};
const lacks = (source, pattern, message) => {
  if (pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern)) failures.push(message);
};

has(types, /export interface AgentTerminal\s*\{/, 'types must export the main-owned terminal descriptor');
has(types, /export interface TerminalDataEvent\s*\{[\s\S]*?seq:\s*number;[\s\S]*?data:\s*string;/, 'types must carry sequenced generic terminal data');
has(types, /terminal:\s*\{[\s\S]*?list:[\s\S]*?create:[\s\S]*?attach:[\s\S]*?detach:[\s\S]*?input:[\s\S]*?resize:[\s\S]*?interrupt:[\s\S]*?close:[\s\S]*?show:[\s\S]*?pin:/, 'window API must expose the complete terminal registry contract');

for (const verb of ['list', 'create', 'attach', 'detach', 'input', 'resize', 'interrupt', 'close', 'show', 'pin']) {
  has(preload, `ipcRenderer.invoke('terminal:${verb}'`, `preload missing terminal:${verb}`);
}
has(preload, "ipcRenderer.on('terminal:data'", 'preload must subscribe to the generic terminal:data event');
has(preload, "ipcRenderer.on('terminal:exit'", 'preload must subscribe to the generic terminal:exit event');
lacks(preload, /`terminal:data:\$\{id\}`/, 'terminal data must not use per-id dynamic channels');

has(app, "window.addEventListener('cab:open-terminal'", 'App must route cab:open-terminal requests');
has(app, /<TerminalModal[\s\S]*?requestedId=\{terminalRequestedId\}/, 'App must pass the requested registry id into TerminalModal');

has(modal, 'window.api.terminal.list()', 'TerminalModal must list main-owned terminals');
has(modal, 'window.api.terminal.onData(', 'TerminalModal must subscribe to generic data before attach');
has(modal, 'window.api.terminal.attach(', 'TerminalModal must attach to an existing registry process');
has(modal, 'snapshotAnsi', 'TerminalModal must apply the authoritative ANSI snapshot');
has(modal, 'snapshotSeq', 'TerminalModal must gate buffered events by snapshot sequence');
has(modal, /event\.seq\s*<=\s*snapshotSeq|seq\s*<=\s*attach(?:ed)?\.snapshotSeq/, 'TerminalModal must dedupe replayed events by sequence');
has(modal, 'window.api.terminal.detach(', 'Modal close and tab switches must detach without killing');
has(modal, 'window.api.terminal.create(', 'New tab must explicitly create a registry terminal');
has(modal, /'powershell'/, 'New terminal chooser must offer PowerShell');
has(modal, /'cmd'/, 'New terminal chooser must offer CMD');
has(modal, 'confirmCloseId', 'Tab close must require explicit confirmation state');
has(modal, 'window.api.terminal.close(', 'Confirmed tab close must close the registry process');
lacks(modal, 'settings.terminalTabs', 'Terminal tabs must not be restored from renderer settings');
lacks(modal, 'window.api.shell.start', 'TerminalModal must not start a second renderer-owned shell');
lacks(modal, 'window.api.shell.kill', 'TerminalModal must not kill through the legacy shell bridge');
lacks(modal, "from 'nanoid'", 'Renderer must not mint terminal process identities');

has(activity, 'window.api.terminal.list()', 'Activity must list terminal registry entries');
for (const verb of ['show', 'interrupt', 'pin', 'close']) {
  has(activity, `window.api.terminal.${verb}(`, `Activity missing terminal ${verb} control`);
}
has(activity, /terminal\.ownerLabel|t\.ownerLabel/, 'Activity must show terminal ownership');
has(activity, /terminal\.provider|t\.provider/, 'Activity must show terminal provider');
has(activity, /terminal\.attached|t\.attached/, 'Activity must show attachment state');

const subscribeAt = modal.indexOf('window.api.terminal.onData(');
const attachAt = modal.indexOf('window.api.terminal.attach(');
if (subscribeAt < 0 || attachAt < 0 || subscribeAt > attachAt) {
  failures.push('TerminalModal must subscribe to terminal:data before invoking attach');
}

if (failures.length) {
  console.error(`check-interactive-terminal-ui: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('check-interactive-terminal-ui: OK');
