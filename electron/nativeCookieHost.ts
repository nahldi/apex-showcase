import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

import { validateNativeCookieImport } from './integrationSecurityBoundaries.js';

export const APEX_NATIVE_COOKIE_HOST_NAME = 'io.github.nahldi.apex.cookie_import';
export const APEX_CONNECTOR_EXTENSION_ID = 'jpdpcalkcdimdokanhckolkjjggbpnhp';
export const NATIVE_COOKIE_MAX_BYTES = 32 * 1024 * 1024;
const WINDOW_TTL_MS = 3 * 60 * 1000;
const STAGE_TTL_MS = 5 * 60 * 1000;

type SafeStorageLike = {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
};

type NativeStageEnvelope = {
  schema: 'apex_native_cookie_stage_v1';
  callerOrigin: string;
  createdAt: number;
  expiresAt: number;
  payloadSha256: string;
  message: { origin: string; cookies: Array<Record<string, unknown>> };
};

function atomicWrite(file: string, bytes: Buffer | string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, file);
  } catch (error) {
    if (fd !== null) try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

function statePaths(userDataDir: string) {
  const root = path.join(path.resolve(userDataDir), 'native-cookie-host');
  return {
    root,
    window: path.join(root, 'import-window.json'),
    stage: path.join(root, 'staging'),
    manifest: path.join(root, `${APEX_NATIVE_COOKIE_HOST_NAME}.json`),
    receipt: path.join(root, 'registration.json'),
  };
}

export function nativeCookieCallerOriginFromArgv(argv: readonly string[]): string | null {
  for (const value of argv) {
    const normalized = String(value || '').trim();
    if (/^chrome-extension:\/\/[a-p]{32}\/?$/i.test(normalized)) return normalized;
  }
  return null;
}

export function openNativeCookieImportWindow(userDataDir: string, now = Date.now()): { expiresAt: number } {
  const paths = statePaths(userDataDir);
  fs.rmSync(paths.stage, { recursive: true, force: true });
  fs.mkdirSync(paths.stage, { recursive: true });
  const receipt = {
    schema: 'apex_native_cookie_window_v1',
    nonce: crypto.randomBytes(32).toString('hex'),
    createdAt: now,
    expiresAt: now + WINDOW_TTL_MS,
  };
  atomicWrite(paths.window, JSON.stringify(receipt));
  return { expiresAt: receipt.expiresAt };
}

export function closeNativeCookieImportWindow(userDataDir: string): void {
  const paths = statePaths(userDataDir);
  try { fs.unlinkSync(paths.window); } catch {}
  for (const entry of fs.existsSync(paths.root) ? fs.readdirSync(paths.root) : []) {
    if (entry.startsWith('import-window.claim.')) try { fs.unlinkSync(path.join(paths.root, entry)); } catch {}
  }
}

export function clearNativeCookieStages(userDataDir: string): void {
  fs.rmSync(statePaths(userDataDir).stage, { recursive: true, force: true });
}

export function nativeCookieImportWindowOpen(userDataDir: string, now = Date.now()): boolean {
  const file = statePaths(userDataDir).window;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4096) return false;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { schema?: string; expiresAt?: number };
    return parsed.schema === 'apex_native_cookie_window_v1' && Number(parsed.expiresAt) >= now;
  } catch { return false; }
}

function claimWindow(userDataDir: string, now: number): string {
  const paths = statePaths(userDataDir);
  const claim = path.join(paths.root, `import-window.claim.${process.pid}.${crypto.randomBytes(6).toString('hex')}`);
  fs.renameSync(paths.window, claim);
  try {
    const stat = fs.lstatSync(claim);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4096) throw new Error('native_cookie_window_invalid');
    const parsed = JSON.parse(fs.readFileSync(claim, 'utf8')) as { schema?: string; expiresAt?: number };
    if (parsed.schema !== 'apex_native_cookie_window_v1' || Number(parsed.expiresAt) < now) throw new Error('native_cookie_window_expired');
    return claim;
  } catch (error) {
    try { fs.unlinkSync(claim); } catch {}
    throw error;
  }
}

function readNativeMessage(stream: NodeJS.ReadableStream): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let expected: number | null = null;
    const finish = () => {
      if (expected == null || bytes < expected + 4) return;
      cleanup();
      try { resolve(JSON.parse(Buffer.concat(chunks, bytes).subarray(4, 4 + expected).toString('utf8'))); }
      catch { reject(new Error('native_cookie_message_invalid')); }
    };
    const onData = (chunk: Buffer | string) => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buffer);
      bytes += buffer.length;
      if (expected == null && bytes >= 4) {
        expected = Buffer.concat(chunks, bytes).readUInt32LE(0);
        if (expected < 2 || expected > NATIVE_COOKIE_MAX_BYTES) {
          cleanup();
          reject(new Error('native_cookie_message_too_large'));
          return;
        }
      }
      if (expected != null && bytes > expected + 4) {
        cleanup();
        reject(new Error('native_cookie_message_trailing_bytes'));
        return;
      }
      finish();
    };
    const onEnd = () => { cleanup(); reject(new Error('native_cookie_message_incomplete')); };
    const onError = (error: Error) => { cleanup(); reject(error); };
    const cleanup = () => {
      stream.removeListener('data', onData);
      stream.removeListener('end', onEnd);
      stream.removeListener('error', onError);
    };
    stream.on('data', onData);
    stream.once('end', onEnd);
    stream.once('error', onError);
  });
}

