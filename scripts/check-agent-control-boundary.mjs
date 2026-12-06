#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE_UNDER_GUARD = '../electron/agentControl.ts';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'agentControl.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-agent-control-'));

function sourceViolations(text) {
  const failures = [];
  if (!/server\.listen\(0, '127\.0\.0\.1'/.test(text)) failures.push('server is not pinned to IPv4 loopback');
  if (!/crypto\.randomBytes\(32\)\.toString\('hex'\)/.test(text)) failures.push('control token has less than 256 bits');
  if (!/crypto\.timingSafeEqual\(a, b\)/.test(text)) failures.push('token comparison is not constant-time');
  if (!/this\.handle\(req, res, token\)/.test(text)) failures.push('server generation does not capture its own token');
  if (!/this\.deleteControlFile\(\)/.test(text)) failures.push('disable does not remove discovery credentials');
  return failures;
}

async function loadModule(text) {
  const outfile = join(buildDir, `control-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'agentControl.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
    external: ['electron'],
  });
  return import(pathToFileURL(outfile).href);
}

async function contract(mod, text) {
  const failures = sourceViolations(text);
  const userDataDir = mkdtempSync(join(tmpdir(), 'apex-agent-control-runtime-'));
  const controlPath = join(userDataDir, 'agent-control.json');
  const control = new mod.AgentControl({
    userDataDir,
    getWindow: () => null,
    getStateSummary: () => ({ sessions: [{ id: 's1', busy: false }], activeSessionId: 's1' }),
    onStatus: () => {},
  });
  try {
    const status = await control.enable();
    if (!status.enabled || !status.port) failures.push('enable did not publish a listening port');
    if (!existsSync(controlPath)) failures.push('enable did not write the discovery file');
    let token = '';
    try { token = JSON.parse(readFileSync(controlPath, 'utf8')).token || ''; } catch {}
    if (!/^[a-f0-9]{64}$/.test(token)) failures.push('discovery token is not 64 hex characters');
    if (status.port) {
      const url = `http://127.0.0.1:${status.port}/state`;
      const unauth = await fetch(url);
      if (unauth.status !== 401) failures.push(`missing token returned HTTP ${unauth.status}, expected 401`);
      const wrong = await fetch(url, { headers: { 'x-apex-control-token': '0'.repeat(64) } });
      if (wrong.status !== 401) failures.push(`wrong token returned HTTP ${wrong.status}, expected 401`);
      const valid = await fetch(url, { headers: { 'x-apex-control-token': token } });
      const body = await valid.json();
      if (valid.status !== 200 || body.activeSessionId !== 's1') failures.push('valid token could not read /state');
    }
  } catch (error) {
    failures.push(`runtime probe threw: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    try { await control.disable(); } catch {}
    if (existsSync(controlPath)) failures.push('disable left agent-control.json behind');
    rmSync(userDataDir, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source), source));
  const mutations = [
    ['LAN bind', (text) => text.replace("server.listen(0, '127.0.0.1'", "server.listen(0, '0.0.0.0'")],
    ['auth bypass', (text) => text.replace('if (!this.authOk(req, expectedToken))', 'if (false)')],
    ['credential cleanup removed', (text) => text.replace('this.deleteControlFile();', 'void this.controlFilePath;')],
    ['weak token', (text) => text.replace('crypto.randomBytes(32)', 'crypto.randomBytes(4)')],
  ];
  for (const [label, mutate] of mutations) {
    const changed = mutate(source);
    if (changed === source) {
      failures.push(`mutation setup failed: ${label}`);
      continue;
    }
    if ((await contract(await loadModule(changed), changed)).length === 0) failures.push(`mutation survived: ${label}`);
  }
  if (failures.length) {
    console.error('agent-control boundary guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('agent-control boundary guard passed (loopback + generation token + auth + credential cleanup; 4/4 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
