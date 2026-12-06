import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath, normalizeChannel } from './channel-config.mjs';
import {
  defaultExternalBootstrapRoot,
  installExternalBootstrapShortcuts,
  installExternalUpdateBootstrap,
  pruneExternalBootstrapVersions,
} from './lib/external-update-bootstrap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

if (process.platform !== 'win32') {
  console.error('Windows-only for now');
  process.exit(1);
}

const args = process.argv.slice(2);
const dryRun = takeFlag(args, '--dry-run');
const channelArg = takeOption(args, '--channel') || process.env.CAB_SHORTCUT_CHANNEL || 'prod';
const channel = normalizeChannel(channelArg);
const channels = channel === 'both' ? ['prod', 'dev'] : [channel];
const desktop = path.join(os.homedir(), 'Desktop');
const startMenuDir = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const iconPath = path.join(root, 'build', 'icon.ico');
const shortcutTransaction = `${process.pid}-${Date.now()}`;

function takeFlag(argv, flag) {
  const i = argv.indexOf(flag);
  if (i === -1) return false;
  argv.splice(i, 1);
  return true;
}

function takeOption(argv, name) {
  const eq = argv.findIndex((arg) => arg.startsWith(name + '='));
  if (eq !== -1) {
    const raw = argv[eq].slice(name.length + 1);
    argv.splice(eq, 1);
    return raw;
  }
  const i = argv.indexOf(name);
  if (i === -1) return null;
  const value = argv[i + 1];
  argv.splice(i, value && !value.startsWith('--') ? 2 : 1);
  return value && !value.startsWith('--') ? value : null;
}

