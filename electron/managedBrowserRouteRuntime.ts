import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import path from 'node:path';
import {
  APEX_MANAGED_ROUTE_PROVIDER_ID,
  createApexManagedRouteServiceClient,
  createApexRouteEntitlementStore,
  type ApexRouteServiceRequestInit,
} from './apexManagedRouteService.js';
import {
  BROWSER_ROUTE_SCHEMA_VERSION,
  STRICT_WEBRTC_POLICY,
  createBrowserNetworkController,
} from './browserNetworkController.js';
import {
  DEFAULT_MANAGED_BROWSER_PROFILE_ID,
  MAX_MANAGED_BROWSER_PROFILES,
  createBrowserProfileResolver,
  createManagedBrowserRouteBroker,
  type ManagedBrowserProfileIdentity,
  type ManagedRouteObservation,
  type ManagedRouteProvider,
  type ManagedRouteStatus,
  type RouteAssignment,
} from './managedBrowserRoutes.js';
import {
  type ManagedRouteCredentialEncryption,
} from './managedRouteCredentials.js';
import { createProfileProxyGateway } from './profileProxyGateway.js';

const RUNTIME_STATE_SCHEMA_VERSION = 'managed_browser_route_runtime_v1' as const;
const DEFAULT_PROOF_URL = 'https://geo.brdtest.com/mygeo.json';
const MAX_PROOF_BYTES = 64 * 1024;

interface RuntimeFetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
}

export interface ManagedRouteRuntimeSession {
  setProxy(config: { mode: 'direct' | 'fixed_servers'; proxyRules?: string; proxyBypassRules?: string }): Promise<void>;
  closeAllConnections(): Promise<void>;
  clearHostResolverCache(): Promise<void>;
  resolveProxy(url: string): Promise<string>;
  fetch(url: string, init?: { redirect?: 'error'; cache?: 'no-store'; signal?: AbortSignal; headers?: Record<string, string> }): Promise<RuntimeFetchResponse>;
}

interface PersistedProfile {
  profileId: string;
  label: string;
  stickySessionId: string;
}

interface DesiredAssignment {
  scope: 'global' | 'profile';
  profileId?: string;
  mode: 'direct' | 'managed';
  providerId?: string;
  providerLocationId?: string;
}

interface PersistedRuntimeState {
  schemaVersion: typeof RUNTIME_STATE_SCHEMA_VERSION;
  profiles: PersistedProfile[];
  globalAssignment: DesiredAssignment;
  profileOverrides: DesiredAssignment[];
}

export interface ManagedRouteRuntimePublicProfile {
  profileId: string;
  label: string;
  status: ManagedRouteStatus;
  routeEpoch: number;
  directIp?: string;
  routedIp?: string;
  routedCity?: string;
  routedCountryCode?: string;
  relayFingerprint?: string;
  approximateCity?: boolean;
  proofExpiresAt?: number;
  verifiedAt?: number;
  reason?: string;
}

export interface ManagedRouteRuntimePublicState {
  providerState: 'ready' | 'provider_unavailable' | 'catalog_stale' | 'error';
  providerLabel: string;
  locations: Array<{
    providerId: string;
    providerLocationId: string;
    countryCode: string;
    countryName: string;
    city: string;
    available: boolean;
    relayFingerprint?: string;
    approximateCity?: boolean;
    proofExpiresAt?: number;
  }>;
  profiles: ManagedRouteRuntimePublicProfile[];
  assignmentVersion: number;
  globalLocationId?: string;
  profileOverrides: Record<string, string | 'direct'>;
}

function boundedText(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`invalid_${name}`);
  const normalized = value.trim();
  if (!normalized || normalized.length > max || /[\u0000-\u001f\u007f]/.test(normalized)) throw new Error(`invalid_${name}`);
  return normalized;
}

function profileIdFor(kind: 'session' | 'agent', ownerId: string): string {
  const id = boundedText(ownerId, `${kind}_id`, 256);
  return `${kind}-${createHash('sha256').update(id).digest('hex').slice(0, 20)}`;
}

