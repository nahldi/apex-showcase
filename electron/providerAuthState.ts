                                                                                  
                                                                               
                                                                 
                                                                                   
export const CLAUDE_INFERENCE_API_KEY_REQUIRED =
  'Claude is not signed in. Sign in with Claude in Settings, or add an Anthropic Console API key.';

   
                                                                               
                                                                                
                                                                              
                                                                              
                                                             
   
export const CLAUDE_SUBSCRIPTION_CREDENTIAL_REFUSED =
  'That value is a Claude.ai subscription token, not a Console API key. Use Sign in with Claude for subscription access, or paste a Claude Console API key.';

                                                                                       
export const CLAUDE_OAUTH_SCOPE_REQUIRED =
  'The Claude sign-in is missing the claude_code session scope. Sign in with Claude again to refresh the grant.';

   
                                                                                
                                                                           
   
export const CODEX_TERMINAL_REFRESH_ERROR =
  'Your access token could not be refreshed. Please log out and sign in again.';

                                                                                          
const SUBSCRIPTION_CREDENTIAL_PREFIXES = ['sk-ant-oat', 'sk-ant-ort'];

export const CLAUDE_CODE_SESSION_SCOPE = 'user:sessions:claude_code';

export type ClaudeInferenceCredential =
  | { mode: 'api-key'; apiKey: string }
  | { mode: 'oauth'; accessToken: string };

export interface ClaudeInferenceCredentialInput {
  apiKey?: unknown;
  oauthAccessToken?: unknown;
  oauthScope?: unknown;
}

   
                                                                               
  
                                                                              
                                                                               
                                                                         
                                                          
   
export function selectClaudeInferenceCredential(input: ClaudeInferenceCredentialInput): ClaudeInferenceCredential {
  const apiKey = typeof input?.apiKey === 'string' ? input.apiKey.trim() : '';
  if (apiKey) {
    const lowered = apiKey.toLowerCase();
    if (SUBSCRIPTION_CREDENTIAL_PREFIXES.some((prefix) => lowered.startsWith(prefix))) {
      throw new Error(CLAUDE_SUBSCRIPTION_CREDENTIAL_REFUSED);
    }
    return { mode: 'api-key', apiKey };
  }

  const accessToken = typeof input?.oauthAccessToken === 'string' ? input.oauthAccessToken.trim() : '';
  if (accessToken) {
    const scope = typeof input?.oauthScope === 'string' ? input.oauthScope.trim() : '';
                                                                                
                                                                             
                                                                           
                                                                            
    if (scope && !scope.split(/\s+/).includes(CLAUDE_CODE_SESSION_SCOPE)) {
      throw new Error(CLAUDE_OAUTH_SCOPE_REQUIRED);
    }
    return { mode: 'oauth', accessToken };
  }
  throw new Error(CLAUDE_INFERENCE_API_KEY_REQUIRED);
}

export interface ProviderKeyPresence {
  anthropic?: boolean;
  xai?: boolean;
  moonshot?: boolean;
}

interface ProviderSecretField {
  field: string;
  flag: string;
  presence: keyof ProviderKeyPresence;
}

                                                                             
const PROVIDER_SECRET_FIELDS: readonly ProviderSecretField[] = [
  { field: 'apiKey', flag: 'apiKeySet', presence: 'anthropic' },
  { field: 'xaiApiKey', flag: 'xaiApiKeySet', presence: 'xai' },
  { field: 'moonshotApiKey', flag: 'moonshotApiKeySet', presence: 'moonshot' },
];

                                                                                            
const PROVIDER_SECRET_FIELD_PATTERN = /^[A-Za-z0-9]*[Aa]piKey$/;

function hasSecretValue(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== '';
}

   
                                                                               
                                        
  
                                                                             
                                                                           
                                                                             
                                                                       
  
                                                                                
                                                                            
   
export function redactProviderSettingsForRenderer(
  settings: Record<string, unknown> | null | undefined,
  presence?: ProviderKeyPresence | null,
): Record<string, unknown> {
  const source: Record<string, unknown> = settings && typeof settings === 'object' ? settings : {};
  const out: Record<string, unknown> = { ...source };

  for (const { field, flag, presence: key } of PROVIDER_SECRET_FIELDS) {
    const stored = hasSecretValue(source[field]);
    delete out[field];
    out[flag] = presence?.[key] === true || stored;
  }

                                                                              
                                                              
  for (const field of Object.keys(out)) {
    if (!PROVIDER_SECRET_FIELD_PATTERN.test(field)) continue;
    const stored = hasSecretValue(out[field]);
    delete out[field];
    const flag = `${field}Set`;
    if (out[flag] !== true) out[flag] = stored;
  }

  return out;
}

   
                                                                               
  
                                                                         
                                                                               
                                                                               
           
   
export function isTerminalCodexRefreshError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!message) return false;
  const normalized = message.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) return false;
  return normalized.includes('access token could not be refreshed')
    && normalized.includes('log out and sign in again');
}

export interface CodexAuthRecoveryState {
                                                                                       
  hasSavedAccount: boolean;
                                                                          
  inferenceVerified: boolean;
                                                                                   
  needsReauth: boolean;
                                                                                          
