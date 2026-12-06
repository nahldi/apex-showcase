import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const handler = main.match(/ipcMain\.handle\('memoryCenter:import'[\s\S]*?\n\}\);/)?.[0] || '';

for (const name of ['MEMORY_IMPORT_MAX_BYTES', 'MEMORY_IMPORT_MAX_KV', 'MEMORY_IMPORT_MAX_EPISODES', 'MEMORY_IMPORT_MAX_CORE_BULLETS']) {
  need(new RegExp(`const ${name} =`).test(main), `${name} bound missing`);
}
need(/codexMigrationReadSmallFile\(r\.filePaths\[0\], MEMORY_IMPORT_MAX_BYTES\)/.test(handler),
  'import must stable-read one bounded regular file (no unbounded readFileSync)');
need(/sanitizeMemoryImportKv\(/.test(handler) && /sanitizeMemoryImportEpisode\(/.test(handler) && /mergeMemoryImportCore\(/.test(handler),
  'import must route every surface through bounded allowlist sanitizers');
need(!/const incoming: AgentMemoryEntry = \{\s*\.\.\.rawEntry/.test(handler), 'import must never spread arbitrary untrusted KV fields');
need(/if \(recordEpisode\(episode\)\) \{[\s\S]*?episodesAdded\+\+/.test(handler),
  'episode count must advance only after the durable append succeeds');
need(/writeCoreMemoryDurableSync\(memPath, merged\.body\)/.test(handler),
  'core import must use the strict durable core writer');

try {
  const names = ['sanitizeMemoryImportTimestamp', 'sanitizeMemoryImportKv', 'sanitizeMemoryImportEpisode', 'mergeMemoryImportCore'];
  const functions = names.map((name) => main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '');
  need(functions.every(Boolean), 'could not extract import sanitizer helpers');
  if (functions.every(Boolean)) {
    const source = `
      const MEMORY_IMPORT_MAX_KV_VALUE_CHARS=65536, MEMORY_IMPORT_MAX_KEY_CHARS=1024,
        MEMORY_IMPORT_MAX_EPISODE_ID_CHARS=200, MEMORY_IMPORT_MAX_CORE_BULLETS=1000,
        MEMORY_IMPORT_MAX_FUTURE_SKEW_MS=86400000,
        MAX_CORE_LINE_CHARS=4000, CORE_MEMORY_CAP_CHARS=8000;
      function looksSecret(s){ return /SECRET_TOKEN/.test(String(s)); }
      function isTransientClaim(s){ return /TRANSIENT_NOW/.test(String(s)); }
      ${functions.join('\n')}
      ;globalThis.__imports={sanitizeMemoryImportKv,sanitizeMemoryImportEpisode,mergeMemoryImportCore};`;
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } }).outputText;
    const context = { Date, Set, String, Number, Object, Array, globalThis: {} }; context.globalThis = context;
    vm.createContext(context); new vm.Script(js).runInContext(context);
    const api = context.__imports;
    const valid = api.sanitizeMemoryImportKv('project', 'ws\0key', { value:'durable fact', ts:10, category:'fact', source:'manual', evil:'drop' });
    need(valid?.storeKey === 'ws\0key' && valid.entry.value === 'durable fact' && valid.entry.evil === undefined,
      'valid KV must survive while unknown fields are dropped');
    need(api.sanitizeMemoryImportKv('project', '__proto__', { value:'durable' }) === null, 'prototype-pollution KV key must reject');
    need(api.sanitizeMemoryImportKv('project', 'huge', { value:'x'.repeat(65537) }) === null, 'oversized KV value must reject');
    need(api.sanitizeMemoryImportKv('project', 'secret', { value:'SECRET_TOKEN' }) === null, 'secret-looking KV must reject');
    need(api.sanitizeMemoryImportKv('project', 'transient', { value:'TRANSIENT_NOW' }) === null, 'transient KV must reject');
    const beforeKvTs = Date.now();
    const giantKvTs = api.sanitizeMemoryImportKv('project', 'bad-ts', { value:'durable', ts:1e308 });
    const negativeKvTs = api.sanitizeMemoryImportKv('project', 'negative-ts', { value:'durable', ts:-1 });
    need(giantKvTs?.entry.ts >= beforeKvTs && giantKvTs.entry.ts <= Date.now(), 'giant KV timestamp must clamp to a valid current time');
    need(negativeKvTs?.entry.ts >= beforeKvTs && negativeKvTs.entry.ts <= Date.now(), 'negative KV timestamp must clamp to a valid current time');
    need(Number.isFinite(Date.parse(new Date(giantKvTs.entry.ts).toISOString())), 'clamped KV timestamp must remain ISO-safe');

    const beforeEpisodeTs = Date.now();
    const episode = api.sanitizeMemoryImportEpisode({
      id:'ep-valid', title:'durable title', summary:'durable summary', ts:1e308,
      tags:['fact', 'SECRET_TOKEN', 'bad\ntag', 'TRANSIENT_NOW'], extra:'drop',
    });
    need(episode?.id === 'ep-valid' && episode.extra === undefined, 'valid episode must survive through an allowlist shape');
    need(episode.ts >= beforeEpisodeTs && episode.ts <= Date.now() && new Date(episode.ts).toISOString(), 'giant episode timestamp must clamp to an ISO-safe current time');
    need(episode.tags.length === 1 && episode.tags[0] === 'fact', 'secret, multiline, and transient episode tags must be dropped');
    const negativeEpisode = api.sanitizeMemoryImportEpisode({ id:'ep-negative', title:'durable title', summary:'durable summary', ts:-42 });
    need(negativeEpisode?.ts >= beforeEpisodeTs && negativeEpisode.ts <= Date.now(), 'negative episode timestamp must clamp to a valid current time');
    need(api.sanitizeMemoryImportEpisode({ id:'ep-secret', title:'t', summary:'SECRET_TOKEN' }) === null, 'secret episode must reject');

    const current = '# Project memory\n\n- existing\n';
    const merged = api.mergeMemoryImportCore(current, ['- existing', '- durable', '- SECRET_TOKEN', '- TRANSIENT_NOW', '- ' + 'z'.repeat(5000)]);
    need(merged.added === 1 && /- durable/.test(merged.body) && merged.body.length <= 8000,
      'core merge must dedupe, reject unsafe/oversized bullets, and stay under the core cap');
  }
} catch (error) {
  failures.push(`executable memory import fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('check-memory-import-bounds: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-memory-import-bounds: OK');
