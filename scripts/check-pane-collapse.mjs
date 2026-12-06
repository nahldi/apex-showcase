                                                                                
                                                                    
  
                                                                              
                                                                              
                                                                         
                                                                            
                                                                             
                                                                            
  
                                     
                                                                                 
                                                                                
                                                 
                                                                                  
                                                                                
                                                                        
                                                                                   
                                                                                 
                                                                               
                                                  
                                           
import fs from 'node:fs';
import ts from 'typescript';

const FILE = 'src/App.tsx';
const DESIGN = 'DESIGN.md';
const FN = 'collapsePaneDeckSlots';
const fail = (m) => { throw new Error(`check-pane-collapse: ${m}`); };
const source = fs.readFileSync(FILE, 'utf8');
const design = fs.readFileSync(DESIGN, 'utf8');
                                                                            
const designFlat = design.replace(/\s+/g, ' ');

const parse = (text) => ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

                                                                              
                                                  
                                                                              

const collapseClause = /collapse to a single focused column on narrow widths/i;
if (!collapseClause.test(designFlat)) {
  fail(
    `${DESIGN} no longer states the pane-collapse rule this guard enforces. ` +
      'If the spec was deliberately changed, update this guard in the same commit.',
  );
}
if (!/side panels become sheets\/drawers/i.test(designFlat)) {
  fail(`${DESIGN} no longer states the side-panel drawer rule`);
}

const bpLine = design.split('\n').find((l) => /Breakpoints \(Tailwind\)/.test(l));
if (!bpLine) fail(`${DESIGN} §8 breakpoint line not found`);
const bp = Object.fromEntries(
  [...bpLine.matchAll(/\b(sm|md|lg|xl)\s+(\d{3,4})\b/g)].map((m) => [m[1], Number(m[2])]),
);
for (const key of ['sm', 'md', 'lg', 'xl']) {
  if (!Number.isFinite(bp[key])) fail(`${DESIGN} §8 breakpoint "${key}" not parseable from: ${bpLine.trim()}`);
}

                                                                              
                                                                    
                                                                              

function numericConst(sf, name) {
  let value;
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer &&
      ts.isNumericLiteral(node.initializer)
    ) {
      value = Number(node.initializer.text);
    }
    node.forEachChild(walk);
  };
  walk(sf);
  return value;
}

function findFunction(sf, name) {
  let found = null;
  const walk = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.name.text === name) found = node;
    node.forEachChild(walk);
  };
  walk(sf);
  return found;
}

                                                                                  
function assertStructure(text) {
  const sf = parse(text);

                                                        
  const narrowPx = numericConst(sf, 'PANE_DECK_NARROW_PX');
  const compactPx = numericConst(sf, 'PANE_DECK_COMPACT_PX');
  if (!Number.isFinite(narrowPx)) fail('PANE_DECK_NARROW_PX is missing or not a numeric literal');
  if (!Number.isFinite(compactPx)) fail('PANE_DECK_COMPACT_PX is missing or not a numeric literal');
  const published = new Set(Object.values(bp));
  if (!published.has(narrowPx)) {
    fail(`PANE_DECK_NARROW_PX=${narrowPx} is not one of ${DESIGN}'s breakpoints (${[...published].join(', ')})`);
  }
  if (!published.has(compactPx)) {
    fail(`PANE_DECK_COMPACT_PX=${compactPx} is not one of ${DESIGN}'s breakpoints (${[...published].join(', ')})`);
  }
  if (!(narrowPx < compactPx)) fail(`narrow (${narrowPx}) must be a smaller width than compact (${compactPx})`);

                                                                                 
                                                                       
  let ctor = null;
  const walkCtor = (node) => {
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'ResizeObserver') {
      ctor = node;
    }
    node.forEachChild(walkCtor);
  };
  walkCtor(sf);
  if (!ctor) fail('no `new ResizeObserver(...)` — the collapse must be driven by a real width observer');

  let effect = ctor.parent;
  while (effect && !(ts.isCallExpression(effect) && effect.expression.getText(sf) === 'useEffect')) {
    effect = effect.parent;
  }
  if (!effect) fail('the ResizeObserver must be created inside a useEffect (so it is torn down on unmount)');
  const effectText = effect.getText(sf);

  if (!/\.observe\(/.test(effectText)) fail('the ResizeObserver is constructed but never .observe()d');
  if (!/\.disconnect\(\)/.test(effectText)) fail('the ResizeObserver is never disconnected — that leaks on unmount');
  if (!/containerRef\.current/.test(effectText)) fail('the observer must watch the deck element (containerRef.current)');
  if (!/getBoundingClientRect\(\)\.width/.test(effectText)) {
    fail('the observer must measure a real width via getBoundingClientRect().width');
  }
  if (!/setDeckWidth\(/.test(effectText)) fail('the measured width must feed the deck-width state');
                                                                               
  if (!/if\s*\(\s*w\s*>\s*0\s*\)/.test(effectText)) {
    fail('a zero/detached width measurement must be ignored, not treated as a narrow deck');
  }

                                                                                 
  let deck = null;
  const walkDeck = (node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const hasRef = node.attributes.properties.some(
        (a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'ref' && /containerRef/.test(a.initializer?.getText(sf) ?? ''),
      );
      if (hasRef) deck = node;
    }
    node.forEachChild(walkDeck);
  };
  walkDeck(sf);
  if (!deck) fail('could not find the deck element (the one holding ref={containerRef})');
  const deckAttrs = deck.attributes.properties;
  const attr = (name) => {
    const a = deckAttrs.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === name);
    return a ? (a.initializer?.getText(sf) ?? '') : null;
  };
  const dataAttr = attr('data-pane-deck');
  if (dataAttr == null) fail('the deck element must expose data-pane-deck for CSS / portalled sheets');
  if (!/paneDeckSize/.test(dataAttr)) fail('data-pane-deck must be driven by the observed size, not a constant');
  const cls = attr('className');
  if (cls == null || !/pane-deck/.test(cls)) fail('the deck element must carry the pane-deck class hook');
  if (!/pane-deck--\$\{/.test(cls)) fail('the pane-deck class must be size-modified from the observed size');

                                                                            
  if (!/dataset\.paneDeck\s*=/.test(text)) {
    fail('the deck size must be mirrored onto <html> so portalled side panels can become drawers');
  }

                                                                               
                                        
  const fn = findFunction(sf, FN);
  if (!fn) fail(`${FN} is missing — there is no single definition of the collapse`);
  if (!/const leftK: Kind = collapsedSlots\.left;/.test(text)) {
    fail('leftK must come from the collapsed slots, otherwise the collapse is dead code');
  }
  if (!/const trK: Kind = collapsedSlots\.topRight;/.test(text)) fail('trK must come from the collapsed slots');
  if (!/const brK: Kind = collapsedSlots\.bottomRight;/.test(text)) fail('brK must come from the collapsed slots');
  let callsCollapse = false;
  const walkCall = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === FN) callsCollapse = true;
    node.forEachChild(walkCall);
  };
  walkCall(sf);
  if (!callsCollapse) fail(`${FN} is declared but never called from the render`);

                                                                            
                                                                               
  if (!/layout\.scratchpadVisible\s*&&\s*\n?\s*!paneDeckNarrow/.test(text)) {
    fail('the scratchpad side rail must be gated on a non-narrow deck');
  }

  return { narrowPx, compactPx };
}

