import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createRequire } from 'node:module';
import ts from 'typescript';

const root = process.cwd();
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const desktop = read('electron', 'mobilePortal.ts');
const helper = read('electron', 'mobileHistoryFragments.ts');
const main = read('electron', 'main.ts');
const renderer = read('src', 'App.tsx');
const phone = read('mobile-portal', 'web', 'app.js');

function loadChunk(source) {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const require = createRequire(import.meta.url);
  new Function('exports', 'module', 'require', '__filename', '__dirname', js)(
    module.exports,
    module,
    require,
    'mobileHistoryFragments.ts',
    root,
  );
  return module.exports.chunkMobileHistoryMessages;
}

function extractPhoneReassembler(source) {
  const marker = 'function reassembleHistoryMessageFragments(records)';
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, 'phone reassembler exists');
  const open = source.indexOf('{', start + marker.length);
  assert.notEqual(open, -1, 'phone reassembler body exists');
  let depth = 0;
  let end = -1;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  assert.notEqual(end, -1, 'phone reassembler has a balanced bounded source range');
  return new Function(`return (${source.slice(start, end)})`)();
}

function contractFailures(sources) {
  const failures = [];
  const must = (source, pattern, label) => { if (!pattern.test(source)) failures.push(label); };
  must(sources.desktop, /historyMessageFragmenting:\s*true/, 'desktop advertises message fragmentation');
  must(sources.desktop, /session\.field\.result/, 'desktop replies to a session-field request');
  must(sources.main, /portalRendererRequest\('setSessionField'/, 'main waits for renderer receipt');
  must(sources.renderer, /kind === 'setSessionField'/, 'renderer owns the field mutation');
  must(sources.renderer, /const persisted = await forcePersistNow\(field === 'delete' \? undefined : sid\)/, 'renderer acknowledges only after persistence');
  must(sources.phone, /reassembleHistoryMessageFragments\(\[\]\.concat\(\.\.\.buf\.parts\)\)/, 'phone reassembles before apply');
  must(sources.phone, /SESSION_FIELD_WIRE = \{[\s\S]{0,220}?fast: \['session\.setFast', 'fast'\]/, 'phone maps Claude Fast to the authoritative fast field');
  must(sources.phone, /ackTypes:\s*\['session\.field\.result'\]/, 'phone waits for authoritative field receipt');
  must(sources.phone, /settleLegacySessionFieldUpdate/, 'phone supports adjacent-version desktop receipts');
  return failures;
}

const failures = contractFailures({ desktop, helper, main, renderer, phone });
assert.deepEqual(failures, [], failures.join('\n'));

const huge = {
  id: 'huge-1',
  role: 'assistant',
  content: 'λ'.repeat(700_000),
  thinking: 'kept',
  toolCalls: [{ name: 'test', summary: 'exact' }],
  ts: 123,
};
const normal = { id: 'small-2', role: 'user', content: 'after', ts: 124 };
const chunk = loadChunk(helper);
const chunks = chunk([huge, normal]);
assert.ok(chunks.length > 2, 'one >1MiB message is split across several chunks');
for (const records of chunks) {
  const bytes = Buffer.byteLength(JSON.stringify({ v: 1, t: 'history.chunk', messages: records }), 'utf8');
  assert.ok(bytes < 990 * 1024, `chunk stays below relay ceiling (${bytes})`);
}
const reassemble = extractPhoneReassembler(phone);
const roundTrip = reassemble(chunks.flat());
assert.deepEqual(roundTrip, [huge, normal], 'desktop fragments + phone reassembler preserve the exact message');

const hostileCases = [
  [
    {
      id: 'unicode-hostile',
      role: 'assistant',
      content: '四🙂e\u0301\\\"\u0000\r\n'.repeat(90_000),
      thinking: '🧠\\/\\"'.repeat(40_000),
      toolCalls: [{ name: 'hostile', summary: '</script>\\u2028', done: true }],
      ts: 200,
    },
    { id: 'unicode-tail', role: 'user', content: 'tail survives', ts: 201 },
  ],
  [
    {
      id: 'escape-hostile',
      role: 'assistant',
      content: ('\\\\\\\"\n\r\t</script><!--🙂四').repeat(110_000),
      attachments: [{ name: 'meta-only', mime: 'application/json', note: '\u0000\u2028\u2029' }],
      ts: 300,
    },
    { id: 'escape-tail', role: 'user', content: 'exact final row', ts: 301 },
  ],
];
for (const [index, records] of hostileCases.entries()) {
  const hostileChunks = chunk(records);
  for (const framed of hostileChunks) {
    const bytes = Buffer.byteLength(JSON.stringify({ v: 1, t: 'history.chunk', messages: framed }), 'utf8');
    assert.ok(bytes < 990 * 1024, `hostile case ${index + 1} stays below relay ceiling (${bytes})`);
  }
  assert.deepEqual(reassemble(hostileChunks.flat()), records,
    `hostile case ${index + 1} survives exact UTF-8/base64 round-trip`);
}

let mutations = 0;
const teeth = [
  {
    name: 'desktop stops fragmenting a huge record',
    run() {
      const mutant = helper.replace(
        'if (jsonBytes(message) <= HISTORY_CHUNK_BUDGET - 8_192)',
        'if (true)',
      );
      const mutantChunks = loadChunk(mutant)([huge, normal]);
      return mutantChunks.some((records) =>
        Buffer.byteLength(JSON.stringify({ v: 1, t: 'history.chunk', messages: records }), 'utf8') >= 990 * 1024);
    },
  },
  {
    name: 'phone applies raw fragments',
    run() {
      const mutant = phone.replace(
        'reassembleHistoryMessageFragments([].concat(...buf.parts))',
        '[].concat(...buf.parts)',
      );
      return contractFailures({ desktop, helper, main, renderer, phone: mutant }).length > 0;
    },
  },
  {
    name: 'desktop omits the field result',
    run() {
      const mutant = desktop.replace(/session\.field\.result/g, 'session.field.missing');
      return contractFailures({ desktop: mutant, helper, main, renderer, phone }).length > 0;
    },
  },
  {
    name: 'main fire-and-forgets the field write',
    run() {
      const mutant = main.replace("portalRendererRequest('setSessionField'", "voidRendererRequest('setSessionField'");
      return contractFailures({ desktop, helper, main: mutant, renderer, phone }).length > 0;
    },
  },
  {
    name: 'renderer skips the durable barrier',
    run() {
      const mutant = renderer.replace("const persisted = await forcePersistNow(field === 'delete' ? undefined : sid);", "const persisted = true;");
      return contractFailures({ desktop, helper, main, renderer: mutant, phone }).length > 0;
    },
  },
  {
    name: 'phone stops waiting for the receipt',
    run() {
      const mutant = phone.replace("ackTypes: ['session.field.result']", 'ackTypes: []');
      return contractFailures({ desktop, helper, main, renderer, phone: mutant }).length > 0;
    },
  },
];
for (const tooth of teeth) {
  assert.equal(tooth.run(), true, `mutation survived: ${tooth.name}`);
  mutations++;
}

console.log(`check-mobile-ack-chunking OK (>1MiB exact round-trip, ${chunks.length} chunks, ${mutations}/${teeth.length} mutations bitten)`);
