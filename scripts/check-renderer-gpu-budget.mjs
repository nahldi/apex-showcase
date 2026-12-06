#!/usr/bin/env node
   
                            
  
                                                                               
                                                                               
                                                                            
                                                                             
                                                                           
                                                                            
                   
  
                                  
                                                                              
                                                                             
                                                                                
                                                                               
                                                                        
                                                                               
                                                                        
  
                                                                            
                                                                          
                              
  
         
                                               
                                                           
   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureArg = process.argv.find((a) => a.startsWith('--fixture='));
const fixture = fixtureArg ? fixtureArg.slice('--fixture='.length) : '';
const selfTest = process.argv.includes('--self-test') || (!fixtureArg && !process.argv.includes('--no-self-test'));

const REL = {
  css: 'src/index.css',
  thinking: 'src/components/chat/ThinkingRow.tsx',
};
const src = {
  css: readFileSync(path.join(root, REL.css), 'utf8'),
  thinking: readFileSync(path.join(root, REL.thinking), 'utf8'),
};

                                                                                
                                                                          
const FIXTURES = {
  'permanent-will-change':
    'reinstate a standing will-change next to an infinite animation',
  'ungated-trigger-glow': 'drop the idle pause gate on the always-mounted glow',
  'ungated-tailwind-loops': 'drop the pause gate on looping animate-* utilities',
  'ticker-2hz': 'speed the ThinkingRow ticker back up to 500ms',
  'ticker-ungated': 'run the ticker regardless of streaming',
  'ticker-leaks': 'drop the clearInterval cleanup',
};

switch (fixture) {
  case 'permanent-will-change':
    src.css = src.css.replace(
      /(\.apex-trigger-glow\s*\{[^}]*?infinite;)/,
      '$1 will-change: opacity;'
    );
    break;
  case 'ungated-trigger-glow':
    src.css = src.css.replace(
      /html\.resizing \.apex-trigger-glow,\s*\[data-app-idle='true'\] \.apex-trigger-glow \{[^}]*\}/,
      ''
    );
    break;
  case 'ungated-tailwind-loops':
    src.css = src.css.replace(
      /html\.resizing \.animate-pulse,[\s\S]*?\}/,
      ''
    );
    break;
  case 'ticker-2hz':
    src.thinking = src.thinking.replace('Date.now()), 1000)', 'Date.now()), 500)');
    break;
  case 'ticker-ungated':
    src.thinking = src.thinking.replace('if (!streaming) return;\n    setNowTick', 'setNowTick');
    break;
  case 'ticker-leaks':
    src.thinking = src.thinking.replace('return () => clearInterval(id);', '');
    break;
  default:
    break;
}

