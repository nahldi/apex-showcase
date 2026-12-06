                                                             
  
                                                                            
                                                                               
                                                                            
                                                    
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const transport = fs.readFileSync(join(root, 'electron', 'codexDynamicImageTransport.ts'), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

const tmp = mkdtempSync(join(tmpdir(), 'apex-openai-tool-images-'));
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
  production = await import(pathToFileURL(outfile).href);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const { isValidPayloadImageUrl, sanitizePayloadImageItems, splitCodexDynamicToolImageItems } = production;
assert(typeof isValidPayloadImageUrl === 'function', 'production validator export exists');
assert(typeof sanitizePayloadImageItems === 'function', 'production whole-item sanitizer export exists');
assert(typeof splitCodexDynamicToolImageItems === 'function', 'production dynamic response splitter export exists');

const GOOD_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const invalidFixtures = [
  [{ type: 'inputImage', imageUrl: '' }],
  [{ type: 'function_call_output', output: [{ type: 'input_image', image_url: 'iVBORw0KGgo' }] }],
  [{ type: 'tool_result', content: [{ type: 'image_url', image_url: 'C:\\path\\to.png' }] }],
  [{ type: 'function_call_output', output: [{ type: 'input_image', image_url: 'data:image/png;base64,AAA' }] }],
];

function imageValues(value, out = []) {
  if (Array.isArray(value)) {
    for (const item of value) imageValues(item, out);
    return out;
  }
  if (!value || typeof value !== 'object') return out;
  for (const [key, child] of Object.entries(value)) {
    if (key === 'imageUrl') out.push(child);
    if (key === 'image_url') {
      out.push(child && typeof child === 'object' && 'url' in child ? child.url : child);
    }
    imageValues(child, out);
  }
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

if (typeof sanitizePayloadImageItems === 'function') {
  for (const [index, fixture] of invalidFixtures.entries()) {
    const sanitized = sanitizePayloadImageItems(fixture);
    const surviving = imageValues(sanitized);
    assert(
      surviving.every((url) => isValidPayloadImageUrl(url)),
      `fixture ${index + 1} leaves no invalid image URL`,
    );
    assert(
      textValues(sanitized).includes('[image omitted: invalid url]'),
      `fixture ${index + 1} substitutes the inert omission note`,
    );
  }

  const validFixture = [
    { type: 'inputImage', imageUrl: GOOD_PNG },
    { type: 'function_call_output', output: [{ type: 'input_image', image_url: GOOD_PNG }] },
  ];
  const validSanitized = sanitizePayloadImageItems(validFixture);
  assert(
    JSON.stringify(validSanitized) === JSON.stringify(validFixture),
    'valid data image URLs survive byte-for-byte in both live shapes',
  );
  const dynamicProjection = splitCodexDynamicToolImageItems(validSanitized);
  assert(dynamicProjection.responseItems.every((item) => item.type === 'inputText')
    && imageValues(dynamicProjection.responseItems).length === 0,
  'valid images never remain nested in DynamicToolResponse');
  assert(dynamicProjection.turnImages.length === 1
    && dynamicProjection.turnImages[0].type === 'image'
    && dynamicProjection.turnImages[0].url === GOOD_PNG,
  'valid dynamic-tool image is deduped into top-level UserInput steer');
}

assert(
  /sanitizePayloadImageItems\(this\.codexDynamicToolContentItems\(result, active\)\)/.test(main),
  'Codex dynamic tool collector sanitizes complete contentItems before splitting',
);
const responseStart = main.indexOf('private codexDynamicToolResponse');
const responseEnd = main.indexOf('private codexDynamicToolContentItems', responseStart);
const responseMethod = main.slice(responseStart, responseEnd);
assert(/contentItems:\s*responseItems/.test(responseMethod) && !/inputImage|imageUrl/.test(responseMethod),
  'DynamicToolResponse is structurally text-only');
assert(/completeCodexDynamicToolDelivery\([\s\S]*persistSidecar:[\s\S]*sendResponse:[\s\S]*injectImages:/.test(main),
  'handler sends persisted text response before delegating image steer');
assert(/request\('turn\/steer', \{ threadId, expectedTurnId: turnId, input: images \}, 15_000\)/.test(transport),
  'dynamic images use top-level turn/steer with expectedTurnId');
assert(
  /if \(isValidPayloadImageUrl\(imageUrl\)\) contentItems\.push\(\{ type: 'inputImage', imageUrl \}\);/.test(main),
  'Codex dynamic tool image creation uses the shared strict validator',
);
assert(
  !/if \(im\?\.media_type && im\?\.data\)/.test(main)
    && /else contentItems\.push\(\{ type: 'inputText', text: '\[image omitted: invalid url\]' \}\);/.test(main),
  'empty or malformed sentinel image entries become the inert omission note',
);

if (failures) {
  console.error(`check-openai-tool-result-images: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-openai-tool-result-images: PASS');
