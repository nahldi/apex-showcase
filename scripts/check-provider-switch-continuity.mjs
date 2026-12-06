import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const originals = {
  chat: fs.readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n'),
  continuity: fs.readFileSync(path.join(root, 'electron/continuityDigest.ts'), 'utf8').replace(/\r\n/g, '\n'),
  main: fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n'),
};

function between(source, start, end, label) {
  const a = source.indexOf(start);
  const b = a < 0 ? -1 : source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) return { text: '', error: label + ' region missing' };
  return { text: source.slice(a, b), error: '' };
}

function verify(sources) {
  const issues = [];
  const toolProvider = between(sources.chat, 'let lastToolProvider:', 'const providerSwitched', 'lastToolProvider');
  if (toolProvider.error) issues.push(toolProvider.error);
  else {
    if (!/m\.role !== 'assistant'/.test(toolProvider.text) || !/m\.toolCalls/.test(toolProvider.text)) issues.push('lastToolProvider does not inspect prior assistant tool turns');
    if (/m\.error/.test(toolProvider.text)) issues.push('lastToolProvider drops failed assistant tool turns');
  }

  const toolIds = between(sources.chat, 'const priorToolCallIds:', 'let carriedToolImages:', 'priorToolCallIds');
  if (toolIds.error) issues.push(toolIds.error);
  else {
    if (!/for \(const m of fresh\.messages\)/.test(toolIds.text) || !/priorToolCallIds\.push\(c\.id\)/.test(toolIds.text)) issues.push('prior tool ids are not collected across the full session');
    if (/m\.error/.test(toolIds.text)) issues.push('priorToolCallIds drops failed assistant tool turns');
  }

  if (!/priorToolCallIds\.slice\(-120\)/.test(sources.chat)) issues.push('tool image carry is not bounded to the last 120 ids');
  if (!/priorToolCallIds\.length > 120\b/.test(sources.chat) || !/callId: 'truncation-notice'/.test(sources.chat)) issues.push('120-image truncation is not disclosed');
  if (!/const priorProviderError = providerSwitched/.test(sources.chat) || !/previous provider's last assistant turn ended with this error/.test(sources.chat)) issues.push('provider failure is not carried as non-user-authored switch context');

  for (const field of ['provider', 'model', 'effort']) {
    if (!new RegExp(field + ": typeof j\\." + field + " === 'string'").test(sources.continuity)) issues.push('digest readback drops ' + field);
    if (!new RegExp(field + ': partial\\.' + field + ' \\?\\? base\\.' + field).test(sources.continuity)) issues.push('digest merge drops ' + field);
  }
  if (!/todos: asTodos\(j\.todos\)/.test(sources.continuity) || !/todos: partial\.todos/.test(sources.continuity)) issues.push('digest readback/merge drops structured todos');
  if (!/workers: asWorkers\(j\.workers\)/.test(sources.continuity) || !/workers: partial\.workers/.test(sources.continuity)) issues.push('digest readback/merge drops structured workers');
  const build = between(sources.main, 'function buildContinuityUpdate(', '// Lane D:', 'buildContinuityUpdate');
  if (build.error) issues.push(build.error);
  else {
    if (!/todos: structuredTodos/.test(build.text)) issues.push('buildContinuityUpdate does not preserve structured todos');
    if (!/const workers = activeWorkerRosterForSession\(sessionId\)/.test(build.text) || !/\n\s+workers,\n/.test(build.text)) issues.push('buildContinuityUpdate does not preserve the active worker roster');
    if (!/provider: lastProvider[\s\S]*model: lastModel[\s\S]*effort: lastEffort/.test(build.text)) issues.push('buildContinuityUpdate drops provider/model/effort');
  }
  return issues;
}

function nthReplace(source, needle, replacement, nth) {
  let from = 0;
  let at = -1;
  for (let i = 0; i <= nth; i++) {
    at = source.indexOf(needle, from);
    if (at < 0) throw new Error('mutation anchor missing: ' + needle);
    from = at + needle.length;
  }
  return source.slice(0, at) + replacement + source.slice(at + needle.length);
}

const baseline = verify(originals);
if (baseline.length) {
  console.error('check-provider-switch-continuity FAIL:');
  baseline.forEach((x) => console.error('  ' + x));
  process.exit(1);
}

const skip = "m.id === assistantId || m.role !== 'assistant' || m.streaming";
const mutants = [
  ['failed provider turn dropped from provider detection', { ...originals, chat: nthReplace(originals.chat, skip, skip + ' || m.error', 0) }],
  ['failed provider turn dropped from tool-id collection', { ...originals, chat: nthReplace(originals.chat, skip, skip + ' || m.error', 1) }],
  ['image cap changed', { ...originals, chat: originals.chat.replace('priorToolCallIds.slice(-120)', 'priorToolCallIds.slice(-12)') }],
  ['truncation disclosure disabled', { ...originals, chat: originals.chat.replace('priorToolCallIds.length > 120', 'priorToolCallIds.length > 1200') }],
  ['provider error carry disabled', { ...originals, chat: originals.chat.replace('const priorProviderError = providerSwitched', 'const priorProviderError = false') }],
  ['provider readback removed', { ...originals, continuity: originals.continuity.replace("provider: typeof j.provider === 'string' ? j.provider : undefined,", '') }],
  ['model merge removed', { ...originals, continuity: originals.continuity.replace('model: partial.model ?? base.model,', 'model: base.model,') }],
  ['todo readback removed', { ...originals, continuity: originals.continuity.replace('todos: asTodos(j.todos),', 'todos: [],') }],
  ['worker readback removed', { ...originals, continuity: originals.continuity.replace('workers: asWorkers(j.workers),', 'workers: [],') }],
  ['structured todos removed from main digest', { ...originals, main: originals.main.replace('todos: structuredTodos,', 'todos: [],') }],
  ['worker roster removed from main digest', { ...originals, main: originals.main.replace('const workers = activeWorkerRosterForSession(sessionId).slice(0, 20).map((worker) => ({', 'const workers = ([] as any[]).map((worker) => ({') }],
];

const survived = [];
for (const [name, sources] of mutants) {
  if (verify(sources).length === 0) survived.push(name);
}
if (survived.length) {
  console.error('check-provider-switch-continuity mutation failure:');
  survived.forEach((x) => console.error('  ' + x));
  process.exit(1);
}

console.log(`check-provider-switch-continuity OK (${mutants.length}/${mutants.length} mutations bitten; failed-turn tools/errors + structured digest survive switches)`);
