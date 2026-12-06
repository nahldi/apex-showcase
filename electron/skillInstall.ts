                                                                              
                                                                                   
                                           
import fs from 'node:fs';
import path from 'node:path';

const SKIP_SEGMENTS = new Set(['.cursor', '.windsurf', 'node_modules', '.git', '.disabled']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;                                           
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;                          
const MAX_FILES = 400;                                       
const MAX_CONTENT_BYTES = 1024 * 1024;                                     
                                                                             
const SKILL_BODY_FILES = ['SKILL.md', 'README.md', 'readme.md', 'skill.md'] as const;

export interface SkillInstallOpts {
                                                                                             
  name?: string;
                                                                              
  from_path?: string;
                                                                           
  content?: string;
                                                                                     
  files?: Array<{ path: string; content: string }>;
                                       
  scope?: 'user' | 'project';
                                                                                        
  overwrite?: boolean;
}

export interface SkillInstallDirs {
  userSkillsDir: string;
                                                                  
  projectSkillsDir?: string;
}

export interface SkillInstallResult {
  ok: boolean;
  name?: string;
  scope?: 'user' | 'project';
  dir?: string;
  files?: number;
  live?: boolean;
  error?: string;
  note?: string;
}

                                                                     
export function sanitizeSkillDirName(raw: string): string {
  let cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\-_]/g, '-')
    .replace(/^\.+/, '')
    .replace(/^[-_]+/, '')
    .replace(/[-_]+$/, '')
    .slice(0, 60);
                                                                               
                                                                               
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) cleaned += '-skill';
  return cleaned;
}

                                                               
function isInside(root: string, p: string): boolean {
  const r = path.resolve(root);
  const t = path.resolve(p);
  return t === r || t.startsWith(r + path.sep);
}

