                                                                             
                                                                           
                                                                               
                        

import { app, safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { writeAllSync } from './durableFs.js';

const KIMI_CODE_CLIENT_ID = '17e5f671-d194-4dfb-9706-5516cb48c098';
const KIMI_DEVICE_AUTH_ENDPOINT = 'https://auth.kimi.com/api/oauth/device_authorization';
const KIMI_TOKEN_ENDPOINT = 'https://auth.kimi.com/api/oauth/token';
const KIMI_DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const KIMI_PROTOCOL_VERSION = '1.49.0';
const REFRESH_THRESHOLD_MS = 5 * 60_000;
const MIN_USABLE_TOKEN_MS = 30_000;
const REQUEST_TIMEOUT_MS = 30_000;
const DEVICE_FLOW_FALLBACK_EXPIRY_SECONDS = 900;
const SLOW_DOWN_INCREMENT_MS = 5_000;

interface KimiOAuthToken {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in: number;
  scope: string;
  token_type: string;
}

interface StoredKimiOAuth {
  version: 1;
  device_id: string;
  token?: KimiOAuthToken;
}

interface DeviceAuthorization {
  userCode: string;
  deviceCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  intervalMs: number;
  deadline: number;
}

interface ActiveKimiOAuthFlow {
  auth: DeviceAuthorization;
  publicResult: KimiOAuthStartResult;
  controller: AbortController;
  cancelled: boolean;
}

interface KimiOAuthRefreshFlight {
  refreshToken: string;
  promise: Promise<string | null>;
}

export type KimiOAuthProgressPhase =
  | 'idle'
  | 'opening'
  | 'waiting'
  | 'slow_down'
  | 'success'
  | 'error'
  | 'cancelled'
  | 'expired'
  | 'signed_out';

export interface KimiOAuthProgress {
  phase: KimiOAuthProgressPhase;
  message: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
}

export interface KimiOAuthStartResult {
  ok: true;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_at: number;
}

export interface KimiOAuthStatus {
  signedIn: boolean;
  active: boolean;
  progress: KimiOAuthProgress;
}

type ProgressListener = (progress: KimiOAuthProgress) => void;

class KimiOAuthUnauthorized extends Error {}

const progressListeners = new Set<ProgressListener>();
let lastProgress: KimiOAuthProgress = { phase: 'idle', message: 'Not signing in.' };
let activeFlow: ActiveKimiOAuthFlow | null = null;
let refreshInFlight: KimiOAuthRefreshFlight | null = null;
let rejectedRefreshToken: string | null = null;
const atomicWaitArray = new Int32Array(new SharedArrayBuffer(4));

function credentialFile(): string {
  return path.join(app.getPath('userData'), 'kimi-oauth.bin');
}

function asciiHeaderValue(value: string, fallback = 'unknown'): string {
  const normalized = String(value || '').trim();
  if (!normalized) return fallback;
  const ascii = normalized.replace(/[^\x20-\x7e]/g, '').trim();
  return ascii || fallback;
}

function deviceModel(): string {
  const arch = os.arch();
  if (process.platform === 'win32') {
    const release = os.release();
    const build = Number(release.split('.')[2] || 0);
    const version = build >= 22000 ? '11' : '10';
    return `Windows ${version} ${arch}`;
  }
  if (process.platform === 'darwin') return `macOS ${os.release()} ${arch}`;
  return `${os.type()} ${os.release()} ${arch}`;
}

function loadStoredOAuth(): StoredKimiOAuth | null {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const file = credentialFile();
    if (!fs.existsSync(file)) return null;
    const json = safeStorage.decryptString(fs.readFileSync(file));
    const parsed = JSON.parse(json) as Partial<StoredKimiOAuth>;
    if (parsed.version !== 1 || typeof parsed.device_id !== 'string' || !parsed.device_id.trim()) return null;
    return parsed as StoredKimiOAuth;
  } catch {
    return null;
  }
}

function atomicWriteEncrypted(payload: Buffer): void {
  const file = credentialFile();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, 'wx', 0o600);
    writeAllSync(fd, payload, 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    const retryMs = [0, 5, 15, 40, 90];
    let renamed = false;
    let lastError: unknown;
    for (const delay of retryMs) {
      if (delay > 0) Atomics.wait(atomicWaitArray, 0, 0, delay);
      try {
        fs.renameSync(tmp, file);
        renamed = true;
        break;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') throw error;
      }
    }
    if (!renamed) throw lastError;
  } catch (error) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(tmp, { force: true }); } catch {}
    throw error;
  }
}

