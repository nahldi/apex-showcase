                                                  
                                                                             
                                                                                 
                                                                               
                                                          
                                                                                  
                                                                      
                                                                        
                                                                              
import fs from 'node:fs';
const fail = (m) => { throw new Error('check-chat-redesign-wave: FAIL — ' + m); };
const read = (p) => fs.readFileSync(p, 'utf-8');

const pane = read('src/components/ChatPane.tsx');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');

                                                                              
if (!/Reasoning now lives at the BOTTOM/.test(pane)) fail('thinking row must be relocated to the bottom of the message');
                                                                              
if (/<>\s*\n\s*\{!isUser && \(m\.thinking \|\| m\.thinkingStartedAt\) && viewMode !== 'summary' && \(\s*\n\s*\/\/ streaming stays true/.test(pane))
  fail('old top-placed thinking block still present');

                                                               
if (!/import \{ MessageInsight \} from '\.\/chat\/MessageInsight'/.test(pane)) fail('MessageInsight not imported');
if (!/<MessageInsight\b/.test(pane)) fail('MessageInsight not rendered in the footer');
if (/\{m\.thinkingMs != null && tokens && ' · '\}/.test(pane)) fail('old inline token line must be removed');
const insight = read('src/components/chat/MessageInsight.tsx');
if (!/toolCalls/.test(insight) || !/ToolCallBlock/.test(insight)) fail('MessageInsight must list tool calls (ToolCallBlock)');

                                                                   
                                                                                
                                                                  
function sideChatIsolationProblems(source) {
  const problems = [];
  const region = (startPattern, endPattern, label, from = 0) => {
    const relativeStart = source.slice(from).search(startPattern);
    if (relativeStart < 0) {
      problems.push(`${label} start missing`);
      return { text: '', start: -1, end: -1 };
    }
    const start = from + relativeStart;
    const relativeEnd = source.slice(start).search(endPattern);
    if (relativeEnd < 0) {
      problems.push(`${label} end missing`);
      return { text: '', start, end: -1 };
    }
    const end = start + relativeEnd;
    return { text: source.slice(start, end), start, end };
  };

  const helper = region(
    /async function runIsolatedSideChat\(/,
    /\/\*\* Mobile \/btw:/,
    'shared side-chat helper',
  );
  if (helper.text) {
    if (!/const payload:\s*ChatPayload\s*=/.test(helper.text)) problems.push('shared side-chat helper must build a ChatPayload');
    if (!/enableTools:\s*false/.test(helper.text)) problems.push('shared side-chat helper must run with NO tools');
    if (!/workerExecution:\s*true/.test(helper.text)) problems.push('shared side-chat helper must stay isolated from normal session execution');
    if (!/persistThread:\s*false/.test(helper.text)) problems.push('shared side-chat helper must not persist a thread');
  }

  const mobile = region(
    /\/\*\* Mobile \/btw:/,
    /\/\/ ── Side chat:/,
    'mobile /btw side-chat path',
    helper.end > 0 ? helper.end : 0,
  );
  if (mobile.text && !/runIsolatedSideChat\s*\(\s*\{/.test(mobile.text)) {
    problems.push('mobile /btw must call the shared side-chat helper');
  }
  if (!/sideChatAsk:\s*runMobileSideChat/.test(source)) {
    problems.push('mobile slash-command bridge must wire /btw to runMobileSideChat');
  }

  const desktop = region(
    /ipcMain\.handle\(\s*'claude:sideChat'/,
    /interface FetchStreamArgs\s*\{/,
    'desktop claude:sideChat handler',
    mobile.end > 0 ? mobile.end : 0,
  );
  if (desktop.text && !/runIsolatedSideChat\s*\(\s*\{/.test(desktop.text)) {
    problems.push('desktop claude:sideChat handler must call the shared side-chat helper');
  }
  return { problems, helper };
}

const sideChatCheck = sideChatIsolationProblems(main);
if (sideChatCheck.problems.length) fail(sideChatCheck.problems[0]);

                                                                      
const helperWithoutNoTools = sideChatCheck.helper.text.replace(/\n\s*enableTools:\s*false,?/, '');
if (helperWithoutNoTools === sideChatCheck.helper.text) fail('side-chat negative mutant could not remove enableTools:false');
const noToolsMutant = main.slice(0, sideChatCheck.helper.start)
  + helperWithoutNoTools
  + main.slice(sideChatCheck.helper.end);
if (!sideChatIsolationProblems(noToolsMutant).problems.some((problem) => /NO tools/.test(problem))) {
  fail('side-chat guard must detect removal of enableTools:false');
}

if (!/sideChat:/.test(preload) || !/onSideChat:/.test(preload)) fail('preload must bridge sideChat + onSideChat');
if (!/sideChat:/.test(types) || !/onSideChat:/.test(types)) fail('types must declare sideChat + onSideChat');
const sc = read('src/components/chat/SideChat.tsx');
if (!/onClose/.test(sc) || !/window\.api\.claude[\s\S]{0,40}\.sideChat\(/.test(sc)) fail('SideChat component must call the sideChat IPC and support close');

                           
if (!/onQuote/.test(pane)) fail('Reply-to (onQuote) action missing');
if (!/setSideChatOpen\(true\)/.test(pane)) fail('Ask (side chat) action missing');
if (!/quoteInComposer/.test(pane)) fail('quoteInComposer helper missing');

                                      
if (!/setDismissed\(true\)/.test(pane)) fail('plan strip must fully dismiss when complete');
if (!/if \(dismissed\) return null;/.test(pane)) fail('plan strip dismissal must remove it');
if (!/drop any STALE plan strip/.test(pane)) fail('new turn must clear a stale plan');

                           
if (!/setSpellCheckerLanguages\(\['en-US'\]\)/.test(main)) fail('spellcheck must force en-US');
if (!/spellcheck: true/.test(main)) fail('main window webPreferences must set spellcheck: true');

                               
if (!/name: 'browser_interactables'/.test(main)) fail('browser_interactables tool missing');
if (!/name: 'browser_forms'/.test(main)) fail('browser_forms tool missing');
if (!/name === 'browser_interactables'/.test(main)) fail('browser_interactables handler missing');
if (!/name === 'browser_forms'/.test(main)) fail('browser_forms handler missing');

                                 
if (!/Author your persona PROACTIVELY/.test(main)) fail('persona guidance must instruct proactive self-authoring');

console.log('check-chat-redesign-wave: OK (thinking-bottom · insight chip · side chat · reply/ask · plan auto-dismiss · spellcheck · interactables/forms · proactive persona)');
