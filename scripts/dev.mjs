import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

const args = process.argv.slice(2);
const dryRun = takeFlag(args, '--dry-run');
const requestedChannel = takeOption(args, '--channel') || process.env.CAB_APP_CHANNEL || 'dev';
const channel = channelConfig(requestedChannel);
if (channel.channel !== 'dev') {
  throw new Error('The dev wrapper is DEV-only and can never target or stop the production Apex process.');
}
const APP_PROCESS_NAMES = [channel.packageName];

function killableAppNames() {
  return APP_PROCESS_NAMES;
}
const viteArgs = args;
let child = null;
let cleaning = false;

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

function printPlan() {
  console.log('Dev wrapper dry run');
  console.log('  root: ' + root);
  console.log('  channel: ' + channel.channel);
  console.log('  userData: ' + channel.userDataName);
  console.log('  app process names: ' + APP_PROCESS_NAMES.join(', '));
  console.log('  killable (this wrapper): ' + (killableAppNames().join(', ') || '(none — live prod protected)'));
  console.log('  preflight cleanup: exact app process names only');
  console.log('  start: npm exec vite -- ' + viteArgs.join(' '));
  console.log('  exit cleanup: vite child tree, then exact app process names only');
}

function runSync(command, commandArgs) {
  return spawnSync(command, commandArgs, {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
  });
}

function stopKnownAppProcesses() {
  const names = killableAppNames();
  if (!names.length) return;
  if (process.platform === 'win32') {
    const quoted = names.map((name) => `'${name.replace(/'/g, "''")}'`).join(',');
    const script = [
      `$names = @(${quoted})`,
      '$procs = Get-Process -Name $names -ErrorAction SilentlyContinue',
      'foreach ($p in $procs) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }',
    ].join('; ');
    runSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]);
    return;
  }

  for (const name of names) {
    spawnSync('pkill', ['-x', '-TERM', name], { cwd: root, stdio: 'ignore' });
  }
}

function killTree(pid) {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      cwd: root,
      stdio: 'ignore',
      windowsHide: true,
    });
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try { process.kill(pid, 'SIGTERM'); } catch {}
  }
}

function cleanup(exitCode = 0) {
  if (cleaning) return;
  cleaning = true;
  if (child?.pid) killTree(child.pid);
  stopKnownAppProcesses();
  process.exit(exitCode);
}

if (dryRun) {
  printPlan();
  process.exit(0);
}

stopKnownAppProcesses();

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
child = spawn(npm, ['exec', 'vite', '--', ...viteArgs], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
  detached: process.platform !== 'win32',
  env: {
    ...process.env,
    CAB_APP_CHANNEL: channel.channel,
  },
});

child.on('exit', (code, signal) => {
  child = null;
  stopKnownAppProcesses();
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error(err);
  cleanup(1);
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => cleanup(0));
}

process.on('uncaughtException', (err) => {
  console.error(err);
  cleanup(1);
});
