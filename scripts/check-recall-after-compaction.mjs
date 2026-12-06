import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const shardPath = path.join(root, 'electron', 'recallShard.ts');
const packagePath = path.join(root, 'package.json');
const source = fs.readFileSync(mainPath, 'utf8');
const shardSource = fs.existsSync(shardPath) ? fs.readFileSync(shardPath, 'utf8') : '';
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const failures = [];
const ok = (condition, message) => { if (!condition) failures.push(message); };
const between = (text, start, end) => {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  return a >= 0 && b > a ? text.slice(a, b) : '';
};

ok(pkg.scripts?.['check:recall-after-compaction'] === 'node scripts/check-recall-after-compaction.mjs',
  'package.json must register check:recall-after-compaction');
ok(shardSource.length > 0, 'electron/recallShard.ts must exist');

if (shardSource) {
  for (const token of [
    'RECALL_ENTRY_MAX_CHARS',
    'RECALL_SHARD_MAX_BYTES',
    'RECALL_SHARDS_TOTAL_MAX_BYTES',
    'RECALL_SHARD_TTL_MS',
    'appendRecallShard',
    'readRecallShard',
    'pruneRecallShards',
    'removeRecallShard',
    'lastRecallSurfacedSeq',
  ]) {
    ok(shardSource.includes(token), 'recallShard.ts must implement ' + token);
  }
}

function persistOrderingFailures(mainSource) {
  const errors = [];
  const persist = between(mainSource, 'const writeIds = new Set', 'for (const id of removedIds)');
  const archiveAt = persist.indexOf('appendRecallShard(');
  const destructiveWriteAt = persist.indexOf('await sessionStoreClient.write(id, msgs)');
  if (!persist) errors.push('store:set persist region must be locatable');
  if (archiveAt < 0) errors.push('store:set must archive dropped messages with appendRecallShard');
  if (destructiveWriteAt < 0) errors.push('store:set awaited sessionStoreClient whole-write call must remain locatable');
  if (!(archiveAt >= 0 && destructiveWriteAt >= 0 && archiveAt < destructiveWriteAt)) {
    errors.push('appendRecallShard must happen before awaited sessionStoreClient.write at the persist seam');
  }
  return errors;
}
failures.push(...persistOrderingFailures(source));

const recallHandler = between(source, "if (name === 'recall_context')", "if (name === 'connector_presets')");
const searchHandler = between(source, "if (name === 'session_search')", 'return `error: unknown tool');
ok(recallHandler.includes('readRecallShard'), 'recall_context must read the recall shard');
ok(recallHandler.includes("'pre-compaction'"), 'recall_context must tag shard hits pre-compaction');
ok(searchHandler.includes('readRecallShard'), 'session_search must read recall shards');
ok(searchHandler.includes('pre-compaction'), 'session_search must tag shard hits pre-compaction');

const blockRegion = between(source, 'function postCompactionRecallBlock', 'function appendOrchestratorWorkflowBlock');
ok(blockRegion.length > 0, 'postCompactionRecallBlock must be defined beside the standing-orders seams');
ok(blockRegion.includes('recall_context') && blockRegion.includes('session_search'),
  'postCompactionRecallBlock must name recall_context and session_search');
ok(/POST_COMPACTION_RECALL_BLOCK_MAX_CHARS\s*=\s*800/.test(source)
    && blockRegion.includes('POST_COMPACTION_RECALL_BLOCK_MAX_CHARS'),
  'postCompactionRecallBlock must be bounded to 800 chars');

