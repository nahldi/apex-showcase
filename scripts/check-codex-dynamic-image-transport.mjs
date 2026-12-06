                                                                        
                                                                         
                                                                              
                                                                                
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => fs.readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const payloadSource = read('electron/payloadImage.ts');
const transportSource = read('electron/codexDynamicImageTransport.ts');
const pkg = JSON.parse(read('package.json'));
let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

async function importProduction(entry, name) {
  const tmp = mkdtempSync(join(tmpdir(), `apex-${name}-`));
  try {
    const outfile = join(tmp, `${name}.mjs`);
    await build({
      entryPoints: [join(root, entry)],
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const payload = await importProduction('electron/payloadImage.ts', 'payload-image');
const transport = await importProduction('electron/codexDynamicImageTransport.ts', 'codex-image-transport');
const {
  CODEX_DYNAMIC_TOOL_IMAGE_LIMITS,
  quarantinePayloadImageItems,
  splitCodexDynamicToolImageItems,
} = payload;
const { completeCodexDynamicToolDelivery, sendCodexTurnImageSteer } = transport;

assert(typeof splitCodexDynamicToolImageItems === 'function', 'production splitter export exists');
assert(typeof quarantinePayloadImageItems === 'function', 'production quarantine export exists');
assert(typeof completeCodexDynamicToolDelivery === 'function', 'production completion sequencer export exists');
assert(typeof sendCodexTurnImageSteer === 'function', 'production turn/steer requester export exists');
assert(JSON.stringify(CODEX_DYNAMIC_TOOL_IMAGE_LIMITS) === JSON.stringify({
  maxImages: 6,
  maxImageChars: 4_000_000,
  maxTotalChars: 8_000_000,
  maxImageBytes: 3_000_000,
  maxTotalBytes: 6_000_000,
}), 'transport exports strict count, per-image, and total char/decoded-byte caps');

                                                                             
                                                        
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const baseItems = [
  { type: 'inputText', text: 'screenshot saved: C:\\tmp\\shot.jpg' },
  { type: 'inputImage', imageUrl: JPEG },
  { type: 'inputImage', imageUrl: JPEG },
  { type: 'inputImage', imageUrl: PNG },
];
const delivery = splitCodexDynamicToolImageItems(baseItems);
assert(delivery.responseItems.every((item) => item?.type === 'inputText'),
  'DynamicToolResponse projection is always text-only');
assert(delivery.responseItems.some((item) => item.text.includes('C:\\tmp\\shot.jpg')),
  'text/path survives the response projection');
assert(delivery.responseItems.some((item) => item.text.includes('retained by Apex')),
  'response explicitly reports separately retained image context');
assert(!/inputImage|imageUrl|"type":"image"/.test(JSON.stringify(delivery.responseItems)),
  'no image field enters DynamicToolResponse');
assert(JSON.stringify(delivery.turnImages) === JSON.stringify([
  { type: 'image', url: JPEG, detail: 'high' },
  { type: 'image', url: PNG, detail: 'high' },
]), 'valid images are order-preserving and exact duplicates are removed');

const invalidRemote = splitCodexDynamicToolImageItems([
  { type: 'inputImage', imageUrl: 'data:image/png;base64,AAAA' },
  { type: 'inputImage', imageUrl: 'https://example.com/unbounded.png' },
]);
assert(invalidRemote.turnImages.length === 0, 'invalid and unknowable-byte remote URLs never steer');
assert(invalidRemote.responseItems.filter((item) => item.text.includes('image omitted')).length === 2,
  'invalid and unsupported images each leave an omission note');

const uniqueSmallImages = Array.from({ length: 7 }, (_, index) => ({
  type: 'inputImage',
  imageUrl: `data:image/png;base64,QUFBQUE${index}`,
}));
const countBound = splitCodexDynamicToolImageItems(uniqueSmallImages);
assert(countBound.turnImages.length === 6, 'image count cap is strict at six');
assert(countBound.responseItems.some((item) => item.text.includes('exceeds Codex transport limits')),
  'count-overcap image leaves an omission note');

const oversizedB64 = 'A'.repeat(4_000_004);
const perImageBound = splitCodexDynamicToolImageItems([
  { type: 'inputImage', imageUrl: `data:image/png;base64,${oversizedB64}` },
]);
assert(perImageBound.turnImages.length === 0
  && perImageBound.responseItems.some((item) => item.text.includes('exceeds Codex transport limits')),
  'per-image character/decoded-byte overcap yields note and no steer');

const totalImages = ['A', 'B', 'C'].map((suffix) => ({
  type: 'inputImage',
  imageUrl: `data:image/png;base64,${'A'.repeat(2_699_996)}${suffix}AAA`,
}));
const totalBound = splitCodexDynamicToolImageItems(totalImages);
assert(totalBound.turnImages.length === 2
  && totalBound.responseItems.some((item) => item.text.includes('exceeds Codex transport limits')),
  'total character/decoded-byte overcap yields note and no third steer');

const localHistory = [
  { type: 'text', text: 'keep this text', text_elements: [] },
  { type: 'image', url: JPEG, detail: 'high' },
  { type: 'localImage', path: 'C:\\tmp\\local.png' },
  { type: 'function_call_output', output: [{ type: 'input_image', image_url: PNG }] },
];
const localBefore = JSON.stringify(localHistory);
const quarantinedWire = quarantinePayloadImageItems(localHistory);
const quarantineText = JSON.stringify(quarantinedWire);
assert(JSON.stringify(localHistory) === localBefore, 'wire quarantine never mutates local history');
assert(quarantineText.includes('keep this text'), 'wire quarantine preserves text and tool records');
assert(!quarantineText.includes(JPEG) && !quarantineText.includes(PNG)
  && !quarantineText.includes('C:\\\\tmp\\\\local.png'), 'wire quarantine removes data and local images');
assert(quarantineText.includes('image withheld during automatic provider recovery'),
  'wire quarantine leaves explicit inert recovery notes');

                                                                              
                                                                                
                                                                               
const trace = [];
const requests = [];
const request = async (method, params, timeoutMs) => {
  trace.push('request');
  requests.push({ method, params, timeoutMs });
  return { ok: true };
};
async function executeToolImage(url, turnId) {
  const projected = splitCodexDynamicToolImageItems([
    { type: 'inputText', text: `saved ${turnId}` },
    { type: 'inputImage', imageUrl: url },
  ]);
  return completeCodexDynamicToolDelivery(
    projected.responseItems,
    projected.turnImages,
    false,
    {
      persistSidecar: () => trace.push('persist'),
      sendResponse: (items) => {
        assert(items.every((item) => item.type === 'inputText'), 'executed handler sends text-only response');
        trace.push('response');
      },
      injectImages: (images) => sendCodexTurnImageSteer(request, 'thread-live', turnId, images, () => {}),
      stopAfterTool: () => trace.push('stop'),
      warn: () => {},
    },
  );
}
await executeToolImage(JPEG, 'turn-1');
await executeToolImage(PNG, 'turn-1');
await executeToolImage(JPEG, 'turn-2');
assert(trace.join(',') === [
  'persist,response,stop,request',
  'persist,response,stop,request',
  'persist,response,stop,request',
].join(','), 'production handler path preserves sidecar-response-stop-steer ordering across resumed turn');
assert(requests.length === 3 && requests.every((entry) => entry.method === 'turn/steer' && entry.timeoutMs === 15_000),
  'all three executed image deliveries use turn/steer with bounded timeout');
assert(requests[0].params.expectedTurnId === 'turn-1'
  && requests[1].params.expectedTurnId === 'turn-1'
  && requests[2].params.expectedTurnId === 'turn-2', 'resumed turn addresses its new expectedTurnId');
assert(requests[0].params.input[0].url === JPEG
  && requests[1].params.input[0].url === PNG
  && requests[2].params.input[0].url === JPEG, 'executed request inputs preserve screenshot order');

                                                                              
                                                                                
                             
let resolveDeferredSteer;
let deferredStopCalls = 0;
const deferredTrace = [];
const deferredCompletion = completeCodexDynamicToolDelivery(
  delivery.responseItems,
  delivery.turnImages,
  false,
  {
    persistSidecar: () => deferredTrace.push('persist'),
    sendResponse: () => deferredTrace.push('response'),
    injectImages: async () => {
      deferredTrace.push('steer');
      return await new Promise((resolve) => { resolveDeferredSteer = resolve; });
    },
    stopAfterTool: () => { deferredStopCalls++; deferredTrace.push('stop'); },
    warn: () => {},
  },
);
await Promise.resolve();
assert(deferredTrace.join(',') === 'persist,response,stop,steer' && deferredStopCalls === 1,
  'pending steer cannot delay stop hook and the hook runs once before resolution');
resolveDeferredSteer({ supported: true, accepted: true });
await deferredCompletion;
assert(deferredStopCalls === 1, 'finally fallback remains idempotent after deferred steer resolves');

let failureStopped = false;
const failureResult = await completeCodexDynamicToolDelivery(
  delivery.responseItems,
  delivery.turnImages,
  false,
  {
    persistSidecar: () => {},
    sendResponse: () => {},
    injectImages: (images) => sendCodexTurnImageSteer(
      async () => { throw Object.assign(new Error('method not found'), { code: -32601 }); },
      'thread-live',
      'turn-live',
      images,
      () => {},
    ),
    stopAfterTool: () => { failureStopped = true; },
    warn: () => {},
  },
);
assert(failureResult?.accepted === false && failureResult?.supported === false && failureStopped,
  'unsupported steer is explicit, nonfatal, and still completes stop bookkeeping');

let quarantineRequests = 0;
const quarantineTrace = [];
await completeCodexDynamicToolDelivery(delivery.responseItems, delivery.turnImages, true, {
  persistSidecar: () => quarantineTrace.push('persist'),
  sendResponse: () => quarantineTrace.push('response'),
  injectImages: async () => { quarantineRequests++; return { supported: true, accepted: true }; },
  stopAfterTool: () => quarantineTrace.push('stop'),
  warn: () => {},
});
assert(quarantineRequests === 0 && quarantineTrace.join(',') === 'persist,response,stop',
  'recovery quarantine keeps sidecar/text while suppressing every image request');

function productionContractFailures(mainSource, payloadModuleSource, transportModuleSource, packageJson) {
  const out = [];
  const need = (condition, message) => { if (!condition) out.push(message); };
  need(/const CODEX_INPUT_SANITIZE_EPOCH = 2;/.test(mainSource), 'epoch2');
  need(/completeCodexDynamicToolDelivery\([\s\S]*persistSidecar:[\s\S]*sendResponse:[\s\S]*injectImages:[\s\S]*stopAfterTool:/.test(mainSource),
    'handler-chokepoint');
  need(/const suppressImageSteer[\s\S]*softCancelFlags\.has\(active\.requestId\)[\s\S]*completeCodexDynamicToolDelivery\([\s\S]*suppressImageSteer/.test(mainSource),
    'pending-soft-stop-suppresses-steer');
  const responseStart = mainSource.indexOf('private codexDynamicToolResponse');
  const responseEnd = mainSource.indexOf('private codexDynamicToolContentItems', responseStart);
  const responseMethod = mainSource.slice(responseStart, responseEnd);
  need(/contentItems:\s*responseItems/.test(responseMethod) && !/inputImage|imageUrl/.test(responseMethod), 'text-only-response');
  need(/payload\.codexImageQuarantine[\s\S]*quarantinePayloadImageItems\(assembledTurnInput\)/.test(mainSource), 'wire-quarantine');
  need(/poisonHealRetries === 0[\s\S]*poisonHealRetries === 1/.test(mainSource), 'two-recovery-branches');
  need((mainSource.match(/withFreshCodexThreadAfterPoison\(/g) || []).length >= 4, 'fresh-thread-abandonment');

  need(/maxImages:\s*6,/.test(payloadModuleSource)
    && /maxImageChars:\s*4_000_000,/.test(payloadModuleSource)
    && /maxTotalChars:\s*8_000_000,/.test(payloadModuleSource)
    && /maxImageBytes:\s*3_000_000,/.test(payloadModuleSource)
    && /maxTotalBytes:\s*6_000_000,/.test(payloadModuleSource), 'strict-bounds');
  need(/seen\.has\(url\)[\s\S]*seen\.add\(url\)/.test(payloadModuleSource), 'ordered-dedupe');
  need(/return items\.map\(\(item\) => quarantinePayloadImageValue\(item\)\);/.test(payloadModuleSource), 'history-preserving-clone');

  const completionStart = transportModuleSource.indexOf('export async function completeCodexDynamicToolDelivery');
  const completion = transportModuleSource.slice(completionStart);
  const persistAt = completion.indexOf('hooks.persistSidecar();');
  const responseAt = completion.indexOf('hooks.sendResponse(responseItems);');
  const stopAt = completion.indexOf('stopOnce();', responseAt);
  const injectAt = completion.indexOf('hooks.injectImages(turnImages)');
  need(persistAt >= 0 && responseAt > persistAt && stopAt > responseAt && injectAt > stopAt,
    'persist-response-stop-steer-order');
  need(/finally \{\s*stopOnce\(\);\s*\}/.test(completion), 'idempotent-finally-stop-fallback');
  need(/request\('turn\/steer', \{ threadId, expectedTurnId: turnId, input: images \}, 15_000\)/.test(transportModuleSource),
    'top-level-steer');
  need(packageJson.scripts?.['check:codex-dynamic-image-transport'] === 'node scripts/check-codex-dynamic-image-transport.mjs',
    'package-registration');
  return out;
}

for (const message of productionContractFailures(main, payloadSource, transportSource, pkg)) assert(false, message);

                                                                           
                                                                          
const mutants = [
  ['text-only', main.replace('contentItems: responseItems,', 'contentItems: this.codexDynamicToolContentItems(result),'), payloadSource, transportSource, pkg],
  ['epoch', main.replace('const CODEX_INPUT_SANITIZE_EPOCH = 2;', 'const CODEX_INPUT_SANITIZE_EPOCH = 1;'), payloadSource, transportSource, pkg],
  ['bounds', main, payloadSource.replace('maxImages: 6,', 'maxImages: 60,'), transportSource, pkg],
  ['dedupe', main, payloadSource.replace('if (seen.has(url)) continue;', 'if (false) continue;'), transportSource, pkg],
  ['history', main, payloadSource.replace('return items.map((item) => quarantinePayloadImageValue(item));', 'return [];'), transportSource, pkg],
  ['sidecar', main, payloadSource, transportSource.replace('hooks.persistSidecar();', ''), pkg],
  ['steer', main, payloadSource, transportSource.replace("request('turn/steer'", "request('thread/inject_items'"), pkg],
  ['retry', main.replace('if (poisonHealRetries === 1) {', 'if (false) {'), payloadSource, transportSource, pkg],
  ['stop-order', main, payloadSource, transportSource.replace('    stopOnce();\n    if (!quarantineImages', '    if (!quarantineImages'), pkg],
];
const uncaughtMutants = mutants
  .filter(([, m, p, t, packageJson]) => productionContractFailures(m, p, t, packageJson).length === 0)
  .map(([name]) => name);
const caughtMutants = mutants.length - uncaughtMutants.length;
assert(caughtMutants === mutants.length,
  `removal-mutant self-test catches every removal (${caughtMutants}/${mutants.length}); uncaught=${uncaughtMutants.join(',')}`);

if (failures) {
  console.error(`check-codex-dynamic-image-transport: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-codex-dynamic-image-transport: PASS (executed 3 deliveries; bounds/dedupe/quarantine; mutants ${caughtMutants}/${mutants.length})`);
