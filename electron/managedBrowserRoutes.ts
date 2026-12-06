import { createHash, randomUUID } from 'node:crypto';

export const MANAGED_ROUTE_SCHEMA_VERSION = 'managed_browser_route_v1' as const;
export const DEFAULT_MANAGED_CATALOG_MAX_AGE_MS = 15 * 60_000;
export const DEFAULT_DIRECT_PROOF_MAX_AGE_MS = 5 * 60_000;
export const MAX_MANAGED_BROWSER_PROFILES = 11;
export const DEFAULT_MANAGED_BROWSER_PROFILE_ID = 'default-shared';
export const DEFAULT_MANAGED_BROWSER_PARTITION = 'persist:cab-browser';

export type ManagedRouteStatus = 'direct' | 'connecting' | 'verifying' | 'active' | 'blocked' | 'provider_unavailable';
export type ManagedRouteCatalogState = 'ready' | 'provider_unavailable' | 'catalog_stale' | 'error';

export interface ManagedLocation {
  providerId: string;
  providerLocationId: string;
  countryCode: string;
  countryName: string;
  city: string;
  available: boolean;
  catalogUpdatedAt: number;
  entitlementReceipt: string;
  capabilities: string[];
}

export interface ManagedRouteCatalogReceipt {
  state: ManagedRouteCatalogState;
  locations: ManagedLocation[];
  catalogUpdatedAt?: number;
  reason?: string;
}

export interface RouteAssignment {
  scope: 'global' | 'profile';
  profileId?: string;
  mode: 'direct' | 'managed';
  providerId?: string;
  providerLocationId?: string;
  assignmentVersion: number;
}

export interface RouteProof {
  profileId: string;
  assignmentVersion: number;
  routeEpoch: number;
  providerId: string;
  providerLocationId: string;
  publicIpv4?: string;
  publicIpv6?: string;
  directIp: string;
  countryCode: string;
  city: string;
  verifiedAt: number;
  relayFingerprint?: string;
  approximateCity?: boolean;
  expiresAt?: number;
}

export interface ManagedBrowserProfileIdentity {
  profileId: string;
  partition: string;
  stickySessionId: string;
}

export interface ProviderRouteLease {
  providerId: string;
  profileId: string;
  providerLocationId: string;
  stickySessionId: string;
  expiresAt?: number;
  gateway: {
    host: string;
    port: number;
    username: string;
    password: string;
    protocol?: 'http' | 'socks5h';
    remoteDns?: boolean;
  };
  proof?: {
    publicIp: string;
    directIp: string;
    countryCode: string;
    city?: string;
    relayFingerprint: string;
    approximateCity: boolean;
    observedAt: number;
    expiresAt: number;
  };
  onInvalidated?(listener: (reason: string) => void): () => void;
  revoke(): Promise<void>;
}

export interface ManagedRouteProvider {
  providerId: string;
  getLocations(forceRefresh?: boolean): Promise<ManagedRouteCatalogReceipt>;
  acquireRoute(input: { profileId: string; providerLocationId: string; stickySessionId: string }): Promise<ProviderRouteLease>;
  revoke?(reason: string): Promise<void>;
}

export interface ProfileGatewayLease {
  profileId: string;
  proxyUrl: string;
  clientAuthorization: string;
  stop(): Promise<void>;
}

export interface ManagedRouteObservation {
  publicIpv4?: string;
  publicIpv6?: string;
  countryCode: string;
  city: string;
  observedAt: number;
}

export interface ManagedRouteEngine {
  blockProfile(input: { profileId: string; partition: string; routeEpoch: number; reason: string }): Promise<void>;
  applyProfile(input: { profileId: string; partition: string; routeEpoch: number; proxyUrl: string; clientAuthorization: string }): Promise<void>;
  activateProfile(input: { profileId: string; partition: string; routeEpoch: number; proof: RouteProof }): Promise<void>;
  setDirect(input: { profileId: string; partition: string; routeEpoch: number }): Promise<void>;
}

export interface ManagedProfilePublicState {
  profileId: string;
  partition: string;
  status: ManagedRouteStatus;
  assignmentVersion: number;
  routeEpoch: number;
  providerId?: string;
  providerLocationId?: string;
  directIp?: string;
  proof?: RouteProof;
  reason?: string;
}

