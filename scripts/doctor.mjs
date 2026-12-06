#!/usr/bin/env node
                                                                       
  
                                                     
                                                                               
                                                                           
  
                                                                                 
                                                       
                                                                          
                                                                                                      
                                                                                     
                                                                                  
                                                                                
                                                                
  
                                                                              
                                                                   

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const FAST = args.has('--fast');
const SKIP_TYPES = FAST || args.has('--no-types');
const SKIP_GUARDS = FAST || args.has('--no-guards');
const IS_WIN = process.platform === 'win32';

                                              
const useColor = process.stdout.isTTY && !args.has('--no-color') && !process.env.NO_COLOR;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = (s) => c('1', s);
const dim = (s) => c('2', s);
const red = (s) => c('31', s);
const green = (s) => c('32', s);
const yellow = (s) => c('33', s);
const cyan = (s) => c('36', s);
const sevColor = (n) => (n === 0 ? green : n <= 5 ? yellow : red);

function header(title) {
  console.log('');
  console.log(bold(cyan('━'.repeat(64))));
  console.log(bold(cyan(`  ${title}`)));
  console.log(bold(cyan('━'.repeat(64))));
}

                                         
const findings = [];                                       
const note = (sev, line) => findings.push({ sev, line });

                                                                                      
function section(title, fn) {
  header(title);
  try {
    fn();
  } catch (e) {
    console.log(red(`  ! section failed: ${e && e.message ? e.message : e}`));
    note('crit', `${title} section failed to run`);
  }
}

                                     
const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'dist-electron', 'release', 'build',
  '_re', 'out', 'coverage', '.vite', '.cache', 'scratchpad',
]);

function walk(dir, exts, acc = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const ent of ents) {
    if (ent.name.startsWith('.git')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(full, exts, acc);
    } else if (ent.isFile()) {
      if (!exts || exts.some((e) => ent.name.endsWith(e))) acc.push(full);
    }
  }
  return acc;
}

