import path from 'node:path';

export interface BoundaryResult<T = undefined> {
  ok: boolean;
  value?: T;
  reason?: string;
}

function inside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
}

export function validateRepoStaticLaunch(input: {
  address: unknown;
  root: unknown;
  projectRoot: unknown;
}): BoundaryResult<{ address: '127.0.0.1'; root: string }> {
  if (String(input.address || '') !== '127.0.0.1') return { ok: false, reason: 'loopback_required' };
  const projectRoot = path.resolve(String(input.projectRoot || ''));
  const root = path.resolve(String(input.root || ''));
  const expected = path.join(projectRoot, 'release', 'public-preview');
  if (!inside(projectRoot, root) || root !== expected) return { ok: false, reason: 'public_preview_root_required' };
  return { ok: true, value: { address: '127.0.0.1', root } };
}

function normalizedExtensionId(value: unknown): string {
  const id = String(value || '').trim().toLowerCase();
  return /^[a-p]{32}$/.test(id) ? id : '';
}

function normalizedHttpOrigin(value: unknown): string {
  try {
    const parsed = new URL(String(value || ''));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function cookieMatchesHost(domainValue: unknown, host: string): boolean {
  const domain = String(domainValue || '').trim().toLowerCase().replace(/^\./, '');
  return !!domain && (host === domain || host.endsWith(`.${domain}`));
}

export function validateNativeCookieImport(input: {
  callerOrigin: unknown;
  message: unknown;
  allowedExtensionId: unknown;
  maxBytes: number;
}): BoundaryResult<{ origin: string; cookies: Array<Record<string, unknown>> }> {
  const extensionId = normalizedExtensionId(input.allowedExtensionId);
  const caller = String(input.callerOrigin || '').trim().replace(/\/$/, '').toLowerCase();
  if (!extensionId || caller !== `chrome-extension://${extensionId}`) {
    return { ok: false, reason: 'caller_origin_rejected' };
  }
  if (!input.message || typeof input.message !== 'object' || Array.isArray(input.message)) {
    return { ok: false, reason: 'message_object_required' };
  }
  const message = input.message as Record<string, unknown>;
  const maxBytes = Math.max(1, Math.min(32 * 1024 * 1024, Math.floor(Number(input.maxBytes) || 0)));
  let encodedBytes = 0;
  try { encodedBytes = Buffer.byteLength(JSON.stringify(message), 'utf8'); }
  catch { return { ok: false, reason: 'message_not_serializable' }; }
  if (encodedBytes > maxBytes) return { ok: false, reason: 'message_too_large' };
  const origin = normalizedHttpOrigin(message.origin);
  if (!origin) return { ok: false, reason: 'site_origin_rejected' };
  const host = new URL(origin).hostname.toLowerCase();
  const cookies = Array.isArray(message.cookies) ? message.cookies : [];
  if (cookies.length < 1 || cookies.length > 50_000) return { ok: false, reason: 'cookie_count_rejected' };
  const normalized: Array<Record<string, unknown>> = [];
  for (const raw of cookies) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: 'cookie_shape_rejected' };
    const cookie = raw as Record<string, unknown>;
    const name = String(cookie.name || '');
    const value = String(cookie.value ?? '');
    if (!name || name.length > 4096 || value.length > 1024 * 1024 || !cookieMatchesHost(cookie.domain, host)) {
      return { ok: false, reason: 'cookie_scope_rejected' };
    }
    normalized.push({ ...cookie, name, value, domain: String(cookie.domain || '') });
  }
  return { ok: true, value: { origin, cookies: normalized } };
}
