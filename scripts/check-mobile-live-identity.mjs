import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function balancedFunction(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return '';
  const brace = source.indexOf('{', start);
  if (brace < 0) return '';
  let depth = 0;
  for (let i = brace; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}

function audit({ app, portal }) {
  const failures = [];
  const require = (ok, message) => { if (!ok) failures.push(message); };

  const plausibleSrc = balancedFunction(app, 'function plausibleThinkingStart(');
  require(!!plausibleSrc, 'PWA defines a timestamp plausibility gate tied to message time');
  if (plausibleSrc) {
    const ctx = {};
    vm.runInNewContext(`${plausibleSrc}; this.fn = plausibleThinkingStart;`, ctx);
    require(ctx.fn(1_784_912_998_082, 1_785_531_045_069) === false,
      'a week-old epoch is rejected for a newer assistant');
    require(ctx.fn(1_785_530_804_382, 1_785_530_791_407) === true,
      'a same-turn epoch close to message creation remains valid');
  }

  const norm = balancedFunction(app, 'function normMsg(');
  require((norm.match(/plausibleThinkingStart\(/g) || []).length >= 2,
    'cached mobile messages self-heal both desktop and phone-local reasoning epochs');
  const adopt = balancedFunction(app, 'function adoptThinkingStartedAt(');
  require(/plausibleThinkingStart\(/.test(adopt), 'live reasoning adoption rejects cross-message epochs');
  const preserve = balancedFunction(app, 'function preserveLocalProse(');
  require(/sameIdentity/.test(preserve), 'reconciliation names the equal-message identity invariant');
  if (plausibleSrc && preserve) {
    const ctx = {};
    vm.runInNewContext(`${plausibleSrc}; ${preserve}; this.fn = preserveLocalProse;`, ctx);
    const now = Date.now();
    const chosen = [{ id: 'current', role: 'assistant', content: '', thinking: '', ts: now, toolCalls: [] }];
    const local = [{ id: 'stale', role: 'assistant', content: 'local prose', thinking: '', ts: now,
      thinkingStartedAt: now - 1000, _thinkStart: now - 1000, toolCalls: [] }];
    const healed = ctx.fn(chosen, local, { streaming: true, assistantId: 'current' });
    require(healed[0].thinkingStartedAt == null && healed[0]._thinkStart == null,
      'positional prose recovery cannot transfer clocks across different message ids');
  }

  const newestSrc = balancedFunction(app, 'function newestAssistantIndexByTimestamp(');
  require(!!newestSrc, 'PWA has a timestamp-based fallback when live assistant identity is unavailable');
  if (newestSrc) {
    const ctx = {};
    vm.runInNewContext(`${newestSrc}; this.fn = newestAssistantIndexByTimestamp;`, ctx);
    const current = { id: 'current', role: 'assistant', ts: 200 };
    const staleTail = { id: 'stale', role: 'assistant', ts: 100 };
    require(ctx.fn([current, staleTail]) === 0, 'out-of-order old array tail cannot become the live assistant');
  }
  const credibleSrc = balancedFunction(app, 'function credibleActiveAssistantId(');
  require(!!credibleSrc, 'PWA rejects a stale assistant id advertised by an older desktop');
  if (newestSrc && credibleSrc) {
    const ctx = {};
    vm.runInNewContext(`${newestSrc}; ${credibleSrc}; this.fn = credibleActiveAssistantId;`, ctx);
    require(ctx.fn([
      { id: 'current', role: 'assistant', ts: 200 },
      { id: 'stale', role: 'assistant', ts: 100 },
    ], 'stale') === 'current', 'a newer assistant timestamp overrides a stale advertised id');
  }
  const seed = balancedFunction(app, 'function markSnapshotSettledForSeed(');
  require(/newestAssistantIndexByTimestamp\(snap\)/.test(seed),
    'seed settling uses newest timestamp rather than array tail when no id is available');

  const notify = balancedFunction(portal, 'notifySessionUpdated(');
  require(/const previousTurnId = this\.liveTurn\.get\(sessionId\);/.test(notify) &&
      /previousTurnId !== patch\.turnId/.test(notify) &&
      /liveAssistantId\.delete\(sessionId\)/.test(notify) && /liveThinkStart\.delete\(sessionId\)/.test(notify),
    'a changed turn id clears the previous assistant identity and reasoning epoch');
  const newestPortal = balancedFunction(portal, 'private newestAssistantByTimestamp(');
  require(!!newestPortal, 'portal has a newest-by-timestamp assistant selector');
  const openCase = portal.slice(portal.indexOf("case 'session.open':"), portal.indexOf("case 'session.stop':"));
  require(/this\.newestAssistantByTimestamp\(msgs, lastFinished\?\.assistantId\)/.test(openCase),
    'session.open fallback selects newest assistant by timestamp');
  return failures;
}

const sources = {
  app: read('mobile-portal/web/app.js'),
  portal: read('electron/mobilePortal.ts'),
};
const baseline = audit(sources);
if (baseline.length) {
  console.error('check-mobile-live-identity: FAIL');
  baseline.forEach((f) => console.error(`  - ${f}`));
  process.exit(1);
}

const mutations = [
  ['remove cache timestamp healing', { ...sources, app: sources.app.replace(
    '  if (!plausibleThinkingStart(out._thinkStart, out.ts)) delete out._thinkStart;\n  if (!plausibleThinkingStart(out.thinkingStartedAt, out.ts)) delete out.thinkingStartedAt;\n', '') }],
  ['allow cross-id reasoning-clock carry', { ...sources, app: sources.app.replace('const sameIdentity = !!(m.id && loc.id && m.id === loc.id);', 'const sameIdentity = true;') }],
  ['restore array-tail live selection', { ...sources, app: sources.app.replace('newestAssistantIndexByTimestamp(snap)', 'snap.length - 1') }],
  ['trust stale advertised assistant id', { ...sources, app: sources.app.replace(
    'if (!advertised || Number(newest.ts) > Number(advertised.ts)) return newest.id != null ? newest.id : advertisedId;',
    'if (!advertised) return newest.id != null ? newest.id : advertisedId;') }],
  ['retain identity across changed turns', { ...sources, portal: sources.portal.replace('const previousTurnId = this.liveTurn.get(sessionId);', 'const previousTurnId = patch.turnId;') }],
  ['restore portal reverse-array fallback', { ...sources, portal: sources.portal.replace('this.newestAssistantByTimestamp(msgs, lastFinished?.assistantId)', "[...msgs].reverse().find((m) => m && m.role === 'assistant')") }],
];
for (const [name, mutant] of mutations) {
  const failures = audit(mutant);
  if (!failures.length) {
    console.error(`check-mobile-live-identity: mutation survived: ${name}`);
    process.exit(1);
  }
  console.log(`  ok - mutation rejected: ${name}`);
}
console.log('check-mobile-live-identity: PASS');
