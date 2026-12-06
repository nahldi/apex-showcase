import { createHash } from 'node:crypto';
import type { ManagedRouteCredential } from './managedRouteCredentials.js';
import type {
  ManagedLocation,
  ManagedRouteCatalogReceipt,
  ManagedRouteProvider,
  ProviderRouteLease,
} from './managedBrowserRoutes.js';

export const BRIGHT_DATA_PROVIDER_ID = 'bright-data' as const;
export const BRIGHT_DATA_PROXY_HOST = 'brd.superproxy.io' as const;
export const BRIGHT_DATA_PROXY_PORT = 33335 as const;
export const BRIGHT_DATA_ROUTE_ERROR_POLICY = 'block' as const;
export const BRIGHT_DATA_CITY_NETWORK_TYPES = new Set(['residential', 'mobile']);

export interface BrightDataCatalogLocation {
  id: string;
  countryCode: string;
  countryName: string;
  city: string;
}

export interface BrightDataCatalogSourceReceipt {
  locations: BrightDataCatalogLocation[];
  fetchedAt: number;
  entitlementReceipt: string;
}

interface BrightDataCatalogHttpResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export async function loadBrightDataCatalogFromApi(
  credential: ManagedRouteCredential,
  options: {
    request(url: string, init: { headers: Record<string, string>; signal: AbortSignal }): Promise<BrightDataCatalogHttpResponse>;
    now?: () => number;
    timeoutMs?: number;
    maxBytes?: number;
    maxLocations?: number;
    maxConcurrency?: number;
  },
): Promise<BrightDataCatalogSourceReceipt> {
  if (credential.providerId !== BRIGHT_DATA_PROVIDER_ID) throw new Error('provider_credential_mismatch');
  const timeoutMs = Math.max(1_000, Math.min(30_000, Math.trunc(options.timeoutMs ?? 10_000)));
  const maxBytes = Math.max(64 * 1024, Math.min(8 * 1024 * 1024, Math.trunc(options.maxBytes ?? 4 * 1024 * 1024)));
  const maxLocations = Math.max(1, Math.min(50_000, Math.trunc(options.maxLocations ?? 20_000)));
  const maxConcurrency = Math.max(1, Math.min(8, Math.trunc(options.maxConcurrency ?? 4)));
  const abort = new AbortController();
  let timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    let receivedBytes = 0;
    const requestJson = async (url: string): Promise<unknown> => {
      const response = await options.request(url, {
        headers: { Authorization: `Bearer ${credential.apiToken}`, Accept: 'application/json' },
        signal: abort.signal,
      });
      if (!response.ok) throw new Error(`catalog_http_${response.status}`);
      const body = await response.text();
      receivedBytes += Buffer.byteLength(body, 'utf8');
      if (receivedBytes > maxBytes) throw new Error('catalog_response_too_large');
      try {
        return JSON.parse(body) as unknown;
      } catch {
        throw new Error('catalog_invalid');
      }
    };

    const countryPayload = await requestJson('https://api.brightdata.com/countrieslist');
    if (!countryPayload || typeof countryPayload !== 'object' || Array.isArray(countryPayload)) throw new Error('catalog_countries_invalid');
    const zoneTypes = (countryPayload as Record<string, unknown>).zone_types;
    if (!zoneTypes || typeof zoneTypes !== 'object' || Array.isArray(zoneTypes)) throw new Error('catalog_countries_invalid');
    const discovered = new Set<string>();
    for (const zone of Object.values(zoneTypes as Record<string, unknown>)) {
      if (!zone || typeof zone !== 'object' || Array.isArray(zone)) continue;
      const codes = (zone as Record<string, unknown>).country_codes;
      if (!Array.isArray(codes)) continue;
      for (const value of codes) {
        const code = String(value || '').trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(code)) discovered.add(code);
      }
    }
    if (discovered.size === 0) throw new Error('catalog_countries_empty');
    if (discovered.size > 250) throw new Error('catalog_countries_too_large');
    const countries = [...discovered].sort((left, right) => {
      if (left === 'US') return -1;
      if (right === 'US') return 1;
      return left.localeCompare(right);
    });

    clearTimeout(timer);
    const requestWaves = 1 + Math.ceil(Math.max(0, countries.length - 1) / maxConcurrency);
    const fanoutTimeoutMs = Math.min(120_000, Math.max(timeoutMs, timeoutMs + ((requestWaves - 1) * 2_000)));
    timer = setTimeout(() => abort.abort(), fanoutTimeoutMs);
    const displayNames = typeof Intl.DisplayNames === 'function'
      ? new Intl.DisplayNames(['en'], { type: 'region' })
      : null;
    const seen = new Set<string>();
    const locations: BrightDataCatalogLocation[] = [];
    const appendCities = (country: string, payload: unknown[]): void => {
      for (const value of payload) {
        if (locations.length >= maxLocations) return;
        if (!value || typeof value !== 'object') continue;
        const row = value as Record<string, unknown>;
        const catalogCountry = String(row.country || '').trim();
        const catalogCountryId = String(row.c_id || '').trim();
        const countryCode = String(
          row.country_code || (/^[a-z]{2}$/i.test(catalogCountryId) ? catalogCountryId : catalogCountry),
        ).trim().toUpperCase();
        const city = String(row.name || row.city || '').trim();
        if (countryCode !== country || !city || city.length > 160) continue;
        const providerCityId = String(
          row.id || (/^[a-z]{2}$/i.test(catalogCountryId) ? city : catalogCountryId) || city,
        ).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const id = `${countryCode.toLowerCase()}-${providerCityId}`;
        if (seen.has(id) || id.length > 256) continue;
        seen.add(id);
        locations.push({
          id,
          countryCode,
          countryName: catalogCountry && !/^[a-z]{2}$/i.test(catalogCountry)
            ? catalogCountry
            : displayNames?.of(countryCode) || countryCode,
          city,
        });
      }
    };
    const requestCities = async (country: string): Promise<unknown[]> => {
      const payload = await requestJson(`https://api.brightdata.com/cities?country=${encodeURIComponent(country)}`);
      if (!Array.isArray(payload)) throw new Error('catalog_invalid');
      return payload;
    };
    try {
      appendCities(countries[0], await requestCities(countries[0]));
    } catch (error) {
      if (error instanceof Error && error.message === 'catalog_response_too_large') throw error;
      throw new Error('catalog_partial_failure');
    }
    for (let start = 1; start < countries.length && locations.length < maxLocations; start += maxConcurrency) {
      const batch = countries.slice(start, start + maxConcurrency);
      const results = await Promise.all(batch.map(async (country) => {
        try {
          return { ok: true as const, country, payload: await requestCities(country) };
        } catch (error) {
          return { ok: false as const, country, error };
        }
      }));
      if (abort.signal.aborted) throw new Error('catalog_request_failed');
      const fatal = results.find((result) => !result.ok
        && result.error instanceof Error && result.error.message === 'catalog_response_too_large');
      if (fatal && !fatal.ok) throw fatal.error;
      if (results.some((result) => !result.ok)) throw new Error('catalog_partial_failure');
      for (const result of results) {
        if (!result.ok) continue;
        appendCities(result.country, result.payload);
      }
    }
    if (locations.length === 0) throw new Error('catalog_empty');
    const fetchedAt = (options.now ?? Date.now)();
    return {
      locations,
      fetchedAt,
      entitlementReceipt: createHash('sha256')
        .update(`${credential.providerId}\0${credential.zone}\0${credential.networkType}\0${fetchedAt}\0${locations.length}`)
        .digest('hex'),
    };
  } catch (error) {
    if (error instanceof Error && /^catalog_/.test(error.message)) throw error;
    throw new Error('catalog_request_failed');
  } finally {
    clearTimeout(timer);
  }
}

