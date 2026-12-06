import fs from 'node:fs';

const pkg = fs.readFileSync('package.json', 'utf8');
const main = fs.readFileSync('electron/main.ts', 'utf8');
const preload = fs.readFileSync('electron/preload.ts', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');
const about = fs.readFileSync('src/components/AboutModal.tsx', 'utf8');
const channel = fs.readFileSync('scripts/channel-config.mjs', 'utf8');
const pack = fs.readFileSync('scripts/package.mjs', 'utf8');
const shortcut = fs.readFileSync('scripts/install-shortcut.mjs', 'utf8');
const dev = fs.readFileSync('scripts/dev.mjs', 'utf8');
const codex = fs.readFileSync('CODEX.md', 'utf8');
const index = fs.readFileSync('index.html', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(channel.includes("prod") && channel.includes("dev"), 'channel config must define prod and dev');
assert(channel.includes("packageName: 'Apex Dev'") && channel.includes("packageName: 'Apex'"), 'prod and dev must have distinct packageNames (Apex vs Apex Dev)');
assert(index.includes('<title>Apex</title>') && !index.includes('<title>Claude Apex</title>'), 'static HTML title must use Apex');
assert(pack.includes("--channel") || pack.includes("CAB_PACKAGE_CHANNEL"), 'package script must accept package channel');
assert(pack.includes('channel.json') && pack.includes('extraResource'), 'package must ship channel manifest as extraResource');
assert(pkg.includes('"package:prod"') && pkg.includes('"package:dev"'), 'package.json must expose prod/dev package scripts');
assert(pkg.includes('"shortcut:prod"') && pkg.includes('"shortcut:dev"') && pkg.includes('"shortcut:both"'), 'package.json must expose channel shortcut scripts');
assert(main.includes('APP_CHANNEL_INFO') && /app\.setPath\(\s*'userData'/.test(main), 'main must load channel before userData pin');
assert(main.includes('app:channelInfo'), 'main must expose app:channelInfo');
assert(main.includes('app_channel') && main.includes('app_user_data_name'), 'get_runtime must report channel context');
assert(preload.includes('channelInfo: () => ipcRenderer.invoke'), 'preload must expose channelInfo');
assert(types.includes('channelInfo: () => Promise'), 'types must expose channelInfo');
assert(about.includes('Production') && about.includes('channel?.displayName'), 'About must show channel state and display name');
assert(shortcut.includes('executablePath(root, cfg)') && !shortcut.includes('fs.readdirSync(release)'), 'shortcuts must target exact channel exe path, not scan release');
assert(dev.includes("process.env.CAB_APP_CHANNEL || 'dev'"), 'dev wrapper must default to dev channel');
assert(dev.includes("[channel.packageName]"), 'dev wrapper must only clean dev process by default');
                                                                                
                                                                                 
                                                                                 
                                    
assert(/persistent provider sessions/i.test(codex), 'Codex memory must capture persistent provider session requirement');

console.log('release channel contract checks passed');
