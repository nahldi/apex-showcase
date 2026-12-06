                                                                       
                                                                             
                                                                               
                                    

import { app, safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeAllSync } from './durableFs.js';

const GROK_CLIENT_ID = 'b1a00492-073a-47ea-816f-4c329264a828';
const GROK_DEVICE_AUTH_ENDPOINT = 'https://auth.x.ai/oauth2/device/code';
const GROK_TOKEN_ENDPOINT = 'https://auth.x.ai/oauth2/token';
const GROK_SCOPE = 'openid profile email offline_access grok-cli:access api:access conversations:read conversations:write';
const GROK_DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const REFRESH_THRESHOLD_MS = 5 * 60_000;
const MIN_USABLE_TOKEN_MS = 30_000;
const REQUEST_TIMEOUT_MS = 30_000;
const DEVICE_FLOW_FALLBACK_EXPIRY_SECONDS = 1800;
const SLOW_DOWN_INCREMENT_MS = 5_000;

interface GrokOAuthToken {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  expires_in: number;
  scope: string;
  token_type: string;
}

interface StoredGrokOAuth {
  version: 1;
  token: GrokOAuthToken;
}

interface DeviceAuthorization {
  userCode: string;
  deviceCode: string;
  verificationUri: string;
  verificationUriComplete: string;
  intervalMs: number;
  deadline: number;
}

interface ActiveGrokOAuthFlow {
  auth: DeviceAuthorization;
  publicResult: GrokOAuthStartResult;
  controller: AbortController;
  cancelled: boolean;
}

export type GrokOAuthProgressPhase =
  | 'idle'
  | 'opening'
  | 'waiting'
  | 'slow_down'
  | 'success'
  | 'error'
  | 'cancelled'
  | 'expired'
  | 'signed_out';

export interface GrokOAuthProgress {
  phase: GrokOAuthProgressPhase;
  message: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
}

export interface GrokOAuthStartResult {
  ok: true;
  user_code: string;
  verification_uri: string;
  verification_uri_complete: string;
  expires_at: number;
}

export interface GrokOAuthStatus {
  signedIn: boolean;
  active: boolean;
  progress: GrokOAuthProgress;
}

type ProgressListener = (progress: GrokOAuthProgress) => void;

class GrokOAuthUnauthorized extends Error {}

const progressListeners = new Set<ProgressListener>();
let lastProgress: GrokOAuthProgress = { phase: 'idle', message: 'Not signing in.' };
let activeFlow: ActiveGrokOAuthFlow | null = null;
let pollInFlight: Promise<void> | null = null;
let refreshInFlight: Promise<string | null> | null = null;
let rejectedRefreshToken: string | null = null;
const atomicWaitArray = new Int32Array(new SharedArrayBuffer(4));

function credentialFile(): string {
  return path.join(app.getPath('userData'), 'grok-oauth.bin');
}

function loadStoredOAuth(): StoredGrokOAuth | null {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const file = credentialFile();
    if (!fs.existsSync(file)) return null;
    const json = safeStorage.decryptString(fs.readFileSync(file));
    const parsed = JSON.parse(json) as Partial<StoredGrokOAuth>;
    const token = parsed.token as Partial<GrokOAuthToken> | undefined;
    if (parsed.version !== 1 || !token?.access_token || !token.refresh_token || !Number.isFinite(token.expires_at)) return null;
    return parsed as StoredGrokOAuth;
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

function saveToken(token: GrokOAuthToken): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS credential encryption is unavailable. Grok sign-in was not saved.');
  }
  atomicWriteEncrypted(safeStorage.encryptString(JSON.stringify({ version: 1, token } satisfies StoredGrokOAuth)));
  rejectedRefreshToken = null;
}

function clearStoredToken(): void {
  fs.rmSync(credentialFile(), { force: true });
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
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams(fields),
        signal: timeoutController.signal,
      });
    } catch (error) {
      if (timeoutController.signal.aborted && !signal?.aborted) throw new Error('Grok OAuth request timed out.');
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

function parseToken(data: Record<string, unknown>, fallbackRefreshToken = ''): GrokOAuthToken {
  const accessToken = stringField(data, 'access_token');
  const refreshToken = stringField(data, 'refresh_token') || fallbackRefreshToken;
  if (!accessToken || !refreshToken) throw new Error('Grok returned an incomplete OAuth token response.');
  const expiresIn = positiveNumber(data.expires_in, 3600);
  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_at: Date.now() + expiresIn * 1000,
    expires_in: expiresIn,
    scope: stringField(data, 'scope') || GROK_SCOPE,
    token_type: stringField(data, 'token_type') || 'Bearer',
  };
}

function emitProgress(progress: GrokOAuthProgress): void {
  lastProgress = progress;
  for (const listener of progressListeners) {
    try { listener(progress); } catch {}
  }
}

