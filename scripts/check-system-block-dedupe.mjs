#!/usr/bin/env node
   
                            
  
                                                                  
  
                                                                                  
                                                                                   
                                                                                 
                                                                               
                                                                                    
                                                     
                                                                                     
                                                                              
  
                                                                             
                                                                                 
                                                                                 
                                                                                
   
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  const full = join(root, p);
  return existsSync(full) ? readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
};
const snapshot = { main: read('electron/main.ts') };

const TAGS = ['operator_standing_orders', 'post_compaction_recall'];

function buildDedupeModel(main) {
  const tagsLine = /const NAMED_SYSTEM_BLOCK_TAGS:[^=]*=\s*(\[[^\]]*\]);/.exec(main);
  if (!tagsLine) return { error: 'NAMED_SYSTEM_BLOCK_TAGS missing' };
  const fnSrc = (name) => {
    const start = main.indexOf(`function ${name}(`);
    if (start < 0) return null;
    const end = main.indexOf('\n}\n', start);
    return end < 0 ? null : main.slice(start, end + 3);
  };
  const parts = ['namedSystemBlockTag', 'systemTextHasNamedBlock', 'pushSystemBlockOnce', 'systemBlockOnceIn']
    .map((n) => [n, fnSrc(n)]);
  const missing = parts.filter(([, src]) => !src).map(([n]) => n);
  if (missing.length) return { error: 'dedupe helpers missing: ' + missing.join(', ') };
  const strip = (s) => s
    .replace(/:\s*readonly string\[\]/g, '')
    .replace(/:\s*string \| null/g, '')
    .replace(/:\s*any\[\]/g, '')
    .replace(/:\s*Record<string, unknown>/g, '')
    .replace(/:\s*string \| undefined/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/:\s*string/g, '')
    .replace(/(\w)\?:/g, '$1:')
    .replace(/(\w+)\?\s*\)/g, '$1)');
  const src = `
    const NAMED_SYSTEM_BLOCK_TAGS = ${tagsLine[1]};
    ${parts.map(([, s]) => strip(s)).join('\n')}
    return { NAMED_SYSTEM_BLOCK_TAGS, namedSystemBlockTag, systemTextHasNamedBlock, pushSystemBlockOnce, systemBlockOnceIn };
  `;
  try {
    // eslint-disable-next-line no-new-func
    return new Function(src)();
  } catch (err) {
    return { error: 'dedupe helpers failed to evaluate: ' + (err?.message || String(err)) };
  }
}

   
                                                                                  
                                                                                 
                                                                            
                                                                                 
                                                                               
   
function buildRealAppender(main, model, blocks) {
  const start = main.indexOf('function appendOrchestratorWorkflowBlock(');
  if (start < 0) return { error: 'appendOrchestratorWorkflowBlock missing' };
  const end = main.indexOf('\n}\n', start);
  if (end < 0) return { error: 'appendOrchestratorWorkflowBlock body unterminated' };
  const body = main.slice(start, end + 3)
    .replace('(systemBlocks: any[], payload: ChatPayload): void', '(systemBlocks, payload)');
  const src = `
    const { pushSystemBlockOnce, systemBlockOnceIn } = model;
    const orchestratorWorkflowBlock = () => '';
    const operatorStandingOrdersBlock = () => blocks.orders;
    const postCompactionRecallBlock = () => blocks.recall;
    ${body}
    return appendOrchestratorWorkflowBlock;
  `;
  try {
    // eslint-disable-next-line no-new-func
    return { append: new Function('model', 'blocks', src)(model, blocks) };
  } catch (err) {
    return { error: 'appendOrchestratorWorkflowBlock failed to evaluate: ' + (err?.message || String(err)) };
  }
}

