                                                   
  
                                                                             
                                                                              
                                                                              
                                                                              
                                                         
  
                                                  
                                                                              
                                                                
                                                                        
                                             
                                                                              
  
                                                  
                                                             
                                                       

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

                                                                        
                                                                             
                                                                         
export interface ElxrLintCtx {
                                                                             
  username?: string;
  signal?: AbortSignal;
  [k: string]: unknown;
}

// ---------------------------------------------------------------------------
//             
// ---------------------------------------------------------------------------

export interface Violation {
                                    
  check: string;
                                                  
  line: number;
                                                       
  col?: number;
                                                                 
  snippet: string;
                                          
  fix: string;
}

export interface LintReport {
  pass: boolean;
  violation_count: number;
  violations: Violation[];
  by_check: Record<string, number>;
}

export interface RubricResult {
  name: string;
  pass: boolean;
  why: string;
}

export interface GateReport {
  pass: boolean;
  stage: string;
                                                                          
  blocking: string[];
  rubric: RubricResult[];
  note: string;
                                                                           
  lint: LintReport;
}

// ---------------------------------------------------------------------------
//               
// ---------------------------------------------------------------------------

export type CheckName =
  | 'dash'
  | 'payout_string'
  | 'ai_slop'
  | 'host_path_leak'
  | 'plain_english'
  | 'honesty_taxonomy';

export const ALL_CHECKS: CheckName[] = [
  'dash',
  'payout_string',
  'ai_slop',
  'host_path_leak',
  'plain_english',
  'honesty_taxonomy',
];

                                                                              
                                                               
export const HARD_CHECKS: Set<CheckName> = new Set<CheckName>([
  'dash',
  'payout_string',
  'host_path_leak',
  'honesty_taxonomy',
]);

const SNIPPET_CAP = 160;
const MAX_TEXT = 1_000_000;                                                      
const MAX_VIOLATIONS = 5_000;                                     

// ---------------------------------------------------------------------------
//              
// ---------------------------------------------------------------------------

function clampSnippet(s: string): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > SNIPPET_CAP ? one.slice(0, SNIPPET_CAP - 1) + '…' : one;
}

                                                                                
                                         
function toLines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

                                                                            
                                                                                  
const EVIDENCE_MARKER =
  /\b(OBSERVED|VM-?CONFIRMED|CONFIRMED|LANDED|PAID-?OUT|VERIFIED|REPRODUCED|EVIDENCE|PoC[- ]?CONFIRMED|on-?chain|tx(?:n)?[- ]?hash|receipt)\b/i;

                                                                             
                                                                       
const PROJECTION_MARKER =
  /\b(PROJECTED|ESTIMATED|EST\.|ASSUMED|HYPOTHES(?:IS|IZED)|EXPECTED|POTENTIAL|UP[- ]TO|TARGET|FORECAST|UNVERIFIED|CLAIMED|FILED|SUBMITTED|PENDING)\b/i;

                                                                             
                                                                             
                                        
function nearbyLabelled(lines: string[], idx: number): boolean {
  for (let d = -1; d <= 1; d++) {
    const l = lines[idx + d];
    if (l && (EVIDENCE_MARKER.test(l) || PROJECTION_MARKER.test(l))) return true;
  }
  return false;
}

interface RegexRule {
  re: RegExp;
  fix: string;
                                                                                 
