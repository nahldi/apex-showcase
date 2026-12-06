'use strict';

const { contextBridge, webFrame } = require('electron');

const BACKGROUND_BROWSER_ARG = '--apex-background-browser';
const BACKGROUND_BROWSER_PAGE_STATE_SOURCE = String.raw`(() => {
  if (globalThis.__apexBackgroundBrowserPageStateInstalled) return;
  try {
    Object.defineProperty(globalThis, '__apexBackgroundBrowserPageStateInstalled', {
      value: true,
      configurable: false,
    });
  } catch {}

  function forceDocumentGetter(proto, key, getter) {
    try {
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (!descriptor || descriptor.configurable) {
        Object.defineProperty(proto, key, { get: getter, configurable: true });
      }
    } catch {}
    try {
      Object.defineProperty(document, key, { get: getter, configurable: true });
    } catch {}
  }

  forceDocumentGetter(Document.prototype, 'visibilityState', () => 'visible');
  forceDocumentGetter(Document.prototype, 'hidden', () => false);

  const alwaysFocused = () => true;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, 'hasFocus');
    if (!descriptor || descriptor.configurable || descriptor.writable) {
      Object.defineProperty(Document.prototype, 'hasFocus', {
        value: alwaysFocused,
        configurable: true,
        writable: true,
      });
    }
  } catch {}
  try {
    Object.defineProperty(document, 'hasFocus', {
      value: alwaysFocused,
      configurable: true,
      writable: true,
    });
  } catch {}

  const stopVisibilityEvent = (event) => {
    try {
      event.stopImmediatePropagation();
      event.stopPropagation();
    } catch {}
  };
  for (const type of ['visibilitychange', 'webkitvisibilitychange']) {
    try { globalThis.addEventListener(type, stopVisibilityEvent, true); } catch {}
    try { document.addEventListener(type, stopVisibilityEvent, true); } catch {}
  }
  const stopWindowBlur = (event) => {
    if (event.target === globalThis) {
      try {
        event.stopImmediatePropagation();
        event.stopPropagation();
      } catch {}
    }
  };
  try { globalThis.addEventListener('blur', stopWindowBlur, true); } catch {}
})();`;

