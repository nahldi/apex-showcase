import dns from 'node:dns/promises';
import net from 'node:net';
import { Agent as UndiciAgent } from 'undici';

export type SafeHttpBody = string | Uint8Array | URLSearchParams;

export interface SafeHttpCookieJar {
                                                                                    
  getCookieHeader(url: string): Promise<string | undefined>;
                                                                                     
  storeSetCookieHeaders(url: string, setCookieHeaders: readonly string[]): Promise<void>;
}

export type SafeHttpCookiePolicy =
  | { mode: 'omit' }
  | { mode: 'explicit' }
                                                                              
  | { mode: 'jar'; jar: SafeHttpCookieJar };

export interface SafeHttpRequestOptions {
  url: string;
  method?: string;
  headers?: HeadersInit;
  body?: SafeHttpBody;
  followRedirects?: boolean;
  maxRedirects?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  allowPrivate?: boolean;
  maxRequestBodyBytes?: number;
  cookiePolicy?: SafeHttpCookiePolicy;
}

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeHttpHop {
  url: string;
  status: number;
  address: string;
  family: 4 | 6;
}

export interface SafeHttpResponseHandle {
  response: Response;
  url: string;
  redirects: string[];
  hops: SafeHttpHop[];
  pinnedAddress: PinnedAddress;
                                                                                 
  dispose(): Promise<void>;
}

type LookupAll = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<Array<{ address: string; family: number }>>;

interface ManagedDispatcher {
  dispatcher: unknown;
  close(): Promise<void>;
  destroy(error?: Error): Promise<void>;
}

interface AgentContext {
  url: URL;
  hostname: string;
  servername?: string;
  pinnedAddress: PinnedAddress;
  lookup: net.LookupFunction;
}

export interface SafeHttpRuntime {
  lookupAll: LookupAll;
  fetch: (
    input: string,
    init: RequestInit & { dispatcher: unknown },
  ) => Promise<Response>;
  createAgent(context: AgentContext): ManagedDispatcher;
}

export class SafeHttpPolicyError extends Error {
  readonly code:
    | 'ABORTED'
    | 'COOKIE_POLICY'
    | 'DNS_FAILURE'
    | 'DNS_PRIVATE'
    | 'HEADER_REJECTED'
    | 'INVALID_BODY'
    | 'INVALID_METHOD'
    | 'INVALID_URL'
    | 'REDIRECT_LIMIT';

  constructor(code: SafeHttpPolicyError['code'], message: string) {
    super(message);
    this.name = 'SafeHttpPolicyError';
    this.code = code;
  }
}