interface ManagedProfileRuntime {
  identity: ManagedBrowserProfileIdentity;
  status: ManagedRouteStatus;
  assignmentVersion: number;
  routeEpoch: number;
  providerId?: string;
  providerLocationId?: string;
  directIp?: string;
  directBaseline?: { observation: ManagedRouteObservation; routeEpoch: number };
  proof?: RouteProof;
  reason?: string;
  providerLease?: ProviderRouteLease;
  providerInvalidationUnsubscribe?: () => void;
  gateway?: ProfileGatewayLease;
  renewalTimer?: ReturnType<typeof setTimeout>;
  materialized: boolean;
}

function normalizedId(value: string, name: string, max = 128): string {
  const id = String(value || '').trim();
  if (!id || id.length > max || /[\u0000-\u001f\u007f]/.test(id)) throw new Error(`invalid_${name}`);
  return id;
}

function normalizePlace(value: string): string {
  return String(value || '').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en-US').replace(/[^a-z0-9]/g, '');
}

function observedIp(observation: ManagedRouteObservation): string {
  return String(observation.publicIpv4 || observation.publicIpv6 || '').trim();
}

export function browserPartitionForProfile(profileId: string): string {
  const id = normalizedId(profileId, 'profile_id');
  if (id === DEFAULT_MANAGED_BROWSER_PROFILE_ID) return DEFAULT_MANAGED_BROWSER_PARTITION;
  const digest = createHash('sha256').update(id).digest('hex').slice(0, 24);
  return `persist:apex-browser-${digest}`;
}

function newProfileIdentity(profileId: string): ManagedBrowserProfileIdentity {
  const id = normalizedId(profileId, 'profile_id');
  return {
    profileId: id,
    partition: browserPartitionForProfile(id),
    stickySessionId: createHash('sha256').update(`${id}\0${randomUUID()}`).digest('hex').slice(0, 24),
  };
}

function cloneLocation(value: ManagedLocation): ManagedLocation {
  return { ...value, capabilities: [...value.capabilities] };
}

function cloneAssignment(value: RouteAssignment): RouteAssignment {
  return { ...value };
}

function cloneProof(value: RouteProof): RouteProof {
  return { ...value };
}

function publicProfile(value: ManagedProfileRuntime): ManagedProfilePublicState {
  return {
    profileId: value.identity.profileId,
    partition: value.identity.partition,
    status: value.status,
    assignmentVersion: value.assignmentVersion,
    routeEpoch: value.routeEpoch,
    ...(value.providerId ? { providerId: value.providerId } : {}),
    ...(value.providerLocationId ? { providerLocationId: value.providerLocationId } : {}),
    ...(value.directIp ? { directIp: value.directIp } : {}),
    ...(value.proof ? { proof: cloneProof(value.proof) } : {}),
    ...(value.reason ? { reason: value.reason } : {}),
  };
}

