import { randomBytes, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';

import type {
  ManagedLocation,
  ManagedRouteCatalogReceipt,
  ManagedRouteProvider,
  ProviderRouteLease,
} from './managedBrowserRoutes.js';

const MiB = 1024 * 1024;
const COUNTRY = /^[A-Z]{2}$/;
const FINGERPRINT = /^[A-F0-9]{40}$/;
const PROFILE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MAX_FUTURE_SKEW_MS = 5_000;
const MAX_RELAY_CANDIDATES = 512;

export const FREE_TOR_ROUTE_PROVIDER_ID = 'tor-free' as const;
export const TOR_RUNTIME_HOSTS = Object.freeze(['check.torproject.org', 'ipwho.is']);
export const FREE_TOR_ROUTE_LIMITS = Object.freeze({
  maxProfiles: 11,
  maxChildProcesses: 12,
  maxConcurrentBoots: 2,
  perProcessRssBytes: 128 * MiB,
  fabricRssBytes: 1536 * MiB,
  perProfileDataBytes: 64 * MiB,
  fabricMutableDataBytes: 768 * MiB,
  logFileBytes: MiB,
  logFilesPerProcess: 2,
  restartLimit: 3,
  restartWindowMs: 10 * 60_000,
  restartBaseDelayMs: 1_000,
  restartMaxDelayMs: 60_000,
  locationTtlMs: 15 * 60_000,
  cityWitnessDailyLimit: 1_000,
  providerShutdownGraceMs: 250,
  shutdownDeadlineMs: 2_500,
});

export interface TorRouteTarget {
  kind: 'country' | 'city';
  countryCode: string;
  city?: string;
  relayFingerprint?: string;
  publicIp?: string;
}

export interface TorIpObservation {
  publicIp: string;
  observedAt: number;
}

export interface TorCheckObservation extends TorIpObservation {
  isTor: boolean;
}

export interface TorControlObservation {
  bootstrapProgress: number;
  exitIp: string;
  countryCode: string;
  relayFingerprint: string;
  observedAt: number;
}

export interface TorCityWitnessObservation extends TorIpObservation {
  success: boolean;
  countryCode: string;
  city: string;
}

export interface TorRouteProofInput {
  target: TorRouteTarget;
  direct: TorIpObservation;
  torCheck: TorCheckObservation;
  control: TorControlObservation;
  cityWitness?: TorCityWitnessObservation;
  now: number;
}

export interface TorRouteProof {
  publicIp: string;
  directIp: string;
  countryCode: string;
  city?: string;
  relayFingerprint: string;
  approximateCity: boolean;
  observedAt: number;
  expiresAt: number;
}

export interface TorRelayCandidate {
  fingerprint: string;
  address: string;
  countryCode: string;
  city?: string;
  countryName?: string;
  flags: string[];
  lastSeenAt: number;
}

export interface TorProfileHandle {
  pid: number;
  runtimeId: string;
  dataDirectory: string;
  socksPort: number;
  controlPort: number;
  onUnexpectedExit?(listener: (reason: string) => void): () => void;
  stop(): Promise<void>;
}

export interface TorProfileStartInput {
  profileId: string;
  stickySessionId: string;
  target: TorRouteTarget;
}

interface TorLiveLocation extends ManagedLocation {
  target: TorRouteTarget;
  relayFingerprint?: string;
  publicIp?: string;
  approximateCity: boolean;
  expiresAt: number;
}

interface PublicProfileState {
  profileId: string;
  status: 'connecting' | 'active' | 'blocked';
  pid?: number;
  publicIp?: string;
  countryCode?: string;
  city?: string;
  relayFingerprint?: string;
  reason?: string;
}

interface TorProviderRuntime {
  handle: TorProfileHandle;
  leaseId: string;
  invalidatedReason?: string;
  invalidationListeners: Set<(reason: string) => void>;
  detachUnexpectedExit?: () => void;
}

function normalizeCountry(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return COUNTRY.test(normalized) ? normalized : null;
}

function normalizeFingerprint(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.replace(/\s+/g, '').toUpperCase() : '';
  return FINGERPRINT.test(normalized) ? normalized : null;
}

function normalizeIp(value: unknown): string | null {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isIP(normalized) ? normalized : null;
}

function normalizeCity(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const city = value.trim().replace(/\s+/g, ' ');
  if (!city || city.length > 120 || /[\u0000-\u001f\u007f]/.test(city)) return null;
  return city;
}

function normalizeProfileId(value: unknown): string {
  const profileId = typeof value === 'string' ? value.trim() : '';
  if (!PROFILE_ID.test(profileId)) throw new Error('tor_profile_id_invalid');
  return profileId;
}

function normalizePort(value: unknown): number {
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1_024 || port > 65_535) throw new Error('tor_port_invalid');
  return port;
}

