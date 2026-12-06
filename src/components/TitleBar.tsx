import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Minus,
  Square,
  X,
  Search,
  User,
  Settings as SettingsIcon,
  LogOut,
  HelpCircle,
  Crown,
  Languages,
  Palette,
  AppWindow,
  AlertTriangle,
  ChevronDown,
  Check,
  Plus,
  Loader2,
  Info,
  Download,
  RotateCw,
  Github,
  Copy,
  CloudOff,
} from 'lucide-react';
import { Tooltip } from './Tooltip';
import { focusRing } from './ui/cn';
import { useSessions } from '../stores/sessions';
import { stagePercentFromUpdaterState } from '../lib/updateStageProgress';
import { usePrompt } from '../lib/useNativePrompt';
import { useToast } from './ToastProvider';
import { useBinding } from '../lib/keybindings';
import { useAccountActions, accountLabel, PlanBadge } from './AccountSwitcher';
import { MobilePortalButton } from './MobilePortalButton';
import { providerLabel } from '../lib/models';
import { providerAuthPresentation } from '../../electron/providerAuthState';
import type { GrokAuthStatus, KimiAuthStatus } from '../types';

interface Props {
  onOpenSettings: () => void;
  onOpenCmdPalette: () => void;
  onOpenHelp?: () => void;
  onOpenAbout?: () => void;
}

