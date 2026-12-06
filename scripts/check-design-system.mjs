                                                                
  
                                                                          
                                                                        
                                                                               
                                                                                 
                                                                             
                                                                                
                                                                                
                                                                               
                                                                               
                                                                                
                                                          
import fs from 'node:fs';

function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

                                                                          
const barrel = read('src/components/ui/index.ts');
for (const name of [
  'Button',
  'Input',
  'Textarea',
  'Select',
  'Switch',
  'Checkbox',
  'Badge',
  'Spinner',
  'Skeleton',
  'EmptyState',
  'ErrorState',
  'ToastProvider',
  'useToast',
  'Modal',
  'Tooltip',
  'StateOrb',
  'PaneHeader',
]) {
  assert(new RegExp(`\\b${name}\\b`).test(barrel), `ui/index.ts must export ${name}`);
}
assert(/buttonClasses/.test(barrel), 'ui/index.ts must export buttonClasses (link-as-button escape hatch)');
assert(/focusRing/.test(barrel), 'ui/index.ts must export focusRing');

                                                      
const button = read('src/components/ui/Button.tsx');
                                                                                         
const buttonCode = button.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
assert(/text-accent-foreground/.test(buttonCode), 'Button primary must use text-accent-foreground (theme-aware on-accent color)');
assert(!/text-white/.test(buttonCode), 'Button must NOT use raw text-white (fails contrast on the high-contrast cyan accent)');
assert(/focusRing/.test(button), 'Button must use the centralized focusRing');
assert(/forwardRef/.test(button) && /displayName/.test(button), 'Button must forwardRef + set displayName');
assert(/aria-busy/.test(button), 'Button must set aria-busy when loading');
                                                                              
                                                                          
                                                              
