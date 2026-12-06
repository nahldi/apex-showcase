import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PUBLISH_RECEIPT_SCHEMA_VERSION = 1;
export const DEFAULT_PUBLISH_CACHE_LIMITS = Object.freeze({
  maxEntries: 12,
  maxBytes: 2 * 1024 * 1024,
});

function sha256() {
  return crypto.createHash('sha256');
}

function hashText(value) {
  return sha256().update(String(value)).digest('hex');
}

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalValue(value[key])]));
  }
  if (typeof value === 'bigint') return value.toString();
  if (value === undefined) return null;
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalValue(value));
}

function normalizeRelative(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function digestFileRecord(hash, root, absolutePath, relativePath) {
  const normalized = normalizeRelative(relativePath);
  let stat;
  try {
    stat = fs.lstatSync(absolutePath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      hash.update(`missing\0${normalized}\0`);
      return;
    }
    throw error;
  }
  if (stat.isSymbolicLink()) {
    hash.update(`link\0${normalized}\0${fs.readlinkSync(absolutePath)}\0`);
    return;
  }
  if (stat.isDirectory()) {
    hash.update(`dir\0${normalized}\0`);
    const children = fs.readdirSync(absolutePath, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const child of children) {
      const childAbsolute = path.join(absolutePath, child.name);
      const childRelative = normalized ? `${normalized}/${child.name}` : child.name;
      digestFileRecord(hash, root, childAbsolute, childRelative);
    }
    return;
  }
  if (!stat.isFile()) {
    hash.update(`other\0${normalized}\0${stat.mode}\0${stat.size}\0`);
    return;
  }
  hash.update(`file\0${normalized}\0${stat.mode}\0${stat.size}\0`);
  hash.update(fs.readFileSync(absolutePath));
  hash.update('\0');
}

function digestPathSet(root, paths) {
  const resolvedRoot = path.resolve(root);
  const hash = sha256();
  const normalized = [...new Set((paths || []).map(normalizeRelative))].sort();
  for (const relativePath of normalized) {
    const absolutePath = path.resolve(resolvedRoot, relativePath);
    const inside = absolutePath === resolvedRoot || absolutePath.startsWith(`${resolvedRoot}${path.sep}`);
    if (!inside) throw new Error(`publish receipt path escapes root: ${relativePath}`);
    digestFileRecord(hash, resolvedRoot, absolutePath, relativePath);
  }
  return hash.digest('hex');
}

function digestSinglePath(root, relativePath) {
  return digestPathSet(root, [relativePath]);
}

function receiptFile(cacheDir, stage, inputDigest) {
  const safeStage = String(stage || 'stage').replace(/[^a-z0-9._-]+/gi, '-').slice(0, 64) || 'stage';
  if (!/^[0-9a-f]{64}$/i.test(String(inputDigest || ''))) throw new Error('publish receipt input digest is invalid');
  return path.join(path.resolve(cacheDir), `${safeStage}-${String(inputDigest).toLowerCase()}.json`);
}

function receiptDigest(receipt) {
  const { receiptDigest: _ignored, ...unsigned } = receipt;
  return hashText(canonicalJson(unsigned));
}

function atomicWriteJson(filePath, value) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  let handle;
  try {
    handle = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeFileSync(handle, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.fsyncSync(handle);
    fs.closeSync(handle);
    handle = null;
    fs.renameSync(tempPath, filePath);
  } finally {
    if (handle !== null && handle !== undefined) {
      try { fs.closeSync(handle); } catch {}
    }
    try { fs.rmSync(tempPath, { force: true }); } catch {}
  }
}

function canonicalFieldsEqual(receipt, inputs) {
  for (const [key, value] of Object.entries(inputs)) {
    if (canonicalJson(receipt[key]) !== canonicalJson(value)) return key;
  }
  return null;
}

export function digestOutputTree(targetPath) {
  if (Array.isArray(targetPath)) {
    const records = targetPath.map((value) => {
      const resolved = path.resolve(value);
      return { path: resolved.replace(/\\/g, '/'), digest: digestOutputTree(resolved) };
    }).sort((left, right) => left.path.localeCompare(right.path));
    return hashText(canonicalJson(records));
  }
  const resolved = path.resolve(targetPath);
  const parent = path.dirname(resolved);
  return digestSinglePath(parent, path.basename(resolved));
}

export function digestRequiredFiles(entries = {}) {
  const digests = {};
  for (const [name, filePath] of Object.entries(entries).sort(([left], [right]) => left.localeCompare(right))) {
    const resolved = path.resolve(String(filePath || ''));
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch (error) {
      throw new Error(`required toolchain file is missing: ${name} (${resolved}; ${error?.code || 'unreadable'})`);
    }
    if (!stat.isFile()) throw new Error(`required toolchain file is missing: ${name} (${resolved}; not a file)`);
    digests[name] = sha256().update(fs.readFileSync(resolved)).digest('hex');
  }
  return Object.freeze(digests);
}

export function canonicalPublishInputs(options = {}) {
  const root = path.resolve(options.root || process.cwd());
  const stage = String(options.stage || '').trim();
  if (!stage) throw new Error('publish receipt stage is required');
  const sourcePaths = [...new Set((options.sourcePaths || []).map(normalizeRelative))].sort();
  const packageLockPath = normalizeRelative(options.packageLockPath || 'package-lock.json');
  const installedLockPath = normalizeRelative(options.installedLockPath || 'node_modules/.package-lock.json');
  const guardRegistryPaths = [...new Set((options.guardRegistryPaths || []).map(normalizeRelative))].sort();
  const commandSchema = canonicalValue(options.commandSchema || {});
  const toolchain = canonicalValue(options.toolchain || {});
  const environment = canonicalValue(options.environment || {});
  const target = canonicalValue(options.target || {});
  const fields = {
    schemaVersion: PUBLISH_RECEIPT_SCHEMA_VERSION,
    stage,
    sourceTree: String(options.sourceTree || digestPathSet(root, sourcePaths)),
    sourceFilesDigest: digestPathSet(root, sourcePaths),
    reviewedIndexTree: String(options.reviewedIndexTree || ''),
    runtimeDirtyDigest: String(options.runtimeDirtyDigest || ''),
    packageLockDigest: digestSinglePath(root, packageLockPath),
    installedLockDigest: digestSinglePath(root, installedLockPath),
    guardRegistryDigest: digestPathSet(root, guardRegistryPaths),
    commandSchemaDigest: hashText(canonicalJson(commandSchema)),
    toolchain,
    toolchainDigest: hashText(canonicalJson(toolchain)),
    environmentDigest: hashText(canonicalJson(environment)),
    targetDigest: hashText(canonicalJson(target)),
  };
  return Object.freeze({ ...fields, inputDigest: hashText(canonicalJson(fields)) });
}

export function createPublishProgressEvent(options = {}) {
  const elapsedMs = Number.isFinite(Number(options.elapsedMs)) ? Math.max(0, Math.round(Number(options.elapsedMs))) : 0;
  const attempt = Number.isSafeInteger(Number(options.attempt)) && Number(options.attempt) > 0 ? Number(options.attempt) : 1;
  return Object.freeze({
    stage: String(options.stage || 'unknown').slice(0, 80),
    state: String(options.state || 'unknown').slice(0, 40),
    elapsedMs,
    attempt,
    cacheHit: options.cacheHit === true,
    receiptId: String(options.receiptId || '').slice(0, 160),
    receiptDigest: String(options.receiptDigest || '').slice(0, 64),
    detail: String(options.detail || '').slice(0, 320),
  });
}

export function writeStageReceipt(options = {}) {
  const { cacheDir, stage, inputs, outputPath } = options;
  if (!inputs || typeof inputs !== 'object') throw new Error('publish receipt inputs are required');
  if (String(stage) !== String(inputs.stage)) throw new Error('publish receipt stage and canonical input stage differ');
  const createdAtMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const value = {
    ...inputs,
    outputDigest: digestOutputTree(outputPath),
    createdAtMs,
    durationMs: Number.isFinite(Number(options.durationMs)) ? Math.max(0, Math.round(Number(options.durationMs))) : 0,
    result: canonicalValue(options.result || {}),
  };
  value.receiptDigest = receiptDigest(value);
  const filePath = receiptFile(cacheDir, stage, inputs.inputDigest);
  atomicWriteJson(filePath, value);
  return Object.freeze({ path: filePath, receipt: Object.freeze(value) });
}

export function validateStageReceipt(options = {}) {
  const { cacheDir, stage, inputs, outputPath } = options;
  const filePath = receiptFile(cacheDir, stage, inputs?.inputDigest);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    return Object.freeze({ hit: false, reason: error?.code === 'ENOENT' ? 'receipt_missing' : 'receipt_unreadable', path: filePath });
  }
  if (parsed.schemaVersion !== PUBLISH_RECEIPT_SCHEMA_VERSION) {
    return Object.freeze({ hit: false, reason: 'receipt_schema_mismatch', path: filePath });
  }
  if (parsed.receiptDigest !== receiptDigest(parsed)) {
    return Object.freeze({ hit: false, reason: 'receipt_digest_mismatch', path: filePath });
  }
  const driftedField = canonicalFieldsEqual(parsed, inputs);
  if (driftedField) {
    return Object.freeze({ hit: false, reason: `input_${driftedField}_mismatch`, path: filePath });
  }
  const currentOutputDigest = digestOutputTree(outputPath);
  if (currentOutputDigest !== parsed.outputDigest) {
    return Object.freeze({ hit: false, reason: 'output_digest_mismatch', path: filePath, receipt: parsed });
  }
  if (options.touch !== false) {
    try {
      const now = new Date();
      fs.utimesSync(filePath, now, now);
    } catch {}
  }
  return Object.freeze({
    hit: true,
    reason: 'exact_receipt_hit',
    path: filePath,
    receipt: Object.freeze(parsed),
    receiptId: `${stage}:${inputs.inputDigest}`,
    receiptDigest: parsed.receiptDigest,
  });
}

