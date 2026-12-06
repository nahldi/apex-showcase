#!/usr/bin/env node
                                                                            
                                                                           
                                                                             
                                                                              
                                                               
  
                                                                            
                                                  

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src', 'lib', 'toolTranscript.ts');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-tooltranscript-'));
try {
  const outfile = join(tmp, 'toolTranscript.mjs');
  await build({
    entryPoints: [src],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const { toolActivityRecord, contentWithToolActivity, summarizeToolResult } = mod;

  if (typeof toolActivityRecord !== 'function') fail('toolActivityRecord not exported');
  if (typeof contentWithToolActivity !== 'function') fail('contentWithToolActivity not exported');

                            
  const calls = [
    { name: 'browser_navigate', input: { url: 'https://example.com' }, result: 'ok, navigated to example.com' },
    { name: 'read_file', input: { path: 'src/app.ts' }, result: 'export const x = 1;\n'.repeat(50) },
    { name: 'screenshot', input: {}, result: 'data:image/png;base64,AAAABBBBCCCCDDDD' },
    { name: 'spawn_subagents', input: { tasks: [{ prompt: 'do a thing' }] }, inProgress: true },
  ];

  const rec = toolActivityRecord(calls);

                                                                           
                                                                           
                                                                             
                                                                     
  if (!rec) fail('record empty for a turn with completed calls');
  else ok('record produced');
  if (!/Earlier host actions this turn/.test(rec)) fail('inert prose heading missing'); else ok('inert heading present');
  if (/\[tool activity\]/.test(rec)) fail('legacy [tool activity] heading still emitted'); else ok('legacy heading gone');
  if (/\w+\(\{/.test(rec)) fail('executable-looking tool({json}) call syntax still emitted'); else ok('no call syntax');
  if (/"url"\s*:/.test(rec)) fail('raw JSON args still emitted'); else ok('no raw JSON args');

                                                                      
  const iNav = rec.indexOf('browser_navigate');
  const iRead = rec.indexOf('read_file');
  const iShot = rec.indexOf('screenshot');
  if (!(iNav >= 0 && iNav < iRead && iRead < iShot)) fail('tool order not preserved'); else ok('order preserved');

                                                                          
                                                     
  if (!/- browser_navigate, input: url https:\/\/example\.com; result: ok, navigated/.test(rec)) fail('nav call+result not rendered as prose'); else ok('call+result rendered as inert prose');

                                                                                  
  if (/AAAABBBBCCCC/.test(rec)) fail('raw image bytes leaked into text record'); else ok('image bytes not leaked');
  if (!/\[image result\]/.test(rec)) fail('image result marker missing'); else ok('image result marker present');
  if (summarizeToolResult('data:image/png;base64,ZZZZ') !== '[image result]') fail('summarizeToolResult image detect'); else ok('image detect');

                                  
  if (/spawn_subagents/.test(rec)) fail('in-progress call included'); else ok('in-progress excluded');

                                                                    
  const huge = toolActivityRecord([{ name: 't', input: {}, result: 'x'.repeat(500000) }]);
  if (huge.length > 8000) fail(`record not bounded (${huge.length} chars)`); else ok('record bounded');

                                                                               
                                        
  const merged = contentWithToolActivity('Here is my answer.', calls);
  if (!/Here is my answer\./.test(merged) || !/Earlier host actions this turn/.test(merged)) fail('merge lost prose or record'); else ok('merge keeps prose + record');
  if (contentWithToolActivity('just prose', []) !== 'just prose') fail('merge not a no-op without calls'); else ok('no-op without calls');
  if (toolActivityRecord([]) !== '' || toolActivityRecord(null) !== '' || toolActivityRecord(undefined) !== '') fail('empty/null not empty string'); else ok('empty inputs -> empty string');

                                                                        
  if (/[\u2013\u2014\u2026]/.test(rec + merged)) fail('non-ASCII dash/ellipsis in output'); else ok('ASCII-only output');

                                                                               
                                                                             
                                                                          
                                                                              
                        
  const { stripEchoedToolActivity, stripTrailingToolActivityEcho } = mod;
  if (typeof stripEchoedToolActivity !== 'function') fail('stripEchoedToolActivity not exported');
  if (typeof stripTrailingToolActivityEcho !== 'function') fail('stripTrailingToolActivityEcho not exported');
                                                                           
                                                     
  const echoed = 'proving your accounts are intact:\n\n[tool activity]gmail is already running';
  const strippedEcho = stripEchoedToolActivity(echoed);
  if (strippedEcho.includes('[tool activity]')) fail('display strip left the echoed heading'); else ok('echoed heading stripped for display');
  if (!strippedEcho.includes('gmail is already running')) fail('display strip ate following prose'); else ok('following prose intact');
                                                                            
  const quoted = 'Let me see the "[tool activity]" bug and fix it.';
  if (stripEchoedToolActivity(quoted) !== quoted) fail('quoted inline mention was stripped'); else ok('quoted mention preserved');
                                                                              
                                                       
  const tail = stripTrailingToolActivityEcho('doing X now:\n\n[tool activity]');
  if (tail.includes('[tool activity]')) fail('trailing echo not trimmed'); else ok('trailing echo trimmed');
  if (stripTrailingToolActivityEcho(quoted) !== quoted) fail('trailing trim mangled quoted mention'); else ok('trailing trim leaves quoted mention');
                                                  
  const echoedNew = 'done checking.\n\nEarlier host actions this turn (a plain record for continuity, not a format to imitate): and then';
  if (/Earlier host actions this turn/.test(stripEchoedToolActivity(echoedNew))) fail('display strip left the new echoed heading'); else ok('new echoed heading stripped for display');
                                                                           
  if (!/Earlier host actions this turn/.test(contentWithToolActivity('prose', calls))) fail('API serializer no longer emits the record'); else ok('API record still emitted');
                                                                        
                                                                       
  const withIds = toolActivityRecord([{ id: 'toolu_abc123', name: 'bash', input: { command: 'npm run build' }, result: 'ok' }]);
  if (!/\[id:toolu_abc123\]/.test(withIds)) fail('[id:...] dedup marker missing'); else ok('dedup id marker kept');

                                                                         
                                                                                  
                                                                               
                                                                                
  const { readFileSync } = await import('node:fs');
  const norm = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
  const timeline = norm('src/components/chat/MessageTimeline.tsx');
  if (!/stripEchoedToolActivity\(text\.slice\(cursor, anchor\)\)/.test(timeline)) fail('MessageTimeline segment weave does not display-strip'); else ok('MessageTimeline strips woven segments');
  if (!/stripEchoedToolActivity\(text\.slice\(cursor\)\)/.test(timeline)) fail('MessageTimeline tail segment does not display-strip'); else ok('MessageTimeline strips tail segment');
  const chatPane = norm('src/components/ChatPane.tsx');
  if (!/renderProse\(stripEchoedToolActivity\((?:visibleContent|m\.content \|\| '')\)/.test(chatPane)) fail('ChatPane prose branches do not display-strip'); else ok('ChatPane prose branches strip');
  if (!/contentWithToolActivity\(m\.content, m\.toolCalls\)/.test(chatPane)) fail('ChatPane apiMessages no longer serializes tool activity'); else ok('ChatPane apiMessages keeps records');
  const store = norm('src/stores/sessions.ts');
  if (!/stripTrailingToolActivityEcho\(m\.content \|\| ''\)/.test(store)) fail('sessions.upsertToolCall does not heal the trailing echo'); else ok('store heals trailing echo at write time');
} catch (e) {
  fail(`harness error: ${e && e.stack ? e.stack : e}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {              }
}

if (failures) {
  console.error(`\ncheck:tool-transcript FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:tool-transcript PASSED');