function publicProgress(
  phase: GrokOAuthProgressPhase,
  message: string,
  auth?: DeviceAuthorization,
): GrokOAuthProgress {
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
      reject(new DOMException('Grok sign-in cancelled.', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Grok sign-in cancelled.', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function finishFlow(flow: ActiveGrokOAuthFlow, progress: GrokOAuthProgress): void {
  if (activeFlow !== flow) return;
  activeFlow = null;
  emitProgress(progress);
}

async function pollDeviceToken(flow: ActiveGrokOAuthFlow): Promise<void> {
  let intervalMs = flow.auth.intervalMs;
  try {
    while (!flow.cancelled && Date.now() < flow.auth.deadline) {
      let status: number;
      let data: Record<string, unknown>;
      try {
        ({ status, data } = await postForm(GROK_TOKEN_ENDPOINT, {
          client_id: GROK_CLIENT_ID,
          device_code: flow.auth.deviceCode,
          grant_type: GROK_DEVICE_GRANT,
        }, flow.controller.signal));
      } catch (error) {
        if (flow.cancelled || flow.controller.signal.aborted) throw error;
        emitProgress(publicProgress('waiting', 'Grok sign-in could not be reached. Retrying.', flow.auth));
        await waitForNextPoll(intervalMs, flow.controller.signal);
        continue;
      }

      if (status === 200 && stringField(data, 'access_token')) {
        saveToken(parseToken(data));
        finishFlow(flow, publicProgress('success', 'Signed in with Grok.', flow.auth));
        return;
      }

      const error = stringField(data, 'error');
      if (error === 'authorization_pending') {
        emitProgress(publicProgress('waiting', 'Waiting for you to finish signing in.', flow.auth));
      } else if (error === 'slow_down') {
        intervalMs += SLOW_DOWN_INCREMENT_MS;
        emitProgress(publicProgress('slow_down', 'Grok asked Apex to poll more slowly. Still waiting for sign-in.', flow.auth));
      } else if (error === 'expired_token') {
        finishFlow(flow, publicProgress('expired', 'The Grok sign-in code expired. Start sign-in again.', flow.auth));
        return;
      } else if (error === 'access_denied' || error === 'authorization_declined') {
        finishFlow(flow, publicProgress('cancelled', 'Grok sign-in was cancelled or denied.', flow.auth));
        return;
      } else if (status >= 500 || status === 429) {
        emitProgress(publicProgress('waiting', 'Grok sign-in is temporarily unavailable. Retrying.', flow.auth));
      } else {
        const detail = stringField(data, 'error_description');
        throw new Error(detail || `Grok token polling failed (HTTP ${status}).`);
      }
      await waitForNextPoll(intervalMs, flow.controller.signal);
    }

    if (flow.cancelled || flow.controller.signal.aborted) {
      finishFlow(flow, publicProgress('cancelled', 'Grok sign-in cancelled.', flow.auth));
    } else {
      finishFlow(flow, publicProgress('expired', 'The Grok sign-in code expired. Start sign-in again.', flow.auth));
    }
  } catch (error) {
    if (flow.cancelled || flow.controller.signal.aborted) {
      finishFlow(flow, publicProgress('cancelled', 'Grok sign-in cancelled.', flow.auth));
      return;
    }
    finishFlow(flow, publicProgress('error', error instanceof Error ? error.message : 'Grok sign-in failed.', flow.auth));
  }
}

async function requestDeviceAuthorization(): Promise<DeviceAuthorization> {
  const { status, data } = await postForm(GROK_DEVICE_AUTH_ENDPOINT, {
    client_id: GROK_CLIENT_ID,
    scope: GROK_SCOPE,
  });
  if (status !== 200) throw new Error(`Grok device authorization failed (HTTP ${status}).`);

  const userCode = stringField(data, 'user_code');
  const deviceCode = stringField(data, 'device_code');
  const verificationUri = stringField(data, 'verification_uri');
  const verificationUriComplete = stringField(data, 'verification_uri_complete') || verificationUri;
  if (!userCode || !deviceCode || !verificationUri || !verificationUriComplete) {
    throw new Error('Grok returned an incomplete device authorization response.');
  }
  for (const candidate of [verificationUri, verificationUriComplete]) {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || (url.hostname !== 'x.ai' && !url.hostname.endsWith('.x.ai'))) {
      throw new Error('Grok returned an unsafe verification URL.');
    }
  }
  const expiresIn = positiveNumber(data.expires_in, DEVICE_FLOW_FALLBACK_EXPIRY_SECONDS);
  const intervalSeconds = positiveNumber(data.interval, 5);
  return {
    userCode,
    deviceCode,
    verificationUri,
    verificationUriComplete,
    intervalMs: Math.max(1_000, intervalSeconds * 1000),
    deadline: Date.now() + expiresIn * 1000,
  };
}

                                                                       
export async function startGrokOAuth(): Promise<GrokOAuthStartResult> {
  if (activeFlow) return activeFlow.publicResult;
  emitProgress({ phase: 'opening', message: 'Starting Grok sign-in.' });
  let auth: DeviceAuthorization;
  try {
    auth = await requestDeviceAuthorization();
  } catch (error) {
    emitProgress({ phase: 'error', message: error instanceof Error ? error.message : 'Could not start Grok sign-in.' });
    throw error;
  }
  const publicResult: GrokOAuthStartResult = {
    ok: true,
    user_code: auth.userCode,
    verification_uri: auth.verificationUri,
    verification_uri_complete: auth.verificationUriComplete,
    expires_at: auth.deadline,
  };
  activeFlow = {
    auth,
    publicResult,
    controller: new AbortController(),
    cancelled: false,
  };
  emitProgress(publicProgress('waiting', 'Waiting for you to finish signing in.', auth));
  try {
    await shell.openExternal(auth.verificationUriComplete || auth.verificationUri);
  } catch {
    emitProgress(publicProgress('waiting', 'Open the Grok verification link to finish signing in.', auth));
  }
  void pollGrokOAuth();
  return publicResult;
}

                                                                                   
export async function pollGrokOAuth(): Promise<void> {
  if (pollInFlight) return pollInFlight;
  const flow = activeFlow;
  if (!flow) return;
  pollInFlight = pollDeviceToken(flow).finally(() => {
    pollInFlight = null;
  });
  return pollInFlight;
}

async function refreshStoredToken(token: GrokOAuthToken): Promise<string | null> {
  const { status, data } = await postForm(GROK_TOKEN_ENDPOINT, {
    client_id: GROK_CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: token.refresh_token,
  });
  if (status === 400 || status === 401 || status === 403) throw new GrokOAuthUnauthorized('Grok OAuth refresh was rejected.');
  if (status !== 200) throw new Error(`Grok OAuth refresh failed (HTTP ${status}).`);
  const refreshed = parseToken(data, token.refresh_token);
  saveToken(refreshed);
  return refreshed.access_token;
}

async function refreshWithSingleFlight(token: GrokOAuthToken): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = refreshStoredToken(token).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

                                                                                 
export async function refreshGrokOAuthToken(): Promise<string | null> {
  const token = loadStoredOAuth()?.token;
  if (!token?.refresh_token || rejectedRefreshToken === token.refresh_token) return null;
  try {
    return await refreshWithSingleFlight(token);
  } catch (error) {
    if (error instanceof GrokOAuthUnauthorized) {
      rejectedRefreshToken = token.refresh_token;
      try { clearStoredToken(); } catch {}
    }
    return null;
  }
}

                                                                        
export async function getGrokOAuthAccessToken(): Promise<string | null> {
  const token = loadStoredOAuth()?.token;
  if (!token?.access_token || !token.refresh_token) return null;
  if (rejectedRefreshToken === token.refresh_token) return null;
  const remainingMs = token.expires_at - Date.now();
  if (remainingMs > REFRESH_THRESHOLD_MS) return token.access_token;
  try {
    return await refreshWithSingleFlight(token);
  } catch (error) {
    if (error instanceof GrokOAuthUnauthorized) {
      rejectedRefreshToken = token.refresh_token;
      try { clearStoredToken(); } catch {}
    }
    if (!(error instanceof GrokOAuthUnauthorized) && remainingMs > MIN_USABLE_TOKEN_MS) return token.access_token;
    return null;
  }
}

export function hasGrokOAuth(): boolean {
  const token = loadStoredOAuth()?.token;
  return !!token?.access_token && !!token.refresh_token;
}

export function cancelGrokOAuth(): boolean {
  const flow = activeFlow;
  if (!flow) return false;
  activeFlow = null;
  flow.cancelled = true;
  flow.controller.abort();
  emitProgress(publicProgress('cancelled', 'Grok sign-in cancelled.', flow.auth));
  return true;
}

export function signOutGrokOAuth(): void {
  cancelGrokOAuth();
  clearStoredToken();
  rejectedRefreshToken = null;
  emitProgress({ phase: 'signed_out', message: 'Signed out of Grok.' });
}

export function getGrokOAuthStatus(): GrokOAuthStatus {
  return {
    signedIn: hasGrokOAuth(),
    active: activeFlow !== null,
    progress: lastProgress,
  };
}

export function onGrokOAuthProgress(listener: ProgressListener): () => void {
  progressListeners.add(listener);
  return () => progressListeners.delete(listener);
}
