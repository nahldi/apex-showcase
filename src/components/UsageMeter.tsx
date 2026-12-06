import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  compactUsageNumber,
  openAIResetCreditsAvailable,
  parseAnthropicRateLimitWindows,
  parseOpenAIRateLimitWindows,
  relSince,
  relUntil,
  type UsageSnapshot,
} from '../lib/usageWindows';
import type { OpenAIUsageSnapshot } from '../types';
import { resolveClaudeRateLimitResponse } from '../lib/claudeRateLimitRefresh';

export function UsageMeter({ onOpenUsage }: { onOpenUsage: () => void }) {
  const [snap, setSnap] = useState<UsageSnapshot>(null);
  const [openaiSnap, setOpenaiSnap] = useState<OpenAIUsageSnapshot | null>(null);
  const [hover, setHover] = useState(false);
  const [probing, setProbing] = useState(false);
  const [claudeErr, setClaudeErr] = useState<string | null>(null);
  const [openaiErr, setOpenaiErr] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [, setTick] = useState(0);
  const seededRef = useRef(false);
  const openaiSeededRef = useRef(false);

                                                                                
                                                                                      
                                                                                
                                                                                  
  useEffect(() => {
    let cancel = false;
    window.api.usage
      .get()
      .then((s) => {
        if (cancel) return;
        setSnap(s);
        if (s) setClaudeErr(null);
        if (!s && !seededRef.current) {
          seededRef.current = true;
          window.api.account.rateLimits()
            .then((result) => {
              if (!cancel) setClaudeErr(resolveClaudeRateLimitResponse(result).error);
            })
            .catch((e) => {
              if (!cancel) setClaudeErr(e instanceof Error ? e.message : String(e));
            });
        }
      })
      .catch((e) => {
        if (cancel) return;
        setSnap(null);
        setClaudeErr(e instanceof Error ? e.message : String(e ?? 'usage read failed'));
      });
    const off = window.api.usage.onChanged((s) => {
      if (cancel) return;
      setSnap(s);
      setClaudeErr(null);
    });
    return () => {
      cancel = true;
      off();
    };
  }, [reloadTick]);

  useEffect(() => {
    let cancel = false;
    window.api.usage.openai
      .get()
      .then((s) => {
        if (cancel) return;
        setOpenaiSnap(s);
        setOpenaiErr(null);
        if (!s && !openaiSeededRef.current) {
          openaiSeededRef.current = true;
          window.api.openai.rateLimits().catch((e) => {
            if (!cancel) setOpenaiErr(e instanceof Error ? e.message : String(e));
          });
        }
      })
      .catch((e) => {
        if (cancel) return;
        setOpenaiSnap(null);
        setOpenaiErr(e instanceof Error ? e.message : String(e ?? 'usage read failed'));
      });
    const off = window.api.usage.openai.onChanged((s) => {
      if (cancel) return;
      setOpenaiSnap(s);
      setOpenaiErr(null);
    });
    return () => {
      cancel = true;
      off();
    };
  }, [reloadTick]);

  useEffect(() => {
    if (!hover) return;
    const t = setInterval(() => setTick((n) => n + 1), 10_000);
    return () => clearInterval(t);
  }, [hover]);

  const windows = useMemo(() => parseAnthropicRateLimitWindows(snap), [snap]);
  const openaiWindows = useMemo(() => parseOpenAIRateLimitWindows(openaiSnap), [openaiSnap]);
  const planWindows = windows.filter((w) => w.key.startsWith('unified'));
  const primary = planWindows[0] || windows[0] || null;
  const openaiPrimary = openaiWindows[0] || null;
  const openaiResetCredits = openAIResetCreditsAvailable(openaiSnap);

  async function refresh() {
    if (probing) return;
    setProbing(true);
    try {
      const [cl, oa] = await Promise.allSettled([window.api.account.rateLimits(), window.api.openai.rateLimits()]);
                                                                                  
      const claudeResult = cl.status === 'fulfilled' ? resolveClaudeRateLimitResponse(cl.value) : null;
      setClaudeErr(cl.status === 'rejected'
        ? String(cl.reason?.message ?? cl.reason ?? 'refresh failed')
        : claudeResult?.error || null);
      setOpenaiErr(oa.status === 'rejected' ? String(oa.reason?.message ?? oa.reason ?? 'refresh failed') : null);
      if ((cl.status === 'fulfilled' && !claudeResult?.error) || oa.status === 'fulfilled') setReloadTick((n) => n + 1);
    } finally {
      setProbing(false);
    }
  }

  const readFailed = (claudeErr || openaiErr) && windows.length === 0 && openaiWindows.length === 0;

  return (
    <div
      className="relative shrink-0"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
                                                                                  
                                                                 
      onFocus={() => setHover(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && hover) {
          setHover(false);
          e.stopPropagation();
        }
      }}
    >
      <button
        onClick={onOpenUsage}
        aria-label="Provider usage (click for details)"
        className="h-7 px-1.5 rounded-md flex items-center gap-1.5 text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition"
      >
        <ProviderBubble
          label="Cl"
          pct={primary?.usedPct ?? 0}
          color="rgb(var(--accent-rgb))"
          active={!!primary}
          title={primary ? `Claude ${Math.round(primary.usedPct * 100)}% used` : 'Claude usage'}
        />
        <ProviderBubble
          label="Cx"
          pct={openaiPrimary?.usedPct ?? 0}
          color="#10a37f"
          active={!!openaiPrimary}
          title={openaiPrimary ? `Codex/OpenAI ${Math.round(openaiPrimary.usedPct * 100)}% used` : 'Codex/OpenAI usage'}
        />
      </button>

      {hover && (
        <div className="absolute right-0 top-full z-50 pt-1.5 cursor-default">
          <div className="w-64 rounded-lg bg-bg-overlay border border-border shadow-e3 p-3 animate-fade-in">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Provider usage</span>
              <button
                onClick={refresh}
                title="Refresh provider usage"
                aria-label="Refresh provider usage"
                className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
              >
                <RefreshCw size={11} className={probing ? 'animate-spin' : ''} />
              </button>
            </div>
            {readFailed ? (
                                                                                         
              <div role="alert" className="text-[11px] space-y-1">
                <div className="text-danger font-medium">Usage not reported</div>
                <div className="text-text-muted">
                  {claudeErr && <div>Claude: {claudeErr}</div>}
                  {openaiErr && <div>Codex/OpenAI: {openaiErr}</div>}
                </div>
                <button
                  onClick={refresh}
                  className="mt-1 text-[11px] text-accent hover:underline focus-visible:underline"
                >
                  Try again
                </button>
              </div>
            ) : windows.length === 0 && openaiWindows.length === 0 ? (
              <div className="text-[11px] text-text-muted">
                No provider usage data yet. Send a message or refresh to read the plan headers.
              </div>
            ) : (
              <div className="space-y-2">
                {windows.map((w) => (
                  <div key={w.key} className="flex items-center gap-2">
                    <ProviderBubble
                      label=""
                      pct={w.usedPct}
                      color="rgb(var(--accent-rgb))"
                      active
                      title={`${w.label} ${Math.round(w.usedPct * 100)}%`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-text-secondary truncate">{w.label}</span>
                        <span className="text-text-muted tabular-nums shrink-0">
                          {w.limit != null && w.remaining != null
                            ? `${compactUsageNumber(w.limit - w.remaining)} / ${compactUsageNumber(w.limit)}`
                            : `${Math.round(w.usedPct * 100)}% used`}
                        </span>
                      </div>
                      {w.resetAt && <div className="text-[10px] text-text-muted">resets {relUntil(w.resetAt)}</div>}
                    </div>
                  </div>
                ))}
                {snap && <div className="text-[10px] text-text-muted pt-0.5">Claude updated {relSince(snap.at)}</div>}
                {openaiWindows.length > 0 && (
                  <div className="pt-1.5 border-t border-border-subtle space-y-2">
                    {openaiWindows.map((w) => (
                      <div key={w.key} className="flex items-center gap-2">
                        <ProviderBubble label="" pct={w.usedPct} color="#10a37f" active title={`${w.label} ${Math.round(w.usedPct * 100)}%`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="text-text-secondary truncate">{w.label}</span>
                            <span className="text-text-muted tabular-nums shrink-0">{Math.round(w.usedPct * 100)}% used</span>
                          </div>
                          {w.resetAt && <div className="text-[10px] text-text-muted">resets {relUntil(w.resetAt)}</div>}
                        </div>
                      </div>
                    ))}
                    {openaiSnap && <div className="text-[10px] text-text-muted pt-0.5">Codex/OpenAI updated {relSince(openaiSnap.at)}</div>}
                    {openaiResetCredits > 0 && (
                      <div className="text-[10px] text-text-muted">
                        {openaiResetCredits} reset credit{openaiResetCredits === 1 ? '' : 's'} available
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            {claudeErr && !readFailed && (
              <div role="status" className="mt-2 rounded-md border border-warn/30 bg-warn/10 px-2 py-1.5 text-[10px] text-warn">
                Claude: {claudeErr}
              </div>
            )}
            {openaiWindows.length === 0 && (
              <div className="mt-2 rounded-md border border-border-subtle bg-bg-base/60 px-2 py-1.5 text-[10px] text-text-muted">
                Codex/OpenAI usage appears here after that provider is connected.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ProviderBubble({
  label,
  pct,
  color,
  active,
  title,
}: {
  label: string;
  pct: number;
  color: string;
  active: boolean;
  title: string;
}) {
  const fill = Math.max(0, Math.min(1, pct));
  const text = active ? `${Math.round(fill * 100)}` : label;
  return (
    <span
      title={title}
      className={`h-5 w-5 rounded-full p-[2px] shrink-0 ${active ? 'opacity-100' : 'opacity-55'}`}
      style={{ background: `conic-gradient(${color} ${fill * 360}deg, rgb(var(--bg-elevated-rgb)) 0deg)` }}
    >
      <span className="h-full w-full rounded-full bg-bg-panel border border-border-subtle flex items-center justify-center text-[7px] font-bold leading-none text-text-secondary">
        {text}
      </span>
    </span>
  );
}