function writeNativeMessage(stream: NodeJS.WritableStream, value: unknown): void {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  stream.write(Buffer.concat([header, payload]));
}

type NativeCookieHostBaseInput = {
  callerOrigin: string;
  userDataDir: string;
  safeStorage: SafeStorageLike;
  now?: () => number;
};

function stageNativeCookieMessage(input: NativeCookieHostBaseInput, message: unknown, now: number): number {
  if (!input.safeStorage.isEncryptionAvailable()) throw new Error('native_cookie_encryption_unavailable');
  const validated = validateNativeCookieImport({
    callerOrigin: input.callerOrigin,
    message,
    allowedExtensionId: APEX_CONNECTOR_EXTENSION_ID,
    maxBytes: NATIVE_COOKIE_MAX_BYTES,
  });
  if (!validated.ok || !validated.value) throw new Error(validated.reason || 'native_cookie_message_rejected');
  const plain = JSON.stringify(validated.value);
  const envelope: NativeStageEnvelope = {
    schema: 'apex_native_cookie_stage_v1',
    callerOrigin: input.callerOrigin,
    createdAt: now,
    expiresAt: now + STAGE_TTL_MS,
    payloadSha256: crypto.createHash('sha256').update(plain).digest('hex'),
    message: validated.value,
  };
  const encrypted = input.safeStorage.encryptString(JSON.stringify(envelope));
  const paths = statePaths(input.userDataDir);
  atomicWrite(path.join(paths.stage, `${now}.${crypto.randomBytes(16).toString('hex')}.bin`), encrypted);
  return validated.value.cookies.length;
}

export async function runNativeCookieHostProcess(input: NativeCookieHostBaseInput & {
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
}): Promise<void> {
  const stdin = input.stdin ?? process.stdin;
  const stdout = input.stdout ?? process.stdout;
  let claim = '';
  try {
    const now = input.now?.() ?? Date.now();
    claim = claimWindow(input.userDataDir, now);
    const message = await readNativeMessage(stdin);
    const received = stageNativeCookieMessage(input, message, now);
    writeNativeMessage(stdout, { ok: true, received, pickInApp: true });
  } catch (error) {
    writeNativeMessage(stdout, { ok: false, error: error instanceof Error ? error.message : 'native_cookie_host_failed' });
  } finally {
    if (claim) try { fs.unlinkSync(claim); } catch {}
  }
}

type NativeReadSync = (buffer: Buffer, offset: number, length: number) => number;
type NativeWriteSync = (buffer: Buffer, offset: number, length: number) => number;

function readExactNativeBytes(readSync: NativeReadSync, length: number): Buffer {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const count = readSync(buffer, offset, length - offset);
    if (!Number.isSafeInteger(count) || count <= 0 || count > length - offset) {
      throw new Error('native_cookie_message_incomplete');
    }
    offset += count;
  }
  return buffer;
}

function readNativeMessageSync(readSync: NativeReadSync): unknown {
  const header = readExactNativeBytes(readSync, 4);
  const length = header.readUInt32LE(0);
  if (length < 2 || length > NATIVE_COOKIE_MAX_BYTES) throw new Error('native_cookie_message_too_large');
  try {
    return JSON.parse(readExactNativeBytes(readSync, length).toString('utf8'));
  } catch (error) {
    if (error instanceof Error && error.message === 'native_cookie_message_incomplete') throw error;
    throw new Error('native_cookie_message_invalid');
  }
}

function writeNativeMessageSync(writeSync: NativeWriteSync, value: unknown): void {
  const payload = Buffer.from(JSON.stringify(value), 'utf8');
  const frame = Buffer.allocUnsafe(payload.length + 4);
  frame.writeUInt32LE(payload.length, 0);
  payload.copy(frame, 4);
  let offset = 0;
  while (offset < frame.length) {
    const count = writeSync(frame, offset, frame.length - offset);
    if (!Number.isSafeInteger(count) || count <= 0 || count > frame.length - offset) {
      throw new Error('native_cookie_response_write_failed');
    }
    offset += count;
  }
}