const stealthSource = String.raw`(() => {
  if (globalThis.__cabBrowserStealthInstalled) return;
  Object.defineProperty(globalThis, '__cabBrowserStealthInstalled', { value: true });

  const chromeFullVersion = '${process.versions.chrome || '136.0.7103.113'}';
  const chromeMajor = (chromeFullVersion.match(/^(\d+)/) || [,'136'])[1];
  const brands = Object.freeze([
    Object.freeze({ brand: 'Chromium', version: chromeMajor }),
    Object.freeze({ brand: 'Google Chrome', version: chromeMajor }),
    Object.freeze({ brand: 'Not.A/Brand', version: '24' }),
  ]);
  const fullVersionList = Object.freeze([
    Object.freeze({ brand: 'Chromium', version: chromeFullVersion }),
    Object.freeze({ brand: 'Google Chrome', version: chromeFullVersion }),
    Object.freeze({ brand: 'Not.A/Brand', version: '24.0.0.0' }),
  ]);

  const fnToString = new WeakMap();
  const nativeToString = Function.prototype.toString;
  function markNative(fn, name) {
    try { fnToString.set(fn, 'function ' + name + '() { [native code] }'); } catch {}
    return fn;
  }
  try {
    Function.prototype.toString = new Proxy(nativeToString, {
      apply(target, thisArg, args) {
        if (fnToString.has(thisArg)) return fnToString.get(thisArg);
        return Reflect.apply(target, thisArg, args);
      },
    });
    fnToString.set(Function.prototype.toString, 'function toString() { [native code] }');
  } catch {}

  function defineGetter(proto, key, getter) {
    try {
      Object.defineProperty(proto, key, { get: markNative(getter, 'get ' + key), configurable: true });
    } catch {}
  }

  function mobileIdentityFromEffectiveUA(effectiveUA) {
    const ua = String(effectiveUA || '');
    const mobile = /\bMobile\b|\bAndroid\b|\biPhone\b|\biPad\b/i.test(ua);
    const platform = /\bAndroid\b/i.test(ua)
      ? 'Android'
      : /\biPhone\b|\biPad\b/i.test(ua)
        ? 'iOS'
        : /\bMacintosh\b|\bMac OS X\b/i.test(ua)
          ? 'macOS'
          : /\bLinux\b/i.test(ua)
            ? 'Linux'
            : 'Windows';
    return { mobile, platform };
  }

  const navProto = Navigator.prototype;
  if (navigator.webdriver === true) defineGetter(navProto, 'webdriver', () => undefined);
  defineGetter(navProto, 'languages', () => Object.freeze(['en-US', 'en']));
  defineGetter(navProto, 'language', () => 'en-US');
  defineGetter(navProto, 'vendor', () => 'Google Inc.');
  defineGetter(navProto, 'platform', () => {
    const identity = mobileIdentityFromEffectiveUA(navigator.userAgent);
    return identity.platform === 'Android' ? 'Linux armv81' : identity.platform === 'macOS' ? 'MacIntel' : 'Win32';
  });
  defineGetter(navProto, 'pdfViewerEnabled', () => true);
  if (!navigator.hardwareConcurrency || navigator.hardwareConcurrency < 4) defineGetter(navProto, 'hardwareConcurrency', () => 8);
  if (!navigator.deviceMemory) defineGetter(navProto, 'deviceMemory', () => 8);

  const nativeUAData = navigator.userAgentData;
  if (nativeUAData) {
    const nativeGetHighEntropyValues = nativeUAData.getHighEntropyValues
      ? nativeUAData.getHighEntropyValues.bind(nativeUAData)
      : null;
    const patchedUAData = {
      brands,
      get mobile() { return mobileIdentityFromEffectiveUA(navigator.userAgent).mobile; },
      get platform() { return mobileIdentityFromEffectiveUA(navigator.userAgent).platform; },
      getHighEntropyValues: markNative(async (hints = []) => {
        const identity = mobileIdentityFromEffectiveUA(navigator.userAgent);
        let native = {};
        if (nativeGetHighEntropyValues) {
          try { native = await nativeGetHighEntropyValues(hints); } catch {}
        }
        return {
          ...native,
          brands,
          mobile: identity.mobile,
          platform: identity.platform,
          architecture: identity.mobile ? '' : (native.architecture || 'x86'),
          bitness: identity.mobile ? '' : (native.bitness || '64'),
          model: identity.mobile ? 'Pixel 8' : '',
          platformVersion: identity.mobile ? '14.0.0' : (native.platformVersion || '10.0.0'),
          fullVersionList,
          wow64: typeof native.wow64 === 'boolean' ? native.wow64 : false,
        };
      }, 'getHighEntropyValues'),
      toJSON: markNative(() => {
        const identity = mobileIdentityFromEffectiveUA(navigator.userAgent);
        return { brands, mobile: identity.mobile, platform: identity.platform };
      }, 'toJSON'),
    };
    try { Object.setPrototypeOf(patchedUAData, Object.getPrototypeOf(nativeUAData)); } catch {}
    defineGetter(navProto, 'userAgentData', () => patchedUAData);
  }

  function makeMimeType(type, suffixes, description, enabledPlugin) {
    const mt = {};
    Object.defineProperties(mt, {
      type: { value: type, enumerable: true },
      suffixes: { value: suffixes, enumerable: true },
      description: { value: description, enumerable: true },
      enabledPlugin: { get: () => enabledPlugin, enumerable: true },
      [Symbol.toStringTag]: { value: 'MimeType' },
    });
    return mt;
  }
  function makePlugin(name, filename, description) {
    const plugin = {};
    Object.defineProperties(plugin, {
      name: { value: name, enumerable: true },
      filename: { value: filename, enumerable: true },
      description: { value: description, enumerable: true },
      length: { value: 2 },
      item: { value: markNative((i) => plugin[i] || null, 'item') },
      namedItem: { value: markNative((n) => plugin[n] || null, 'namedItem') },
      [Symbol.toStringTag]: { value: 'Plugin' },
    });
    return plugin;
  }
  function makeArrayLike(items, tag) {
    const arr = {};
    items.forEach((item, i) => {
      Object.defineProperty(arr, i, { value: item, enumerable: false });
      if (item.name) Object.defineProperty(arr, item.name, { value: item, enumerable: false });
      if (item.type) Object.defineProperty(arr, item.type, { value: item, enumerable: false });
    });
    Object.defineProperties(arr, {
      length: { get: () => items.length },
      item: { value: markNative((i) => items[i] || null, 'item') },
      namedItem: { value: markNative((n) => items.find((x) => x.name === n || x.type === n) || null, 'namedItem') },
      refresh: { value: markNative(() => undefined, 'refresh') },
      [Symbol.iterator]: { value: markNative(function* () { yield* items; }, 'values') },
      [Symbol.toStringTag]: { value: tag },
    });
    return arr;
  }
  if (!navigator.plugins || navigator.plugins.length === 0) {
    const pluginNames = ['PDF Viewer', 'Chrome PDF Viewer', 'Chromium PDF Viewer', 'Microsoft Edge PDF Viewer', 'WebKit built-in PDF'];
    const plugins = pluginNames.map((name) => makePlugin(name, 'internal-pdf-viewer', 'Portable Document Format'));
    const mimeTypes = [
      makeMimeType('application/pdf', 'pdf', 'Portable Document Format', plugins[0]),
      makeMimeType('text/pdf', 'pdf', 'Portable Document Format', plugins[0]),
    ];
    for (const p of plugins) {
      Object.defineProperty(p, 0, { value: mimeTypes[0], enumerable: false });
      Object.defineProperty(p, 1, { value: mimeTypes[1], enumerable: false });
      Object.defineProperty(p, 'application/pdf', { value: mimeTypes[0], enumerable: false });
      Object.defineProperty(p, 'text/pdf', { value: mimeTypes[1], enumerable: false });
    }
    const pluginArray = makeArrayLike(plugins, 'PluginArray');
    const mimeTypeArray = makeArrayLike(mimeTypes, 'MimeTypeArray');
    defineGetter(navProto, 'plugins', () => pluginArray);
    defineGetter(navProto, 'mimeTypes', () => mimeTypeArray);
  }

  if (!globalThis.chrome) {
    Object.defineProperty(globalThis, 'chrome', { value: {}, writable: true, configurable: false });
  }
  const chromeObj = globalThis.chrome;
  if (!chromeObj.runtime) {
    const runtime = {};
    const badInvocation = (name) => markNative(() => {
      throw new TypeError('Error in invocation of runtime.' + name + '(): No matching signature.');
    }, name);
    Object.defineProperties(runtime, {
      id: { value: undefined },
      PlatformOs: { value: Object.freeze({ MAC: 'mac', WIN: 'win', ANDROID: 'android', CROS: 'cros', LINUX: 'linux', OPENBSD: 'openbsd' }) },
      PlatformArch: { value: Object.freeze({ ARM: 'arm', ARM64: 'arm64', X86_32: 'x86-32', X86_64: 'x86-64' }) },
      PlatformNaclArch: { value: Object.freeze({ ARM: 'arm', X86_32: 'x86-32', X86_64: 'x86-64' }) },
      RequestUpdateCheckStatus: { value: Object.freeze({ THROTTLED: 'throttled', NO_UPDATE: 'no_update', UPDATE_AVAILABLE: 'update_available' }) },
      OnInstalledReason: { value: Object.freeze({ INSTALL: 'install', UPDATE: 'update', CHROME_UPDATE: 'chrome_update', SHARED_MODULE_UPDATE: 'shared_module_update' }) },
      OnRestartRequiredReason: { value: Object.freeze({ APP_UPDATE: 'app_update', OS_UPDATE: 'os_update', PERIODIC: 'periodic' }) },
      connect: { value: badInvocation('connect') },
      sendMessage: { value: badInvocation('sendMessage') },
    });
    Object.defineProperty(chromeObj, 'runtime', { value: runtime, configurable: true });
  }
  if (!chromeObj.csi) {
    Object.defineProperty(chromeObj, 'csi', { value: markNative(() => ({ startE: Date.now(), onloadT: 0, pageT: 0, tran: 15 }), 'csi') });
  }
  if (!chromeObj.loadTimes) {
    Object.defineProperty(chromeObj, 'loadTimes', { value: markNative(() => ({
      requestTime: performance.timeOrigin / 1000,
      startLoadTime: performance.timeOrigin / 1000,
      commitLoadTime: performance.timeOrigin / 1000,
      finishDocumentLoadTime: (performance.timeOrigin + performance.now()) / 1000,
      finishLoadTime: (performance.timeOrigin + performance.now()) / 1000,
      firstPaintTime: 0,
      firstPaintAfterLoadTime: 0,
      navigationType: 'Other',
      wasFetchedViaSpdy: true,
      wasNpnNegotiated: true,
      npnNegotiatedProtocol: 'h2',
      wasAlternateProtocolAvailable: false,
      connectionInfo: 'h2',
    }), 'loadTimes') });
  }

  if (navigator.permissions && navigator.permissions.query) {
    const nativeQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = markNative((descriptor) => {
      if (descriptor && descriptor.name === 'notifications') {
        const state = Notification.permission === 'default' ? 'prompt' : Notification.permission;
        return nativeQuery(descriptor).then((status) => {
          try { Object.defineProperty(status, 'state', { get: () => state, configurable: true }); } catch {}
          return status;
        }).catch(() => Promise.resolve({ state, onchange: null }));
      }
      return nativeQuery(descriptor);
    }, 'query');
  }

  // --- Discord: keep the session logged in across reloads/navigations --------
  // Discord stashes its auth token in localStorage['token'] but DELETES it on
  // boot (holding it only in memory) and only writes it back on beforeunload.
  // Any programmatic reload/navigation that doesn't cleanly fire beforeunload
  // therefore loses the token, and the NEXT load finds an empty key and shows
  // the login screen — the "logged out after every action" symptom. We (a) keep
  // a shadow copy of every token write and (b) refuse to let Discord strip the
  // token from localStorage, and (c) restore it from the shadow at document_start
  // if it's somehow missing (covers delete localStorage.token too) — all BEFORE
  // Discord's own scripts run. Strictly scoped to Discord origins so no other
  // site's storage semantics change. Logout still works: Discord invalidates the
  // token server-side, so a lingering client copy just bounces to login on use.
  try {
    const host = location.hostname || '';
    if (/(^|\.)discord(app)?\.com$/i.test(host)) {
      const ls = window.localStorage;
      if (ls) {
        const SHADOW = '__cab_discord_token';   // last known-good token
        const TOMB = '__cab_discord_logout';    // set when the user explicitly logged out
        const realGet = ls.getItem.bind(ls);
        const realSet = ls.setItem.bind(ls);
        const realRemove = ls.removeItem.bind(ls);
        const realClear = ls.clear.bind(ls);
        const tombed = () => { try { return realGet(TOMB) != null; } catch { return false; } };
        // On an explicit logout we forget the token + shadow and set a tombstone,
        // so a DEAD session is never resurrected (logout + account-switch keep
        // working — the regression a naive "never delete token" would cause).
        const markLogout = () => { try { realRemove('token'); realRemove(SHADOW); realSet(TOMB, '1'); } catch {} };
        // (restore) at document_start, bring the token back from the shadow after a
        // programmatic reload that dropped it — UNLESS we're tombstoned (logged out).
        try { if (!tombed() && realGet('token') == null) { const s = realGet(SHADOW); if (s != null) realSet('token', s); } } catch {}
        // (mirror + un-tombstone) every real token write = a live/new login
        ls.setItem = markNative(function (k, v) {
          if (k === 'token') { try { realSet(SHADOW, v); realRemove(TOMB); } catch {} }
          return realSet(k, v);
        }, 'setItem');
        // (keep) refuse to let Discord strip its own token during a LIVE session,
        // but allow deletion once tombstoned so logout/switch actually clear it.
        ls.removeItem = markNative(function (k) {
          if (k === 'token' && !tombed()) return;
          return realRemove(k);
        }, 'removeItem');
        // (preserve across clear) keep token+shadow through a clear() in a live
        // session; if tombstoned, let the clear wipe it and keep the tombstone.
        ls.clear = markNative(function () {
          const tomb = tombed();
          let t = null; if (!tomb) { try { t = realGet('token'); } catch {} }
          realClear();
          try {
            if (tomb) realSet(TOMB, '1');
            else if (t != null) { realSet('token', t); realSet(SHADOW, t); }
          } catch {}
        }, 'clear');
        // Detect an explicit Discord logout (POST .../auth/logout) on fetch + XHR
        // so the tombstone is set and we stop resurrecting the dead token.
        try {
          const of = window.fetch;
          if (typeof of === 'function') {
            window.fetch = markNative(function (input, init) {
              try {
                const url = typeof input === 'string' ? input : (input && input.url) || '';
                const method = String((init && init.method) || (input && input.method) || 'GET');
                if (/\/auth\/logout/i.test(url) && /post/i.test(method)) markLogout();
              } catch {}
              return of.apply(this, arguments);
            }, 'fetch');
          }
        } catch {}
        try {
          const XP = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
          const xo = XP && XP.open;
          if (typeof xo === 'function') {
            XP.open = markNative(function (method, url) {
              try { if (/post/i.test(String(method)) && /\/auth\/logout/i.test(String(url))) markLogout(); } catch {}
              return xo.apply(this, arguments);
            }, 'open');
          }
        } catch {}
      }
    }
  } catch {}

  const GL1 = globalThis.WebGLRenderingContext;
  const GL2 = globalThis.WebGL2RenderingContext;
  const getParameter = GL1 && GL1.prototype.getParameter;
  const getParameter2 = GL2 && GL2.prototype.getParameter;
  function patchWebGL(proto, native) {
    if (!proto || !native) return;
    proto.getParameter = markNative(function(parameter) {
      const dbg = this.getExtension && this.getExtension('WEBGL_debug_renderer_info');
      if (dbg && parameter === dbg.UNMASKED_VENDOR_WEBGL) {
        const current = native.call(this, parameter);
        if (/swiftshader|google/i.test(String(current))) return 'Google Inc. (Intel)';
      }
      if (dbg && parameter === dbg.UNMASKED_RENDERER_WEBGL) {
        const current = native.call(this, parameter);
        if (/swiftshader|llvmpipe|software/i.test(String(current))) {
          return 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)';
        }
      }
      return native.call(this, parameter);
    }, 'getParameter');
  }
  patchWebGL(GL1 && GL1.prototype, getParameter);
  patchWebGL(GL2 && GL2.prototype, getParameter2);
})();`;

const source = process.argv.includes(BACKGROUND_BROWSER_ARG)
  ? BACKGROUND_BROWSER_PAGE_STATE_SOURCE + '\n' + stealthSource
  : stealthSource;

try {
  if (contextBridge && typeof contextBridge.executeInMainWorld === 'function') {
    contextBridge.executeInMainWorld({ func: (code) => (0, eval)(code), args: [source] });
  } else if (webFrame && typeof webFrame.executeJavaScript === 'function') {
    webFrame.executeJavaScript(source);
  }
} catch {
  try { webFrame.executeJavaScript(source); } catch {}
}
