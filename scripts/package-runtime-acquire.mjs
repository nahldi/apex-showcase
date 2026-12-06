import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

import extractZip from 'extract-zip';
import { x as extractTar } from 'tar';

export const TOR_SIGNING_KEY_URL = 'https://keys.openpgp.org/vks/v1/by-fingerprint/EF6E286DDA85EA2A4BA7DE684E2C6E8793298290';

const SHA256_RE = /^[a-f0-9]{64}$/;
const FINGERPRINT_RE = /^[A-F0-9]{40}$/;
const TOR_ARCHIVE_MAX_BYTES = 64 * 1024 * 1024;
const TOR_SIGNATURE_MAX_BYTES = 256 * 1024;
const TOR_SIGNING_KEY_MAX_BYTES = 2 * 1024 * 1024;
const TOR_FILE_MAX_BYTES = Object.freeze({
  'tor/tor.exe': 64 * 1024 * 1024,
  'data/geoip': 32 * 1024 * 1024,
  'data/geoip6': 32 * 1024 * 1024,
});

function inside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function sha256Bytes(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function sha256File(file) {
  const hash = createHash('sha256');
  const stream = fs.createReadStream(file);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

function plainFile(file, label, maxBytes) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > maxBytes) {
    throw new Error(`${label} is missing, linked, empty, or exceeds its size bound`);
  }
  return stat;
}

function removeOwnedDirectory(cacheRoot, target) {
  const resolvedRoot = path.resolve(cacheRoot);
  const resolvedTarget = path.resolve(target);
  if (!inside(resolvedRoot, resolvedTarget) || resolvedTarget === resolvedRoot) {
    throw new Error('runtime cache cleanup target escapes its owned root');
  }
  let stat;
  try {
    stat = fs.lstatSync(resolvedTarget);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(resolvedTarget) !== resolvedTarget) {
    throw new Error('runtime cache cleanup target is not a plain directory');
  }
  fs.rmSync(resolvedTarget, { recursive: true, force: false });
}

export function pruneOwnedRuntimeCache(cacheRoot, keepNames) {
  const root = path.resolve(cacheRoot);
  if (!fs.existsSync(root)) return { removed: [] };
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink() || fs.realpathSync(root) !== root) {
    throw new Error('runtime cache root is not a plain directory');
  }
  const keep = new Set(keepNames);
  const removed = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (keep.has(entry.name)) continue;
    if (!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-z0-9._-]{8,180}$/i.test(entry.name)) {
      throw new Error(`unexpected runtime cache entry blocks bounded cleanup: ${entry.name}`);
    }
    const target = path.join(root, entry.name);
    removeOwnedDirectory(root, target);
    removed.push(target);
  }
  return { removed };
}

export function fetchHttpsBytesBounded(url, maxBytes, redirects = 0) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('download byte cap is invalid');
  if (redirects > 5) throw new Error('runtime download exceeded its redirect cap');
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('runtime download requires HTTPS');
  return new Promise((resolve, reject) => {
    const request = https.get(parsed, {
      headers: { 'user-agent': 'Apex-package-runtime/1' },
      timeout: 30_000,
    }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        let redirected;
        try {
          redirected = new URL(response.headers.location, parsed).toString();
        } catch (error) {
          reject(error);
          return;
        }
        fetchHttpsBytesBounded(redirected, maxBytes, redirects + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`runtime download failed with HTTP ${status}`));
        return;
      }
      const declared = Number(response.headers['content-length'] || 0);
      if (declared > maxBytes) {
        response.destroy();
        reject(new Error('runtime download exceeds its declared byte cap'));
        return;
      }
      const chunks = [];
      let received = 0;
      response.on('data', (chunk) => {
        received += chunk.length;
        if (received > maxBytes) {
          response.destroy(new Error('runtime download exceeds its streaming byte cap'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => resolve(Buffer.concat(chunks, received)));
      response.on('error', reject);
    });
    request.on('timeout', () => request.destroy(new Error('runtime download timed out')));
    request.on('error', reject);
  });
}

