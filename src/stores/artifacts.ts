import { create } from 'zustand';
import type {
  ArtifactStageEntry,
  ArtifactStageFormat,
  ArtifactStageSource,
  ArtifactStageVersion,
} from '../types';

const ARTIFACT_STAGE_STORAGE_KEY = 'apex.artifact-stage.v1';
const ARTIFACT_HISTORY_CAP = 60;
const VERSION_HISTORY_CAP = 12;
const MAX_PERSISTED_CHARS = 3_500_000;

export interface AddArtifactInput {
  id: string;
  title?: string;
  sessionId?: string;
  html?: string;
  markdown?: string;
  chartConfig?: unknown;
  format?: ArtifactStageFormat;
  versionId?: string;
  source?: ArtifactStageSource;
}

interface ArtifactsState {
  panels: ArtifactStageEntry[];
  addPanel: (artifact: AddArtifactInput) => void;
  removePanel: (id: string) => void;
  clear: () => void;
}

function inferFormat(input: AddArtifactInput): ArtifactStageFormat {
  if (input.format) return input.format;
  if (input.markdown != null) return 'markdown';
  if (input.chartConfig != null && input.html == null) return 'chart';
  return 'html';
}

function contentSignature(value: Pick<ArtifactStageVersion, 'format' | 'html' | 'markdown' | 'chartConfig'>): string {
  try {
    return JSON.stringify([value.format, value.html ?? null, value.markdown ?? null, value.chartConfig ?? null]);
  } catch {
    return [value.format, value.html ?? '', value.markdown ?? '', String(value.chartConfig ?? '')].join('\u0000');
  }
}

function isVersion(value: unknown): value is ArtifactStageVersion {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<ArtifactStageVersion>;
  return typeof v.id === 'string'
    && Number.isFinite(v.version)
    && Number.isFinite(v.createdAt)
    && (v.format === 'html' || v.format === 'markdown' || v.format === 'chart');
}

function isEntry(value: unknown): value is ArtifactStageEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<ArtifactStageEntry>;
  return typeof entry.id === 'string'
    && typeof entry.title === 'string'
    && Number.isFinite(entry.createdAt)
    && Number.isFinite(entry.updatedAt)
    && Array.isArray(entry.versions)
    && entry.versions.length > 0
    && entry.versions.every(isVersion);
}

function fitForStorage(entries: ArtifactStageEntry[]): ArtifactStageEntry[] {
  const fitted = entries.map((entry) => ({
    ...entry,
    versions: entry.versions.map((version) => ({ ...version })),
  }));

  let encoded = JSON.stringify({ version: 1, entries: fitted });
  while (encoded.length > MAX_PERSISTED_CHARS) {
    const withHistory = fitted
      .map((entry, index) => ({ index, count: entry.versions.length }))
      .filter((row) => row.count > 1)
      .sort((a, b) => b.count - a.count)[0];

    if (withHistory) {
      fitted[withHistory.index].versions.pop();
    } else if (fitted.length > 1) {
      fitted.pop();
    } else {
      break;
    }
    encoded = JSON.stringify({ version: 1, entries: fitted });
  }
  return fitted;
}

function persistHistory(entries: ArtifactStageEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const fitted = fitForStorage(entries);
    window.localStorage.setItem(
      ARTIFACT_STAGE_STORAGE_KEY,
      JSON.stringify({ version: 1, entries: fitted }),
    );
  } catch {
                                                                                     
  }
}

function loadHistory(): ArtifactStageEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ARTIFACT_STAGE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { version?: unknown; entries?: unknown };
    if (parsed.version !== 1 || !Array.isArray(parsed.entries)) return [];
    return parsed.entries
      .filter(isEntry)
      .map((entry) => ({
        ...entry,
        versions: entry.versions
          .slice()
          .sort((a, b) => b.version - a.version)
          .slice(0, VERSION_HISTORY_CAP),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, ARTIFACT_HISTORY_CAP);
  } catch {
    return [];
  }
}

export const useArtifacts = create<ArtifactsState>((set) => ({
  panels: loadHistory(),
  addPanel: (input) =>
    set((state) => {
      const now = Date.now();
      const existing = state.panels.find((entry) => entry.id === input.id);
      const nextVersionNumber = (existing?.versions[0]?.version ?? 0) + 1;
      const version: ArtifactStageVersion = {
        id: input.versionId?.trim() || `${input.id}:v${nextVersionNumber}`,
        version: nextVersionNumber,
        createdAt: now,
        format: inferFormat(input),
        html: input.html,
        markdown: input.markdown,
        chartConfig: input.chartConfig,
        source: input.source ?? 'render-panel',
      };

      const sameAsLatest = existing?.versions[0]
        && contentSignature(existing.versions[0]) === contentSignature(version);
      const nextEntry: ArtifactStageEntry = {
        id: input.id,
        title: input.title?.trim() || existing?.title || 'Untitled artifact',
        sessionId: input.sessionId ?? existing?.sessionId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: sameAsLatest ? (existing?.updatedAt ?? now) : now,
        versions: sameAsLatest
          ? existing!.versions
          : [version, ...(existing?.versions ?? [])].slice(0, VERSION_HISTORY_CAP),
      };

      const panels = [
        nextEntry,
        ...state.panels.filter((entry) => entry.id !== input.id),
      ].slice(0, ARTIFACT_HISTORY_CAP);
      persistHistory(panels);
      return { panels };
    }),
  removePanel: (id) =>
    set((state) => {
      const panels = state.panels.filter((entry) => entry.id !== id);
      persistHistory(panels);
      return { panels };
    }),
  clear: () =>
    set(() => {
      persistHistory([]);
      return { panels: [] };
    }),
}));
