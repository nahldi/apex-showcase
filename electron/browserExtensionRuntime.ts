export const EXTENSION_RUNTIME_SCHEMA_VERSION = 'extension_runtime_v1' as const;
export const EXTENSION_RUNTIME_STATES = [
  'downloaded',
  'verified',
  'staged',
  'starting',
  'ready',
  'partial',
  'unsupported',
  'failed',
] as const;

export type ExtensionRuntimeState = (typeof EXTENSION_RUNTIME_STATES)[number];
export type ExtensionCompatibility = 'supported' | 'partial' | 'unsupported';

export interface ExtensionCapabilityAssessment {
  compatibility: ExtensionCompatibility;
  requestedApis: string[];
  unsupportedApis: string[];
  unknownApis: string[];
  reasons: string[];
}

export interface ExtensionReadinessProof {
  ready: boolean;
  reason?: string;
}

export interface ExtensionRuntimeResult {
  state: 'ready' | 'partial' | 'unsupported' | 'failed';
  reasons: string[];
}

export interface ExtensionMetadata {
  id: string;
  name: string;
  version?: string;
}

type ExtensionListener = (event: unknown, extension: ExtensionMetadata) => void;

interface ExtensionLoaderSurface {
  on(event: 'extension-ready', listener: ExtensionListener): unknown;
  removeListener(event: 'extension-ready', listener: ExtensionListener): unknown;
  loadExtension(dir: string, options: { allowFileAccess: false }): Promise<ExtensionMetadata>;
}

interface ExtensionSessionLike extends Partial<ExtensionLoaderSurface> {
  extensions?: ExtensionLoaderSurface;
}

const SUPPORTED_PERMISSION_APIS = new Map<string, string>([
  ['management', 'chrome.management'],
  ['scripting', 'chrome.scripting'],
  ['storage', 'chrome.storage'],
  ['tabs', 'chrome.tabs'],
  ['webRequest', 'chrome.webRequest'],
  ['webRequestBlocking', 'chrome.webRequest'],
]);

const PARTIAL_PERMISSION_APIS = new Map<string, { api: string; reason: string }>([
  ['identity', {
    api: 'chrome.identity',
    reason: 'chrome.identity is not implemented by Electron; Apex compatibility stubs do not authenticate',
  }],
  ['cookies', {
    api: 'chrome.cookies',
    reason: 'chrome.cookies is provisional in Electron and is not readiness-probed by Apex',
  }],
]);

const UNSUPPORTED_PERMISSION_APIS = new Map<string, { api: string; reason: string }>([
  ['proxy', {
    api: 'chrome.proxy',
    reason: 'chrome.proxy is unavailable in Electron; use Apex Browser route instead',
  }],
  ['vpnProvider', {
    api: 'chrome.vpnProvider',
    reason: 'chrome.vpnProvider is ChromeOS-only and unavailable in Apex on Windows',
  }],
  ['nativeMessaging', {
    api: 'chrome.nativeMessaging',
    reason: 'chrome.nativeMessaging has no Apex host adapter',
  }],
]);

const NON_API_PERMISSIONS = new Set([
  'activeTab',
  'alarms',
  'clipboardRead',
  'clipboardWrite',
  'contextMenus',
  'notifications',
  'unlimitedStorage',
]);

function manifestPermissions(manifest: Record<string, unknown>): string[] {
  const raw = [
    ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
    ...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : []),
  ];
  return raw
    .filter((value): value is string => typeof value === 'string')
    .filter((value) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(value))
    .map((value) => value.trim())
    .filter(Boolean);
}

