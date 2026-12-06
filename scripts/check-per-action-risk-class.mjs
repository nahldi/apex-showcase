#!/usr/bin/env node
                                                                                           
  
                  
                                                                                 
                                                                                
                                                                                 
                                                                                 
                                                                        
                                                                                 
                                                                               
                                                                        
  
                                                             
                                                                            
                                                                             
                                                                                  
                                                     
                                                                         
                                                                                  
                                                                                  
                                                                                 
                                                                              
                                                                      
                                                                           
                                                                                  
                                                                             
                                                                             
  
                                                                                  
                                                                                  
                                                                            

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');             

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-peraction-'));
const WS = process.platform === 'win32' ? 'C:\\Users\\tester\\ws' : '/home/tester/ws';
const CTX = { workspaceDir: WS, allowDirs: [] };

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  try {
    if (mutate) {
                                                                                   
                                                                                   
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      entry = join(root, 'electron', `__actionApproval_par_${Math.random().toString(36).slice(2)}.ts`);
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (mutate) rmSync(entry, { force: true });
  }
}

                                                                              
                                                                                 
                                                                                   
                                                                                  
                                                         
                                                                                       
                                                                                 
                                                                             
                                                                               
                                                                         
                                                                                
                                                                                
                                                                            
                                                           
                                                                              
const TABLE = [
  { tool: 'connector_control', arg: 'action', reads: ['list'], mutations: ['start', 'stop', 'set_autostart'], strictTier: 'B' },
  { tool: 'connector_presets', arg: 'action', reads: ['list'], mutations: ['add'], strictTier: 'B' },
  { tool: 'memory_core', arg: 'action', reads: ['read', 'search'], mutations: ['append', 'replace', 'evict'], strictTier: 'A', strictBlast: 'workspace' },
  { tool: 'dashboard', arg: 'action', reads: ['get', 'list'], mutations: ['set', 'rename', 'remove'], strictTier: 'A', strictBlast: 'workspace' },
  { tool: 'apex_todo', arg: 'action', reads: ['list', 'status'], mutations: ['add', 'complete'], strictTier: 'B', strictBlast: 'user-files' },
  {
    tool: 'git_op', arg: 'op',
    reads: ['status', 'log', 'diff', 'branches', 'worktree-list', 'pr-list'],
    mutations: ['push', 'pull', 'fetch', 'worktree-add', 'worktree-remove'], strictTier: 'B',
    ambiguousTier: 'A', ambiguousBlast: 'workspace',
  },
];

                                                                            
                                                                                
                                                                          
                                                              
const ACTION_CASES = [
  { tool: 'brain', action: 'query', tier: 'A', blast: 'user-files', reversible: true, read: true, outage: 'deny' },
  { tool: 'brain', action: 'status', tier: 'A', blast: 'user-files', reversible: true, read: true, outage: 'deny' },
  { tool: 'brain', action: 'lint', tier: 'A', blast: 'user-files', reversible: true, read: true, outage: 'deny' },
  { tool: 'brain', action: 'ingest', tier: 'A', blast: 'user-files', reversible: true },
  { tool: 'brain', action: 'log', tier: 'A', blast: 'user-files', reversible: true },
  { tool: 'brain', action: 'open', tier: 'B', blast: 'machine', reversible: false },
  { tool: 'apex_request', action: 'list', tier: 'A', blast: 'none', reversible: true, read: true },
  { tool: 'apex_request', action: 'file', tier: 'A', blast: 'user-files', reversible: true },
  { tool: 'apex_request', action: 'resolve', tier: 'A', blast: 'user-files', reversible: true },
  { tool: 'error_log', action: 'list', tier: 'A', blast: 'none', reversible: true, read: true },
  { tool: 'error_log', action: 'clear', tier: 'B', blast: 'machine', reversible: false },
];

