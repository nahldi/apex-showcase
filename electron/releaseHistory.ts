import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

export const RELEASE_HISTORY_SCHEMA_VERSION = 1 as const;
export const RELEASE_HISTORY_MAX_RELEASES = 300;
export const RELEASE_HISTORY_MAX_BYTES = 2 * 1024 * 1024;

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface ReleaseCategory {
  name: string;
  items: string[];
}

export interface ReleaseEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  categories: ReleaseCategory[];
}

export interface ReleaseHistory {
  schemaVersion: typeof RELEASE_HISTORY_SCHEMA_VERSION;
  currentVersion: string;
  releases: ReleaseEntry[];
}

export interface ReleaseHistoryError {
  ok: false;
  error: string;
}

export type ReleaseHistoryResult = ReleaseHistory | ReleaseHistoryError;

function semverParts(version: string): number[] {
  return version.split('.').map((part) => Number.parseInt(part, 10));
}

function isNewer(left: string, right: string): boolean {
  const a = semverParts(left);
  const b = semverParts(right);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isBoundedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim() === value;
}

export function validateReleaseHistory(value: unknown): value is ReleaseHistory {
  if (typeof value !== 'object' || value === null) return false;
  const history = value as Record<string, unknown>;
  if (history.schemaVersion !== RELEASE_HISTORY_SCHEMA_VERSION ||
      typeof history.currentVersion !== 'string' || !VERSION_RE.test(history.currentVersion) ||
      !Array.isArray(history.releases) || history.releases.length < 1 || history.releases.length > RELEASE_HISTORY_MAX_RELEASES) {
    return false;
  }

  const seen = new Set<string>();
  let previousVersion: string | undefined;
  for (const candidate of history.releases) {
    if (typeof candidate !== 'object' || candidate === null) return false;
    const release = candidate as Record<string, unknown>;
    if (typeof release.version !== 'string' || !VERSION_RE.test(release.version) || seen.has(release.version) ||
        (previousVersion !== undefined && !isNewer(previousVersion, release.version)) ||
        !(release.date === '' || isIsoDate(release.date)) || !isBoundedText(release.title, 240) || !isBoundedText(release.summary, 600) ||
        !Array.isArray(release.categories) || release.categories.length < 1 || release.categories.length > 16) {
      return false;
    }
    seen.add(release.version);
    previousVersion = release.version;
    for (const candidateCategory of release.categories) {
      if (typeof candidateCategory !== 'object' || candidateCategory === null) return false;
      const category = candidateCategory as Record<string, unknown>;
      if (!isBoundedText(category.name, 80) || !Array.isArray(category.items) ||
          category.items.length < 1 || category.items.length > 40 ||
          !category.items.every((item) => isBoundedText(item, 500))) return false;
    }
  }
  return seen.has(history.currentVersion);
}

function getReleaseHistoryPath(): string {
  const isDev = !app.isPackaged;
  if (isDev) {
    return path.join(process.cwd(), 'build', 'generated', 'release-history.json');
  }
  return path.join(process.resourcesPath, 'release-history.json');
}

export function readReleaseHistory(): ReleaseHistoryResult {
  const filePath = getReleaseHistoryPath();
  try {
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: 'release-history.json not found' };
    }
    if (fs.statSync(filePath).size > RELEASE_HISTORY_MAX_BYTES) {
      return { ok: false, error: 'release-history.json exceeds 2 MiB' };
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    if (Buffer.byteLength(raw, 'utf8') > RELEASE_HISTORY_MAX_BYTES) {
      return { ok: false, error: 'release-history.json exceeds 2 MiB' };
    }
    const parsed = JSON.parse(raw);
    if (!validateReleaseHistory(parsed)) {
      return { ok: false, error: 'invalid schema or content' };
    }
    return parsed;
  } catch (e: any) {
    return { ok: false, error: String(e?.message || e) };
  }
}

export function getCurrentVersion(): string {
  const result = readReleaseHistory();
  if ('currentVersion' in result) return result.currentVersion;
  return app.getVersion();
}
