                                                                            
                                                                                
                                                                                  
                                                                                
                                                                               
                                                                      
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error(`check-export-user-asks: FAIL - ${m}`); process.exit(1); };

const src = readFileSync(path.join(root, 'src/lib/export.ts'), 'utf8');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const types = readFileSync(path.join(root, 'src/types.ts'), 'utf8');

                           
if (!/export function collectUserAsks\(/.test(src)) fail('export.ts must export collectUserAsks');
if (!/for \(const e of s\.userMessageLog \|\| \[\]\) add\(/.test(src)) {
  fail('collectUserAsks must merge in the compacted-away asks from userMessageLog');
}
if (!/Every message the user sent/.test(src)) fail('sessionToMarkdown must lead with the user-asks index');
                                                                          
                                                                          
                                                                           
                                                                             
                   
if (!/recordContextCompactionBoundary\(s\.id, \{/.test(chat) || !/local transcript unchanged/.test(chat)) {
  fail('compaction must be projection-only: user asks stay verbatim in messages (userMessageLog remains the legacy carrier)');
}
if (!/userMessageLog\?: Array<\{ ts: number; content: string \}>/.test(types)) {
  fail('Session must declare userMessageLog');
}

                                             
const out = (await transform(src, { loader: 'ts', format: 'esm' })).code;
const dir = mkdtempSync(path.join(tmpdir(), 'apex-export-'));
const file = path.join(dir, 'export.mjs');
try {
writeFileSync(file, out);
const mod = await import(pathToFileURL(file).href);

const sess = {
  title: 'T', model: 'gpt-5.5', effort: 'high', permissionMode: 'bypassPermissions',
  createdAt: 0, lastActivityAt: 4,
  userMessageLog: [{ ts: 1, content: 'compacted ask A' }],
  messages: [
    { id: 'a', role: 'user', ts: 2, content: 'live ask B' },
    { id: 'b', role: 'assistant', ts: 3, content: 'an assistant reply' },
    { id: 'c', role: 'user', ts: 1, content: 'compacted ask A' },                               
  ],
};
const asks = mod.collectUserAsks(sess);
if (asks.length !== 2) fail(`collectUserAsks should merge+dedup to 2 user asks, got ${asks.length}`);
if (asks[0].content !== 'compacted ask A' || asks[1].content !== 'live ask B') {
  fail('asks must be ordered by ts (compacted A then live B) with the assistant turn excluded');
}
const md = mod.sessionToMarkdown(sess);
if (!/## 📋 Every message the user sent \(2\)/.test(md)) fail('the export must show the user-ask index with its count');
if (!/compacted ask A/.test(md) || !/live ask B/.test(md)) fail('the index must contain every ask verbatim');
const indexSection = md.split('---').find((seg) => /Every message the user sent/.test(seg)) || '';
if (/an assistant reply/.test(indexSection)) fail('the index must list ONLY user messages, not assistant turns');

console.log('check-export-user-asks: OK');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