function normalizePath(value: unknown, name: string): string {
  if (typeof value !== 'string') throw new Error(`tor_${name}_invalid`);
  const normalized = value.trim();
  if (!normalized || normalized.length > 1_024 || /[\r\n\u0000]/.test(normalized)) throw new Error(`tor_${name}_invalid`);
  return normalized.replaceAll('\\', '/');
}

function torQuotedPath(value: unknown, name: string): string {
  const normalized = normalizePath(value, name).replaceAll('"', '\\"');
  return `"${normalized}"`;
}

export function buildTorClientConfig(input: {
  profileId: string;
  dataDirectory: string;
  socksPort: number;
  controlPort: number;
  parentPid: number;
  geoipFile: string;
  geoip6File: string;
  countryCode?: string;
  relayFingerprint?: string;
}): string {
  normalizeProfileId(input.profileId);
  const socksPort = normalizePort(input.socksPort);
  const controlPort = normalizePort(input.controlPort);
  if (socksPort === controlPort) throw new Error('tor_ports_must_be_distinct');
  const parentPid = Number(input.parentPid);
  if (!Number.isSafeInteger(parentPid) || parentPid < 1) throw new Error('tor_parent_pid_invalid');
  const fingerprint = input.relayFingerprint === undefined ? null : normalizeFingerprint(input.relayFingerprint);
  if (input.relayFingerprint !== undefined && !fingerprint) throw new Error('tor_relay_fingerprint_invalid');
  const countryCode = normalizeCountry(input.countryCode);
  if (!fingerprint && !countryCode) throw new Error('tor_country_invalid');
  const exitNodes = fingerprint ? `$${fingerprint}` : `{${countryCode!.toLowerCase()}}`;
  return [
    'ClientOnly 1',
    `DataDirectory ${torQuotedPath(input.dataDirectory, 'data_directory')}`,
    `SocksPort 127.0.0.1:${socksPort} IsolateSOCKSAuth KeepAliveIsolateSOCKSAuth`,
    `ControlPort 127.0.0.1:${controlPort}`,
    'CookieAuthentication 1',
    'SafeSocks 1',
    'TestSocks 1',
    'WarnUnsafeSocks 1',
    'SafeLogging 1',
    'MaxMemInQueues 32 MB',
    `__OwningControllerProcess ${parentPid}`,
    `GeoIPFile ${torQuotedPath(input.geoipFile, 'geoip_file')}`,
    `GeoIPv6File ${torQuotedPath(input.geoip6File, 'geoip6_file')}`,
    `ExitNodes ${exitNodes}`,
    'StrictNodes 1',
    'Log notice stderr',
  ].join('\n') + '\n';
}

function proofFailure(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}

function isFresh(observedAt: unknown, now: number): observedAt is number {
  if (typeof observedAt !== 'number' || !Number.isSafeInteger(observedAt)) return false;
  return observedAt <= now + MAX_FUTURE_SKEW_MS
    && now - observedAt >= -MAX_FUTURE_SKEW_MS
    && now - observedAt <= FREE_TOR_ROUTE_LIMITS.locationTtlMs;
}

function normalizedPlace(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en-US')
    .replace(/[^a-z0-9]/g, '');
}

