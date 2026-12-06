                                                                        
                                                                           
                                                                        
                    
                                                                               
                                                                          
                                                             
                                                              
                                                                       
                                                                               
                                                                        
                                                              
                                   
                                                                              
                                                                   
                                                                     
                                                                         
                                                    
                                                                            
                                                                        
                                                                           
                                                        
                                                                            
                                                                   
                                                                      
                                                                          
                                                                        
                             
                                                                        
                                                                              
                                                          
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-lifecycle: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const slash = read('src/lib/slashCommands.ts');
const types = read('src/types.ts');

const needMain = (re, m) => { if (!re.test(main)) fail(m); };
const needPreload = (re, m) => { if (!re.test(preload)) fail(m); };
const needSlash = (re, m) => { if (!re.test(slash)) fail(m); };
const needTypes = (re, m) => { if (!re.test(types)) fail(m); };

                                                            
const bridge = [
  { fn: 'compactThread', flag: 'compactThreadUnsupported', call: /this\.request\('thread\/compact\/start', \{ threadId: id \}/ , callMsg: 'the native thread/compact/start method with { threadId }' },
  { fn: 'forkThread', flag: 'forkThreadUnsupported', call: /this\.request\('thread\/fork', \{ threadId: id \}/ , callMsg: 'the native thread/fork method with { threadId }' },
  { fn: 'setGoal', flag: 'setGoalUnsupported', call: /this\.request\('thread\/goal\/set', \{ threadId: id, objective: goal \}/ , callMsg: 'the native thread/goal/set method with the 0.144.1 wire shape { threadId, objective }' },
  { fn: 'clearGoal', flag: 'clearGoalUnsupported', call: /this\.request\('thread\/goal\/clear', \{ threadId: id \}/ , callMsg: 'the native thread/goal/clear method with { threadId }' },
];
for (const b of bridge) {
  needMain(new RegExp(`async ${b.fn}\\(params: \\{\\s*\\n\\s*threadId: string;`),
    `bridge must expose ${b.fn}({ threadId, ... })`);
  needMain(b.call, `${b.fn} must call ${b.callMsg}`);
  needMain(new RegExp(`private ${b.flag} = false;`),
    `${b.flag} flag must be declared on the bridge`);
  needMain(new RegExp(`if \\(this\\.${b.flag}\\) return \\{ supported: false, ok: false \\}`),
    `${b.fn} must short-circuit once the method is known-unsupported`);
  needMain(new RegExp(`async ${b.fn}\\(params: \\{[\\s\\S]{0,3000}this\\.${b.flag} = true`),
    `${b.fn} must flip the unsupported flag on a method-not-found rejection`);
  needMain(new RegExp(`async ${b.fn}\\(params: \\{[\\s\\S]{0,3000}return \\{ supported: true, ok: false, error: msg \\}`),
    `${b.fn} must catch every rejection and return an error result, never throw`);
}
needMain(/this\.reviewUnsupported = false;\s*\n\s*this\.compactThreadUnsupported = false;\s*\n\s*this\.forkThreadUnsupported = false;\s*\n\s*this\.setGoalUnsupported = false;\s*\n\s*this\.clearGoalUnsupported = false;/,
  'shutdown must reset all four lifecycle capability flags with the other gates');

                           
const lifecycleResultType = (fn) => new RegExp(`${fn}: \\(params: \\{ threadId: string[^}]*\\}\\) => Promise<\\{ supported: boolean; ok: boolean;(?: healed\\?: boolean;)? result\\?: unknown; error\\?: string \\}>`);

                                                                              
                                                                     
if (!lifecycleResultType('compactThread').test('compactThread: (params: { threadId: string }) => Promise<{ supported: boolean; ok: boolean; healed?: boolean; result?: unknown; error?: string }>')) {
  fail('lifecycle result type matcher must accept the optional compact heal signal');
}
if (lifecycleResultType('compactThread').test('compactThread: (params: { threadId: string }) => Promise<{ ok: boolean; healed?: boolean; result?: unknown; error?: string }>')) {
  fail('lifecycle result type matcher removal-mutant must still reject a missing supported flag');
}

for (const fn of ['compactThread', 'forkThread', 'setGoal', 'clearGoal']) {
  needMain(new RegExp(`ipcMain\\.handle\\('openai:${fn}', \\(_e, params: Parameters<typeof codexBridge\\.${fn}>\\[0\\]\\) => codexBridge\\.${fn}\\(params\\)\\)`),
    `main must register the openai:${fn} IPC handler onto the bridge`);
  needPreload(new RegExp(`${fn}: \\(params: \\{ threadId: string[^}]*\\}\\) => ipcRenderer\\.invoke\\('openai:${fn}', params\\)`),
    `preload must expose openai.${fn} -> openai:${fn}`);
  needTypes(lifecycleResultType(fn),
    `window.api typing must declare openai.${fn} with the { supported, ok } result shape`);
}
needPreload(/setGoal: \(params: \{ threadId: string; goal: string \}\)/,
  'preload openai.setGoal must take { threadId, goal }');
needTypes(/setGoal: \(params: \{ threadId: string; goal: string \}\)/,
  'window.api typing for openai.setGoal must take { threadId, goal }');

                                                                 
const cmds = [
  { name: '/codex-compact', api: /window\.api\.openai\.compactThread\(\{ threadId \}\)/ },
  { name: '/codex-fork', api: /window\.api\.openai\.forkThread\(\{ threadId \}\)/ },
  { name: '/codex-goal', api: /window\.api\.openai\.setGoal\(\{ threadId, goal: goal\.slice\(0, 2000\) \}\)/ },
];
for (const c of cmds) {
  const esc = c.name.replace(/[/-]/g, (ch) => '\\' + ch);
  needSlash(new RegExp(`name: '${esc}',`),
    `the ${c.name} slash command must be registered`);
  needSlash(new RegExp(`name: '${esc}',[\\s\\S]{0,900}providerForModel\\(session\\?\\.model\\) !== 'openai'`),
    `${c.name} must be provider-gated to Codex (openai) sessions`);
  needSlash(new RegExp(`name: '${esc}',[\\s\\S]{0,1500}Codex feature[\\s\\S]{0,500}return;`),
    `${c.name} on a non-Codex session must be an informational no-op (note + return)`);
  needSlash(new RegExp(`name: '${esc}',[\\s\\S]{0,2400}session\\?\\.providerState\\?\\.openai\\?\\.codexThreadId`),
    `${c.name} must resolve the current session codexThreadId`);
  needSlash(new RegExp(`name: '${esc}',[\\s\\S]{0,5200}if \\(!res\\.supported\\)`),
    `${c.name} must handle the unsupported-server result with a plain note`);
  if (!c.api.test(slash)) fail(`${c.name} must invoke its window.api.openai method on the current thread`);
}
                                                     
needSlash(/name: '\/codex-goal',[\s\S]{0,3000}window\.api\.openai\.clearGoal\(\{ threadId \}\)/,
  '/codex-goal with no text must clear the goal via clearGoal');

                                                                             
                                                  
needSlash(/name: '\/compact',\s*\n\s*desc: 'Compact long conversation/,
  'the provider-agnostic /compact (in-app transcript compaction) must remain intact');
needSlash(/name: '\/fork',\s*\n\s*desc: 'Fork current session/,
  'the provider-agnostic /fork (in-app session fork) must remain intact');
needSlash(/name: '\/goal',\s*\n\s*desc: 'Set a standing objective/,
  'the provider-agnostic /goal (per-session goal injection) must remain intact');
needSlash(/function blockWorkbenchIfNotClaude\(ctx: SlashContext\): boolean/,
  'the Claude-only workbench gate must remain intact');
needSlash(/name: '\/workbench',[\s\S]{0,300}blockWorkbenchIfNotClaude\(ctx\)/,
  'the /workbench command must remain Claude-gated');

console.log('check-codex-lifecycle: OK');
