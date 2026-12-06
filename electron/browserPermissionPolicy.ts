   
                                     
  
                                                                              
                                                                               
                                                                             
                                     
   

export const BROWSER_PERMISSION_POLICY_FLAG = 'browser.permissionPolicyV1';
export const BROWSER_PERMISSION_POLICY_ENV = 'APEX_BROWSER_PERMISSION_POLICY_V1';
export const BROWSER_PERMISSION_POLICY_DEFAULT = true;
export const PERMISSION_POLICY_EPOCH = 1;

export type BrowserPermissionWindowRole =
  | 'embedded-browser'
  | 'shell-main'
  | 'shell-session'
  | 'shell-mission'
  | 'shell-companion'
  | 'extension-popup'
  | 'oauth'
  | 'headless-browser'
  | 'utility'
  | 'unregistered';

export type PermissionFramePolicy = 'main-frame' | 'same-origin-frame';
export type PermissionGestureRequirement = 'required' | 'not-required';
export type PermissionRuleDecision = 'allow' | 'prompt' | 'deny';

export interface PermissionRuleV1 {
  schemaVersion: 'permission_rule_v1';
  permission: string;
  windowRole: BrowserPermissionWindowRole;
  requestingOrigin: string;
  embeddingOrigin: string;
  framePolicy: PermissionFramePolicy;
  gestureRequirement: PermissionGestureRequirement;
  scope: 'browser';
  expiry: number | null;
  decision: PermissionRuleDecision;
  policyEpoch: number;
}

const PROMPTED = [
  'media',
  'geolocation',
  'notifications',
  'midi',
  'midiSysex',
  'pointerLock',
  'clipboard-read',
  'clipboard-sanitized-write',
  'hid',
  'serial',
  'usb',
  'display-capture',
  'idle-detection',
  'window-management',
  'keyboardLock',
  'storage-access',
  'top-level-storage-access',
  'speaker-selection',
  'local-fonts',
  'openExternal',
] as const;

const AUTO_ALLOWED = ['fullscreen', 'mediaKeySystem'] as const;

function rule(
  permission: string,
  decision: PermissionRuleDecision,
  gestureRequirement: PermissionGestureRequirement = 'not-required',
): PermissionRuleV1 {
  return Object.freeze({
    schemaVersion: 'permission_rule_v1',
    permission,
    windowRole: 'embedded-browser',
    requestingOrigin: '*',
    embeddingOrigin: 'same-origin',
    framePolicy: 'main-frame',
    gestureRequirement,
    scope: 'browser',
    expiry: null,
    decision,
    policyEpoch: PERMISSION_POLICY_EPOCH,
  });
}

export const PERMISSION_RULES_V1: readonly PermissionRuleV1[] = Object.freeze([
  ...AUTO_ALLOWED.map((permission) => rule(permission, 'allow')),
                                                                                 
                                                                              
                                                                               
                                                           
  ...PROMPTED.map((permission) => rule(permission, 'prompt')),
]);

export interface PermissionEvaluationInput {
  permission: string;
  windowRole: BrowserPermissionWindowRole;
  requestingOrigin: string;
  embeddingOrigin: string;
  isMainFrame: boolean;
  hasUserGesture: boolean;
  scope: 'browser';
  nowMs: number;
}

export interface PermissionEvaluation {
  decision: PermissionRuleDecision;
  reason: string;
  rule: PermissionRuleV1 | null;
}

function denyResult(reason: string): PermissionEvaluation {
  return { decision: 'deny', reason, rule: null };
}

function canonicalOrigin(raw: unknown): string {
  const value = String(raw || '').trim();
  if (!value) return 'unknown';
  try {
    const parsed = new URL(value);
    return parsed.origin === 'null' ? `${parsed.protocol}//` : parsed.origin;
  } catch {
    return 'unknown';
  }
}

function originsMatch(rule: PermissionRuleV1, requesting: string, embedding: string): boolean {
  if (requesting === 'unknown' || embedding === 'unknown') return false;
  if (rule.requestingOrigin !== '*' && rule.requestingOrigin !== requesting) return false;
  if (rule.embeddingOrigin === 'same-origin') return requesting === embedding;
  return rule.embeddingOrigin === '*' || rule.embeddingOrigin === embedding;
}

export function isBrowserPermissionPolicyV1Enabled(env = process.env): boolean {
  const configured = env[BROWSER_PERMISSION_POLICY_ENV];
  if (configured === '0' || configured === 'false') return false;
  return BROWSER_PERMISSION_POLICY_DEFAULT;
}