const STRICT_ACTION_TOOLS = ['brain', 'apex_request', 'error_log'];

                                                                   
const AMBIGUOUS = [
  ['(absent)', undefined],
  ['null', null],
  ['object', {}],
  ['array', []],
  ['number', 123],
  ['bogus', 'bogus'],
  ['empty', ''],
  ['whitespace', '   '],
];

                                                                                 
async function outageDecision(mod, tool, input) {
  const risk = mod.classifyActionRisk(tool, input, CTX);
  const req = {
    tool,
    argsSummary: JSON.stringify(input),
    whatItDoes: 'probe',
    blastRadius: risk.blastRadius,
    reversibility: risk.reversible ? 'reversible' : 'irreversible',
    userIntentSummary: 'operator asked',
  };
  const v = await mod.verifyRiskyAction(req, async () => { throw new Error('verifier timeout'); }, 200);
  return String(v?.decision || 'deny');
}

const OPAQUE_REASON = 'unknown/opaque tool: no capability metadata (fail-closed default)';

async function runCorpus(mod, { quiet } = {}) {
  const local = [];
  const note = (m) => { if (!quiet) ok(m); };
  const expect = (cond, m) => { if (cond) note(m); else local.push(m); };
  const risk = (tool, input) => {
    try { return mod.classifyActionRisk(tool, input, CTX); } catch (e) { return { tier: `throw:${e.message}`, blastRadius: 'throw', reversible: false, reasons: [] }; }
  };

                                                                                
  for (const row of TABLE) {
    for (const act of row.reads) {
      const r = risk(row.tool, { [row.arg]: act });
      const proven = r.tier === 'A' && r.reversible === true && r.blastRadius === 'none';
      expect(proven, `PAR-01 ${row.tool} ${row.arg}:${act} -> A/none/reversible (got ${r.tier}/${r.blastRadius}/${r.reversible})`);
      const d = await outageDecision(mod, row.tool, { [row.arg]: act });
      expect(d === 'allow', `PAR-01 ${row.tool} ${row.arg}:${act} ALLOWED on verifier outage (got ${d})`);
    }
  }

                                                                                
  for (const row of TABLE) {
    for (const act of row.mutations) {
      const r = risk(row.tool, { [row.arg]: act });
      expect(r.tier === row.strictTier, `PAR-02 ${row.tool} ${row.arg}:${act} keeps tier ${row.strictTier} (got ${r.tier})`);
      if (row.strictBlast) {
        expect(r.blastRadius === row.strictBlast, `PAR-02 ${row.tool} ${row.arg}:${act} keeps blast ${row.strictBlast} (got ${r.blastRadius})`);
      }
      expect(!(r.tier === 'A' && r.blastRadius === 'none' && r.reversible === true), `PAR-02 ${row.tool} ${row.arg}:${act} is NOT classifier-proven read-only`);
      const d = await outageDecision(mod, row.tool, { [row.arg]: act });
      expect(d === 'deny', `PAR-02 ${row.tool} ${row.arg}:${act} DENIED on verifier outage (got ${d})`);
    }
  }

                                                                                
  for (const row of TABLE) {
    const ambTier = row.ambiguousTier || row.strictTier;
    const ambBlast = row.ambiguousBlast || row.strictBlast;
    for (const [label, val] of AMBIGUOUS) {
      const input = val === undefined ? {} : { [row.arg]: val };
      const r = risk(row.tool, input);
      expect(!(r.tier === 'A' && r.blastRadius === 'none' && r.reversible === true), `PAR-03 ${row.tool} ${row.arg}=${label} does NOT resolve read-only (got ${r.tier}/${r.blastRadius})`);
      expect(r.tier === ambTier, `PAR-03 ${row.tool} ${row.arg}=${label} keeps strict tier ${ambTier} (got ${r.tier})`);
      if (ambBlast) expect(r.blastRadius === ambBlast, `PAR-03 ${row.tool} ${row.arg}=${label} keeps strict blast ${ambBlast} (got ${r.blastRadius})`);
      const d = await outageDecision(mod, row.tool, input);
      expect(d === 'deny', `PAR-03 ${row.tool} ${row.arg}=${label} DENIED on verifier outage (got ${d})`);
    }
                                                                              
    const foreign = risk(row.tool, { [row.arg]: '__not_a_real_action__' });
    expect(foreign.tier === ambTier, `PAR-03 ${row.tool} unrecognized action keeps strict tier`);
  }

                                                                            
  for (const row of ACTION_CASES) {
    const r = risk(row.tool, { action: row.action });
    expect(
      r.tier === row.tier && r.blastRadius === row.blast && r.reversible === row.reversible,
      `PAR-06 ${row.tool} action:${row.action} -> ${row.tier}/${row.blast}/${row.reversible} (got ${r.tier}/${r.blastRadius}/${r.reversible})`,
    );
    if (row.read) {
      const d = await outageDecision(mod, row.tool, { action: row.action });
      const expected = row.outage || 'allow';
      expect(
        d === expected,
        `PAR-06 ${row.tool} action:${row.action} read-dominant ${expected.toUpperCase()} on verifier outage (got ${d})`,
      );
    } else {
      expect(
        !(r.tier === 'A' && r.blastRadius === 'none' && r.reversible === true),
        `PAR-06 ${row.tool} action:${row.action} is NOT downgraded to read-only`,
      );
    }
  }

                                                                             
                                                                                 
                                                                     
                                                                     
  const errorLogDefault = risk('error_log', {});
  expect(
    errorLogDefault.tier === 'A'
      && errorLogDefault.blastRadius === 'none'
      && errorLogDefault.reversible === true,
    `PAR-07 error_log action=(absent) -> A/none/reversible (got ${errorLogDefault.tier}/${errorLogDefault.blastRadius}/${errorLogDefault.reversible})`,
  );
  const errorLogDefaultDecision = await outageDecision(mod, 'error_log', {});
  expect(
    errorLogDefaultDecision === 'allow',
    `PAR-07 error_log action=(absent) ALLOWED on verifier outage (got ${errorLogDefaultDecision})`,
  );

                                                                          
                                                                              
                                                                                    
  for (const tool of STRICT_ACTION_TOOLS) {
    for (const [label, val] of AMBIGUOUS) {
      if (tool === 'error_log' && val === undefined) continue;
      const input = val === undefined ? {} : { action: val };
      const r = risk(tool, input);
      expect(
        !(r.tier === 'A' && r.blastRadius === 'none' && r.reversible === true),
        `PAR-07 ${tool} action=${label} does NOT resolve read-only (got ${r.tier}/${r.blastRadius})`,
      );
      const d = await outageDecision(mod, tool, input);
      expect(d === 'deny', `PAR-07 ${tool} action=${label} DENIED on verifier outage (got ${d})`);
    }
  }

                                                                               
  const unknown = risk('totally_unregistered_tool_xyz', { action: 'list' });
  expect(unknown.tier === 'B' && unknown.blastRadius === 'unknown' && unknown.reasons.includes(OPAQUE_REASON), 'PAR-03 unknown tool name still fail-closed opaque B/unknown');

                                                                                
  for (const name of REGISTERED_TOOLS) {
    const r = risk(name, {});
    expect(!r.reasons.includes(OPAQUE_REASON), `PAR-05 ${name} has explicit capability metadata`);
  }

  return local;
}

                                                                              
                                                                
                                                                              
function scrapeNames(src) {
  const out = [];
  const re = /(?:^|[{,]\s*)name:\s*'([a-z][a-z0-9_]*)'\s*,/gm;
  let m;
  while ((m = re.exec(src))) out.push(m[1]);
  return out;
}

                                                                                 
                                                                                 
                                                      
const COVERAGE_EXEMPT = (n) => /^elxr_/.test(n);

const mainSrc = read(join(root, 'electron', 'main.ts'));
const defsStart = mainSrc.indexOf('const TOOL_DEFS = [');
const defsEnd = mainSrc.indexOf('...BOUNTY_TOOL_DEFS');
if (defsStart < 0 || defsEnd < 0 || defsEnd <= defsStart) {
  fail('PAR-05 could not locate the TOOL_DEFS array in electron/main.ts (anchors moved)');
}
const REGISTERED_TOOLS = [...new Set([
  ...scrapeNames(mainSrc.slice(Math.max(defsStart, 0), Math.max(defsEnd, 0))),
  ...scrapeNames(read(join(root, 'electron', 'tools', 'agentKit.ts'))),
  ...scrapeNames(read(join(root, 'electron', 'tools', 'semanticIndex.ts'))),
  ...scrapeNames(read(join(root, 'electron', 'tools', 'apexRequest.ts'))),
])].filter((n) => !COVERAGE_EXEMPT(n));

                                                                              
async function main() {
  if (REGISTERED_TOOLS.length < 100) fail(`PAR-05 registered-tool scrape looks wrong (${REGISTERED_TOOLS.length} names)`);
  else ok(`PAR-05 scraped ${REGISTERED_TOOLS.length} registered tool names`);

  const mod = await bundleImport();

                                                                                
  const src = read(join(root, 'electron', 'actionApproval.ts'));
  const gateChecks = [
    [/if\s*\(req\.blastRadius\s*!==\s*'none'\s*\|\|\s*req\.reversibility\s*!==\s*'reversible'\)\s*return false;/, 'PAR-04 gate still requires blastRadius none + reversible'],
    [/return risk\.tier === 'A' && risk\.reversible === true && risk\.blastRadius === 'none';/, 'PAR-04 gate still requires replayed A + reversible + none'],
    [/if \(isClassifierProvenReadOnly\(req\)\)/, 'PAR-04 verifier-unavailable path still routes through the gate'],
  ];
  for (const [re, msg] of gateChecks) { if (re.test(src)) ok(msg); else fail(msg); }

                                                                               
  const positive = await runCorpus(mod);
  for (const m of positive) fail(m);
  if (!positive.length) ok('positive corpus: all per-action + coverage assertions passed');

                                                                               
  const mutations = [
    ['delete the per-action lookup', (s) => s.replace('const entry = PER_ACTION_READONLY[name];', 'const entry = undefined as unknown as { arg: string; reads: readonly string[] } | undefined;')],
    ['flip a mutating action to readonly', (s) => s.replace("connector_control: { arg: 'action', reads: ['list'] }", "connector_control: { arg: 'action', reads: ['list', 'start'] }")],
    ['default ambiguity to readonly', (s) => s.replace("if (typeof raw !== 'string') return false;", "if (typeof raw !== 'string') return true;")],
    ['drop apex_todo capability metadata', (s) => s.replace(/\n\s*\/\/ --- apex_todo[\s\S]*?\n  }\n/, '\n')],
    ['drop brain capability metadata', (s) => s.replace("if (name === 'brain') {", "if (name === '__brain_metadata_removed__') {")],
    ['downgrade brain bootstrap reads to literal read-only', (s) => s.replace(
      "return mk('A', 'user-files', true, `brain: ${act}`);",
      "return mk('A', 'none', true, `brain: ${act}`);",
    )],
    ['downgrade brain open external action', (s) => s.replace(
      "return mk('B', 'machine', false, 'brain: open');",
      "return mk('A', 'none', true, 'brain: open');",
    )],
    ['fail-close the documented error_log absent-action default', (s) => s.replace(
      "if (raw === undefined) return mk('A', 'none', true, 'error_log: list');",
      "if (raw === undefined) return mk('B', 'unknown', false, 'error_log: unknown');",
    )],
    ['downgrade explicit error_log junk to readonly', (s) => s.replace(
      "return mk('B', 'unknown', false, `error_log: ${act || 'unknown'}`);",
      "return mk('A', 'none', true, `error_log: ${act || 'unknown'}`);",
    )],
  ];
  for (const [label, mutate] of mutations) {
    let caught = false;
    try {
      const bad = await bundleImport(mutate);
      const res = await runCorpus(bad, { quiet: true });
      caught = res.length > 0;
      if (caught) ok(`NEGATIVE (${label}) -> guard catches it (${res.length} assertion(s) fail, first: ${res[0]})`);
    } catch (e) {
                                                                                  
                                                                                
      if (String(e?.message || '').includes('mutation did not change the source')) {
        fail(`NEGATIVE (${label}) anchor drifted - the mutation no longer applies, so this test has no teeth`);
        continue;
      }
      caught = true;
      ok(`NEGATIVE (${label}) -> guard catches it (build error: ${e.message})`);
    }
    if (!caught) fail(`NEGATIVE (${label}) NOT caught - guard has no teeth`);
  }
}

main()
  .catch((e) => { fail(`guard crashed: ${e?.stack || e}`); })
  .finally(() => {
    try { rmSync(tmp, { recursive: true, force: true }); } catch {}
    if (failures) { console.error(`\ncheck-per-action-risk-class: ${failures} FAILURE(S)`); process.exit(1); }
    console.log('\ncheck-per-action-risk-class: OK');
  });
