                                                                               
                                                                                   
                                                                                
                                                                               
  
                                                                                
                                                           











import fs from 'node:fs';

const fail = (m) => { throw new Error('check-mobile-thinking-scroll: ' + m); };
const src = fs.readFileSync('mobile-portal/web/app.js', 'utf-8');
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                            
need(/const prevTop = threadEl\.scrollTop;/,
  'renderThread must capture the reader scrollTop (prevTop) BEFORE the innerHTML reset');
need(/const pin = scroll \|\| stickBottom;/,
  'renderThread must derive pin = scroll || stickBottom');
need(/threadEl\.scrollTop = prevTop;/,
  'renderThread must RESTORE the reader scrollTop (prevTop) when not pinning to bottom');
                                                                                 
                                                             
no(/for \(const m of state\.messages\) thread\.appendChild\(messageNode\(m\)\);\s*\n\s*if \(scroll \|\| stickBottom\) scrollThread\(\);\s*\n\s*else suppressScrollEval = false;/,
  'renderThread still uses the stranding `else suppressScrollEval=false` with no scroll restore (the bug)');

                                                        
function extract(name) {
  const start = src.indexOf(`function ${name}(`);
  if (start < 0) fail('source not found: ' + name);
  let i = src.indexOf('{', start), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return src.slice(start, i);
}

const body = extract('renderThread') + '\nreturn renderThread;';

                                                                                 
                                                                                     
                                                                                   
                                                                        
function runRender({ scrollTop, fullHeight, clientHeight, stickBottom, scroll }) {
  let _top = scrollTop;
  const threadEl = {
    clientHeight,
    scrollHeight: fullHeight,
    get scrollTop() { return _top; },
    set scrollTop(v) { _top = Math.max(0, Math.min(v, this.scrollHeight - this.clientHeight)); },
    _thread: null,
  };
  const thread = {
    set innerHTML(v) {
      if (v === '') { threadEl.scrollHeight = clientHeight; _top = 0; }                          
    },
    appendChild() { threadEl.scrollHeight = fullHeight; },
  };
  threadEl._thread = thread;
  const state = { messages: [{}, {}, {}] };                                                       
  const el = () => ({});
  const messageNode = () => ({});
                                                                                      
  const scrollThread = () => { threadEl.scrollTop = threadEl.scrollHeight; };
  const requestAnimationFrame = (fn) => fn();
                                                                                
                                                                                
                                                                     
  const syncWorkingIndicator = () => {};
                                                                                
                                                                                     
  const syncQuickChips = () => {};
  let suppressScrollEval = false;
                                                                            
                                                                                   
  const make = new Function(
    'threadEl', 'stickBottom', 'suppressScrollEval', 'state', 'el', 'messageNode', 'scrollThread', 'requestAnimationFrame', 'syncWorkingIndicator', 'syncQuickChips',
    body,
  );
  const renderThread = make(threadEl, stickBottom, suppressScrollEval, state, el, messageNode, scrollThread, requestAnimationFrame, syncWorkingIndicator, syncQuickChips);
  renderThread(scroll);
  return { top: threadEl.scrollTop, bottom: threadEl.scrollHeight - threadEl.clientHeight };
}

                                                                                 
                                                                
{
  const r = runRender({ scrollTop: 500, fullHeight: 5000, clientHeight: 800, stickBottom: false, scroll: false });
  if (r.top === 0) fail('scrolled-up re-render stranded the reader at the TOP (the bug)');
  if (r.top !== 500) fail(`scrolled-up re-render must preserve scrollTop=500, got ${r.top}`);
}
                                                            
{
  const r = runRender({ scrollTop: 4200, fullHeight: 5000, clientHeight: 800, stickBottom: true, scroll: false });
  if (r.top !== r.bottom) fail(`at-bottom re-render must magnet to bottom (${r.bottom}), got ${r.top}`);
}
                                                                                         
{
  const r = runRender({ scrollTop: 500, fullHeight: 5000, clientHeight: 800, stickBottom: false, scroll: true });
  if (r.top !== r.bottom) fail(`explicit scroll=true must pin to bottom (${r.bottom}), got ${r.top}`);
}
                                                                    
{
  const r = runRender({ scrollTop: 40, fullHeight: 8000, clientHeight: 800, stickBottom: false, scroll: false });
  if (r.top !== 40) fail(`reader near top must stay at 40, got ${r.top}`);
}

console.log('check-mobile-thinking-scroll: OK (contract + 4 scroll behaviours)');
