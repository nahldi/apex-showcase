                                                                                 
                                                                                  
                                                                               
                                                                                   
                                                                                 
                                                                                
                                                                                  
                                                                                 
                                                     
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const meter = readFileSync(path.join(root, 'src/components/chat/ContextMeter.tsx'), 'utf8');

const fail = (msg) => {
  console.error(`check-live-token-meter: FAIL - ${msg}`);
  process.exit(1);
};

                                                                     
if (!/\[liveStreamTokens,\s*setLiveStreamTokens\]\s*=\s*useState\(0\)/.test(chat)) {
  fail('ChatPane must hold a liveStreamTokens state (the climbing estimate)');
}
if (!/const bumpLiveTokens\s*=\s*useCallback/.test(chat)) {
  fail('ChatPane must define bumpLiveTokens');
}
if (!/const resetLiveTokens\s*=\s*useCallback/.test(chat)) {
  fail('ChatPane must define resetLiveTokens');
}
                                                                              
                       
if (!/setLiveStreamTokens\(Math\.round\(liveCharsRef\.current\s*\/\s*4\)\)/.test(chat)) {
  fail('bumpLiveTokens must convert accumulated chars to an estimate (chars / 4)');
}

                                                                                  
                                                       
if (!/onChunk\(reqId,[\s\S]{0,160}sId === sessionRef\.current\?\.id\)\s*bumpLiveTokens\(t\.length\)/.test(chat)) {
  fail('onChunk must bump the live estimate for the viewed session (sId === sessionRef.current?.id)');
}
if (!/thinkBuffer \+= t;\s*if \(sId === sessionRef\.current\?\.id\)\s*bumpLiveTokens\(t\.length\)/.test(chat)) {
  fail('onThinking must bump the live estimate (the thinking phase is exactly when the meter looked frozen)');
}

                                                                                  
                                                                         
if (!/onUsage\(reqId,[\s\S]{0,260}setMessageUsage\(sId,\s*assistantId,\s*u\);[\s\S]{0,260}sId === sessionRef\.current\?\.id\)\s*resetLiveTokens\(\)/.test(chat)) {
  fail('onUsage must resetLiveTokens after setMessageUsage so the estimate reconciles to authoritative');
}

                                                        
if (!/useEffect\(\(\)\s*=>\s*\{\s*resetLiveTokens\(\);\s*\},\s*\[streaming,\s*targetId,\s*resetLiveTokens\]\)/.test(chat)) {
  fail('ChatPane must reset the live estimate on [streaming, targetId] change');
}

                                                                  
if (!/<ContextMeter[\s\S]{0,200}streaming=\{streaming\}[\s\S]{0,120}liveTokens=\{liveStreamTokens\}/.test(chat)) {
  fail('ChatPane must pass streaming + liveTokens to the ContextMeter');
}

                                                                                
                                                                                
if (!/streaming\?\:\s*boolean/.test(meter) || !/liveTokens\?\:\s*number/.test(meter)) {
  fail('ContextMeter must accept streaming + liveTokens props');
}
if (!/const live\s*=\s*!recalculating && streaming && liveTokens && liveTokens > 0 \? liveTokens : 0/.test(meter)) {
  fail('ContextMeter must derive the live add only while streaming');
}
if (!/const displayTokens\s*=\s*recalculating \? 0 : base \+ live/.test(meter)) {
  fail('ContextMeter must compute displayTokens = base + live');
}
if (!/\(displayTokens\s*\/\s*cap\)/.test(meter)) {
  fail('ContextMeter ring fill (pct) must be driven by displayTokens, not the static headline');
}
if (!/fmt\(displayTokens\)/.test(meter)) {
  fail('ContextMeter headline number must render displayTokens (the climbing value)');
}

console.log('check-live-token-meter: OK');
