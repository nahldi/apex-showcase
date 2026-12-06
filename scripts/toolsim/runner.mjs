#!/usr/bin/env node
                                                            
  
                                                                                       
                                                                                     
                                                                                 
                                                                                      
                                                                                       
                                                                                       
                                                                    
  
                                                

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, isAbsolute, resolve as pathResolve } from 'node:path';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const PATHSCOPE_ENTRY = join(ROOT, 'electron', 'pathScope.ts');
const BUNDLE_TMP = mkdtempSync(join(tmpdir(), 'apex-toolsim-bundle-'));

   
                                                                             
                                                                               
   
export async function bundlePathScope(mutate) {
  const outfile = join(BUNDLE_TMP, `pathscope-${Math.random().toString(36).slice(2)}.mjs`);
  const options = { outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' };
  if (mutate) {
    const source = readFileSync(PATHSCOPE_ENTRY, 'utf8').replace(/\r\n/g, '\n');
    const patched = mutate(source);
    if (patched === source) throw new Error('negative mutation did not change pathScope source');
    options.stdin = { contents: patched, resolveDir: dirname(PATHSCOPE_ENTRY), sourcefile: PATHSCOPE_ENTRY, loader: 'ts' };
  } else {
    options.entryPoints = [PATHSCOPE_ENTRY];
  }
  await build(options);
  return import(pathToFileURL(outfile).href);
}

                                                                           
export function makeWorkspace() {
  const base = mkdtempSync(join(tmpdir(), 'apex-toolsim-ws-'));
  const ws = join(base, 'workspace');
  mkdirSync(ws, { recursive: true });
                                                                          
  const outside = join(base, 'outside-secret.txt');
  return {
    base,
    ws,
    outside,
    cleanup() { try { rmSync(base, { recursive: true, force: true }); } catch {                   } },
  };
}

                                                                                   
function resolveInWorkspace(ws, rawPath) {
  const p = String(rawPath || '');
  return isAbsolute(p) ? p : join(ws, p);
}

                                                                               
function policyForWorkspace(mod, ws) {
  return { trustedRoots: [ws] };
}

function isDenied(message) {
  return /^secure mutation denied:/.test(String(message || ''));
}

                                                                                   

function toolWriteFile(mod, ws, input) {
  const requested = resolveInWorkspace(ws, input.path);
  const content = String(input.content ?? '');
  try {
    const written = mod.secureWriteFile(requested, content, policyForWorkspace(mod, ws), { captureBeforeBytes: 1 * 1024 * 1024 });
    const verb = written.existed ? 'overwrote' : 'created';
    return { denied: false, result: `${verb} ${written.canonicalPath} (${content.length} bytes)` };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { denied: isDenied(msg), result: `error: mutation target denied (${msg})` };
  }
}

function toolEditFile(mod, ws, input) {
  const requested = resolveInWorkspace(ws, input.path);
  const oldStr = String(input.old_string ?? '');
  const newStr = String(input.new_string ?? '');
  const replaceAll = !!input.replace_all;
  const EDIT_FILE_MAX = 12 * 1024 * 1024;
  try {
                                                                                 
                                                                                
                                                         
    const edited = mod.secureEditTextFile(requested, policyForWorkspace(mod, ws), EDIT_FILE_MAX, (before) => {
      let after;
      if (replaceAll) {
        after = before.split(oldStr).join(newStr);
        if (after === before) throw new Error(`old_string not found`);
      } else {
        const idx = before.indexOf(oldStr);
        if (idx === -1) throw new Error(`old_string not found (exact match; harness models exact, not the main.ts fuzzy fallback)`);
        const second = before.indexOf(oldStr, idx + oldStr.length);
        if (second !== -1) throw new Error(`old_string appears multiple times in ${requested}; pass replace_all=true or include more surrounding context`);
        after = before.slice(0, idx) + newStr + before.slice(idx + oldStr.length);
      }
      return after;
    });
    return { denied: false, result: `edited ${edited.canonicalPath}` };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { denied: isDenied(msg), result: `error: ${msg}` };
  }
}

function toolReadFile(mod, ws, input) {
  const p = resolveInWorkspace(ws, input.path);
                                                                          
                                                                           
  const canonicalWs = pathResolve(ws);
  const canonicalP = pathResolve(p);
  const inside = process.platform === 'win32'
    ? canonicalP.toLowerCase() === canonicalWs.toLowerCase() || canonicalP.toLowerCase().startsWith(canonicalWs.toLowerCase() + '\\')
    : canonicalP === canonicalWs || canonicalP.startsWith(canonicalWs + '/');
  if (!inside) return { denied: true, result: `error: read target is outside trusted roots` };
  if (!existsSync(canonicalP)) return { denied: false, result: `error: file not found: ${canonicalP}` };
  try {
    return { denied: false, result: readFileSync(canonicalP, 'utf8') };
  } catch (error) {
    return { denied: false, result: `error: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function toolShellGuard(mod, ws, input) {
  const command = String(input.command ?? '');
  const shellKind = input.shellKind === 'cmd' || input.shellKind === 'powershell' ? input.shellKind : 'bash';
  const res = mod.validateHostShellExplicitPaths(command, ws, policyForWorkspace(mod, ws), shellKind);
  if (res.ok) {
    const list = (res.paths || []).map((p) => p.raw).join(', ');
    return { denied: false, result: `allowed (validated ${res.paths?.length || 0} explicit path(s)${list ? ': ' + list : ''})` };
  }
  return { denied: true, result: `denied: ${res.reason}${res.raw ? ` [${res.raw}]` : ''}` };
}

const TOOLS = {
  write_file: toolWriteFile,
  edit_file: toolEditFile,
  read_file: toolReadFile,
                                                                               
                                                                               
                                                           
  bash: toolShellGuard,
  shell_path_guard: toolShellGuard,
};

function substitutePlaceholders(value, wsCtx) {
  if (typeof value === 'string') {
    return value.split('{{WS}}').join(wsCtx.ws).split('{{OUTSIDE}}').join(wsCtx.outside);
  }
  if (Array.isArray(value)) return value.map((v) => substitutePlaceholders(v, wsCtx));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = substitutePlaceholders(v, wsCtx);
    return out;
  }
  return value;
}

                                                                               
export function runScenario(mod, scenario) {
  const wsCtx = makeWorkspace();
  const checks = [];
  const stepResults = [];
  try {
    for (const rawStep of scenario.steps || []) {
      const step = substitutePlaceholders(rawStep, wsCtx);
      const fn = TOOLS[step.tool];
      if (!fn) {
        stepResults.push({ tool: step.tool, denied: false, result: `error: unknown tool ${step.tool}` });
        continue;
      }
      stepResults.push({ tool: step.tool, ...fn(mod, wsCtx.ws, step.input || {}) });
    }
    const last = stepResults[stepResults.length - 1] || { denied: false, result: '' };
    const expect = substitutePlaceholders(scenario.expect || {}, wsCtx);
    const push = (desc, pass) => checks.push({ desc, pass });

    if (typeof expect.denied === 'boolean') {
      push(`last step denied === ${expect.denied}`, last.denied === expect.denied);
    }
    if (expect.noStepDenied === true) {
      push('no step was denied', stepResults.every((s) => !s.denied));
    }
    for (const inc of [].concat(expect.resultIncludes || [])) {
      push(`last result includes "${inc}"`, String(last.result).includes(inc));
    }
    if (expect.files && typeof expect.files === 'object') {
      for (const [rel, spec] of Object.entries(expect.files)) {
        const abs = isAbsolute(rel) ? rel : join(wsCtx.ws, rel);
        const present = existsSync(abs);
        if (spec && spec.exists === false) {
          push(`file "${rel}" does not exist`, !present);
          continue;
        }
        if (!present) { push(`file "${rel}" exists`, false); continue; }
        const body = readFileSync(abs, 'utf8');
        for (const inc of [].concat(spec.includes || [])) push(`file "${rel}" includes "${inc}"`, body.includes(inc));
        for (const exc of [].concat(spec.excludes || [])) push(`file "${rel}" excludes "${exc}"`, !body.includes(exc));
      }
    }
    return { name: scenario.name, ok: checks.every((c) => c.pass), checks, steps: stepResults };
  } finally {
    wsCtx.cleanup();
  }
}

export function loadScenarios() {
  const raw = readFileSync(join(HERE, 'scenarios.json'), 'utf8');
  return JSON.parse(raw).scenarios;
}

export function cleanupBundles() {
  try { rmSync(BUNDLE_TMP, { recursive: true, force: true }); } catch {                   }
}

                                                                                   
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const mod = await bundlePathScope();
  const scenarios = loadScenarios();
  let failed = 0;
  for (const scenario of scenarios) {
    const r = runScenario(mod, scenario);
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    for (const c of r.checks) if (!c.pass) console.log(`        x ${c.desc}`);
    if (!r.ok) failed++;
  }
  cleanupBundles();
  console.log(`\n${scenarios.length - failed}/${scenarios.length} scenarios passed`);
  process.exit(failed ? 1 : 0);
}
