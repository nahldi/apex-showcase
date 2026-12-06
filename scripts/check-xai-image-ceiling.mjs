   
                                                                          
                                                                               
                                                          
   
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const fail = (message) => {
  console.error(`check-xai-image-ceiling: FAIL - ${message}`);
  process.exit(1);
};
const must = (condition, message) => { if (!condition) fail(message); };
const main = fs.readFileSync(path.join(ROOT, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const ast = ts.createSourceFile('electron/main.ts', main, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const functionSource = (name) => {
  const node = ast.statements.find((statement) =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === name);
  return node ? main.slice(node.getStart(ast), node.end) : '';
};

must(/const\s+XAI_OUTGOING_BODY_MAX_BYTES\s*=\s*50\s*\*\s*1024\s*\*\s*1024/.test(main),
  'named outgoing xAI body ceiling must remain 50 MiB');
const enforce = functionSource('enforceXaiOutgoingImageBodyCeiling');
must(enforce, 'enforceXaiOutgoingImageBodyCeiling helper must exist');
must(enforce.includes("Buffer.byteLength(serializedBody, 'utf8')"),
  'gate must measure serialized UTF-8 body bytes');
must(enforce.includes("part.type === 'input_image'") && enforce.includes("part.type === 'image_url'"),
  'gate must recognize Responses and legacy image parts');
const collectAt = enforce.indexOf('evictableImages.push(');
const evictAt = enforce.indexOf('for (const candidate of evictableImages)');
must(collectAt >= 0 && evictAt > collectAt,
  'image candidates must be collected in input order then evicted in that order');
must(!/evictableImages\.(?:reverse|sort)\s*\(/.test(enforce),
  'oldest-first candidates must never be reversed or resorted');
must(enforce.includes('protectedInputItems.has(item)') && enforce.includes('item === newestImageItem'),
  'current-turn items and newest image-bearing turn must be protected');
must(enforce.includes('XAI_EVICTED_IMAGE_PLACEHOLDER') && enforce.includes('console.warn'),
  'evicted carried images must leave a model-visible placeholder and be logged');
must(!/\bthrow\b|\.abort\s*\(|\bprocess\.exit\b/.test(enforce),
  'ceiling helper must not throw, abort, or stop a request');

const latestIndex = functionSource('xaiLatestHumanUserMessageIndex');
must(latestIndex && latestIndex.includes("message?.role !== 'user'") && latestIndex.includes("b?.type === 'image'"),
  'current human turn must be identified from actual user text/image content');

for (const name of ['xaiChat', 'xaiChatCompletionsLegacy']) {
  const source = functionSource(name);
  must(source, `${name} must exist`);
  const serializeAt = source.indexOf('enforceXaiOutgoingImageBodyCeiling(');
  const fetchAt = source.indexOf('fetch(');
  must(serializeAt >= 0 && fetchAt > serializeAt,
    `${name} must enforce the ceiling before fetch`);
  must(source.includes('currentTurnImageItems.add('),
    `${name} must explicitly protect current-turn attachment items`);
  must(source.includes('body: serializedReqBody'),
    `${name} fetch must use the already-gated serialized body`);
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
must(pkg.scripts?.['check:xai-image-ceiling'] === 'node scripts/check-xai-image-ceiling.mjs',
  'package.json must register check:xai-image-ceiling');

console.log('check-xai-image-ceiling: PASS');
