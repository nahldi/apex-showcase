                                                                             
                                                               
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-context-accounting: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const main = read('electron/main.ts');
const models = read('src/lib/models.ts');
const bridge = read('electron/mobilePortal.ts');
const app = read('src/App.tsx');
const cost = read('src/lib/cost.ts');
const chat = read('src/components/ChatPane.tsx');
const contextMeter = read('src/components/chat/ContextMeter.tsx');
const messageInsight = read('src/components/chat/MessageInsight.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const mobile = read('mobile-portal/web/app.js');

                                                                            
                                                                               
const sampleTotalInput = 211_000;
const sampleCachedInput = 210_000;
const sampleOutput = 325;
const sampleWindow = 258_400;
const sampleFreshInput = Math.max(0, sampleTotalInput - sampleCachedInput);
const sampleContext = Math.min(sampleTotalInput + sampleOutput, sampleWindow);
if (sampleFreshInput !== 1_000 || sampleContext !== 211_325) {
  fail('sample GPT cached-token arithmetic must produce 1k fresh input and 211,325 context tokens');
}

                                                                                
                                                                            
need(main, /function contextWindowForModelMain\(/, 'main must know provider-specific context windows');
need(main, /function contextTokensFromUsageMain\(usage: any, model\?: string\)/, 'disk fallback must normalize stored usage');
need(main, /const CODEX_FALLBACK_CONTEXT_WINDOW = 258_400;[\s\S]*const contextWindow = Number\(tokenUsage\?\.modelContextWindow\) \|\| CODEX_FALLBACK_CONTEXT_WINDOW;/,
  'Codex tokenUsage must keep the provider modelContextWindow denominator');
need(main, /const totalInputTokens = Number\(last\.inputTokens\) \|\| 0;/,
  'Codex tokenUsage must treat OpenAI inputTokens as the total input figure');
need(main, /const freshInputTokens = Math\.max\(0, totalInputTokens - cachedInputTokens - cacheWriteTokens\);/,
  'Codex tokenUsage must split cached tokens out of the displayed fresh-input row');
need(main, /const contextInputTokens = Math\.max\(totalInputTokens, freshInputTokens \+ cachedInputTokens \+ cacheWriteTokens\);[\s\S]{0,80}const contextUsed = contextInputTokens \+ outputTokens;/,
  'Codex tokenUsage context_used must count cached input once, not add it on top of total input');
need(main, /input_tokens:\s*freshInputTokens,[\s\S]{0,360}input_tokens_are_fresh:\s*true/,
  'Codex usage emits must mark normalized fresh input for renderer and history compatibility');
no(main, /const contextUsed = inputTokens \+ outputTokens \+ cachedInputTokens \+ cacheWriteTokens;/,
  'Codex usage must not double-count cachedInputTokens in context_used');
need(main, /cache_creation_input_tokens:\s*cacheWriteTokens/, 'Codex usage must expose cache-write tokens');
need(main, /if \(kind === 'usage'\) observeContextUsage\(data\);/, 'live usage emits must update latest context metadata');
                                                                                 
                                                                                     
                                                                                     
                                                                                       
                                                                               
need(main, /mobilePortal\?\.notifySessionUpdated\(turnPayload\.sessionId,[\s\S]{0,120}turnId: turnPayload\.requestId,[\s\S]{0,400}updatedAt: Date\.now\(\),[\s\S]{0,200}lastMessagePreview[\s\S]{0,200}contextUsed:[\s\S]{0,160}contextEntry:[\s\S]{0,200}contextWindow:/,
  'turn-end mobile update must stamp turnId + updatedAt + lastMessagePreview + contextUsed + contextEntry + contextWindow');
need(main, /rateLimitsByLimitId:\s*params\.rateLimitsByLimitId \|\| \(lastOpenAIUsage as any\)\?\.rateLimitsByLimitId \|\| null/,
  'OpenAI rate-limit windows must preserve rateLimitsByLimitId across notifications');
need(main, /contextTokensFromUsageMain\(m\.usage, s\.model\)/, 'session list disk fallback must include normalized context metadata');
need(main, /usage:\s*role === 'assistant' && m\.usage \? \{[\s\S]{0,360}context:\s*ctx\?\.contextUsed[\s\S]{0,160}contextWindow:\s*ctx\?\.contextWindow/,
  'history disk fallback must include usage plus context window metadata');

                                                                          
                                                                              
                                                                              
                                                                  
                                                                              
{
  const openaiWindows = [...models.matchAll(/id: 'gpt-[^']*',[\s\S]{0,220}?contextWindow: ([\d_]+),/g)].map((m) => m[1]);
  if (openaiWindows.length === 0) fail('models.ts must declare OpenAI fallback models with contextWindow');
  for (const w of openaiWindows) {
    if (w !== '258_400') fail(`every OpenAI fallback model contextWindow must be 258_400 (found ${w})`);
  }
}
need(models, /\? 258_400 : 200_000/,
  'contextWindowFor must fall back to 258_400 for unknown OpenAI ids (never 256k/1M)');
need(models, /id: 'grok-4\.3',[\s\S]{0,220}?contextWindow: 1_000_000,/, 'grok-4.3 contextWindow must be 1_000_000');
no(models, /id: 'grok-4\.5',[\s\S]{0,220}?source: 'static'/, 'unavailable grok-4.5 must not remain in the static renderer catalog');
need(chat, /cap=\{reportedContextWindow \|\| contextWindowFor\(session\.model\)\}/,
  'chat-header ContextMeter denominator must prefer the live provider-reported context_window over the static catalog');

                                                                            
                                             
need(cost, /export function usageBreakdownFromUsage\(usage: Message\['usage'\], model\?: string\)/,
  'desktop context meter must use a shared provider-aware usage breakdown helper');
need(cost, /const legacyOpenAITotalInput = isOpenAIUsageModel\(model\) && !inputIsFresh && rawInput > 0 && \(cacheRead > 0 \|\| cacheCreate > 0\);/,
  'desktop context meter must recognize old GPT messages whose input_tokens were total input');
need(cost, /const input = Math\.max\(0, rawInput - cacheRead - cacheCreate\);[\s\S]{0,80}const rawContext = rawInput \+ output;/,
  'desktop context meter must display fresh GPT input while counting cached tokens once');
need(cost, /const explicit = cleanTokenCount\(usage\.context_used\);[\s\S]{0,120}const rawContext = explicit \|\| inferred;/,
  'desktop context meter must still prefer explicit context_used for normalized usage');
need(cost, /export function usageTokensFromMessage\(message: Pick<Message, 'usage'> & Partial<Pick<Message, 'model'>>, fallbackModel\?: string\)[\s\S]{0,160}usageBreakdownFromUsage\(message\.usage, message\.model \|\| fallbackModel\)/,
  'notional usage chips must share the same normalized GPT fresh/cache breakdown');
need(bridge, /const authoritative = Number\(d\?\.context_used\) \|\| 0;/,
  'mobile relay must compute an authoritative context_used flag before falling back');
need(bridge, /const contextUsed = authoritative \|\| inferredContext;/,
  'mobile relay must prefer context_used before inferred cache sums');
need(bridge, /payload\.context = contextWindow > 0 \? Math\.min\(contextUsed, contextWindow\) : contextUsed;/,
  'mobile relay must clamp inferred context before forwarding');
need(bridge, /if \(!authoritative && inferredContext > 0\) payload\.contextEstimated = true;/,
  'mobile relay must flag legacy inferred context so the site does not treat it as exact');
need(app, /const \{ contextUsed, contextWindow \} = latestContextMeta\(msgs, s\.model\);[\s\S]{0,800}contextUsed, contextWindow/,
  'desktop-to-phone session list must preserve latest per-message context window');
need(app, /const usageWindow = \(usage: any, model\?: string\): number => Number\(usage\?\.context_window\) \|\| contextWindowFor\(model\);/,
  'mobile history builder must read usage.context_window');
need(app, /entryContextFromUsage\(m\.usage, model\)/,
  'desktop-to-phone session list must use the durable entry context (not mid-turn peak) with the session model');
need(app, /usageBreakdownFromUsage\(m\.usage, s\.model\)/,
  'desktop-to-phone history must send normalized fresh/cache usage rows');
need(chat, /function contextUsageForSession\(session: Session \| undefined\)[\s\S]{0,2200}contextTokensFromUsage\(message\.usage, session\?\.model\)/,
  'shared chat/header context accounting must normalize usage with the active session model');
need(contextMeter, /usageBreakdownFromUsage\(usage, model\)/,
  'context popover rows must use the normalized usage breakdown');
need(messageInsight, /usageBreakdownFromUsage\(usage, model\)/,
  'message insight rows must use the normalized usage breakdown');
need(sessionsBar, /entryContextFromUsage\(m\.usage, s\.model\)/,
  'session tab context rings must use the durable entry headline (entryContextFromUsage), matching the in-chat meter');

                                                                               
                                                        
need(mobile, /function contextFromUsage\(u, fallbackWindow\)/, 'mobile site must normalize context from usage');
need(mobile, /estimated: !!\(u && u\.contextEstimated\) \|\| \(!explicit && inferred > 0\)/,
  'mobile site must mark relay-inferred or locally inferred context as estimated');
need(mobile, /contextEstimated: !!f\.contextEstimated/,
  'mobile site usage handler must preserve relay contextEstimated flag');
need(mobile, /used: clampContext\(raw, win\)/, 'mobile site must clamp context values to the window');
need(mobile, /context-note/, 'mobile site must explain estimated or clamped context values');
no(mobile, /context:\s*\(Number\(d\?\.input_tokens\) \|\| 0\) \+[\s\S]{0,160}cache_creation_input_tokens/,
  'mobile site/relay must not display raw cumulative cached-token sums as context');

console.log('check-codex-context-accounting: OK');
