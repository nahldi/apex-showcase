import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function block(source, start, end) {
  const from = source.indexOf(start);
  if (from < 0) return '';
  const to = source.indexOf(end, from + start.length);
  return to < 0 ? source.slice(from) : source.slice(from, to);
}

function validate(files) {
  const failures = [];
  const thinking = files.thinking;
  const chat = files.chat;
  const split = files.split;
  const app = files.app;

  if (/encrypted/i.test(thinking)) failures.push('thinking:no-encrypted-copy');
  if (!/if\s*\(\s*!text\s*&&\s*!streaming\s*\)\s*return null/.test(thinking)) {
    failures.push('thinking:hide-empty-settled-row');
  }
                                                                              
                                                                                 
                                  
                                                          
                                                                            
                                                                                     
                                                                                
  const gated = /open\s*&&\s*text\.length\s*>\s*0/.test(thinking);
  const branched = /open\s*&&\s*\(\s*[\s\S]{0,80}?text\.length\s*>\s*0\s*\?/.test(thinking);
  if (!gated && !branched) {
    failures.push('thinking:hide-empty-expanded-body');
  }
  if (!gated && branched && !/data-empty-thinking-status/.test(thinking)) {
    failures.push('thinking:empty-body-needs-honest-status');
  }

  const terminal = block(chat, 'function finishTerminalStream(', 'let cleanedUp = false;');
  if (!terminal) failures.push('terminal:shared-finalizer');
  if (!/finalizeMessage\(sId, assistantId, patch\)/.test(terminal)) failures.push('terminal:finalize-message');
  if (!/setSessionStreaming\(sId, false\)/.test(terminal)) failures.push('terminal:clear-session-flag');
  if (!/finally\s*\{[\s\S]*cleanup\(\)/.test(terminal)) failures.push('terminal:cleanup-finally');

  const done = block(chat, 'offFns.push(window.api.claude.onDone(reqId', 'offFns.push(window.api.claude.onError(reqId');
  if (!/finishTerminalStream\(\)/.test(done)) failures.push('terminal:done-textless-safe');
  const error = block(chat, 'onError(reqId, (err) => {', '// Steer lifecycle');
  if (!/finishTerminalStream\([^)]*\)/.test(error)) failures.push('terminal:error-textless-safe');
  const invokeFailure = block(chat, 'if (invokeResult?.ok === false && !cleanedUp)', 'return true;');
  if (!/finishTerminalStream\(/.test(invokeFailure)) failures.push('terminal:invoke-failure-safe');

  if (!/focusedSessionId/.test(split)) failures.push('focus:focused-leaf-state');
  if (!/onFocusCapture=/.test(split)) failures.push('focus:keyboard-focus-capture');
  if (!/onPointerDownCapture=/.test(split)) failures.push('focus:pointer-focus-capture');
  if (!/isFocused/.test(split)) failures.push('focus:focused-leaf-contract');
  if (!/renderLeaf=\{\(sessionId, ownerLabel, onClose, isPrimary, isFocused\)/.test(app)) {
    failures.push('focus:app-receives-focused-leaf');
  }
  if (!/registerCommandFocus=\{isFocused\s*\?/.test(app)) {
    failures.push('focus:controls-use-focused-leaf');
  }

  return failures;
}

const files = {
  thinking: read('src/components/chat/ThinkingRow.tsx'),
  chat: read('src/components/ChatPane.tsx'),
  split: read('src/components/SplitContainer.tsx'),
  app: read('src/App.tsx'),
};

const failures = validate(files);
if (failures.length) {
  console.error('stream lifecycle renderer guard failed:\n' + failures.map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}

                                                                                    
const mutations = [
  ['thinking private copy', 'thinking', /const liveSec/, "const privateCopy = 'encrypted';\n  const liveSec", 'thinking:no-encrypted-copy'],
  ['thinking copy', 'thinking', /if\s*\(\s*!text\s*&&\s*!streaming\s*\)\s*return null/, 'const settledEmpty = true;', 'thinking:hide-empty-settled-row'],
  ['terminal store clear', 'chat', /try \{ setSessionStreaming\(sId, false\); \}/, 'void sId;', 'terminal:clear-session-flag'],
  ['terminal done', 'chat', /finishTerminalStream\(\)/, 'void assistantId;', 'terminal:done-textless-safe'],
  ['split pointer focus', 'split', /onPointerDownCapture=\{[^\n]+/, '', 'focus:pointer-focus-capture'],
  ['app focused routing', 'app', /registerCommandFocus=\{isFocused\s*\?/, 'registerCommandFocus={isPrimary ?', 'focus:controls-use-focused-leaf'],
];

for (const [name, key, pattern, replacement, expected] of mutations) {
  const mutated = { ...files, [key]: files[key].replace(pattern, replacement) };
  if (mutated[key] === files[key]) {
    console.error('mutation setup failed: ' + name);
    process.exit(1);
  }
  const mutatedFailures = validate(mutated);
  if (!mutatedFailures.includes(expected)) {
    console.error('mutation survived: ' + name + ' (expected ' + expected + ')');
    process.exit(1);
  }
}

console.log('stream lifecycle renderer guard passed (3 contracts, 6 mutation teeth)');
