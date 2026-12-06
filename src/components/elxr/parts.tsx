                                                                               
                                        
  
                                                                               
                                                                                
                                                                             
  
                                                                              
                                                                               
                                                                                  
                                                                                
                                                                            
                                                           
                                                                               
import type { ReactNode } from 'react';
import { ChevronDown, ExternalLink } from 'lucide-react';
import { Badge, Button, cn, focusRingInset } from '../ui';

                                                                               

                                                                
export function usd(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '$0';
  const abs = Math.abs(v);
  return abs >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v * 100) / 100}`;
}

                                                                         
export function usdFull(n: unknown): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return '$0';
  return `$${(Math.round(v * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

                                                                             
export function relAgo(ts: unknown): string {
  const ms = typeof ts === 'number' ? ts : Date.parse(String(ts ?? ''));
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

type Accent = 'success' | 'warn' | 'danger' | 'accent' | 'muted';

function accentText(a?: Accent): string {
  switch (a) {
    case 'success': return 'text-success';
    case 'warn': return 'text-warn';
    case 'danger': return 'text-danger';
    case 'accent': return 'text-accent';
    case 'muted': return 'text-text-muted';
    default: return 'text-text-primary';
  }
}

                                                                               

                                                         
export function Stat({ label, value, accent, sub }: { label: string; value: string; accent?: Accent; sub?: string }) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <span className="text-xs font-medium text-text-tertiary truncate">{label}</span>
      <span className={`text-base font-semibold tabular-nums truncate ${accentText(accent)}`}>{value}</span>
      {sub && <span className="text-xs text-text-muted truncate">{sub}</span>}
    </div>
  );
}

   
                                                                           
                                                                                 
                                                                             
   
export function MetricTile({
  icon,
  label,
  value,
  caption,
  tone = 'neutral',
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  caption?: ReactNode;
  tone?: 'neutral' | 'cash' | 'accent';
}) {
  const valueTone = tone === 'cash' ? 'text-success' : tone === 'accent' ? 'text-accent' : 'text-text-primary';
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <span className="text-xs font-medium uppercase tracking-wide text-text-tertiary flex items-center gap-1.5">
        {icon}
        {label}
      </span>
      <span className={`text-[28px] leading-none font-semibold tabular-nums ${valueTone}`}>{value}</span>
      {caption && <span className="text-xs text-text-muted leading-snug">{caption}</span>}
    </div>
  );
}

                                                                                   
export function Card({
  title,
  icon,
  children,
  badge,
  className = '',
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
  badge?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-lg border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-3 ${className}`}>
      <header className="flex items-center gap-2">
        <span className="text-text-tertiary shrink-0" aria-hidden="true">{icon}</span>
        <h2 className="text-[15px] font-semibold tracking-tight text-text-primary">{title}</h2>
        {badge && <span className="ml-auto shrink-0">{badge}</span>}
      </header>
      {children}
    </section>
  );
}

                                              
export function StatusDot({ tone, pulse }: { tone: 'success' | 'warn' | 'muted' | 'danger'; pulse?: boolean }) {
  const bg = tone === 'success' ? 'bg-success' : tone === 'warn' ? 'bg-warn' : tone === 'danger' ? 'bg-danger' : 'bg-text-muted';
  return (
    <span className="relative inline-flex h-2.5 w-2.5 shrink-0">
      {pulse && <span className={`absolute inline-flex h-full w-full rounded-full ${bg} opacity-60 animate-ping motion-reduce:animate-none`} />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${bg}`} />
    </span>
  );
}

                                                                                 
                                                                                 
                                                                                
                                                   





                                                                            
export interface ReportItem {
  id: string;
  title: string;
  group: 'paid' | 'waiting' | 'turned_down';
  status: string;
  channel: string;
  bugClass: string;
  estUsd: number;
  date: string;
  url: string;
  reason: string;
}

