                                                                                
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const needThrows = (fn, message) => {
  try { fn(); failures.push(message); } catch {}
};

need(pkg.scripts?.['check:skill-resource-bounds'] === 'node scripts/check-skill-resource-bounds.mjs', 'package script check:skill-resource-bounds missing');
                                                                                  
                                                                                  
                                                                                   
                                                              
function exactIntConst(source, name) {
  const m = source.match(new RegExp(`\\b${name}\\s*=\\s*([^;]+);`));
  if (!m) return { ok: false, raw: undefined };
  const raw = m[1].trim();
  if (!/^[0-9]+(?:_[0-9]+)*$/.test(raw)) return { ok: false, raw };
  return { ok: true, raw, value: Number(raw.replace(/_/g, '')) };
}
for (const constant of [
  'SKILL_CONTENT_CACHE_MAX', 'SKILL_LEDGER_ENTRIES_MAX', 'SKILL_LEDGER_READERS_MAX',
  'SKILL_LEDGER_SESSION_CACHE_MAX', 'SKILL_WORKSPACE_PATH_CACHE_MAX', 'SKILL_LEDGER_PROMPT_MAX_CHARS',
  'SKILL_CONTENT_BODY_MAX_BYTES', 'SKILL_CONTENT_CACHE_BYTES_MAX', 'SKILL_ORIGIN_ENTRY_MAX',
  'SKILL_TRIGGER_CAP', 'SKILL_TRIGGER_MAX_COUNT', 'SKILL_TRIGGER_MAX_CHARS',
  'SKILL_TRIGGER_TEXT_MAX_CHARS', 'SKILL_TRIGGER_REGEX_CACHE_MAX', 'SKILL_ALLOWED_TOOLS_MAX_COUNT',
]) {
  const c = exactIntConst(main, constant);
  need(c.ok, `${constant} must be a plain integer literal (got ${c.raw})`);
  if (c.ok) need(Number.isInteger(c.value) && c.value > 0 && c.value <= 10_000_000, `${constant} must be a positive bounded integer (got ${c.raw})`);
}
                                                                          