export function createManagedBrowserRouteBroker(options: {
  provider: ManagedRouteProvider;
  engine: ManagedRouteEngine;
  gatewayFactory(lease: ProviderRouteLease): Promise<ProfileGatewayLease>;
  probeDirect(profile: ManagedBrowserProfileIdentity): Promise<ManagedRouteObservation>;
  probeBlockedDirect?(profile: ManagedBrowserProfileIdentity): Promise<ManagedRouteObservation>;
  probeRouted(input: ManagedBrowserProfileIdentity & { providerId: string; providerLocationId: string }): Promise<ManagedRouteObservation>;
  now?: () => number;
  maxProfiles?: number;
  catalogMaxAgeMs?: number;
  directProofMaxAgeMs?: number;
  routeRenewalLeadMs?: number;
  onProfileChanged?(): void;
}) {
  const now = options.now ?? Date.now;
  const maxProfiles = Math.max(1, Math.min(MAX_MANAGED_BROWSER_PROFILES, Math.trunc(options.maxProfiles ?? MAX_MANAGED_BROWSER_PROFILES)));
  const catalogMaxAgeMs = Math.max(30_000, Math.min(24 * 60 * 60_000, options.catalogMaxAgeMs ?? DEFAULT_MANAGED_CATALOG_MAX_AGE_MS));
  const directProofMaxAgeMs = Math.max(30_000, Math.min(15 * 60_000, options.directProofMaxAgeMs ?? DEFAULT_DIRECT_PROOF_MAX_AGE_MS));
  const routeRenewalLeadMs = Math.max(10, Math.min(5 * 60_000, Math.trunc(options.routeRenewalLeadMs ?? 30_000)));
  const profiles = new Map<string, ManagedProfileRuntime>();
  const profileOverrides = new Map<string, RouteAssignment>();
  let globalAssignment: RouteAssignment = { scope: 'global', mode: 'direct', assignmentVersion: 0 };
  let assignmentVersion = 0;
  let catalog: ManagedRouteCatalogReceipt = { state: 'provider_unavailable', locations: [] };
  let mutation: Promise<unknown> = Promise.resolve();

  const serialize = <T>(operation: () => T | Promise<T>): Promise<T> => {
    const next = mutation.then(operation, operation);
    mutation = next.then(() => undefined, () => undefined);
    return next;
  };

  const registerProfile = (profileId: string, restored?: { stickySessionId?: string }): ManagedBrowserProfileIdentity => {
    const id = normalizedId(profileId, 'profile_id');
    const existing = profiles.get(id);
    if (existing) return { ...existing.identity };
    if (profiles.size >= maxProfiles) throw new Error('profile_limit_reached');
    const generated = newProfileIdentity(id);
    const identity = restored?.stickySessionId
      ? { ...generated, stickySessionId: normalizedId(restored.stickySessionId, 'sticky_session_id', 128) }
      : generated;
    profiles.set(id, { identity, status: 'direct', assignmentVersion, routeEpoch: 0, materialized: false });
    return { ...identity };
  };

  const resolveAssignment = (profileId: string): RouteAssignment => {
    const id = normalizedId(profileId, 'profile_id');
    return cloneAssignment(profileOverrides.get(id) ?? globalAssignment);
  };

  const refreshCatalog = async (): Promise<ManagedRouteCatalogReceipt> => {
    try {
      const next = await options.provider.getLocations(true);
      const locations = next.locations.map(cloneLocation);
      const oldest = locations.reduce((value, location) => Math.min(value, location.catalogUpdatedAt), Number.POSITIVE_INFINITY);
      const stale = locations.length > 0 && (oldest > now() || now() - oldest > catalogMaxAgeMs);
      catalog = stale
        ? { state: 'catalog_stale', locations, catalogUpdatedAt: Number.isFinite(oldest) ? oldest : undefined, reason: 'catalog_stale' }
        : { ...next, locations };
    } catch {
      catalog = { state: 'error', locations: [], reason: 'catalog_load_failed' };
    }
    return { ...catalog, locations: catalog.locations.map(cloneLocation) };
  };

  const setAssignment = async (input: {
    scope: 'global' | 'profile';
    profileId?: string;
    mode: 'direct' | 'managed';
    providerId?: string;
    providerLocationId?: string;
    expectedAssignmentVersion: number;
  }): Promise<{ ok: true; assignmentVersion: number; assignment: RouteAssignment } | { ok: false; assignmentVersion: number; reason: string }> => serialize(() => {
    if (!Number.isSafeInteger(input.expectedAssignmentVersion) || input.expectedAssignmentVersion !== assignmentVersion) {
      return { ok: false as const, assignmentVersion, reason: 'stale_assignment_version' };
    }
    if (input.scope === 'profile' && !profiles.has(normalizedId(input.profileId || '', 'profile_id'))) {
      return { ok: false as const, assignmentVersion, reason: 'profile_not_registered' };
    }
    if (input.mode === 'managed') {
      if (catalog.state !== 'ready') return { ok: false as const, assignmentVersion, reason: catalog.state };
      if (input.providerId !== options.provider.providerId) return { ok: false as const, assignmentVersion, reason: 'provider_unavailable' };
      const location = catalog.locations.find((item) => item.providerLocationId === input.providerLocationId && item.available);
      if (!location) return { ok: false as const, assignmentVersion, reason: 'location_unavailable' };
    }
    assignmentVersion += 1;
    const assignment: RouteAssignment = {
      scope: input.scope,
      ...(input.scope === 'profile' ? { profileId: normalizedId(input.profileId || '', 'profile_id') } : {}),
      mode: input.mode,
      ...(input.mode === 'managed' ? { providerId: input.providerId, providerLocationId: input.providerLocationId } : {}),
      assignmentVersion,
    };
    if (assignment.scope === 'global') {
      globalAssignment = assignment;
      profileOverrides.clear();
    } else {
      profileOverrides.set(assignment.profileId!, assignment);
    }
    return { ok: true as const, assignmentVersion, assignment: cloneAssignment(assignment) };
  });

  const restoreAssignments = async (input: {
    globalAssignment: Omit<RouteAssignment, 'assignmentVersion'>;
    profileOverrides: Array<Omit<RouteAssignment, 'assignmentVersion'>>;
  }): Promise<void> => serialize(() => {
    const normalizeRestored = (
      assignment: Omit<RouteAssignment, 'assignmentVersion'>,
      scope: 'global' | 'profile',
    ): RouteAssignment => {
      if (assignment.scope !== scope) throw new Error('restored_assignment_scope_invalid');
      const restored: RouteAssignment = {
        scope,
        ...(scope === 'profile' ? { profileId: normalizedId(assignment.profileId || '', 'profile_id') } : {}),
        mode: assignment.mode,
        assignmentVersion: 0,
      };
      if (assignment.mode === 'managed') {
        restored.providerId = normalizedId(assignment.providerId || '', 'provider_id');
        restored.providerLocationId = normalizedId(assignment.providerLocationId || '', 'provider_location_id');
      }
      return restored;
    };
    const restoredGlobal = normalizeRestored(input.globalAssignment, 'global');
    const restoredOverrides = input.profileOverrides.map((assignment) => normalizeRestored(assignment, 'profile'));
    for (const assignment of restoredOverrides) {
      if (!profiles.has(assignment.profileId!)) throw new Error('restored_profile_not_registered');
    }
    assignmentVersion = 0;
    globalAssignment = restoredGlobal;
    profileOverrides.clear();
    for (const assignment of restoredOverrides) profileOverrides.set(assignment.profileId!, assignment);
  });

  const stopRuntimeRoute = async (profile: ManagedProfileRuntime): Promise<void> => {
    if (profile.renewalTimer) clearTimeout(profile.renewalTimer);
    const gateway = profile.gateway;
    const providerLease = profile.providerLease;
    const providerInvalidationUnsubscribe = profile.providerInvalidationUnsubscribe;
    profile.renewalTimer = undefined;
    profile.gateway = undefined;
    profile.providerLease = undefined;
    profile.providerInvalidationUnsubscribe = undefined;
    providerInvalidationUnsubscribe?.();
    await Promise.allSettled([gateway?.stop(), providerLease?.revoke()].filter((value): value is Promise<void> => Boolean(value)));
  };

  const connectProfile = (profileId: string, forceRenewal = false): Promise<
    | { ok: true; status: 'active' | 'direct'; profile: ManagedBrowserProfileIdentity; proof?: RouteProof; directIp?: string }
    | { ok: false; status: 'blocked' | 'provider_unavailable'; profile: ManagedBrowserProfileIdentity; reason: string }
  > => serialize(async () => {
    const id = normalizedId(profileId, 'profile_id');
    const profile = profiles.get(id);
    if (!profile) throw new Error('profile_not_registered');
    const assignment = resolveAssignment(id);
    const renewalDirectIp = forceRenewal
      && profile.materialized
      && profile.status === 'active'
      && profile.proof
      && profile.providerId === assignment.providerId
      && profile.providerLocationId === assignment.providerLocationId
      ? profile.proof.directIp
      : undefined;
    if (!forceRenewal && profile.materialized && profile.assignmentVersion === assignment.assignmentVersion) {
      if (assignment.mode === 'direct' && profile.status === 'direct') {
        return { ok: true, status: 'direct', profile: { ...profile.identity }, ...(profile.directIp ? { directIp: profile.directIp } : {}) };
      }
      if (assignment.mode === 'managed' && profile.status === 'active' && profile.proof
        && profile.providerId === assignment.providerId
        && profile.providerLocationId === assignment.providerLocationId) {
        return { ok: true, status: 'active', profile: { ...profile.identity }, proof: cloneProof(profile.proof) };
      }
    }
    const routeEpoch = profile.routeEpoch + 1;
    profile.routeEpoch = routeEpoch;
    profile.assignmentVersion = assignment.assignmentVersion;
    profile.proof = undefined;
    profile.materialized = false;
    profile.reason = 'transition_kill_switch';
    profile.status = 'connecting';
    await options.engine.blockProfile({ profileId: id, partition: profile.identity.partition, routeEpoch, reason: 'transition_kill_switch' });
    await stopRuntimeRoute(profile);

    if (assignment.mode === 'direct') {
      try {
        profile.directBaseline = undefined;
        await options.engine.setDirect({ profileId: id, partition: profile.identity.partition, routeEpoch });
        let nextDirectIp: string | undefined;
        try {
          const direct = await options.probeDirect({ ...profile.identity });
          const observedDirectIp = observedIp(direct);
          const age = now() - direct.observedAt;
          if (observedDirectIp && age >= 0 && age <= directProofMaxAgeMs) {
            nextDirectIp = observedDirectIp;
            profile.directBaseline = { observation: { ...direct }, routeEpoch };
          }
        } catch {
                                                                                          
        }
        profile.status = 'direct';
        profile.materialized = true;
        profile.directIp = nextDirectIp || undefined;
        profile.reason = undefined;
        profile.providerId = undefined;
        profile.providerLocationId = undefined;
        return { ok: true, status: 'direct', profile: { ...profile.identity }, ...(nextDirectIp ? { directIp: nextDirectIp } : {}) };
      } catch {
        profile.status = 'blocked';
        profile.reason = 'direct_transition_failed';
        return { ok: false, status: 'blocked', profile: { ...profile.identity }, reason: profile.reason };
      }
    }

    if (catalog.state !== 'ready') {
      profile.status = catalog.state === 'provider_unavailable' ? 'provider_unavailable' : 'blocked';
      profile.reason = catalog.state;
      return { ok: false, status: profile.status, profile: { ...profile.identity }, reason: profile.reason };
    }
    const location = catalog.locations.find((item) => item.providerId === assignment.providerId
      && item.providerLocationId === assignment.providerLocationId && item.available);
    if (!location) {
      profile.status = 'blocked';
      profile.reason = 'location_unavailable';
      return { ok: false, status: 'blocked', profile: { ...profile.identity }, reason: profile.reason };
    }

    try {
      let directIp = renewalDirectIp || profile.directIp;
      let directBaseline = profile.directBaseline;
      const hasUsableDirectBaseline = (baseline: typeof profile.directBaseline, routeEpochs: number[]): boolean => {
        const directAge = baseline ? now() - baseline.observation.observedAt : Number.POSITIVE_INFINITY;
        return Boolean(baseline && routeEpochs.includes(baseline.routeEpoch)
          && directAge >= 0 && directAge <= directProofMaxAgeMs && observedIp(baseline.observation));
      };
      if (!renewalDirectIp && !hasUsableDirectBaseline(directBaseline, [routeEpoch - 1])) {
        try {
          const freshDirect = await (options.probeBlockedDirect ?? options.probeDirect)({ ...profile.identity });
          const freshDirectIp = observedIp(freshDirect);
          const freshAge = now() - freshDirect.observedAt;
          if (freshDirectIp && freshAge >= 0 && freshAge <= directProofMaxAgeMs) {
            directBaseline = { observation: { ...freshDirect }, routeEpoch };
            profile.directBaseline = directBaseline;
          }
        } catch {
                                                                                              
        }
      }
      if (!renewalDirectIp && !hasUsableDirectBaseline(directBaseline, [routeEpoch - 1, routeEpoch])) {
        profile.status = 'blocked';
        profile.reason = 'direct_proof_required';
        return { ok: false, status: 'blocked', profile: { ...profile.identity }, reason: profile.reason };
      }
      if (!renewalDirectIp) directIp = observedIp(directBaseline!.observation);
      if (!directIp) throw new Error('route_direct_ip_unproved');
      const providerLease = await options.provider.acquireRoute({
        profileId: id,
        providerLocationId: location.providerLocationId,
        stickySessionId: profile.identity.stickySessionId,
      });
      if (providerLease.expiresAt !== undefined
        && (!Number.isSafeInteger(providerLease.expiresAt) || providerLease.expiresAt <= now())) {
        throw new Error('route_lease_expiry_invalid');
      }
      profile.providerLease = providerLease;
      let leaseInvalidated = false;
      const invalidateLease = () => {
        if (profile.providerLease !== providerLease || leaseInvalidated) return;
        leaseInvalidated = true;
        const invalidationEpoch = profile.routeEpoch + 1;
        profile.routeEpoch = invalidationEpoch;
        profile.status = 'blocked';
        profile.materialized = false;
        profile.proof = undefined;
        profile.reason = 'provider_route_invalidated';
        const invalidatedGateway = profile.gateway;
        profile.gateway = undefined;
        void invalidatedGateway?.stop().catch(() => undefined);
        const baseline = profile.directBaseline;
        const baselineAge = baseline ? now() - baseline.observation.observedAt : Number.POSITIVE_INFINITY;
        if (baseline && baselineAge >= 0 && baselineAge <= directProofMaxAgeMs && observedIp(baseline.observation)) {
          profile.directBaseline = { observation: { ...baseline.observation }, routeEpoch: invalidationEpoch };
        }
        try { options.onProfileChanged?.(); } catch {}
        const block = options.engine.blockProfile({
          profileId: id,
          partition: profile.identity.partition,
          routeEpoch: invalidationEpoch,
          reason: profile.reason,
        }).catch(() => undefined);
        void block.then(() => serialize(async () => {
          if (profile.providerLease !== providerLease) return;
          await stopRuntimeRoute(profile);
          try { options.onProfileChanged?.(); } catch {}
        }));
      };
      profile.providerInvalidationUnsubscribe = providerLease.onInvalidated?.(invalidateLease);
      if (leaseInvalidated || profile.providerLease !== providerLease) throw new Error('provider_route_invalidated');
      const gateway = await options.gatewayFactory(providerLease);
      if (leaseInvalidated || profile.providerLease !== providerLease) throw new Error('provider_route_invalidated');
      profile.gateway = gateway;
      profile.providerId = location.providerId;
      profile.providerLocationId = location.providerLocationId;
      profile.directIp = directIp;
      await options.engine.applyProfile({
        profileId: id,
        partition: profile.identity.partition,
        routeEpoch,
        proxyUrl: gateway.proxyUrl,
        clientAuthorization: gateway.clientAuthorization,
      });
      if (leaseInvalidated || profile.providerLease !== providerLease) throw new Error('provider_route_invalidated');
      profile.status = 'verifying';
      const routed = await options.probeRouted({
        ...profile.identity,
        providerId: location.providerId,
        providerLocationId: location.providerLocationId,
      });
      const routedIp = observedIp(routed);
      if (leaseInvalidated || profile.providerLease !== providerLease) throw new Error('provider_route_invalidated');
      if (!routedIp) throw new Error('route_ip_unproved');
      if (routedIp === directIp) throw new Error('route_ip_unchanged');
      const requiresExactCity = location.capabilities.includes('city');
      if (routed.countryCode.toUpperCase() !== location.countryCode.toUpperCase()
        || (requiresExactCity && normalizePlace(routed.city) !== normalizePlace(location.city))) throw new Error('route_location_mismatch');
      const proof: RouteProof = {
        profileId: id,
        assignmentVersion: assignment.assignmentVersion,
        routeEpoch,
        providerId: location.providerId,
        providerLocationId: location.providerLocationId,
        ...(routed.publicIpv4 ? { publicIpv4: routed.publicIpv4 } : {}),
        ...(routed.publicIpv6 ? { publicIpv6: routed.publicIpv6 } : {}),
        directIp,
        countryCode: routed.countryCode.toUpperCase(),
        city: routed.city,
        verifiedAt: routed.observedAt,
        ...(providerLease.proof?.relayFingerprint ? { relayFingerprint: providerLease.proof.relayFingerprint } : {}),
        ...(providerLease.proof ? { approximateCity: providerLease.proof.approximateCity, expiresAt: providerLease.proof.expiresAt } : {}),
      };
      await options.engine.activateProfile({ profileId: id, partition: profile.identity.partition, routeEpoch, proof: cloneProof(proof) });
      if (leaseInvalidated || profile.providerLease !== providerLease) throw new Error('provider_route_invalidated');
      profile.status = 'active';
      profile.materialized = true;
      profile.proof = proof;
      profile.reason = undefined;
      if (providerLease.expiresAt !== undefined) {
        const delay = Math.max(1_000, providerLease.expiresAt - now() - routeRenewalLeadMs);
        const timer = setTimeout(() => {
          if (profile.providerLease !== providerLease) return;
          const publishRenewal = () => {
            try { options.onProfileChanged?.(); } catch {}
          };
          void connectProfile(id, true).then(publishRenewal, publishRenewal);
        }, delay);
        timer.unref?.();
        profile.renewalTimer = timer;
      }
      return { ok: true, status: 'active', profile: { ...profile.identity }, proof: cloneProof(proof) };
    } catch (error) {
      await stopRuntimeRoute(profile);
      profile.status = 'blocked';
      profile.materialized = false;
      profile.reason = error instanceof Error ? error.message : 'route_verification_failed';
      await options.engine.blockProfile({ profileId: id, partition: profile.identity.partition, routeEpoch, reason: profile.reason });
      return { ok: false, status: 'blocked', profile: { ...profile.identity }, reason: profile.reason };
    }
  });

  const revokeProvider = (reason: string): Promise<void> => serialize(async () => {
    await options.provider.revoke?.(reason);
    for (const profile of profiles.values()) {
      if (!profile.providerId && !profile.providerLease && !profile.gateway) continue;
      profile.routeEpoch += 1;
      profile.status = 'blocked';
      profile.materialized = false;
      profile.reason = reason || 'provider_revoked';
      profile.proof = undefined;
      await options.engine.blockProfile({
        profileId: profile.identity.profileId,
        partition: profile.identity.partition,
        routeEpoch: profile.routeEpoch,
        reason: profile.reason,
      });
      await stopRuntimeRoute(profile);
    }
    catalog = { state: 'provider_unavailable', locations: [], reason: reason || 'provider_revoked' };
  });

  const shutdown = (): Promise<void> => serialize(async () => {
    for (const profile of profiles.values()) await stopRuntimeRoute(profile);
  });

  return {
    refreshCatalog,
    registerProfile,
    resolveAssignment,
    restoreAssignments,
    setAssignment,
    connectProfile,
    revokeProvider,
    shutdown,
    getPublicState: () => ({
      schemaVersion: MANAGED_ROUTE_SCHEMA_VERSION,
      providerId: options.provider.providerId,
      providerState: catalog.state,
      catalogUpdatedAt: catalog.catalogUpdatedAt,
      locations: catalog.locations.map(cloneLocation),
      assignmentVersion,
      globalAssignment: cloneAssignment(globalAssignment),
      profileOverrides: [...profileOverrides.values()].map(cloneAssignment),
      profiles: [...profiles.values()].map(publicProfile),
    }),
  };
}

