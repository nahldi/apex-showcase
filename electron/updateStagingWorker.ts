import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

                                                                               
                                           
process.noAsar = true;

export type UpdateStagingPhase = 'scan' | 'copy' | 'hash' | 'complete';

export interface UpdateStagingProgress {
  phase: UpdateStagingPhase;
  bytesDone: number;
  bytesTotal: number;
  filesDone: number;
  filesTotal: number;
}

interface ProgressCoalescerOptions {
  intervalMs?: number;
  now?: () => number;
  emit: (event: UpdateStagingProgress) => void;
}

function normalizedProgress(event: UpdateStagingProgress): UpdateStagingProgress {
  const bytesDone = Math.max(0, Math.trunc(Number(event.bytesDone) || 0));
  const filesDone = Math.max(0, Math.trunc(Number(event.filesDone) || 0));
  return Object.freeze({
    phase: event.phase,
    bytesDone,
    bytesTotal: Math.max(bytesDone, Math.trunc(Number(event.bytesTotal) || 0)),
    filesDone,
    filesTotal: Math.max(filesDone, Math.trunc(Number(event.filesTotal) || 0)),
  });
}

export function createProgressCoalescer(options: ProgressCoalescerOptions) {
  const intervalMs = Math.max(50, Math.min(1000, Math.trunc(Number(options.intervalMs) || 100)));
  const now = options.now || Date.now;
  let lastAt = Number.NEGATIVE_INFINITY;
  let last: UpdateStagingProgress | null = null;
  const publish = (event: UpdateStagingProgress) => {
    const next = normalizedProgress(event);
    if (last && (next.bytesDone < last.bytesDone || next.filesDone < last.filesDone)) {
      throw new Error('update staging progress regressed');
    }
    last = next;
    lastAt = now();
    options.emit(next);
  };
  return Object.freeze({
    intervalMs,
    update(event: UpdateStagingProgress) {
      const next = normalizedProgress(event);
      if (!last || next.phase !== last.phase || now() - lastAt >= intervalMs) publish(next);
      else last = next;
    },
    finish(event: UpdateStagingProgress) {
      publish({ ...event, phase: 'complete' });
    },
  });
}

