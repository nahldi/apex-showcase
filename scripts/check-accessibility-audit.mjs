                                                                            
                                                                                
                                                                            
  
                                                                            
                              




import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');
const COMPONENTS = path.join(SRC, 'components');
const EVIDENCE = String(process.env.APEX_ACCESSIBILITY_EVIDENCE_FILE || '').trim() || '.agent/accessibility-manual.md';

                                                                              
                                                                           
  
                                                                              
                                                                            
                                                                             
                                                                  
                                                                              
const PRESENTATIONAL_ALLOWLIST = {
  'QuickWindow.tsx':
    're-export shim (2 lines); renders no DOM of its own — QuickChatWindow owns the surface',
  'HighlightedCodeBlock.tsx':
    'read-only syntax-highlighted <pre> of code text; no focusable control, the code text IS the accessible content',
  'AccountSwitcher.tsx':
    'exports hooks/helpers plus one PlanBadge text <span>; no interactive surface',
  'AgentCursorOverlay.tsx':
    'decorative pointer-events:none cursor ghost drawn over the browser pane; never focusable, must stay out of the a11y tree',
  'RecoveryBanner.tsx':
    'hooks + formatters + the CrashRecoveryModalProps type; the visible modal is CrashRecoveryModal.tsx which carries its own semantics',
  'SessionWindow.tsx':
    'popped-out window shell (title bar text + mount point); every interactive child comes from App/ChatPane',
  'SplitDropZones.tsx':
    'drag-visualisation overlay shown only during pointer drag; the non-drag keyboard gap requires manual accessibility review',
  'AgentEditDiffModal.tsx':
    'dialog semantics delegated to <Modal> (role=dialog + aria-modal + aria-labelledby, Modal.tsx:151-153); its own buttons carry visible text',
  'DXTPreviewModal.tsx':
    'dialog semantics delegated to <Modal>; Cancel/Install buttons carry visible text',
};

                                                                              
                                                                             
  
                                                                               
                                                                           
                                                                                
                                                                               
                                                                              
const KNOWN_A11Y_DEBT = [
  {
    file: 'src/components/CollabSessionModal.tsx',
    rule: 'component-semantics',
    defect: 'status line at :116 renders `{msg}` with no role=status/aria-live, so start/stop/copy results are silent',
    evidence: 'manual accessibility assessment, tracked entry 1',
                                                           
    stillBroken: (t) => !/aria-[a-z]+|role=/.test(t),
  },
  {
    file: 'src/components/EmbedHost.tsx',
    rule: 'component-semantics+select-name',
    defect: 'unlabeled <select> at :131 (embed picker) and a "Loading …" region at :162 with no live semantics',
    evidence: 'manual accessibility assessment, tracked entry 2',
    stillBroken: (t) => !/aria-[a-z]+|role=/.test(t),
  },
  {
    file: 'src/components/SplitContainer.tsx',
    rule: 'component-semantics',
    defect: 'SplitDivider at :254 is a mouse-only resize handle: no role=separator, no aria-orientation/aria-valuenow, not focusable, no keyboard resize',
    evidence: 'manual accessibility assessment, tracked entry 3',
    stillBroken: (t) => !/aria-[a-z]+|role=/.test(t),
  },
  {
    file: 'src/components/LeftRailSessions.tsx',
    rule: 'dialog-aria-modal',
    defect: 'share popover at :673 is a full-screen scrim dialog with role=dialog + aria-label but no aria-modal, so the obscured page stays browsable',
    evidence: 'manual accessibility assessment, tracked entry 4',
    stillBroken: (t) => /role="dialog"/.test(t) && !/aria-modal/.test(t),
  },
  {
    file: 'src/components/SessionsBar.tsx',
    rule: 'dialog-aria-modal',
    defect: 'share popover at :1132 — same missing aria-modal as LeftRailSessions',
    evidence: 'manual accessibility assessment, tracked entry 5',
    stillBroken: (t) => /role="dialog"/.test(t) && !/aria-modal/.test(t),
  },
];

