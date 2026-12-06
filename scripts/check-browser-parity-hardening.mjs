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

assert(/name:\s*'request_replay'/.test(main), 'request_replay must be exposed as a first-class browser parity tool');
for (const field of ['request_id', 'url_pattern', 'header_patch', 'body_patch', 'allow_destructive', 'allow_cross_origin']) {
  assert(main.includes(field), `request_replay/request_capture replay schema must include ${field}`);
}
assert(/name === 'request_capture' \|\| name === 'request_replay'/.test(main), 'request_replay must share the request_capture replay dispatcher');
assert(/request_replay/.test(main.match(/const FABLE_BLOCKED_TOOL_NAMES[\s\S]*?\]\);/)?.[0] || ''), 'request_replay must stay Fable-blocked with the other web replay tools');

for (const tool of [
  'http_request',
  'request_capture',
  'request_replay',
  'request_compare',
  'browser_set_cookie',
  'browser_import_cookies',
  'browser_set_storage',
  'browser_file_upload',
  'file_dialog_respond',
  'browser_network_conditions',
  'browser_set_user_agent',
  'browser_workflow_replay',
  'browser_batch',
  'browser_click_at',
  'browser_drag',
  'gif_creator',
  'ghost_tab_create',
  'browser_set_headless',
]) {
  assert(new RegExp(`${tool}: 'high'`).test(main), `${tool} must be explicitly high-risk`);
}

assert(/name:\s*'file_dialog_respond'/.test(main), 'file_dialog_respond must be exposed as a first-class tool');
assert(/Page\.setInterceptFileChooserDialog/.test(main), 'file_dialog_respond must intercept native file choosers through DevTools');
assert(/Page\.fileChooserOpened/.test(main), 'file_dialog_respond must wait for the Chromium file chooser event');
assert(/DOM\.setFileInputFiles/.test(main), 'file_dialog_respond must set chosen files through CDP');
assert(/resolveLocalChooserPaths/.test(main), 'file chooser paths must be resolved and existence-checked before use');
assert(/file_dialog_respond/.test(main.match(/const FABLE_BLOCKED_TOOL_NAMES[\s\S]*?\]\);/)?.[0] || ''), 'file_dialog_respond must stay Fable-blocked');

assert(/name:\s*'browser_set_headless'/.test(main), 'browser_set_headless must be exposed as a first-class tool');
assert(/const headlessBrowsers = new Map/.test(main), 'persistent headless browser map must exist');
assert(/getHeadlessBrowserSlot\(sessionId\)/.test(main), 'getSessionWebContents must prefer the enabled headless target');
assert(/closeAllHeadlessBrowsers/.test(main), 'before-quit cleanup must destroy persistent headless targets');

assert(!/MISSING\s+.*add to reach parity/.test(roadmap), 'shipped browser parity tools must not remain listed as missing');
assert(/Browser parity hardening/.test(done) && /request_replay/.test(done), 'ROADMAP-DONE must record browser parity hardening evidence');
assert(/Browser parity completion/.test(done) && /file_dialog_respond/.test(done) && /browser_set_headless/.test(done), 'ROADMAP-DONE must record final browser parity completion');
assert(/Browser parity hardening/.test(memory), 'CODEX memory must retain browser parity hardening resume facts');

if (!process.exitCode) {
  console.log('browser parity hardening contract OK');
}
