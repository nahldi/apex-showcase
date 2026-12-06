import { randomUUID } from 'node:crypto';

export const BROWSER_ROUTE_SCHEMA_VERSION = 'browser_route_v1' as const;
export const DEFAULT_BROWSER_PROFILE_ID = 'default-shared' as const;
export const DEFAULT_BROWSER_PARTITION = 'persist:cab-browser' as const;
export const STRICT_WEBRTC_POLICY = 'disable_non_proxied_udp' as const;

export type BrowserRouteStatus = 'direct' | 'blocked' | 'applying' | 'verifying' | 'active';

export interface BrowserRouteConfig {
  schemaVersion: typeof BROWSER_ROUTE_SCHEMA_VERSION;
  mode: 'fixed_proxy';
  proxyUrl: string;
  strict: true;
}

export interface BrowserRouteState {
  schemaVersion: typeof BROWSER_ROUTE_SCHEMA_VERSION;
  profileId: string;
  partition: string;
  status: BrowserRouteStatus;
  epoch: number;
  config?: BrowserRouteConfig;
  reason?: string;
  updatedAt: number;
}

export type BrowserRouteReceipt =
  | { ok: true; state: BrowserRouteState }
  | { ok: false; state: BrowserRouteState; reason: string };

export interface BrowserRouteApplyOptions {
  holdAdmission?: boolean;
}

interface BrowserNetworkSession {
  setProxy(config: { mode: 'direct' | 'fixed_servers'; proxyRules?: string; proxyBypassRules?: string }): Promise<void>;
  closeAllConnections(): Promise<void>;
  clearHostResolverCache(): Promise<void>;
  resolveProxy(url: string): Promise<string>;
  fetch(url: string, init?: { redirect?: 'error'; cache?: 'no-store'; signal?: AbortSignal }): Promise<{ ok: boolean; status: number }>;
}

interface BrowserNetworkControllerOptions {
  session: BrowserNetworkSession;
  profileId?: string;
  partition?: string;
  healthUrl: string;
  timeoutMs: number;
  persistState(state: BrowserRouteState): Promise<void>;
  publishState(state: BrowserRouteState): void;
  applyWebRtcPolicy(policy: typeof STRICT_WEBRTC_POLICY | 'default'): Promise<void>;
  setRequestAdmissionBlocked(blocked: boolean, allowedUrl?: string): Promise<void>;
  initialState?: BrowserRouteState;
}

const BLACKHOLE_PROXY = 'http=127.0.0.1:9;https=127.0.0.1:9;socks=127.0.0.1:9';
const ALLOWED_CONFIG_KEYS = new Set(['schemaVersion', 'mode', 'proxyUrl', 'strict']);

function cloneConfig(config: BrowserRouteConfig): BrowserRouteConfig {
  return { ...config };
}

function cloneState(state: BrowserRouteState): BrowserRouteState {
  return { ...state, ...(state.config ? { config: cloneConfig(state.config) } : {}) };
}

function safeEpoch(value: unknown): number {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : 0;
}

export function validateBrowserRouteConfig(input: unknown):
  | { ok: true; config: BrowserRouteConfig }
  | { ok: false; reason: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'invalid_config' };
  const raw = input as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !ALLOWED_CONFIG_KEYS.has(key))) return { ok: false, reason: 'unknown_config_field' };
  if (raw.schemaVersion !== BROWSER_ROUTE_SCHEMA_VERSION || raw.mode !== 'fixed_proxy' || raw.strict !== true) {
    return { ok: false, reason: 'strict_fixed_proxy_required' };
  }
  if (typeof raw.proxyUrl !== 'string' || raw.proxyUrl.length > 2048) return { ok: false, reason: 'invalid_proxy_url' };

  try {
    const parsed = new URL(raw.proxyUrl);
    if (!['http:', 'https:', 'socks4:', 'socks5:'].includes(parsed.protocol)) return { ok: false, reason: 'unsupported_proxy_protocol' };
    if (parsed.username || parsed.password) return { ok: false, reason: 'proxy_credentials_not_allowed' };
    if (!parsed.hostname || (parsed.pathname !== '' && parsed.pathname !== '/') || parsed.search || parsed.hash) {
      return { ok: false, reason: 'invalid_proxy_url' };
    }
    if (!parsed.port || Number(parsed.port) < 1 || Number(parsed.port) > 65535) return { ok: false, reason: 'proxy_port_required' };
  } catch {
    return { ok: false, reason: 'invalid_proxy_url' };
  }

  return {
    ok: true,
    config: {
      schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
      mode: 'fixed_proxy',
      proxyUrl: raw.proxyUrl,
      strict: true,
    },
  };
}

