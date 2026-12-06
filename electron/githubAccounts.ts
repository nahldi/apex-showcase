                                                                             
  
                                                                                 
                                                                                
                                                                            
                                                                                   
                                                                            
                                                                              
                                                                                 
                                                                              
  
                                                                            
                                                                  
                                                                          
                                                                    
import { safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export interface GithubAccount {
  id: string;
  login: string;
  name?: string;
  scopes?: string;
  addedAt: number;
  token: string;                                                          
}
export interface GithubAccountRedacted {
  id: string;
  login: string;
  name?: string;
  scopes?: string;
  addedAt: number;
  active: boolean;
}
interface GithubStore {
  version: 1;
  activeId: string | null;
  accounts: GithubAccount[];
}
type GithubLoadResult =
  | { ok: true; store: GithubStore }
  | { ok: false; store: GithubStore; error: string };

let storeFile = '';
                                                                            
export function configureGithubAccounts(userDataDir: string): void {
  storeFile = path.join(userDataDir, 'github-accounts.bin');
}

function empty(): GithubStore {
  return { version: 1, activeId: null, accounts: [] };
}

const STORE_FILE_MODE = 0o600;

function writeAll(fd: number, payload: Buffer): void {
  let offset = 0;
  while (offset < payload.length) {
    const written = fs.writeSync(fd, payload, offset, payload.length - offset, offset);
    if (written <= 0) throw new Error('short write saving GitHub accounts');
    offset += written;
  }
}

function fsyncDirectory(dir: string): void {
  let fd: number | null = null;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
                                                                               
                                                                               
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
  }
}