export function TitleBar({ onOpenCmdPalette, onOpenSettings, onOpenHelp, onOpenAbout }: Props) {
  const ask = usePrompt();
  const { toast } = useToast();
  const paletteBind = useBinding('palette');
  const auth = useSessions((s) => s.auth);
  const refreshAuth = useSessions((s) => s.refreshAuth);
  const claudeAccounts = useSessions((s) => s.accounts);
  const refreshClaudeAccounts = useSessions((s) => s.refreshAccounts);
  const openaiAccounts = useSessions((s) => s.openaiAccounts);
  const openaiInferenceVerified = useSessions((s) => s.openaiInferenceVerified);
  const openaiNeedsReauth = useSessions((s) => s.openaiNeedsReauth);
  const refreshOpenAIAccounts = useSessions((s) => s.refreshOpenAIAccounts);
  const acct = useAccountActions();
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const [lang, setLang] = useState<string>('en-US');
                                                                           
                                                                            
                                                                           
                         
  function refreshLang() {
    window.api.settings
      .get()
      .then((s: any) => {
        if (typeof s?.displayLanguage === 'string') setLang(s.displayLanguage);
      })
      .catch(() => {});
  }
  useEffect(() => {
    refreshLang();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

                                                                                 
                                                                                   
                                                                              
                                                                                  
                                                                                 
                                                                                 
                                                                     
  const [wco, setWco] = useState(() => {
    try {
      return !!(navigator as any).windowControlsOverlay?.visible;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const o = (navigator as any).windowControlsOverlay;
    if (!o?.addEventListener) return;
    const onGeo = () => setWco(!!o.visible);
    o.addEventListener('geometrychange', onGeo);
    return () => {
      try {
        o.removeEventListener('geometrychange', onGeo);
      } catch {}
    };
  }, []);

                                                                                 
                                                                              
                                                                              
                                                                              
                                                                       
                                                  
  const [isMax, setIsMax] = useState(false);
  useEffect(() => {
    if (wco) return;                                                      
    const check = () => {
      try {
        setIsMax(
          Math.abs(window.outerWidth - window.screen.availWidth) <= 2
          && Math.abs(window.outerHeight - window.screen.availHeight) <= 2,
        );
      } catch {}
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, [wco]);

                                                                                     
                                        
  const [updateInfo, setUpdateInfo] = useState<{ hasUpdate: boolean; staged?: boolean; latest?: string; halfApplied?: boolean; halfAsar?: string; halfRes?: string; rollbackAvailable?: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    const probe = async () => {
      try {
        const r = await window.api.app.updateStatus();
        if (alive && r) setUpdateInfo({ hasUpdate: !!r.hasUpdate, staged: r.staged, latest: r.latest, halfApplied: (r as any).halfApplied, halfAsar: (r as any).halfAppliedAsarVersion, halfRes: (r as any).halfAppliedResourceVersion, rollbackAvailable: (r as any).rollbackAvailable });
      } catch {}
    };
    void probe();
    const t = setInterval(probe, 15 * 60_000);
    const onState = window.api.app.onUpdaterState?.((state) => {
                                                                                  
                                                                                 
                                                                         
      if (state.state === 'staging') {
        setUpdating((u) => (u === 'idle' ? 'staging' : u));
                                                                               
                                                                         
                                                               
        setStagePercent(stagePercentFromUpdaterState(state));
        return;
      }
      if (state.state === 'staged' || state.state === 'error' || state.state === 'half-applied') {
        setUpdating((u) => (u === 'staging' ? 'idle' : u));
        setStagePercent(null);
        if (state.state === 'error' && state.error) setUpdateErr(String(state.error));
        if (state.state === 'staged') setUpdateErr(null);
        void probe();
      }
    });
    return () => {
      alive = false;
      clearInterval(t);
      onState?.();
    };
  }, []);
  const updateReady = !!updateInfo?.hasUpdate || !!updateInfo?.staged;
                                                                                     
                                           
  const [updating, setUpdating] = useState<'idle' | 'staging' | 'restarting'>('idle');
                                                                               
                                                                                
                                                    
  const [stagePercent, setStagePercent] = useState<number | null>(null);
                                                                               
                                                                          
                                                         
  const [updateErr, setUpdateErr] = useState<string | null>(null);
  const updateStaged = !!updateInfo?.staged;
  async function oneClickStage() {
    setUpdating('staging');
    setStagePercent(null);
    setUpdateErr(null);
    try {
      const r = await window.api.app.stageUpdate();
      if (r?.error) {
        setUpdateErr(String(r.error));
        setUpdating('idle');
        return;
      }
      const s = await window.api.app.updateStatus().catch(() => null);
      if (s) setUpdateInfo({ hasUpdate: !!s.hasUpdate, staged: s.staged, latest: s.latest, halfApplied: (s as any).halfApplied, halfAsar: (s as any).halfAppliedAsarVersion, halfRes: (s as any).halfAppliedResourceVersion, rollbackAvailable: (s as any).rollbackAvailable });
    } catch (e) {
      setUpdateErr(e instanceof Error ? e.message : 'Update failed');
    }
    setUpdating('idle');
  }
                                                                                   
                                                                                   
                                                                              
                                                                 
  const halfApplied = !!updateInfo?.halfApplied;

                                                                           
                                                                           
  const [offline, setOffline] = useState(false);
  const [offlineReason, setOfflineReason] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.api.offline
      ?.get()
      .then((s) => {
        if (!cancelled && s) {
          setOffline(!!s.offline);
          setOfflineReason(s.reason || null);
        }
      })
      .catch(() => {});
    const unsubscribe = window.api.offline?.onOffline((s) => {
      setOffline(!!s?.offline);
      setOfflineReason(s?.reason || null);
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);
  async function halfAppliedReapply() {
    setUpdating('staging');
    setStagePercent(null);
    setUpdateErr(null);
    try {
      const st = await window.api.app.updateStatus().catch(() => null);
      if (!st?.staged) {
        const r = await window.api.app.stageUpdate();
        if (r?.error) { setUpdateErr(String(r.error)); setUpdating('idle'); return; }
      }
      setUpdating('restarting');
      const applied = await window.api.app.applyUpdate();                         
      if (!applied?.ok) throw new Error(applied?.error || 'Re-apply failed');
    } catch (e) {
      setUpdateErr(e instanceof Error ? e.message : 'Re-apply failed');
      setUpdating('idle');
    }
  }
  async function halfAppliedRollback() {
    setUpdating('restarting');
    setUpdateErr(null);
    try {
      const rolledBack = await window.api.app.rollbackUpdate();                         
      if (!rolledBack?.ok) throw new Error(rolledBack?.error || 'Rollback failed');
    } catch (e) {
      setUpdateErr(e instanceof Error ? e.message : 'Rollback failed');
      setUpdating('idle');
    }
  }
  async function oneClickRestart() {
    setUpdating('restarting');
    setUpdateErr(null);
    try {
      const applied = await window.api.app.applyUpdate();                         
      if (!applied?.ok) throw new Error(applied?.error || 'Restart failed');
    } catch (e) {
      setUpdateErr(e instanceof Error ? e.message : 'Restart failed');
      setUpdating('idle');
    }
  }
  const langLabel: Record<string, string> = {
    'en-US': 'English (US)',
    'en-GB': 'English (UK)',
    es: 'Español',
    fr: 'Français',
    de: 'Deutsch',
    ja: '日本語',
    zh: '中文',
  };

  const setAcctError = acct.setError;
                                                                               
                                                                            
                                                                              
                                                                                   
  const [xaiStatus, setXaiStatus] = useState<GrokAuthStatus | null | 'error'>(null);
  const [kimiAuth, setKimiAuth] = useState<KimiAuthStatus | null | 'error'>(null);
  useEffect(() => {
    if (accountOpen) {
      void refreshOpenAIAccounts();
      void refreshClaudeAccounts();
      void refreshAuth();
      refreshLang();
      window.api.grok?.status?.().then(setXaiStatus).catch(() => setXaiStatus('error'));
      window.api.claude?.kimiStatus?.().then(setKimiAuth).catch(() => setKimiAuth('error'));
    }
    else setAcctError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountOpen, refreshOpenAIAccounts, setAcctError]);

                                                                              
                                                                                
  const activeOpenAI = openaiAccounts.find((account) => account.active);
  const openaiAuthPresentation = providerAuthPresentation({
    hasSavedAccount: openaiAccounts.length > 0,
    inferenceVerified: openaiInferenceVerified,
    needsReauth: openaiNeedsReauth });
  const hasActiveAccount = auth.signedIn || openaiAuthPresentation.connected;
  const initial = (activeOpenAI?.email || (auth.signedIn ? 'Claude' : '')).trim().charAt(0).toUpperCase();

                                                                   
  const identity = auth.signedIn
    ? {
        name: auth.mode === 'oauth' ? 'Claude subscription' : 'Claude Console API key',
        caption: providerLabel('claude'),
        plan: undefined,
      }
    : activeOpenAI
      ? { name: accountLabel(activeOpenAI), caption: providerLabel('openai'), plan: activeOpenAI.planType }
      : null;

                                                                               
                                                                                
                                                                         
  function oauthCaption(s: { signedIn: boolean; mode: 'oauth' | 'cli' | 'apikey' | 'none' } | null | 'error'): { text: string; ok: boolean } {
    if (s === 'error') return { text: 'Status unavailable', ok: false };
    if (!s) return { text: 'Checking…', ok: false };
    if (!s.signedIn) return { text: 'Not signed in', ok: false };
    return { text: s.mode === 'apikey' ? 'Signed in with an API key' : 'Signed in', ok: true };
  }
  const xaiCap = oauthCaption(xaiStatus);
  const kimiCap = oauthCaption(kimiAuth);

                                                            
  function openaiCaption(state: ReturnType<typeof providerAuthPresentation>['state']): string {
    if (state === 'connected') return 'ChatGPT subscription';
    if (state === 'needs-reauth') return 'Sign-in expired';
    if (state === 'unverified') return 'Not checked yet';
    return 'Not signed in';
  }

  useEffect(() => {
    if (!accountOpen) return;
    function onDown(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setAccountOpen(false);
    }
                                                                             
                                                                               
                                                                             
                                                                                 
    function onBlur() {
      setAccountOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    window.addEventListener('blur', onBlur);
                                                                             
                                                                              
                                                                              
                                                                           
    const first = accountMenuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])',
    );
    first?.focus();
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
      window.removeEventListener('blur', onBlur);
    };
  }, [accountOpen]);

                                                                             
                                                                           
                                                                          
                                                                          
  const accountMenuRef = useRef<HTMLDivElement>(null);
  function onAccountMenuKeyDown(e: ReactKeyboardEvent) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const menuItems = Array.from(
      accountMenuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])',
      ) ?? [],
    );
    if (!menuItems.length) return;
    const cur = menuItems.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = menuItems.length - 1;
    else if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % menuItems.length;
    else next = cur < 0 ? menuItems.length - 1 : (cur - 1 + menuItems.length) % menuItems.length;
    menuItems[next]?.focus();
  }

  function dispatchSettings(tab: string) {
    setAccountOpen(false);
    window.dispatchEvent(new CustomEvent('cab:open-settings-page', { detail: tab }));
  }

  return (
    <div className={`titlebar-drag h-9 flex items-center justify-between px-2 bg-transparent select-none ${wco ? 'titlebar-wco' : ''}`}>
      <div className="no-drag flex items-center gap-0.5">
        {                                                                      
                                                                                
                                                                             
                                }
        <span className="titlebar-drag flex items-center gap-1.5 pl-1 pr-2" aria-hidden="true">
          <span className="h-1.5 w-1.5 rounded-full shrink-0 bg-accent" />
          <span className="t-micro text-text-muted">Apex</span>
        </span>
        <Tooltip label={paletteBind ? `Search · ${paletteBind}` : 'Search'} side="bottom">
          <button
            onClick={onOpenCmdPalette}
            aria-label="Command palette"
            className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
          >
            <Search size={14} />
          </button>
        </Tooltip>
        {                                                                      
                                                                                 }
        {offline && (
          <Tooltip label={offlineReason || 'Offline - provider calls are paused until the connection returns'} side="bottom">
            <span
              role="status"
              aria-label="Offline"
              className="h-6 px-2 rounded-full flex items-center gap-1 text-text-tertiary text-[11px] font-medium"
            >
              <CloudOff size={12} aria-hidden="true" />
              <span>Offline</span>
            </span>
          </Tooltip>
        )}
      </div>

      <div className="no-drag flex items-center gap-1">
        {                                                                   }
        <MobilePortalButton />
        {                                                                           
                                                                                  
                                                                                 
                                                                                      }
        {halfApplied && (
          <Tooltip
            label={
              updateErr
                ? `Recovery failed: ${updateErr}`
                : `Install looks half-applied (app v${updateInfo?.halfAsar || '?'} ≠ resources v${updateInfo?.halfRes || '?'}) - Re-apply to finish, or Roll back to the previous build`
            }
            side="bottom-left"
          >
            <span className="flex items-center gap-1">
              <button
                onClick={() => halfAppliedReapply()}
                disabled={updating !== 'idle'}
                aria-label="Re-apply the interrupted update"
                className={`h-6 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition ${focusRing} bg-danger/15 text-danger hover:bg-danger/25 disabled:opacity-70`}
              >
                {updating === 'staging' ? (
                  <><Loader2 size={11} className="animate-spin" /> Re-applying</>
                ) : updating === 'restarting' ? (
                  <><Loader2 size={11} className="animate-spin" /> Restarting</>
                ) : (
                  <><AlertTriangle size={12} /> Re-apply update</>
                )}
              </button>
              {updateInfo?.rollbackAvailable && updating === 'idle' && (
                <button
                  onClick={() => halfAppliedRollback()}
                  aria-label="Roll back to the previous build"
                  className={`h-6 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition ${focusRing} bg-bg-elevated text-text-secondary hover:bg-bg-hover`}
                >
                  <RotateCw size={12} /> Roll back
                </button>
              )}
            </span>
          </Tooltip>
        )}
        {                                                                       
                                                                                
                                                                 }
        {!halfApplied && (updateInfo?.hasUpdate || updateStaged) && (
          <Tooltip
            label={
              updateErr
                ? `Update failed: ${updateErr} - click to retry`
                : updateStaged
                  ? 'Restart to finish updating'
                  : `Install update ${updateInfo?.latest || ''}`.trim()
            }
            side="bottom-left"
          >
            <button
              onClick={() => (updateStaged ? oneClickRestart() : oneClickStage())}
              disabled={updating !== 'idle'}
              aria-label={updateStaged ? 'Restart to update' : 'Download and install update'}
              role={updating === 'staging' && stagePercent !== null ? 'progressbar' : undefined}
              aria-valuemin={updating === 'staging' && stagePercent !== null ? 0 : undefined}
              aria-valuemax={updating === 'staging' && stagePercent !== null ? 100 : undefined}
              aria-valuenow={updating === 'staging' && stagePercent !== null ? stagePercent : undefined}
              className={`relative overflow-hidden h-6 px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition ${focusRing} ${
                updateErr && updating === 'idle'
                  ? 'bg-danger/15 text-danger hover:bg-danger/25'
                  : 'bg-accent text-accent-foreground hover:bg-accent/90'
              } disabled:opacity-70`}
            >
              {                                                                   
                                                                                
                                          }
              {updating === 'staging' && stagePercent !== null && (
                <span
                  aria-hidden
                  className="absolute inset-y-0 right-0 bg-black/30 transition-[left] duration-[var(--dur-quick)] motion-reduce:transition-none"
                  style={{ left: `${stagePercent}%` }}
                />
              )}
              {updating === 'staging' ? (
                stagePercent !== null ? (
                  <span className="relative flex items-center gap-1">
                    <Download size={11} /> Updating
                    <span className="font-mono tabular-nums">{stagePercent}%</span>
                  </span>
                ) : (
                  <>
                    <Loader2 size={11} className="animate-spin" /> Updating
                  </>
                )
              ) : updating === 'restarting' ? (
                <>
                  <Loader2 size={11} className="animate-spin" /> Restarting
                </>
              ) : updateErr ? (
                <>
                  <AlertTriangle size={12} /> Retry update
                </>
              ) : updateStaged ? (
                <>
                  <RotateCw size={12} /> Restart
                </>
              ) : (
                <>
                  <Download size={12} /> Update
                </>
              )}
            </button>
          </Tooltip>
        )}
        {                                                                   
                                                                             
                                                                             
                                                         }
        <Tooltip
          label={
            updateInfo?.staged
              ? 'Update ready, click to install'
              : updateInfo?.hasUpdate
                ? `Update available (${updateInfo.latest || 'new'}), click for About`
                : 'About and updates'
          }
          side="bottom-left"
        >
          <button
            onClick={() => onOpenAbout?.()}
            aria-label={updateReady ? 'Update available, open About' : 'About and updates'}
            className={`relative h-6 w-6 rounded-full flex items-center justify-center transition ${focusRing} ${
              updateReady
                ? 'text-accent hover:bg-accent/15'
                : 'hover:bg-bg-hover text-text-tertiary hover:text-text-primary'
            }`}
          >
            {updateReady ? <Download size={14} /> : <Info size={14} />}
            {updateReady && (
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-accent ring-2 ring-bg-base animate-pulse" />
            )}
          </button>
        </Tooltip>
        {                                                                  
                                                                        }
        <div ref={accountRef} className="relative">
          <Tooltip label="Accounts" side="bottom-left">
            <button
              onClick={() => setAccountOpen((v) => !v)}
              aria-label="Account"
              aria-expanded={accountOpen}
              aria-haspopup="menu"
              className={`h-6 pl-0.5 pr-1.5 rounded-full flex items-center gap-1 transition ${focusRing} ${
                accountOpen
                  ? 'bg-bg-elevated text-text-primary'
                  : 'hover:bg-bg-hover text-text-tertiary hover:text-text-primary'
              }`}
            >
              {                                                                 
                                                                                 }
              <span
                className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-text-secondary"
                style={{
                  background: 'linear-gradient(150deg, var(--bg-overlay), var(--bg-elevated))',
                  boxShadow: accountOpen ? '0 0 0 2px var(--accent)' : 'inset 0 1px 0 var(--hairline-strong)',
                }}
              >
                {hasActiveAccount ? initial || <User size={11} /> : <User size={11} />}
              </span>
              <ChevronDown size={10} className="opacity-60" />
            </button>
          </Tooltip>
          {accountOpen && (
            <div
              role="menu"
              ref={accountMenuRef}
              onKeyDown={onAccountMenuKeyDown}
              className="absolute right-0 top-full mt-1.5 z-30 w-80 max-w-[calc(100vw-1rem)] max-h-[calc(100vh-3.5rem)] overflow-y-auto rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in"
            >
              {                                                     }
              <div className="flex items-center gap-2.5 px-3 pt-1.5 pb-2 border-b border-border-subtle">
                <span
                  className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold text-accent-foreground shrink-0"
                  style={{ background: identity ? 'var(--cd-acgrad)' : 'var(--bg-elevated)' }}
                >
                  {identity ? identity.name.trim().charAt(0).toUpperCase() : <User size={14} />}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-semibold text-text-primary truncate">
                    {identity ? identity.name : 'Not signed in'}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] text-text-tertiary">
                    <span className="truncate">{identity ? identity.caption : 'Add an account below'}</span>
                    {identity?.plan ? <PlanBadge plan={identity.plan} /> : null}
                  </div>
                </div>
              </div>
              {                                                                 
                                                                            
                                                                              
                                                                            
                                                                        
                                                                          
                                                             }
              <div className="pt-1.5 pb-1 border-b border-border-subtle">
                <div className="eyebrow px-3 pb-0.5">
                  AI accounts
                </div>
                {([
                  {
                    id: 'claude' as const,
                    label: providerLabel('claude'),
                    ok: auth.signedIn,
                    caption: auth.signedIn
                      ? (auth.mode === 'oauth' ? 'Claude subscription' : 'Console API key')
                      : 'Not signed in',
                    actionLabel: 'Sign in',
                    canAddDirect: true,
                    accounts: claudeAccounts.map((a) => ({
                      id: a.id,
                      label: accountLabel(a),
                      plan: a.plan,
                      active: a.active,
                    })),
                  },
                  {
                    id: 'openai' as const,
                    label: providerLabel('openai'),
                    ok: openaiAuthPresentation.connected,
                                                                                  
                                                                                 
                                                                        
                    caption: openaiCaption(openaiAuthPresentation.state),
                                                                               
                                                                        
                                                                     
                    actionLabel: `${openaiAuthPresentation.label}`,
                    canAddDirect: true,
                    accounts: openaiAccounts.map((a) => ({
                      id: a.id,
                      label: accountLabel(a),
                      plan: a.planType,
                      active: a.active,
                    })),
                  },
                  {
                    id: 'xai' as const,
                    label: providerLabel('xai'),
                    ok: xaiCap.ok,
                    caption: xaiCap.text,
                    actionLabel: 'Sign in',
                    canAddDirect: false,
                    accounts: [],
                  },
                  {
                    id: 'moonshot' as const,
                    label: providerLabel('moonshot'),
                    ok: kimiCap.ok,
                    caption: kimiCap.text,
                    actionLabel: 'Sign in',
                    canAddDirect: false,
                    accounts: [],
                  },
                ]).map((p) => {
                  const adding = acct.busy?.provider === p.id && acct.busy.kind === 'add';
                  const signIn = async () => {
                    if (!p.canAddDirect) { dispatchSettings('account'); return; }
                                                                            
                                                                                
                    const ok = await acct.addAccount(p.id as 'claude' | 'openai');
                    toast(ok
                      ? { body: `${p.label} account added`, tone: 'success' }
                      : { body: `Could not add ${p.label} account. Open the account menu for details`, tone: 'error' });
                  };
                  return (
                    <div key={p.id}>
                      <div className="w-full flex items-center gap-2 px-3 py-1.5 text-xs">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${p.ok ? 'bg-success' : 'bg-text-muted'}`} />
                        <button
                          role="menuitem"
                          onClick={() => dispatchSettings('account')}
                          title={`Manage ${p.label} in Settings`}
                          className={`flex-1 min-w-0 flex items-center gap-2 text-left ${focusRing}`}
                        >
                          <span className="font-medium text-text-primary">{p.label}</span>
                          <span title={p.caption} className="flex-1 min-w-0 truncate text-[10px] text-text-tertiary">{p.caption}</span>
                        </button>
                        {!p.ok && (
                          <button
                            role="menuitem"
                            disabled={!!acct.busy}
                            onClick={() => void signIn()}
                            className={`shrink-0 h-6 px-2.5 flex items-center gap-1 rounded-full border border-dashed border-border text-[10px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-60 ${focusRing}`}
                          >
                            {adding ? <Loader2 size={10} className="animate-spin" /> : <Plus size={10} />}
                            <span>{adding ? 'Waiting…' : p.actionLabel}</span>
                          </button>
                        )}
                        {p.ok && p.canAddDirect && (
                          <button
                            role="menuitem"
                            disabled={!!acct.busy}
                            onClick={() => void signIn()}
                            aria-label={`Add ${p.label} account`}
                            title={`Add ${p.label} account`}
                            className={`shrink-0 h-6 w-6 flex items-center justify-center rounded-full border border-dashed border-border text-text-secondary hover:text-text-primary hover:bg-bg-hover transition disabled:opacity-60 ${focusRing}`}
                          >
                            {adding ? <Loader2 size={10} className="animate-spin" /> : <Plus size={10} />}
                          </button>
                        )}
                      </div>
                      {p.accounts.map((a) => {
                        const switching = acct.busy?.provider === p.id && acct.busy.kind === 'switch' && acct.busy.id === a.id;
                        return (
                          <button
                            key={a.id}
                            role="menuitemradio"
                            aria-checked={a.active}
                            disabled={!!acct.busy}
                            onClick={() => {
                              if (!a.active) void acct.switchTo(p.id as 'claude' | 'openai', a.id);
                            }}
                            className={`w-full flex items-center gap-2 pl-7 pr-3 py-1.5 transition text-xs disabled:opacity-60 ${focusRing} ${
                              a.active
                                ? 'text-text-primary cursor-default'
                                : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                                a.active ? 'text-accent-foreground' : 'text-text-secondary'
                              }`}
                              style={a.active ? { background: 'var(--cd-acgrad)' } : { background: 'var(--bg-overlay)' }}
                            >
                              {a.label.charAt(0).toUpperCase()}
                            </span>
                            <span className="flex-1 min-w-0 text-left truncate">{a.label}</span>
                            <PlanBadge plan={a.plan} />
                            {switching ? (
                              <Loader2 size={12} className="animate-spin text-text-tertiary shrink-0" />
                            ) : a.active ? (
                              <Check size={12} className="text-accent shrink-0" />
                            ) : (
                              <span className="w-3 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
                {acct.error && (
                  <div className="px-3 pt-0.5 pb-0.5 text-[10px] text-danger leading-snug">
                    {providerLabel(acct.error.provider)}: {acct.error.message}
                  </div>
                )}
              </div>
              <AccountItem
                icon={SettingsIcon}
                label="Settings"
                hint="Ctrl+,"
                onClick={() => {
                  setAccountOpen(false);
                  onOpenSettings();
                }}
              />
              <AccountItem
                icon={Palette}
                label="Theme"
                onClick={() => {
                  setAccountOpen(false);
                  window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'theme' }));
                }}
              />
              <AccountItem
                icon={Languages}
                label={`Voice & translation: ${langLabel[lang] || lang}`}
                onClick={() => dispatchSettings('general')}
              />
              <div className="my-1 h-px bg-border-subtle mx-2" />
              <AccountItem icon={Crown} label="Billing" onClick={() => dispatchSettings('billing')} />
              <AccountItem icon={AppWindow} label="Skills & plugins" onClick={() => dispatchSettings('desktop-extensions')} />
              <AccountItem icon={Github} label="GitHub accounts" onClick={() => { setAccountOpen(false); window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'github' })); }} />
              <AccountItem icon={HelpCircle} label="Get help" onClick={() => { setAccountOpen(false); onOpenHelp?.(); }} />
              <AccountItem icon={Info} label="About Apex" onClick={() => { setAccountOpen(false); onOpenAbout?.(); }} />
              {                                                                    
                                                                                  
                                             }
              {auth.signedIn && (
                <>
                  <div className="my-1 h-px bg-border-subtle mx-2" />
                  <AccountItem
                    icon={LogOut}
                    label="Remove Claude API key"
                    danger
                    onClick={async () => {
                      setAccountOpen(false);
                      const confirmed = await ask.confirm(
                        'Remove the saved Claude API key?',
                        { okLabel: 'Remove', danger: true },
                      );
                      if (confirmed) {
                                                                            
                                                                                
                        try {
                          await window.api.settings.set({ apiKey: '' });
                          await refreshAuth();
                        } catch {
                          toast({
                            body: 'Could not remove the Claude API key. Try again',
                            tone: 'error',
                          });
                        }
                      }
                    }}
                  />
                </>
              )}
            </div>
          )}
        </div>
        {                                                                       
                                                                                
                                                                                  
                                                                              }
        {!wco && (
          <>
            <div className="w-px h-4 bg-border-subtle mx-1" />
            <Tooltip label="Minimize" side="bottom-left">
              <button
                onClick={() => window.api.window.minimize()}
                aria-label="Minimize window"
                className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
              >
                <Minus size={14} />
              </button>
            </Tooltip>
            <Tooltip label={isMax ? 'Restore' : 'Maximize'} side="bottom-left">
              <button
                onClick={() => window.api.window.maximize()}
                aria-label={isMax ? 'Restore window' : 'Maximize window'}
                className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
              >
                {                                                                                   }
                {isMax ? <Copy size={11} /> : <Square size={12} />}
              </button>
            </Tooltip>
            <Tooltip label="Close" side="bottom-left">
              <button
                onClick={() => window.api.window.close()}
                aria-label="Close window"
                className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-danger/20 text-text-tertiary hover:text-danger transition ${focusRing}`}
              >
                <X size={14} />
              </button>
            </Tooltip>
          </>
        )}
      </div>
    </div>
  );
}

function AccountItem({
  icon: Icon,
  label,
  hint,
  danger,
  onClick,
}: {
  icon: any;
  label: string;
  hint?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      role="menuitem"
      className={`w-full flex items-center gap-2 px-3 py-1.5 transition text-xs ${
        danger
          ? 'text-text-secondary hover:text-danger hover:bg-danger/10'
          : 'hover:bg-bg-hover text-text-secondary hover:text-text-primary'
      } ${focusRing}`}
    >
      <Icon size={12} />
      <span className="flex-1 text-left">{label}</span>
      {hint && <span className="text-[10px] text-text-muted font-mono">{hint}</span>}
    </button>
  );
}

                                                                          
                                                                                 
