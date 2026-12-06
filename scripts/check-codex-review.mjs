                                                                           
                                                                              
                                                                         
                                                                       
                                                                            
                                   
                                                                          
                                                                  
                                                                           
                                                                       
                                                     
                                                                          
                                                                 
                                                                             
                                                                           
                                                                  
                                                                            
                     
                                                                              
                                                     
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-review: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const slash = read('src/lib/slashCommands.ts');
const types = read('src/types.ts');

const needMain = (re, m) => { if (!re.test(main)) fail(m); };
const needPreload = (re, m) => { if (!re.test(preload)) fail(m); };
const needSlash = (re, m) => { if (!re.test(slash)) fail(m); };
const needTypes = (re, m) => { if (!re.test(types)) fail(m); };

                                                         
needMain(/async startReview\(params: \{\s*\n\s*threadId: string;/,
  'bridge must expose startReview({ threadId, target?, delivery? })');
needMain(/this\.request\('review\/start', \{\s*\n\s*threadId: id,\s*\n\s*target,/,
  'startReview must call the native review/start method with { threadId, target }');
needMain(/if \(this\.reviewUnsupported\) return \{ supported: false, ok: false \}/,
  'startReview must short-circuit once review/start is known-unsupported');
needMain(/async startReview\(params: \{[\s\S]{0,3000}this\.reviewUnsupported = true/,
  'startReview must flip the unsupported flag on a method-not-found rejection');
needMain(/async startReview\(params: \{[\s\S]{0,3000}return \{ supported: true, ok: false, error: msg \}/,
  'startReview must catch every rejection and return an error result, never throw');
needMain(/this\.rollbackUnsupported = false;\s*\n\s*this\.reviewUnsupported = false;/,
  'shutdown must reset the review capability flag with the other gates');
needMain(/private reviewUnsupported = false;/,
  'reviewUnsupported flag must be declared on the bridge');
                                                                            
needMain(/: \{ type: 'uncommittedChanges' as const \}/,
  'startReview must default the target to uncommittedChanges');

                          
needMain(/ipcMain\.handle\('openai:startReview', \(_e, params: Parameters<typeof codexBridge\.startReview>\[0\]\) => codexBridge\.startReview\(params\)\)/,
  'main must register the openai:startReview IPC handler onto the bridge');
needPreload(/startReview: \(params: \{ threadId: string; target\?: Record<string, unknown>; delivery\?: 'inline' \}\) =>\s*\n\s*ipcRenderer\.invoke\('openai:startReview', params\)/,
  'preload must expose openai.startReview -> openai:startReview');
needTypes(/startReview: \(params: \{[\s\S]{0,600}\}\) => Promise<\{ supported: boolean; ok: boolean; result\?: unknown; error\?: string \}>/,
  'window.api typing must declare openai.startReview with the { supported, ok } result shape');

                                                                              
needSlash(/name: '\/review',/,
  'the /review slash command must be registered');
needSlash(/name: '\/review',[\s\S]{0,900}providerForModel\(session\?\.model\) !== 'openai'/,
  '/review must be provider-gated to Codex (openai) sessions');
needSlash(/name: '\/review',[\s\S]{0,1400}Codex feature[\s\S]{0,400}return;/,
  '/review on a non-Codex session must be an informational no-op (note + return)');
needSlash(/name: '\/review',[\s\S]{0,2200}session\?\.providerState\?\.openai\?\.codexThreadId/,
  '/review must resolve the current session codexThreadId');
needSlash(/name: '\/review',[\s\S]{0,4200}window\.api\.openai\.startReview\(\{ threadId, target \}\)/,
  '/review must invoke window.api.openai.startReview on the current thread');
needSlash(/name: '\/review',[\s\S]{0,5200}if \(!res\.supported\)/,
  '/review must handle the unsupported-server result with a plain note');

                                                             
needSlash(/function blockWorkbenchIfNotClaude\(ctx: SlashContext\): boolean/,
  'the Claude-only workbench gate must remain intact');
needSlash(/name: '\/workbench',[\s\S]{0,300}blockWorkbenchIfNotClaude\(ctx\)/,
  'the /workbench command must remain Claude-gated');

console.log('check-codex-review: OK');
