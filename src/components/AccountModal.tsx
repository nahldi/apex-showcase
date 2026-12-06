                                                                             
                                                                            
                                                                      
import { useEffect, useState } from 'react';
import {
  User,
  LogOut,
  RefreshCw,
  ExternalLink,
  Check,
  AlertCircle,
  Crown,
  Building2,
  Gauge,
  Clock,
  Key,
  Copy,
  Loader2,
  LayoutDashboard,
  X,
} from 'lucide-react';
import { Modal, Button } from './ui';
import { useSessions } from '../stores/sessions';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';
import { resolveClaudeRateLimitResponse } from '../lib/claudeRateLimitRefresh';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Tab = 'overview' | 'usage' | 'plan' | 'tokens';

const TABS: { id: Tab; label: string; icon: typeof User }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'usage', label: 'Usage', icon: Gauge },
  { id: 'plan', label: 'Plan', icon: Crown },
  { id: 'tokens', label: 'Tokens', icon: Key },
];

export function AccountModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { auth, signIn, signOut, refreshAuth, profileNonce } = useSessions();
  const [tab, setTab] = useState<Tab>('overview');
  const [profile, setProfile] = useState<any>(null);
  const [tokenInfo, setTokenInfo] = useState<any>(null);
  const [orgs, setOrgs] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [rate, setRate] = useState<Record<string, string | null> | null>(null);
  const [loading, setLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    if (!auth.signedIn) return;
    setLoading(true);
    setError(null);
                                                                             
                                                                
    try {
                                                                                
                                                                           
                                                                            
                                                                                 
      try {
        const p = await window.api.account.profile();
        if (p.ok) {
          setProfile(p.profile);
          setTokenInfo(p.tokenInfo);
          if (!p.profile && (p as any).profileError) {
            setError(`Profile API: ${(p as any).profileError}`);
          }
        } else {
          setError(p.error || 'profile failed');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
      try {
        const o = await window.api.account.organizations();
        if (o.ok) setOrgs(o.data);
      } catch {                                                                       }
      try {
        const u = await window.api.account.usage();
        if (u.ok) setUsage(u.data);
      } catch {                       }
      try {
        const r = await window.api.account.rateLimits();
        const resolved = resolveClaudeRateLimitResponse(r);
        if (resolved.error) setError(resolved.error);
        else setRate(resolved.data || {});
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : String(cause));
      }
    } finally {
      setLoading(false);
    }
  }

                                                                                 
                                                                              
                                                                               
                                                                               
  useEffect(() => {
    if (open) refreshAuth();
  }, [open]);

                                                                               
                                                                               
                                                                            
                                                                        
  useEffect(() => {
    setProfile(null);
    setTokenInfo(null);
    setOrgs(null);
    setUsage(null);
    setRate(null);
  }, [profileNonce]);

  useEffect(() => {
    if (open && auth.signedIn) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, auth.signedIn, profileNonce]);

  async function onSignIn() {
    setError(null);
    setSigningIn(true);
    try {
      const r = await signIn();
      if (r.ok) load();
      else setError(r.error || 'sign-in failed');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigningIn(false);
    }
  }

  async function onSignOut() {
    if (!(await ask.confirm('Sign out of Claude?', { okLabel: 'Sign out', danger: true }))) return;
    await signOut();
    setProfile(null);
    setTokenInfo(null);
    setOrgs(null);
    setUsage(null);
    setRate(null);
  }

  if (!auth.signedIn) {
    return (
      <Modal open={open} onClose={onClose} title="Claude account" icon={<User size={15} className="text-accent" />}>
        <div className="flex flex-col items-center gap-3 py-10 text-center animate-fade-in">
          <div className="h-14 w-14 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <User size={24} className="text-accent" />
          </div>
          <div>
            <p className="text-sm font-medium text-text-primary">Not signed in</p>
            <p className="text-[12px] text-text-tertiary mt-0.5 max-w-xs leading-relaxed">
              Sign in with your Claude.ai account to chat on your plan. Tokens are stored encrypted on this machine.
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={onSignIn}
            loading={signingIn}
            leftIcon={<Key size={13} />}
            className="mt-1"
          >
            {signingIn ? 'Waiting for browser…' : 'Sign in with Claude'}
          </Button>
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 max-w-sm break-all text-left animate-fade-in">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}
          <button
            onClick={() => {
              onClose();
              window.dispatchEvent(new CustomEvent('cab:open-settings-page', { detail: 'account' }));
            }}
            className="text-[11px] text-text-tertiary hover:text-accent transition-colors mt-2"
          >
            Using GPT/Codex or Grok? Connect those accounts in Settings.
          </button>
        </div>
      </Modal>
    );
  }

  const orgName: string = profile?.organization_name || '';
                                                                              
                                                                                 
  const emailMatch = orgName.match(/([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i);
  const email =
    profile?.email ||
    profile?.user?.email ||
    emailMatch?.[1] ||
    'unknown';
  const name =
    profile?.full_name ||
    profile?.name ||
    profile?.user?.full_name ||
    (email !== 'unknown' ? email.split('@')[0] : orgName.replace(/'s Organization$/i, '') || 'unknown');
  const accountUuid =
    profile?.account_uuid ||
    profile?.uuid ||
    profile?.user?.uuid ||
    profile?.organization_uuid;
  const expiresAt = tokenInfo?.expiresAt ? new Date(tokenInfo.expiresAt) : null;
  const rolesList = Array.isArray(profile?.roles) ? profile.roles : null;
  const orgList: any[] =
    rolesList ||
    (profile?.organization_uuid
      ? [{
          uuid: profile.organization_uuid,
          name: profile.organization_name,
          role: profile.organization_role,
          workspace_uuid: profile.workspace_uuid,
          workspace_name: profile.workspace_name,
          workspace_role: profile.workspace_role,
        }]
      : Array.isArray(orgs)
      ? orgs
      : orgs?.organizations || orgs?.data || []);
  const primaryOrg = orgList[0];
  const orgRole = profile?.organization_role || primaryOrg?.role;
  const plan =
    profile?.plan ||
    primaryOrg?.organization_type ||
    primaryOrg?.plan ||
    (orgRole ? `Claude · ${orgRole}` : 'Claude (OAuth)');
  const initialLoading = loading && !profile;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Claude account"
      icon={<User size={15} className="text-accent" />}
      size="lg"
      footer={
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={load}
            disabled={loading}
            leftIcon={<RefreshCw size={11} className={loading ? 'animate-spin' : ''} />}
          >
            Refresh
          </Button>
          <Button variant="danger" size="sm" onClick={onSignOut} leftIcon={<LogOut size={11} />}>
            Sign out
          </Button>
        </div>
      }
    >
      {                             }
      <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-full bg-accent/15 border border-accent/30 text-accent flex items-center justify-center text-lg font-bold shrink-0">
          {(name[0] || '?').toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold text-text-primary truncate leading-tight">{name}</div>
          <div className="text-xs text-text-tertiary truncate font-mono">{email}</div>
        </div>
        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 h-[22px] px-2 rounded-full bg-accent/15 border border-accent/30 text-accent text-[11px] font-semibold">
            <Crown size={10} />
            <span className="truncate max-w-44">{plan}</span>
          </span>
          <span className="inline-flex items-center gap-1 h-[18px] px-1.5 rounded-full bg-success/10 border border-success/30 text-success text-[10px] font-semibold uppercase tracking-wider">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Active
          </span>
        </div>
      </div>

      {                    }
      <div className="flex items-center gap-1 mt-4 p-1 rounded-lg bg-bg-elevated border border-border-subtle" role="tablist" aria-label="Account sections">
        {TABS.map((t) => {
          const TIcon = t.icon;
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(t.id)}
              className={`flex-1 h-7 rounded-md text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                on ? 'bg-bg-overlay text-text-primary shadow-e1' : 'text-text-tertiary hover:text-text-secondary'
              }`}
            >
              <TIcon size={12} className={on ? 'text-accent' : ''} />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="pt-4">
        {error && (
          <div className="mb-3 flex items-start gap-2 text-[11px] text-warn bg-warn/10 border border-warn/30 rounded-lg px-3 py-2 animate-fade-in">
            <AlertCircle size={12} className="mt-0.5 shrink-0" />
            <span className="break-all flex-1 min-w-0">{error}</span>
          </div>
        )}

        {initialLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading account…
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-2.5 text-xs animate-fade-in">
                <Row label="Account UUID" value={accountUuid || '-'} mono copyable />
                <Row label="Email" value={email} copyable />
                <Row label="Plan" value={plan} icon={<Crown size={11} className="text-accent" />} />
                {expiresAt && (
                  <Row
                    label="Token expires"
                    value={expiresAt.toLocaleString()}
                    icon={<Clock size={11} className="text-text-tertiary" />}
                  />
                )}
                <Row label="OAuth scope" value={tokenInfo?.scope || '-'} mono />
                <Row
                  label="Refresh token"
                  value={tokenInfo?.refreshable ? 'present (auto-refresh)' : 'absent'}
                  icon={
                    tokenInfo?.refreshable ? (
                      <Check size={11} className="text-success" />
                    ) : (
                      <AlertCircle size={11} className="text-warn" />
                    )
                  }
                />
                {orgList.length > 0 && (
                  <div className="pt-2">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-1.5 flex items-center gap-1.5">
                      <Building2 size={11} />
                      Organizations ({orgList.length})
                    </div>
                    <div className="space-y-1.5">
                      {orgList.map((o: any, i: number) => (
                        <div key={i} className="rounded-lg bg-bg-panel border border-border-subtle px-3 py-2">
                          <div className="text-text-primary font-semibold truncate">
                            {o.name || o.organization_name || `Org ${i + 1}`}
                          </div>
                          <div className="text-[10px] text-text-muted font-mono truncate">
                            {o.uuid || o.organization_uuid || '-'}
                          </div>
                          {o.organization_type && (
                            <div className="text-[10px] text-text-tertiary mt-0.5">type: {o.organization_type}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'usage' && (
              <div className="space-y-4 text-xs animate-fade-in">
                <RateLimitGroup rate={rate} />
                {usage && (
                  <details className="text-[11px]">
                    <summary className="cursor-pointer text-text-muted hover:text-text-secondary uppercase tracking-wider font-semibold">
                      Raw usage statistics
                    </summary>
                    <pre className="mt-2 p-2 bg-bg-panel border border-border-subtle rounded-md whitespace-pre-wrap font-mono text-[10px] max-h-48 overflow-auto">
                      {JSON.stringify(usage, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            )}

            {tab === 'plan' && (
              <div className="space-y-3 text-xs animate-fade-in">
                <div className="rounded-xl bg-accent/10 border border-accent/30 p-3.5">
                  <div className="flex items-center gap-2 mb-1">
                    <Crown size={13} className="text-accent" />
                    <span className="text-sm font-semibold text-text-primary">{plan}</span>
                  </div>
                  <div className="text-[11px] text-text-tertiary leading-relaxed">
                    Authenticated via Claude.ai OAuth. Plan tier reflects your Anthropic console subscription.
                  </div>
                </div>
                <div className="rounded-xl bg-bg-panel border border-border-subtle p-3.5 space-y-2">
                  <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">
                    Manage subscription
                  </div>
                  <a
                    href="https://claude.ai/settings/account"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-accent hover:text-accent-hover text-[11px] transition-colors w-fit"
                  >
                    claude.ai account settings <ExternalLink size={9} />
                  </a>
                  <a
                    href="https://console.anthropic.com/settings/billing"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-accent hover:text-accent-hover text-[11px] transition-colors w-fit"
                  >
                    Anthropic console billing <ExternalLink size={9} />
                  </a>
                </div>
                {primaryOrg && (
                  <details className="rounded-xl bg-bg-panel border border-border-subtle p-3">
                    <summary className="cursor-pointer text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">
                      Primary org raw
                    </summary>
                    <pre className="text-[10px] mt-2 whitespace-pre-wrap break-all max-h-48 overflow-y-auto font-mono">
                      {JSON.stringify(primaryOrg, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            )}

            {tab === 'tokens' && (
              <div className="space-y-3 text-xs animate-fade-in">
                <div className="rounded-xl bg-bg-panel border border-border-subtle p-3.5 text-[11px] text-text-tertiary leading-relaxed">
                  Tokens are stored encrypted via OS keychain (DPAPI on Windows) in:
                  <code className="block mt-1.5 text-[10px] font-mono bg-bg-input border border-border-subtle rounded-md p-2 text-text-secondary">
                    %APPDATA%\Apex\tokens.bin
                  </code>
                  <span className="block mt-2">
                    Login survives app restarts AND app updates (rebuilds don't touch the userData folder).
                  </span>
                </div>
                <Row label="Scope" value={tokenInfo?.scope || '-'} mono />
                <Row
                  label="Expires"
                  value={expiresAt ? expiresAt.toLocaleString() : '-'}
                  icon={<Clock size={11} className="text-text-tertiary" />}
                />
                <Row
                  label="Auto-refresh"
                  value={tokenInfo?.refreshable ? 'Enabled' : 'Disabled'}
                  icon={
                    tokenInfo?.refreshable ? (
                      <Check size={11} className="text-success" />
                    ) : (
                      <AlertCircle size={11} className="text-warn" />
                    )
                  }
                />
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function Row({
  label,
  value,
  icon,
  mono,
  copyable,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  mono?: boolean;
  copyable?: boolean;
}) {
  const [copied, setCopied] = useState<false | 'copied' | 'failed'>(false);
  const safeTimeout = useSafeTimeout();
  async function copy() {
    try {
      await window.api.clipboard.writeText(value);
      setCopied('copied');
    } catch {
      setCopied('failed');                                                    
    }
    safeTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className="flex items-center gap-2 group">
      {icon}
      <span className="text-text-tertiary uppercase tracking-wider text-[10px] font-semibold min-w-32">
        {label}
      </span>
      <span className={`text-text-primary flex-1 truncate ${mono ? 'font-mono text-[11px]' : ''}`}>
        {value}
      </span>
      {copyable && (
        <button
          onClick={copy}
          className="p-1 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
          title={copied === 'failed' ? 'Copy failed' : 'Copy'}
          aria-label={copied === 'copied' ? 'Copied to clipboard' : copied === 'failed' ? 'Copy failed' : `Copy ${label} to clipboard`}
        >
          {copied === 'copied' ? (
            <Check size={11} className="text-success" />
          ) : copied === 'failed' ? (
            <X size={11} className="text-danger" />
          ) : (
            <Copy size={11} />
          )}
        </button>
      )}
    </div>
  );
}

function RateLimitGroup({ rate }: { rate: Record<string, string | null> | null }) {
  if (!rate || Object.keys(rate).length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <div className="h-12 w-12 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
          <Gauge size={20} className="text-text-muted" />
        </div>
        <p className="text-sm font-medium text-text-primary">No live data yet</p>
        <p className="text-[11px] text-text-tertiary max-w-xs leading-relaxed">
          Usage appears after a real Claude API-key response. <span className="text-text-secondary font-medium">Refresh</span> only
          re-reads the latest stored provider headers. Apex never sends a billing ping.
        </p>
      </div>
    );
  }
  const windows = ['5h', '7d', 'overage'];
  return (
    <div className="space-y-3">
      <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold flex items-center gap-1.5">
        <Gauge size={11} className="text-accent" />
        Plan usage limits
      </div>
      {windows.map((w) => {
        const status = rate[`anthropic-ratelimit-unified-${w}-status`];
        const util = rate[`anthropic-ratelimit-unified-${w}-utilization`];
        const reset = rate[`anthropic-ratelimit-unified-${w}-reset`];
        if (!status && !util && !reset) return null;
        const pct = util ? Math.round(parseFloat(util) * 100) : 0;
        const resetTime = reset ? new Date(parseInt(reset, 10) * 1000) : null;
        const labelMap: Record<string, string> = { '5h': 'Current session (5h)', '7d': 'Weekly (7d)', overage: 'Overage' };
        return (
          <div key={w} className="rounded-xl bg-bg-panel border border-border-subtle p-3.5">
            <div className="flex items-center justify-between mb-2">
              <div className="text-sm font-semibold text-text-primary">{labelMap[w]}</div>
              <span
                className={`text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded-full border ${
                  status === 'allowed'
                    ? 'bg-success/15 text-success border-success/30'
                    : 'bg-warn/15 text-warn border-warn/30'
                }`}
              >
                {status || '-'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div
                className="flex-1 h-2 bg-bg-input rounded-full overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label={`${labelMap[w]} utilization`}
              >
                <div
                  className={`h-full rounded-full transition-all ${pct > 80 ? 'bg-danger' : pct > 50 ? 'bg-warn' : 'bg-accent'}`}
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
              <span className="text-xs font-mono text-text-secondary tabular-nums w-12 text-right">{pct}%</span>
            </div>
            {resetTime && (
              <div className="text-[10px] text-text-muted mt-1.5 flex items-center gap-1">
                <Clock size={9} />
                Resets {resetTime.toLocaleString()}
              </div>
            )}
          </div>
        );
      })}
      {rate['anthropic-ratelimit-unified-fallback-percentage'] && (
        <div className="rounded-xl bg-bg-panel border border-border-subtle p-3.5">
          <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-1">Fallback</div>
          <div className="text-xs text-text-secondary">
            Fallback usage: {Math.round(parseFloat(rate['anthropic-ratelimit-unified-fallback-percentage']) * 100)}%
          </div>
          {rate['anthropic-ratelimit-unified-representative-claim'] && (
            <div className="text-[10px] text-text-muted mt-0.5">
              Plan: <span className="font-mono">{rate['anthropic-ratelimit-unified-representative-claim']}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