const rel = (p) => path.relative(root, p).split(path.sep).join('/');

                                            
let _srcFiles = null;
function srcFiles() {
  if (_srcFiles) return _srcFiles;
  const out = [];
  const srcDir = path.join(root, 'src');
  const elDir = path.join(root, 'electron');
  if (fs.existsSync(srcDir)) walk(srcDir, ['.ts', '.tsx'], out);
  if (fs.existsSync(elDir)) walk(elDir, ['.ts'], out);
  _srcFiles = out.map((p) => {
    let text = '';
    try { text = fs.readFileSync(p, 'utf8'); } catch {}
    return { path: p, rel: rel(p), text, lines: text.split(/\r?\n/) };
  });
  return _srcFiles;
}

                                                                                 
                                                                                 
                                                                                      
function stripCommentsAndStrings(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  let st = 'code';                                       
  while (i < n) {
    const ch = text[i];
    const nx = text[i + 1];
    if (st === 'code') {
      if (ch === '/' && nx === '/') { st = 'line'; out += '  '; i += 2; continue; }
      if (ch === '/' && nx === '*') { st = 'block'; out += '  '; i += 2; continue; }
      if (ch === "'") { st = 'sq'; out += ' '; i++; continue; }
      if (ch === '"') { st = 'dq'; out += ' '; i++; continue; }
      if (ch === '`') { st = 'tpl'; out += ' '; i++; continue; }
      out += ch; i++; continue;
    }
    if (st === 'line') {
      if (ch === '\n') { st = 'code'; out += '\n'; } else { out += ch === '\t' ? '\t' : ' '; }
      i++; continue;
    }
    if (st === 'block') {
      if (ch === '*' && nx === '/') { st = 'code'; out += '  '; i += 2; continue; }
      out += ch === '\n' ? '\n' : (ch === '\t' ? '\t' : ' '); i++; continue;
    }
                                                                            
    if (ch === '\\') { out += '  '; i += 2; continue; }
    if ((st === 'sq' && ch === "'") || (st === 'dq' && ch === '"') || (st === 'tpl' && ch === '`')) {
      st = 'code'; out += ' '; i++; continue;
    }
    out += ch === '\n' ? '\n' : (ch === '\t' ? '\t' : ' ');
    i++;
  }
  return out;
}

                                                       
function printOffenders(list, cap = 15) {
  const shown = list.slice(0, cap);
  for (const o of shown) {
    console.log(`    ${dim(o.loc.padEnd(46))} ${o.detail || ''}`.trimEnd());
  }
  if (list.length > cap) console.log(dim(`    … and ${list.length - cap} more`));
}

                                                                        
           
                                                                        
function sectionTypes() {
  if (SKIP_TYPES) { console.log(dim('  skipped (--fast/--no-types)')); return; }
  console.log(dim('  running: npx tsc -b  (this can take ~20-40s)…'));
  const npx = IS_WIN ? 'npx.cmd' : 'npx';
  let r;
  try {
    r = spawnSync(npx, ['tsc', '-b'], { cwd: root, encoding: 'utf8', timeout: 240000, shell: IS_WIN });
  } catch (e) {
    console.log(red(`  ! could not run tsc: ${e.message}`));
    note('crit', 'TYPES: tsc could not be launched');
    return;
  }
  const out = `${r.stdout || ''}${r.stderr || ''}`;
                                                  
  const errLines = out.split(/\r?\n/).filter((l) => /error TS\d+:/.test(l));
  if ((r.status === 0 || r.status === null) && errLines.length === 0) {
    console.log(green('  ✓ tsc clean — 0 errors'));
    note('info', 'TYPES: tsc clean');
  } else {
    const n = errLines.length || 1;
    console.log(red(`  ✗ ${n} type error(s):`));
    for (const l of errLines.slice(0, 8)) console.log(`    ${l.trim()}`);
    if (errLines.length > 8) console.log(dim(`    … and ${errLines.length - 8} more`));
    note('crit', `TYPES: ${n} TypeScript error(s) (run npx tsc -b)`);
  }
}

                                                                        
            
                                                                        
function sectionGuards() {
  if (SKIP_GUARDS) { console.log(dim('  skipped (--fast/--no-guards)')); return; }
  const scriptsDir = path.join(root, 'scripts');
  let all = [];
  try {
    all = fs.readdirSync(scriptsDir).filter((f) => /^check-.*\.mjs$/.test(f));
  } catch (e) {
    console.log(red(`  ! could not list guards: ${e.message}`));
    note('crit', 'GUARDS: could not enumerate scripts/check-*.mjs');
    return;
  }
  all.sort();
  console.log(dim(`  running ${all.length} guards (scripts/check-*.mjs)…`));
  const failed = [];
  let passed = 0;
  for (const f of all) {
    let r;
    try {
      r = spawnSync(process.execPath, [path.join(scriptsDir, f)], {
        cwd: root, encoding: 'utf8', timeout: 120000,
      });
    } catch (e) {
      failed.push({ name: f, why: `launch error: ${e.message}` });
      continue;
    }
    if (r.status === 0) {
      passed++;
    } else {
      const out = `${r.stdout || ''}${r.stderr || ''}`.trim().split(/\r?\n/);
                                                                                   
      const why = out.find((l) => /fail/i.test(l)) || out[out.length - 1] || `exit ${r.status}`;
      failed.push({ name: f, why: why.slice(0, 140) });
    }
  }
  if (failed.length === 0) {
    console.log(green(`  ✓ all ${passed} guards pass`));
    note('info', `GUARDS: ${passed}/${all.length} pass`);
  } else {
    console.log(`  ${green(passed + ' pass')}, ${red(failed.length + ' FAIL')}:`);
    for (const f of failed) {
      console.log(red(`    ✗ ${f.name}`));
      console.log(dim(`        ${f.why}`));
    }
    note('crit', `GUARDS: ${failed.length} failing (${failed.slice(0, 4).map((f) => f.name.replace(/^check-|\.mjs$/g, '')).join(', ')}${failed.length > 4 ? '…' : ''})`);
  }
}

                                                                        
                                      
                                                                        
function sectionUgly() {
  const files = srcFiles();
  const isTsx = (f) => f.rel.endsWith('.tsx');
  const isElectron = (f) => f.rel.startsWith('electron/');
                                                                                  
                                                            
  const monacoLike = (f) => /CodeEditorPane|HighlightedCodeBlock|LazyCodeBlock|Logo\.tsx|AttachmentAnnotator/.test(f.rel);

  const rawHex = [];
  const rawHexByFile = new Map();                                                    
  const coldPalette = [];
  const onAccentWhite = [];
  const dashes = [];                                              
  let dashCommentCount = 0;                                                                   
  const consoleLogs = [];
  let anyCount = 0;
  const anyHot = new Map();                

  const coldRe = /\b(?:bg|text|border|ring|from|to|via|fill|stroke|divide|outline|shadow|decoration|accent|caret)-(?:zinc|gray|grey|slate|neutral|stone|blue|sky|indigo|cyan|teal|green|emerald|lime|red|rose|pink|amber|yellow|orange|violet|purple|fuchsia)-(?:50|[1-9]00|950)\b/g;
  const hexRe = /#[0-9a-fA-F]{6}\b/g;
  const dashRe = /[—–]/g;

  for (const f of files) {
    const stripped = stripCommentsAndStrings(f.text);
    const strippedLines = stripped.split(/\r?\n/);

    for (let i = 0; i < f.lines.length; i++) {
      const rawLine = f.lines[i];
      const codeLine = strippedLines[i] || '';
      const loc = `${f.rel}:${i + 1}`;

                                                                                   
                                                                                   
      if (isTsx(f) && !monacoLike(f)) {
        const hx = rawLine.match(hexRe);
        if (hx) {
          rawHex.push({ loc, detail: hx.slice(0, 3).join(' ') });
          rawHexByFile.set(f.rel, (rawHexByFile.get(f.rel) || 0) + hx.length);
        }
      }

                                                                                  
      const cold = rawLine.match(coldRe);
      if (cold) {
                                
        const uniq = [...new Set(cold)];
        coldPalette.push({ loc, detail: uniq.slice(0, 3).join(' ') });
      }

                                                                      
      if (/\b(?:text|bg)-white\b/.test(rawLine) && /accent|bg-accent|on-accent|btn|button|primary/i.test(rawLine)) {
        onAccentWhite.push({ loc, detail: 'white on accent-ish element' });
      }

                                                                                   
                                                                                 
                                                           
                                                                                     
                                                                                        
                                                                              
      const rawDash = rawLine.match(dashRe);
      if (rawDash) {
        dashRe.lastIndex = 0;
        const codeDash = codeLine.match(dashRe);
        dashRe.lastIndex = 0;
        const trimmed = rawLine.trim();
        const isCommentLine = trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
                                                                                    
        const minusPlaceholders = rawLine.replace(/(['"`])[—–]\1/g, '');
        const realCodeDash = !isCommentLine && codeDash && /[—–]/.test(minusPlaceholders);
        if (realCodeDash) dashes.push({ loc, detail: `${codeDash.length}× dash in code/JSX` });
        else dashCommentCount += rawDash.length;
      }

                                                                                      
      if (!isElectron(f) && /\bconsole\.log\s*\(/.test(codeLine)) {
        consoleLogs.push({ loc, detail: codeLine.trim().slice(0, 60) });
      }

                                                                                       
      const anyM = codeLine.match(/:\s*any\b/g);
      if (anyM) {
        anyCount += anyM.length;
        anyHot.set(f.rel, (anyHot.get(f.rel) || 0) + anyM.length);
      }
    }
  }

  const row = (label, list, sev) => {
    const n = list.length;
    const col = sevColor(n);
    console.log(`  ${col(String(n).padStart(4))}  ${label}`);
    if (n) {
      printOffenders(list, 15);
      if (sev) note(sev, `UGLY: ${n} ${label}`);
    }
  };

                                                                     
  {
    const n = rawHex.length;
    const col = sevColor(n > 10 ? 99 : 0);
    console.log(`  ${col(String(n).padStart(4))}  raw hex colors in .tsx ${dim('(use design tokens; by file:)')}`);
    const byFile = [...rawHexByFile.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15);
    for (const [r, cnt] of byFile) console.log(`    ${dim(r.padEnd(46))} ${cnt}`);
    if (rawHexByFile.size > 15) console.log(dim(`    … and ${rawHexByFile.size - 15} more files`));
    if (n > 10) note('warn', `UGLY: ${n} raw hex colors across ${rawHexByFile.size} .tsx files`);
  }
  row('cold Tailwind palette colors (zinc/gray/blue/… — use warm tokens)', coldPalette, coldPalette.length > 10 ? 'warn' : 'info');
  row('text-white/bg-white on accent element', onAccentWhite, onAccentWhite.length ? 'warn' : 'info');
                                                                                  
  row('em/en dashes in CODE/JSX (— –)  [the real smell]', dashes, dashes.length ? 'crit' : 'info');
  console.log(dim(`        (+ ${dashCommentCount} dashes inside comments/strings — pre-existing copy, low priority)`));
  if (dashCommentCount > 0) note('info', `UGLY: ${dashCommentCount} dashes in comments/string copy`);
  row('leftover console.log in src/', consoleLogs, consoleLogs.length > 5 ? 'warn' : 'info');

                                     
  const col = sevColor(anyCount > 80 ? 99 : anyCount > 20 ? 3 : 0);
  console.log(`  ${col(String(anyCount).padStart(4))}  \`: any\` annotations (top hotspots):`);
  const hot = [...anyHot.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  for (const [r, n] of hot) console.log(`    ${dim(r.padEnd(46))} ${n}`);
  if (anyCount > 80) note('warn', `UGLY: ${anyCount} \`: any\` annotations`);
}

                                                                        
                  
                                                                        
function sectionStale() {
                                                                                        
  const codeFiles = srcFiles();
  const mdFiles = [];
  walk(root, ['.md'], mdFiles);
                                                                                

  const markerRe = /\b(TODO|FIXME|HACK|XXX|DEFERRED)\b|@deprecated/;
  const counts = {};
  const offenders = [];

  const scan = (relName, lines) => {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(markerRe);
      if (m) {
        const tag = (m[1] || '@deprecated').toUpperCase();
        counts[tag] = (counts[tag] || 0) + 1;
        offenders.push({ loc: `${relName}:${i + 1}`, detail: `${tag}: ${lines[i].trim().slice(0, 54)}` });
      }
    }
  };

  for (const f of codeFiles) scan(f.rel, f.lines);
  for (const p of mdFiles) {
    let lines = [];
    try { lines = fs.readFileSync(p, 'utf8').split(/\r?\n/); } catch {}
    scan(rel(p), lines);
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const summary = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  ');
  const col = sevColor(total > 30 ? 99 : total > 8 ? 3 : 0);
  console.log(`  ${col(String(total).padStart(4))}  markers   ${dim(summary || '(none)')}`);
                                                                                
  const codeFirst = offenders.filter((o) => !o.loc.endsWith('.md'))
    .concat(offenders.filter((o) => o.loc.endsWith('.md')));
  printOffenders(codeFirst, 15);
  if (total > 8) note('warn', `STALE: ${total} TODO/FIXME/DEFERRED markers (${summary})`);

                                     
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const cur = pkg.version || '0.0.0';
    const [cmaj, cmin, cpat] = cur.split('.').map((x) => parseInt(x, 10));
    const verRe = /\bv?(\d+)\.(\d+)\.(\d+)\b/g;
    const stale = [];
    for (const f of codeFiles) {
      const stripped = stripCommentsAndStrings(f.text);
                                                                                    
                                                                                   
      for (let i = 0; i < f.lines.length; i++) {
        const raw = f.lines[i];
        if (!/v?\d+\.\d+\.\d+/.test(raw)) continue;
        const isComment = /(^|\s)\/\//.test(raw) || /\*/.test(raw);
        if (!isComment) continue;
        let mm;
        verRe.lastIndex = 0;
        while ((mm = verRe.exec(raw))) {
          const [maj, min, pat] = [mm[1], mm[2], mm[3]].map((x) => parseInt(x, 10));
                                                                   
          if (maj > 20) continue;
          const older = maj < cmaj || (maj === cmaj && (min < cmin || (min === cmin && pat < cpat)));
          if (older && maj >= 1) {
            stale.push({ loc: `${f.rel}:${i + 1}`, detail: `mentions v${mm[1]}.${mm[2]}.${mm[3]} (current ${cur})` });
            break;
          }
        }
      }
    }
    console.log('');
    const col2 = sevColor(stale.length ? 3 : 0);
    console.log(`  ${col2(String(stale.length).padStart(4))}  code comments referencing a version older than ${cur} ${dim('(best effort)')}`);
    printOffenders(stale, 12);
    if (stale.length > 12) note('info', `STALE: ${stale.length} older-version comment refs`);
  } catch (e) {
    console.log(dim(`  (old-version scan skipped: ${e.message})`));
  }
}

                                                                        
                                                              
                                                                        
function sectionDead() {
  const files = srcFiles();
                                                                                   
  const tokenFiles = new Map();                    
  const fileTokens = [];                 
  for (const f of files) {
    fileTokens.push({ rel: f.rel, text: f.text });
  }
  function fileUses(name) {
    let key = tokenFiles.get(name);
    if (key) return key;
    key = new Set();
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    for (const ft of fileTokens) {
      if (re.test(ft.text)) key.add(ft.rel);
    }
    tokenFiles.set(name, key);
    return key;
  }

  const exportRe = /export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][\w$]*)/g;
  const dead = [];
  for (const f of files) {
                                                                               
    if (/\/index\.ts$|types\.ts$|\.d\.ts$|main\.tsx$|preload\.ts$/.test(f.rel)) continue;
    const stripped = stripCommentsAndStrings(f.text);
    let m;
    exportRe.lastIndex = 0;
    while ((m = exportRe.exec(stripped))) {
      const name = m[1];
      if (name.length < 3) continue;                        
      const uses = fileUses(name);
                                      
      const elsewhere = [...uses].some((r) => r !== f.rel);
      if (!elsewhere) {
        dead.push({ loc: `${f.rel}`, detail: `export ${name}` });
      }
    }
  }
  const col = sevColor(dead.length > 12 ? 99 : dead.length > 4 ? 3 : 0);
  console.log(`  ${col(String(dead.length).padStart(4))}  exported symbols with no cross-file reference ${dim('(heuristic — may be entry points / dynamic)')}`);
  printOffenders(dead, 15);
  if (dead.length) note('info', `DEAD-ish: ${dead.length} possibly-unused exports (heuristic)`);
}

                                                                        
                     
                                                                        
function sectionLogs() {
                                                                                 
  const candidates = [];
  if (process.env.APPDATA) candidates.push(path.join(process.env.APPDATA, 'Apex'));
  candidates.push(path.join(os.homedir(), 'AppData', 'Roaming', 'Apex'));
  candidates.push(path.join(os.homedir(), '.config', 'Apex'));
  candidates.push(path.join(os.homedir(), 'Library', 'Application Support', 'Apex'));

  let dir = candidates.find((d) => { try { return fs.existsSync(d); } catch { return false; } });
  if (!dir) {
    console.log(dim('  no Apex userData dir found (logs are runtime-only — fine in a dev checkout)'));
    return;
  }
  console.log(dim(`  userData: ${dir}`));

                                                     
  let entries = [];
  try { entries = fs.readdirSync(dir); } catch {}
  const targets = entries.filter((f) =>
    /\.log$/i.test(f) || f === 'fable-fallbacks.jsonl' || f === 'billing-debug.log' || /\.jsonl$/i.test(f),
  );
  if (!targets.length) {
    console.log(dim('  no *.log / *.jsonl files in userData'));
    return;
  }

                                                                
  const logErrRe = /\b(error|fail(ed|ure)?|exception|fatal|denied|refus(e|ed|al)?|ENOENT|EPERM|EACCES|stall|timed? ?out|timeout|unhandled|rejection|crash|out of extra usage)\b/i;
                                                                                  
                                                                             
  const jsonlErrRe = /"(?:level|severity)"\s*:\s*"(?:error|fatal|warn)|"error"\s*:\s*(?!null|false|"")|"ok"\s*:\s*false|"status"\s*:\s*"(?:error|failed)"/i;
  let anyError = false;
  for (const t of targets) {
    const fp = path.join(dir, t);
    const isJsonl = /\.jsonl$/i.test(t);
    let stat, text;
    try {
      stat = fs.statSync(fp);
                                                                          
      const fd = fs.openSync(fp, 'r');
      const len = Math.min(stat.size, 64 * 1024);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, Math.max(0, stat.size - len));
      fs.closeSync(fd);
      text = buf.toString('utf8');
    } catch (e) {
      console.log(dim(`    ${t}: (unreadable: ${e.message})`));
      continue;
    }
    const ageH = ((Date.now() - stat.mtimeMs) / 3600000);
    const ageStr = ageH < 1 ? `${Math.round(ageH * 60)}m` : ageH < 48 ? `${ageH.toFixed(1)}h` : `${(ageH / 24).toFixed(1)}d`;
    const lines = text.split(/\r?\n/).filter(Boolean);
    const sizeKb = (stat.size / 1024).toFixed(0);

    if (isJsonl) {
                                                                         
      const errs = lines.filter((l) => jsonlErrRe.test(l));
      const meta = `${sizeKb}KB, ${ageStr} old, ${lines.length} record(s) in tail`;
      if (errs.length) {
        anyError = true;
        console.log(`  ${red('●')} ${bold(t)} ${dim(`(${meta}, ${errs.length} error record(s))`)}`);
        for (const l of errs.slice(-3)) console.log(`      ${l.trim().slice(0, 120)}`);
      } else {
        console.log(`  ${green('●')} ${t} ${dim(`(${meta}, no error-level records)`)}`);
      }
      continue;
    }

    const errs = lines.filter((l) => logErrRe.test(l));
    if (errs.length) {
      anyError = true;
      console.log(`  ${red('●')} ${bold(t)} ${dim(`(${sizeKb}KB, ${ageStr} old, ${errs.length} error-ish in tail)`)}`);
      for (const l of errs.slice(-4)) console.log(`      ${l.trim().slice(0, 120)}`);
    } else {
      console.log(`  ${green('●')} ${t} ${dim(`(${sizeKb}KB, ${ageStr} old, no error-ish lines in tail)`)}`);
    }
  }
  if (anyError) note('warn', 'LOGS: error lines/records in userData logs (see LOGS section)');
}

                                                                        
             
                                                                        
function sectionSummary() {
  const crit = findings.filter((f) => f.sev === 'crit');
  const warn = findings.filter((f) => f.sev === 'warn');

  let verdict;
  if (crit.length === 0 && warn.length === 0) verdict = green('● HEALTHY — nothing flagged.');
  else if (crit.length === 0) verdict = yellow(`● OK with ${warn.length} warning(s) — cosmetic / non-blocking.`);
  else verdict = red(`● NEEDS ATTENTION — ${crit.length} critical, ${warn.length} warning(s).`);

  console.log(`  ${bold(verdict)}`);
  console.log('');
  console.log(bold('  Top things to look at:'));
  const ranked = [...crit, ...warn, ...findings.filter((f) => f.sev === 'info')];
  const top = ranked.slice(0, 5);
  if (!top.length) {
    console.log(green('    (clean)'));
  } else {
    top.forEach((f, i) => {
      const tag = f.sev === 'crit' ? red('CRIT') : f.sev === 'warn' ? yellow('WARN') : dim('info');
      console.log(`    ${i + 1}. [${tag}] ${f.line}`);
    });
  }
  console.log('');
                                                                                    
  if (crit.length) process.exitCode = 1;
}

                                                                        
      
                                                                        
const started = Date.now();
console.log(bold(`\nApex Doctor — project health report`));
console.log(dim(`  repo: ${root}`));
let pkgVer = '?';
try { pkgVer = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; } catch {}
console.log(dim(`  version: ${pkgVer}   node: ${process.version}   ${FAST ? '(fast mode)' : ''}`));

section('1. TYPES  (npx tsc -b)', sectionTypes);
section('2. GUARDS  (scripts/check-*.mjs)', sectionGuards);
section('3. UGLY  (color drift / dashes / console.log / any)', sectionUgly);
section('4. STALE / TODO  (markers + old-version comments)', sectionStale);
section('5. DEAD-ish  (unreferenced exports — heuristic)', sectionDead);
section('6. LOGS  (userData runtime logs)', sectionLogs);
section('7. SUMMARY', sectionSummary);

console.log(dim(`\n  doctor finished in ${((Date.now() - started) / 1000).toFixed(1)}s\n`));
