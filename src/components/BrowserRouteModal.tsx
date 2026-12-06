import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Globe2, MapPin, Route, ShieldCheck } from 'lucide-react';
import { Badge, Button, ErrorState, Modal, Select, Spinner, StateOrb, Switch } from './ui';

export type ManagedRouteModalStatus = 'direct' | 'connecting' | 'verifying' | 'active' | 'blocked' | 'provider_unavailable';

export interface ManagedRouteModalLocation {
  providerId: string;
  providerLocationId: string;
  countryCode: string;
  countryName: string;
  city: string;
  available: boolean;
  relayFingerprint?: string;
  approximateCity?: boolean;
  proofExpiresAt?: number;
}

export interface ManagedRouteModalProfile {
  profileId: string;
  label: string;
  status: ManagedRouteModalStatus;
  routeEpoch: number;
  directIp?: string;
  routedIp?: string;
  routedCountryCode?: string;
  routedCity?: string;
  relayFingerprint?: string;
  approximateCity?: boolean;
  verifiedAt?: number;
  reason?: string;
}

export interface ManagedRouteModalState {
  providerState: 'ready' | 'provider_unavailable' | 'catalog_stale' | 'error';
  providerLabel: string;
  locations: ManagedRouteModalLocation[];
  profiles: ManagedRouteModalProfile[];
  assignmentVersion: number;
  globalLocationId?: string;
  profileOverrides: Record<string, string | 'direct'>;
}

export interface ManagedRouteModalClient {
  getState(): Promise<ManagedRouteModalState>;
  apply(input: {
    scope: 'global' | 'profile';
    profileId?: string;
    providerId: string;
    providerLocationId: string;
    expectedAssignmentVersion: number;
  }): Promise<ManagedRouteModalState>;
  disable(input: {
    scope: 'global' | 'profile';
    profileId?: string;
    expectedAssignmentVersion: number;
  }): Promise<ManagedRouteModalState>;
  onChanged?(callback: (state: ManagedRouteModalState) => void): () => void;
  refresh?(): Promise<ManagedRouteModalState>;
}

interface Props {
  open: boolean;
  onClose: () => void;
  client?: ManagedRouteModalClient;
}

const FALLBACK_STATE: ManagedRouteModalState = {
  providerState: 'provider_unavailable',
  providerLabel: 'Free Tor route',
  locations: [],
  profiles: [],
  assignmentVersion: 0,
  profileOverrides: {},
};

const STATUS: Record<ManagedRouteModalStatus, {
  label: string;
  badge: 'neutral' | 'accent' | 'success' | 'warn' | 'danger';
  orb: 'idle' | 'working' | 'searching' | 'blocked';
  description: string;
}> = {
  direct: {
    label: 'Direct',
    badge: 'neutral',
    orb: 'idle',
    description: 'This browser uses the normal network connection.',
  },
  connecting: {
    label: 'Connecting',
    badge: 'accent',
    orb: 'working',
    description: 'Traffic is blocked while this browser changes location.',
  },
  verifying: {
    label: 'Verifying',
    badge: 'warn',
    orb: 'searching',
    description: 'Apex is checking the public IP and selected city.',
  },
  active: {
    label: 'Active',
    badge: 'success',
    orb: 'idle',
    description: 'This browser uses the verified location below.',
  },
  blocked: {
    label: 'Blocked',
    badge: 'danger',
    orb: 'blocked',
    description: 'Traffic stays stopped because the selected location could not be proved.',
  },
  provider_unavailable: {
    label: 'Unavailable',
    badge: 'danger',
    orb: 'blocked',
    description: 'The free Tor route is unavailable. Assigned traffic stays blocked instead of falling back to direct.',
  },
};

