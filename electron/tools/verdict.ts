                                                                                 
                                                                             
                                                        
  
                                                                              
                         
                                                                                
                                                                               
                                                         
                                                                                  
                                                                        
  
                                                                             
                                                                          

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { BountyCtx, resolveFindingDir, bountyRoot, slug, sha256, sandboxRun, SandboxInput } from './bounty.js';

const EVIDENCE_FILE_CAP = 25 * 1024 * 1024;                            

interface EvidenceRec {
  kind: string;
  file: string;                                     
  sha256: string;
  bytes: number;
  ts: string;
  note?: string;
}
interface Manifest {
  id: string;
  title?: string;
  severity?: string;
  target?: string;
  hypothesis?: string;
  state: string;                                                      
  created: string;
  updated: string;
  evidence: EvidenceRec[];
  steps?: Array<{ tool: string; summary: string; ok: boolean; ts: string }>;
  seal?: { root_sha256: string; sealed_at: string; state: string };
}
interface RegEntry {
  id: string;
  title?: string;
  severity?: string;
  target?: string;
  state: string;
  created: string;
  updated: string;
  evidence_count: number;
}

function nowIso(): string {
                                                                                
                                                                            
  return new Date().toISOString();
}

function registryPath(ctx: BountyCtx): string {
  return path.join(bountyRoot(ctx), 'findings.json');
}

async function readRegistry(ctx: BountyCtx): Promise<{ findings: RegEntry[] }> {
  try {
    const raw = await fsp.readFile(registryPath(ctx), 'utf-8');
    const j = JSON.parse(raw);
    if (j && Array.isArray(j.findings)) return j;
  } catch {}
  return { findings: [] };
}

async function writeRegistry(ctx: BountyCtx, reg: { findings: RegEntry[] }): Promise<void> {
  const p = registryPath(ctx);
  await fsp.mkdir(path.dirname(p), { recursive: true });
  await fsp.writeFile(p, JSON.stringify(reg, null, 2), 'utf-8');
}

async function readManifest(dir: string): Promise<Manifest | null> {
  try { return JSON.parse(await fsp.readFile(path.join(dir, 'manifest.json'), 'utf-8')); } catch { return null; }
}
async function writeManifest(dir: string, m: Manifest): Promise<void> {
  await fsp.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2), 'utf-8');
}

interface VResult { ok: boolean; summary: string; data: Record<string, unknown>; error?: string; artifactsDir?: string; }

function requireFindingId(ctx: BountyCtx, input: Record<string, unknown>): string | null {
  const id = ctx.findingId || (input.finding_id ? String(input.finding_id) : '');
  return id ? slug(id, '') || null : null;
}

async function findingNew(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const id = requireFindingId(ctx, input);
  if (!id) return { ok: false, summary: 'refused', data: {}, error: 'finding_id required' };
  const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
  if ('err' in fd) return { ok: false, summary: 'refused', data: {}, error: fd.err };
  const dir = fd.dir;
  await fsp.mkdir(path.join(dir, 'evidence'), { recursive: true });

  let m = await readManifest(dir);
  const created = m?.created || nowIso();
  m = {
    id,
    title: input.title != null ? String(input.title) : m?.title,
    severity: input.severity != null ? String(input.severity) : m?.severity,
    target: input.target != null ? String(input.target) : m?.target,
    hypothesis: input.hypothesis != null ? String(input.hypothesis) : m?.hypothesis,
    state: m?.state || 'active',
    created,
    updated: nowIso(),
    evidence: m?.evidence || [],
    seal: m?.seal,
  };
  await writeManifest(dir, m);

  const reg = await readRegistry(ctx);
  const existing = reg.findings.find((f) => f.id === id);
  const entry: RegEntry = {
    id, title: m.title, severity: m.severity, target: m.target,
    state: m.state, created, updated: m.updated, evidence_count: m.evidence.length,
  };
  if (existing) Object.assign(existing, entry); else reg.findings.push(entry);
  await writeRegistry(ctx, reg);

  return { ok: true, summary: `finding ${id} scaffolded (state=${m.state})`, data: { id, dir, manifest: m }, artifactsDir: dir };
}

async function findingList(_input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const reg = await readRegistry(ctx);
  return { ok: true, summary: `${reg.findings.length} findings`, data: { root: bountyRoot(ctx), findings: reg.findings } };
}

