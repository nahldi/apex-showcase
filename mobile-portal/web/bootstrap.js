                                                                               
                                           
(function applySavedTheme() {
  try {
    var root = document.documentElement;
    var themeBars = { 'command-deck': '#0A0A0B', aether: '#F4EFE9' };
    var themeSchemes = { 'command-deck': 'dark', aether: 'light' };
    var theme = 'command-deck';
    try {
      var saved = localStorage.getItem('apex.theme');
      if (saved && Object.prototype.hasOwnProperty.call(themeBars, saved)) theme = saved;
    } catch {}
    root.setAttribute('data-accent', 'clay');
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = themeSchemes[theme] || 'dark';
    var bar = themeBars[theme] || '#0A0A0B';
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var index = 0; index < metas.length; index += 1) metas[index].setAttribute('content', bar);
    var scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', themeSchemes[theme] || 'dark');
  } catch {}
})();

(function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || /[?&]mock=1\b/.test(location.search)) return;
  window.__apexBusy = function () { return false; };
  window.__apexReloadPending = false;
  var refreshing = false;
  var reloadRetryTimer = null;

  function isBusy() {
    try {
      var value = window.__apexBusy;
      return typeof value === 'function' ? !!value() : !!value;
    } catch {
      return false;
    }
  }

  function scheduleReloadRetry() {
    if (refreshing || !window.__apexReloadPending || reloadRetryTimer != null) return;
    reloadRetryTimer = setTimeout(function () {
      reloadRetryTimer = null;
      if (refreshing || !window.__apexReloadPending) return;
      reloadWhenSafe();
      if (!refreshing && window.__apexReloadPending) scheduleReloadRetry();
    }, 1000);
  }

  function reloadWhenSafe() {
    if (refreshing) return;
    if (isBusy()) {
      window.__apexReloadPending = true;
      scheduleReloadRetry();
      return;
    }
    refreshing = true;
    if (reloadRetryTimer != null) {
      clearTimeout(reloadRetryTimer);
      reloadRetryTimer = null;
    }
    window.__apexReloadPending = false;
    location.reload();
  }

  window.__apexTryReload = function () {
    if (!window.__apexReloadPending) return;
    if (!isBusy()) reloadWhenSafe();
    else scheduleReloadRetry();
  };

  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (registration) {
    try { registration.update(); } catch {}
    setInterval(function () { try { registration.update(); } catch {} }, 5 * 60 * 1000);
    if (registration.waiting) {
      try { registration.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch {}
    }
    registration.addEventListener('updatefound', function () {
      var next = registration.installing;
      if (!next) return;
      next.addEventListener('statechange', function () {
        if (next.state === 'installed' && navigator.serviceWorker.controller) {
          try { next.postMessage({ type: 'SKIP_WAITING' }); } catch {}
        }
      });
    });
  }).catch(function () {});

  navigator.serviceWorker.addEventListener('controllerchange', reloadWhenSafe);
  window.addEventListener('online', function () {
    try { window.__apexTryReload(); } catch {}
    try {
      navigator.serviceWorker.getRegistration().then(function (registration) {
        if (registration) registration.update();
      });
    } catch {}
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    try { window.__apexTryReload(); } catch {}
    try {
      navigator.serviceWorker.getRegistration().then(function (registration) {
        if (registration) registration.update();
      });
    } catch {}
  });
  window.addEventListener('pageshow', function () {
    try { window.__apexTryReload(); } catch {}
  });
})();
