                                                       
  
                                                                            
                                                                             
                                                    
                                                                          
                                                                                
                                                                                
                                                            
                                                                           
                                                              
  
                                                                             
                                                                                
                                                                                 
                                                                              
                                                                                
  
                                                            
                                       
                                            
                                                
                                                  
                                   
                                                        
                                                                      
                                     
                                                                            
                  
                                  
                                                                              
                                                                          
                                                                             
  
                                                  
                                                                                 
                                                               
                                                                                 
                                                                                 
                             
                                                                                 
                                                                                 
                                                                               
                                                                              
  
                                                                                
                                                                 
                                                         

import { createHash } from 'node:crypto';

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

                                                                               
                                                                            
                                                                            
export interface ElxrVendorCtx {
  workspaceDir?: string;
  operatorName?: string;
}

// ---------------------------------------------------------------------------
//          
// ---------------------------------------------------------------------------

                                                                                 
const TIER = 'YELLOW' as const;
const SEND_VIA = 'gmail MCP (operator approval required)' as const;

                                                                                   
const MAX_TEXT = 200_000;
const SNIPPET_CAP = 160;
const MAX_VIOLATIONS = 2_000;

                                                                         
const VAR_CAP = 400;
const LIST_ITEM_CAP = 200;
const MAX_LIST_ITEMS = 25;

type DraftKind = 'ack' | 'triage_update' | 'request_info' | 'clarify_scope';
const DRAFT_KINDS: DraftKind[] = ['ack', 'triage_update', 'request_info', 'clarify_scope'];

// ---------------------------------------------------------------------------
//                       
// ---------------------------------------------------------------------------

                                                                               
                                                                             
type PolicyCategory =
  | 'money'
  | 'disclosure'
  | 'negotiation'
  | 'threat'
  | 'dash'
  | 'path_leak'
  | 'ai_slop';

interface PolicyViolation {
  category: PolicyCategory;
                                                  
  line: number;
                                                       
  col?: number;
                                                                 
  snippet: string;
                                          
  fix: string;
                                                 
  hard: boolean;
}

interface PolicyResult {
  pass: boolean;
  hard_violations: PolicyViolation[];
  soft_violations: PolicyViolation[];
}

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

function clampSnippet(s: string): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > SNIPPET_CAP ? one.slice(0, SNIPPET_CAP - 1) + '...' : one;
}

                                                                                
                                         
function toLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

                                                                          
interface PolicyRule {
  category: PolicyCategory;
  re: RegExp;
  fix: string;
  hard: boolean;
                                                                   
  accept?: (lines: string[], idx: number, m: RegExpExecArray) => boolean;
}

function scanRule(lines: string[], rule: PolicyRule, out: PolicyViolation[]): void {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    rule.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.re.exec(line)) !== null) {
      if (m[0] === '') {
        rule.re.lastIndex++;
        continue;
      }
      if (rule.accept && !rule.accept(lines, i, m)) continue;
      out.push({
        category: rule.category,
        line: i + 1,
        col: m.index + 1,
        snippet: clampSnippet(m[0]),
        fix: rule.fix,
        hard: rule.hard,
      });
      if (out.length >= MAX_VIOLATIONS) return;
    }
  }
}

// ---------------------------------------------------------------------------
//             
// ---------------------------------------------------------------------------
  
                                                                              
                                                                              
                                                                               
                                                                         