export function assessExtensionManifestCapabilities(
  manifest: Record<string, unknown>,
): ExtensionCapabilityAssessment {
  const requested = new Set<string>();
  const unsupported = new Set<string>();
  const unknown = new Set<string>();
  const reasons = new Set<string>();

  for (const permission of manifestPermissions(manifest)) {
    const denied = UNSUPPORTED_PERMISSION_APIS.get(permission);
    if (denied) {
      requested.add(denied.api);
      unsupported.add(denied.api);
      reasons.add(denied.reason);
      continue;
    }
    const partial = PARTIAL_PERMISSION_APIS.get(permission);
    if (partial) {
      requested.add(partial.api);
      unknown.add(partial.api);
      reasons.add(partial.reason);
      continue;
    }
    const supported = SUPPORTED_PERMISSION_APIS.get(permission);
    if (supported) {
      requested.add(supported);
      continue;
    }
    if (NON_API_PERMISSIONS.has(permission)) {
      requested.add(`permission.${permission}`);
      unknown.add(`permission.${permission}`);
      reasons.add(`${permission} is not covered by the current Apex capability probe`);
      continue;
    }
    const api = `chrome.${permission}`;
    requested.add(api);
    unknown.add(api);
    reasons.add(`${api} is not listed in Electron's supported extension APIs`);
  }

  const compatibility: ExtensionCompatibility = unsupported.size > 0
    ? 'unsupported'
    : unknown.size > 0
      ? 'partial'
      : 'supported';

  return {
    compatibility,
    requestedApis: [...requested].sort(),
    unsupportedApis: [...unsupported].sort(),
    unknownApis: [...unknown].sort(),
    reasons: [...reasons].sort(),
  };
}

export function canonicalExtensionInstallKey(input: {
  extensionId: string;
  version: string;
  payloadDigest: string;
}): string {
  const extensionId = String(input.extensionId || '').toLowerCase();
  const version = String(input.version || '');
  const payloadDigest = String(input.payloadDigest || '').toLowerCase();
  if (!/^[a-p]{32}$/.test(extensionId)) throw new Error('invalid extension id');
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$/.test(version) || version.includes('..')) {
    throw new Error('invalid extension version');
  }
  if (!/^[a-f0-9]{64}$/.test(payloadDigest)) throw new Error('invalid extension payload digest');
  return `${extensionId}--${version}--${payloadDigest.slice(0, 24)}`;
}

export async function loadExtensionWithReadiness(
  session: ExtensionSessionLike,
  dir: string,
  options: { timeoutMs: number },
): Promise<{ extension: ExtensionMetadata; ready: boolean; reason?: string }> {
  const surface = session.extensions ?? session as ExtensionLoaderSurface;
  if (typeof surface.on !== 'function' || typeof surface.removeListener !== 'function'
    || typeof surface.loadExtension !== 'function') {
    throw new Error('extension loader surface unavailable');
  }
  const timeoutMs = Math.max(10, Math.min(30_000, Math.trunc(options.timeoutMs || 0)));
  const observed = new Map<string, ExtensionMetadata>();
  let expectedId: string | null = null;
  let resolveReady!: (extension: ExtensionMetadata) => void;
  const readyPromise = new Promise<ExtensionMetadata>((resolve) => { resolveReady = resolve; });
  const onReady: ExtensionListener = (_event, extension) => {
    if (!extension || typeof extension.id !== 'string') return;
    observed.set(extension.id, extension);
    if (expectedId === extension.id) resolveReady(extension);
  };
  surface.on('extension-ready', onReady);

  let extension: ExtensionMetadata;
  try {
    extension = await surface.loadExtension(dir, { allowFileAccess: false });
    expectedId = extension.id;
    const alreadyReady = observed.get(extension.id);
    if (alreadyReady) resolveReady(alreadyReady);
  } catch (error) {
    surface.removeListener('extension-ready', onReady);
    throw error;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const ready = await Promise.race([
      readyPromise.then(() => true),
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]);
    return ready
      ? { extension, ready: true }
      : { extension, ready: false, reason: 'extension_ready_timeout' };
  } finally {
    if (timer) clearTimeout(timer);
    surface.removeListener('extension-ready', onReady);
  }
}

export function extensionRuntimeState(
  assessment: ExtensionCapabilityAssessment,
  readiness: ExtensionReadinessProof,
): ExtensionRuntimeResult {
  if (assessment.compatibility === 'unsupported') {
    return { state: 'unsupported', reasons: [...assessment.reasons] };
  }
  if (!readiness.ready) {
    return {
      state: 'partial',
      reasons: [...assessment.reasons, readiness.reason || 'extension background readiness was not proved'],
    };
  }
  if (assessment.compatibility === 'partial') {
    return { state: 'partial', reasons: [...assessment.reasons] };
  }
  return { state: 'ready', reasons: [] };
}
