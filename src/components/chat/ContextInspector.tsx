import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ChevronRight,
  Database,
  Layers3,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  ContextInspectorAtom,
  ContextInspectorPartition,
  ContextInspectorSnapshot,
} from '../../types';
import { Badge, Button, EmptyState, ErrorState, Modal, Skeleton } from '../ui';

interface ContextInspectorProps {
  open: boolean;
  sessionId: string;
  onClose: () => void;
  onRevealMessage?: (messageId: string) => void;
}

type LoadState =
  | { phase: 'idle' | 'loading' }
  | { phase: 'ready'; snapshot: ContextInspectorSnapshot }
  | { phase: 'error' };

const INSPECTOR_STATUSES = new Set(['ready', 'empty', 'unavailable', 'quarantined', 'floor_failure']);
const FORBIDDEN_INSPECTOR_KEYS = new Set([
  'content',
  'data',
  'inlinebytes',
  'input',
  'messages',
  'output',
  'payload',
  'plaintext',
  'prompt',
  'raw',
  'rawpayload',
  'rawtext',
  'secret',
  'summary',
  'systemprompt',
  'text',
  'toolinput',
  'toolresult',
  'value',
]);

function containsHiddenPayload(value: unknown, depth = 0): boolean {
  if (!value || typeof value !== 'object') return false;
  if (depth > 10) return true;
  if (Array.isArray(value)) return value.some((item) => containsHiddenPayload(item, depth + 1));
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_INSPECTOR_KEYS.has(key.toLowerCase())) return true;
    if (containsHiddenPayload(child, depth + 1)) return true;
  }
  return false;
}

function isPartition(value: unknown): value is ContextInspectorPartition {
  if (!value || typeof value !== 'object') return false;
  const count = (value as ContextInspectorPartition).count;
  return typeof count === 'number' && Number.isInteger(count) && count >= 0;
}

export function isInspectorSnapshot(value: unknown, sessionId: string): value is ContextInspectorSnapshot {
  if (!value || typeof value !== 'object') return false;
  if (containsHiddenPayload(value)) return false;
  const snapshot = value as Partial<ContextInspectorSnapshot>;
  if (snapshot.sessionId !== sessionId || !INSPECTOR_STATUSES.has(String(snapshot.status))) return false;
  if (typeof snapshot.schemaVersion !== 'number' || typeof snapshot.generatedAt !== 'string') return false;
  const partitions = snapshot.partitions;
  return !!partitions
    && isPartition(partitions.included)
    && isPartition(partitions.omittedRecoverable)
    && isPartition(partitions.inactive)
    && isPartition(partitions.erased);
}

function shortHash(value?: string): string {
  if (!value) return 'not reported';
  return value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;
}

function formatNumber(value: number | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString() : 'not reported';
}

function deliveryLabel(state: ContextInspectorSnapshot['consumer'] extends infer T
  ? T extends { deliveryState: infer S } ? S : never
  : never): string {
  switch (state) {
    case 'acked': return 'Apex ACKed';
    case 'delivered': return 'Apex delivered';
    case 'prepared': return 'Prepared, not delivered';
    case 'rejected': return 'Rejected';
    case 'not_prepared': return 'Not prepared';
    default: return 'Unknown';
  }
}

                                                                                  
export function normalizeInspectorViewModel(snapshot: ContextInspectorSnapshot) {
  const floor = snapshot.semanticFloor;
  const consumer = snapshot.consumer;
  const cutoverRootsMatch = snapshot.cutover?.rootsMatch
    ?? (snapshot.cutover?.legacyRoot && snapshot.cutover?.importedRoot
      ? snapshot.cutover.legacyRoot === snapshot.cutover.importedRoot
      : undefined);

  return {
    floor,
    consumer,
    delivery: consumer?.deliveryState || 'unknown' as const,
    totalAtoms: Object.values(snapshot.partitions).reduce((sum, partition) => sum + partition.count, 0),
    quarantined: snapshot.status === 'quarantined' || (snapshot.poison?.quarantinedCount || 0) > 0,
    floorFailed: snapshot.status === 'floor_failure' || floor?.state === 'failed',
    unavailable: snapshot.status === 'unavailable',
    cutoverRootsMatch,
    transformations: snapshot.transformations || [],
    lineage: snapshot.lineage || [],
    corrections: snapshot.corrections || [],
    conflicts: snapshot.conflicts || [],
    unknownEffectHandles: snapshot.effects?.unknownHandles || [],
    poisonProducerHashes: snapshot.poison?.producerHashes || [],
    deletionReplicas: snapshot.deletion?.replicas || [],
  };
}

