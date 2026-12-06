import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const original = {
  app: read('src/App.tsx'),
  browser: read('src/components/BrowserPane.tsx'),
  button: read('src/components/MobilePortalButton.tsx'),
};

function between(source, start, end) {
  const from = source.indexOf(start);
  if (from < 0) return '';
  const to = source.indexOf(end, from + start.length);
  return to < 0 ? source.slice(from) : source.slice(from, to);
}

function validate(files) {
  const errors = [];
  const openApp = between(files.app, "} else if (kind === 'openApp')", '\n        }\n      } catch');
  const closeTab = between(
    files.app,
    "} else if (info.op === 'browser_close_tab')",
    "} else if (info.op === 'browser_navigate')",
  );
  const delivery = between(files.app, 'const deliverRemotePrompt = useCallback', 'const openCollabSession');
  const timeout = between(files.button, '// Bounded connect', '  const save = async');

  if (!/ensureAppViewSession\(which,\s*false\)/.test(openApp)) {
    errors.push('G1: phone openApp must request an app-view session without activating it');
  }
  if (/st2\.setActive\(ex\.id\)/.test(openApp)) {
    errors.push('G1: phone develop reuse must not activate the session on desktop');
  }
  if (!/const desktopActiveId = st2\.activeId/.test(openApp)
      || !/restoreDesktopSessionFocus\(desktopActiveId\)/.test(openApp)) {
    errors.push('G1: phone develop creation must restore the prior desktop session');
  }
  if (!/activate = true/.test(files.app)
      || !/if \(activate\) store\.setActive\(existing\.id\)/.test(files.app)
      || !/restoreDesktopSessionFocus\(desktopActiveId\)/.test(files.app)) {
    errors.push('G1: app-view open helper must support a non-activating remote path');
  }

  if (/tabs\.splice\(idx,\s*1\)/.test(closeTab)
      || !/cab:browser-close-tab/.test(closeTab)
      || !/index:\s*idx/.test(closeTab)
      || !/closeReceipt\.handled/.test(closeTab)) {
    errors.push('G6: remote close must route through BrowserPane and wait for its aligned close receipt');
  }
  if (!/const requestedIndex = Number\.isInteger\(detail\?\.index\)/.test(files.browser)
      || !/closeTabRef\.current\(requestedIndex\)/.test(files.browser)
      || !/detail\.handled = true/.test(files.browser)) {
    errors.push('G6: BrowserPane close event must close the requested index and acknowledge it');
  }

  const reserveAt = delivery.indexOf('seen.set(dedupKey, record)');
  const sideEffectAt = delivery.indexOf('void run(record).then(');
  if (reserveAt < 0 || sideEffectAt < 0 || reserveAt > sideEffectAt) {
    errors.push('G7: remote prompt dedupe record must be reserved before run can apply a side effect');
  }
  if (!/const promise = new Promise<RemoteDeliveryResult>/.test(delivery)
      || !/record\.result = promise/.test(delivery)
      || /result:\s*Promise\.resolve\(\{ ok: false \}\)/.test(delivery)) {
    errors.push('G7: duplicates must share the real pending delivery promise, never a placeholder result');
  }

  if (!/void refresh\(\)\.then\(\(authoritative\)/.test(timeout)) {
    errors.push('G9: connect timeout must re-read authoritative relay state');
  }
  if (/status:\s*'error'/.test(timeout) || /enabled:\s*false/.test(timeout)) {
    errors.push('G9: connect timeout must not invent a local disconnected state');
  }

  if (!/previewUnavailable\?: boolean/.test(files.app)
      || !/async function attachmentToPortalHistory/.test(files.app)
      || !/PORTAL_PATH_IMAGE_PREVIEW_BUDGET = 384_000/.test(files.app)
      || !/const pathPreviewAttachments = new Set<Attachment>\(\)/.test(files.app)
      || !/window\.api\.attachment\.dataUrl\(a\.path\)/.test(files.app)
      || !/previewUnavailable:\s*true/.test(files.app)
      || !/attachmentToPortalHistory\(attachment, pathPreviewAttachments\.has\(attachment\)\)/.test(files.app)) {
    errors.push('G10: path-backed image history must carry a resolved preview or an explicit unavailable marker');
  }

  return errors;
}

const errors = validate(original);
if (errors.length) {
  for (const error of errors) console.error(`check-mobile-renderer-final-edges: FAIL - ${error}`);
  process.exit(1);
}

const mutations = [
  ['G1 remote focus', { ...original, app: original.app.replace('ensureAppViewSession(which, false)', 'ensureAppViewSession(which)') }],
  ['G6 requested close index', { ...original, browser: original.browser.replace('closeTabRef.current(requestedIndex)', 'closeTabRef.current(activeTabRef.current)') }],
  ['G7 reservation ordering', { ...original, app: original.app.replace('seen.set(dedupKey, record)', 'void run(record).then(resolveDelivery, rejectDelivery);\n      seen.set(dedupKey, record)') }],
  ['G9 authoritative timeout', { ...original, button: original.button.replace('void refresh().then((authoritative)', 'setCfg((c) => ({ ...c, enabled: false }));\n      Promise.resolve(null).then((authoritative)') }],
  ['G10 path preview', { ...original, app: original.app.replace('window.api.attachment.dataUrl(a.path)', 'Promise.resolve(null)') }],
];
for (const [name, files] of mutations) {
  if (validate(files).length === 0) {
    console.error(`check-mobile-renderer-final-edges: FAIL - mutation survived: ${name}`);
    process.exit(1);
  }
}

console.log('check-mobile-renderer-final-edges: OK (5 contracts, 5 mutation probes)');
