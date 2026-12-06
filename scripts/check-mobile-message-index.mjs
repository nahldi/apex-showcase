                                         
                                                                                
                                                                            
                                                    
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appPath = path.join(root, 'mobile-portal', 'web', 'app.js');
const app = readFileSync(appPath, 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function extractNamedFunction(source, name) {
  const marker = `function ${name}(`;
  const start = source.indexOf(marker);
  if (start < 0) throw new Error(`missing ${name}`);
  const bodyStart = source.indexOf('{', start + marker.length);
  if (bodyStart < 0) throw new Error(`missing body for ${name}`);
  let depth = 0;
  let quote = null;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = bodyStart; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      if (ch === '*' && next === '/') { blockComment = false; i++; }
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i++; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated ${name}`);
}

                                                                             
const factorySource = extractNamedFunction(app, 'createAssistantMessageIndex');
const createAssistantMessageIndex = Function(
  `'use strict'; ${factorySource}; return createAssistantMessageIndex;`,
)();

const index = createAssistantMessageIndex();
const large = [];
for (let i = 0; i < 20_000; i++) {
  large.push(i % 3 === 0
    ? { id: `user-${i}`, role: 'user', content: '' }
    : { id: `assistant-${i}`, role: 'assistant', content: '' });
}
const target = large[19_999];
assert.equal(target.role, 'assistant');
index.rebuild(large);
                                                                                
                                                                                 
const originalFind = Array.prototype.find;
Array.prototype.find = function forbiddenTranscriptScan() {
  throw new Error('assistant lookup scanned an array');
};
try {
  for (let i = 0; i < 50_000; i++) {
    assert.strictEqual(index.get(target.id), target);
  }
} finally {
  Array.prototype.find = originalFind;
}

                                                                               
                                                        
const first = { id: 'duplicate', role: 'assistant' };
const user = { id: 'duplicate', role: 'user' };
const second = { id: 'duplicate', role: 'assistant' };
index.rebuild([first, user, second]);
assert.strictEqual(index.get('duplicate'), first);
index.remove(first);
assert.strictEqual(index.get('duplicate'), second);
index.remove(second);
assert.equal(index.get('duplicate'), null);

                                                                            
const staleSnapshot = { id: 'snapshot-a', role: 'assistant' };
const liveSnapshot = { id: 'snapshot-a', role: 'assistant' };
index.rebuild([staleSnapshot]);
index.rebuild([liveSnapshot]);
assert.strictEqual(index.get('snapshot-a'), liveSnapshot);
assert.notStrictEqual(index.get('snapshot-a'), staleSnapshot);
index.rebuild([]);
assert.equal(index.get('snapshot-a'), null);

                                                                            
                                                                             
const canonical = { id: 'canonical', role: 'assistant' };
const provisional = { id: 'local', role: 'assistant', _provisional: true };
index.rebuild([canonical]);
index.append(provisional);
assert.strictEqual(index.get('local'), provisional);
const previousId = provisional.id;
provisional.id = 'canonical';
index.rekey(provisional, previousId);
assert.equal(index.get('local'), null);
assert.strictEqual(index.get('canonical'), canonical);
index.remove(canonical);
assert.strictEqual(index.get('canonical'), provisional);

                                                                                 
const mutated = { id: 'old-id', role: 'assistant' };
index.rebuild([mutated]);
mutated.id = 'new-id';
assert.equal(index.get('old-id'), null);

                                                                          
                                                                            
                                                                 
need((app.match(/\bstate\.messages\s*=/g) || []).length === 1,
  'all transcript replacements/clears must use replaceMessages');
need((app.match(/\bstate\.messages\.push\s*\(/g) || []).length === 1,
  'all transcript appends must use appendMessage');
need((app.match(/\bstate\.messages\.splice\s*\(/g) || []).length === 1,
  'all transcript deletions must use removeMessageAt or replaceMessages');
need(/replaceMessages\(reconcileHistory\(/.test(app),
  'history reconciliation must rebuild the assistant index');
need(/replaceMessages\(markSnapshotSettledForSeed\(/.test(app),
  'partial history seed must rebuild the assistant index');
need(/replaceMessages\(pick\.slice\(\)\)/.test(app),
  'open/reconnect cache restore must rebuild the assistant index');
need(/removeMessageAt\(idx\)/.test(app),
  'optimistic-message rollback must detach the removed object from the index');
need(/rekeyAssistantMessage\(tail, f\.msgId\)/.test(app),
  'provisional assistant id adoption must rekey the index');

const applyDeltaStart = app.indexOf('function applyDelta(f)');
const applyDeltaEnd = app.indexOf('\nfunction markTurnFinalized', applyDeltaStart);
const applyDelta = app.slice(applyDeltaStart, applyDeltaEnd > applyDeltaStart ? applyDeltaEnd : undefined);
need(applyDeltaStart >= 0, 'applyDelta must exist');
need(/assistantMessageById\(f\.msgId\)/.test(applyDelta),
  'applyDelta must route assistant ids through the O(1) index');
need(!/state\.messages\.find\([^;\n]*role\s*===\s*['"]assistant['"]/.test(app),
  'assistant-id routing must not regress to Array.find');

if (failures.length) {
  console.error('check-mobile-message-index: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-mobile-message-index: OK');
