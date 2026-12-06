import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const preloadPath = path.join(root, 'electron', 'browserStealthPreload.cjs');

function section(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) throw new Error(`missing ${label} section anchors`);
  return source.slice(from, to);
}

function backgroundSource(source, label) {
  const match = source.match(/const BACKGROUND_BROWSER_PAGE_STATE_SOURCE = String\.raw`([\s\S]*?)`;\r?\n/);
  if (!match) throw new Error(`${label}: missing BACKGROUND_BROWSER_PAGE_STATE_SOURCE`);
  return match[1].replace(/\r\n/g, '\n');
}

function assertContract(mainSource, preloadSource) {
  const errors = [];
  const main = mainSource.replace(/\r\n/g, '\n');
  const preload = preloadSource.replace(/\r\n/g, '\n');
  const factory = section(main, 'function makeHeadlessTabWindow(', '/** Drop destroyed tab windows', 'headless factory');
  const phone = section(main, "if (name === 'browser_set_phone_view')", "if (name === 'browser_click_at')", 'phone-view tool');
  const orchestratorWorkflow = section(main, 'function orchestratorWorkflowBlock(', 'function appendOrchestratorWorkflowBlock(', 'unified orchestrator workflow');

  const requireMatch = (scope, re, message) => {
    if (!re.test(scope)) errors.push(message);
  };

  let mainPageState = '';
  let preloadPageState = '';
  try { mainPageState = backgroundSource(main, 'main'); } catch (error) { errors.push(error.message); }
  try { preloadPageState = backgroundSource(preload, 'preload'); } catch (error) { errors.push(error.message); }
  if (mainPageState && preloadPageState && mainPageState !== preloadPageState) {
    errors.push('main/preload background page-state sources differ');
  }
  requireMatch(mainPageState, /Document\.prototype[\s\S]*?'visibilityState'[\s\S]*?=> 'visible'/, 'visibilityState is not forced visible');
  requireMatch(mainPageState, /Document\.prototype[\s\S]*?'hidden'[\s\S]*?=> false/, 'document.hidden is not forced false');
  requireMatch(mainPageState, /alwaysFocused = \(\) => true[\s\S]*?hasFocus/, 'document.hasFocus is not forced true');
  requireMatch(mainPageState, /visibilitychange[\s\S]*?webkitvisibilitychange[\s\S]*?stopImmediatePropagation/, 'visibility events are not neutralized');
  requireMatch(mainPageState, /event\.target === globalThis[\s\S]*?stopImmediatePropagation/, 'window blur is not neutralized selectively');

  requireMatch(factory, /show:\s*false/, 'background window is not hidden');
  requireMatch(factory, /paintWhenInitiallyHidden:\s*true/, 'background window does not paint while initially hidden');
  requireMatch(factory, /additionalArguments:\s*\[BACKGROUND_BROWSER_ARG\]/, 'background marker is not passed to preload');
  requireMatch(factory, /backgroundThrottling:\s*false/, 'webPreferences background throttling is enabled');
  requireMatch(factory, /wc\.setBackgroundThrottling\(false\)/, 'runtime background throttling is not disabled');
  for (const eventName of ['did-start-navigation', 'dom-ready', 'did-finish-load']) {
    requireMatch(factory, new RegExp(`wc\\.on\\('${eventName}',\\s*installPageState\\)`), `navigation reinjection hook is missing: ${eventName}`);
  }
  requireMatch(factory, /installBackgroundBrowserPageState\(wc\)/, 'page-state override is not installed at creation/navigation');
  requireMatch(preload, /process\.argv\.includes\(BACKGROUND_BROWSER_ARG\)/, 'preload is not scoped by the background marker');

  requireMatch(phone, /const wc = await getOrCreateSessionWebContents\(sessionId\)/, 'phone-view does not resolve the session webContents');
  requireMatch(phone, /describeBrowserTarget\(wc, sessionId\)/, 'phone-view does not classify the resolved target');
  requireMatch(phone, /target\.target === 'visible-bound-pane'/, 'phone-view visible branch is not based on the resolved target');
  requireMatch(phone, /applyPhoneViewToWebContents\(wc, on, 'visible-renderer'\)/, 'phone preview does not coordinate the visible renderer target');
  requireMatch(phone, /applyHeadlessPhoneViewToSlot\(slot, on\)/, 'phone preview does not resize the resolved hidden slot');

  requireMatch(orchestratorWorkflow, /deep debug\/architecture\/adversarial-review.*Opus 5/, 'orchestrator routing omits Opus 5 adversarial review');
  requireMatch(orchestratorWorkflow, /large-context multi-file UX\/React\/renderer build.*Fable 5/, 'orchestrator routing omits Fable renderer builds');
  requireMatch(orchestratorWorkflow, /backend\/main-process\/protocol seam.*verifier-first rigor.*GPT-5\.6\/Codex/, 'orchestrator routing omits GPT protocol/verifier-first work');
  requireMatch(orchestratorWorkflow, /realtime research \(web\/X\).*Grok 4\.3/, 'orchestrator routing omits the account-verified Grok 4.3 lane');
  requireMatch(orchestratorWorkflow, /different family than the builder/, 'orchestrator routing omits cross-family verification');

  if (errors.length) throw new Error(errors.join('\n'));
}

const main = fs.readFileSync(mainPath, 'utf8');
const preload = fs.readFileSync(preloadPath, 'utf8');

let baselineError = null;
try { assertContract(main, preload); } catch (error) { baselineError = error; }
if (baselineError) {
  console.error(`check-background-browser-visibility: FAIL\n${baselineError.message}`);
  process.exit(1);
}

const mutants = [
  ['visibility getter', main.replace("forceDocumentGetter(Document.prototype, 'visibilityState', () => 'visible');", '')],
  ['runtime throttling', main.replace('wc.setBackgroundThrottling(false);', '')],
  ['navigation hook', main.replace("wc.on('did-start-navigation', installPageState);", '')],
  ['initial hidden painting', main.replace('paintWhenInitiallyHidden: true,', '')],
  ['phone target classification', main.replace('const target = describeBrowserTarget(wc, sessionId);', '')],
  ['orchestrator GPT routing', main.replace('backend/main-process/protocol seams + verifier-first rigor → GPT-5.6/Codex first;', '')],
  ['orchestrator Grok routing', main.replace('realtime research (web/X) or isolated front-end/PWA → Grok 4.3;', '')],
];
for (const [label, mutant] of mutants) {
  if (mutant === main) throw new Error(`removal mutant did not alter source: ${label}`);
  let rejected = false;
  try { assertContract(mutant, preload); } catch { rejected = true; }
  if (!rejected) throw new Error(`guard accepted removal mutant: ${label}`);
}
const preloadMutant = preload.replace('process.argv.includes(BACKGROUND_BROWSER_ARG)', 'false');
if (preloadMutant === preload) throw new Error('removal mutant did not alter preload marker');
let preloadRejected = false;
try { assertContract(main, preloadMutant); } catch { preloadRejected = true; }
if (!preloadRejected) throw new Error('guard accepted removal mutant: preload marker');

console.log(`check-background-browser-visibility: PASS (${mutants.length + 1} removal mutants rejected)`);
