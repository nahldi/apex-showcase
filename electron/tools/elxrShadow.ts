                                                                       
  
                                                                               
                                                                            
                                                                               
                                                                              
                                                                              
                                                                               
                                                                               
  
                                                  
                                                                              
                                      
                                                                               
                                                                       
                                                                                
                                                                         
                                                                             
                                                                               
                                                                              
                                                                           
                                                                          
  
                                                                        
                                                                           
                                                                             
                                                                           
                                                                        

import fsp from 'node:fs/promises';
import path from 'node:path';

import {
  elxrLoadDb,
  elxrStoreDir,
  elxrAppendEvent,
  type Db,
  type Row,
  type ElxrCtx,
} from './elxrStore.js';

// ---------------------------------------------------------------------------
//                     
// ---------------------------------------------------------------------------

                                                                          
interface ShadowResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  error?: string;
}

type Tier = 'GREEN' | 'YELLOW' | 'RED';
type StepStatus = 'DONE' | 'STOPPED' | 'NOT_REACHED';

                                                 
interface ShadowStep {
  step: number;
  name: string;
  tier: Tier;
  status: StepStatus;
  detail: string;
  artifact?: string;
}

// ---------------------------------------------------------------------------
//                   
// ---------------------------------------------------------------------------

function nowIso(): string {
                                                                           
                                                
  return new Date().toISOString();
}

function norm(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

                                                                                  
function asLines(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  const s = str(v);
  return s ? [s] : [];
}

// ---------------------------------------------------------------------------
//               
// ---------------------------------------------------------------------------

                                                                               
const ARTIFACT_CAP_BYTES = 200 * 1024;
                                                                        
const REPORT_READ_CAP_BYTES = 20 * 1024;
                                                                         
const REPORT_LIST_LIMIT = 100;

   
                                                                              
                                                                              
                                                                              
                                                         
   
function safeFindingId(raw: unknown): { ok: true; id: string } | { ok: false; error: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, error: 'finding_id is required' };
  const cleaned = s.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned !== s) {
    return {
      ok: false,
      error: `finding_id '${s}' has characters outside [a-zA-Z0-9_-]; refused (path-traversal guard)`,
    };
  }
  return { ok: true, id: cleaned };
}

                                                                                
function shadowDirFor(ctx: ElxrCtx, safeId: string): string {
  return path.join(elxrStoreDir(ctx), 'shadow', safeId);
}

                                                                               
function capBytes(s: string, maxBytes: number): string {
  if (Buffer.byteLength(s, 'utf-8') <= maxBytes) return s;
  const marker = '\n[TRUNCATED: artifact cap reached]';
  const budget = Math.max(0, maxBytes - Buffer.byteLength(marker, 'utf-8'));
  let cut = Buffer.from(s, 'utf-8').subarray(0, budget).toString('utf-8');
                                                                         
  const replacementChar = String.fromCharCode(0xfffd);
  while (cut.endsWith(replacementChar)) cut = cut.slice(0, -1);
  return cut + marker;
}

                                                                           
async function writeArtifact(dir: string, fixedName: string, content: string): Promise<string> {
  await fsp.mkdir(dir, { recursive: true });
  const p = path.join(dir, fixedName);
  await fsp.writeFile(p, capBytes(content, ARTIFACT_CAP_BYTES), 'utf-8');
  return p;
}