  managedLoginCompleted: boolean;
                                                                      
  reauthAnnounced: boolean;
}

export type CodexAuthRecoveryEffect = 'needs-reauth' | 'reauth-cleared';

export type CodexAuthRecoveryAction =
  | { type: 'inference-failed'; error?: unknown }
  | { type: 'inference-succeeded' }
  | { type: 'account-polled'; present?: boolean }
  | { type: 'managed-login-completed'; success?: boolean };

export interface CodexAuthRecoveryStep {
  state: CodexAuthRecoveryState;
  effects: CodexAuthRecoveryEffect[];
}

export interface CodexAuthRecoveryInput {
  hasSavedAccount?: boolean;
  inferenceVerified?: boolean;
  needsReauth?: boolean;
  managedLoginCompleted?: boolean;
  reauthAnnounced?: boolean;
}

   
                                                                        
                                                                             
                                                                          
   
export function createCodexAuthRecoveryState(input?: CodexAuthRecoveryInput | null): CodexAuthRecoveryState {
  const needsReauth = input?.needsReauth === true;
  return {
    hasSavedAccount: input?.hasSavedAccount === true,
    inferenceVerified: input?.inferenceVerified === true && !needsReauth,
    needsReauth,
    managedLoginCompleted: input?.managedLoginCompleted === true,
    reauthAnnounced: input?.reauthAnnounced === true || needsReauth,
  };
}

function step(state: CodexAuthRecoveryState, effects: CodexAuthRecoveryEffect[] = []): CodexAuthRecoveryStep {
  return { state, effects };
}

   
                                                                              
                                                              
  
                                                         
  
                                                                         
                                                                              
                                                                         
                                                                            
                                               
                                                                             
                                                                            
                                                                               
                                                                
   
export function reduceCodexAuthRecovery(
  previous: CodexAuthRecoveryState | CodexAuthRecoveryInput | null | undefined,
  action: CodexAuthRecoveryAction,
): CodexAuthRecoveryStep {
  const state = createCodexAuthRecoveryState(previous);

  if (!action || typeof action.type !== 'string') return step(state);

  if (action.type === 'inference-failed') {
    if (!isTerminalCodexRefreshError(action.error)) {
                                                                              
                                                                              
      return step(state);
    }
    const next: CodexAuthRecoveryState = {
      ...state,
      inferenceVerified: false,
      needsReauth: true,
                                                                               
                                                                 
      managedLoginCompleted: false,
      reauthAnnounced: true,
    };
    return step(next, state.reauthAnnounced && state.needsReauth ? [] : ['needs-reauth']);
  }

  if (action.type === 'inference-succeeded') {
    if (state.needsReauth && !state.managedLoginCompleted) {
                                                                         
                                                                 
      return step(state);
    }
    if (state.needsReauth) {
      return step({
        hasSavedAccount: true,
        inferenceVerified: true,
        needsReauth: false,
        managedLoginCompleted: false,
        reauthAnnounced: false,
      }, ['reauth-cleared']);
    }
    return step({ ...state, hasSavedAccount: true, inferenceVerified: true });
  }

  if (action.type === 'account-polled') {
    if (action.present === false) {
                                                                                
                                                                             
                                                         
      return step(createCodexAuthRecoveryState(null));
    }
                                            
    return step({ ...state, hasSavedAccount: true });
  }

  if (action.type === 'managed-login-completed') {
    if (action.success === false) return step(state);
    return step({ ...state, hasSavedAccount: true, managedLoginCompleted: true });
  }

  return step(state);
}

export interface ProviderAuthTruth {
  hasSavedAccount?: boolean;
  inferenceVerified?: boolean;
  needsReauth?: boolean;
}

export interface ProviderAuthPresentation {
                                                                                 
  connected: boolean;
  state: 'signed-out' | 'needs-reauth' | 'unverified' | 'connected';
  label: string;
  action: 'sign-in' | 'sign-in-again' | 'manage';
  detail: string;
}

   
                                                                               
                                                                     
  
                                                                      
                                                                               
   
export function providerAuthPresentation(truth: ProviderAuthTruth | null | undefined): ProviderAuthPresentation {
  const hasSavedAccount = truth?.hasSavedAccount === true;
  const inferenceVerified = truth?.inferenceVerified === true;
  const needsReauth = truth?.needsReauth === true;

  if (!hasSavedAccount) {
    return {
      connected: false,
      state: 'signed-out',
      label: 'Sign in',
      action: 'sign-in',
      detail: 'No account is saved for this provider.',
    };
  }
  if (needsReauth) {
    return {
      connected: false,
      state: 'needs-reauth',
      label: 'Sign in again',
      action: 'sign-in-again',
      detail: 'The saved account is kept, but its credential was rejected and cannot run a turn until you sign in again.',
    };
  }
  if (!inferenceVerified) {
    return {
      connected: false,
      state: 'unverified',
      label: 'Verify sign-in',
      action: 'manage',
      detail: 'An account is saved, but no request has yet proven it can authorize inference.',
    };
  }
  return {
    connected: true,
    state: 'connected',
    label: 'Connected',
    action: 'manage',
    detail: 'The saved account authorized a successful request.',
  };
}