function psEscape(value) {
  return String(value).replace(/'/g, "''");
}

function shortcutPlan(channelName) {
  const cfg = channelConfig(channelName);
  const target = channelName === 'prod'
    ? path.join(root, 'release', 'prod', 'Apex-win32-x64', 'Apex.exe')
    : executablePath(root, cfg);
  return {
    cfg,
    target,
    cwd: path.dirname(target),
    desktopLink: path.join(desktop, `${cfg.displayName}.lnk`),
    startMenuLink: path.join(startMenuDir, `${cfg.displayName}.lnk`),
    desktopTemp: path.join(desktop, `${cfg.displayName}.lnk.${shortcutTransaction}.tmp.lnk`),
    startMenuTemp: path.join(startMenuDir, `${cfg.displayName}.lnk.${shortcutTransaction}.tmp.lnk`),
  };
}

const plans = channels.map(shortcutPlan);
if (dryRun) {
  console.log('Shortcut dry run');
  for (const p of plans) {
    console.log(`  ${p.cfg.channel}: ${p.cfg.displayName}`);
    console.log(`    target: ${p.cfg.channel === 'prod' ? 'wscript.exe (external immutable bootstrap)' : p.target}`);
    if (p.cfg.channel === 'prod') console.log(`    install: ${p.target}`);
    console.log(`    desktop: ${p.desktopLink}`);
    console.log(`    start menu: ${p.startMenuLink}`);
  }
  process.exit(0);
}

for (const p of plans) {
  if (!fs.existsSync(p.target)) {
    console.error(`Missing ${p.cfg.channel} executable: ${p.target}`);
    console.error(
      p.cfg.channel === 'prod'
        ? 'Run npm run publish:prod to create a verified production transaction first.'
        : 'Run npm run package:dev first.',
    );
    process.exit(1);
  }
}

const prodPlans = plans.filter((plan) => plan.cfg.channel === 'prod');
const devPlans = plans.filter((plan) => plan.cfg.channel === 'dev');
for (const p of prodPlans) {
  const bootstrap = installExternalUpdateBootstrap({
    launcherRoot: defaultExternalBootstrapRoot('prod'),
    installDir: path.dirname(p.target),
    updatesDir: path.join(process.env.APPDATA || '', 'Apex', 'updates'),
    executableName: path.basename(p.target),
    displayName: p.cfg.displayName,
    channel: 'prod',
    launchExecutable: true,
  });
  installExternalBootstrapShortcuts({
    bootstrap,
    desktopDir: desktop,
    startMenuDir,
    displayName: p.cfg.displayName,
    iconPath,
    installDir: path.dirname(p.target),
    executableName: path.basename(p.target),
  });
  pruneExternalBootstrapVersions({
    launcherRoot: bootstrap.launcherRoot,
    keepPaths: [bootstrap.scriptPath, bootstrap.configPath, bootstrap.vbsPath],
    maxVersions: 2,
  });
}

const psParts = [
  '$ws = New-Object -ComObject WScript.Shell',
];

for (const p of devPlans) {
  psParts.push(
    `$lnk = $ws.CreateShortcut('${psEscape(p.desktopTemp)}')`,
    `$lnk.TargetPath = '${psEscape(p.target)}'`,
    "$lnk.Arguments = ''",
    `$lnk.WorkingDirectory = '${psEscape(p.cwd)}'`,
    `$lnk.IconLocation = '${psEscape(iconPath)},0'`,
    '$lnk.WindowStyle = 7',
    `$lnk.Description = '${psEscape(p.cfg.displayName)}'`,
    '$lnk.Save()',
    `Write-Output 'Desktop: ${psEscape(p.desktopLink)}'`,
    `$start = $ws.CreateShortcut('${psEscape(p.startMenuTemp)}')`,
    `$start.TargetPath = '${psEscape(p.target)}'`,
    "$start.Arguments = ''",
    `$start.WorkingDirectory = '${psEscape(p.cwd)}'`,
    `$start.IconLocation = '${psEscape(iconPath)},0'`,
    '$start.WindowStyle = 7',
    `$start.Description = '${psEscape(p.cfg.displayName)}'`,
    '$start.Save()',
    `Write-Output 'StartMenu: ${psEscape(p.startMenuLink)}'`,
  );
}

const replacements = devPlans.flatMap((plan) => [
  { temp: plan.desktopTemp, target: plan.desktopLink },
  { temp: plan.startMenuTemp, target: plan.startMenuLink },
]);

function discardTemps() {
  for (const item of replacements) {
    try { if (fs.existsSync(item.temp)) fs.unlinkSync(item.temp); } catch {}
  }
}

function installAtomically() {
  const committed = [];
  try {
    for (const item of replacements) {
      if (!fs.existsSync(item.temp)) throw new Error(`shortcut temp was not created: ${item.temp}`);
      const backup = `${item.target}.${shortcutTransaction}.rollback.tmp`;
      if (fs.existsSync(backup)) throw new Error(`shortcut rollback path already exists: ${backup}`);
      const hadOriginal = fs.existsSync(item.target);
      if (hadOriginal) fs.renameSync(item.target, backup);
      try {
        fs.renameSync(item.temp, item.target);
      } catch (error) {
        if (hadOriginal && fs.existsSync(backup)) fs.renameSync(backup, item.target);
        throw error;
      }
      committed.push({ ...item, backup, hadOriginal });
    }
  } catch (error) {
    for (const item of committed.reverse()) {
      try { if (fs.existsSync(item.target)) fs.unlinkSync(item.target); } catch {}
      try { if (item.hadOriginal && fs.existsSync(item.backup)) fs.renameSync(item.backup, item.target); } catch {}
    }
    discardTemps();
    throw error;
  }
  for (const item of committed) {
    try { if (item.hadOriginal && fs.existsSync(item.backup)) fs.unlinkSync(item.backup); } catch {}
  }
}

const r = devPlans.length
  ? spawnSync('powershell.exe', ['-NoProfile', '-Command', psParts.join('\n')], {
    encoding: 'utf-8',
    windowsHide: true,
  })
  : { status: 0, stderr: '', stdout: '' };

if (r.status !== 0) {
  discardTemps();
  console.error('Failed:', r.stderr);
  process.exit(1);
}

try {
  installAtomically();
} catch (error) {
  console.error('Atomic shortcut replacement failed; prior shortcuts were rolled back:', error?.message || error);
  process.exit(1);
}

if (channels.includes('prod')) {
  const obsolete = [
    path.join(desktop, 'Claude App Beter.lnk'),
    path.join(startMenuDir, 'Claude App Beter.lnk'),
    path.join(desktop, 'Claude Apex.lnk'),
    path.join(startMenuDir, 'Claude Apex.lnk'),
  ];
  for (const old of obsolete) {
    try { if (fs.existsSync(old)) fs.unlinkSync(old); } catch {}
  }
}

console.log(r.stdout.trim());
console.log(`Done. Installed ${plans.map((p) => `"${p.cfg.displayName}"`).join(', ')} shortcut${plans.length === 1 ? '' : 's'}.`);