const LIVE_TOKENS = new Set(['off', 'polite', 'assertive']);
                                                                               
const NAMED_INTERACTIVE_ROLES = new Set([
  'button', 'link', 'checkbox', 'switch', 'radio', 'tab', 'menuitem',
  'menuitemcheckbox', 'menuitemradio', 'combobox', 'searchbox', 'slider', 'option',
]);

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function lineFor(text, index) {
  return text.slice(0, index).split(/\r?\n/).length;
}

                                                                         
                                                                                 
                                                                            
                                                                    
function maskComments(text) {
  const out = text.split('');
  let i = 0;
  let quote = null;                                       
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (quote) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === quote) quote = null;
      if (quote === '`' && ch === '\n') {                            }
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; i++; continue; }
    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') { out[i] = ' '; i++; }
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i++) if (text[i] !== '\n' && text[i] !== '\r') out[i] = ' ';
      continue;
    }
    i++;
  }
  return out.join('');
}

                                                                     
                                                                                  
                                                                                
                                                                                 
                                                                            
function attrsOf(tag) {
  const attrs = {};
  const body = tag.replace(/^<\/?\s*[A-Za-z0-9_.:-]+/, (m) => ' '.repeat(m.length));
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{') {
                                                                              
      let depth = 0;
      const start = i;
      for (; i < body.length; i++) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') { depth--; if (depth === 0) { i++; break; } }
      }
      const inner = body.slice(start + 1, i - 1).trim();
      if (inner.startsWith('...')) attrs['{spread}'] = inner;
      continue;
    }
    const nameMatch = /^[A-Za-z_:][-A-Za-z0-9_:.]*/.exec(body.slice(i));
    if (!nameMatch) { i++; continue; }
    const name = nameMatch[0];
    i += name.length;
    let j = i;
    while (j < body.length && /\s/.test(body[j])) j++;
    if (body[j] !== '=') { attrs[name] = true; continue; }
    j++;
    while (j < body.length && /\s/.test(body[j])) j++;
    const q = body[j];
    if (q === '"' || q === "'") {
      const end = body.indexOf(q, j + 1);
      if (end === -1) { i = j + 1; continue; }
      attrs[name] = body.slice(j + 1, end);
      i = end + 1;
      continue;
    }
    if (q === '{') {
      let depth = 0;
      const start = j;
      for (; j < body.length; j++) {
        if (body[j] === '{') depth++;
        else if (body[j] === '}') { depth--; if (depth === 0) { j++; break; } }
      }
      attrs[name] = body.slice(start + 1, j - 1);
      i = j;
      continue;
    }
    attrs[name] = true;
    i = j;
  }
  return attrs;
}

function attrHasName(attrs) {
  return Boolean(attrs['aria-label'] || attrs['aria-labelledby'] || attrs.title);
}

