                                                                       
                                                                            
                                                                            
                                                                              
                                                                              













import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const stripComments = (s) => s.replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '');

const fail = (msg) => { console.error(`check-usage-counters: FAIL — ${msg}`); process.exit(1); };

const main = read('electron/main.ts');
const mainCode = stripComments(main);

                                                              
if (!/ev\.type === 'message_start'/.test(mainCode)) {
  fail('electron/main.ts must handle message_start (the only event carrying input_tokens + cache fields)');
}
if (!/usage = \{ \.\.\.\(usage \|\| \{\}\), \.\.\.ev\.usage \}/.test(mainCode)) {
  fail('message_delta usage must MERGE onto message_start usage (replacing drops input/cache fields)');
}
if (/usage = ev\.usage;/.test(mainCode)) {
  fail('found wholesale `usage = ev.usage` replacement — must merge instead');
}

                                                                   
if (!/cumulativeUsageEmit/.test(mainCode)) {
  fail('interactive agent loop must route usage events through cumulativeUsageEmit');
}
if (!/let turnPeakContext = 0/.test(mainCode)) {
  fail('cumulativeUsageEmit must track turnPeakContext so context does not dip on light tool rounds');
}
if (!/const roundContext = rIn \+ rCR \+ rCC \+ rOut/.test(mainCode)) {
  fail('cumulativeUsageEmit must compute roundContext = round input + cache_read + cache_creation + output');
}
if (!/turnPeakContext = Math\.max\(turnPeakContext, roundContext\)/.test(mainCode)) {
  fail('cumulativeUsageEmit must retain the peak context occupancy across the turn');
}
if (!/lastContextUsed = turnPeakContext/.test(mainCode) || !/context_used: turnPeakContext/.test(mainCode)) {
  fail('cumulativeUsageEmit must forward turnPeakContext as context_used and lastContextUsed');
}
if (!/const rThinking = Number\(u\.thinking_output_tokens\) \|\| Number\(u\.output_tokens_details\?\.thinking_tokens\) \|\| 0/.test(mainCode)) {
  fail('cumulativeUsageEmit must preserve provider-reported thinking output tokens');
}
if (!/thinking_output_tokens: doneRounds\.thinking \+ rThinking \|\| undefined/.test(mainCode)) {
  fail('cumulativeUsageEmit must forward cumulative thinking_output_tokens');
}
if (!/doneRounds\.cacheRead \+= Number\(usage\.cache_read_input_tokens\) \|\| 0/.test(mainCode)) {
  fail('per-round fold must accumulate cache_read_input_tokens into the cumulative base');
}

                                                                            
                                                                            
                                                                                
if (/totalIn \+= u\.input_tokens|totalOut \+= u\.output_tokens/.test(mainCode)) {
  fail('usage EVENTS must not be summed into totals (they repeat within a round) — fold from returned usage once per round');
}

                                                                               
const cost = read('src/lib/cost.ts');
if (!/export function contextTokensFromUsage/.test(cost)) {
  fail('src/lib/cost.ts must export contextTokensFromUsage');
}
if (!/cleanTokenCount\(usage\.context_used\)/.test(cost)) {
  fail('contextTokensFromUsage must prefer the host-computed context_used');
}
                                                                                  
                                                                                   
if (!/export function entryContextFromUsage/.test(cost)) {
  fail('src/lib/cost.ts must export entryContextFromUsage (durable headline = round-1 prompt)');
}
if (!/cleanTokenCount\(usage\.context_entry\)/.test(cost)) {
  fail('entryContextFromUsage must read usage.context_entry (peak contextUsed is the legacy fallback)');
}
if (!/thinkingOutput/.test(cost)) {
  fail('usageBreakdownFromUsage must expose thinking output tokens');
}
for (const f of [
  'src/components/ChatPane.tsx',
  'src/components/SessionsBar.tsx',
  'src/components/AgentOrientationModal.tsx',
  'src/components/ProviderRouterModal.tsx',
]) {
  const code = stripComments(read(f));
                                                                                    
                                                                               
  if (!/contextTokensFromUsage|entryContextFromUsage/.test(code)) {
    fail(`${f} must compute context fill via contextTokensFromUsage or entryContextFromUsage`);
  }
  if (/usage\.input_tokens \+ \(m\.usage\?\.output_tokens \|\| 0\)|m\.usage\.input_tokens \+ \(m\.usage\.output_tokens \|\| 0\)/.test(code)) {
    fail(`${f} still computes context from bare input_tokens + output_tokens (excludes cached tokens)`);
  }
}

                                              
const types = read('src/types.ts');
if (!/context_used\?: number/.test(types)) {
  fail('src/types.ts Message.usage must declare context_used');
}
if (!/thinking_output_tokens\?: number/.test(types) || !/output_tokens_details\?: \{ thinking_tokens\?: number \}/.test(types)) {
  fail('src/types.ts Message.usage must declare thinking output usage details');
}

const mainRaw = read('electron/main.ts');
if (!/formatStopDetailsForUser/.test(mainRaw) || !/ev\.delta\?\.stop_details/.test(mainRaw)) {
  fail('refusal handling must capture and surface provider stop_details');
}
for (const f of ['src/components/chat/ContextMeter.tsx', 'src/components/chat/MessageInsight.tsx']) {
  const code = read(f);
  if (!/Thinking output/.test(code) || !/thinkingOutput/.test(code)) {
    fail(`${f} must display provider-reported thinking output tokens`);
  }
}

console.log('check-usage-counters: OK — message_start captured, per-round merge, turn-cumulative emission with context_used, renderer uses contextTokensFromUsage');
