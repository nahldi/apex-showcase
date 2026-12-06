                                            
                                                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const fail = (m) => { console.error(`check-grok-voice-fixes: FAIL - ${m}`); process.exit(1); };

                                                                               
                                                                     
if (!/userTranscript: string;/.test(main)) fail('the realtime session must track userTranscript');
if (!/userByItem: Map<string, string>;/.test(main)) fail('the realtime session must track userByItem (per-utterance cumulative text)');
if (!/const cur = \(session\.userByItem\.get\(itemId\) \|\| ''\) \+ msg\.delta;/.test(main)) {
  fail('user transcription must accumulate deltas cumulatively, keyed by item_id');
}
if (!/conversation\.item\.input_audio_transcription\.completed'\)[\s\S]{0,420}session\.userByItem\.delete\(itemId\);/.test(main)) {
  fail('the completed handler must finalize then DROP the per-item entry');
}
if (!/conversation\.item\.input_audio_transcription\.completed'\)[\s\S]{0,420}session\.userTranscript = '';/.test(main)) {
  fail('the completed handler must finalize then reset userTranscript');
}
                                                                             
if (!/s\.asstTranscript = '';\s*\n\s*s\.userTranscript = '';/.test(main)) {
  fail('interrupt must clear both transcripts');
}
if (!/s\.userByItem\.clear\(\);/.test(main)) fail('interrupt must clear the per-item transcript map');

                                                                                 
                                                                          
                                                                               
if (!/id\?: string;/.test(main)) fail('grokRealtimeEmit must accept an id field');
                                                                           
if (!/role: 'user', text: cur, final: false, id: itemId/.test(main)) {
  fail('the user delta emit must carry the item_id as a stable id');
}
if (!/role: 'user', text: msg\.transcript, final: false, id: itemId/.test(main)) {
  fail('the user updated emit must carry the item_id as a stable id');
}
if (!/role: 'user', text, final: true, id: itemId/.test(main)) {
  fail('the user completed emit must carry the item_id as a stable id');
}
                                                   
if (!/asstItemId: string;/.test(main)) fail('the realtime session must track a stable assistant utterance id');
if (!/role: 'assistant', text: session\.asstTranscript, final: false, id: session\.asstItemId/.test(main)) {
  fail('the assistant delta emit must carry a stable id');
}
if (!/role: 'assistant', text, final: true, id }/.test(main)) {
  fail('the assistant done emit must carry a stable id');
}

                                                                              
                                                                                 
                                                             
const instr = main.match(/const baseInstructions = "You are Grok, a witty[\s\S]{0,1400}?";/);
if (!instr) fail('could not find the realtime voice base instructions');
if (!/do NOT have live tools/.test(instr[0]) || !/NEVER claim you are doing/.test(instr[0])) {
  fail('voice instructions must tell Grok it has no live tools + must not falsely claim actions');
}
if (!/mic button in the chat composer/.test(instr[0])) {
  fail('voice instructions must point the user to the tool-capable agent voice (composer mic)');
}

                                                                               
                                                                                   
                                                                               
if (!/opts\?: \{ model\?: string; voice\?: string; voiceId\?: string; personaInstruction\?: string \}/.test(main)) {
  fail('grok:realtime:start must accept opts.voiceId + opts.personaInstruction');
}
if (!/const voice = \(opts\?\.voiceId && String\(opts\.voiceId\)\)/.test(main)) {
  fail('the realtime voice must prefer opts.voiceId');
}
if (!/opts\?\.personaInstruction === 'string' \? opts\.personaInstruction/.test(main)) {
  fail('the handler must read opts.personaInstruction as a string');
}
if (!/const instructions = personaInstruction \? `\$\{baseInstructions\}\\n\\n\$\{personaInstruction\}` : baseInstructions;/.test(main)) {
  fail('personaInstruction must be APPENDED to baseInstructions (base + persona), preserving the no-tools base');
}
                                                                             
if (!/instructions,\s*\n\s*voice,/.test(main)) {
  fail('session.update must send the composed instructions + voice');
}

console.log('check-grok-voice-fixes: OK');
