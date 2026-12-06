#!/usr/bin/env node
                                                                     
                                                                           
                                                                              
                                                  

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => readFileSync(join(root, name), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const pane = read('src/components/BrowserPane.tsx');
const frame = read('src/components/browser/PhoneFrame.tsx');
const preload = read('electron/preload.ts');
const stealth = read('electron/browserStealthPreload.cjs');
const types = read('src/types.ts');
let checks = 0;
let failures = 0;
let schedules = 0;

function expect(condition, message, detail = '') {
  checks += 1;
  if (condition) console.log(`  ok: ${message}`);
  else {
    failures += 1;
    console.error(`FAIL: ${message}${detail ? ` -> ${detail}` : ''}`);
  }
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return start >= 0 && end > start ? source.slice(start, end + endMarker.length) : '';
}

function parseMutation(name, source, scriptKind) {
  const ast = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, scriptKind);
  const diagnostics = ast.parseDiagnostics || [];
  expect(diagnostics.length === 0, `${name} mutant parses with zero TypeScript diagnostics`,
    diagnostics.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')).join('; '));
  return diagnostics.length === 0;
}

function unwrapExpression(node) {
  let current = node;
  while (current && (ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isNonNullExpression(current))) current = current.expression;
  return current;
}

const phoneRegion = between(main, '// PHONE_LAYOUT_PREVIEW_START', '// PHONE_LAYOUT_PREVIEW_END');
const rendererReceiptRegion = between(pane, '// MOBILE_LAYOUT_PREVIEW_RECEIPT_START', '// MOBILE_LAYOUT_PREVIEW_RECEIPT_END');
const headlessResizeRegion = between(main, '// HEADLESS_PHONE_RESIZE_START', '// HEADLESS_PHONE_RESIZE_END');
const slotStart = main.indexOf('function applyHeadlessPhoneViewToSlot');
const slotEnd = main.indexOf('/** Open a new background tab', slotStart);
const slotRegion = slotStart >= 0 && slotEnd > slotStart ? main.slice(slotStart, slotEnd) : '';
const forbiddenPhoneAccess = /\.debugger\b|\bCDP\b|Emulation\.|enableDeviceEmulation|disableDeviceEmulation/i;
expect(phoneRegion.length > 0, 'CDP-free phone production slice is found');
expect(phoneRegion.length > 0 && !forbiddenPhoneAccess.test(phoneRegion),
  'phone production slice contains zero debugger, CDP, Emulation.*, or native device-emulation access');
expect(/\.debugger\b/.test(main.replace(phoneRegion, '')),
  'ordinary non-phone debugger connection tracking remains outside the phone slice');

const fullPhoneReceiptTypeContract = (source) => source.includes('export interface BrowserPhoneViewReceipt')
  && source.includes('setPhoneView: (webContentsId: number, on: boolean) => Promise<BrowserPhoneViewReceipt>')
  && /interface BrowserPhoneViewReceipt[\s\S]{0,1200}\bapplied:\s*boolean/.test(source)
  && /interface BrowserPhoneViewReceipt[\s\S]{0,1200}\blayoutState:/.test(source)
  && /interface BrowserPhoneViewReceipt[\s\S]{0,1600}\bdegraded\?:/.test(source);
expect(fullPhoneReceiptTypeContract(types),
  'renderer bridge exposes the full mobile-layout-preview receipt instead of boolean-only success');
expect(rendererReceiptRegion.length > 0,
  'visible renderer receipt coordinator is extractable for executable failure and retry cases');
expect(headlessResizeRegion.length > 0,
  'active headless resize coordinator is extractable for executable failure and retry cases');

function stableFrameContract(paneSource) {
  if (paneSource.includes('prevPhoneViewRef')) return false;
  const ast = ts.createSourceFile('BrowserPane.tsx', paneSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if ((ast.parseDiagnostics || []).length > 0) return false;
  const frames = [];
  const visit = (node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(ast) === 'PhoneFrame') frames.push(node);
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(ast) === 'PhoneFrame') frames.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  if (frames.length !== 1 || !ts.isJsxElement(frames[0])) return false;
  const frameNode = frames[0];
  const active = frameNode.openingElement.attributes.properties.find((attribute) => (
    ts.isJsxAttribute(attribute) && attribute.name.getText(ast) === 'active'
  ));
  if (!active || !active.initializer || !ts.isJsxExpression(active.initializer)
    || active.initializer.expression?.getText(ast) !== 'phoneView') return false;
  let returnStatement = null;
  for (let current = frameNode.parent; current; current = current.parent) {
    if (ts.isReturnStatement(current)) {
      returnStatement = current;
      break;
    }
    if (ts.isFunctionLike(current)) break;
  }
  if (!returnStatement?.expression || unwrapExpression(returnStatement.expression) !== frameNode) return false;
  for (let current = returnStatement.parent; current && !ts.isFunctionLike(current); current = current.parent) {
    if (ts.isIfStatement(current) || ts.isConditionalExpression(current)
      || (ts.isBinaryExpression(current) && (current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        || current.operatorToken.kind === ts.SyntaxKind.BarBarToken))) return false;
  }
  return true;
}
expect(stableFrameContract(pane), 'visible renderer has one stable PhoneFrame subtree and no mountedSrc reset workaround');

function exactGuestSurfaceContract(frameSource) {
  const ast = ts.createSourceFile('PhoneFrame.tsx', frameSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let guest = null;
  const hasAttribute = (opening, name) => opening.attributes.properties.some((attr) => (
    ts.isJsxAttribute(attr) && attr.name.getText(ast) === name
  ));
  const visit = (node) => {
    if (ts.isJsxElement(node) && hasAttribute(node.openingElement, 'data-phone-guest-surface')) guest = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  if (!guest || !ts.isJsxElement(guest.parent)) return false;
  const chrome = guest.parent;
  if (!hasAttribute(chrome.openingElement, 'data-phone-frame-chrome')) return false;
  const chromeOpening = chrome.openingElement.getText(ast);
  const guestOpening = guest.openingElement.getText(ast);
  const guestAddsInsets = /\bborder(?:\b|-)|\bp[trblxy]?-[^\s'"}]+/.test(guestOpening);
  return /\bborder\b/.test(chromeOpening)
    && !guestAddsInsets
    && guestOpening.includes('width: PHONE_PREVIEW_WIDTH')
    && guestOpening.includes('height: PHONE_PREVIEW_HEIGHT')
    && guestOpening.includes('data-preview-content-width={PHONE_PREVIEW_WIDTH}')
    && guestOpening.includes('data-preview-content-height={PHONE_PREVIEW_HEIGHT}');
}
expect(exactGuestSurfaceContract(frame),
  'PhoneFrame guest content surface is structurally borderless and exactly 402x874 inside separate frame chrome');

function visiblePhoneCopyTruthful(frameSource) {
  const ast = ts.createSourceFile('PhoneFrame.tsx', frameSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  if ((ast.parseDiagnostics || []).length > 0) return false;
  const visibleText = [];
  const visit = (node) => {
    if (ts.isJsxText(node)) visibleText.push(node.text);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const copy = visibleText.join(' ').replace(/\s+/g, ' ').trim();
  return /mobile layout preview/i.test(copy)
    && copy.includes('402x874')
    && /mobile Chromium UA/i.test(copy)
    && /mouse input/i.test(copy)
    && /host DPR/i.test(copy)
    && /no touch or device-DPR emulation/i.test(copy)
    && !/iPhone|iOS|pixel-accurate|@3x|real phone|real-phone/i.test(copy);
}

const copySlice = `${main.slice(main.indexOf("name: 'browser_set_phone_view'"), main.indexOf("name: 'browser_set_phone_view'") + 1700)}\n${preload.slice(preload.indexOf('setPhoneView:'), preload.indexOf('setPhoneView:') + 500)}\n${frame}`;
expect(/mobile layout preview/i.test(copySlice) && copySlice.includes('402x874'),
  'owned receipts and UI copy identify a 402x874 mobile layout preview');
expect(visiblePhoneCopyTruthful(frame),
  'visible PhoneFrame copy truthfully discloses layout, UA, mouse, host DPR, and fidelity limits');

expect(stealth.includes('mobileIdentityFromEffectiveUA(navigator.userAgent)')
  && !/defineGetter\([^\n]*maxTouchPoints/.test(stealth),
  'stealth UAData derives mobile/platform from effective UA and never fakes touch');
expect(main.includes("const effUA = uaMode === 'mobile' ? mobileChromeUA()")
  && main.includes("setHeader(h, 'Sec-CH-UA-Mobile', mobileUA ? '?1' : '?0')")
  && main.includes("setHeader(h, 'Sec-CH-UA-Platform', mobileUA ? '\"Android\"' : '\"Windows\"')"),
  'request User-Agent and client hints select the same mobile Chromium identity');
expect(main.includes("mobileUA ? '\"Mobile\"' : '\"Desktop\"'")
  && main.includes("mobileUA ? '\"14.0.0\"'"),
  'high-entropy request hints avoid desktop form-factor and platform-version drift');

class MockWebContents extends EventEmitter {
  constructor(id) {
    super();
    this.id = id;
    this.destroyed = false;
    this.ua = `desktop-${id}`;
    this.url = `https://example.test/${id}`;
    this.history = ['https://example.test/start', this.url];
    this.formValue = `draft-${id}`;
    this.scrollY = 317;
    this.mediaTime = 42;
    this.screenshotCount = 0;
    this.clickCount = 0;
    this.setUserAgentFailures = 0;
  }
  isDestroyed() { return this.destroyed; }
  getUserAgent() { return this.ua; }
  setUserAgent(value) {
    if (this.setUserAgentFailures > 0) {
      this.setUserAgentFailures -= 1;
      throw new Error(`setUserAgent failed for ${this.id}`);
    }
    this.ua = value;
  }
  failNextSetUserAgent() { this.setUserAgentFailures += 1; }
  capturePage() { this.screenshotCount += 1; return this.id; }
  sendInputEvent() { this.clickCount += 1; return this.id; }
  destroy() { this.destroyed = true; this.emit('destroyed'); }
}

class MockBrowserWindow {
  static owners = new Map();
  static fromWebContents(wc) { return MockBrowserWindow.owners.get(wc) || null; }
  constructor(wc, width, height) {
    this.webContents = wc;
    this.destroyed = false;
    this.contentSize = [width, height];
    this.getContentSizeCount = 0;
    this.setContentSizeCalls = [];
    this.setSizeCalls = [];
    this.setContentSizeFailures = 0;
    MockBrowserWindow.owners.set(wc, this);
  }
  setSize(width, height) {
    this.contentSize = [width, height];
    this.setSizeCalls.push([width, height]);
  }
  isDestroyed() { return this.destroyed; }
  getContentSize() { this.getContentSizeCount += 1; return [...this.contentSize]; }
  setContentSize(width, height) {
    if (this.setContentSizeFailures > 0) {
      this.setContentSizeFailures -= 1;
      throw new Error(`setContentSize failed for ${this.webContents.id}`);
    }
    this.contentSize = [width, height];
    this.setContentSizeCalls.push([width, height]);
  }
  failNextSetContentSize() { this.setContentSizeFailures += 1; }
  destroy() { this.destroyed = true; this.webContents.destroy(); }
}

const mobileUA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';
const tabUA = new Map();
const loadRuntime = async (region = phoneRegion, slotSource = slotRegion, tag = 'adr0040') => {
  if (!region || !slotSource) return null;
  globalThis.__apexPhonePreviewBrowserWindow = MockBrowserWindow;
  globalThis.__apexPhonePreviewTabUA = tabUA;
  const source = `
    const BrowserWindow = globalThis.__apexPhonePreviewBrowserWindow;
    const tabUAOverrideByWc = globalThis.__apexPhonePreviewTabUA;
    const mobileChromeUA = () => ${JSON.stringify(mobileUA)};
    const pruneHeadlessSlot = (slot) => {
      slot.tabs = slot.tabs.filter((tab) => !tab.win.isDestroyed() && !tab.win.webContents.isDestroyed());
      if (slot.tabs.length === 0) slot.activeIndex = 0;
      else slot.activeIndex = Math.max(0, Math.min(slot.activeIndex, slot.tabs.length - 1));
    };
    const headlessActiveWin = (slot) => {
      const active = slot.tabs[slot.activeIndex];
      if (!active) throw new Error('missing active hidden tab');
      return active.win;
    };
    ${region}
    ${slotSource}
    export { applyPhoneViewToWebContents, applyHeadlessPhoneViewToSlot, updateHiddenPhoneViewRestoreTarget, phoneViewLayoutStates };
  `;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

const loadRendererReceiptRuntime = async (region = rendererReceiptRegion, tag = 'renderer-receipt') => {
  if (!region) return null;
  const source = `${region}\nexport { settleMobileLayoutPreviewTransition };`;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

const loadHeadlessResizeRuntime = async (region = phoneRegion, tag = 'headless-resize') => {
  if (!region || !headlessResizeRegion) return null;
  globalThis.__apexPhonePreviewBrowserWindow = MockBrowserWindow;
  globalThis.__apexPhonePreviewTabUA = tabUA;
  const source = `
    const BrowserWindow = globalThis.__apexPhonePreviewBrowserWindow;
    const tabUAOverrideByWc = globalThis.__apexPhonePreviewTabUA;
    const mobileChromeUA = () => ${JSON.stringify(mobileUA)};
    ${region}
    export { applyPhoneViewToWebContents, applyHeadlessPhoneViewResizeToSlot, phoneViewLayoutStates };
  `;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

const findVariableDeclaration = (source, name, scriptKind) => {
  const ast = ts.createSourceFile(name.endsWith('.tsx') ? name : `${name}.ts`, source, ts.ScriptTarget.Latest, true, scriptKind);
  let declaration = null;
  const visit = (node) => {
    if (!declaration && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
      && node.name.text === name) declaration = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return { ast, declaration };
};

const loadToolbarRuntime = async (paneSource, tag = 'toolbar') => {
  const { ast, declaration } = findVariableDeclaration(paneSource, 'togglePhoneView', ts.ScriptKind.TSX);
  if (!declaration?.initializer || !ts.isCallExpression(declaration.initializer)) return null;
  const callback = declaration.initializer.arguments[0];
  if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback))) return null;
  const source = `
    const phoneView = globalThis.__apexToolbarPhoneView;
    const applyMobileLayoutPreview = globalThis.__apexToolbarApply;
    const useCallback = (fn) => fn;
    const togglePhoneView = useCallback(${callback.getText(ast)}, [applyMobileLayoutPreview, phoneView]);
    export { togglePhoneView };
  `;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

const loadRequestIdentityRuntime = async (mainSource, tag = 'request-identity') => {
  const { ast, declaration: effUA } = findVariableDeclaration(mainSource, 'effUA', ts.ScriptKind.TS);
  if (!effUA?.initializer) return null;
  let block = effUA.parent;
  while (block && !ts.isBlock(block)) block = block.parent;
  if (!block) return null;
  let mobileUADeclaration = null;
  const visit = (node) => {
    if (!mobileUADeclaration && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
      && node.name.text === 'mobileUA' && node.pos < effUA.pos) mobileUADeclaration = node;
    ts.forEachChild(node, visit);
  };
  visit(block);
  if (!mobileUADeclaration?.initializer) return null;
  const source = `
    const mobileChromeUA = () => ${JSON.stringify(mobileUA)};
    export function selectRequestIdentity(uaMode, ua) {
      const mobileUA = ${mobileUADeclaration.initializer.getText(ast)};
      const effUA = ${effUA.initializer.getText(ast)};
      return { mobileUA, effUA };
    }
  `;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

const loadHeadlessToolMappingRuntime = async (mainSource, tag = 'headless-tool-mapping') => {
  const ast = ts.createSourceFile('main.ts', mainSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let mappingBranch = null;
  const visit = (node, insideHeadless = false) => {
    const entersHeadless = insideHeadless || (ts.isIfStatement(node)
      && node.expression.getText(ast).includes("name === 'browser_set_headless'"));
    if (!mappingBranch && entersHeadless && ts.isIfStatement(node)
      && node.expression.getText(ast).includes('slot.mobileLayoutResizeReceipt')) mappingBranch = node;
    ts.forEachChild(node, (child) => visit(child, entersHeadless));
  };
  visit(ast);
  if (!mappingBranch) return null;
  const source = `
    export function mapHeadlessToolResult(slot) {
      ${mappingBranch.getText(ast)}
      return JSON.stringify({ ok: true, enabled: true, width: slot.width, height: slot.height });
    }
  `;
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}#${tag}`);
};

let runtime = null;
try { runtime = await loadRuntime(); } catch (error) {
  expect(false, 'extracted production phone layout state machine loads', error instanceof Error ? error.message : String(error));
}
if (runtime) {
  const visible = new MockWebContents(101);
  tabUA.set(visible.id, 'custom-desktop-agent');
  const identityBefore = visible;
  const stateBefore = JSON.stringify({ url: visible.url, history: visible.history, formValue: visible.formValue, scrollY: visible.scrollY, mediaTime: visible.mediaTime });
  const onReceipt = runtime.applyPhoneViewToWebContents(visible, true, 'visible-renderer');
  const secondOn = runtime.applyPhoneViewToWebContents(visible, true, 'visible-renderer');
  expect(onReceipt.applied && onReceipt.mode === 'mobile-layout-preview'
    && onReceipt.width === 402 && onReceipt.height === 874
    && onReceipt.input === 'mouse' && onReceipt.hostDeviceScaleFactor
    && !onReceipt.touchEmulation && !onReceipt.deviceScaleFactorEmulation,
    'visible ON returns a truthful typed mobile-layout-preview receipt');
  expect(visible === identityBefore && JSON.stringify({ url: visible.url, history: visible.history, formValue: visible.formValue, scrollY: visible.scrollY, mediaTime: visible.mediaTime }) === stateBefore,
    'visible ON preserves exact webContents identity, URL, history, form, scroll, and media state');
  expect(visible.ua === mobileUA && tabUA.get(visible.id) === 'mobile',
    'visible ON aligns JavaScript and request-header UA state on mobile Chromium');
  expect(secondOn.applied && runtime.phoneViewLayoutStates.size === 1,
    'duplicate visible ON saves originals once');
  const screenshotWc = visible.capturePage();
  const clickWc = visible.sendInputEvent({ type: 'mouseDown', x: 9, y: 12 });
  const offReceipt = runtime.applyPhoneViewToWebContents(visible, false, 'visible-renderer');
  const secondOff = runtime.applyPhoneViewToWebContents(visible, false, 'visible-renderer');
  expect(offReceipt.applied && secondOff.applied && visible.ua === 'desktop-101' && tabUA.get(visible.id) === 'custom-desktop-agent',
    'visible OFF restores the exact prior per-tab UA override and duplicate OFF is harmless');
  expect(screenshotWc === visible.id && clickWc === visible.id && visible.screenshotCount === 1 && visible.clickCount === 1,
    'screenshots and mouse click dispatch remain on the same webContents');

  const hidden = new MockWebContents(202);
  const owner = new MockBrowserWindow(hidden, 913, 677);
  const hiddenOn = runtime.applyPhoneViewToWebContents(hidden, true, 'hidden-window');
  runtime.applyPhoneViewToWebContents(hidden, true, 'hidden-window');
  expect(hiddenOn.applied && owner.getContentSizeCount === 1 && JSON.stringify(owner.contentSize) === '[402,874]',
    'hidden duplicate ON saves exact content size once and applies 402x874');
  runtime.updateHiddenPhoneViewRestoreTarget(hidden, 1111, 711);
  expect(JSON.stringify(owner.contentSize) === '[402,874]',
    'headless resize while ON updates restore target without overriding active preview');
  runtime.applyPhoneViewToWebContents(hidden, false, 'hidden-window');
  expect(JSON.stringify(owner.contentSize) === '[1111,711]',
    'hidden OFF restores the exact updated width and height pair');

  const retryHidden = new MockWebContents(204);
  const retryOwner = new MockBrowserWindow(retryHidden, 913, 677);
  runtime.applyPhoneViewToWebContents(retryHidden, true, 'hidden-window');
  retryOwner.failNextSetContentSize();
  const failedRestore = runtime.applyPhoneViewToWebContents(retryHidden, false, 'hidden-window');
  expect(!failedRestore.applied && failedRestore.layoutState === 'restore-failed'
    && JSON.stringify(retryOwner.contentSize) === '[402,874]'
    && runtime.phoneViewLayoutStates.has(retryHidden.id),
  'failed hidden OFF reports restore-failed and retains exact retry state');
  const retriedRestore = runtime.applyPhoneViewToWebContents(retryHidden, false, 'hidden-window');
  const duplicateRetryOff = runtime.applyPhoneViewToWebContents(retryHidden, false, 'hidden-window');
  expect(retriedRestore.applied && retriedRestore.layoutState === 'content-size-restored'
    && JSON.stringify(retryOwner.contentSize) === '[913,677]'
    && !runtime.phoneViewLayoutStates.has(retryHidden.id)
    && duplicateRetryOff.applied && duplicateRetryOff.layoutState === 'already-off',
  'second hidden OFF retries exact restore, commits cleanup, and later OFF is harmless');

  const uaRetryHidden = new MockWebContents(205);
  tabUA.set(uaRetryHidden.id, 'custom-before-preview');
  const uaRetryOwner = new MockBrowserWindow(uaRetryHidden, 901, 651);
  runtime.applyPhoneViewToWebContents(uaRetryHidden, true, 'hidden-window');
  uaRetryHidden.failNextSetUserAgent();
  const failedUaRestore = runtime.applyPhoneViewToWebContents(uaRetryHidden, false, 'hidden-window');
  expect(!failedUaRestore.applied && failedUaRestore.layoutState === 'restore-failed'
    && runtime.phoneViewLayoutStates.has(uaRetryHidden.id)
    && tabUA.get(uaRetryHidden.id) === 'mobile',
  'UA restore exception preserves hidden retry authority and mobile request identity');
  const retriedUaRestore = runtime.applyPhoneViewToWebContents(uaRetryHidden, false, 'hidden-window');
  expect(retriedUaRestore.applied && JSON.stringify(uaRetryOwner.contentSize) === '[901,651]'
    && uaRetryHidden.ua === 'desktop-205' && tabUA.get(uaRetryHidden.id) === 'custom-before-preview'
    && !runtime.phoneViewLayoutStates.has(uaRetryHidden.id),
  'UA restore retry converges with exact prior content size and UA override');

  const slotWindows = [
    new MockBrowserWindow(new MockWebContents(206), 801, 601),
    new MockBrowserWindow(new MockWebContents(207), 913, 677),
    new MockBrowserWindow(new MockWebContents(208), 1001, 701),
  ];
  const slot = { tabs: slotWindows.map((win) => ({ win })), activeIndex: 0, mobileLayoutPreview: false };
  const slotOn = runtime.applyHeadlessPhoneViewToSlot(slot, true);
  slotWindows[1].failNextSetContentSize();
  const partialSlotOff = runtime.applyHeadlessPhoneViewToSlot(slot, false);
  expect(slotOn.applied && !partialSlotOff.applied && partialSlotOff.layoutState === 'restore-failed'
    && partialSlotOff.completedTabs === 2 && partialSlotOff.pendingTabs === 1
    && slot.mobileLayoutPreview === true,
  'multi-tab OFF reports truthful partial failure and retains slot retry authority');
  expect(JSON.stringify(slotWindows[0].contentSize) === '[801,601]'
    && JSON.stringify(slotWindows[1].contentSize) === '[402,874]'
    && JSON.stringify(slotWindows[2].contentSize) === '[1001,701]'
    && !runtime.phoneViewLayoutStates.has(206)
    && runtime.phoneViewLayoutStates.has(207)
    && !runtime.phoneViewLayoutStates.has(208),
  'multi-tab partial OFF preserves successful restores and only retains failed tab state');
  const retriedSlotOff = runtime.applyHeadlessPhoneViewToSlot(slot, false);
  const duplicateSlotOff = runtime.applyHeadlessPhoneViewToSlot(slot, false);
  expect(retriedSlotOff.applied && retriedSlotOff.pendingTabs === 0
    && slot.mobileLayoutPreview === false
    && JSON.stringify(slotWindows.map((win) => win.contentSize)) === '[[801,601],[913,677],[1001,701]]'
    && duplicateSlotOff.applied && slot.mobileLayoutPreview === false,
  'multi-tab retry restores every tab, flips slot OFF after all, and later OFF is harmless');

  const inherited = new MockWebContents(203);
  const inheritedOwner = new MockBrowserWindow(inherited, 1280, 900);
  runtime.applyPhoneViewToWebContents(inherited, true, 'hidden-window');
  inherited.url = 'https://example.test/after-navigation';
  expect(JSON.stringify(inheritedOwner.contentSize) === '[402,874]' && inherited.ua === mobileUA,
    'hidden navigation and new-tab application inherit size and mobile UA');
  inheritedOwner.destroy();
  expect(!runtime.phoneViewLayoutStates.has(inherited.id), 'destroyed hidden webContents settles state safely');
  const destroyedOff = runtime.applyPhoneViewToWebContents(inherited, false, 'hidden-window');
  expect(!destroyedOff.applied && destroyedOff.degraded === 'web-contents-destroyed'
    && !runtime.phoneViewLayoutStates.has(inherited.id),
  'destroyed target returns a truthful bounded receipt without retaining retry state');

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  const categories = ['session-a', 'session-b', 'visible-tab', 'hidden-tab', 'worker-a', 'worker-b', 'provider-a', 'provider-b'];
  for (let cycle = 0; cycle < 24; cycle += 1) {
    for (let index = 0; index < categories.length; index += 1) {
      const wc = new MockWebContents(1000 + cycle * categories.length + index);
      const target = index % 2 === 0 ? 'visible-renderer' : 'hidden-window';
      if (target === 'hidden-window') new MockBrowserWindow(wc, 700 + cycle, 500 + index);
      runtime.applyPhoneViewToWebContents(wc, true, target);
      runtime.applyPhoneViewToWebContents(wc, false, target);
      schedules += 1;
    }
  }
  await Promise.resolve();
  process.off('unhandledRejection', onUnhandled);
  expect(schedules === 192 && runtime.phoneViewLayoutStates.size === 0,
    'rapid ON/OFF/navigation-style overlap converges across 192 lifecycle schedules');
  expect(unhandled.length === 0, 'destroy, duplicate, rejection-free, and never-settling-free paths emit no unhandled rejection');
}

let rendererReceiptRuntime = null;
try { rendererReceiptRuntime = await loadRendererReceiptRuntime(); } catch (error) {
  expect(false, 'extracted visible renderer receipt coordinator loads', error instanceof Error ? error.message : String(error));
}
if (rendererReceiptRuntime) {
  const tracked = new Set([701]);
  const committed = [];
  const receipts = [
    { ok: false, applied: false, layoutState: 'restore-failed', degraded: 'user-agent-unavailable' },
    { ok: true, applied: true, layoutState: 'renderer-requested' },
  ];
  const request = async () => receipts.shift();
  const firstOff = await rendererReceiptRuntime.settleMobileLayoutPreviewTransition(
    [701], false, tracked, request, (on) => committed.push(on),
  );
  expect(!firstOff.applied && tracked.has(701) && committed.length === 0,
    'failed visible OFF retains the tracked id and keeps renderer preview ON');
  const secondOff = await rendererReceiptRuntime.settleMobileLayoutPreviewTransition(
    [701], false, tracked, request, (on) => committed.push(on),
  );
  expect(secondOff.applied && !tracked.has(701) && JSON.stringify(committed) === '[false]',
    'successful visible OFF retry deletes the tracked id and commits renderer preview OFF');

  const rejectionTracked = new Set([702]);
  const rejectionCommitted = [];
  const rejectionUnhandled = [];
  const onRendererUnhandled = (reason) => rejectionUnhandled.push(reason);
  process.on('unhandledRejection', onRendererUnhandled);
  const rejectedOff = await rendererReceiptRuntime.settleMobileLayoutPreviewTransition(
    [702], false, rejectionTracked, async () => { throw new Error('renderer IPC rejected'); },
    (on) => rejectionCommitted.push(on),
  );
  await Promise.resolve();
  process.off('unhandledRejection', onRendererUnhandled);
  expect(!rejectedOff.applied && rejectedOff.failure?.degraded === 'transport-unavailable'
    && rejectionTracked.has(702) && rejectionCommitted.length === 0 && rejectionUnhandled.length === 0,
  'rejected visible OFF settles truthfully without losing retry authority or emitting an unhandled rejection');
}

let headlessResizeRuntime = null;
try { headlessResizeRuntime = await loadHeadlessResizeRuntime(); } catch (error) {
  expect(false, 'extracted active headless resize coordinator loads', error instanceof Error ? error.message : String(error));
}
if (headlessResizeRuntime) {
  const resizeWc = new MockWebContents(801);
  const resizeOwner = new MockBrowserWindow(resizeWc, 913, 677);
  headlessResizeRuntime.applyPhoneViewToWebContents(resizeWc, true, 'hidden-window');
  const previewSlot = { tabs: [{ win: resizeOwner }], activeIndex: 0, mobileLayoutPreview: true };
  resizeOwner.failNextSetContentSize();
  const failedResize = headlessResizeRuntime.applyHeadlessPhoneViewResizeToSlot(previewSlot, 1111, 711);
  expect(!failedResize?.applied && failedResize?.layoutState === 'apply-failed'
    && failedResize?.degraded === 'layout-unavailable'
    && JSON.stringify(resizeOwner.contentSize) === '[402,874]'
    && resizeOwner.setSizeCalls.length === 0
    && JSON.stringify(headlessResizeRuntime.phoneViewLayoutStates.get(801)?.restoreContentSize) === '[1111,711]',
  'active resize failure retains 402x874, updates restore target, avoids outer-window fallback, and reports failure');
  const retriedResize = headlessResizeRuntime.applyHeadlessPhoneViewResizeToSlot(previewSlot, 1111, 711);
  expect(retriedResize?.applied && JSON.stringify(resizeOwner.contentSize) === '[402,874]'
    && resizeOwner.setSizeCalls.length === 0,
  'active resize retry succeeds while preview remains exactly 402x874');
  const resizeOff = headlessResizeRuntime.applyPhoneViewToWebContents(resizeWc, false, 'hidden-window');
  expect(resizeOff.applied && JSON.stringify(resizeOwner.contentSize) === '[1111,711]',
    'OFF after active resize retry restores the newest exact content-size target');

  const firstMultiWc = new MockWebContents(803);
  const secondMultiWc = new MockWebContents(804);
  const firstMultiOwner = new MockBrowserWindow(firstMultiWc, 913, 677);
  const secondMultiOwner = new MockBrowserWindow(secondMultiWc, 733, 599);
  headlessResizeRuntime.applyPhoneViewToWebContents(firstMultiWc, true, 'hidden-window');
  headlessResizeRuntime.applyPhoneViewToWebContents(secondMultiWc, true, 'hidden-window');
  const multiPreviewSlot = {
    tabs: [{ win: firstMultiOwner }, { win: secondMultiOwner }],
    activeIndex: 1,
    mobileLayoutPreview: true,
  };
  secondMultiOwner.failNextSetContentSize();
  const failedMultiResize = headlessResizeRuntime.applyHeadlessPhoneViewResizeToSlot(
    multiPreviewSlot, 1111, 711,
  );
  expect(!failedMultiResize?.applied && failedMultiResize?.completedTabs === 1
    && failedMultiResize?.pendingTabs === 1
    && JSON.stringify(firstMultiOwner.contentSize) === '[402,874]'
    && JSON.stringify(secondMultiOwner.contentSize) === '[402,874]'
    && firstMultiOwner.setSizeCalls.length === 0 && secondMultiOwner.setSizeCalls.length === 0,
  'multi-tab active resize reports one pending tab without corrupting the successful tab or using outer resize');
  const retriedMultiResize = headlessResizeRuntime.applyHeadlessPhoneViewResizeToSlot(
    multiPreviewSlot, 1111, 711,
  );
  const firstMultiOff = headlessResizeRuntime.applyPhoneViewToWebContents(firstMultiWc, false, 'hidden-window');
  const secondMultiOff = headlessResizeRuntime.applyPhoneViewToWebContents(secondMultiWc, false, 'hidden-window');
  expect(retriedMultiResize?.applied && retriedMultiResize?.completedTabs === 2
    && retriedMultiResize?.pendingTabs === 0 && firstMultiOff.applied && secondMultiOff.applied
    && JSON.stringify(firstMultiOwner.contentSize) === '[1111,711]'
    && JSON.stringify(secondMultiOwner.contentSize) === '[1111,711]',
  'multi-tab active resize retry closes every tab and OFF restores the newest exact pair');

  const ordinaryWc = new MockWebContents(802);
  const ordinaryOwner = new MockBrowserWindow(ordinaryWc, 913, 677);
  const ordinarySlot = { tabs: [{ win: ordinaryOwner }], activeIndex: 0, mobileLayoutPreview: false };
  const ordinaryResize = headlessResizeRuntime.applyHeadlessPhoneViewResizeToSlot(ordinarySlot, 1000, 700);
  expect(ordinaryResize === null && JSON.stringify(ordinaryOwner.setSizeCalls) === '[[1000,700]]',
    'ordinary non-preview resize still uses outer-window setSize');
}

const headlessToolStart = main.indexOf("if (name === 'browser_set_headless')");
const headlessToolSlice = headlessToolStart >= 0
  ? main.slice(headlessToolStart, headlessToolStart + 5000)
  : '';
expect(main.includes('mobileLayoutResizeReceipt?: PhoneViewApplyReceipt;')
  && main.includes('applyHeadlessPhoneViewResizeToSlot(existing, safeWidth, safeHeight)')
  && headlessToolSlice.includes('slot.mobileLayoutResizeReceipt')
  && /ok:\s*false/.test(headlessToolSlice),
'headless resize path preserves a failed preview receipt and cannot report ok:true');

const hiddenStructural = main.includes('mobileLayoutPreview?: boolean;')
  && main.includes('updateHiddenPhoneViewRestoreTarget')
  && main.includes("applyPhoneViewToWebContents(wc, true, 'hidden-window')")
  && main.includes('BrowserWindow.fromWebContents(wc)');
expect(hiddenStructural, 'hidden slot resize, navigation, new tabs, owner lookup, and destroy paths are wired');
expect(!main.includes('drainPhoneViewForQuit()')
  && !main.includes('phoneViewReleasePending')
  && !main.includes('phoneViewRawCommandPending')
  && !main.includes('phoneViewCdpHeld'),
  'phone-only lease, raw-promise, reconciliation, and quit-drain machinery is deleted');

                  
const regionDebuggerMutant = `${phoneRegion}\nvoid wc.debugger;`;
const regionDebuggerMutantParses = parseMutation('phone-debugger-mutant.ts', regionDebuggerMutant, ts.ScriptKind.TS);
expect(regionDebuggerMutantParses && phoneRegion.length > 0 && forbiddenPhoneAccess.test(regionDebuggerMutant),
  'mutation tooth rejects reintroduced phone debugger access');

const frameRoot = '<PhoneFrame active={phoneView}>\n              {renderOrderRef.current.map((uid) => renderUid(uid))}\n            </PhoneFrame>';
const remountMutants = [
  ['ternary', (root) => `phoneView ? (\n              ${root}\n            ) : null`],
  ['logical-and', (root) => `phoneView && (\n              ${root}\n            )`],
  ['optional-branch', (root) => `phoneView ? (\n              ${root}\n            ) : undefined`],
  ['alias-wrapper', (root) => `(() => {\n              const aliasedPhoneFrame = (\n                ${root}\n              );\n              return phoneView ? aliasedPhoneFrame : null;\n            })()`],
];
for (const [name, wrap] of remountMutants) {
  const mutant = pane.replace(frameRoot, wrap(frameRoot));
  const parses = parseMutation(`BrowserPane-${name}-remount-mutant.tsx`, mutant, ts.ScriptKind.TSX);
  expect(mutant !== pane && parses && !stableFrameContract(mutant),
    `mutation tooth rejects visible ${name} PhoneFrame remount`);
}

const borderedGuestMutant = frame.replace(
  "className={active ? 'relative overflow-hidden' : 'absolute inset-0 overflow-hidden'}",
  "className={active ? 'relative overflow-hidden border border-border' : 'absolute inset-0 overflow-hidden'}",
);
const borderedGuestMutantParses = parseMutation('PhoneFrame-bordered-guest-mutant.tsx', borderedGuestMutant, ts.ScriptKind.TSX);
expect(borderedGuestMutant !== frame && borderedGuestMutantParses && !exactGuestSurfaceContract(borderedGuestMutant),
  'mutation tooth rejects border or padding on the exact 402x874 guest surface');

const requestIdentityContract = async (candidateMain, tag) => {
  try {
    const candidateRuntime = await loadRequestIdentityRuntime(candidateMain, tag);
    if (!candidateRuntime) return false;
    const mobile = candidateRuntime.selectRequestIdentity('mobile', 'desktop-host-ua');
    const custom = candidateRuntime.selectRequestIdentity('custom-agent-ua', 'desktop-host-ua');
    const desktop = candidateRuntime.selectRequestIdentity('desktop', 'desktop-host-ua');
    return mobile.mobileUA === true && mobile.effUA === mobileUA
      && custom.mobileUA === false && custom.effUA === 'custom-agent-ua'
      && desktop.mobileUA === false && desktop.effUA === 'desktop-host-ua';
  } catch { return false; }
};
expect(await requestIdentityContract(main, 'request-identity-production'),
  'extracted request-header identity maps mobile, custom, and desktop modes truthfully');
const desktopHeaderMutant = main.replace(
  "const effUA = uaMode === 'mobile' ? mobileChromeUA() : (uaMode && uaMode !== 'desktop' ? uaMode : ua);",
  'const effUA = ua;',
);
const desktopHeaderMutantParses = parseMutation('main-desktop-header-mutant.ts', desktopHeaderMutant, ts.ScriptKind.TS);
let desktopHeaderMutantKilled = false;
if (desktopHeaderMutant !== main && desktopHeaderMutantParses) {
  desktopHeaderMutantKilled = !(await requestIdentityContract(desktopHeaderMutant, 'request-identity-desktop-mutant'));
}
expect(desktopHeaderMutantKilled,
  'mutation tooth rejects desktop header UA precedence');

const exactHiddenRestoreContract = async (candidateRegion, id, tag) => {
  try {
    const candidateRuntime = await loadRuntime(candidateRegion, slotRegion, tag);
    if (!candidateRuntime) return false;
    const wc = new MockWebContents(id);
    const owner = new MockBrowserWindow(wc, 913, 677);
    const on = candidateRuntime.applyPhoneViewToWebContents(wc, true, 'hidden-window');
    const off = candidateRuntime.applyPhoneViewToWebContents(wc, false, 'hidden-window');
    return on.applied && off.applied && JSON.stringify(owner.contentSize) === '[913,677]';
  } catch { return false; }
};
const wrongRestoreMainMutant = main.replace(
  'owner.setContentSize(restoreWidth, restoreHeight);',
  'owner.setContentSize(restoreWidth, restoreWidth);',
);
const wrongRestoreMutantParses = parseMutation('main-wrong-restore-mutant.ts', wrongRestoreMainMutant, ts.ScriptKind.TS);
const wrongRestoreMutant = between(wrongRestoreMainMutant, '// PHONE_LAYOUT_PREVIEW_START', '// PHONE_LAYOUT_PREVIEW_END');
let wrongRestoreMutantKilled = false;
if (wrongRestoreMainMutant !== main && wrongRestoreMutantParses) {
  wrongRestoreMutantKilled = !(await exactHiddenRestoreContract(wrongRestoreMutant, 6301, 'wrong-restore-pair'));
}
expect(wrongRestoreMutantKilled,
  'mutation tooth rejects wrong hidden restore pair');

const falseFidelityMutant = frame.replace(
  'Mobile layout preview: 402x874, mobile Chromium UA, mouse input, host DPR, no touch or device-DPR emulation',
  'Mobile layout preview: 402x874, mobile Chromium UA, mouse input, device DPR, real-phone touch emulation',
);
const falseFidelityMutantParses = parseMutation('PhoneFrame-false-fidelity-mutant.tsx', falseFidelityMutant, ts.ScriptKind.TSX);
expect(falseFidelityMutant !== frame && falseFidelityMutantParses
  && !visiblePhoneCopyTruthful(falseFidelityMutant),
  'mutation tooth rejects false visible touch and device-DPR fidelity claims through the production copy predicate');

const toolbarCommitContract = async (candidatePane, tag) => {
  const calls = [];
  globalThis.__apexToolbarPhoneView = false;
  globalThis.__apexToolbarApply = async (...args) => { calls.push(args); return true; };
  try {
    const candidateRuntime = await loadToolbarRuntime(candidatePane, tag);
    if (!candidateRuntime) return false;
    await candidateRuntime.togglePhoneView();
    return JSON.stringify(calls) === '[[true,true]]';
  } catch { return false; }
};
expect(await toolbarCommitContract(pane, 'toolbar-production'),
  'toolbar toggle executes the production callsite with commit=true');
const toolbarCommitMutants = [
  pane.replace('applyMobileLayoutPreview(!phoneView, true)', 'applyMobileLayoutPreview(!phoneView)'),
  pane.replace('applyMobileLayoutPreview(!phoneView, true)', 'applyMobileLayoutPreview(!phoneView, false)'),
];
for (let index = 0; index < toolbarCommitMutants.length; index += 1) {
  const mutant = toolbarCommitMutants[index];
  const parses = parseMutation(`BrowserPane-toolbar-commit-mutant-${index + 1}.tsx`, mutant, ts.ScriptKind.TSX);
  let killed = false;
  if (mutant !== pane && parses) killed = !(await toolbarCommitContract(mutant, `toolbar-commit-mutant-${index + 1}`));
  expect(killed, `mutation tooth kills toolbar commit mutant ${index + 1} through the extracted callsite`);
}

const headlessToolMappingContract = async (candidateMain, tag) => {
  try {
    const candidateRuntime = await loadHeadlessToolMappingRuntime(candidateMain, tag);
    if (!candidateRuntime) return false;
    const result = JSON.parse(candidateRuntime.mapHeadlessToolResult({
      width: 1111,
      height: 711,
      mobileLayoutResizeReceipt: {
        ok: false,
        applied: false,
        layoutState: 'apply-failed',
        degraded: 'layout-unavailable',
      },
    }));
    return result.ok === false && result.applied === false
      && result.layoutState === 'apply-failed' && result.width === 1111 && result.height === 711;
  } catch { return false; }
};
expect(await headlessToolMappingContract(main, 'headless-tool-production'),
  'actual headless tool mapping returns the retained resize failure');
const headlessFailureBranchMutant = main.replace(
  'if (slot.mobileLayoutResizeReceipt && !slot.mobileLayoutResizeReceipt.applied) {',
  'if (slot.mobileLayoutResizeReceipt && slot.mobileLayoutResizeReceipt.applied) {',
);
const headlessFailureBranchMutantParses = parseMutation(
  'main-headless-failure-branch-mutant.ts', headlessFailureBranchMutant, ts.ScriptKind.TS,
);
let headlessFailureBranchMutantKilled = false;
if (headlessFailureBranchMutant !== main && headlessFailureBranchMutantParses) {
  headlessFailureBranchMutantKilled = !(await headlessToolMappingContract(
    headlessFailureBranchMutant, 'headless-tool-failure-branch-mutant',
  ));
}
expect(headlessFailureBranchMutantKilled,
  'mutation tooth kills disabled headless resize failure mapping through actual tool output');

const transactionalRetryContract = async (candidateRuntime, id) => {
  if (!candidateRuntime) return false;
  const wc = new MockWebContents(id);
  const owner = new MockBrowserWindow(wc, 913, 677);
  candidateRuntime.applyPhoneViewToWebContents(wc, true, 'hidden-window');
  owner.failNextSetContentSize();
  const firstOff = candidateRuntime.applyPhoneViewToWebContents(wc, false, 'hidden-window');
  const retained = !firstOff.applied && firstOff.layoutState === 'restore-failed'
    && candidateRuntime.phoneViewLayoutStates.has(id);
  const secondOff = candidateRuntime.applyPhoneViewToWebContents(wc, false, 'hidden-window');
  return retained && secondOff.applied && JSON.stringify(owner.contentSize) === '[913,677]'
    && !candidateRuntime.phoneViewLayoutStates.has(id);
};
const deleteBeforeRestoreMutant = phoneRegion.replace(
  "  const state = phoneViewLayoutStates.get(id);\n  if (!state) return phoneViewReceipt(wc, false, target, 'already-off');",
  "  const state = phoneViewLayoutStates.get(id);\n  if (!state) return phoneViewReceipt(wc, false, target, 'already-off');\n  phoneViewLayoutStates.delete(id);",
);
const deleteBeforeRestoreMutantParses = parseMutation(
  'phone-delete-before-restore-mutant.ts', deleteBeforeRestoreMutant, ts.ScriptKind.TS,
);
let deleteMutantKilled = false;
if (deleteBeforeRestoreMutant !== phoneRegion && deleteBeforeRestoreMutantParses) {
  try {
    const mutantRuntime = await loadRuntime(deleteBeforeRestoreMutant, slotRegion, 'delete-before-restore');
    deleteMutantKilled = !(await transactionalRetryContract(mutantRuntime, 6001));
  } catch { deleteMutantKilled = false; }
}
expect(deleteMutantKilled, 'mutation tooth kills delete-before-restore through executable retry behavior');

const slotFlipBeforeAllMutant = slotRegion.replace(
  '    slot.mobileLayoutPreview = true;\n    const failed',
  '    slot.mobileLayoutPreview = false;\n    const failed',
);
const slotFlipBeforeAllMutantParses = parseMutation(
  'slot-flip-before-all-mutant.ts', slotFlipBeforeAllMutant, ts.ScriptKind.TS,
);
let slotFlipMutantKilled = false;
if (slotFlipBeforeAllMutant !== slotRegion && slotFlipBeforeAllMutantParses) {
  try {
    const mutantRuntime = await loadRuntime(phoneRegion, slotFlipBeforeAllMutant, 'slot-flip-before-all');
    const windows = [
      new MockBrowserWindow(new MockWebContents(6101), 801, 601),
      new MockBrowserWindow(new MockWebContents(6102), 913, 677),
    ];
    const candidateSlot = { tabs: windows.map((win) => ({ win })), activeIndex: 0, mobileLayoutPreview: false };
    mutantRuntime.applyHeadlessPhoneViewToSlot(candidateSlot, true);
    windows[1].failNextSetContentSize();
    const receipt = mutantRuntime.applyHeadlessPhoneViewToSlot(candidateSlot, false);
    slotFlipMutantKilled = !receipt.applied && candidateSlot.mobileLayoutPreview === false;
  } catch { slotFlipMutantKilled = false; }
}
expect(slotFlipMutantKilled, 'mutation tooth kills slot flip before every live tab restores');

const failedRendererTransitionContract = async (candidateRuntime) => {
  if (!candidateRuntime) return false;
  const tracked = new Set([6201]);
  const commits = [];
  const result = await candidateRuntime.settleMobileLayoutPreviewTransition(
    [6201], false, tracked,
    async () => ({ ok: false, applied: false, layoutState: 'restore-failed', degraded: 'user-agent-unavailable' }),
    (on) => commits.push(on),
  );
  return !result.applied && tracked.has(6201) && commits.length === 0;
};
const immediateDeleteMutant = rendererReceiptRegion.replace(
  'const receipt = await request(id, on);',
  'if (!on) trackedIds.delete(id);\n      const receipt = await request(id, on);',
);
const immediateDeleteMutantParses = parseMutation(
  'renderer-immediate-delete-mutant.ts', immediateDeleteMutant, ts.ScriptKind.TS,
);
let immediateDeleteMutantKilled = false;
if (immediateDeleteMutant !== rendererReceiptRegion && immediateDeleteMutantParses) {
  try {
    const mutantRuntime = await loadRendererReceiptRuntime(immediateDeleteMutant, 'renderer-immediate-delete');
    immediateDeleteMutantKilled = !(await failedRendererTransitionContract(mutantRuntime));
  } catch { immediateDeleteMutantKilled = false; }
}
expect(immediateDeleteMutantKilled,
  'mutation tooth kills immediate renderer id deletion before a failed OFF receipt settles');

const fireAndForgetMutant = rendererReceiptRegion.replace(
  'const receipt = await request(id, on);',
  "void request(id, on);\n      const receipt = phoneViewTransportFailureReceipt(id, on, 'request not awaited');",
);
const fireAndForgetMutantParses = parseMutation(
  'renderer-fire-and-forget-mutant.ts', fireAndForgetMutant, ts.ScriptKind.TS,
);
let fireAndForgetMutantKilled = false;
if (fireAndForgetMutant !== rendererReceiptRegion && fireAndForgetMutantParses) {
  try {
    const mutantRuntime = await loadRendererReceiptRuntime(fireAndForgetMutant, 'renderer-fire-and-forget');
    const tracked = new Set([6202]);
    const commits = [];
    const result = await mutantRuntime.settleMobileLayoutPreviewTransition(
      [6202], false, tracked,
      async () => ({ ok: true, applied: true, layoutState: 'renderer-requested' }),
      (on) => commits.push(on),
    );
    fireAndForgetMutantKilled = !result.applied || tracked.has(6202) || commits.length !== 1;
  } catch { fireAndForgetMutantKilled = false; }
}
expect(fireAndForgetMutantKilled,
  'mutation tooth kills fire-and-forget renderer receipt handling');

const booleanReceiptMutant = types.replace(
  'setPhoneView: (webContentsId: number, on: boolean) => Promise<BrowserPhoneViewReceipt>',
  'setPhoneView: (webContentsId: number, on: boolean) => Promise<{ ok: boolean }>',
);
const booleanReceiptMutantParses = parseMutation('types-boolean-receipt-mutant.ts', booleanReceiptMutant, ts.ScriptKind.TS);
expect(booleanReceiptMutant !== types && booleanReceiptMutantParses && !fullPhoneReceiptTypeContract(booleanReceiptMutant),
  'mutation tooth kills boolean-only renderer receipt narrowing');

const outerWindowFallbackMutant = phoneRegion.replace(
  'if (!receipt.applied) firstFailure ??= receipt;',
  'if (!receipt.applied) { tab.win.setSize(width, height); firstFailure ??= receipt; }',
);
const outerWindowFallbackMutantParses = parseMutation(
  'phone-outer-window-fallback-mutant.ts', outerWindowFallbackMutant, ts.ScriptKind.TS,
);
let outerWindowFallbackMutantKilled = false;
if (outerWindowFallbackMutant !== phoneRegion && outerWindowFallbackMutantParses) {
  try {
    const mutantRuntime = await loadHeadlessResizeRuntime(outerWindowFallbackMutant, 'outer-window-fallback');
    const wc = new MockWebContents(6203);
    const owner = new MockBrowserWindow(wc, 913, 677);
    mutantRuntime.applyPhoneViewToWebContents(wc, true, 'hidden-window');
    owner.failNextSetContentSize();
    const receipt = mutantRuntime.applyHeadlessPhoneViewResizeToSlot(
      { tabs: [{ win: owner }], activeIndex: 0, mobileLayoutPreview: true }, 1111, 711,
    );
    outerWindowFallbackMutantKilled = !receipt.applied && owner.setSizeCalls.length > 0;
  } catch { outerWindowFallbackMutantKilled = false; }
}
expect(outerWindowFallbackMutantKilled,
  'mutation tooth kills outer-window setSize fallback after preview reassert failure');

delete globalThis.__apexPhonePreviewBrowserWindow;
delete globalThis.__apexPhonePreviewTabUA;
if (failures) {
  console.error(`check:runtime-crash-resilience FAILED (${failures} of ${checks} checks; ${schedules} lifecycle schedules)`);
  process.exit(1);
}
console.log(`check:runtime-crash-resilience passed (${checks} checks; ${schedules} lifecycle schedules)`);