function statusBadge(snapshot: ContextInspectorSnapshot) {
  if (snapshot.status === 'ready') return <Badge variant="success">Receipt loaded</Badge>;
  if (snapshot.status === 'quarantined') return <Badge variant="warn">Quarantined</Badge>;
  if (snapshot.status === 'floor_failure') return <Badge variant="danger">Semantic floor failed</Badge>;
  if (snapshot.status === 'empty') return <Badge>Empty frontier</Badge>;
  return <Badge variant="danger">Unavailable</Badge>;
}

export function ContextInspector({
  open,
  sessionId,
  onClose,
  onRevealMessage,
}: ContextInspectorProps) {
  const [load, setLoad] = useState<LoadState>({ phase: 'idle' });
  const requestEpoch = useRef(0);

  const refresh = useCallback(async () => {
    const epoch = ++requestEpoch.current;
    setLoad({ phase: 'loading' });
    try {
      const snapshot = await window.api.contextIntelligence.inspect(sessionId);
      if (requestEpoch.current !== epoch) return;
      if (!isInspectorSnapshot(snapshot, sessionId)) {
        setLoad({ phase: 'error' });
        return;
      }
      setLoad({ phase: 'ready', snapshot });
    } catch {
      if (requestEpoch.current === epoch) setLoad({ phase: 'error' });
    }
  }, [sessionId]);

  useEffect(() => {
    if (!open) return;
    void refresh();
    return () => { requestEpoch.current += 1; };
  }, [open, refresh]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Context Inspector"
      icon={<Layers3 size={16} className="text-accent" aria-hidden="true" />}
      size="lg"
      footer={load.phase === 'ready' ? (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<RefreshCw size={13} />}
          onClick={() => void refresh()}
        >
          Refresh receipt
        </Button>
      ) : undefined}
    >
      <div
        data-testid="context-inspector"
        data-payload-safe="metadata-only"
        data-context-status={load.phase === 'ready' ? load.snapshot.status : load.phase}
        className="min-h-80"
      >
        {(load.phase === 'idle' || load.phase === 'loading') && <InspectorSkeleton />}
        {load.phase === 'error' && (
          <ErrorState
            title="Context Fabric unavailable"
            description="The transcript stays readable, but Apex cannot verify context receipts right now. Context-changing actions remain blocked until the read model recovers."
            onRetry={() => void refresh()}
            retryLabel="Retry inspection"
            className="min-h-72"
          />
        )}
        {load.phase === 'ready' && load.snapshot.status === 'empty' && (
          <EmptyState
            icon={<Database size={20} />}
            title="No canonical atoms yet"
            description="This session has no receipted context frontier. Local transcript history, if any, remains separate and readable."
            action={(
              <Button variant="secondary" size="sm" onClick={() => void refresh()}>
                Check again
              </Button>
            )}
            className="min-h-72"
          />
        )}
        {load.phase === 'ready' && load.snapshot.status !== 'empty' && (
          <InspectorBody
            snapshot={load.snapshot}
            onRevealMessage={(messageId) => {
              onClose();
              requestAnimationFrame(() => onRevealMessage?.(messageId));
            }}
          />
        )}
      </div>
    </Modal>
  );
}

function InspectorSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading Context Inspector" aria-busy="true">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-3 w-56" />
        </div>
        <Skeleton className="h-6 w-24" rounded="rounded-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((item) => <Skeleton key={item} className="h-24 w-full" />)}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-20 w-full" />)}
      </div>
      <Skeleton className="h-36 w-full" />
    </div>
  );
}

