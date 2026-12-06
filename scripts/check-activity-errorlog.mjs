#!/usr/bin/env node
                                                                         
                                                                          
                                                                            
                                                            




import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

const CHANNEL = 'errors:list';
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

function matchingDelimiter(source, openAt, openChar, closeChar) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = openAt; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) { if (char === '\n') lineComment = false; continue; }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (char === "'" || char === '"' || char === '`') { quote = char; continue; }
    if (char === openChar) depth += 1;
    else if (char === closeChar) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

                                                                                                                   
const main = read('electron/main.ts');
const handlerIdx = main.indexOf(`ipcMain.handle('${CHANNEL}'`);
assert(handlerIdx !== -1, `electron/main.ts: no ipcMain.handle('${CHANNEL}') — the Activity Errors section has no data source`);
if (handlerIdx !== -1) {
  const callOpen = main.indexOf('(', handlerIdx);
  const callClose = callOpen < 0 ? -1 : matchingDelimiter(main, callOpen, '(', ')');
  const body = callOpen >= 0 && callClose > callOpen ? main.slice(callOpen + 1, callClose) : '';
  assert(!!body, `electron/main.ts: could not structurally isolate the ${CHANNEL} handler`);
  assert(body.includes('readAppErrors('),
    `electron/main.ts: the ${CHANNEL} handler no longer calls readAppErrors() — it must read the durable error-log.jsonl sink, not something else`);
  assert(/entry\.sessionId === sessionId|\.sessionId\s*===\s*sessionId/.test(body),
    `electron/main.ts: the ${CHANNEL} handler lost its per-session filter (sessionId equality check)`);
  assert(body.includes('.reverse()'),
    `electron/main.ts: the ${CHANNEL} handler must return NEWEST-first (readAppErrors is oldest-first; the .reverse() is gone)`);
}
assert(main.includes("import { setErrorLogDir, recordAppError, readAppErrors"),
  'electron/main.ts: readAppErrors import from ./errorLog.js is gone');

                                                                                                                                     
const preload = read('electron/preload.ts');
const invokeMatch = preload.match(/listErrors:[^]*?ipcRenderer\.invoke\('([^']+)'/);
assert(!!invokeMatch, "electron/preload.ts: activity.listErrors no longer invokes an IPC channel");
if (invokeMatch) {
  assert(invokeMatch[1] === CHANNEL,
    `electron/preload.ts: listErrors invokes '${invokeMatch[1]}' but main handles '${CHANNEL}' — channel mismatch (dead button)`);
}

                                                                                                                         
const types = read('src/types.ts');
assert(types.includes('export interface AppErrorEntry'),
  'src/types.ts: AppErrorEntry interface removed');
const entryIdx = types.indexOf('export interface AppErrorEntry');
if (entryIdx !== -1) {
  const entryOpen = types.indexOf('{', entryIdx);
  const entryClose = entryOpen < 0 ? -1 : matchingDelimiter(types, entryOpen, '{', '}');
  const entryBody = entryOpen >= 0 && entryClose > entryOpen ? types.slice(entryOpen + 1, entryClose) : '';
  for (const field of ['ts: number', 'kind: string', 'message: string', 'sessionId?', 'tool?']) {
    assert(entryBody.includes(field), `src/types.ts: AppErrorEntry lost field '${field}' (the reason shape)`);
  }
}
assert(/listErrors\?:.*sessionId\?/.test(types),
  'src/types.ts: activity.listErrors declaration (with sessionId filter arg) removed');

                                                                                                                           
let panel = read('src/components/ActivityPanel.tsx');
if (fixture === 'missing-activity-error-message') {
  const mutated = panel.replace('{er.message}', '{fixtureMissingMessage}');
  if (mutated === panel) throw new Error('fixture setup failed: Activity error message marker not found');
  panel = mutated;
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}
assert(panel.includes('listErrors'),
  'ActivityPanel.tsx: no longer calls activity.listErrors — Errors section unwired');
assert(panel.includes('{er.message}'),
  'ActivityPanel.tsx: no longer renders the error MESSAGE (the operator\'s "why") in the Errors rows');
assert(panel.includes('errorKindTone('),
  'ActivityPanel.tsx: kind badge (errorKindTone) removed — tool-error/stuck-breaker no longer distinguishable');
assert(panel.includes('{er.tool') || panel.includes('er.tool &&'),
  'ActivityPanel.tsx: tool name no longer shown in Errors rows');
assert(panel.includes("errorScope === 'session'") && panel.includes('sessionId: activeSessionId'),
  'ActivityPanel.tsx: per-session vs global scope toggle unwired (errorScope / activeSessionId)');
assert(/sectionHeader\(\s*'errors'/.test(panel),
  "ActivityPanel.tsx: Errors section header gone from the Activity drawer");
                                                                           
                                                                                
                                                                          
const errMatch = panel.match(/sectionHeader\(\s*'errors'/);
const errIdx = errMatch ? errMatch.index : -1;
if (errIdx !== -1) {
  const nextSection = panel.indexOf('sectionHeader(', errIdx + errMatch[0].length);
  const section = panel.slice(errIdx, nextSection === -1 ? panel.length : nextSection);
  assert(/max-h-\d+ overflow-y-auto/.test(section),
    'ActivityPanel.tsx: Errors list lost its scroll container (max-h-* overflow-y-auto) — unbounded rows');
  assert(section.includes('ERRORS_SHOWN'),
    'ActivityPanel.tsx: Errors list lost its render cap (ERRORS_SHOWN)');
  assert(section.includes('No recorded errors'),
    'ActivityPanel.tsx: Errors empty state removed');
  assert(!/<select[\s>]/.test(section),
    'ActivityPanel.tsx: raw <select> in the Errors section — use the shared <Select> or the segmented toggle (DESIGN.md)');
}

if (failures.length) {
  console.error(`check-activity-errorlog: ${failures.length} failure(s):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('check-activity-errorlog: OK — errors:list IPC (main+preload+types) wired into the Activity Errors section with reason, per-session filter, cap/scroll and empty state.');