assert(/shadow-\[inset_0_1px_0_rgba\(255,255,255,0\.18\)\]/.test(buttonCode), 'Button primary must carry the literal inset top facet');
assert(!/var\(--cd-acsh\)/.test(buttonCode), 'Button must not consume --cd-acsh (ThemeModal can inline-write a glow into it)');

                                                                                     
const css = read('src/index.css');
const fgCount = (css.match(/--accent-foreground-rgb:/g) || []).length;
assert(fgCount >= 3, `--accent-foreground-rgb must be defined for all 3 themes (dark/light/high-contrast); found ${fgCount}`);
const tw = read('tailwind.config.js');
assert(/accent-foreground-rgb/.test(tw), 'tailwind.config must map accent.foreground to --accent-foreground-rgb');
                                                                                 
                                                                          
assert(
  /--accent-foreground-rgb:\s*(?:0\s+16\s+20|var\(--cd-onac-rgb\))/.test(css) &&
    /html\.high-contrast\s*\{[\s\S]*?--cd-onac-rgb:\s*0\s+16\s+20/.test(css),
  'high-contrast on-accent text must be near-black (0 16 20) via --accent-foreground-rgb or --cd-onac-rgb in the html.high-contrast block',
);

                                                                             
                                                                               
                                                                        
for (let i = 1; i <= 8; i++) {
  assert(new RegExp(`--tabgroup-${i}-rgb:`).test(css), `index.css must define --tabgroup-${i}-rgb`);
}
assert(/tabgroup:\s*\{/.test(tw), 'tailwind.config must map the tabgroup-1..8 color scale');
const browserPane = read('src/components/BrowserPane.tsx');
assert(/tabgroup-[1-8]/.test(browserPane), 'BrowserPane must use the warm tabgroup tokens for GROUP_COLORS');
assert(!/bg-(blue|red|green|yellow|pink|purple|cyan|orange)-500/.test(browserPane), 'BrowserPane must NOT use cold Tailwind -500 tab-group colors');

                                                                        
                                                                     
for (const f of [
  'src/components/ChatPane.tsx',
  'src/components/TitleBar.tsx',
  'src/components/SessionsBar.tsx',
  'src/components/BrowserPane.tsx',
]) {
  assert(/focusRing/.test(read(f)), `${f} must adopt the canonical focusRing (DESIGN.md a11y)`);
  assert(!/shadow-2xl/.test(read(f)), `${f} must use the shadow-e3/e4 elevation ladder, not raw shadow-2xl`);
}
const chatPane = read('src/components/ChatPane.tsx');
const chatPaneCode = chatPane.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
assert(/import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*['"]\.\/ui['"]/.test(chatPane), 'ChatPane must import the sanctioned Apex Select primitive');
assert(!/^\s*<select\b/m.test(chatPaneCode), 'ChatPane must not render a raw <select>; use the accessible Apex Select primitive');

                                                                          
                                                                         
                                                                               
                                                                             
                                                                              
                                            
{
  const cssx = read('src/index.css');
  assert(
    /html:not\(\.high-contrast\)[\s\S]{0,180}textarea[\s\S]{0,140}:focus-visible\s*\{\s*outline:\s*none/.test(cssx),
    'index.css must suppress the generic square :focus-visible outline on text fields in normal mode',
  );
  assert(
    /html\.high-contrast[\s\S]{0,180}textarea[\s\S]{0,140}:focus-visible\s*\{\s*outline:\s*none/.test(cssx),
    'index.css must ALSO suppress the square :focus-visible outline on text fields in high-contrast',
  );
  assert(
    /html\.high-contrast[\s\S]{0,180}:is\(select, input[\s\S]{0,140}:focus-visible\s*\{\s*box-shadow:\s*0 0 0 2px var\(--accent\)/.test(cssx),
    'index.css high-contrast must give select/input a solid accent box-shadow ring in place of the suppressed square',
  );
  const chat = read('src/components/ChatPane.tsx');
  assert(/outline-none/.test(chat), 'composer textarea must keep outline-none (focus shown by the rounded wrapper)');
}

                                                                           
                                                                            
function walkTsx(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walkTsx(p, acc);
    else if (e.name.endsWith('.tsx')) acc.push(p);
  }
  return acc;
}
const tsxFiles = walkTsx('src');
const SELECT_OK = new Set(['src/components/ui/Select.tsx', 'src/components/EmbedHost.tsx']);
for (const f of tsxFiles) {
  const code = read(f);
  const norm = f.replace(/\\/g, '/');
  assert(!/\binputCls\s*=/.test(code), `${norm}: hand-rolled inputCls is banned - use the <Input> primitive`);
  if (!norm.startsWith('src/components/ui/')) {
    assert(!/peer-checked/.test(code), `${norm}: hand-rolled peer-checked toggle is banned - use the <Switch> primitive`);
  }
  assert(!/shadow-2xl/.test(code), `${norm}: shadow-2xl is banned - use the elevation ladder (shadow-e3 floating / shadow-e4 modal)`);
  if (/<select[\s>]/.test(code)) {
    assert(SELECT_OK.has(norm), `${norm}: raw <select> is banned - use the <Select> primitive`);
  }
  assert(!/bg-accent hover:bg-accent-hover text-bg-base/.test(code), `${norm}: accent button must use text-accent-foreground, not text-bg-base`);
  assert(!/bg-accent hover:bg-accent-hover text-white\b/.test(code), `${norm}: accent button must use text-accent-foreground, not text-white`);
}

                                                          
const permPrompt = read('src/components/PermissionPrompt.tsx');
assert(/role="dialog"/.test(permPrompt) && /aria-modal="true"/.test(permPrompt), 'PermissionPrompt must be a labeled modal dialog (a11y)');
assert(/bg-bg-overlay/.test(permPrompt) && /shadow-e4/.test(permPrompt), 'PermissionPrompt must use the level-4 surface (bg-overlay + shadow-e4)');
assert(/text-accent-foreground/.test(permPrompt), 'PermissionPrompt Allow button must use the theme-aware on-accent token');
const browserPerm = read('src/components/BrowserPermissionPrompt.tsx');
assert(/bg-bg-overlay/.test(browserPerm) && /shadow-e3/.test(browserPerm), 'BrowserPermissionPrompt must use the level-3 surface (bg-overlay + shadow-e3)');

                                                                   
                                                                              
                                                                             
                                                                     
assert(/--cd-canvas:/.test(css) && /--cd-ac:/.test(css), 'index.css must define the --cd-* source tokens (canvas + accent)');
for (const cls of ['theme-warm', 'theme-carbon']) {
  assert(new RegExp(`html\\.${cls}\\s*\\{`).test(css), `index.css must define the html.${cls} theme-variant block`);
}
for (const acc of ['clay', 'ocean', 'sage', 'iris']) {
  assert(new RegExp(`\\.accent-${acc}\\b`).test(css), `index.css must define the html.accent-${acc} accent block`);
}
for (const t of ['--bg-base:', '--bg-panel:', '--text-primary:', '--accent:', '--border:', '--success:', '--warn:', '--danger:', '--shadow-e2:', '--hairline:']) {
  const n = (css.match(new RegExp(t.replace(/[-]/g, '\\$&'), 'g')) || []).length;
  assert(n >= 4, `legacy token ${t} must stay defined (aliased) in all 4 theme blocks; found ${n}`);
}
                                                                                               
assert(!/--[a-z0-9-]+-rgb:\s*[^;]*(?:,|#)/.test(css), 'every -rgb token must be a space-separated triplet (no comma / no hex)');
const themeStore = read('src/stores/sessions.ts');
assert(/applyAccentClass/.test(themeStore) && /applyThemeVariant/.test(themeStore), 'sessions.ts must wire applyAccentClass + applyThemeVariant onto the <html>-class mechanism');

                                                                               
                                                                               
                                                                           
                                                                         
                                                                       
                                                                           
                                                                         
                                                                          
                                                                          
                                                                               
               
                                                                               
{
                                                                               
  assert(!/--prism/.test(css), 'EMBER: the prism tokens must be gone (superseded direction; no second gradient)');
  assert(!/lavender|--prism-sky/.test(css), 'EMBER: no lavender/sky hue anchors (no blue/purple gradients, operator rule F1)');

                                                                               
  for (const t of [
    '--ink-void:', '--ink-900:', '--ink-800:', '--ink-700:', '--ink-600:', '--ink-500:',
    '--ink-void-rgb:', '--ink-900-rgb:', '--ink-800-rgb:', '--ink-700-rgb:', '--ink-600-rgb:', '--ink-500-rgb:',
    '--text-hi:', '--text-mid:', '--text-low:', '--text-dim:',
    '--hairline-lit:',
    '--ember:', '--ember-rgb:', '--ember-hot:', '--ember-hot-rgb:', '--ember-deep:', '--ember-deep-rgb:',
    '--ember-glow:', '--ember-wash:',
    '--sig-live:', '--sig-live-rgb:', '--sig-warn:', '--sig-warn-rgb:', '--sig-stop:', '--sig-stop-rgb:', '--sig-cool:', '--sig-cool-rgb:',
    '--grain:', '--orb-grain:',
    '--font-ui:', '--font-serif:', '--font-mono:',
    '--ease-quiet:', '--ease-nav:', '--ease-loop:', '--dur-instant:', '--dur-quick:', '--dur-base:', '--dur-slow:',
  ]) {
    assert(css.includes(t), `index.css must define the EMBER token ${t}`);
  }
  assert(/--ease-out:\s*var\(--ease-quiet\)/.test(css), 'legacy --ease-out must alias --ease-quiet');

                                                                               
  function block(marker) {
    const i = css.indexOf(marker);
    assert(i >= 0, `index.css must contain the ${marker} block`);
    const j = css.indexOf('\n}', i);
    return css.slice(i, j);
  }
  const blocks = {
    ':root': block(':root {'),
    'html.theme-warm': block('html.theme-warm {'),
    'html.theme-carbon': block('html.theme-carbon {'),
    'html.light': block('html.light {'),
    'html.high-contrast': block('html.high-contrast {'),
    'html.light.high-contrast': block('html.light.high-contrast {'),
  };

                                                                             
                                                                                
  const PAIRED = ['canvas', 's05', 's1', 's15', 's2', 's3', 's3h', 'well', 'view', 'line', 't1', 't2', 't3', 't4', 't5'];
  for (const [name, text] of Object.entries(blocks)) {
    for (const t of PAIRED) {
      assert(new RegExp(`--cd-${t}:`).test(text), `${name} must define --cd-${t}`);
      assert(new RegExp(`--cd-${t}-rgb:`).test(text), `${name} must define the -rgb twin --cd-${t}-rgb`);
    }
  }

                                                                           
                                                                              
                                                                                
  const FILLS = ['canvas', 's05', 's1', 's15', 's2', 's3', 'well', 'view'];
  for (const [name, text] of Object.entries(blocks)) {
    for (const t of FILLS) {
      const m = text.match(new RegExp(`--cd-${t}:\\s*#([0-9a-fA-F]{6})`));
      assert(m, `${name}: --cd-${t} must be a 6-digit hex`);
      const r = parseInt(m[1].slice(0, 2), 16);
      assert(
        r < 0x2e || r > 0x6a,
        `${name}: surface --cd-${t} #${m[1]} sits in the banned mid-grey band (#2E2A26..#6A625B). Surfaces commit to an extreme; that band is for borders and disabled text only.`,
      );
    }
  }

                                                                              
  const weights = [...css.matchAll(/font-weight:\s*([a-z0-9]+)/g)].map((m) => m[1]);
  for (const w of weights) {
    assert(w === '400' || w === '550', `index.css declares font-weight ${w}; only 400 and 550 exist in EMBER`);
  }
  assert(/fontWeight:\s*\{/.test(tw), 'tailwind.config must carry the fontWeight kill-switch block');
  const twWeights = [...tw.matchAll(/(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black):\s*'(\d+)'/g)].map((m) => m[1]);
  assert(twWeights.length >= 9, 'tailwind fontWeight must remap all nine named weights');
  for (const w of twWeights) {
    assert(w === '400' || w === '550', `tailwind fontWeight maps a named weight to ${w}; only 400 and 550 exist`);
  }
  const twFontSizeWeights = [...tw.matchAll(/fontWeight:\s*'(\d+)'/g)].map((m) => m[1]);
  for (const w of twFontSizeWeights) {
    assert(w === '400' || w === '550', `tailwind fontSize declares fontWeight ${w}; only 400 and 550 exist`);
  }
                                                                      
  assert(/\.markdown-body strong[\s\S]{0,80}font-weight:\s*550/.test(css), 'markdown strong/b must render at 550 (no 700 anywhere)');

                                                                               
  const paneShadows = [...css.matchAll(/--shadow-pane:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert(paneShadows.length >= 4, '--shadow-pane must be defined in all four theme blocks');
  for (const v of paneShadows) {
    assert(
      /^0 0 0 1px var\(--(?:cd-hairline|border)\)(?:, inset 0 1px 0 var\(--cd-edge3\))?$/.test(v),
      `--shadow-pane must be a hairline ring (+ optional inset facet) with NO drop shadow; got "${v}"`,
    );
  }
  assert(/\.pane-float\s*\{[\s\S]{0,400}?box-shadow:\s*var\(--shadow-pane\)/.test(css), '.pane-float must consume --shadow-pane');
  assert(/--radius-pane:\s*\d+px/.test(css), 'index.css must define --radius-pane');
  assert(/\.pane-float\s*\{[\s\S]{0,200}?border-radius:\s*var\(--radius-pane/.test(css), '.pane-float must consume --radius-pane');
                                                                           
  assert(/--pane-gap:\s*8px/.test(css) && /--pane-edge:\s*5px/.test(css), 'pane gap/edge must stay at the shipped 8px/5px tuning');

                                                                               
  const blooms = (css.match(/radial-gradient\(120% 80% at 50% 100%, var\(--ember-wash\)/g) || []).length;
  assert(blooms === 1, `there must be exactly ONE ember bloom (found ${blooms})`);
                                                                           
  assert(/\.app-shell-glow\s*\{[\s\S]{0,120}?background-image:\s*var\(--grain\)/.test(css), '.app-shell-glow must carry the grain lattice');
  assert(/\.surface-lit\s*\{[\s\S]{0,200}?var\(--grain\)/.test(css), '.surface-lit must carry the grain lattice');

                                                                               
  assert(/@property --beam-angle/.test(css), 'index.css must register --beam-angle for the border beam');
  assert(/\.is-working::after[\s\S]{0,600}?conic-gradient\(from var\(--beam-angle\)/.test(css), '.is-working must paint the conic border beam');
  assert(/@keyframes beam/.test(css), 'the beam keyframes must exist');
  assert(/\.orb\s*\{/.test(css) && /var\(--orb-grain\)/.test(css), 'the state orb must exist and use the pre-rendered grain tile');
  for (const s of ['idle', 'listening', 'thinking', 'working', 'searching', 'blocked']) {
    assert(css.includes(`.orb[data-state='${s}']`), `the orb must define the '${s}' state`);
  }
  assert(/\.orb\[data-state='blocked'\]::after\s*\{\s*animation:\s*none/.test(css), 'a blocked orb must stop dead (stillness demands attention)');
                                         
  assert(/\.is-working::after\s*\{\s*\r?\n?\s*animation:\s*none\s*!important/.test(css.replace(/\.orb::after,[\s\S]{0,120}?\.is-working::after/g, '.is-working::after')) || /prefers-reduced-motion[\s\S]{0,4000}is-working/.test(css), 'reduced-motion must kill the beam');

                                                                               
  assert(/\.pane-header\s*\{[\s\S]{0,200}?height:\s*32px/.test(css), '.pane-header must be the 32px labelled band');
  assert(/content:\s*'BROWSER'/.test(css), 'the browser pane must carry its mono bay label');
  assert(/\.t-micro\s*\{[\s\S]{0,200}?var\(--font-mono\)/.test(css), '.t-micro must be the mono micro label');
                                                                                 
  assert(/\.eyebrow\s*\{[\s\S]{0,120}?font-family:\s*var\(--font-mono\)/.test(css), '.eyebrow must render in the mono instrument voice');
  const sessionsBar = read('src/components/SessionsBar.tsx');
  assert(/eyebrow/.test(sessionsBar), 'SessionsBar must use the .eyebrow kicker for menu group headers');

                                                                            
                                                                               
  assert(/\.shimmer\s*\{/.test(css), 'index.css must keep the .shimmer placeholder defined');
  assert(!/\.shimmer\s*\{[\s\S]{0,300}?animation:/.test(css), '.shimmer must be STATIC (skeleton shimmer is a banned decorative loop)');
  assert(/StateOrb/.test(sessionsBar) && /is-working/.test(sessionsBar), 'SessionsBar must wear the state orb + border beam on a streaming tab');

                                                                               
  for (const t of ['--type-micro:', '--type-display:', '--type-title:', '--type-body:', '--type-label:', '--type-caption:', '--type-figure:']) {
    assert(css.includes(t), `index.css must define the type token ${t}`);
  }
  assert(/--type-display:\s*22px/.test(css) && /--type-figure:\s*28px/.test(css), 'display is the 22px serif greeting; the 28px figure is the ceiling');
  assert(/display:\s*\['var\(--type-display/.test(tw), 'tailwind.config must map text-display to --type-display');
  assert(/\.text-display\s*\{[\s\S]{0,120}?var\(--font-serif\)/.test(css), 'text-display must be re-expressed in the serif greeting voice');

                                                                               
  for (const fam of ['ink:', 'ember:', 'sig:']) {
    assert(tw.includes(fam), `tailwind.config must map the EMBER ${fam.replace(':', '')} color family`);
  }

                                                                               
  const buttonSizes = button.match(/const SIZES[\s\S]*?\};/);
  assert(buttonSizes && !/rounded-(?:sm|md|lg|xl)/.test(buttonSizes[0]) && (buttonSizes[0].match(/rounded-full/g) || []).length >= 3,
    'Button SIZES must be pills (rounded-full on every size, no rect radius)');
  const titleBar = read('src/components/TitleBar.tsx');
  assert(/titlebar-drag[^`"']*bg-transparent/.test(titleBar), 'TitleBar root must stay transparent over the field');
  assert(/titlebar-wco/.test(titleBar) && /windowControlsOverlay/.test(titleBar),
    'TitleBar must keep reserving the OS window-controls overlay (titlebar-wco + navigator.windowControlsOverlay)');
  assert(/titlebar-wco\s*\{/.test(css) && /env\(titlebar-area-width/.test(css), 'index.css must keep the .titlebar-wco env() reservation');
  assert(/t-micro/.test(titleBar), 'TitleBar wordmark must speak the mono instrument voice (t-micro)');
  assert(/h-11 flex items-center gap-1 px-2 bg-transparent/.test(sessionsBar), 'SessionsBar root must stay transparent over the field');
  assert(/--provider-\$\{provider\}-rgb/.test(sessionsBar), 'Session tabs must keep the provider identity color');
                                                                           
  assert(!/--provider-openai-rgb:\s*0 169 189/.test(css), 'provider marks must be the muted EMBER set (openai rides sage, not neon teal)');
}

                                                                            
const design = read('DESIGN.md');
assert(/Apex Design System/.test(design) && /Color Palette/.test(design), 'DESIGN.md must be the Apex design-system contract');
assert(/EMBER/.test(design), 'DESIGN.md must document the EMBER direction');
for (const mem of ['CLAUDE.md', 'AGENTS.md', 'CODEX.md']) {
  assert(/DESIGN\.md/.test(read(mem)), `${mem} must reference DESIGN.md so UI work reads it first`);
}

console.log('design-system contract checks passed');