export function prunePublishReceiptCache(options = {}) {
  const cacheDir = path.resolve(options.cacheDir || '');
  const maxEntries = Number.isSafeInteger(Number(options.maxEntries))
    ? Math.max(0, Number(options.maxEntries))
    : DEFAULT_PUBLISH_CACHE_LIMITS.maxEntries;
  const maxBytes = Number.isSafeInteger(Number(options.maxBytes))
    ? Math.max(0, Number(options.maxBytes))
    : DEFAULT_PUBLISH_CACHE_LIMITS.maxBytes;
  if (!fs.existsSync(cacheDir)) return Object.freeze({ entries: 0, bytes: 0, removed: 0 });
  const candidates = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const filePath = path.join(dir, name);
      let stat;
      try { stat = fs.lstatSync(filePath); } catch { continue; }
      if (stat.isSymbolicLink()) continue;
      if (stat.isDirectory()) {
        walk(filePath);
        continue;
      }
      if (!stat.isFile()) continue;
      const isReceipt = name.endsWith('.json');
      const isCrashResidue = /\.json\.tmp-[^/\\]+$/i.test(name);
      if (!isReceipt && !isCrashResidue) continue;
      candidates.push({ filePath, mtimeMs: stat.mtimeMs, size: stat.size, isCrashResidue });
    }
  };
  walk(cacheDir);
  candidates.sort((left, right) => right.mtimeMs - left.mtimeMs || right.filePath.localeCompare(left.filePath));
  let kept = 0;
  let bytes = 0;
  let removed = 0;
  for (const candidate of candidates) {
    const fits = !candidate.isCrashResidue && kept < maxEntries && bytes + candidate.size <= maxBytes;
    if (fits) {
      kept += 1;
      bytes += candidate.size;
      continue;
    }
    try {
      fs.rmSync(candidate.filePath);
      removed += 1;
    } catch {}
  }
  return Object.freeze({ entries: kept, bytes, removed });
}

