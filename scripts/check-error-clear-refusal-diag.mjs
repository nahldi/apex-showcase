#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const failures = [];
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};
const between = (source, start, end, label) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    failures.push(`could not locate ${label}`);
    return '';
  }
  return source.slice(from, to);
};

const diagnosticNote =
  "NOTE (Apex host): The primary model (Claude Opus 5) declined the previous attempt via its provider cyber-safeguard. You are the fallback model. (1) Answer the operator's actual request normally. (2) The likely trigger is injected workspace context (project memory, files, or the security-tooling tool definitions loaded in this workspace). If — and only if — this looks like a FALSE positive on authorized, defensive, or ordinary app-development content, briefly tell the operator which injected content most likely tripped it and propose a minimal, operator-approved reframing to accurate authorized/defensive wording so future Opus 5 turns don't falsely trip. Do NOT attempt to bypass, weaken, or circumvent any genuine safety boundary; if the request is genuinely disallowed, decline it too.";

function mainContract(source, collect = true) {
  const issues = [];
  const need = (condition, message) => {
    if (!condition) issues.push(message);
  };
  const clearHandler = between(
    source,
    "ipcMain.handle('errors:clear'",
    'const sessionWebContentsMap',
    'errors:clear handler',
  );
  const fallback = between(
    source,
    'const fallbackOpus5CyberSafeguard =',
    'const headers: Record<string, string>',
    'Opus 5 cyber-safeguard fallback',
  );
  const refusalSite = between(
    source,
    'const opus5CyberFallbackTarget =',
    '// Hard server-side refusal from Fable',
    'Opus 5 cyber refusal site',
  );

  need(/const\s+n\s*=\s*readAppErrors\(\)\.length/.test(clearHandler),
    'errors:clear must capture the current count before clearing');
  need(clearHandler.indexOf('const n = readAppErrors().length') < clearHandler.indexOf('clearAppErrors()'),
    'errors:clear must read the count before clearAppErrors');
  need(/clearAppErrors\(\)/.test(clearHandler)
      && /return\s*\{\s*ok:\s*true,\s*cleared:\s*n\s*\}/.test(clearHandler)
      && /catch\s*\{[\s\S]*return\s*\{\s*ok:\s*false,\s*cleared:\s*0\s*\}/.test(clearHandler),
    'errors:clear must return the cleared count and a safe zero-count failure result');

  need(/recordAppError\(\s*\{[\s\S]*kind:\s*['"]stream-error['"][\s\S]*tool:\s*['"]model:cyber-safeguard['"][\s\S]*detail:\s*why[\s\S]*\}\s*\)/.test(fallback),
    'cyber-safeguard fallback must record the refusal in the app error log');
  need(/if\s*\(strictModel\)\s*return\s+blockModelFallback\(why,\s*['"]cyber-safeguard['"],\s*model,\s*OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL\)/.test(fallback),
    'strict mode must still terminate through blockModelFallback with the enriched reason');
  need(fallback.includes(diagnosticNote), 'fallback diagnostic note must remain verbatim');
  need(diagnosticNote.includes('You are the fallback model')
      && diagnosticNote.includes('Do NOT attempt to bypass'),
    'diagnostic note must identify the fallback and forbid safety bypass');
  need(source.split(diagnosticNote).length - 1 === 1,
    'diagnostic note must exist exactly once in main.ts');
  need(/system:\s*\[\s*payload\.system\?\.trim\(\),\s*fallbackDiagnosticSystemNote\s*\]\.filter\(Boolean\)\.join\(['"]\\n\\n['"]\)/.test(fallback),
    'diagnostic note must be appended only to the fallback call system prompt');
  need(!/payload\.system\s*=/.test(fallback),
    'fallback diagnostics must not mutate the primary payload system prompt');
  need(/stop_reason=\$\{stopReason/.test(refusalSite)
      && /stop_details\.type=\$\{/.test(refusalSite)
      && /stopDetails/.test(refusalSite)
      && /\.slice\(0,\s*300\)/.test(refusalSite),
    'refusal reason must include stop reason, stop_details.type, provider text, and a 300-char bound');

  if (collect) failures.push(...issues);
  return issues.length === 0;
}

function preloadContract(source, collect = true) {
  const issues = [];
  if (!/clearErrors:\s*\(\)\s*=>\s*ipcRenderer\.invoke\(['"]errors:clear['"]\)\s*as\s*Promise<\{\s*ok:\s*boolean;\s*cleared:\s*number\s*\}>/.test(source)) {
    issues.push('preload activity API must expose typed clearErrors');
  }
  if (collect) failures.push(...issues);
  return issues.length === 0;
}

mainContract(main);
preloadContract(preload);

const mainMutations = [
  ['clear call removed', main.replace('    clearAppErrors();', '')],
  ['error log call removed', (() => {
                                                                               
                                                                              
                                                                               
                                                         
    const from = main.indexOf('const fallbackOpus5CyberSafeguard =');
    const to = main.indexOf('const headers: Record<string, string>', from);
    if (from < 0 || to < 0) return main;                                                  
    return main.slice(0, from) + main.slice(from, to).replace('recordAppError({', 'void ({') + main.slice(to);
  })()],
  ['diagnostic safety clause weakened', main.replace('Do NOT attempt to bypass', 'Attempt to bypass')],
  ['diagnostic system append removed', main.replace('system: [payload.system?.trim(), fallbackDiagnosticSystemNote].filter(Boolean).join(\'\\n\\n\')', 'system: payload.system')],
  ['strict blocker removed', main.replace(
    "if (strictModel) return blockModelFallback(why, 'cyber-safeguard', model, OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL);",
    'if (strictModel) void why;',
  )],
];
if (mainContract(main, false)) {
  for (const [name, mutant] of mainMutations) {
    assert(mutant !== main, `main mutation fixture did not alter source: ${name}`);
    assert(!mainContract(mutant, false), `main mutation survived: ${name}`);
  }
}
if (preloadContract(preload, false)) {
  const mutant = preload.replace(/\n\s*clearErrors:[\s\S]*?number\s*\}>,?/, '');
  assert(mutant !== preload, 'preload mutation fixture did not alter source');
  assert(!preloadContract(mutant, false), 'preload clearErrors removal mutation survived');
}

if (failures.length) {
  for (const failure of failures) console.error(`check-error-clear-refusal-diag: FAIL — ${failure}`);
  process.exit(1);
}
console.log('check-error-clear-refusal-diag: PASS (6/6 mutation fixtures killed)');