export function createBrowserNetworkController(options: BrowserNetworkControllerOptions) {
  const timeoutMs = Math.max(100, Math.min(30_000, Math.trunc(options.timeoutMs || 0)));
  const profileId = String(options.profileId || DEFAULT_BROWSER_PROFILE_ID).trim();
  const partition = String(options.partition || DEFAULT_BROWSER_PARTITION).trim();
  if (!profileId || !partition) throw new Error('invalid_browser_route_identity');
  let state: BrowserRouteState = options.initialState
    ? cloneState({
        ...options.initialState,
        schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
        profileId,
        partition,
        epoch: safeEpoch(options.initialState.epoch),
      })
    : {
        schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
        profileId,
        partition,
        status: 'direct',
        epoch: 0,
        updatedAt: Date.now(),
      };
  let inFlight: { key: string; expectedEpoch: number; promise: Promise<BrowserRouteReceipt> } | null = null;
  let exclusiveTransition = false;

  const setState = async (next: BrowserRouteState): Promise<void> => {
    state = cloneState(next);
    await options.persistState(cloneState(state));
    options.publishState(cloneState(state));
  };

  const setProxyAndFlush = async (proxy: { mode: 'direct' | 'fixed_servers'; proxyRules?: string; proxyBypassRules?: string }) => {
    await options.session.setProxy(proxy);
    await options.session.closeAllConnections();
    await options.session.clearHostResolverCache();
  };

  const forceBlocked = async (epoch: number, config: BrowserRouteConfig | undefined, reason: string): Promise<BrowserRouteState> => {
    await options.setRequestAdmissionBlocked(true);
    try {
      await setProxyAndFlush({ mode: 'fixed_servers', proxyRules: BLACKHOLE_PROXY, proxyBypassRules: '<-loopback>' });
    } catch {
      reason = 'proxy_kill_switch_failed_request_admission_blocked';
    }
    try {
      await options.applyWebRtcPolicy(STRICT_WEBRTC_POLICY);
    } catch {
      reason = 'webrtc_kill_switch_failed';
    }
    const blocked: BrowserRouteState = {
      schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
      profileId,
      partition,
      status: 'blocked',
      epoch,
      ...(config ? { config: cloneConfig(config) } : {}),
      reason,
      updatedAt: Date.now(),
    };
    await setState(blocked);
    return blocked;
  };

  const apply = (input: unknown, expectedEpoch: number, applyOptions: BrowserRouteApplyOptions = {}): Promise<BrowserRouteReceipt> => {
    const validated = validateBrowserRouteConfig(input);
    if (!validated.ok) return Promise.resolve({ ok: false, state: cloneState(state), reason: validated.reason });
    const config = validated.config;
    const key = JSON.stringify({ config, holdAdmission: applyOptions.holdAdmission === true });
    if (inFlight && inFlight.key === key && inFlight.expectedEpoch === expectedEpoch) return inFlight.promise;
    if (exclusiveTransition) return Promise.resolve({ ok: false, state: cloneState(state), reason: 'route_busy' });
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch !== state.epoch) {
      return Promise.resolve({ ok: false, state: cloneState(state), reason: 'stale_epoch' });
    }

    const epoch = state.epoch + 1;
    exclusiveTransition = true;
    const promise = Promise.resolve().then(async (): Promise<BrowserRouteReceipt> => {
      try {
        await options.setRequestAdmissionBlocked(true);
        await setProxyAndFlush({ mode: 'fixed_servers', proxyRules: BLACKHOLE_PROXY, proxyBypassRules: '<-loopback>' });
        await options.applyWebRtcPolicy(STRICT_WEBRTC_POLICY);
        await setState({
          schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
          profileId,
          partition,
          status: 'blocked',
          epoch,
          config: cloneConfig(config),
          reason: 'transition_kill_switch',
          updatedAt: Date.now(),
        });
        await setState({
          schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
          profileId,
          partition,
          status: 'applying',
          epoch,
          config: cloneConfig(config),
          updatedAt: Date.now(),
        });
        await setProxyAndFlush({ mode: 'fixed_servers', proxyRules: config.proxyUrl, proxyBypassRules: '<-loopback>' });
        await setState({
          schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
          profileId,
          partition,
          status: 'verifying',
          epoch,
          config: cloneConfig(config),
          updatedAt: Date.now(),
        });

        const verificationUrl = new URL(options.healthUrl);
        verificationUrl.searchParams.set('__apex_route_verify', randomUUID());
        const verificationUrlString = verificationUrl.toString();
        const resolution = await options.session.resolveProxy(verificationUrlString);
        if (!resolution || /(?:^|;)\s*DIRECT(?:\s*;|$)/i.test(resolution)) throw new Error('direct_resolution');
        const expectedAuthority = new URL(config.proxyUrl).host.toLowerCase();
        const resolvedRoutes = resolution.split(';').map((route) => route.trim()).filter(Boolean);
        const exactConfiguredProxy = resolvedRoutes.length > 0 && resolvedRoutes.every((route) => {
          const match = route.match(/^(?:PROXY|HTTPS|SOCKS(?:4|5)?)\s+(\S+)$/i);
          return !!match && match[1].toLowerCase() === expectedAuthority;
        });
        if (!exactConfiguredProxy) throw new Error('unproved_resolution');

        const abort = new AbortController();
        const timer = setTimeout(() => abort.abort(), timeoutMs);
        try {
          await options.setRequestAdmissionBlocked(true, verificationUrlString);
          const response = await options.session.fetch(verificationUrlString, {
            redirect: 'error',
            cache: 'no-store',
            signal: abort.signal,
          });
          if (!response.ok) throw new Error(`health_status_${response.status}`);
        } finally {
          clearTimeout(timer);
        }

        await options.setRequestAdmissionBlocked(true);
        if (applyOptions.holdAdmission === true) {
          return { ok: true, state: cloneState(state) };
        }
        const active: BrowserRouteState = {
          schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
          profileId,
          partition,
          status: 'active',
          epoch,
          config: cloneConfig(config),
          updatedAt: Date.now(),
        };
        await setState(active);
        await options.setRequestAdmissionBlocked(false);
        return { ok: true, state: cloneState(active) };
      } catch {
        const blocked = await forceBlocked(epoch, config, 'verification_failed');
        return { ok: false, state: cloneState(blocked), reason: blocked.reason || 'verification_failed' };
      }
    }).finally(() => {
      if (inFlight?.promise === promise) inFlight = null;
      exclusiveTransition = false;
    });
    inFlight = { key, expectedEpoch, promise };
    return promise;
  };

  const activate = async (expectedEpoch: number): Promise<BrowserRouteReceipt> => {
    if (exclusiveTransition) return { ok: false, state: cloneState(state), reason: 'route_busy' };
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch !== state.epoch) {
      return { ok: false, state: cloneState(state), reason: 'stale_epoch' };
    }
    if (state.status !== 'verifying' || !state.config) {
      return { ok: false, state: cloneState(state), reason: 'route_not_prepared' };
    }
    exclusiveTransition = true;
    try {
      const active: BrowserRouteState = {
        ...state,
        status: 'active',
        reason: undefined,
        updatedAt: Date.now(),
      };
      await setState(active);
      await options.setRequestAdmissionBlocked(false);
      return { ok: true, state: cloneState(active) };
    } catch {
      const blocked = await forceBlocked(state.epoch, state.config, 'activation_failed');
      return { ok: false, state: cloneState(blocked), reason: blocked.reason || 'activation_failed' };
    } finally {
      exclusiveTransition = false;
    }
  };

  const disable = async (expectedEpoch: number): Promise<BrowserRouteReceipt> => {
    if (exclusiveTransition) return { ok: false, state: cloneState(state), reason: 'route_busy' };
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch !== state.epoch) {
      return { ok: false, state: cloneState(state), reason: 'stale_epoch' };
    }
    const epoch = state.epoch + 1;
    exclusiveTransition = true;
    try {
      await options.setRequestAdmissionBlocked(true);
      await setProxyAndFlush({ mode: 'direct' });
      await options.applyWebRtcPolicy('default');
      const direct: BrowserRouteState = {
        schemaVersion: BROWSER_ROUTE_SCHEMA_VERSION,
        profileId,
        partition,
        status: 'direct',
        epoch,
        updatedAt: Date.now(),
      };
      await setState(direct);
      await options.setRequestAdmissionBlocked(false);
      return { ok: true, state: cloneState(direct) };
    } catch {
      const blocked = await forceBlocked(epoch, state.config, 'direct_transition_failed');
      return { ok: false, state: cloneState(blocked), reason: blocked.reason || 'direct_transition_failed' };
    } finally {
      exclusiveTransition = false;
    }
  };

  const block = async (reason: string, expectedEpoch = state.epoch): Promise<BrowserRouteReceipt> => {
    if (exclusiveTransition) return { ok: false, state: cloneState(state), reason: 'route_busy' };
    if (!Number.isSafeInteger(expectedEpoch) || expectedEpoch !== state.epoch) {
      return { ok: false, state: cloneState(state), reason: 'stale_epoch' };
    }
    exclusiveTransition = true;
    try {
      const blocked = await forceBlocked(state.epoch + 1, state.config, reason || 'blocked');
      return { ok: false, state: cloneState(blocked), reason: blocked.reason || 'blocked' };
    } finally {
      exclusiveTransition = false;
    }
  };

  return {
    getState: () => cloneState(state),
    apply,
    activate,
    disable,
    block,
  };
}
