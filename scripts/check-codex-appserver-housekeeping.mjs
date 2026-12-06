import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-appserver-housekeeping: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const sessions = read('src/stores/sessions.ts');
const chat = read('src/components/ChatPane.tsx');
const usageHelpers = read('src/lib/usageWindows.ts');
const usageMeter = read('src/components/UsageMeter.tsx');
const usageModal = read('src/components/UsageModal.tsx');
const pkg = read('package.json');

need(main, /private readyChild: ReturnType<typeof spawn> \| null = null;/,
  'Codex bridge must distinguish a spawned child from a handshake-ready child');
need(main, /if \(this\.startPromise\) \{[\s\S]{0,180}await this\.startPromise;[\s\S]{0,180}if \(this\.bridgeIsReady\(\)\) return;/,
  'concurrent callers must await startup before using the child');
need(main, /await this\.rawRequest\('initialize'[\s\S]{0,500}this\.send\(\{ method: 'initialized' \}\);[\s\S]{0,260}this\.readyChild = child;/,
  'readyChild must be promoted only after initialize resolves and initialized is sent');
need(main, /health\(\):[\s\S]{0,260}running: this\.bridgeIsReady\(\)/,
  'health must report protocol readiness, not mere process existence');
need(main, /private startupEpoch = 0;/,
  'bridge lifecycle must carry a startup cancellation epoch');
need(main, /private prepareShutdown[\s\S]{0,260}this\.startupEpoch \+= 1;/,
  'stop/restart must invalidate the startup epoch');
need(main, /private exitRecoveryChain: Promise<void> = Promise\.resolve\(\);/,
  'post-exit recovery must be serialized');

need(main, /parentCodexThreadId\?: string/, 'ChatPayload must carry parentCodexThreadId separately from providerState');
need(main, /const parentMeta = parentSessionId \? readSessionMeta\(parentSessionId\) : \{\};[\s\S]{0,240}parentCodexThreadId: parentMeta\.providerState\?\.openai\?\.codexThreadId/,
  'Codex subagents must inherit parent thread id as metadata without resuming the parent thread');
need(main, /thread\/start[\s\S]{0,260}parentThreadId: payload\.parentCodexThreadId \|\| undefined/,
  'Codex thread/start must pass parentThreadId for child thread correlation');
need(main, /async deleteThread\(threadId: string\)[\s\S]{0,260}thread\/delete/,
  'Codex bridge must expose thread/delete cleanup');
need(main, /async archiveThread\(threadId: string\)[\s\S]{0,260}thread\/archive/,
  'Codex bridge must expose thread/archive cleanup');
const legacyThreadListAbsent = (mainSource, preloadSource, typesSource) =>
  !/async listThreads\(/.test(mainSource)
  && !/ipcMain\.handle\('openai:listThreads'/.test(mainSource)
  && !/\blistThreads\s*:/.test(preloadSource)
  && !/OpenAIThreadSummary|\blistThreads\s*:/.test(typesSource);
if (!legacyThreadListAbsent(main, preload, types)) {
  fail('proven-dead Codex thread-list bridge and its unreachable app-server method must stay removed');
}
if (legacyThreadListAbsent(
  `${main}\nipcMain.handle('openai:listThreads', () => []);`, preload, types,
)) fail('dead-bridge mutation tooth must detect a resurrected thread-list handler');
need(main, /account\/rateLimitResetCredit\/consume/, 'Codex bridge must expose reset-credit consumption');
need(main, /rateLimitResetCredits: limits\?\.rateLimitResetCredits \|\| null/,
  'OpenAI usage snapshot must preserve rateLimitResetCredits from reads');
need(main, /rateLimitResetCredits: params\.rateLimitResetCredits \|\| \(lastOpenAIUsage as any\)\?\.rateLimitResetCredits \|\| null/,
  'OpenAI usage notifications must preserve rateLimitResetCredits');
need(main, /ipcMain\.handle\('openai:consumeRateLimitResetCredit'/, 'main IPC must expose reset-credit consumption');
need(main, /ipcMain\.handle\('openai:deleteThread'/, 'main IPC must expose Codex thread delete');
need(main, /ipcMain\.handle\('openai:archiveThread'/, 'main IPC must expose Codex thread archive');

need(preload, /consumeRateLimitResetCredit: \(\) => ipcRenderer\.invoke\('openai:consumeRateLimitResetCredit'\)/,
  'preload must expose reset-credit consumption');
need(preload, /deleteThread: \(threadId: string\) => ipcRenderer\.invoke\('openai:deleteThread', threadId\)/,
  'preload must expose thread delete');
need(preload, /archiveThread: \(threadId: string\) => ipcRenderer\.invoke\('openai:archiveThread', threadId\)/,
  'preload must expose thread archive');

need(types, /rateLimitResetCredits\?: \{ availableCount\?: number \| null \} \| null/,
  'renderer type must include rateLimitResetCredits');
need(types, /consumeRateLimitResetCredit: \(\) => Promise<\{ ok: boolean; data\?: OpenAIUsageSnapshot; error\?: string \}>/,
  'window API type must expose reset-credit consumption');
need(types, /deleteThread: \(threadId: string\) => Promise<\{ ok: boolean; error\?: string \}>/,
  'window API type must expose thread delete');

need(sessions, /window\.api\.openai\.deleteThread\(codexThreadId\)\.catch/,
  'deleting an Apex session must clean up its Codex thread');
need(sessions, /window\.api\.openai\.archiveThread\(codexThreadId\)\.catch/,
  'archiving an Apex session must archive its Codex thread');
                                                                         
                                                                            
                                                                             
                                                                      
need(chat, /window\.api\.openai\.compactSessionThread\(\{ sessionId: s\.id \}\)/,
  'openai sessions must compact the native thread in place (no orphaned thread)');

need(usageHelpers, /export function openAIResetCreditsAvailable/, 'usage helper must expose reset-credit availability');
need(usageMeter, /openAIResetCreditsAvailable\(openaiSnap\)/, 'top usage hover must read reset-credit availability');
need(usageMeter, /reset credit\{openaiResetCredits === 1 \? '' : 's'\} available/,
  'top usage hover must display reset-credit availability');
need(usageModal, /consumeOpenAIResetCredit/, 'Usage modal must implement a deliberate reset-credit action');
need(usageModal, /Use one Codex\/OpenAI reset credit\?/, 'reset-credit action must confirm before consuming');
need(usageModal, /window\.api\.openai\.consumeRateLimitResetCredit\(\)/,
  'Usage modal must call the reset-credit IPC only after confirmation');

need(pkg, /"check:codex-appserver-housekeeping":\s*"node scripts\/check-codex-appserver-housekeeping\.mjs"/,
  'package.json must register this guard');

console.log('check-codex-appserver-housekeeping: OK');
