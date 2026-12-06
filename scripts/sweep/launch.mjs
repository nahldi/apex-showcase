                                                                                    
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDevArtifact } from '../dev-package-artifact.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from '../lib/owned-process.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = argv.indexOf('--' + name);
  return index >= 0 ? (argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : true) : fallback;
};
const port = String(arg('port', '9333'));
const artifact = resolveDevArtifact(root);
const exe = artifact.executablePath;
const out = path.join(root, '.apex-artifacts', 'sweep');
fs.mkdirSync(out, { recursive: true });
const logPath = path.join(out, `main-${port}.log`);
const logStream = fs.createWriteStream(logPath, { flags: 'a' });
const stamp = () => new Date().toISOString().slice(11, 23);
const emit = (tag, line) => {
  const value = `[${stamp()}][${tag}] ${line}`;
  process.stdout.write(value + '\n');
  if (!logStream.destroyed) logStream.write(value + '\n');
};

if (!fs.existsSync(exe)) {
  emit('launch', 'DEV EXE MISSING - run npm run package:dev first: ' + exe);
  logStream.end();
  process.exit(2);
}

emit('launch', `Apex Dev CDP ${port}; artifact=${artifact.artifactPath}`);
const child = spawn(exe, [`--remote-debugging-port=${port}`, '--no-first-run', '--enable-logging'], {
  env: { ...process.env, APEX_TEST_BACKGROUND: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
const identity = await captureProcessIdentity(child.pid);
if (!identity) {
  emit('launch', 'could not capture child process ownership');
  logStream.end();
  process.exit(2);
}

const pipe = (stream, tag) => {
  let buffer = '';
  stream.on('data', (data) => {
    buffer += data.toString();
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trimEnd();
      buffer = buffer.slice(newline + 1);
      if (line.trim()) emit(tag, line);
    }
  });
};
pipe(child.stdout, 'main');
pipe(child.stderr, 'main');

let intentionalShutdown = false;
let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  intentionalShutdown = true;
  emit('launch', `${signal}: stopping owned dev process tree`);
  const stopped = await killOwnedProcessTree(identity);
  if (!stopped) process.exitCode = 2;
}
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => { void shutdown(signal); });
}
child.once('error', (error) => {
  emit('launch', 'spawn failed: ' + error.message);
  process.exitCode = 2;
});
child.once('exit', (code, signal) => {
  emit('launch', `dev exited code=${code} signal=${signal || 'none'}`);
  logStream.end();
  if (!intentionalShutdown && code !== 0) process.exitCode = code || 2;
});
emit('launch', `child pid=${child.pid}; main log=${logPath}`);