export function createBrowserProfileResolver(options: { maxProfiles?: number } = {}) {
  const maxProfiles = Math.max(1, Math.min(MAX_MANAGED_BROWSER_PROFILES, Math.trunc(options.maxProfiles ?? MAX_MANAGED_BROWSER_PROFILES)));
  const profiles = new Map<string, ManagedBrowserProfileIdentity>();
  const targets = new Map<string, ManagedBrowserProfileIdentity>();

  const ensureProfile = (profileId: string): ManagedBrowserProfileIdentity => {
    const id = normalizedId(profileId, 'profile_id');
    const existing = profiles.get(id);
    if (existing) return existing;
    if (profiles.size >= maxProfiles) throw new Error('profile_limit_reached');
    const identity = newProfileIdentity(id);
    profiles.set(id, identity);
    return identity;
  };

  const bind = (targetId: string, identity: ManagedBrowserProfileIdentity): ManagedBrowserProfileIdentity => {
    const target = normalizedId(targetId, 'browser_target_id');
    const existing = targets.get(target);
    if (existing && existing.profileId !== identity.profileId) throw new Error('profile_binding_immutable');
    targets.set(target, identity);
    return { ...identity };
  };

  const resolveOwner = (targetId: string): ManagedBrowserProfileIdentity | null => {
    const target = targets.get(normalizedId(targetId, 'browser_target_id'));
    return target ? { ...target } : null;
  };

  return {
    bindTab(tabId: string, profileId: string) {
      return bind(tabId, ensureProfile(profileId));
    },
    resolvePopup(openerTabId: string, popupId: string) {
      const owner = resolveOwner(openerTabId);
      if (!owner) throw new Error('profile_owner_missing');
      return bind(popupId, owner);
    },
    resolveDownload(tabId: string) {
      return resolveOwner(tabId);
    },
    resolveWorker(tabId: string, workerId: string) {
      const owner = resolveOwner(tabId);
      if (!owner) throw new Error('profile_owner_missing');
      return bind(workerId, owner);
    },
    resolveExtension(profileId: string) {
      return { ...ensureProfile(profileId) };
    },
    releaseTab(tabId: string) {
      targets.delete(normalizedId(tabId, 'browser_target_id'));
    },
    getProfile(profileId: string) {
      const profile = profiles.get(normalizedId(profileId, 'profile_id'));
      return profile ? { ...profile } : null;
    },
  };
}
