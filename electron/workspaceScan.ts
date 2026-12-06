import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_SKIP_DIRS = new Set([
  'node_modules', 'dist', 'build', 'out', '.next', '.git', 'release', '.cache',
  '.turbo', 'coverage', '.venv', 'venv', '__pycache__', '.idea', '.vscode',
]);
const DEFAULT_MAX_DEPTH = 14;
const YIELD_EVERY_ENTRIES = 128;

export interface WorkspaceWalkEntry {
  path: string;
  rel: string;
  name: string;
}

export interface WorkspaceSearchMatch {
  path: string;
  rel: string;
  line: number;
  preview: string;
}

export interface WorkspaceSearchResult {
  matches: WorkspaceSearchMatch[];
  truncated: boolean;
  scanned: number;
  error?: string;
}

interface ScanOptions {
  signal?: AbortSignal;
  maxDepth?: number;
  skipDirs?: ReadonlySet<string>;
  yieldEvery?: number;
}

function visibleWorkspaceEntry(name: string): boolean {
  return !name.startsWith('.') || name === '.gitignore' || name === '.env.example';
}

function relativePath(root: string, full: string): string {
  return path.relative(root, full).split(path.sep).join('/');
}

function yieldToMainLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function rootIsDirectory(root: string): Promise<boolean> {
  try { return (await fs.promises.stat(root)).isDirectory(); }
  catch { return false; }
}

export async function walkWorkspaceFiles(
  root: string,
  options: ScanOptions & { max?: number } = {},
): Promise<WorkspaceWalkEntry[]> {
  if (!root || options.signal?.aborted || !(await rootIsDirectory(root))) return [];
  const max = Math.max(1, Math.min(20_000, options.max || 8_000));
  const maxDepth = Math.max(0, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const skipDirs = options.skipDirs || DEFAULT_SKIP_DIRS;
  const yieldEvery = Math.max(1, options.yieldEvery || YIELD_EVERY_ENTRIES);
  const out: WorkspaceWalkEntry[] = [];
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  let visited = 0;

  while (stack.length && out.length < max && !options.signal?.aborted) {
    const { dir, depth } = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { continue; }
    for (const entry of entries) {
      if (options.signal?.aborted || out.length >= max) break;
      if (!visibleWorkspaceEntry(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name) && depth < maxDepth) stack.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile()) {
        out.push({ path: full, rel: relativePath(root, full), name: entry.name });
      }
      visited += 1;
      if (visited % yieldEvery === 0) await yieldToMainLoop();
    }
  }
  return out;
}

export async function searchWorkspaceFiles(
  root: string,
  query: string,
  options: ScanOptions & {
    regex?: boolean;
    caseSensitive?: boolean;
    wholeWord?: boolean;
    maxResults?: number;
    maxFiles?: number;
    maxFileBytes?: number;
  } = {},
): Promise<WorkspaceSearchResult> {
  const empty = { matches: [], truncated: false, scanned: 0 };
  if (!root || !query || options.signal?.aborted || !(await rootIsDirectory(root))) return empty;
  const maxResults = Math.max(1, Math.min(2_000, options.maxResults || 400));
  const maxFiles = Math.max(1, Math.min(20_000, options.maxFiles || 6_000));
  const maxFileBytes = Math.max(1, options.maxFileBytes || 1_000_000);
  const maxDepth = Math.max(0, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const skipDirs = options.skipDirs || DEFAULT_SKIP_DIRS;
  const yieldEvery = Math.max(1, options.yieldEvery || YIELD_EVERY_ENTRIES);
  let matcher: RegExp;
  try {
    let pattern = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (options.wholeWord) pattern = `\\b${pattern}\\b`;
    matcher = new RegExp(pattern, options.caseSensitive ? 'g' : 'gi');
  } catch {
    return { ...empty, error: 'bad regex' };
  }

  const matches: WorkspaceSearchMatch[] = [];
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  let scanned = 0;
  let visited = 0;
  let truncated = false;

  outer: while (stack.length && !options.signal?.aborted) {
    const { dir, depth } = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); }
    catch { continue; }
    for (const entry of entries) {
      if (options.signal?.aborted) { truncated = true; break outer; }
      if (!visibleWorkspaceEntry(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name) && depth < maxDepth) stack.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile()) continue;
      if (scanned >= maxFiles) { truncated = true; break outer; }

      let buffer: Buffer;
      try {
        const stat = await fs.promises.stat(full);
        if (stat.size > maxFileBytes) continue;
        buffer = await fs.promises.readFile(full);
      } catch { continue; }
      if (buffer.subarray(0, 8_192).includes(0)) continue;
      scanned += 1;
      const lines = buffer.toString('utf8').split(/\r?\n/);
      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        matcher.lastIndex = 0;
        if (!matcher.test(lines[lineIndex])) continue;
        matches.push({
          path: full,
          rel: relativePath(root, full),
          line: lineIndex + 1,
          preview: lines[lineIndex].slice(0, 240),
        });
        if (matches.length >= maxResults) { truncated = true; break outer; }
      }
      visited += 1;
      if (visited % yieldEvery === 0) await yieldToMainLoop();
    }
  }
  return { matches, truncated, scanned };
}