function findSkillBodyPath(dir: string): string | null {
  for (const name of SKILL_BODY_FILES) {
    const candidate = path.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {}
  }
  return null;
}

                                                                             
                                                                                
                                           
export function parseSkillFrontmatter(md: string): { name: string; description: string; ok: boolean } {
  const text = String(md || '');
  const m = /^\uFEFF?---\s*\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return { name: '', description: '', ok: false };
  const lines = m[1].replace(/\r\n/g, '\n').split('\n');

  const grab = (key: string): string => {
    const keyRe = new RegExp(`^(\\s*)${key}\\s*:\\s*(.*?)\\s*$`, 'i');
    for (let index = 0; index < lines.length; index++) {
      const hit = keyRe.exec(lines[index]);
      if (!hit) continue;
      const inline = hit[2].trim();
      const scalar = /^([>|])([+-])?\s*(?:#.*)?$/.exec(inline);
      if (!scalar) {
        if (
          inline.length >= 2
          && ((inline.startsWith('"') && inline.endsWith('"'))
            || (inline.startsWith("'") && inline.endsWith("'")))
        ) return inline.slice(1, -1).trim();
        return inline.trim();
      }

      const parentIndent = hit[1].length;
      const block: string[] = [];
      for (let next = index + 1; next < lines.length; next++) {
        const line = lines[next];
        if (!line.trim()) {
          block.push('');
          continue;
        }
        const indent = /^\s*/.exec(line)?.[0].length || 0;
        if (indent <= parentIndent) break;
        block.push(line);
      }
      const nonEmptyIndents = block
        .filter((line) => line.trim())
        .map((line) => /^\s*/.exec(line)?.[0].length || 0);
      const indent = nonEmptyIndents.length ? Math.min(...nonEmptyIndents) : parentIndent + 1;
      const normalized = block.map((line) => line.trim() ? line.slice(indent) : '');
      const value = scalar[1] === '|'
        ? normalized.join('\n')
        : normalized.join('\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ');
      return value.trim();
    }
    return '';
  };

  const name = grab('name');
  const description = grab('description');
  return { name, description, ok: !!name && !!description };
}

const HIDDEN_UNICODE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/;
const HIDDEN_UNICODE_NAMES: Record<number, string> = {
  0x200b: 'ZERO WIDTH SPACE',
  0x200c: 'ZERO WIDTH NON-JOINER',
  0x200d: 'ZERO WIDTH JOINER',
  0x200e: 'LEFT-TO-RIGHT MARK',
  0x200f: 'RIGHT-TO-LEFT MARK',
  0x2028: 'LINE SEPARATOR',
  0x202a: 'LEFT-TO-RIGHT EMBEDDING',
  0x202b: 'RIGHT-TO-LEFT EMBEDDING',
  0x202c: 'POP DIRECTIONAL FORMATTING',
  0x202d: 'LEFT-TO-RIGHT OVERRIDE',
  0x202e: 'RIGHT-TO-LEFT OVERRIDE',
  0x2060: 'WORD JOINER',
  0x2061: 'FUNCTION APPLICATION',
  0x2062: 'INVISIBLE TIMES',
  0x2063: 'INVISIBLE SEPARATOR',
  0x2064: 'INVISIBLE PLUS',
  0xfeff: 'ZERO WIDTH NO-BREAK SPACE',
};

                                                                              
export interface SkillContentFinding {
                                                                
  reason: string;
                 
  codepoint: string;
                                
  charName: string;
                 
  line: number;
                 
  column: number;
                                                                     
  excerpt: string;
}

   
                                                                               
                                                                              
  
                                                                              
                                                                                 
                                                                              
                                                                             
                           
  
                                                               
   
export function scanSkillContentForRiskDetailed(md: string): SkillContentFinding | null {
  const raw = String(md || '');
                                                                
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const at = text.search(HIDDEN_UNICODE);
  if (at < 0) return null;
  const code = text.charCodeAt(at);
  const codepoint = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  const charName = HIDDEN_UNICODE_NAMES[code] || 'hidden control character';
  const before = text.slice(0, at);
  const line = before.split('\n').length;
  const column = at - (before.lastIndexOf('\n') + 1) + 1;
  const window = text.slice(Math.max(0, at - 40), at + 40);
  const excerpt = window.replace(
    new RegExp(HIDDEN_UNICODE.source, 'g'),
    (ch) => `\\u${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
  ).replace(/[\r\n\t]/g, ' ');
  return {
    reason: `contains hidden ${codepoint} ${charName} at line ${line} column ${column} (…${excerpt}…)`,
    codepoint,
    charName,
    line,
    column,
    excerpt,
  };
}

                                                                          
export function scanSkillContentForRisk(md: string): string {
  return scanSkillContentForRiskDetailed(md)?.reason || '';
}

                                                                              
                                   
export interface SkillCopyOutcome {
  ok: boolean;
  files: number;
  bytes: number;
                                                               
  error?: string;
}

                                                                              
                                                                          
                        
function looksBinary(buf: Buffer): boolean {
  return buf.subarray(0, 8192).includes(0x00);
}

   
                                                                               
                                                                         
  
                                                                                
                                                                               
                                                       
   
function copyTreeBounded(
  srcDir: string,
  destDir: string,
  budget: { files: number; bytes: number },
): SkillCopyOutcome {
  const startFiles = budget.files;
  const startBytes = budget.bytes;
  const done = (error?: string): SkillCopyOutcome => ({
    ok: !error,
    files: startFiles - budget.files,
    bytes: startBytes - budget.bytes,
    error,
  });
  try {
    fs.mkdirSync(destDir, { recursive: true });
  } catch (err) {
    return done(`could not create ${destDir}: ${err instanceof Error ? err.message : String(err)}`);
  }

  const walk = (dir: string, rel: string): string | null => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      return `could not read ${rel || '.'}: ${err instanceof Error ? err.message : String(err)}`;
    }
    for (const ent of entries) {
      if (SKIP_SEGMENTS.has(ent.name)) continue;
      const srcPath = path.join(dir, ent.name);
      const relPath = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        const failed = walk(srcPath, relPath);
        if (failed) return failed;
        continue;
      }
                                                                               
      if (!ent.isFile()) {
        if (ent.isSymbolicLink()) return `${relPath} is a symlink; skill trees must contain regular files only.`;
        continue;
      }
      let size = 0;
      try { size = fs.statSync(srcPath).size; } catch (err) {
        return `could not stat ${relPath}: ${err instanceof Error ? err.message : String(err)}`;
      }
      if (size > MAX_FILE_BYTES) {
        return `${relPath} is ${Math.round(size / 1024)}KB, over the ${MAX_FILE_BYTES / 1024 / 1024}MB per-file cap.`;
      }
      if (budget.files <= 0) return `too many files (cap ${MAX_FILES}); stopped at ${relPath}.`;
      if (budget.bytes - size < 0) {
        return `skill exceeds the ${MAX_TOTAL_BYTES / 1024 / 1024}MB total cap; stopped at ${relPath}.`;
      }
      const destPath = path.join(destDir, relPath);
      if (!isInside(destDir, destPath)) return `${relPath} resolves outside the skill folder.`;

      let buf: Buffer;
      try { buf = fs.readFileSync(srcPath); } catch (err) {
        return `could not read ${relPath}: ${err instanceof Error ? err.message : String(err)}`;
      }
      if (!looksBinary(buf)) {
                                                                              
        const finding = scanSkillContentForRiskDetailed(buf.toString('utf8'));
        if (finding) return `${relPath} ${finding.reason}`;
      }
      try {
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(destPath, buf);
      } catch (err) {
        return `could not write ${relPath}: ${err instanceof Error ? err.message : String(err)}`;
      }
      budget.files -= 1;
      budget.bytes -= size;
    }
    return null;
  };

  return done(walk(srcDir, '') || undefined);
}

                                                                                
export function installSkill(opts: SkillInstallOpts, dirs: SkillInstallDirs): SkillInstallResult {
  try {
    const scope: 'user' | 'project' = opts.scope === 'project' ? 'project' : 'user';
    const root = scope === 'project' ? (dirs.projectSkillsDir || '') : dirs.userSkillsDir;
    if (!root) {
      return { ok: false, error: 'project scope needs an active workspace; open a workspace or use scope:"user".' };
    }

    const hasPath = !!(opts.from_path && String(opts.from_path).trim());
    const hasContent = !!(opts.content && String(opts.content).trim());
    if (!hasPath && !hasContent) {
      return { ok: false, error: 'provide either from_path (a skill folder) or content (an inline SKILL.md).' };
    }
    if (hasPath && hasContent) {
      return { ok: false, error: 'provide from_path OR content, not both.' };
    }

                                                                                
    if (hasContent) {
      const md = String(opts.content);
      if (Buffer.byteLength(md, 'utf8') > MAX_CONTENT_BYTES) {
        return { ok: false, error: 'SKILL.md content exceeds 1MB.' };
      }
      const fm = parseSkillFrontmatter(md);
      if (!fm.ok) {
        return { ok: false, error: 'SKILL.md must start with YAML frontmatter containing name: and description:.' };
      }
      const risk = scanSkillContentForRisk(md);
      if (risk) return { ok: false, error: `refused: SKILL.md ${risk}.` };

      const name = sanitizeSkillDirName(opts.name || fm.name);
      if (!name) return { ok: false, error: 'could not derive a safe skill name.' };
      const destDir = path.join(root, name);
      if (!isInside(root, destDir)) return { ok: false, error: 'resolved path escapes the skills root.' };

      const overwrite = opts.overwrite !== false;
      const wasDisabled = fs.existsSync(path.join(destDir, '.disabled'));
      if (fs.existsSync(destDir)) {
        if (!overwrite) return { ok: false, error: `skill "${name}" already exists; pass overwrite:true to replace.` };
        fs.rmSync(destDir, { recursive: true, force: true });
      }
      fs.mkdirSync(destDir, { recursive: true });
      fs.writeFileSync(path.join(destDir, 'SKILL.md'), md, 'utf8');

      let written = 1;
      let bytes = Buffer.byteLength(md, 'utf8');
                                                                       
                             
      const skipped: string[] = [];
      for (const f of opts.files || []) {
        const relRaw = String(f?.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
        const label = relRaw || String(f?.path || '(unnamed)');
        if (written >= MAX_FILES) {
          skipped.push(`"${label}": file cap ${MAX_FILES} reached.`);
          continue;
        }
        if (!relRaw || relRaw.includes('..')) {
          skipped.push(`"${label}": needs a relative path with no "..".`);
          continue;
        }
        const body = String(f?.content ?? '');
        const bLen = Buffer.byteLength(body, 'utf8');
        if (bLen > MAX_CONTENT_BYTES) {
          skipped.push(`"${label}": ${Math.round(bLen / 1024)}KB, over the ${MAX_CONTENT_BYTES / 1024 / 1024}MB per-file cap.`);
          continue;
        }
        if (bytes + bLen > MAX_TOTAL_BYTES) {
          skipped.push(`"${label}": would exceed the ${MAX_TOTAL_BYTES / 1024 / 1024}MB total cap.`);
          continue;
        }
        const dest = path.join(destDir, relRaw);
        if (!isInside(destDir, dest)) {
          skipped.push(`"${label}": resolves outside the skill folder.`);
          continue;
        }
        const scan = scanSkillContentForRiskDetailed(body);
        if (scan) {
          skipped.push(`"${label}": ${scan.reason}`);
          continue;
        }
        try {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, body, 'utf8');
          written += 1;
          bytes += bLen;
        } catch (err) {
          skipped.push(`"${label}": write failed (${err instanceof Error ? err.message : String(err)}).`);
        }
      }
      if (wasDisabled && overwrite) {
        try { fs.writeFileSync(path.join(destDir, '.disabled'), ''); } catch {                 }
      }
      const note = 'Installed. It is live on your next turn (skills are re-scanned from disk each call) — no app update or restart.';
      return { ok: true, name, scope, dir: destDir, files: written, live: true,
        note: skipped.length ? `${note} Skipped ${skipped.length} file(s): ${skipped.join(' ')}` : note };
    }

                                                                                
    const src = path.resolve(String(opts.from_path));
    if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) {
      return { ok: false, error: `from_path is not a folder: ${src}` };
    }
    type Src = { name: string; dir: string; bodyPath: string };
    const sources: Src[] = [];
    const rootBody = findSkillBodyPath(src);
    if (rootBody) {
      sources.push({ name: opts.name || path.basename(src), dir: src, bodyPath: rootBody });
    } else {
      try {
        for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
          if (!ent.isDirectory() || SKIP_SEGMENTS.has(ent.name)) continue;
          const d = path.join(src, ent.name);
          const bodyPath = findSkillBodyPath(d);
          if (bodyPath) sources.push({ name: ent.name, dir: d, bodyPath });
        }
      } catch {                              }
    }
    if (sources.length === 0) {
      return { ok: false, error: `no skill body (${SKILL_BODY_FILES.join(', ')}) in that folder or its immediate subfolders.` };
    }

    fs.mkdirSync(root, { recursive: true });
    const overwrite = opts.overwrite !== false;
    const installed: string[] = [];
                                                                              
                                                            
    const refused: string[] = [];
    const alreadyInPlace: string[] = [];
    let totalFiles = 0;
    for (const s of sources) {
      const label = s.name || path.basename(s.dir);
      const name = sanitizeSkillDirName(s.name);
      if (!name) {
        refused.push(`"${label}": no safe folder name survives sanitizing (needs a-z, 0-9, - or _).`);
        continue;
      }
      const destDir = path.join(root, name);
      if (!isInside(root, destDir)) {
        refused.push(`"${label}": resolved install path escapes the skills root.`);
        continue;
      }
      if (path.resolve(s.dir) === path.resolve(destDir)) {
        alreadyInPlace.push(name);
        continue;
      }
                                                                         
      let md = '';
      const bodyName = path.basename(s.bodyPath);
      try {
        md = fs.readFileSync(s.bodyPath, 'utf8');
      } catch (err) {
        refused.push(`"${label}": could not read ${bodyName} (${err instanceof Error ? err.message : String(err)}).`);
        continue;
      }
      const fm = parseSkillFrontmatter(md);
      if (!fm.ok) {
        const missing = !fm.name && !fm.description
          ? 'name: and description:'
          : (!fm.name ? 'name:' : 'description:');
        refused.push(`"${label}": ${bodyName} needs YAML frontmatter with ${missing}.`);
        continue;
      }
      const finding = scanSkillContentForRiskDetailed(md);
      if (finding) {
        refused.push(`"${label}": ${bodyName} ${finding.reason}`);
        continue;
      }
      const wasDisabled = fs.existsSync(path.join(destDir, '.disabled'));
      if (fs.existsSync(destDir)) {
        if (!overwrite) {
          refused.push(`"${label}": already installed; pass overwrite:true to replace it.`);
          continue;
        }
        fs.rmSync(destDir, { recursive: true, force: true });
      }
      const budget = { files: MAX_FILES, bytes: MAX_TOTAL_BYTES };
      const copied = copyTreeBounded(s.dir, destDir, budget);
      if (!copied.ok) {
                                                                                   
        try { fs.rmSync(destDir, { recursive: true, force: true }); } catch {                   }
        refused.push(`"${label}": ${copied.error}`);
        continue;
      }
      if (wasDisabled && overwrite) {
        try { fs.writeFileSync(path.join(destDir, '.disabled'), ''); } catch {                 }
      }
      installed.push(name);
      totalFiles += copied.files;
    }
    if (installed.length === 0 && alreadyInPlace.length === 0) {
      return {
        ok: false,
        error: refused.length
          ? `nothing installed — ${refused.join(' ')}`
          : 'nothing installed (no usable skill folder in from_path).',
      };
    }
    const parts: string[] = [];
    if (installed.length) parts.push(`Installed ${installed.length} skill(s).`);
    if (alreadyInPlace.length) {
      parts.push(`Already in place, nothing copied: ${alreadyInPlace.join(', ')}.`);
    }
    if (refused.length) parts.push(`Refused: ${refused.join(' ')}`);
    parts.push('Live on your next turn — no app update or restart.');
    return {
      ok: true,
      name: [...installed, ...alreadyInPlace].join(', '),
      scope,
      dir: root,
      files: totalFiles,
      live: true,
      note: parts.join(' '),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