export function validateTorRouteProof(input: TorRouteProofInput):
  | { ok: true; proof: TorRouteProof }
  | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || !input.target || !input.direct || !input.torCheck || !input.control) {
    return proofFailure('tor_proof_shape_invalid');
  }
  const now = Number(input?.now);
  if (!Number.isSafeInteger(now)) return proofFailure('tor_proof_clock_invalid');
  const targetCountry = normalizeCountry(input?.target?.countryCode);
  if (!targetCountry) return proofFailure('tor_proof_country_invalid');
  const directIp = normalizeIp(input?.direct?.publicIp);
  const torIp = normalizeIp(input?.torCheck?.publicIp);
  const controlIp = normalizeIp(input?.control?.exitIp);
  if (!directIp || !torIp || !controlIp) return proofFailure('tor_proof_ip_invalid');
  const observations = [input.direct.observedAt, input.torCheck.observedAt, input.control.observedAt];
  if (observations.some((value) => Number(value) > now + MAX_FUTURE_SKEW_MS)) return proofFailure('tor_proof_future_timestamp');
  if (observations.some((value) => !isFresh(value, now))) return proofFailure('tor_proof_stale');
  if (input.control.bootstrapProgress !== 100) return proofFailure('tor_bootstrap_not_ready');
  if (input.torCheck.isTor !== true) return proofFailure('tor_check_not_tor');
  if (torIp === directIp) return proofFailure('tor_route_ip_unchanged');
  if (controlIp !== torIp) return proofFailure('tor_control_exit_ip_mismatch');
  const controlCountry = normalizeCountry(input.control.countryCode);
  if (controlCountry !== targetCountry) return proofFailure('tor_route_country_mismatch');
  const controlFingerprint = normalizeFingerprint(input.control.relayFingerprint);
  if (!controlFingerprint) return proofFailure('tor_control_relay_fingerprint_invalid');

  let city: string | undefined;
  let approximateCity = false;
  if (input.target.kind === 'city') {
    const targetFingerprint = normalizeFingerprint(input.target.relayFingerprint);
    if (!targetFingerprint || targetFingerprint !== controlFingerprint) return proofFailure('tor_route_relay_fingerprint_mismatch');
    const targetCity = normalizeCity(input.target.city);
    const witnessCity = normalizeCity(input.cityWitness?.city);
    const witnessIp = normalizeIp(input.cityWitness?.publicIp);
    const witnessCountry = normalizeCountry(input.cityWitness?.countryCode);
    if (!input.cityWitness || input.cityWitness.success !== true || !targetCity || !witnessCity) {
      return proofFailure('tor_city_witness_required');
    }
    if (Number(input.cityWitness.observedAt) > now + MAX_FUTURE_SKEW_MS) return proofFailure('tor_city_witness_future_timestamp');
    if (!isFresh(input.cityWitness.observedAt, now)) return proofFailure('tor_city_witness_stale');
    if (witnessIp !== torIp) return proofFailure('tor_city_witness_ip_mismatch');
    if (witnessCountry !== targetCountry) return proofFailure('tor_city_witness_country_mismatch');
    if (normalizedPlace(witnessCity) !== normalizedPlace(targetCity)) return proofFailure('tor_city_location_mismatch');
    city = witnessCity;
    approximateCity = true;
  } else if (input.target.kind !== 'country') {
    return proofFailure('tor_route_target_kind_invalid');
  }

  const observedAt = Math.min(...observations, ...(input.target.kind === 'city' && input.cityWitness ? [input.cityWitness.observedAt] : []));
  return {
    ok: true,
    proof: {
      publicIp: torIp,
      directIp,
      countryCode: targetCountry,
      ...(city ? { city } : {}),
      relayFingerprint: controlFingerprint,
      approximateCity,
      observedAt,
      expiresAt: observedAt + FREE_TOR_ROUTE_LIMITS.locationTtlMs,
    },
  };
}

