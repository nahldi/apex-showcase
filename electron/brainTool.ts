                                                                          
  
                                                                                  
                                                                                  
                                                                                 
                                                                              
                                                                                   
                                                                           
  
                                                 
                                                                                  
                                                  
                                                                                    
                                                                          
                                                                                    
                                                                         
                                                                               

import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shell } from 'electron';

export interface BrainToolCtx {
  workspaceDir: string | null;
}

export interface BrainInput {
  action?: string;
  slug?: string;
  title?: string;
  type?: string;
  content?: string;
  tags?: unknown;
  sources?: unknown;
  confidence?: string;
  q?: string;
  text?: string;
}

const WIKI_TYPES = ['entity', 'concept', 'summary', 'synthesis'] as const;
type WikiType = (typeof WIKI_TYPES)[number];
const CATEGORY_FOR: Record<WikiType, string> = {
  entity: 'Entities',
  concept: 'Concepts',
  summary: 'Summaries',
  synthesis: 'Syntheses',
};
                                                                                
                                                                                 
const TYPE_PURPOSE: Record<WikiType, string> = {
  entity: 'a person, company, tool, API, or subsystem',
  concept: 'an idea, or how something works',
  summary: 'a condensed source — one raw/ capture boiled down',
  synthesis: 'your own conclusion drawn across several sources',
};
const MAX_PAGE_BYTES = 24_000;
const STALE_DAYS = 120;

interface PageMeta {
  slug: string;
  file: string;
  title: string;
  type: string;
  category: string;
  tags: string[];
  sources: string[];
  confidence: string;
  created: string;
  updated: string;
  body: string;
}

function brainRoot(ws: string): string {
  return path.join(ws, '.apex', 'brain');
}

                                                                              
function safeBrainPath(ws: string, ...rel: string[]): string {
  const root = path.resolve(brainRoot(ws));
  const p = path.resolve(root, ...rel);
  const within = path.relative(root, p);
  if (within === '' || within.startsWith('..') || path.isAbsolute(within)) {
    throw new Error('path escapes the brain root');
  }
  return p;
}

function isSafeSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]*$/i.test(slug) && !slug.includes('..') && slug.length <= 100;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

                                                                            
                                                                              
