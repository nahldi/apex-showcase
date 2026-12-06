#!/usr/bin/env node
                                                                                  
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const files = {
  chat: path.join(root, 'src/components/ChatPane.tsx'),
  timeline: path.join(root, 'src/components/chat/MessageTimeline.tsx'),
  transcript: path.join(root, 'src/lib/transcriptWindow.ts'),
  overlay: path.join(root, 'src/components/CompactionOverlay.tsx'),
  queue: path.join(root, 'src/lib/queueDrain.ts'),
  router: path.join(root, 'src/lib/providerRouter.ts'),
};
const source = Object.fromEntries(Object.entries(files).map(([key, file]) => [key, fs.readFileSync(file, 'utf8')]));

function requireSource(value, pattern, label) {
  assert.match(value, pattern, label);
}

function validateSources(s) {
  requireSource(s.transcript, /export const MAX_MOUNTED_ROWS = 64;/, '64-row mount cap must stay source-bound');
  requireSource(s.chat, /data-mid=/, 'stable message ids must stay mounted');
  requireSource(s.chat, /new ResizeObserver/, 'row measurement must stay observer-driven');
  requireSource(s.chat, /useSyncExternalStore/, 'composer snapshot must remain local and cheap');

  const yieldCalls = s.chat.match(/await window\.api\.compaction!\.requestYield\(s\.id, liveRequestId\)/g) || [];
  assert.equal(yieldCalls.length, 2, 'both live compaction paths must await the exact-session yield');
  assert.equal((s.chat.match(/const liveRequestId = streamManager\.activeReqId\(s\.id\);/g) || []).length, 2,
    'yield request ids must come from the stable live stream');
  assert.doesNotMatch(s.chat, /requestYield\?\.\(\s*\)/, 'silent no-arg yield is forbidden');

  requireSource(s.timeline, /useRef<SanitizedSegmentCache\[\]>/, 'timeline must retain a per-segment cache');
  requireSource(s.timeline, /cacheSanitizedSegment\(raw, cache\[textSegmentIndex\], stripEchoedToolActivity\)/,
    'render path must use the executable cache primitive');
  requireSource(s.timeline,
    /if \(!runs\.length\) \{\s*if \(!text\) \{\s*sanitizedSegmentCacheRef\.current = \[\];\s*return \[\];\s*\}\s*const cache = sanitizedSegmentCacheRef\.current;\s*cache\[0\] = cacheSanitizedSegment\(text, cache\[0\], stripEchoedToolActivity\);\s*cache\.length = 1;\s*return \[\{ kind: 'text', text: cache\[0\]\.clean \}\];\s*\}/s,
    'no-tools render path must sanitize through its incremental cache');
  requireSource(s.timeline, /cache\.length = textSegmentIndex;/, 'stale segment cache entries must be trimmed');

  requireSource(s.overlay, /if \(!currentId\) return;/, 'no active session must reject targeted background paint');
  requireSource(s.overlay, /detail\.sessionId !== currentId/, 'overlay must filter other sessions');

  requireSource(s.queue, /if \(senders\.size === 0\) \{\s*stopDrainTimers\(\);/s,
    'backstop must disarm whenever no senders remain');
  requireSource(s.queue, /clearInterval\(loop\)/, 'stop must clear the interval');
  requireSource(s.queue, /clearTimeout\(kickTimer\)/, 'stop must clear the queued kick');
  requireSource(s.queue, /senders\.set\(sessionId, fn\);\s*ensureLoop\(\);/s,
    'registering a sender must re-arm the backstop');

  assert.doesNotMatch(s.router, /Claude Apex/, 'provider copy must use the Apex brand');
}

function extractFunction(value, name) {
  const start = value.indexOf(`export function ${name}`);
  assert.notEqual(start, -1, `${name} must be exported for the executable oracle`);
  const brace = value.indexOf('{', start);
  assert.notEqual(brace, -1);
  let depth = 0;
  for (let i = brace; i < value.length; i += 1) {
    if (value[i] === '{') depth += 1;
    else if (value[i] === '}') {
      depth -= 1;
      if (depth === 0) return value.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

async function loadCachePrimitive(timelineSource) {
  const functionSource = extractFunction(timelineSource, 'cacheSanitizedSegment');
  const javascript = ts.transpileModule(functionSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);
}

async function runFiveThousandMessageFixture(timelineSource) {
  const { cacheSanitizedSegment } = await loadCachePrimitive(timelineSource);
  const messageCount = 5_000;
  const caches = Array.from({ length: messageCount }, () => []);
  let sanitizerCalls = 0;
  const sanitize = (raw) => {
    sanitizerCalls += 1;
    return raw.replace('[tool activity]', '');
  };

  for (let i = 0; i < messageCount; i += 1) {
    caches[i][0] = cacheSanitizedSegment(`completed-${i}`, caches[i][0], sanitize);
    caches[i][1] = cacheSanitizedSegment(`tail-${i}`, caches[i][1], sanitize);
  }
  assert.equal(sanitizerCalls, messageCount * 2, 'fixture must initially sanitize every segment');

  const last = messageCount - 1;
  caches[last][0] = cacheSanitizedSegment(`completed-${last}`, caches[last][0], sanitize);
  caches[last][1] = cacheSanitizedSegment(`tail-${last}-streamed`, caches[last][1], sanitize);
  assert.equal(sanitizerCalls, messageCount * 2 + 1,
    'one streaming-tail update must not re-sanitize its completed segment');
}

function expectMutationRejected(label, mutate) {
  const mutated = { ...source };
  mutate(mutated);
  assert.throws(() => validateSources(mutated), undefined, `mutation survived: ${label}`);
}

validateSources(source);
await runFiveThousandMessageFixture(source.timeline);

expectMutationRejected('remove timeline cache from render path', (s) => {
  s.timeline = s.timeline.replace(
    'cacheSanitizedSegment(raw, cache[textSegmentIndex], stripEchoedToolActivity)',
    '({ raw, clean: stripEchoedToolActivity(raw) })',
  );
});
expectMutationRejected('directly sanitize the no-tools path', (s) => {
  s.timeline = s.timeline.replace(
    'cacheSanitizedSegment(text, cache[0], stripEchoedToolActivity)',
    '({ raw: text, clean: stripEchoedToolActivity(text) })',
  );
});
expectMutationRejected('drop the no-tools cache retention', (s) => {
  s.timeline = s.timeline.replace('cache.length = 1;', 'cache.length = 0;');
});
expectMutationRejected('restore no-arg compaction yield', (s) => {
  s.chat = s.chat.replace(
    'await window.api.compaction!.requestYield(s.id, liveRequestId)',
    'window.api.compaction?.requestYield?.()',
  );
});
expectMutationRejected('keep backstop alive without senders', (s) => {
  s.queue = s.queue.replace('if (senders.size === 0) {', 'if (senders.size === 0 && state.sessions.length === 0) {');
});
expectMutationRejected('allow background overlay with no active session', (s) => {
  s.overlay = s.overlay.replace('if (!currentId) return;', 'if (false) return;');
});
expectMutationRejected('restore stale product name', (s) => {
  s.router = s.router.replace('Apex tool bridge available', 'Claude Apex tool bridge available');
});

const cacheMutation = source.timeline.replace('if (cached?.raw === raw) return cached;', 'if (false) return cached;');
await assert.rejects(
  () => runFiveThousandMessageFixture(cacheMutation),
  /one streaming-tail update/,
  'cache-equality mutation must fail the executable 5,000-message fixture',
);

console.log('check-long-session-runtime: PASS (5,000-message executable fixture; 8 mutations rejected)');