function save(s: GithubStore): void {
  if (!storeFile) throw new Error('github accounts store not configured');
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('GitHub credentials require OS-backed encryption');
  }
  const json = JSON.stringify(s);
  const payload = safeStorage.encryptString(json);
  const dir = path.dirname(storeFile);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(storeFile)}.${process.pid}.${Date.now()}.tmp`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, STORE_FILE_MODE);
    writeAll(fd, payload);
    try { fs.fchmodSync(fd, STORE_FILE_MODE); } catch {}
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, storeFile);
    try { fs.chmodSync(storeFile, STORE_FILE_MODE); } catch {}
    fsyncDirectory(dir);
  } catch (e) {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    try { fs.unlinkSync(tmp); } catch {}
    throw e;
  }
}

function loadFailure(error: string): GithubLoadResult {
  return { ok: false, store: empty(), error };
}

function load(): GithubLoadResult {
  if (!storeFile) return loadFailure('GitHub account storage is not configured');
  try {
    if (!fs.existsSync(storeFile)) return { ok: true, store: empty() };
    try { fs.chmodSync(storeFile, STORE_FILE_MODE); } catch {}
    const buf = fs.readFileSync(storeFile);
    let json: string;
    let legacyPlaintext = false;
    if (safeStorage.isEncryptionAvailable()) {
      try { json = safeStorage.decryptString(buf); } catch { json = buf.toString('utf-8'); legacyPlaintext = true; }
    } else {
      json = buf.toString('utf-8');
      legacyPlaintext = true;
    }
    const parsed = JSON.parse(json) as Partial<GithubStore>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.accounts)) {
      return loadFailure('GitHub account storage has an unsupported or invalid format');
    }
    const accounts = parsed.accounts.filter(
      (a): a is GithubAccount => !!a && typeof a.id === 'string' && typeof a.login === 'string' && typeof a.token === 'string' && !!a.token,
    );
    if (accounts.length !== parsed.accounts.length) {
      return loadFailure('GitHub account storage contains invalid account data');
    }
    let activeId = typeof parsed.activeId === 'string' ? parsed.activeId : null;
    if (activeId && !accounts.some((a) => a.id === activeId)) activeId = accounts[0]?.id ?? null;
    if (!activeId && accounts.length) activeId = accounts[0].id;
    const normalized: GithubStore = { version: 1, activeId, accounts };
                                                                             
                                                                             
                                                       
    if (legacyPlaintext && safeStorage.isEncryptionAvailable()) {
                                                                               
                                                                              
                                                                             
      try {
        save(normalized);
      } catch {
        return loadFailure('GitHub account storage migration failed; no changes were made');
      }
    }
    return { ok: true, store: normalized };
  } catch {
    return loadFailure('GitHub account storage could not be read safely');
  }
}

function readStore(result: GithubLoadResult): GithubStore {
  return result.ok ? result.store : empty();
}

function redact(s: GithubStore): GithubAccountRedacted[] {
  return s.accounts.map((a) => ({ id: a.id, login: a.login, name: a.name, scopes: a.scopes, addedAt: a.addedAt, active: a.id === s.activeId }));
}

                                                                                             
export async function validateGithubToken(token: string): Promise<{ ok: boolean; login?: string; name?: string; scopes?: string; error?: string }> {
  const t = (token || '').trim();
  if (!t) return { ok: false, error: 'empty token' };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const res = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'User-Agent': 'apex', 'X-GitHub-Api-Version': '2022-11-28' },
      signal: ac.signal,
    });
    if (res.status === 401) return { ok: false, error: 'token rejected (401): not a valid GitHub token, or it has expired' };
    if (!res.ok) return { ok: false, error: `GitHub API ${res.status}` };
    const body = (await res.json()) as { login?: string; name?: string };
    if (!body || typeof body.login !== 'string') return { ok: false, error: 'unexpected GitHub /user response' };
    const scopes = res.headers.get('x-oauth-scopes') || undefined;                                               
    return { ok: true, login: body.login, name: body.name || undefined, scopes: scopes || undefined };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: /abort/i.test(msg) ? 'timed out reaching api.github.com' : msg };
  } finally {
    clearTimeout(timer);
  }
}

                                                                              
export async function addGithubAccount(token: string): Promise<{ ok: boolean; login?: string; error?: string }> {
  const v = await validateGithubToken(token);
  if (!v.ok) return { ok: false, error: v.error };
  const loaded = load();
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const store = loaded.store;
  const existing = store.accounts.find((a) => a.login.toLowerCase() === v.login!.toLowerCase());
  if (existing) {
    existing.token = token.trim();
    existing.name = v.name;
    existing.scopes = v.scopes;
    store.activeId = existing.id;
  } else {
    const id = crypto.randomUUID();
    store.accounts.push({ id, login: v.login!, name: v.name, scopes: v.scopes, addedAt: Date.now(), token: token.trim() });
    store.activeId = id;
  }
  try { save(store); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  return { ok: true, login: v.login };
}

export function listGithubAccounts(): GithubAccountRedacted[] {
  return redact(readStore(load()));
}

export function githubStatus(): { count: number; active: GithubAccountRedacted | null } {
  const s = readStore(load());
  const rows = redact(s);
  return { count: rows.length, active: rows.find((r) => r.active) || null };
}

export function setActiveGithub(id: string): { ok: boolean; error?: string } {
  const loaded = load();
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const store = loaded.store;
  if (!store.accounts.some((a) => a.id === id)) return { ok: false, error: 'unknown account' };
  store.activeId = id;
  try { save(store); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
  return { ok: true };
}

export function removeGithubAccount(id: string): { ok: boolean } {
  const loaded = load();
  if (!loaded.ok) return { ok: false };
  const store = loaded.store;
  const before = store.accounts.length;
  store.accounts = store.accounts.filter((a) => a.id !== id);
  if (store.activeId === id) store.activeId = store.accounts[0]?.id ?? null;
  if (store.accounts.length === before) return { ok: false };
  try { save(store); } catch { return { ok: false }; }
  return { ok: true };
}

                                                                            
export function getActiveGithubToken(): string | null {
  const s = readStore(load());
  if (!s.activeId) return null;
  return s.accounts.find((a) => a.id === s.activeId)?.token ?? null;
}

   
                                                                                
                                                                                
                                                                             
                                                           
  
                                                                                  
                                                                                
                                                                             
                                                                                 
                                                                                  
   
// ---------------------------------------------------------------------------
                                                                          
                                                                               
//                                                      
// ---------------------------------------------------------------------------

                                                                                                        
                                                                           
                                                                              
                                                                         
export const GITHUB_OAUTH_CLIENT_ID = process.env.GITHUB_OAUTH_CLIENT_ID || 'Ov23ligB7hD17YspoRg9';

                                                                          
export function githubOAuthConfigured(): boolean {
  return GITHUB_OAUTH_CLIENT_ID !== 'APEX_GH_CLIENT_ID_PLACEHOLDER' && GITHUB_OAUTH_CLIENT_ID.trim().length > 0;
}

const GITHUB_DEVICE_SCOPES = 'repo read:user read:org';

async function postGithubForm(url: string, form: string, timeoutMs = 15_000): Promise<{ ok: boolean; status?: number; body?: Record<string, unknown>; error?: string }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'apex' },
      body: form,
      signal: ac.signal,
    });
    const text = await res.text();
    let body: Record<string, unknown> | undefined;
    try { body = JSON.parse(text) as Record<string, unknown>; } catch { body = undefined; }
    if (!body) return { ok: false, status: res.status, error: `GitHub returned a non-JSON response (HTTP ${res.status})` };
    return { ok: res.ok, status: res.status, body };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: /abort/i.test(msg) ? 'timed out reaching github.com' : msg };
  } finally {
    clearTimeout(timer);
  }
}

                                                                                 
export async function startGithubDeviceFlow(): Promise<{ ok: boolean; deviceCode?: string; userCode?: string; verificationUri?: string; interval?: number; expiresIn?: number; error?: string }> {
  if (!githubOAuthConfigured()) return { ok: false, error: 'GitHub OAuth app is not configured' };
  const form = `client_id=${encodeURIComponent(GITHUB_OAUTH_CLIENT_ID)}&scope=${encodeURIComponent(GITHUB_DEVICE_SCOPES)}`;
  const r = await postGithubForm('https://github.com/login/device/code', form);
  if (!r.body) return { ok: false, error: r.error || 'could not reach github.com' };
  const b = r.body;
  if (typeof b.error === 'string') {
    return { ok: false, error: (typeof b.error_description === 'string' && b.error_description) || b.error };
  }
  if (!r.ok || typeof b.device_code !== 'string' || typeof b.user_code !== 'string' || typeof b.verification_uri !== 'string') {
    return { ok: false, error: `unexpected device-code response (HTTP ${r.status ?? '?'})` };
  }
  return {
    ok: true,
    deviceCode: b.device_code,
    userCode: b.user_code,
    verificationUri: b.verification_uri,
    interval: typeof b.interval === 'number' && b.interval > 0 ? b.interval : 5,
    expiresIn: typeof b.expires_in === 'number' && b.expires_in > 0 ? b.expires_in : 900,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

   
                                                                          
                                                                             
                                    
   
export async function pollGithubDeviceToken(
  deviceCode: string,
  intervalSec: number,
  expiresInSec: number,
  isCancelled: () => boolean,
): Promise<{ ok: boolean; login?: string; error?: string }> {
  if (!deviceCode) return { ok: false, error: 'missing device code' };
  let interval = Math.max(1, Math.floor(intervalSec) || 5);
  const deadline = Date.now() + Math.max(30, Math.floor(expiresInSec) || 900) * 1000;
  const form = () =>
    `client_id=${encodeURIComponent(GITHUB_OAUTH_CLIENT_ID)}&device_code=${encodeURIComponent(deviceCode)}` +
    `&grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:device_code')}`;
  for (;;) {
                                                                       
    for (let waited = 0; waited < interval; waited++) {
      if (isCancelled()) return { ok: false, error: 'cancelled' };
      await sleep(1000);
    }
    if (isCancelled()) return { ok: false, error: 'cancelled' };
    if (Date.now() >= deadline) return { ok: false, error: 'expired_token' };
    const r = await postGithubForm('https://github.com/login/oauth/access_token', form());
    if (!r.body) continue;                                                                      
    const b = r.body;
    if (typeof b.access_token === 'string' && b.access_token) {
      const added = await addGithubAccount(b.access_token);
      return added.ok ? { ok: true, login: added.login } : { ok: false, error: added.error };
    }
    const err = typeof b.error === 'string' ? b.error : '';
    if (err === 'authorization_pending') continue;
    if (err === 'slow_down') { interval += 5; continue; }
    if (err === 'expired_token' || err === 'access_denied') return { ok: false, error: err };
    if (err) return { ok: false, error: (typeof b.error_description === 'string' && b.error_description) || err };
                                                                                  
  }
}

export function githubAgentEnv(): Record<string, string> {
  const token = getActiveGithubToken();
  if (!token) return {};
  return {
    GITHUB_TOKEN: token,
    GH_TOKEN: token,
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_1: "!f() { test \"$1\" = get && printf 'username=x-access-token\\npassword=%s\\n' \"$GITHUB_TOKEN\"; }; f",
  };
}
