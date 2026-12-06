                                                                                      
                                                                                       
                                                                                         
                                                                                      
                                        
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-s5-rt-'));
const outJs = path.join(tmp, 'sessionStore.mjs');
                                             
execFileSync('npx', ['esbuild', path.join(root, 'electron/sessionStore.ts'), '--bundle', '--format=esm', '--platform=node', `--outfile=${outJs}`], { stdio: 'pipe', shell: process.platform === 'win32' });
const { splitStore, hydrateStore, SessionMessageStore } = await import('file://' + outJs.replace(/\\/g, '/'));

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('  FAIL: ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + (JSON.stringify(a) === JSON.stringify(b) ? '' : `\n    a=${JSON.stringify(a)?.slice(0, 300)}\n    b=${JSON.stringify(b)?.slice(0, 300)}`));

                                                                                 
                                                                                   
const store = {
  activeId: 's2',
  sessionGroups: [{ id: 'g1', name: 'Work', sessionIds: ['s1'] }],
  sessions: [
    { id: 's1', title: 'Alpha', model: 'claude-opus-4-8', workspaceDir: 'C:/x', isArchived: false, updatedAt: 100,
      messages: [
        { id: 'm1', role: 'user', content: 'hello\nmulti\nline', ts: 1 },
        { id: 'm2', role: 'assistant', content: 'reply with 日本語 + emoji 🚀', thinking: 'reasoning…', thinkingMs: 1200, ts: 2,
          toolCalls: [{ id: 'tc1', name: 'bash', input: { cmd: 'ls' }, result: 'a\nb' }] },
        { id: 'm3', role: 'user', content: 'with attachment', ts: 3,
          attachments: [{ type: 'image', name: 'x.png', blobId: 'a'.repeat(64) }] },
      ] },
    { id: 's2', title: 'Beta', model: 'gpt-5.5', workspaceDir: 'C:/y', updatedAt: 200, messages: [] },         
    { id: 's3', title: 'Gamma', updatedAt: 300,
      messages: Array.from({ length: 500 }, (_, i) => ({ id: 'g' + i, role: i % 2 ? 'assistant' : 'user', content: 'msg ' + i, ts: i })) },
  ],
};

console.log('[1] pure split/hydrate round-trip is identity');
const { index, messagesById } = splitStore(store);
ok(index.sessions.every((s) => !('messages' in s)), 'index sessions carry NO messages');
ok(index.activeId === 's2' && Array.isArray(index.sessionGroups), 'index preserves top-level keys');
eq(messagesById.get('s1').length, 3, 's1 has 3 messages split out');
eq(messagesById.get('s2'), [], 's2 empty messages preserved');
eq(messagesById.get('s3').length, 500, 's3 has 500 messages');
const rehydrated = hydrateStore(index, (id) => messagesById.get(id) || []);
eq(rehydrated, store, 'hydrate(split(store)) === store (byte-identical, order + content + unicode)');

console.log('[2] disk write/read round-trip per session');
const sms = new SessionMessageStore(tmp);
for (const [id, msgs] of messagesById) sms.write(id, msgs);
ok(sms.has('s1') && sms.has('s2') && sms.has('s3'), 'all session files written (incl. empty s2)');
eq(sms.read('s1'), store.sessions[0].messages, 's1 disk read == original messages');
eq(sms.read('s2'), [], 's2 empty read == []');
eq(sms.read('s3'), store.sessions[2].messages, 's3 500-message disk read == original (order preserved)');
eq(sms.read('missing'), [], 'missing session reads []');
eq(new Set(sms.listIds()), new Set(['s1', 's2', 's3']), 'listIds enumerates all on-disk sessions');

console.log('[3] full store round-trip through disk (the store:get / store:set path)');
const diskHydrated = hydrateStore(index, (id) => sms.read(id));
eq(diskHydrated, store, 'hydrate-from-disk(split(store)) === store');

console.log('[4] delete + prune');
sms.remove('s2');
ok(!sms.has('s2'), 's2 removed');
const pruned = sms.prune(new Set(['s1']));                     
ok(pruned === 1 && !sms.has('s3') && sms.has('s1'), 'prune removed the 1 non-live session file, kept live');

console.log('[5] torn trailing line tolerance (simulated crash mid-write)');
const f = path.join(tmp, 'sessions', 'torn.jsonl');
fs.writeFileSync(f, JSON.stringify({ id: 'a', content: 'ok' }) + '\n' + '{"id":"b","content":"tor');                       
const tr = sms.read('torn');
eq(tr.length, 1, 'torn trailing line dropped, prior message kept');
eq(tr[0].content, 'ok', 'kept the intact message');

console.log('[6] path-traversal id is refused (no write/read outside dir)');
sms.write('../evil', [{ x: 1 }]);
ok(!fs.existsSync(path.join(tmp, 'evil.jsonl')) && !fs.existsSync(path.join(path.dirname(tmp), 'evil.jsonl')), 'traversal id refused');
eq(sms.read('../evil'), [], 'traversal id reads []');

console.log('[7] hydrate KEEPS inline messages (migration-abort / pre-migration / privacy-off safety)');
                                                                                 
                                                              
const inlineIdx = { sessions: [{ id: 'inl', title: 'Inline', messages: [{ id: 'z', content: 'INLINE-TRUTH' }] }] };
const h = hydrateStore(inlineIdx, () => []);                                       
eq(h.sessions[0].messages, [{ id: 'z', content: 'INLINE-TRUTH' }], 'inline messages preserved when JSONL read is empty');
                                                                  
const splitIdx = { sessions: [{ id: 'spl', title: 'Split' }] };
const h2 = hydrateStore(splitIdx, (id) => id === 'spl' ? [{ id: 'q', content: 'FROM-DISK' }] : []);
eq(h2.sessions[0].messages, [{ id: 'q', content: 'FROM-DISK' }], 'index-only session hydrates from disk');

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
if (fails) { console.error(`\nS5 round-trip: ${fails} FAILURE(S)`); process.exit(1); }
console.log('\nS5 round-trip: ALL PASS — split/hydrate is lossless, disk is exact, crash-safe, traversal-guarded');
