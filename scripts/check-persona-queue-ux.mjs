                                            
                                                                                   
import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
const queueDrain = fs.readFileSync('src/lib/queueDrain.ts', 'utf8');
const meter = fs.readFileSync('src/components/chat/ContextMeter.tsx', 'utf8');
const chatPane = fs.readFileSync('src/components/ChatPane.tsx', 'utf8');
const titleBar = fs.readFileSync('src/components/TitleBar.tsx', 'utf8');

function assert(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
}

                                                                              
assert(/let MAX_ROUNDS: number = Infinity;/.test(main), 'tool-round budget must be Infinity (unlimited) for every effort');
assert(/agentRoundCap/.test(main), 'settings override agentRoundCap must exist');
assert(/let MAX_ROUNDS: number = Infinity/.test(main), 'MAX_ROUNDS must be reassignable for the settings override');
assert(/Number\.isFinite\(MAX_ROUNDS\)/.test(main), 'safety-limit message must be suppressed for unlimited runs');
                                                                      
assert(/subMaxRounds/.test(main) && /maxRounds\?: number/.test(main), 'runSubagent must honor a generous maxRounds (default ladder, not 8)');
assert(!/while \(safety\+\+ < 8\)/.test(main), 'the hard 8-round sub-agent cap must be gone');

                                                                               
assert(/APEX_PERSONA_GUIDANCE/.test(main), 'persona guidance constant must exist');
assert(/function buildPersonaBlock/.test(main), 'buildPersonaBlock must exist');
assert(/personaProfile/.test(main), 'evolving free-text personaProfile must be read');
assert(/personaEnabled/.test(main), 'persona must be toggleable via settings');
assert(/if \(personaBlock\) systemBlocks\.push/.test(main), 'persona block must be injected into the system prompt');
assert(/isFable \? '' : buildPersonaBlock\(ws\)/.test(main), 'persona must be skipped for Fable (classifier safety), per-workspace otherwise');

                                                                               
assert(/subagent_output_contract/.test(main), 'sub-agents must get a concise output contract');

                                                                               
assert(/textSnapshot\.map\(\(entry\) => entry\.text\)\.join\('\\n\\n'\)/.test(queueDrain), 'queue drain must combine ALL queued messages into one turn');
assert(/const all = queueEntriesFor\(sessionId\);/.test(queueDrain) && /removeAcceptedSessionQueueEntries\(/.test(queueDrain), 'queue drain must clear the whole queue (accepted-id removal), not just pop one');

                                                                              
assert(/export function ContextMeter/.test(meter), 'ContextMeter component must exist');
                                                                                
                                                                                 
assert(/ArcMeter/.test(meter), 'ContextMeter must render the radial arc gauge');
assert(/Summarise older messages now/.test(meter), 'ContextMeter panel must offer a compact action (consumer wording)');
assert(/Space left/.test(meter) && /Auto-summarise at/.test(meter), 'ContextMeter panel must show space-left + the auto-summarise threshold');
assert(/setPinned/.test(meter), 'ContextMeter must be clickable (pin open)');
assert(/<ContextMeter/.test(chatPane), 'ChatPane must render ContextMeter');
assert(!/function ContextBudgetBar/.test(chatPane), 'old ContextBudgetBar must be removed');

                                                                               
assert(/updateStatus\(\)/.test(titleBar), 'TitleBar must probe update status');
assert(/onOpenAbout\?\.\(\)/.test(titleBar), 'TitleBar About/Update button must open About');
assert(/updateReady/.test(titleBar), 'TitleBar must reflect an available/staged update');
assert(/providerAuthPresentation\(\{[\s\S]*?hasSavedAccount:[\s\S]*?inferenceVerified:[\s\S]*?needsReauth:/.test(titleBar), 'avatar state must use saved-account, verified-inference, and reauth truth independently');
assert(/const initial = \(activeOpenAI\?\.email \|\| \(auth\.signedIn \? 'Claude' : ''\)\)/.test(titleBar), 'avatar initial must come from the active supported provider identity');
assert(!/window\.api\.account\.profile\(\)/.test(titleBar), 'TitleBar must not revive retired Claude subscription profile polling');

console.log('check-persona-queue-ux: PASS');