async function findingUpdate(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const id = requireFindingId(ctx, input);
  if (!id) return { ok: false, summary: 'refused', data: {}, error: 'finding_id required' };
  const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
  if ('err' in fd) return { ok: false, summary: 'refused', data: {}, error: fd.err };
  const m = await readManifest(fd.dir);
  if (!m) return { ok: false, summary: 'not found', data: {}, error: `finding ${id} has no manifest (call verdict_new first)` };
  for (const k of ['title', 'severity', 'target', 'hypothesis', 'state'] as const) {
    if (input[k] != null) (m as any)[k] = String(input[k]);
  }
  m.updated = nowIso();
  await writeManifest(fd.dir, m);
  const reg = await readRegistry(ctx);
  const e = reg.findings.find((f) => f.id === id);
  if (e) { e.title = m.title; e.severity = m.severity; e.target = m.target; e.state = m.state; e.updated = m.updated; e.evidence_count = m.evidence.length; await writeRegistry(ctx, reg); }
  return { ok: true, summary: `finding ${id} updated (state=${m.state})`, data: { id, manifest: m }, artifactsDir: fd.dir };
}

async function evidenceCapture(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const id = requireFindingId(ctx, input);
  if (!id) return { ok: false, summary: 'refused', data: {}, error: 'finding_id required' };
  const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
  if ('err' in fd) return { ok: false, summary: 'refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const m = (await readManifest(dir)) || { id, state: 'active', created: nowIso(), updated: nowIso(), evidence: [] } as Manifest;
  const kind = String(input.kind || 'note');
  const note = input.note != null ? String(input.note) : undefined;
  const evDir = path.join(dir, 'evidence');
  await fsp.mkdir(evDir, { recursive: true });
  const stamp = `${Date.now().toString(36)}-${m.evidence.length}`;

  let buf: Buffer;
  let outName: string;
  if (input.source_path) {
    const src = path.resolve(String(input.source_path));
    if (!fs.existsSync(src)) return { ok: false, summary: 'refused', data: {}, error: `source_path not found: ${src}` };
    const st = await fsp.stat(src);
    if (st.size > EVIDENCE_FILE_CAP) return { ok: false, summary: 'refused', data: {}, error: `evidence file too large (${st.size} > ${EVIDENCE_FILE_CAP})` };
    buf = await fsp.readFile(src);
    outName = `${slug(kind, 'file')}-${stamp}${path.extname(src) || ''}`;
  } else if (input.text != null) {
    buf = Buffer.from(String(input.text), 'utf-8');
    outName = `${slug(kind, 'text')}-${stamp}.txt`;
  } else {
    return { ok: false, summary: 'refused', data: {}, error: 'provide text or source_path' };
  }
  const outPath = path.join(evDir, outName);
  await fsp.writeFile(outPath, buf);
  const rec: EvidenceRec = { kind, file: path.relative(dir, outPath), sha256: sha256(buf), bytes: buf.length, ts: nowIso(), note };
  m.evidence.push(rec);
  m.updated = nowIso();
  if (m.seal) delete m.seal;                                         
  await writeManifest(dir, m);

  const reg = await readRegistry(ctx);
  const e = reg.findings.find((f) => f.id === id);
  if (e) { e.evidence_count = m.evidence.length; e.updated = m.updated; await writeRegistry(ctx, reg); }

  return { ok: true, summary: `captured ${kind} (${buf.length}B, sha ${rec.sha256.slice(0, 12)})`, data: { id, evidence: rec, total: m.evidence.length }, artifactsDir: dir };
}

async function verdictSeal(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const id = requireFindingId(ctx, input);
  if (!id) return { ok: false, summary: 'refused', data: {}, error: 'finding_id required' };
  const state = String(input.state || 'verified').toLowerCase();
  if (!['verified', 'dud', 'needs-info'].includes(state)) {
    return { ok: false, summary: 'refused', data: {}, error: `state must be verified | dud | needs-info` };
  }
  const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
  if ('err' in fd) return { ok: false, summary: 'refused', data: {}, error: fd.err };
  const m = await readManifest(fd.dir);
  if (!m) return { ok: false, summary: 'not found', data: {}, error: `finding ${id} has no manifest` };

                                                                             
                                                                        
  const leaves: string[] = [];
  const mismatches: string[] = [];
  for (const ev of [...m.evidence].sort((a, b) => a.file.localeCompare(b.file))) {
    try {
      const cur = sha256(await fsp.readFile(path.join(fd.dir, ev.file)));
      if (cur !== ev.sha256) mismatches.push(ev.file);
      leaves.push(`${ev.file}:${cur}`);
    } catch { mismatches.push(`${ev.file} (missing)`); }
  }
  const root = sha256(leaves.join('\n') + `\n#${id}#${state}`);
  m.state = state;
  m.updated = nowIso();
  m.seal = { root_sha256: root, sealed_at: nowIso(), state };
  await writeManifest(fd.dir, m);
  await fsp.writeFile(path.join(fd.dir, 'sealed-manifest.json'), JSON.stringify(m, null, 2), 'utf-8');

  const reg = await readRegistry(ctx);
  const e = reg.findings.find((f) => f.id === id);
  if (e) { e.state = state; e.updated = m.updated; await writeRegistry(ctx, reg); }

  return {
    ok: mismatches.length === 0,
    summary: `finding ${id} sealed ${state.toUpperCase()} (root ${root.slice(0, 12)}${mismatches.length ? `, ${mismatches.length} TAMPERED` : ''})`,
    data: { id, state, root_sha256: root, evidence_count: m.evidence.length, tampered: mismatches },
    artifactsDir: fd.dir,
  };
}

                                                                              
                                                                                 
                                                                         
                                                         
async function appendStep(
  dir: string,
  step: { tool: string; summary: string; ok: boolean; ts: string },
): Promise<number | null> {
  const m = await readManifest(dir);
  if (!m) return null;
  if (!Array.isArray(m.steps)) m.steps = [];
  m.steps.push(step);
  m.updated = step.ts;
  await writeManifest(dir, m);
  return m.steps.length;
}

async function verdictStep(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const id = requireFindingId(ctx, input);
  if (!id) return { ok: false, summary: 'refused', data: {}, error: 'finding_id required' };
  const tool = input.tool != null ? String(input.tool) : '';
  if (!tool) return { ok: false, summary: 'refused', data: {}, error: 'tool required (the tool name that ran)' };
  const summary = input.summary != null ? String(input.summary) : '';
  if (!summary) return { ok: false, summary: 'refused', data: {}, error: 'summary required' };
  const ok = input.ok != null ? !!input.ok : true;
  const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
  if ('err' in fd) return { ok: false, summary: 'refused', data: {}, error: fd.err };
  const step = { tool, summary, ok, ts: nowIso() };
  const total = await appendStep(fd.dir, step);
  if (total == null) return { ok: false, summary: 'not found', data: {}, error: `finding ${id} has no manifest (call verdict_new first)` };
  return {
    ok: true,
    summary: `step #${total} logged: ${tool} ${ok ? 'ok' : 'FAIL'} — ${summary.slice(0, 80)}`,
    data: { id, step, total },
    artifactsDir: fd.dir,
  };
}

interface VersionSpec { label?: string; image?: string; repo_url?: string; run_cmd?: string; setup_cmds?: string[]; env?: Record<string, string>; }

async function verdictMatrix(input: Record<string, unknown>, ctx: BountyCtx): Promise<VResult> {
  const base = (input.base && typeof input.base === 'object' ? input.base : {}) as Partial<SandboxInput>;
  const rawVersions = Array.isArray(input.versions) ? input.versions : [];
  if (rawVersions.length === 0) return { ok: false, summary: 'refused', data: {}, error: 'versions required (non-empty array)' };
  if (!String(base.run_cmd || '').trim() && !rawVersions.some((v) => v && typeof v === 'object' && String((v as VersionSpec).run_cmd || '').trim())) {
    return { ok: false, summary: 'refused', data: {}, error: 'base.run_cmd required (or a run_cmd on every version)' };
  }

                                                                              
                                                                           
  const id = ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined);
  const jobs = rawVersions.map((v, i) => {
    let label: string;
    let merged: SandboxInput;
    if (typeof v === 'string') {
      label = v;
      merged = { ...base, image: v } as SandboxInput;
    } else {
      const spec = (v && typeof v === 'object' ? v : {}) as VersionSpec;
      label = spec.label != null ? String(spec.label) : (spec.image != null ? String(spec.image) : `v${i + 1}`);
      merged = { ...base } as SandboxInput;
      if (spec.image != null) merged.image = String(spec.image);
      if (spec.repo_url != null) merged.repo_url = String(spec.repo_url);
      if (spec.run_cmd != null) merged.run_cmd = String(spec.run_cmd);
      if (Array.isArray(spec.setup_cmds)) merged.setup_cmds = spec.setup_cmds.map(String);
                                                                                 
                                                                           
      if (spec.env && typeof spec.env === 'object') {
        const exps = Object.entries(spec.env).map(([k, val]) => `export ${slug(k, 'VAR').replace(/-/g, '_')}=${JSON.stringify(String(val))}`);
        merged.setup_cmds = [...exps, ...(merged.setup_cmds || [])];
      }
    }
    return { idx: i, label, image: merged.image || 'alpine:3.20', merged };
  });

                                                                                
                                                                                 
  const CONCURRENCY = 4;
  type Row = { label: string; image: string; ok: boolean; exit_code: number | null; success?: boolean; summary: string; error?: string };
  const rows: Row[] = new Array(jobs.length);
  for (let off = 0; off < jobs.length; off += CONCURRENCY) {
    const chunk = jobs.slice(off, off + CONCURRENCY);
    await Promise.all(chunk.map(async (job) => {
      try {
        const r = await sandboxRun(job.merged, { ...ctx, findingId: id });
        const d = r.data as { exit_code?: number | null; success?: boolean };
        rows[job.idx] = {
          label: job.label,
          image: job.image,
          ok: r.ok,
          exit_code: d && d.exit_code !== undefined ? d.exit_code : null,
          success: d ? d.success : undefined,
          summary: r.summary,
          error: r.error,
        };
      } catch (e) {
        rows[job.idx] = { label: job.label, image: job.image, ok: false, exit_code: null, summary: 'lab crashed', error: e instanceof Error ? e.message : String(e) };
      }
    }));
  }

                                                                              
                                                
  const verdict = (row: Row): boolean => (row.success !== undefined ? !!row.success : row.ok);
  const table = rows.map((r) => `${r.label} ${verdict(r) ? 'PASS' : 'FAIL'}`).join(', ');
  const passed = rows.filter(verdict).length;

                                                                                 
                                    
  if (id) {
    const fd = resolveFindingDir({ ...ctx, findingId: id }, 'verdict');
    if (!('err' in fd)) {
      try { await appendStep(fd.dir, { tool: 'verdict_matrix', summary: `${passed}/${rows.length} pass: ${table}`, ok: passed > 0, ts: nowIso() }); } catch {}
    }
  }

  return {
    ok: true,
    summary: `matrix ${passed}/${rows.length} pass — ${table}`,
    data: { id, matrix: rows, passed, total: rows.length, table },
  };
}

