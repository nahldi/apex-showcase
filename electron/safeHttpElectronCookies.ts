import type { SafeHttpCookieJar } from './ssrfSafeHttp';

type ElectronSameSite = 'unspecified' | 'no_restriction' | 'lax' | 'strict';

export interface SafeHttpElectronCookie {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expirationDate?: number;
  sameSite?: ElectronSameSite;
                                                                          
  partitioned?: boolean;
  partitionKey?: unknown;
}

export interface SafeHttpElectronCookieSetDetails {
  url: string;
  name: string;
  value: string;
  domain?: string;
  path?: string;
  secure?: boolean;
  httpOnly?: boolean;
  expirationDate?: number;
  sameSite?: ElectronSameSite;
}

                                                                    
export interface SafeHttpElectronCookieStore {
  get(filter: { url: string }): Promise<readonly SafeHttpElectronCookie[]>;
  set(details: SafeHttpElectronCookieSetDetails): Promise<void>;
  flushStore(): Promise<void>;
}

export interface SafeHttpElectronCookieJarOptions {
                                                                                   
  now?: () => number;
                                                                                       
  onDiagnostic?: (diagnostic: SafeHttpElectronCookieDiagnostic) => void;
}

export type SafeHttpElectronCookieDiagnostic =
  | { kind: 'set-failed'; headerNumber: number }
  | { kind: 'flush-failed' };

interface ParsedSetCookie {
  details: SafeHttpElectronCookieSetDetails;
  sourceIndex: number;
}

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const COOKIE_OCTETS = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;
const MAX_SET_COOKIE_BYTES = 64 * 1024;
const MAX_COOKIE_EXPIRATION_SECONDS = 8_640_000_000_000;
const COOKIE_DATE_DELIMITERS = /[\x09\x20-\x2F\x3B-\x40\x5B-\x60\x7B-\x7E]+/;
const COOKIE_MONTHS: Readonly<Record<string, number>> = Object.freeze({
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
});

function cookieError(message: string): Error {
  return new Error(`safe HTTP cookie jar: ${message}`);
}

function parseCookieUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw cookieError('URL is invalid');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.hostname || url.username || url.password) {
    throw cookieError('URL is not an eligible HTTP origin');
  }
  url.hash = '';
  return url;
}

function validCookieValue(value: string): boolean {
  if (value.startsWith('"') || value.endsWith('"')) {
    return value.length >= 2
      && value.startsWith('"')
      && value.endsWith('"')
      && COOKIE_OCTETS.test(value.slice(1, -1));
  }
  return COOKIE_OCTETS.test(value);
}

function defaultCookiePath(url: URL): string {
  const requestPath = url.pathname;
  if (!requestPath || !requestPath.startsWith('/')) return '/';
  const finalSlash = requestPath.lastIndexOf('/');
  return finalSlash <= 0 ? '/' : requestPath.slice(0, finalSlash);
}

function expiredTimestamp(nowMs: number): number {
  return Math.max(1, Math.floor(nowMs / 1_000) - 1);
}

function parseMaxAge(raw: string, nowMs: number): number | undefined {
                                                                     
                                                         
  if (!/^-?\d+$/.test(raw)) return undefined;
  const negative = raw.startsWith('-');
  const significant = raw.slice(negative ? 1 : 0).replace(/^0+/, '') || '0';
  if (negative || significant === '0') return expiredTimestamp(nowMs);
  const maximumText = String(MAX_COOKIE_EXPIRATION_SECONDS);
  if (significant.length > maximumText.length) return MAX_COOKIE_EXPIRATION_SECONDS;
  const secondsBig = BigInt(significant);
  const nowSeconds = BigInt(Math.floor(nowMs / 1_000));
  const maximum = BigInt(MAX_COOKIE_EXPIRATION_SECONDS);
  if (secondsBig >= maximum - nowSeconds) return MAX_COOKIE_EXPIRATION_SECONDS;
  return Number(nowSeconds + secondsBig);
}

                                                 
function parseCookieDateSeconds(raw: string): number | undefined {
  const tokens = raw.split(COOKIE_DATE_DELIMITERS).filter(Boolean);
  let hour: number | undefined;
  let minute: number | undefined;
  let second: number | undefined;
  let day: number | undefined;
  let month: number | undefined;
  let year: number | undefined;

  for (const token of tokens) {
    if (hour === undefined) {
      const match = /^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\D.*)?$/.exec(token);
      if (match) {
        hour = Number(match[1]);
        minute = Number(match[2]);
        second = Number(match[3]);
        continue;
      }
    }
    if (day === undefined) {
      const match = /^(\d{1,2})(?:\D.*)?$/.exec(token);
      if (match) {
        day = Number(match[1]);
        continue;
      }
    }
    if (month === undefined) {
      const monthKey = token.slice(0, 3).toLowerCase();
      if (Object.hasOwn(COOKIE_MONTHS, monthKey)) {
        month = COOKIE_MONTHS[monthKey];
        continue;
      }
    }
    if (year === undefined) {
      const match = /^(\d{2,4})(?:\D.*)?$/.exec(token);
      if (match) year = Number(match[1]);
    }
  }

  if (
    hour === undefined
    || minute === undefined
    || second === undefined
    || day === undefined
    || month === undefined
    || year === undefined
  ) return undefined;
  if (year >= 70 && year <= 99) year += 1_900;
  else if (year <= 69) year += 2_000;
  if (year < 1_601 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return undefined;

  const milliseconds = Date.UTC(year, month, day, hour, minute, second);
  if (!Number.isFinite(milliseconds)) return undefined;
  const parsed = new Date(milliseconds);
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month
    || parsed.getUTCDate() !== day
    || parsed.getUTCHours() !== hour
    || parsed.getUTCMinutes() !== minute
    || parsed.getUTCSeconds() !== second
  ) return undefined;
  return milliseconds / 1_000;
}

