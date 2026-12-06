#!/usr/bin/env node
                                                                               
                                                                              
         
  
                                                                              
                                                                        
                                                                     
                                                                              
                                                   
                                                                                 
                                                                         
  
                                                    
                                                    
                                                             
                                                           
                                                                           
                                                               
                                                                               
  
                                                       

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-brain-schema-'));
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
    failures++;
  }
};

                                                                              
                                                                         
const TYPES = ['entity', 'concept', 'summary', 'synthesis'];

try {
  const out = join(tmp, 'brainTool.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'brainTool.ts')],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
                                                                                 
                                                        
    plugins: [{
      name: 'electron-shell-stub',
      setup(builder) {
        builder.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron-stub', namespace: 'brain-test' }));
        builder.onResolve({ filter: /^node:child_process$/ }, () => ({ path: 'child-process-stub', namespace: 'brain-test' }));
        builder.onLoad({ filter: /^electron-stub$/, namespace: 'brain-test' }, () => ({
          contents: 'export const shell = { openExternal: async () => {}, openPath: async () => "" };',
          loader: 'js',
        }));
        builder.onLoad({ filter: /^child-process-stub$/, namespace: 'brain-test' }, () => ({
          contents: 'export const execFileSync = () => { throw new Error("absent in the guard"); };\nexport const spawn = () => { throw new Error("absent in the guard"); };',
          loader: 'js',
        }));
      },
    }],
  });
  const mod = await import(pathToFileURL(out).href);

  const ws = join(tmp, 'workspace');
  mkdirSync(ws, { recursive: true });
  const BRAIN = join(ws, '.apex', 'brain');
  const SCHEMA = join(BRAIN, 'SCHEMA.md');
  const ctx = { workspaceDir: ws };
  const call = (input) => mod.runBrainTool(input, ctx);
  const callJson = async (input) => {
    const raw = await call(input);
    try { return JSON.parse(raw); } catch { return { __unparsed: String(raw).slice(0, 300) }; }
  };

                                                                                
                                                             
                                                                                
  {
    const s = await callJson({ action: 'status' });
    expect(s.ok === true, 'BSB-2 status answers on a workspace with no brain', s);
    expect(s.exists === false, 'BSB-2 status.exists is FALSE when no brain exists', s);
    expect(s.schemaPresent === false, 'BSB-2 schemaPresent is FALSE before bootstrap', s);
    expect(!existsSync(BRAIN), 'BSB-1 status created no .apex/brain directory');

    await call({ action: 'query', q: 'anything' });
    expect(!existsSync(BRAIN), 'BSB-1 query created no .apex/brain directory');
    await call({ action: 'lint' });
    expect(!existsSync(BRAIN), 'BSB-1 lint created no .apex/brain directory');
    expect(!existsSync(join(ws, '.apex')), 'BSB-1 no .apex directory at all after three reads');
  }

                                                                                
                                                       
                                                                                
  {
    const r = await callJson({
      action: 'ingest',
      slug: 'guard-page',
      title: 'Guard Page',
      type: 'concept',
      content: 'A page written by the schema bootstrap guard.',
      tags: ['guard'],
      sources: ['https://example.com/guard'],
    });
    expect(r.ok === true, 'BSB-3 ingest succeeds', r);
    expect(existsSync(SCHEMA), 'BSB-3 an ingest bootstraps SCHEMA.md (A-04)');
    expect(existsSync(join(BRAIN, 'index.md')), 'BSB-3 the index catalog exists');

                                                                            
    const s = await callJson({ action: 'status' });
    expect(s.exists === true, 'BSB-2 status.exists flips to true once a brain exists', s);
    expect(s.schemaPresent === true, 'BSB-7 the brain-injection gate (SCHEMA.md) is satisfied after one ingest', s);
    expect(s.pages === 1, 'BSB-7 the page count is real', s);
  }

                                                                                
                                                                      
                                                                                
  {
    const schema = readFileSync(SCHEMA, 'utf8');
    for (const t of TYPES) {
      expect(schema.includes(`\`${t}\``), `BSB-5 SCHEMA.md documents the "${t}" type`);
    }
                                                                            
    expect(!/\|\s*`source`\s*\|/.test(schema), 'BSB-5 SCHEMA.md does not list a "source" type that ingest rejects');
    expect(/type:\s*entity/.test(schema), 'BSB-5 SCHEMA.md shows a frontmatter example');
    expect(schema.includes(TYPES.join(' | ')), 'BSB-5 SCHEMA.md prints the accepted-type list verbatim', schema.slice(0, 0));
    expect(/READ-ONLY/.test(schema), 'BSB-5 SCHEMA.md states that status/query/lint are read-only');
    expect(/\[\[wiki\//.test(schema), 'BSB-5 SCHEMA.md documents the wiki-link form');
    expect(/sources/.test(schema), 'BSB-5 SCHEMA.md requires citations');
  }

                                                                                
                                                           
                                                                                
  {
    const bad = await callJson({
      action: 'ingest', slug: 'bad-type', title: 'Bad', type: 'source',
      content: 'x', sources: ['https://example.com'],
    });
    expect(bad.ok !== true, 'BSB-6 ingest REJECTS the drifted "source" type', bad);
    const msg = JSON.stringify(bad);
    for (const t of TYPES) expect(msg.includes(t), `BSB-6 the rejection lists the valid type "${t}"`);
    expect(!existsSync(join(BRAIN, 'wiki', 'bad-type.md')), 'BSB-6 a rejected type writes no page');

    for (const t of TYPES) {
      const okr = await callJson({
        action: 'ingest', slug: `ok-${t}`, title: `Ok ${t}`, type: t,
        content: `A ${t} page.`, sources: ['https://example.com'],
      });
      expect(okr.ok === true, `BSB-6 ingest ACCEPTS the "${t}" type`, okr);
    }
  }

                                                                                
                                                             
                                                                                
  {
    const operatorSchema = '# our own schema\n\nHand-written by the operator.\n';
    writeFileSync(SCHEMA, operatorSchema, 'utf8');
    await call({ action: 'log', text: 'a write action after the operator edited SCHEMA.md' });
    expect(readFileSync(SCHEMA, 'utf8') === operatorSchema, 'BSB-4 a later write never clobbers an operator-edited SCHEMA.md');
    await call({
      action: 'ingest', slug: 'guard-page-2', title: 'Guard Page 2', type: 'synthesis',
      content: 'second page', sources: ['https://example.com'],
    });
    expect(readFileSync(SCHEMA, 'utf8') === operatorSchema, 'BSB-4 an ingest never clobbers an operator-edited SCHEMA.md');

                                                                          
    rmSync(SCHEMA);
    expect(!existsSync(SCHEMA), 'BSB-3 SCHEMA.md removed for the re-bootstrap check');
    await call({ action: 'log', text: 're-bootstrap' });
    expect(existsSync(SCHEMA), 'BSB-3 bootstrap re-creates a missing SCHEMA.md on the next write');
    expect(readFileSync(SCHEMA, 'utf8').includes('`entity`'), 'BSB-3 the regenerated SCHEMA.md is the real template');
  }

                                                                                
                                                             
                                                                                
  {
    const snapshot = () => readdirSync(BRAIN, { recursive: true }).map(String).sort().join('|');
    const before = snapshot();
    await call({ action: 'status' });
    await call({ action: 'query', q: 'guard' });
    await call({ action: 'lint' });
    expect(snapshot() === before, 'BSB-1 status/query/lint change nothing on an EXISTING brain');
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:brain-schema-bootstrap FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:brain-schema-bootstrap passed (${checks} checks)`);
