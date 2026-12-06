#!/usr/bin/env node
                                                                             
  
                                                                  
                                                                         
                                                                           
                                                                            
                                                                        
                                                                     
                                              

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
const ok = (m) => console.log(`ok: ${m}`);
const fail = (m) => { console.error(`FAIL: ${m}`); failed++; };
const need = (cond, m) => (cond ? ok(m) : fail(m));

const types = read('src/types.ts');
const store = read('src/stores/sessions.ts');
const chat = read('src/components/ChatPane.tsx');
const meter = read('src/components/chat/ContextMeter.tsx');

                                                                                                                                           
const sessionIface = types.slice(types.indexOf('export interface Session {'));
need(/compactionCount\?:\s*number/.test(sessionIface),
  'types.ts: Session has compactionCount?: number');
need(/lastCompactionAt\?:\s*number/.test(sessionIface),
  'types.ts: Session has lastCompactionAt?: number');

                                                                                                                                       
need(/recordCompaction:\s*\(sessionId: string\)\s*=>\s*void/.test(store),
  'sessions.ts: store type declares recordCompaction(sessionId)');
need(/recordCompaction\(sessionId\)\s*\{/.test(store),
  'sessions.ts: recordCompaction implementation exists');
need(/compactionCount:\s*\(x\.compactionCount\s*\|\|\s*0\)\s*\+\s*1/.test(store),
  'sessions.ts: recordCompaction increments compactionCount by 1');
need(/lastCompactionAt:\s*Date\.now\(\)/.test(store),
  'sessions.ts: recordCompaction stamps lastCompactionAt = Date.now()');

                                                                                                             
need(/Math\.max\(\s*Number\(local\.compactionCount\s*\|\|\s*0\),\s*Number\(incoming\.compactionCount\s*\|\|\s*0\),?\s*\)/.test(store),
  'sessions.ts: peer merge computes compactionCount via Math.max(local, incoming)');
need(/Math\.max\(\s*Number\(local\.lastCompactionAt\s*\|\|\s*0\),\s*Number\(incoming\.lastCompactionAt\s*\|\|\s*0\),?\s*\)/.test(store),
  'sessions.ts: peer merge computes lastCompactionAt via Math.max(local, incoming)');
need(!/transcriptFields[\s\S]{0,400}compactionCount/.test(store),
  'sessions.ts: compactionCount is NOT listed in transcriptFields');

                                                                                                                           
const recordCalls = (chat.match(/recordCompaction\(s\.id\)/g) || []).length;
need(recordCalls === 2,
  `ChatPane.tsx: exactly two recordCompaction(s.id) calls (native + summarize success paths) — found ${recordCalls}`);
need(/recordCompaction,/.test(chat),
  'ChatPane.tsx: recordCompaction pulled from the sessions store');
need(/compactionCount=\{session\.compactionCount\}/.test(chat),
  'ChatPane.tsx: ContextMeter receives compactionCount prop');
need(/lastCompactionAt=\{session\.lastCompactionAt\}/.test(chat),
  'ChatPane.tsx: ContextMeter receives lastCompactionAt prop');

                                                                                                                                                                   
need(/compactionCount\?:\s*number/.test(meter),
  'ContextMeter.tsx: props declare compactionCount?: number');
need(/label="Times summarised"/.test(meter),
  'ContextMeter.tsx: detail panel renders the times-summarised Stat (consumer name for compactions)');
need(/String\(compactionCount\s*\?\?\s*0\)/.test(meter),
  'ContextMeter.tsx: Compactions value defaults to 0');

if (failed) {
  console.error(`\ncheck-compaction-counter: ${failed} assertion(s) FAILED`);
  process.exit(1);
}
console.log('\ncheck-compaction-counter: all assertions pass');
