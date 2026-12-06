                                                                            
                                                                                
                                                                            
                                                                                
                                                                         
                                                                                  
                                                                                
                                                                                
                                                                             
                                                                          
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const fail = (msg) => {
  console.error(`check-steer-no-stall: FAIL - ${msg}`);
  process.exit(1);
};

                                                                             
if (!/STEER_WAKE_MARKER/.test(main)) fail('the stream loop must have a STEER_WAKE marker');
if (!/steerOrNotePending\(\)\s*&&\s*silent > STEER_QUIET_MS/.test(main)) {
  fail('the idle interval must resolve STEER_WAKE when a steer/agent-note is pending and the stream is quiet');
}
if (!/steerOrNotePending[\s\S]{0,160}pendingSteers\.get\([\s\S]{0,80}pendingAgentNotes\.get/.test(main)) {
  fail('steerOrNotePending must check BOTH pendingSteers and pendingAgentNotes');
}
                                                                         
if (!/res === STEER_WAKE_MARKER\)\s*\{[\s\S]{0,260}break;/.test(main)) {
  fail('the read loop must break (normal completion) on STEER_WAKE, not reset');
}
                                                                                
const wakeBlock = main.match(/res === STEER_WAKE_MARKER\)\s*\{[\s\S]{0,260}?break;/);
if (wakeBlock && /midStreamRetryable/.test(wakeBlock[0])) {
  fail('STEER_WAKE must not set midStreamRetryable (that resets + wipes the bubble)');
}

                                                                             
                                                                              
                                                                             
                                                                               
                                                                                  
if (!/!hasToolUse && stopReason !== 'pause_turn'\)\s*\{[\s\S]{0,600}pendingSteers\.get\(payload\.requestId\)[\s\S]{0,1600}continue/.test(main)) {
  fail('the agentic loop must do one more round when a steer is pending (so the steer injects instead of the turn ending)');
}

console.log('check-steer-no-stall: OK');
