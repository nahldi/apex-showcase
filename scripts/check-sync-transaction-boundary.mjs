#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const MODULE_UNDER_GUARD = '../electron/sync.ts';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'sync.ts'), 'utf8').replace(/\r\n/g, '\n');
const buildDir = mkdtempSync(join(tmpdir(), 'apex-sync-guard-'));

async function loadModule(text) {
  const outfile = join(buildDir, `sync-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: text, sourcefile: 'sync.ts', resolveDir: join(root, 'electron'), loader: 'ts' },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

async function contract(mod, text) {
  const failures = [];
  if (!/aes-256-gcm/.test(text) || !/getAuthTag\(\)/.test(text) || !/setAuthTag\(/.test(text)) failures.push('archive is not authenticated AES-256-GCM');
  if (!/recoverPendingEncryptedSyncImports\(root\)/.test(text)) failures.push('import does not recover interrupted transactions first');
  const preparedAt = text.indexOf('const prepared = prepareArchiveFiles(root, payload);');
  const preflightAt = text.indexOf('for (const file of prepared) validateLiveTarget(root, file.out);', preparedAt);
  const transactionAt = text.indexOf('const transactionRoot = fs.mkdtempSync(', preparedAt);
  if (!(preparedAt >= 0 && preflightAt > preparedAt && transactionAt > preflightAt)) {
    failures.push('import does not validate every live target before staging');
  }

  const testRoot = mkdtempSync(join(tmpdir(), 'apex-sync-runtime-'));
  try {
    const sourceDir = join(testRoot, 'source');
    const destDir = join(testRoot, 'dest');
    mkdirSync(sourceDir);
    mkdirSync(destDir);
    writeFileSync(join(sourceDir, 'store.json'), JSON.stringify({ sessions: [{ id: 's1', title: 'synced' }] }), 'utf8');
    writeFileSync(join(sourceDir, 'settings.json'), JSON.stringify({
      theme: 'dark',
      apiKey: 'SECRET_API_KEY',
      nested: { refresh_token: 'SECRET_REFRESH', safe: 7 },
    }), 'utf8');
    writeFileSync(join(sourceDir, 'tokens.bin'), 'SOURCE_TOKEN_MUST_NOT_SYNC', 'utf8');
    writeFileSync(join(destDir, 'tokens.bin'), 'DESTINATION_TOKEN', 'utf8');
    writeFileSync(join(destDir, 'store.json'), JSON.stringify({ sessions: [] }), 'utf8');

    const archive = join(testRoot, 'sync.apex');
    const passphrase = 'correct horse battery staple';
    const created = mod.createEncryptedSyncArchive(sourceDir, archive, passphrase);
    if (created.files < 2) failures.push('archive omitted expected non-secret root files');
    const rawArchive = readFileSync(archive, 'utf8');
    if (rawArchive.includes('SECRET_API_KEY') || rawArchive.includes('SOURCE_TOKEN_MUST_NOT_SYNC')) failures.push('archive exposed plaintext secret material');

    mod.importEncryptedSyncArchive(destDir, archive, passphrase);
    const settings = JSON.parse(readFileSync(join(destDir, 'settings.json'), 'utf8'));
    if (settings.theme !== 'dark' || settings.nested?.safe !== 7) failures.push('safe settings did not survive sync');
    if ('apiKey' in settings || 'refresh_token' in (settings.nested || {})) failures.push('sensitive settings survived scrub');
    if (readFileSync(join(destDir, 'tokens.bin'), 'utf8') !== 'DESTINATION_TOKEN') failures.push('import overwrote local credentials');

    let wrongPassRejected = false;
    try { mod.importEncryptedSyncArchive(destDir, archive, 'wrong password'); } catch { wrongPassRejected = true; }
    if (!wrongPassRejected) failures.push('wrong passphrase was accepted');

    let shortPassRejected = false;
    try { mod.createEncryptedSyncArchive(sourceDir, join(testRoot, 'short.apex'), 'short'); } catch { shortPassRejected = true; }
    if (!shortPassRejected) failures.push('short passphrase was accepted');
  } catch (error) {
    failures.push(`runtime probe threw: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    rmSync(testRoot, { recursive: true, force: true });
  }
  return failures;
}

const failures = [];
try {
  failures.push(...await contract(await loadModule(source), source));
  const mutations = [
    ['settings scrub bypassed', (text) => text.replace('if (SENSITIVE_SETTING_KEY_RE.test(key)) continue;', 'if (false) continue;')],
    ['passphrase floor removed', (text) => text.replace('passphrase.length < 8', 'passphrase.length < 0')],
    ['preflight target validation removed', (text) => text.replace('for (const file of prepared) validateLiveTarget(root, file.out);', 'void prepared;')],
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
    console.error('encrypted-sync boundary guard FAILED');
    for (const failure of failures) console.error(' -', failure);
    process.exitCode = 1;
  } else {
    console.log('encrypted-sync boundary guard passed (AEAD + scrub + credential exclusion + transactional preflight; 3/3 mutations killed)');
  }
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}