function unquote(v) {
  return String(v ?? '').replace(/^['"]|['"]$/g, '').trim();
}

function dynamicTextFromExpressions(inner) {
  const candidates = [];
  const re = /\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(inner))) {
    const expr = m[1].trim();
    if (!expr || /[<>]/.test(expr) || /=>/.test(expr)) continue;
    if (/['"`]/.test(expr)) {
      candidates.push('text');
      continue;
    }
    if (/\b(label|name|title|text|value|host|url|group|mode|provider|shortcut|version|status)\b/i.test(expr)) {
      candidates.push('text');
      continue;
    }
    if (/^[A-Za-z_$][\w$]*(?:[.[?][\w$'"\]]+)*$/.test(expr)) {
      candidates.push('text');
    }
  }
  return candidates.join(' ');
}

function stripJsxContent(inner) {
  const dynamicText = dynamicTextFromExpressions(inner);
  const literalText = inner
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\{[\s\S]*?\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${literalText} ${dynamicText}`.trim();
}

function findTagEnd(text, start) {
  let quote = null;
  let braceDepth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      continue;
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      continue;
    }
    if (ch === '>' && braceDepth === 0) return i;
  }
  return -1;
}

function findClosingTag(text, tagName, from) {
  const close = new RegExp(`</\\s*${tagName}\\s*>`, 'g');
  close.lastIndex = from;
  const m = close.exec(text);
  return m ? m.index : -1;
}

   
                                                                            
                                                     
   
export function auditText(rel, text, waivedRules = new Set()) {
  const issues = [];
  const scanText = maskComments(text);
  const add = (index, msg, rule) => {
    if (waivedRules.has(rule)) return;
    issues.push(`${rel}:${lineFor(text, index)} ${msg}`);
  };
                                                                                    
  const htmlForIds = new Set(
    [...scanText.matchAll(/htmlFor=\{?["']?([A-Za-z0-9_$.\[\]?-]+)["']?\}?/g)].map((m) => m[1]),
  );

                                                                              
  const buttonRe = /<button\b/g;
  let m;
  while ((m = buttonRe.exec(scanText))) {
    const tagEnd = findTagEnd(scanText, m.index);
    if (tagEnd < 0) continue;
    const opening = text.slice(m.index, tagEnd + 1);
    const attrs = attrsOf(opening);
    const close = findClosingTag(scanText, 'button', tagEnd + 1);
    const inner = close > -1 ? text.slice(tagEnd + 1, close) : '';
    const hasVisibleName = stripJsxContent(inner).length > 0;
    if (!attrHasName(attrs) && !hasVisibleName) {
      add(m.index, 'button needs visible text, aria-label, aria-labelledby, or title', 'button-name');
    }
    if (unquote(attrs['aria-hidden']) === 'true') {
      add(m.index, 'button must not be aria-hidden (focusable element hidden from the a11y tree)', 'hidden-focusable');
    }
  }

                                                                              
  const selectRe = /<select\b/g;
  while ((m = selectRe.exec(scanText))) {
    const tagEnd = findTagEnd(scanText, m.index);
    if (tagEnd < 0) continue;
    const attrs = attrsOf(text.slice(m.index, tagEnd + 1));
    const id = unquote(attrs.id);
    const labelled = attrHasName(attrs) || (id && htmlForIds.has(id)) || 'id' in attrs;
                                                                                    
    const spread = '{spread}' in attrs;
    if (!labelled && !spread) {
      add(m.index, 'select needs aria-label, aria-labelledby, or an id wired to a <label htmlFor>', 'select-name');
    }
  }

                                                                               
  const tagRe = /<([A-Za-z][A-Za-z0-9.]*)\b/g;
  while ((m = tagRe.exec(scanText))) {
    const tagEnd = findTagEnd(scanText, m.index);
    if (tagEnd < 0) continue;
    const opening = text.slice(m.index, tagEnd + 1);
    const attrs = attrsOf(opening);
    const role = unquote(attrs.role);
    const live = unquote(attrs['aria-live']);
    const hasName = () => {
      const close = findClosingTag(scanText, m[1], tagEnd + 1);
      const inner = close > -1 ? text.slice(tagEnd + 1, close) : '';
      return attrHasName(attrs) || Boolean(stripJsxContent(inner));
    };

    if (role === 'button') {
      if (!hasName()) add(m.index, 'role=button needs an accessible name', 'role-name');
      if (!('tabIndex' in attrs)) add(m.index, 'role=button needs tabIndex for keyboard focus', 'role-button-keyboard');
      if (!('onKeyDown' in attrs) && !('onKeyUp' in attrs)) {
        add(m.index, 'role=button needs keyboard activation handler', 'role-button-keyboard');
      }
    } else if (NAMED_INTERACTIVE_ROLES.has(role)) {
      if (!hasName()) add(m.index, `role=${role} needs an accessible name`, 'role-name');
    }

    if (role === 'dialog' || role === 'alertdialog') {
      if (!attrs['aria-label'] && !attrs['aria-labelledby']) {
        add(m.index, `${role} needs aria-label or aria-labelledby`, 'dialog-name');
      }
                                                                                 
                                                                                
                                                                                 
                                                            
      const before = scanText.slice(Math.max(0, m.index - 1500), m.index);
      const behindScrim = /inset-0[^>]*?(bg-black|bg-bg-overlay|backdrop-blur)|(?:bg-black|bg-bg-overlay)[^>]*?inset-0/.test(before);
      if (behindScrim && !('aria-modal' in attrs)) {
        add(
          m.index,
          `${role} is rendered behind a full-screen scrim (modal) but has no aria-modal="true" — a screen reader will still let the user browse the obscured page`,
          'dialog-aria-modal',
        );
      } else if ('aria-modal' in attrs) {
        const v = unquote(attrs['aria-modal']);
        if (!['true', 'false'].includes(v) && !/[{}]|\?|\|\|/.test(String(attrs['aria-modal']))) {
          add(m.index, `${role} aria-modal must be "true" or "false" (got "${v}")`, 'dialog-aria-modal');
        }
      }
    }

    if (role === 'progressbar') {
      if (!attrs['aria-label'] && !attrs['aria-labelledby']) {
        add(m.index, 'progressbar needs aria-label or aria-labelledby', 'progressbar');
      }
      for (const name of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow']) {
        if (!(name in attrs)) add(m.index, `progressbar needs ${name}`, 'progressbar');
      }
    }

                                                                              
                                                                                 
                                                                               
                                     
    if ('aria-live' in attrs) {
      const raw = String(attrs['aria-live']);
      const dynamic = /aria-live=\s*\{/.test(opening);
      if (dynamic) {
                                                                                
                                                                               
                                                   
        const valueOnly = raw.replace(/[=!]==?\s*['"][^'"]*['"]/g, '');
        for (const lit of valueOnly.matchAll(/['"]([^'"]*)['"]/g)) {
          if (!LIVE_TOKENS.has(lit[1])) {
            add(m.index, `aria-live can evaluate to "${lit[1]}", which is not a valid token (off | polite | assertive)`, 'live-token');
          }
        }
      } else if (live && !LIVE_TOKENS.has(live)) {
        add(m.index, `aria-live="${live}" is not a valid token (off | polite | assertive)`, 'live-token');
      }
    }
    if (role === 'alert' && live && LIVE_TOKENS.has(live) && live !== 'assertive') {
      add(m.index, `role=alert with aria-live="${live}" contradicts the role (alert is assertive)`, 'live-conflict');
    }
    if (role === 'status' && live === 'assertive') {
      add(m.index, 'role=status with aria-live="assertive" contradicts the role (status is polite)', 'live-conflict');
    }
    if (('aria-live' in attrs || role === 'status' || role === 'alert') && unquote(attrs['aria-hidden']) === 'true') {
      add(m.index, 'live region must not be aria-hidden — it can never be announced', 'live-hidden');
    }
                                                                                   
                                                                                  
                                               
  }

  return issues;
}

   
                                                                              
                                                                                
                 
   
export function auditComponentCoverage(readFile = (f) => fs.readFileSync(f, 'utf8')) {
  const issues = [];
  const waivedFiles = new Set(KNOWN_A11Y_DEBT.map((d) => path.basename(d.file)));
  for (const [name, why] of Object.entries(PRESENTATIONAL_ALLOWLIST)) {
    if (!why || why.trim().length < 20) {
      issues.push(`allowlist entry "${name}" needs a real justification comment`);
    }
    if (!fs.existsSync(path.join(COMPONENTS, name))) {
      issues.push(`allowlist entry "${name}" no longer exists — delete it`);
    }
    if (waivedFiles.has(name)) {
      issues.push(`"${name}" is in BOTH the presentational allowlist and KNOWN_A11Y_DEBT — pick one`);
    }
  }
  for (const file of fs.readdirSync(COMPONENTS)) {
    if (!file.endsWith('.tsx')) continue;
    const text = readFile(path.join(COMPONENTS, file));
    if (/aria-[a-z]+|role=/.test(text)) continue;
    if (file in PRESENTATIONAL_ALLOWLIST) continue;
    if (waivedFiles.has(file)) continue;
    issues.push(
      `src/components/${file} has no aria-*/role= at all — add semantics, or justify it in PRESENTATIONAL_ALLOWLIST, or file it in KNOWN_A11Y_DEBT with an ${EVIDENCE} row`,
    );
  }
  return issues;
}

                                                                  
function auditWaivers() {
  const issues = [];
  for (const d of KNOWN_A11Y_DEBT) {
    const full = path.join(ROOT, d.file);
    if (!fs.existsSync(full)) {
      issues.push(`KNOWN_A11Y_DEBT names ${d.file}, which no longer exists — delete the waiver`);
      continue;
    }
    if (!d.defect || !d.evidence) {
      issues.push(`KNOWN_A11Y_DEBT entry for ${d.file} needs both a defect description and an evidence pointer`);
    }
    if (!d.stillBroken(fs.readFileSync(full, 'utf8'))) {
      issues.push(
        `${d.file} is FIXED (waiver "${d.rule}" no longer needed) — delete its KNOWN_A11Y_DEBT entry and its ${EVIDENCE} FAIL-NEXT row so the gate starts enforcing it`,
      );
    }
  }
  if (!fs.existsSync(path.resolve(ROOT, EVIDENCE))) {
    issues.push(`${EVIDENCE} is missing; set APEX_ACCESSIBILITY_EVIDENCE_FILE to a real manual/screen-reader assessment. No manual coverage is implied.`);
  }
  return issues;
}

                                                                              
                                                                              
                                                                           
                                                                    
                                                                              
const SELF_TESTS = [
  {
    name: 'dialog missing aria-modal',
    file: 'src/components/Modal.tsx',
    mutate: (t) => t.replace('aria-modal="true"', ''),
    expect: /has no aria-modal="true"/,
  },
  {
    name: 'dialog missing accessible name',
    file: 'src/components/Modal.tsx',
    mutate: (t) => t.replace(/aria-labelledby=\{titleId\}/, ''),
    expect: /needs aria-label or aria-labelledby/,
  },
  {
    name: 'icon-only button loses its aria-label',
    file: 'src/components/Modal.tsx',
    mutate: (t) => t.replace(/aria-label="Close modal"/, ''),
    expect: /button needs visible text/,
  },
  {
    name: 'invalid aria-live token',
    inline: '<div role="status" aria-live="polight">x</div>',
    expect: /is not a valid token/,
  },
  {
    name: 'role=alert downgraded to polite',
    inline: '<div role="alert" aria-live="polite">boom</div>',
    expect: /contradicts the role/,
  },
  {
    name: 'live region hidden from the a11y tree',
    inline: '<div role="status" aria-live="polite" aria-hidden="true">saved</div>',
    expect: /must not be aria-hidden/,
  },
  {
    name: 'unlabeled select',
    inline: '<select value={a} onChange={f}><option value="1">one</option></select>',
    expect: /select needs aria-label/,
  },
  {
    name: 'unnamed interactive role',
    inline: '<div role="switch" tabIndex={0} onKeyDown={k} />',
    expect: /role=switch needs an accessible name/,
  },
  {
    name: 'role=button without keyboard activation',
    inline: '<div role="button" aria-label="Go" tabIndex={0} />',
    expect: /needs keyboard activation handler/,
  },
  {
    name: 'progressbar without value range',
    inline: '<div role="progressbar" aria-label="Upload" />',
    expect: /progressbar needs aria-valuenow/,
  },
  {
    name: 'aria-hidden on a focusable button',
    inline: '<button aria-hidden="true" aria-label="Ghost" onClick={f} />',
    expect: /must not be aria-hidden/,
  },
];

function runSelfTests() {
  const failures = [];
  for (const t of SELF_TESTS) {
    let source;
    if (t.inline) {
      source = `export function T() { return (${t.inline}); }`;
    } else {
      const full = path.join(ROOT, t.file);
      if (!fs.existsSync(full)) {
        failures.push(`self-test "${t.name}": fixture ${t.file} is gone — repoint it at a live file`);
        continue;
      }
      const original = fs.readFileSync(full, 'utf8');
      source = t.mutate(original);
      if (source === original) {
        failures.push(`self-test "${t.name}": mutation was a no-op against ${t.file} — the fixture drifted, so this tooth is unproven`);
        continue;
      }
    }
    const found = auditText(t.file ?? 'self-test.tsx', source);
    if (!found.some((i) => t.expect.test(i))) {
      failures.push(`self-test "${t.name}": mutated source did NOT trip the gate (expected ${t.expect})`);
    }
  }
                                                                                
  const clean = auditText(
    'self-test.tsx',
    'export function T() { return (<div role="dialog" aria-modal="true" aria-label="Ok"><button aria-label="Close" /></div>); }',
  );
  if (clean.length) failures.push(`self-test negative control: clean source produced ${clean.length} false positive(s): ${clean.join('; ')}`);
  return failures;
}

                                                                              
      
                                                                              
const selfTestFailures = runSelfTests();
if (selfTestFailures.length) {
  console.error(`Accessibility gate SELF-TEST failed (${selfTestFailures.length}) — the guard cannot be trusted:`);
  for (const f of selfTestFailures) console.error(`- ${f}`);
  process.exit(1);
}

const waivedByFile = new Map();
for (const d of KNOWN_A11Y_DEBT) {
  const rel = d.file.replace(/\\/g, '/');
  if (!waivedByFile.has(rel)) waivedByFile.set(rel, new Set());
  for (const r of d.rule.split('+')) waivedByFile.get(rel).add(r.trim());
}

                                                                                
                                                                               
                                                                        
if (process.argv.includes('--show-waived')) {
  console.log('Findings currently suppressed by KNOWN_A11Y_DEBT:');
  for (const d of KNOWN_A11Y_DEBT) {
    const rel = d.file.replace(/\\/g, '/');
    const text = fs.readFileSync(path.join(ROOT, d.file), 'utf8');
    const unwaived = auditText(rel, text);
    const coverage = /aria-[a-z]+|role=/.test(text)
      ? []
      : [`${rel} has no aria-*/role= at all`];
    const all = [...coverage, ...unwaived];
    console.log(`\n  ${rel} [${d.rule}] -> ${d.evidence}`);
    console.log(`    defect: ${d.defect}`);
    for (const i of all) console.log(`    would fail: ${i}`);
    if (!all.length) console.log('    would fail: (nothing — waiver may be stale)');
  }
  process.exit(0);
}

const issues = [...auditComponentCoverage(), ...auditWaivers()];
for (const file of walk(SRC)) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  issues.push(...auditText(rel, fs.readFileSync(file, 'utf8'), waivedByFile.get(rel) ?? new Set()));
}

if (issues.length) {
  console.error(`Accessibility audit found ${issues.length} issue(s):`);
  for (const issue of issues) console.error(`- ${issue}`);
  process.exit(1);
}

console.log(
  `accessibility audit OK — ${SELF_TESTS.length} mutation self-tests passed, ` +
    `${Object.keys(PRESENTATIONAL_ALLOWLIST).length} justified presentational allowlist entries, ` +
    `${KNOWN_A11Y_DEBT.length} tracked defects waived (see ${EVIDENCE}). ` +
    'Static shape only — no screen-reader run is implied.',
);