function boundedSegment(value: string, name: string, max = 128): string {
  const normalized = String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normalized || normalized.length > max) throw new Error(`invalid_${name}`);
  return normalized;
}

function validCatalogReceipt(receipt: BrightDataCatalogSourceReceipt): BrightDataCatalogSourceReceipt {
  if (!receipt || !Array.isArray(receipt.locations) || !Number.isFinite(receipt.fetchedAt)) throw new Error('catalog_invalid');
  const entitlementReceipt = String(receipt.entitlementReceipt || '').trim();
  if (!entitlementReceipt || entitlementReceipt.length > 512) throw new Error('catalog_entitlement_missing');
  return { ...receipt, entitlementReceipt };
}

function toManagedLocation(
  value: BrightDataCatalogLocation,
  catalogUpdatedAt: number,
  entitlementReceipt: string,
): ManagedLocation {
  const providerLocationId = String(value.id || '').trim();
  const countryCode = String(value.countryCode || '').trim().toUpperCase();
  const countryName = String(value.countryName || '').trim();
  const city = String(value.city || '').trim();
  if (!providerLocationId || providerLocationId.length > 256) throw new Error('catalog_location_id_invalid');
  if (!/^[A-Z]{2}$/.test(countryCode) || !countryName || !city) throw new Error('catalog_location_invalid');
  return {
    providerId: BRIGHT_DATA_PROVIDER_ID,
    providerLocationId,
    countryCode,
    countryName,
    city,
    available: true,
    catalogUpdatedAt,
    entitlementReceipt,
    capabilities: ['country', 'city', 'sticky_session', 'route_error_block'],
  };
}