function abortError(signal?: AbortSignal): Error {
  const reason = signal?.reason;
  if (reason instanceof Error) return Object.assign(reason, { name: 'AbortError' });
  return Object.assign(new Error(typeof reason === 'string' ? reason : 'update staging cancelled'), { name: 'AbortError' });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

function comparablePath(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function assertTransferPaths(source: string, destination: string): { source: string; destination: string } {
  const resolvedSource = path.resolve(source);
  const resolvedDestination = path.resolve(destination);
  const sourceKey = comparablePath(resolvedSource);
  const destinationKey = comparablePath(resolvedDestination);
  if (sourceKey === destinationKey) throw new Error('update staging source and destination must differ');
  if (destinationKey.startsWith(`${sourceKey}${path.sep}`)) throw new Error('update staging destination cannot be inside source');
  if (sourceKey.startsWith(`${destinationKey}${path.sep}`)) throw new Error('update staging source cannot be inside destination');
  return { source: resolvedSource, destination: resolvedDestination };
}

interface ScannedFile {
  absolutePath: string;
  relativePath: string;
  bytes: number;
  mode: number;
}

interface ScannedTree {
  directories: string[];
  files: ScannedFile[];
}

async function scanFiles(root: string, signal?: AbortSignal): Promise<ScannedTree> {
  const directories: string[] = [];
  const files: ScannedFile[] = [];
  const walk = async (directory: string) => {
    throwIfAborted(signal);
    const entries = (await fs.readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      throwIfAborted(signal);
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        directories.push(path.relative(root, absolutePath));
        await walk(absolutePath);
      }
      else if (entry.isFile()) {
        const stat = await fs.stat(absolutePath);
        files.push({
          absolutePath,
          relativePath: path.relative(root, absolutePath).replace(/\\/g, '/'),
          bytes: stat.size,
          mode: stat.mode,
        });
      } else {
        throw new Error(`update staging rejects non-file entry: ${path.relative(root, absolutePath)}`);
      }
    }
  };
  await walk(root);
  return { directories, files };
}

async function writeChunk(handle: fs.FileHandle, chunk: Buffer): Promise<void> {
  let offset = 0;
  while (offset < chunk.length) {
    const result = await handle.write(chunk, offset, chunk.length - offset, null);
    if (!result.bytesWritten) throw new Error('update staging write made no progress');
    offset += result.bytesWritten;
  }
}

export interface DirectoryTransferOptions {
  source: string;
  destination: string;
  signal?: AbortSignal;
  progressIntervalMs?: number;
  onProgress?: (event: UpdateStagingProgress) => void;
}

export interface UpdateTransferResult {
  sha256: string;
  bytesTotal: number;
  filesTotal: number;
}

export async function transferAndHashDirectory(options: DirectoryTransferOptions): Promise<UpdateTransferResult> {
  const transfer = assertTransferPaths(options.source, options.destination);
  const emit = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const progress = createProgressCoalescer({ intervalMs: options.progressIntervalMs, emit });
  try {
    throwIfAborted(options.signal);
    const sourceStat = await fs.stat(transfer.source);
    if (!sourceStat.isDirectory()) throw new Error('update staging directory source is not a directory');
    const scanned = await scanFiles(transfer.source, options.signal);
    const files = scanned.files;
    const bytesTotal = files.reduce((total, file) => total + file.bytes, 0);
    const filesTotal = files.length;
    progress.update({ phase: 'scan', bytesDone: 0, bytesTotal, filesDone: 0, filesTotal });
    await fs.rm(transfer.destination, { recursive: true, force: true });
    await fs.mkdir(transfer.destination, { recursive: true });
    for (const relativeDirectory of scanned.directories) {
      throwIfAborted(options.signal);
      await fs.mkdir(path.join(transfer.destination, relativeDirectory), { recursive: true });
    }
    const hash = crypto.createHash('sha256');
    let bytesDone = 0;
    let filesDone = 0;
    for (const file of files) {
      throwIfAborted(options.signal);
      const destinationFile = path.join(transfer.destination, ...file.relativePath.split('/'));
      await fs.mkdir(path.dirname(destinationFile), { recursive: true });
      hash.update(file.relativePath);
      hash.update('\0');
      const handle = await fs.open(destinationFile, 'wx', file.mode);
      let copiedFileBytes = 0;
      try {
        for await (const raw of createReadStream(file.absolutePath, { highWaterMark: 256 * 1024 })) {
          throwIfAborted(options.signal);
          const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
          await writeChunk(handle, chunk);
          hash.update(chunk);
          bytesDone += chunk.length;
          copiedFileBytes += chunk.length;
          progress.update({ phase: 'copy', bytesDone, bytesTotal, filesDone, filesTotal });
        }
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (copiedFileBytes !== file.bytes) throw new Error(`update staging source changed during copy: ${file.relativePath}`);
      hash.update('\0');
      filesDone += 1;
      progress.update({ phase: 'copy', bytesDone, bytesTotal, filesDone, filesTotal });
    }
    throwIfAborted(options.signal);
    progress.update({ phase: 'hash', bytesDone, bytesTotal, filesDone, filesTotal });
    const sha256 = hash.digest('hex');
    const result = Object.freeze({ sha256, bytesTotal, filesTotal });
    progress.finish({ phase: 'complete', bytesDone, bytesTotal, filesDone, filesTotal });
    return result;
  } catch (error) {
    try { await fs.rm(transfer.destination, { recursive: true, force: true }); } catch {}
    throw error;
  }
}

export interface DirectoryHashOptions {
  source: string;
  signal?: AbortSignal;
  progressIntervalMs?: number;
  onProgress?: (event: UpdateStagingProgress) => void;
}

export async function hashDirectory(options: DirectoryHashOptions): Promise<UpdateTransferResult> {
  const source = path.resolve(options.source);
  const emit = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const progress = createProgressCoalescer({ intervalMs: options.progressIntervalMs, emit });
  throwIfAborted(options.signal);
  const sourceStat = await fs.stat(source);
  if (!sourceStat.isDirectory()) throw new Error('update staging hash source is not a directory');
  const scanned = await scanFiles(source, options.signal);
  const bytesTotal = scanned.files.reduce((total, file) => total + file.bytes, 0);
  const filesTotal = scanned.files.length;
  progress.update({ phase: 'scan', bytesDone: 0, bytesTotal, filesDone: 0, filesTotal });
  const hash = crypto.createHash('sha256');
  let bytesDone = 0;
  let filesDone = 0;
  for (const file of scanned.files) {
    throwIfAborted(options.signal);
    hash.update(file.relativePath);
    hash.update('\0');
    let hashedFileBytes = 0;
    for await (const raw of createReadStream(file.absolutePath, { highWaterMark: 256 * 1024 })) {
      throwIfAborted(options.signal);
      const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
      hash.update(chunk);
      bytesDone += chunk.length;
      hashedFileBytes += chunk.length;
      progress.update({ phase: 'hash', bytesDone, bytesTotal, filesDone, filesTotal });
    }
    if (hashedFileBytes !== file.bytes) throw new Error(`update staging source changed during hash: ${file.relativePath}`);
    hash.update('\0');
    filesDone += 1;
    progress.update({ phase: 'hash', bytesDone, bytesTotal, filesDone, filesTotal });
  }
  throwIfAborted(options.signal);
  const sha256 = hash.digest('hex');
  const result = Object.freeze({ sha256, bytesTotal, filesTotal });
  progress.finish({ phase: 'complete', bytesDone, bytesTotal, filesDone, filesTotal });
  return result;
}

export interface FileTransferOptions extends DirectoryTransferOptions {}

export async function copyAndHashFile(options: FileTransferOptions): Promise<UpdateTransferResult> {
  const transfer = assertTransferPaths(options.source, options.destination);
  const emit = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const progress = createProgressCoalescer({ intervalMs: options.progressIntervalMs, emit });
  try {
    throwIfAborted(options.signal);
    const sourceStat = await fs.stat(transfer.source);
    if (!sourceStat.isFile()) throw new Error('update staging file source is not a file');
    const bytesTotal = sourceStat.size;
    progress.update({ phase: 'scan', bytesDone: 0, bytesTotal, filesDone: 0, filesTotal: 1 });
    await fs.rm(transfer.destination, { force: true });
    await fs.mkdir(path.dirname(transfer.destination), { recursive: true });
    const handle = await fs.open(transfer.destination, 'wx', sourceStat.mode);
    const hash = crypto.createHash('sha256');
    let bytesDone = 0;
    try {
      for await (const raw of createReadStream(transfer.source, { highWaterMark: 256 * 1024 })) {
        throwIfAborted(options.signal);
        const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        await writeChunk(handle, chunk);
        hash.update(chunk);
        bytesDone += chunk.length;
        progress.update({ phase: 'copy', bytesDone, bytesTotal, filesDone: 0, filesTotal: 1 });
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (bytesDone !== bytesTotal) throw new Error('update staging file source changed during copy');
    throwIfAborted(options.signal);
    progress.update({ phase: 'hash', bytesDone, bytesTotal, filesDone: 1, filesTotal: 1 });
    const sha256 = hash.digest('hex');
    const result = Object.freeze({ sha256, bytesTotal, filesTotal: 1 });
    progress.finish({ phase: 'complete', bytesDone, bytesTotal, filesDone: 1, filesTotal: 1 });
    return result;
  } catch (error) {
    try { await fs.rm(transfer.destination, { force: true }); } catch {}
    throw error;
  }
}

interface ParentPort {
  on(event: 'message', callback: (event: { data?: unknown } | unknown) => void): void;
  postMessage(message: unknown): void;
}

const parentPort: ParentPort | undefined = (process as unknown as { parentPort?: ParentPort }).parentPort;
const operations = new Map<string, AbortController>();

function post(message: unknown): void {
  try { parentPort?.postMessage(message); } catch {}
}

if (parentPort) {
  parentPort.on('message', (raw) => {
    const message = (raw && typeof raw === 'object' && 'data' in raw) ? raw.data as any : raw as any;
    const id = String(message?.id || '');
    if (!id) return;
    if (message?.t === 'cancel') {
      operations.get(id)?.abort(new Error(String(message.reason || 'update staging cancelled')));
      return;
    }
    if (message?.t !== 'start' || operations.has(id)) return;
    const controller = new AbortController();
    operations.set(id, controller);
    post({ t: 'ack', id });
    const common = {
      source: String(message.source || ''),
      destination: String(message.destination || ''),
      signal: controller.signal,
      progressIntervalMs: Number(message.progressIntervalMs) || 100,
      onProgress: (progress: UpdateStagingProgress) => post({ t: 'progress', id, progress }),
    };
    const work = message.kind === 'file'
      ? copyAndHashFile(common)
      : message.kind === 'hash-directory'
        ? hashDirectory(common)
        : message.kind === 'directory'
          ? transferAndHashDirectory(common)
          : Promise.reject(new Error(`unknown update staging worker operation: ${String(message.kind || '')}`));
    void work.then(
      (result) => post({ t: 'result', id, result }),
      (error) => post({
        t: controller.signal.aborted ? 'cancelled' : 'error',
        id,
        error: { name: String(error?.name || 'Error'), message: String(error?.message || error) },
      }),
    ).finally(() => operations.delete(id));
  });
}
