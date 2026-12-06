import type {
  ManagedLocation,
  ManagedRouteCatalogReceipt,
  ManagedRouteProvider,
  ProviderRouteLease,
} from './managedBrowserRoutes.js';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const APEX_MANAGED_ROUTE_PROVIDER_ID = 'apex-managed' as const;
export const MAX_APEX_ROUTE_GRANT_TTL_MS = 15 * 60_000;
export const MAX_APEX_ROUTE_SERVICE_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_APEX_ROUTE_LOCATIONS = 4_096;
const DEFAULT_CATALOG_MAX_AGE_MS = 15 * 60_000;

export interface ApexRouteServiceResponse {
  ok: boolean;
  status: number;
  body?: {
    getReader(): {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel?(reason?: unknown): Promise<void>;
      releaseLock?(): void;
    };
  } | null;
  text(): Promise<string>;
}

export interface ApexRouteServiceRequestInit {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}

export interface ApexRouteEntitlementEncryption {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

interface EntitlementRecord {
  schemaVersion: 'apex_route_entitlement_v1';
  installationId: string;
  entitlement: string;
  expiresAt: number;
}

interface CatalogEnvelope {
  schemaVersion: 'apex_route_catalog_v1';
  catalogUpdatedAt: number;
  entitlementReceipt: string;
  locations: Array<{
    id: string;
    countryCode: string;
    countryName: string;
    city: string;
    available: boolean;
  }>;
}

interface GrantEnvelope {
  schemaVersion: 'apex_route_grant_v1';
  grantId: string;
  profileId: string;
  providerLocationId: string;
  expiresAt: number;
  gateway: {
    host: string;
    port: number;
    username: string;
    password: string;
  };
}

function boundedText(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`invalid_${name}`);
  const text = value.trim();
  if (!text || text.length > max || /[\u0000-\u001f\u007f]/.test(text)) throw new Error(`invalid_${name}`);
  return text;
}

function serviceBaseUrl(value: string): string {
  const parsed = new URL(value);
  const loopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1';
  if (parsed.protocol !== 'https:' && !(loopback && parsed.protocol === 'http:')) throw new Error('route_service_https_required');
  if (parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('route_service_url_invalid');
  return parsed.href.replace(/\/$/, '');
}

function boundedJson(text: string): unknown {
  if (Buffer.byteLength(text, 'utf8') > MAX_APEX_ROUTE_SERVICE_RESPONSE_BYTES) throw new Error('route_service_response_too_large');
  return JSON.parse(text) as unknown;
}

export async function readApexRouteServiceResponseText(
  response: ApexRouteServiceResponse,
  signal: AbortSignal,
): Promise<string> {
  const reader = response.body?.getReader();
  const abortError = () => new Error('route_service_request_timed_out');
  if (!reader) {
    if (signal.aborted) throw abortError();
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(abortError());
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      const text = await Promise.race([response.text(), aborted]);
      if (Buffer.byteLength(text, 'utf8') > MAX_APEX_ROUTE_SERVICE_RESPONSE_BYTES) {
        throw new Error('route_service_response_too_large');
      }
      return text;
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
  }

  const chunks: Buffer[] = [];
  let total = 0;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      void reader.cancel?.('route_service_request_timed_out').catch(() => undefined);
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  const consume = async (): Promise<string> => {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const value = part.value;
      if (!(value instanceof Uint8Array)) throw new Error('route_service_response_invalid');
      total += value.byteLength;
      if (total > MAX_APEX_ROUTE_SERVICE_RESPONSE_BYTES) {
        await reader.cancel?.('route_service_response_too_large').catch(() => undefined);
        throw new Error('route_service_response_too_large');
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks, total).toString('utf8');
  };
  try {
    if (signal.aborted) {
      await reader.cancel?.('route_service_request_timed_out').catch(() => undefined);
      throw abortError();
    }
    return await Promise.race([consume(), aborted]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
    if (!signal.aborted) reader.releaseLock?.();
  }
}

function writePrivateFile(filePath: string, bytes: Buffer): void {
  const parent = path.dirname(filePath);
  mkdirSync(parent, { recursive: true });
  const temporary = path.join(parent, `${path.basename(filePath)}.${randomUUID()}.tmp`);
  writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
  chmodSync(temporary, 0o600);
  renameSync(temporary, filePath);
  chmodSync(filePath, 0o600);
}

export function createApexRouteEntitlementStore(options: {
  filePath: string;
  baseUrl: string;
  encryption: ApexRouteEntitlementEncryption;
  request(url: string, init: ApexRouteServiceRequestInit): Promise<ApexRouteServiceResponse>;
  appIdentity: { channel: 'prod' | 'dev'; version?: string; buildId?: string };
  now?: () => number;
  timeoutMs?: number;
}) {
  const baseUrl = serviceBaseUrl(options.baseUrl);
  const now = options.now ?? Date.now;
  const timeoutMs = Math.max(1_000, Math.min(30_000, options.timeoutMs ?? 15_000));
  const read = (): EntitlementRecord | null => {
    if (!options.encryption.isEncryptionAvailable() || !existsSync(options.filePath)) return null;
    try {
      const parsed = JSON.parse(options.encryption.decryptString(readFileSync(options.filePath))) as Partial<EntitlementRecord>;
      if (parsed.schemaVersion !== 'apex_route_entitlement_v1') return null;
      const record: EntitlementRecord = {
        schemaVersion: parsed.schemaVersion,
        installationId: boundedText(parsed.installationId, 'installation_id', 160),
        entitlement: boundedText(parsed.entitlement, 'route_entitlement', 8_192),
        expiresAt: Number(parsed.expiresAt),
      };
      if (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= now() + 30_000) return null;
      return record;
    } catch {
      return null;
    }
  };
  const ensure = async (): Promise<string | null> => {
    const existing = read();
    if (existing) return existing.entitlement;
    if (!options.encryption.isEncryptionAvailable()) return null;
    let installationId: string = randomUUID();
    if (existsSync(options.filePath)) {
      try {
        const expired = JSON.parse(options.encryption.decryptString(readFileSync(options.filePath))) as Partial<EntitlementRecord>;
        installationId = boundedText(expired.installationId, 'installation_id', 160);
      } catch {}
    }
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const response = await options.request(`${baseUrl}/v1/device-entitlements`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schemaVersion: 'apex_route_entitlement_request_v1',
          installationId,
          channel: options.appIdentity.channel,
          ...(options.appIdentity.version ? { version: options.appIdentity.version } : {}),
          ...(options.appIdentity.buildId ? { buildId: options.appIdentity.buildId } : {}),
        }),
        signal: abort.signal,
      });
      if (!response.ok) return null;
      const value = boundedJson(await readApexRouteServiceResponseText(response, abort.signal));
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const parsed = value as Partial<EntitlementRecord>;
      const record: EntitlementRecord = {
        schemaVersion: parsed.schemaVersion === 'apex_route_entitlement_v1' ? parsed.schemaVersion : (() => { throw new Error('route_entitlement_invalid'); })(),
        installationId,
        entitlement: boundedText(parsed.entitlement, 'route_entitlement', 8_192),
        expiresAt: Number(parsed.expiresAt),
      };
      if (!Number.isSafeInteger(record.expiresAt) || record.expiresAt <= now() + 60_000) return null;
      writePrivateFile(options.filePath, options.encryption.encryptString(JSON.stringify(record)));
      return record.entitlement;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
  return { load: async () => read()?.entitlement ?? null, ensure };
}

