                                                                              
                                                 
                                                                                   
                                                          
                                                                               
                                                                                   
                                                                            
                                                                                    
                                                                           
                                                                                    
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => { const p = path.join(root, rel); if (!existsSync(p)) fail(`missing ${rel}`); return readFileSync(p, 'utf8'); };
const fail = (m) => { console.error(`check-grok-voice-pickers: FAIL - ${m}`); process.exit(1); };
const has = (s, re, m) => { if (!re.test(s)) fail(m); };
const not = (s, re, m) => { if (re.test(s)) fail(m); };

                                                                              
                                                                                
                                                                              
const gr = read('src/lib/grokRealtime.ts');
has(gr, /voiceId\?:\s*string;/, 'GrokRealtimeStartOptions must declare voiceId');
has(gr, /personaInstruction\?:\s*string;/, 'GrokRealtimeStartOptions must declare personaInstruction');
                                                                    
has(gr, /startPayload\.voiceId\s*=\s*opts\.voiceId/, 'start() must forward opts.voiceId into the realtimeStart payload');
has(gr, /startPayload\.personaInstruction\s*=\s*opts\.personaInstruction/, 'start() must forward opts.personaInstruction into the realtimeStart payload');
                                                                                   
has(gr, /onTranscript\?:\s*\(ev:\s*\{[^}]*id\?:\s*string[^}]*\}\)\s*=>\s*void/, 'onTranscript must expose an id field');
has(gr, /onTranscript\?\.\(\{\s*role:\s*ev\.role,\s*text:\s*ev\.text,\s*final:\s*!!ev\.final,\s*id:\s*ev\.id\s*\}\)/, 'the transcript event must forward the stable id to onTranscript');

                                                                              
                        
                                                                              
const vcm = read('src/components/grok/VoiceCallModal.tsx');
                                            
has(vcm, /from '\.\.\/\.\.\/lib\/grokVoices'/, 'VoiceCallModal must import from lib/grokVoices');
has(vcm, /GROK_PERSONAS/, 'VoiceCallModal must use GROK_PERSONAS');
has(vcm, /grokVoicesOrdered\(\)/, 'VoiceCallModal must build the voice list via grokVoicesOrdered()');
has(vcm, /grokVoiceLabel\(/, 'VoiceCallModal must label voices via grokVoiceLabel()');
has(vcm, /grokPersonaById\(/, 'VoiceCallModal must resolve the persona via grokPersonaById()');
                        
has(vcm, /<Select[\s\S]{0,80}label="Voice"/, 'VoiceCallModal must render a Voice picker');
has(vcm, /<Select[\s\S]{0,80}label="Persona"/, 'VoiceCallModal must render a Persona picker');
has(vcm, /GROK_PERSONAS\.map\(/, 'the persona picker must list GROK_PERSONAS');
                                        
has(vcm, /setSessionVoice\(activeId/, 'a voice pick must persist via setSessionVoice');
has(vcm, /setSessionGrokPersona\(activeId/, 'a persona pick must persist via setSessionGrokPersona');
                                                           
has(vcm, /call\.start\(\{[^}]*voiceId[^}]*personaInstruction[^}]*\}\)/, 'call.start must receive voiceId + personaInstruction');
has(vcm, /grokPersonaById\([^)]*\)\.instruction/, 'personaInstruction must be the resolved persona instruction string');
                                                                         
has(vcm, /id\?:\s*string\s*\}\)\s*=>\s*\{[\s\S]{0,400}findIndex\(\(l\)\s*=>\s*l\.id\s*===\s*ev\.id/, 'pushTranscript must replace the bubble whose id matches ev.id (per-utterance dedup)');
has(vcm, /if\s*\(ev\.id\)\s*\{/, 'pushTranscript must branch on a present ev.id');
                                                                                     
has(vcm, /AUTO-CLOSE INTENTIONALLY REMOVED/, 'VoiceCallModal must mark the auto-close as intentionally removed');
not(vcm, /onPhase:\s*\([^)]*\)\s*=>\s*\{[^}]*onClose\(\)/, 'onPhase must NOT call onClose() (no auto-close on a phase transition)');

                                                                              
                                                                          
                                                                              
                                                                              
                                                                              
const gsm = read('src/components/grok/GrokStudioModal.tsx');
                                                                             
has(gsm, /tab === 'voice' && <VoiceTab/, 'GrokStudioModal Voice tab must render VoiceTab (which owns the voice picker)');
                                                                           
const vt = read('src/components/grok/VoiceTab.tsx');
has(vt, /list_grok_voices/, 'VoiceTab must load the full voice catalog via list_grok_voices');
has(vt, /<Select/, 'VoiceTab must render a voice picker');
                                                                                              
has(gsm, /AUTO-CLOSE INTENTIONALLY REMOVED/, 'GrokStudioModal must mark the auto-close as intentionally removed');
has(gsm, /<Modal[\s\S]{0,200}disableBackdropClose/, 'the studio Modal must set disableBackdropClose so a stray backdrop click cannot dismiss it');
not(gsm, /handleGenerated\s*=\s*useCallback\([\s\S]{0,400}onClose\(\)/, 'handleGenerated must NOT call onClose() (no auto-close on a successful generation)');

                                                                              
                                                             
                                                                              
for (const rel of ['src/lib/grokRealtime.ts', 'src/components/grok/VoiceCallModal.tsx', 'src/components/grok/GrokStudioModal.tsx']) {
  const t = read(rel);
  if (t.includes('—') || t.includes('–')) fail(`${rel} contains an em/en dash (house rule: none allowed)`);
}

console.log('check-grok-voice-pickers: OK');
