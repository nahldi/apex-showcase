                                                                            
                                                                                      
                                                                                       
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => { const p = path.join(root, rel); if (!existsSync(p)) fail(`missing ${rel}`); return readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); };
const fail = (m) => { console.error(`check-voice-call: FAIL - ${m}`); process.exit(1); };
const has = (s, re, m) => { if (!re.test(s)) fail(m); };

                                                                               
const main = read('electron/main.ts');
has(main, /ipcMain\.handle\('voice:transcribe'/, 'main must handle voice:transcribe');
has(main, /transcribe_audio/, 'voice:transcribe must call grok transcribe_audio');
has(main, /fs\.writeFileSync\(tmp, buf\)/, 'voice:transcribe must temp-file the audio (grok needs a path)');

                                                                               
const preload = read('electron/preload.ts');
has(preload, /transcribe:\s*\(audioB64: string/, 'preload must expose voice.transcribe');
const types = read('src/types.ts');
has(types, /voice:\s*\{[\s\S]{0,160}transcribe:/, 'types must declare window.api.voice.transcribe');

                                                                               
const vc = read('src/lib/voiceCall.ts');
has(vc, /export class VoiceCall/, 'must export a VoiceCall class');
has(vc, /getUserMedia\([\s\S]{0,160}deviceId:\s*\{\s*exact:\s*this\.opts\.inputDeviceId/, 'VoiceCall must capture from the chosen input device');
has(vc, /window\.api\.voice\.transcribe\(/, 'VoiceCall must transcribe the segment via grok');
has(vc, /synthesize_speech/, 'VoiceCall must speak the reply via grok TTS');
has(vc, /setSinkId\(this\.opts\.outputDeviceId\)/, 'VoiceCall must route TTS to the chosen output device');

                                                                                
const cp = read('src/components/ChatPane.tsx');
has(cp, /const voiceCallRef = useRef<VoiceCall \| null>/, 'ChatPane must hold a VoiceCall ref');
has(cp, /async function toggleVoiceCall\(/, 'ChatPane must define toggleVoiceCall');
                                                                                      
                                                                                         
                                                                                   
                                                                                      
                               
has(cp, /onUserText:\s*\(t\)\s*=>\s*\{\s*void handleVoiceUserText\(t\)/, 'a transcribed utterance must be routed to the current agent via handleVoiceUserText');
has(cp, /async function handleVoiceUserText\(t: string\)/, 'handleVoiceUserText (the enqueue-or-send router) must exist');
has(cp, /isSessionTurnLive\(sid\)[\s\S]{0,200}setSessionQueue\(sid,[\s\S]{0,120}queueDrain\.notifyTurnEnded\(sid\)/, 'handleVoiceUserText must ENQUEUE (setSessionQueue + notifyTurnEnded) when a turn is live, not cancel it via a bare sendCore');
has(cp, /if \(!text\) \{ resumeVoiceCallIfActive\(targetId\); return; \}/, 'handleVoiceUserText must resume the call on an empty/no-turn early-return (else the VAD hangs in "thinking" forever)');
has(cp, /onClick=\{\(\)\s*=>\s*void toggleVoiceCall\(\)\}/, 'the mic button must toggle the voice call');
                                                                                 
                                                                                       
has(cp, /voiceCallRef\.current\.enqueueSpeak\(/, 'the active call must be fed reply text AS it streams (enqueueSpeak) so it speaks while typing');
has(cp, /voiceCallRef\.current\.finishSpeak\(/, 'a finished turn must flush the spoken queue through the active call (finishSpeak)');
has(cp, /assistantSpeechText\(/, 'streamed speech text must be cleaned via assistantSpeechText before TTS');

                                                                                 
                                                                                      
                                                                                      
                                                                                        
                                                                                          
                                                                  
has(cp, /voicesForSession\(/, 'ChatPane must use the voiceCatalog (voicesForSession) for the agent-voice picker');
has(cp, /\.voiceId/, 'toggleVoiceCall must read the session voiceId to feed the call');
has(cp, /\{ inputDeviceId, outputDeviceId, voiceId \}/, 'the VoiceCall must be constructed WITH the chosen voiceId (else TTS always uses the default voice)');
has(cp, /setSessionVoice\(session\.id, v\.id\)/, 'the agent-voice picker must persist the chosen voice via setSessionVoice');
has(cp, /voiceCallRef\.current\?\.setVoice\(/, 'picking a voice mid-call must retune the active call (setVoice)');
has(vc, /setVoice\(id\?: string\)/, 'VoiceCall must expose setVoice for a live voice change');

console.log('check-voice-call: OK');
