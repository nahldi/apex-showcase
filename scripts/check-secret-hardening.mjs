#!/usr/bin/env node
                                                                         
                                                                           
                                            

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-secret-hardening-'));
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);

async function bundle(entry, outfile, plugins = []) {
  await build({
    entryPoints: [join(root, entry)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins,
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const scanMod = await bundle('electron/tools/secretsScan.ts', join(tmp, 'secrets-scan.mjs'));
  const maskMod = await bundle('src/lib/secretMask.ts', join(tmp, 'secret-mask.mjs'));

  const workspace = join(tmp, 'workspace');
  const outside = join(tmp, 'outside');
  mkdirSync(workspace, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const fakeOpenAiKey = 'sk-proj-AbC_def-GHi_jKl-mno_PQr-STu';
  const genericValue = 'mN7_qP2-zR9_tV4-xK8_cD5';
  const credentialKeys = [
    'service-auth-token-v2',
    'OPENAI_API_KEY_PROD',
    'CLIENT_SECRET_PROD',
    'SERVICE_TOKEN_DEV',
    'API_KEY_STAGING',
    'ACCESS_KEY_LOCAL',
    'REFRESH_TOKEN_TEST',
    'PRIVATE_KEY_QA',
  ];
  writeFileSync(join(outside, 'outside.txt'), `OPENAI_API_KEY=${fakeOpenAiKey}\n`, 'utf8');
  writeFileSync(
    join(workspace, 'inside.txt'),
    `${credentialKeys.map((key) => `${key} = "${genericValue}"`).join('\n')}\ntokenizer_prod = "${genericValue}"\npasswordless_test = "${genericValue}"\n`,
    'utf8',
  );

  const escapeLink = join(workspace, 'escape-link');
  let escapeLinkReady = false;
  try {
    symlinkSync(outside, escapeLink, process.platform === 'win32' ? 'junction' : 'dir');
    escapeLinkReady = true;
  } catch (error) {
    fail(`could not create containment test link: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (escapeLinkReady && lstatSync(escapeLink).isSymbolicLink()) {
    const escaped = JSON.parse(await scanMod.runSecretsScanTool('secrets_scan', { path: 'escape-link' }, { workspaceDir: workspace }));
    if (escaped.ok !== false || !/symbolic link or junction/.test(escaped.error || '')) fail('direct junction or symlink escape was not refused before resolution');
    else ok('direct junction or symlink escape refused');

    const walked = JSON.parse(await scanMod.runSecretsScanTool('secrets_scan', { path: '.' }, { workspaceDir: workspace }));
    const walkedFindings = walked?.data?.findings || [];
    if (walkedFindings.some((finding) => finding.file && String(finding.file).includes('escape-link'))) fail('directory walk followed an escape link');
    else ok('directory walk did not follow escape links');
  }

  const containedTarget = join(workspace, 'contained-target');
  const containedLink = join(workspace, 'contained-link');
  mkdirSync(containedTarget, { recursive: true });
  writeFileSync(join(containedTarget, 'inside.txt'), 'plain text\n', 'utf8');
  try {
    symlinkSync(containedTarget, containedLink, process.platform === 'win32' ? 'junction' : 'dir');
    const contained = JSON.parse(await scanMod.runSecretsScanTool('secrets_scan', { path: 'contained-link' }, { workspaceDir: workspace }));
    if (contained.ok !== false || !/symbolic link or junction/.test(contained.error || '')) fail('contained final-component link was not refused');
    else ok('contained final-component link refused');
  } catch (error) {
    fail(`could not create contained-link test junction: ${error instanceof Error ? error.message : String(error)}`);
  }

  const scanSource = readFileSync(join(root, 'electron', 'tools', 'secretsScan.ts'), 'utf8');
  if (!/lstat\(real\)/.test(scanSource) || !/sameFileIdentity\(stat, pathStat\)/.test(scanSource)) fail('scanner does not compare the opened handle with the final path identity');
  else ok('scanner pins the opened handle to the final path identity');

  const scanned = JSON.parse(await scanMod.runSecretsScanTool('secrets_scan', { path: 'inside.txt' }, { workspaceDir: workspace }));
  const scanFindings = scanned?.data?.findings || [];
  const scannedRules = new Set(scanFindings.map((finding) => String(finding.rule || '').replace(/^generic-assignment:/, '')));
  const missingScannerKeys = credentialKeys.filter((key) => !scannedRules.has(key.toLowerCase()));
  if (scanFindings.length !== credentialKeys.length || missingScannerKeys.length) {
    fail(`scanner missed credential environment qualifiers: ${missingScannerKeys.join(', ')}`);
  } else {
    ok('scanner recognizes credential environment qualifiers without substring hits');
  }

  const namedMask = maskMod.maskSecrets(`OPENAI_API_KEY=${fakeOpenAiKey}`);
  if (namedMask.count !== 1 || namedMask.masked.includes(fakeOpenAiKey)) fail('underscore and hyphen OpenAI key was not masked');
  else ok('underscore and hyphen OpenAI key masked');

  const genericMask = maskMod.maskSecrets(credentialKeys.map((key) => `${key} = "${genericValue}"`).join('\n'));
  if (genericMask.count !== credentialKeys.length || genericMask.masked.includes(genericValue)) fail('credential environment qualifiers were not all masked');
  else ok('credential environment qualifiers masked');

  const falsePositiveMask = maskMod.maskSecrets(`tokenizer_prod = "${genericValue}"\npasswordless_test = "${genericValue}"`);
  if (falsePositiveMask.count !== 0) fail('substring-only non-secret keys were masked');
  else ok('substring-only non-secret keys left unchanged');

  const safeStorageMock = {
    available: true,
    encryptFailuresRemaining: 0,
    isEncryptionAvailable() { return this.available; },
    encryptString(value) {
      if (this.encryptFailuresRemaining > 0) {
        this.encryptFailuresRemaining--;
        throw new Error('injected encryption failure');
      }
      return Buffer.from(`ENC:${Buffer.from(value, 'utf8').toString('base64')}`, 'utf8');
    },
    decryptString(value) {
      const encoded = value.toString('utf8');
      if (!encoded.startsWith('ENC:')) throw new Error('legacy plaintext');
      return Buffer.from(encoded.slice(4), 'base64').toString('utf8');
    },
  };
  globalThis.__apexSafeStorageMock = safeStorageMock;
  globalThis.fetch = async () => new Response(JSON.stringify({ login: 'apex-test', name: 'Apex Test' }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'x-oauth-scopes': 'repo' },
  });

  const electronStub = {
    name: 'electron-safe-storage-stub',
    setup(ctx) {
      ctx.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'apex-test' }));
      ctx.onLoad({ filter: /.*/, namespace: 'apex-test' }, () => ({
        contents: 'export const safeStorage = globalThis.__apexSafeStorageMock;',
        loader: 'js',
      }));
    },
  };
  const githubMod = await bundle('electron/githubAccounts.ts', join(tmp, 'github-accounts.mjs'), [electronStub]);
  const githubDir = join(tmp, 'github-store');
  githubMod.configureGithubAccounts(githubDir);
  const firstAdd = await githubMod.addGithubAccount(`ghp_${'a'.repeat(36)}`);
  const storePath = join(githubDir, 'github-accounts.bin');
  const firstBytes = readFileSync(storePath, 'utf8');
  if (!firstAdd.ok || !firstBytes.startsWith('ENC:') || firstBytes.includes('ghp_')) fail('GitHub account was not persisted with safeStorage encryption');
  else ok('GitHub account persisted with safeStorage encryption');
  if (readdirSync(githubDir).some((name) => name.endsWith('.tmp'))) fail('GitHub atomic save left a temporary file behind');
  else ok('GitHub atomic save completed without temp residue');

  if (process.platform !== 'win32') {
    const mode = lstatSync(storePath).mode & 0o777;
    if (mode !== 0o600) fail(`GitHub account file mode was ${mode.toString(8)}, expected 600`);
    else ok('GitHub account file mode is 600');
  }

  safeStorageMock.available = false;
  const blockedAdd = await githubMod.addGithubAccount(`ghp_${'b'.repeat(36)}`);
  if (blockedAdd.ok || !/(?:storage|OS-backed encryption)/i.test(blockedAdd.error || '')) fail('GitHub store did not fail closed without safeStorage');
  else ok('GitHub store fails closed without safeStorage');
  if (readFileSync(storePath, 'utf8') !== firstBytes) fail('failed plaintext save changed the encrypted store');
  else ok('failed plaintext save left encrypted store unchanged');

  safeStorageMock.available = true;
  const legacyDir = join(tmp, 'github-legacy');
  mkdirSync(legacyDir, { recursive: true });
  const legacyPath = join(legacyDir, 'github-accounts.bin');
  const legacyToken = `ghp_${'c'.repeat(36)}`;
  writeFileSync(legacyPath, JSON.stringify({
    version: 1,
    activeId: 'legacy-id',
    accounts: [{ id: 'legacy-id', login: 'legacy-user', addedAt: 1, token: legacyToken }],
  }), 'utf8');
  if (process.platform !== 'win32') chmodSync(legacyPath, 0o644);
  githubMod.configureGithubAccounts(legacyDir);
  const legacyBytes = readFileSync(legacyPath, 'utf8');
  safeStorageMock.encryptFailuresRemaining = 1;
  const blockedLegacyAdd = await githubMod.addGithubAccount(`ghp_${'d'.repeat(36)}`);
  const blockedMutationBytes = readFileSync(legacyPath, 'utf8');
  if (blockedLegacyAdd.ok || !/migration failed/.test(blockedLegacyAdd.error || '')) fail('add did not abort after a one-shot plaintext migration failure');
  else ok('add aborts after a one-shot plaintext migration failure');
  if (blockedMutationBytes !== legacyBytes) fail('add after failed plaintext migration changed the original bytes');
  else ok('add after failed plaintext migration preserved original bytes');
  if (readdirSync(legacyDir).some((name) => name.endsWith('.tmp'))) fail('failed plaintext migration left a temporary file behind');
  else ok('failed plaintext migration left no temp residue');

  const migratedRows = githubMod.listGithubAccounts();
  const migratedBytes = readFileSync(legacyPath, 'utf8');
  if (migratedRows.length !== 1 || migratedRows[0].login !== 'legacy-user') fail('legacy GitHub account did not survive the failed add');
  else ok('legacy GitHub account survived the failed add');
  if (!migratedBytes.startsWith('ENC:') || migratedBytes.includes(legacyToken)) fail('legacy plaintext GitHub account was not migrated to encryption');
  else ok('legacy plaintext GitHub account migrated to encryption');
} catch (error) {
  fail(error && error.stack ? error.stack : String(error));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  delete globalThis.__apexSafeStorageMock;
}

if (failures) {
  console.error(`check-secret-hardening: FAIL (${failures})`);
  process.exit(1);
}
console.log('check-secret-hardening: OK');
