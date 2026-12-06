                                              
  
                                                                                
                                                                                
                                                                       
                                                                          
                                                                             
import fs from 'node:fs';

function read(f) {
  return fs.readFileSync(f, 'utf8');
}
let bad = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL: ' + msg);
    bad = 1;
  }
}

const state = read('src/lib/collapseState.ts');
const think = read('src/components/chat/ThinkingRow.tsx');
const group = read('src/components/chat/ToolGroup.tsx');
const block = read('src/components/chat/ToolCallBlock.tsx');
const chat = read('src/components/ChatPane.tsx');

                                                                                                                         
assert(/export function isExpanded\(/.test(state), 'collapseState must export isExpanded()');
assert(/export function setExpanded\(/.test(state), 'collapseState must export setExpanded()');
assert(/export function usePersistedExpanded\(/.test(state), 'collapseState must export the usePersistedExpanded hook');
assert(/const CAP = \d+/.test(state), 'collapseState must FIFO-cap the persisted set (bounded, no wasted space)');
assert(/while \(order\.length > CAP\)/.test(state), 'collapseState must drop oldest keys past the cap');
assert(/const KEY = 'apex\.expandedBlocks'/.test(state), 'collapseState must use the apex.expandedBlocks localStorage key');
assert(/localStorage\.getItem\(KEY\)/.test(state) && /localStorage\.setItem\(KEY,/.test(state), 'collapseState must read + write the persisted set to localStorage');

                                                                                          
assert(
  /usePersistedExpanded\(id \? `think:\$\{id\}` : '', false\)/.test(think),
  'ThinkingRow must default collapsed + persist per message id (think:<id>)',
);
assert(!/useState\(streaming\)/.test(think), 'ThinkingRow must NOT auto-open while streaming (default collapsed)');
assert(/id=\{m\.id\}/.test(chat), 'ChatPane must thread the message id into ThinkingRow for persistence');

                                                                                               
assert(
  /usePersistedExpanded\(calls\[0\]\?\.id \? `toolgroup:\$\{calls\[0\]\.id\}` : '', false\)/.test(group),
  'ToolGroup must default collapsed + persist per group (toolgroup:<firstCallId>)',
);
assert(!/useState\(anyRunning \|\| single\)/.test(group), 'ToolGroup must NOT auto-open while running (default collapsed)');
assert(
  /usePersistedExpanded\(calls\[0\]\?\.id \? `reads:\$\{calls\[0\]\.id\}` : '', false\)/.test(group),
  'ReadStack must default collapsed + persist (reads:<firstCallId>)',
);
assert(
  /usePersistedExpanded\(tc\.id \? `tool:\$\{tc\.id\}` : '', initiallyExpanded\)/.test(block),
  'ToolCallBlock must persist per call id (tool:<callId>), fallback = initiallyExpanded',
);

if (bad) {
  console.error('\ncheck-collapse-persistence: FAILED');
  process.exitCode = 1;
} else {
  console.log('check-collapse-persistence: OK');
}