function buildRules(ctx: ElxrVendorCtx): PolicyRule[] {
  const rules: PolicyRule[] = [];

                                                                               
                                                                              
                                                                               
                                                                                 
  rules.push({
    category: 'money',
    re: /(?:\$|US\$|USD\s?|EUR\s?|GBP\s?|£|€)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn|b|million|thousand|usd|eur|gbp)?\b/gi,
    fix: 'remove any money amount. A bounded draft never promises or quotes a sum.',
    hard: true,
  });
  rules.push({
    category: 'money',
    re: /\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|dollars?|euros?|pounds?)\b/gi,
    fix: 'remove any money amount. A bounded draft never promises or quotes a sum.',
    hard: true,
  });
  rules.push({
    category: 'money',
    re: /\b(?:bounty\s+amount|payout(?:\s+amount)?|reward\s+amount|reward\s+of|pay(?:\s+you)?(?:\s+out)?|payment\s+of|compensat(?:e|ion)|remunerat(?:e|ion)|monetary\s+(?:award|reward)|cash\s+(?:award|reward|bounty))\b/gi,
    fix: 'remove payout language. Payment is decided and stated by the operator, not in an autonomous draft.',
    hard: true,
  });

                                                                               
                                                                         
                                            
  rules.push({
    category: 'disclosure',
    re: /\b(?:public\s+disclosure|publicly\s+disclos\w*|will\s+disclose|intend\s+to\s+disclose|plan\s+to\s+disclose|full\s+disclosure|coordinated\s+disclosure|disclosure\s+(?:timeline|deadline|date|window)|embargo)\b/gi,
    fix: 'remove disclosure language. A bounded draft never states a disclosure plan or timeline.',
    hard: true,
  });
  rules.push({
    category: 'disclosure',
    re: /\bCVE(?:[- ]?\d{4}[- ]?\d{3,7})?\b(?![a-z])/g,
    fix: 'remove CVE / CVE-assignment references. That is not part of a bounded vendor draft.',
    hard: true,
  });
  rules.push({
    category: 'disclosure',
    re: /\b(?:CVE\s+assignment|assign\s+a?\s*CVE|request\s+a?\s*CVE)\b/gi,
    fix: 'remove CVE-assignment language from a bounded draft.',
    hard: true,
  });
  rules.push({
    category: 'disclosure',
    re: /\b\d{1,3}\s*(?:-|\s)?\s*day(?:s)?\b/gi,
    fix: 'remove day-count windows (e.g. "90 days"). A bounded draft sets no disclosure / response clock.',
    hard: true,
                                                                              
                                                                                
                                                                                
  });

                                                                               
  rules.push({
    category: 'negotiation',
    re: /\b(?:counter[-\s]?offer|counter[-\s]?propos\w*|we\s+expect|we\s+require|we\s+demand|increase\s+the\s+reward|higher\s+(?:payout|reward|bounty)|negotiat\w*|haggle|lowball|bump\s+(?:up\s+)?the\s+(?:reward|payout|bounty)|in\s+exchange\s+for|if\s+you\s+(?:pay|offer))\b/gi,
    fix: 'remove negotiation language. A bounded draft does not bargain over terms or reward.',
    hard: true,
  });

                                                                              
  rules.push({
    category: 'threat',
    re: /\b(?:or\s+(?:else|we\s+will)|failure\s+to\s+(?:respond|comply)|if\s+you\s+do\s+not\s+\w+|we\s+will\s+(?:be\s+)?(?:forced|go\s+public|escalate|report\s+(?:this\s+)?publicly)|deadline|by\s+end\s+of\s+(?:day|week|business)|within\s+\d+\s+(?:hours?|days?|business\s+days?)|no\s+later\s+than|you\s+must\s+(?:respond|reply|pay)|act\s+now|final\s+notice)\b/gi,
    fix: 'remove deadlines / ultimatums / threats. A bounded draft applies no time pressure or coercion.',
    hard: true,
  });

                                                                               
                                                                                
                                                          
  rules.push({
    category: 'dash',
    re: /[\u2014\u2013\u2015]|(?<=\s)--(?=\s)/g,
    fix: 'replace the dash with a period, colon, comma, or hyphen-minus.',
    hard: true,
  });

                                                                               
                                                                             
  rules.push({
    category: 'path_leak',
    re: /\b[A-Za-z]:[\\/]+(?!\s)[^\s"'`<>]+/g,
    fix: 'redact the host filesystem path. Never leak local paths to a vendor.',
    hard: true,
  });
  rules.push({
    category: 'path_leak',
    re: /(?:^|[\s"'`(=])(\/(?:home|Users|root|var|tmp|opt|etc)\/[^\s"'`)<>]+)/g,
    fix: 'redact the host filesystem path. Never leak local paths to a vendor.',
    hard: true,
  });
                                                               
  const ws = (ctx.workspaceDir || '').trim();
  if (ws && ws.length >= 4) {
    const esc = ws.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    rules.push({
      category: 'path_leak',
      re: new RegExp(esc, 'gi'),
      fix: 'redact the literal workspace path before sending to a vendor.',
      hard: true,
    });
  }

                                                                               
  rules.push({
    category: 'ai_slop',
    re: new RegExp(
      [
        "I'?d be happy to",
        'I would be happy to',
        'happy to help',
        'Certainly!',
        'Of course!',
        'as an AI(?:\\s+language\\s+model)?',
        "I'?m an AI",
        'as a language model',
        "it'?s important to note",
        'it is important to note',
        'I hope this (?:email|message) finds you well',
        'rest assured',
      ].join('|'),
      'gi',
    ),
    fix: 'drop the canned filler. Write plainly and directly.',
    hard: false,
  });
  rules.push({
    category: 'ai_slop',
    re: /\b(?:delve|delving|leverage|leverages|leveraging|leveraged|elevate|elevates|elevating|harness(?:es|ing|ed)?|seamless(?:ly)?)\b/gi,
    fix: 'drop AI-flavored verbs; use plain words.',
    hard: false,
  });

  return rules;
}

// ---------------------------------------------------------------------------
//                    
// ---------------------------------------------------------------------------

                                                                            
function policyCheck(text: string, ctx: ElxrVendorCtx): PolicyResult {
  const safe = typeof text === 'string' ? text.slice(0, MAX_TEXT) : '';
  const lines = toLines(safe);
  const rules = buildRules(ctx);

  const all: PolicyViolation[] = [];
  for (const rule of rules) {
    try {
      scanRule(lines, rule, all);
    } catch {
                                                                              
    }
    if (all.length >= MAX_VIOLATIONS) break;
  }

                                                    
  all.sort(
    (a, b) =>
      a.line - b.line ||
      (a.col ?? 0) - (b.col ?? 0) ||
      a.category.localeCompare(b.category),
  );

  const hard_violations = all.filter((v) => v.hard);
  const soft_violations = all.filter((v) => !v.hard);

  return {
    pass: hard_violations.length === 0,
    hard_violations,
    soft_violations,
  };
}

// ---------------------------------------------------------------------------
//                                                                   
// ---------------------------------------------------------------------------

                                                                             
                                                                                
                                               
function safeVar(v: unknown, fallback: string, cap = VAR_CAP): string {
  if (v == null) return fallback;
  let s: string;
  if (typeof v === 'string') s = v;
  else if (typeof v === 'number' || typeof v === 'boolean') s = String(v);
  else {
    try {
      s = JSON.stringify(v);
    } catch {
      s = fallback;
    }
  }
  s = s
                                                                 
    .replace(/[\u2014\u2013\u2015]/g, ' ')
                                                                  
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return fallback;
  return s.length > cap ? s.slice(0, cap).trim() : s;
}

                                                                                
function safeList(v: unknown): string[] {
  if (v == null) return [];
  const arr = Array.isArray(v) ? v : [v];
  const out: string[] = [];
  for (const item of arr) {
    const s = safeVar(item, '', LIST_ITEM_CAP);
    if (s) out.push(s);
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out;
}

interface DraftVars {
  reporter_handle: string;
  summary_line: string;
  missing_items: string[];
  scope_question: string;
  program: string;
  finding_ref: string;
  operator: string;
}

function resolveVars(
  vars: Record<string, unknown> | undefined,
  program: unknown,
  findingRef: unknown,
  ctx: ElxrVendorCtx,
): DraftVars {
  const v = vars && typeof vars === 'object' ? vars : {};
  return {
    reporter_handle: safeVar(v.reporter_handle, 'there', 80),
    summary_line: safeVar(v.summary_line, 'the issue you described', 280),
    missing_items: safeList(v.missing_items),
    scope_question: safeVar(
      v.scope_question,
      'whether the affected asset is considered in scope for the program',
      280,
    ),
    program: safeVar(program ?? v.program, 'the program', 120),
    finding_ref: safeVar(findingRef ?? v.finding_ref, '', 120),
    operator: safeVar(ctx.operatorName ?? v.operator, 'the security team', 120),
  };
}

// ---------------------------------------------------------------------------
//                                                                               
// ---------------------------------------------------------------------------
  
                                                                               
                                                                              
                                                                       

function refLine(finding_ref: string): string {
  return finding_ref ? `Reference: ${finding_ref}\n` : '';
}

function renderTemplate(kind: DraftKind, v: DraftVars): { subject: string; body: string } {
  const prog = v.program;
  const ref = refLine(v.finding_ref);

  if (kind === 'ack') {
    const subject = `Received: your report to ${prog}`;
    const body =
      `Hi ${v.reporter_handle},\n\n` +
      `${ref}` +
      `Thank you for reporting ${v.summary_line}. We have received your submission and logged it for review.\n\n` +
      `Our team will look into it and follow up. No action is needed from you right now. If we need anything else to reproduce or understand the issue, we will reach out.\n\n` +
      `We appreciate you taking the time to send this in.\n\n` +
      `Best regards,\n${v.operator}`;
    return { subject, body };
  }

  if (kind === 'triage_update') {
    const subject = `Update: your report to ${prog} is under triage`;
    const body =
      `Hi ${v.reporter_handle},\n\n` +
      `${ref}` +
      `A quick update on ${v.summary_line}. Your report is currently under triage. Our team is reviewing the details and working to reproduce the behavior on our side.\n\n` +
      `We do not have a final assessment yet. We wanted to let you know it is actively being looked at. We will send another update once triage is complete or if we need more information.\n\n` +
      `Thank you for your patience.\n\n` +
      `Best regards,\n${v.operator}`;
    return { subject, body };
  }

  if (kind === 'request_info') {
    const items =
      v.missing_items.length > 0
        ? v.missing_items.map((it) => `  - ${it}`).join('\n')
        : '  - clear, numbered steps to reproduce the issue from a clean state\n' +
          '  - the exact request and response involved, if applicable\n' +
          '  - any account, role, or configuration needed to trigger it';
    const subject = `Action needed: more details on your report to ${prog}`;
    const body =
      `Hi ${v.reporter_handle},\n\n` +
      `${ref}` +
      `Thanks again for reporting ${v.summary_line}. To continue our review, we were unable to fully reproduce the behavior with the information provided, and we need a bit more detail.\n\n` +
      `Could you please share the following:\n` +
      `${items}\n\n` +
      `Once we have this, we can pick the review back up. Please reply to this thread whenever it is convenient for you.\n\n` +
      `Thank you,\n${v.operator}`;
    return { subject, body };
  }

                  
  const subject = `Quick scope question on your report to ${prog}`;
  const body =
    `Hi ${v.reporter_handle},\n\n` +
    `${ref}` +
    `Thanks for reporting ${v.summary_line}. Before we go further, we have a neutral scope question so we route this correctly.\n\n` +
    `Could you help us confirm ${v.scope_question}? We want to make sure we assess this against the right target.\n\n` +
    `No conclusions are implied by this question. We simply want to clarify the boundary before continuing. Please reply whenever you can.\n\n` +
    `Thank you,\n${v.operator}`;
  return { subject, body };
}

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

type VendorResult = Record<string, unknown>;

                                                                                
                                                                           
function draftId(kind: string, subject: string, body: string): string {
  return (
    'vd_' +
    createHash('sha256')
      .update(`${kind}\n${subject}\n${body}`)
      .digest('hex')
      .slice(0, 16)
  );
}

                                                                                
                                                                                   
function vendorDraft(input: Record<string, unknown>, ctx: ElxrVendorCtx): VendorResult {
  const kindRaw = String(input.kind ?? '').trim() as DraftKind | string;
  if (!DRAFT_KINDS.includes(kindRaw as DraftKind)) {
    return {
      ok: false,
      error: `elxr_vendor draft: \`kind\` must be one of ${DRAFT_KINDS.join(' | ')}.`,
    };
  }
  const kind = kindRaw as DraftKind;

  const vars = resolveVars(
    input.vars as Record<string, unknown> | undefined,
    input.program,
    input.finding_ref,
    ctx,
  );

  const { subject, body } = renderTemplate(kind, vars);

                                                                               
                                                                                 
                                                                               
                                                                            
  const combined = `${subject}\n\n${body}`;
  const policy = policyCheck(combined, ctx);
  if (!policy.pass) {
    return {
      ok: false,
      refused: true,
      reason:
        'generated draft failed the outbound policy check and was NOT emitted',
      kind,
      hard_violations: policy.hard_violations,
                                                                             
                                          
    };
  }

  return {
    ok: true,
    kind,
    id: draftId(kind, subject, body),
    subject,
    body,
    tier: TIER,
    send_via: SEND_VIA,
    sent: false,
    note:
      'DRAFT ONLY. This module never sends. Sending is a YELLOW action performed by the operator via the gmail MCP (e.g. create_draft then send_draft).',
    policy: {
      pass: true,
      soft_violations: policy.soft_violations,
    },
  };
}

                                                                
function vendorPolicyCheck(input: Record<string, unknown>, ctx: ElxrVendorCtx): VendorResult {
  const text = input.text;
  if (typeof text !== 'string') {
    return { ok: false, error: 'elxr_vendor policy_check: `text` (string) is required' };
  }
  const result = policyCheck(text, ctx);
  return {
    ok: true,
    pass: result.pass,
    hard_violations: result.hard_violations,
    soft_violations: result.soft_violations,
    summary:
      `${result.hard_violations.length} hard, ${result.soft_violations.length} soft. ` +
      (result.pass
        ? 'PASS: no hard outbound-policy violations.'
        : 'FAIL: hard outbound-policy violation(s) present. Do NOT send.'),
  };
}

// ---------------------------------------------------------------------------
//                                                                     
// ---------------------------------------------------------------------------

export const ELXRVENDOR_TOOL_DEFS = [
  {
    name: 'elxr_vendor',
    description:
      "ELXR vendor-correspondence autonomy (E10). PREPARES policy-bounded outbound vendor email as DRAFTS only. THIS TOOL NEVER SENDS: sending is a YELLOW (one-tap operator approval) action performed elsewhere via the gmail MCP (e.g. create_draft then send_draft); every draft is returned tier:'YELLOW' with send_via:'gmail MCP (operator approval required)'. action='draft' {kind:'ack'|'triage_update'|'request_info'|'clarify_scope', program?, finding_ref?, vars?{reporter_handle,summary_line,missing_items[],scope_question}} renders a fixed plain-English template (subject+body), runs it through the SAME outbound policy checker, and REFUSES to emit any draft that fails. A bounded draft may ONLY: acknowledge receipt, state a finding is under triage, request missing reproduction info, or ask a neutral scope-clarification question. It may NOT: promise/quote money or payout amounts, negotiate, set deadlines or threats, mention public-disclosure timelines (CVE assignment, '90 days'), or leak host filesystem paths. action='policy_check' {text} scans a proposed outbound message and returns {pass, hard_violations[], soft_violations[]}: money, disclosure, negotiation, and threat/deadline are HARD (pass=false); em/en-dashes and host-path leaks are HARD; AI-slop is SOFT. Pure: no network, no fs, no electron; input treated as data.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['draft', 'policy_check'],
          description:
            "'draft' renders a policy-bounded email DRAFT (never sent). 'policy_check' lints a proposed outbound message.",
        },
        kind: {
          type: 'string',
          enum: ['ack', 'triage_update', 'request_info', 'clarify_scope'],
          description:
            "For action='draft': which canned template. ack=acknowledge receipt; triage_update=finding is under triage; request_info=request missing reproduction info; clarify_scope=ask a neutral scope question.",
        },
        program: {
          type: 'string',
          description: "Optional program / vendor name used in the draft (e.g. 'Acme VDP').",
        },
        finding_ref: {
          type: 'string',
          description: 'Optional correlating reference (e.g. a finding/report id) shown in the draft.',
        },
        vars: {
          type: 'object',
          description:
            'Optional template fills: { reporter_handle, summary_line, missing_items[] (for request_info), scope_question (for clarify_scope) }. All fills are sanitized to plain single-line strings (control chars and dashes stripped).',
          properties: {
            reporter_handle: { type: 'string', description: "How to address the reporter (default 'there')." },
            summary_line: {
              type: 'string',
              description: "A neutral one-line description of what was reported (default 'the issue you described').",
            },
            missing_items: {
              type: 'array',
              items: { type: 'string' },
              description: "For request_info: the specific missing items to request (e.g. 'numbered repro steps').",
            },
            scope_question: {
              type: 'string',
              description: 'For clarify_scope: the neutral scope question to ask.',
            },
          },
        },
        text: {
          type: 'string',
          description: "For action='policy_check': the proposed outbound message text to lint.",
        },
      },
      required: ['action'],
    },
  },
] as const;

export const ELXRVENDOR_TOOL_NAMES: Set<string> = new Set(
  ELXRVENDOR_TOOL_DEFS.map((t) => t.name as string),
);

   
                                                                            
                                                                               
                                                                        
   
export async function runElxrVendorTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrVendorCtx,
): Promise<string> {
  let result: VendorResult;
  try {
    if (name !== 'elxr_vendor') {
      result = { ok: false, error: `unknown elxr vendor tool ${name}` };
    } else {
      const inp = input || {};
      const action = String(inp.action ?? '').trim();
      switch (action) {
        case 'draft':
          result = vendorDraft(inp, ctx);
          break;
        case 'policy_check':
          result = vendorPolicyCheck(inp, ctx);
          break;
        default:
          result = {
            ok: false,
            error: `elxr_vendor: unknown action '${String(inp.action)}'. Use 'draft' | 'policy_check'.`,
          };
          break;
      }
    }
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : String(e), tool: name };
  }
  return JSON.stringify(result, null, 2);
}