export async function runReceiptStage(options = {}) {
  const { cacheDir, stage, deriveInputs, outputPath, execute } = options;
  if (typeof deriveInputs !== 'function') throw new Error('publish receipt deriveInputs callback is required');
  if (typeof execute !== 'function') throw new Error('publish receipt execute callback is required');
  const attempt = Number.isSafeInteger(Number(options.attempt)) && Number(options.attempt) > 0 ? Number(options.attempt) : 1;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const startedAt = performance.now();
  const emit = (state, detail, cacheHit, result = {}) => {
    const event = createPublishProgressEvent({
      stage,
      state,
      elapsedMs: performance.now() - startedAt,
      attempt,
      cacheHit,
      receiptId: result.receiptId || `${stage}:${result.inputs?.inputDigest || ''}`,
      receiptDigest: result.receiptDigest || '',
      detail,
    });
    onProgress(event);
    return event;
  };
  const beforeInputs = options.initialInputs || await deriveInputs();
  if (String(beforeInputs?.stage) !== String(stage)) throw new Error('derived publish input stage does not match requested stage');
  const cached = validateStageReceipt({ cacheDir, stage, inputs: beforeInputs, outputPath });
  if (cached.hit) {
    emit('hit', cached.reason, true, cached);
    return Object.freeze({ cacheHit: true, receipt: cached.receipt, receiptId: cached.receiptId, receiptDigest: cached.receiptDigest, elapsedMs: performance.now() - startedAt });
  }
  emit('miss', cached.reason, false, { inputs: beforeInputs });
  emit('running', 'executing exact stage', false, { inputs: beforeInputs });
  let result;
  try {
    result = await execute();
  } catch (error) {
    emit('failed', error?.message || error, false, { inputs: beforeInputs });
    throw error;
  }
  const afterInputs = await deriveInputs();
  if (afterInputs.inputDigest !== beforeInputs.inputDigest) {
    const error = new Error(`publish source lease changed during ${stage}`);
    error.code = 'SOURCE_LEASE_CHANGED';
    error.beforeDigest = beforeInputs.inputDigest;
    error.afterDigest = afterInputs.inputDigest;
    emit('invalidated', `source lease changed ${beforeInputs.inputDigest.slice(0, 12)} -> ${afterInputs.inputDigest.slice(0, 12)}`, false, { inputs: beforeInputs });
    throw error;
  }
  const written = writeStageReceipt({
    cacheDir,
    stage,
    inputs: beforeInputs,
    outputPath,
    durationMs: performance.now() - startedAt,
    result,
  });
  prunePublishReceiptCache({ cacheDir, ...(options.cacheLimits || {}) });
  const receiptId = `${stage}:${beforeInputs.inputDigest}`;
  emit('complete', 'receipt committed after source lease revalidation', false, {
    receiptId,
    receiptDigest: written.receipt.receiptDigest,
  });
  return Object.freeze({
    cacheHit: false,
    receipt: written.receipt,
    receiptId,
    receiptDigest: written.receipt.receiptDigest,
    elapsedMs: performance.now() - startedAt,
  });
}