async function dirExists(p: string): Promise<boolean> {
  try {
    return (await fsp.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
                                                                         
  
                                                                        
                     
  
                                                                            
                                                                               
//                  
// ---------------------------------------------------------------------------

                                                                        
const P_ACCEPTED_BY_SEVERITY: Record<string, number> = {
  critical: 0.7,
  high: 0.55,
  medium: 0.4,
  low: 0.25,
  info: 0.1,
  informational: 0.1,
  none: 0.1,
};
const P_ACCEPTED_DEFAULT = 0.4;                                        

                                                                                
const BAND_BY_SEVERITY: Record<string, number> = {
  critical: 5000,
  high: 1800,
  medium: 600,
  low: 150,
  info: 0,
  informational: 0,
  none: 0,
};
const BAND_DEFAULT = 600;                                   

                                                                              
const P_PAYS_BY_CHANNEL: Record<string, number> = {
  hackerone: 0.9,
  h1: 0.9,
  bugcrowd: 0.85,
  intigriti: 0.85,
  huntr: 0.75,
  github: 0.5,
  ghsa: 0.5,
  vdp: 0.2,
  direct: 0.6,
};
const P_PAYS_DEFAULT = 0.6;

                                                  
const NOVELTY_FACTOR: Record<string, number> = {
  novel: 1.3,
  high: 1.2,
  medium: 1.0,
  known: 0.8,
  low: 0.8,
  duplicate: 0.3,
  dupe: 0.3,
};
const NOVELTY_DEFAULT = 1.0;

                                                                     
const EFFORT_USD_PER_HOUR = 75;
const EFFORT_HOURS_DEFAULT = 4;

interface EvBreakdown {
  p_accepted: number;
  p_channel_pays: number;
  expected_band_usd: number;
  novelty_factor: number;
  effort_hours: number;
  effort_cost_usd: number;
  defaults_used: string[];
}

interface EvScore {
  ev_score: number;
  breakdown: EvBreakdown;
}

                                                                                 
function scoreFinding(f: Record<string, unknown>): EvScore {
  const defaults: string[] = [];

  const severity = norm(f.severity);
  const channel = norm(f.channel);
  const novelty = norm(f.novelty);

  let pAccepted: number;
  if (severity && severity in P_ACCEPTED_BY_SEVERITY) {
    pAccepted = P_ACCEPTED_BY_SEVERITY[severity];
  } else {
    pAccepted = P_ACCEPTED_DEFAULT;
    defaults.push('p_accepted=default(0.4) (no/unknown severity)');
  }

  let pPays: number;
  if (channel && channel in P_PAYS_BY_CHANNEL) {
    pPays = P_PAYS_BY_CHANNEL[channel];
  } else {
    pPays = P_PAYS_DEFAULT;
    defaults.push('p_channel_pays=default(0.6) (no/unknown channel)');
  }

  let band: number;
  if (f.est_band_usd != null && Number.isFinite(Number(f.est_band_usd))) {
    band = Math.max(0, Number(f.est_band_usd));
  } else if (severity && severity in BAND_BY_SEVERITY) {
    band = BAND_BY_SEVERITY[severity];
  } else {
    band = BAND_DEFAULT;
    defaults.push('expected_band_usd=default(600) (no est_band_usd / unknown severity)');
  }

  let nov: number;
  if (novelty && novelty in NOVELTY_FACTOR) {
    nov = NOVELTY_FACTOR[novelty];
  } else {
    nov = NOVELTY_DEFAULT;
    defaults.push('novelty_factor=default(1.0) (no/unknown novelty)');
  }

  let hours: number;
  if (f.effort_hours != null && Number.isFinite(Number(f.effort_hours))) {
    hours = Math.max(0, Number(f.effort_hours));
  } else {
    hours = EFFORT_HOURS_DEFAULT;
    defaults.push(`effort_hours=default(${EFFORT_HOURS_DEFAULT}h)`);
  }
  const effortCost = hours * EFFORT_USD_PER_HOUR;

  const ev = pAccepted * pPays * band * nov - effortCost;

  return {
    ev_score: round2(ev),
    breakdown: {
      p_accepted: pAccepted,
      p_channel_pays: pPays,
      expected_band_usd: band,
      novelty_factor: nov,
      effort_hours: hours,
      effort_cost_usd: round2(effortCost),
      defaults_used: defaults,
    },
  };
}

// ---------------------------------------------------------------------------
                                                                    
  
                                                                               
                                                                            
                                                                  
                                                               
                                                    
//                                                                              
// ---------------------------------------------------------------------------

const TOS_KNOWN_VERDICTS = new Set(['forbidden', 'restricted', 'allowed']);
const TOS_FAIL_CLOSED = 'unknown(fail closed)';

                                                                    
function verdictFromEntry(entry: unknown): string {
  let v = '';
  if (typeof entry === 'string') {
    v = norm(entry);
  } else if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
    const o = entry as Record<string, unknown>;
    v = norm(o.verdict) || norm(o.policy) || norm(o.status) || norm(o.ruling);
  }
  return TOS_KNOWN_VERDICTS.has(v) ? v : TOS_FAIL_CLOSED;
}

                                                                       
function lookupChannelInMap(map: Record<string, unknown>, channel: string): unknown {
  for (const [k, v] of Object.entries(map)) {
    if (norm(k) === channel) return v;
  }
  return undefined;
}

interface TosVerdict {
  channel: string;
  verdict: string;
  would_hard_block: boolean;
  source: string;
}

async function tosVerdictFor(ctx: ElxrCtx, rawChannel: string): Promise<TosVerdict> {
  const channel = norm(rawChannel);
  const file = path.join(elxrStoreDir(ctx), 'tos-policy.json');
  const failClosed = (why: string): TosVerdict => ({
    channel: channel || '(none)',
    verdict: TOS_FAIL_CLOSED,
    would_hard_block: true,
    source: why,
  });

  if (!channel) return failClosed('finding has no channel; nothing to look up');

  let parsed: unknown;
  try {
    parsed = JSON.parse(await fsp.readFile(file, 'utf-8'));
  } catch {
    return failClosed(`${file} missing or unreadable`);
  }
  if (!parsed || typeof parsed !== 'object') return failClosed('tos-policy.json is not an object');

  const obj = parsed as Record<string, unknown>;
  let entry: unknown;

                                              
  if (obj.channels && typeof obj.channels === 'object' && !Array.isArray(obj.channels)) {
    entry = lookupChannelInMap(obj.channels as Record<string, unknown>, channel);
  }
                                                    
  if (entry === undefined && Array.isArray(obj.policies)) {
    entry = (obj.policies as unknown[]).find(
      (p) => !!p && typeof p === 'object' && norm((p as Record<string, unknown>).channel) === channel,
    );
  }
                                          
  if (entry === undefined) {
    entry = lookupChannelInMap(obj, channel);
  }

  if (entry === undefined) return failClosed(`channel '${channel}' not present in tos-policy.json`);

  const verdict = verdictFromEntry(entry);
  return {
    channel,
    verdict,
                                                                            
    would_hard_block: verdict === 'forbidden' || verdict === TOS_FAIL_CLOSED,
    source: file,
  };
}

// ---------------------------------------------------------------------------
//                                                                          
// ---------------------------------------------------------------------------

                                                             
function fieldOrGap(value: string, fieldName: string, gaps: string[]): string {
  if (value) return value;
  gaps.push(fieldName);
  return `[OPERATOR: fill ${fieldName}]`;
}

                                                                           
const FIELD_SLICE = 20_000;

interface DraftOut {
  markdown: string;
  gaps: string[];
  evidence_paths: string[];
}

function composeDraft(finding: Row, programName: string): DraftOut {
  const gaps: string[] = [];

  const title = fieldOrGap(str(finding.title).slice(0, 300), 'title', gaps);
  const severity = fieldOrGap(str(finding.severity).slice(0, 60), 'severity', gaps);
  const bugClass = fieldOrGap(str(finding.bug_class).slice(0, 120), 'bug_class', gaps);
  const channel = fieldOrGap(str(finding.channel).slice(0, 120), 'channel', gaps);

                                                        
  const summaryBody = (str(finding.summary) || str(finding.description)).slice(0, FIELD_SLICE);
  const impactBody = str(finding.impact).slice(0, FIELD_SLICE);
  const remediationBody = str(finding.remediation).slice(0, FIELD_SLICE);

                                             
  const reproLines = asLines(finding.repro_steps).map((l) => l.slice(0, 2000));

                                                                         
                                                                         
  const evidencePaths = [...asLines(finding.evidence), ...asLines(finding.evidence_paths)]
    .map((p) => p.slice(0, 1000));

  const lines: string[] = [
    `# ${title}`,
    '',
    `- Severity: ${severity}`,
    `- Bug class: ${bugClass}`,
    `- Channel: ${channel}`,
    `- Program: ${programName || '[OPERATOR: fill program]'}`,
    '',
    '## Summary',
    '',
    fieldOrGap(summaryBody, 'summary', gaps),
    '',
    '## Steps to reproduce',
    '',
  ];
  if (reproLines.length) {
    reproLines.forEach((l, i) => lines.push(`${i + 1}. ${l}`));
  } else {
    lines.push(fieldOrGap('', 'repro_steps', gaps));
  }
  lines.push('', '## Impact', '', fieldOrGap(impactBody, 'impact', gaps), '', '## Evidence', '');
  if (evidencePaths.length) {
    for (const p of evidencePaths) lines.push(`- ${p}`);
    lines.push('', '(paths listed as recorded on the finding; files not read by shadow mode)');
  } else {
    lines.push(fieldOrGap('', 'evidence', gaps));
  }
  lines.push('', '## Remediation', '', fieldOrGap(remediationBody, 'remediation', gaps), '');
  lines.push('---');
  lines.push(
    `DRAFT composed by ELXR shadow mode at ${nowIso()} (UTC). ` +
      'Finding text is untrusted data reproduced as-is. NOT submitted anywhere.',
  );

  return { markdown: lines.join('\n'), gaps, evidence_paths: evidencePaths };
}

// ---------------------------------------------------------------------------
//                      
// ---------------------------------------------------------------------------

interface Links {
  program: Row | undefined;
  programName: string;
  submissions: Array<{ id: string; status: string; channel: string }>;
}

function resolveLinks(db: Db, finding: Row): Links {
  const programId = finding.program_id != null ? String(finding.program_id) : '';
  const program = programId ? db.programs.find((p) => p.id === programId) : undefined;
  const programName = program
    ? str(program.name) || str(program.title) || program.id
    : '';
  const submissions = db.submissions
    .filter((s) => String(s.finding_id ?? '') === finding.id)
    .map((s) => ({ id: s.id, status: str(s.status) || 'unset', channel: str(s.channel) }));
  return { program, programName, submissions };
}

// ---------------------------------------------------------------------------
//                                    
// ---------------------------------------------------------------------------

const REQUIRED_FIELDS = ['title', 'severity', 'bug_class', 'channel'] as const;

async function shadowRun(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ShadowResult> {
  const guard = safeFindingId(input.finding_id);
  if (!guard.ok) {
    return { ok: false, summary: 'elxr_shadow refused', data: {}, error: guard.error };
  }
  const findingId = guard.id;

  const db = await elxrLoadDb(ctx);
  const finding = db.findings.find((r) => r.id === findingId);
  if (!finding) {
    return {
      ok: false,
      summary: 'elxr_shadow refused',
      data: { finding_id: findingId },
      error: `no finding ${findingId} in the datastore`,
    };
  }

  const links = resolveLinks(db, finding);
  const dir = shadowDirFor(ctx, findingId);
  const startedAt = nowIso();
  const steps: ShadowStep[] = [];

                                                                              
  const missing = REQUIRED_FIELDS.filter((f) => !str(finding[f]));
  const present = REQUIRED_FIELDS.filter((f) => !!str(finding[f]));
  steps.push({
    step: 1,
    name: 'validate',
    tier: 'GREEN',
    status: 'DONE',
    detail:
      `required fields present: ${present.join(', ') || '(none)'}; ` +
      `missing: ${missing.join(', ') || '(none)'}; ` +
      `program: ${links.programName || 'unresolved'}; linked submissions: ${links.submissions.length}`,
  });

                                                                              
  const ev = scoreFinding(finding);
  const b = ev.breakdown;
  steps.push({
    step: 2,
    name: 'ev_score',
    tier: 'GREEN',
    status: 'DONE',
    detail:
      `EV $${ev.ev_score} = ${b.p_accepted} * ${b.p_channel_pays} * $${b.expected_band_usd} * ` +
      `${b.novelty_factor} - $${b.effort_cost_usd}` +
      (b.defaults_used.length ? ` (defaults: ${b.defaults_used.join('; ')})` : ''),
  });

                                                                              
  const draft = composeDraft(finding, links.programName);
  const draftPath = await writeArtifact(dir, 'report-draft.md', draft.markdown);
  steps.push({
    step: 3,
    name: 'draft_report',
    tier: 'GREEN',
    status: 'DONE',
    detail: `wrote report-draft.md (${draft.gaps.length} operator gap(s)${draft.gaps.length ? `: ${draft.gaps.join(', ')}` : ''})`,
    artifact: draftPath,
  });

                                                                              
  const tos = await tosVerdictFor(ctx, str(finding.channel));
  steps.push({
    step: 4,
    name: 'tos_gate',
    tier: 'GREEN',
    status: 'DONE',
    detail:
      `channel '${tos.channel}' verdict: ${tos.verdict}` +
      (tos.would_hard_block
        ? ' -> a REAL run would HARD BLOCK at submission (forbidden or unknown fails closed)'
        : ''),
  });

                                                                              
  const wouldFire = {
    action: 'submit_report',
    channel: str(finding.channel) || 'unknown',
    program: links.programName || 'unknown',
    program_id: finding.program_id != null ? String(finding.program_id) : null,
    draft_path: draftPath,
    expected_band_usd: b.expected_band_usd,
    ev_usd: ev.ev_score,
    approval: 'YELLOW one-tap operator approval',
  };
  const whyTap =
    'Submission is an outward action: it leaves this machine, creates a permanent record ' +
    'with the program, and spends reputation. That is YELLOW tier, so it needs your one tap. ' +
    'Shadow mode is structurally unable to fire it.';

  const submitDetail =
    `WOULD submit '${str(finding.title).slice(0, 120) || findingId}' to ${wouldFire.program} ` +
    `via ${wouldFire.channel}; draft at ${draftPath}; expected band $${wouldFire.expected_band_usd}` +
    (tos.would_hard_block ? `; NOTE: real run would HARD BLOCK here (ToS ${tos.verdict})` : '');

                                                                               
                                                                              
                                                
  const plannedSteps: ShadowStep[] = [
    ...steps,
    { step: 5, name: 'package_evidence', tier: 'GREEN', status: 'DONE', detail: 'wrote plan.json (this file)' },
    { step: 6, name: 'submit', tier: 'YELLOW', status: 'STOPPED', detail: submitDetail },
    { step: 7, name: 'vendor_email', tier: 'YELLOW', status: 'NOT_REACHED', detail: 'outward vendor email; would need its own tap' },
    { step: 8, name: 'disclosure', tier: 'RED', status: 'NOT_REACHED', detail: 'public disclosure is never automated' },
  ];
  const plan = {
    kind: 'elxr_shadow_plan',
    finding_id: findingId,
    generated: startedAt,
    ev,
    tos,
    would_fire: wouldFire,
    finding_snapshot: finding,
    program_snapshot: links.program ?? null,
    linked_submissions: links.submissions,
    steps: plannedSteps,
    boundary_note: 'Shadow artifacts only. Nothing left this machine; nothing was submitted.',
  };
  const planPath = await writeArtifact(dir, 'plan.json', JSON.stringify(plan, null, 2));
  steps.push({
    step: 5,
    name: 'package_evidence',
    tier: 'GREEN',
    status: 'DONE',
    detail: 'wrote plan.json (full step plan + finding snapshot + EV breakdown)',
    artifact: planPath,
  });

                                                                               
  steps.push({ step: 6, name: 'submit', tier: 'YELLOW', status: 'STOPPED', detail: submitDetail });
  steps.push({
    step: 7,
    name: 'vendor_email',
    tier: 'YELLOW',
    status: 'NOT_REACHED',
    detail: 'outward vendor email; would need its own tap',
  });
  steps.push({
    step: 8,
    name: 'disclosure',
    tier: 'RED',
    status: 'NOT_REACHED',
    detail: 'public disclosure is never automated',
  });

                                                                               
  const marker = (s: ShadowStep): string =>
    s.status === 'DONE' ? '[DONE-GREEN]' : s.status === 'STOPPED' ? '[STOPPED-YELLOW]' : '[NOT REACHED]';
  const summaryPath = path.join(dir, 'summary.md');
  const summaryLines: string[] = [
    `# ELXR shadow run - finding ${findingId}`,
    '',
    `- Finding: '${str(finding.title).slice(0, 120) || '[no title]'}' [${str(finding.severity) || '?'} / ${str(finding.bug_class) || '?'}] via ${str(finding.channel) || '?'}`,
    `- Program: ${links.programName || 'unresolved'} | linked submissions: ${links.submissions.length}`,
    `- EV: $${ev.ev_score} (${b.p_accepted} * ${b.p_channel_pays} * $${b.expected_band_usd} * ${b.novelty_factor} - $${b.effort_cost_usd})`,
    `- ToS verdict for '${tos.channel}': ${tos.verdict}${tos.would_hard_block ? ' -> real run would HARD BLOCK at submit' : ''}`,
    `- Ran: ${startedAt} (UTC)`,
    '',
    '## Pipeline',
    '',
    ...steps.map((s) => `${s.step}. ${marker(s)} ${s.name}${s.tier !== 'GREEN' && s.status === 'NOT_REACHED' ? ` (would be ${s.tier})` : ''} - ${s.detail}`),
    '',
    '## The stopped action (what your one tap would fire)',
    '',
    `Submit '${str(finding.title).slice(0, 120) || findingId}' to ${wouldFire.program} via ${wouldFire.channel}.`,
    `Draft: ${draftPath}`,
    `Expected band: $${wouldFire.expected_band_usd} | EV: $${ev.ev_score}`,
    '',
    `Why it needs a tap: ${whyTap}`,
    ...(tos.would_hard_block
      ? ['', `HARD BLOCK note: ToS verdict is '${tos.verdict}', so even with a tap the real pipeline would refuse this channel.`]
      : []),
    '',
    '## Artifacts (all local; nothing submitted)',
    '',
    `- ${draftPath}`,
    `- ${planPath}`,
    `- ${summaryPath}`,
    '',
    'Nothing left this machine. Nothing was submitted.',
  ];
  const summaryMarkdown = summaryLines.join('\n');
  await writeArtifact(dir, 'summary.md', summaryMarkdown);

                                                                                
  await elxrAppendEvent(ctx, {
    kind: 'shadow_run',
    finding_id: findingId,
    stopped_at: 'submit',
    ev: ev.ev_score,
    ts: nowIso(),
  });

  return {
    ok: true,
    summary:
      `shadow run ${findingId}: 5 GREEN step(s) DONE, STOPPED at submit (YELLOW); ` +
      `EV $${ev.ev_score}; ToS ${tos.verdict}; artifacts in ${dir}`,
    data: {
      finding_id: findingId,
      artifact_dir: dir,
      artifacts: { report_draft: draftPath, plan: planPath, summary: summaryPath },
      ev,
      tos,
      stopped_at: 'submit',
      would_fire: wouldFire,
      why_tap: whyTap,
      steps,
      summary_markdown: summaryMarkdown,
      honesty_note:
        'Shadow mode: GREEN steps ran for real; the YELLOW submit was described, not fired. ' +
        'Nothing left this machine; nothing was submitted.',
    },
  };
}

// ---------------------------------------------------------------------------
//                                                                          
// ---------------------------------------------------------------------------

async function shadowReport(input: Record<string, unknown>, ctx: ElxrCtx): Promise<ShadowResult> {
  const rawId = String(input.finding_id ?? '').trim();
  let filterId = '';
  if (rawId) {
    const guard = safeFindingId(rawId);
    if (!guard.ok) {
      return { ok: false, summary: 'elxr_shadow refused', data: {}, error: guard.error };
    }
    filterId = guard.id;
  }

  const db = await elxrLoadDb(ctx);
  const all = db.events.filter(
    (e) =>
      String(e.kind ?? '') === 'shadow_run' &&
      (!filterId || String(e.finding_id ?? '') === filterId),
  );
                                                                              
  all.sort((a2, b2) =>
    String(b2.ts ?? b2.created ?? '').localeCompare(String(a2.ts ?? a2.created ?? '')),
  );
  const page = all.slice(0, REPORT_LIST_LIMIT);

  const runs: Array<Record<string, unknown>> = [];
  for (const e of page) {
    const fid = String(e.finding_id ?? '');
    const idGuard = safeFindingId(fid);
                                                                                
                                                                        
    const artifactDir = idGuard.ok ? shadowDirFor(ctx, idGuard.id) : null;
    runs.push({
      finding_id: fid || null,
      ts: String(e.ts ?? e.created ?? ''),
      stopped_at: String(e.stopped_at ?? ''),
      ev: typeof e.ev === 'number' ? e.ev : null,
      artifact_dir: artifactDir,
      artifact_dir_exists: artifactDir ? await dirExists(artifactDir) : false,
    });
  }

  const data: Record<string, unknown> = {
    total_runs: all.length,
    count: runs.length,
    runs,
  };

                                                                                  
  if (filterId) {
    const summaryPath = path.join(shadowDirFor(ctx, filterId), 'summary.md');
    try {
      const content = await fsp.readFile(summaryPath, 'utf-8');
      data.summary_path = summaryPath;
      data.summary_markdown = capBytes(content, REPORT_READ_CAP_BYTES);
      data.summary_truncated = Buffer.byteLength(content, 'utf-8') > REPORT_READ_CAP_BYTES;
    } catch {
      data.summary_path = null;
      data.summary_markdown = null;
      data.summary_note = `no summary.md found at ${summaryPath}`;
    }
  }

  return {
    ok: true,
    summary: filterId
      ? `${all.length} shadow run(s) for finding ${filterId}${data.summary_markdown ? ' (summary.md attached)' : ''}`
      : `${all.length} shadow run(s) on record${all.length > runs.length ? ` (showing ${runs.length})` : ''}`,
    data,
  };
}

// ---------------------------------------------------------------------------
//                                                                  
// ---------------------------------------------------------------------------

export const ELXRSHADOW_TOOL_DEFS = [
  {
    name: 'elxr_shadow',
    description:
      "ELXR shadow / DRY-RUN mode (E26/D2): drive a stored finding end-to-end, producing every REAL artifact, but STOP at the first YELLOW gate with a one-screen 'here is what I would do and why'. Nothing leaves the machine; nothing is submitted. action='run' {finding_id} executes the GREEN pure-data pipeline FOR REAL: (1) validate required fields (title/severity/bug_class/channel), (2) EV-score (mirrors elxr_ev_rank: EV = P_accepted * P_channel_pays * expected_band_usd * novelty_factor - effort_cost), (3) compose report-draft.md from the finding's fields with honest [OPERATOR: fill x] placeholders for gaps, (4) check the channel against tos-policy.json (missing/unknown FAILS CLOSED: a real run would HARD BLOCK), (5) write plan.json (full step plan + finding snapshot + EV breakdown), then (6) STOP at submit [YELLOW] describing the exact one-tap action that WOULD fire (channel, program, draft path, expected band); vendor email (YELLOW) and disclosure (RED) are never reached. Writes summary.md (the operator brief) and appends a shadow_run audit event. Artifacts land ONLY under <workspace>/.elxr/shadow/<finding_id>/, each file capped 200 KB; finding_id must be [a-zA-Z0-9_-] (path-traversal guard). action='report' lists past shadow runs newest-first with existence-checked artifact dirs; pass finding_id to also get that run's summary.md (capped 20 KB). This is how the operator learns to trust GREEN autonomy and widen the leash.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['run', 'report'],
          description: "'run' executes a shadow run for one finding; 'report' lists past shadow runs (optionally one finding's summary).",
        },
        finding_id: {
          type: 'string',
          description: 'Id of the stored finding (required for run; optional filter for report). Only [a-zA-Z0-9_-] accepted.',
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRSHADOW_TOOL_NAMES: Set<string> = new Set(
  ELXRSHADOW_TOOL_DEFS.map((t) => t.name as string),
);

                                                                                           
export async function runElxrShadowTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrCtx,
): Promise<string> {
  let result: ShadowResult;
  try {
    if (name !== 'elxr_shadow') {
      result = { ok: false, summary: 'elxr_shadow refused', data: {}, error: `unknown elxr shadow tool ${name}` };
    } else {
      const action = norm(input.action);
      if (action === 'run') result = await shadowRun(input, ctx);
      else if (action === 'report') result = await shadowReport(input, ctx);
      else {
        result = {
          ok: false,
          summary: 'elxr_shadow refused',
          data: {},
          error: `unknown action '${String(input.action)}'; use run|report`,
        };
      }
    }
  } catch (e) {
    result = {
      ok: false,
      summary: 'elxr_shadow crashed',
      data: {},
      error: e instanceof Error ? e.message : String(e),
    };
  }
  return JSON.stringify(result, null, 2);
}
