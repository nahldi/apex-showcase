#!/usr/bin/env node
                                                                                     
  
                                                                          
                                                                                
                                                                                
                                                                             
                                                                                  
                                                                   
  
                                                                                
                                                                                    
  
                                                                          
                                                                 
                                                             
  
                   
                                                             
                                              
                                   
                                                                                
                                                                                  

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_DIR = path.join(ROOT, 'docs', 'MAP.d');
const FIX = process.argv.includes('--fix');

                                                                                 
                                                                        
const REQUIRED_PAGES = [
  'chatroom-auto-wake.md',
  'context-compaction.md',
  'mission-control-window-containment.md',
  'mobile-portal-sidechat.md',
  'modal-slash-registration.md',
  'project-memory-injection.md',
  'prompt-live-session.md',
  'provider-streaming-finalization.md',
  'subagent-lifecycle-leases.md',
  'tool-dispatch.md',
  'usage-headroom.md',
];

const STALE_MAX = 160;                                                                          
const WARN_AT = 40;                                                                   

                                                                                
const ANCHOR_RE = /^\s*[-*]\s+`([^`:]+):(\d+)`\s+\*\*([A-Za-z0-9_$.]+)\*\*/;
const ANCHOR_LIKE_RE = /^\s*[-*]\s+`[^`\r\n]+:\d+`/;

                                           
function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

                                                                            
                                                                               
                                                                                
function findSymbolLines(lines, symbol) {
  const name = esc(symbol);
  const word = new RegExp('\\b' + name + '\\b');
  const defish = new RegExp(
    '(?:^|\\s)(?:export\\s+)?(?:default\\s+)?(?:async\\s+)?function\\s+' + name + '\\b' +
    '|(?:^|\\s)(?:export\\s+)?(?:const|let|var)\\s+' + name + '\\b' +
    '|(?:^|\\s)(?:export\\s+)?(?:default\\s+)?(?:class|interface|type|enum)\\s+' + name + '\\b' +
    '|^\\s*(?:(?:public|private|protected|static|readonly|abstract|override|async|get|set)\\s+)+' + name + '\\s*(?:<[^>]*>)?\\s*\\(' +
    "|case\\s+['\"]" + name + "['\"]",
  );
  const all = [];
  const defs = [];
  for (let i = 0; i < lines.length; i++) {
    if (!word.test(lines[i])) continue;
    all.push(i + 1);
    if (defish.test(lines[i])) defs.push(i + 1);
  }
  return { all, defs };
}

function nearest(candidates, anchorLine) {
  let best = null;
  let bestDrift = Infinity;
  for (const c of candidates) {
    const d = Math.abs(c - anchorLine);
    if (d < bestDrift) { bestDrift = d; best = c; }
  }
  return { line: best, drift: bestDrift };
}

                                                                             
                                                          
function withoutAnchorLineNumbers(text) {
  return text.replace(
    /^(\s*[-*]\s+`[^`:\r\n]+:)\d+(`\s+\*\*[A-Za-z0-9_$.]+\*\*)/gm,
    '$1<line>$2',
  );
}

if (!existsSync(MAP_DIR)) {
  console.error('MAP-FRESH FAIL: docs/MAP.d/ does not exist — the code map was never expanded (W1#8).');
  process.exit(1);
}

const pages = readdirSync(MAP_DIR)
  .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
  .sort();

if (pages.length === 0) {
  console.error('MAP-FRESH FAIL: docs/MAP.d/ has no seam pages (*.md).');
  process.exit(1);
}

const missingRequired = REQUIRED_PAGES.filter((page) => !pages.includes(page));
if (missingRequired.length) {
  console.error('MAP-FRESH FAIL: required seam page(s) missing:');
  for (const page of missingRequired) console.error('  x docs/MAP.d/' + page);
  process.exit(1);
}

const fileCache = new Map();
function readLines(rel) {
  if (fileCache.has(rel)) return fileCache.get(rel);
  const abs = path.resolve(ROOT, rel);
  const v = existsSync(abs) ? readFileSync(abs, 'utf8').split(/\r\n|\n|\r/) : null;
  fileCache.set(rel, v);
  return v;
}

let anchors = 0;
let fails = 0;
let warns = 0;
let fixes = 0;
const failMsgs = [];
const warnMsgs = [];

for (const page of pages) {
  const abs = path.join(MAP_DIR, page);
  const raw = readFileSync(abs, 'utf8');
  const newline = raw.match(/\r\n|\n|\r/)?.[0] || '\n';
  const src = raw.split(/\r\n|\n|\r/);
  let pageAnchors = 0;
  let mutated = false;

  for (let li = 0; li < src.length; li++) {
    const m = ANCHOR_RE.exec(src[li]);
    if (!m) {
      if (ANCHOR_LIKE_RE.test(src[li])) {
        fails++;
        failMsgs.push(`${page}:${li + 1}: malformed anchor — expected backticked relative path:line followed by a bold identifier`);
      }
      continue;
    }
    pageAnchors++;
    anchors++;
    const [, rel, lineStr, symbol] = m;
    const anchorLine = parseInt(lineStr, 10);
    const resolved = path.resolve(ROOT, rel);
    const fromRoot = path.relative(ROOT, resolved);
    if (path.isAbsolute(rel) || fromRoot === '..' || fromRoot.startsWith(`..${path.sep}`) || path.isAbsolute(fromRoot)) {
      fails++;
      failMsgs.push(`${page}: cited path escapes repository root -> ${rel} (symbol **${symbol}**)`);
      continue;
    }
    const lines = readLines(rel);
    if (!lines) {
      fails++;
      failMsgs.push(`${page}: cited file not found -> ${rel} (symbol **${symbol}**)`);
      continue;
    }
    const { all, defs } = findSymbolLines(lines, symbol);
    if (all.length === 0) {
      fails++;
      failMsgs.push(`${page}: symbol **${symbol}** not found in ${rel} — rename/delete? (map rot)`);
      continue;
    }
    if (defs.length === 0) {
      fails++;
      failMsgs.push(`${page}: definition of **${symbol}** not found in ${rel} — anchor names must cite declarations, not call sites`);
      continue;
    }
    const pool = defs;
    const { line: near, drift } = nearest(pool, anchorLine);
    if (FIX && drift !== 0) {
      src[li] = src[li].replace('`' + rel + ':' + lineStr + '`', '`' + rel + ':' + near + '`');
      mutated = true;
      fixes++;
    } else if (drift > STALE_MAX) {
      fails++;
      failMsgs.push(`${page}: **${symbol}** anchored at ${rel}:${anchorLine} but nearest def is ${rel}:${near} (drift ${drift} > ${STALE_MAX}). Run: node scripts/check-map-fresh.mjs --fix`);
    } else if (drift > WARN_AT) {
      warns++;
      warnMsgs.push(`${page}: **${symbol}** drifted ${drift} lines (${rel}:${anchorLine} -> ${near}) — refresh soon.`);
    }
  }

  if (pageAnchors === 0) {
    fails++;
    failMsgs.push(`${page}: no parseable anchors (expected lines like: - \`electron/main.ts:19606\` **runTool** — ...).`);
  }
  if (mutated) {
    const next = src.join(newline);
    if (withoutAnchorLineNumbers(raw) !== withoutAnchorLineNumbers(next)) {
      throw new Error(`${page}: --fix attempted a non-line-number rewrite (including newline style)`);
    }
    writeFileSync(abs, next);
  }
}

if (warnMsgs.length) {
  console.log('MAP-FRESH warnings:');
  for (const w of warnMsgs) console.log('  ~ ' + w);
}

if (FIX) {
  if (fails) {
    console.error('\nMAP-FRESH FAIL (--fix could not repair):');
    for (const f of failMsgs) console.error('  x ' + f);
    process.exit(1);
  }
  console.log(`MAP-FRESH --fix: ${fixes} anchor line(s) rewritten across ${pages.length} page(s), ${anchors} anchors checked.`);
  process.exit(0);
}

if (fails) {
  console.error('\nMAP-FRESH FAIL:');
  for (const f of failMsgs) console.error('  x ' + f);
  console.error(`\n${fails} stale/missing anchor(s) across ${pages.length} seam page(s) (${anchors} anchors, ${warns} warnings).`);
  process.exit(1);
}

console.log(`MAP-FRESH OK: ${anchors} anchors across ${pages.length} seam page(s) verified (${warns} warnings).`);
process.exit(0);
