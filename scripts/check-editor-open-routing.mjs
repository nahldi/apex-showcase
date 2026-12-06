#!/usr/bin/env node
                                                                 
  
                                                                                
                                                                                 
                                                                               
                                                                             
                                                                               
                                                                               
  
                                                                  
                                                                                 
                                                                               
import { transform } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => { cond ? ok(m) : fail(m); };

const paneFile = join(root, 'src', 'components', 'CodeEditorPane.tsx');
const appFile = join(root, 'src', 'App.tsx');
const preloadFile = join(root, 'electron', 'preload.ts');

                                                                            
                                                                                
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) return null;
  const open = src.indexOf('{', start);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return src.slice(start, i + 1);
    }
  }
  return null;
}

                                                                            
async function makeHandler(tsSource) {
  const { code } = await transform(tsSource, { loader: 'ts', format: 'cjs' });
  // eslint-disable-next-line no-new-func
  const factory = new Function(
    'activeSessionIdRef',
    'openFile',
    `${code}\nreturn onOpenFile;`,
  );
  return (ownSessionId, detail) => {
    const opened = [];
    const h = factory({ current: ownSessionId }, (p) => opened.push(p));
    h({ detail });
    return opened;
  };
}

try {
  for (const f of [paneFile, appFile, preloadFile]) {
    if (!existsSync(f)) throw new Error(`${f} does not exist - the file under guard is missing`);
  }
  const paneSrc = readFileSync(paneFile, 'utf8');
  const appSrc = readFileSync(appFile, 'utf8');
  const preloadSrc = readFileSync(preloadFile, 'utf8');

  const handlerSrc = extractFunction(paneSrc, 'onOpenFile');
  if (!handlerSrc) throw new Error('could not find `function onOpenFile(` in CodeEditorPane.tsx - the anchor moved; fix this guard rather than deleting it');

                                                                              
                                                 
                                                                              
  const run = await makeHandler(handlerSrc);

  expect(
    JSON.stringify(run('S1', { path: 'own.ts', sessionId: 'S1' })) === JSON.stringify(['own.ts']),
    'EOR-1 an open addressed to THIS session is applied',
  );
  expect(
    run('S1', { path: 'foreign.ts', sessionId: 'S2' }).length === 0,
    'EOR-2 an open addressed to ANOTHER session is ignored (no hijack)',
  );
  expect(
    run(null, { path: 'nosession.ts', sessionId: 'S2' }).length === 0,
    'EOR-3 a foreign open is still ignored when this pane has no session bound',
  );
  expect(
    JSON.stringify(run('S1', { path: 'legacy.ts' })) === JSON.stringify(['legacy.ts']),
    'EOR-4 a payload with no sessionId (older main / operator-initiated) still opens',
  );
  expect(
    JSON.stringify(run('S1', 'palette.ts')) === JSON.stringify(['palette.ts']),
    'EOR-5 the legacy bare-string detail (CommandPalette / FileRef) still opens',
  );
  expect(run('S1', { sessionId: 'S1' }).length === 0, 'EOR-6 a payload with no path is a no-op');

                                                                                
                                                           
  expect(
    !/activeId/.test(handlerSrc) && !/getState\(\)/.test(handlerSrc),
    'EOR-7 the handler never reaches for the globally-active session id',
  );

                                                                              
                                                  
                                                                              
  const forward = /new CustomEvent\('cab:agent-open-file',\s*\{[\s\S]{0,240}?\}\)/.exec(appSrc);
  expect(
    !!forward && /sessionId/.test(forward[0]) && /path/.test(forward[0]),
    'EOR-8 App.tsx forwards BOTH path and sessionId (never just the bare path)',
  );
  expect(
    /onOpenFile:\s*\(cb:\s*\(info:\s*\{\s*path:\s*string;\s*sessionId\?:\s*string\s*\}\)/.test(preloadSrc),
    'EOR-9 the preload agent.onOpenFile signature carries sessionId',
  );

                                                                              
                                                                               
                                                                                
                                                                              
  const mutants = [
    {
      name: 'session match deleted (the pre-fix behaviour)',
      mutate: (s) => s.replace(/\n\s*if \(sessionId && sessionId !== activeSessionIdRef\.current\) return;/, '\n      // MUTANT: routing removed'),
    },
    {
      name: 'session match short-circuited to always-true',
      mutate: (s) => s.replace(/sessionId !== activeSessionIdRef\.current/, 'false /* MUTANT */'),
    },
    {
      name: 'sessionId never read off the payload',
      mutate: (s) => s.replace(/sessionId = \(detail as \{ sessionId\?: string \}\)\.sessionId;/, 'sessionId = undefined; // MUTANT'),
    },
  ];

  for (const m of mutants) {
    const mutated = m.mutate(handlerSrc);
    if (mutated === handlerSrc) {
      fail(`EOR-M ${m.name}: mutation was a NO-OP (anchor not found) - the mutation test proves nothing`);
      continue;
    }
    let hijacked = false;
    try {
      const runMutant = await makeHandler(mutated);
                                                            
      hijacked = runMutant('S1', { path: 'foreign.ts', sessionId: 'S2' }).length > 0;
    } catch {
      hijacked = false;                                                    
    }
    expect(hijacked === true, `EOR-M ${m.name} IS detected (foreign open would hijack the pane)`);
  }
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
}

if (failures) {
  console.error(`\ncheck:editor-open-routing ${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('check-editor-open-routing: agent open_file_in_editor is session-scoped; foreign opens are dropped (3 mutants detected).');