export const VERDICT_TOOL_DEFS = [
  {
    name: 'verdict_new',
    description: "Scaffold a bounty finding: creates .apexbounty/<finding_id>/ with a manifest + evidence dir and registers it. Idempotent — re-run to update title/severity/target/hypothesis. Use at the start of verifying a hypothesis.",
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string', description: 'Stable slug for this finding (e.g. RAIL-SSRF1).' },
      title: { type: 'string' }, severity: { type: 'string', description: 'e.g. critical/high/medium/low.' },
      target: { type: 'string', description: 'Product/repo/URL under test.' },
      hypothesis: { type: 'string', description: 'The vuln hypothesis being proven/disproven.' },
    }, required: ['finding_id'] },
  },
  {
    name: 'bounty_finding_list',
    description: 'List all bounty findings in this workspace with their state + evidence count (reads .apexbounty/findings.json).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'bounty_finding_update',
    description: 'Update a finding\'s title/severity/target/hypothesis/state (active|verified|dud|needs-info). Use verdict_seal to finalize with a tamper-evident hash.',
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string' }, title: { type: 'string' }, severity: { type: 'string' },
      target: { type: 'string' }, hypothesis: { type: 'string' },
      state: { type: 'string', enum: ['active', 'verified', 'dud', 'needs-info'] },
    }, required: ['finding_id'] },
  },
  {
    name: 'evidence_capture',
    description: 'Add a piece of evidence to a finding: writes the text (or copies the file at source_path) into the finding\'s evidence dir, stamps it with a sha256 + timestamp, and appends it to the tamper-evident manifest. Adding evidence invalidates any prior seal.',
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string' },
      kind: { type: 'string', description: 'e.g. poc-output, request, response, screenshot, log, repro, note.' },
      text: { type: 'string', description: 'Inline evidence text (use this OR source_path).' },
      source_path: { type: 'string', description: 'Path to an existing artifact file to copy in (e.g. a screenshot or pcap).' },
      note: { type: 'string', description: 'Short caption.' },
    }, required: ['finding_id'] },
  },
  {
    name: 'verdict_seal',
    description: 'Finalize a finding: set state VERIFIED/DUD/needs-info and seal the evidence manifest with a root hash over every evidence digest (re-verifying each file). Reports any evidence whose hash no longer matches (tamper detection). Writes sealed-manifest.json.',
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string' },
      state: { type: 'string', enum: ['verified', 'dud', 'needs-info'], description: 'Final verdict.' },
    }, required: ['finding_id', 'state'] },
  },
  {
    name: 'verdict_step',
    description: "Append one tool step to a finding's manifest audit trail (the tool-by-tool journal of how the verdict was reached). Unlike evidence_capture, a step is just a log line — it does NOT invalidate any prior seal. Use it to record that a tool ran (e.g. ran sandbox_run / static_scan) with a one-line outcome, so the manifest is a self-documenting trail.",
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string' },
      tool: { type: 'string', description: 'Name of the tool that ran (e.g. sandbox_run, static_scan, patch_diff).' },
      summary: { type: 'string', description: 'One-line outcome of that step.' },
      ok: { type: 'boolean', description: 'Did the step succeed? Default true.' },
    }, required: ['finding_id', 'tool', 'summary'] },
  },
  {
    name: 'verdict_matrix',
    description: "Run the SAME proof-of-concept across N versions in parallel disposable Docker labs and return a pass/fail table — ideal for proving an 'affected versions' claim. Provide a base sandbox_run config + a versions array; each version is either an image tag string (e.g. 'node:18') or an object overriding base fields (label/image/repo_url/run_cmd/setup_cmds/env). Labs run ≤4 at a time and each self-reaps. A version PASSES by its success_pattern if base.success_pattern is set, else by clean exit. Logs a step into the finding's manifest when finding_id is given.",
    input_schema: { type: 'object', properties: {
      finding_id: { type: 'string', description: 'Groups artifacts + logs a step under .apexbounty/<finding_id>/.' },
      base: {
        type: 'object',
        description: 'A sandbox_run input applied to every version (image, repo_url, files, setup_cmds, run_cmd, success_pattern, network, timeout_sec, mem_mb, cpus). Each version overrides fields on top of this.',
        properties: {
          image: { type: 'string' }, repo_url: { type: 'string' },
          files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
          setup_cmds: { type: 'array', items: { type: 'string' } },
          run_cmd: { type: 'string', description: 'The PoC command (required unless every version supplies its own).' },
          success_pattern: { type: 'string', description: 'Regex; if set, a version PASSES when it matches stdout/stderr.' },
          network: { type: 'string', enum: ['none', 'bridge'] },
          timeout_sec: { type: 'number' }, mem_mb: { type: 'number' }, cpus: { type: 'number' },
        },
      },
      versions: {
        type: 'array',
        description: "One run per entry. A string is used as the full Docker image tag (e.g. 'node:18'). An object overrides base fields for that run.",
        items: {
          oneOf: [
            { type: 'string' },
            { type: 'object', properties: {
              label: { type: 'string', description: 'Row label (defaults to the image).' },
              image: { type: 'string' }, repo_url: { type: 'string' }, run_cmd: { type: 'string' },
              setup_cmds: { type: 'array', items: { type: 'string' } },
              env: { type: 'object', description: 'Env vars exported in the container before the PoC.', additionalProperties: { type: 'string' } },
            } },
          ],
        },
      },
    }, required: ['versions'] },
  },
] as const;

export const VERDICT_TOOL_NAMES: Set<string> = new Set(VERDICT_TOOL_DEFS.map((t) => t.name as string));

export async function runVerdictTool(name: string, input: Record<string, unknown>, ctx: BountyCtx): Promise<string> {
  const withId: BountyCtx = { ...ctx, findingId: ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined) };
  let r: VResult;
  try {
    if (name === 'verdict_new') r = await findingNew(input, withId);
    else if (name === 'bounty_finding_list') r = await findingList(input, withId);
    else if (name === 'bounty_finding_update') r = await findingUpdate(input, withId);
    else if (name === 'evidence_capture') r = await evidenceCapture(input, withId);
    else if (name === 'verdict_seal') r = await verdictSeal(input, withId);
    else if (name === 'verdict_step') r = await verdictStep(input, withId);
    else if (name === 'verdict_matrix') r = await verdictMatrix(input, withId);
    else return JSON.stringify({ ok: false, error: `unknown verdict tool ${name}` });
  } catch (e) {
    r = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(r, null, 2);
}