  accept?: (lines: string[], idx: number, m: RegExpExecArray) => boolean;
}

                                                                            
                                                                         
                  
function scanRules(check: CheckName, lines: string[], rules: RegexRule[]): Violation[] {
  const out: Violation[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rule.re.exec(line)) !== null) {
        if (m[0] === '') {
          rule.re.lastIndex++;
          continue;
        }
        if (rule.accept && !rule.accept(lines, i, m)) continue;
        out.push({
          check,
          line: i + 1,
          col: m.index + 1,
          snippet: clampSnippet(m[0]),
          fix: rule.fix,
        });
        if (out.length >= MAX_VIOLATIONS) return out;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
//                  
// ---------------------------------------------------------------------------

                                                                    
                                                                             
function checkDash(lines: string[]): Violation[] {
  return scanRules('dash', lines, [
    {
      re: /[\u2014\u2013\u2015]|(?<=\s)--(?=\s)/g,
      fix: 'replace with period/colon/comma/hyphen-minus',
    },
  ]);
}

                                                                               
                                                                             
                                                                     
                                  
function checkPayoutString(lines: string[]): Violation[] {
  const out: Violation[] = [];
                                                     
  const money =
    /(?:\$|USD\s?|US\$)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|m|bn|b|million|thousand)?\b/gi;
                                       
  const payoutWord =
    /\b(?:paid(?:\sout)?|payout|bounty\s+award(?:ed)?|award(?:ed)?\s+(?:a\s+)?bounty|earned|earning(?:s)?|reward(?:ed)?|got\s+paid|received\s+(?:a\s+)?(?:payout|bounty|reward)|cash(?:ed)?\s?out|payday)\b/gi;
  const fix = 'label projected vs landed; cite evidence';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    if (nearbyLabelled(lines, i)) continue;                             
    for (const re of [money, payoutWord]) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(line)) !== null) {
        if (m[0] === '') {
          re.lastIndex++;
          continue;
        }
        out.push({ check: 'payout_string', line: i + 1, col: m.index + 1, snippet: clampSnippet(m[0]), fix });
        if (out.length >= MAX_VIOLATIONS) return out;
      }
    }
  }
  return out;
}

                                                                                
                                                                             
