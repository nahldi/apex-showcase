import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-old-session-message-migration: FAIL - ${msg}`); process.exit(1); };

const store = read('src/stores/sessions.ts');

if (!/function normalizeStoredMessageBlocks\(m: Message\): boolean/.test(store)) {
  fail('sessions store must define a load-time block-content migration helper');
}
if (!/block\.type === 'thinking'/.test(store) || !/block\.type === 'redacted_thinking'/.test(store)) {
  fail('migration must preserve thinking and redacted_thinking blocks');
}
if (!/block\.type === 'tool_use'/.test(store) || !/toolCalls\.push\(\{[\s\S]*seq: text\.length/.test(store)) {
  fail('migration must convert old tool_use blocks into ToolCall rows with sequence anchors');
}
if (!/block\.type === 'tool_result'/.test(store) || !/toolById\.has\(id\)/.test(store)) {
  fail('migration must attach old tool_result blocks to matching ToolCall rows');
}
if (!/\(m as any\)\.content = text/.test(store)) {
  fail('migration must convert array message content back to a string');
}
if (!/normalizeStoredMessageBlocks\(m\)/.test(store) || !/dirty = true/.test(store)) {
  fail('load() must call the migration and persist repaired sessions');
}
if (!/sawThinking && !m\.streaming && m\.thinkingMs == null/.test(store)) {
  fail('migration must freeze old thinking durations instead of leaving a live timer');
}

console.log('check-old-session-message-migration: OK');
