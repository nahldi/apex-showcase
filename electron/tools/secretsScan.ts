                                                                                
                                                                              
  
                           
                                                                               
                                                                                
                                                                               
                                                                               
  
                            
                                                                     
                                                                               
                                                               
                                                                           
                                                                                 
                                
                                                                              
                                                                                 
                                                                        

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface SecretsCtx {
                                                                        
  workspaceDir?: string;
}

interface SResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

// ----------------------------------------------------------------------------
//                                                            
// ----------------------------------------------------------------------------
const MAX_FILES = 2000;
const MAX_FILE_BYTES = 2_000_000;                                                
const MAX_FINDINGS = 500;
const MAX_LINE_LEN = 4000;                                                       
const SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'dist', 'build', '.next', 'out', 'release', '__pycache__', '.cache', 'vendor', 'coverage']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar', '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm', '.mp4', '.mp3', '.wav', '.woff', '.woff2', '.ttf', '.eot', '.class', '.jar']);

// ----------------------------------------------------------------------------
//                                                                       
// ----------------------------------------------------------------------------
interface Rule {
  id: string;
  vendor: string;
  re: RegExp;
                                                                                
  group?: number;
}

const RULES: Rule[] = [
  { id: 'aws-access-key-id', vendor: 'AWS', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'aws-mws-key', vendor: 'AWS-MWS', re: /\bamzn\.mws\.[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g },
  { id: 'github-pat-classic', vendor: 'GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{36}\b/g },
  { id: 'github-pat-fine', vendor: 'GitHub', re: /\bgithub_pat_[A-Za-z0-9_]{82}\b/g },
  { id: 'gitlab-pat', vendor: 'GitLab', re: /\bglpat-[A-Za-z0-9_-]{20}\b/g },
  { id: 'slack-token', vendor: 'Slack', re: /\bxox[baprs]-[A-Za-z0-9-]{10,48}\b/g },
  { id: 'slack-webhook', vendor: 'Slack', re: /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9_]+\/B[A-Za-z0-9_]+\/[A-Za-z0-9_]+/g },
  { id: 'google-api-key', vendor: 'Google', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'google-oauth-id', vendor: 'Google', re: /\b[0-9]+-[0-9a-z_]{32}\.apps\.googleusercontent\.com\b/g },
  { id: 'stripe-secret', vendor: 'Stripe', re: /\b[rs]k_live_[0-9a-zA-Z]{24,}\b/g },
  { id: 'sendgrid', vendor: 'SendGrid', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g },
  { id: 'twilio-sid', vendor: 'Twilio', re: /\bSK[0-9a-fA-F]{32}\b/g },
  { id: 'npm-token', vendor: 'npm', re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { id: 'openai-key', vendor: 'OpenAI', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { id: 'anthropic-key', vendor: 'Anthropic', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'jwt', vendor: 'JWT', re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { id: 'private-key-block', vendor: 'PrivateKey', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY(?: BLOCK)?-----/g },
  { id: 'aws-secret-assign', vendor: 'AWS', re: /(?:aws_secret_access_key|aws_secret)\s*[:=]\s*['"]?([A-Za-z0-9/+]{40})['"]?/gi, group: 1 },
];

                                                                             
                                                                               
                                                                            
                                       
const GENERIC_ASSIGN = /(?:^|[^A-Za-z0-9_.-])['"]?([A-Za-z_][A-Za-z0-9_.-]{0,127})['"]?\s*[:=]\s*['"]?([A-Za-z0-9+/=_.-]{16,100})['"]?/gi;

                                                                             
const PLACEHOLDER = /^(?:x{6,}|0{6,}|your[_-]?|example|placeholder|changeme|todo|none|null|undefined|true|false|test|dummy|sample|<.*>|\$\{.*\}|process\.env|import\.meta)/i;

function credentialKeyParts(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

const CREDENTIAL_KEY_QUALIFIER = /^(?:id|key|value|v?\d+|prod(?:uction)?|dev(?:elopment)?|stag(?:e|ing)|local|test(?:ing)?|qa|sandbox|preview)$/;

                                                                              
function isCredentialKey(key: string): boolean {
  const parts = credentialKeyParts(key);
  if (!parts.length) return false;

  const trailingMetadata = (from: number): boolean =>
    parts.slice(from).every((part) => CREDENTIAL_KEY_QUALIFIER.test(part));

  for (let i = 0; i < parts.length; i++) {
    if (/^(?:secret|token|password|passwd|pwd|authorization)$/.test(parts[i]) && trailingMetadata(i + 1)) return true;
  }

  for (let i = 0; i + 1 < parts.length; i++) {
    const pair = `${parts[i]}_${parts[i + 1]}`;
    if (/^(?:api_key|access_key|private_key|session_key|client_secret|auth_token|refresh_token|session_token|bearer_token)$/.test(pair)
      && trailingMetadata(i + 2)) return true;
  }

  const compact = parts.join('');
  return /^(?:(?:api|auth|access|refresh|client|private|session|github|gitlab|slack|openai|anthropic|bearer|database|db)(?:key|token|secret|password)|apikey)$/.test(compact);
}

                                                                          
function entropy(s: string): number {
  if (!s) return 0;
  const freq: Record<string, number> = {};
  for (const ch of s) freq[ch] = (freq[ch] || 0) + 1;
  let h = 0;
  const n = s.length;
  for (const k in freq) {
    const p = freq[k] / n;
    h -= p * Math.log2(p);
  }
  return h;
}

function redact(value: string): string {
  const v = value || '';
  if (v.length <= 8) return `${v.slice(0, 2)}…(${v.length})`;
  return `${v.slice(0, 4)}…${v.slice(-2)} (${v.length} chars)`;
}

interface Finding {
  rule: string;
  vendor: string;
  file: string | null;
  line: number;
  redacted: string;
  entropy: number;
  generic: boolean;
}

                                                                               
function scanText(text: string, file: string | null, includeEntropy: boolean, out: Finding[]): void {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (out.length >= MAX_FINDINGS) return;
    const line = lines[i];
    if (!line || line.length > MAX_LINE_LEN) continue;

                      
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rule.re.exec(line)) !== null) {
        const value = rule.group != null ? m[rule.group] : m[0];
        if (!value) continue;
        out.push({ rule: rule.id, vendor: rule.vendor, file, line: i + 1, redacted: redact(value), entropy: Math.round(entropy(value) * 100) / 100, generic: false });
        if (out.length >= MAX_FINDINGS) return;
        if (m.index === rule.re.lastIndex) rule.re.lastIndex++;                    
      }
    }

                                          
    if (includeEntropy) {
      GENERIC_ASSIGN.lastIndex = 0;
      let g: RegExpExecArray | null;
      while ((g = GENERIC_ASSIGN.exec(line)) !== null) {
        const keyName = g[1] || '';
        const value = g[2] || '';
        if (g.index === GENERIC_ASSIGN.lastIndex) GENERIC_ASSIGN.lastIndex++;
        if (!isCredentialKey(keyName) || !value || PLACEHOLDER.test(value)) continue;
        const h = entropy(value);
                                                                        
                                                      
        if (h < 3.6 || value.length < 16) continue;
                                                                            
        if (out.some((f) => f.file === file && f.line === i + 1 && !f.generic)) continue;
        out.push({ rule: `generic-assignment:${keyName.toLowerCase()}`, vendor: 'Generic', file, line: i + 1, redacted: redact(value), entropy: Math.round(h * 100) / 100, generic: true });
        if (out.length >= MAX_FINDINGS) return;
      }
    }
  }
}

                                                                             
function resolveInWorkspace(ws: string | undefined, rel: string): string | null {
  const base = ws && ws.trim() ? path.resolve(ws) : process.cwd();
  const abs = path.resolve(base, rel);
  const baseWithSep = base.endsWith(path.sep) ? base : base + path.sep;
  if (abs !== base && !abs.startsWith(baseWithSep)) return null;
  return abs;
}

function realPathIsWithin(baseReal: string, candidateReal: string): boolean {
  const rel = path.relative(baseReal, candidateReal);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function resolvedPathsEqual(a: string, b: string): boolean {
  return path.relative(a, b) === '';
}

function sameFileIdentity(a: fs.Stats, b: fs.Stats): boolean {
  if (a.ino !== 0 || b.ino !== 0) {
    return a.dev === b.dev && a.ino === b.ino;
  }
                                                                            
                                                                               
  return a.size === b.size && a.birthtimeMs === b.birthtimeMs && a.mtimeMs === b.mtimeMs;
}

async function resolveRealInWorkspace(baseReal: string, candidate: string): Promise<string | null> {
  try {
    const real = await fsp.realpath(candidate);
    return realPathIsWithin(baseReal, real) ? real : null;
  } catch {
    return null;
  }
}

async function walk(dir: string, files: string[], baseReal: string): Promise<void> {
  if (files.length >= MAX_FILES) return;
  const realDir = await resolveRealInWorkspace(baseReal, dir);
  if (!realDir) return;
  let entries: fs.Dirent[];
  try {
    const dirStat = await fsp.lstat(realDir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return;
    entries = await fsp.readdir(realDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (files.length >= MAX_FILES) return;
                                                                           
                                                                               
                                                                     
    if (e.isSymbolicLink()) continue;
    const candidate = path.join(realDir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || e.name.startsWith('.git')) continue;
      const childReal = await resolveRealInWorkspace(baseReal, candidate);
      if (!childReal) continue;
      await walk(childReal, files, baseReal);
    } else if (e.isFile()) {
      if (BINARY_EXT.has(path.extname(e.name).toLowerCase())) continue;
      files.push(candidate);
    }
  }
}

async function readWorkspaceFile(candidate: string, baseReal: string): Promise<{ buf: Buffer; stat: fs.Stats; real: string } | null> {
  try {
    const candidateStat = await fsp.lstat(candidate);
    if (candidateStat.isSymbolicLink() || !candidateStat.isFile()) return null;
  } catch {
    return null;
  }
  const real = await resolveRealInWorkspace(baseReal, candidate);
  if (!real) return null;

                                                                             
                                                                          
                                                                           
  const noFollow = (fs.constants as typeof fs.constants & { O_NOFOLLOW?: number }).O_NOFOLLOW ?? 0;
  let handle: fsp.FileHandle | null = null;
  try {
    const beforeOpen = await fsp.lstat(real);
    if (beforeOpen.isSymbolicLink() || !beforeOpen.isFile()) return null;
    handle = await fsp.open(real, fs.constants.O_RDONLY | noFollow);
    const stat = await handle.stat();
    if (!stat.isFile()) return null;
    const pathStat = await fsp.lstat(real);
    if (pathStat.isSymbolicLink() || !pathStat.isFile() || !sameFileIdentity(stat, pathStat)) return null;
    const verifiedReal = await resolveRealInWorkspace(baseReal, real);
    if (!verifiedReal || !resolvedPathsEqual(real, verifiedReal)) return null;
    const buf = await handle.readFile();
    return { buf, stat, real: verifiedReal };
  } catch {
    return null;
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

async function scan(input: Record<string, unknown>, ctx: SecretsCtx): Promise<SResult> {
  const includeEntropy = input.include_entropy !== false;              
  const findings: Finding[] = [];

                                                                              
  if (typeof input.text === 'string' && input.text) {
    scanText(input.text, (input.label as string) || '(inline text)', includeEntropy, findings);
    return summarize(findings, { mode: 'text', bytes: input.text.length });
  }

                                           
  const rel = typeof input.path === 'string' ? input.path : '';
  if (!rel) {
    return { ok: false, summary: 'refused', data: {}, error: 'provide `text` to scan a blob, or `path` (file/dir under the workspace) to scan files' };
  }
  const abs = resolveInWorkspace(ctx.workspaceDir, rel);
  if (!abs) {
    return { ok: false, summary: 'refused', data: {}, error: `path escapes the workspace: ${rel}` };
  }
  let baseReal: string;
  const lexicalBase = ctx.workspaceDir && ctx.workspaceDir.trim() ? path.resolve(ctx.workspaceDir) : process.cwd();
  try {
    baseReal = await fsp.realpath(lexicalBase);
  } catch {
    return { ok: false, summary: 'refused', data: {}, error: 'workspace path is unavailable' };
  }
  try {
    const requestedStat = await fsp.lstat(abs);
    const requestedWorkspaceRoot = resolvedPathsEqual(lexicalBase, abs);
    if (requestedStat.isSymbolicLink() && !requestedWorkspaceRoot) {
      return { ok: false, summary: 'refused', data: {}, error: `path may not be a symbolic link or junction: ${rel}` };
    }
  } catch {
    return { ok: false, summary: 'refused', data: {}, error: `path not found: ${rel}` };
  }
  const realAbs = await resolveRealInWorkspace(baseReal, abs);
  if (!realAbs) {
    return { ok: false, summary: 'refused', data: {}, error: `path resolves outside the workspace: ${rel}` };
  }
  let stat: fs.Stats;
  try {
    stat = await fsp.stat(realAbs);
  } catch {
    return { ok: false, summary: 'refused', data: {}, error: `path not found: ${rel}` };
  }

  const fileList: string[] = [];
  if (stat.isDirectory()) {
    await walk(realAbs, fileList, baseReal);
  } else if (stat.isFile()) {
    fileList.push(realAbs);
  } else {
    return { ok: false, summary: 'refused', data: {}, error: `path is not a regular file or directory: ${rel}` };
  }

  let scanned = 0;
  let skipped = 0;
  for (const f of fileList) {
    if (findings.length >= MAX_FINDINGS) break;
    try {
      const opened = await readWorkspaceFile(f, baseReal);
      if (!opened) { skipped++; continue; }
      if (opened.stat.size > MAX_FILE_BYTES) { skipped++; continue; }
      const { buf } = opened;
                                                                 
      if (buf.subarray(0, 1024).includes(0)) { skipped++; continue; }
      const rels = path.relative(baseReal, opened.real);
      scanText(buf.toString('utf-8'), rels, includeEntropy, findings);
      scanned++;
    } catch {
      skipped++;
    }
  }

  return summarize(findings, {
    mode: stat.isDirectory() ? 'dir' : 'file',
    files_total: fileList.length,
    files_scanned: scanned,
    files_skipped: skipped,
    capped_files: fileList.length >= MAX_FILES,
  });
}

function summarize(findings: Finding[], extra: Record<string, unknown>): SResult {
  const byVendor: Record<string, number> = {};
  for (const f of findings) byVendor[f.vendor] = (byVendor[f.vendor] || 0) + 1;
  const capped = findings.length >= MAX_FINDINGS;
  const named = findings.filter((f) => !f.generic).length;
  const generic = findings.length - named;
  return {
    ok: true,
    summary:
      findings.length === 0
        ? 'no secrets found'
        : `${findings.length} potential secret${findings.length === 1 ? '' : 's'} (${named} named, ${generic} entropy-based)${capped ? ` [capped at ${MAX_FINDINGS}]` : ''}`,
    data: {
      count: findings.length,
      by_vendor: byVendor,
      capped,
      findings,
      note: 'Values are REDACTED (prefix + length + entropy). Verify each in context before acting; entropy-based hits can be false positives.',
      ...extra,
    },
  };
}

export const SECRETSSCAN_TOOL_DEFS = [
  {
    name: 'secrets_scan',
    description:
      "Scan text or workspace files for leaked secrets (gitleaks-style): cloud keys (AWS/Google/Stripe/SendGrid/Twilio), VCS tokens (GitHub/GitLab), Slack tokens+webhooks, OpenAI/Anthropic/npm keys, JWTs, PEM private-key blocks, plus a generic high-entropy assignment detector. Matched values are REDACTED in the output (vendor + prefix + length + entropy), never echoed whole. Read-only; never writes or executes. Provide `text` to scan a blob you already fetched, OR `path` (a file or directory under the workspace) to walk and scan files.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Inline text/artifact body to scan. Use this for a fetched response body or pasted blob.' },
        label: { type: 'string', description: 'Optional display label for the inline text (shown as the "file" in findings).' },
        path: { type: 'string', description: 'A file or directory under the workspace to scan (walked recursively, common build/dep dirs skipped).' },
        include_entropy: { type: 'boolean', description: 'Include the generic high-entropy assignment detector (default true). Set false for named-rule hits only (fewer false positives).' },
      },
      required: [],
    },
  },
] as const;

export const SECRETSSCAN_TOOL_NAMES: Set<string> = new Set(SECRETSSCAN_TOOL_DEFS.map((t) => t.name as string));

export async function runSecretsScanTool(name: string, input: Record<string, unknown>, ctx: SecretsCtx): Promise<string> {
  let r: SResult;
  try {
    if (name === 'secrets_scan') r = await scan(input, ctx);
    else r = { ok: false, summary: `unknown tool ${name}`, data: {}, error: `unknown secrets tool ${name}` };
  } catch (e) {
    r = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(r, null, 2);
}