const thresholds = assertStructure(source);

                                                                              
                                                           
                                                                              

function compileCollapse(text) {
  const sf = parse(text);
  const fn = findFunction(sf, FN);
  if (!fn) fail(`${FN} declaration not found`);
  const js = ts.transpileModule(`${fn.getText(sf).replace(/^export\s+/, '')}\nmodule.exports = { ${FN} };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: 'collapse.ts',
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports[FN];
}

const THREE = { left: 'browser', topRight: 'code', bottomRight: 'chat' };
const occupiedCount = (s) => ['left', 'topRight', 'bottomRight'].filter((k) => s[k] !== 'none').length;

                                                               
function assertBehaviour(text) {
  const collapse = compileCollapse(text);

                                                                               
  for (const focus of ['browser', 'code', 'chat']) {
    const out = collapse(THREE, 'narrow', focus);
    if (occupiedCount(out) !== 1) {
      fail(`narrow deck kept ${occupiedCount(out)} panes for focus=${focus} — DESIGN.md §8 requires a single column`);
    }
    const kept = ['left', 'topRight', 'bottomRight'].find((k) => out[k] !== 'none');
    if (out[kept] !== focus) fail(`narrow deck kept ${out[kept]} instead of the focused ${focus}`);
  }

                                                                                  
  for (const size of ['wide', 'compact']) {
    const out = collapse(THREE, size, 'chat');
    if (occupiedCount(out) !== 3) fail(`a ${size} deck must keep all three panes, got ${JSON.stringify(out)}`);
    if (out.left !== 'browser' || out.topRight !== 'code' || out.bottomRight !== 'chat') {
      fail(`a ${size} deck must pass slots through unchanged, got ${JSON.stringify(out)}`);
    }
  }

                                                                                 
                                      
  const single = { left: 'browser', topRight: 'none', bottomRight: 'none' };
  const singleOut = collapse(single, 'narrow', 'chat');
  if (singleOut.left !== 'browser' || occupiedCount(singleOut) !== 1) {
    fail(`a single-pane deck must survive the collapse untouched, got ${JSON.stringify(singleOut)}`);
  }

                                                                                 
                                     
  const noChat = { left: 'browser', topRight: 'code', bottomRight: 'none' };
  const fallback = collapse(noChat, 'narrow', 'chat');
  if (occupiedCount(fallback) !== 1) fail('an unmounted focus kind must fall back, not blank the deck');
  if (fallback.left !== 'browser') fail(`fallback must keep the first occupied slot, got ${JSON.stringify(fallback)}`);
                                                                                   
                                                                               
  const noLeft = { left: 'none', topRight: 'code', bottomRight: 'chat' };
  const noLeftOut = collapse(noLeft, 'narrow', 'browser');
  if (occupiedCount(noLeftOut) !== 1) {
    fail(`fallback blanked a deck whose left slot was empty: ${JSON.stringify(noLeftOut)}`);
  }
  if (noLeftOut.topRight !== 'code') {
    fail(`fallback must keep the first occupied slot (topRight), got ${JSON.stringify(noLeftOut)}`);
  }

                                                                                  
  const two = { left: 'browser', topRight: 'none', bottomRight: 'chat' };
  const twoOut = collapse(two, 'narrow', 'chat');
  if (occupiedCount(twoOut) !== 1 || twoOut.bottomRight !== 'chat') {
    fail(`a two-pane narrow deck must collapse to the focused pane, got ${JSON.stringify(twoOut)}`);
  }
}

assertBehaviour(source);

                                                                              
                 
                                                                              

const structuralMutants = [
  {
    label: 'the ResizeObserver is never attached to the deck',
    from: '      ro.observe(el);',
    to: '      void ro;',
  },
  {
    label: 'the collapse result is bypassed and the raw mask is used again',
    from: '            const leftK: Kind = collapsedSlots.left;',
    to: "            const leftK: Kind = immersive ? 'browser' : mask(slots.left);",
  },
  {
    label: 'the threshold drifts off DESIGN.md\u2019s published breakpoints',
    from: 'export const PANE_DECK_NARROW_PX = 768;',
    to: 'export const PANE_DECK_NARROW_PX = 700;',
  },
  {
    label: 'the deck element loses its data-pane-deck hook',
    from: '          data-pane-deck={paneDeckSize}\n',
    to: '',
  },
  {
    label: 'a zero/detached measurement is allowed to collapse the deck',
    from: '      if (w > 0) setDeckWidth(w);',
    to: '      setDeckWidth(w);',
  },
  {
    label: 'the scratchpad rail keeps stealing a column on a narrow deck',
    from: '                  !paneDeckNarrow &&\n',
    to: '',
  },
];

let structuralKills = 0;
for (const mutant of structuralMutants) {
  if (!source.includes(mutant.from)) fail(`mutation setup failed: could not find ${JSON.stringify(mutant.from.slice(0, 70))}`);
  const mutated = source.replace(mutant.from, mutant.to);
  if (mutated === source) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try {
    assertStructure(mutated);
  } catch (err) {
    caught = err;
  }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
  structuralKills += 1;
}

const behaviouralMutants = [
  {
    label: 'the collapse never fires (panes stay three-wide on a phone-width deck)',
    from: "  if (size !== 'narrow') return slots;",
    to: '  if (true) return slots;',
  },
  {
    label: 'the collapse fires at every width (kills the desktop 3-pane layout)',
    from: "  if (size !== 'narrow') return slots;",
    to: "  if (size === 'nope') return slots;",
  },
  {
    label: 'the focused pane is ignored and the first slot always wins',
    from: '  const keep = occupied.find((s) => slots[s] === focusKind) ?? occupied[0];',
    to: '  const keep = occupied[0];',
  },
  {
    label: 'an unmounted focus kind blanks the whole deck',
    from: '  const keep = occupied.find((s) => slots[s] === focusKind) ?? occupied[0];',
    to: "  const keep = occupied.find((s) => slots[s] === focusKind) ?? 'left';",
  },
];

let behaviouralKills = 0;
for (const mutant of behaviouralMutants) {
  if (!source.includes(mutant.from)) fail(`mutation setup failed: could not find ${JSON.stringify(mutant.from.slice(0, 70))}`);
  const mutated = source.replace(mutant.from, mutant.to);
  if (mutated === source) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try {
    assertBehaviour(mutated);
  } catch (err) {
    caught = err;
  }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
  behaviouralKills += 1;
}

console.log('check-pane-collapse: OK');
console.log(`  spec: ${DESIGN} §8 collapse rule present; breakpoints sm ${bp.sm} / md ${bp.md} / lg ${bp.lg} / xl ${bp.xl}`);
console.log(`  thresholds: narrow < ${thresholds.narrowPx}px, compact < ${thresholds.compactPx}px (both published breakpoints)`);
console.log('  observer: ResizeObserver on the deck -> getBoundingClientRect().width -> setDeckWidth, disconnected on unmount');
console.log('  behaviour: narrow deck -> exactly one focused column; wide/compact untouched; unmounted focus falls back');
console.log(`  mutations killed: ${structuralKills} structural, ${behaviouralKills} behavioural`);