export async function extractUvZipBytes(bytes, targetDir) {
  const resolvedTarget = path.resolve(targetDir);
  const parent = path.dirname(resolvedTarget);
  fs.mkdirSync(parent, { recursive: true });
  const archive = path.join(parent, `.uv-${process.pid}-${Date.now()}.zip`);
  const expanded = path.join(resolvedTarget, '.verified-archive');
  fs.writeFileSync(archive, bytes, { flag: 'wx' });
  try {
    fs.mkdirSync(expanded, { recursive: false });
    await extractZip(archive, { dir: expanded });
    const expectedArchiveFiles = ['uv.exe', 'uvw.exe', 'uvx.exe'];
    const entries = fs.readdirSync(expanded, { withFileTypes: true });
    const actualNames = entries.map((entry) => entry.name).sort();
    if (
      JSON.stringify(actualNames) !== JSON.stringify(expectedArchiveFiles)
      || entries.some((entry) => !entry.isFile() || entry.isSymbolicLink())
    ) {
      throw new Error('uv archive contains an unexpected or non-file entry');
    }
    for (const fileName of ['uv.exe', 'uvx.exe']) {
      fs.copyFileSync(path.join(expanded, fileName), path.join(resolvedTarget, fileName), fs.constants.COPYFILE_EXCL);
    }
  } finally {
    if (fs.existsSync(expanded)) fs.rmSync(expanded, { recursive: true, force: true });
    fs.rmSync(archive, { force: true });
  }
}

                                                                                 
                                                                                
                                                                         
                                                                              
                                       
const GPG_INSTALL_LOCATIONS = Object.freeze([
  'C:\\Program Files\\Git\\usr\\bin\\gpg.exe',
  'C:\\Program Files\\GnuPG\\bin\\gpg.exe',
  'C:\\Program Files (x86)\\GnuPG\\bin\\gpg.exe',
  '/usr/bin/gpg',
  '/usr/local/bin/gpg',
  '/opt/homebrew/bin/gpg',
]);

