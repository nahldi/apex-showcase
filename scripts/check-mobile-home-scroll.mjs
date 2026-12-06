                                                                             
                                                                              
                                                                               
                                                                        
                                                                                 
                                                                          
                                                                             
                                                                     
                                                                                
                                                                            
import fs from 'node:fs';
const fail = (m) => { console.error('check-mobile-home-scroll: FAIL - ' + m); process.exit(1); };
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

const css = fs.readFileSync('mobile-portal/web/styles.css', 'utf8');

                                                                                 
                                                                               
const bodyRule = css.match(/\.body \{[\s\S]*?\n\}/);
if (!bodyRule) fail('styles.css must keep a `.body {` rule (the shared screen scroller)');
need(bodyRule[0], /min-height:\s*0/, '.body must set min-height:0 (iOS column-flex scroll-container fix — without it the home deck cannot scroll)');
need(bodyRule[0], /flex:\s*1/, '.body must keep flex:1 (fills the screen column)');
need(bodyRule[0], /overflow-y:\s*auto/, '.body must keep overflow-y:auto');
need(bodyRule[0], /-webkit-overflow-scrolling:\s*touch/, '.body must keep -webkit-overflow-scrolling:touch (native momentum)');

                                                                                 
                                                                
for (const sel of ['html', 'body']) {
  const block = css.match(new RegExp('(?:^|\\n)' + sel + ' \\{[\\s\\S]*?\\n\\}'));
  if (!block) fail(`styles.css must keep a top-level \`${sel} {\` rule`);
  const fill = block[0].indexOf('height: -webkit-fill-available');
  const dvh = block[0].indexOf('height: 100dvh');
  if (fill === -1 || dvh === -1) fail(`${sel} must declare both height:-webkit-fill-available and height:100dvh`);
  if (dvh < fill) fail(`${sel} must declare height:100dvh AFTER -webkit-fill-available (dvh wins on modern iOS)`);
}

                                                                                
                                                                            
need(css, /@supports \(-webkit-touch-callout: none\) and \(not \(height: 100dvh\)\)/,
  'the -webkit-fill-available @supports block must be gated on `not (height: 100dvh)`');

                                                                                    
                                                                                     
const app = fs.readFileSync('mobile-portal/web/app.js', 'utf8');
need(app, /class: 'body deck-body'/, 'renderChats must mount the deck list as .body.deck-body (inherits the scroll chain)');
need(css, /\.deck-dock \{ position: fixed;/, '.deck-dock must stay position:fixed (pinned while the list scrolls)');

console.log('check-mobile-home-scroll: PASS');
