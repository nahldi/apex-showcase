                                               
  
                                                                            
                                                                            
                                                      
import fs from 'node:fs';

const fail = (message) => { throw new Error(`check-woken-turn-stream: ${message}`); };
const source = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

function contractErrors(main) {
  const errors = [];
  const need = (condition, message) => { if (!condition) errors.push(message); };
  const start = main.indexOf('async function maybeAutoResumeSession');
  const end = main.indexOf('/** Snapshot a job for tool output', start);
  need(start >= 0 && end > start, 'cannot isolate maybeAutoResumeSession');
  if (start < 0 || end <= start) return errors;
  const resume = main.slice(start, end);

  const phase = main.match(/type ResumedTurnPhase = ([^;]+);/)?.[1] || '';
  need(/['"]thinking['"]/.test(phase),
    'ResumedTurnPhase must admit readable thinking events');
  need(
    /ev\.delta\?\.type === 'thinking_delta'[\s\S]{0,180}?emit\('thinking', ev\.delta\.thinking\);/.test(main),
    'provider thinking_delta must normalize onto the shared thinking emit',
  );

  need(
    /else if \(kind === 'thinking'\)\s*\{[\s\S]{0,900}?emitDesktopResumedTurn\(sid, 'thinking', requestId, thinkingText\);[\s\S]{0,80}?\}/.test(resume),
    'headless callClaudeStream emit must relay thinking to the target resumed-turn channel',
  );
  const thinkingBranch = resume.match(/else if \(kind === 'thinking'\)\s*\{([\s\S]{0,900}?)\n\s*\}/)?.[1] || '';
  need(!/redacted_thinking|\.data\b/.test(thinkingBranch),
    'readable thinking relay must never expose redacted_thinking payload data');

  need(/let desktopTerminalEmitted = false;/.test(resume),
    'each started desktop resumed turn needs an idempotent terminal latch');
  need(
    /const emitDesktopResumeTerminal = \(phase: 'done' \| 'error', data\?: unknown\) => \{[\s\S]{0,260}?if \(desktopTerminalEmitted\) return;[\s\S]{0,160}?desktopTerminalEmitted = true;[\s\S]{0,160}?emitDesktopResumedTurn\(sid, phase, requestId, data\);/.test(resume),
    'terminal helper must latch before emitting done/error',
  );
  need(
    /catch \(error\) \{[\s\S]{0,180}?providerFailure = error;[\s\S]{0,180}?emitDesktopResumeTerminal\('error', \{ error \}\);[\s\S]{0,80}?throw error;/.test(resume),
    'throw/abort path must emit one terminal error',
  );
  need(
    /const text = ac\.signal\.aborted \? '' : sanitizeContinuationProse\(resumedProse\);[\s\S]{0,340}?disposition: text \? 'append' : 'no-bubble'/.test(resume),
    'empty content must commit a no-bubble terminal receipt',
  );
  need(
    /if \(continuationReceipt\) \{\s*nudgeContinuationReceipt\(continuationReceipt\);\s*desktopTerminalEmitted = true;\s*\}/.test(resume),
    'durable done nudge must close the terminal latch',
  );
  need(
    /let cleanupFailure: unknown = null;[\s\S]{0,6200}?catch \(error\) \{\s*cleanupFailure = error;\s*throw error;\s*\} finally \{[\s\S]{0,520}?if \(!desktopTerminalEmitted\)/.test(resume),
    'terminal fallback must be the outermost cleanup finally',
  );
  need(
    /if \(!desktopTerminalEmitted\) \{[\s\S]{0,460}?receiptCommitError \|\| providerFailure \|\| cleanupFailure \|\| \(ac\.signal\.aborted[\s\S]{0,260}?emitDesktopResumeTerminal\('error', \{ error: terminalError \}\);[\s\S]{0,120}?emitDesktopResumeTerminal\('done'\);/.test(resume),
    'finally must terminate empty/capped success and uncovered error/abort exits',
  );
  return errors;
}

const errors = contractErrors(source);
if (errors.length) {
  for (const error of errors) console.error(`FAIL: ${error}`);
  process.exit(1);
}

                                                                               
                                                                          
function mustRejectMutation(name, mutant) {
  if (mutant === source) fail(`teeth anchor did not match: ${name}`);
  const rejected = contractErrors(mutant);
  if (!rejected.length) fail(`teeth mutant survived: ${name}`);
}

mustRejectMutation(
  'provider thinking delta normalization removed',
  source.replace("emit('thinking', ev.delta.thinking);", 'void ev.delta.thinking;'),
);
mustRejectMutation(
  'thinking relay removed',
  source.replace(
    "emitDesktopResumedTurn(sid, 'thinking', requestId, thinkingText);",
    'void thinkingText;',
  ),
);
mustRejectMutation(
  'throw terminal removed',
  source.replace("emitDesktopResumeTerminal('error', { error });", "void error;"),
);
mustRejectMutation(
  'cleanup failure capture removed',
  source.replace('cleanupFailure = error;', 'void error;'),
);
mustRejectMutation(
  'empty/capped terminal fallback removed',
  source.replace(
    /\n\s*if \(!desktopTerminalEmitted\) \{\n[\s\S]{0,700}?\n\s*\}/,
    '',
  ),
);

console.log('woken thinking + terminal stream contract OK (5 mutants rejected)');