function schemaTemplate(): string {
  const typeRows = WIKI_TYPES
    .map((t) => `| \`${t}\` | ${TYPE_PURPOSE[t]} | \`categories/${CATEGORY_FOR[t]}\` |`)
    .join('\n');
  return [
    '# Brain schema — the maintenance contract',
    '',
    'This vault is a compounding, TYPED Markdown knowledge base. It is generated and',
    'maintained by the `brain` tool; it is plain Markdown, so Obsidian and git sit on',
    'top with zero lock-in.',
    '',
    '## Layout',
    '',
    '| Path | What it holds | Who writes it |',
    '| --- | --- | --- |',
    '| `raw/` | Immutable captured sources: pages, transcripts, exports. Never edited. | You, on capture |',
    '| `wiki/` | The typed pages you author. One idea per page. | You, via `brain ingest` |',
    '| `categories/` | Category stubs the pages point at. | Generated |',
    '| `templates/` | Page templates. | Generated |',
    '| `index.md` | The catalog. REGENERATED on every write — never hand-edit. | Generated |',
    '| `log.md` | Append-only chronological log. | Generated |',
    '| `SCHEMA.md` | This contract. | Generated once; safe to edit |',
    '',
    '## Page types (a page with any other type is rejected)',
    '',
    '| `type:` | Use it for | Category |',
    '| --- | --- | --- |',
    typeRows,
    '',
    '## Required frontmatter',
    '',
    '```yaml',
    '---',
    `type: ${WIKI_TYPES[0]}          # one of: ${WIKI_TYPES.join(' | ')}`,
    `category: "[[categories/${CATEGORY_FOR[WIKI_TYPES[0]]}]]"`,
    'tags: [tag-a, tag-b]',
    'created: YYYY-MM-DD',
    'updated: YYYY-MM-DD',
    'sources: [raw/some-capture.md, https://example.com]',
    'confidence: high        # high | med | low',
    '---',
    '```',
    '',
    '## Rules',
    '',
    '1. Cross-link pages with `[[wiki/other-slug.md]]` — `lint` reports broken links.',
    '2. Every page cites `sources[]`; a claim with no source is rot waiting to happen.',
    `3. Pages are capped at ${MAX_PAGE_BYTES} bytes. Split a big one into linked pages.`,
    '4. Slugs are kebab-case: letters, digits, hyphens. Re-using a slug updates in place.',
    `5. \`lint\` flags pages untouched for ${STALE_DAYS}+ days — re-verify or archive them.`,
    '6. `status`, `query`, and `lint` are READ-ONLY: they never create or modify files.',
    '',
  ].join('\n');
}

                                                                           
                                                                                
                                                                     
function ensureBrainSchema(brainRootAbs: string): boolean {
  const file = path.join(brainRootAbs, 'SCHEMA.md');
  try {
    if (fs.existsSync(file)) return false;
    ensureDir(brainRootAbs);
    fs.writeFileSync(file, schemaTemplate(), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function detectObsidian(): { installed: boolean; exePath?: string; protocolRegistered: boolean } {
  const forced = process.env.APEX_TEST_OBSIDIAN;
  if (forced === 'none') return { installed: false, protocolRegistered: false };
  if (forced === 'protocol') return { installed: true, protocolRegistered: true, exePath: undefined };

  try {
    let exePath: string | undefined;
    let protocolRegistered = false;

    if (process.platform === 'win32') {
      const registryKeys = [
        'HKCU\\Software\\Classes\\obsidian\\shell\\open\\command',
        'HKCR\\obsidian\\shell\\open\\command',
      ];
      for (const key of registryKeys) {
        try {
          const output = execFileSync('reg', ['query', key, '/ve'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
          });
          const command = String(output).match(/\bREG_SZ\s+(.+?)\s*$/im)?.[1]?.trim();
          if (!command) continue;
          protocolRegistered = true;
          const quotedExe = command.match(/^\s*"([^"]+\.exe)"/i)?.[1];
          const unquotedExe = command.match(/^\s*(.+?\.exe)\b/i)?.[1]?.trim();
          exePath = quotedExe || unquotedExe || exePath;
          break;
        } catch {
                                                                          
        }
      }

      if (!exePath) {
        const candidates = [
          path.join(process.env.LOCALAPPDATA || '', 'Programs', 'obsidian', 'Obsidian.exe'),
          path.join(process.env.LOCALAPPDATA || '', 'Obsidian', 'Obsidian.exe'),
          path.join(process.env.PROGRAMFILES || '', 'Obsidian', 'Obsidian.exe'),
        ];
        exePath = candidates.find((candidate) => fs.existsSync(candidate));
      }
    } else if (process.platform === 'darwin') {
      const appPath = '/Applications/Obsidian.app';
      if (fs.existsSync(appPath)) exePath = appPath;
    } else {
      try {
        const candidate = execFileSync('which', ['obsidian'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (candidate) exePath = candidate.split(/\r?\n/, 1)[0];
      } catch {
                                           
      }
    }

    return { installed: protocolRegistered || !!exePath, exePath, protocolRegistered };
  } catch {
    return { installed: false, protocolRegistered: false };
  }
}

function registerVaultInObsidianJson(vaultPath: string): void {
  try {
    const configDir = process.env.APEX_TEST_OBSIDIAN_CONFIG_DIR
      ? process.env.APEX_TEST_OBSIDIAN_CONFIG_DIR
      : process.platform === 'win32'
        ? path.join(process.env.APPDATA || '', 'obsidian')
        : process.platform === 'darwin'
          ? path.join(os.homedir(), 'Library', 'Application Support', 'obsidian')
          : path.join(os.homedir(), '.config', 'obsidian');
    const jsonPath = path.join(configDir, 'obsidian.json');

    let obj: Record<string, unknown> = {};
    let originalText: string | null = null;
    if (fs.existsSync(jsonPath)) {
      originalText = fs.readFileSync(jsonPath, 'utf8');
      const parsed = JSON.parse(originalText) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    }

    const currentVaults = obj.vaults;
    const vaults: Record<string, unknown> =
      currentVaults && typeof currentVaults === 'object' && !Array.isArray(currentVaults)
        ? currentVaults as Record<string, unknown>
        : {};
    obj.vaults = vaults;

    const normalize = (value: string) => {
      const normalized = path.normalize(value);
      return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    };
    const wanted = normalize(vaultPath);
    let selectedId = Object.entries(vaults).find(([, entry]) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
      const entryPath = (entry as Record<string, unknown>).path;
      return typeof entryPath === 'string' && normalize(entryPath) === wanted;
    })?.[0];
    if (!selectedId) selectedId = crypto.randomBytes(8).toString('hex');

                                                                               
                                                                                    
                                                                                 
                                                                                   
                      
    const priorEntry = vaults[selectedId];
    const preserved =
      priorEntry && typeof priorEntry === 'object' && !Array.isArray(priorEntry)
        ? (priorEntry as Record<string, unknown>)
        : {};
    vaults[selectedId] = { ...preserved, path: vaultPath, ts: Date.now(), open: true };

    const next = JSON.stringify(obj, null, 2);
    fs.mkdirSync(configDir, { recursive: true });

                                                                               
                                                                              
    const backupPath = `${jsonPath}.apex-backup`;
    if (originalText !== null && !fs.existsSync(backupPath)) {
      try {
        fs.writeFileSync(backupPath, originalText, { encoding: 'utf8', flag: 'wx' });
      } catch (error) {
                                                                                 
                                                                          
        if (!fs.existsSync(backupPath)) throw error;
      }
    }

                                                                                   
                                                                                    
    const tmp = `${jsonPath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, next, { encoding: 'utf8', flag: 'wx' });
      if (originalText === null) {
        if (fs.existsSync(jsonPath)) throw new Error('obsidian.json appeared during merge');
      } else if (fs.readFileSync(jsonPath, 'utf8') !== originalText) {
        throw new Error('obsidian.json changed during merge');
      }
      fs.renameSync(tmp, jsonPath);
    } catch (err) {
      try { fs.rmSync(tmp, { force: true }); } catch {}
      throw err;
    }
  } catch {
                                                                               
  }
}

function ensureObsidianVault(brainRootAbs: string): { created: string[]; vaultPath: string } {
  const created: string[] = [];
  const vaultPath = brainRootAbs;
  try {
    ensureDir(vaultPath);
    const obsidianDir = path.join(vaultPath, '.obsidian');
    ensureDir(obsidianDir);
    const files: Array<{ name: string; content: string }> = [
      {
        name: 'app.json',
        content: JSON.stringify(
          {
            alwaysUpdateLinks: true,
            newLinkFormat: 'relative',
            useMarkdownLinks: false,
            attachmentFolderPath: 'raw',
            readableLineLength: true,
            showFrontmatter: true,
          },
          null,
          2,
        ),
      },
      {
        name: 'appearance.json',
        content: JSON.stringify({ theme: 'obsidian', cssTheme: '', baseFontSize: 16 }, null, 2),
      },
      {
        name: 'core-plugins.json',
        content: JSON.stringify(
          {
            'file-explorer': true,
            'global-search': true,
            switcher: true,
            'graph': true,
            'backlink': true,
            'outgoing-link': true,
            'tag-pane': true,
            properties: true,
            'page-preview': true,
            templates: true,
            'note-composer': true,
            'command-palette': true,
            outline: true,
            'word-count': true,
            bookmarks: true,
            'file-recovery': true,
          },
          null,
          2,
        ),
      },
      {
        name: 'templates.json',
        content: JSON.stringify({ folder: 'templates' }, null, 2),
      },
      {
        name: 'graph.json',
        content: JSON.stringify(
          {
            'collapse-filter': true,
            search: '',
            showTags: true,
            showAttachments: false,
            hideUnresolved: false,
            showOrphans: true,
            'collapse-color-groups': true,
            colorGroups: [],
            'collapse-display': true,
            showArrow: false,
            textFadeMultiplier: 0,
            nodeSizeMultiplier: 1.25,
            lineSizeMultiplier: 1,
            'collapse-forces': true,
            centerStrength: 0.52,
            repelStrength: 12,
            linkStrength: 1,
            linkDistance: 220,
            scale: 1,
            close: true,
          },
          null,
          2,
        ),
      },
      {
        name: 'community-plugins.json',
        content: JSON.stringify([], null, 2),
      },
      {
        name: '.gitignore',
        content: 'workspace.json\nworkspace-mobile.json\ncache\n',
      },
    ];

    for (const entry of files) {
      const file = path.join(obsidianDir, entry.name);
      try {
        if (!fs.existsSync(file)) {
          fs.writeFileSync(file, entry.content, 'utf8');
          created.push(path.relative(vaultPath, file).replace(/\\/g, '/'));
        }
      } catch {
                                                                                         
      }
    }
  } catch {
                                                                              
  }
  return { created, vaultPath };
}

function toStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  if (typeof v === 'string') {
    return v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  }
  return [];
}

                                                                                 
function parseFrontmatter(raw: string): { fm: Record<string, string | string[]>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) return { fm: {}, body: raw };
  const fm: Record<string, string | string[]> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-zA-Z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    let val = kv[2].trim();
    if (/^\[.*\]$/.test(val)) {
      fm[key] = val
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      fm[key] = val.replace(/^["']|["']$/g, '');
    }
  }
  return { fm, body: m[2] };
}

function fmStr(fm: Record<string, string | string[]>, key: string): string {
  const v = fm[key];
  return Array.isArray(v) ? v.join(', ') : String(v ?? '');
}
function fmArr(fm: Record<string, string | string[]>, key: string): string[] {
  const v = fm[key];
  return Array.isArray(v) ? v : v ? [String(v)] : [];
}

function titleFromBody(body: string, slug: string): string {
  const h1 = /^\s*#\s+(.+?)\s*$/m.exec(body);
  return h1 ? h1[1].trim() : slug.replace(/-/g, ' ');
}

function readPage(file: string): PageMeta | null {
  let raw = '';
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const { fm, body } = parseFrontmatter(raw);
  const slug = path.basename(file, '.md');
  return {
    slug,
    file,
    title: titleFromBody(body, slug),
    type: fmStr(fm, 'type'),
    category: fmStr(fm, 'category'),
    tags: fmArr(fm, 'tags'),
    sources: fmArr(fm, 'sources'),
    confidence: fmStr(fm, 'confidence') || 'med',
    created: fmStr(fm, 'created'),
    updated: fmStr(fm, 'updated'),
    body,
  };
}

function allPages(ws: string): PageMeta[] {
  const wikiDir = path.join(brainRoot(ws), 'wiki');
  let names: string[] = [];
  try {
    names = fs.readdirSync(wikiDir).filter((n) => n.endsWith('.md') && !n.startsWith('_'));
  } catch {
    return [];
  }
  const out: PageMeta[] = [];
  for (const n of names) {
    const p = readPage(path.join(wikiDir, n));
    if (p) out.push(p);
  }
  return out;
}

const INDEX_PREAMBLE =
  '# Brain index — typed catalog\n\n' +
  'Every wiki page gets one row. Read this FIRST on any query to find the relevant pages.\n' +
  'Types + required frontmatter: see `SCHEMA.md`. This table is REGENERATED from the wiki/\n' +
  'frontmatter on every ingest — do not hand-edit; it will be overwritten.\n\n';

function regenerateIndex(ws: string): number {
  const pages = allPages(ws).sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  const rows = pages
    .map(
      (p) =>
        `| [[wiki/${p.slug}.md]] | ${p.type || '?'} | ${p.category || ''} | ${p.tags.join(', ')} | ${p.confidence || ''} | ${p.updated || ''} |`,
    )
    .join('\n');
  const table =
    '| Page | Type | Category | Tags | Confidence | Updated |\n| --- | --- | --- | --- | --- | --- |\n' +
    (rows || '| _(no pages yet)_ |  |  |  |  |  |');
  fs.writeFileSync(safeBrainPath(ws, 'index.md'), INDEX_PREAMBLE + table + '\n', 'utf8');
  return pages.length;
}

                                                                                  
                                                                                   
                                                                                    
                                                                                   
                                                                                    
const LOG_MAX_BYTES = 256 * 1024;
const LOG_MAX_ENTRY_BYTES = 16 * 1024;
const LOG_HEADER =
  '# Brain log — chronological\n\nAppend one entry per ingest / major update / lint. Newest at the bottom.\n';

function boundedLogEntry(line: string): string {
  const raw = Buffer.from(String(line || ''), 'utf8');
  if (raw.length <= LOG_MAX_ENTRY_BYTES) return raw.toString('utf8');
                                                                                
  return raw.subarray(0, LOG_MAX_ENTRY_BYTES).toString('utf8').replace(/\uFFFD$/, '') + '…[truncated]';
}

function rotateLogIfNeeded(file: string, incomingBytes: number): void {
  let size = 0;
  try {
    size = fs.statSync(file).size;
    if (size + incomingBytes <= LOG_MAX_BYTES) return;
  } catch {
    return;                                  
  }

  const rolled = file.replace(/\.md$/i, '.1.md');
  const nonce = `${process.pid}.${Date.now()}`;
  const rolledTmp = `${rolled}.${nonce}.tmp`;
  const currentTmp = `${file}.${nonce}.tmp`;
  let fd: number | undefined;
  try {
                                                                                  
                                                                                    
    const keep = Math.min(size, LOG_MAX_BYTES);
    const buffer = Buffer.alloc(keep);
    fd = fs.openSync(file, 'r');
    fs.readSync(fd, buffer, 0, keep, size - keep);
    fs.closeSync(fd);
    fd = undefined;
    let prior = buffer;
    if (size > keep) {
      const firstNewline = prior.indexOf(0x0a);
      prior = firstNewline >= 0 ? prior.subarray(firstNewline + 1) : Buffer.alloc(0);
    }
    fs.writeFileSync(rolledTmp, prior, { flag: 'wx' });
    fs.renameSync(rolledTmp, rolled);
    fs.writeFileSync(
      currentTmp,
      `${LOG_HEADER}\n_Rotated ${today()}; previous window kept in ${path.basename(rolled)}._\n`,
      { encoding: 'utf8', flag: 'wx' },
    );
    fs.renameSync(currentTmp, file);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { fs.rmSync(rolledTmp, { force: true }); } catch {}
    try { fs.rmSync(currentTmp, { force: true }); } catch {}
  }
}

function appendLog(ws: string, line: string): void {
  const file = safeBrainPath(ws, 'log.md');
  const entry = `\n## [${today()}] ${boundedLogEntry(line)}\n`;
  rotateLogIfNeeded(file, Buffer.byteLength(entry, 'utf8'));
  const seed = fs.existsSync(file) ? '' : LOG_HEADER;
  fs.appendFileSync(file, seed + entry, 'utf8');
}

/** Actions that must not touch                 */
const READ_ONLY_ACTIONS = new Set(['status', 'query', 'lint']);

function jsonErr(msg: string): string {
  return `error: ${msg}`;
}

                                                                                       
export async function runBrainTool(input: BrainInput, ctx: BrainToolCtx): Promise<string> {
  const ws = ctx?.workspaceDir;
  if (!ws) {
    return jsonErr('this session has no workspace folder, so it has no brain. Set a folder first.');
  }
  const action = String(input?.action || 'query').toLowerCase();

  try {
    const root = brainRoot(ws);
                                                                              
                                                                             
                                                                                
    const readOnly = READ_ONLY_ACTIONS.has(action);
    if (!readOnly) {
      ensureDir(root);
      ensureBrainSchema(root);
    }
    const vault = readOnly
      ? { created: [] as string[], vaultPath: root }
      : ensureObsidianVault(root);

    if (action === 'open') {
      const indexPath = path.join(root, 'index.md');
      const det = detectObsidian();

      if (!det.installed) {
        let folderOpened = false;
        try {
          const error = await shell.openPath(vault.vaultPath);
          folderOpened = !error;
        } catch {
                                                                           
        }
        return JSON.stringify(
          {
            ok: true,
            obsidianInstalled: false,
            opened: false,
            folderOpened,
            vaultPath: vault.vaultPath,
            indexPath,
            downloadUrl: 'https://obsidian.md/download',
            hint: "Obsidian isn't installed — opened your brain folder instead. Install Obsidian, then use 'Open folder as vault' and pick this folder to get the graph + wikilinks.",
          },
          null,
          2,
        );
      }

      registerVaultInObsidianJson(vault.vaultPath);
      const obsidianUri = `obsidian://open?path=${encodeURIComponent(indexPath.replace(/\\/g, '/'))}`;
      let opened = false;
      let method = '';
      if (det.exePath) {
                                                                                       
                                                                                        
                                                                                      
                                                                                     
                                                                                     
                                                                            
        opened = await new Promise<boolean>((resolve) => {
          let settled = false;
          const finish = (value: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
          };
          const timer = setTimeout(() => finish(false), 2500);
          try {
            const child = spawn(det.exePath as string, [obsidianUri], { detached: true, stdio: 'ignore' });
            child.on('spawn', () => {
              try { child.unref(); } catch {}
              finish(true);
            });
            child.on('error', () => finish(false));
          } catch {
                                                                                       
            finish(false);
          }
        });
        if (opened) method = 'exe';
      }
      if (!opened && det.protocolRegistered) {
        try {
          await shell.openExternal(obsidianUri);
          method = 'protocol';
          opened = method === 'protocol';
        } catch {
                                   
        }
      }
      if (!opened) {
        try {
          await shell.openPath(vault.vaultPath);
          method = 'folder';
        } catch {
                                                                                 
        }
      }
      return JSON.stringify(
        {
          ok: true,
          obsidianInstalled: true,
          opened,
          method,
          vaultPath: vault.vaultPath,
          obsidianUri,
          indexPath,
          hint: opened
            ? 'Obsidian is opening this vault.'
            : "Couldn't auto-launch Obsidian — opened the folder; use 'Open folder as vault' on it.",
        },
        null,
        2,
      );
    }

    if (action === 'status') {
      const exists = fs.existsSync(root);
      const pages = exists ? allPages(ws).length : 0;
      const schemaPresent = fs.existsSync(path.join(root, 'SCHEMA.md'));
      return JSON.stringify({ ok: true, exists, pages, schemaPresent, root: '.apex/brain' }, null, 2);
    }

    if (action === 'ingest') {
      const slug = String(input.slug || '').trim().toLowerCase().replace(/\.md$/, '');
      if (!slug || !isSafeSlug(slug)) {
        return jsonErr('ingest needs a safe kebab-case slug (letters/digits/hyphen, no path separators or "..").');
      }
      const type = String(input.type || '').trim().toLowerCase();
      if (!(WIKI_TYPES as readonly string[]).includes(type)) {
        return jsonErr(`type must be one of: ${WIKI_TYPES.join(' | ')} (got "${type || 'none'}").`);
      }
      const content = String(input.content || '').trim();
      if (!content) return jsonErr('ingest needs content (the page body, Markdown).');
      const title = String(input.title || '').trim() || slug.replace(/-/g, ' ');
      const tags = toStringArray(input.tags);
      const sources = toStringArray(input.sources);
      const confidence = ['high', 'med', 'low'].includes(String(input.confidence || '').toLowerCase())
        ? String(input.confidence).toLowerCase()
        : 'med';

      const wikiDir = safeBrainPath(ws, 'wiki');
      ensureDir(wikiDir);
      const file = safeBrainPath(ws, 'wiki', `${slug}.md`);

                                                                            
      let created = today();
      const prior = readPage(file);
      if (prior && prior.created) created = prior.created;

      const body = /^\s*#\s+/.test(content) ? content : `# ${title}\n\n${content}`;
      const frontmatter =
        '---\n' +
        `type: ${type}\n` +
        `category: "[[categories/${CATEGORY_FOR[type as WikiType]}]]"\n` +
        `tags: [${tags.join(', ')}]\n` +
        `created: ${created}\n` +
        `updated: ${today()}\n` +
        `sources: [${sources.join(', ')}]\n` +
        `confidence: ${confidence}\n` +
        '---\n\n';
      const page = frontmatter + body.trimEnd() + '\n';
      if (Buffer.byteLength(page, 'utf8') > MAX_PAGE_BYTES) {
        return jsonErr(`page too large (${Buffer.byteLength(page, 'utf8')} bytes; max ${MAX_PAGE_BYTES}). Split it into linked pages.`);
      }
      fs.writeFileSync(file, page, 'utf8');
      const indexedPages = regenerateIndex(ws);
      appendLog(ws, `ingest — ${prior ? 'updated' : 'created'} [[wiki/${slug}.md]] (${type})`);
      return JSON.stringify(
        { ok: true, page: `wiki/${slug}.md`, updated: !!prior, indexedPages, note: 'Page written + index.md regenerated. Cite sources from raw/ so claims stay traceable.' },
        null,
        2,
      );
    }

    if (action === 'query') {
      const q = String(input.q || '').trim().toLowerCase();
      const terms = q.split(/[^a-z0-9]+/i).filter((t) => t.length > 1);
      let indexMd = '';
      try {
        indexMd = fs.readFileSync(safeBrainPath(ws, 'index.md'), 'utf8');
      } catch {
        indexMd = '(no index yet — brain is empty)';
      }
      const pages = allPages(ws);
      const scored = pages
        .map((p) => {
          const hay = `${p.title} ${p.tags.join(' ')} ${p.type} ${p.body}`.toLowerCase();
          const score = terms.length === 0 ? 1 : terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
          const idx = terms.length ? p.body.toLowerCase().indexOf(terms[0]) : 0;
          const start = Math.max(0, idx - 60);
          const excerpt = p.body.slice(start, start + 220).replace(/\s+/g, ' ').trim();
          return { slug: p.slug, title: p.title, type: p.type, tags: p.tags, score, excerpt };
        })
        .filter((m) => m.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      return JSON.stringify({ ok: true, pages: pages.length, index: indexMd, matches: scored }, null, 2);
    }

    if (action === 'lint') {
      const pages = allPages(ws);
      const slugs = new Set(pages.map((p) => p.slug));
      const inbound = new Set<string>();
      const linkRe = /\[\[wiki\/([a-z0-9-]+)\.md\]\]/gi;
      for (const p of pages) {
        let m: RegExpExecArray | null;
        while ((m = linkRe.exec(p.body))) {
          if (m[1] !== p.slug) inbound.add(m[1].toLowerCase());
        }
      }
      const issues: { page: string; kind: string; detail: string }[] = [];
      const now = Date.now();
      for (const p of pages) {
        if (!(WIKI_TYPES as readonly string[]).includes(p.type)) {
          issues.push({ page: p.slug, kind: p.type ? 'bad-type' : 'bad-frontmatter', detail: `type "${p.type || 'missing'}" is not one of ${WIKI_TYPES.join('|')}` });
        }
        if (!p.created || !p.updated) {
          issues.push({ page: p.slug, kind: 'bad-frontmatter', detail: 'missing created/updated date' });
        }
        if (p.sources.length === 0) {
          issues.push({ page: p.slug, kind: 'missing-sources', detail: 'no sources[] — claims are untraceable; cite raw/ files or URLs' });
        }
        if (Buffer.byteLength(p.body, 'utf8') > MAX_PAGE_BYTES) {
          issues.push({ page: p.slug, kind: 'oversized', detail: 'body exceeds the page cap; split into linked pages' });
        }
        let m: RegExpExecArray | null;
        const lr = /\[\[wiki\/([a-z0-9-]+)\.md\]\]/gi;
        while ((m = lr.exec(p.body))) {
          if (!slugs.has(m[1].toLowerCase())) {
            issues.push({ page: p.slug, kind: 'broken-link', detail: `links to [[wiki/${m[1]}.md]] which does not exist` });
          }
        }
        if (!inbound.has(p.slug)) {
          issues.push({ page: p.slug, kind: 'orphan', detail: 'no other page links here — connect it or confirm it is a top-level entry' });
        }
        if (p.updated) {
          const age = (now - Date.parse(p.updated + 'T00:00:00Z')) / 86_400_000;
          if (Number.isFinite(age) && age > STALE_DAYS) {
            issues.push({ page: p.slug, kind: 'stale', detail: `not updated in ${Math.round(age)} days — re-verify or archive` });
          }
        }
      }
      const counts: Record<string, number> = {};
      for (const i of issues) counts[i.kind] = (counts[i.kind] || 0) + 1;
      return JSON.stringify({ ok: true, pages: pages.length, counts, issues }, null, 2);
    }

    if (action === 'log') {
      const text = String(input.text || '').trim();
      if (!text) return jsonErr('log needs text.');
      appendLog(ws, text.slice(0, 300));
      return JSON.stringify({ ok: true, note: 'appended to log.md' }, null, 2);
    }

    return jsonErr(`unknown action "${action}". Use: status | query | ingest | lint | log | open.`);
  } catch (e) {
    return jsonErr(e instanceof Error ? e.message : String(e));
  }
}