export function createBrightDataManagedRouteProvider(options: {
  loadCredential(): Promise<ManagedRouteCredential | null>;
  loadCatalog(credential: ManagedRouteCredential): Promise<BrightDataCatalogSourceReceipt>;
  now?: () => number;
  maxCatalogAgeMs?: number;
}): ManagedRouteProvider {
  const now = options.now ?? Date.now;
  const maxCatalogAgeMs = Math.max(30_000, Math.min(24 * 60 * 60_000, options.maxCatalogAgeMs ?? 15 * 60_000));
  let lastCatalog: ManagedRouteCatalogReceipt = { state: 'provider_unavailable', locations: [] };

  const getLocations = async (forceRefresh = false): Promise<ManagedRouteCatalogReceipt> => {
    const credential = await options.loadCredential();
    if (!credential) {
      lastCatalog = { state: 'provider_unavailable', locations: [] };
      return lastCatalog;
    }
    if (credential.providerId !== BRIGHT_DATA_PROVIDER_ID) throw new Error('provider_credential_mismatch');
    if (!forceRefresh && lastCatalog.state === 'ready' && lastCatalog.catalogUpdatedAt
      && now() >= lastCatalog.catalogUpdatedAt && now() - lastCatalog.catalogUpdatedAt <= maxCatalogAgeMs) {
      return { ...lastCatalog, locations: lastCatalog.locations.map((location) => ({ ...location, capabilities: [...location.capabilities] })) };
    }
    const source = validCatalogReceipt(await options.loadCatalog(credential));
    const ageMs = now() - source.fetchedAt;
    const locations = source.locations.map((location) => toManagedLocation(location, source.fetchedAt, source.entitlementReceipt));
    lastCatalog = !BRIGHT_DATA_CITY_NETWORK_TYPES.has(credential.networkType)
      ? { state: 'error', locations: [], catalogUpdatedAt: source.fetchedAt, reason: 'city_routing_not_entitled' }
      : ageMs < 0 || ageMs > maxCatalogAgeMs
      ? { state: 'catalog_stale', locations, catalogUpdatedAt: source.fetchedAt, reason: 'catalog_stale' }
      : { state: 'ready', locations, catalogUpdatedAt: source.fetchedAt };
    return {
      ...lastCatalog,
      locations: lastCatalog.locations.map((location) => ({ ...location, capabilities: [...location.capabilities] })),
    };
  };

  const acquireRoute = async (input: {
    profileId: string;
    providerLocationId: string;
    stickySessionId: string;
  }): Promise<ProviderRouteLease> => {
    const credential = await options.loadCredential();
    if (!credential) throw new Error('provider_unavailable');
    if (credential.providerId !== BRIGHT_DATA_PROVIDER_ID) throw new Error('provider_credential_mismatch');
    const catalog = await getLocations();
    if (catalog.state !== 'ready') throw new Error(catalog.reason || catalog.state);
    const location = catalog.locations.find((item) => item.providerLocationId === input.providerLocationId && item.available);
    if (!location) throw new Error('location_unavailable');
    if (location.city && !BRIGHT_DATA_CITY_NETWORK_TYPES.has(credential.networkType)) throw new Error('city_routing_not_entitled');

    const customer = boundedSegment(credential.customerId, 'customer_id');
    const zone = boundedSegment(credential.zone, 'zone');
    const country = boundedSegment(location.countryCode, 'country');
    const city = boundedSegment(location.city, 'city');
    const session = boundedSegment(input.stickySessionId, 'sticky_session', 64);
    const username = [
      'brd', 'customer', customer,
      'zone', zone,
      'country', country,
      'city', city,
      'session', session,
      'route_err', BRIGHT_DATA_ROUTE_ERROR_POLICY,
    ].join('-');

    return {
      providerId: BRIGHT_DATA_PROVIDER_ID,
      profileId: input.profileId,
      providerLocationId: location.providerLocationId,
      stickySessionId: input.stickySessionId,
      gateway: {
        host: BRIGHT_DATA_PROXY_HOST,
        port: BRIGHT_DATA_PROXY_PORT,
        username,
        password: credential.password,
      },
      revoke: async () => {},
    };
  };

  return {
    providerId: BRIGHT_DATA_PROVIDER_ID,
    getLocations,
    acquireRoute,
    async revoke() {
      lastCatalog = { state: 'provider_unavailable', locations: [], reason: 'credential_revoked' };
    },
  };
}