const seams = [
  ['appendOrchestratorWorkflowBlock', 'function appendOrchestratorWorkflowBlock', 'function providerOrchestratorTurnInput'],
  ['providerOrchestratorTurnInput', 'function providerOrchestratorTurnInput', 'function enrichedCodexPayload'],
  ['enrichedCodexPayload', 'function enrichedCodexPayload', '// Turn a raw Claude failure'],
  ['composeSubagentSystemPrompt', 'function composeSubagentSystemPrompt', '/** Keep the newest complete Markdown memory entries.'],
];
for (const [name, start, end] of seams) {
  const seam = between(source, start, end);
  ok(seam.includes('postCompactionRecallBlock('), name + ' must call postCompactionRecallBlock');
  const callLines = seam.split(/\r?\n/).filter((line) => line.includes('postCompactionRecallBlock('));
  ok(callLines.length > 0 && callLines.every((line) => !/if\s*\(|ULTRACODE|ASCEND|tier|provider\s*===|model\.includes/i.test(line)),
    name + ' recall call must be direct and ungated');
}

const autoHelper = between(source, 'function postCompactionAutoRecallBlock', 'function appendOrchestratorWorkflowBlock');
ok(/POST_COMPACTION_AUTO_RECALL_MAX_SNIPPETS\s*=\s*3/.test(source),
  'auto-recall must cap snippets at 3');
ok(/POST_COMPACTION_AUTO_RECALL_MAX_CHARS\s*=\s*2000/.test(source),
  'auto-recall must cap the assembled block at 2000 chars');
ok(autoHelper.includes('lastRecallSurfacedSeq') && autoHelper.includes('newestSeq')
    && autoHelper.includes('markRecallShardSurfaced'),
  'auto-recall must compare and advance lastRecallSurfacedSeq');
ok(autoHelper.indexOf('markRecallShardSurfaced') > autoHelper.indexOf('## Recalled from before compaction (auto)'),
  'auto-recall must assemble the block before advancing the surfaced sequence');
const claudeAssembly = between(source, 'const stableSystemBreakIdx = systemBlocks.length - 1', 'appendOrchestratorWorkflowBlock(systemBlocks, payload)');
ok(claudeAssembly.includes('postCompactionAutoRecallBlock('),
  'Claude system assembly must inject one-shot post-compaction auto-recall');
const providerAssembly = between(source, 'function enrichedCodexPayload', '// Turn a raw Claude failure');
ok(providerAssembly.includes('postCompactionAutoRecallBlock('),
  'provider-routed assembly must inject one-shot post-compaction auto-recall');

const startup = between(source, 'continuityDigestStore.startHeartbeat()', 'ensureOpenAIAccountsBootstrapped()');
ok(startup.includes('pruneRecallShards(userDataDir)'),
  'startup prune must call pruneRecallShards beside continuityDigestStore.prune');
ok(source.includes('removeRecallShard(userDataDir, id)'),
  'session deletion must remove its recall shard');

if (shardSource) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-recall-guard-'));
  try {
    const built = ts.transpileModule(shardSource, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
      },
      fileName: 'recallShard.ts',
      reportDiagnostics: true,
    });
    ok(!(built.diagnostics || []).some((d) => d.category === ts.DiagnosticCategory.Error),
      'recallShard.ts must transpile for the round-trip test');
    const modulePath = path.join(tmp, 'recallShard.mjs');
    fs.writeFileSync(modulePath, built.outputText, 'utf8');
    const mod = await import(pathToFileURL(modulePath).href + '?t=' + Date.now());

    const userData = path.join(tmp, 'userData');
    const liveDir = path.join(userData, 'sessions');
    fs.mkdirSync(liveDir, { recursive: true });
    const original = [
      { id: 'm1', role: 'user', ts: 1, content: 'exact archived operator decision alpha' },
      { id: 'm2', role: 'assistant', ts: 2, content: 'assistant answer beta' },
      { id: 'm3', role: 'user', ts: 3, content: 'second archived user message gamma' },
    ];
    fs.writeFileSync(path.join(liveDir, 'roundtrip.jsonl'), original.map(JSON.stringify).join('\n') + '\n');
    const first = mod.appendRecallShard(userData, 'roundtrip', original, { at: 1000, keptFrom: 'tail-1' });
    ok(first.seq === 1 && first.appended === 3, 'first shard append must archive all three messages as seq 1');

    const compactedLive = [{ id: 'summary', role: 'assistant', ts: 4, content: 'lossy summary' }];
    fs.writeFileSync(path.join(liveDir, 'roundtrip.jsonl'), compactedLive.map(JSON.stringify).join('\n') + '\n');
    let snapshot = mod.readRecallShard(userData, 'roundtrip');
    const union = compactedLive.concat(snapshot.entries);
    ok(union.some((m) => m.content === 'exact archived operator decision alpha'),
      'write -> truncate -> read must return the exact archived message after live JSONL replacement');
    ok(snapshot.entries.map((m) => m.role).join(',') === 'user,assistant,user',
      'round-trip must preserve archived role order');

    const second = mod.appendRecallShard(userData, 'roundtrip', [
      { id: 'm4', role: 'assistant', ts: 5, content: 'later archived answer delta' },
    ], { at: 2000, keptFrom: 'tail-2' });
    snapshot = mod.readRecallShard(userData, 'roundtrip');
    ok(second.seq === 2 && snapshot.headers.length === 2 && snapshot.entries.length === 4,
      'second compaction must increment seq and preserve both generations');

    const oversizedText = 'z'.repeat(mod.RECALL_ENTRY_MAX_CHARS + 500);
    mod.appendRecallShard(userData, 'entry-cap', [
      { id: 'huge', role: 'user', ts: 10, content: oversizedText },
    ], { at: 3000 });
    const cappedEntry = mod.readRecallShard(userData, 'entry-cap').entries[0];
    ok(cappedEntry && cappedEntry.content.length <= mod.RECALL_ENTRY_MAX_CHARS,
      'oversized recall entry content must truncate to RECALL_ENTRY_MAX_CHARS');

    const oldGeneration = Array.from({ length: 800 }, (_, i) => ({
      id: 'old-' + i, role: 'user', ts: 100 + i,
      content: 'o'.repeat(mod.RECALL_ENTRY_MAX_CHARS + 100),
    }));
    const newestGeneration = Array.from({ length: 300 }, (_, i) => ({
      id: 'new-' + i, role: 'assistant', ts: 2000 + i,
      content: 'n'.repeat(mod.RECALL_ENTRY_MAX_CHARS + 100),
    }));
    mod.appendRecallShard(userData, 'byte-cap', oldGeneration, { at: 4000 });
    mod.appendRecallShard(userData, 'byte-cap', newestGeneration, { at: 5000 });
    const cappedSnapshot = mod.readRecallShard(userData, 'byte-cap');
    const newestSeq = cappedSnapshot.newestSeq;
    ok(cappedSnapshot.entries.filter((e) => e.seq === newestSeq).length === newestGeneration.length,
      'byte cap trimming must keep the newest compaction intact');
    ok(fs.statSync(mod.recallShardPath(userData, 'byte-cap')).size <= mod.RECALL_SHARD_MAX_BYTES,
      'recall shard file must stay within RECALL_SHARD_MAX_BYTES');
    ok(cappedSnapshot.entries.some((e) => e.content.endsWith('…')),
      'entry cap must mark truncated content');
  } catch (error) {
    failures.push('recall shard runtime round-trip failed: ' + (error instanceof Error ? error.stack || error.message : String(error)));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function orderingMutationMustFail(label, mutate) {
  const changed = mutate(source);
  ok(changed !== source, 'mutation anchor stale: ' + label);
  if (changed !== source) {
    ok(persistOrderingFailures(changed).length > 0, 'mutation escaped archive-order guard: ' + label);
  }
}

orderingMutationMustFail('archive moved after destructive write', (text) =>
  text.replace(
    'appendRecallShard(userDataDir, id, dropped, {',
    'await sessionStoreClient.write(id, msgs);\n            appendRecallShard(userDataDir, id, dropped, {',
  ));
orderingMutationMustFail('whole write no longer awaited', (text) =>
  text.replace(
    'else if (!await sessionStoreClient.write(id, msgs))',
    'else if (!sessionStoreClient.write(id, msgs))',
  ));

if (failures.length) {
  console.error('recall-after-compaction guard FAILED (' + failures.length + ')');
  for (const failure of failures) console.error('- ' + failure);
  process.exit(1);
}
console.log('recall-after-compaction guard passed: shard round-trip/caps + archive ordering + four seams + one-shot recall + prune');