function parseExpires(raw: string, nowMs: number): number | undefined {
  const parsed = parseCookieDateSeconds(raw);
  if (parsed === undefined) return undefined;
  const clipped = Math.min(MAX_COOKIE_EXPIRATION_SECONDS, Math.max(1, parsed));
  return clipped <= nowMs / 1_000 ? expiredTimestamp(nowMs) : clipped;
}

function parseSetCookie(
  responseUrl: URL,
  raw: string,
  sourceIndex: number,
  nowMs: number,
): ParsedSetCookie | null {
  if (typeof raw !== 'string' || raw.length === 0 || Buffer.byteLength(raw) > MAX_SET_COOKIE_BYTES) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} is empty or oversized`);
  }
  if (/[\u0000-\u0008\u000A-\u001F\u007F]/.test(raw)) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} contains control characters`);
  }

  const segments = raw.split(';');
  const pair = segments.shift()?.trim() ?? '';
  const separator = pair.indexOf('=');
  if (separator <= 0) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} has no valid cookie pair`);
  }
  const name = pair.slice(0, separator).trim();
  const value = pair.slice(separator + 1).trim();
  if (!TOKEN.test(name) || !validCookieValue(value)) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} has a malformed cookie pair`);
  }

                                                                           
                                                                           
  const unsupportedIsolation = segments.some((segment) => {
    const attribute = segment.trim();
    const equals = attribute.indexOf('=');
    const attributeName = (equals === -1 ? attribute : attribute.slice(0, equals)).trim();
    const key = attributeName.toLowerCase();
    return TOKEN.test(attributeName) && (key === 'partitioned' || key === 'sameparty');
  });
  if (unsupportedIsolation) return null;

  const seen = new Set<string>();
  let domain: string | undefined;
  let pathAttribute: string | undefined;
  let secure = false;
  let httpOnly = false;
  let sameSite: ElectronSameSite = 'unspecified';
  let maxAge: string | undefined;
  let expires: string | undefined;

  for (const segment of segments) {
    const attribute = segment.trim();
    if (!attribute) continue;
    const equals = attribute.indexOf('=');
    const attributeName = (equals === -1 ? attribute : attribute.slice(0, equals)).trim();
    const attributeValue = equals === -1 ? undefined : attribute.slice(equals + 1).trim();
    if (!TOKEN.test(attributeName)) {
      throw cookieError(`Set-Cookie header ${sourceIndex + 1} has a malformed attribute`);
    }
    const key = attributeName.toLowerCase();
    if (seen.has(key)) {
      throw cookieError(`Set-Cookie header ${sourceIndex + 1} repeats an attribute`);
    }
    seen.add(key);

    if (key === 'secure') {
      secure = true;
    } else if (key === 'httponly') {
      httpOnly = true;
    } else if (key === 'domain') {
      if (!attributeValue) throw cookieError(`Set-Cookie header ${sourceIndex + 1} has an empty Domain`);
      domain = attributeValue;
    } else if (key === 'path') {
      pathAttribute = attributeValue ?? '';
    } else if (key === 'max-age') {
      maxAge = attributeValue ?? '';
    } else if (key === 'expires') {
      expires = attributeValue ?? '';
    } else if (key === 'samesite') {
      const normalized = attributeValue?.toLowerCase();
      if (normalized === 'none') sameSite = 'no_restriction';
      else if (normalized === 'lax') sameSite = 'lax';
      else if (normalized === 'strict') sameSite = 'strict';
      else if (normalized) sameSite = 'unspecified';
    }
  }

  const path = pathAttribute?.startsWith('/') ? pathAttribute : defaultCookiePath(responseUrl);
  const secureOrigin = responseUrl.protocol === 'https:';
  if (secure && !secureOrigin) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} sets Secure from an insecure origin`);
  }
  if (sameSite === 'no_restriction' && !secure) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} sets SameSite=None without Secure`);
  }
  if (name.startsWith('__Secure-') && (!secure || !secureOrigin)) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} violates the __Secure- prefix`);
  }
  if (
    name.startsWith('__Host-')
    && (!secure || !secureOrigin || domain !== undefined || pathAttribute !== '/' || path !== '/')
  ) {
    throw cookieError(`Set-Cookie header ${sourceIndex + 1} violates the __Host- prefix`);
  }

  const details: SafeHttpElectronCookieSetDetails = {
    url: responseUrl.toString(),
    name,
    value,
    path,
    secure,
    httpOnly,
  };
                                                                              
  if (domain !== undefined) details.domain = domain;
                                                                             
                                                                              
  details.sameSite = sameSite;
  const maxAgeExpiration = maxAge === undefined ? undefined : parseMaxAge(maxAge, nowMs);
  const expiresExpiration = expires === undefined ? undefined : parseExpires(expires, nowMs);
  if (maxAgeExpiration !== undefined) details.expirationDate = maxAgeExpiration;
  else if (expiresExpiration !== undefined) details.expirationDate = expiresExpiration;
  return { details, sourceIndex };
}

   
                                                                            
                                                                           
                                                               
   
export function createSafeHttpElectronCookieJar(
  cookies: SafeHttpElectronCookieStore,
  options: SafeHttpElectronCookieJarOptions = {},
): SafeHttpCookieJar {
  const now = options.now ?? Date.now;
  const report = (diagnostic: SafeHttpElectronCookieDiagnostic): void => {
    try { options.onDiagnostic?.(diagnostic); } catch {}
  };
  return {
    async getCookieHeader(rawUrl: string): Promise<string | undefined> {
      const url = parseCookieUrl(rawUrl).toString();
      let matches: readonly SafeHttpElectronCookie[];
      try {
        matches = await cookies.get({ url });
      } catch {
        throw cookieError('cookie store read failed');
      }
      if (!Array.isArray(matches)) throw cookieError('cookie store returned an invalid result');
      const pairs: string[] = [];
      const ordered = matches.flatMap((cookie, index) => {
        if (!cookie || typeof cookie.name !== 'string' || typeof cookie.value !== 'string') {
          throw cookieError('cookie store returned a malformed cookie');
        }
                                                                                 
                                                                              
                                                     
        if (cookie.partitioned === true || cookie.partitionKey != null) return [];
                                                                                
                                                                                 
        if (!TOKEN.test(cookie.name) || !validCookieValue(cookie.value)) {
          throw cookieError('cookie store returned a cookie unsafe for an HTTP header');
        }
        return [{ cookie, index, pathLength: typeof cookie.path === 'string' ? cookie.path.length : 0 }];
      }).sort((a, b) => b.pathLength - a.pathLength || a.index - b.index);
      for (const { cookie } of ordered) {
        pairs.push(`${cookie.name}=${cookie.value}`);
      }
      return pairs.length ? pairs.join('; ') : undefined;
    },

    async storeSetCookieHeaders(rawUrl: string, setCookieHeaders: readonly string[]): Promise<void> {
      const responseUrl = parseCookieUrl(rawUrl);
      const nowMs = now();
      if (
        !Number.isFinite(nowMs)
        || nowMs < 1_000
        || nowMs > MAX_COOKIE_EXPIRATION_SECONDS * 1_000
      ) throw cookieError('clock returned an invalid timestamp');
      if (!Array.isArray(setCookieHeaders)) throw cookieError('Set-Cookie collection is invalid');

                                                                               
                                                                                          
      const parsed: ParsedSetCookie[] = [];
      for (let index = 0; index < setCookieHeaders.length; index++) {
        const cookie = parseSetCookie(responseUrl, setCookieHeaders[index], index, nowMs);
        if (cookie) parsed.push(cookie);
      }
      if (!parsed.length) return;

      let mutated = false;
      for (const cookie of parsed) {
        try {
          await cookies.set(cookie.details);
          mutated = true;
        } catch {
                                                                             
                                                                                  
          report({ kind: 'set-failed', headerNumber: cookie.sourceIndex + 1 });
        }
      }
      if (mutated) {
        try {
          await cookies.flushStore();
        } catch {
          report({ kind: 'flush-failed' });
        }
      }
    },
  };
}
