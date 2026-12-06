import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

export type SecureStoreFailureState = 'corrupt' | 'encryption-failure' | 'io-failure';

export class SecureStoreError extends Error {
  readonly state: SecureStoreFailureState;
  readonly operation: string;

  constructor(state: SecureStoreFailureState, operation: string, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'SecureStoreError';
    this.state = state;
    this.operation = operation;
  }
}

export interface SecureStoreFileHandle {
  write(buffer: Buffer, offset: number, length: number, position: number | null): Promise<{ bytesWritten: number }>;
  sync(): Promise<void>;
  close(): Promise<void>;
}

export interface SecureStoreIo {
  readFile(file: string): Promise<Buffer>;
  mkdir(dir: string, options: { recursive: true; mode: number }): Promise<void>;
  open(file: string, flags: string, mode?: number): Promise<SecureStoreFileHandle>;
  rename(from: string, to: string): Promise<void>;
  unlink(file: string): Promise<void>;
  realpath(file: string): Promise<string>;
}

export interface SecureStoreDependencies {
  io?: Partial<SecureStoreIo>;
  platform?: NodeJS.Platform;
  sleep?: (delayMs: number) => Promise<void>;
  randomBytes?: (size: number) => Buffer;
  now?: () => number;
}

export interface SecureStoreDecoded<T> {
  value: T;
                                                                         
  rewrite?: boolean;
}

export interface SecureJsonStoreOptions<T> {
  file: string;
  encryptionAvailable: () => boolean;
  encrypt: (plaintext: string) => Buffer | string;
  decrypt: (ciphertext: Buffer) => string;
                                                                  
  decode: (raw: unknown) => SecureStoreDecoded<T>;
  serialize?: (value: T) => string;
  dependencies?: SecureStoreDependencies;
}

export type SecureStoreReadResult<T> =
  | { state: 'missing' }
  | { state: 'ready'; value: T; rewritten: boolean }
  | { state: SecureStoreFailureState; error: SecureStoreError };

export type SecureStoreMutation<T, R> =
  | { write: true; value: T; result: R }
  | { write: false; result: R };

const defaultIo: SecureStoreIo = {
  readFile: async (file) => Buffer.from(await fsp.readFile(file)),
  mkdir: async (dir, options) => { await fsp.mkdir(dir, options); },
  open: async (file, flags, mode) => (await fsp.open(file, flags, mode)) as SecureStoreFileHandle,
  rename: async (from, to) => { await fsp.rename(from, to); },
  unlink: async (file) => { await fsp.unlink(file); },
  realpath: async (file) => fsp.realpath(file),
};

const mutationTails = new Map<string, Promise<void>>();
const WINDOWS_RENAME_DELAYS_MS = [10, 20, 40, 80, 160] as const;
const WINDOWS_RENAME_RETRY_CODES = new Set(['EACCES', 'EBUSY', 'EPERM']);