const countTag = (text, tag) => (String(text).match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length;

function inspect({ main }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };

  const model = buildDedupeModel(main);
  if (model.error) { failures.push(model.error); return failures; }
  const { NAMED_SYSTEM_BLOCK_TAGS, pushSystemBlockOnce, systemBlockOnceIn, namedSystemBlockTag } = model;

  for (const tag of TAGS) {
    need(NAMED_SYSTEM_BLOCK_TAGS.includes(tag),
      `${tag} must be registered in NAMED_SYSTEM_BLOCK_TAGS or it is never deduped`);
  }

  const orders = `<operator_standing_orders>\nThese are the operator's durable standing orders.\n- do the work\n</operator_standing_orders>`;
  const recall = `<post_compaction_recall>\nThis session was compacted 3 times.\n</post_compaction_recall>`;
  const workerPrompt = 'You are a sub-agent. Own one lane.';

                                                                                         
  const composeSubagentPrompt = (basePrompt) => {
    let systemPrompt = basePrompt || undefined;
    const so = systemBlockOnceIn(systemPrompt, orders);
    if (so) systemPrompt = so + (systemPrompt ? `\n\n${systemPrompt}` : '');
    const pc = systemBlockOnceIn(systemPrompt, recall);
    if (pc) systemPrompt = pc + (systemPrompt ? `\n\n${systemPrompt}` : '');
    return systemPrompt || '';
  };
  const freshWorker = composeSubagentPrompt(workerPrompt);
  for (const tag of TAGS) {
    need(countTag(freshWorker, tag) === 1,
      `PATH A (fresh subagent prompt): ${tag} must appear EXACTLY once (got ${countTag(freshWorker, tag)})`);
  }
                                                                                     
  const inheritedWorker = composeSubagentPrompt(freshWorker);
  for (const tag of TAGS) {
    need(countTag(inheritedWorker, tag) === 1,
      `PATH A (inherited subagent prompt): ${tag} must stay at exactly one copy (got ${countTag(inheritedWorker, tag)})`);
  }

                                                                           
  const enrich = (payloadSystem, resumed) => {
    const freshOrders = resumed ? '' : systemBlockOnceIn(payloadSystem, orders);
    const freshRecall = resumed ? '' : systemBlockOnceIn(payloadSystem, recall);
    return ['<host_notice/>', '<runtime/>', freshOrders, freshRecall, (payloadSystem || '').trim()]
      .filter(Boolean).join('\n\n');
  };
  const enrichedFresh = enrich(workerPrompt, false);
  for (const tag of TAGS) {
    need(countTag(enrichedFresh, tag) === 1,
      `PATH B (fresh codex payload): ${tag} must appear EXACTLY once (got ${countTag(enrichedFresh, tag)})`);
  }
  const enrichedSubagent = enrich(freshWorker, false);
  for (const tag of TAGS) {
    need(countTag(enrichedSubagent, tag) === 1,
      `PATH B (codex payload whose system already carries the blocks): ${tag} must stay at one copy (got ${countTag(enrichedSubagent, tag)})`);
  }

                                                                
  const appendWorkflowBlocks = (existingBlocks) => {
    const blocks = [...existingBlocks];
    blocks.push({ type: 'text', text: '<orchestrator_workflow/>' });
    pushSystemBlockOnce(blocks, orders);
    pushSystemBlockOnce(blocks, recall);
    return blocks;
  };
  const freshBlocks = appendWorkflowBlocks([{ type: 'text', text: workerPrompt }]);
  const freshBlocksText = freshBlocks.map((b) => b.text).join('\n\n');
  for (const tag of TAGS) {
    need(countTag(freshBlocksText, tag) === 1,
      `PATH C (fresh workflow blocks): ${tag} must appear EXACTLY once (got ${countTag(freshBlocksText, tag)})`);
  }
                                                                           
  const doubleBlocksText = appendWorkflowBlocks(freshBlocks).map((b) => b.text).join('\n\n');
  for (const tag of TAGS) {
    need(countTag(doubleBlocksText, tag) === 1,
      `PATH C (workflow blocks appended twice): ${tag} must stay at one copy (got ${countTag(doubleBlocksText, tag)})`);
  }

                                                                                   
                                                               
  const turnInput = (alreadyInSystem) => {
    const blocks = [];
    pushSystemBlockOnce(blocks, systemBlockOnceIn(alreadyInSystem, orders), { text_elements: [] });
    pushSystemBlockOnce(blocks, systemBlockOnceIn(alreadyInSystem, recall), { text_elements: [] });
    blocks.push({ type: 'text', text: '<orchestrator_workflow/>', text_elements: [] });
    return blocks.map((b) => b.text).join('\n\n');
  };
  const turnFresh = turnInput('');
  for (const tag of TAGS) {
    need(countTag(turnFresh, tag) === 1,
      `PATH D (turn input, empty system): ${tag} must appear EXACTLY once (got ${countTag(turnFresh, tag)})`);
  }
  const combined = `${freshWorker}\n\n${turnInput(freshWorker)}`;
  for (const tag of TAGS) {
    need(countTag(combined, tag) === 1,
      `PATH D (turn input + system across BOTH surfaces): ${tag} must total exactly one copy (got ${countTag(combined, tag)})`);
  }

                                                      
  need(namedSystemBlockTag('<some_other_block>\nhi') === null,
    'an UNNAMED block must not be treated as a named tag');
  const unnamedBlocks = [];
  pushSystemBlockOnce(unnamedBlocks, '<some_other_block>a</some_other_block>');
  pushSystemBlockOnce(unnamedBlocks, '<some_other_block>b</some_other_block>');
  need(unnamedBlocks.length === 2,
    'unnamed blocks must NOT be deduped — only the registered named pair is');
  need(systemBlockOnceIn('no blocks here', orders) === orders,
    'systemBlockOnceIn must pass the block through when it is genuinely absent');

                                                                               
                                                                                 
                                                                                         
                                                                                   
                                                                                    
  const real = buildRealAppender(main, model, { orders, recall });
  if (real.error) need(false, real.error);
  else {
                                                                          
    const workerSystem = `<subagent_output_contract>\nreport one line.\n</subagent_output_contract>\n\n${freshWorker}`;
    for (const tag of TAGS) {
      need(countTag(workerSystem, tag) === 1,
        `the composed worker payload.system must already carry ${tag} exactly once (setup)`);
    }

                                                                                       
    const mirrored = [{ type: 'text', text: 'host notice' }, { type: 'text', text: workerSystem }];
    real.append(mirrored, { system: workerSystem, sessionId: 'S1' });
    const mirroredPrompt = mirrored.map((b) => b.text).join('\n\n');
    for (const tag of TAGS) {
      need(countTag(mirroredPrompt, tag) === 1,
        `E1 combined path (payload.system mirrored as a block): ${tag} must appear EXACTLY once, got ${countTag(mirroredPrompt, tag)}`);
    }

                                                                                
                                                                            
                                                                                
                                                           
    const unmirrored = [{ type: 'text', text: 'host notice' }];
    real.append(unmirrored, { system: workerSystem, sessionId: 'S1' });
    const unmirroredPrompt = `${workerSystem}\n\n${unmirrored.map((b) => b.text).join('\n\n')}`;
    for (const tag of TAGS) {
      need(countTag(unmirroredPrompt, tag) === 1,
        `E2 combined path (payload.system carried, not mirrored): ${tag} must appear EXACTLY once, got ${countTag(unmirroredPrompt, tag)}`);
    }

                                                                                  
                                                                            
    const mainTurn = [{ type: 'text', text: 'host notice' }];
    real.append(mainTurn, { system: 'plain user system prompt', sessionId: 'S1' });
    const mainPrompt = `plain user system prompt\n\n${mainTurn.map((b) => b.text).join('\n\n')}`;
    for (const tag of TAGS) {
      need(countTag(mainPrompt, tag) === 1,
        `E3 fresh main turn: ${tag} must still be injected exactly once, got ${countTag(mainPrompt, tag)}`);
    }
  }

                                                                 
                                                                                 
                                                                                  
                                                                       
  const bodyOf = (name, fallbackRe) => {
    const start = main.indexOf(`function ${name}(`);
    if (start < 0) return '';
    const end = main.indexOf('\n}\n', start);
    if (end >= 0) return main.slice(start, end + 3);
    return fallbackRe ? (fallbackRe.exec(main)?.[0] || '') : '';
  };
  const appenderSites = [
    ['appendOrchestratorWorkflowBlock', null],
    ['providerOrchestratorTurnInput', null],
    ['composeSubagentSystemPrompt', /function composeSubagentSystemPrompt\([\s\S]{0,1400}?loadedSkillsLedgerBlock/],
  ];
  for (const [name, re] of appenderSites) {
    const body = bodyOf(name, re);
    need(!!body, `${name} must exist`);
    if (!body) continue;
    for (const helperCall of ['operatorStandingOrdersBlock', 'postCompactionRecallBlock']) {
      if (!body.includes(helperCall)) continue;
      need(/pushSystemBlockOnce\(|systemBlockOnceIn\(/.test(body),
        `${name} composes ${helperCall} but does not route through the dedupe chokepoint`);
    }
    need(!/systemBlocks\.push\(\{\s*type:\s*'text',\s*text:\s*standingOrders/.test(body)
      && !/systemBlocks\.push\(\{\s*type:\s*'text',\s*text:\s*postCompactionRecall/.test(body),
      `${name} must not push a named block directly, bypassing pushSystemBlockOnce`);
  }
  need(/enrichedCodexPayload[\s\S]{0,1200}?systemBlockOnceIn\(payload\.system, standingOrders\)/.test(main),
    'enrichedCodexPayload must dedupe standing orders against payload.system');
  need(/enrichedCodexPayload[\s\S]{0,1600}?systemBlockOnceIn\(payload\.system, postCompactionRecall\)/.test(main),
    'enrichedCodexPayload must dedupe post-compaction recall against payload.system');

  return failures;
}

const failures = inspect(snapshot);
if (failures.length) {
  console.error(`check-system-block-dedupe: FAIL (${failures.length})`);
  for (const f of failures) console.error('- ' + f);
  process.exit(1);
}

                                                                               
const mutants = [
  ['tag registry emptied', 'main',
    "const NAMED_SYSTEM_BLOCK_TAGS: readonly string[] = ['operator_standing_orders', 'post_compaction_recall'];",
    "const NAMED_SYSTEM_BLOCK_TAGS: readonly string[] = [];"],
  ['standing orders unregistered', 'main',
    "['operator_standing_orders', 'post_compaction_recall']",
    "['post_compaction_recall']"],
  ['block-array dedupe removed', 'main',
    "  if (tag && systemBlocks.some((b) => typeof b?.text === 'string' && systemTextHasNamedBlock(b.text, tag))) return false;",
    '  if (false) return false;'],
  ['string-concat dedupe removed', 'main',
    "  if (tag && systemTextHasNamedBlock(String(existing || ''), tag)) return '';",
    "  if (false) return '';"],
  ['tag matcher broken', 'main',
    "  const m = /^\\s*<([a-z_]+)(?:\\s|>)/.exec(String(text || ''));",
    "  const m = null;"],
  ['presence probe narrowed to closing form only', 'main',
    '  return h.includes(`<${tag}>`) || h.includes(`<${tag} `);',
    '  return h.includes(`</${tag}>`) && false;'],
  ['block dropped entirely (under-injection)', 'main',
    'function pushSystemBlockOnce(systemBlocks: any[], text: string, extra?: Record<string, unknown>): boolean {\n  if (!text) return false;',
    'function pushSystemBlockOnce(systemBlocks: any[], text: string, extra?: Record<string, unknown>): boolean {\n  if (text) return false;'],
  ['unnamed blocks wrongly deduped', 'main',
    "  return m && NAMED_SYSTEM_BLOCK_TAGS.includes(m[1]) ? m[1] : null;",
    '  return m ? m[1] : null;'],
                                                                                 
                                                                                
                                                                              
  ['appender payload.system dedupe removed (standing orders)', 'main',
    '  pushSystemBlockOnce(systemBlocks, systemBlockOnceIn(alreadyInSystem, standingOrders));',
    '  pushSystemBlockOnce(systemBlocks, standingOrders);'],
  ['appender payload.system dedupe removed (post-compaction recall)', 'main',
    '  pushSystemBlockOnce(systemBlocks, systemBlockOnceIn(alreadyInSystem, postCompactionRecall));',
    '  pushSystemBlockOnce(systemBlocks, postCompactionRecall);'],
  ['appender reads an empty payload.system (dedupe source blinded)', 'main',
    "  const alreadyInSystem = String(payload.system || '');",
    "  const alreadyInSystem = '';"],
  ['appender drops the blocks entirely (under-injection on a fresh turn)', 'main',
    '  const alreadyInSystem = String(payload.system || \'\');\n  const standingOrders =',
    '  const alreadyInSystem = String(payload.system || \'\');\n  if (payload) return;\n  const standingOrders ='],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].split(from).join(to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-system-block-dedupe: PASS (4 isolated compose paths + the real combined path x ${TAGS.length} tags, exactly-once and at-least-once, ${mutants.length} mutation teeth rejected)`);