function normalizeCatalog(value: unknown, now: number, maxAgeMs: number): ManagedRouteCatalogReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('route_catalog_invalid');
  const envelope = value as Partial<CatalogEnvelope>;
  if (envelope.schemaVersion !== 'apex_route_catalog_v1' || !Array.isArray(envelope.locations)) throw new Error('route_catalog_invalid');
  if (!Number.isSafeInteger(envelope.catalogUpdatedAt) || envelope.catalogUpdatedAt! > now
    || now - envelope.catalogUpdatedAt! > maxAgeMs) {
    return { state: 'catalog_stale', locations: [], reason: 'catalog_stale' };
  }
  if (envelope.locations.length > MAX_APEX_ROUTE_LOCATIONS) throw new Error('route_catalog_too_large');
  const entitlementReceipt = boundedText(envelope.entitlementReceipt, 'entitlement_receipt', 512);
  const locations: ManagedLocation[] = envelope.locations.map((row) => ({
    providerId: APEX_MANAGED_ROUTE_PROVIDER_ID,
    providerLocationId: boundedText(row.id, 'location_id', 160),
    countryCode: boundedText(row.countryCode, 'country_code', 2).toUpperCase(),
    countryName: boundedText(row.countryName, 'country_name', 160),
    city: boundedText(row.city, 'city', 160),
    available: row.available === true,
    catalogUpdatedAt: envelope.catalogUpdatedAt!,
    entitlementReceipt,
    capabilities: ['city'],
  }));
  return { state: 'ready', locations, catalogUpdatedAt: envelope.catalogUpdatedAt };
}

