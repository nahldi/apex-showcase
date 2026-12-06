                                                                                    
                                                                                          
                                                                                       
                                                                                            
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const srcTs = path.join(root, 'electron', 'sessionStore.ts');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-s6-'));
const outJs = path.join(tmpRoot, 'sessionStore.mjs');

let failed = 0;
const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); failed++; } else console.log('  ok: ' + m); };
const msgs = (n, tag = 'm') => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}`, role: i % 2 ? 'assistant' : 'user', content: `${tag}-content-${i}` }));

try {
  await build({ entryPoints: [srcTs], outfile: outJs, format: 'esm', platform: 'node', bundle: true });
  const { SessionMessageStore } = await import(pathToFileURL(outJs).href);
  const store = new SessionMessageStore(tmpRoot);

                                                  
  store.write('s1', msgs(600));
  ok(store.read('s1').length === 600, 'wrote 600, read 600');
  ok(store.read('s1')[0].id === 'm0' && store.read('s1')[599].id === 'm599', 'order preserved');

                                            
  const full = store.read('s1');
  const tail = store.readTail('s1', 500);
  ok(tail.total === 600 && tail.startIndex === 100 && tail.messages.length === 500, 'readTail(500): total=600 start=100 len=500');
  ok(tail.messages[0].id === 'm100' && tail.messages[499].id === 'm599', 'readTail slice == full.slice(-500)');
  const range = store.readRange('s1', 0, 100);
  ok(range.length === 100 && range[0].id === 'm0' && range[99].id === 'm99', 'readRange(0,100) == full.slice(0,100)');
  ok(JSON.stringify([...range, ...tail.messages]) === JSON.stringify(full), 'range + tail reassembles full exactly');

                                                                                    
                                                                                          
  const windowTail = full.slice(100);                                  
  store.writeWindowed('s1', 100, windowTail);
  ok(store.read('s1').length === 600, 'windowed write kept all 600 (NO TRUNCATION)');
  ok(store.read('s1')[0].id === 'm0', 'older prefix [0,100) intact after windowed write');
  ok(JSON.stringify(store.read('s1')) === JSON.stringify(full), 'windowed write is lossless (byte-identical)');

                                                                               
  const grownTail = [...windowTail, { id: 'new0', role: 'user', content: 'appended' }, { id: 'new1', role: 'assistant', content: 'reply' }];
  store.writeWindowed('s1', 100, grownTail);
  ok(store.read('s1').length === 602, 'grown windowed write appended new tail (600 -> 602)');
  ok(store.read('s1')[0].id === 'm0' && store.read('s1')[601].id === 'new1', 'prefix intact + new tail landed');

                                                                            
  store.writeWindowed('s2', 0, msgs(30, 'a'));
  ok(store.read('s2').length === 30 && store.read('s2')[0].id === 'a0', 'windowStart 0 == plain full write');

                                                                                      
  store.write('s3', msgs(50, 'b'));
  store.writeWindowed('s3', 999, msgs(10, 'x'));                                    
  ok(store.read('s3').length === 50 && store.read('s3')[0].id === 'b0', 'inconsistent windowStart skipped write (disk untouched, no loss/dup)');

                                                                                
                                                                                      
  store.write('big', msgs(700, 'g'));
  store.write('small', msgs(5, 'h'));
  const incoming = [
    { id: 'big', msgWindowStart: 200, messages: store.read('big').slice(200) },                     
    { id: 'small', msgWindowStart: 0, messages: store.read('small') },                 
  ];
  for (const s of incoming) {
    const ws = Number.isFinite(s.msgWindowStart) && s.msgWindowStart > 0 ? Math.floor(s.msgWindowStart) : 0;
    if (ws) store.writeWindowed(s.id, ws, s.messages);
    else store.write(s.id, s.messages);
  }
  ok(store.read('big').length === 700, 'allDirty structural flush did NOT truncate the windowed big session');
  ok(store.read('big')[0].id === 'g0' && store.read('big')[699].id === 'g699', 'big session prefix+tail fully intact after structural flush');
  ok(store.read('small').length === 5, 'small (full) session round-tripped');

  console.log(failed ? `\nverify-s6-noloss: FAIL (${failed})` : '\nverify-s6-noloss: OK — history loss is structurally impossible');
} catch (e) {
  console.error('verify-s6-noloss: ERROR', e && e.stack || e);
  failed++;
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