function validCandidate(candidate: TorRelayCandidate, now: number): TorRelayCandidate | null {
  const fingerprint = normalizeFingerprint(candidate?.fingerprint);
  const address = normalizeIp(candidate?.address);
  const countryCode = normalizeCountry(candidate?.countryCode);
  const flags = Array.isArray(candidate?.flags) ? new Set(candidate.flags.map((flag) => String(flag))) : new Set<string>();
  if (!fingerprint || !address || !countryCode || !isFresh(candidate.lastSeenAt, now)) return null;
  if (!flags.has('Exit') || !flags.has('Running') || !flags.has('Valid') || flags.has('BadExit')) return null;
  return { ...candidate, fingerprint, address, countryCode, flags: [...flags] };
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

export function buildLiveTorLocationCatalog(input: {
  candidates: TorRelayCandidate[];
  receipts: TorRouteProof[];
  now: number;
}) {
  const candidateMap = new Map<string, TorRelayCandidate>();
  for (const raw of input.candidates.slice(0, MAX_RELAY_CANDIDATES)) {
    const candidate = validCandidate(raw, input.now);
    if (candidate) candidateMap.set(candidate.fingerprint, candidate);
  }
  const countryCodes = [...new Set([...candidateMap.values()].map((candidate) => candidate.countryCode))].sort();
  const cities = input.receipts.flatMap((receipt) => {
    const fingerprint = normalizeFingerprint(receipt?.relayFingerprint);
    const publicIp = normalizeIp(receipt?.publicIp);
    const countryCode = normalizeCountry(receipt?.countryCode);
    const city = normalizeCity(receipt?.city);
    const candidate = fingerprint ? candidateMap.get(fingerprint) : undefined;
    if (!candidate || !publicIp || !countryCode || !city || !receipt.approximateCity) return [];
    if (!isFresh(receipt.observedAt, input.now) || !Number.isSafeInteger(receipt.expiresAt)
      || receipt.expiresAt <= input.now || receipt.expiresAt > receipt.observedAt + FREE_TOR_ROUTE_LIMITS.locationTtlMs) return [];
                                                                                
                                                                          
    if (candidate.countryCode !== countryCode) return [];
    return [{
      countryCode,
      countryName: candidate.countryName || countryName(countryCode),
      city,
      relayFingerprint: fingerprint!,
      publicIp,
      approximate: true as const,
      observedAt: receipt.observedAt,
      expiresAt: Math.min(receipt.expiresAt, input.now + FREE_TOR_ROUTE_LIMITS.locationTtlMs),
    }];
  });
  return {
    countries: countryCodes.map((countryCode) => ({ countryCode, countryName: countryName(countryCode) })),
    cities,
  };
}

export function createTorProcessBudget(options: {
  limits?: typeof FREE_TOR_ROUTE_LIMITS;
  now?: () => number;
} = {}) {
  const limits = options.limits ?? FREE_TOR_ROUTE_LIMITS;
  const now = options.now ?? Date.now;
  const profiles = new Set<string>();
  const restarts = new Map<string, number[]>();
  let discovery = false;
  return {
    admit(profileId: string) {
      const id = normalizeProfileId(profileId);
      if (profiles.has(id)) return true;
      if (profiles.size >= limits.maxProfiles || profiles.size + (discovery ? 1 : 0) >= limits.maxChildProcesses) return false;
      profiles.add(id);
      return true;
    },
    release(profileId: string) {
      profiles.delete(normalizeProfileId(profileId));
    },
    admitDiscovery() {
      if (discovery || profiles.size + 1 > limits.maxChildProcesses) return false;
      discovery = true;
      return true;
    },
    releaseDiscovery() { discovery = false; },
    recordUsage(profileId: string, usage: { rssBytes: number; dataBytes: number }) {
      normalizeProfileId(profileId);
      if (!Number.isFinite(usage.rssBytes) || usage.rssBytes < 0 || usage.rssBytes > limits.perProcessRssBytes) {
        return { action: 'stop_profile' as const, reason: 'tor_profile_rss_limit' };
      }
      if (!Number.isFinite(usage.dataBytes) || usage.dataBytes < 0 || usage.dataBytes > limits.perProfileDataBytes) {
        return { action: 'stop_profile' as const, reason: 'tor_profile_data_disk_limit' };
      }
      return { action: 'continue' as const };
    },
    recordFabricUsage(usage: { rssBytes: number; dataBytes: number }) {
      if (!Number.isFinite(usage.rssBytes) || usage.rssBytes < 0 || usage.rssBytes > limits.fabricRssBytes) {
        return { action: 'stop_fabric' as const, reason: 'tor_fabric_rss_memory_limit' };
      }
      if (!Number.isFinite(usage.dataBytes) || usage.dataBytes < 0 || usage.dataBytes > limits.fabricMutableDataBytes) {
        return { action: 'stop_fabric' as const, reason: 'tor_fabric_data_disk_limit' };
      }
      return { action: 'continue' as const };
    },
    recordUnexpectedExit(profileId: string) {
      const id = normalizeProfileId(profileId);
      const timestamp = now();
      const recent = (restarts.get(id) || []).filter((value) => timestamp - value <= limits.restartWindowMs);
      recent.push(timestamp);
      restarts.set(id, recent);
      const attempt = recent.length;
      const restartAllowed = attempt <= limits.restartLimit;
      const delayMs = restartAllowed
        ? Math.min(limits.restartMaxDelayMs, limits.restartBaseDelayMs * (2 ** Math.max(0, attempt - 1)))
        : limits.restartMaxDelayMs;
      return {
        restartAllowed,
        delayMs,
        reason: restartAllowed ? 'tor_restart_scheduled' : 'tor_restart_budget_exhausted',
      };
    },
    snapshot() { return { profiles: profiles.size, discovery, children: profiles.size + (discovery ? 1 : 0) }; },
  };
}

export function torSpawnOptions(input: { torExePath: string; configPath: string }) {
  return {
    command: normalizePath(input.torExePath, 'executable_path').replaceAll('/', '\\'),
    args: ['-f', normalizePath(input.configPath, 'config_path').replaceAll('/', '\\')],
    options: {
      shell: false as const,
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe'] as const,
    },
  };
}

export function acceptTorVersionStatus(value: unknown): boolean {
  const status = typeof value === 'string' ? value.trim().toLocaleLowerCase('en-US') : '';
  return status === 'recommended' || status === 'new' || status === 'new in series';
}

export function decideTorNavigation(value: string): { action: 'allow' | 'warn' | 'block'; reason?: string } {
  let url: URL;
  try { url = new URL(value); } catch { return { action: 'block', reason: 'invalid_navigation_url' }; }
  if (url.protocol === 'https:' || url.protocol === 'wss:') return { action: 'allow' };
  if (url.protocol === 'http:') return { action: 'warn', reason: 'HTTP traffic can be observable after the Tor exit' };
  if (url.protocol === 'ws:') return { action: 'block', reason: 'unencrypted WebSocket traffic is blocked on Tor routes' };
  return { action: 'block', reason: 'unsupported_tor_navigation_protocol' };
}

function cloneLocation(location: TorLiveLocation): TorLiveLocation {
  return { ...location, capabilities: [...location.capabilities] };
}

function publicProfile(state: PublicProfileState): PublicProfileState {
  return { ...state };
}

function safePublicFailure(error: unknown): string {
  if (!(error instanceof Error)) return 'tor_route_failed';
  const reason = error.message.trim();
  if (/^tor_route_proof_blocked:tor_[a-z0-9_]{1,96}$/i.test(reason)) return reason;
  if (['tor_profile_handle_invalid', 'tor_profile_ports_shared', 'tor_profile_runtime_not_isolated'].includes(reason)) return reason;
  return 'tor_route_failed';
}

export function createFreeTorBrowserRouteProvider(options: {
  now?: () => number;
  listCandidateRelays(signal?: AbortSignal): Promise<TorRelayCandidate[]>;
  proveCandidate(candidate: TorRelayCandidate, signal?: AbortSignal): Promise<TorRouteProofInput>;
  startProfile(input: TorProfileStartInput, signal?: AbortSignal): Promise<TorProfileHandle>;
  probeDirect(input: { profileId: string }, signal?: AbortSignal): Promise<TorIpObservation>;
  probeProfile(input: TorProfileStartInput & { handle: TorProfileHandle; direct: TorIpObservation }, signal?: AbortSignal): Promise<TorRouteProofInput>;
}): ManagedRouteProvider & {
  getPublicState(): { providerId: typeof FREE_TOR_ROUTE_PROVIDER_ID; profiles: PublicProfileState[] };
  shutdown(): Promise<void>;
} {
  const now = options.now ?? Date.now;
  const budget = createTorProcessBudget({ now });
  const locations = new Map<string, TorLiveLocation>();
  const runtimes = new Map<string, TorProviderRuntime>();
  const profiles = new Map<string, PublicProfileState>();
  let cityWitnesses: number[] = [];
  let catalog: ManagedRouteCatalogReceipt = { state: 'provider_unavailable', locations: [], reason: 'tor_catalog_not_loaded' };
  let mutation: Promise<unknown> = Promise.resolve();
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
  const shutdownController = new AbortController();

  const stoppedError = (): Error => new Error('tor_provider_stopped');
  const assertRunning = (): void => {
    if (shuttingDown || shutdownController.signal.aborted) throw stoppedError();
  };
  const abortable = async <T>(operation: Promise<T>): Promise<T> => {
    const signal = shutdownController.signal;
    if (signal.aborted) throw stoppedError();
    return await new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (run: () => void) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        run();
      };
      const onAbort = () => finish(() => reject(stoppedError()));
      signal.addEventListener('abort', onAbort, { once: true });
      operation.then(
        (value) => finish(() => resolve(value)),
        (error) => finish(() => reject(error)),
      );
    });
  };

  const serialized = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = mutation.then(operation, operation);
    mutation = next.then(() => undefined, () => undefined);
    return next;
  };

  const stopProfile = async (profileId: string, leaseId?: string): Promise<void> => {
    const runtime = runtimes.get(profileId);
    if (!runtime || (leaseId && runtime.leaseId !== leaseId)) return;
    runtimes.delete(profileId);
    budget.release(profileId);
    runtime.detachUnexpectedExit?.();
    runtime.invalidationListeners.clear();
    await runtime.handle.stop();
  };

  const refresh = async (): Promise<ManagedRouteCatalogReceipt> => {
    assertRunning();
    if (!budget.admitDiscovery()) {
      return { state: 'provider_unavailable', locations: [], reason: 'tor_discovery_busy' };
    }
    try {
      const raw = await abortable(options.listCandidateRelays(shutdownController.signal));
      assertRunning();
      if (!Array.isArray(raw) || raw.length > MAX_RELAY_CANDIDATES) throw new Error('tor_relay_catalog_invalid');
      const candidates = raw.map((candidate) => validCandidate(candidate, now())).filter((value): value is TorRelayCandidate => Boolean(value));
      const proofs: TorRouteProof[] = [];
      for (const candidate of candidates) {
        const witnessNow = now();
        cityWitnesses = cityWitnesses.filter((observedAt) => witnessNow - observedAt < 24 * 60 * 60_000);
        if (cityWitnesses.length >= FREE_TOR_ROUTE_LIMITS.cityWitnessDailyLimit) break;
        cityWitnesses.push(witnessNow);
        try {
          const validated = validateTorRouteProof(await abortable(options.proveCandidate(candidate, shutdownController.signal)));
          assertRunning();
          if (validated.ok) proofs.push(validated.proof);
        } catch (error) {
          if (shuttingDown || shutdownController.signal.aborted) throw error;
                                                                             
        }
      }
      assertRunning();
      const live = buildLiveTorLocationCatalog({ candidates, receipts: proofs, now: now() });
      locations.clear();
      const catalogObservedAt = candidates.length
        ? Math.min(...candidates.map((candidate) => candidate.lastSeenAt))
        : now();
      for (const country of live.countries) {
        const id = `tor-country-${country.countryCode.toLowerCase()}`;
        locations.set(id, {
          providerId: FREE_TOR_ROUTE_PROVIDER_ID,
          providerLocationId: id,
          countryCode: country.countryCode,
          countryName: country.countryName,
          city: 'Any exit',
          available: true,
          catalogUpdatedAt: catalogObservedAt,
          entitlementReceipt: `tor-consensus:${country.countryCode}:${catalogObservedAt}`,
          capabilities: ['country', 'tor'],
          target: { kind: 'country', countryCode: country.countryCode },
          approximateCity: false,
          expiresAt: catalogObservedAt + FREE_TOR_ROUTE_LIMITS.locationTtlMs,
        });
      }
      for (const city of live.cities) {
        const id = `tor-${city.countryCode.toLowerCase()}-${city.relayFingerprint.toLowerCase()}`;
        locations.set(id, {
          providerId: FREE_TOR_ROUTE_PROVIDER_ID,
          providerLocationId: id,
          countryCode: city.countryCode,
          countryName: city.countryName,
          city: city.city,
          available: true,
          catalogUpdatedAt: city.observedAt,
          entitlementReceipt: `tor-proof:${city.relayFingerprint}:${city.observedAt}`,
          capabilities: ['country', 'city', 'tor', 'approximate-city'],
          target: {
            kind: 'city',
            countryCode: city.countryCode,
            city: city.city,
            relayFingerprint: city.relayFingerprint,
            publicIp: city.publicIp,
          },
          relayFingerprint: city.relayFingerprint,
          publicIp: city.publicIp,
          approximateCity: true,
          expiresAt: city.expiresAt,
        });
      }
      const rows = [...locations.values()].map(cloneLocation);
      catalog = rows.length
        ? { state: 'ready', locations: rows, catalogUpdatedAt: Math.min(...rows.map((row) => row.catalogUpdatedAt)) }
        : { state: 'provider_unavailable', locations: [], reason: 'tor_no_proven_exits' };
    } catch (error) {
      if (shuttingDown || shutdownController.signal.aborted) throw stoppedError();
      locations.clear();
      catalog = { state: 'error', locations: [], reason: 'tor_catalog_refresh_failed' };
    } finally {
      budget.releaseDiscovery();
    }
    return { ...catalog, locations: catalog.locations.map((row) => ({ ...row, capabilities: [...row.capabilities] })) };
  };

  return {
    providerId: FREE_TOR_ROUTE_PROVIDER_ID,
    async getLocations(forceRefresh = false) {
      assertRunning();
      if (!forceRefresh && catalog.state === 'ready' && catalog.catalogUpdatedAt
        && now() - catalog.catalogUpdatedAt <= FREE_TOR_ROUTE_LIMITS.locationTtlMs) {
        return { ...catalog, locations: catalog.locations.map((row) => ({ ...row, capabilities: [...row.capabilities] })) };
      }
      return serialized(refresh);
    },
    acquireRoute(input): Promise<ProviderRouteLease> {
      return serialized(async () => {
        assertRunning();
        const profileId = normalizeProfileId(input.profileId);
        const location = locations.get(String(input.providerLocationId));
        if (!location || !location.available || location.expiresAt <= now()) throw new Error('tor_location_unavailable');
        const existing = runtimes.get(profileId);
        if (existing) {
          try {
            await stopProfile(profileId, existing.leaseId);
          } catch {
            profiles.set(profileId, { profileId, status: 'blocked', reason: 'tor_route_failed' });
            throw new Error('tor_route_failed');
          }
        }
        if (!budget.admit(profileId)) throw new Error('tor_profile_limit_reached');
        profiles.set(profileId, { profileId, status: 'connecting' });
        const leaseId = randomUUID();
        let handle: TorProfileHandle | undefined;
        let ownedRuntime: TorProviderRuntime | undefined;
        try {
          const target = { ...location.target };
          const starting = options.startProfile({ profileId, stickySessionId: input.stickySessionId, target }, shutdownController.signal);
          void starting.then((lateHandle) => {
            if (shutdownController.signal.aborted && lateHandle !== handle) void lateHandle.stop().catch(() => undefined);
          }, () => undefined);
          handle = await abortable(starting);
          assertRunning();
          if (!Number.isSafeInteger(handle.pid) || handle.pid < 1 || !handle.runtimeId || !handle.dataDirectory) {
            throw new Error('tor_profile_handle_invalid');
          }
          const socksPort = normalizePort(handle.socksPort);
          const controlPort = normalizePort(handle.controlPort);
          if (socksPort === controlPort) throw new Error('tor_profile_ports_shared');
          for (const [otherId, runtime] of runtimes) {
            if (otherId === profileId) continue;
            if (runtime.handle.pid === handle.pid || runtime.handle.runtimeId === handle.runtimeId
              || runtime.handle.dataDirectory.toLocaleLowerCase('en-US') === handle.dataDirectory.toLocaleLowerCase('en-US')
              || [runtime.handle.socksPort, runtime.handle.controlPort].includes(socksPort)
              || [runtime.handle.socksPort, runtime.handle.controlPort].includes(controlPort)) {
              throw new Error('tor_profile_runtime_not_isolated');
            }
          }
          ownedRuntime = {
            handle,
            leaseId,
            invalidationListeners: new Set(),
          };
          runtimes.set(profileId, ownedRuntime);
          ownedRuntime.detachUnexpectedExit = handle.onUnexpectedExit?.(() => {
            const current = runtimes.get(profileId);
            if (!current || current !== ownedRuntime || current.invalidatedReason) return;
            const reason = 'tor_process_exited_unexpected';
            current.invalidatedReason = reason;
            profiles.set(profileId, { profileId, status: 'blocked', reason });
            for (const listener of [...current.invalidationListeners]) {
              try { listener(reason); } catch {}
            }
            void serialized(async () => {
              if (runtimes.get(profileId) === current) await stopProfile(profileId, leaseId);
            }).catch(() => undefined);
          });
          if (ownedRuntime.invalidatedReason) throw new Error(ownedRuntime.invalidatedReason);
          const direct = await abortable(options.probeDirect({ profileId }, shutdownController.signal));
          assertRunning();
          const rawProof = await abortable(options.probeProfile({
            profileId,
            stickySessionId: input.stickySessionId,
            target,
            handle,
            direct,
          }, shutdownController.signal));
          assertRunning();
          const validated = validateTorRouteProof({ ...rawProof, target, direct, now: now() });
          if (!validated.ok) throw new Error(`tor_route_proof_blocked:${validated.reason}`);
          if (ownedRuntime.invalidatedReason) throw new Error(ownedRuntime.invalidatedReason);
          const username = randomBytes(24).toString('base64url');
          const password = randomBytes(32).toString('base64url');
          profiles.set(profileId, {
            profileId,
            status: 'active',
            pid: handle.pid,
            publicIp: validated.proof.publicIp,
            countryCode: validated.proof.countryCode,
            ...(validated.proof.city ? { city: validated.proof.city } : {}),
            relayFingerprint: validated.proof.relayFingerprint,
          });
          let revoked = false;
          return {
            providerId: FREE_TOR_ROUTE_PROVIDER_ID,
            profileId,
            providerLocationId: location.providerLocationId,
            stickySessionId: input.stickySessionId,
            expiresAt: validated.proof.expiresAt,
            proof: { ...validated.proof },
            gateway: {
              host: '127.0.0.1',
              port: handle.socksPort,
              username,
              password,
              protocol: 'socks5h',
              remoteDns: true,
            },
            onInvalidated(listener: (reason: string) => void) {
              if (typeof listener !== 'function') throw new Error('tor_invalidation_listener_invalid');
              if (ownedRuntime!.invalidatedReason) {
                listener(ownedRuntime!.invalidatedReason);
                return () => undefined;
              }
              ownedRuntime!.invalidationListeners.add(listener);
              return () => ownedRuntime!.invalidationListeners.delete(listener);
            },
            async revoke() {
              if (revoked) return;
              revoked = true;
              await serialized(async () => {
                try {
                  await stopProfile(profileId, leaseId);
                } finally {
                  profiles.delete(profileId);
                }
              });
            },
          } as ProviderRouteLease & {
            proof: TorRouteProof;
            gateway: ProviderRouteLease['gateway'] & { protocol: 'socks5h'; remoteDns: true };
          };
        } catch (error) {
          if (handle && !runtimes.has(profileId)) await handle.stop().catch(() => undefined);
          await stopProfile(profileId, leaseId).catch(() => undefined);
          budget.release(profileId);
          const reason = safePublicFailure(error);
          profiles.set(profileId, {
            profileId,
            status: 'blocked',
            reason,
          });
          throw new Error(reason);
        }
      });
    },
    async revoke() {
      await serialized(async () => {
        await Promise.allSettled([...runtimes.keys()].map((profileId) => stopProfile(profileId)));
        profiles.clear();
      });
    },
    getPublicState() {
      return { providerId: FREE_TOR_ROUTE_PROVIDER_ID, profiles: [...profiles.values()].map(publicProfile) };
    },
    async shutdown() {
      if (shutdownPromise) return await shutdownPromise;
      shuttingDown = true;
      shutdownController.abort(stoppedError());
      shutdownPromise = (async () => {
        const stops = Promise.allSettled([...runtimes.keys()].map((profileId) => stopProfile(profileId)));
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          stops,
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, FREE_TOR_ROUTE_LIMITS.providerShutdownGraceMs);
          }),
        ]);
        if (timer) clearTimeout(timer);
        runtimes.clear();
        profiles.clear();
        locations.clear();
        catalog = { state: 'provider_unavailable', locations: [], reason: 'tor_provider_stopped' };
      })();
      await shutdownPromise;
    },
  };
}
