import fs from 'node:fs';
import ts from 'typescript';

const usageMeter = fs.readFileSync('src/components/UsageMeter.tsx', 'utf8');
const usageModal = fs.readFileSync('src/components/UsageModal.tsx', 'utf8');
const sessionsBar = fs.readFileSync('src/components/SessionsBar.tsx', 'utf8');
const chatPane = fs.readFileSync('src/components/ChatPane.tsx', 'utf8');
const contextMeter = fs.readFileSync('src/components/chat/ContextMeter.tsx', 'utf8');
const helper = fs.readFileSync('src/lib/usageWindows.ts', 'utf8');
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(helper.includes('parseAnthropicRateLimitWindows'), 'shared usage parser must exist');
assert(helper.includes('parseOpenAIRateLimitWindows'), 'OpenAI usage parser must exist');
assert(usageMeter.includes('ProviderBubble'), 'top usage meter must render provider bubbles');
assert(usageMeter.includes('Codex/OpenAI usage'), 'top usage meter must include Codex/OpenAI bubble');
function apiCallNames(source, fileName) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node)) names.add(node.expression.getText(sourceFile).replace(/\s+/g, ''));
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return names;
}

function topOpenAIUsageProblems(source) {
  const calls = apiCallNames(source, 'UsageMeter.tsx');
  const sourceFile = ts.createSourceFile('UsageMeter.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let openAIUsageEffect = null;
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'useEffect') {
      const effectText = node.getText(sourceFile).replace(/\s+/g, '');
      if (effectText.includes('window.api.usage.openai.get')) openAIUsageEffect = effectText;
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  const problems = [];
  if (!calls.has('window.api.usage.openai.get')) problems.push('top usage meter must seed OpenAI usage state');
  if (!calls.has('window.api.usage.openai.onChanged')) problems.push('top usage meter must subscribe to OpenAI usage changes');
  if (!openAIUsageEffect?.includes('window.api.openai.rateLimits')) {
    problems.push('top usage meter must seed a live OpenAI rate-limit refresh without hover');
  }
  return problems;
}

const topUsageProblems = topOpenAIUsageProblems(usageMeter);
for (const problem of topUsageProblems) assert(false, problem);
const usageMutations = [
  ['remove OpenAI usage seed', (source) => source.replace('window.api.usage.openai\n      .get()', 'window.api.usage.openai\n      .peek()')],
  ['remove OpenAI usage subscription', (source) => source.replace('window.api.usage.openai.onChanged', 'window.api.usage.openai.offChanged')],
  ['remove OpenAI live refresh', (source) => source.replace('window.api.openai.rateLimits()', 'window.api.openai.cachedRateLimits()')],
];
for (const [label, mutate] of usageMutations) {
  const mutant = mutate(usageMeter);
  assert(mutant !== usageMeter && topOpenAIUsageProblems(mutant).length > 0, `mutation survived: ${label}`);
}
assert(usageMeter.includes('window.api.openai.rateLimits().catch'), 'top OpenAI usage bubble must seed a live rate-limit refresh without hover');
assert(usageMeter.includes('conic-gradient') && usageMeter.includes('Math.round(fill * 100)'), 'top provider bubbles must visibly show live 0-100 fill without hover');
assert(!usageMeter.includes('w-10 h-1.5'), 'top usage meter must not render the old bar');
assert(usageModal.includes('Provider usage'), 'Usage modal must lead with provider usage');
assert(usageModal.includes('Codex / OpenAI'), 'Usage modal must show Codex/OpenAI separately');
assert(usageModal.includes('usage.openai.get') && usageModal.includes('usage.openai.onChanged'), 'Usage modal must subscribe to OpenAI usage data');
assert(!usageModal.includes('Current session'), 'Usage modal must not lead to session context');
assert(!usageModal.includes('Context window'), 'Usage modal must not own context-window display');
assert(sessionsBar.includes("detail: { sessionId: s.id }"), 'session context bubble must target a session');
assert(!sessionsBar.includes('absolute inset-x-0 bottom-0 h-[2px]'), 'session context must not be a bottom bar');
assert(sessionsBar.includes('conic-gradient') && sessionsBar.includes('ctxPct * 360'), 'session context bubble must visibly show live 0-100 fill without hover');
assert(chatPane.includes('detail?.sessionId'), 'context event handler must accept sessionId detail');
                                                                              
                                                            
assert(chatPane.includes('<ContextMeter'), 'ChatPane must render the ContextMeter ring');
                                                                           
                                                                              
                                                                          
assert(contextMeter.includes('ArcMeter'), 'chat context indicator must be a radial arc gauge, not a bar');
assert(!/Provider usage bubbles/.test(roadmap), 'wired provider usage bubbles must not remain as live backlog');
assert(/Codex\/OpenAI provider foundation/.test(done) && /usage:openai/.test(done), 'done ledger must record OpenAI usage wiring');

console.log(`usage bubbles contract checks passed (${usageMutations.length} mutations)`);