function sha256FileSync(file) {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const fd = fs.openSync(file, 'r');
  try {
    let bytesRead = 0;
    do {
      bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytesRead) hash.update(buffer.subarray(0, bytesRead));
    } while (bytesRead);
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

                                                                               
                                                                                 
                                                                                
function pinnedGpgDigests() {
  const pins = new Set();
  for (const raw of String(process.env.APEX_GPG_SHA256 || '').split(/[\s,]+/)) {
    const value = raw.trim().toLowerCase();
    if (SHA256_RE.test(value)) pins.add(value);
  }
  return pins;
}

function sameResolvedPath(left, right) {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function resolveGpgExecutable(explicit) {
                                                                               
                                                                              
                                                                                
                                                                               
                                                          
  const pins = pinnedGpgDigests();
  for (const candidate of [explicit, ...GPG_INSTALL_LOCATIONS].filter(Boolean)) {
    try {
      if (!path.isAbsolute(candidate)) continue;
      const resolved = path.resolve(candidate);
      const canonical = fs.realpathSync.native(resolved);
      if (!sameResolvedPath(canonical, resolved)) continue;
      const stat = fs.lstatSync(canonical);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      if (pins.size && !pins.has(sha256FileSync(canonical))) continue;
      execFileSync(canonical, ['--version'], {
        encoding: 'utf8',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 10_000,
      });
      return canonical;
    } catch {
                                        
    }
  }
  throw new Error(
    'OpenPGP verification requires a trusted gpg at a known absolute install path'
    + (pinnedGpgDigests().size ? ' matching APEX_GPG_SHA256' : '')
    + '; no supported executable was found',
  );
}

function runGpg(executable, args, options = {}) {
  try {
    return execFileSync(executable, args, {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeout || 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch (error) {
    const stderr = String(error?.stderr || '').trim().slice(0, 2_000);
    throw new Error(`gpg verification failed${stderr ? `: ${stderr}` : ''}`);
  }
}

function gpgPath(file) {
  const resolved = path.resolve(file).replaceAll('\\', '/');
  const drive = resolved.match(/^([A-Za-z]):\/(.*)$/);
  return drive ? `/${drive[1].toLowerCase()}/${drive[2]}` : resolved;
}

function importedFingerprints(executable, home) {
  const output = runGpg(executable, [
    '--batch', '--no-tty', '--homedir', gpgPath(home),
    '--with-colons', '--fingerprint', '--list-keys',
  ]);
  return output.split(/\r?\n/)
    .filter((line) => line.startsWith('fpr:'))
    .map((line) => String(line.split(':')[9] || '').toUpperCase())
    .filter((value) => FINGERPRINT_RE.test(value));
}

function createVerifiedKeyring(keyBytes, expectedFingerprint) {
  const fingerprint = String(expectedFingerprint || '').replace(/\s+/g, '').toUpperCase();
  if (!FINGERPRINT_RE.test(fingerprint)) throw new Error('Tor signing fingerprint is invalid');
  const gpg = resolveGpgExecutable();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-tor-gpg-'));
  const keyFile = path.join(home, 'tor-signing-key.asc');
  const keyringPath = path.join(home, 'tor-signing-key.gpg');
  fs.writeFileSync(keyFile, keyBytes, { flag: 'wx' });
  try {
    runGpg(gpg, [
      '--batch', '--no-tty', '--homedir', gpgPath(home),
      '--status-fd', '1', '--import', gpgPath(keyFile),
    ]);
    const fingerprints = importedFingerprints(gpg, home);
    if (!fingerprints.includes(fingerprint)) throw new Error('downloaded Tor signing key fingerprint mismatch');
    return { gpg, home, keyringPath };
  } catch (error) {
    fs.rmSync(home, { recursive: true, force: true });
    throw error;
  }
}

export function verifyTorDetachedSignature(input) {
  const keyringPath = path.resolve(input.keyringPath);
  const home = path.dirname(keyringPath);
  const gpg = resolveGpgExecutable(input.gpgExecutable);
  let output;
  try {
    output = runGpg(gpg, [
      '--batch', '--no-tty', '--homedir', gpgPath(home),
      '--status-fd', '1', '--verify', gpgPath(input.signaturePath), gpgPath(input.artifactPath),
    ], { timeout: 60_000 });
  } catch {
    return { valid: false, primaryKeyFingerprint: '' };
  }
  const valid = output.split(/\r?\n/)
    .map((line) => line.match(/^\[GNUPG:\] VALIDSIG ([A-F0-9]{40})(?:\s+.*\s+([A-F0-9]{40}))?$/i))
    .find(Boolean);
  if (!valid) return { valid: false, primaryKeyFingerprint: '' };
  return { valid: true, primaryKeyFingerprint: String(valid[2] || valid[1]).toUpperCase() };
}

function normalizeArchivePath(value) {
  return String(value || '').replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
}

export function verifyTorResourceDirectory(resourceDir, requiredFiles) {
  const root = path.resolve(resourceDir);
  const expected = [...requiredFiles].map(normalizeArchivePath).sort();
  const actual = [];
  const files = {};
  const pending = [root];
  while (pending.length) {
    const current = pending.pop();
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink()) throw new Error('Tor runtime resource contains a symbolic link');
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(current).sort().reverse()) pending.push(path.join(current, name));
      continue;
    }
    if (!stat.isFile()) throw new Error('Tor runtime resource contains a non-file entry');
    const relative = normalizeArchivePath(path.relative(root, current));
    actual.push(relative);
    const maxBytes = TOR_FILE_MAX_BYTES[relative];
    if (!maxBytes) throw new Error(`Tor runtime resource contains unexpected file ${relative}`);
    plainFile(current, `Tor runtime ${relative}`, maxBytes);
    const bytes = fs.readFileSync(current);
    files[relative] = { file: current, bytes: bytes.length, sha256: sha256Bytes(bytes) };
  }
  actual.sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Tor runtime resource file set mismatch: ${actual.join(', ')}`);
  }
  return files;
}

async function extractSelectedTorFiles(archivePath, targetDir, requiredFiles) {
  const required = new Set(requiredFiles.map(normalizeArchivePath));
  fs.mkdirSync(targetDir, { recursive: true });
  await extractTar({
    cwd: path.resolve(targetDir),
    file: path.resolve(archivePath),
    strict: true,
    preservePaths: false,
    filter(entryPath, entry) {
      const normalized = normalizeArchivePath(entryPath);
      if (!required.has(normalized)) return false;
      if (entry.type !== 'File' && entry.type !== 'OldFile') {
        throw new Error(`Tor runtime archive required entry is not a regular file: ${normalized}`);
      }
      return true;
    },
  });
  return verifyTorResourceDirectory(targetDir, requiredFiles);
}

async function verifyArtifactSet(options, paths) {
  const keyBytes = fs.readFileSync(paths.key);
  const keyring = createVerifiedKeyring(keyBytes, options.manifest.signingKeyFingerprint);
  try {
    return await options.verifyArtifact({
      artifactPath: paths.archive,
      signaturePath: paths.signature,
      keyringPath: keyring.keyringPath,
      sha256: sha256File,
      verifyOpenPgp: (input) => verifyTorDetachedSignature({ ...input, gpgExecutable: keyring.gpg }),
    });
  } finally {
    fs.rmSync(keyring.home, { recursive: true, force: true });
  }
}

async function downloadTorArtifactSet(options, stage) {
  const archiveBytes = await options.fetchBytes(options.manifest.archiveUrl, TOR_ARCHIVE_MAX_BYTES);
  if (sha256Bytes(archiveBytes) !== String(options.manifest.sha256).toLowerCase()) {
    throw new Error('downloaded Tor archive digest mismatch');
  }
  const signatureBytes = await options.fetchBytes(options.manifest.signatureUrl, TOR_SIGNATURE_MAX_BYTES);
  const keyBytes = await options.fetchBytes(options.keyUrl, TOR_SIGNING_KEY_MAX_BYTES);
  const paths = {
    archive: path.join(stage, options.manifest.archiveFile),
    signature: path.join(stage, `${options.manifest.archiveFile}.asc`),
    key: path.join(stage, 'tor-signing-key.asc'),
  };
  fs.writeFileSync(paths.archive, archiveBytes, { flag: 'wx' });
  fs.writeFileSync(paths.signature, signatureBytes, { flag: 'wx' });
  fs.writeFileSync(paths.key, keyBytes, { flag: 'wx' });
  return paths;
}

export async function prepareVerifiedTorResource(options) {
  if (!options?.manifest || typeof options.verifyArtifact !== 'function') {
    throw new Error('Tor resource acquisition requires a manifest and artifact verifier');
  }
  const digest = String(options.manifest.sha256 || '').toLowerCase();
  if (!SHA256_RE.test(digest)) throw new Error('Tor resource archive digest is invalid');
  const cacheRoot = path.resolve(options.cacheDir);
  const cacheName = `${options.manifest.bundleVersion}-${digest}`;
  const artifactDir = path.join(cacheRoot, cacheName);
  const artifactPaths = {
    archive: path.join(artifactDir, options.manifest.archiveFile),
    signature: path.join(artifactDir, `${options.manifest.archiveFile}.asc`),
    key: path.join(artifactDir, 'tor-signing-key.asc'),
  };
  const targetDir = path.resolve(options.targetDir);
  if (fs.existsSync(targetDir)) throw new Error('Tor resource target already exists');
  fs.mkdirSync(cacheRoot, { recursive: true });
  pruneOwnedRuntimeCache(cacheRoot, [cacheName]);

  let cacheHit = false;
  let verification;
  try {
    plainFile(artifactPaths.archive, 'cached Tor archive', TOR_ARCHIVE_MAX_BYTES);
    plainFile(artifactPaths.signature, 'cached Tor signature', TOR_SIGNATURE_MAX_BYTES);
    plainFile(artifactPaths.key, 'cached Tor signing key', TOR_SIGNING_KEY_MAX_BYTES);
    verification = await verifyArtifactSet(options, artifactPaths);
    cacheHit = true;
  } catch {
    removeOwnedDirectory(cacheRoot, artifactDir);
    const stage = path.join(cacheRoot, `.tor-stage-${process.pid}-${Date.now()}`);
    fs.mkdirSync(stage, { recursive: false });
    try {
      const stagedPaths = await downloadTorArtifactSet({
        ...options,
        fetchBytes: options.fetchBytes || fetchHttpsBytesBounded,
        keyUrl: options.keyUrl || TOR_SIGNING_KEY_URL,
      }, stage);
      verification = await verifyArtifactSet(options, stagedPaths);
      fs.renameSync(stage, artifactDir);
    } catch (error) {
      fs.rmSync(stage, { recursive: true, force: true });
      throw error;
    }
  }

  try {
    const files = await extractSelectedTorFiles(artifactPaths.archive, targetDir, options.manifest.requiredFiles);
    const archiveStat = plainFile(artifactPaths.archive, 'verified Tor archive', TOR_ARCHIVE_MAX_BYTES);
    return { resourceDir: targetDir, files, verification, cacheHit, archiveBytes: archiveStat.size, cacheName };
  } catch (error) {
    if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
    throw error;
  }
}