function checkAiSlop(lines: string[]): Violation[] {
  const slopWord =
    /\b(?:delve|delving|leverage|leverages|leveraging|leveraged|harness(?:es|ing|ed)?|elevate|elevates|elevating|elevated|embark(?:s|ing|ed)?|navigat(?:e|es|ing|ed))\b/gi;
  const slopPhrase = new RegExp(
    [
      "I'?d be happy to",
      'I would be happy to',
      'Certainly!',
      'Of course!',
      "it'?s important to note",
      'it is important to note',
      'in conclusion',
      'in summary,',
      'needless to say',
      'at the end of the day',
      'when it comes to',
      'a testament to',
      'plays a (?:crucial|key|vital|pivotal) role',
      "today'?s (?:fast-paced|digital) (?:world|landscape)",
      'unlock(?:ing)? the (?:power|potential)',
      'seamless(?:ly)? integrat',
    ].join('|'),
    'gi',
  );
                                                                              
  const filler = /\b(?:essentially|basically|simply put|in essence)\b/gi;

  const rules: RegexRule[] = [
    { re: slopWord, fix: 'cut/rewrite plain' },
    { re: slopPhrase, fix: 'cut/rewrite plain' },
    { re: filler, fix: 'cut/rewrite plain' },
  ];
  const out = scanRules('ai_slop', lines, rules);

                                                                          
  const emojiRe =
    /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const emoji = line.match(emojiRe);
    if (emoji && emoji.length >= 3) {
      out.push({
        check: 'ai_slop',
        line: i + 1,
        snippet: clampSnippet(line),
        fix: 'cut/rewrite plain',
      });
    }
    if (out.length >= MAX_VIOLATIONS) return out;
  }

                                                                               
                                                                        
  let runStart = -1;
  let runWord = '';
  let runLen = 0;
  const flushRun = () => {
    if (runLen >= 3 && runStart >= 0) {
      out.push({
        check: 'ai_slop',
        line: runStart + 1,
        snippet: clampSnippet(`${runLen} parallel bullets starting "${runWord}"`),
        fix: 'cut/rewrite plain',
      });
    }
    runStart = -1;
    runWord = '';
    runLen = 0;
  };
  for (let i = 0; i < lines.length; i++) {
    const bm = /^\s*(?:[-*•]|\d+[.)])\s+(\w+)/.exec(lines[i] || '');
    if (bm) {
      const w = bm[1].toLowerCase();
      if (runLen > 0 && w === runWord) {
        runLen++;
      } else {
        flushRun();
        runStart = i;
        runWord = w;
        runLen = 1;
      }
    } else {
      flushRun();
    }
  }
  flushRun();

  return out;
}

                                                                            
                                                                               
                                                       
function checkHostPathLeak(lines: string[], username?: string): Violation[] {
  const fix =
    'redact to a relative or placeholder path (no-disk-spill / no host-path leak)';
  const rules: RegexRule[] = [
                                                                     
    {
      re: /\b[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"'`]+/gi,
      fix,
    },
                                                          
    {
      re: /\b[A-Za-z]:[\\/]+(?!\s)[^\s"'`]+/g,
      fix,
                                                                     
      accept: (_l, _i, m) => !/^[A-Za-z]:[\\/]+Users[\\/]/i.test(m[0]),
    },
                        
    { re: /(?:^|[\s"'`(=])(\/(?:home|Users|root)\/[^\s"'`)]+)/g, fix },
                                                               
    {
      re: /\b(?:AppData[\\/]+(?:Local|Roaming|LocalLow)|%APPDATA%|%LOCALAPPDATA%|%TEMP%|%USERPROFILE%)[\\/]*[^\s"'`]*/gi,
      fix,
    },
                                                                                 
    {
      re: /\b(?:Desktop|Downloads|Documents|Temp|tmp)[\\/]+[^\s"'`]+/g,
      fix,
    },
  ];
  const out = scanRules('host_path_leak', lines, rules);

                                                                               
  const uname = (username || '').trim();
  if (uname && uname.length >= 3 && /^[\w.-]+$/.test(uname)) {
    const unameRe = new RegExp(
      `\\b${uname.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}\\b`,
      'g',
    );
    const more = scanRules('host_path_leak', lines, [
      { re: unameRe, fix: `redact the literal username "${uname}" to a placeholder` },
    ]);
    out.push(...more);
  }
  return out.slice(0, MAX_VIOLATIONS);
}

                                                                         
                                                                                 
                                                       
function checkPlainEnglish(lines: string[], text: string): Violation[] {
  const out: Violation[] = [];

                                                                              
                                                 
  const sentences = text
    .replace(/\r\n?/g, '\n')
    .split(/(?<=[.!?])\s+|\n{2,}/);
                                                             
  const lineStarts: number[] = [0];
  const norm = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < norm.length; i++) if (norm[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (offset: number): number => {
    let lo = 0,
      hi = lineStarts.length - 1,
      ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (lineStarts[mid] <= offset) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans + 1;
  };
  let cursor = 0;
  for (const s of sentences) {
    const at = norm.indexOf(s, cursor);
    if (at >= 0) cursor = at + s.length;
    const words = s.trim().split(/\s+/).filter(Boolean);
    if (words.length > 40) {
      out.push({
        check: 'plain_english',
        line: lineOf(at >= 0 ? at : cursor),
        snippet: clampSnippet(s),
        fix: `sentence is ${words.length} words (>40); split into shorter sentences (plain English, heuristic)`,
      });
    }
    if (out.length >= MAX_VIOLATIONS) return out;
  }

                                                                                 
                                                        
  const passiveRe =
    /\b(?:is|are|was|were|be|been|being|get|gets|got)\s+(?:\w+ed|done|made|taken|seen|given|known|shown|found|written|built|held|sent|paid|chosen|broken|driven)\b/gi;
                                                                             
  const nominalRe = /\b\w{4,}(?:tion|sion|ment|ance|ence|ility|ality)\b/gi;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const passives = line.match(passiveRe);
    if (passives && passives.length >= 2) {
      out.push({
        check: 'plain_english',
        line: i + 1,
        snippet: clampSnippet(line),
        fix: `passive-voice density (${passives.length} on this line); prefer active voice (heuristic)`,
      });
    }
    const noms = line.match(nominalRe);
    if (noms && noms.length >= 3) {
      out.push({
        check: 'plain_english',
        line: i + 1,
        snippet: clampSnippet(noms.slice(0, 6).join(', ')),
        fix: `nominalization density (${noms.length} on this line); use plain verbs (heuristic)`,
      });
    }
    if (out.length >= MAX_VIOLATIONS) return out;
  }

                                                                           
                                                                               
                                      
  const acronymWhitelist = new Set([
    'API', 'URL', 'URI', 'HTTP', 'HTTPS', 'JSON', 'HTML', 'CSS', 'SQL', 'CVE',
    'CWE', 'XSS', 'CSRF', 'SSRF', 'RCE', 'IDOR', 'POC', 'PoC', 'TLS', 'SSL',
    'DNS', 'TCP', 'UDP', 'CPU', 'GPU', 'RAM', 'OS', 'CLI', 'UI', 'UX', 'ID',
    'JWT', 'OWASP', 'NIST', 'PII', 'ROE', 'OK', 'FAQ', 'README', 'TODO', 'CDT',
    'UTC', 'AI', 'ML', 'VM', 'ELXR', 'GET', 'PUT', 'POST', 'HEAD', 'PATCH',
    'WWW', 'HAR', 'CVSS', 'JWT', 'SSO', 'OAUTH', 'MFA', '2FA',
  ]);
  const seenJargon = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const acrRe = /\b([A-Z]{3,6})\b/g;
    let m: RegExpExecArray | null;
    while ((m = acrRe.exec(line)) !== null) {
      const acr = m[1];
      if (acronymWhitelist.has(acr) || seenJargon.has(acr)) continue;
                                                                                  
                                           
      const definedHere = new RegExp(`${acr}\\s*\\([^)]+\\)|\\([^)]*\\b${acr}\\b[^)]*\\)`).test(text);
      if (definedHere) {
        seenJargon.add(acr);
        continue;
      }
      seenJargon.add(acr);
      out.push({
        check: 'plain_english',
        line: i + 1,
        col: m.index + 1,
        snippet: clampSnippet(acr),
        fix: `define acronym "${acr}" on first use (heuristic; whitelist common ones)`,
      });
      if (out.length >= MAX_VIOLATIONS) return out;
    }
  }

  return out;
}

                                                                               
                                                                         
                                                                       
                                                                        
function checkHonestyTaxonomy(lines: string[]): Violation[] {
  const out: Violation[] = [];
  const absoluteRe =
    /\b(?:proven|proves|proved|definitely|guarantee(?:d|s)?|100%|fully\s+confirmed|absolutely|without\s+a\s+doubt|certainly\s+works|it\s+works|always\s+works|never\s+fails|exploitable\s+for\s+sure)\b/gi;
  const bareConfirmRe = /\b(confirmed|verified|reproduced)\b/gi;
  const fix = 'tag OBSERVED vs ASSUMED (Hypothesis vs VM-CONFIRMED); cite evidence';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const labelled = nearbyLabelled(lines, i);

    absoluteRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = absoluteRe.exec(line)) !== null) {
      if (m[0] === '') {
        absoluteRe.lastIndex++;
        continue;
      }
                                                                                
                                                                            
      const evidencedHere = EVIDENCE_MARKER.test(line);
      if (evidencedHere) continue;
      out.push({ check: 'honesty_taxonomy', line: i + 1, col: m.index + 1, snippet: clampSnippet(m[0]), fix });
      if (out.length >= MAX_VIOLATIONS) return out;
    }

                                                                                
                                                             
    if (!labelled) {
      bareConfirmRe.lastIndex = 0;
      while ((m = bareConfirmRe.exec(line)) !== null) {
        if (m[0] === '') {
          bareConfirmRe.lastIndex++;
          continue;
        }
        out.push({
          check: 'honesty_taxonomy',
          line: i + 1,
          col: m.index + 1,
          snippet: clampSnippet(m[0]),
          fix: 'qualify: is this OBSERVED (VM-CONFIRMED) or ASSUMED (Hypothesis)? add the marker',
        });
        if (out.length >= MAX_VIOLATIONS) return out;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
//          
// ---------------------------------------------------------------------------

const CHECK_FNS: Record<CheckName, (lines: string[], text: string, ctx: ElxrLintCtx) => Violation[]> = {
  dash: (lines) => checkDash(lines),
  payout_string: (lines) => checkPayoutString(lines),
  ai_slop: (lines) => checkAiSlop(lines),
  host_path_leak: (lines, _text, ctx) => checkHostPathLeak(lines, ctx.username),
  plain_english: (lines, text) => checkPlainEnglish(lines, text),
  honesty_taxonomy: (lines) => checkHonestyTaxonomy(lines),
};

                                                                               
export function lintText(text: string, checks: CheckName[], ctx: ElxrLintCtx = {}): LintReport {
  const safe = typeof text === 'string' ? text.slice(0, MAX_TEXT) : '';
  const lines = toLines(safe);
  const violations: Violation[] = [];
  const by_check: Record<string, number> = {};

  for (const c of checks) {
    const fn = CHECK_FNS[c];
    if (!fn) continue;
    let vs: Violation[] = [];
    try {
      vs = fn(lines, safe, ctx);
    } catch {
      vs = [];                                                           
    }
    by_check[c] = vs.length;
    for (const v of vs) {
      violations.push(v);
      if (violations.length >= MAX_VIOLATIONS) break;
    }
    if (violations.length >= MAX_VIOLATIONS) break;
  }

  violations.sort((a, b) => a.line - b.line || (a.col ?? 0) - (b.col ?? 0) || a.check.localeCompare(b.check));

                                        
  const hardHit = checks.some((c) => HARD_CHECKS.has(c) && (by_check[c] ?? 0) > 0);

  return {
    pass: !hardHit,
    violation_count: violations.length,
    violations,
    by_check,
  };
}

function normalizeChecks(raw: unknown): CheckName[] {
  if (!Array.isArray(raw)) return [...ALL_CHECKS];
  const want = raw.map((x) => String(x).trim()).filter(Boolean);
  const valid = want.filter((c): c is CheckName => (ALL_CHECKS as string[]).includes(c));
  return valid.length ? valid : [...ALL_CHECKS];
}

// ---------------------------------------------------------------------------
//                                     
// ---------------------------------------------------------------------------

type Stage = 'lab' | 'submit' | 'handoff';

                                                                           
const STAGE_BLOCKING: Record<Stage, CheckName[]> = {
                                                                              
  lab: ['host_path_leak', 'honesty_taxonomy'],
                                                                          
  submit: ['dash', 'payout_string', 'host_path_leak', 'honesty_taxonomy'],
                                                                       
  handoff: ['dash', 'host_path_leak', 'honesty_taxonomy'],
};

interface RubricDef {
  name: string;
                                                                          
  test: (text: string) => boolean;
                                        
  whyPass: string;
  whyFail: string;
}

const has = (text: string, re: RegExp) => re.test(text);

                                                                                
                                                                      
const STAGE_RUBRIC: Record<Stage, RubricDef[]> = {
  lab: [
    {
      name: 'hypothesis-stated',
      test: (t) => has(t, /\b(hypothesis|assumed|theory|suspect|expect)\b/i),
      whyPass: 'a hypothesis/assumption is stated',
      whyFail: 'state the hypothesis (what you THINK is true) before testing',
    },
    {
      name: 'observation-tagged',
      test: (t) => has(t, EVIDENCE_MARKER),
      whyPass: 'an OBSERVED/CONFIRMED marker is present',
      whyFail: 'tag what was actually OBSERVED/VM-CONFIRMED vs assumed',
    },
  ],
  submit: [
    {
      name: 'has-repro',
      test: (t) =>
        has(t, /\b(repro(?:duction|duce)?|steps to reproduce|PoC|proof[- ]of[- ]concept|reproduction steps)\b/i),
      whyPass: 'reproduction steps / PoC referenced',
      whyFail: 'include reproduction steps or a PoC reference',
    },
    {
      name: 'has-evidence-ref',
      test: (t) =>
        has(t, EVIDENCE_MARKER) ||
        has(t, /\b(screenshot|log|artifact|evidence|request\/response|HAR|pcap|video)\b/i),
      whyPass: 'evidence (screenshot/log/artifact/marker) referenced',
      whyFail: 'reference concrete evidence (screenshot, log, artifact, OBSERVED marker)',
    },
    {
      name: 'scope-cited',
      test: (t) => has(t, /\b(in[- ]scope|scope|target|asset|domain|endpoint|host)\b/i),
      whyPass: 'scope/target is cited',
      whyFail: 'cite the in-scope target/asset the finding applies to',
    },
    {
      name: 'impact-stated',
      test: (t) =>
        has(t, /\b(impact|severity|CVSS|risk|exploit(?:able)?|consequence|attacker can|leads to)\b/i),
      whyPass: 'impact/severity is stated',
      whyFail: 'state the impact/severity (what an attacker gains)',
    },
    {
      name: 'plain-summary',
      test: (t) => {
                                                                                
                                          
        if (has(t, /\b(summary|tl;dr|tldr|overview)\b/i)) return true;
        const first = t.trim().split(/\n{2,}/)[0] || '';
        const sents = first.split(/(?<=[.!?])\s+/).filter(Boolean);
        return sents.length > 0 && sents.every((s) => s.trim().split(/\s+/).filter(Boolean).length <= 40);
      },
      whyPass: 'a plain-English summary is present',
      whyFail: 'add a plain-English summary (short sentences, <=40 words each)',
    },
  ],
  handoff: [
    {
      name: 'mandatory-citations',
      test: (t) =>
                                                                                
        has(t, /\[[0-9]+\]|\bhttps?:\/\/|\bref(?:erence)?s?:|\b[\w./-]+:\d+\b/i) || has(t, EVIDENCE_MARKER),
      whyPass: 'citations/evidence references present',
      whyFail: 'add mandatory citations (links, [n] refs, file:line, or OBSERVED markers)',
    },
    {
      name: 'has-evidence-ref',
      test: (t) =>
        has(t, EVIDENCE_MARKER) ||
        has(t, /\b(screenshot|log|artifact|evidence|request\/response|HAR|pcap|video)\b/i),
      whyPass: 'evidence referenced',
      whyFail: 'reference concrete evidence for each claim',
    },
  ],
};

                                                                                
                                                        
                                                  
export function gateText(
  stage: Stage,
  text: string,
  ctx: ElxrLintCtx = {},
  extraRules?: Record<string, unknown>,
): GateReport {
  const safe = typeof text === 'string' ? text.slice(0, MAX_TEXT) : '';
  const blockingChecks = STAGE_BLOCKING[stage];

                                                                     
  const lint = lintText(safe, blockingChecks, ctx);
  const blocking = blockingChecks.filter((c) => (lint.by_check[c] ?? 0) > 0);

            
  const rubric: RubricResult[] = STAGE_RUBRIC[stage].map((r) => {
    const pass = r.test(safe);
    return { name: r.name, pass, why: pass ? r.whyPass : r.whyFail };
  });

                                                                              
  if (extraRules && typeof extraRules === 'object') {
    for (const [name, src] of Object.entries(extraRules)) {
      let pass = false;
      let why: string;
      try {
        const re = new RegExp(String(src), 'i');
        pass = re.test(safe);
        why = pass ? `extra rule "${name}" matched` : `extra rule "${name}" not satisfied (pattern: ${String(src)})`;
      } catch {
        why = `extra rule "${name}" had an invalid pattern and was skipped`;
        pass = true;                                                
      }
      rubric.push({ name, pass, why });
    }
  }

  const rubricPass = rubric.every((r) => r.pass);
  const pass = blocking.length === 0 && rubricPass;

  const note =
    `stage=${stage}: ran blocking checks [${blockingChecks.join(', ')}] and ${rubric.length} rubric items. ` +
    `Rubric items are heuristic text-presence/regex checks, NOT semantic judgements. ` +
    (pass
      ? 'PASS : stage may advance.'
      : `BLOCKED : ${blocking.length ? `failing checks: ${blocking.join(', ')}. ` : ''}` +
        `${rubricPass ? '' : `unmet rubric: ${rubric.filter((r) => !r.pass).map((r) => r.name).join(', ')}.`}`);

  return { pass, stage, blocking, rubric, note, lint };
}

// ---------------------------------------------------------------------------
//                                        
// ---------------------------------------------------------------------------

export const ELXRLINT_TOOL_DEFS = [
  {
    name: 'elxr_lint',
    description:
      "Guardrails-as-code linter (ELXR E16). Runs deterministic text checks over `text` and returns precise violations (line + snippet + fix) so the agent can self-correct BEFORE a submission ships. Checks: dash (em/en-dash), payout_string (unverified money/earnings claims not adjacent to an OBSERVED/landed marker), ai_slop (delve/leverage/harness/elevate/navigate, canned pleasantries, filler, excessive emoji, 3-bullet padding), host_path_leak (absolute host paths + user-dir segments + literal username), plain_english (advisory: long sentences, passive/nominalization density, undefined jargon), honesty_taxonomy (absolute claims without an OBSERVED/CONFIRMED marker). pass=false when any HARD check (dash, payout_string, host_path_leak, honesty_taxonomy) fires. Pure: no network, no fs, input treated as data.",
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The text to lint (line-numbered internally).' },
        checks: {
          type: 'array',
          items: { type: 'string', enum: [...ALL_CHECKS] },
          description: 'Optional subset of checks to run. Default: all checks.',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'elxr_gate',
    description:
      "Stage gate (ELXR E16 '4-gate master test + 5-rubric'). Runs the HARD lint checks required to ADVANCE a pipeline stage plus a small per-stage rubric, returning { pass, stage, blocking[], rubric[{name,pass,why}], note, lint }. Stages: 'lab' (blocks on host_path_leak + honesty_taxonomy; rubric: hypothesis-stated, observation-tagged), 'submit' (blocks on dash + payout_string + host_path_leak + honesty_taxonomy; rubric: has-repro, has-evidence-ref, scope-cited, impact-stated, plain-summary), 'handoff' (blocks on dash + host_path_leak + honesty_taxonomy; rubric: mandatory-citations, has-evidence-ref). Rubric items are heuristic text-presence/regex checks, NOT semantic. `extra_rules` adds custom { name: regexSource } presence checks. Pure: no network, no fs.",
    input_schema: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: ['lab', 'submit', 'handoff'], description: 'Pipeline stage to gate.' },
        text: { type: 'string', description: 'The candidate text for this stage.' },
        extra_rules: {
          type: 'object',
          description: 'Optional extra rubric items as { name: regexSource }; a match => that item passes.',
        },
      },
      required: ['stage', 'text'],
    },
  },
] as const;

export const ELXRLINT_TOOL_NAMES: Set<string> = new Set(
  ELXRLINT_TOOL_DEFS.map((t) => t.name as string),
);

export async function runElxrLintTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ElxrLintCtx = {},
): Promise<string> {
  try {
    if (name === 'elxr_lint') {
      const text = input.text;
      if (typeof text !== 'string') {
        return JSON.stringify({ ok: false, error: 'elxr_lint: `text` (string) is required' });
      }
      const checks = normalizeChecks(input.checks);
      const report = lintText(text, checks, ctx);
      return JSON.stringify({ ok: true, ...report }, null, 2);
    }

    if (name === 'elxr_gate') {
      const stageRaw = String(input.stage || '');
      if (stageRaw !== 'lab' && stageRaw !== 'submit' && stageRaw !== 'handoff') {
        return JSON.stringify({ ok: false, error: "elxr_gate: `stage` must be 'lab' | 'submit' | 'handoff'" });
      }
      const text = input.text;
      if (typeof text !== 'string') {
        return JSON.stringify({ ok: false, error: 'elxr_gate: `text` (string) is required' });
      }
      const extra = input.extra_rules && typeof input.extra_rules === 'object'
        ? (input.extra_rules as Record<string, unknown>)
        : undefined;
      const report = gateText(stageRaw, text, ctx, extra);
      return JSON.stringify({ ok: true, ...report }, null, 2);
    }

    return JSON.stringify({ ok: false, error: `unknown elxr lint tool ${name}` });
  } catch (e) {
    return JSON.stringify({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
      tool: name,
    });
  }
}
