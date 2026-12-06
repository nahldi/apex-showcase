#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PassThrough } from 'node:stream';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:([A-Za-z]:))/, '$1')), '..');
const tmp = path.join(tmpdir(), `apex-integration-security-${process.pid}-${Date.now()}`);
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

async function loadBoundary() {
  const source = path.join(root, 'electron', 'integrationSecurityBoundaries.ts');
  if (!existsSync(source)) throw new Error('electron/integrationSecurityBoundaries.ts is missing');
  mkdirSync(tmp, { recursive: true });
  const outfile = path.join(tmp, 'boundary.mjs');
  await build({ entryPoints: [source], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['electron'], logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
}

async function loadNativeHost() {
  const source = path.join(root, 'electron', 'nativeCookieHost.ts');
  if (!existsSync(source)) throw new Error('electron/nativeCookieHost.ts is missing');
  const outfile = path.join(tmp, 'nativeCookieHost.mjs');
  await build({ entryPoints: [source], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['electron'], logLevel: 'silent' });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);
}

function nativeFrame(value) {
  const body = Buffer.from(JSON.stringify(value), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length, 0);
  return Buffer.concat([header, body]);
}

function decodeNativeFrame(value) {
  const bytes = Buffer.concat(value);
  assert.ok(bytes.length >= 4, 'native host emitted no framed response');
  const length = bytes.readUInt32LE(0);
  assert.equal(bytes.length, length + 4, 'native host response framing is not exact');
  return JSON.parse(bytes.subarray(4).toString('utf8'));
}

try {
  const api = await loadBoundary();
  const native = await loadNativeHost();
  const projectRoot = path.resolve(root);
  const publicRoot = path.join(projectRoot, 'release', 'public-preview');
  assert.equal(api.validateRepoStaticLaunch({ address: '127.0.0.1', root: publicRoot, projectRoot }).ok, true);
  for (const input of [
    { address: '0.0.0.0', root: publicRoot, projectRoot },
    { address: '127.0.0.1', root: projectRoot, projectRoot },
    { address: '::', root: publicRoot, projectRoot },
  ]) assert.equal(api.validateRepoStaticLaunch(input).ok, false);

  const extensionId = 'a'.repeat(32);
  const message = { origin: 'https://example.com', cookies: [{ name: 'sid', value: 'secret', domain: '.example.com' }] };
  const accepted = api.validateNativeCookieImport({ callerOrigin: `chrome-extension://${extensionId}`, message, allowedExtensionId: extensionId, maxBytes: 1024 });
  assert.equal(accepted.ok, true);
  assert.equal(api.validateNativeCookieImport({ callerOrigin: `chrome-extension://${'b'.repeat(32)}`, message, allowedExtensionId: extensionId, maxBytes: 1024 }).ok, false);
  assert.equal(api.validateNativeCookieImport({ callerOrigin: `chrome-extension://${extensionId}`, message: { ...message, cookies: [{ name: 'x', value: 'z'.repeat(2048), domain: '.example.com' }] }, allowedExtensionId: extensionId, maxBytes: 1024 }).ok, false);

  const nativeRoot = path.join(tmp, 'native-user-data');
  const fakeSafeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`sealed:${Buffer.from(value, 'utf8').toString('base64')}`, 'utf8'),
    decryptString: (value) => Buffer.from(String(value).slice('sealed:'.length), 'base64').toString('utf8'),
  };
  native.openNativeCookieImportWindow(nativeRoot, 10_000);
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const response = [];
  stdout.on('data', (chunk) => response.push(Buffer.from(chunk)));
  const hostRun = native.runNativeCookieHostProcess({
    callerOrigin: `chrome-extension://${native.APEX_CONNECTOR_EXTENSION_ID}`,
    userDataDir: nativeRoot,
    safeStorage: fakeSafeStorage,
    stdin,
    stdout,
    now: () => 10_001,
  });
  stdin.end(nativeFrame(message));
  await hostRun;
  assert.equal(decodeNativeFrame(response).ok, true, 'valid native-host message was rejected');
  const stageDir = path.join(nativeRoot, 'native-cookie-host', 'staging');
  const stages = existsSync(stageDir) ? (await import('node:fs')).readdirSync(stageDir) : [];
  assert.equal(stages.length, 1, 'native host did not produce exactly one encrypted stage');
  const stagedBytes = readFileSync(path.join(stageDir, stages[0]));
  assert.equal(stagedBytes.includes(Buffer.from('secret')), false, 'cookie secret reached plaintext staging');
  const consumed = native.consumeNativeCookieStages({ userDataDir: nativeRoot, safeStorage: fakeSafeStorage, now: 10_002 });
  assert.deepEqual(consumed, [{ origin: 'https://example.com', cookies: message.cookies }], 'main did not consume the exact staged jar');
  assert.equal((await import('node:fs')).readdirSync(stageDir).length, 0, 'consumed native stage survived');

  const replayIn = new PassThrough();
  const replayOut = new PassThrough();
  const replayResponse = [];
  replayOut.on('data', (chunk) => replayResponse.push(Buffer.from(chunk)));
  const replay = native.runNativeCookieHostProcess({
    callerOrigin: `chrome-extension://${native.APEX_CONNECTOR_EXTENSION_ID}`,
    userDataDir: nativeRoot,
    safeStorage: fakeSafeStorage,
    stdin: replayIn,
    stdout: replayOut,
    now: () => 10_003,
  });
  replayIn.end(nativeFrame(message));
  await replay;
  assert.equal(decodeNativeFrame(replayResponse).ok, false, 'single-use native import window replayed');

  assert.equal(typeof native.runNativeCookieHostProcessSync, 'function', 'packaged native host lacks a synchronous one-shot stdio entry');
  native.openNativeCookieImportWindow(nativeRoot, 11_000);
  const syncInput = nativeFrame(message);
  let syncOffset = 0;
  const syncOutput = [];
  native.runNativeCookieHostProcessSync({
    callerOrigin: `chrome-extension://${native.APEX_CONNECTOR_EXTENSION_ID}`,
    userDataDir: nativeRoot,
    safeStorage: fakeSafeStorage,
    now: () => 11_001,
    readSync: (buffer, offset, length) => {
      const count = Math.min(length, syncInput.length - syncOffset);
      if (count <= 0) return 0;
      syncInput.copy(buffer, offset, syncOffset, syncOffset + count);
      syncOffset += count;
      return count;
    },
    writeSync: (buffer, offset, length) => {
      syncOutput.push(Buffer.from(buffer.subarray(offset, offset + length)));
      return length;
    },
  });
  assert.equal(decodeNativeFrame(syncOutput).ok, true, 'synchronous packaged native-host message was rejected');

  const launch = JSON.parse(readFileSync(path.join(root, '.claude', 'launch.json'), 'utf8'));
  const launchText = JSON.stringify(launch);
  check(!launchText.includes('0.0.0.0'), 'launch config exposes a server on every interface');
  check(!/http\.server(?![^\n]*--bind\s+127\.0\.0\.1)/.test(launchText), 'repo-static server is not loopback-bound');
  check(!launchText.includes('${workspaceFolder}'), 'repo-static server still exposes the project root');

  const popup = readFileSync(path.join(root, 'chrome-connector', 'popup.js'), 'utf8');
  const manifest = JSON.parse(readFileSync(path.join(root, 'chrome-connector', 'manifest.json'), 'utf8'));
  const main = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
  check(manifest.permissions?.includes('nativeMessaging'), 'Chrome connector lacks nativeMessaging permission');
  check(popup.includes('sendNativeMessage') || popup.includes('connectNative'), 'Chrome connector still posts cookies to loopback');
  check(!popup.includes('127.0.0.1:8766'), 'fixed unauthenticated cookie receiver remains');
  check(main.includes('validateNativeCookieImport'), 'main does not validate native cookie caller origin');
  check(main.includes('nativeCookieCallerOriginFromArgv') && main.includes('runNativeCookieHostProcessSync'), 'main does not enter synchronous protocol-clean native host mode before normal boot');
  check(!/if\s*\(nativeCookieHostCallerOrigin\)[\s\S]{0,800}\bawait\b/.test(main), 'native host bootstrap still relies on top-level await');
  check(main.includes('installNativeCookieHostRegistration'), 'main does not install the artifact-bound native host registration');

                                                                               
                                                                          
                                                                        
  const runbooks = [
    path.join(root, 'mobile-portal', 'DEPLOY.md'),
    path.join(root, 'mobile-portal', 'relay', 'DEPLOY.md'),
  ];
  for (const runbook of runbooks) {
    if (!existsSync(runbook)) { check(false, `tracked deploy runbook is missing: ${path.relative(root, runbook)}`); continue; }
    const deploy = readFileSync(runbook, 'utf8');
    check(
      !/C:\\Users\\(?!you\b)[A-Za-z0-9._-]+\\|\.cloudflare-api-token|account[_ -]?id\s*[:=]/i.test(deploy),
      `tracked deploy runbook exposes machine-specific credential inventory: ${path.relative(root, runbook)}`,
    );
  }
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-integration-security-boundaries: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('check-integration-security-boundaries: PASS (launch, native cookie host, study hook, runbook, 5 hostile cases)');