function saveStoredOAuth(record: StoredKimiOAuth): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS credential encryption is unavailable. Kimi sign-in was not saved.');
  }
  const json = JSON.stringify(record);
  atomicWriteEncrypted(safeStorage.encryptString(json));
}

function getOrCreateDeviceId(): string {
  const existing = loadStoredOAuth();
  if (existing?.device_id) return existing.device_id;
  const deviceId = crypto.randomUUID().replace(/-/g, '');
  saveStoredOAuth({ version: 1, device_id: deviceId });
  return deviceId;
}

function commonHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Msh-Platform': 'kimi_cli',
    'X-Msh-Version': KIMI_PROTOCOL_VERSION,
    'X-Msh-Device-Name': asciiHeaderValue(os.hostname()),
    'X-Msh-Device-Model': asciiHeaderValue(deviceModel()),
    'X-Msh-Os-Version': asciiHeaderValue(os.version()),
    'X-Msh-Device-Id': asciiHeaderValue(getOrCreateDeviceId()),
  };
}

   
                                                                             
                                                                         
   
export function getKimiOAuthRequestHeaders(): Record<string, string> {
  const headers = commonHeaders();
  delete headers['Content-Type'];
  return {
    'User-Agent': `KimiCLI/${KIMI_PROTOCOL_VERSION}`,
    ...headers,
  };
}

async function postForm(
  endpoint: string,
  fields: Record<string, string>,
  signal?: AbortSignal,
): Promise<{ status: number; data: Record<string, unknown> }> {
  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), REQUEST_TIMEOUT_MS);
  const abortFromParent = () => timeoutController.abort();
  if (signal) {
    if (signal.aborted) timeoutController.abort();
    else signal.addEventListener('abort', abortFromParent, { once: true });
  }
  try {
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: commonHeaders(),
        body: new URLSearchParams(fields),
        signal: timeoutController.signal,
      });
    } catch (error) {
      if (timeoutController.signal.aborted && !signal?.aborted) throw new Error('Kimi OAuth request timed out.');
      throw error;
    }
    const text = (await response.text()).slice(0, 1_000_000);
    let data: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
    } catch {}
    return { status: response.status, data };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

function stringField(data: Record<string, unknown>, key: string): string {
  return typeof data[key] === 'string' ? String(data[key]).trim() : '';
}

function positiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseToken(data: Record<string, unknown>, fallbackRefreshToken = ''): KimiOAuthToken {
  const accessToken = stringField(data, 'access_token');
  const refreshToken = stringField(data, 'refresh_token') || fallbackRefreshToken;
  if (!accessToken || !refreshToken) throw new Error('Kimi returned an incomplete OAuth token response.');
  const expiresIn = positiveNumber(data.expires_in, 3600);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: Date.now() + expiresIn * 1000,
    expires_in: expiresIn,
    scope: stringField(data, 'scope'),
    token_type: stringField(data, 'token_type') || 'Bearer',
  };
}

function saveToken(token: KimiOAuthToken): void {
  const record = loadStoredOAuth();
  saveStoredOAuth({
    version: 1,
    device_id: record?.device_id || getOrCreateDeviceId(),
    token,
  });
  rejectedRefreshToken = null;
}

function clearStoredToken(expectedRefreshToken: string): void {
  const record = loadStoredOAuth();
  if (!record || record.token?.refresh_token !== expectedRefreshToken) return;
  saveStoredOAuth({ version: 1, device_id: record.device_id });
}

function emitProgress(progress: KimiOAuthProgress): void {
  lastProgress = progress;
  for (const listener of progressListeners) {
    try { listener(progress); } catch {}
  }
}

function publicProgress(
  phase: KimiOAuthProgressPhase,
  message: string,
  auth?: DeviceAuthorization,
): KimiOAuthProgress {
  return {
    phase,
    message,
    ...(auth ? {
      user_code: auth.userCode,
      verification_uri: auth.verificationUri,
      verification_uri_complete: auth.verificationUriComplete,
      expires_at: auth.deadline,
    } : {}),
  };
}

