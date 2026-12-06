                                                                           
                                                                             
                                                            
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const types = fs.readFileSync(join(root, 'src', 'types.ts'), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(fs.readFileSync(join(root, 'package.json'), 'utf8'));
let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'apex-codex-image-sanitize-'));
let production;
try {
  const outfile = join(tmp, 'payloadImage.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'payloadImage.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  production = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const { isValidPayloadImageUrl, sanitizePayloadImageItems } = production;
const GOOD_DATA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const GOOD_HTTP = 'https://image.tmdb.org/t/p/w500/poster.jpg';
const invalidUrls = [
  '',
  '  \n',
  '/t/p/w500/poster.jpg',
  'file:///C:/poster.jpg',
  'blob:unresolved-poster',
  'ref:tool-image-7',
  'data:image/png;base64,AAAA\nBBBB',
];

                                                                                
                                                                               
const replayedHistory = [{
  type: 'function_call_output',
  call_id: 'call_poisoned_history',
  output: [
    { type: 'input_text', text: 'poster lookup result' },
    ...invalidUrls.map((image_url) => ({ type: 'input_image', image_url })),
    { type: 'input_image', image_url: GOOD_DATA },
  ],
}];
const currentTurnOutputs = [
  { type: 'tool_result', content: [{ type: 'image_url', image_url: { url: 'blob:stale' } }] },
  { type: 'inputImage', imageUrl: 'file:///C:/new-output.png' },
  { type: 'image', url: GOOD_HTTP, detail: 'high' },
];
const poisonedInput = [...replayedHistory, ...currentTurnOutputs];

function imageValues(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) imageValues(item, out);
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  if (Object.hasOwn(value, 'imageUrl')) out.push(value.imageUrl);
  if (Object.hasOwn(value, 'image_url')) {
    const imageUrl = value.image_url;
    out.push(imageUrl && typeof imageUrl === 'object' ? imageUrl.url : imageUrl);
  }
  if (/^(?:input_?image|image)$/i.test(String(value.type || '')) && Object.hasOwn(value, 'url')) out.push(value.url);
  for (const child of Object.values(value)) imageValues(child, out);
  return out;
}

function textValues(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) textValues(item, out);
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  if (typeof value.text === 'string') out.push(value.text);
  for (const child of Object.values(value)) textValues(child, out);
  return out;
}

const beforeInvalid = imageValues(poisonedInput).filter((url) => !isValidPayloadImageUrl(url));
const healed = sanitizePayloadImageItems(poisonedInput);
const afterInvalid = imageValues(healed).filter((url) => !isValidPayloadImageUrl(url));
const healedText = textValues(healed);
console.log(`poisoned-history before.invalid=${beforeInvalid.length} after.invalid=${afterInvalid.length}`);
assert(beforeInvalid.length === 9, `fixture must contain nine invalid image URLs (got ${beforeInvalid.length})`);
assert(afterInvalid.length === 0, `healed payload must contain zero invalid image URLs (got ${afterInvalid.length})`);
assert(healedText.filter((text) => text === '[image omitted: invalid url]').length === 9,
  'every invalid image becomes the exact inert omission note');
assert(imageValues(healed).includes(GOOD_DATA) && imageValues(healed).includes(GOOD_HTTP),
  'valid data and https images survive unchanged');

                                                                           
                                                                                
                                                  
const runChatTurn = main.slice(main.indexOf('private async runChatTurn'), main.indexOf('private shutdown'));
const assembledInputStart = runChatTurn.indexOf('const assembledTurnInput = [');
const turnInputStart = runChatTurn.indexOf('const turnInput = (payload.codexImageQuarantine', assembledInputStart);
const turnRequestStart = runChatTurn.indexOf("const turn = await this.request('turn/start'", turnInputStart);
const turnRequestEnd = runChatTurn.indexOf('active.turnId =', turnRequestStart);
const turnInputSetup = runChatTurn.slice(assembledInputStart, turnRequestStart);
const turnRequest = runChatTurn.slice(turnRequestStart, turnRequestEnd);
assert(/const fabricView = await prepareContextFabricTurn\([\s\S]{0,240}threadLease\.startedNew,\s*threadId,\s*\);/.test(runChatTurn),
  'new Codex provider threads force-replay full Fabric truth');