function normalizeGrant(value: unknown, expected: { profileId: string; providerLocationId: string }, now: number): GrantEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('route_grant_invalid');
  const grant = value as Partial<GrantEnvelope>;
  if (grant.schemaVersion !== 'apex_route_grant_v1' || !grant.gateway || typeof grant.gateway !== 'object') {
    throw new Error('route_grant_invalid');
  }
  const normalized: GrantEnvelope = {
    schemaVersion: grant.schemaVersion,
    grantId: boundedText(grant.grantId, 'grant_id', 160),
    profileId: boundedText(grant.profileId, 'profile_id', 128),
    providerLocationId: boundedText(grant.providerLocationId, 'location_id', 160),
    expiresAt: Number(grant.expiresAt),
    gateway: {
      host: boundedText(grant.gateway.host, 'gateway_host', 253),
      port: Number(grant.gateway.port),
      username: boundedText(grant.gateway.username, 'gateway_username', 512),
      password: boundedText(grant.gateway.password, 'gateway_password', 1_024),
    },
  };
  if (normalized.profileId !== expected.profileId || normalized.providerLocationId !== expected.providerLocationId) {
    throw new Error('route_grant_identity_mismatch');
  }
  const ttl = normalized.expiresAt - now;
  if (!Number.isSafeInteger(normalized.expiresAt) || ttl < 60_000 || ttl > MAX_APEX_ROUTE_GRANT_TTL_MS) {
    throw new Error('route_grant_expiry_invalid');
  }
  if (!Number.isSafeInteger(normalized.gateway.port) || normalized.gateway.port < 1 || normalized.gateway.port > 65_535) {
    throw new Error('route_gateway_port_invalid');
  }
  return normalized;
}

export function createApexManagedRouteServiceClient(options: {
  baseUrl: string;
  loadEntitlement(): Promise<string | null>;
  request(url: string, init: ApexRouteServiceRequestInit): Promise<ApexRouteServiceResponse>;
  now?: () => number;
  timeoutMs?: number;
  catalogMaxAgeMs?: number;
}): ManagedRouteProvider {
  const baseUrl = serviceBaseUrl(options.baseUrl);
  const now = options.now ?? Date.now;
  const timeoutMs = Math.max(1_000, Math.min(30_000, options.timeoutMs ?? 15_000));
  const catalogMaxAgeMs = Math.max(30_000, Math.min(24 * 60 * 60_000, options.catalogMaxAgeMs ?? DEFAULT_CATALOG_MAX_AGE_MS));
  let catalog: ManagedRouteCatalogReceipt = { state: 'provider_unavailable', locations: [], reason: 'route_service_unavailable' };

  const authorizedRequest = async (
    pathname: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
    expectJson = true,
  ): Promise<{ ok: boolean; status: number; value?: unknown } | null> => {
    const entitlement = await options.loadEntitlement();
    if (!entitlement) return null;
    const token = boundedText(entitlement, 'route_entitlement', 8_192);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const response = await options.request(`${baseUrl}${pathname}`, {
        method,
        headers: {
          Authorization: `ApexEntitlement ${token}`,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: abort.signal,
      });
      if (!response.ok || !expectJson) return { ok: response.ok, status: response.status };
      return {
        ok: true,
        status: response.status,
        value: boundedJson(await readApexRouteServiceResponseText(response, abort.signal)),
      };
    } finally {
      clearTimeout(timer);
    }
  };

  return {
    providerId: APEX_MANAGED_ROUTE_PROVIDER_ID,
    async getLocations(forceRefresh = false) {
      if (!forceRefresh && catalog.state === 'ready' && catalog.catalogUpdatedAt
        && now() - catalog.catalogUpdatedAt <= catalogMaxAgeMs) {
        return { ...catalog, locations: catalog.locations.map((row) => ({ ...row, capabilities: [...row.capabilities] })) };
      }
      try {
        const response = await authorizedRequest('/v1/locations', 'GET');
        if (!response) {
          catalog = { state: 'provider_unavailable', locations: [], reason: 'route_service_unavailable' };
        } else if (!response.ok) {
          catalog = { state: 'error', locations: [], reason: `route_service_http_${response.status}` };
        } else {
          catalog = normalizeCatalog(response.value, now(), catalogMaxAgeMs);
        }
      } catch {
        catalog = { state: 'error', locations: [], reason: 'route_service_request_failed' };
      }
      return { ...catalog, locations: catalog.locations.map((row) => ({ ...row, capabilities: [...row.capabilities] })) };
    },
    async acquireRoute(input): Promise<ProviderRouteLease> {
      const profileId = boundedText(input.profileId, 'profile_id', 128);
      const providerLocationId = boundedText(input.providerLocationId, 'location_id', 160);
      const stickySessionId = boundedText(input.stickySessionId, 'sticky_session_id', 128);
      const response = await authorizedRequest('/v1/route-grants', 'POST', { profileId, providerLocationId, stickySessionId });
      if (!response) throw new Error('route_service_unavailable');
      if (!response.ok) throw new Error(`route_grant_http_${response.status}`);
      const grant = normalizeGrant(response.value, { profileId, providerLocationId }, now());
      let revoked = false;
      return {
        providerId: APEX_MANAGED_ROUTE_PROVIDER_ID,
        profileId,
        providerLocationId,
        stickySessionId,
        expiresAt: grant.expiresAt,
        gateway: { ...grant.gateway },
        async revoke() {
          if (revoked) return;
          revoked = true;
          try { await authorizedRequest(`/v1/route-grants/${encodeURIComponent(grant.grantId)}/revoke`, 'POST', undefined, false); } catch {}
        },
      };
    },
  };
}