function InspectorBody({
  snapshot,
  onRevealMessage,
}: {
  snapshot: ContextInspectorSnapshot;
  onRevealMessage: (messageId: string) => void;
}) {
  const view = normalizeInspectorViewModel(snapshot);
  const {
    floor,
    consumer,
    delivery,
    totalAtoms,
    quarantined,
    floorFailed,
    unavailable,
    cutoverRootsMatch,
  } = view;

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[9px] uppercase tracking-[0.16em] font-semibold text-text-muted">Receipt</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h3 className="text-[17px] font-semibold tracking-tight text-text-primary">Context receipt</h3>
            {statusBadge(snapshot)}
          </div>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-text-tertiary">
            Metadata, provenance, roots, and hashed handles only. Hidden context payloads never enter this view.
          </p>
        </div>
        <span className="font-mono text-[10px] text-text-muted" title={snapshot.generatedAt}>
          {new Date(snapshot.generatedAt).toLocaleString()}
        </span>
      </div>

      {(quarantined || floorFailed || unavailable) && (
        <div
          role="alert"
          className={`flex items-start gap-2 rounded-md px-3 py-2.5 ${
            floorFailed
              ? 'bg-danger/10 text-danger shadow-[inset_0_0_0_1px_rgb(var(--danger-rgb)/0.28)]'
              : 'bg-warn/10 text-warn shadow-[inset_0_0_0_1px_rgb(var(--warn-rgb)/0.28)]'
          }`}
        >
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <div className="text-xs font-semibold">
              {floorFailed
                ? 'Required semantic floor is incomplete'
                : unavailable
                  ? 'Canonical read model unavailable'
                  : 'Untrusted producer output is quarantined'}
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-text-secondary">
              {floorFailed
                ? 'Apex did not silently send a context-free view. Inspect the missing classes below before retrying.'
                : unavailable
                  ? 'The transcript stays readable. Mutating context and effect replay remain blocked until receipt storage recovers.'
                  : 'Quarantined atoms are isolated from authoritative projections and remain accounted for by hash.'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard
          testId="context-inspector-frontier"
          icon={<Database size={14} />}
          label="Canonical frontier"
          primary={snapshot.frontier
            ? snapshot.frontier.canonical
              ? `Sequence ${formatNumber(snapshot.frontier.seq)}`
              : 'Frontier mismatch'
            : 'Not reported'}
          tone={snapshot.frontier && !snapshot.frontier.canonical ? 'danger' : 'neutral'}
          rows={[
            ['Truth root', shortHash(snapshot.frontier?.truthRoot)],
            ['Chain', shortHash(snapshot.frontier?.chainHash)],
            ['Projection epoch', formatNumber(snapshot.frontier?.projectionEpoch)],
          ]}
        />
        <SummaryCard
          icon={<ShieldCheck size={14} />}
          label="Consumer delivery"
          primary={deliveryLabel(delivery)}
          tone={delivery === 'acked' ? 'success' : delivery === 'rejected' ? 'danger' : 'neutral'}
          rows={[
            ['Consumer', shortHash(consumer?.consumerId)],
            ['Provider / model', [consumer?.provider, consumer?.model].filter(Boolean).join(' / ') || 'not reported'],
            ['Account / thread', `${shortHash(consumer?.accountHash)} / ${shortHash(consumer?.threadHash)}`],
            ['Request', shortHash(consumer?.requestIdHash)],
            ['Provider internalized', 'Unknowable'],
          ]}
        />
        <SummaryCard
          icon={<Layers3 size={14} />}
          label="Stable semantic floor"
          primary={floor?.state === 'satisfied' ? 'Satisfied' : floor?.state === 'failed' ? 'Failed closed' : 'Unknown'}
          tone={floor?.state === 'satisfied' ? 'success' : floor?.state === 'failed' ? 'danger' : 'neutral'}
          rows={[
            ['Required classes', formatNumber(floor?.required.length)],
            ['Missing classes', formatNumber(floor?.missing.length)],
            ['Atoms accounted', formatNumber(totalAtoms)],
          ]}
        />
      </div>

      {floor?.missing.length ? (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Missing semantic floor classes">
          <span className="mr-1 text-[10px] text-text-muted">Missing floor</span>
          {floor.missing.map((item) => <Badge key={item} variant="danger">{item}</Badge>)}
        </div>
      ) : null}

      <section data-testid="context-inspector-partitions" aria-labelledby="context-partitions-heading">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h4 id="context-partitions-heading" className="text-xs font-semibold text-text-primary">Conservation partition</h4>
            <p className="mt-0.5 text-[10px] text-text-muted">Every eligible atom belongs to exactly one class at this frontier.</p>
          </div>
          <span className="font-mono text-[10px] text-text-tertiary">
            {formatNumber(snapshot.budget?.usedTokens)} / {formatNumber(snapshot.budget?.hardTokens)} tokens
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <PartitionCard name="included" label="Included" partition={snapshot.partitions.included} variant="success" />
          <PartitionCard name="omittedRecoverable" label="Omitted / recoverable" partition={snapshot.partitions.omittedRecoverable} variant="warn" />
          <PartitionCard name="inactive" label="Inactive" partition={snapshot.partitions.inactive} variant="neutral" />
          <PartitionCard name="erased" label="Erased" partition={snapshot.partitions.erased} variant="danger" />
        </div>
      </section>

      <Disclosure title="Omissions and retrieval handles" count={snapshot.partitions.omittedRecoverable.count} defaultOpen>
        <AtomList
          partition={snapshot.partitions.omittedRecoverable}
          empty="No recoverable omissions at this frontier."
          onRevealMessage={onRevealMessage}
        />
      </Disclosure>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Disclosure title="Transformation chain" count={snapshot.transformations?.length || 0}>
          <MetadataRows
            empty="No transformations reported."
            rows={view.transformations.map((item) => ({
              key: item.id,
              title: item.id,
              detail: `v${item.version || '?'} / ${shortHash(item.inputRoot)} -> ${shortHash(item.outputHash)}`,
            }))}
          />
        </Disclosure>
        <Disclosure title="Provider and worker lineage" count={snapshot.lineage?.length || 0}>
          <div data-testid="context-inspector-lineage">
            <MetadataRows
              empty="No fallback or worker lineage reported."
              rows={view.lineage.map((item) => ({
                key: item.attemptId,
                title: `${item.requestedModel || 'unknown model'} -> ${item.actualModel || item.requestedModel || 'unknown'}`,
                detail: [item.provider, item.workerId ? `worker ${shortHash(item.workerId)}` : undefined, item.fallbackReason]
                  .filter(Boolean)
                  .join(' / '),
              }))}
            />
          </div>
        </Disclosure>
        <Disclosure title="Corrections and conflicts" count={(snapshot.corrections?.length || 0) + (snapshot.conflicts?.length || 0)}>
          <MetadataRows
            empty="No corrections or concurrency conflicts reported."
            rows={[
              ...view.corrections.map((item) => ({
                key: item.correctionHash,
                title: `Correction ${shortHash(item.correctionHash)}`,
                detail: `${item.state} / target ${shortHash(item.targetHash)}`,
              })),
              ...view.conflicts.map((item) => ({
                key: item.conflictHash,
                title: `Conflict ${shortHash(item.conflictHash)}`,
                detail: `${item.state} / ${item.memberHashes.length} causal members`,
              })),
            ]}
          />
        </Disclosure>
        <Disclosure title="Effects and recovery" count={snapshot.effects?.unknown || 0}>
          <div data-testid="context-inspector-effects">
            {snapshot.effects ? (
              <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <MiniStat label="Intent" value={snapshot.effects.intents} />
                <MiniStat label="Dispatched" value={snapshot.effects.dispatched} />
                <MiniStat label="Succeeded" value={snapshot.effects.succeeded} />
                <MiniStat label="Failed" value={snapshot.effects.failed} />
                <MiniStat label="Unknown" value={snapshot.effects.unknown} tone={snapshot.effects.unknown ? 'warn' : undefined} />
                <MiniStat label="Replay" value={snapshot.effects.replayPolicy === 'blocked_pending_reconciliation' ? 'Blocked' : 'Receipt guarded'} />
              </div>
              {view.unknownEffectHandles.map((handle) => (
                <div key={handle} className="truncate rounded-md bg-warn/10 px-2 py-1.5 font-mono text-[9px] text-warn" title={handle}>
                  unknown / {shortHash(handle)}
                </div>
              ))}
              </div>
            ) : <p className="text-[11px] text-text-muted">No effect lifecycle reported.</p>}
          </div>
        </Disclosure>
        <Disclosure title="Quarantine and producer isolation" count={snapshot.poison?.quarantinedCount || 0}>
          <div data-testid="context-inspector-poison">
            <MetadataRows
              empty="No quarantined producer output reported."
              rows={view.poisonProducerHashes.map((producerHash) => ({
                key: producerHash,
                title: `Producer ${shortHash(producerHash)}`,
                detail: 'isolated from authoritative projection',
              }))}
            />
          </div>
        </Disclosure>
      </div>

      <Disclosure title="Cutover and deletion replicas" count={snapshot.deletion?.replicas.length || 0}>
        <div className="space-y-2" data-testid="context-inspector-deletion">
          {snapshot.cutover ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="context-inspector-cutover">
              <MiniStat label="Authority" value={snapshot.cutover.state.replaceAll('_', ' ')} />
              <MiniStat label="Legacy root" value={shortHash(snapshot.cutover.legacyRoot)} />
              <MiniStat label="Imported root" value={shortHash(snapshot.cutover.importedRoot)} />
              <MiniStat
                label="Root match / fence"
                value={`${cutoverRootsMatch === true ? 'match' : cutoverRootsMatch === false ? 'mismatch' : 'unknown'} / ${snapshot.cutover.bypassWritersSealed === true ? 'sealed' : snapshot.cutover.bypassWritersSealed === false ? 'open' : 'unknown'}`}
                tone={cutoverRootsMatch === false || snapshot.cutover.bypassWritersSealed === false ? 'warn' : undefined}
              />
            </div>
          ) : <p className="text-[11px] text-text-muted">No cutover receipt reported.</p>}
          {view.deletionReplicas.length ? (
          <div className="space-y-1.5" data-testid="context-inspector-deletion-replicas">
            {view.deletionReplicas.map((replica) => (
              <div key={replica.store} className="flex items-center justify-between gap-3 rounded-lg bg-bg-elevated/80 px-2.5 py-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
                <span className="min-w-0 truncate text-[11px] text-text-secondary">{replica.store}</span>
                <Badge variant={replica.status === 'failed' ? 'danger' : replica.status === 'pending' ? 'warn' : 'neutral'}>
                  {replica.status.replaceAll('_', ' ')}
                </Badge>
              </div>
            ))}
          </div>
          ) : <p className="text-[11px] text-text-muted">No deletion transaction is active.</p>}
        </div>
      </Disclosure>

      <p className="flex items-start gap-1.5 rounded-lg bg-bg-elevated/80 px-3 py-2 text-[10px] leading-relaxed text-text-muted" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
        <ShieldCheck size={12} className="mt-0.5 shrink-0 text-text-tertiary" aria-hidden="true" />
        "Apex delivered" and "Apex ACKed" describe local receipts only. Whether a provider understood, retained, or internally used any atom is unknowable unless that provider supplies a separate verifiable receipt.
      </p>
    </div>
  );
}

function SummaryCard({
  testId,
  icon,
  label,
  primary,
  tone = 'neutral',
  rows,
}: {
  testId?: string;
  icon: React.ReactNode;
  label: string;
  primary: string;
  tone?: 'neutral' | 'success' | 'danger';
  rows: Array<[string, string]>;
}) {
  return (
    <div
      data-testid={testId}
      className="rounded-xl bg-bg-elevated/80 p-3.5"
      style={{ boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)' }}
    >
      <div className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-text-muted">
        <span className="text-text-tertiary" aria-hidden="true">{icon}</span>
        {label}
      </div>
      <div className={`mt-2 text-[13px] font-semibold ${tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-text-primary'}`}>
        {primary}
      </div>
      <dl className="mt-2 space-y-1">
        {rows.map(([rowLabel, value]) => (
          <div key={rowLabel} className="flex items-center justify-between gap-2 text-[10px]">
            <dt className="text-text-muted">{rowLabel}</dt>
            <dd className="max-w-[60%] truncate font-mono text-text-tertiary" title={value}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function PartitionCard({
  name,
  label,
  partition,
  variant,
}: {
  name: string;
  label: string;
  partition: ContextInspectorPartition;
  variant: 'neutral' | 'success' | 'warn' | 'danger';
}) {
  const tone = variant === 'success'
    ? 'text-success'
    : variant === 'warn'
      ? 'text-warn'
      : variant === 'danger'
        ? 'text-danger'
        : 'text-text-secondary';
  const dotVar = variant === 'success'
    ? '--success-rgb'
    : variant === 'warn'
      ? '--warn-rgb'
      : variant === 'danger'
        ? '--danger-rgb'
        : '--text-muted-rgb';
  return (
    <div
      data-partition={name}
      className="relative overflow-hidden rounded-xl bg-bg-elevated/80 px-3 py-2.5"
      style={{ boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.05), inset 0 0 0 1px var(--cd-hairline)' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: `radial-gradient(110% 80% at 15% 0%, rgb(var(${dotVar}) / 0.07), transparent 60%)` }}
      />
      <div className="relative flex items-center gap-1.5 text-[9px] uppercase tracking-[0.1em] text-text-muted">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: `rgb(var(${dotVar}))` }} />
        {label}
      </div>
      <div className={`relative mt-1 font-mono text-xl font-semibold tabular-nums ${tone}`}>{formatNumber(partition.count)}</div>
      <div className="relative mt-0.5 truncate font-mono text-[9px] text-text-muted" title={partition.root || 'not reported'}>
        {shortHash(partition.root)}
      </div>
    </div>
  );
}

function Disclosure({ title, count, defaultOpen, children }: { title: string; count: number; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-xl bg-bg-panel/70"
      style={{ boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.04), inset 0 0 0 1px var(--cd-hairline)' }}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-text-secondary transition hover:bg-bg-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
        <span className="flex items-center gap-2 min-w-0">
          <ChevronRight
            size={11}
            aria-hidden="true"
            className="shrink-0 text-text-muted transition-transform group-open:rotate-90"
          />
          <span className="truncate">{title}</span>
        </span>
        <Badge>{count.toLocaleString()}</Badge>
      </summary>
      <div className="border-t border-border-subtle px-3.5 py-3">{children}</div>
    </details>
  );
}

function AtomList({
  partition,
  empty,
  onRevealMessage,
}: {
  partition: ContextInspectorPartition;
  empty: string;
  onRevealMessage: (messageId: string) => void;
}) {
  const atoms = partition.atoms || [];
  const reasons = Object.entries(partition.byReason || {});
  if (!atoms.length && !reasons.length) return <p className="text-[11px] text-text-muted">{empty}</p>;
  return (
    <div className="space-y-2">
      {reasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Omission reasons">
          {reasons.map(([reason, count]) => <Badge key={reason}>{reason.replaceAll('_', ' ')} / {count}</Badge>)}
        </div>
      )}
      {atoms.slice(0, 40).map((atom) => (
        <AtomRow key={`${atom.atomIdHash}:${atom.disposition}`} atom={atom} onRevealMessage={onRevealMessage} />
      ))}
      {atoms.length > 40 && <p className="text-[10px] text-text-muted">{atoms.length - 40} more handles remain in the local receipt.</p>}
    </div>
  );
}

function AtomRow({ atom, onRevealMessage }: { atom: ContextInspectorAtom; onRevealMessage: (messageId: string) => void }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-bg-elevated/80 px-2.5 py-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
      <Archive size={12} className="shrink-0 text-text-muted" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[11px] text-text-secondary">{atom.kind}</span>
          <Badge variant={atom.poisonState === 'quarantined' ? 'warn' : 'neutral'}>{atom.disposition.replaceAll('_', ' ')}</Badge>
        </div>
        <div className="mt-0.5 truncate font-mono text-[9px] text-text-muted" title={atom.retrievalHandle || atom.atomIdHash}>
          {shortHash(atom.retrievalHandle || atom.atomIdHash)} / {atom.reasonCode || 'no reason reported'}
        </div>
      </div>
      {atom.localMessageId && (
        <Button variant="ghost" size="sm" onClick={() => onRevealMessage(atom.localMessageId!)}>
          Show local atom
        </Button>
      )}
    </div>
  );
}

function MetadataRows({ rows, empty }: { rows: Array<{ key: string; title: string; detail: string }>; empty: string }) {
  if (!rows.length) return <p className="text-[11px] text-text-muted">{empty}</p>;
  return (
    <div className="space-y-1.5">
      {rows.slice(0, 24).map((row) => (
        <div key={row.key} className="rounded-lg bg-bg-elevated/80 px-2.5 py-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
          <div className="truncate text-[11px] text-text-secondary" title={row.title}>{row.title}</div>
          <div className="mt-0.5 truncate font-mono text-[9px] text-text-muted" title={row.detail}>{row.detail || 'no metadata reported'}</div>
        </div>
      ))}
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string | number; tone?: 'warn' }) {
  return (
    <div className="rounded-lg bg-bg-elevated/80 px-2.5 py-2" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
      <div className="text-[9px] uppercase tracking-[0.08em] text-text-muted">{label}</div>
      <div className={`mt-0.5 font-mono text-[11px] tabular-nums ${tone === 'warn' ? 'text-warn' : 'text-text-secondary'}`}>{value}</div>
    </div>
  );
}
