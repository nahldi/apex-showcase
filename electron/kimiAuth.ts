                                                                     
  
                                                                           
                                                                           
                                                                              
                                                            

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KIMI_PROTOCOL_VERSION = '1.49.0';
const MIN_USABLE_TOKEN_SECONDS = 30;

interface KimiCredential {
  access_token?: unknown;
  expires_at?: unknown;
}

export interface KimiCliRequestCredential {
  token: string;
  headers: Record<string, string>;
}

                                                               
export function kimiCredentialsDir(): string {
  return path.join(os.homedir(), '.kimi', 'credentials');
}

function credentialFile(): string {
  return path.join(kimiCredentialsDir(), 'kimi-code.json');
}

function deviceIdFile(): string {
  return path.join(os.homedir(), '.kimi', 'device_id');
}

function asciiHeaderValue(value: string, fallback = 'unknown'): string {
  const normalized = String(value || '').trim();
  if (!normalized) return fallback;
  const ascii = normalized.replace(/[^\x20-\x7e]/g, '').trim();
  return ascii || fallback;
}

function windowsMachine(): string {
  return String(process.env.PROCESSOR_ARCHITECTURE || process.arch || '').trim();
}

function deviceModel(): string {
  const arch = process.platform === 'win32' ? windowsMachine() : os.arch();
  if (process.platform === 'win32') {
    const build = Number(os.release().split('.')[2] || 0);
    const release = build >= 22000 ? '11' : '10';
    return `Windows ${release}${arch ? ` ${arch}` : ''}`;
  }
  if (process.platform === 'darwin') return `macOS ${os.release()}${arch ? ` ${arch}` : ''}`;
  return `${os.type()} ${os.release()}${arch ? ` ${arch}` : ''}`;
}

function cliRequestHeaders(deviceId: string): Record<string, string> {
  return {
    'User-Agent': `KimiCLI/${KIMI_PROTOCOL_VERSION}`,
    'X-Msh-Platform': 'kimi_cli',
    'X-Msh-Version': KIMI_PROTOCOL_VERSION,
    'X-Msh-Device-Name': asciiHeaderValue(os.hostname()),
    'X-Msh-Device-Model': asciiHeaderValue(deviceModel()),
    'X-Msh-Os-Version': asciiHeaderValue(os.version()),
    'X-Msh-Device-Id': asciiHeaderValue(deviceId),
  };
}

   
                                                                              
                                                                             
   
export function parseKimiCliRequestCredential(
  raw: string,
  deviceId: string,
  nowSeconds = Date.now() / 1000,
): KimiCliRequestCredential | null {
  try {
    const parsed = JSON.parse(raw) as KimiCredential;
    const token = typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
    const expiresAt = Number(parsed.expires_at);
    const normalizedDeviceId = deviceId.trim();
    if (!token || !normalizedDeviceId) return null;
    if (!Number.isFinite(expiresAt) || expiresAt <= nowSeconds + MIN_USABLE_TOKEN_SECONDS) return null;
    return { token, headers: cliRequestHeaders(normalizedDeviceId) };
  } catch {
    return null;
  }
}

   
                                                                            
                                                                                
                                           
   
export function getKimiCliRequestCredential(nowSeconds = Date.now() / 1000): KimiCliRequestCredential | null {
  try {
    return parseKimiCliRequestCredential(
      fs.readFileSync(credentialFile(), 'utf8'),
      fs.readFileSync(deviceIdFile(), 'utf8'),
      nowSeconds,
    );
  } catch {
    return null;
  }
}

                                                                              
export function hasKimiAuth(): boolean {
  return getKimiCliRequestCredential() !== null;
}

                                                                          
export function getKimiAccessToken(): string | null {
  return getKimiCliRequestCredential()?.token ?? null;
}

   
                                                                           
                                                                  
   
export function forceRefreshKimiToken(): string | null {
  return getKimiAccessToken();
}