for (const rhs of ['5nope', '5e3', '0x10', '5.0', '5abc']) {
  need(!exactIntConst(`const SKILL_CONTENT_CACHE_MAX = ${rhs};`, 'SKILL_CONTENT_CACHE_MAX').ok, `P2-B: a "${rhs}" cap literal must be rejected`);
}
need(exactIntConst('const SKILL_CONTENT_CACHE_MAX = 256;', 'SKILL_CONTENT_CACHE_MAX').value === 256, 'P2-B: a plain 256 is accepted at its true value');
need(exactIntConst('const SKILL_LEDGER_PROMPT_MAX_CHARS = 16_000;', 'SKILL_LEDGER_PROMPT_MAX_CHARS').value === 16000, 'P2-B: underscore-separated 16_000 evaluates to 16000');
need(/touchActivatedSkillSessionCache\(/.test(main), 'session ledger cache must apply LRU eviction');
need(/trimSkillWorkspacePathCache\(/.test(main), 'workspace path cache must apply LRU eviction');
need(/SKILL_LEDGER_PROMPT_MAX_CHARS/.test(main.match(/function loadedSkillsLedgerBlock\([\s\S]*?\n\}/)?.[0] || ''), 'loaded-skill prompt must enforce its cap');

const scanOrigin = main.match(/function scanSkillOrigin\([\s\S]*?\n\}/)?.[0] || '';
const cachedReaderStart = main.indexOf('function readSkillBodyCached(');
const cachedReaderEnd = main.indexOf('\nfunction readSkillModeOverrides(', cachedReaderStart);
const cachedReader = cachedReaderStart >= 0 && cachedReaderEnd > cachedReaderStart
  ? main.slice(cachedReaderStart, cachedReaderEnd)
  : '';
need(/fs\.lstatSync\(/.test(scanOrigin), 'skill origin scan must lstat entries instead of following symlinks');
need(/resolveSkillBodyWithinOrigin\(/.test(scanOrigin), 'skill origin scan must prove realpath containment per origin');
need(/originRoot/.test(main.match(/interface SkillCatalogEntry \{[\s\S]*?\n\}/)?.[0] || ''), 'catalog entries must retain their trusted origin root for later reads');
need(/readSkillBodyBounded\(/.test(cachedReader), 'skill body cache misses must use the bounded fd reader');
need(!/fs\.readFileSync\(/.test(cachedReader), 'skill body cache must not allocate an unbounded readFileSync payload');
need(/skillContentCacheBytes/.test(cachedReader), 'skill body cache must account aggregate bytes');

                                                                               
                                                                                  
                                                                    
need(/function skillActivationIdentity\(/.test(main), 'skill activation identity must include exact origin/version');
need(/function markSkillPageDelivered\(/.test(main), 'skill page delivery must be tracked before marking loaded');
const skillReadStart = main.indexOf("if (name === 'skill_read') {");
const skillReadEnd = main.indexOf("if (name === 'app_update_check')", skillReadStart);
const skillRead = skillReadStart >= 0 && skillReadEnd > skillReadStart ? main.slice(skillReadStart, skillReadEnd) : '';
need(/markSkillPageDelivered\(/.test(skillRead), 'skill_read must mark delivery only after constructing its bounded result');
need(!/markSkillRead\(sessionId, activation\);\s*const pageBody/.test(skillRead), 'skill_read must not mark loaded before slicing/delivering the page body');
const ledgerRows = main.match(/function skillLedgerRows\([\s\S]*?\n\}/)?.[0] || '';
need(/readers\.size\s*>\s*0/.test(ledgerRows), 'partial skill reads must be excluded from the loaded ledger');
const autoActivate = main.match(/function autoActivateSkillBlocks\([\s\S]*?\n\}/)?.[0] || '';
need(/truncated=/.test(autoActivate), 'auto-activation must attribute body truncation truthfully');
need(/if \([^\n]*full[^\n]*\) markSkillRead/.test(autoActivate), 'auto-activation may mark loaded only when the full bounded body fit');
const subagentCompose = main.match(/function composeSubagentSystemPrompt\([\s\S]*?\n\}/)?.[0] || '';
need(!/markSkillRead\(/.test(subagentCompose) && !/markSkillPageDelivered\(/.test(subagentCompose),
  'attached subagent skill text must not credit the spawning parent as the body reader');

const start = main.indexOf('// SKILL_RESOURCE_BOUNDS_TEST_START');
const end = main.indexOf('// SKILL_RESOURCE_BOUNDS_TEST_END');
need(start >= 0 && end > start, 'executable skill resource-bound helper block missing');

if (start >= 0 && end > start) {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-skill-bounds-'));
  try {
    const block = main.slice(start, end);
    const originRoot = path.join(fixtureRoot, 'origin');
    const validDir = path.join(originRoot, 'valid');
    const outsideDir = path.join(fixtureRoot, 'outside');
    fs.mkdirSync(validDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    const validBody = path.join(validDir, 'SKILL.md');
    const outsideBody = path.join(outsideDir, 'SKILL.md');
    fs.writeFileSync(validBody, '---\nname: valid\ntriggers: [valid body]\n---\nvalid body\n', 'utf8');
    fs.writeFileSync(outsideBody, 'outside body\n', 'utf8');

    let settingsMtime = 1;
    let bodyReads = 0;
    let settingsReads = 0;
    const countedFs = new Proxy(fs, { get(target, prop) {
      if (prop === 'statSync') return (p) => p === 'settings.json'
        ? { mtimeMs: settingsMtime, size: 123 }
        : target.statSync(p);
      if (prop === 'readSync') return (...args) => { bodyReads++; return target.readSync(...args); };
      return Reflect.get(target, prop);
    } });
    const grab = (name) => main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
    const triggerConstants = ['SKILL_TRIGGER_MAX_COUNT', 'SKILL_TRIGGER_MAX_CHARS', 'SKILL_ALLOWED_TOOLS_MAX_COUNT']
      .map((name) => main.match(new RegExp(`const ${name}\\s*=\\s*[^;]+;`))?.[0] || '');
    const catalogSources = [
      'unquoteSkillFrontmatterValue', 'splitSkillTriggerInline', 'isSafeSkillTriggerPattern',
      'boundedSkillTriggersFromFrontmatter', 'skillBodyPath', 'skillDescriptionFromMarkdown',
      'boundedSkillToolsFromFrontmatter', 'skillActivationFromMarkdown', 'skillModeOverride', 'scanSkillOrigin',
    ].map(grab);
    need(triggerConstants.every(Boolean) && catalogSources.every(Boolean),
      'skill scan + trigger helper graph/caps must be extractable');
    const source = `${block}\n${triggerConstants.join('\n')}\n;globalThis.__skillStress = {\n` +
      `SKILL_CONTENT_CACHE_MAX, SKILL_LEDGER_ENTRIES_MAX, SKILL_LEDGER_READERS_MAX, ` +
      `SKILL_LEDGER_SESSION_CACHE_MAX, SKILL_WORKSPACE_PATH_CACHE_MAX, SKILL_LEDGER_PROMPT_MAX_CHARS, ` +
      `SKILL_CONTENT_BODY_MAX_BYTES, SKILL_CONTENT_CACHE_BYTES_MAX, SKILL_ORIGIN_ENTRY_MAX, readSkillBodyCached, readSkillModeOverrides, ` +
      `skillLruEvictionKeys, boundedSkillReaders, get cacheBytes(){return skillContentCacheBytes;}, ` +
      `get cacheSize(){return skillContentCache.size;} };\n${catalogSources.join('\n')}\n` +
      `globalThis.__skillStress.scanSkillOrigin = scanSkillOrigin;`;
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = {
      fs: countedFs,
      path,
      Buffer,
      process,
      settingsFile: 'settings.json',
      readJson: () => { settingsReads++; return { skillActivationOverrides: { demo: 'manual' } }; },
      console,
    };
    vm.runInNewContext(js, context);
    const api = context.__skillStress;
    need(api && typeof api.readSkillBodyCached === 'function', 'stress helper block did not evaluate');
    if (api) {
      const firstBody = api.readSkillBodyCached(validBody, originRoot);
      const firstReadCount = bodyReads;
      need(firstBody.includes('valid body') && firstReadCount > 0, 'valid in-origin skill body did not load through bounded fd reads');
      for (let i = 0; i < 5000; i++) api.readSkillBodyCached(validBody, originRoot);
      need(bodyReads === firstReadCount, `unchanged skill body bypassed cache (${bodyReads} reads vs ${firstReadCount})`);
      fs.writeFileSync(validBody, '---\nname: valid\ntriggers: [valid body]\n---\nvalid body v2\n', 'utf8');
      const changedAt = new Date(Date.now() + 2000);
      fs.utimesSync(validBody, changedAt, changedAt);
      api.readSkillBodyCached(validBody, originRoot);
      need(bodyReads > firstReadCount, 'mtime change did not invalidate the skill-body cache');

      for (let i = 0; i < 5000; i++) api.readSkillModeOverrides();
      need(settingsReads === 1, `unchanged settings reread ${settingsReads} times instead of plateauing at 1`);
      settingsMtime = 3;
      api.readSkillModeOverrides();
      need(settingsReads === 2, 'settings mtime change did not invalidate overrides exactly once');

      const hugeDir = path.join(originRoot, 'huge');
      fs.mkdirSync(hugeDir, { recursive: true });
      const hugeBody = path.join(hugeDir, 'SKILL.md');
      fs.writeFileSync(hugeBody, Buffer.alloc(api.SKILL_CONTENT_BODY_MAX_BYTES + 1, 0x61));
      needThrows(() => api.readSkillBodyCached(hugeBody, originRoot), 'huge skill body must be rejected before allocation');
      needThrows(() => api.readSkillBodyCached(outsideBody, originRoot), 'out-of-origin skill body must be rejected');

      const linkedDir = path.join(originRoot, 'linked-outside');
      try { fs.symlinkSync(outsideDir, linkedDir, process.platform === 'win32' ? 'junction' : 'dir'); }
      catch (error) { throw new Error(`could not create symlink/junction fixture: ${error instanceof Error ? error.message : String(error)}`); }
      needThrows(() => api.readSkillBodyCached(path.join(linkedDir, 'SKILL.md'), originRoot), 'symlinked skill body must be rejected');
      const catalog = api.scanSkillOrigin(originRoot, 'project', 4000, {});
      const validEntry = catalog.find((entry) => entry.name === 'valid');
      need(!!validEntry, 'valid skill disappeared from the origin scan');
      need(validEntry?.origin === 'project' && validEntry?.originRoot === originRoot,
        'valid skill must retain its exact origin and trusted origin root');
      need(Array.isArray(validEntry?.triggers) && validEntry.triggers.length === 1 && validEntry.triggers[0] === 'valid body',
        'valid skill trigger frontmatter must survive the exact bounded helper graph');
      need(!catalog.some((entry) => entry.name === 'huge' || entry.name === 'linked-outside'), 'unsafe huge/symlink skill entered the catalog');

      const fillDir = path.join(originRoot, 'cache-fill');
      fs.mkdirSync(fillDir, { recursive: true });
      const fillBytes = Math.min(api.SKILL_CONTENT_BODY_MAX_BYTES - 1, 512 * 1024);
      const fillCount = Math.ceil(api.SKILL_CONTENT_CACHE_BYTES_MAX / fillBytes) + 3;
      for (let i = 0; i < fillCount; i++) {
        const file = path.join(fillDir, `body-${i}.md`);
        fs.writeFileSync(file, Buffer.alloc(fillBytes, 0x61 + (i % 20)));
        api.readSkillBodyCached(file, originRoot);
        need(api.cacheBytes <= api.SKILL_CONTENT_CACHE_BYTES_MAX, `aggregate skill cache exceeded byte cap at ${i}`);
        need(api.cacheSize <= api.SKILL_CONTENT_CACHE_MAX, `skill cache exceeded entry cap at ${i}`);
      }
      need(api.cacheBytes <= api.SKILL_CONTENT_CACHE_BYTES_MAX, 'aggregate cache-byte cap did not hold after eviction');

      const stressLru = (cap, prefix) => {
        const map = new Map();
        for (let i = 0; i < 10000; i++) {
          map.set(`${prefix}-${i}`, i);
          for (const victim of api.skillLruEvictionKeys([...map], cap)) map.delete(victim);
          if (map.size > cap) throw new Error(`${prefix} cache exceeded ${cap}`);
        }
        return map;
      };
      const sessions = stressLru(api.SKILL_LEDGER_SESSION_CACHE_MAX, 'session');
      const workspaces = stressLru(api.SKILL_WORKSPACE_PATH_CACHE_MAX, 'workspace');
      need(sessions.size === api.SKILL_LEDGER_SESSION_CACHE_MAX, 'session cache did not plateau at its cap');
      need(workspaces.size === api.SKILL_WORKSPACE_PATH_CACHE_MAX, 'workspace cache did not plateau at its cap');

      const readers = api.boundedSkillReaders(Array.from({ length: 10000 }, (_, i) => `worker-${i}-${'x'.repeat(500)}`));
      need(readers.size === api.SKILL_LEDGER_READERS_MAX, 'reader ledger did not plateau at its cap');
      need([...readers].every((id) => id.length <= 80), 'reader ids were not bounded before prompt serialization');
    }
  } catch (error) {
    failures.push(`executable stress fixture failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
}

                                                                             
                                                                                   
try {
  const grab = (name) => main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
  const sources = ['skillActivationIdentity', 'markSkillRead', 'markSkillPageDelivered'].map(grab);
  need(sources.every(Boolean), 'P1-4: could not extract skill delivery helpers');
  if (sources.every(Boolean)) {
    const harness = `
      type SkillCatalogEntry = any; type ActivatedSkillState = any;
      function boundedSkillReaders(values){ return new Set(values); }
      function scheduleSkillLedgerPersist(){}
      function broadcastSkillLedgerChanged(){}
      ${sources.join('\n')}
      ;globalThis.__delivery = { skillActivationIdentity, markSkillPageDelivered };`;
    const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { Date, Map, Set, Math, globalThis: {} }; context.globalThis = context;
    vm.createContext(context); new vm.Script(js).runInContext(context);
    const D = context.__delivery;
    need(D.skillActivationIdentity({ name: 'demo', origin: 'project', mtime: 7 }) !== D.skillActivationIdentity({ name: 'demo', origin: 'user', mtime: 7 }),
      'P1-4: project/user copies at the same mtime must have distinct activation identities');
    const state = { readers: new Set(), deliveryRanges: new Map(), lastRefTs: 0 };
    const activation = { state, reader: 'main' };
    const first = D.markSkillPageDelivered('s', activation, 0, 5, 10);
    need(first === false && state.readers.size === 0, 'P1-4: a partial first page must not mark the skill loaded');
    const second = D.markSkillPageDelivered('s', activation, 5, 10, 10);
    need(second === true && state.readers.has('main'), 'P1-4: completing all delivered ranges must mark the exact skill loaded');
  }
} catch (error) {
  failures.push(`P1-4 executable delivery fixture failed: ${error instanceof Error ? error.stack || error.message : String(error)}`);
}

if (failures.length) {
  console.error('check-skill-resource-bounds: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-skill-resource-bounds: OK (5000 cache hits; 10000 synthetic sessions/workspaces/readers plateaued)');