function dependencies(options: SecureJsonStoreOptions<unknown>): Required<Omit<SecureStoreDependencies, 'io'>> & { io: SecureStoreIo } {
  return {
    io: { ...defaultIo, ...(options.dependencies?.io || {}) },
    platform: options.dependencies?.platform || process.platform,
    sleep: options.dependencies?.sleep || ((delayMs) => new Promise((resolve) => setTimeout(resolve, delayMs))),
    randomBytes: options.dependencies?.randomBytes || crypto.randomBytes,
    now: options.dependencies?.now || Date.now,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hasCode(error: unknown, code: string): boolean {
  return !!error && typeof error === 'object' && (error as NodeJS.ErrnoException).code === code;
}

function encryptionIsAvailable<T>(options: SecureJsonStoreOptions<T>, operation: string): boolean {
  try {
    return options.encryptionAvailable();
  } catch (error) {
    throw new SecureStoreError(
      'encryption-failure',
      operation,
      `secure store encryption availability check failed during ${operation}: ${errorMessage(error)}`,
      error,
    );
  }
}

function requireEncryption<T>(options: SecureJsonStoreOptions<T>, operation: string): void {
  if (!encryptionIsAvailable(options, operation)) {
    throw new SecureStoreError(
      'encryption-failure',
      operation,
      `secure store encryption is unavailable during ${operation}`,
    );
  }
}

function strictJsonDecode<T>(options: SecureJsonStoreOptions<T>, plaintext: string): SecureStoreDecoded<T> {
  const raw = JSON.parse(plaintext) as unknown;
  const decoded = options.decode(raw);
  if (!decoded || typeof decoded !== 'object' || !Object.prototype.hasOwnProperty.call(decoded, 'value')) {
    throw new Error('secure store decoder returned an invalid result');
  }
  return decoded;
}

async function canonicalStorePath(file: string, io: SecureStoreIo): Promise<string> {
  const absolute = path.resolve(file);
  let probe = absolute;
  const suffix: string[] = [];

  while (true) {
    try {
      const existing = await io.realpath(probe);
      const canonical = path.join(existing, ...suffix.reverse());
      return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
    } catch (error) {
      if (!hasCode(error, 'ENOENT') && !hasCode(error, 'ENOTDIR')) throw error;
      const parent = path.dirname(probe);
      if (parent === probe) throw error;
      suffix.push(path.basename(probe));
      probe = parent;
    }
  }
}

async function withMutationSerialization<T>(file: string, io: SecureStoreIo, run: () => Promise<T>): Promise<T> {
  const key = await canonicalStorePath(file, io);
  const predecessor = mutationTails.get(key) || Promise.resolve();
  let release!: () => void;
  const owned = new Promise<void>((resolve) => { release = resolve; });
  const tail = predecessor.catch(() => undefined).then(() => owned);
  mutationTails.set(key, tail);
  await predecessor.catch(() => undefined);

  try {
    return await run();
  } finally {
    release();
    if (mutationTails.get(key) === tail) mutationTails.delete(key);
  }
}

async function closeBestEffort(handle: SecureStoreFileHandle | null): Promise<void> {
  if (!handle) return;
  try { await handle.close(); } catch {}
}

async function unlinkBestEffort(io: SecureStoreIo, file: string): Promise<void> {
  try { await io.unlink(file); } catch {}
}

async function fsyncDirectoryBestEffort(io: SecureStoreIo, dir: string): Promise<void> {
  let handle: SecureStoreFileHandle | null = null;
  try {
    handle = await io.open(dir, 'r');
    await handle.sync();
  } catch {
                                                                                
  } finally {
    await closeBestEffort(handle);
  }
}

async function renameWithRetry(
  io: SecureStoreIo,
  platform: NodeJS.Platform,
  sleep: (delayMs: number) => Promise<void>,
  from: string,
  to: string,
): Promise<void> {
  let retry = 0;
  while (true) {
    try {
      await io.rename(from, to);
      return;
    } catch (error) {
      const code = error && typeof error === 'object' ? (error as NodeJS.ErrnoException).code : undefined;
      if (platform !== 'win32' || !code || !WINDOWS_RENAME_RETRY_CODES.has(code) || retry >= WINDOWS_RENAME_DELAYS_MS.length) {
        throw error;
      }
      await sleep(WINDOWS_RENAME_DELAYS_MS[retry]);
      retry += 1;
    }
  }
}

async function atomicWriteSecureJson<T>(options: SecureJsonStoreOptions<T>, value: T): Promise<void> {
  const deps = dependencies(options as SecureJsonStoreOptions<unknown>);
  const operation = 'write';
  requireEncryption(options, operation);

  let plaintext: string;
  try {
    plaintext = (options.serialize || JSON.stringify)(value);
    if (typeof plaintext !== 'string') throw new Error('secure store serializer did not return a string');
    strictJsonDecode(options, plaintext);
  } catch (error) {
    throw new SecureStoreError(
      'corrupt',
      'encode',
      `secure store refused an invalid JSON value: ${errorMessage(error)}`,
      error,
    );
  }
  let encrypted: Buffer | string;
  try {
    encrypted = options.encrypt(plaintext);
  } catch (error) {
    throw new SecureStoreError(
      'encryption-failure',
      operation,
      `secure store encryption failed: ${errorMessage(error)}`,
      error,
    );
  }
  const payload = Buffer.isBuffer(encrypted) ? encrypted : Buffer.from(encrypted, 'utf8');
  const dir = path.dirname(path.resolve(options.file));
  const base = path.basename(options.file);

  try {
    await deps.io.mkdir(dir, { recursive: true, mode: 0o700 });
  } catch (error) {
    throw new SecureStoreError('io-failure', operation, `secure store directory creation failed: ${errorMessage(error)}`, error);
  }

  const temp = path.join(
    dir,
    `.${base}.${process.pid}.${deps.now()}.${deps.randomBytes(8).toString('hex')}.tmp`,
  );
  let handle: SecureStoreFileHandle | null = null;

  try {
    handle = await deps.io.open(temp, 'wx', 0o600);
    let offset = 0;
    while (offset < payload.length) {
      const { bytesWritten } = await handle.write(payload, offset, payload.length - offset, offset);
      if (!Number.isSafeInteger(bytesWritten) || bytesWritten <= 0 || bytesWritten > payload.length - offset) {
        throw new Error('secure store write made invalid progress');
      }
      offset += bytesWritten;
    }
    await handle.sync();
    await handle.close();
    handle = null;
    await renameWithRetry(deps.io, deps.platform, deps.sleep, temp, path.resolve(options.file));
    await fsyncDirectoryBestEffort(deps.io, dir);
  } catch (error) {
    await closeBestEffort(handle);
    await unlinkBestEffort(deps.io, temp);
    if (error instanceof SecureStoreError) throw error;
    throw new SecureStoreError('io-failure', operation, `secure store atomic write failed: ${errorMessage(error)}`, error);
  }
}

interface InternalReady<T> {
  state: 'ready';
  value: T;
  rewrite: boolean;
}

type InternalReadResult<T> =
  | { state: 'missing' }
  | InternalReady<T>
  | { state: SecureStoreFailureState; error: SecureStoreError };

async function readSecureJsonUnlocked<T>(options: SecureJsonStoreOptions<T>): Promise<InternalReadResult<T>> {
  const deps = dependencies(options as SecureJsonStoreOptions<unknown>);
  let ciphertext: Buffer;
  try {
    ciphertext = await deps.io.readFile(path.resolve(options.file));
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return { state: 'missing' };
    return {
      state: 'io-failure',
      error: new SecureStoreError('io-failure', 'read', `secure store read failed: ${errorMessage(error)}`, error),
    };
  }

  try {
    requireEncryption(options, 'read');
  } catch (error) {
    const secureError = error instanceof SecureStoreError
      ? error
      : new SecureStoreError('encryption-failure', 'read', `secure store encryption check failed: ${errorMessage(error)}`, error);
    return { state: 'encryption-failure', error: secureError };
  }

  let plaintext: string;
  try {
    plaintext = options.decrypt(ciphertext);
  } catch (decryptError) {
                                                                         
                                                                     
    try {
      const decoded = strictJsonDecode(options, ciphertext.toString('utf8'));
      return { state: 'ready', value: decoded.value, rewrite: true };
    } catch {
      return {
        state: 'encryption-failure',
        error: new SecureStoreError(
          'encryption-failure',
          'decrypt',
          `secure store decryption failed: ${errorMessage(decryptError)}`,
          decryptError,
        ),
      };
    }
  }

  try {
    const decoded = strictJsonDecode(options, plaintext);
    return { state: 'ready', value: decoded.value, rewrite: !!decoded.rewrite };
  } catch (error) {
    return {
      state: 'corrupt',
      error: new SecureStoreError(
        'corrupt',
        'decode',
        `secure store JSON is corrupt or has an invalid shape: ${errorMessage(error)}`,
        error,
      ),
    };
  }
}

function publicReadResult<T>(result: InternalReadResult<T>, rewritten = false): SecureStoreReadResult<T> {
  if (result.state === 'ready') return { state: 'ready', value: result.value, rewritten };
  return result;
}

   
                                                                              
                                                                                
   
export async function readSecureJson<T>(options: SecureJsonStoreOptions<T>): Promise<SecureStoreReadResult<T>> {
  const deps = dependencies(options as SecureJsonStoreOptions<unknown>);
  try {
    return await withMutationSerialization(options.file, deps.io, async () => {
      const loaded = await readSecureJsonUnlocked(options);
      if (loaded.state !== 'ready' || !loaded.rewrite) return publicReadResult(loaded);
      try {
        await atomicWriteSecureJson(options, loaded.value);
        return publicReadResult(loaded, true);
      } catch (error) {
        const secureError = error instanceof SecureStoreError
          ? error
          : new SecureStoreError('io-failure', 'rewrite', `secure store rewrite failed: ${errorMessage(error)}`, error);
        return { state: secureError.state, error: secureError };
      }
    });
  } catch (error) {
    const secureError = error instanceof SecureStoreError
      ? error
      : new SecureStoreError('io-failure', 'canonicalize', `secure store path resolution failed: ${errorMessage(error)}`, error);
    return { state: secureError.state, error: secureError };
  }
}

                                                                                                        
export async function requireSecureJson<T>(options: SecureJsonStoreOptions<T>, createMissing: () => T): Promise<T> {
  const loaded = await readSecureJson(options);
  if (loaded.state === 'ready') return loaded.value;
  if (loaded.state === 'missing') return createMissing();
  throw loaded.error;
}

   
                                                                          
                                                                               
   
export async function mutateSecureJson<T, R>(
  options: SecureJsonStoreOptions<T>,
  createMissing: () => T,
  mutate: (current: T) => SecureStoreMutation<T, R> | Promise<SecureStoreMutation<T, R>>,
): Promise<R> {
  const deps = dependencies(options as SecureJsonStoreOptions<unknown>);
  try {
    return await withMutationSerialization(options.file, deps.io, async () => {
      const loaded = await readSecureJsonUnlocked(options);
      if (loaded.state !== 'missing' && loaded.state !== 'ready') throw loaded.error;
      const current = loaded.state === 'ready' ? loaded.value : createMissing();
      const decision = await mutate(current);
      if (decision.write) {
        await atomicWriteSecureJson(options, decision.value);
      } else if (loaded.state === 'ready' && loaded.rewrite) {
        await atomicWriteSecureJson(options, current);
      }
      return decision.result;
    });
  } catch (error) {
    if (error instanceof SecureStoreError) throw error;
    throw new SecureStoreError('io-failure', 'mutate', `secure store mutation failed: ${errorMessage(error)}`, error);
  }
}