export type ReportGroupKey = ReportItem['group'];

                                                                                 
export function bugClassPhrase(raw: unknown): string {
  const k = String(raw ?? '').trim().toLowerCase();
  if (!k) return '';
  const map: Record<string, string> = {
    rce: 'code execution',
    sqli: 'database injection',
    sql_injection: 'database injection',
    xss: 'script injection',
    ssrf: 'server-side request',
    idor: 'access-control gap',
    bac: 'access-control gap',
    lfi: 'file read',
    rfi: 'remote file include',
    csrf: 'forged request',
    xxe: 'xml parsing flaw',
    ssti: 'template injection',
    auth: 'login flaw',
    authz: 'permission flaw',
    rce_chain: 'code execution',
    info_leak: 'information leak',
    dos: 'denial of service',
    secrets: 'leaked secret',
    takeover: 'account takeover',
  };
  if (map[k]) return map[k];
                                                                                   
  return k.replace(/[_-]+/g, ' ');
}

                                                                 
function prettyStatus(raw: string, group: ReportGroupKey): string {
  const s = String(raw ?? '').trim().replace(/[_-]+/g, ' ');
  if (s) return s.charAt(0).toUpperCase() + s.slice(1);
  return group === 'paid' ? 'Paid' : group === 'waiting' ? 'Waiting' : 'Closed';
}

const GROUP_BADGE: Record<ReportGroupKey, 'success' | 'neutral' | 'danger'> = {
  paid: 'success',
  waiting: 'neutral',
  turned_down: 'danger',
};

   
                                                                                
                                                                                   
                                                                            
                
   
export function ReportRow({ report, onOpen }: { report: ReportItem; onOpen: (url: string) => void }) {
  const { group, title, status, bugClass, estUsd, date, url, reason } = report;
  const phrase = bugClassPhrase(bugClass);
  const when = relAgo(date);
  return (
    <li className="rounded-md border border-border-subtle bg-bg-elevated px-3 py-2.5 flex flex-col gap-1.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex flex-col gap-1">
          <span className="text-sm font-semibold text-text-primary leading-snug break-words">{title}</span>
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant={GROUP_BADGE[group]}>{prettyStatus(status, group)}</Badge>
            {phrase && <Badge variant="neutral">{phrase}</Badge>}
            {when && <span className="text-2xs text-text-muted tabular-nums">{when}</span>}
          </span>
        </div>
        {                                                                }
        {group === 'paid' && estUsd > 0 && (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-success">{usd(estUsd)}</span>
        )}
      </div>

      {                                                                               }
      {group === 'waiting' &&
        (url ? (
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            leftIcon={<ExternalLink size={13} />}
            onClick={() => onOpen(url)}
          >
            Open report
          </Button>
        ) : (
          <span className="text-xs text-text-muted">(email thread, no link)</span>
        ))}

      {                                                                       
                                          }
      {reason &&
        (group === 'turned_down' ? (
          <span className="text-sm text-text-secondary leading-snug break-words">{reason}</span>
        ) : (
          <span className="text-xs text-text-tertiary leading-snug break-words">{reason}</span>
        ))}
    </li>
  );
}

const GROUP_ACCENT: Record<ReportGroupKey, { tab: string; count: string }> = {
  paid: { tab: 'bg-success', count: 'text-success' },
  waiting: { tab: 'bg-accent', count: 'text-text-primary' },
  turned_down: { tab: 'bg-danger', count: 'text-text-muted' },
};

   
                                                                                 
                                                                                
                                                                                     
   
export function ReportGroup({
  groupKey,
  label,
  reports,
  open,
  onToggle,
  onOpen,
}: {
  groupKey: ReportGroupKey;
  label: string;
  reports: ReportItem[];
  open: boolean;
  onToggle: () => void;
  onOpen: (url: string) => void;
}) {
  const count = reports.length;
  const accent = GROUP_ACCENT[groupKey];
  const empty = count === 0;
  return (
    <div className="rounded-md border border-border-subtle bg-bg-panel overflow-hidden">
      <button
        type="button"
        onClick={empty ? undefined : onToggle}
        aria-expanded={open}
        disabled={empty}
        className={cn(
          'group/row relative w-full flex items-center gap-3 pl-4 pr-3 py-2.5 text-left',
          'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
          focusRingInset,
          empty ? 'cursor-default opacity-70' : 'hover:bg-bg-hover',
        )}
      >
        {                     }
        <span className={cn('absolute left-0 top-0 bottom-0 w-1', accent.tab)} aria-hidden="true" />
        <span className={cn('text-xl font-semibold tabular-nums leading-none w-8 text-right', accent.count)}>{count}</span>
        <span className="flex-1 min-w-0 text-sm text-text-secondary">{label}</span>
        {!empty && (
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-text-tertiary transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        )}
      </button>
      {open && !empty && (
        <ul className="flex flex-col gap-2 px-3 pb-3 pt-1">
          {reports.map((r) => (
            <ReportRow key={r.id} report={r} onOpen={onOpen} />
          ))}
        </ul>
      )}
    </div>
  );
}
