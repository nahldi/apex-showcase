                                                   
                                                                                      
                                                                                       
                                                                               
                                                                                  
                                                                           
                                                                           
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-wal-replay-'));
let fails = 0;
const ok = (c, m) => { if (c) console.log('  ok: ' + m); else { fails++; console.error('  FAIL: ' + m); } };

try {
  const outJs = path.join(tmp, 'sessionStore.mjs');
  execFileSync('npx', ['esbuild', path.join(root, 'electron/sessionStore.ts'), '--bundle', '--format=esm', '--platform=node', `--outfile=${outJs}`], { stdio: 'pipe', shell: process.platform === 'win32' });
  const { SessionMessageStore } = await import('file://' + outJs.replace(/\\/g, '/'));

  const userData = path.join(tmp, 'userData');
  const sessionsDir = path.join(userData, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });

                                                                               
  const id = 'walonly1';
  const msgs = [
    { id: 'm0', role: 'user', content: 'first message — crash-window survivor', ts: 1 },
    { id: 'm1', role: 'assistant', content: 'second, with unicode 🚀 and\nnewline', ts: 2 },
    { id: 'm2', role: 'user', content: 'third', ts: 3 },
  ];
  fs.writeFileSync(
    path.join(sessionsDir, id + '.jsonl.wal'),
    msgs.map((m, i) => JSON.stringify({ i, m })).join('\n') + '\n',
  );
  ok(!fs.existsSync(path.join(sessionsDir, id + '.jsonl')), 'precondition: no main .jsonl exists');

  const store = new SessionMessageStore(userData);
  const got = store.read(id);
  ok(Array.isArray(got) && got.length === 3, `read() recovered 3 messages from a WAL-only session (got ${got.length})`);
  ok(JSON.stringify(got) === JSON.stringify(msgs), 'recovered messages are byte-identical, in order 0,1,2');

                                                                                 
                                                                           
  const walPath = path.join(sessionsDir, id + '.jsonl.wal');
  const walBefore = fs.readFileSync(walPath);
  const incoming = [];
  let attemptedEmptyWrite = false;
  if (!(incoming.length === 0 && store.byteSize(id) > 0)) {
    attemptedEmptyWrite = true;
    store.write(id, incoming);
  }
  ok(store.byteSize(id) >= walBefore.length, 'WAL-only session reports non-zero durable bytes to the empty-write guard');
  ok(!attemptedEmptyWrite, 'empty store:set guard skips a WAL-only session');
  ok(!fs.existsSync(path.join(sessionsDir, id + '.jsonl')), 'guarded empty write did not create an empty main JSONL');
  ok(Buffer.compare(fs.readFileSync(walPath), walBefore) === 0, 'guarded empty write did not retire or alter the live WAL');
  ok(JSON.stringify(store.read(id)) === JSON.stringify(msgs), 'WAL-only messages remain recoverable after the guarded empty write');

                                                                        
  const id2 = 'walonly2';
  fs.writeFileSync(path.join(sessionsDir, id2 + '.jsonl'), '');
  fs.writeFileSync(path.join(sessionsDir, id2 + '.jsonl.wal'), JSON.stringify({ i: 0, m: { id: 'x0', role: 'user', content: 'only', ts: 9 } }) + '\n');
  const got2 = new SessionMessageStore(userData).read(id2);
  ok(got2.length === 1 && got2[0].id === 'x0', 'empty main file + WAL: replayed from index 0');

                                                                          
  const got3 = new SessionMessageStore(userData).read('nosuchsession');
  ok(Array.isArray(got3) && got3.length === 0, 'missing session with no WAL still returns []');

                                                                                         
  const id4 = 'walgap';
  fs.writeFileSync(path.join(sessionsDir, id4 + '.jsonl.wal'), JSON.stringify({ i: 5, m: { id: 'g5' } }) + '\n');
  const got4 = new SessionMessageStore(userData).read(id4);
  ok(got4.length === 0, 'non-contiguous WAL (starts at 5, main missing) folds nothing — no sparse fabrication');
} catch (e) {
  fails++;
  console.error('  FAIL: crash-sim threw: ' + (e instanceof Error ? e.message : String(e)));
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (fails) { console.error(`\ncheck:wal-replay FAILED (${fails})`); process.exit(1); }
console.log('check:wal-replay OK — WAL-only session recovered on read');