const failures = [];
const fail = (contract, detail) => failures.push(`${contract} — ${detail}`);

                                                                                
                                                                              
                                                                        
function rules(css) {
  const out = [];
                                                                                
                                                             
  const re = /([^{}]+)\{([^{}]*)\}/g;
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let m;
  while ((m = re.exec(css))) {
    out.push({ selector: m[1].trim(), body: m[2] });
  }
  return out;
}
const lineOf = (text, needle) => {
  const i = text.indexOf(needle);
  return i < 0 ? 0 : text.slice(0, i).split('\n').length;
};

                                                                                
{
  const bad = rules(src.css).filter(
    (r) =>
      /will-change\s*:/.test(r.body) &&
      /animation\s*:[^;]*\binfinite\b/.test(r.body) &&
      !/will-change\s*:\s*auto/.test(r.body)
  );
  for (const r of bad) {
    fail(
      'C1 no-permanent-will-change',
      `${REL.css}: rule "${r.selector}" pins a compositor layer with will-change while running an infinite animation. ` +
        'An opacity/transform keyframe is already promoted while it runs; the standing hint only costs VRAM. Remove it.'
    );
  }
}

                                                                                
{
                                                    
  const hasGlow = /\.apex-trigger-glow\s*\{[^}]*animation:[^;]*infinite/.test(src.css);
  if (hasGlow) {
    const gated = rules(src.css).some(
      (r) =>
        /\.apex-trigger-glow\b/.test(r.selector) &&
        /animation-play-state\s*:\s*paused/.test(r.body)
    );
    if (!gated)
      fail(
        'C2 idle-gated-loops',
        `${REL.css}:${lineOf(src.css, '.apex-trigger-glow {')} — .apex-trigger-glow runs an infinite animation on ALWAYS-MOUNTED composer chrome ` +
          "with no idle gate. Add an `animation-play-state: paused` rule keyed on html.resizing / [data-app-idle='true']."
      );
  }

                                                                                   
                                                                          
  const LOOPS = ['animate-pulse', 'animate-spin', 'animate-ping', 'animate-bounce'];
  const pauseRules = rules(src.css).filter((r) =>
    /animation-play-state\s*:\s*paused/.test(r.body)
  );
  for (const util of LOOPS) {
    const covered = pauseRules.some((r) => r.selector.includes(`.${util}`));
    if (!covered)
      fail(
        'C2 idle-gated-loops',
        `${REL.css} — looping utility .${util} has no \`animation-play-state: paused\` gate. ` +
          'Every infinite loop reachable from always-mounted chrome needs one.'
      );
  }
}

                                                                                 
{
  const t = src.thinking;
  const effect = /useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[streaming\]\);/.exec(t);
  if (!effect) {
    fail(
      'C3 ticker-budget',
      `${REL.thinking} — could not find the streaming-keyed ticker effect (\`useEffect(... , [streaming])\`). ` +
        'The live counter must live in an effect keyed on streaming so it can be torn down.'
    );
  } else {
    const body = effect[1];
    const at = lineOf(t, 'setInterval');

    if (!/if\s*\(!streaming\)\s*return;/.test(body))
      fail(
        'C3 ticker-budget',
        `${REL.thinking}:${at} — the ticker is not guarded by \`if (!streaming) return;\`. It would tick forever on settled turns.`
      );

    const iv = /setInterval\([\s\S]*?,\s*(\d+)\s*\)/.exec(body);
    if (!iv)
      fail('C3 ticker-budget', `${REL.thinking}:${at} — no setInterval with a literal period found inside the streaming effect.`);
    else if (Number(iv[1]) < 1000)
      fail(
        'C3 ticker-budget',
        `${REL.thinking}:${at} — ticker period ${iv[1]}ms is faster than 1Hz. The label renders whole seconds, so anything under 1000ms ` +
          're-renders the row (and forces React to diff every row above it) without changing a pixel.'
      );

    if (!/return\s*\(\)\s*=>\s*clearInterval\(/.test(body))
      fail(
        'C3 ticker-budget',
        `${REL.thinking}:${at} — the effect does not clear its interval in the cleanup. It would leak a timer per streamed message.`
      );
  }

                                                                              
                                                                     
  if (!/data-empty-thinking-status/.test(t))
    fail(
      'C3 ticker-budget',
      `${REL.thinking} — the data-empty-thinking-status branch vanished. Perf work must not delete the redacted-reasoning fallback.`
    );
}

                                                                                
if (selfTest) {
  const missed = [];
  for (const [name, what] of Object.entries(FIXTURES)) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), `--fixture=${name}`], {
      encoding: 'utf8',
    });
    const caught = r.status === 1;
    console.log(`  ${caught ? 'caught' : 'MISSED'}  ${name} (${what})`);
    if (!caught) missed.push(name);
  }
  if (missed.length) {
    console.error(`check-renderer-gpu-budget: FAIL — mutants not caught: ${missed.join(', ')}`);
    process.exit(1);
  }
  console.log(`check-renderer-gpu-budget: ${Object.keys(FIXTURES).length} mutants all caught`);
}

if (failures.length) {
  console.error('check-renderer-gpu-budget: FAIL');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('check-renderer-gpu-budget: PASS');
