#!/usr/bin/env node
                                                                                   
                                                                                  
  
                                                      

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };

                                                                           
                                                                                
                                                                                 
function renderedInsideArticleLiveRegion(chatSource) {
  const sf = ts.createSourceFile('ChatPane.tsx', chatSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let node = null;
  const walk = (n) => {
    if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(sf) === 'TurnProgressIndicator') node = n;
    n.forEachChild(walk);
  };
  walk(sf);
  if (!node) return false;                                                        
  for (let p = node.parent; p; p = p.parent) {
    if (!ts.isJsxElement(p)) continue;
    const isArticle = p.openingElement.attributes.properties.some(
      (a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'role' && /article/.test(a.initializer?.getText(sf) ?? ''),
    );
    if (isArticle) return true;
  }
  return false;
}

const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION
  || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

let thinking = read('src/components/chat/ThinkingRow.tsx');
let chat = read('src/components/ChatPane.tsx');
let app = read('src/App.tsx');

if (fixture === 'missing-empty-thinking-status') {
  const mutated = thinking.replace('data-empty-thinking-status', 'data-fixture-missing-empty-thinking-status');
  if (mutated === thinking) throw new Error('fixture setup failed: empty-thinking marker not found');
  thinking = mutated;
} else if (fixture === 'missing-live-turn-progress') {
  const mutated = chat.replace('data-turn-progress', 'data-fixture-missing-turn-progress');
  if (mutated === chat) throw new Error('fixture setup failed: live-progress marker not found');
  chat = mutated;
} else if (fixture === 'missing-wake-progress') {
  const handlerAt = app.indexOf('const offResumed = window.api.claude.onResumedTurn');
  const handlerEnd = handlerAt < 0 ? -1 : app.indexOf('const offBehaviorEpoch', handlerAt);
  const handler = handlerAt >= 0 && handlerEnd > handlerAt ? app.slice(handlerAt, handlerEnd) : '';
  const mutatedHandler = handler.replace('state.upsertToolCall(sessionId, requestId, {', 'state.fixtureUpsertToolCall(sessionId, requestId, {');
  if (!handler || mutatedHandler === handler) throw new Error('fixture setup failed: wake tool-progress wiring not found');
  app = app.slice(0, handlerAt) + mutatedHandler + app.slice(handlerEnd);
} else if (fixture === 'missing-terminal-empty-state') {
  const mutated = chat.replace('data-empty-turn', 'data-fixture-missing-empty-turn');
  if (mutated === chat) throw new Error('fixture setup failed: terminal-empty marker not found');
  chat = mutated;
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

const sessions = read('src/stores/sessions.ts');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));

                                                                                 
assert(thinking.includes('data-empty-thinking-status'),
  'ThinkingRow: empty reasoning has no explicit expanded status body');
assert(thinking.includes('Reasoning is happening provider-side')
  && thinking.includes('This model is not streaming a summary')
  && thinking.includes('Elapsed'),
  'ThinkingRow: empty reasoning status must be honest and include elapsed time');
assert(/open\s*&&\s*\([^]*text\.length\s*>\s*0[^]*:[^]*data-empty-thinking-status/.test(thinking),
  'ThinkingRow: open state does not structurally choose text OR the non-empty status body');
assert(thinking.includes('Thought for') && thinking.includes('text.length > 0'),
  'ThinkingRow: streamed reasoning lost the settled Thought-for label/text path');

                                                                                               
assert(types.includes('lastObservableAt?: number'),
  'Message: missing renderer-owned lastObservableAt progress timestamp');
assert(sessions.includes('lastObservableAt: Date.now()')
  && sessions.includes('...(chunk ? { lastObservableAt: now } : {})')
  && (sessions.match(/lastObservableAt: now/g) || []).length >= 2,
  'sessions store: visible text/thinking/tool events do not advance lastObservableAt, or empty thinking falsely does');
assert(chat.includes('const LAST_OUTPUT_WARN_MS = 45_000'),
  'ChatPane: live-turn silence warning threshold is not 45 seconds');
const progressAt = chat.indexOf('function TurnProgressIndicator');
const progressEnd = progressAt < 0 ? -1 : chat.indexOf('// Collapsible extended-thinking', progressAt);
const progress = progressAt >= 0 && progressEnd > progressAt ? chat.slice(progressAt, progressEnd) : '';
assert(chat.includes('data-turn-progress')
  && chat.includes('no output for')
  && chat.includes('turn still active')
  && chat.includes('live - waiting'),
  'ChatPane: live progress indicator lacks honest waiting/recent/silent-active copy');
assert(progress && !progress.includes('aria-live') && !progress.includes('role="status"'),
  'ChatPane: progress timer added a second live region that would announce every tick');
assert(chat.includes('const lastTool = message.toolCalls?.at(-1)')
  && chat.includes('message.toolCalls?.length || 0'),
  'ChatPane: live progress indicator lost last-tool name or tool count');
assert(/setInterval\([^]*1_000\)[^]*return\s*\(\)\s*=>\s*clearInterval/.test(chat),
  'ChatPane: live progress must use one 1s interval with unmount cleanup');
assert(/!isUser\s*&&\s*m\.streaming\s*&&\s*<TurnProgressIndicator message=\{m\}/.test(chat),
  'MessageBubble: progress indicator is not rendered for every streaming assistant message');
const bubbleAt = chat.indexOf('const MessageBubble = memo');
const bubble = bubbleAt >= 0 ? chat.slice(bubbleAt) : '';
                                                                              
                                                                            
                                                                           
                                                                           
                                                                                 
                                                                            
                                                                            
                                                                                 
                                                                            
assert(bubble.indexOf('<TurnProgressIndicator message={m} />') >= 0,
  'MessageBubble: progress indicator render site missing from the message bubble');
assert(!renderedInsideArticleLiveRegion(chat),
  'MessageBubble: ticking progress indicator must stay outside the streaming article live region');

                                                                                     
const resumedAt = app.indexOf('const offResumed = window.api.claude.onResumedTurn');
const resumedEnd = resumedAt < 0 ? -1 : app.indexOf('const offBehaviorEpoch', resumedAt);
const resumed = resumedAt >= 0 && resumedEnd > resumedAt ? app.slice(resumedAt, resumedEnd) : '';
assert(resumed.includes('streaming: true')
  && resumed.includes("phase === 'thinking'")
  && resumed.includes('state.appendThinking(sessionId, requestId, thinkingText)')
  && resumed.includes('state.upsertToolCall(sessionId, requestId, {')
  && resumed.includes('await state.checkpointToolResult(sessionId, requestId, requestId, {'),
  'App resumed-turn path does not create a streaming message and route both tool events through the shared store');

                                                                        
assert(chat.includes('const messages = liveMessages;'),
  'MessageList: finalized empty assistant turns are still filtered out');
assert(chat.includes('data-empty-turn')
  && chat.includes('Turn ended with no output')
  && /<Button[^>]*onClick=\{onRegenerate\}[^>]*>\s*Retry\s*<\/Button>/.test(chat),
  'MessageBubble: terminal empty state is not explicit and retryable');

if (!fixture) {
  assert(pkg.scripts?.['check:turn-progress-liveness'] === 'node scripts/check-turn-progress-liveness.mjs',
    'package.json: check:turn-progress-liveness is not registered');
}

if (failures.length) {
  console.error(`check-turn-progress-liveness: ${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-turn-progress-liveness: OK - 4/4 behaviors guarded (empty reasoning status, live silence/tool progress, wake parity, terminal empty Retry).');
