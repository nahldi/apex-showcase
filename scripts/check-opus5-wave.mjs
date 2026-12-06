#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CASE_NAMES = [
  'catalog',
  'aliases',
  'request-shape',
  'opus-safety-fallback',
  'fable-fallback',
  'pwa-parity',
  'route-defaults',
  'verifier-daemon',
  'trigger-parity',
  'skill',
];

const OPUS5 = 'claude-opus-5';
const OPUS48 = 'claude-opus-4-8';
const FABLE5 = 'claude-fable-5';

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

const sources = {
  models: read('src/lib/models.ts'),
  cost: read('src/lib/cost.ts'),
  slash: read('src/lib/slashCommands.ts'),
  sessions: read('src/stores/sessions.ts'),
  main: read('electron/main.ts'),
  app: read('src/App.tsx'),
  chat: read('src/components/ChatPane.tsx'),
  routines: read('src/components/RoutinesModal.tsx'),
  workflow: read('src/components/WorkflowPanel.tsx'),
  templates: read('src/components/SessionTemplatesModal.tsx'),
  thinking: read('src/components/chat/ThinkingSelector.tsx'),
  mobilePortal: read('mobile-portal/web/app.js'),
  pkg: read('package.json'),
};

function escapeRe(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function occurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

function objectAroundId(source, id, radius = 900) {
  const at = source.indexOf(`id: '${id}'`);
  if (at < 0) return '';
  const start = Math.max(0, source.lastIndexOf('{', at));
  const close = source.indexOf('}', at);
  const end = close >= at && close - at <= radius ? close + 1 : Math.min(source.length, at + radius);
  return source.slice(start, end);
}

function windowAround(source, needle, before = 300, after = 900) {
  const at = source.indexOf(needle);
  if (at < 0) return '';
  return source.slice(Math.max(0, at - before), Math.min(source.length, at + needle.length + after));
}

function quotedArray(source, variable) {
  const match = source.match(new RegExp(`(?:const|let)\\s+${escapeRe(variable)}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
  if (!match) return [];
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
}

function functionSource(source, name) {
  const ast = ts.createSourceFile('source.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const node = ast.statements.find((item) => ts.isFunctionDeclaration(item) && item.name?.text === name);
  return node?.getText(ast) || '';
}

function executableFunction(source, name, prelude = '') {
  const fn = functionSource(source, name);
  if (!fn) return null;
  const output = ts.transpileModule(
    `${prelude}\n${fn}\nmodule.exports = { ${name} };`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', output)(module, module.exports);
  return module.exports[name];
}

function orderedClaudeCatalog(text) {
  const opus5At = text.indexOf(`id: '${OPUS5}'`);
  const fableAt = text.indexOf(`id: '${FABLE5}'`);
  const opus48At = text.indexOf(`id: '${OPUS48}'`);
  return opus5At >= 0 && fableAt > opus5At && opus48At > fableAt;
}

function fastCatalogContract(text) {
  const opus5 = objectAroundId(text, OPUS5);
  const opus48 = objectAroundId(text, OPUS48);
  const opus47 = objectAroundId(text, 'claude-opus-4-7');
  return /supportsFast:\s*true/.test(opus5)
    && /supportsFast:\s*true/.test(opus48)
    && !/supportsFast:\s*true/.test(opus47);
}

function createContext(caseName) {
  const failures = [];
  let assertions = 0;
  let mutations = 0;
  let mutationFixtures = 0;
  return {
    caseName,
    check(condition, message) {
      assertions += 1;
      if (!condition) failures.push(message);
    },
    mutation(name, evaluator, good, mutant) {
      assertions += 2;
      mutationFixtures += 1;
      const goodPasses = Boolean(evaluator(good));
      const mutantPasses = Boolean(evaluator(mutant));
      if (!goodPasses) failures.push(`mutation fixture '${name}' has an invalid green control`);
      if (mutantPasses) failures.push(`mutation fixture '${name}' survived`);
      if (goodPasses && !mutantPasses) mutations += 1;
    },
    finish() {
      return { caseName, failures, assertions, mutations, mutationFixtures };
    },
  };
}

function opus5CatalogContract(text) {
  const block = objectAroundId(text, OPUS5);
  return Boolean(
    block &&
    /name:\s*['"]Opus 5['"]/.test(block) &&
    /provider:\s*['"]claude['"]/.test(block) &&
    /contextWindow:\s*1_000_000/.test(block) &&
    /supportsReasoning:\s*true/.test(block) &&
    orderedClaudeCatalog(text) &&
    /DEFAULT_MODEL_IDS[\s\S]{0,350}?claude:\s*['"]claude-opus-5['"]/.test(text)
  );
}

function aliasContract(text) {
  return /opus:\s*['"]claude-opus-5['"]/.test(text);
}

function fallbackPolicy({ model, refusal = false, cyberSafeguard = false }) {
  if (model === FABLE5 && refusal) return OPUS5;
  if (model === OPUS5 && refusal && cyberSafeguard) return OPUS48;
  return null;
}

function parseFrontmatter(markdown) {
  const match = markdown.replace(/\r\n/g, '\n').match(/^---\s*\n([\s\S]*?)\n---/);
  return match ? match[1] : '';
}

function triggerPatterns(markdown) {
  const fm = parseFrontmatter(markdown);
  const block = fm.match(/^triggers:\s*\n((?:\s*-\s*.+\n?)+)/im);
  if (block) {
    return block[1].split('\n').map((line) => line.replace(/^\s*-\s*/, '').trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  }
  const inline = fm.match(/^triggers:\s*(\S[^\n]*)$/im);
  if (!inline) return [];
  let value = inline[1].trim();
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  return value.split(',').map((part) => part.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
}

function boundedAutismTriggers(markdown) {
  const patterns = triggerPatterns(markdown);
  if (patterns.length < 1 || patterns.length > 12) return false;
  if (!patterns.some((p) => /autism[ -]?mode|be autistic|obsess(?:ive| over)|no guessing|reverse engineer/i.test(p))) return false;
  return patterns.every((p) => {
    if (p.length > 180) return false;
    if (/^\^?\.\*\$?$/.test(p) || /\(\.\*\)|\[\s\S\]\*/.test(p)) return false;
    if (/^\^?(research|verify|correct|facts?)\$?$/i.test(p)) return false;
    try { new RegExp(p, 'i'); return true; } catch { return false; }
  });
}

function findAutismSkill() {
  const candidates = [
    process.env.APPDATA && path.join(process.env.APPDATA, 'Apex', 'skills', 'autism-mode', 'SKILL.md'),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, '.agents', 'skills', 'autism-mode', 'SKILL.md'),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, '.claude', 'skills', 'autism-mode', 'SKILL.md'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return { path: candidate, text: fs.readFileSync(candidate, 'utf8') };
  }
  return null;
}

function runCatalog() {
  const t = createContext('catalog');
  t.check(opus5CatalogContract(sources.models), 'desktop catalog must rank Opus 5 > Fable 5 > Opus 4.8, define Opus 5 as 1M/reasoning, and make it the Claude default');
  t.check(orderedClaudeCatalog(windowAround(sources.main, 'const CLAUDE_MODELS_MAIN', 0, 2600)), 'main-process static Claude catalog must rank Opus 5 > Fable 5 > Opus 4.8');
  t.check(fastCatalogContract(sources.models), 'desktop catalog must advertise Fast for Opus 5 and Opus 4.8, never Opus 4.7');
  t.check(fastCatalogContract(windowAround(sources.main, 'const CLAUDE_MODELS_MAIN', 0, 2600)), 'main static catalog must advertise Fast for Opus 5 and Opus 4.8, never Opus 4.7');
  t.check(new RegExp(`['"]${OPUS5}['"]:\\s*\\{\\s*inputPerMillion:\\s*5,\\s*outputPerMillion:\\s*25`).test(sources.cost), 'Opus 5 notional price must be $5 input / $25 output per million');
  t.check(new RegExp(`DEFAULT_COST_MODEL\\s*=\\s*['"]${OPUS5}['"]`).test(sources.cost), 'default Claude cost model must be Opus 5');
  t.check(new RegExp(`FRONTIER_MODEL_IDS[\\s\\S]{0,450}['"]${OPUS5}['"]`).test(sources.models), 'Opus 5 must be a frontier picker model');
  t.check(/"check:opus5-wave":\s*"node scripts\/check-opus5-wave\.mjs"/.test(sources.pkg), 'package.json must self-register check:opus5-wave in the full guard graph');
  const good = `{ id: '${OPUS5}', name: 'Opus 5', provider: 'claude', contextWindow: 1_000_000, supportsReasoning: true },\n{ id: '${FABLE5}' },\n{ id: '${OPUS48}' },\nexport const DEFAULT_MODEL_IDS = { claude: '${OPUS5}' };`;
  t.mutation('catalog-default-regression', opus5CatalogContract, good, good.replace(`claude: '${OPUS5}'`, `claude: '${OPUS48}'`));
  t.mutation('catalog-order-regression', orderedClaudeCatalog, sources.models, sources.models.replace(`id: '${OPUS5}'`, `id: 'catalog-swap'`).replace(`id: '${FABLE5}'`, `id: '${OPUS5}'`).replace(`id: 'catalog-swap'`, `id: '${FABLE5}'`));
  const registrationContract = (text) => /"check:opus5-wave":\s*"node scripts\/check-opus5-wave\.mjs"/.test(text);
  t.mutation('wave-guard-self-registration', registrationContract, sources.pkg, sources.pkg.replace('"check:opus5-wave"', '"check:opus5-wave-disabled"'));
  return t.finish();
}

function runAliases() {
  const t = createContext('aliases');
  t.check(aliasContract(sources.slash), '`/model opus` must resolve to claude-opus-5');
  t.check(Boolean(objectAroundId(sources.models, OPUS48)), 'Opus 4.8 must remain explicitly selectable');
  const remap = windowAround(sources.models, 'RETIRED_MODEL_REMAP', 0, 900);
  t.check(!new RegExp(`['"]${OPUS48}['"]\\s*:`).test(remap), 'Opus 4.8 must not be retired or remapped');
  t.check(/fable\s*\|\s*opus/.test(sources.slash), 'slash help must retain the stable `opus` alias');
  const good = `const aliases = { opus: '${OPUS5}' }`;
  t.mutation('opus-alias-regression', aliasContract, good, good.replace(OPUS5, OPUS48));
  return t.finish();
}

function runRequestShape() {
  const t = createContext('request-shape');
  t.check(/const\s+isOpus5\s*=\s*\/\^claude-opus-5/.test(sources.main), 'request shaping must identify Opus 5 explicitly');
  t.check(/const\s+isOpus48\s*=\s*\/\^claude-opus-4-8/.test(sources.main), 'request shaping must identify Opus 4.8 separately from the modern-effort Opus 4.x family');
  t.check(/modernEffort\s*=\s*[^;]*isOpus5/.test(sources.main), 'Opus 5 must use the modern adaptive-effort request surface');
  t.check(/thinking:\s*\{\s*type:\s*['"]adaptive['"]\s*\}/.test(sources.main), 'modern Claude requests must send thinking.type=adaptive');
  t.check(/output_config\s*=|output_config:\s*\{[\s\S]{0,180}?effort/.test(sources.main), 'modern Claude requests must send output_config.effort');
  t.check(/effort-2025-11-24/.test(sources.main), 'adaptive effort requests must retain the effort beta');
  t.check(/const\s+speed\s*=\s*\(isOpus5\s*\|\|\s*isOpus48\)\s*&&\s*payload\.fast\s*===\s*true\s*\?\s*['"]fast['"]\s*:\s*undefined/.test(sources.main), 'Fast request shaping must allow exactly Opus 5 + Opus 4.8');
  t.check(/if\s*\(claudeFastRequested\)\s*body\.speed\s*=\s*speed/.test(sources.main) && /fast-mode-2026-02-01/.test(sources.main), 'Fast must send speed=fast with the official beta');
  t.check(sources.thinking.includes('const FAST_OPUS_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;'), 'desktop Fast picker must include Opus 5 + 4.8 and exclude 4.7');
  t.check(sources.mobilePortal.includes('const FAST_MODEL_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;'), 'PWA Fast picker must include Opus 5 + 4.8 and exclude 4.7');
  const requestContract = (text) => /isOpus5/.test(text) && /adaptive/.test(text) && /output_config/.test(text) && /effort/.test(text) && !/budget_tokens/.test(text);
  const good = `if (isOpus5) request = { thinking: { type: 'adaptive' }, output_config: { effort } };`;
  t.mutation('opus5-legacy-thinking', requestContract, good, good.replace(`thinking: { type: 'adaptive' }`, `thinking: { type: 'enabled', budget_tokens: 32000 }`));
  const fastContract = (text) => /const\s+speed\s*=\s*\(isOpus5\s*\|\|\s*isOpus48\)\s*&&\s*payload\.fast/.test(text);
  t.mutation('opus47-fast-regression', fastContract, sources.main, sources.main.replace('(isOpus5 || isOpus48) && payload.fast', 'isOpus4x && payload.fast'));
  return t.finish();
}

function runOpusSafetyFallback() {
  const t = createContext('opus-safety-fallback');
  t.check(new RegExp(`OPUS5_[A-Z_]*FALLBACK_MODEL\\s*=\\s*['"]${OPUS48}['"]`).test(sources.main), 'Opus 5 must name Opus 4.8 as its cyber-safeguard-only fallback');
  t.check(/(?:isOpus5CyberSafetyRefusal|isOpus5CyberSafeguardRefusal)/.test(sources.main), 'fallback routing must use an explicit Opus 5 cyber-safeguard refusal classifier');
  t.check(/(?:isOpus5CyberSafetyRefusal|isOpus5CyberSafeguardRefusal)[\s\S]{0,1400}?(?:OPUS5_[A-Z_]*FALLBACK_MODEL|claude-opus-4-8)/.test(sources.main), 'the cyber-safeguard classifier must gate the Opus 4.8 retry');
  t.check(fallbackPolicy({ model: OPUS5, refusal: true, cyberSafeguard: true }) === OPUS48, 'oracle policy: Opus 5 cyber refusal must route to 4.8');
  t.check(fallbackPolicy({ model: OPUS5, refusal: true, cyberSafeguard: false }) === null, 'oracle policy: an ordinary Opus 5 error/refusal must not route to 4.8');

  const cyberClassifierContract = (text) => {
    const fnText = functionSource(text, 'isOpus5CyberSafeguardRefusal');
    if (!/if\s*\(classifiedCyberMatch\s*\|\|\s*exactRootCyberValue\)\s*return true;/.test(fnText)) return false;
    if (/return\s+OPUS5_[A-Z_]*FALLBACK_MODEL\s*===/.test(fnText)) return false;
    try {
      const classify = executableFunction(text, 'isOpus5CyberSafeguardRefusal', `const OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL = '${OPUS48}';`);
      return typeof classify === 'function'
        && classify(OPUS5, 'refusal', { category: 'cyber_safeguard' }) === true
        && classify(OPUS5, 'refusal', 'cyber-safeguard') === true
        && classify(OPUS5, 'refusal', 'This policy note merely mentions cyber safeguards in prose.') === false
        && classify(OPUS5, 'refusal', { message: 'cyber safeguard mentioned in prose' }) === false
        && classify(OPUS5, 'refusal', { category: 'policy' }) === false
        && classify(OPUS5, 'end_turn', { category: 'cyber_safeguard' }) === false
        && classify(OPUS48, 'refusal', { category: 'cyber_safeguard' }) === false;
    } catch {
      return false;
    }
  };
  t.check(cyberClassifierContract(sources.main), 'cyber classifier must execute narrowly: classified/exact enum only, no constant tautology or prose over-fire');

  const toastContract = (text) =>
    /fromModel\s*===\s*['"]claude-fable-5['"]\s*&&\s*toModel\s*===\s*['"]claude-opus-5['"][\s\S]{0,220}?Fable 5 declined/.test(text)
    && /fromModel\s*===\s*['"]claude-opus-5['"]\s*&&\s*toModel\s*===\s*['"]claude-opus-4-8['"][\s\S]{0,260}?cyber safeguard/.test(text);
  t.check(toastContract(sources.app), 'fallback toast must distinguish truthful Fable→Opus 5 and Opus 5 cyber→4.8 reasons');

  const policyContract = (policy) => policy({ model: OPUS5, refusal: true, cyberSafeguard: true }) === OPUS48 && policy({ model: OPUS5, refusal: true, cyberSafeguard: false }) === null;
  const mutant = ({ model, refusal }) => model === OPUS5 && refusal ? OPUS48 : null;
  t.mutation('generic-opus5-refusal-must-not-fallback', policyContract, fallbackPolicy, mutant);
  const tautologyMutant = sources.main.replace(
    'if (classifiedCyberMatch || exactRootCyberValue) return true;',
    `if (classifiedCyberMatch || exactRootCyberValue) return OPUS5_CYBER_SAFEGUARD_FALLBACK_MODEL === '${OPUS48}';`,
  );
  t.mutation('cyber-classifier-constant-tautology', cyberClassifierContract, sources.main, tautologyMutant);
  const proseMutant = sources.main.replace(
    '        && /^cyber(?:[-_ ]?(?:safety|safeguards?))?$/i.test(value.trim());',
    '        && /\\bcyber\\b/i.test(value);',
  );
  t.mutation('cyber-classifier-prose-overfire', cyberClassifierContract, sources.main, proseMutant);
  t.mutation(
    'truthful-cyber-toast',
    toastContract,
    sources.app,
    sources.app.replace("body = `Opus 5 hit the provider's cyber safeguard, so this step moved to Opus 4.8.\${reasonSuffix}`;", "body = `Fable 5 declined this step, so the session moved to Opus 5.\${reasonSuffix}`;"),
  );
  return t.finish();
}

function runFableFallback() {
  const t = createContext('fable-fallback');
  t.check(new RegExp(`FABLE_FALLBACK_MODEL\\s*=\\s*['"]${OPUS5}['"]`).test(sources.main), 'Fable refusal fallback must target Opus 5');
  t.check(new RegExp(`\\^claude-fable-5[\\s\\S]{0,180}\\^claude-opus-5`).test(sources.main), 'Fable fallback-turn recognition must identify Opus 5 as the model used');
  const retirement = windowAround(sources.main, 'isFableRetired()', 0, 700);
  t.check(retirement.includes(OPUS5), 'retired/unavailable Fable normalization must target Opus 5');
  t.check(/reset/.test(windowAround(sources.main, 'FABLE_FALLBACK_MODEL', 0, 9000)), 'Fable fallback must retain the reset boundary used before replaying the turn');
  t.check(/mayAdoptHeadlessFallbackModel/.test(sources.main) && /tool_result/.test(sources.main) && /tool_use/.test(sources.main), 'Fable fallback must remain connected to headless adoption and the shared multi-round tool loop');

  const softStart = sources.main.indexOf('if (isFableNow && fableFbOn && emptyTurnRetries === 0)');
  const softEnd = sources.main.indexOf('// Still Fable here means auto-fallback is OFF', softStart);
  const softEmpty = softStart >= 0 && softEnd > softStart ? sources.main.slice(softStart, softEnd) : '';
  const softEmptyContract = (text) =>
    /emptyTurnRetries\s*===\s*0/.test(text)
    && /emptyTurnRetries\+\+/.test(text)
    && /toModel:\s*FABLE_FALLBACK_MODEL/.test(text)
    && occurrences(text, 'onModelFallback(fallbackInfo);') === 1
    && occurrences(text, "broadcastCab('cab:model-fell-back'") === 1
    && /recordFableFallback\(/.test(text)
    && /continue;/.test(text);
  t.check(softEmptyContract(softEmpty), 'Fable soft-empty recovery must pin through the shared callback, notify exactly once, log, and reroute only once');
  const policyContract = (policy) => policy({ model: FABLE5, refusal: true }) === OPUS5 && policy({ model: OPUS5, refusal: true, cyberSafeguard: true }) === OPUS48;
  const mutant = ({ model, refusal, cyberSafeguard }) => model === FABLE5 && refusal ? OPUS48 : fallbackPolicy({ model, refusal, cyberSafeguard });
  t.mutation('fable-must-not-fallback-to-4.8', policyContract, fallbackPolicy, mutant);
  t.mutation('fable-soft-empty-must-pin', softEmptyContract, softEmpty, softEmpty.replace('onModelFallback(fallbackInfo);', ''));
  t.mutation(
    'fable-soft-empty-notify-exactly-once',
    softEmptyContract,
    softEmpty,
    softEmpty.replace(
      "try { broadcastCab('cab:model-fell-back', { sessionId: payload.sessionId, model: FABLE_FALLBACK_MODEL }); } catch {}",
      "try { broadcastCab('cab:model-fell-back', { sessionId: payload.sessionId, model: FABLE_FALLBACK_MODEL }); broadcastCab('cab:model-fell-back', { sessionId: payload.sessionId, model: FABLE_FALLBACK_MODEL }); } catch {}",
    ),
  );
  return t.finish();
}

function runPwaParity() {
  const t = createContext('pwa-parity');
  const mobile = quotedArray(sources.app, 'MOBILE_MODELS');
  t.check(mobile.includes(OPUS5), 'PWA/mobile capability catalog must expose Opus 5');
  t.check(mobile.includes(FABLE5) && mobile.includes(OPUS48), 'PWA/mobile must preserve selectable Fable 5 and Opus 4.8');
  t.check(mobile.indexOf(OPUS5) === 0 && mobile.indexOf(FABLE5) > mobile.indexOf(OPUS5) && mobile.indexOf(OPUS48) > mobile.indexOf(FABLE5), 'desktop relay catalog must rank Opus 5 > Fable 5 > Opus 4.8');
  t.check(orderedClaudeCatalog(sources.mobilePortal), 'static PWA catalog must rank Opus 5 > Fable 5 > Opus 4.8');
  t.check(new RegExp(`defaultModel:\\s*['"]${OPUS5}['"]`).test(windowAround(sources.app, 'MOBILE_MODELS', 0, 1200)), 'PWA/mobile new-session default must be Opus 5');
  t.check(new RegExp(`defaultModel:\\s*['"]${OPUS5}['"]`).test(sources.mobilePortal), 'static PWA fallback state must default to Opus 5');
  t.check(/MODEL_CATALOG\.find/.test(windowAround(sources.app, 'MOBILE_MODELS', 0, 1200)) && /label:\s*m\.name/.test(windowAround(sources.app, 'MOBILE_MODELS', 0, 1200)), 'PWA/mobile labels must derive from the canonical desktop catalog');
  const parity = ({ desktopDefault, mobileDefault, desktopIds, mobileIds }) => desktopDefault === OPUS5 && mobileDefault === desktopDefault && [OPUS5, FABLE5, OPUS48].every((id, index) => desktopIds[index] === id && mobileIds[index] === id);
  const good = { desktopDefault: OPUS5, mobileDefault: OPUS5, desktopIds: [OPUS5, FABLE5, OPUS48], mobileIds: [OPUS5, FABLE5, OPUS48] };
  t.mutation('pwa-default-drift', parity, good, { ...good, mobileDefault: FABLE5 });
  t.mutation('pwa-order-drift', parity, good, { ...good, mobileIds: [FABLE5, OPUS5, OPUS48] });
  return t.finish();
}

function runRouteDefaults() {
  const t = createContext('route-defaults');
  t.check(new RegExp(`(?:DEFAULT_MODEL|defaultModel)\\s*=\\s*['"]${OPUS5}['"]`).test(sources.sessions), 'new persisted desktop sessions must default to Opus 5');
  const worker = windowAround(sources.main, 'function defaultWorkerModel', 0, 850);
  t.check(new RegExp(`ascendParent\\s*\\?\\s*['"]gpt-5\\.6-sol['"]\\s*:\\s*['"]${OPUS5}['"]`).test(worker), 'new Claude workers must default to Opus 5');
  t.check(new RegExp(`model:\\s*['"]${OPUS5}['"]`).test(sources.routines), 'new/template routines must default to Opus 5');
  t.check(new RegExp(`t\\.model\\s*\\|\\|\\s*['"]${OPUS5}['"]`).test(sources.templates), 'session templates must fall back to Opus 5');
  t.check(occurrences(sources.main, `opts.model || '${OPUS5}'`) >= 2, 'remote/headless subagent routes must default to Opus 5');
  t.check(new RegExp(`runSubagent\\(prompt,\\s*['"]${OPUS5}['"]`).test(sources.main), 'direct subagent route must default to Opus 5');
  const elxr = windowAround(sources.app, "appView: 'elxr'", 650, 650);
  t.check(elxr.includes(OPUS5), 'new ELXR app sessions must pin Opus 5');
  t.check(new RegExp(`defaultModel:\\s*['"]${OPUS5}['"]`).test(sources.app), 'new mobile/PWA sessions must default to Opus 5');
  const templateDefaultContract = (text) => new RegExp(`t\\.model\\s*\\|\\|\\s*['"]${OPUS5}['"]`).test(text);
  t.mutation('session-template-default-regression', templateDefaultContract, sources.templates, sources.templates.replace(`t.model || '${OPUS5}'`, `t.model || '${OPUS48}'`));
  const workerDefaultContract = (text) => new RegExp(`ascendParent\\s*\\?\\s*['"]gpt-5\\.6-sol['"]\\s*:\\s*['"]${OPUS5}['"]`).test(windowAround(text, 'function defaultWorkerModel', 0, 850));
  t.mutation('worker-default-regression', workerDefaultContract, sources.main, sources.main.replace(`ascendParent ? 'gpt-5.6-sol' : '${OPUS5}'`, `ascendParent ? 'gpt-5.6-sol' : '${OPUS48}'`));
  return t.finish();
}

function runVerifierDaemon() {
  const t = createContext('verifier-daemon');
  const verifier = windowAround(sources.main, 'Run the autonomous-submit verifier', 0, 5200);
  t.check(new RegExp(`input\\.model\\s*\\|\\|\\s*['"]${OPUS5}['"]`).test(verifier), 'independent submission verifier must default to Opus 5');
  t.check(/const\s+ELXR_VERIFIER_ALLOWED_TOOLS[\s\S]{0,180}?new Set/.test(sources.main) && /allowedTools:\s*ELXR_VERIFIER_ALLOWED_TOOLS/.test(sources.main), 'verifier must retain and use its restricted tool allowlist');
  const daemon = windowAround(sources.main, 'const elxrDaemonRt', 0, 1500);
  t.check(new RegExp(`model:\\s*['"]${OPUS5}['"]`).test(daemon), 'ELXR daemon runtime must default to Opus 5');
  t.check(/permissionMode:\s*['"]bypassPermissions['"]/.test(daemon), 'daemon permission mode contract must remain explicit');
  t.check(/verifyRiskyAction|providerNeutralActionVerifier/.test(sources.main), 'independent action-verifier safety path must remain present');
  const verifierDaemonContract = (text) => {
    const verifierBlock = functionSource(text, 'runElxrVerifySubmission');
    const daemonBlock = windowAround(text, 'const elxrDaemonRt', 0, 1500);
    return new RegExp(`input\\.model\\s*\\|\\|\\s*['"]${OPUS5}['"]`).test(verifierBlock)
      && /allowedTools:\s*ELXR_VERIFIER_ALLOWED_TOOLS/.test(verifierBlock)
      && new RegExp(`model:\\s*['"]${OPUS5}['"]`).test(daemonBlock)
      && /permissionMode:\s*['"]bypassPermissions['"]/.test(daemonBlock);
  };
  t.mutation(
    'verifier-default-regression',
    verifierDaemonContract,
    sources.main,
    sources.main.replace(`input.model || '${OPUS5}'`, `input.model || '${OPUS48}'`),
  );
  t.mutation(
    'daemon-default-regression',
    verifierDaemonContract,
    sources.main,
    sources.main.replace(`timer: null, intervalS: 300, model: '${OPUS5}'`, `timer: null, intervalS: 300, model: '${OPUS48}'`),
  );
  return t.finish();
}

function runTriggerParity() {
  const t = createContext('trigger-parity');
  const matcher = windowAround(sources.main, 'function matchSkillTriggers', 0, 1800);
  const activation = windowAround(sources.main, 'function autoActivateSkillBlocks', 0, 9500);
  const maxCount = Number((sources.main.match(/const\s+SKILL_TRIGGER_MAX_COUNT\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
  const textWindowCap = Number((sources.main.match(/const\s+SKILL_TRIGGER_TEXT_MAX_CHARS\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
  const cacheCap = Number((sources.main.match(/const\s+SKILL_TRIGGER_REGEX_CACHE_MAX\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
  t.check(
    /function\s+matchSkillTriggers\s*\(/.test(matcher) &&
      /triggers\.slice\(0,\s*SKILL_TRIGGER_MAX_COUNT\)/.test(matcher) &&
      /const\s+windowChars\s*=\s*SKILL_TRIGGER_TEXT_MAX_CHARS/.test(matcher) &&
      /const\s+step\s*=\s*Math\.max\(1,\s*windowChars\s*-\s*overlapChars\)/.test(matcher) &&
      /latestUserText\.slice\(start,\s*start\s*\+\s*windowChars\)/.test(matcher) &&
      /isSafeSkillTriggerPattern\(trigger\)/.test(matcher) &&
      /skillTriggerRegexCache\.size\s*>\s*SKILL_TRIGGER_REGEX_CACHE_MAX/.test(matcher) &&
      maxCount > 0 && maxCount <= 12 && textWindowCap > 0 && textWindowCap <= 24_000 && cacheCap > 0 && cacheCap <= 512,
    'main must define a named trigger matcher bounded by trigger-count, overlapping text windows, safe-pattern, and regex-cache caps',
  );
  t.check(
    /skill\.mode\s*===\s*['"]auto['"]\s*&&\s*matchSkillTriggers\(skill\.triggers,\s*latestUserText\)/.test(activation),
    'main auto-skill selection must use the bounded named matcher',
  );
  t.check(occurrences(sources.main, 'autoActivateSkillBlocks(') >= 3, 'main-process trigger activation must cover request, worker, and routine/daemon composition paths');
  t.check(/autoActivateSkillBlocks\(payload\.sessionId,\s*payload\.cwd/.test(sources.main), 'every provider request must activate named skills before transport selection');
  t.check(
    !/\btriggers\s*:/.test(sources.chat) &&
      !/\b(?:sk|skill)\.triggers\b/.test(sources.chat) &&
      !/window\.api\.skills\.(?:read|get|content|getBody)\b/.test(sources.chat) &&
      !/# Skill:\s*\$\{/.test(sources.chat),
    'ChatPane must remain catalog-only with no private trigger regex or skill-body inline path',
  );
  t.check(/activeSkillFingerprint|injectedSkillNames/.test(sources.main), 'main host activation must deduplicate each matched skill');
  const boundedMatcherContract = (text) =>
    /function\s+matchSkillTriggers/.test(text) &&
    /triggers\.slice\(0,\s*SKILL_TRIGGER_MAX_COUNT\)/.test(text) &&
    /latestUserText\.slice\(start,\s*start\s*\+\s*windowChars\)/.test(text) &&
    /isSafeSkillTriggerPattern\(trigger\)/.test(text) &&
    /skill\.mode\s*===\s*['"]auto['"]\s*&&\s*matchSkillTriggers/.test(text);
  const matcherGood = `function matchSkillTriggers(triggers, latestUserText) {
  const windowChars = SKILL_TRIGGER_TEXT_MAX_CHARS;
  const overlapChars = 512;
  const step = Math.max(1, windowChars - overlapChars);
  for (const trigger of triggers.slice(0, SKILL_TRIGGER_MAX_COUNT)) {
    if (!isSafeSkillTriggerPattern(trigger)) continue;
    for (let start = 0; start < latestUserText.length; start += step) regex.test(latestUserText.slice(start, start + windowChars));
  }
}
installed.filter((skill) => skill.mode === 'auto' && matchSkillTriggers(skill.triggers, latestUserText));`;
  t.mutation('main-trigger-matcher-must-stay-bounded', boundedMatcherContract, matcherGood, matcherGood.replace('triggers.slice(0, SKILL_TRIGGER_MAX_COUNT)', 'triggers'));
  const exactlyOnce = (paths) => paths.every((names) => names.filter((n) => n === 'autism-mode').length === 1);
  const good = [['autism-mode'], ['autism-mode'], ['autism-mode'], ['autism-mode']];
  t.mutation('provider-trigger-duplication', exactlyOnce, good, [['autism-mode'], ['autism-mode', 'autism-mode'], ['autism-mode'], ['autism-mode']]);
  return t.finish();
}

function runSkill() {
  const t = createContext('skill');
  const live = findAutismSkill();
  t.check(Boolean(live), 'autism-mode SKILL.md must be discoverable from the live Apex/user skill store');
  const markdown = live?.text || '';
  const livePatterns = triggerPatterns(markdown);
  t.check(boundedAutismTriggers(markdown), 'autism-mode must declare 1-12 bounded, valid, specific named triggers (never a catch-all)');
  t.check(livePatterns.length === 10, 'live autism-mode must expose the researched set of exactly 10 named triggers');
  const safeTriggerHostContract = (text) => {
    const maxChars = Number((text.match(/const\s+SKILL_TRIGGER_MAX_CHARS\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
    try {
      const safe = executableFunction(text, 'isSafeSkillTriggerPattern', `const SKILL_TRIGGER_MAX_CHARS = ${maxChars};`);
      const rejected = [
        '(?=cyber)cyber',
        '(?<named>cyber)',
        '(a+)+$',
        '(?:a|aa)+$',
        '(a)\\\\1',
        '.*',
      ];
      return maxChars > 0
        && livePatterns.length === 10
        && livePatterns.every((pattern) => safe(pattern) === true)
        && rejected.every((pattern) => safe(pattern) === false);
    } catch {
      return false;
    }
  };
  t.check(safeTriggerHostContract(sources.main), 'main trigger host must accept all 10 live (?:...) autism triggers and reject lookaround, named-group, backreference, catch-all, and nested-quantifier regexes');
  const fm = parseFrontmatter(markdown);
  t.check(/description:\s*.*(?:research|factually correct|no guessing|reverse engineer)/i.test(fm), 'autism-mode description must state its research-first use conditions');
  const cap = Number(sources.chat.match(/const\s+CATALOG_CAP\s*=\s*(\d+)/)?.[1] || 0);
  t.check(cap > 0 && cap <= 60 && /catalogSkills\.slice\(0,\s*CATALOG_CAP\)/.test(sources.chat), 'ordinary skills must remain a bounded progressive-disclosure catalog');

  const activation = windowAround(sources.main, 'function autoActivateSkillBlocks', 0, 9500);
  const catalog = windowAround(sources.main, 'function buildSkillCatalogBlockForSession', 0, 3200);
  const promptCap = Number((sources.main.match(/const\s+SKILL_AUTO_PROMPT_MAX_CHARS\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
  const bodyCap = Number((activation.match(/deliveredBody\s*=\s*body\.slice\(0,\s*Math\.min\(([\d_]+),\s*remaining\)\)/)?.[1] || '0').replace(/_/g, ''));
  const autoInlineRequiresMatch =
    /skill\.mode\s*===\s*['"]auto['"]\s*&&\s*matchSkillTriggers\(skill\.triggers,\s*latestUserText\)/.test(activation) &&
    /triggerEligible\.slice\(0,\s*SKILL_TRIGGER_CAP\)/.test(activation);
  t.check(
    autoInlineRequiresMatch &&
      /for\s*\(const\s+skill\s+of\s+selected\)/.test(activation) &&
      /readSkillContentFromEntry\(skill\)/.test(activation) &&
      /<skill name="\$\{skill\.name\}"/.test(activation) &&
      /trigger_matched="\$\{skill\.mode === ['"]auto['"]\}"/.test(activation),
    'matched auto-mode skills must inline their body in the main process',
  );
  t.check(
    promptCap > 0 && promptCap <= 120_000 &&
      bodyCap > 0 && bodyCap <= 60_000 &&
      /SKILL_AUTO_PROMPT_MAX_CHARS\s*-\s*promptChars/.test(activation),
    'main auto-mode body and aggregate prompt injection must stay bounded',
  );
  t.check(
    autoInlineRequiresMatch &&
      /\.filter\(\(skill\)\s*=>\s*skill\.enabled\s*&&\s*skill\.mode\s*!==\s*['"]manual['"]/.test(catalog) &&
      /matchSkillTriggers\(skill\.triggers,\s*latestUserText\)/.test(catalog),
    'unmatched auto-mode skills must stay in the bounded catalog while trigger matches only affect ranking',
  );

  const disclosureContract = (policy) => {
    const matched = policy({ mode: 'auto', matched: true });
    const unmatched = policy({ mode: 'auto', matched: false });
    return matched.inline && matched.catalog && !unmatched.inline && unmatched.catalog;
  };
  const matchedOnlyPolicy = ({ mode, matched }) => ({ inline: mode === 'auto' && matched, catalog: mode !== 'manual' });
  const eagerAutoPolicy = ({ mode }) => ({ inline: mode === 'auto', catalog: mode !== 'manual' });
  t.mutation('unmatched-auto-skill-must-not-inline', disclosureContract, matchedOnlyPolicy, eagerAutoPolicy);
  const inlineCapContract = (text) => {
    const prompt = Number((text.match(/SKILL_AUTO_PROMPT_MAX_CHARS\s*=\s*([\d_]+)/)?.[1] || '0').replace(/_/g, ''));
    const body = Number((text.match(/Math\.min\(([\d_]+),\s*remaining\)/)?.[1] || '0').replace(/_/g, ''));
    return prompt > 0 && prompt <= 120_000 && body > 0 && body <= 60_000;
  };
  const capsGood = 'const SKILL_AUTO_PROMPT_MAX_CHARS = 120_000; body.slice(0, Math.min(60_000, remaining));';
  t.mutation('auto-skill-inline-caps', inlineCapContract, capsGood, capsGood.replace('60_000', '600_000'));

  const good = `---
name: autism-mode
description: Use for obsessive research when factual correctness matters and there must be no guessing.
triggers:
  - "autism[ -]?mode"
  - "be autistic about this"
  - "no guessing"
  - "reverse engineer this"
---
body`;
  t.mutation('catch-all-skill-trigger', boundedAutismTriggers, good, good.replace('"autism[ -]?mode"', '".*"'));
  t.mutation(
    'safe-host-must-accept-noncapturing-groups',
    safeTriggerHostContract,
    sources.main,
    sources.main.replace('/\\(\\?(?!:)/', '/\\(\\?/'),
  );
  t.mutation(
    'safe-host-must-reject-lookarounds',
    safeTriggerHostContract,
    sources.main,
    sources.main.replace(
      "if (/\\(\\?(?!:)/.test(pattern) || /\\\\[1-9]/.test(pattern)) return false;",
      "if (/\\\\[1-9]/.test(pattern)) return false;",
    ),
  );
  return t.finish();
}

const RUNNERS = {
  catalog: runCatalog,
  aliases: runAliases,
  'request-shape': runRequestShape,
  'opus-safety-fallback': runOpusSafetyFallback,
  'fable-fallback': runFableFallback,
  'pwa-parity': runPwaParity,
  'route-defaults': runRouteDefaults,
  'verifier-daemon': runVerifierDaemon,
  'trigger-parity': runTriggerParity,
  skill: runSkill,
};

function parseArgs(argv) {
  if (argv.length === 0) return CASE_NAMES;
  if (argv.length === 2 && argv[0] === '--case' && CASE_NAMES.includes(argv[1])) return [argv[1]];
  process.stderr.write(`usage: node scripts/check-opus5-wave.mjs [--case ${CASE_NAMES.join('|')}]\n`);
  process.exit(2);
}

const requested = parseArgs(process.argv.slice(2));
const results = requested.map((name) => RUNNERS[name]());
let failed = 0;
let assertions = 0;
let mutations = 0;
let mutationFixtures = 0;
for (const result of results) {
  assertions += result.assertions;
  mutations += result.mutations;
  mutationFixtures += result.mutationFixtures;
  if (result.failures.length === 0) {
    process.stdout.write(`PASS ${result.caseName} (${result.assertions} assertions, ${result.mutations} mutation fixture${result.mutations === 1 ? '' : 's'} killed)\n`);
  } else {
    failed += 1;
    process.stderr.write(`FAIL ${result.caseName} (${result.failures.length}/${result.assertions} assertions failed)\n`);
    for (const failure of result.failures) process.stderr.write(`  - ${failure}\n`);
  }
}
process.stdout.write(`MUTATION ${mutations}/${mutationFixtures} killed | CASES ${requested.length - failed}/${requested.length} passed | ASSERTIONS ${assertions}\n`);
if (failed > 0) process.exit(1);