assert(
  assembledInputStart >= 0
    && turnInputStart > assembledInputStart
    && turnRequestStart > turnInputStart
    && turnInputSetup.includes('this.inputForPayload(payload, { includeHistory: threadLease.startedNew && !fabricView.available })')
    && turnInputSetup.includes('quarantinePayloadImageItems(assembledTurnInput)')
    && turnInputSetup.includes('sanitizePayloadImageItems(assembledTurnInput)')
    && !turnInputSetup.includes('fabricView.block')
    && /input:\s*turnInput,/.test(turnRequest)
    && /additionalContext:[\s\S]{0,180}'apex\.context_fabric': \{ value: fabricView\.block, kind: 'application' \}/.test(turnRequest),
  'turn/start sanitizes assembled user input while Fabric stays in application context',
);
const inputForPayload = main.slice(
  main.indexOf('private inputForPayload(payload: ChatPayload'),
  main.indexOf('private lastUserText', main.indexOf('private inputForPayload(payload: ChatPayload')),
);
const replayedHistoryAt = inputForPayload.indexOf('inputs.push(...history)');
const currentAttachmentsAt = inputForPayload.indexOf('const attachments =', replayedHistoryAt);
assert(replayedHistoryAt >= 0 && currentAttachmentsAt > replayedHistoryAt,
  'inputForPayload assembles replayed history before current-turn inputs');
assert(/sanitizePayloadImageItems\(this\.codexDynamicToolContentItems\(result, active\)\)/.test(main),
  'new dynamic-tool outputs use the same production sanitizer at their app-server boundary');

                                                                         
                                                                               
                                                                              
assert(/const CODEX_INPUT_SANITIZE_EPOCH = 2;/.test(main), 'Codex input sanitizer epoch 2 exists');
assert(/replaceForInputSanitizeEpoch = !!threadId[\s\S]{0,180}inputSanitizeEpoch/.test(main),
  'pre-sanitizer Codex threads are detected for transparent rollover');
const ensureThread = main.slice(main.indexOf('private async ensureThread'), main.indexOf('private codexThreadMissesLocalProviderTurns'));
assert(
  /if \([^)]*replaceForInputSanitizeEpoch[^)]*\) \{[\s\S]{0,500}\} else if \(threadId/.test(ensureThread)
    && /replaceForInputSanitizeEpoch \|\| replaceForHostBehaviorEpoch \|\| replaceForActiveSkills \|\| replaceForRewind/.test(ensureThread)
    && /parentCodexThreadId: threadId/.test(ensureThread)
    && /startedNew: true/.test(ensureThread),
  'sanitizer-epoch mismatch skips resume, links the parent, and reaches the fresh-thread path',
);
assert(/inputSanitizeEpoch: CODEX_INPUT_SANITIZE_EPOCH/.test(main),
  'successful provider state persists the sanitizer epoch');
assert(/inputSanitizeEpoch\?: number;/.test(main) && /inputSanitizeEpoch\?: number;/.test(types),
  'sanitizer epoch is typed in main and renderer provider state');

                                                               
const callClaudeStream = main.slice(main.indexOf('async function callClaudeStream('));
assert(/const codexPayload = provider === 'openai' \? \{ \.\.\.enrichedCodexPayload\(payload\), persistThread: true \} : payload;/.test(callClaudeStream),
  'non-OpenAI providers retain the original payload identity');
assert(!/sanitizePayloadImageItems/.test(callClaudeStream), 'Claude/Anthropic composition never calls the Codex image sanitizer');

assert(pkg.scripts?.['check:codex-image-url-sanitize'] === 'node scripts/check-codex-image-url-sanitize.mjs',
  'package.json registers check:codex-image-url-sanitize');

if (failures) {
  console.error(`check-codex-image-url-sanitize: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-codex-image-url-sanitize: PASS');