const PRIVATE_ADDRESS_BLOCKLIST = new net.BlockList();

                                                                          
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('0.0.0.0', 8, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('100.64.0.0', 10, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('127.0.0.0', 8, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('169.254.0.0', 16, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('192.0.0.0', 24, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('192.0.2.0', 24, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('198.18.0.0', 15, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('198.51.100.0', 24, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('203.0.113.0', 24, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('224.0.0.0', 4, 'ipv4');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('240.0.0.0', 4, 'ipv4');

                                                                        
                                                                               
                                                                              
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('::', 96, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addAddress('::1', 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('64:ff9b::', 96, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('64:ff9b:1::', 48, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('100::', 64, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('fc00::', 7, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('fe80::', 10, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('fec0::', 10, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('2001:2::', 48, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('2001:10::', 28, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('2001:20::', 28, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('2001:db8::', 32, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('2002::', 16, 'ipv6');
PRIVATE_ADDRESS_BLOCKLIST.addSubnet('ff00::', 8, 'ipv6');

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const BODY_HEADER_NAMES = ['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type'];
const CROSS_ORIGIN_SECRET_HEADERS = ['authorization', 'cookie', 'proxy-authorization'];
const FORBIDDEN_CALLER_HEADERS = new Set(['connection', 'content-length', 'host', 'proxy-connection', 'transfer-encoding', 'upgrade']);
const METHOD_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const FETCH_FORBIDDEN_METHODS = new Set(['CONNECT', 'TRACE', 'TRACK']);
const DEFAULT_MAX_REQUEST_BODY_BYTES = 2_000_000;
const MAX_REDIRECTS_HARD_CAP = 20;
const MAX_TIMEOUT_MS = 120_000;

export function normalizeSafeHostname(raw: string): string {
  const trimmed = String(raw || '').trim().toLowerCase();
  const unbracketed = trimmed.startsWith('[') && trimmed.endsWith(']')
    ? trimmed.slice(1, -1)
    : trimmed;
  const zone = unbracketed.indexOf('%');
  return zone === -1 ? unbracketed : unbracketed.slice(0, zone);
}

export function isPrivateIpAddress(raw: string): boolean {
  const address = normalizeSafeHostname(raw);
  const family = net.isIP(address);
  if (family === 4) return PRIVATE_ADDRESS_BLOCKLIST.check(address, 'ipv4');
  if (family === 6) return PRIVATE_ADDRESS_BLOCKLIST.check(address, 'ipv6');
  return true;
}

export function isPrivateHostnameLiteral(raw: string): boolean {
  const hostname = normalizeSafeHostname(raw);
  if (!hostname) return true;
  if (
    hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
  ) return true;
  return net.isIP(hostname) !== 0 && isPrivateIpAddress(hostname);
}

function parseSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeHttpPolicyError('INVALID_URL', 'request URL is invalid');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new SafeHttpPolicyError('INVALID_URL', `request scheme "${url.protocol.replace(':', '')}" is not allowed`);
  }
  if (url.username || url.password) {
    throw new SafeHttpPolicyError('INVALID_URL', 'request URL must not contain embedded credentials');
  }
  if (!normalizeSafeHostname(url.hostname)) {
    throw new SafeHttpPolicyError('INVALID_URL', 'request URL has no hostname');
  }
  return url;
}

function normalizedPinnedAddress(raw: string, reportedFamily?: number): PinnedAddress {
  const address = normalizeSafeHostname(raw);
  const detected = net.isIP(address);
  if (detected !== 4 && detected !== 6) {
    throw new SafeHttpPolicyError('DNS_FAILURE', `DNS returned an invalid address: ${String(raw).slice(0, 120)}`);
  }
  if (reportedFamily != null && reportedFamily !== detected) {
    throw new SafeHttpPolicyError('DNS_FAILURE', `DNS returned a mismatched address family for ${address}`);
  }
  return { address, family: detected };
}

function abortError(signal: AbortSignal): SafeHttpPolicyError {
  const reason = signal.reason;
  const detail = reason instanceof Error && reason.message ? `: ${reason.message}` : '';
  return new SafeHttpPolicyError('ABORTED', `request aborted${detail}`);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

async function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export async function resolvePinnedAddress(
  rawUrl: string | URL,
  allowPrivate = false,
  lookupAll: LookupAll = (hostname, options) => dns.lookup(hostname, options),
  signal?: AbortSignal,
): Promise<{ url: URL; hostname: string; pinnedAddress: PinnedAddress }> {
  const url = rawUrl instanceof URL ? parseSafeUrl(rawUrl.toString()) : parseSafeUrl(rawUrl);
  const hostname = normalizeSafeHostname(url.hostname);

  if (!allowPrivate && isPrivateHostnameLiteral(hostname)) {
    throw new SafeHttpPolicyError('DNS_PRIVATE', `refusing private, loopback, or metadata hostname: ${hostname}`);
  }

  const literalFamily = net.isIP(hostname);
  if (literalFamily === 4 || literalFamily === 6) {
    const pinnedAddress = normalizedPinnedAddress(hostname, literalFamily);
    return { url, hostname, pinnedAddress };
  }

  let answers: Array<{ address: string; family: number }>;
  try {
    answers = await raceWithSignal(lookupAll(hostname, { all: true, verbatim: true }), signal);
  } catch (error) {
    if (error instanceof SafeHttpPolicyError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new SafeHttpPolicyError('DNS_FAILURE', `DNS lookup failed for ${hostname}: ${message}`);
  }
  throwIfAborted(signal);
  if (!answers.length) {
    throw new SafeHttpPolicyError('DNS_FAILURE', `DNS lookup returned no addresses for ${hostname}`);
  }

  const validated = answers.map((answer) => normalizedPinnedAddress(answer.address, answer.family));
  if (!allowPrivate) {
    const privateAnswer = validated.find((answer) => isPrivateIpAddress(answer.address));
    if (privateAnswer) {
      throw new SafeHttpPolicyError(
        'DNS_PRIVATE',
        `refusing ${hostname}: DNS answer includes private, loopback, or metadata address ${privateAnswer.address}`,
      );
    }
  }

                                                                                   
                                                                          
  return { url, hostname, pinnedAddress: validated[0] };
}

export function createPinnedLookup(pinnedAddress: PinnedAddress): net.LookupFunction {
  const immutable = Object.freeze({ ...pinnedAddress });
  return (_hostname, options, callback) => {
    const wantsAll = typeof options === 'object' && options != null && options.all === true;
    if (wantsAll) {
      callback(null, [{ address: immutable.address, family: immutable.family }]);
      return;
    }
    callback(null, immutable.address, immutable.family);
  };
}

function createDefaultManagedAgent(context: AgentContext): ManagedDispatcher {
  const connect: Record<string, unknown> = { lookup: context.lookup };
  if (context.url.protocol === 'https:' && context.servername) connect.servername = context.servername;
  const agent = new UndiciAgent({ connect });
  return {
    dispatcher: agent,
    close: () => agent.close(),
    destroy: (error?: Error) => agent.destroy(error ?? null),
  };
}

const DEFAULT_RUNTIME: SafeHttpRuntime = {
  lookupAll: (hostname, options) => dns.lookup(hostname, options),
  fetch: (input, init) => fetch(input, init),
  createAgent: createDefaultManagedAgent,
};

function normalizeMethod(raw: string | undefined): string {
  const method = String(raw || 'GET').toUpperCase();
  if (!METHOD_TOKEN.test(method) || FETCH_FORBIDDEN_METHODS.has(method)) {
    throw new SafeHttpPolicyError('INVALID_METHOD', `request method "${method.slice(0, 40)}" is not allowed`);
  }
  return method;
}

function normalizeRequestHeaders(input?: HeadersInit): Headers {
  let headers: Headers;
  try {
    headers = new Headers(input);
  } catch (error) {
    throw new SafeHttpPolicyError(
      'HEADER_REJECTED',
      `request headers are invalid: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  for (const name of headers.keys()) {
    if (FORBIDDEN_CALLER_HEADERS.has(name.toLowerCase())) {
      throw new SafeHttpPolicyError('HEADER_REJECTED', `caller header "${name}" is not allowed`);
    }
  }
  return headers;
}

function bodyBytes(body: SafeHttpBody | undefined): number {
  if (body == null) return 0;
  if (typeof body === 'string') return Buffer.byteLength(body);
  if (body instanceof URLSearchParams) return Buffer.byteLength(body.toString());
  return body.byteLength;
}

function normalizeBodyAndHeaders(
  body: SafeHttpBody | undefined,
  headers: Headers,
  maxRequestBodyBytes: number,
): BodyInit | undefined {
  if (body == null) return undefined;
  const size = bodyBytes(body);
  if (size > maxRequestBodyBytes) {
    throw new SafeHttpPolicyError('INVALID_BODY', `request body exceeds ${maxRequestBodyBytes} bytes`);
  }
  if (body instanceof URLSearchParams) {
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8');
    }
    return body.toString();
  }
  if (typeof body === 'string') return body;
  return body.slice();
}

function rewriteForRedirect(status: number, method: string, headers: Headers): { method: string; dropBody: boolean } {
  const switchToGet = status === 303 && method !== 'HEAD'
    || (status === 301 || status === 302) && method === 'POST';
  if (!switchToGet) return { method, dropBody: false };
  for (const name of BODY_HEADER_NAMES) headers.delete(name);
  return { method: 'GET', dropBody: true };
}

function responseSetCookieHeaders(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

async function cancelResponseBody(response: Response): Promise<void> {
  if (!response.body || response.bodyUsed) return;
  try { await response.body.cancel(); } catch {}
}

async function closeDispatcher(dispatcher: ManagedDispatcher): Promise<void> {
  try {
    await dispatcher.close();
  } catch {
    try { await dispatcher.destroy(); } catch {}
  }
}

async function destroyDispatcher(dispatcher: ManagedDispatcher, error?: Error): Promise<void> {
  try { await dispatcher.destroy(error); } catch {}
}

function makeCombinedSignal(external: AbortSignal | undefined, timeoutMs: number | undefined): {
  signal?: AbortSignal;
  cleanup(): void;
} {
  if (!external && timeoutMs == null) return { signal: undefined, cleanup: () => {} };
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onExternalAbort = () => controller.abort(external?.reason);
  if (external) {
    if (external.aborted) controller.abort(external.reason);
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }
  if (timeoutMs != null) {
    timer = setTimeout(() => controller.abort(new Error(`timeout after ${timeoutMs}ms`)), timeoutMs);
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function clampedInteger(raw: number | undefined, fallback: number, min: number, max: number): number {
  const value = raw == null || !Number.isFinite(raw) ? fallback : Math.trunc(raw);
  return Math.min(max, Math.max(min, value));
}

export function createSafeHttpClient(overrides: Partial<SafeHttpRuntime> = {}): {
  request(options: SafeHttpRequestOptions): Promise<SafeHttpResponseHandle>;
} {
  const runtime: SafeHttpRuntime = { ...DEFAULT_RUNTIME, ...overrides };

  return {
    async request(options: SafeHttpRequestOptions): Promise<SafeHttpResponseHandle> {
      let currentUrl = parseSafeUrl(options.url);
      let method = normalizeMethod(options.method);
      const headers = normalizeRequestHeaders(options.headers);
      const cookiePolicy = options.cookiePolicy ?? { mode: 'omit' as const };
      if (cookiePolicy.mode === 'omit' && headers.has('cookie')) {
        throw new SafeHttpPolicyError('COOKIE_POLICY', 'Cookie header requires an explicit cookie policy');
      }
      if (cookiePolicy.mode === 'jar' && headers.has('cookie')) {
        throw new SafeHttpPolicyError('COOKIE_POLICY', 'Cookie header must come from the configured cookie jar');
      }

      const maxBodyBytes = clampedInteger(
        options.maxRequestBodyBytes,
        DEFAULT_MAX_REQUEST_BODY_BYTES,
        0,
        64 * 1024 * 1024,
      );
      let body = normalizeBodyAndHeaders(options.body, headers, maxBodyBytes);
      if ((method === 'GET' || method === 'HEAD') && body != null) {
        throw new SafeHttpPolicyError('INVALID_BODY', `${method} requests must not carry a body`);
      }

      const maxRedirects = clampedInteger(options.maxRedirects, 5, 0, MAX_REDIRECTS_HARD_CAP);
      const timeoutMs = options.timeoutMs == null
        ? undefined
        : clampedInteger(options.timeoutMs, 30_000, 1, MAX_TIMEOUT_MS);
      const combined = makeCombinedSignal(options.signal, timeoutMs);
      const redirects: string[] = [];
      const hops: SafeHttpHop[] = [];
      let previousOrigin: string | undefined;
                                                                             
                                                                               
                                                                 
      let jarRedirectScopeOpen = true;
      let activeDispatcher: ManagedDispatcher | undefined;

      try {
        while (true) {
          throwIfAborted(combined.signal);
          if (previousOrigin && previousOrigin !== currentUrl.origin) {
            for (const name of CROSS_ORIGIN_SECRET_HEADERS) headers.delete(name);
            jarRedirectScopeOpen = false;
          }
          if (cookiePolicy.mode === 'jar') {
            headers.delete('cookie');
            if (jarRedirectScopeOpen) {
              let cookieHeader: string | undefined;
              try {
                cookieHeader = await raceWithSignal(
                  cookiePolicy.jar.getCookieHeader(currentUrl.toString()),
                  combined.signal,
                );
              } catch (error) {
                if (error instanceof SafeHttpPolicyError) throw error;
                throw new SafeHttpPolicyError(
                  'COOKIE_POLICY',
                  `cookie jar read failed: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
              if (cookieHeader) {
                try { headers.set('cookie', cookieHeader); }
                catch (error) {
                  throw new SafeHttpPolicyError(
                    'COOKIE_POLICY',
                    `cookie jar returned an invalid Cookie header: ${error instanceof Error ? error.message : String(error)}`,
                  );
                }
              }
            }
          }

          const target = await resolvePinnedAddress(
            currentUrl,
            options.allowPrivate === true,
            runtime.lookupAll,
            combined.signal,
          );
          const pinnedLookup = createPinnedLookup(target.pinnedAddress);
          const servername = target.url.protocol === 'https:' && net.isIP(target.hostname) === 0
            ? target.hostname
            : undefined;
          activeDispatcher = runtime.createAgent({
            url: target.url,
            hostname: target.hostname,
            servername,
            pinnedAddress: target.pinnedAddress,
            lookup: pinnedLookup,
          });

          let response: Response;
          try {
            response = await runtime.fetch(currentUrl.toString(), {
              method,
              headers,
              body,
              redirect: 'manual',
              signal: combined.signal,
              dispatcher: activeDispatcher.dispatcher,
            });
          } catch (error) {
            await destroyDispatcher(activeDispatcher, error instanceof Error ? error : undefined);
            activeDispatcher = undefined;
            throw error;
          }

          hops.push({
            url: currentUrl.toString(),
            status: response.status,
            address: target.pinnedAddress.address,
            family: target.pinnedAddress.family,
          });

          if (cookiePolicy.mode === 'jar' && jarRedirectScopeOpen) {
            const setCookieHeaders = responseSetCookieHeaders(response);
            if (setCookieHeaders.length) {
              try {
                await raceWithSignal(
                  cookiePolicy.jar.storeSetCookieHeaders(currentUrl.toString(), setCookieHeaders),
                  combined.signal,
                );
              } catch (error) {
                await cancelResponseBody(response);
                await destroyDispatcher(activeDispatcher, error instanceof Error ? error : undefined);
                activeDispatcher = undefined;
                if (error instanceof SafeHttpPolicyError) throw error;
                throw new SafeHttpPolicyError(
                  'COOKIE_POLICY',
                  `cookie jar write failed: ${error instanceof Error ? error.message : String(error)}`,
                );
              }
            }
          }

          const location = response.headers.get('location');
          const isRedirect = !!location && REDIRECT_STATUSES.has(response.status);
          if (!isRedirect || options.followRedirects !== true) {
            const finalDispatcher = activeDispatcher;
            activeDispatcher = undefined;
            let disposed = false;
            return {
              response,
              url: currentUrl.toString(),
              redirects: redirects.slice(),
              hops: hops.slice(),
              pinnedAddress: { ...target.pinnedAddress },
              dispose: async () => {
                if (disposed) return;
                disposed = true;
                combined.cleanup();
                await cancelResponseBody(response);
                await closeDispatcher(finalDispatcher);
              },
            };
          }

          await cancelResponseBody(response);
          await closeDispatcher(activeDispatcher);
          activeDispatcher = undefined;
          if (redirects.length >= maxRedirects) {
            throw new SafeHttpPolicyError('REDIRECT_LIMIT', `redirect limit of ${maxRedirects} exceeded`);
          }

          let nextUrl: URL;
          try {
            nextUrl = parseSafeUrl(new URL(location, currentUrl).toString());
          } catch (error) {
            if (error instanceof SafeHttpPolicyError) throw error;
            throw new SafeHttpPolicyError('INVALID_URL', 'redirect Location is invalid');
          }
          const rewritten = rewriteForRedirect(response.status, method, headers);
          method = rewritten.method;
          if (rewritten.dropBody) body = undefined;
          previousOrigin = currentUrl.origin;
          currentUrl = nextUrl;
          redirects.push(currentUrl.toString());
        }
      } catch (error) {
        combined.cleanup();
        if (activeDispatcher) await destroyDispatcher(activeDispatcher, error instanceof Error ? error : undefined);
        throw error;
      }
    },
  };
}

export const safeHttpClient = createSafeHttpClient();

export async function readResponseBytesCapped(
  response: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const cap = Math.max(0, Math.trunc(maxBytes));
  if (!response.body) return { bytes: new Uint8Array(), truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const room = cap - total;
      if (room > 0) {
        const part = value.byteLength <= room ? value : value.subarray(0, room);
        chunks.push(part.slice());
        total += part.byteLength;
      }
      if (value.byteLength > room) {
        truncated = true;
        try { await reader.cancel(); } catch {}
        break;
      }
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes, truncated };
}
