import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock3,
  FileCode2,
  FileText,
  Layers,
  LayoutDashboard,
  PanelsTopLeft,
  Search,
} from 'lucide-react';
import { Badge, Button, EmptyState, Input, Modal, Skeleton, cn, focusRing } from './ui';
import { useArtifacts } from '../stores/artifacts';
import type { ArtifactStageEntry, ArtifactStageVersion, Dashboard } from '../types';

type ArtifactType = 'dashboard' | 'stage';

interface DashboardRow {
  key: string;
  type: 'dashboard';
  title: string;
  subtitle?: string;
  open: () => void;
}

interface StageRow {
  key: string;
  type: 'stage';
  title: string;
  subtitle?: string;
  artifact: ArtifactStageEntry;
}

type ArtifactRow = DashboardRow | StageRow;

function formatStamp(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function versionLabel(version: ArtifactStageVersion): string {
  if (version.format === 'markdown') return 'Markdown';
  if (version.format === 'chart') return 'Chart';
  return 'HTML';
}

function escapedMarkdownDocument(markdown: string): string {
  const safe = markdown
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><pre>${safe}</pre></body></html>`;
}

export function ArtifactsModal({
  open,
  onClose,
  onOpenDashboard,
}: {
  open: boolean;
  onClose: () => void;
  onOpenDashboard: (id: string, name?: string) => void;
}) {
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashErr, setDashErr] = useState<string | null>(null);
  const panels = useArtifacts((state) => state.panels);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | ArtifactType>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadDashboards = useCallback(async () => {
    setDashLoading(true);
    setDashErr(null);
    try {
      const result = await window.api.dashboards.list();
      setDashboards(Array.isArray(result?.dashboards) ? result.dashboards : []);
    } catch (error) {
      setDashboards([]);
      setDashErr(error instanceof Error ? error.message : 'Could not load dashboards.');
    } finally {
      setDashLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setFilter('all');
    setSelectedId(null);
    void loadDashboards();
  }, [open, loadDashboards]);

  const rows = useMemo<ArtifactRow[]>(() => {
    const result: ArtifactRow[] = dashboards.map((dashboard) => ({
      key: `dashboard:${dashboard.id}`,
      type: 'dashboard',
      title: dashboard.name || dashboard.id,
      subtitle: dashboard.workspaceDir || undefined,
      open: () => {
        onOpenDashboard(dashboard.id, dashboard.name);
        onClose();
      },
    }));

    for (const artifact of panels) {
      result.push({
        key: `stage:${artifact.id}`,
        type: 'stage',
        title: artifact.title,
        subtitle: `${artifact.versions.length} version${artifact.versions.length === 1 ? '' : 's'} · updated ${formatStamp(artifact.updatedAt)}`,
        artifact,
      });
    }

    const needle = query.trim().toLowerCase();
    return result
      .filter((row) => filter === 'all' || row.type === filter)
      .filter((row) => !needle
        || row.title.toLowerCase().includes(needle)
        || (row.subtitle || '').toLowerCase().includes(needle));
  }, [dashboards, filter, onClose, onOpenDashboard, panels, query]);

  const counts = useMemo(() => ({
    all: dashboards.length + panels.length,
    dashboard: dashboards.length,
    stage: panels.length,
  }), [dashboards.length, panels.length]);

  const selected = panels.find((artifact) => artifact.id === selectedId) ?? null;

  function reopenVersion(artifact: ArtifactStageEntry, version: ArtifactStageVersion) {
    const html = version.html ?? (version.markdown != null
      ? escapedMarkdownDocument(version.markdown)
      : undefined);
    window.dispatchEvent(new CustomEvent('cab:reshow-panel', {
      detail: {
        id: artifact.id,
        title: `${artifact.title} · v${version.version}`,
        html,
        markdown: version.markdown,
        chartConfig: version.chartConfig,
        format: version.format,
        versionId: version.id,
        sessionId: artifact.sessionId,
      },
    }));
    onClose();
  }

  const chip = (id: 'all' | ArtifactType, label: string) => (
    <button
      type="button"
      onClick={() => setFilter(id)}
      aria-pressed={filter === id}
      className={cn(
        'rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
        focusRing,
        filter === id
          ? 'border-accent/40 bg-accent/15 text-accent'
          : 'border-border-subtle bg-bg-input text-text-tertiary hover:border-border hover:text-text-primary',
      )}
    >
      {label} <span className="tabular-nums opacity-70">{counts[id]}</span>
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Artifact Stage"
      icon={<Layers size={15} className="text-accent" />}
      size="lg"
    >
      <div className="flex flex-col gap-3">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search artifact history"
          aria-label="Search artifact history"
          size="md"
          leftIcon={<Search size={13} />}
        />

        <div className="flex flex-wrap items-center gap-1.5" aria-label="Artifact filters">
          {chip('all', 'All')}
          {chip('stage', 'Stage')}
          {chip('dashboard', 'Dashboards')}
          <span className="ml-auto text-[11px] text-text-muted">
            Versions stay available after the live panel closes.
          </span>
        </div>

        {dashErr && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            <span className="min-w-0 flex-1 truncate" title={dashErr}>Dashboard index unavailable: {dashErr}</span>
            <Button variant="ghost" size="sm" onClick={() => void loadDashboards()}>
              Retry
            </Button>
          </div>
        )}

        <div className="grid min-h-[340px] grid-cols-1 overflow-hidden rounded-xl border border-border-subtle bg-bg-panel md:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="max-h-[54vh] overflow-y-auto border-b border-border-subtle md:border-b-0 md:border-r">
            {dashLoading && rows.length === 0 ? (
              <div className="space-y-2 p-3" aria-label="Loading artifacts">
                {[0, 1, 2, 3].map((item) => <Skeleton key={item} className="h-14 w-full rounded-lg" />)}
              </div>
            ) : rows.length === 0 ? (
              <EmptyState
                icon={<Layers size={22} />}
                title={query.trim() ? 'No matching artifacts' : 'No artifacts yet'}
                description={query.trim()
                  ? 'Try a broader title, workspace, or format.'
                  : 'Rendered panels and workspace dashboards collect here with reopenable history.'}
                className="min-h-[300px]"
              />
            ) : (
              <ul className="space-y-1 p-1.5" aria-label="Artifacts">
                {rows.map((row) => (
                  <li key={row.key}>
                    {row.type === 'dashboard' ? (
                      <button
                        type="button"
                        onClick={row.open}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors',
                          'hover:border-border-subtle hover:bg-bg-hover',
                          focusRing,
                        )}
                      >
                        <LayoutDashboard size={15} className="shrink-0 text-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text-primary">{row.title}</span>
                          {row.subtitle && <span className="block truncate font-mono text-[11px] text-text-tertiary">{row.subtitle}</span>}
                        </span>
                        <Badge variant="neutral">Dashboard</Badge>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedId(row.artifact.id)}
                        aria-pressed={selectedId === row.artifact.id}
                        className={cn(
                          'flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors',
                          focusRing,
                          selectedId === row.artifact.id
                            ? 'border-accent/35 bg-accent/10'
                            : 'border-transparent hover:border-border-subtle hover:bg-bg-hover',
                        )}
                      >
                        <PanelsTopLeft size={15} className="shrink-0 text-accent" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-text-primary">{row.title}</span>
                          <span className="block truncate text-[11px] text-text-tertiary">{row.subtitle}</span>
                        </span>
                        <Badge variant="accent">Stage</Badge>
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <aside className="max-h-[54vh] overflow-y-auto bg-bg-elevated/55 p-3" aria-label="Artifact version history">
            {selected ? (
              <>
                <div className="mb-3">
                  <div className="truncate text-[13px] font-semibold text-text-primary" title={selected.title}>
                    {selected.title}
                  </div>
                  <div className="mt-0.5 text-[11px] text-text-tertiary">
                    {selected.versions.length} saved version{selected.versions.length === 1 ? '' : 's'}
                  </div>
                </div>
                <ol className="space-y-1.5">
                  {selected.versions.map((version, index) => (
                    <li key={version.id}>
                      <button
                        type="button"
                        onClick={() => reopenVersion(selected, version)}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-lg border border-border-subtle bg-bg-panel px-2.5 py-2 text-left transition-colors',
                          'hover:border-accent/35 hover:bg-bg-hover',
                          focusRing,
                        )}
                      >
                        {version.format === 'markdown'
                          ? <FileText size={14} className="mt-0.5 shrink-0 text-text-tertiary" aria-hidden="true" />
                          : <FileCode2 size={14} className="mt-0.5 shrink-0 text-text-tertiary" aria-hidden="true" />}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-xs font-medium text-text-primary">
                            v{version.version}
                            {index === 0 && <Badge variant="success">Latest</Badge>}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-text-muted">
                            <Clock3 size={10} aria-hidden="true" />
                            {formatStamp(version.createdAt)}
                          </span>
                          <span className="mt-0.5 block text-[10.5px] text-text-tertiary">
                            {versionLabel(version)} · {version.source === 'worker-merge' ? 'worker merge' : 'rendered'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <div className="flex min-h-[280px] flex-col items-center justify-center px-3 text-center">
                <PanelsTopLeft size={20} className="text-text-muted" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-text-secondary">Select a Stage artifact</p>
                <p className="mt-1 text-[11px] leading-relaxed text-text-tertiary">
                  Pick any saved version to reopen that exact canvas.
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </Modal>
  );
}