function formatVerifiedAt(value?: number): string {
  if (!value) return 'NOT VERIFIED';
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function friendlyRouteError(cause: unknown): string {
  const reason = cause instanceof Error ? cause.message : String(cause || '');
  if (/location.*(?:unavailable|expired|stale)/i.test(reason)) return 'That exit is no longer available. Pick a fresh location and try again.';
  if (/proof|verify|bootstrap|not_tor/i.test(reason)) return 'Apex could not prove this Tor route. Traffic remains blocked.';
  if (/limit|capacity|busy/i.test(reason)) return 'Browser VPN is at its safe profile limit. Turn off another routed profile first.';
  if (/provider|catalog|runtime|bundle/i.test(reason)) return 'Free Tor routing is unavailable right now. Assigned traffic remains blocked.';
  return 'Browser VPN could not complete that change. Assigned traffic remains blocked.';
}

export function BrowserRouteModal({ open, onClose, client }: Props) {
  const [state, setState] = useState<ManagedRouteModalState>(FALLBACK_STATE);
  const [loading, setLoading] = useState(false);
  const [operation, setOperation] = useState<'apply' | 'disable' | 'refresh' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scope, setScope] = useState<'global' | 'profile'>('global');
  const [profileId, setProfileId] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [locationId, setLocationId] = useState('');
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (!client) {
      setState(FALLBACK_STATE);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    const off = client.onChanged?.((next) => {
      if (alive) setState(next);
    });
    void client.getState()
      .then((next) => {
        if (!alive) return;
        setState(next);
        const firstProfile = next.profiles[0];
        if (firstProfile) setProfileId((current) => current || firstProfile.profileId);
        const selected = next.locations.find((location) => location.providerLocationId === next.globalLocationId)
          ?? next.locations.find((location) => location.available);
        if (selected) {
          setCountryCode(selected.countryCode);
          setLocationId(selected.providerLocationId);
          setEnabled(Boolean(next.globalLocationId));
        }
      })
      .catch((cause) => {
        if (alive) setError(friendlyRouteError(cause));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      off?.();
    };
  }, [client, open]);

  const countries = useMemo(() => {
    const seen = new Map<string, string>();
    for (const location of state.locations) {
      if (location.available) seen.set(location.countryCode, location.countryName);
    }
    return [...seen].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [state.locations]);

  const cities = useMemo(
    () => state.locations.filter((location) => location.available && location.countryCode === countryCode)
      .sort((a, b) => a.city.localeCompare(b.city)),
    [countryCode, state.locations],
  );

  const selectedProfile = state.profiles.find((profile) => profile.profileId === profileId) ?? state.profiles[0];
  const visibleProfile = scope === 'profile'
    ? selectedProfile
    : state.profiles.find((profile) => profile.profileId === 'default-shared') ?? state.profiles[0];
  const presentation = STATUS[visibleProfile?.status ?? (state.providerState === 'ready' ? 'direct' : 'provider_unavailable')];
  const ready = state.providerState === 'ready';
  const transitioning = operation !== null || visibleProfile?.status === 'connecting' || visibleProfile?.status === 'verifying';

  useEffect(() => {
    const assigned = scope === 'global' ? state.globalLocationId : state.profileOverrides[profileId];
    const managedLocationId = assigned && assigned !== 'direct' ? assigned : undefined;
    setEnabled(Boolean(managedLocationId));
    if (!managedLocationId) return;
    const location = state.locations.find((item) => item.providerLocationId === managedLocationId);
    if (!location) return;
    setCountryCode(location.countryCode);
    setLocationId(location.providerLocationId);
  }, [profileId, scope, state.globalLocationId, state.locations, state.profileOverrides]);

  async function applyRoute() {
    if (!client || !ready || !locationId || (scope === 'profile' && !profileId)) return;
    setOperation('apply');
    setError(null);
    try {
      const selected = state.locations.find((location) => location.providerLocationId === locationId);
      if (!selected) throw new Error('Selected Tor exit is no longer available.');
      const next = await client.apply({
        scope,
        ...(scope === 'profile' ? { profileId } : {}),
        providerId: selected.providerId,
        providerLocationId: selected.providerLocationId,
        expectedAssignmentVersion: state.assignmentVersion,
      });
      setState(next);
      setEnabled(true);
    } catch (cause) {
      setError(friendlyRouteError(cause));
    } finally {
      setOperation(null);
    }
  }

  async function disableRoute() {
    if (!client || (scope === 'profile' && !profileId)) return;
    setOperation('disable');
    setError(null);
    try {
      const next = await client.disable({
        scope,
        ...(scope === 'profile' ? { profileId } : {}),
        expectedAssignmentVersion: state.assignmentVersion,
      });
      setState(next);
      setEnabled(false);
    } catch (cause) {
      setError(friendlyRouteError(cause));
    } finally {
      setOperation(null);
    }
  }

  async function refreshLocations() {
    if (!client?.refresh) return;
    setOperation('refresh');
    setError(null);
    try {
      setState(await client.refresh());
    } catch (cause) {
      setError(friendlyRouteError(cause));
    } finally {
      setOperation(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Browser VPN"
      icon={<Route size={15} className="text-accent" />}
      size="md"
      disableBackdropClose={operation !== null}
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={operation !== null}>
            Close
          </Button>
          <Button
            variant={enabled ? 'danger' : 'secondary'}
            size="sm"
            onClick={() => void disableRoute()}
            loading={operation === 'disable'}
            disabled={!client || !enabled || transitioning}
          >
            Turn off
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => void applyRoute()}
            loading={operation === 'apply'}
            disabled={!client || !ready || !locationId || transitioning || (scope === 'profile' && !profileId)}
            leftIcon={<ShieldCheck size={13} />}
          >
            Connect
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="flex min-h-56 items-center justify-center gap-2 text-xs text-text-tertiary">
          <Spinner size={14} label="Loading Browser VPN" />
          Loading Browser VPN...
        </div>
      ) : state.providerState !== 'ready' ? (
        <div className="flex flex-col gap-4">
          <ErrorState
            icon={<Globe2 size={20} />}
            title="Free Tor route unavailable"
            description="A routed profile stays blocked. Browsers not assigned to Tor stay direct. No account, payment, key, or server setup is required."
            onRetry={client?.refresh ? () => void refreshLocations() : undefined}
            retryLabel={operation === 'refresh' ? 'Checking...' : 'Check again'}
          />
          <section aria-label="Current public IP" className="rounded-lg bg-bg-elevated px-3 py-3 shadow-[inset_0_0_0_1px_var(--hairline)]">
            <p className="t-micro text-text-muted">CURRENT DIRECT IP</p>
            <p className="mt-1 truncate font-mono text-xs tabular-nums text-text-primary">{visibleProfile?.directIp || 'Not measured'}</p>
          </section>
          {error && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <section aria-label="Free browser routing" className="rounded-lg bg-bg-elevated px-3 py-3 shadow-[inset_0_0_0_1px_var(--hairline),inset_0_1px_0_var(--hairline-lit)]">
            <div className="flex items-center justify-between gap-3">
              <span className="eyebrow">FREE BUILT-IN ROUTE</span>
              <Badge variant="neutral">TOR</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-text-tertiary">
              Pick a country and a currently proven approximate city, then connect. No account, payment, key, or server address.
            </p>
          </section>

          <section aria-label="Browser VPN status" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="eyebrow">Route status</span>
              <Badge variant={presentation.badge}>{presentation.label}</Badge>
            </div>
            <div className="rounded-lg bg-bg-elevated px-3 py-3 shadow-[inset_0_0_0_1px_var(--hairline),inset_0_1px_0_var(--hairline-lit)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <StateOrb state={presentation.orb} label={presentation.label} />
                  <p className="mt-2 text-xs leading-relaxed text-text-tertiary">{presentation.description}</p>
                </div>
                <Switch
                  checked={enabled}
                  onCheckedChange={(next) => {
                    if (next) void applyRoute();
                    else void disableRoute();
                  }}
                  aria-label="Turn Browser VPN on or off"
                  disabled={transitioning}
                />
              </div>
            </div>
          </section>

          <section aria-label="Browser assignment" className="flex flex-col gap-3">
            <div>
              <span className="eyebrow">Who uses this location</span>
              <p className="mt-1 text-xs leading-relaxed text-text-tertiary">
                Global covers all agent browsers. A profile override stays independent and can use another Tor exit at the same time.
              </p>
            </div>
            <Select
              label="Apply to"
              value={scope}
              onChange={(event) => setScope(event.target.value as 'global' | 'profile')}
            >
              <option value="global">All agent browsers</option>
              <option value="profile">One agent browser</option>
            </Select>
            {scope === 'profile' && (
              <Select label="Agent browser profile" value={profileId} onChange={(event) => setProfileId(event.target.value)}>
                {state.profiles.map((profile) => (
                  <option key={profile.profileId} value={profile.profileId}>{profile.label}</option>
                ))}
              </Select>
            )}
          </section>

          <section aria-label="VPN location" className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <MapPin size={14} className="text-accent" aria-hidden="true" />
              <span className="eyebrow">Location</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Country"
                value={countryCode}
                onChange={(event) => {
                  const nextCountry = event.target.value;
                  const first = state.locations.find((location) => location.available && location.countryCode === nextCountry);
                  setCountryCode(nextCountry);
                  setLocationId(first?.providerLocationId ?? '');
                }}
              >
                {countries.map((country) => <option key={country.code} value={country.code}>{country.name}</option>)}
              </Select>
              <Select label="Approximate city" value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                {cities.map((location) => (
                  <option key={location.providerLocationId} value={location.providerLocationId}>
                    {location.city}{location.approximateCity === false ? '' : ' (live exit)'}
                  </option>
                ))}
              </Select>
            </div>
            <p className="text-[11px] leading-relaxed text-text-muted">
              Cities appear only while Apex has a fresh routed IP and relay proof. IP location is approximate, so an unproved or stale city disappears.
            </p>
          </section>

          <section aria-label="Public IP proof" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <span className="eyebrow">Public IP proof</span>
              <span className="t-micro tabular-nums text-text-dim">{formatVerifiedAt(visibleProfile?.verifiedAt)}</span>
            </div>
            <div className="grid grid-cols-2 overflow-hidden rounded-lg bg-bg-elevated shadow-[inset_0_0_0_1px_var(--hairline)]">
              <div className="min-w-0 border-r border-border-subtle px-3 py-3">
                <p className="t-micro text-text-muted">DIRECT IP</p>
                <p className="mt-1 truncate font-mono text-xs tabular-nums text-text-primary">{visibleProfile?.directIp || 'Not measured'}</p>
              </div>
              <div className="min-w-0 px-3 py-3">
                <p className="t-micro text-text-muted">ROUTED IP</p>
                <p className="mt-1 truncate font-mono text-xs tabular-nums text-text-primary">{visibleProfile?.routedIp || 'Not verified'}</p>
                {(visibleProfile?.routedCountryCode || visibleProfile?.routedCity) && (
                  <p className="mt-1 text-[11px] text-text-tertiary">
                    {[visibleProfile.routedCity, visibleProfile.routedCountryCode].filter(Boolean).join(', ')}
                    {visibleProfile.approximateCity === false ? '' : ' · approximate'}
                  </p>
                )}
              </div>
            </div>
            {visibleProfile?.relayFingerprint && (
              <p className="truncate font-mono text-[10px] text-text-dim" title={visibleProfile.relayFingerprint}>
                EXIT {visibleProfile.relayFingerprint}
              </p>
            )}
          </section>

          <div className="rounded-lg border border-border-subtle bg-bg-panel px-3 py-3 text-xs leading-relaxed text-text-tertiary">
            Browser VPN covers assigned Apex browser tabs, downloads, extension traffic, popups, and agent browser workers. It is not Tor Browser,
            so it does not include Tor Browser fingerprint defenses. Chat, provider connections, Windows, and other apps keep their normal path.
            HTTPS is strongly recommended because HTTP can be observed after the Tor exit. Some sites block Tor or show a CAPTCHA.
          </div>

          {(error || visibleProfile?.reason) && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">{error || visibleProfile?.reason}</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
