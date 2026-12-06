import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/name: 'browser_observe'/.test(main), 'TOOL_DEFS must expose browser_observe');
assert(/Collect one bounded observation bundle/.test(main), 'browser_observe must be described as a bundled observation tool');
assert(/include_screenshot/.test(main) && /include_cookies/.test(main), 'browser_observe schema must expose screenshot and cookie switches');
assert(/max_text_chars/.test(main) && /max_html_chars/.test(main) && /max_dom_nodes/.test(main), 'browser_observe schema must expose output caps');
assert(/browser_observe: 'high'/.test(main), 'browser_observe must be high risk because it can expose cookies/storage/screenshots');
assert(/if \(name === 'browser_observe'\)/.test(main), 'runTool must dispatch browser_observe');
assert(/buildBrowserObservationBundle/.test(main), 'browser_observe must use a bounded observation builder');
assert(/capturePage\(\)/.test(main), 'browser_observe must capture screenshot metadata/artifact when requested');
assert(/consoleLogs\.get\(wc\.id\)/.test(main), 'browser_observe must include console logs');
assert(/netBuffers\.get\(wc\.id\)/.test(main), 'browser_observe must include network events');
assert(/sess\.cookies\.get/.test(main), 'browser_observe must include cookies through the browser session when requested');
assert(/localStorage/.test(main) && /sessionStorage/.test(main), 'browser_observe must include page storage when requested');
assert(/accessibility/.test(main) && /domSnapshot/.test(main), 'browser_observe must include DOM and accessibility snapshots');
assert(/UNTRUSTED_BROWSER_OBSERVATION/.test(main), 'browser_observe output must be wrapped as untrusted browser data');

assert(!/\[ \] \*\*Observation-first browser\*\*/.test(roadmap), 'observation-first browser must move out of live roadmap when shipped');
assert(/Observation-first browser/.test(done) && /browser_observe/.test(done), 'done ledger must record browser_observe evidence');
assert(/browser_observe/.test(memory), 'Codex memory must retain browser_observe resume fact');

if (!process.exitCode) {
  console.log('browser observe contract OK');
}
