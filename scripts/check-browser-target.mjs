                                    
  
                                                                              
                                                                            
                                                  
import { readFileSync } from 'node:fs';

const main = readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const assert = (condition, message) => {
  if (condition) return;
  failed += 1;
  console.error(`FAIL: ${message}`);
};

function functionBody(name, nextName) {
  const start = main.indexOf(`function ${name}`);
  const end = main.indexOf(`function ${nextName}`, start + 1);
  assert(start >= 0, `${name} must exist`);
  assert(end > start, `${name} must end before ${nextName}`);
  return start >= 0 && end > start ? main.slice(start, end) : '';
}

function priorityViolations(body) {
  const visibleResolutionComplete = body.indexOf('// There is genuinely no live bound pane or safe visible bind-race candidate');
  const forbiddenBeforeBound = [
    'operatorBrowserBusy(sessionId)) return null',
    'if (headless && !headless.auto) return headlessActiveWc(headless)',
    '!visiblePaneUsable()) return null',
  ];
  return forbiddenBeforeBound.filter((token) => {
    const at = body.indexOf(token);
    return at >= 0 && (visibleResolutionComplete < 0 || at < visibleResolutionComplete);
  });
}

function observeValidationDelegatesReceipt(body) {
  const validation = body.match(
    /if \(!isInAppNavigable\(navUrl\)\) \{\n\s*return `error: refused to navigate to disallowed scheme[^`]*`;\n\s*\}/,
  );
  const mark = body.indexOf('if (targetDescription) markBrowserTargetReceiptIncluded();');
  if (!validation || validation.index === undefined || mark < 0) return false;
  const validationEnd = validation.index + validation[0].length;
  return mark > validationEnd
    && !body.slice(0, validationEnd).includes('markBrowserTargetReceiptIncluded()');
}

const resolver = functionBody('getSessionWebContents', 'hasVisibleBoundPane');
assert(
  resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);') >= 0,
  'resolver must lookup the session bound pane',
);
assert(
  resolver.indexOf('const webviews = webContents.getAllWebContents()') > resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);'),
  'safe visible bind-race candidates must resolve after bound ownership and before hidden fallback',
);
assert(
  priorityViolations(resolver).length === 0,
  `bound pane must resolve before busy/headless/window fallbacks: ${priorityViolations(resolver).join(', ')}`,
);
assert(
  /wc && !wc\.isDestroyed\(\) && wcSessionMap\.get\(wcId\) === sessionId\) return wc/.test(resolver),
  'bound pane return must retain the reverse ownership check',
);
assert(
  resolver.indexOf('if (headless') > resolver.indexOf('const wcId = sessionWebContentsMap.get(sessionId);'),
  'all headless resolution must occur after the bound-pane lookup',
);

                                                                                          
const mutated = resolver.replace(
  'const wcId = sessionWebContentsMap.get(sessionId);',
  'if (headless && !headless.auto) return headlessActiveWc(headless);\n    const wcId = sessionWebContentsMap.get(sessionId);',
);
assert(
  priorityViolations(mutated).includes('if (headless && !headless.auto) return headlessActiveWc(headless)'),
  'teeth-negative must detect an explicit-headless branch moved before the bound pane',
);

assert(/function describeBrowserTarget\(/.test(main), 'target metadata helper must exist');
assert(/receiptIncluded\?: boolean;/.test(main), 'browser target receipt state must be isolated per async tool call');
assert(/browserToolTargetContext\.run\([\s\S]{0,250}runToolInner/.test(main), 'runTool must establish a target receipt context around dispatch');
assert(/name\.startsWith\('browser_'\)[\s\S]{0,300}formatBrowserTargetReceipt/.test(main), 'runTool must annotate every resolved browser_* result centrally');
assert(/!browserTargetContext\.receiptIncluded/.test(main), 'receipt suppression must use trusted per-call state');
assert(!/!result\.includes\('browser target:'\)/.test(main), 'page-controlled output must never suppress the authoritative receipt');
assert(/target: 'visible-bound-pane'/.test(main), 'target metadata must name visible-bound-pane');
assert(/'visible-unbound-pane'/.test(main), 'target metadata must distinguish an unbound visible pane');
assert(/'background-hidden'/.test(main), 'target metadata must name background-hidden');
assert(/background: target === 'background-hidden'/.test(main), 'target metadata must expose background=true');
assert(/if \(name === 'browser_get_url'\)[\s\S]{0,300}formatBrowserTargetReceipt/.test(main), 'browser_get_url must return actual target metadata');
assert(/if \(name === 'browser_screenshot'\)[\s\S]{0,900}formatBrowserTargetReceipt/.test(main), 'browser_screenshot must return actual target metadata');
assert(/if \(name === 'browser_observe'\)[\s\S]{0,300}describeBrowserTarget/.test(main), 'browser_observe must include actual target metadata');
const observeStart = main.indexOf('async function buildBrowserObservationBundle');
const observeEnd = main.indexOf('\nasync function runAppVerify', observeStart + 1);
const observeBundle = observeStart >= 0 && observeEnd > observeStart ? main.slice(observeStart, observeEnd) : '';
assert(
  observeValidationDelegatesReceipt(observeBundle),
  'browser_observe disallowed-scheme errors must return before marking the receipt so runTool appends the resolved target',
);
const validationMarkedEarly = observeBundle.replace(
  'return `error: refused to navigate to disallowed scheme',
  'markBrowserTargetReceiptIncluded();\n      return `error: refused to navigate to disallowed scheme',
);
assert(
  !observeValidationDelegatesReceipt(validationMarkedEarly),
  'teeth-negative must detect a validation path that suppresses the central target receipt',
);
assert(/const summary = formatBrowserTargetReceipt\(wc, sessionId, `navigated to/.test(main), 'browser_navigate must report its resolved target');

if (failed) process.exit(1);
console.log('browser target identity contract OK (including teeth-negative)');
