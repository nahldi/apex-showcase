                                                                          
                                                                             
                                                                            
  
                                                                               
                                                                             
                                                              
                                                                              
                                                                    
  
                                              
import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PRELOAD = path.join(here, '..', 'electron', 'browserStealthPreload.cjs');
const URL = 'https://example.com/';
const FORBIDDEN_PRELOAD_TOKENS = [
  'isUserVerifyingPlatformAuthenticatorAvailable',
  'isConditionalMediationAvailable',
  'getClientCapabilities',
  'CredentialsContainer',
  'NotAllowedError',
  'options.publicKey',
];

const pageProbe = `(async () => {
  const functionFingerprint = (fn) => {
    if (typeof fn !== 'function') return { present: false };
    return {
      present: true,
      name: fn.name,
      length: fn.length,
      source: Function.prototype.toString.call(fn),
      hasPrototype: Object.prototype.hasOwnProperty.call(fn, 'prototype'),
      ownKeys: Reflect.ownKeys(fn).map(String).sort(),
    };
  };
  const propertyFingerprint = (owner, key) => {
    if (!owner) return { present: false };
    const descriptor = Object.getOwnPropertyDescriptor(owner, key);
    if (!descriptor) return { present: false };
    return {
      present: true,
      configurable: descriptor.configurable,
      enumerable: descriptor.enumerable,
      writable: descriptor.writable,
      value: functionFingerprint(descriptor.value),
    };
  };
  const PKC = globalThis.PublicKeyCredential;
  const CC = globalThis.CredentialsContainer;
  const fingerprints = {
    uvpaa: propertyFingerprint(PKC, 'isUserVerifyingPlatformAuthenticatorAvailable'),
    conditional: propertyFingerprint(PKC, 'isConditionalMediationAvailable'),
    capabilities: propertyFingerprint(PKC, 'getClientCapabilities'),
    get: propertyFingerprint(CC && CC.prototype, 'get'),
    create: propertyFingerprint(CC && CC.prototype, 'create'),
  };
  const passive = {};
  for (const key of [
    'isUserVerifyingPlatformAuthenticatorAvailable',
    'isConditionalMediationAvailable',
    'getClientCapabilities',
  ]) {
    try {
      passive[key] = typeof PKC?.[key] === 'function'
        ? await PKC[key]()
        : 'unavailable';
    } catch (error) {
      passive[key] = 'throw:' + (error?.name || 'Error');
    }
  }
  return {
    secure: globalThis.isSecureContext,
    hasPublicKeyCredential: typeof PKC === 'function',
    hasCredentialsContainer: typeof CC === 'function',
    fingerprints,
    passive,
  };
})()`;

function makeWindow(preload) {
  return new BrowserWindow({
    show: false,
    webPreferences: {
      ...(preload ? { preload } : {}),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
}

async function loadAndProbe(win) {
  await win.loadURL(URL);
  await new Promise((resolve) => setTimeout(resolve, 400));
  return win.webContents.executeJavaScript(pageProbe, true);
}

async function run() {
  const source = fs.readFileSync(PRELOAD, 'utf8');
  const sourceViolations = FORBIDDEN_PRELOAD_TOKENS.filter((token) => source.includes(token));
  const controlWindow = makeWindow();
  const preloadWindow = makeWindow(PRELOAD);
  try {
    const control = await loadAndProbe(controlWindow);
    const withPreload = await loadAndProbe(preloadWindow);
    const changedMethods = Object.keys(control.fingerprints).filter(
      (key) => JSON.stringify(control.fingerprints[key]) !== JSON.stringify(withPreload.fingerprints[key]),
    );
    const pass = sourceViolations.length === 0
      && control.secure === true
      && withPreload.secure === true
      && withPreload.hasPublicKeyCredential === true
      && withPreload.hasCredentialsContainer === true
      && withPreload.fingerprints.get.present === true
      && withPreload.fingerprints.create.present === true
      && changedMethods.length === 0;

    console.log(JSON.stringify({
      origin: URL,
      ceremonyInvoked: false,
      sourceViolations,
      changedMethods,
      passiveNativeValues: withPreload.passive,
      fingerprints: withPreload.fingerprints,
    }, null, 2));
    console.log(pass ? 'WEBAUTHN NATIVE PRELOAD PASS' : 'WEBAUTHN NATIVE PRELOAD FAIL');
    return pass ? 0 : 1;
  } finally {
    if (!controlWindow.isDestroyed()) controlWindow.destroy();
    if (!preloadWindow.isDestroyed()) preloadWindow.destroy();
  }
}

app.whenReady()
  .then(run)
  .then((code) => app.exit(code))
  .catch((error) => {
    console.error('WEBAUTHN NATIVE PRELOAD ERROR', error);
    app.exit(9);
  });
