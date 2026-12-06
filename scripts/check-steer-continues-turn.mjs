#!/usr/bin/env node
   
                                                                                  
                
  
                                                                               
                                                                                
                                                                              
                                                                          
                                                                         
                                                                         
  
                                                              
                                                                              
                                                                     
                                                                           
                                                                                 
                                                                       
                                              
                                                                        
                                                                            
                                   
                                                                           
                                                 
   
import { readFileSync } from 'node:fs';

const main = readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL: ' + msg); };
const ok = (msg) => console.log('  ok: ' + msg);

                                                                                                                     
                                                                           
                                  
const makeCondRe = () => /\(\(\(pendingAgentNotes\.get\(payload\.requestId\)\?\.length \?\? 0\) > 0\) &&\s*\n\s*hasFreshPendingAgentNotes\(payload\.requestId\)\) \|\|\s*\n\s*\(pendingSteers\.get\(payload\.requestId\)\?\.length \?\? 0\) > 0\s*\n\s*\)/g;
const condHits = [...main.matchAll(makeCondRe())];
if (!condHits.length) fail('main.ts: steer/note re-loop condition not found (loop refactored? update this guard deliberately)');
let carriedBlock = null;
for (const hit of condHits) {
  const after = main.slice(hit.index + hit[0].length, hit.index + hit[0].length + 2200);
  const contIdx = after.indexOf('continue;');
  if (contIdx < 0) continue;                                                 
  const between = after.slice(0, contIdx);
                                                                              
                                                                  
  const code = between.replace(/\/\/[^\n]*/g, '').trim();
  if (code === '' || code === '{') { fail('main.ts: steer/note re-loop is a BARE continue again — the turn RESTARTS on every steer (bug is back)'); carriedBlock = between; break; }
  if (!/const steerCarry = finalContent\.filter/.test(between)) { fail('main.ts: steer re-loop no longer builds an assistant carry from finalContent'); carriedBlock = between; break; }
  if (!/messages = \[\.\.\.messages, \{ role: 'assistant', content: steerCarry \}\];/.test(between)) { fail("main.ts: steer re-loop no longer appends the assistant carry to messages before continuing"); carriedBlock = between; break; }
  carriedBlock = between;
  break;
}
if (carriedBlock === null && condHits.length) fail('main.ts: found the re-loop condition but no continue; after it — structure changed, update this guard deliberately');
if (failures === 0) ok('main.ts: steer/note re-loop appends assistant carry before continue');
{
  const freshnessNeedle =
    '(((pendingAgentNotes.get(payload.requestId)?.length ?? 0) > 0) &&\n' +
    '            hasFreshPendingAgentNotes(payload.requestId))';
  const freshnessMutant = main.replace(
    freshnessNeedle,
    '((pendingAgentNotes.get(payload.requestId)?.length ?? 0) > 0)',
  );
  if (freshnessMutant === main) fail('main.ts: pending-note freshness mutation anchor is stale');
  else if ([...freshnessMutant.matchAll(makeCondRe())].length) {
    fail('main.ts: stale/legacy pending-note re-loop mutation escaped the guard');
  } else if (failures === 0) {
    ok('main.ts: stale/legacy notes cannot re-loop; freshness-gate mutation is killed');
  }
}

                                                                                                         
const filtM = main.match(/const steerCarry = finalContent\.filter\(\(b: any\) =>\s*([\s\S]*?)\);\n/);
let carryOf = null;
if (!filtM) fail('main.ts: could not extract the steerCarry filter expression');
else {
  try {
    carryOf = (0, eval)(`(finalContent) => finalContent.filter((b) => ${filtM[1]})`);
  } catch (e) { fail('main.ts: steerCarry filter failed to evaluate: ' + e.message); }
}
if (carryOf) {
  const signed = { type: 'thinking', thinking: 'plan', signature: 'sig123' };
  const unsigned = { type: 'thinking', thinking: 'cut mid-stream', signature: '' };
  const text = { type: 'text', text: 'half of my answer so far' };
  const emptyText = { type: 'text', text: '   ' };
  const toolUse = { type: 'tool_use', id: 't1', name: 'bash', input: {} };
  const redacted = { type: 'redacted_thinking', data: 'xx' };
  const carry = carryOf([unsigned, text, emptyText, toolUse, signed, redacted]);
  if (carry.includes(unsigned)) fail('carry filter: UNSIGNED thinking block carried — the API rejects it (steer would 400 the continued turn)');
  if (!carry.includes(text)) fail('carry filter: non-empty text block dropped — the model loses its own partial answer');
  if (carry.includes(emptyText)) fail('carry filter: empty text block carried — the API rejects empty text blocks');
  if (carry.includes(toolUse)) fail('carry filter: dangling tool_use carried without a tool_result — invalid thread');
  if (!carry.includes(signed)) fail('carry filter: signed thinking block dropped');
  if (!carry.includes(redacted)) fail('carry filter: redacted_thinking dropped');
  if (carryOf([emptyText, unsigned]).length !== 0) fail('carry filter: an all-invalid round must carry NOTHING (no empty assistant message)');
  if (failures === 0) ok('carry filter: keeps text + signed/redacted thinking, drops unsigned thinking / empty text / dangling tool_use');
}

                                                                                                                     
if (carryOf) {
                                                                             
                                                                
  const drain = (msgs, note) => {
    const wrapped = { type: 'text', text: note };
    const last = msgs[msgs.length - 1];
    if (last && last.role === 'user') {
      const content = Array.isArray(last.content) ? last.content : [{ type: 'text', text: String(last.content) }];
      return [...msgs.slice(0, -1), { ...last, content: [...content, wrapped] }];
    }
    return [...msgs, { role: 'user', content: [wrapped] }];
  };
  const history = [{ role: 'user', content: [{ type: 'text', text: 'original prompt' }] }];
  const round = [{ type: 'text', text: 'partial answer before the steer' }];
                                      
  let msgs = history.slice();
  const carry = carryOf(round);
  if (carry.length) msgs = [...msgs, { role: 'assistant', content: carry }];
  msgs = drain(msgs, 'steer note');
  const shape = msgs.map((m) => m.role).join(',');
  if (shape !== 'user,assistant,user') fail(`simulation: post-steer thread is "${shape}", expected "user,assistant,user" — the steer does not CONTINUE the turn`);
  if (JSON.stringify(msgs[0]) !== JSON.stringify(history[0])) fail('simulation: the original user prompt was mutated by the steer (restart-style note gluing)');
                                                                                     
  const buggy = drain(history.slice(), 'steer note');
  if (buggy.length !== 1 || buggy[0].content.length !== 2) fail('simulation: buggy-baseline model drifted; update this guard deliberately');
  if (JSON.stringify(msgs) === JSON.stringify(buggy)) fail('simulation: fixed path is indistinguishable from the restart bug');
  if (failures === 0) ok('simulation: steer note lands as a NEW user turn after the carried assistant output (continue, not restart)');
}

                                                                                                            
if (!/codexBridge\.steerActiveTurn\(requestId, text, \{ assistantMessageId, mode \}\)/.test(main))
  fail('main.ts: claude:steer no longer tries the native Codex turn/steer first');
if (!/codex_queue_only/.test(main))
  fail('main.ts: the Codex queue-only steer fallback marker is gone');
if (failures === 0) ok('main.ts: Codex native-steer + queue fallback intact');

if (failures) { console.error(`\ncheck:steer-continues-turn FAILED (${failures})`); process.exit(1); }
console.log('check:steer-continues-turn PASS');