function parseObservation(body: string, observedAt: number): ManagedRouteObservation {
  if (Buffer.byteLength(body, 'utf8') > MAX_PROOF_BYTES) throw new Error('route_proof_too_large');
  let value: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(body) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed as Record<string, unknown>;
  } catch {
    for (const line of body.split(/\r?\n/)) {
      const separator = line.indexOf('=');
      if (separator > 0) value[line.slice(0, separator)] = line.slice(separator + 1);
    }
  }
  const nested = value.geo && typeof value.geo === 'object' && !Array.isArray(value.geo)
    ? value.geo as Record<string, unknown>
    : {};
  const ip = String(value.ip || value.query || value.client_ip || '').trim();
  const countryCode = String(value.country_code || value.country || value.loc || nested.country_code || nested.country || '')
    .trim().slice(0, 2).toUpperCase();
  const city = String(value.city || nested.city || '').trim();
  const publicIpv4 = isIP(ip) === 4 ? ip : undefined;
  const publicIpv6 = isIP(ip) === 6 ? ip : undefined;
  return { ...(publicIpv4 ? { publicIpv4 } : {}), ...(publicIpv6 ? { publicIpv6 } : {}), countryCode, city, observedAt };
}

function readPersistedState(filePath: string): PersistedRuntimeState {
  const fallback: PersistedRuntimeState = {
    schemaVersion: RUNTIME_STATE_SCHEMA_VERSION,
    profiles: [],
    globalAssignment: { scope: 'global', mode: 'direct' },
    profileOverrides: [],
  };
  if (!existsSync(filePath)) return fallback;
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as PersistedRuntimeState;
    if (parsed.schemaVersion !== RUNTIME_STATE_SCHEMA_VERSION || !Array.isArray(parsed.profiles)
      || !parsed.globalAssignment || !Array.isArray(parsed.profileOverrides)) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

function writePersistedState(filePath: string, value: PersistedRuntimeState): void {
  const parent = path.dirname(filePath);
  mkdirSync(parent, { recursive: true });
  const temporary = path.join(parent, `${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  chmodSync(temporary, 0o600);
  renameSync(temporary, filePath);
  chmodSync(filePath, 0o600);
}

function desiredFromAssignment(assignment: RouteAssignment): DesiredAssignment {
  return {
    scope: assignment.scope,
    ...(assignment.profileId ? { profileId: assignment.profileId } : {}),
    mode: assignment.mode,
    ...(assignment.providerId ? { providerId: assignment.providerId } : {}),
    ...(assignment.providerLocationId ? { providerLocationId: assignment.providerLocationId } : {}),
  };
}

export function createManagedBrowserRouteRuntime(options: {
  userDataPath: string;
  encryption: ManagedRouteCredentialEncryption;
  sessionForPartition(partition: string): ManagedRouteRuntimeSession;
  routeService?: {
    baseUrl: string;
    appIdentity: { channel: 'prod' | 'dev'; version?: string; buildId?: string };
    request(url: string, init: ApexRouteServiceRequestInit): Promise<RuntimeFetchResponse>;
  };
  provider?: ManagedRouteProvider;
  shutdownProvider?: () => Promise<void>;
  applyWebRtcPolicy(partition: string, policy: typeof STRICT_WEBRTC_POLICY | 'default'): Promise<void>;
  setRequestAdmissionBlocked(partition: string, blocked: boolean, allowedUrl?: string): Promise<void>;
  prepareProfileSession?(identity: ManagedBrowserProfileIdentity): Promise<void>;
  publishState?(state: ManagedRouteRuntimePublicState): void;
  proofUrl?: string;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const proofUrl = options.proofUrl ?? DEFAULT_PROOF_URL;
  const statePath = path.join(options.userDataPath, 'managed-browser-routes.json');
  const entitlementStore = options.routeService ? createApexRouteEntitlementStore({
    filePath: path.join(options.userDataPath, 'managed-browser-route-entitlement.bin'),
    baseUrl: options.routeService.baseUrl,
    encryption: options.encryption,
    request: options.routeService.request,
    appIdentity: options.routeService.appIdentity,
    now,
  }) : null;
  const provider: ManagedRouteProvider = options.provider ?? (options.routeService ? createApexManagedRouteServiceClient({
    baseUrl: options.routeService.baseUrl,
    loadEntitlement: () => entitlementStore!.ensure(),
    request: options.routeService.request,
    now,
  }) : {
    providerId: APEX_MANAGED_ROUTE_PROVIDER_ID,
    async getLocations() { return { state: 'provider_unavailable' as const, locations: [], reason: 'route_service_unavailable' }; },
    async acquireRoute(): Promise<never> { throw new Error('route_service_unavailable'); },
  });
  const controllers = new Map<string, ReturnType<typeof createBrowserNetworkController>>();
  const proxyAuthorization = new Map<string, { username: string; password: string }>();
  const profileLabels = new Map<string, string>();
  const profileIdentities = new Map<string, ManagedBrowserProfileIdentity>();
  const preparation = new Map<string, Promise<void>>();
  const resolver = createBrowserProfileResolver({ maxProfiles: MAX_MANAGED_BROWSER_PROFILES });
  let desired = readPersistedState(statePath);
  let mutation: Promise<unknown> = Promise.resolve();
  let publishRouteState = (): void => {};

  const serialize = <T>(operation: () => T | Promise<T>): Promise<T> => {
    const next = mutation.then(operation, operation);
    mutation = next.then(() => undefined, () => undefined);
    return next;
  };

  const getController = (identity: ManagedBrowserProfileIdentity) => {
    const existing = controllers.get(identity.profileId);
    if (existing) return existing;
    const session = options.sessionForPartition(identity.partition);
    const controller = createBrowserNetworkController({
      session,
      profileId: identity.profileId,
      partition: identity.partition,
      healthUrl: proofUrl,
      timeoutMs: 15_000,
      persistState: async () => {},
      publishState: () => {},
      applyWebRtcPolicy: (policy) => options.applyWebRtcPolicy(identity.partition, policy),
      setRequestAdmissionBlocked: (blocked, allowedUrl) => options.setRequestAdmissionBlocked(identity.partition, blocked, allowedUrl),
    });
    controllers.set(identity.profileId, controller);
    return controller;
  };

  const prepare = (identity: ManagedBrowserProfileIdentity): Promise<void> => {
    getController(identity);
    const existing = preparation.get(identity.profileId);
    if (existing) return existing;
    const pending = Promise.resolve(options.prepareProfileSession?.(identity)).then(() => undefined);
    preparation.set(identity.profileId, pending);
    return pending;
  };

  const decodeClientAuthorization = (authorization: string): { username: string; password: string } => {
    const match = authorization.match(/^Basic\s+(.+)$/i);
    if (!match) throw new Error('profile_gateway_auth_invalid');
    const decoded = Buffer.from(match[1], 'base64').toString('utf8');
    const separator = decoded.indexOf(':');
    if (separator < 1) throw new Error('profile_gateway_auth_invalid');
    return { username: decoded.slice(0, separator), password: decoded.slice(separator + 1) };
  };

  const fetchObservation = async (identity: ManagedBrowserProfileIdentity): Promise<ManagedRouteObservation> => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 15_000);
    try {
      const response = await options.sessionForPartition(identity.partition).fetch(proofUrl, {
        redirect: 'error',
        cache: 'no-store',
        signal: abort.signal,
      });
      if (!response.ok) throw new Error(`route_proof_http_${response.status}`);
      return parseObservation(await response.text(), now());
    } finally {
      clearTimeout(timer);
    }
  };

  const withProofAdmission = async <T>(identity: ManagedBrowserProfileIdentity, operation: () => Promise<T>): Promise<T> => {
    await options.setRequestAdmissionBlocked(identity.partition, true, proofUrl);
    try {
      return await operation();
    } finally {
      await options.setRequestAdmissionBlocked(identity.partition, true);
    }
  };

  const observeBlockedDirect = async (identity: ManagedBrowserProfileIdentity): Promise<ManagedRouteObservation> => {
    const session = options.sessionForPartition(identity.partition);
    const controller = getController(identity);
    const setProxy = session.setProxy.bind(session);
    return withProofAdmission(identity, async () => {
      try {
        await setProxy({ mode: 'direct' });
        await session.closeAllConnections();
        await session.clearHostResolverCache();
        return await fetchObservation(identity);
      } finally {
        const receipt = await controller.block('transition_kill_switch', controller.getState().epoch);
        if (receipt.ok) throw new Error('route_block_failed');
      }
    });
  };

  const observeRouted = (identity: ManagedBrowserProfileIdentity & { providerId: string; providerLocationId: string }) => (
    withProofAdmission(identity, () => fetchObservation(identity))
  );

  const broker = createManagedBrowserRouteBroker({
    provider,
    now,
    engine: {
      async blockProfile(input) {
        proxyAuthorization.delete(input.partition);
        const controller = getController(profileIdentities.get(input.profileId)!);
        const receipt = await controller.block(input.reason, controller.getState().epoch);
        if (receipt.ok) throw new Error('route_block_failed');
      },
      async applyProfile(input) {
        proxyAuthorization.set(input.partition, decodeClientAuthorization(input.clientAuthorization));
        const controller = getController(profileIdentities.get(input.profileId)!);
        const receipt = await controller.apply({
          schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
          mode: 'fixed_proxy',
          proxyUrl: input.proxyUrl,
          strict: true,
        }, controller.getState().epoch, { holdAdmission: true });
        if (!receipt.ok) throw new Error(receipt.reason);
      },
      async activateProfile(input) {
        const controller = getController(profileIdentities.get(input.profileId)!);
        const receipt = await controller.activate(controller.getState().epoch);
        if (!receipt.ok) throw new Error(receipt.reason);
      },
      async setDirect(input) {
        proxyAuthorization.delete(input.partition);
        const controller = getController(profileIdentities.get(input.profileId)!);
        const receipt = await controller.disable(controller.getState().epoch);
        if (!receipt.ok) throw new Error(receipt.reason);
      },
    },
    async gatewayFactory(lease) {
      const upstream = lease.gateway.protocol === 'socks5h'
        ? { ...lease.gateway, protocol: 'socks5h' as const, remoteDns: true }
        : { ...lease.gateway, protocol: 'http' as const, remoteDns: false };
      const gateway = createProfileProxyGateway({ profileId: lease.profileId, upstream });
      const endpoint = await gateway.start();
      return {
        profileId: lease.profileId,
        proxyUrl: `http://${endpoint.host}:${endpoint.port}`,
        clientAuthorization: endpoint.clientAuthorization,
        stop: () => gateway.stop(),
      };
    },
    probeDirect: fetchObservation,
    probeBlockedDirect: observeBlockedDirect,
    probeRouted: observeRouted,
    onProfileChanged: () => publishRouteState(),
  });

  const ensureProfile = (profileId: string, label: string, stickySessionId?: string): ManagedBrowserProfileIdentity => {
    const existing = profileIdentities.get(profileId);
    if (existing) return { ...existing };
    const identity = broker.registerProfile(profileId, stickySessionId ? { stickySessionId } : undefined);
    profileIdentities.set(profileId, identity);
    profileLabels.set(profileId, boundedText(label, 'profile_label', 160));
    void options.setRequestAdmissionBlocked(identity.partition, true);
    void prepare(identity);
    return { ...identity };
  };

  ensureProfile(DEFAULT_MANAGED_BROWSER_PROFILE_ID, 'Default browser');
  for (const saved of desired.profiles.slice(0, MAX_MANAGED_BROWSER_PROFILES - 1)) {
    try { ensureProfile(saved.profileId, saved.label, saved.stickySessionId); } catch {}
  }

  const publicState = (): ManagedRouteRuntimePublicState => {
    const state = broker.getPublicState();
    const overrides: Record<string, string | 'direct'> = {};
    for (const assignment of state.profileOverrides) {
      if (assignment.profileId) overrides[assignment.profileId] = assignment.mode === 'managed'
        ? assignment.providerLocationId || 'direct'
        : 'direct';
    }
    return {
      providerState: state.providerState,
      providerLabel: provider.providerId === 'tor-free' ? 'Free Tor route' : 'Apex VPN',
      locations: state.locations.map((location) => ({
        providerId: location.providerId,
        providerLocationId: location.providerLocationId,
        countryCode: location.countryCode,
        countryName: location.countryName,
        city: location.city,
        available: location.available,
        ...('relayFingerprint' in location && typeof location.relayFingerprint === 'string' ? { relayFingerprint: location.relayFingerprint } : {}),
        ...('approximateCity' in location && typeof location.approximateCity === 'boolean' ? { approximateCity: location.approximateCity } : {}),
        ...('expiresAt' in location && typeof location.expiresAt === 'number' ? { proofExpiresAt: location.expiresAt } : {}),
      })),
      profiles: state.profiles.map((profile) => ({
        profileId: profile.profileId,
        label: profileLabels.get(profile.profileId) || profile.profileId,
        status: profile.status,
        routeEpoch: profile.routeEpoch,
        ...(profile.directIp ? { directIp: profile.directIp } : {}),
        ...(profile.proof ? {
          routedIp: profile.proof.publicIpv4 || profile.proof.publicIpv6,
          routedCountryCode: profile.proof.countryCode,
          routedCity: profile.proof.city,
          ...(profile.proof.relayFingerprint ? { relayFingerprint: profile.proof.relayFingerprint } : {}),
          ...(profile.proof.approximateCity !== undefined ? { approximateCity: profile.proof.approximateCity } : {}),
          ...(profile.proof.expiresAt ? { proofExpiresAt: profile.proof.expiresAt } : {}),
          verifiedAt: profile.proof.verifiedAt,
        } : {}),
        ...(profile.reason ? { reason: profile.reason } : {}),
      })),
      assignmentVersion: state.assignmentVersion,
      ...(state.globalAssignment.mode === 'managed' && state.globalAssignment.providerLocationId
        ? { globalLocationId: state.globalAssignment.providerLocationId }
        : {}),
      profileOverrides: overrides,
    };
  };

  const publish = () => options.publishState?.(publicState());
  publishRouteState = publish;

  const persist = (updateAssignments = true) => {
    const state = broker.getPublicState();
    desired = {
      schemaVersion: RUNTIME_STATE_SCHEMA_VERSION,
      profiles: [...profileIdentities.values()].map((identity) => ({
        profileId: identity.profileId,
        label: profileLabels.get(identity.profileId) || identity.profileId,
        stickySessionId: identity.stickySessionId,
      })),
      globalAssignment: updateAssignments ? desiredFromAssignment(state.globalAssignment) : desired.globalAssignment,
      profileOverrides: updateAssignments ? state.profileOverrides.map(desiredFromAssignment) : desired.profileOverrides,
    };
    writePersistedState(statePath, desired);
  };

  const connectProfiles = async (profileIds: string[]) => {
    for (const profileId of profileIds) {
      const identity = profileIdentities.get(profileId);
      if (!identity) continue;
      await prepare(identity);
      await broker.connectProfile(profileId);
      publish();
    }
  };

  const hasRestoredManagedIntent = () => desired.globalAssignment.mode === 'managed'
    || desired.profileOverrides.some((assignment) => assignment.mode === 'managed');

  const start = () => serialize(async () => {
    await broker.restoreAssignments({
      globalAssignment: desired.globalAssignment,
      profileOverrides: desired.profileOverrides,
    });
                                                                        
                                                                             
                                                                        
    await connectProfiles([...profileIdentities.keys()]);
                                                                              
                                                                             
                                                                                
                                                                            
    if (hasRestoredManagedIntent()) {
      await broker.refreshCatalog();
      await connectProfiles([...profileIdentities.keys()]);
    }
    publish();
    return publicState();
  });

  const assign = (input: {
    scope: 'global' | 'profile';
    profileId?: string;
    providerId: string;
    providerLocationId: string;
    expectedAssignmentVersion: number;
  }) => serialize(async () => {
    const receipt = await broker.setAssignment({ ...input, mode: 'managed' });
    if (!receipt.ok) throw new Error(receipt.reason);
    const ids = input.scope === 'global' ? [...profileIdentities.keys()] : [boundedText(input.profileId, 'profile_id', 128)];
    await connectProfiles(ids);
    persist();
    publish();
    return publicState();
  });

  const disable = (input: { scope: 'global' | 'profile'; profileId?: string; expectedAssignmentVersion: number }) => serialize(async () => {
    const receipt = await broker.setAssignment({ ...input, mode: 'direct' });
    if (!receipt.ok) throw new Error(receipt.reason);
    const ids = input.scope === 'global' ? [...profileIdentities.keys()] : [boundedText(input.profileId, 'profile_id', 128)];
    await connectProfiles(ids);
    persist();
    publish();
    return publicState();
  });

  const refresh = () => serialize(async () => {
    await broker.refreshCatalog();
    await connectProfiles([...profileIdentities.keys()]);
    publish();
    return publicState();
  });

  const bindVisibleTab = async (input: { sessionId: string; tabId: string }) => {
    boundedText(input.sessionId, 'session_id', 256);
    const profileId = DEFAULT_MANAGED_BROWSER_PROFILE_ID;
    const identity = ensureProfile(profileId, 'Default browser');
    const targetId = `visible:${input.sessionId}:${boundedText(input.tabId, 'tab_id', 160)}`;
    resolver.bindTab(targetId, profileId);
                                                                                
                                                                               
                                                                              
                                                                             
    await prepare(identity);
    return { profileId: identity.profileId, partition: identity.partition };
  };

  const releaseVisibleTab = (input: { sessionId: string; tabId: string }) => {
    resolver.releaseTab(`visible:${boundedText(input.sessionId, 'session_id', 256)}:${boundedText(input.tabId, 'tab_id', 160)}`);
  };

  const bindHeadlessTab = (input: { sessionId: string; tabId: string; agentId?: string; agentLabel?: string }) => serialize(async () => {
    const identity = bindHeadlessTabSync(input);
    await connectProfiles([identity.profileId]);
    persist(false);
    return { profileId: identity.profileId, partition: identity.partition };
  });

  function bindHeadlessTabSync(input: { sessionId: string; tabId: string; agentId?: string; agentLabel?: string }): ManagedBrowserProfileIdentity {
    const ownerId = input.agentId || input.sessionId;
    const kind = input.agentId ? 'agent' : 'session';
    const profileId = profileIdFor(kind, ownerId);
    const label = input.agentId ? (input.agentLabel || `Agent ${input.agentId.slice(0, 12)}`) : `Session ${input.sessionId.slice(0, 12)}`;
    const identity = ensureProfile(profileId, label);
    resolver.bindTab(`headless:${input.sessionId}:${boundedText(input.tabId, 'tab_id', 160)}`, profileId);
    return identity;
  }

  return {
    start,
    shutdown: async () => {
      await broker.shutdown();
      await options.shutdownProvider?.();
    },
    getState: publicState,
    refresh,
    assign,
    disable,
    bindVisibleTab,
    releaseVisibleTab,
    bindHeadlessTabSync,
    bindHeadlessTab,
    connectProfile: (profileId: string) => serialize(async () => {
      await connectProfiles([boundedText(profileId, 'profile_id', 128)]);
      publish();
      return publicState();
    }),
    getProfileAuthorization(partition: string) {
      const value = proxyAuthorization.get(partition);
      return value ? { ...value } : null;
    },
    getProfileIdentity(profileId: string) {
      const value = profileIdentities.get(profileId);
      return value ? { ...value } : null;
    },
  };
}
