import crypto from 'node:crypto';
import nodeFs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

                                                                            
                                                                          
                                                                      
                                                                              
                                                                          
                                                                             
                                                            
const fs = (() => {
  if (!process.versions?.electron) return nodeFs;
  try { return createRequire(import.meta.url)('original-fs'); } catch { return nodeFs; }
})();

const BOOTSTRAP_SCHEMA = 1;
const TRANSACTION_FILE = 'bootstrap-transaction.json';
const RECEIPT_FILE = 'bootstrap-receipt.json';
const MAX_FILES = 20_000;
const MAX_BYTES = 4 * 1024 * 1024 * 1024;

export function createSingleFlightOperationGate() {
  let active = null;
  return Object.freeze({
    inFlight: () => active !== null,
    run(work) {
      if (active) return active;
      const started = Promise.resolve().then(work);
      active = started.finally(() => { active = null; });
      return active;
    },
  });
}

function samePath(left, right) {
  const a = path.resolve(String(left || ''));
  const b = path.resolve(String(right || ''));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function isInside(parent, child) {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!!relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function assertPlainDirectory(root, label, create = false, filesystem = fs) {
  const resolved = path.resolve(String(root || ''));
  if (create) filesystem.mkdirSync(resolved, { recursive: true });
  const info = filesystem.lstatSync(resolved);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`${label} is not a plain directory`);
  if (!samePath(filesystem.realpathSync.native(resolved), resolved)) throw new Error(`${label} canonical path changed`);
  return resolved;
}

function canonicalPlannedDirectory(root, label, filesystem = fs) {
  const resolved = path.resolve(String(root || ''));
  let cursor = resolved;
  const missing = [];
  while (!filesystem.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (samePath(parent, cursor)) throw new Error(`${label} has no existing directory ancestor`);
    missing.unshift(path.basename(cursor));
    cursor = parent;
  }
  const canonicalAncestor = assertPlainDirectory(cursor, `${label} existing ancestor`, false, filesystem);
  return missing.length ? path.join(canonicalAncestor, ...missing) : canonicalAncestor;
}

function assertInstallUpdatesDisjoint(installInput, updatesInput, label, filesystem = fs) {
  const installDir = canonicalPlannedDirectory(installInput, `${label} install root`, filesystem);
  const updatesDir = canonicalPlannedDirectory(updatesInput, `${label} updates root`, filesystem);
  if (isInside(installDir, updatesDir) || isInside(updatesDir, installDir)) {
    throw new Error(`${label} install and updates roots overlap`);
  }
  return { installDir, updatesDir };
}

function assertPlainFile(file, label) {
  const resolved = path.resolve(file);
  const info = fs.lstatSync(resolved);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(`${label} is not a plain file`);
  return resolved;
}

function durableWrite(file, payload) {
  const destination = path.resolve(file);
  const dir = assertPlainDirectory(path.dirname(destination), 'durable write parent', true);
  const tmp = path.join(dir, `.${path.basename(destination)}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    let offset = 0;
    while (offset < bytes.length) offset += fs.writeSync(fd, bytes, offset, bytes.length - offset);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, destination);
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw error;
  }
}

function removeExactPlainDirectory(candidate, label) {
  const resolved = path.resolve(candidate);
  if (!fs.existsSync(resolved)) return;
  assertPlainDirectory(resolved, label);
  fs.rmSync(resolved, { recursive: true, force: false });
}

function sha256File(file) {
  const hash = crypto.createHash('sha256');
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

function manifestDigest(files) {
  const hash = crypto.createHash('sha256');
  for (const entry of files) hash.update(`${entry.path}\0${entry.size}\0${entry.sha256}\n`, 'utf8');
  return hash.digest('hex');
}

export function buildBootstrapTreeManifest(root, executableName) {
  const canonicalRoot = assertPlainDirectory(root, 'manifest root');
  const files = [];
  let totalBytes = 0;
  const stack = [canonicalRoot];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const info = fs.lstatSync(full);
      if (info.isSymbolicLink()) throw new Error(`manifest tree contains reparse entry: ${full}`);
      if (info.isDirectory()) {
        stack.push(full);
        continue;
      }
      if (!info.isFile()) throw new Error(`manifest tree contains unsupported entry: ${full}`);
      const relative = path.relative(canonicalRoot, full).split(path.sep).join('/');
      if (!relative || relative.startsWith('../') || path.isAbsolute(relative)) throw new Error('manifest entry escaped root');
      totalBytes += info.size;
      if (files.length + 1 > MAX_FILES || totalBytes > MAX_BYTES) throw new Error('bootstrap manifest exceeds bounded file or byte limit');
      files.push({ path: relative, size: info.size, sha256: sha256File(full) });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const required = [String(executableName || ''), 'resources/app.asar', 'resources/channel.json'];
  for (const relative of required) {
    if (!files.some((entry) => entry.path.toLowerCase() === relative.toLowerCase())) {
      throw new Error(`bootstrap manifest is missing required file: ${relative}`);
    }
  }
  return {
    schemaVersion: BOOTSTRAP_SCHEMA,
    fileCount: files.length,
    totalBytes,
    treeSha256: manifestDigest(files),
    files,
  };
}

function abortError(signal) {
  return signal?.reason instanceof Error ? signal.reason : new Error('bootstrap manifest cancelled');
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}

async function sha256FileResponsive(file, options = {}) {
  const filesystem = options.filesystem || fs;
  const signal = options.signal;
  throwIfAborted(signal);
  const hash = crypto.createHash('sha256');
  const before = await filesystem.promises.stat(file);
  let bytes = 0;
  const stream = filesystem.createReadStream(file, { highWaterMark: 256 * 1024 });
  const onAbort = () => stream.destroy(abortError(signal));
  signal?.addEventListener('abort', onAbort, { once: true });
  if (signal?.aborted) {
    signal.removeEventListener('abort', onAbort);
    stream.destroy();
    throw abortError(signal);
  }
  try {
    for await (const chunk of stream) {
      throwIfAborted(signal);
      hash.update(chunk);
      bytes += chunk.length;
      options.onBytes?.(chunk.length);
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  throwIfAborted(signal);
  const after = await filesystem.promises.stat(file);
  if (bytes !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs) {
    throw new Error(`bootstrap manifest source changed while hashing: ${file}`);
  }
  return { size: bytes, sha256: hash.digest('hex') };
}

export async function buildBootstrapTreeManifestResponsive(root, executableName, options = {}) {
  const filesystem = options.filesystem || fs;
  const signal = options.signal;
  const phase = String(options.phase || 'manifest');
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  throwIfAborted(signal);
  const canonicalRoot = assertPlainDirectory(root, 'manifest root', false, filesystem);
  const paths = [];
  const stack = [canonicalRoot];
  let bytesTotal = 0;
  while (stack.length) {
    throwIfAborted(signal);
    const current = stack.pop();
    const entries = filesystem.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const info = filesystem.lstatSync(full);
      if (info.isSymbolicLink()) throw new Error(`manifest tree contains reparse entry: ${full}`);
      if (info.isDirectory()) { stack.push(full); continue; }
      if (!info.isFile()) throw new Error(`manifest tree contains unsupported entry: ${full}`);
      const relative = path.relative(canonicalRoot, full).split(path.sep).join('/');
      if (!relative || relative.startsWith('../') || path.isAbsolute(relative)) throw new Error('manifest entry escaped root');
      paths.push({ full, relative, size: info.size });
      bytesTotal += info.size;
      if (paths.length > MAX_FILES) throw new Error('bootstrap manifest exceeds bounded file count');
      if (bytesTotal > MAX_BYTES) throw new Error('bootstrap manifest exceeds bounded byte limit');
    }
  }
  paths.sort((a, b) => a.relative.localeCompare(b.relative));
  const files = [];
  let bytesDone = 0;
  let filesDone = 0;
  let lastProgressBytes = 0;
  let lastProgressAt = 0;
  const emitProgress = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && bytesDone - lastProgressBytes < 8 * 1024 * 1024 && now - lastProgressAt < 250) return;
    lastProgressBytes = bytesDone;
    lastProgressAt = now;
    onProgress({ phase, bytesDone, bytesTotal, filesDone, filesTotal: paths.length });
  };
  emitProgress(true);
  for (const item of paths) {
    const digest = await sha256FileResponsive(item.full, {
      filesystem,
      signal,
      onBytes(count) {
        bytesDone += count;
        emitProgress(false);
      },
    });
    files.push({ path: item.relative, ...digest });
    filesDone += 1;
    emitProgress(true);
  }
  const required = [String(executableName || ''), 'resources/app.asar', 'resources/channel.json'];
  for (const relative of required) {
    if (!files.some((entry) => entry.path.toLowerCase() === relative.toLowerCase())) {
      throw new Error(`bootstrap manifest is missing required file: ${relative}`);
    }
  }
  return { schemaVersion: BOOTSTRAP_SCHEMA, fileCount: files.length, totalBytes: bytesDone, treeSha256: manifestDigest(files), files };
}

function validateSource(updatesDir, sourceDir, channel, mode, filesystem = fs) {
  const source = assertPlainDirectory(sourceDir, 'transaction source', false, filesystem);
  if (!isInside(updatesDir, source) || samePath(updatesDir, source)) throw new Error('transaction source escaped updates root');
  const relative = path.relative(updatesDir, source).split(path.sep).join('/');
  if (mode === 'update') {
    if (!new RegExp(`^staged-${String(channel).replace(/[^a-z0-9_-]/gi, '')}-[a-z0-9._-]+/package(?:/[^/]+)?$`, 'i').test(relative)) {
      throw new Error('update source is not an exact staged package root');
    }
  } else if (relative !== 'rollback' && relative !== 'rollback-redo') {
    throw new Error('rollback source is not an exact fixed slot');
  }
  return source;
}

export function writeExternalUpdateTransaction(input) {
  const planned = assertInstallUpdatesDisjoint(input.installDir, input.updatesDir, 'transaction');
  const installDir = assertPlainDirectory(planned.installDir, 'install root');
  const updatesDir = assertPlainDirectory(planned.updatesDir, 'updates root', true);
  const executableName = String(input.executableName || '');
  if (!/^[^\\/:*?"<>|]+\.exe$/i.test(executableName)) throw new Error('invalid executable name');
  const channel = String(input.channel || '');
  if (channel !== 'prod' && channel !== 'dev') throw new Error('invalid update channel');
  const mode = String(input.mode || '');
  if (mode !== 'update' && mode !== 'rollback') throw new Error('invalid transaction mode');
  const sourceDir = validateSource(updatesDir, input.sourceDir, channel, mode);
  const backupDir = assertPlainDirectory(input.backupDir, 'rollback backup');
  const fixedBackups = [path.join(updatesDir, 'rollback'), path.join(updatesDir, 'rollback-redo')];
  if (!fixedBackups.some((candidate) => samePath(candidate, backupDir))) throw new Error('rollback backup is not an exact fixed slot');
  if (samePath(sourceDir, installDir) || samePath(backupDir, installDir)) throw new Error('transaction roots alias live install');
  const sourceManifest = buildBootstrapTreeManifest(sourceDir, executableName);
  const installManifest = buildBootstrapTreeManifest(installDir, executableName);
  const backupManifest = buildBootstrapTreeManifest(backupDir, executableName);
  if (backupManifest.treeSha256 !== installManifest.treeSha256
    || backupManifest.fileCount !== installManifest.fileCount
    || backupManifest.totalBytes !== installManifest.totalBytes) {
    throw new Error('rollback backup does not match current install manifest');
  }
  const transaction = {
    schemaVersion: BOOTSTRAP_SCHEMA,
    transactionId: crypto.randomUUID(),
    channel,
    mode,
    createdAt: new Date().toISOString(),
    sourceDir,
    installDir,
    backupDir,
    executableName,
    sourceManifest,
    installManifest,
    rollbackState: input.rollbackState && typeof input.rollbackState === 'object' ? input.rollbackState : null,
    clearStagedState: input.clearStagedState === true,
  };
  durableWrite(path.join(updatesDir, TRANSACTION_FILE), JSON.stringify(transaction));
  return transaction;
}

                                                                          
                                                                               
                                                                     
export function manifestMatchesTreeMetadata(manifest, root, filesystem = fs) {
  const canonicalRoot = assertPlainDirectory(root, 'manifest anchor root', false, filesystem);
  const actual = new Map();
  const stack = [canonicalRoot];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of filesystem.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      const info = filesystem.lstatSync(full);
      if (info.isSymbolicLink()) return false;
      if (info.isDirectory()) { stack.push(full); continue; }
      if (!info.isFile()) return false;
      actual.set(path.relative(canonicalRoot, full).split(path.sep).join('/'), info.size);
      if (actual.size > MAX_FILES) return false;
    }
  }
  if (actual.size !== manifest.fileCount || manifest.files.length !== manifest.fileCount) return false;
  let bytes = 0;
  for (const entry of manifest.files) {
    const size = actual.get(String(entry.path));
    if (size === undefined || size !== Number(entry.size)) return false;
    bytes += size;
  }
  return bytes === Number(manifest.totalBytes);
}

export async function writeExternalUpdateTransactionResponsive(input, options = {}) {
  const filesystem = options.filesystem || fs;
  const signal = options.signal;
  throwIfAborted(signal);
  const planned = assertInstallUpdatesDisjoint(input.installDir, input.updatesDir, 'transaction', filesystem);
  const installDir = assertPlainDirectory(planned.installDir, 'install root', false, filesystem);
  const updatesDir = assertPlainDirectory(planned.updatesDir, 'updates root', true, filesystem);
  const executableName = String(input.executableName || '');
  if (!/^[^\\/:*?"<>|]+\.exe$/i.test(executableName)) throw new Error('invalid executable name');
  const channel = String(input.channel || '');
  if (channel !== 'prod' && channel !== 'dev') throw new Error('invalid update channel');
  const mode = String(input.mode || '');
  if (mode !== 'update' && mode !== 'rollback') throw new Error('invalid transaction mode');
  const sourceDir = validateSource(updatesDir, input.sourceDir, channel, mode, filesystem);
  const backupDir = assertPlainDirectory(input.backupDir, 'rollback backup', false, filesystem);
  const fixedBackups = [path.join(updatesDir, 'rollback'), path.join(updatesDir, 'rollback-redo')];
  if (!fixedBackups.some((candidate) => samePath(candidate, backupDir))) throw new Error('rollback backup is not an exact fixed slot');
  if (samePath(sourceDir, installDir) || samePath(backupDir, installDir)) throw new Error('transaction roots alias live install');
  const buildManifest = async (root, phase) => {
    try {
      return await buildBootstrapTreeManifestResponsive(root, executableName, {
        filesystem,
        signal,
        phase,
        onProgress: options.onProgress,
      });
    } catch (error) {
      throw new Error(`${phase} failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  };
                                                                                
                                                                             
                                                                                
                                                                              
                                                                         
                                                                                
                                                                               
                                                                             
                                                                        
  const backupMode = input.backupMode === 'bootstrap-rename' ? 'bootstrap-rename' : 'pre-copied';
  const precomputed = options.precomputedManifests || null;
                                                                               
                                                                               
                                                                             
                                                                              
                                                                             
  const anchored = (manifest, root, label) => {
    if (!manifest) return null;
    if (manifest.schemaVersion !== BOOTSTRAP_SCHEMA || !Array.isArray(manifest.files)) {
      throw new Error(`${label} precomputed manifest is malformed`);
    }
    if (!manifestMatchesTreeMetadata(manifest, root, filesystem)) {
      throw new Error(`${label} tree changed since staging; re-stage the update`);
    }
    if (options.onProgress) {
      try { options.onProgress({ phase: `${label}-anchored`, bytesDone: manifest.totalBytes, bytesTotal: manifest.totalBytes, filesDone: manifest.fileCount, filesTotal: manifest.fileCount }); } catch {}
    }
    return manifest;
  };
  const sourceManifest = anchored(precomputed?.sourceManifest, sourceDir, 'source-manifest')
    || await buildManifest(sourceDir, 'source-manifest');
  const installManifest = anchored(precomputed?.installManifest, installDir, 'install-manifest')
    || await buildManifest(installDir, 'install-manifest');
  if (backupMode !== 'bootstrap-rename') {
    const backupManifest = await buildManifest(backupDir, 'backup-manifest');
    if (backupManifest.treeSha256 !== installManifest.treeSha256
      || backupManifest.fileCount !== installManifest.fileCount
      || backupManifest.totalBytes !== installManifest.totalBytes) {
      throw new Error('rollback backup does not match current install manifest');
    }
  }
  const transaction = {
    schemaVersion: BOOTSTRAP_SCHEMA,
    transactionId: crypto.randomUUID(),
    channel,
    mode,
    createdAt: new Date().toISOString(),
    sourceDir,
    installDir,
    backupDir,
    backupMode,
    executableName,
    sourceManifest,
    installManifest,
    rollbackState: input.rollbackState && typeof input.rollbackState === 'object' ? input.rollbackState : null,
    clearStagedState: input.clearStagedState === true,
  };
  durableWrite(path.join(updatesDir, TRANSACTION_FILE), JSON.stringify(transaction));
  return transaction;
}

export function copyVerifiedBootstrapTree(input) {
  if (process.platform !== 'win32') throw new Error('verified bootstrap copy is Windows-only');
  const sourceDir = assertPlainDirectory(input.sourceDir, 'verified copy source');
  const destinationDir = path.resolve(String(input.destinationDir || ''));
  const destinationParent = assertPlainDirectory(path.dirname(destinationDir), 'verified copy destination parent', true);
  if (!samePath(path.dirname(destinationDir), destinationParent)) throw new Error('verified copy destination parent changed');
  if (samePath(sourceDir, destinationDir) || isInside(sourceDir, destinationDir)) throw new Error('verified copy roots overlap');
  const sourceManifest = buildBootstrapTreeManifest(sourceDir, input.executableName);
  removeExactPlainDirectory(destinationDir, 'verified copy destination');
  fs.mkdirSync(destinationDir, { recursive: false });
  assertPlainDirectory(destinationDir, 'verified copy destination');
  const result = spawnSync('robocopy.exe', [sourceDir, destinationDir, '/MIR', '/R:2', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], {
    encoding: 'utf8', windowsHide: true, timeout: Number(input.timeoutMs || 600_000),
  });
  if (result.error) throw result.error;
  if (result.status === null || result.status >= 8) {
    throw new Error(`verified copy failed with ${result.status ?? 'no exit code'}: ${(result.stderr || result.stdout || '').trim()}`);
  }
  const destinationManifest = buildBootstrapTreeManifest(destinationDir, input.executableName);
  if (destinationManifest.treeSha256 !== sourceManifest.treeSha256
    || destinationManifest.fileCount !== sourceManifest.fileCount
    || destinationManifest.totalBytes !== sourceManifest.totalBytes) {
    throw new Error('verified copy destination manifest differs from source');
  }
  return { sourceManifest, destinationManifest, destinationDir };
}

function psLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function renderBootstrapPowerShell() {
  return String.raw`param([Parameter(Mandatory=$true)][string]$ConfigPath, [string]$AuthorizedApply = '')
$ErrorActionPreference = 'Stop'
# The relaunch chain (app -> wscript -> this process) inherits the APP's working
# directory, which Start-Apex roots inside the install dir. A mover whose own
# cwd is inside the directory it renames fails with "is in use" (field failure:
# v6.7.0 -> v6.7.1 one-click apply, 2026-08-17). Release the inherited cwd
# before any gate or move.
Set-Location -LiteralPath $env:SystemRoot

function Same-Path([string]$Left, [string]$Right) {
  return [IO.Path]::GetFullPath($Left).Equals([IO.Path]::GetFullPath($Right), [StringComparison]::OrdinalIgnoreCase)
}
function Test-Inside([string]$Parent, [string]$Child) {
  $parentFull = [IO.Path]::GetFullPath($Parent).TrimEnd('\') + '\'
  $childFull = [IO.Path]::GetFullPath($Child)
  return $childFull.StartsWith($parentFull, [StringComparison]::OrdinalIgnoreCase)
}
function Get-Sha256([string]$Path) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try {
    $stream = [IO.File]::OpenRead($Path)
    try {
      return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant()
    } finally {
      $stream.Dispose()
    }
  } finally {
    $sha.Dispose()
  }
}
function Assert-NoReparseAncestry([string]$Candidate, [bool]$LeafMayBeMissing = $false) {
  $full = [IO.Path]::GetFullPath($Candidate)
  $root = [IO.Path]::GetPathRoot($full)
  $cursor = $root
  $relative = $full.Substring($root.Length)
  $parts = @($relative.Split(@('\'), [StringSplitOptions]::RemoveEmptyEntries))
  for ($i = 0; $i -lt $parts.Count; $i++) {
    $cursor = Join-Path $cursor $parts[$i]
    if (!(Test-Path -LiteralPath $cursor)) {
      if ($LeafMayBeMissing -and $i -eq $parts.Count - 1) { return }
      throw "path component is missing: $cursor"
    }
    $item = Get-Item -LiteralPath $cursor -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "reparse path rejected: $cursor" }
  }
}
function Assert-PlainDirectory([string]$Candidate, [string]$Label) {
  Assert-NoReparseAncestry $Candidate $false
  if (!(Test-Path -LiteralPath $Candidate -PathType Container)) { throw "$Label is not a directory" }
}
function Write-DurableJson([string]$Path, $Value) {
  $parent = Split-Path -Parent $Path
  Assert-PlainDirectory $parent 'durable JSON parent'
  $tmp = Join-Path $parent ('.' + [IO.Path]::GetFileName($Path) + '.' + [Guid]::NewGuid().ToString('N') + '.tmp')
  $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($Value | ConvertTo-Json -Depth 100 -Compress))
  $stream = [IO.FileStream]::new($tmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None, 4096, [IO.FileOptions]::WriteThrough)
  try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
  Move-Item -LiteralPath $tmp -Destination $Path -Force
}
function Quarantine-RejectedTransaction([string]$TransactionFile, [string]$UpdatesDir) {
  if (!(Test-Path -LiteralPath $TransactionFile)) { return $null }
  Assert-NoReparseAncestry $TransactionFile $false
  if (!(Test-Path -LiteralPath $TransactionFile -PathType Leaf)) { throw 'rejected transaction is not a plain file' }
  $source = Get-Item -LiteralPath $TransactionFile -Force
  if (($source.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'rejected transaction is a reparse entry' }
  $sourceHash = Get-Sha256 $TransactionFile
  $name = 'bootstrap-rejected-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + '-' + [Guid]::NewGuid().ToString('N') + '.json'
  $destination = Join-Path $UpdatesDir $name
  Assert-NoReparseAncestry $destination $true
  if ($source.Length -le 1MB) {
    Move-Item -LiteralPath $TransactionFile -Destination $destination
  } else {
    Write-DurableJson $destination @{
      schemaVersion = 1
      evidenceOnly = $true
      originalSize = [Int64]$source.Length
      originalSha256 = $sourceHash
      rejectedAt = (Get-Date).ToString('o')
    }
    Remove-Item -LiteralPath $TransactionFile -Force
  }
  Assert-NoReparseAncestry $destination $false
  $retained = @(Get-ChildItem -LiteralPath $UpdatesDir -Force | Where-Object {
    !$_.PSIsContainer -and $_.Name -match '^bootstrap-rejected-.*\.json$'
  } | Sort-Object LastWriteTimeUtc -Descending)
  foreach ($old in @($retained | Select-Object -Skip 16)) {
    if (($old.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
    Remove-Item -LiteralPath $old.FullName -Force
  }
  return [PSCustomObject]@{
    fileName = $name
    originalSize = [Int64]$source.Length
    originalSha256 = $sourceHash
    evidenceOnly = $source.Length -gt 1MB
  }
}
function Remove-ExactPlainDirectory([string]$Candidate) {
  if (!(Test-Path -LiteralPath $Candidate)) { return }
  Assert-PlainDirectory $Candidate 'owned transaction directory'
  Remove-Item -LiteralPath $Candidate -Recurse -Force
}
function Get-PlainFiles([string]$Root) {
  Assert-PlainDirectory $Root 'manifest root'
  $result = New-Object System.Collections.Generic.List[object]
  $stack = New-Object System.Collections.Generic.Stack[string]
  $stack.Push([IO.Path]::GetFullPath($Root))
  while ($stack.Count -gt 0) {
    $current = $stack.Pop()
    foreach ($entry in @(Get-ChildItem -LiteralPath $current -Force)) {
      if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "manifest tree contains reparse entry: $($entry.FullName)" }
      if ($entry.PSIsContainer) { $stack.Push($entry.FullName); continue }
      $result.Add($entry)
      if ($result.Count -gt 20000) { throw 'manifest file count exceeded' }
    }
  }
  return @($result | ForEach-Object { $_ })
}
function Test-Manifest([string]$Root, $Manifest) {
  try {
    if ($Manifest.schemaVersion -ne 1) { return $false }
    $actual = @(Get-PlainFiles $Root)
    if ($actual.Count -ne [int]$Manifest.fileCount) { return $false }
    [Int64]$bytes = 0
    foreach ($entry in @($Manifest.files)) {
      $rel = [string]$entry.path
      if (!$rel -or [IO.Path]::IsPathRooted($rel) -or $rel.Contains('..')) { return $false }
      $file = Join-Path $Root ($rel.Replace('/', '\'))
      Assert-NoReparseAncestry $file $false
      if (!(Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
      $item = Get-Item -LiteralPath $file -Force
      if ($item.Length -ne [Int64]$entry.size) { return $false }
      $bytes += $item.Length
      $hash = Get-Sha256 $file
      if ($hash -ne ([string]$entry.sha256).ToLowerInvariant()) { return $false }
    }
    return $bytes -eq [Int64]$Manifest.totalBytes
  } catch { return $false }
}
function Test-ManifestAnchor([string]$Root, $Manifest) {
  # Anchor check: exact file set, exact sizes, plus full hashes of every SMALL
  # file (under 1MB -- channel.json with its unique buildId, configs, loaders).
  # Two builds can theoretically share every size, but they cannot share
  # channel.json bytes, so this stays decisive while skipping the re-read of the
  # huge binaries. Used for state ROUTING and for a tree whose bytes were just
  # fully verified and renamed on the same volume; the pre-swap candidate check
  # remains a full-tree hash.
  try {
    if ($Manifest.schemaVersion -ne 1) { return $false }
    $fullRoot = [IO.Path]::GetFullPath($Root)
    $actual = @(Get-PlainFiles $fullRoot)
    if ($actual.Count -ne [int]$Manifest.fileCount) { return $false }
    $sizes = @{}
    foreach ($file in $actual) {
      $rel = $file.FullName.Substring($fullRoot.Length).TrimStart('\').Replace('\', '/')
      $sizes[$rel.ToLowerInvariant()] = [Int64]$file.Length
    }
    [Int64]$bytes = 0
    foreach ($entry in @($Manifest.files)) {
      $key = ([string]$entry.path).ToLowerInvariant()
      if (!$sizes.ContainsKey($key)) { return $false }
      if ($sizes[$key] -ne [Int64]$entry.size) { return $false }
      $bytes += $sizes[$key]
      if ([Int64]$entry.size -le 1048576) {
        $file = Join-Path $fullRoot (([string]$entry.path).Replace('/', '\'))
        Assert-NoReparseAncestry $file $false
        if ((Get-Sha256 $file) -ne ([string]$entry.sha256).ToLowerInvariant()) { return $false }
      }
    }
    return $bytes -eq [Int64]$Manifest.totalBytes
  } catch { return $false }
}
function Copy-VerifiedCandidate([string]$Source, [string]$Destination, $Manifest, [bool]$AllowMove = $false) {
  Assert-PlainDirectory $Source 'copy source'
  Remove-ExactPlainDirectory $Destination
  # Fast apply may CONSUME the staged source with a same-volume rename: instant,
  # byte-preserving, and the staged state is cleared by this transaction anyway.
  # Every other caller (pre-copied transactions, the rescue path that reads the
  # rollback slot) must leave its source intact, so the copy stays the default.
  $moved = $false
  if ($AllowMove) {
    try {
      Move-Item -LiteralPath $Source -Destination $Destination -ErrorAction Stop
      $moved = $true
    } catch {}
  }
  if (!$moved) {
    New-Item -ItemType Directory -Path $Destination | Out-Null
    Assert-PlainDirectory $Destination 'copy destination'
    & robocopy.exe $Source $Destination /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "candidate robocopy failed with $LASTEXITCODE" }
  }
  Assert-PlainDirectory $Destination 'candidate destination'
  # The one full-tree hash in the fast path: the exact bytes that will run.
  if (!(Test-Manifest $Destination $Manifest)) { throw 'candidate full-tree manifest mismatch' }
}
function Save-PreviousAsRollback($Txn, [string]$Previous, [string]$BackupDir) {
  # Fast apply: the displaced install IS the rollback, by rename instead of a
  # pre-quit full copy. Best-effort by design: a failure here leaves no rollback
  # but never blocks the promoted install from launching, and readRollbackUpdate
  # treats a missing slot as "no rollback available".
  if ([string]$Txn.backupMode -ne 'bootstrap-rename') { Remove-ExactPlainDirectory $Previous; return }
  try {
    if (!(Test-Path -LiteralPath $Previous)) { return }
    Remove-ExactPlainDirectory $BackupDir
    Move-Item -LiteralPath $Previous -Destination $BackupDir
  } catch {
    try { Remove-ExactPlainDirectory $Previous } catch {}
  }
}
function Enter-InstallGate([string]$InstallDir, [string]$ExecutableName, [bool]$MayForceReap) {
  $name = [IO.Path]::GetFileNameWithoutExtension($ExecutableName)
  $prefix = [IO.Path]::GetFullPath($InstallDir).TrimEnd('\') + '\'
  function Get-Blockers {
    @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {
      try { $_.Path -and ([IO.Path]::GetFullPath($_.Path).StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) } catch { $false }
    })
  }
  if (@(Get-Blockers).Count -eq 0) { return $true }
  if (!$MayForceReap) { return $false }
  $deadline = (Get-Date).AddSeconds(12)
  while ((Get-Date) -lt $deadline -and @(Get-Blockers).Count -gt 0) { Start-Sleep -Milliseconds 400 }
  if (@(Get-Blockers).Count -eq 0) { return $true }
  $reapDeadline = (Get-Date).AddSeconds(5)
  do {
    foreach ($proc in @(Get-Blockers)) { try { Stop-Process -Id $proc.Id -Force -ErrorAction Stop } catch {} }
    if (@(Get-Blockers).Count -eq 0) { return $true }
    Start-Sleep -Milliseconds 200
  } while ((Get-Date) -lt $reapDeadline)
  if (@(Get-Blockers).Count -gt 0) { throw 'install process remained alive after bounded force-reap' }
  return $true
}
function Start-Apex($Config) {
  if ($Config.launchExecutable -ne $true) { return }
  $exe = Join-Path ([string]$Config.installDir) ([string]$Config.executableName)
  Start-Process -FilePath $exe -WorkingDirectory ([string]$Config.installDir)
}
function Test-BootableInstall($Config) {
  try {
    $root = [IO.Path]::GetFullPath([string]$Config.installDir)
    Assert-PlainDirectory $root 'live install'
    foreach ($relative in @([string]$Config.executableName, 'resources\app.asar', 'resources\channel.json')) {
      $file = Join-Path $root $relative
      Assert-NoReparseAncestry $file $false
      if (!(Test-Path -LiteralPath $file -PathType Leaf)) { return $false }
      if ((Get-Item -LiteralPath $file -Force).Length -le 0) { return $false }
    }
    return $true
  } catch { return $false }
}
function Finalize-Transaction($Txn, [string]$UpdatesDir) {
  if ($null -ne $Txn.rollbackState) { Write-DurableJson (Join-Path $UpdatesDir 'rollback.json') $Txn.rollbackState }
  if ($Txn.clearStagedState -eq $true) {
    $stateFile = Join-Path $UpdatesDir 'state.json'
    if (Test-Path -LiteralPath $stateFile) { Remove-Item -LiteralPath $stateFile -Force }
  }
}

$config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
if ($config.schemaVersion -ne 1) { throw 'unsupported bootstrap config schema' }
$selfHash = Get-Sha256 $PSCommandPath
if ($selfHash -ne ([string]$config.scriptSha256).ToLowerInvariant()) { throw 'bootstrap script hash mismatch' }
$installDir = [IO.Path]::GetFullPath([string]$config.installDir)
$updatesDir = [IO.Path]::GetFullPath([string]$config.updatesDir)
Assert-PlainDirectory (Split-Path -Parent $installDir) 'install parent'
Assert-PlainDirectory $updatesDir 'updates root'
if ((Same-Path $installDir $updatesDir) -or (Test-Inside $installDir $updatesDir) -or (Test-Inside $updatesDir $installDir)) {
  throw 'bootstrap config install and updates roots overlap'
}
$transactionFile = Join-Path $updatesDir 'bootstrap-transaction.json'
$receiptFile = Join-Path $updatesDir 'bootstrap-receipt.json'
if (!(Test-Path -LiteralPath $transactionFile)) {
  $liveBootable = Test-BootableInstall $config
  foreach ($suffix in @('.apex-next', '.apex-rescue', '.apex-failed', '.apex-previous')) {
    if ($suffix -eq '.apex-previous' -and !$liveBootable) { continue }
    Remove-ExactPlainDirectory ($installDir + $suffix)
  }
  if (!$liveBootable) { throw 'live install is not bootable; preserved previous recovery sibling' }
  Start-Apex $config
  exit 0
}

$txn = $null
$transactionValidated = $false
try {
  $stepClock = [System.Diagnostics.Stopwatch]::StartNew()
  $stepMarks = [ordered]@{}
  function Mark-Step([string]$Name) { $stepMarks[$Name] = [math]::Round($stepClock.Elapsed.TotalMilliseconds) }
  $txn = Get-Content -LiteralPath $transactionFile -Raw | ConvertFrom-Json
  if ($txn.schemaVersion -ne 1) { throw 'unsupported transaction schema' }
  if (!(Same-Path ([string]$txn.installDir) $installDir)) { throw 'transaction install root differs from immutable config' }
  if ([string]$txn.executableName -ne [string]$config.executableName) { throw 'transaction executable differs from immutable config' }
  if ([string]$txn.channel -ne [string]$config.channel) { throw 'transaction channel differs from immutable config' }
  $authorizedForceReap = $AuthorizedApply -and $AuthorizedApply.Equals([string]$txn.transactionId, [StringComparison]::Ordinal)
  $sourceDir = [IO.Path]::GetFullPath([string]$txn.sourceDir)
  $backupDir = [IO.Path]::GetFullPath([string]$txn.backupDir)
  if (!(Test-Inside $updatesDir $sourceDir)) { throw 'transaction source escaped updates root' }
  $rollback = Join-Path $updatesDir 'rollback'
  $redo = Join-Path $updatesDir 'rollback-redo'
  if (!(Same-Path $backupDir $rollback) -and !(Same-Path $backupDir $redo)) { throw 'transaction backup is not a fixed slot' }
  $candidate = $installDir + '.apex-next'
  $previous = $installDir + '.apex-previous'
  $failed = $installDir + '.apex-failed'
  foreach ($fixed in @($candidate, $previous, $failed)) { Assert-NoReparseAncestry $fixed $true }

  # Routing probes: cheap metadata anchors decide WHERE we are in the swap; the
  # full-hash proof runs once, on the candidate, immediately before it goes live.
  $fastApply = ([string]$txn.backupMode -eq 'bootstrap-rename')
  $installNew = (Test-Path -LiteralPath $installDir) -and (Test-ManifestAnchor $installDir $txn.sourceManifest)
  $installOld = (Test-Path -LiteralPath $installDir) -and (Test-ManifestAnchor $installDir $txn.installManifest)
  $previousOld = (Test-Path -LiteralPath $previous) -and (Test-Manifest $previous $txn.installManifest)

  if ($installNew) {
    Finalize-Transaction $txn $updatesDir
    Write-DurableJson $receiptFile @{ schemaVersion = 1; transactionId = $txn.transactionId; outcome = 'promoted'; completedAt = (Get-Date).ToString('o') }
    Save-PreviousAsRollback $txn $previous $backupDir
    Remove-Item -LiteralPath $transactionFile -Force
    Start-Apex $config
    exit 0
  }

  Assert-PlainDirectory $sourceDir 'transaction source'
  if (!$fastApply) { Assert-PlainDirectory $backupDir 'transaction backup' }
  Mark-Step 'validated'
  if (!(Enter-InstallGate $installDir ([string]$config.executableName) $authorizedForceReap)) {
    Start-Apex $config
    exit 0
  }
  Mark-Step 'install-gate'
  # The source tree's bytes are proven inside Copy-VerifiedCandidate (after the
  # move/copy, on the exact tree that will run); hashing it here too would read
  # the same half-gigabyte twice back to back.
  if (!(Test-ManifestAnchor $sourceDir $txn.sourceManifest)) { throw 'transaction source manifest mismatch' }
  if (!$fastApply -and !(Test-Manifest $backupDir $txn.installManifest)) { throw 'transaction backup manifest mismatch' }
  $transactionValidated = $true

  if ($previousOld) {
    Remove-ExactPlainDirectory $failed
    if (Test-Path -LiteralPath $installDir) {
      Assert-PlainDirectory $installDir 'failed promoted install'
      Move-Item -LiteralPath $installDir -Destination $failed
    }
    Move-Item -LiteralPath $previous -Destination $installDir
    if (!(Test-Manifest $installDir $txn.installManifest)) { throw 'restored previous tree failed full manifest' }
    Remove-ExactPlainDirectory $candidate
    Remove-ExactPlainDirectory $failed
    Write-DurableJson $receiptFile @{ schemaVersion = 1; transactionId = $txn.transactionId; outcome = 'restored-previous'; completedAt = (Get-Date).ToString('o') }
    Remove-Item -LiteralPath $transactionFile -Force
    Start-Apex $config
    exit 0
  }

  if (!$installOld) {
    $rescue = $installDir + '.apex-rescue'
    Assert-NoReparseAncestry $rescue $true
    Copy-VerifiedCandidate $backupDir $rescue $txn.installManifest
    Remove-ExactPlainDirectory $failed
    if (Test-Path -LiteralPath $installDir) {
      Assert-PlainDirectory $installDir 'invalid live install'
      Move-Item -LiteralPath $installDir -Destination $failed
    }
    Move-Item -LiteralPath $rescue -Destination $installDir
    if (!(Test-Manifest $installDir $txn.installManifest)) { throw 'rescued backup failed full manifest' }
    Remove-ExactPlainDirectory $candidate
    Remove-ExactPlainDirectory $failed
    Write-DurableJson $receiptFile @{ schemaVersion = 1; transactionId = $txn.transactionId; outcome = 'restored-backup'; completedAt = (Get-Date).ToString('o') }
    Remove-Item -LiteralPath $transactionFile -Force
    Start-Apex $config
    exit 0
  }

  if (!(Test-Path -LiteralPath $candidate) -or !(Test-Manifest $candidate $txn.sourceManifest)) {
    Copy-VerifiedCandidate $sourceDir $candidate $txn.sourceManifest $fastApply
  }
  Mark-Step 'candidate-verified'
  Remove-ExactPlainDirectory $previous
  Move-Item -LiteralPath $installDir -Destination $previous
  Move-Item -LiteralPath $candidate -Destination $installDir
  # The candidate's bytes were fully hashed above and a same-volume rename
  # preserves them; the post-swap check re-anchors the file set and sizes.
  if (!(Test-ManifestAnchor $installDir $txn.sourceManifest)) { throw 'promoted install failed manifest anchor' }
  Mark-Step 'swapped'
  Finalize-Transaction $txn $updatesDir
  Write-DurableJson $receiptFile @{ schemaVersion = 1; transactionId = $txn.transactionId; outcome = 'promoted'; steps = $stepMarks; completedAt = (Get-Date).ToString('o') }
  Save-PreviousAsRollback $txn $previous $backupDir
  Remove-Item -LiteralPath $transactionFile -Force
  Start-Apex $config
} catch {
  $failureMessage = $_.Exception.Message
  if ($transactionValidated -and $null -ne $txn) {
    $liveOld = (Test-Path -LiteralPath $installDir) -and (Test-Manifest $installDir $txn.installManifest)
    $liveNew = (Test-Path -LiteralPath $installDir) -and (Test-Manifest $installDir $txn.sourceManifest)
    $restoredPrevious = $false
    $recoveryError = $null
    if (!$liveOld -and !$liveNew) {
      try {
        if (!(Test-Path -LiteralPath $previous) -or !(Test-Manifest $previous $txn.installManifest)) {
          throw 'verified previous tree is unavailable'
        }
        Remove-ExactPlainDirectory $failed
        if (Test-Path -LiteralPath $installDir) {
          Assert-PlainDirectory $installDir 'failed promoted install'
          Move-Item -LiteralPath $installDir -Destination $failed
        }
        Move-Item -LiteralPath $previous -Destination $installDir
        if (!(Test-Manifest $installDir $txn.installManifest)) { throw 'same-run previous restore failed full manifest' }
        Remove-ExactPlainDirectory $candidate
        Remove-ExactPlainDirectory $failed
        $liveOld = $true
        $restoredPrevious = $true
      } catch {
        $recoveryError = $_.Exception.Message
      }
    }
    if ($liveOld) {
      Remove-ExactPlainDirectory $candidate
      Remove-ExactPlainDirectory $failed
      Remove-ExactPlainDirectory $previous
      $recoveryOutcome = if ($restoredPrevious) { 'restored-previous-after-error' } else { 'retained-old-after-error' }
      Write-DurableJson $receiptFile @{
        schemaVersion = 1
        transactionId = $txn.transactionId
        outcome = $recoveryOutcome
        error = $failureMessage
        completedAt = (Get-Date).ToString('o')
      }
      Remove-Item -LiteralPath $transactionFile -Force
      Start-Apex $config
      exit 0
    }
    if ($liveNew) {
      try {
        Write-DurableJson $receiptFile @{
          schemaVersion = 1
          transactionId = $txn.transactionId
          outcome = 'recovery-pending-new-live'
          error = $failureMessage
          completedAt = (Get-Date).ToString('o')
        }
      } catch {}
      Start-Apex $config
      exit 0
    }
    try {
      Write-DurableJson $receiptFile @{
        schemaVersion = 1
        transactionId = $txn.transactionId
        outcome = 'recovery-pending'
        error = $failureMessage
        recoveryError = $recoveryError
        completedAt = (Get-Date).ToString('o')
      }
    } catch {}
    exit 2
  }
  $liveFallback = $null -eq $txn -and (Test-BootableInstall $config)
  $quarantine = $null
  $quarantineError = $null
  try {
    $quarantine = Quarantine-RejectedTransaction $transactionFile $updatesDir
  } catch {
    $quarantineError = $_.Exception.Message
    try {
      if (Test-Path -LiteralPath $transactionFile) { Remove-Item -LiteralPath $transactionFile -Force }
    } catch {
      $quarantineError = $quarantineError + '; disarm failed: ' + $_.Exception.Message
    }
  }
  $transactionRemains = Test-Path -LiteralPath $transactionFile
  $outcome = if ($transactionRemains) { 'rejected-transaction-remains' } elseif ($liveFallback) { 'rejected-live-retained' } else { 'rejected' }
  try { Write-DurableJson $receiptFile @{ schemaVersion = 1; transactionId = if ($null -ne $txn) { $txn.transactionId } else { $null }; outcome = $outcome; error = $failureMessage; quarantine = $quarantine; quarantineError = $quarantineError; completedAt = (Get-Date).ToString('o') } } catch {}
  if ($transactionRemains) { exit 2 }
  try {
    if ($null -ne $txn -and (Test-Manifest $installDir $txn.installManifest)) { Start-Apex $config }
    elseif ($null -ne $txn -and (Test-Manifest $installDir $txn.sourceManifest)) { Start-Apex $config }
    elseif ($liveFallback) { Start-Apex $config }
  } catch {}
  exit 0
}
`;
}

function renderVbs(scriptPath, configPath) {
  const command = `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${scriptPath}" -ConfigPath "${configPath}"`;
  return `Set sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = sh.ExpandEnvironmentStrings("%SystemRoot%")\r\nsh.Run "${command.replaceAll('"', '""')}", 0, False\r\n`;
}

export function installExternalUpdateBootstrap(input) {
  if (process.platform !== 'win32') throw new Error('external update bootstrap is Windows-only');
  const planned = assertInstallUpdatesDisjoint(input.installDir, input.updatesDir, 'bootstrap config');
  const installDir = assertPlainDirectory(planned.installDir, 'install root');
  const updatesDir = assertPlainDirectory(planned.updatesDir, 'updates root', true);
  const launcherRoot = assertPlainDirectory(input.launcherRoot, 'launcher root', true);
  const executableName = String(input.executableName || '');
  const script = renderBootstrapPowerShell();
  const scriptSha256 = crypto.createHash('sha256').update(script, 'utf8').digest('hex');
  const versionRoot = assertPlainDirectory(path.join(launcherRoot, `v${BOOTSTRAP_SCHEMA}-${scriptSha256.slice(0, 16)}`), 'versioned launcher root', true);
  const scriptPath = path.join(versionRoot, 'ApexBootstrap.ps1');
  if (fs.existsSync(scriptPath)) {
    assertPlainFile(scriptPath, 'bootstrap script');
    if (sha256File(scriptPath) !== scriptSha256) throw new Error('existing content-addressed bootstrap does not match its digest');
  } else {
    durableWrite(scriptPath, script);
  }
  const config = {
    schemaVersion: BOOTSTRAP_SCHEMA,
    channel: String(input.channel || ''),
    displayName: String(input.displayName || ''),
    installDir,
    updatesDir,
    executableName,
    launchExecutable: input.launchExecutable !== false,
    scriptSha256,
  };
  const configJson = JSON.stringify(config);
  const configDigest = crypto.createHash('sha256').update(configJson, 'utf8').digest('hex');
  const configPath = path.join(versionRoot, `config-${configDigest.slice(0, 16)}.json`);
  if (!fs.existsSync(configPath)) durableWrite(configPath, configJson);
  else assertPlainFile(configPath, 'bootstrap config');
  const vbs = renderVbs(scriptPath, configPath);
  const vbsDigest = crypto.createHash('sha256').update(vbs, 'utf8').digest('hex');
  const vbsPath = path.join(versionRoot, `launch-${vbsDigest.slice(0, 16)}.vbs`);
  if (!fs.existsSync(vbsPath)) durableWrite(vbsPath, vbs);
  else assertPlainFile(vbsPath, 'bootstrap VBS');
  return {
    schemaVersion: BOOTSTRAP_SCHEMA,
    launcherRoot,
    versionRoot,
    scriptPath,
    configPath,
    vbsPath,
    transactionPath: path.join(updatesDir, TRANSACTION_FILE),
    receiptPath: path.join(updatesDir, RECEIPT_FILE),
  };
}

function readPackagedChannel(root, label) {
  const file = path.join(assertPlainDirectory(root, label), 'resources', 'channel.json');
  assertPlainFile(file, `${label} channel`);
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (parsed?.channel !== 'prod' || typeof parsed?.buildId !== 'string' || typeof parsed?.sourceCommit !== 'string') {
    throw new Error(`${label} channel metadata is incomplete or not prod`);
  }
  return parsed;
}

export function prepareExternalFirstHop(input) {
  if (process.platform !== 'win32') throw new Error('external first-hop apply is Windows-only');
  const planned = assertInstallUpdatesDisjoint(input.installDir, input.updatesDir, 'first-hop');
  const installDir = assertPlainDirectory(planned.installDir, 'first-hop live install');
  const artifactDir = assertPlainDirectory(input.artifactDir, 'first-hop published artifact');
  const updatesDir = assertPlainDirectory(planned.updatesDir, 'first-hop updates root', true);
  const executableName = String(input.executableName || 'Apex.exe');
  const current = readPackagedChannel(installDir, 'first-hop live install');
  const next = readPackagedChannel(artifactDir, 'first-hop published artifact');
  const expectedCurrentSource = String(input.expectedCurrentSourceCommit || '').trim().toLowerCase();
  if (expectedCurrentSource && current.sourceCommit.toLowerCase() !== expectedCurrentSource) {
    throw new Error(`first-hop current source mismatch: expected ${expectedCurrentSource}, found ${current.sourceCommit}`);
  }
  const expectedNextSource = String(input.expectedNextSourceCommit || '').trim().toLowerCase();
  if (expectedNextSource && next.sourceCommit.toLowerCase() !== expectedNextSource) {
    throw new Error(`first-hop artifact source mismatch: expected ${expectedNextSource}, found ${next.sourceCommit}`);
  }
  const expectedNextBuild = String(input.expectedNextBuildId || '').trim();
  if (expectedNextBuild && next.buildId !== expectedNextBuild) {
    throw new Error(`first-hop artifact build mismatch: expected ${expectedNextBuild}, found ${next.buildId}`);
  }
  if (next.buildId === current.buildId) throw new Error('first-hop artifact is identical to current install');

  const safeBuild = next.buildId.replace(/[^a-z0-9._-]/gi, '-').slice(0, 120);
  const stagedRoot = path.join(updatesDir, `staged-prod-first-hop-${safeBuild}`);
  const stagedDir = path.join(stagedRoot, 'package', path.basename(installDir));
  const backupDir = path.join(updatesDir, 'rollback');
  removeExactPlainDirectory(stagedRoot, 'first-hop staged root');
  fs.mkdirSync(path.dirname(stagedDir), { recursive: true });
  copyVerifiedBootstrapTree({ sourceDir: artifactDir, destinationDir: stagedDir, executableName });
  copyVerifiedBootstrapTree({ sourceDir: installDir, destinationDir: backupDir, executableName });

  const bootstrap = installExternalUpdateBootstrap({
    launcherRoot: input.launcherRoot,
    installDir,
    updatesDir,
    executableName,
    displayName: input.displayName || 'Apex',
    channel: 'prod',
    launchExecutable: input.launchExecutable !== false,
  });
  if (input.desktopDir && input.startMenuDir) {
    installExternalBootstrapShortcuts({
      bootstrap,
      desktopDir: input.desktopDir,
      startMenuDir: input.startMenuDir,
      displayName: input.displayName || 'Apex',
      iconPath: input.iconPath || path.join(installDir, executableName),
      installDir,
      executableName,
    });
  }
  const transaction = writeExternalUpdateTransaction({
    updatesDir,
    sourceDir: stagedDir,
    installDir,
    backupDir,
    executableName,
    channel: 'prod',
    mode: 'update',
    rollbackState: {
      channel: 'prod',
      rollbackPath: backupDir,
      installDir,
      fromBuildId: current.buildId,
      toBuildId: next.buildId,
      appliedAt: new Date().toISOString(),
    },
    clearStagedState: true,
  });
  return { bootstrap, transaction, current, next, stagedDir, backupDir };
}

export function launchExternalUpdateBootstrap(bootstrap) {
  assertPlainFile(bootstrap.vbsPath, 'external bootstrap launcher');
  const result = spawnSync('wscript.exe', [bootstrap.vbsPath], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`external bootstrap launch failed with ${result.status}: ${(result.stderr || result.stdout || '').trim()}`);
}

export function createAuthorizedBootstrapLaunch(input) {
  const bootstrap = input.bootstrap;
  assertPlainFile(bootstrap.scriptPath, 'authorized bootstrap script');
  assertPlainFile(bootstrap.configPath, 'authorized bootstrap config');
  const updatesDir = assertPlainDirectory(input.updatesDir, 'authorized bootstrap updates root');
  const transactionId = String(input.transactionId || '');
  if (!/^[0-9a-f-]{36}$/i.test(transactionId)) throw new Error('authorized bootstrap transaction id is invalid');
  const command = `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "${bootstrap.scriptPath}" -ConfigPath "${bootstrap.configPath}" -AuthorizedApply "${transactionId}"`;
  const vbs = `Set sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = sh.ExpandEnvironmentStrings("%SystemRoot%")\r\nsh.Run "${command.replaceAll('"', '""')}", 0, False\r\n`;
  const vbsPath = path.join(updatesDir, 'bootstrap-authorized-apply.vbs');
  durableWrite(vbsPath, vbs);
  return vbsPath;
}

function shortcutPsEscape(value) {
  return String(value).replaceAll("'", "''");
}

export function installExternalBootstrapShortcuts(input) {
  const bootstrap = input.bootstrap;
  assertPlainFile(bootstrap.vbsPath, 'shortcut bootstrap VBS');
  const dirs = [assertPlainDirectory(input.desktopDir, 'desktop directory'), assertPlainDirectory(input.startMenuDir, 'Start Menu directory', true)];
  const displayName = String(input.displayName || 'Apex');
  const iconPath = path.resolve(String(input.iconPath || path.join(input.installDir, input.executableName)));
  const systemRoot = path.resolve(String(process.env.SystemRoot || process.env.WINDIR || ''));
  if (!path.isAbsolute(systemRoot) || path.parse(systemRoot).root === systemRoot) {
    throw new Error('Windows system root is unavailable for shortcut creation');
  }
  const wscriptPath = assertPlainFile(path.join(systemRoot, 'System32', 'wscript.exe'), 'Windows Script Host executable');
  const transaction = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const replacements = dirs.map((dir) => {
    const target = path.join(dir, `${displayName}.lnk`);
    return { target, temp: `${target}.${transaction}.tmp.lnk`, backup: `${target}.${transaction}.rollback.tmp` };
  });
  const markerPath = path.join(bootstrap.versionRoot, `shortcuts-${crypto.createHash('sha256').update(JSON.stringify({
    targets: replacements.map((item) => item.target),
    vbsPath: bootstrap.vbsPath,
    iconPath,
    wscriptPath,
  })).digest('hex').slice(0, 16)}.json`);
  if (fs.existsSync(markerPath)) {
    try {
      assertPlainFile(markerPath, 'shortcut receipt');
      const receipt = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      const expected = Array.isArray(receipt.shortcuts) ? receipt.shortcuts : [];
      if (receipt.schemaVersion === 1 && expected.length === replacements.length
        && expected.every((item) => typeof item?.path === 'string'
          && typeof item?.sha256 === 'string'
          && fs.existsSync(item.path)
          && sha256File(assertPlainFile(item.path, 'installed shortcut')) === item.sha256)) {
        return replacements.map((item) => item.target);
      }
    } catch {}
  }
  const lines = ['$ws = New-Object -ComObject WScript.Shell'];
  for (const item of replacements) {
    lines.push(
      `$lnk = $ws.CreateShortcut('${shortcutPsEscape(item.temp)}')`,
      `$lnk.TargetPath = '${shortcutPsEscape(wscriptPath)}'`,
      `$lnk.Arguments = '"${shortcutPsEscape(bootstrap.vbsPath)}"'`,
      `$lnk.WorkingDirectory = '${shortcutPsEscape(bootstrap.versionRoot)}'`,
      `$lnk.IconLocation = '${shortcutPsEscape(iconPath)},0'`,
      '$lnk.WindowStyle = 7',
      `$lnk.Description = '${shortcutPsEscape(displayName)}'`,
      '$lnk.Save()',
      `$saved = $ws.CreateShortcut('${shortcutPsEscape(item.temp)}')`,
      `if (-not [System.IO.Path]::IsPathRooted($saved.TargetPath)) { throw 'shortcut target is not absolute' }`,
      `if ([System.IO.Path]::GetFullPath($saved.TargetPath) -ne [System.IO.Path]::GetFullPath('${shortcutPsEscape(wscriptPath)}')) { throw 'shortcut target changed during creation' }`,
    );
  }
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', lines.join('\n')], {
    encoding: 'utf8', windowsHide: true, timeout: 15_000,
  });
  if (result.status !== 0) throw new Error(`shortcut creation failed: ${(result.stderr || result.stdout || '').trim()}`);
  const committed = [];
  try {
    for (const item of replacements) {
      assertPlainFile(item.temp, 'temporary shortcut');
      const hadOriginal = fs.existsSync(item.target);
      if (hadOriginal) fs.renameSync(item.target, item.backup);
      try { fs.renameSync(item.temp, item.target); }
      catch (error) {
        if (hadOriginal && fs.existsSync(item.backup)) fs.renameSync(item.backup, item.target);
        throw error;
      }
      committed.push({ ...item, hadOriginal });
    }
  } catch (error) {
    for (const item of committed.reverse()) {
      try { fs.rmSync(item.target, { force: true }); } catch {}
      try { if (item.hadOriginal && fs.existsSync(item.backup)) fs.renameSync(item.backup, item.target); } catch {}
    }
    for (const item of replacements) try { fs.rmSync(item.temp, { force: true }); } catch {}
    throw error;
  }
  for (const item of committed) try { fs.rmSync(item.backup, { force: true }); } catch {}
  durableWrite(markerPath, JSON.stringify({
    schemaVersion: 1,
    installedAt: new Date().toISOString(),
    shortcuts: replacements.map((item) => ({ path: item.target, sha256: sha256File(item.target) })),
  }));
  return replacements.map((item) => item.target);
}

export function pruneExternalBootstrapVersions(input) {
  const launcherRoot = assertPlainDirectory(input.launcherRoot, 'launcher root');
  const keep = new Set((input.keepPaths || []).map((item) => path.resolve(item).toLowerCase()));
  const maxVersions = Math.max(1, Math.min(2, Number(input.maxVersions || 2)));
  const versions = fs.readdirSync(launcherRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && /^v1-[a-f0-9]{16}$/.test(entry.name))
    .map((entry) => {
      const full = path.join(launcherRoot, entry.name);
      assertPlainDirectory(full, 'versioned launcher root');
      return { full, mtimeMs: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  let retained = 0;
  for (const entry of versions) {
    const ownsKeep = [...keep].some((file) => isInside(entry.full, file));
    if (ownsKeep || retained < maxVersions) { retained += 1; continue; }
    fs.rmSync(entry.full, { recursive: true, force: true });
  }
}

export function defaultExternalBootstrapRoot(channel = 'prod') {
  const local = String(process.env.LOCALAPPDATA || '').trim() || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'ApexBootstrap', channel);
}