function waitForNextPoll(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Kimi sign-in cancelled.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Kimi sign-in cancelled.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function finishFlow(flow: ActiveKimiOAuthFlow, progress: KimiOAuthProgress): void {
  if (activeFlow !== flow) return;
  activeFlow = null;
  emitProgress(progress);
}

async function pollDeviceToken(flow: ActiveKimiOAuthFlow): Promise<void> {
  let intervalMs = flow.auth.intervalMs;
  try {
    while (!flow.cancelled && Date.now() < flow.auth.deadline) {
      let status: number;
      let data: Record<string, unknown>;
      try {
        ({ status, data } = await postForm(KIMI_TOKEN_ENDPOINT, {
          client_id: KIMI_CODE_CLIENT_ID,
          device_code: flow.auth.deviceCode,
          grant_type: KIMI_DEVICE_GRANT,
        }, flow.controller.signal));
      } catch (error) {
        if (flow.cancelled || flow.controller.signal.aborted) throw error;
        emitProgress(publicProgress('waiting', 'Kimi sign-in could not be reached. Retrying.', flow.auth));
        await waitForNextPoll(intervalMs, flow.controller.signal);
        continue;
      }

      if (status === 200 && stringField(data, 'access_token')) {
        saveToken(parseToken(data));
        finishFlow(flow, publicProgress('success', 'Signed in with Kimi.', flow.auth));
        return;
      }

      const error = stringField(data, 'error');
      if (error === 'authorization_pending') {
        emitProgress(publicProgress('waiting', 'Waiting for you to finish signing in.', flow.auth));
      } else if (error === 'slow_down') {
        intervalMs += SLOW_DOWN_INCREMENT_MS;
        emitProgress(publicProgress('slow_down', 'Kimi asked Apex to poll more slowly. Still waiting for sign-in.', flow.auth));
      } else if (error === 'expired_token') {
        finishFlow(flow, publicProgress('expired', 'The Kimi sign-in code expired. Start sign-in again.', flow.auth));
        return;
      } else if (error === 'access_denied' || error === 'authorization_declined') {
        finishFlow(flow, publicProgress('cancelled', 'Kimi sign-in was cancelled or denied.', flow.auth));
        return;
      } else if (status >= 500 || status === 429) {
        emitProgress(publicProgress('waiting', 'Kimi sign-in is temporarily unavailable. Retrying.', flow.auth));
      } else {
        throw new Error(`Kimi token polling failed (HTTP ${status}).`);
      }

      await waitForNextPoll(intervalMs, flow.controller.signal);
    }

    if (flow.cancelled || flow.controller.signal.aborted) {
      finishFlow(flow, publicProgress('cancelled', 'Kimi sign-in cancelled.', flow.auth));
    } else {
      finishFlow(flow, publicProgress('expired', 'The Kimi sign-in code expired. Start sign-in again.', flow.auth));
    }
  } catch (error) {
    if (flow.cancelled || flow.controller.signal.aborted) {
      finishFlow(flow, publicProgress('cancelled', 'Kimi sign-in cancelled.', flow.auth));
      return;
    }
    finishFlow(flow, publicProgress('error', error instanceof Error ? error.message : 'Kimi sign-in failed.', flow.auth));
  }
}

async function requestDeviceAuthorization(): Promise<DeviceAuthorization> {
  const { status, data } = await postForm(KIMI_DEVICE_AUTH_ENDPOINT, {
    client_id: KIMI_CODE_CLIENT_ID,
  });
  if (status !== 200) throw new Error(`Kimi device authorization failed (HTTP ${status}).`);

  const userCode = stringField(data, 'user_code');
  const deviceCode = stringField(data, 'device_code');
  const verificationUri = stringField(data, 'verification_uri');
  const verificationUriComplete = stringField(data, 'verification_uri_complete');
  if (!userCode || !deviceCode || !verificationUri || !verificationUriComplete) {
    throw new Error('Kimi returned an incomplete device authorization response.');
  }
  const completeUrl = new URL(verificationUriComplete);
  if (completeUrl.protocol !== 'https:') throw new Error('Kimi returned an unsafe verification URL.');

  const expiresIn = positiveNumber(data.expires_in, DEVICE_FLOW_FALLBACK_EXPIRY_SECONDS);
  const intervalSeconds = positiveNumber(data.interval, 5);
  return {
    userCode,
    deviceCode,
    verificationUri,
    verificationUriComplete: completeUrl.toString(),
    intervalMs: Math.max(1_000, intervalSeconds * 1000),
    deadline: Date.now() + expiresIn * 1000,
  };
}

                                                                               
                                                                  
export async function startKimiOAuth(): Promise<KimiOAuthStartResult> {
  if (activeFlow) return activeFlow.publicResult;
  emitProgress({ phase: 'opening', message: 'Starting Kimi sign-in.' });
  let auth: DeviceAuthorization;
  try {
    auth = await requestDeviceAuthorization();
  } catch (error) {
    emitProgress({ phase: 'error', message: error instanceof Error ? error.message : 'Could not start Kimi sign-in.' });
    throw error;
  }
  const publicResult: KimiOAuthStartResult = {
    ok: true,
    user_code: auth.userCode,
    verification_uri: auth.verificationUri,
    verification_uri_complete: auth.verificationUriComplete,
    expires_at: auth.deadline,
  };
  const flow: ActiveKimiOAuthFlow = {
    auth,
    publicResult,
    controller: new AbortController(),
    cancelled: false,
  };
  activeFlow = flow;
  emitProgress(publicProgress('waiting', 'Waiting for you to finish signing in.', auth));
  try {
    await shell.openExternal(auth.verificationUriComplete);
  } catch {
    emitProgress(publicProgress('waiting', 'Open the Kimi verification link to finish signing in.', auth));
  }
  void pollDeviceToken(flow);
  return publicResult;
}

async function refreshStoredToken(token: KimiOAuthToken): Promise<string | null> {
  const { status, data } = await postForm(KIMI_TOKEN_ENDPOINT, {
    client_id: KIMI_CODE_CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: token.refresh_token,
  });
  const oauthError = stringField(data, 'error').toLowerCase();
  if (status === 401 || status === 403 || oauthError === 'invalid_grant') {
    throw new KimiOAuthUnauthorized(
      oauthError === 'invalid_grant'
        ? 'Kimi OAuth refresh token is no longer valid.'
        : 'Kimi OAuth refresh was rejected.',
    );
  }
  if (status !== 200) throw new Error(`Kimi OAuth refresh failed (HTTP ${status}).`);
  const refreshed = parseToken(data, token.refresh_token);
  const current = loadStoredOAuth()?.token;
  if (current?.refresh_token !== token.refresh_token) return current?.access_token || null;
  saveToken(refreshed);
  return refreshed.access_token;
}

async function refreshWithSingleFlight(token: KimiOAuthToken): Promise<string | null> {
  if (refreshInFlight?.refreshToken === token.refresh_token) return refreshInFlight.promise;
  const promise = refreshStoredToken(token).finally(() => {
    if (refreshInFlight?.promise === promise) refreshInFlight = null;
  });
  refreshInFlight = { refreshToken: token.refresh_token, promise };
  return promise;
}

                                                                        
export async function getKimiAccessToken(): Promise<string | null> {
  const token = loadStoredOAuth()?.token;
  if (!token?.access_token || !token.refresh_token) return null;
  if (rejectedRefreshToken === token.refresh_token) return null;
  const remainingMs = token.expires_at - Date.now();
  if (remainingMs > REFRESH_THRESHOLD_MS) return token.access_token;
  try {
    return await refreshWithSingleFlight(token);
  } catch (error) {
    const current = loadStoredOAuth()?.token;
    if (current?.refresh_token !== token.refresh_token) return current?.access_token || null;
    if (error instanceof KimiOAuthUnauthorized) {
      rejectedRefreshToken = token.refresh_token;
      try { clearStoredToken(token.refresh_token); } catch {}
    }
    if (!(error instanceof KimiOAuthUnauthorized) && remainingMs > MIN_USABLE_TOKEN_MS) return token.access_token;
    return null;
  }
}

                                                                                 
export async function forceRefreshKimiAccessToken(): Promise<string | null> {
  const token = loadStoredOAuth()?.token;
  if (!token?.refresh_token) return null;
  if (rejectedRefreshToken === token.refresh_token) return null;
  try {
    return await refreshWithSingleFlight(token);
  } catch (error) {
    const current = loadStoredOAuth()?.token;
    if (current?.refresh_token !== token.refresh_token) return current?.access_token || null;
    if (error instanceof KimiOAuthUnauthorized) {
      rejectedRefreshToken = token.refresh_token;
      try { clearStoredToken(token.refresh_token); } catch {}
    }
    return null;
  }
}

export function hasKimiOAuth(): boolean {
  const token = loadStoredOAuth()?.token;
  return !!token?.access_token && !!token.refresh_token;
}

export function cancelKimiOAuth(): boolean {
  const flow = activeFlow;
  if (!flow) return false;
  activeFlow = null;
  flow.cancelled = true;
  flow.controller.abort();
  emitProgress(publicProgress('cancelled', 'Kimi sign-in cancelled.', flow.auth));
  return true;
}

export function signOutKimiOAuth(): void {
  cancelKimiOAuth();
  fs.rmSync(credentialFile(), { force: true });
  rejectedRefreshToken = null;
  emitProgress({ phase: 'signed_out', message: 'Signed out of Kimi.' });
}

export function getKimiOAuthStatus(): KimiOAuthStatus {
  return {
    signedIn: hasKimiOAuth(),
    active: activeFlow !== null,
    progress: lastProgress,
  };
}

export function onKimiOAuthProgress(listener: ProgressListener): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}
