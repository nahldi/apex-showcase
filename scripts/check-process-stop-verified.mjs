#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const helperPath = path.join(root, 'electron', 'processTreeTeardown.ts');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'apex-process-stop-verified-'));

function section(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `missing ${start}`);
  assert.ok(to > from, `missing ${end}`);
  return source.slice(from, to);
}

function validate(source) {
  const branch = section(source, '/* PROCESS_STOP_VERIFIED_START */', '/* PROCESS_STOP_VERIFIED_END */');
  assert.match(branch, /await\s+Promise\.race\s*\(\s*\[[\s\S]*treeKillAndWait\(bp\.child\)/,
    'process_stop must await the verified tree teardown inside a bounded race');
  assert.match(branch, /setTimeout\([\s\S]*process tree teardown timed out; surviving PID\(s\):/,
    'process_stop must have a finite timeout with surviving-PID diagnostics');
  assert.doesNotMatch(branch, /try\s*\{\s*treeKill\(bp\.child\)/,
    'process_stop must not use fire-and-forget treeKill');
  const awaitIndex = branch.indexOf('await Promise.race');
  const failureIndex = branch.indexOf('return `error: process_stop failed');
  const deleteIndex = branch.indexOf('bgProcesses.delete(id)');
  const stoppedIndex = branch.indexOf('return `stopped ${id}');
  assert.ok(awaitIndex >= 0 && failureIndex > awaitIndex, 'teardown failure must be handled after the await');
  assert.ok(deleteIndex > failureIndex, 'owned process record must survive until verified teardown succeeds');
  assert.ok(stoppedIndex > deleteIndex, 'stopped receipt must be unreachable before verified teardown and retirement');
  assert.match(source, /ipcMain\.handle\('processes:stop', async[\s\S]{0,500}await treeKillAndWait\(bp\.child\)/,
    'renderer processes:stop must await verified teardown');
  assert.match(source, /ipcMain\.handle\('procs:kill', async[\s\S]{0,1200}await treeKillAndWait\(sh\.child\)[\s\S]{0,500}await treeKillAndWait\(bp\.child\)/,
    'Activity process kills must await verified shell and background teardown');
  assert.match(source, /if \(name === 'shell_reset'\)[\s\S]{0,500}await treeKillAndWait\(sh\.child\)[\s\S]{0,300}persistent shell reset/,
    'shell_reset must not claim a reset before verified teardown');
  assert.match(source, /await import\('\.\/processTreeTeardown\.js'\)/,
    'treeKillAndWait must use the shared live-fixture helper');
}

const main = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
validate(main);
const mutations = [
  ['await removed', (source) => source.replace('await Promise.race([\n          treeKillAndWait(bp.child),', 'void Promise.race([\n          treeKillAndWait(bp.child),')],
  ['verified helper bypassed', (source) => source.replace('treeKillAndWait(bp.child),', 'Promise.resolve(treeKill(bp.child)),')],
  ['ownership deleted early', (source) => source.replace(/bgProcesses\.delete\(id\);\r?\n\s+return `stopped \$\{id\}/, 'void id;\n      return `stopped ${id}')],
  ['typed failure removed', (source) => source.replace('return `error: process_stop failed for ${id} (${bp.name}); ${error instanceof Error ? error.message : String(error)}`;', 'void error;')],
];
for (const [name, mutate] of mutations) {
  const changed = mutate(main);
  assert.notEqual(changed, main, `mutation tooth did not apply: ${name}`);
  assert.throws(() => validate(changed), undefined, `mutation tooth failed: ${name}`);
}

async function loadHelper() {
  const out = path.join(scratch, 'processTreeTeardown.mjs');
  await build({ entryPoints: [helperPath], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  return import(`${pathToFileURL(out).href}?v=${Date.now()}`);
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function portReleased(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

async function runWindowsFixture(api) {
  const port = await freePort();
  const serverFile = path.join(scratch, 'server.cjs');
  const wrapperFile = path.join(scratch, 'wrapper.cjs');
  writeFileSync(serverFile, [
    "const http = require('node:http');",
    "const port = Number(process.argv[2]);",
    "http.createServer((_req, res) => res.end('ok')).listen(port, '127.0.0.1', () => console.log('READY=' + process.pid));",
  ].join('\n'));
  writeFileSync(wrapperFile, [
    "const { spawn } = require('node:child_process');",
    `const child = spawn(process.execPath, [${JSON.stringify(serverFile)}, process.argv[2]], { stdio: ['ignore', 'inherit', 'inherit'] });`,
    "console.log('WRAPPER_PID=' + process.pid);",
    "console.log('SERVER_PID=' + child.pid);",
    "setInterval(() => {}, 1000);",
  ].join('\n'));
  const rootChild = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', process.execPath, wrapperFile, String(port)], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  rootChild.stdout.setEncoding('utf8');
  rootChild.stderr.setEncoding('utf8');
  rootChild.stdout.on('data', (chunk) => { output += chunk; });
  rootChild.stderr.on('data', (chunk) => { output += chunk; });
  try {
    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`fixture did not become ready: ${output}`)), 10_000);
      const poll = () => {
        if (/WRAPPER_PID=\d+/.test(output) && /SERVER_PID=\d+/.test(output) && /READY=\d+/.test(output)) {
          clearTimeout(deadline);
          resolve();
          return;
        }
        setTimeout(poll, 25);
      };
      poll();
    });
    const wrapperPid = Number(/WRAPPER_PID=(\d+)/.exec(output)?.[1]);
    const serverPid = Number(/SERVER_PID=(\d+)/.exec(output)?.[1]);
    assert.ok(rootChild.pid && wrapperPid > 0 && serverPid > 0, `fixture PIDs missing: ${output}`);
    const receipt = await api.killWindowsProcessTreeAndWait(rootChild.pid, {
      timeoutMs: 10_000,
      snapshotTimeoutMs: 3_000,
      verifyTimeoutMs: 2_000,
    });
    assert.equal(pidAlive(rootChild.pid), false, `cmd wrapper root survived: ${rootChild.pid}`);
    assert.equal(pidAlive(wrapperPid), false, `node wrapper survived: ${wrapperPid}`);
    assert.equal(pidAlive(serverPid), false, `HTTP server survived: ${serverPid}`);
    assert.equal(await portReleased(port), true, `HTTP port ${port} remained bound`);
    assert.ok(receipt.verifiedPids.includes(rootChild.pid), 'teardown receipt omitted root PID');
    assert.ok(receipt.verifiedPids.includes(wrapperPid), 'teardown receipt omitted wrapper PID');
    assert.ok(receipt.verifiedPids.includes(serverPid), 'teardown receipt omitted server PID');
    return { rootPid: rootChild.pid, wrapperPid, serverPid, port };
  } finally {
    if (rootChild.pid && pidAlive(rootChild.pid)) {
      try { execFileSync('taskkill', ['/PID', String(rootChild.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
    }
  }
}

try {
  if (process.platform !== 'win32') {
    console.log(`check-process-stop-verified: PASS static (${mutations.length}/${mutations.length} mutation teeth); live Windows fixture skipped`);
  } else {
    const fixture = await runWindowsFixture(await loadHelper());
    console.log(`check-process-stop-verified: PASS (${mutations.length}/${mutations.length} mutation teeth; live tree ${fixture.rootPid}->${fixture.wrapperPid}->${fixture.serverPid}; port ${fixture.port} released)`);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