export function runNativeCookieHostProcessSync(input: NativeCookieHostBaseInput & {
  readSync?: NativeReadSync;
  writeSync?: NativeWriteSync;
}): void {
  const readSync = input.readSync ?? ((buffer, offset, length) => fs.readSync(0, buffer, offset, length, null));
  const writeSync = input.writeSync ?? ((buffer, offset, length) => fs.writeSync(1, buffer, offset, length));
  let claim = '';
  try {
    const now = input.now?.() ?? Date.now();
    claim = claimWindow(input.userDataDir, now);
    const message = readNativeMessageSync(readSync);
    const received = stageNativeCookieMessage(input, message, now);
    writeNativeMessageSync(writeSync, { ok: true, received, pickInApp: true });
  } catch (error) {
    writeNativeMessageSync(writeSync, { ok: false, error: error instanceof Error ? error.message : 'native_cookie_host_failed' });
  } finally {
    if (claim) try { fs.unlinkSync(claim); } catch {}
  }
}

export function consumeNativeCookieStages(input: {
  userDataDir: string;
  safeStorage: SafeStorageLike;
  now?: number;
}): Array<{ origin: string; cookies: Array<Record<string, unknown>> }> {
  const paths = statePaths(input.userDataDir);
  const now = input.now ?? Date.now();
  const result: Array<{ origin: string; cookies: Array<Record<string, unknown>> }> = [];
  if (!fs.existsSync(paths.stage)) return result;
  for (const name of fs.readdirSync(paths.stage).slice(0, 16)) {
    if (!/^\d+\.[a-f0-9]{32}\.bin$/.test(name)) continue;
    const file = path.join(paths.stage, name);
    const claim = `${file}.claim.${process.pid}`;
    try { fs.renameSync(file, claim); } catch { continue; }
    try {
      const stat = fs.lstatSync(claim);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > NATIVE_COOKIE_MAX_BYTES + 64 * 1024) continue;
      const envelope = JSON.parse(input.safeStorage.decryptString(fs.readFileSync(claim))) as NativeStageEnvelope;
      if (envelope.schema !== 'apex_native_cookie_stage_v1' || envelope.expiresAt < now) continue;
      const plain = JSON.stringify(envelope.message);
      if (crypto.createHash('sha256').update(plain).digest('hex') !== envelope.payloadSha256) continue;
      const validated = validateNativeCookieImport({
        callerOrigin: envelope.callerOrigin,
        message: envelope.message,
        allowedExtensionId: APEX_CONNECTOR_EXTENSION_ID,
        maxBytes: NATIVE_COOKIE_MAX_BYTES,
      });
      if (validated.ok && validated.value) result.push(validated.value);
    } catch {
                                                                                      
    } finally {
      try { fs.unlinkSync(claim); } catch {}
    }
  }
  return result;
}

function runReg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('reg.exe', args, { windowsHide: true, timeout: 10_000 }, (error) => error ? reject(error) : resolve());
  });
}

export async function installNativeCookieHostRegistration(input: {
  userDataDir: string;
  executablePath: string;
  extensionId?: string;
}): Promise<{ manifestPath: string; executablePath: string; extensionId: string }> {
  const extensionId = input.extensionId || APEX_CONNECTOR_EXTENSION_ID;
  const executablePath = path.resolve(input.executablePath);
  const stat = fs.lstatSync(executablePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('native_cookie_executable_untrusted');
  const paths = statePaths(input.userDataDir);
  const manifest = {
    name: APEX_NATIVE_COOKIE_HOST_NAME,
    description: 'Apex encrypted Chrome cookie import host',
    path: executablePath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  };
  const previous = fs.existsSync(paths.manifest) ? fs.readFileSync(paths.manifest) : null;
  atomicWrite(paths.manifest, JSON.stringify(manifest, null, 2));
  try {
    await runReg(['ADD', `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${APEX_NATIVE_COOKIE_HOST_NAME}`, '/ve', '/t', 'REG_SZ', '/d', paths.manifest, '/f']);
    atomicWrite(paths.receipt, JSON.stringify({
      schema: 'apex_native_cookie_registration_v1',
      manifestPath: paths.manifest,
      executablePath,
      executableBytes: stat.size,
      executableMtimeMs: stat.mtimeMs,
      extensionId,
      installedAt: Date.now(),
    }, null, 2));
    return { manifestPath: paths.manifest, executablePath, extensionId };
  } catch (error) {
    if (previous) atomicWrite(paths.manifest, previous);
    else try { fs.unlinkSync(paths.manifest); } catch {}
    throw error;
  }
}

export async function removeNativeCookieHostRegistration(userDataDir: string): Promise<void> {
  await runReg(['DELETE', `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${APEX_NATIVE_COOKIE_HOST_NAME}`, '/f'])
    .catch(() => {});
  const paths = statePaths(userDataDir);
  fs.rmSync(paths.root, { recursive: true, force: true });
}