export function evaluateBrowserPermission(input: PermissionEvaluationInput): PermissionEvaluation {
  if (!isBrowserPermissionPolicyV1Enabled()) return denyResult('flag_disabled');
  const permission = String(input.permission || '');
  const rule = PERMISSION_RULES_V1.find((candidate) => (
    candidate.permission === permission
    && candidate.windowRole === input.windowRole
    && candidate.scope === input.scope
    && candidate.policyEpoch === PERMISSION_POLICY_EPOCH
  ));
  if (!rule) return denyResult('missing_rule');
  if (rule.expiry !== null && rule.expiry <= input.nowMs) return denyResult('expired_rule');
  if (rule.framePolicy === 'main-frame' && !input.isMainFrame) return denyResult('frame_policy');
  if (!originsMatch(rule, input.requestingOrigin, input.embeddingOrigin)) return denyResult('origin_mismatch');
  if (rule.gestureRequirement === 'required' && !input.hasUserGesture) return denyResult('gesture_required');
  return { decision: rule.decision, reason: 'matched_rule', rule };
}

export function permissionDecisionKey(input: PermissionEvaluationInput): string {
  return [
    `epoch=${PERMISSION_POLICY_EPOCH}`,
    `role=${input.windowRole}`,
    `permission=${input.permission}`,
    `requesting=${input.requestingOrigin}`,
    `embedding=${input.embeddingOrigin}`,
    `scope=${input.scope}`,
  ].join('|');
}

interface PermissionWebContents {
  id: number;
  isDestroyed?: () => boolean;
  getURL?: () => string;
}

interface PermissionDetails {
  requestingUrl?: string;
  embeddingOrigin?: string;
  isMainFrame?: boolean;
  userGesture?: boolean;
  mediaTypes?: string[];
  mediaType?: string;
}

export interface BrowserPermissionHandlerOptions {
  roleForWebContents: (webContents: PermissionWebContents | null) => BrowserPermissionWindowRole;
  readRememberedDecision: (key: string) => 'allow' | 'deny' | null;
  writeRememberedDecision?: (key: string, decision: 'allow' | 'deny') => void;
  requestOperatorDecision: (request: {
    key: string;
    permission: string;
    requestingOrigin: string;
    embeddingOrigin: string;
    role: BrowserPermissionWindowRole;
  }) => Promise<{ decision: 'allow' | 'deny'; remember: boolean }>;
}

function evaluationInput(
  options: BrowserPermissionHandlerOptions,
  webContents: PermissionWebContents | null,
  permission: string,
  requestingOriginRaw: string,
  details: PermissionDetails | undefined,
): PermissionEvaluationInput {
  const requestingOrigin = canonicalOrigin(
    requestingOriginRaw || details?.requestingUrl || webContents?.getURL?.() || '',
  );
  const embeddingOrigin = canonicalOrigin(details?.embeddingOrigin || requestingOrigin);
  return {
    permission,
                                                                           
                                                                            
                                                                          
                                                                             
                                                                           
    windowRole: webContents
      ? options.roleForWebContents(webContents)
      : details?.isMainFrame !== false && requestingOrigin === embeddingOrigin
        ? 'embedded-browser'
        : 'unregistered',
    requestingOrigin,
    embeddingOrigin,
    isMainFrame: details?.isMainFrame !== false,
    hasUserGesture: details?.userGesture === true,
    scope: 'browser',
    nowMs: Date.now(),
  };
}

export function createBrowserPermissionHandlers(options: BrowserPermissionHandlerOptions) {
  const requestHandler = (
    webContents: PermissionWebContents,
    permission: string,
    callback: (allowed: boolean) => void,
    details?: PermissionDetails,
  ): void => {
    let settled = false;
    const settle = (allowed: boolean) => {
      if (settled) return;
      settled = true;
      callback(allowed);
    };
    try {
      if (webContents.isDestroyed?.()) { settle(false); return; }
      const input = evaluationInput(options, webContents, permission, '', details);
      const evaluation = evaluateBrowserPermission(input);
      if (evaluation.decision === 'deny') { settle(false); return; }
      if (evaluation.decision === 'allow') { settle(true); return; }
      const key = permissionDecisionKey(input);
      const remembered = options.readRememberedDecision(key);
      if (remembered) { settle(remembered === 'allow'); return; }
      void options.requestOperatorDecision({
        key,
        permission,
        requestingOrigin: input.requestingOrigin,
        embeddingOrigin: input.embeddingOrigin,
        role: input.windowRole,
      }).then((result) => {
        if (result.remember) options.writeRememberedDecision?.(key, result.decision);
        settle(result.decision === 'allow');
      }, () => settle(false));
    } catch {
      settle(false);
    }
  };

  const checkHandler = (
    webContents: PermissionWebContents | null,
    permission: string,
    requestingOrigin: string,
    details?: PermissionDetails,
  ): boolean => {
    try {
      if (webContents?.isDestroyed?.()) return false;
      const input = evaluationInput(options, webContents, permission, requestingOrigin, details);
      const evaluation = evaluateBrowserPermission(input);
      if (evaluation.decision === 'deny') return false;
      if (evaluation.decision === 'allow') return true;
      return options.readRememberedDecision(permissionDecisionKey(input)) === 'allow';
    } catch {
      return false;
    }
  };

  return { requestHandler, checkHandler };
}
