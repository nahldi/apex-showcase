                                                                          
                                                                         
import { readFileSync } from 'node:fs';

const main = readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

function collectErrors(source) {
  const errors = [];
  const timeStart = source.indexOf('function providerTimeBlock(');
  const runtimeStart = source.indexOf('function providerRuntimeBlock(', timeStart);
  if (timeStart < 0 || runtimeStart < 0) {
    errors.push('providerTimeBlock sibling is missing');
    return errors;
  }
  const body = source.slice(timeStart, runtimeStart);

  if (!/new Intl\.DateTimeFormat\(/.test(body)) {
    errors.push('time rendering must use Intl.DateTimeFormat');
  }
  if (!/timeZone:\s*['"]America\/Chicago['"]/.test(body)) {
    errors.push('time rendering must pin America/Chicago');
  }
  if (!/timeZoneName:\s*['"]short['"]/.test(body)) {
    errors.push('time rendering must ask Intl for the CDT/CST abbreviation');
  }
  if (/['"](?:CDT|CST)['"]/.test(body)) {
    errors.push('CDT/CST must come from Intl, not a hardcoded zone string');
  }

  if (!/payload\.sessionId\s*&&\s*Array\.isArray\(payload\.messages\)\s*\?\s*payload\.messages\s*:\s*\[\]/.test(body)) {
    errors.push('gap detection must reuse the already hydrated provider payload tail');
  }
  if (/readSessionMessages|readWholeStoreCompat/.test(body)) {
    errors.push('gap detection must not synchronously hydrate session JSONL on Electron main');
  }
  if (!/let latestUserIndex\s*=\s*storedMessages\.length\s*-\s*1/.test(body) ||
      !/while\s*\([^]*?storedMessages\[latestUserIndex\][^]*?role\s*!==\s*['"]user['"]/.test(body)) {
    errors.push('gap detection must locate the current turn latest user message');
  }
  if (!/latestUserIndex\s*-\s*1/.test(body) || !/\.ts\b/.test(body)) {
    errors.push('gap detection must use the message immediately before that user message');
  }
  if (!/10\s*\*\s*60\s*\*\s*1_?000/.test(body)) {
    errors.push('the stale-conversation threshold must be exactly 10 minutes');
  }
  if (!/gapMs\s*>=\s*gapThresholdMs/.test(body)) {
    errors.push('the gap note must be gated by a >= 10-minute comparison');
  }
  if (!/let gapLine\s*=\s*['"]['"]/.test(body) || !/gapLine\s*\?/.test(body)) {
    errors.push('the gap line must default empty and only render conditionally');
  }
  if (!/try\s*\{[^]*const storedMessages[^]*\}\s*catch\s*\{\}/.test(body)) {
    errors.push('payload-tail gap lookup must fail safe');
  }
  if (!/return\s+`<time>\nCurrent time:\s*\$\{formattedNow\}\.[^]*<\/time>`/.test(body)) {
    errors.push('the Current time line must always be emitted outside the store-read try/catch');
  }

  const workspaceCalls = [...source.matchAll(/providerWorkspaceBlock\(payload\)/g)];
  if (workspaceCalls.length === 0) {
    errors.push('no providerWorkspaceBlock(payload) injection call was found');
  }
  for (const call of workspaceCalls) {
    const after = source.slice(call.index, call.index + 220);
    if (!/providerWorkspaceBlock\(payload\);\s*\n\s*const timeBlock = providerTimeBlock\(payload\);/.test(after)) {
      errors.push('providerTimeBlock must be called immediately after every provider workspace block');
    }
  }
                                                                                    
                                                                                   
                                                                                    
  if (!/const providerContextBlocks: ProviderContextBlock\[\] = \[\s*boundedContextBlock\('time', timeBlock, 1_000, 'always'\)/.test(source)) {
    errors.push('the provider-routed time block must lead the bounded volatile per-turn context (never the cached stable prefix)');
  }

  const claudeWorkspaceStart = source.indexOf('const wsBlock = `<workspace>');
  const claudeWorkspaceEnd = source.indexOf('</workspace>`;', claudeWorkspaceStart);
  if (claudeWorkspaceStart < 0 || claudeWorkspaceEnd < 0) {
    errors.push('the Claude workspace block is missing');
  } else {
    const afterClaudeWorkspace = source.slice(claudeWorkspaceEnd, claudeWorkspaceEnd + 140);
    if (!/const timeBlock = providerTimeBlock\(payload\);/.test(afterClaudeWorkspace)) {
      errors.push('Claude turns must compute the time block immediately after their workspace block');
    }
  }
  const claudeWorkspaceInjections = [...source.matchAll(/\{ type: 'text', text: wsBlock \},/g)].length;
  const claudeTimeInjections = [...source.matchAll(/\{ type: 'text', text: timeBlock \},/g)].length;
  if (claudeWorkspaceInjections !== 1 || claudeTimeInjections !== claudeWorkspaceInjections) {
    errors.push('the Claude API-key inference path must inject time immediately after workspace');
  }
  if (!/text: wsBlock \},\s*\n\s*\{ type: 'text', text: timeBlock \},\s*\n\s*\{ type: 'text', text: runtimeBlock \}/g.test(source)) {
    errors.push('Claude system block order must be workspace, time, runtime');
  }

  return errors;
}

const errors = collectErrors(main);
if (errors.length) {
  console.error(`check-agent-time-context: FAIL — ${errors.join('; ')}`);
  process.exit(1);
}

                                                                     
const mutated = main.replace(/timeZone:\s*['"]America\/Chicago['"]/, "timeZone: 'UTC'");
if (mutated === main) {
  console.error('check-agent-time-context: FAIL — mutation setup could not find the production timezone');
  process.exit(1);
}
const mutationErrors = collectErrors(mutated);
if (!mutationErrors.some((message) => message.includes('America/Chicago'))) {
  console.error('check-agent-time-context: FAIL — timezone mutation was not rejected');
  process.exit(1);
}

console.log('check-agent-time-context: PASS (time/gap wiring + America/Chicago mutation rejected)');
