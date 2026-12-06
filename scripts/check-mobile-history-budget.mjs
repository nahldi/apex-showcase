import fs from 'node:fs';
import ts from 'typescript';

const fail = (message) => { throw new Error(message); };
const app = fs.readFileSync('src/App.tsx', 'utf8').replace(/\r\n/g, '\n');
const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const source = fs.readFileSync('src/lib/mobileHistoryBudget.ts', 'utf8').replace(/\r\n/g, '\n');

if (!app.includes('trimMobileHistoryToByteBudget(built, FRAME_BUDGET)')) {
  fail('App history builder is not using incremental UTF-8 budget accounting');
}
if (!main.includes('trimMobileHistoryToByteBudget(built, FRAME_BUDGET)')) {
  fail('main-process history fallback is not using incremental UTF-8 budget accounting');
}
if (!app.includes('const historyMessages = full ? allMsgs : allMsgs.slice(-200)')) {
  fail('full chunk-capable mobile history is still unconditionally limited to 200 messages');
}
if (!main.includes('const historyMessages = full ? allStoreMsgs : allStoreMsgs.slice(-200)')) {
  fail('main-process fallback still limits full chunk-capable history to 200 messages');
}
if (/const sizeOf = \(\)[\s\S]{0,200}?JSON\.stringify\(built\)/.test(app)) {
  fail('quadratic whole-array history re-encoding returned');
}

const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const budget = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const wireBytes = (value) => Buffer.byteLength(JSON.stringify(value), 'utf8');

                                                                            
                                                              
{
  const messages = Array.from({ length: 4_000 }, (_, index) => ({
    id: `m-${index}`,
    role: index % 2 ? 'assistant' : 'user',
    content: `${index}:` + '四🙂"\\\n'.repeat(80),
    thinking: 'reason🙂'.repeat(120),
    attachments: index % 5 === 0 ? [{ name: `a-${index}`, dataUrl: 'data:x;base64,' + 'A'.repeat(900) }] : [],
    toolCalls: [{ name: 'read', summary: 'ok', done: true }],
    ts: index,
  }));
  const newestId = messages.at(-1).id;
  const originalStringify = JSON.stringify;
  let fullArrayEncodes = 0;
  let stringifyCalls = 0;
  JSON.stringify = function patched(value, ...args) {
    stringifyCalls++;
    if (value === messages) fullArrayEncodes++;
    return originalStringify.call(this, value, ...args);
  };
  let result;
  try {
    result = budget.trimMobileHistoryToByteBudget(messages, 700 * 1024);
  } finally {
    JSON.stringify = originalStringify;
  }
  const actual = wireBytes(messages);
  if (result.byteLength !== actual) fail(`reported ${result.byteLength} bytes, actual wire size ${actual}`);
  if (actual > 700 * 1024) fail(`large history escaped the frame cap: ${actual}`);
  if (messages.at(-1)?.id !== newestId) fail('oldest-first trimming dropped the newest turn');
  if (!result.dropped || messages.length >= 4_000) fail('oversized large history was not trimmed');
  if (fullArrayEncodes !== 0) fail(`trimmer re-encoded the whole growing array ${fullArrayEncodes} times`);
  if (stringifyCalls > 12_500) fail(`per-item accounting exceeded a linear serialization bound: ${stringifyCalls}`);
}

                                                                                
{
  const messages = [{
    id: 'newest',
    role: 'assistant',
    content: '🙂\\"\n'.repeat(300_000),
    thinking: 'x'.repeat(300_000),
    attachments: [{ dataUrl: 'data:x;base64,' + 'A'.repeat(900_000) }],
    toolCalls: Array.from({ length: 10_000 }, (_, i) => ({ name: `tool-${i}`, summary: 'z'.repeat(100) })),
  }];
  const result = budget.trimMobileHistoryToByteBudget(messages, 700 * 1024);
  const actual = wireBytes(messages);
  if (messages.length !== 1 || messages[0].id !== 'newest') fail('pathological newest turn was dropped instead of compacted');
  if (actual > 700 * 1024 || result.byteLength !== actual) fail(`single-turn hard cap failed: ${result.byteLength}/${actual}`);
}

console.log('mobile history byte budget OK');
