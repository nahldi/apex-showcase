import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const original = {
  chat: fs.readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n'),
  sessions: fs.readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8').replace(/\r\n/g, '\n'),
  app: fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8').replace(/\r\n/g, '\n'),
  phone: fs.readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8').replace(/\r\n/g, '\n'),
  main: fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n'),
};

function failures(s) {
  const out = [];
  const need = (ok, label) => { if (!ok) out.push(label); };
  need(/const currentProvider:[^\n]+session\.provider[^\n]+providerForModel\(effectiveModelId\)/.test(s.chat), 'ChatPane header derives provider from authoritative session/model');
  need(/setModel\(id, model, provider\)[\s\S]{0,220}?const patch: Partial<Session> = \{ model, provider: nextProvider \}/.test(s.sessions), 'sessions store persists model and provider in one patch');
  need(/id: s\.id, title: s\.title \|\| 'Untitled', model: s\.model, effort: s\.effort/.test(s.app), 'mobile session list carries the authoritative model');
  need(/if \(f\.model != null\) state\.openModel = f\.model;[\s\S]{0,1400}?updateChatHeaderChips\(\)/.test(s.phone), 'phone applies pushed model before refreshing the chat header');
  const runtimeBlock = s.main.slice(s.main.indexOf("if (name === 'get_runtime')"), s.main.indexOf("if (name === 'brain')"));
  need(/const liveTruth = activeSessionLiveModel\(sessionId\);[\s\S]{0,220}?model = liveTruth\.model;[\s\S]{0,220}?liveTruth\?\.provider/.test(runtimeBlock), 'get_runtime reports the active loop model/provider instead of stale disk metadata');
  return out;
}

const baseline = failures(original);
if (baseline.length) {
  console.error('check-provider-model-header FAIL:');
  baseline.forEach((failure) => console.error('  ' + failure));
  process.exit(1);
}

const mutants = [
  ['store provider goes stale', { ...original, sessions: original.sessions.replace('const patch: Partial<Session> = { model, provider: nextProvider };', 'const patch: Partial<Session> = { model, provider: s?.provider };') }],
  ['desktop header ignores stored provider', { ...original, chat: original.chat.replace('session.provider || currentModel?.provider || providerForModel(effectiveModelId)', 'currentModel?.provider || providerForModel(effectiveModelId)') }],
  ['relay list drops model', { ...original, app: original.app.replace("model: s.model, effort: s.effort", "model: '', effort: s.effort") }],
  ['phone header keeps old model', { ...original, phone: original.phone.replace('if (f.model != null) state.openModel = f.model;', 'if (f.model != null) void f.model;') }],
  ['get_runtime ignores active loop truth', { ...original, main: original.main.replace('const liveTruth = activeSessionLiveModel(sessionId);', 'const liveTruth = null;') }],
];
const survived = mutants.filter(([, mutant]) => failures(mutant).length === 0).map(([name]) => name);
if (survived.length) {
  console.error('check-provider-model-header mutation failure:');
  survived.forEach((name) => console.error('  ' + name));
  process.exit(1);
}
console.log(`check-provider-model-header OK (${mutants.length}/${mutants.length} mutations bitten; desktop + relay + phone use the authoritative model/provider)`);
