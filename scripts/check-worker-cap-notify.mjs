                                                                                
                                                                               
                                                                                
                                                                              
                                                                            
                                                                                
                                                                           
                                                                            

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'electron', 'subagentWake.ts');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-workercap-'));
try {
  const outfile = join(tmp, 'subagentWake.mjs');
  await build({
    entryPoints: [src],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const { classifyWorkerFailure } = mod;

  if (typeof classifyWorkerFailure !== 'function') {
    fail('classifyWorkerFailure not exported from subagentWake.ts');
    process.exit(1);
  }
  ok('classifyWorkerFailure exported');

                                               
                                                                                     
  const openaiCap = classifyWorkerFailure(
    "You've hit your usage limit. Visit https://chatgpt.com/codex/settings/usage to view your limits or upgrade your plan. You can try again at Jul 12th, 2026 12:07 AM."
  );
  if (openaiCap.kind !== 'usage-limit') fail(`OpenAI cap: kind ${openaiCap.kind}, want usage-limit`);
  else ok('OpenAI usage cap -> usage-limit');
  if (openaiCap.provider !== 'openai') fail(`OpenAI cap: provider ${openaiCap.provider}, want openai`);
  else ok('OpenAI usage cap -> provider openai');
  if (!openaiCap.resetAt || !openaiCap.resetAt.includes('2026')) fail(`OpenAI cap: resetAt ${openaiCap.resetAt}, want parsed Jul 12 2026 time`);
  else ok(`OpenAI usage cap -> resetAt extracted (${openaiCap.resetAt})`);
  if (!openaiCap.retryHint) fail('OpenAI cap: retryHint missing');
  else ok('OpenAI usage cap -> retryHint present');

                                                        
  const anth429 = classifyWorkerFailure(
    'Claude API error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"Number of requests has exceeded your rate limit."}}'
  );
  if (anth429.kind !== 'rate-limit') fail(`Anthropic 429: kind ${anth429.kind}, want rate-limit`);
  else ok('Anthropic 429 rate_limit_error -> rate-limit');
  if (anth429.provider !== 'anthropic') fail(`Anthropic 429: provider ${anth429.provider}, want anthropic`);
  else ok('Anthropic 429 -> provider anthropic');

                                                                       
  const bare429 = classifyWorkerFailure('Anthropic API request failed with status 429: Too Many Requests');
  if (bare429.kind !== 'rate-limit') fail(`bare status 429: kind ${bare429.kind}, want rate-limit`);
  else ok('HTTP status 429 -> rate-limit');

                                                                                   
  const overloaded = classifyWorkerFailure(
    '529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'
  );
  if (overloaded.kind !== 'provider-error') fail(`overloaded_error: kind ${overloaded.kind}, want provider-error`);
  else ok('overloaded_error -> provider-error');
  if (overloaded.provider !== 'anthropic') fail(`overloaded_error: provider ${overloaded.provider}, want anthropic`);
  else ok('overloaded_error -> provider anthropic');

                                                 
  const anthCap = classifyWorkerFailure(
    'Anthropic API error: you have reached your usage limit for claude-opus-4-8; your limit will reset at 3am UTC'
  );
  if (anthCap.kind !== 'usage-limit') fail(`Anthropic usage limit: kind ${anthCap.kind}, want usage-limit`);
  else ok('Anthropic usage limit -> usage-limit');
  if (anthCap.provider !== 'anthropic') fail(`Anthropic usage limit: provider ${anthCap.provider}, want anthropic`);
  else ok('Anthropic usage limit -> provider anthropic');
  if (!anthCap.resetAt || !anthCap.resetAt.toLowerCase().includes('3am')) fail(`Anthropic usage limit: resetAt ${anthCap.resetAt}, want raw "3am UTC"`);
  else ok(`Anthropic usage limit -> resetAt raw (${anthCap.resetAt})`);

                                   
  const xaiCredits = classifyWorkerFailure(
    'Grok API error: your team has used up all their credits. Purchase more credits at console.x.ai to continue.'
  );
  if (xaiCredits.kind !== 'usage-limit') fail(`xAI credits: kind ${xaiCredits.kind}, want usage-limit`);
  else ok('xAI credits exhausted -> usage-limit');
  if (xaiCredits.provider !== 'xai') fail(`xAI credits: provider ${xaiCredits.provider}, want xai`);
  else ok('xAI credits -> provider xai');

                                                                               
  const quota = classifyWorkerFailure(
    'insufficient_quota: You exceeded your current quota, please check your plan and billing details.'
  );
  if (quota.kind !== 'usage-limit') fail(`insufficient_quota: kind ${quota.kind}, want usage-limit`);
  else ok('insufficient_quota -> usage-limit');

                                
  const credit = classifyWorkerFailure('Your credit balance is too low to access the API.');
  if (credit.kind !== 'usage-limit') fail(`credit balance: kind ${credit.kind}, want usage-limit`);
  else ok('credit balance too low -> usage-limit');

                                                                          
  const negatives = [
    "failed: TypeError: Cannot read properties of undefined (reading 'map')",
    "Error: ENOENT: no such file or directory, open 'C:\\quota\\report.txt'",
    'Build failed at src/app.ts:429:10 - unexpected token',
    'worker exited with code 1: assertion failed in creditCardMask()',
    '',
  ];
  for (const n of negatives) {
    const c = classifyWorkerFailure(n);
    if (c.kind !== 'generic') fail(`negative "${n.slice(0, 60)}" classified ${c.kind}, want generic`);
    else ok(`negative stays generic: "${(n || '(empty)').slice(0, 50)}"`);
  }

                                                                
                                                                                  
  const mainSrc = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const deliverIdx = mainSrc.indexOf('function deliverSubagentResult');
                                                                                  
                                                                                  
                                                       



  const deliverBody = (() => {
    if (deliverIdx < 0) return '';
    const rest = mainSrc.slice(deliverIdx + 1);
    const next = rest.search(/\n(?:export )?(?:async )?function [A-Za-z_$]/);
    return next < 0 ? mainSrc.slice(deliverIdx) : mainSrc.slice(deliverIdx, deliverIdx + 1 + next);
  })();
  if (!deliverBody.includes('classifyWorkerFailure(job.error')) fail('deliverSubagentResult does not call classifyWorkerFailure(job.error...)');
  else ok('deliverSubagentResult calls classifyWorkerFailure');
  if (!deliverBody.includes('capNote: capLine || undefined')) fail('envelope enqueue does not carry capNote');
  else ok('envelope enqueue carries structured capNote');
  if ((deliverBody.match(/capLine \? `\$\{capLine\}\\n\\n` : ''/g) || []).length < 2) fail('capLine not prepended to BOTH envelope body and injected note');
  else ok('capLine prepended to both envelope body and injected note');
  if (!deliverBody.includes("failureClass.kind !== 'generic'")) fail('generic failures are not exempted from the cap notice');
  else ok('kind generic keeps the existing delivery untouched');

                                                                                 
                                                                               
                                                                                
                                                                         
                                                                               
                                                                                  
                                                                            
                                                                                 
  const idleGateRe = /if \(job\.status === 'error' && !policy\.orphanForOperator && !policy\.suppressAutoResume && !delivered\) \{/;
  function idleNotifyFailures(text) {
    const errs = [];
    const dIdx = text.indexOf('function deliverSubagentResult');
                                                                                    
                                                                                   
                                                          




    let body = '';
    if (dIdx >= 0) {
      const rest = text.slice(dIdx + 1);
      const next = rest.search(/\n(?:export )?(?:async )?function [A-Za-z_$]/);
      body = next < 0 ? text.slice(dIdx) : text.slice(dIdx, dIdx + 1 + next);
    }
    const gate = idleGateRe.exec(body);
    if (!gate) {
      errs.push("idle-path gate `job.status === 'error' && !policy.orphanForOperator && !policy.suppressAutoResume && !delivered` missing from deliverSubagentResult");
      return errs;
    }
    const block = body.slice(gate.index, gate.index + 1400);
    if (!block.includes('pushAppNotification(')) errs.push('idle error path does not call pushAppNotification');
    if (!block.includes("failureClass?.kind === 'usage-limit'") || !block.includes("failureClass?.kind === 'rate-limit'")) errs.push('notification title is not driven by cap kinds');
    if (!block.includes("failureClass && failureClass.kind !== 'generic'")) errs.push('provider failures are not separated from generic worker errors');
    if (!block.includes('Worker hit a provider cap')) errs.push('cap-specific notification title missing');
    if (!block.includes('Worker provider failed')) errs.push('provider-failure notification title missing');
    if (!block.includes('Background worker errored')) errs.push('generic worker-error notification title missing');
    if (!block.includes('failureClass.resetAt')) errs.push('notification body does not reference failureClass.resetAt');
    if (!block.includes('failureClass.retryHint')) errs.push('notification body does not reference failureClass.retryHint');
    if (!block.includes('native: true')) errs.push('notification is not native: true');
    if (!block.includes('silent: false')) errs.push('notification is not silent: false');
    return errs;
  }
  const idleErrs = idleNotifyFailures(mainSrc);
  if (idleErrs.length) idleErrs.forEach((e) => fail(`idle-notify: ${e}`));
  else ok('idle path pushes a visible failureClass-driven notification (title/kind, resetAt, retryHint, native)');

                                                                        
                                                                                
  const gateInFull = idleGateRe.exec(mainSrc);
  if (!gateInFull) fail('negative self-test: cannot locate the idle gate to mutate');
  else {
                                                             
    const mutantA = mainSrc.replace(idleGateRe, "if (job.status === 'error' && !policy.orphanForOperator && !policy.suppressAutoResume) {");
    if (mutantA === mainSrc || idleNotifyFailures(mutantA).length === 0) fail('negative self-test: gate mutant was NOT caught');
    else ok('negative self-test: weakened gate mutant is caught');
                                                                           
    const bStart = gateInFull.index;
    const blockText = mainSrc.slice(bStart, bStart + 1400);
    const mutantB = mainSrc.slice(0, bStart) + blockText.replace(/failureClass\.resetAt/g, 'failureClass.rst') + mainSrc.slice(bStart + 1400);
    if (idleNotifyFailures(mutantB).length === 0) fail('negative self-test: resetAt-stripped mutant was NOT caught');
    else ok('negative self-test: resetAt-stripped mutant is caught');
                                                                
    const mutantC = mainSrc.slice(0, bStart) + blockText.replace('pushAppNotification(', 'droppedNotification(') + mainSrc.slice(bStart + 1400);
    if (idleNotifyFailures(mutantC).length === 0) fail('negative self-test: pushAppNotification-removed mutant was NOT caught');
    else ok('negative self-test: pushAppNotification-removed mutant is caught');
  }

                                                   
  const wakeSrc = readFileSync(src, 'utf8').replace(/\r\n/g, '\n');
  if (!/capNote\?: string/.test(wakeSrc)) fail('SubagentCompletionEnvelope missing capNote?: string');
  else ok('wake envelope type has capNote?: string');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-worker-cap-notify: ${failures} failure(s)`);
  process.exit(1);
}
console.log('\ncheck-worker-cap-notify: all assertions passed');
