                                                                                   
  
                                                                              
                                                                              
                                                                              
                                                                               
                                                                           
                                                                               
                                                                              
                                                                       
  
                                                                             
                                                         
  
                                                                              
                                                                              

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { atomicReplaceFileSync } from './durableFs.js';

                                                
export function xaiAuthFilePath(): string {
  return path.join(os.homedir(), '.grok', 'auth.json');
}

                                                           
const XAI_TOKEN_URL = 'https://auth.x.ai/oauth2/token';

                                                                                
const EXPIRY_SKEW_MS = 90_000;
let refreshInFlight: Promise<string> | null = null;

                                                                           
interface XaiCredential {
                                   
  key: string;
  refresh_token?: string;
  oidc_issuer?: string;
  oidc_client_id?: string;
                                                                                     
  expires_at?: number | string;
  [k: string]: unknown;
}

                                                                           
function readAuthFile(): Record<string, unknown> | null {
  const file = xaiAuthFilePath();
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;                                                                  
  }
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

   
                                                                                
                                                                                  
                                                                                 
                                                                             
   
function findXaiEntry(
  store: Record<string, unknown>,
): { mapKey: string; cred: XaiCredential } | null {
  for (const [mapKey, value] of Object.entries(store)) {
    if (value && typeof value === 'object') {
      const v = value as Record<string, unknown>;
      if (typeof v.key === 'string' && v.key.length > 0) {
        return { mapKey, cred: v as XaiCredential };
      }
    }
  }
  return null;
}

   
                                                                                  
                                                                                 
                                           
   
export function hasXaiAuth(): boolean {
  const store = readAuthFile();
  if (!store) return false;
  return !!findXaiEntry(store);
}

   
                                                                                
                                                                               
   

function parseExpiryMs(v: unknown): number | null {
  if (typeof v === 'number' && isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === 'string' && v.length > 0) {
    const t = Date.parse(v);
    return isFinite(t) ? t : null;
  }
  return null;
}

                                                                                
function needsRefresh(cred: XaiCredential): boolean {
  const expiryMs = parseExpiryMs(cred.expires_at);
  if (expiryMs == null) {
                                                                               
                                                                                 
                                                                                    
    return false;
  }
  return Date.now() >= expiryMs - EXPIRY_SKEW_MS;
}

   
                                                                            
                                                                              
                                                                           
                                                            
   
async function refreshXaiToken(
  mapKey: string,
  cred: XaiCredential,
): Promise<string> {
  const refreshToken = cred.refresh_token;
  const clientId = cred.oidc_client_id;
  if (!refreshToken) {
    throw new Error('Grok token expired and no refresh_token is stored — sign in to Grok (xAI) again.');
  }
  if (!clientId) {
    throw new Error('Grok credential is missing oidc_client_id — cannot refresh; sign in to Grok (xAI) again.');
  }

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
  }).toString();

  let res: Response;
  try {
    res = await fetch(XAI_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (e) {
    throw new Error(`Grok token refresh network error: ${e instanceof Error ? e.message : String(e)}`);
  }

  const text = await res.text().catch(() => '');
  if (!res.ok) {
    throw new Error(`Grok token refresh failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  let json: {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    [k: string]: unknown;
  };
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Grok token refresh returned non-JSON response.');
  }
  const newAccess = json.access_token;
  if (!newAccess || typeof newAccess !== 'string') {
    throw new Error('Grok token refresh response had no access_token.');
  }

                                                                              
                                                                                   
  const current = readAuthFile();
  const currentValue = current?.[mapKey];
  if (!current || !currentValue || typeof currentValue !== 'object') {
    throw new Error('Grok credential changed during refresh; retry or sign in again.');
  }
  const currentCred = currentValue as XaiCredential;
  const refreshTokenMatches = currentCred.refresh_token === refreshToken;
  const accessKeyMatches = currentCred.key === cred.key;
  if (!refreshTokenMatches || !accessKeyMatches) {
    if (typeof currentCred.key === 'string' && currentCred.key.length > 0) return currentCred.key;
    throw new Error('Grok credential rotated during refresh but has no usable access token.');
  }

  const nextCred: XaiCredential = { ...currentCred, key: newAccess };
  if (typeof json.refresh_token === 'string' && json.refresh_token.length > 0) {
    nextCred.refresh_token = json.refresh_token;
  }
  if (typeof json.expires_in === 'number' && isFinite(json.expires_in)) {
                                                                                   
                                                                    
    nextCred.expires_at = new Date(Date.now() + json.expires_in * 1000).toISOString();
  }
  current[mapKey] = nextCred;
  try {
    atomicReplaceFileSync(xaiAuthFilePath(), JSON.stringify(current, null, 2), { mode: 0o600 });
  } catch (e) {
    throw new Error(`Grok refreshed token could not be saved atomically: ${e instanceof Error ? e.message : String(e)}`);
  }
  return newAccess;
}

function startXaiRefresh(
  mapKey: string,
  cred: XaiCredential,
): Promise<string> {
  if (refreshInFlight) return refreshInFlight;
  const run = refreshXaiToken(mapKey, cred);
  refreshInFlight = run;
  void run.then(
    () => { if (refreshInFlight === run) refreshInFlight = null; },
    () => { if (refreshInFlight === run) refreshInFlight = null; },
  );
  return run;
}

   
                                                                               
                                                                               
                                                               
   
export async function getXaiAccessToken(): Promise<string> {
  if (refreshInFlight) return refreshInFlight;
  const store = readAuthFile();
  if (!store) {
    throw new Error(
      `Grok not signed in — no credential at ${xaiAuthFilePath()}. Sign in to Grok (xAI) first (the Grok CLI writes ~/.grok/auth.json).`,
    );
  }
  const found = findXaiEntry(store);
  if (!found) {
    throw new Error(
      `Grok not signed in — no xAI credential found in ${xaiAuthFilePath()}. Sign in to Grok (xAI) first.`,
    );
  }
  const { mapKey, cred } = found;
  if (needsRefresh(cred)) {
    return startXaiRefresh(mapKey, cred);
  }
  return cred.key;
}

   
                                                                                 
                                                                            
                                                                                 
   
export async function forceRefreshXaiToken(): Promise<string> {
  if (refreshInFlight) return refreshInFlight;
  const store = readAuthFile();
  if (!store) {
    throw new Error(
      `Grok not signed in — no credential at ${xaiAuthFilePath()}. Sign in to Grok (xAI) first.`,
    );
  }
  const found = findXaiEntry(store);
  if (!found) {
    throw new Error(
      `Grok not signed in — no xAI credential found in ${xaiAuthFilePath()}. Sign in to Grok (xAI) first.`,
    );
  }
  return startXaiRefresh(found.mapKey, found.cred);
}
