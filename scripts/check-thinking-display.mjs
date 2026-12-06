                                                                              
                                                                                 
                                                                                    
                                                                                
                                                                    
  
                                                                                       
                                                                                  
                                                                                
                                                                                 
                                                              
                                                                             
                                                                                 
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const store = readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8');

const fail = (msg) => {
  console.error(`check-thinking-display: FAIL - ${msg}`);
  process.exit(1);
};

                                                                               
                                                                                  
                                                                     
if (!/body\.thinking\s*=\s*\{\s*type:\s*'adaptive',\s*display:\s*'summarized'\s*\}/.test(main)) {
  fail("modern models must send body.thinking = { type: 'adaptive', display: 'summarized' }");
}

                                                                                                   
if (!/ev\.delta\?\.type === 'thinking_delta'[\s\S]{0,120}emit\('thinking',\s*ev\.delta\.thinking\)/.test(main)) {
  fail("thinking_delta must route to emit('thinking', ev.delta.thinking)");
}
                                                                                        
                                                                                      
                                                                                     
                                                                                    
                                                                       
if (!/ev\.delta\?\.type === 'text_delta'[\s\S]{0,1600}emit\('chunk',\s*ev\.delta\.text\)/.test(main)) {
  fail("text_delta must route to emit('chunk', ev.delta.text)");
}
                                                                                 
                                                                               
if (!/block\.type === 'thinking'[\s\S]{0,300}emit\('thinking',\s*''\)/.test(main)) {
  fail("content_block_start type:'thinking' must emit('thinking', '') to start the reasoning clock");
}

                                                                                       
if (!/window\.api\.claude\.onThinking\(reqId,[\s\S]{0,1500}appendThinking\(sId,\s*assistantId/.test(chat)) {
  fail('ChatPane onThinking must route to appendThinking (the thinking bubble), not the body');
}
if (!/window\.api\.claude\.onChunk\(reqId,[\s\S]{0,200}chunkBuffer \+=/.test(chat)) {
  fail('ChatPane onChunk must buffer into the content body (chunkBuffer), not appendThinking');
}
                                                                                
                                 
if (!/appendThinking\(sessionId[\s\S]{0,900}thinking:\s*appendBoundedStreamingThinking\(msg\.thinking \|\| '', chunk\)/.test(store)) {
  fail('sessions store appendThinking must write the message.thinking field (separate from content)');
}

console.log('check-thinking-display: OK');
