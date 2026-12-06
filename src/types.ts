export type NotificationCategory = 'worker' | 'update' | 'error' | 'mention' | 'system';

export const RELEASE_HISTORY_SCHEMA_VERSION = 1 as const;

export interface ReleaseCategory {
  name: string;
  items: string[];
}

export interface ReleaseEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  categories: ReleaseCategory[];
}

export interface ReleaseHistory {
  schemaVersion: typeof RELEASE_HISTORY_SCHEMA_VERSION;
  currentVersion: string;
  releases: ReleaseEntry[];
}

export interface ReleaseHistoryError {
  ok: false;
  error: string;
}

export type ReleaseHistoryResult = ReleaseHistory | ReleaseHistoryError;

export interface AppNotification {
  id: string;
  ts: number;
  title: string;
  body: string;
  category: NotificationCategory;
  workspace?: string;
  silent?: boolean;
  read?: boolean;
}

   
                                            
  
                                                                              
                                                                                
                                                                          
                                                                         
                                                                                
   
export type ConnectorSpendGrantScope = 'spend';

export interface ConnectorSpendGrant {
                                                                   
  connector: string;
                                                               
  grantedAt: number;
  scope: ConnectorSpendGrantScope;
}

                                                                          
export interface TrustedDeployReceipt {
  id: string;
  workspaceDir: string;
                                                         
  canonicalCommand: string;
                                                                         
  argShapeHash: string;
                                                         
  shape: string;
  createdAt: number;
  expiresAt: number;
  label?: string;
  createdBy: 'operator-native-confirm';
}

export interface NotificationPolicy {
  mutedCategories: Record<NotificationCategory, boolean>;
  mutedWorkspaces: string[];
  dnd: boolean;
  dndUntil?: number;
}

export interface BoundedJobText {
  text: string;
  truncated: boolean;
  originalChars: number;
}

export interface DurableSubagentJobRecord {
  id: string;
  title: string;
  model: string;
  provider: string;
  status: 'running' | 'done' | 'error' | 'interrupted';
  createdAt: number;
  endedAt?: number;
  caps: Record<string, unknown>;
  brief: BoundedJobText;
  toolCallSummary: string[];
  finalOutput: BoundedJobText;
}

export type ActionLedgerDecision = 'approve' | 'deny' | 'auto-allow';

export interface ActionLedgerEntry {
  ts: number;
  sessionId?: string;
  tool: string;
  tier: 'A' | 'B' | 'C';
  riskClass: string;
  decision: ActionLedgerDecision;
  reason: string;
  blastRadius: 'local' | 'workspace' | 'external' | 'system';
  reversibility: 'reversible' | 'hard-to-reverse';
  summary: string;
}

export interface ActionLedgerFilter {
  tool?: string;
  decision?: ActionLedgerDecision;
  sessionId?: string;
  limit?: number;
}

export interface OfflineCapabilityMatrix {
  works: string[];
  queues: string[];
  blocked: string[];
}

export interface OfflineState {
  offline: boolean;
  source: 'online' | 'electron' | 'provider';
  reason?: string;
  since?: number;
  checkedAt: number;
  matrix: OfflineCapabilityMatrix;
}

export interface Attachment {
  type: 'text' | 'image' | 'video' | 'audio' | 'pdf' | 'note';
  name: string;
  size: number;
  text?: string;
  mediaType?: string;
                                                                                  
                                                                                 
                                                                                   
                                                                                
                                                                                  
                                                                                          
                                                                              
  data?: string;
                                                                              
                                                                               
                                                                            
  blobId?: string;
                                                                                 
                                                                              
                                                
  path?: string;
                                                                                
                                                                                
  videoFrames?: Array<{ media_type: string; data: string }>;
                                                                              
  pdfPages?: Array<{ media_type: string; data: string; page: number }>;
}

                                                       
  
                                                                                  
                                                                                      
                                                                                  
                                                                             
                                                                                
                                            
  
                                                                         
export type ClipboardImageResult =
  | { ok: true; attachment: Attachment }
  | {
      ok: false;
                                                                                          
      reason: 'too-large' | 'read-failed';
                                                             
      error: string;
                                                                   
      size?: number;
                                                                
      limit?: number;
    }
  | null;

                                                                                  
                                                                                
export interface GrokRealtimeEvent {
  type: 'state' | 'audio' | 'transcript' | 'error' | 'info';
  state?: 'connecting' | 'live' | 'closed';
  audio?: string;
  role?: 'user' | 'assistant';
  text?: string;
  final?: boolean;
                                                                             
                                                                          
                                                                       
  id?: string;
  error?: string;
}

export type KimiOAuthProgressPhase =
  | 'idle'
  | 'opening'
  | 'waiting'
  | 'slow_down'
  | 'success'
  | 'error'
  | 'cancelled'
  | 'expired'
  | 'signed_out';

export interface KimiOAuthProgress {
  phase: KimiOAuthProgressPhase;
  message: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
}

export interface KimiOAuthStartResult {
  ok: boolean;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
  error?: string;
}

export interface KimiAuthStatus {
  signedIn: boolean;
  mode: 'oauth' | 'cli' | 'apikey' | 'none';
  oauthAvailable: boolean;
  cliAvailable: boolean;
  subscriptionAvailable: boolean;
  apiKeySet: boolean;
  oauthActive: boolean;
  progress: KimiOAuthProgress;
}

export type GrokOAuthProgressPhase =
  | 'idle'
  | 'opening'
  | 'waiting'
  | 'slow_down'
  | 'success'
  | 'error'
  | 'cancelled'
  | 'expired'
  | 'signed_out';

export interface GrokOAuthProgress {
  phase: GrokOAuthProgressPhase;
  message: string;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
}

export interface GrokOAuthStartResult {
  ok: boolean;
  user_code?: string;
  verification_uri?: string;
  verification_uri_complete?: string;
  expires_at?: number;
  error?: string;
}

export interface GrokAuthStatus {
  signedIn: boolean;
  mode: 'oauth' | 'cli' | 'apikey' | 'none';
  oauthAvailable: boolean;
  cliAvailable: boolean;
  subscriptionAvailable: boolean;
  apiKeySet: boolean;
  oauthActive?: boolean;
  progress?: GrokOAuthProgress;
}

                                                                              
export interface ElxrApprovalRow {
  id: string;
  kind: string;
  summary: string;
  preview?: string;
  value_usd?: number;
  tier: 'green' | 'yellow' | 'red';
  status: 'pending' | 'approved' | 'rejected';
  created: number;
  sessionId?: string;
}

export interface ElxrDaemonStatus {
                                                       
  available: boolean;
  armed: boolean;
                                                                                                                           
  auto_execute?: boolean;
  running?: boolean;
  last_tick?: string | null;
  interval_s?: number;
  budget?: {
    tokens_used?: number;
    tokens_cap?: number;
    usd_used?: number;
    usd_cap?: number;
    throttled?: boolean;
  };
  note?: string;
}

export interface ElxrPanelData {
  ok: boolean;
  error?: string;
  workspaceDir: string | null;
                                                                                       
  dashboard: Record<string, unknown> | null;
                                                        
  cost: Record<string, unknown> | null;
  daemon: ElxrDaemonStatus;
  approvals: ElxrApprovalRow[];
}

export interface ToolCall {
  id: string;
  name: string;
  input?: unknown;
  result?: string;
  inProgress?: boolean;
                                                                                 
                                                                                  
                                                                               
                                                                                   
  seq?: number;
}

export interface ToolExecutionReceipt {
                                                                       
  requestId: string;
                                                                                   
  toolCallId: string;
  toolName?: string;
                                                                             
  result?: string;
  completedAt: number;
}

export interface TurnInterruption {
  status: 'interrupted' | 'resuming' | 'resumed';
  reason: string;
  error: string;
  at: number;
  resumedAt?: number;
  resumeCount?: number;
}

export interface TurnCheckpoint {
  requestId: string;
                                                                                               
  seq: number;
  provider?: string;
  model?: string;
  updatedAt: number;
  receipts?: ToolExecutionReceipt[];
  interrupted?: TurnInterruption;
}

export interface MessageStreamRoundBase {
  v?: 2;
                                                                                           
  epoch?: number;
                                                                                            
  contentLength: number;
  thinkingLength: number;
  thinkingStartedAt?: number;
  thinkingMs?: number;
  thinkStart?: number;
                                                                            
  toolCallCount?: number;
  toolCallIds?: string[];
                                                                                  
  contentProjected?: string;
  thinkingProjected?: string;
  projectedToolCount?: number;
}

export interface InterruptedMessageDraft {
  content?: string;
  thinking?: string;
  toolCalls?: ToolCall[];
  capturedAt: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  ts: number;
  streaming?: boolean;
                                                                                               
                                                                                                    
  lastObservableAt?: number;
  error?: string;
                                                                               
                                                                              
                                                                              
                                                                             
  limitInterrupted?: boolean;
                                                                                   
                                                                               
                                            
  turnCheckpoint?: TurnCheckpoint;
                                                                             
                                                            
  streamRoundBase?: MessageStreamRoundBase;
                                                                                                        
  interruptedDraft?: InterruptedMessageDraft;
  attachments?: Attachment[];
  toolCalls?: ToolCall[];
  usage?: {
                                                                       
    input_tokens?: number;
                                                                                 
    input_tokens_are_fresh?: boolean;
                                                         
    output_tokens?: number;
                                                                                  
    thinking_output_tokens?: number;
    output_tokens_details?: { thinking_tokens?: number };
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
    context_window?: number;
                                                                                 
                                                                                       
    context_used?: number;
                                                                          
                                                                                   
                                                                                   
    context_entry?: number;
                                                                                   
    speed?: string;
  };
  edited?: boolean;
                                                                             
                                                                              
                                                         
  model?: string;
                                                                                
                                                 
  provider?: string;
                                                                                
                                                   
  effort?: string;
                                                                          
                                                                                     
                                                                                 
                                              
  authorId?: string;
                                                                            
                                                                                   
  steered?: boolean;
                                                                      
                                                                              
                                                                         
  resumeMarker?: boolean;
                                                                          
                                                                              
                                                                   
  wakeMarker?: boolean;
                                                                                 
                                                                    
  agentWake?: { fromId: string; toId: string; hop: number };
                                                                       
                                                                             
                                                     
  sharedContext?: {
    fromSessionId: string;
    fromTitle: string;
    msgCount: number;
                                                                                      
    live?: boolean;
                                                                           
    stopped?: boolean;
  };
                                                                                
                                                                              
                                                                               
                                                                           
  autoContinued?: boolean;
                                                                             
  thinking?: string;
                                                                              
  thinkingStartedAt?: number;
                                                                              
  thinkingMs?: number;
     
                                                                               
                                                                           
                                                                      
     
  frameId?: string;
                                                                                        
  frameSeq?: number;
}

                                                                            
                                                                           
export interface ContinuationReceipt {
  receiptId: string;
  seq: number;
  parent: { kind: 'session'; sessionId: string };
  sourceEventIds: string[];
  requestId: string;
  messageId: string;
  text: string;
  disposition: 'append' | 'no-bubble';
  createdAt: number;
}

export interface AgentFailureReceipt {
  schemaVersion: 'agent_failure_v1';
  incidentId: string;
  kind: 'provider' | 'host' | 'operator' | 'diagnostic';
  code: string;
  message: string;
  cause?: string;
  retryable: boolean;
  recovery: 'retry' | 'resume' | 'inspect_diagnostics' | 'none';
  sessionId: string;
  requestId: string;
  phase: string;
  bootId: string;
  at: number;
}

export interface OperatorAssuranceReceipt {
  assuranceSchema: 'operator_assurance_v1';
  schema: 'return_snapshot_v1';
  goal: string | null;
  lastVerifiedCompletedAction: string | null;
  unresolvedDecision: string | null;
  nextConcreteAction: string | null;
  activeEffect: string | null;
  activeEffectState: 'active' | 'unknown' | 'none';
  owner: string | null;
  evidenceIds: string[];
  freshnessCdt: string | null;
  generatedAtCdt: string;
  degraded: boolean;
}

                                                                                
                                                                                
export interface ResumedTurnEvent {
  sessionId: string;
  requestId: string;
  phase: 'start' | 'thinking' | 'tool_use' | 'tool_result' | 'done' | 'error' | 'reset';
  receiptId?: string;
  text?: string;
  error?: AgentFailureReceipt;
  data?: {
    id?: string;
    name?: string;
    input?: unknown;
    result?: unknown;
    complete?: boolean;
  };
  ts: number;
}

                                                                              
                                                          
                                                                            
                                                            
                                                                          
                                                                           
                                                                        
                                                                                
                                               
export type Effort = 'fast' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'ascend' | 'ascended' | 'max' | 'ultracode';

                                                                            
                                                                          
                        
                                                                                      
                                                                                         
export interface GlobalAgentRosterEntry {
  jobId: string;
                                                                         
                                                                              
                                                                                
  agentId: string;
  parentSessionId: string;
                                                                                  
  sessionTitle: string;
  title: string;
  model: string;
  provider: string;
  effort: string;
  startedAt: number;
  elapsedMs: number;
}

export interface WorkflowEvent {
  parentSessionId?: string;
  agentId: string;
  agentType?: string;
  model?: string;
  provider?: string;
  effort?: string;
                                                                              
                                                                                       
  phase: 'start' | 'thinking' | 'text' | 'tool' | 'tool_result' | 'browser' | 'round' | 'reset' | 'snapshot' | 'done' | 'error' | 'tokens' | 'steer';
                                                                        
  round?: number;
  title?: string;
  text?: string;
  tool?: string;
                                                                       
  toolInput?: string;
                                                                    
  toolResult?: string;
                                                                             
  callId?: number;
                                                            
  tabIndex?: number;
  ts: number;
  ok?: boolean;
  durationMs?: number;
  tokens?: number;
                                                                                                
  snapshot?: {
    output: string;
    thoughts: string;
    tools: Array<{
      callId: number;
      tool: string;
      input?: string;
      result?: string;
      ts: number;
      durationMs?: number;
      pending: boolean;
      ok?: boolean;
    }>;
    browser: Array<{ action: string; url?: string; tabIndex?: number; ts: number }>;
    steer: Array<{ text: string; ts: number }>;
  };
  recovery?: {
    jobId: string;
    status: InterruptedWorkerStatus;
    canResume: boolean;
    canDismiss: boolean;
    replacementJobId?: string;
  };
}
export type InterruptedWorkerStatus = 'interrupted' | 'resuming' | 'resumed' | 'dismissed';
export interface InterruptedWorker {
  version: number;
  jobId: string;
  agentId: string;
  title: string;
  agentType?: string;
  parentSessionId?: string;
  model?: string;
  provider?: string;
  effort?: string;
  status: InterruptedWorkerStatus;
  startedAt: number;
  lastProgressAt?: number;
  hasCheckpoint: boolean;
  partialPreview?: string;
  replacementJobId?: string;
  resumedFromJobId?: string;
  updatedAt: number;
}
export interface InterruptedWorkerActionResult {
  ok: boolean;
  already?: boolean;
  jobId?: string;
  replacementJobId?: string;
  dismissed?: boolean;
  error?: string;
}
                                                                               
                                                                     
                                                                                
                                                                             
                                                                             
                                                                     
export type AIProvider = 'claude' | 'openai' | 'bedrock' | 'vertex' | 'xai' | 'moonshot' | 'local';
                                                                                    
export interface GithubAccountInfo {
  id: string;
  login: string;
  name?: string;
  scopes?: string;
  addedAt: number;
  active: boolean;
}
export type ExportFormat = 'md' | 'json' | 'workbench';
export type PermissionMode =
  | 'default'
  | 'plan'
  | 'acceptEdits'
  | 'bypassPermissions'
  | 'dontAsk'
  | 'delegate'
  | 'auto';

export type PermissionAuthorityReceipt = {
  ok: boolean;
  sessionId: string;
  mode: PermissionMode;
  epoch: number;
  serverGeneration: number;
  error?: 'stale-epoch' | 'invalid-session' | 'invalid-mode' | 'persistence-failed' | 'ipc-failed';
};

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
}

export type ExtensionRuntimeState =
  | 'downloaded'
  | 'verified'
  | 'staged'
  | 'starting'
  | 'ready'
  | 'partial'
  | 'unsupported'
  | 'failed';

export interface BrowserExtensionItem {
  id: string;
  name: string;
  version?: string;
  dir: string;
  source: 'web_store' | 'signed_package' | 'unpacked_developer' | 'legacy';
  state: ExtensionRuntimeState;
  requestedApis: string[];
  unsupportedApis: string[];
  unknownApis: string[];
  reasons: string[];
  readyAt?: number;
  checkedAt: number;
  action?: { popup: string | null; title: string; iconDataUrl: string | null } | null;
}

export type BrowserExtensionInstallResult =
  | ({ ok: true } & Omit<BrowserExtensionItem, 'action'> & { installKey: string; payloadDigest: string })
  | { ok: false; error: string };

export type ManagedBrowserRouteStatus = 'direct' | 'connecting' | 'verifying' | 'active' | 'blocked' | 'provider_unavailable';

export interface ManagedBrowserRouteLocation {
  providerId: string;
  providerLocationId: string;
  countryCode: string;
  countryName: string;
  city: string;
  available: boolean;
  relayFingerprint?: string;
  approximateCity?: boolean;
  proofExpiresAt?: number;
}

export interface ManagedBrowserRouteProfile {
  profileId: string;
  label: string;
  status: ManagedBrowserRouteStatus;
  routeEpoch: number;
  directIp?: string;
  routedIp?: string;
  routedCountryCode?: string;
  routedCity?: string;
  relayFingerprint?: string;
  approximateCity?: boolean;
  proofExpiresAt?: number;
  verifiedAt?: number;
  reason?: string;
}

export interface ManagedBrowserRouteState {
  providerState: 'ready' | 'provider_unavailable' | 'catalog_stale' | 'error';
  providerLabel: string;
  locations: ManagedBrowserRouteLocation[];
  profiles: ManagedBrowserRouteProfile[];
  assignmentVersion: number;
  globalLocationId?: string;
  profileOverrides: Record<string, string | 'direct'>;
}

export interface ManagedBrowserRouteAssignmentInput {
  scope: 'global' | 'profile';
  profileId?: string;
  providerId: string;
  providerLocationId: string;
  expectedAssignmentVersion: number;
}

export interface ManagedBrowserRouteDisableInput {
  scope: 'global' | 'profile';
  profileId?: string;
  expectedAssignmentVersion: number;
}

export interface ManagedBrowserRouteBinding {
  profileId: string;
  partition: string;
}

export interface BrowserDownload {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  received: number;
  total: number;
  startedAt: number;
  mime?: string;
}

export type BrowserPhoneViewLayoutState =
  | 'renderer-requested'
  | 'content-size-applied'
  | 'content-size-restored'
  | 'apply-failed'
  | 'restore-failed'
  | 'already-on'
  | 'already-off';

export type BrowserPhoneViewDegraded =
  | 'web-contents-destroyed'
  | 'hidden-owner-unavailable'
  | 'layout-unavailable'
  | 'user-agent-unavailable'
  | 'transport-unavailable';

export interface BrowserPhoneViewReceipt {
  ok: boolean;
  applied: boolean;
  mode: 'mobile-layout-preview';
  on: boolean;
  target: 'visible-renderer' | 'hidden-window';
  webContentsId: number;
  width: 402;
  height: 874;
  userAgent: 'mobile Chromium';
  input: 'mouse';
  hostDeviceScaleFactor: true;
  touchEmulation: false;
  deviceScaleFactorEmulation: false;
  layoutState: BrowserPhoneViewLayoutState;
  restoredContentSize?: [number, number];
  completedTabs?: number;
  pendingTabs?: number;
  degraded?: BrowserPhoneViewDegraded;
  error?: string;
}

export interface FileEditInfo {
  path: string;
  kind: 'write' | 'edit';
  ranges: Array<{ start: number; end: number }>;
  before: string;
  after: string;
  beforeTruncated?: boolean;
  afterTruncated?: boolean;
  beforeFullSize?: number;
  afterFullSize?: number;
  oldString?: string;
  newString?: string;
  ts: number;
}

export interface AgentEdit {
  id: string;
  path: string;
  kind: 'write' | 'edit';
  ranges: Array<{ start: number; end: number }>;
  before?: string;
  after?: string;
  beforeTruncated?: boolean;
  afterTruncated?: boolean;
  beforeFullSize?: number;
  afterFullSize?: number;
  preview?: string;
  ts: number;
}

export interface AgentEditDiffRequest {
  path: string;
  kind: 'write' | 'edit';
  before: string;
  after: string;
  beforeTruncated?: boolean;
  afterTruncated?: boolean;
  beforeFullSize?: number;
  afterFullSize?: number;
  ts?: number;
}
export type ThemeMode = 'system' | 'light' | 'dark';
export type ViewMode = 'verbose' | 'normal' | 'summary';

                                                                            
                                                                           
export const AGENT_BEHAVIOR_EPOCH = 1;

                                                                                  
                                                                         
export interface WorkspacePersona {
  dir: string;
  key: string;
  name?: string;
  profile: string;
  autoFocus?: string;
  autoRecent?: string;
  autoVoice?: string[];
  contributors?: string[];
  notes?: { ts: number; text: string }[];
  createdAt: number;
  updatedAt: number;
  revisions: number;
}

                                                                             
export interface SessionCheckpoint {
                                                                                
  id: string;
  label: string;
                                                                                   
  ts: number;
  messages: number;
  snapshot: Message[];
}

                                                                           
                                                                           
export interface SessionCheckpointTombstone {
  id: string;
  deletedAt: number;
}

                                                                              
                                                                                
                                                                                      
export interface Participant {
                                               
  id: string;
                                                              
  name: string;
                                                                               
  handle: string;
  provider: AIProvider;
                                                          
  model: string;
  effort: Effort;
                                                       
  persona?: string;
                                                                  
  color: string;
                                                              
  active: boolean;
                                                                              
                                                                                    
  isPrimary?: boolean;
}

export interface PendingCompaction {
                                                                                                         
  revision: number;
  requestedAt: number;
  reason: 'auto' | 'manual';
  pending: boolean;
}

export interface ContextCompactionBoundary {
                                               
  at: number;
                                                                                       
  messageId?: string;
     
                                                                            
                                                                         
     
  summary?: string;
                                                                               
  sourceMessageCount?: number;
                                                                                     
  projectionHandle?: string;
}

export type ContextInspectorStatus =
  | 'ready'
  | 'empty'
  | 'unavailable'
  | 'quarantined'
  | 'floor_failure';

export type ContextPartitionDisposition =
  | 'inline'
  | 'referenced'
  | 'deferred_budget'
  | 'redacted'
  | 'expired'
  | 'tombstoned'
  | 'unsupported';

                                                                          
export interface ContextInspectorAtom {
  atomIdHash: string;
  kind: string;
  disposition: ContextPartitionDisposition;
  sourceHash?: string;
  retrievalHandle?: string;
  reasonCode?: string;
  transformId?: string;
  transformVersion?: string;
  outputHash?: string;
  poisonState?: 'clean' | 'untrusted' | 'quarantined';
                                                                            
  localMessageId?: string;
}

export interface ContextInspectorPartition {
  count: number;
  root?: string;
  estimatedTokens?: number;
  byReason?: Record<string, number>;
  atoms?: ContextInspectorAtom[];
}

export interface ContextInspectorSnapshot {
  schemaVersion: number;
  status: ContextInspectorStatus;
  sessionId: string;
  generatedAt: string;
                                                                                   
  errorCode?: string;
  frontier?: {
    seq: number;
    chainHash?: string;
    truthRoot?: string;
    projectionEpoch?: number;
    canonical: boolean;
  };
  consumer?: {
    workspaceId?: string;
    sessionId: string;
    branchId?: string;
    agentId?: string;
    consumerId?: string;
    provider?: AIProvider;
    accountHash?: string;
    threadHash?: string;
    generation?: number;
    model?: string;
    workerId?: string;
    workerAttemptId?: string;
    policyEpoch?: number;
    deliveryState: 'not_prepared' | 'prepared' | 'delivered' | 'acked' | 'rejected' | 'unknown';
    acceptedAt?: string;
    requestIdHash?: string;
                                                                                    
    providerInternalized: 'unknowable';
  };
  semanticFloor?: {
    state: 'satisfied' | 'failed' | 'unknown';
    required: string[];
    missing: string[];
  };
  budget?: {
    model?: string;
    tokenizer?: string;
    hardTokens: number;
    reservedTokens?: number;
    usedTokens: number;
  };
  partitions: {
    included: ContextInspectorPartition;
    omittedRecoverable: ContextInspectorPartition;
    inactive: ContextInspectorPartition;
    erased: ContextInspectorPartition;
  };
  transformations?: Array<{
    id: string;
    version?: string;
    inputRoot?: string;
    outputHash?: string;
    parentAtomHashes?: string[];
  }>;
  lineage?: Array<{
    attemptId: string;
    parentAttemptId?: string;
    requestedModel?: string;
    actualModel?: string;
    provider?: AIProvider;
    workerId?: string;
    workerAttemptId?: string;
    state?: string;
    fallbackReason?: string;
  }>;
  corrections?: Array<{
    correctionHash: string;
    targetHash: string;
    state: 'superseded' | 'active';
  }>;
  conflicts?: Array<{
    conflictHash: string;
    memberHashes: string[];
    state: 'unresolved' | 'resolved';
  }>;
  effects?: {
    intents: number;
    dispatched: number;
    succeeded: number;
    failed: number;
    unknown: number;
    unknownHandles?: string[];
    replayPolicy: 'blocked_pending_reconciliation' | 'receipt_guarded';
  };
  poison?: {
    quarantinedCount: number;
    producerHashes: string[];
  };
  cutover?: {
    state:
      | 'legacy_authoritative'
      | 'shadow_verifying'
      | 'kernel_authoritative'
      | 'rollback'
      | 'quarantined';
    legacyRoot?: string;
    importedRoot?: string;
    rootsMatch?: boolean;
    bypassWritersSealed?: boolean;
    receiptHash?: string;
  };
  deletion?: {
    terminal: 'complete' | 'partial' | 'failed' | 'none';
    tombstoneRoot?: string;
    replicas: Array<{
      store: string;
      status:
        | 'erased'
        | 'crypto_erased'
        | 'tombstoned'
        | 'retained_by_policy'
        | 'external_unverifiable'
        | 'failed'
        | 'pending';
      proofHash?: string;
      completedAt?: string;
    }>;
  };
}

export interface Session {
  id: string;
  cliSessionId: string;
  cwd: string;
  originCwd: string;
  title: string;
  titleSource: 'auto' | 'manual';
  model: string;
                                                                                 
  provider?: AIProvider;
     
                                                                               
                                                                               
     
  providerState?: SessionProviderState;
                                                                                
  behaviorEpoch?: number;
                                                                             
                                                                        
  portalCreateId?: string;
                                                                                  
  portalPrincipalHash?: string;
  effort: Effort;
                                                                            
                                                                              
                                                                         
                                               
  ultraEffort?: Effort;
                                                                                
  fast?: boolean;
                                                                                                                        
  compactionCount?: number;
                                                    
  lastCompactionAt?: number;
                                                                                                      
  pendingCompaction?: PendingCompaction;
                                                                                      
  contextCompactionBoundary?: ContextCompactionBoundary;
                                                                                
                                                                               
                                                                            
  fastMode?: boolean;
                                                                                    
                                                                                                    
  fableAutoFallback?: boolean;
                                                                                    
                                                                                
  strictModel?: boolean;
                                                                              
                                                                                   
                                                                          
  muted?: boolean;
                                                                                     
                                                           
  voiceId?: string;
                                                                                
                                                                               
  grokPersona?: string;
                                                                            
                                                                                  
                                                                                       
  sharedSessionIds?: string[];
                                                                                 
                                                                                   
                                                                                    
  participants?: Participant[];
                                                                                
                                                                                  
                                                                                   
  chatMode?: 'all' | 'mention';
                                                                                 
                                                                             
                                                                               
  chatMaxHops?: number;
                                                                             
                                                                                 
                                                                                  
                                                                   
  primaryName?: string;
                                                                                 
                                                                               
  primaryHandle?: string;
  permissionMode: PermissionMode;
                                                                                
  permissionEpoch?: number;
  isArchived: boolean;
  system?: string;
                                                                               
                                                                            
                                                                                
                                                                            
                                                                                
                
  rateLimitPausedAt?: number;
  messages: Message[];
                                                                                       
                                                                                
                                                                                    
                                                                                          
                                                                                             
  msgTotal?: number;
  msgWindowStart?: number;
  createdAt: number;
  updatedAt: number;
  lastActivityAt: number;
     
                                                                           
                                                                  
                                                        
     
  notes?: string;
                                                                                       
  projectId?: string | null;
                                                                 
  folderId?: string | null;
  previewUrl: string;
  previewTabs?: string[];
     
                                                                                 
                                                                     
     
  previewTabGroups?: (string | null)[];
     
                                                                                  
                                                                          
                                                                         
     
  previewTabOwners?: (string | null)[];
     
                                                                                
                                                                                
                                                                                 
                                                                                 
     
  previewTabPinned?: boolean[];
  codeFile: string | null;
  workspaceDir?: string | null;
                                                                                 
                                                                                 
                                                                                 
                                                                        
  userMessageLog?: Array<{ ts: number; content: string }>;
  enabledMcpTools?: Record<string, boolean>;
  disabledMcpServers?: string[];
  pinned?: boolean;
  toolsEnabled?: boolean;
  parentSessionId?: string;
  viewMode?: ViewMode;
  unreadCount?: number;
                                                                                   
  checkpoints?: SessionCheckpoint[];
                                                                                             
  checkpointTombstones?: SessionCheckpointTombstone[];
     
                                                                               
                                                                                
                                                                    
     
  draftUpdatedAt?: number;
  notesUpdatedAt?: number;
  goalUpdatedAt?: number;
  mutedUpdatedAt?: number;
  voiceUpdatedAt?: number;
  grokPersonaUpdatedAt?: number;
  unreadUpdatedAt?: number;
  tags?: string[];
     
                                                                                
                                                                               
                                                                               
                                                              
     
  appView?: 'vantage' | 'elxr' | 'dashboard';
     
                                                                               
                                                                                    
     
  dashboardId?: string;
     
                                                                                
                                                                            
                                                                                 
                                                                                  
                                                                
     
  draft?: string;
                                                                           
                                                                           
                                             
  goal?: string;
     
                                                                                 
                                                                              
                                                                                
                                                                                  
                                           
     
  queued?: string[];
}

export interface OpenAIProviderState {
  mode?: 'codex-app-server' | 'responses';
  codexThreadId?: string;
                                                                               
                                                                          
                                                                          
                                                                            
                                                                                
  toolCatalogFingerprint?: string;
                                                                                
                                                                             
  activeSkillFingerprint?: string;
                                                                           
  contextBlockFingerprints?: Record<string, string>;
                                                                             
                                                                             
                                               
  inputSanitizeEpoch?: number;
                                                                          
  hostBehaviorEpoch?: number;
                                                                             
                                                                             
                                                                         
                                                                
  offeredToolAliases?: Record<string, string>;
  codexSessionId?: string;
  codexSessionPath?: string | null;
  lastTurnId?: string;
  model?: string;
  modelProvider?: string;
  serviceTier?: string | null;
  updatedAt?: number;
}

export interface SessionProviderState {
  openai?: OpenAIProviderState;
}

export interface Model {
  id: string;
  name: string;
  desc: string;
  provider?: AIProvider;
  contextWindow?: number;
  supportsReasoning?: boolean;
                                                                                
  supportsFast?: boolean;
  supportsVision?: boolean;
  supportedReasoningEfforts?: string[];
  source?: 'static' | 'codex-app-server' | 'fallback';
  hidden?: boolean;
}

export interface AgentToolCapability {
  name: string;
  description: string;
  category?: string;
  status?: 'available' | 'blocked' | string;
  blocked_reason?: string | null;
  risk?: 'low' | 'high';
  permission_requirement?: string;
  input_schema?: unknown;
  example_input?: Record<string, unknown>;
  failure_modes?: string[];
  last_failure?: string | null;
}

export interface ToolHealthEntry {
  name: string;
  description: string;
  risk: 'low' | 'high';
  calls: number;
  failures: number;
  failureRate: number;
  status: 'idle' | 'healthy' | 'warning' | 'failing';
  permissionDenied: number;
  avgLatencyMs: number | null;
  lastLatencyMs: number | null;
  maxLatencyMs: number | null;
  lastRunAt: number | null;
  lastFailureAt: number | null;
  lastFailure: string | null;
  lastInputPreview: string;
  lastResultPreview: string;
  lastSessionId: string | null;
  lastPermissionMode: string | null;
  replayable: boolean;
}

export interface ToolRunEntry {
  id: string;
  name: string;
  ok: boolean;
  latencyMs: number;
  ts: number;
  sessionId?: string;
  permissionMode: string;
  risk: 'low' | 'high';
  inputPreview: string;
  resultPreview: string;
  error?: string;
}

export interface ToolHealthSnapshot {
  generatedAt: number;
  tools: ToolHealthEntry[];
  recent: ToolRunEntry[];
}

export interface ProcessSnapshot {
  id: string;
  name: string;
  command: string;
  cwd?: string;
  pid: number | null;
  status: 'running' | 'exited';
  exitCode: number | null;
  startedAt: number;
  uptimeMs: number;
  outputBytes: number;
                                                                                           
  url?: string;
}

                                                                          
                                                                                
                                                                            
export interface ProcEntry {
  id: string;
  kind: 'bg' | 'shell' | 'mcp' | 'cmd';
  name: string;
  sessionId?: string;
                                                                     
  sessionTitle?: string;
                                                            
  cmd?: string;
  cwd?: string;
  pid?: number | null;
  startedAt?: number;
  uptimeMs?: number;
                                                                                   
  idleMs?: number;
                                                                  
  pinned?: boolean;
  status?: string;
}

                                                                               
                                                                                 
export interface AgentTerminal {
  id: string;
  name: string;
  shell: 'cmd' | 'powershell';
  cwd?: string;
  pid?: number | null;
  status: 'running' | 'exited' | 'interrupted';
  ownerId?: string;
  ownerLabel?: string;
  provider?: string;
  sessionId?: string;
  createdAt: number;
  updatedAt?: number;
  attached: boolean;
  pinned: boolean;
  exitCode?: number | null;
  cols?: number;
  rows?: number;
}

export interface TerminalDataEvent {
  id: string;
  seq: number;
  data: string;
}

export interface TerminalExitEvent {
  id: string;
  seq?: number;
  code: number | null;
  signal?: number | null;
  endedAt?: number;
}

export interface TerminalAttachResult {
  ok: boolean;
  terminal?: AgentTerminal;
  snapshotAnsi: string;
  snapshotSeq: number;
  error?: string;
}

export interface TerminalMutationResult {
  ok: boolean;
  terminal?: AgentTerminal;
  error?: string;
}

                                                                             
                                                                              
                                                                            
                                                                              
                                                                          
export interface AgentBrowserTarget {
                                                                        
  targetId: string;
  url: string;
  title?: string;
                                                                             
                                                     
  kind: 'bg-tab' | 'ghost' | 'headless' | 'visible';
  sessionId?: string;
  sessionTitle?: string;
                                                                     
  ownerAgentId?: string;
                                                           
  ownerLabel?: string;
                                                                                           
  provider?: string;
                                                           
  audible?: boolean;
                                                  
  muted?: boolean;
  createdAt?: number;
}

                                                                            
                                                                        
export interface UnmanagedWorkerWarning {
  id: string;
                                                                  
  count?: number;
  ts: number;
                                                   
  kind: string;
  provider?: string;
  label: string;
  detail?: string;
}

                                                                         
                                                                               
                                                                    
export interface AppErrorEntry {
  ts: number;
                                                             
  kind: string;
  sessionId?: string;
  provider?: string;
  tool?: string;
  message: string;
  detail?: string;
}

export interface AppFile {
  name: string;
  size: number;
  mtime: number;
}

                                                                              
export type MemoryScopeName = 'user' | 'project' | 'local';
export interface MemoryCoreEntry { index: number; text: string }
export interface MemoryCoreView {
  workspaceDir: string;
  entries: MemoryCoreEntry[];
  chars: number;
  cap: number;
  pctFull: number;
  nearFull: boolean;
}
export interface MemoryKvEntry {
  scope: MemoryScopeName;
  key: string;
  ts: number;
  length: number;
  preview: string;
  source?: string;
  category?: string;
                                                                              
  legacyGlobal: boolean;
}
export interface MemoryEpisodeEntry {
  id: string;
  ts: number;
  title: string;
  summary: string;
  outcome?: string;
  tags: string[];
  sessionId?: string;
  source: 'manual' | 'auto';
}
export interface MemoryCenterOverview {
  core: MemoryCoreView | null;
  kv: MemoryKvEntry[];
  episodes: MemoryEpisodeEntry[];
  episodesTotal: number;
  kvPath: string;
  episodesPath: string;
  memoryDir: string;
}
export interface MemorySearchHit {
  surface: 'core' | 'kv' | 'episode';
  score: number;
  scope?: MemoryScopeName;
  key?: string;
  id?: string;
  title?: string;
  ts?: number;
  snippet: string;
                                                                                    
  fullText?: string;
  source?: string;
  category?: string;
}
export interface MemoryCoreEditResult { ok: boolean; error?: string; before?: string; after?: string; line?: string; already?: boolean }
export interface MemoryExportResult { ok: boolean; canceled?: boolean; error?: string; path?: string; kvCount?: number; episodeCount?: number; coreIncluded?: boolean }
export interface MemoryImportResult { ok: boolean; canceled?: boolean; error?: string; path?: string; kvAdded?: number; kvUpdated?: number; kvKept?: number; episodesAdded?: number; coreAdded?: number; coreSkipped?: boolean }

                                                                               
                                                                               
export type MemoryAutoMode = 'on' | 'episodes' | 'off';
export type MemoryAutoHook = 'turn-end' | 'pre-compact' | 'session-end' | 'manual';
export interface MemoryAutoStatus {
  mode: MemoryAutoMode;
  coreWritesEnabled?: boolean;
  lastRuns?: Partial<Record<MemoryAutoHook, { ts: number; sessionId: string; candidates: number; writes: number }>>;
  auditCount?: number;
  caps?: { episodesPerHook?: number; writesPerDay?: number; corePerDay?: number };
  writes24h?: number;
  undone24h?: number;
  lastRunTs?: number;
  lastHook?: MemoryAutoHook;
}
export interface MemoryBrainCapabilityManifest {
  version: number;
  capabilities: string[];
}
                                                                 
export interface MemoryAutoWrite {
  id: string;
  ts: number;
  sessionId: string;
  workspaceDir: string;
  hook: MemoryAutoHook;
  surface: 'core' | 'kv' | 'episode';
  target: string;
  claim: string;
  category?: string;
  undoneAt?: number;
  pinned?: boolean;
                                                                                    
  promoted?: boolean;
  promotedAt?: number;
  promotedLine?: string;
}
export interface MemoryPromotePayload {
  surface: 'kv' | 'episode' | 'auto' | 'core' | string;
  id?: string;
  scope?: MemoryScopeName;
  key?: string;
  claim?: string;
                                                                                
  target?: string;
  source?: string;
  workspaceDir?: string;
  fullText?: string;
  aliases?: string[];
}
export interface MemoryPinPayload {
  surface: 'core' | 'kv' | 'episode' | 'auto' | string;
  id?: string;
  scope?: MemoryScopeName;
  key?: string;
  index?: number;
  claim?: string;
  target?: string;
  source?: string;
  workspaceDir?: string;
  fullText?: string;
  aliases?: string[];
  pinned: boolean;
}
export interface BrainSearchHit extends MemorySearchHit {
  pinned?: boolean;
                                                                           
  promoted?: boolean;
  promotedAt?: number;
}

                                                                               
export type SkillOrigin = 'project' | 'user' | 'plugin' | 'bundled' | 'marketplace' | 'composed' | string;
export type SkillActivationMode = 'always' | 'glob' | 'auto' | 'manual';
export interface SkillLedgerEntry {
  name: string;
  origin: SkillOrigin;
  mode: SkillActivationMode;
  mtime: number;
  chars: number;
  pages: number;
  readers: string[];
  firstLoadedTs: number;
  lastRefTs: number;
}

                                                                               
export interface WorkspaceBootstrapScan {
  ok?: boolean;
  error?: string;
  workspace: string;
  docs: string[];
  cursorRules: string[];
  hasProjectSkills: boolean;
  bootstrapped: boolean;
  bytesScanned: number;
  capped: boolean;
}
export interface WorkspaceBootstrapImportResult {
  ok: boolean;
  error?: string;
  path?: string;
  imported?: { version: 1; confirmedAt: number; docs: string[]; cursorRules: string[] };
}
export interface AuthStatus {
  signedIn: boolean;
  mode: 'oauth' | 'apiKey' | 'none';
  apiKeySet: boolean;
  savedIdentityCount: number;
  expiresAt?: number;
  scope?: string;
}

                                                                           
                                                                
export interface AccountInfo {
  id: string;
  email?: string;
  label?: string;
  plan?: string;
  role?: string;
  active: boolean;
  expiresAt?: number;
  refreshable: boolean;
}

export interface OpenAIUsageWindow {
  usedPercent: number;
  windowDurationMins?: number | null;
  resetsAt?: number | null;
}

export interface OpenAIUsageSnapshot {
  at: number;
  account?: { type: string; email?: string; planType?: string };
  rateLimits?: {
    limitId?: string | null;
    limitName?: string | null;
    primary?: OpenAIUsageWindow | null;
    secondary?: OpenAIUsageWindow | null;
    credits?: {
      hasCredits?: boolean | null;
      unlimited?: boolean | null;
      balance?: string | number | null;
    } | null;
    individualLimit?: unknown;
    planType?: string | null;
    rateLimitReachedType?: string | null;
  } | null;
  rateLimitsByLimitId?: Record<string, OpenAIUsageSnapshot['rateLimits']> | null;
  rateLimitResetCredits?: { availableCount?: number | null } | null;
}

export interface XaiUsageSnapshot {
  headers: Record<string, string | null>;
  at: number;
  account?: { type: string; email?: string; planType?: string };
  rateLimits?: {
    limitId?: string | null;
    limitName?: string | null;
    primary?: OpenAIUsageWindow | null;
    secondary?: OpenAIUsageWindow | null;
    credits?: {
      hasCredits?: boolean | null;
      unlimited?: boolean | null;
      balance?: string | number | null;
    } | null;
    individualLimit?: unknown;
    planType?: string | null;
    rateLimitReachedType?: string | null;
  } | null;
  rateLimitsByLimitId?: Record<string, XaiUsageSnapshot['rateLimits']> | null;
  rateLimitResetCredits?: { availableCount?: number | null } | null;
}

export interface MoonshotUsageSnapshot {
  headers: Record<string, string | null>;
  at: number;
  account?: { type: string; email?: string; planType?: string };
  rateLimits?: {
    limitId?: string | null;
    limitName?: string | null;
    primary?: OpenAIUsageWindow | null;
    secondary?: OpenAIUsageWindow | null;
    credits?: {
      hasCredits?: boolean | null;
      unlimited?: boolean | null;
      balance?: string | number | null;
    } | null;
    individualLimit?: unknown;
    planType?: string | null;
    rateLimitReachedType?: string | null;
  } | null;
  rateLimitsByLimitId?: Record<string, MoonshotUsageSnapshot['rateLimits']> | null;
  rateLimitResetCredits?: { availableCount?: number | null } | null;
}

export interface OpenAIAuthStatus {
  signedIn: boolean;
  mode?: 'chatgpt' | 'apiKey' | 'unknown';
  email?: string;
  planType?: string;
  requiresOpenaiAuth?: boolean;
  hasSavedAccount?: boolean;
  inferenceVerified?: boolean;
  needsReauth?: boolean;
  codexCliSignedIn?: boolean;
  codexHome?: string;
  error?: string;
}

                                                                              
export interface OpenAIAccountInfo {
  id: string;
  email?: string;
  planType?: string;
  active: boolean;
  addedAt: number;
}

export type CloudProviderAuthId = 'bedrock' | 'vertex';

export interface ProviderAuthConfig {
  provider?: CloudProviderAuthId;
  label?: string;
  region?: string;
  profile?: string;
  projectId?: string;
  location?: string;
  credentialsPath?: string;
}

export interface ProviderAuthStatus {
  provider: CloudProviderAuthId;
  configured: boolean;
  summary: string;
  updatedAt?: number;
  missing: string[];
}

export interface CollabShareStatus {
  running: boolean;
  shareId: string;
  sessionId: string;
  url: string;
  bindHost: string;
  port: number;
  peers: Array<{ peerId: string; connected: boolean; lastSeen: number }>;
}

export interface CollabSignalEnvelope {
  shareId: string;
  peerId: string;
  type: 'offer' | 'answer' | 'candidate' | 'leave';
  payload?: unknown;
}

export interface CollabPeerStatus {
  shareId: string;
  peerId: string;
  connected: boolean;
}

export interface MCPServer {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
                                                                                   
                                                                                       
                                                                                         
  autostart?: boolean;
                                                                                     
                                                                                   
                                                                                    
                                                                                       
  enabled?: boolean;
                                                                                      
                                                                                   
                                                                                            
  url?: string;
  transport?: 'stdio' | 'http';
}

                                                                                  
                                                                                        
export interface ConnectorRuntimeStatus {
  name: string;
  running: boolean;
  tools: number;
  ready: boolean;
  status?: 'ready' | 'starting' | 'failed' | 'dormant' | 'stopped';
  lastStartError?: string | null;
  lastStartAttemptAt?: number;
  startAttempts?: number;
  degraded?: {
    reason: string;
    needsSignIn: boolean;
    retrying: boolean;
    at: number;
  };
  oauth?: {
    refreshable: boolean;
    warning?: string;
  };
  error?: string;
  updatedAt?: number;
}

export type ArtifactStageFormat = 'html' | 'markdown' | 'chart';
export type ArtifactStageSource = 'render-panel' | 'worker-merge' | 'import';

export interface ArtifactStageVersion {
  id: string;
  version: number;
  createdAt: number;
  format: ArtifactStageFormat;
  html?: string;
  markdown?: string;
  chartConfig?: unknown;
  source: ArtifactStageSource;
}

export interface ArtifactStageEntry {
  id: string;
  title: string;
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
  versions: ArtifactStageVersion[];
}

export interface SpaceLink {
  url: string;
  label: string;
}

export interface Space {
  id: string;
  name: string;
  color?: string;
                                                                                 
  sessionIds: string[];
                                              
  folders?: string[];
                                                                           
  links?: SpaceLink[];
  createdAt: number;
  updatedAt?: number;
}

export interface Hook {
  id: string;
  event: 'pre-tool-use' | 'post-tool-use' | 'pre-message-send' | 'post-message-receive' | 'session-start' | 'session-end';
  command: string;
  enabled: boolean;
  matcher?: string;
}

export type RoutineMode = 'inject' | 'spawn-session' | 'autonomous-headless' | 'origin-session';
export type RoutineTriggerType = 'schedule' | 'command' | 'prompt' | 'agent' | 'http' | 'mcp_tool';
export type RoutineTerminalReason = 'iterations' | 'stop-condition' | 'manual' | 'error' | 'safety-cap';

export interface RoutineRunStats {
  day: string;
  count: number;
  cap: number;
  remaining: number;
  updatedAt?: number;
}

export interface Routine {
  id: string;
  name: string;
  schedule: string;
  prompt: string;
  enabled: boolean;
  lastRun?: number;
  triggerType?: RoutineTriggerType;
  triggerPattern?: string;
  httpPath?: string;
  triggerSecret?: string;
  mcpToolName?: string;
  mode?: RoutineMode;
  maxIterations?: number;
  iterationsDone?: number;
  logPath?: string;
  model?: string;
  permissionMode?: PermissionMode;
                                                                               
                                                                              
                                                                                
  originSessionId?: string;
  workspaceDir?: string;
  systemPrompt?: string;
  skills?: string[];
  stopCondition?: string;
  maxRuntimeMs?: number;
  maxToolCalls?: number;
  tokenBudget?: number;
  notifyOnCompletion?: boolean;
  notifyOnFailure?: boolean;
  lastResult?: string;
  pausedAt?: number;
  startedAt?: number;
  terminalAt?: number;
  terminalReason?: RoutineTerminalReason;
  enableTools?: boolean;
}

export interface AutonomousRunStatus {
  routineId: string;
  running: boolean;
  startedAt?: number;
  bytesWritten?: number;
  lastChunkAt?: number;
  iterationsDone: number;
  maxIterations?: number;
  lastResult?: string;
  terminalReason?: RoutineTerminalReason;
  inputTokens?: number;
  outputTokens?: number;
  runtimeCapMs?: number;
  toolCalls?: number;
  toolCallCap?: number;
  tokenBudget?: number;
  tokenTotal?: number;
  lastSafetyStop?: string;
  nextFireAt?: number;
}

export interface SavedApp {
  id: string;
  name: string;
  cwd: string;
  command: string;
  type?: string;
  framework?: string;
  icon?: string;
}

   
                                                                       
                                                                   
                                                                          
                  
   
export type PaneTreeNode =
  | { kind: 'leaf'; sessionId: string }
  | { kind: 'split'; dir: 'horizontal' | 'vertical'; ratio: number; a: PaneTreeNode; b: PaneTreeNode };

   
                                                                             
                                                                            
                                                       
   
export interface Project {
  id: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
  color?: string;
     
                                                                             
                                                                             
     
  homepageUrl?: string;
                                                                                 
  workspaceDir?: string;
}

export interface Folder {
  id: string;
  projectId: string;
  name: string;
  createdAt: number;
}

   
                                                                            
                                                                               
                                                                              
                                                                                
                                                                      
                                                                              
                                                                         
   
export interface Dashboard {
                                                                  
  id: string;
                                                                         
  workspaceDir: string;
                                                                             
  name: string;
                                                                      
  html: string;
                                                    
  icon?: string;
                                                            
  color?: string;
                                                                        
  desc?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PanelLayout {
  hSplit: number;
  vSplit: number;
  browserVisible: boolean;
  codeVisible: boolean;
  chatVisible: boolean;
  scratchpadVisible: boolean;
  leftRailExpanded: boolean;
  topToolbarVisible?: boolean;
  leftSidebarVisible?: boolean;
                                                                                  
  toolbarExpanded?: boolean;
                                                                          
  toolbarPosition?: 'top' | 'left';
     
                                                                               
                                                                                
                                                                               
                                                                              
                     
     
  immersive?: boolean;
                                                                             
  chatTree?: PaneTreeNode | null;
                                                                              
  browserTree?: PaneTreeNode | null;
     
                                                                           
                                                                   
                                                                         
                                                                      
     
  paneSlots?: {
    left: PaneKind;
    topRight: PaneKind;
    bottomRight: PaneKind;
  };
}
export type PaneKind = 'browser' | 'code' | 'chat' | 'scratchpad' | 'none';

export interface LayoutPreset {
  id: string;
  name: string;
  layout: PanelLayout;
}

export interface CustomTheme {
  name: string;
  bgBase: string;
  bgPanel: string;
  bgElevated: string;
  bgInput: string;
  bgHover: string;
  borderSubtle: string;
  border: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
}

                                                                          
export interface AgentControlStatus {
  enabled: boolean;
  controlling: boolean;
  port: number | null;
  pid: number;
  lastAction: string | null;
  lastActionAt: number | null;
}

export interface PermissionRequest {
  id: string;
  toolName: string;
  input: unknown;
  risk: string;
                                                                            
                                                                              
                                                                            
                  
  appPolicy?: ComputerUsePolicyPromptMeta;
}

                                               
export interface ComputerUsePolicyPromptMeta {
  appId: string;
  sensitive: boolean;
  warning?: string;
}
export type ComputerUsePolicyDecision = 'once' | 'always' | 'never';
export interface ComputerUseAppPolicy {
  policy: 'allow-always' | 'deny';
  updatedAt: number;
}
export interface ComputerUseLedgerEntry {
  ts: number;
  tool: string;
  action: string;
  appId: string;
  decision: string;
  mode: string;
  sessionId?: string;
}

export interface ToastMsg {
  id: string;
  title?: string;
  body: string;
  tone?: 'info' | 'success' | 'warn' | 'error';
  ttl?: number;
}

                                                                                  
                                                                    




                                                                      
                                                                           
                                                                             
                                                                                
export interface PortalBrowserTab {
  id: string;
  title: string;
  url: string;
  active: boolean;
  faviconUrl?: string;
}

                                         
export interface PortalBrowserTabs {
  sessionId: string;
  tabs: PortalBrowserTab[];
}

                                                                         
                                                                               
                                                                               
                                                                              
                                                                          
export interface PortalAccessItem {
  id: string;
  name: string;
  enabled: boolean;
  available: boolean;
  viewOnly: boolean;
  scope?: 'session' | 'global';
  detail?: string;
}

                                                                               
export interface PortalAccessCategory {
  note: string;
  items: PortalAccessItem[];
}

                                                                              
                                                                                      
export interface PortalSessionAccess {
  sessionId: string;
                                                                            
                                                                      
  skills: PortalAccessCategory;
                                                                           
                                                                       
  connectors: PortalAccessCategory;
                                                                              
                                                                  
  tools: PortalAccessCategory;
}

                                                 
export interface PortalSessionAccessSetResult {
  ok: boolean;
  error?: string;
                                                                               
  access?: PortalSessionAccess;
}

                                                                   
export interface TokenUsageTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
  thinking: number;
  total: number;
}

                                                                                   
export interface TokenUsageStats {
  today: TokenUsageTotals;
  week: TokenUsageTotals;
  month: TokenUsageTotals;
  lifetime: TokenUsageTotals;
  byProvider: Record<string, TokenUsageTotals>;
  daily: Array<{ date: string; input: number; output: number; total: number }>;
}

export type OrchestratorProvider = 'claude' | 'openai' | 'xai' | 'moonshot';
export interface ProviderHeadroom {
  provider: OrchestratorProvider;
  tokensUsed: number;
  tokenLimit: number | null;
  rateLimitResetMs: number | null;
  workerSlotsTotal: number;
  workerSlotsFree: number;
  status: 'ok' | 'limited' | 'exhausted';
}

export type CompanionPhase = 'idle' | 'running' | 'thinking' | 'question' | 'reply' | 'approval' | 'error';

export interface CompanionSessionSummary {
  id: string;
  title: string;
  model: string;
  provider?: string;
  phase: CompanionPhase;
  contextUsed: number;
  contextLimit: number;
  unread?: boolean;
}

export interface CompanionMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  ts?: number;
  pending?: boolean;
}

export interface CompanionApproval {
  requestId: string;
  title: string;
  toolName: string;
  action: string;
  risk: 'low' | 'high';
  details: string;
}

export interface CompanionState {
  revision: number;
  visible: boolean;
  expanded: boolean;
  pinned: boolean;
  selectedSessionId: string | null;
  streaming: boolean;
  phase: CompanionPhase;
  sessions: CompanionSessionSummary[];
  messages: CompanionMessage[];
  contextUsed: number;
  contextLimit: number;
  pendingQuestion?: string | null;
  approval?: CompanionApproval | null;
  error?: string | null;
}

export interface CompanionApi {
  getState(): Promise<CompanionState>;
  selectSession(sessionId: string): Promise<CompanionState>;
  setExpanded(expanded: boolean): Promise<CompanionState>;
  setPinned(pinned: boolean): Promise<CompanionState>;
  send(payload: { sessionId: string; text: string; clientMsgId: string }): Promise<{ accepted: boolean; error?: string }>;
  stop(sessionId: string): Promise<{ stopped: boolean }>;
  replyApproval(payload: {
    requestId: string;
    decision: 'allow' | 'deny' | 'allow-session';
  }): Promise<{ accepted: boolean }>;
  openMain(sessionId?: string): Promise<void>;
  onState(cb: (state: CompanionState) => void): () => void;
}

declare global {
  interface Window {
    api: {
      settings: {
        get: () => Promise<Record<string, unknown>>;
        set: (data: Record<string, unknown>) => Promise<boolean>;
      };
      persona: {
        get: (sessionId?: string) => Promise<{ dir: string; persona: WorkspacePersona | null }>;
        set: (args: { sessionId?: string; profile?: string; name?: string; clear?: boolean }) => Promise<{ ok: boolean; persona?: WorkspacePersona | null; error?: string }>;
      };
      store: {
        get: () => Promise<{ sessions: Session[] }>;
                                                                                  
                                                                                    
        set: (data: { sessions: Session[] }, meta?: { dirtyIds?: string[]; removedIds?: string[]; allDirty?: boolean }) => Promise<{ ok: boolean; rev: number } | boolean>;
                                                                               
                                                                     
        getSessions: (ids: string[]) => Promise<{ rev: number; sessions: Session[] }>;
                                                                            
        hydrateOlder: (id: string, beforeIndex: number, count: number) => Promise<{ messages: Message[]; startIndex: number }>;
                                                                                   
        getFullMessages: (id: string) => Promise<{ messages: Message[] }>;
                                                                                  
        onSessionsChanged: (cb: (info: {
          rev: number;
          ids: string[];
          removedIds: string[];
          senderWcId: number;
                                                                                                     
          allDirty?: boolean;
        }) => void) => () => void;
      };
      attachment: {
        pick: () => Promise<Attachment[]>;
        read: (path: string) => Promise<Attachment | null>;
                                                                               
        dataUrl: (path: string) => Promise<string | null>;
                                                                               
                                                                              
                                                                               
                                                                        
        fetchActivatedImage: (url: string) => Promise<
          { ok: true; dataUrl: string; bytes: number } | { ok: false; error: string }
        >;
                                                                                      
        videoFrames: (path: string, maxFrames?: number) => Promise<Array<{ media_type: string; data: string }>>;
    videoFramesFromData: (dataB64: string, ext?: string, maxFrames?: number) => Promise<Array<{ media_type: string; data: string }>>;
                                                                                      
        pdfPages: (path: string, maxPages?: number) => Promise<Array<{ media_type: string; data: string; page: number }>>;
                                                                                    
                                                                               
        resolveToolImages: (sessionId: string, callIds: string[]) => Promise<Array<{ callId: string; media_type: string; data: string }>>;
        pathFor: (file: File) => string;
      };
      exporter: {
        saveSession: (payload: { format: ExportFormat; filename: string; content: string }) => Promise<string>;
        openExports: () => Promise<boolean>;
      };
      grok: {
                                                                                    
        realtimeStart: (opts?: { model?: string; voiceId?: string; personaInstruction?: string }) => Promise<{ ok: boolean; error?: string }>;
                                                                                
        realtimeSendAudio: (pcmBase64: string) => void;
                                                                  
        realtimeCommit: () => void;
                                                                           
        realtimeInterrupt: () => void;
                                              
        realtimeStop: () => Promise<void>;
                                                                                                   
        onRealtimeEvent: (cb: (ev: GrokRealtimeEvent) => void) => () => void;
                                                       
        signIn: () => Promise<GrokOAuthStartResult>;
        cancelSignIn: () => Promise<{ ok: boolean; cancelled: boolean }>;
        signOut: () => Promise<{ ok: boolean; error?: string }>;
        status: () => Promise<GrokAuthStatus>;
        onOAuthProgress: (cb: (progress: GrokOAuthProgress) => void) => () => void;
      };
      voice: {
        transcribe: (audioB64: string, ext?: string) => Promise<{ ok: boolean; text?: string; error?: string }>;
      };
      agentTools: {
        list: () => Promise<AgentToolCapability[]>;
        health: () => Promise<ToolHealthSnapshot>;
        clearHealth: () => Promise<boolean>;
      };
      processes: {
        list: () => Promise<ProcessSnapshot[]>;
        logs: (id: string, tailLines?: number) => Promise<{ ok: boolean; name?: string; status?: string; exitCode?: number | null; output?: string; error?: string }>;
        stop: (id: string) => Promise<{ ok: boolean; error?: string }>;
      };
                                                                           
                                                                               
                                                                  
      procs: {
        list: () => Promise<ProcEntry[]>;
        clearExited: () => Promise<{ ok: boolean; cleared: number }>;
        kill: (id: string) => Promise<{ ok: boolean; error?: string }>;
                                                                                               
        getConfig: () => Promise<{ autoKillIdle: boolean; autoKillIdleMs: number }>;
        setConfig: (patch: { autoKillIdle?: boolean; autoKillIdleMs?: number }) => Promise<{ ok: boolean; autoKillIdle: boolean; autoKillIdleMs: number }>;
                                                                                          
        pin: (id: string, on: boolean) => Promise<{ ok: boolean; error?: string }>;
                                                                                        
        onChanged: (cb: () => void) => () => void;
      };
      mcp: {
        listConfig: () => Promise<{ servers: MCPServer[] }>;
        saveConfig: (cfg: { servers: MCPServer[] }) => Promise<boolean>;
        importDesktop: () => Promise<{ ok: boolean; count?: number; error?: string }>;
                                                                                                                        
        importFromClaudeCode: () => Promise<{ added: string[]; existing: string[]; error?: string }>;
        start: (name: string) => Promise<{ ok: boolean; tools?: number; error?: string }>;
        stop: (name: string) => Promise<{ ok: boolean }>;
        status: () => Promise<ConnectorRuntimeStatus[]>;
        call: (server: string, tool: string, args: unknown) => Promise<{ ok: boolean; result?: any; error?: string }>;
                                                                                           
                                                                                          
        onStatusChanged: (cb: () => void) => () => void;
      };
	      skills: {
	        list: () => Promise<Array<{ name: string; path: string; readme: string; enabled: boolean; description?: string; mtime?: number }>>;
	                                                                                                             
	        importFromClaudeCode: () => Promise<{ imported: string[]; skipped: string[]; error?: string }>;
	                                                                                                                      
	        syncFromFolder: () => Promise<{ synced: string[]; error?: string; canceled?: boolean }>;
        setEnabled: (name: string, enabled: boolean) => Promise<boolean>;
        delete: (name: string) => Promise<boolean>;
        installFromUrl: (url: string, name?: string) => Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        installFromMarketplace: (repo: string, skillName: string) => Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        compose: (spec: { name: string; description?: string; instructions: string; allowedTools?: string[] }) =>
          Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        openDir: () => Promise<boolean>;
                                                                               
        sessionLedger: (sessionId: string) => Promise<SkillLedgerEntry[]>;
        setMode: (
          name: string,
          mode: SkillActivationMode | null,
          opts?: { origin?: string; sessionId?: string },
        ) => Promise<{ ok: boolean; name?: string; origin?: string; mode?: SkillActivationMode; error?: string }>;
        onLedgerChanged: (cb: (info: { sessionId: string }) => void) => () => void;
      };
      devSession: {
        startupContext: (input: { sessionId: string; workspaceDir: string }) => Promise<{
          text: string;
          receipt: string;
          openRequestCount: number;
          suppressed?: true;
        }>;
      };
      plugins: {
        list: () => Promise<Array<{ name: string; path: string; manifest: any; enabled: boolean; sourceUrl?: string; manifestError?: string }>>;
        setEnabled: (name: string, enabled: boolean) => Promise<boolean>;
        delete: (name: string) => Promise<boolean>;
        installFromUrl: (url: string, name?: string) => Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        previewFile: () => Promise<{
          ok: boolean;
          mode?: 'install' | 'update';
          error?: string;
          sourcePath?: string;
          sourceUrl?: string;
          safeName?: string;
          ext?: string;
          alreadyInstalled?: boolean;
          manifest?: Record<string, unknown> | null;
          currentManifest?: Record<string, unknown> | null;
          currentVersion?: unknown;
          nextVersion?: unknown;
          expectedCurrentManifestHash?: string;
          stagedDir?: string;
          userConfigFields?: Array<{
            key: string;
            type: 'string' | 'number' | 'boolean' | 'directory' | 'file';
            title: string;
            description?: string;
            required: boolean;
            sensitive: boolean;
            multiple: boolean;
            min?: number;
            max?: number;
            defaultValue?: string | number | boolean | string[];
          }>;
        }>;
        commitPreview: (opts: {
          stagedDir: string;
          safeName: string;
          sourcePath: string;
          ext: string;
          userConfig?: Record<string, string | number | boolean | string[]>;
        }) =>
          Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        previewUpdate: (name: string, sourceUrl?: string) => Promise<{
          ok: boolean;
          mode?: 'install' | 'update';
          error?: string;
          sourceUrl?: string;
          safeName?: string;
          manifest?: Record<string, unknown> | null;
          currentManifest?: Record<string, unknown> | null;
          currentVersion?: unknown;
          nextVersion?: unknown;
          expectedCurrentManifestHash?: string;
          stagedDir?: string;
        }>;
        commitUpdatePreview: (opts: {
          stagedDir: string;
          safeName: string;
          sourceUrl?: string;
          expectedCurrentManifestHash?: string;
        }) => Promise<{ ok: boolean; name?: string; path?: string; error?: string }>;
        runSandboxed: (name: string, input?: unknown) => Promise<{
          ok: boolean;
          name?: string;
          entry?: string;
          result?: unknown;
          logs?: Array<{ level: 'log' | 'warn' | 'error'; text: string }>;
          durationMs?: number;
          error?: string;
        }>;
        marketplace: () => Promise<{
          items: Array<{
            name: string;
            title: string;
            description: string;
            url: string;
            category: string;
            source?: 'bundled' | 'registry' | 'github';
            stars?: number;
          }>;
        }>;
        openDir: () => Promise<boolean>;
      };
      github: {
        list: () => Promise<GithubAccountInfo[]>;
        status: () => Promise<{ count: number; active: GithubAccountInfo | null }>;
        add: (token: string) => Promise<{ ok: boolean; login?: string; error?: string }>;
        setActive: (id: string) => Promise<{ ok: boolean; error?: string }>;
        remove: (id: string) => Promise<{ ok: boolean }>;
        signIn: () => Promise<{ ok: boolean; userCode?: string; verificationUri?: string; configured?: boolean; error?: string }>;
        cancelSignIn: () => Promise<{ ok: boolean }>;
      };
      git: {
        status: (cwd: string) => Promise<{ branch: string | null; files: Array<{ status: string; path: string }>; error: string | null } | null>;
        summary: (cwd: string) => Promise<{ branch: string | null; ahead: number; behind: number; dirty: number; added: number; removed: number } | null>;
        branches: (cwd: string) => Promise<Array<{ name: string; current: boolean }>>;
        log: (cwd: string, limit?: number) => Promise<Array<{ sha: string; message: string }>>;
        diff: (cwd: string, filePath?: string) => Promise<string>;
        show: (cwd: string, ref: string, filePath: string) => Promise<{ ok: boolean; error?: string; content: string }>;
        commit: (cwd: string, message: string) => Promise<{ ok: boolean; output: string }>;
        checkout: (cwd: string, branch: string) => Promise<{ ok: boolean; output: string }>;
        worktreeList: (cwd: string) => Promise<{ ok: boolean; worktrees: Array<{ path: string; head?: string; branch?: string; detached?: boolean }>; error?: string }>;
        defaultBranch: (cwd: string) => Promise<{ ok: boolean; ref: string }>;
        worktreeAdd: (cwd: string, opts: { targetPath: string; newBranch: string; fromDefault?: boolean }, jobId: string) => Promise<{ ok: boolean; output?: string; error?: string; path?: string; branch?: string; base?: string; aborted?: boolean }>;
        worktreeStop: (jobId: string) => Promise<boolean>;
        worktreeRemove: (cwd: string, wtPath: string, force?: boolean) => Promise<{ ok: boolean; error?: string }>;
        blame: (
          cwd: string,
          filePath: string,
        ) => Promise<{
          ok: boolean;
          error?: string;
          lines: Array<{ line: number; sha: string; author: string; ts: number; content: string }>;
        }>;
        stageHunk: (cwd: string, patch: string) => Promise<{ ok: boolean; output: string }>;
        applyPatch: (
          cwd: string,
          patch: string,
          opts?: { staged?: boolean; check?: boolean; reverse?: boolean },
        ) => Promise<{ ok: boolean; output: string }>;
        mergeFile: (
          cwd: string,
          sources: { base: string; ours: string; theirs: string },
        ) => Promise<{ ok: boolean; error?: string; conflicts?: number; content: string }>;
        hunks: (
          cwd: string,
          opts?: { staged?: boolean },
        ) => Promise<{
          ok: boolean;
          error?: string;
          files: Array<{
            path: string;
            header: string;
            hunks: Array<{
              header: string;
              body: string;
              oldStart: number;
              oldLines: number;
              newStart: number;
              newLines: number;
            }>;
          }>;
        }>;
        createPR: (
          cwd: string,
          opts: { title: string; body?: string; base?: string; draft?: boolean },
        ) => Promise<{ ok: boolean; output: string }>;
      };
      memory: {
        list: () => Promise<AppFile[]>;
        read: (name: string) => Promise<string | null>;
        write: (name: string, content: string) => Promise<boolean>;
        delete: (name: string) => Promise<boolean>;
        open: () => Promise<boolean>;
        centerOverview: () => Promise<MemoryCenterOverview>;
        centerSearch: (query: string, k?: number) => Promise<{ hits: MemorySearchHit[] }>;
        coreEdit: (action: 'append' | 'replace' | 'evict', selector: { match?: string; index?: number }, text?: string) => Promise<MemoryCoreEditResult>;
        kvDelete: (scope: MemoryScopeName, key: string) => Promise<{ ok: boolean; error?: string }>;
        exportAll: () => Promise<MemoryExportResult>;
        importAll: () => Promise<MemoryImportResult>;
                                                                                                                                               
        autoStatus?: () => Promise<MemoryAutoStatus>;
        brainCapabilities?: () => Promise<MemoryBrainCapabilityManifest>;
        setAutoMode?: (mode: MemoryAutoMode) => Promise<{ ok: boolean; mode?: MemoryAutoMode; coreWritesEnabled?: boolean; error?: string }>;
        listAutoWrites?: (limit?: number, sessionId?: string) => Promise<MemoryAutoWrite[]>;
                                                        
        getAutoWrites?: (limit?: number) => Promise<{ writes: MemoryAutoWrite[] }>;
        undoAutoWrite?: (id: string) => Promise<{ ok: boolean; error?: string }>;
        captureNow?: (sessionId?: string) => Promise<{ ok: boolean; mode?: MemoryAutoMode; candidates?: number; writes?: number; reason?: string; error?: string }>;
        brainSearch?: (query: string, k?: number) => Promise<{ hits: BrainSearchHit[] }>;
        promote?: (payload: MemoryPromotePayload) => Promise<{ ok: boolean; error?: string; already?: boolean; line?: string; promotedAt?: number }>;
        pin?: (payload: MemoryPinPayload) => Promise<{ ok: boolean; error?: string; pinned?: boolean }>;
                                                                                   
        onAutoModeChanged?: (cb: (mode: MemoryAutoMode) => void) => () => void;
                                                                                                           
        onAutoWritesChanged?: (cb: (entry: MemoryAutoWrite | null) => void) => () => void;
      };
      trust: {
        list: () => Promise<string[]>;
        add: () => Promise<string | null>;
        remove: (path: string) => Promise<boolean>;
      };
         
                                                                            
                                                                               
                                                             
         
      connectorGrant: {
        list: () => Promise<ConnectorSpendGrant[]>;
        set: (connector: string, granted: boolean) =>
          Promise<{ ok: boolean; grant?: ConnectorSpendGrant | null; error?: string }>;
      };
                                                                                         
      deployReceipt: {
        list: () => Promise<TrustedDeployReceipt[]>;
        revoke: (id: string) =>
          Promise<{ ok: boolean; receipts?: TrustedDeployReceipt[]; error?: string }>;
      };
      app: {
        version: () => Promise<string>;
                                                                                                  
        lastExitDiagnosis: () => Promise<{
          kind: 'orderly' | 'update' | 'native-abort' | 'renderer-crash' | 'hang' | 'unknown';
          whenISO: string | null;
          detail: string;
          hint?: string;
          sessionsSafe: boolean;
                                                                                          
          inFlightReplyMayBeTruncated?: boolean;
        }>;
        channelInfo: () => Promise<{
          channel: 'prod' | 'dev';
          packageName: string;
          displayName: string;
          userDataName: string;
          appUserModelId: string;
          version: string;
          buildId?: string;
          sourceCommit?: string | null;
          packagedAt?: string;
        }>;
        updateStatus: () => Promise<{
          current: string;
          currentBuildId?: string | null;
          latest: string;
          latestBuildId?: string;
          channel: 'prod' | 'dev';
          hasUpdate: boolean;
          checking?: boolean;
          staged?: boolean;
          stagedPath?: string;
          rollbackAvailable?: boolean;
          rollbackPath?: string;
          releaseNotes?: string;
          manifestSource?: string;
          artifactSha256?: string;
          error?: string;
        }>;
        stageUpdate: () => Promise<{
          current: string;
          latest: string;
          channel: 'prod' | 'dev';
          hasUpdate: boolean;
          error?: string;
          staged?: boolean;
          stagedPath?: string;
        }>;
        applyUpdate: () => Promise<{ ok: boolean; error?: string; restarting?: boolean }>;
        rollbackUpdate: () => Promise<{ ok: boolean; error?: string; restarting?: boolean }>;
        onUpdaterState: (
          cb: (state: {
            state: string;
            message?: string;
            error?: string;
            releaseNotes?: string;
            releaseName?: string;
            version?: string;
            phase?: 'scan' | 'copy' | 'hash' | 'complete';
            bytesDone?: number;
            bytesTotal?: number;
            filesDone?: number;
            filesTotal?: number;
          }) => void,
        ) => () => void;
        releaseHistory: () => Promise<ReleaseHistoryResult>;
        openUserData: () => Promise<boolean>;
        openChromeConnector: () => Promise<{ ok: boolean; path?: string; error?: string }>;
      };
      compaction?: {
        requestYield: (
          sessionId: string,
          requestId: string,
        ) => Promise<{ ok: boolean; error?: string }>;
      };
      contextIntelligence: {
                                                                         
        inspect: (sessionId: string) => Promise<ContextInspectorSnapshot>;
      };
      backup: {
        exportUserData: () => Promise<{ ok: boolean; canceled?: boolean; path?: string; files?: number; bytes?: number; error?: string }>;
        restoreUserData: () => Promise<{ ok: boolean; canceled?: boolean; path?: string; files?: number; preRestorePath?: string; error?: string }>;
      };
      sync: {
        exportEncrypted: (passphrase: string) => Promise<{ ok: boolean; canceled?: boolean; path?: string; files?: number; bytes?: number; error?: string }>;
        importEncrypted: (passphrase: string) => Promise<{ ok: boolean; canceled?: boolean; path?: string; files?: number; preRestorePath?: string; createdAt?: string; error?: string }>;
      };
      collab: {
        start: (opts: { sessionId: string; bindHost?: string }) => Promise<{ ok: boolean; share?: CollabShareStatus; error?: string }>;
        stop: (shareId?: string) => Promise<{ ok: boolean; error?: string }>;
        status: () => Promise<{ ok: boolean; shares: CollabShareStatus[]; error?: string }>;
        sendSignal: (signal: CollabSignalEnvelope) => Promise<{ ok: boolean; error?: string }>;
        onSignal: (cb: (signal: CollabSignalEnvelope) => void) => () => void;
        onPeerStatus: (cb: (info: CollabPeerStatus) => void) => () => void;
      };
      theme: { set: (mode: ThemeMode) => Promise<boolean> };
      window: {
        minimize: () => Promise<void>;
        maximize: () => Promise<void>;
        close: () => Promise<void>;
        notify: (payload: { title: string; body: string; silent?: boolean }) => Promise<void>;
        newWindow: () => Promise<boolean>;
        openSessionWindow: (sessionId: string) => Promise<boolean>;
        openMissionControlWindow: () => Promise<boolean>;
        setIncognitoMode: (on: boolean) => Promise<boolean>;
        setContentProtection: (on: boolean) => Promise<boolean>;
        onIncognitoChanged: (cb: (on: boolean) => void) => () => void;
      };
      clipboard: {
                                                                                       
                                                                                      
                                                                   
        readImage: () => Promise<ClipboardImageResult>;
        writeText: (text: string) => Promise<boolean>;
        readText: () => Promise<string>;
      };
      account: {
        profile: () => Promise<{ ok: boolean; profile?: any; tokenInfo?: { scope?: string; expiresAt: number; refreshable: boolean }; error?: string }>;
        organizations: () => Promise<{ ok: boolean; data?: any; error?: string }>;
        usage: (orgId?: string) => Promise<{ ok: boolean; data?: any; error?: string }>;
        rateLimits: () => Promise<{ ok: boolean; data?: Record<string, string | null>; error?: string }>;
      };
      usage: {
                                                                                                    
        stats: () => Promise<TokenUsageStats>;
        clear: () => Promise<boolean>;
                                                                                                            
        forecast: () => Promise<{
          ok: boolean;
          at: number;
          windows: Array<{
            key: string;
            label: string;
            forecast: {
              usedPct: number;
              burnPctPerHour: number;
              hitAtMs: number | null;
              resetAtMs: number | null;
              etaMs: number | null;
              willHitBeforeReset: boolean;
              confidence: 'high' | 'low' | 'none';
              label: string;
            };
          }>;
        }>;
        get: () => Promise<{ headers: Record<string, string | null>; at: number } | null>;
        onChanged: (cb: (info: { headers: Record<string, string | null>; at: number }) => void) => () => void;
        openai: {
          get: () => Promise<OpenAIUsageSnapshot | null>;
          onChanged: (cb: (info: OpenAIUsageSnapshot) => void) => () => void;
        };
        xai: {
          get: () => Promise<XaiUsageSnapshot | null>;
          onChanged: (cb: (info: XaiUsageSnapshot) => void) => () => void;
        };
        moonshot: {
          get: () => Promise<MoonshotUsageSnapshot | null>;
          onChanged: (cb: (info: MoonshotUsageSnapshot) => void) => () => void;
        };
      };
      orchestrator: {
        headroom: (sessionId?: string) => Promise<ProviderHeadroom[]>;
      };
      openai: {
        status: () => Promise<OpenAIAuthStatus>;
        accounts: {
          list: () => Promise<{ accounts: OpenAIAccountInfo[]; error?: string }>;
          add: () => Promise<{ ok: boolean; account?: OpenAIAccountInfo; error?: string }>;
          switch: (id: string) => Promise<{ ok: boolean; error?: string }>;
          remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
        };
        rateLimits: () => Promise<OpenAIUsageSnapshot | null>;
        consumeRateLimitResetCredit: () => Promise<{ ok: boolean; data?: OpenAIUsageSnapshot; error?: string }>;
        deleteThread: (threadId: string) => Promise<{ ok: boolean; error?: string }>;
        archiveThread: (threadId: string) => Promise<{ ok: boolean; error?: string }>;
        unarchiveThread: (threadId: string) => Promise<{ supported: boolean; ok: boolean; error?: string }>;
                                                                                 
                                                                                   
        startReview: (params: {
          threadId: string;
          target?:
            | { type: 'uncommittedChanges' }
            | { type: 'baseBranch'; branch: string }
            | { type: 'commit'; sha: string; title?: string }
            | { type: 'custom'; instructions: string };
          delivery?: 'inline';
        }) => Promise<{ supported: boolean; ok: boolean; result?: unknown; error?: string }>;
                                                                   
                                                               
                                                                        
                                                         
        compactThread: (params: { threadId: string }) => Promise<{ supported: boolean; ok: boolean; healed?: boolean; result?: unknown; error?: string }>;
                                                                            
                                                                             
                                                               
        compactSessionThread: (params: { sessionId: string }) => Promise<{ ok: boolean; healed?: boolean; error?: string }>;
        forkThread: (params: { threadId: string }) => Promise<{ supported: boolean; ok: boolean; result?: unknown; error?: string }>;
        setGoal: (params: { threadId: string; goal: string }) => Promise<{ supported: boolean; ok: boolean; result?: unknown; error?: string }>;
        clearGoal: (params: { threadId: string }) => Promise<{ supported: boolean; ok: boolean; result?: unknown; error?: string }>;
        signIn: () => Promise<{ ok: boolean; authUrl?: string; verificationUrl?: string; userCode?: string; error?: string }>;
      };
      providerAuth: {
        status: () => Promise<{ ok: boolean; providers: Record<CloudProviderAuthId, ProviderAuthStatus>; error?: string }>;
        save: (provider: CloudProviderAuthId, config: ProviderAuthConfig) => Promise<{ ok: boolean; status?: ProviderAuthStatus; error?: string }>;
        clear: (provider: CloudProviderAuthId) => Promise<{ ok: boolean; status?: ProviderAuthStatus; error?: string }>;
      };
      auth: {
        status: () => Promise<AuthStatus>;
        signIn: () => Promise<{ ok: boolean; error?: string }>;
        signOut: () => Promise<boolean>;
      };
      accounts: {
        list: () => Promise<{ accounts: AccountInfo[] }>;
        add: () => Promise<{ ok: boolean; account?: AccountInfo; error?: string }>;
        switch: (id: string) => Promise<{ ok: boolean; error?: string }>;
        remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
      };
      routine: {
        validate: (schedule: string) => Promise<{ valid: boolean; nextDelayMs: number; error?: string }>;
        stats: () => Promise<RoutineRunStats>;
        trigger: (payload: { id?: string; name?: string; source?: string; input?: string }) =>
          Promise<{ ok: boolean; routineId?: string; name?: string; mode?: string; error?: string }>;
        onFire: (cb: (info: { id: string; name: string; prompt: string }) => void) => () => void;
        onSpawnSession: (cb: (info: { id: string; name: string; prompt: string }) => void) => () => void;
        onOriginSend: (cb: (info: { id: string; name: string; prompt: string; sessionId?: string }) => void) => () => void;
      };
      autonomous: {
        run: (opts: {
          routineId: string;
          name?: string;
          prompt: string;
          model: string;
          permissionMode?: PermissionMode;
          systemPrompt?: string;
          skills?: string[];
          enableTools?: boolean;
          maxRuntimeMs?: number;
          maxToolCalls?: number;
          tokenBudget?: number;
          notifyOnCompletion?: boolean;
          notifyOnFailure?: boolean;
        }) => Promise<{ ok: boolean; output?: string; tokens?: { in: number; out: number }; error?: string }>;
        cancel: (routineId: string) => Promise<boolean>;
        logTail: (routineId: string, lines?: number) => Promise<string>;
        list: () => Promise<AutonomousRunStatus[]>;
      };
      remoteControl: {
        start: (opts: { name?: string; cwd?: string; cabSessionId?: string }) => Promise<{
          id: string;
          pid?: number;
          sessionUrl?: string;
          status: 'starting' | 'live' | 'exited' | 'error';
          startedAt: number;
          exitedAt?: number;
          exitCode?: number | null;
          recentLog: string[];
          error?: string;
          cabSessionId?: string;
          cwd?: string;
          bin?: string;
        }>;
        stop: (id: string) => Promise<boolean>;
        list: () => Promise<Array<{ id: string; pid?: number; sessionUrl?: string; status: string; startedAt: number; recentLog: string[]; error?: string; cabSessionId?: string; cwd?: string; bin?: string }>>;
        log: (id: string, lastN?: number) => Promise<string[]>;
        detect: () => Promise<{ found: boolean; path: string | null }>;
        key: (id: string, ch: string) => Promise<boolean>;
        onUpdate: (cb: (info: { sessionId: string; payload: any }) => void) => () => void;
        onExit: (cb: (info: { sessionId: string; payload: any }) => void) => () => void;
      };
      mobile: {
        start: (opts?: number | { port?: number; bindHost?: string }) => Promise<{
          ok: boolean;
          port?: number;
          url?: string;
          lanUrl?: string;
          localUrl?: string;
          pairingToken?: string;
          pairingExpiresAt?: number;
          error?: string;
        }>;
        stop: () => Promise<{ ok: boolean; error?: string }>;
        status: () => Promise<{
          running: boolean;
          port?: number;
          url?: string;
          lanUrl?: string;
          localUrl?: string;
          pairingToken?: string;
          pairingExpiresAt?: number;
        }>;
        rotateToken: () => Promise<{
          ok: boolean;
          pairingToken?: string;
          url?: string;
          lanUrl?: string;
          localUrl?: string;
          error?: string;
        }>;
        onRemotePrompt: (cb: (info: { sessionId: string; prompt: string; mode?: 'send' | 'steer'; liveRequestId?: string | null; attachments?: Array<{ name: string; mime: string; dataUrl: string }> }) => void) => () => void;
        notifyReady?: () => void;
        onPortalPing?: (cb: () => void) => () => void;
        onRemoteSet: (cb: (info: { kind: 'chatControl'; sessionId: string; value: any }) => void) => () => void;
        onPortalRequest: (cb: (req: { reqId: string; kind: string; payload?: any }) => void) => () => void;
        portalRespond: (reqId: string, data: unknown) => void;
      };
      mobilePortal: {
        get: () => Promise<{ status?: string; clients?: number; device?: string; enabled?: boolean; relayUrl?: string; deviceName?: string; email?: string; signedIn?: boolean; autoStart?: boolean; lastPresenceAt?: number | null; lastRequestAt?: number | null; presenceFresh?: boolean }>;
        setEnabled: (on: boolean) => Promise<{ ok: boolean; error?: string }>;
        save: (patch: { relayUrl?: string; deviceName?: string; autoStart?: boolean }) => Promise<{ ok: boolean; relayUrl?: string; deviceName?: string; autoStart?: boolean; enabled?: boolean; signedIn?: boolean }>;
        signIn: (email: string, password: string) => Promise<{ ok: boolean; email?: string; error?: string }>;
        signOut: () => Promise<{ ok: boolean }>;
        forwardUserMessage: (sessionId: string, msg: { id: string; text?: string; attachments?: Array<{ name?: string; mime?: string; type?: string }> }) => Promise<{ ok: boolean }>;
        onStatus: (cb: (info: { status: string; clients: number; device: string; error?: string }) => void) => () => void;
      };
      agentControl: {
        status: () => Promise<AgentControlStatus>;
        setEnabled: (on: boolean) => Promise<AgentControlStatus & { ok?: boolean; error?: string }>;
        onStatus: (cb: (info: AgentControlStatus) => void) => () => void;
      };
      autostart: {
        get: () => Promise<{ ok: boolean; enabled?: boolean; packaged?: boolean; error?: string }>;
        set: (enabled: boolean) => Promise<{ ok: boolean; enabled?: boolean; error?: string }>;
      };
      push: {
        get: () => Promise<{ ok: boolean; enabled: boolean; topic: string; server: string }>;
        set: (patch: { enabled?: boolean; topic?: string; server?: string }) => Promise<{ ok: boolean; enabled?: boolean; topic?: string; server?: string; error?: string }>;
        test: () => Promise<{ ok: boolean; status?: number; error?: string }>;
      };
      permission: {
        compareAndSwap: (command: {
          sessionId: string;
          expectedEpoch: number;
          mode: PermissionMode;
          currentMode: PermissionMode;
        }) => Promise<PermissionAuthorityReceipt>;
        onChanged: (cb: (receipt: PermissionAuthorityReceipt) => void) => () => void;
        onRequest: (cb: (info: PermissionRequest) => void) => () => void;
        onDismiss: (cb: (info: { id: string }) => void) => () => void;
        respond: (id: string, decision: 'allow' | 'deny', appDecision?: ComputerUsePolicyDecision) => Promise<boolean>;
      };
      computerUsePolicy: {
        list: () => Promise<{ ok: boolean; apps: Record<string, ComputerUseAppPolicy> }>;
        set: (appId: string, policy: 'allow-always' | 'deny' | null) => Promise<{ ok: boolean; apps?: Record<string, ComputerUseAppPolicy>; error?: string }>;
        ledger: (limit?: number) => Promise<{ ok: boolean; entries: ComputerUseLedgerEntry[] }>;
      };
      companion: CompanionApi;
      browser: {
        setPhoneView: (webContentsId: number, on: boolean) => Promise<BrowserPhoneViewReceipt>;
    setTabUA: (webContentsId: number, mode: string) => Promise<{ ok: boolean; error?: string; mode?: string }>;
        bindPaneToSession: (sessionId: string, webContentsId: number) => Promise<boolean>;
        unbindPane: (webContentsId: number) => Promise<boolean>;
        screenshot: () => Promise<string | null | { error: string }>;
        savePdf: (webContentsId: number, sourceUrl?: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
        exec: (code: string) => Promise<{ ok: boolean; result?: unknown; error?: string }>;
        clearCookies: () => Promise<boolean>;
        clearCache: () => Promise<boolean>;
        clearSiteData: (url: string) => Promise<{ ok: boolean; host?: string; base?: string; removed?: number; error?: string }>;
        signalActivity: (sessionId: string) => void;
        openExternal: (url: string) => Promise<boolean>;
        installUnpackedExtension: () => Promise<BrowserExtensionInstallResult>;
        installExtensionPackage: () => Promise<BrowserExtensionInstallResult>;
        installFromWebStore: (id: string) => Promise<BrowserExtensionInstallResult>;
        listExtensions: () => Promise<BrowserExtensionItem[]>;
        removeExtension: (id: string) => Promise<{ ok: boolean; error?: string }>;
        openExtensionsDir: () => Promise<boolean>;
        openExtensionPopup: (id: string, anchor?: { x?: number; y?: number }) => Promise<{ ok: boolean; toggled?: boolean; error?: string }>;
        onExtensionsChanged: (cb: () => void) => () => void;
        route: {
          getState: () => Promise<ManagedBrowserRouteState>;
          getCatalog: () => Promise<ManagedBrowserRouteLocation[]>;
          apply: (input: ManagedBrowserRouteAssignmentInput) => Promise<ManagedBrowserRouteState>;
          disable: (input: ManagedBrowserRouteDisableInput) => Promise<ManagedBrowserRouteState>;
          refresh: () => Promise<ManagedBrowserRouteState>;
          profiles: () => Promise<ManagedBrowserRouteProfile[]>;
          bindVisibleTab: (input: { sessionId: string; tabId: string }) => Promise<ManagedBrowserRouteBinding>;
          releaseVisibleTab: (input: { sessionId: string; tabId: string }) => Promise<void>;
          onChanged: (cb: (state: ManagedBrowserRouteState) => void) => () => void;
        };
        downloads: {
          list: () => Promise<BrowserDownload[]>;
          open: (id: string) => Promise<{ ok: boolean; error?: string }>;
          reveal: (id: string) => Promise<{ ok: boolean; error?: string }>;
          cancel: (id: string) => Promise<{ ok: boolean; error?: string }>;
          clear: () => Promise<{ ok: boolean }>;
          onUpdate: (cb: (list: BrowserDownload[]) => void) => () => void;
        };
        permissions: {
          respond: (id: string, decision: 'allow' | 'deny', remember?: boolean) => Promise<{ ok: boolean }>;
          reset: () => Promise<{ ok: boolean }>;
          onRequest: (cb: (req: { id: string; origin: string; permission: string }) => void) => () => void;
        };
      };
      hooks: {
        fire: (event: string, payload?: { tool?: string }) => Promise<boolean>;
      };
      deepLink: {
        onUrl: (cb: (url: string) => void) => () => void;
      };
      history: {
        get: () => Promise<{ entries: Array<{ id: string; url: string; title?: string; kind: 'web' | 'app' | 'project'; ts: number; sessionId?: string }> }>;
        add: (entry: { url: string; title?: string; kind: 'web' | 'app' | 'project'; sessionId?: string }) => Promise<boolean>;
        clear: () => Promise<boolean>;
        delete: (id: string) => Promise<boolean>;
      };
      projects: {
        list: () => Promise<{ projects: Project[]; folders: Folder[] }>;
        create: (name: string, description?: string, color?: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
        update: (id: string, patch: Partial<Project>) => Promise<{ ok: boolean; error?: string }>;
        delete: (id: string) => Promise<{ ok: boolean }>;
        onChanged: (cb: () => void) => () => void;
      };
      brain: {
        open: (workspaceDir: string) => Promise<{
          ok: boolean;
          vaultPath?: string;
          obsidianUri?: string;
          obsidianInstalled?: boolean;
          opened?: boolean;
          method?: string;
          folderOpened?: boolean;
          indexPath?: string;
          downloadUrl?: string;
          hint?: string;
          error?: string;
        }>;
      };
                                                                           
                                                                                  
                                                                                 
      dashboards: {
        list: () => Promise<{ dashboards: Dashboard[] }>;
        get: (workspaceDir: string) => Promise<{ ok: boolean; dashboard?: Dashboard | null }>;
                                                                        
        rename: (id: string, name: string) => Promise<{ ok: boolean; error?: string }>;
        remove: (id: string) => Promise<{ ok: boolean; error?: string }>;
                                                                                           
        create: (opts?: { name?: string; workspaceDir?: string }) => Promise<{ ok: boolean; id?: string; error?: string }>;
                                                                             
        importFile: (opts?: { workspaceDir?: string }) => Promise<{ ok: boolean; id?: string; canceled?: boolean; error?: string }>;
                                                     
        duplicate: (id: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
        onChanged: (cb: () => void) => () => void;
      };
      folders: {
        create: (projectId: string, name: string) => Promise<{ ok: boolean; id?: string; error?: string }>;
        update: (id: string, patch: Partial<Folder>) => Promise<{ ok: boolean; error?: string }>;
        delete: (id: string) => Promise<{ ok: boolean }>;
      };
      notifications: {
        getPolicy: () => Promise<NotificationPolicy>;
        setPolicy: (policy: NotificationPolicy) => Promise<NotificationPolicy>;
        list: (limit?: number) => Promise<AppNotification[]>;
        markAllRead: () => Promise<boolean>;
        clear: () => Promise<boolean>;
        onAdded: (cb: (entry: AppNotification) => void) => () => void;
      };
      subagentJobs: {
        history: (limit?: number) => Promise<DurableSubagentJobRecord[]>;
        get: (id: string) => Promise<DurableSubagentJobRecord | null>;
      };
      actionLedger: {
        list: (filter?: ActionLedgerFilter) => Promise<ActionLedgerEntry[]>;
      };
      offline: {
        get: () => Promise<OfflineState>;
        onOffline: (cb: (state: OfflineState) => void) => () => void;
      };
      network: {
        list: (opts?: { webContentsId?: number }) => Promise<
          Array<{
            id: string;
            webContentsId: number;
            ts: number;
            method: string;
            url: string;
            resourceType: string;
            status?: number;
            statusLine?: string;
            fromCache?: boolean;
            bytes?: number;
            durationMs?: number;
            error?: string;
          }>
        >;
                                                                                                          
        setCapture: (on: boolean) => Promise<boolean>;
        clear: (opts?: { webContentsId?: number }) => Promise<boolean>;
        onEvent: (
          cb: (ev: {
            id: string;
            webContentsId: number;
            ts: number;
            method: string;
            url: string;
            resourceType: string;
            status?: number;
            statusLine?: string;
            fromCache?: boolean;
            bytes?: number;
            durationMs?: number;
            error?: string;
          }) => void,
        ) => () => void;
      };
      bookmarks: {
        get: () => Promise<{ items: Array<{ id: string; url: string; title?: string; group?: string; ts: number }> }>;
        add: (b: { url: string; title?: string; group?: string }) => Promise<boolean>;
        delete: (id: string) => Promise<boolean>;
        setGroup: (id: string, group: string) => Promise<boolean>;
      };
      keybindings: {
        get: () => Promise<{ binds: Record<string, string> }>;
        set: (binds: Record<string, string>) => Promise<boolean>;
      };
      elxr: {
                                                                                      
        panel: () => Promise<ElxrPanelData>;
           
                                                                                   
                                                                                
                                                                                  
                                                          
           
        daemon: (
          action: 'arm' | 'disarm' | 'status' | 'tick' | 'auto_execute' | 'config',
          config?: Record<string, unknown>,
        ) => Promise<{ ok: boolean; status?: ElxrDaemonStatus; error?: string }>;
                                                                                     
        approve: (id: string, approved: boolean) => Promise<{ ok: boolean; error?: string }>;
      };
      vantage: {
                                                                                          
        fetch: (path: string, init?: { method?: string; body?: string }) => Promise<{
          ok: boolean;
          status: number;
          data: unknown;
          error?: string;
        }>;
                                                                                                  
        desk: () => Promise<{ ok: boolean; desk: Record<string, unknown>; error?: string }>;
      };
      cookieSync: {
                                                                    
        start: () => Promise<{ ok: boolean; expiresAt?: number; error?: string }>;
                                                                                         
        sites: () => Promise<{ ok: boolean; sites: Array<{ site: string; count: number }>; windowOpen: boolean }>;
                                                                               
        import: (sites: string[]) => Promise<{ ok: boolean; imported?: number; failed?: number; sites?: number; error?: string }>;
                                                                                       
        lastResults: () => Promise<{ ok: boolean; total: number; failed: number; failures: Array<{ name: string; ok: boolean; reason?: string }> }>;
                                                            
        cancel: () => Promise<{ ok: boolean; error?: string }>;
      };
      platform: {
                                                                                                     
        config: (platform: string, token: string, username?: string) => Promise<{ ok: boolean; data?: any; error?: string }>;
                                                                   
        status: () => Promise<{ ok: boolean; data?: any; error?: string }>;
                                                      
        remove: (platform: string) => Promise<{ ok: boolean; data?: any; error?: string }>;
                                                                                   
        test: (platform: string) => Promise<{ ok: boolean; summary?: string; data?: any; error?: string }>;
      };
      browserTabs: {
        onRequest: (cb: (info: { id: string; op: string; input: any; sessionId?: string }) => void) => () => void;
        sendResult: (id: string, result: string) => void;
        onAbort: (cb: (info: { id: string }) => void) => () => void;
        onBgTabs: (
          cb: (info: {
            sessionId: string;
            tabs: { url: string; openedByAgentId?: string; openedByLabel?: string }[];
            activeIndex: number;
          }) => void,
        ) => () => void;
      };
                                                                    
                                                                             
                                                                               
                                                                               
                                                         
                                                                       
                                                                               
                                                                                  
      activity?: {
        browserTargets: () => Promise<AgentBrowserTarget[]>;
        onBrowserTargets: (cb: (targets: AgentBrowserTarget[]) => void) => () => void;
                                                                         
        focusBrowserTarget: (targetId: string) => Promise<{ ok: boolean; error?: string }>;
        muteBrowserTarget: (targetId: string, muted: boolean) => Promise<{ ok: boolean; error?: string; muted?: boolean }>;
        closeBrowserTarget: (targetId: string) => Promise<{ ok: boolean; error?: string }>;
        unmanagedWarnings: () => Promise<UnmanagedWorkerWarning[]>;
        onUnmanagedWarning: (cb: (w: UnmanagedWorkerWarning) => void) => () => void;
                                                                              
                                                                             
                                      
        listErrors?: (opts?: { sessionId?: string; limit?: number }) => Promise<AppErrorEntry[]>;
                                                                          
                                            
        clearErrors?: () => Promise<{ ok: boolean; cleared: number }>;
      };
      operatorAssurance?: {
                                                                                                     
        get: (sessionId?: string) => Promise<OperatorAssuranceReceipt>;
      };
      workflow: {
        onEvent: (cb: (ev: WorkflowEvent) => void) => () => void;
        recent: (parentSessionId?: string) => Promise<WorkflowEvent[]>;
        clear: () => Promise<boolean>;
        killSubagent: (agentId: string) => Promise<{ ok: boolean; error?: string }>;
        steerSubagent: (agentId: string, message: string) => Promise<{ ok: boolean; queued?: boolean; error?: string }>;
                                                                                 
                                                                                     
                                                                            
                                                                                    
                                                                                       
        pauseSubagent: (agentId: string) => Promise<{ ok: boolean; paused?: boolean; error?: string }>;
        resumeSubagent: (agentId: string) => Promise<{ ok: boolean; resumed?: boolean; error?: string }>;
        listInterrupted: (opts?: { parentSessionId?: string; includeDismissed?: boolean }) => Promise<{ version: number; jobs: InterruptedWorker[] }>;
        resumeInterrupted: (jobId: string) => Promise<InterruptedWorkerActionResult>;
        dismissInterrupted: (jobId: string) => Promise<InterruptedWorkerActionResult>;
        onSubagentDone: (
          cb: (info: { sessionId: string | null; jobId: string; agentId: string; title: string; status: 'done' | 'error'; delivered: boolean; resultPreview: string }) => void,
        ) => () => void;
      };
                                                                               
                                                                          
                                                                              
      agents: {
        globalRoster: () => Promise<GlobalAgentRosterEntry[]>;
        onGlobalRoster: (cb: (roster: GlobalAgentRosterEntry[]) => void) => () => void;
      };
      sessionNotes: {
        onUpdated: (cb: (info: { id: string; notes: string }) => void) => () => void;
      };
      agentCursor: {
        onEvent: (
          cb: (info: {
            type: 'move' | 'click' | 'type' | 'key' | 'scroll';
            x?: number;
            y?: number;
            text?: string;
            key?: string;
            button?: 'left' | 'right' | 'middle';
            double?: boolean;
            dy?: number;
                                                                                 
            sessionId?: string;
          }) => void,
        ) => () => void;
      };
      agentWidget: {
                                                                                                      
        onWidget: (
          cb: (p: { id: string; kind: 'confirm' | 'choice' | 'diff' | 'progress' | 'ask' | 'form'; spec: any }) => void,
        ) => () => void;
                                                                                    
        onRenderPanel: (
          cb: (p: {
            id: string;
            title?: string;
            html?: string;
            markdown?: string;
            chartConfig?: any;
            format?: ArtifactStageFormat;
            versionId?: string;
            source?: ArtifactStageSource;
            sessionId?: string;
          }) => void,
        ) => () => void;
                                                                                 
        onTts: (cb: (p: { text: string; stop?: boolean; sessionId?: string; voiceId?: string; engine?: 'grok' | 'system' }) => void) => () => void;
                                                                  
                                                                                
                                             
        respond: (id: string, result: unknown) => Promise<boolean>;
      };
      agent: {
                                                                             
                                                                            
        onOpenFile: (cb: (info: { path: string; sessionId?: string }) => void) => () => void;
        onSetWorkspace: (cb: (info: { path: string; sessionId?: string }) => void) => () => void;
        onTodos: (
          cb: (info: { sessionId: string; todos: Array<{ content: string; status: string }> }) => void,
        ) => () => void;
                                                                                                                      
        getTodos: (sessionId: string) => Promise<Array<{ content: string; status: string }>>;
                                                                                                                   
        clearTodos: (sessionId: string) => Promise<boolean>;
      };
      apps: {
        detect: (dir: string) => Promise<{ type: string; framework?: string; commands: Array<{ name: string; cmd: string }> }>;
        spawn: (id: string, cwd: string, command: string) => Promise<{ ok: boolean; id: string; port: number | null; url: string | null; alreadyRunning?: boolean }>;
        stop: (id: string) => Promise<boolean>;
        list: () => Promise<Array<{ id: string; cwd: string; url: string | null; port: number | null; startedAt: number }>>;
        savedList: () => Promise<{ apps: SavedApp[] }>;
        saveList: (data: { apps: SavedApp[] }) => Promise<boolean>;
        onLog: (id: string, cb: (text: string) => void) => () => void;
        onReady: (id: string, cb: (info: { url: string; port: number }) => void) => () => void;
        onExit: (id: string, cb: (info: { code: number | null }) => void) => () => void;
      };
      embed: {
        open: (payload: { target: string; args?: string[]; bounds?: { x: number; y: number; w: number; h: number; dpr?: number }; separateUserData?: boolean; userConsent?: boolean; sessionId?: string | null }) => Promise<{ ok: boolean; id?: string; hwnd?: string; title?: string; pid?: number; error?: string }>;
        pickAndOpen: (sessionId?: string | null) => Promise<{ ok: boolean; id?: string; title?: string; canceled?: boolean; error?: string }>;
        openRobloxStudio: (sessionId?: string) => Promise<{ ok: boolean; id?: string; title?: string; error?: string }>;
        setBounds: (payload: { id: string; x: number; y: number; w: number; h: number; dpr?: number }) => Promise<{ ok: boolean; error?: string }>;
        show: (id: string) => Promise<{ ok: boolean }>;
        hide: (id: string) => Promise<{ ok: boolean }>;
        focus: (id: string) => Promise<{ ok: boolean }>;
        hostFocus: () => Promise<{ ok: boolean }>;
        close: (id: string) => Promise<{ ok: boolean }>;
        list: () => Promise<Array<{ id: string; title: string; target: string; pid: number; visible: boolean }>>;
        screenshot: (id: string) => Promise<{ ok: boolean; w?: number; h?: number; dataUrl?: string; error?: string }>;
        click: (payload: { id: string; x: number; y: number; button?: string; double?: boolean }) => Promise<{ ok: boolean; error?: string }>;
        type: (payload: { id: string; text: string }) => Promise<{ ok: boolean; error?: string }>;
        key: (payload: { id: string; vk: number; ctrl?: boolean; shift?: boolean; alt?: boolean }) => Promise<{ ok: boolean; error?: string }>;
        onOpened: (cb: (info: { id: string; title: string; sessionId?: string | null }) => void) => () => void;
        onExited: (cb: (info: { id: string }) => void) => () => void;
      };
      workspace: {
        pick: () => Promise<string | null>;
        listDir: (dir: string, opts?: { showHidden?: boolean }) => Promise<DirEntry[]>;
        walkFiles: (root: string, opts?: { max?: number }) => Promise<Array<{ path: string; rel: string; name: string }>>;
        searchInFiles: (
          root: string,
          query: string,
          opts?: { regex?: boolean; caseSensitive?: boolean; wholeWord?: boolean; maxResults?: number },
        ) => Promise<{ matches: Array<{ path: string; rel: string; line: number; preview: string }>; truncated: boolean; scanned: number; error?: string }>;
        readFile: (path: string) => Promise<string | null>;
        writeFile: (path: string, content: string) => Promise<boolean>;
        newFile: (dir: string, name: string) => Promise<string>;
        rename: (oldPath: string, newName: string) => Promise<string>;
        delete: (path: string) => Promise<boolean>;
        openInExplorer: (p: string) => Promise<{ ok: boolean; error?: string }>;
        revealItem: (p: string) => Promise<{ ok: boolean; error?: string }>;
        openPath: (p: string) => Promise<{ ok: boolean; error?: string }>;
        pickFileOrFolder: () => Promise<{ path: string; kind: 'folder' | 'exe' | 'html' | 'pdf' | 'image' | 'text' | 'file' } | null>;
        onFileEdit: (cb: (info: FileEditInfo) => void) => () => void;
                                                        
        bootstrapScan: (dir: string) => Promise<WorkspaceBootstrapScan>;
        bootstrapImport: (dir: string, picks: string[]) => Promise<WorkspaceBootstrapImportResult>;
      };
      shell: {
                                                                                
                                                                            
        run: (sessionId: string, command: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
      };
                                                                              
                                                                              
      terminal: {
        list: () => Promise<AgentTerminal[]>;
    create: (opts: { shell: 'cmd' | 'powershell'; cwd?: string; name?: string; cols?: number; rows?: number }) => Promise<TerminalMutationResult>;
        attach: (id: string) => Promise<TerminalAttachResult>;
        detach: (id: string) => Promise<TerminalMutationResult>;
        input: (id: string, data: string) => Promise<TerminalMutationResult>;
        resize: (id: string, cols: number, rows: number) => Promise<TerminalMutationResult>;
        interrupt: (id: string) => Promise<TerminalMutationResult>;
        close: (id: string) => Promise<TerminalMutationResult>;
        show: (id: string) => Promise<TerminalMutationResult>;
        pin: (id: string, pinned: boolean) => Promise<TerminalMutationResult>;
        onData: (cb: (event: TerminalDataEvent) => void) => () => void;
        onExit: (cb: (event: TerminalExitEvent) => void) => () => void;
      };
      kimi: {
        signIn: () => Promise<KimiOAuthStartResult>;
        cancelSignIn: () => Promise<{ ok: boolean; cancelled: boolean }>;
        signOut: () => Promise<{ ok: boolean; error?: string }>;
        onProgress: (cb: (progress: KimiOAuthProgress) => void) => () => void;
      };
      claude: {
        chat: (payload: {
          model: string;
          provider?: AIProvider;
          providerState?: SessionProviderState;
          behaviorEpoch?: number;
          cwd?: string;
          appView?: 'vantage' | 'elxr' | 'dashboard';
          latestUserText?: string;
                                                                                          
          sharedSessionContext?: string;
          latestAttachments?: Attachment[];
          system?: string;
          messages: Array<{ role: 'user' | 'assistant'; content: unknown }>;
          maxTokens?: number;
                                                                                  
          effort?: Effort;
                                                                           
                                                           
          ultraEffort?: Effort;
                                                                                         
          fast?: boolean;
                                                                               
                                                                            
          fastMode?: boolean;
                                                                                 
                                                                              
          fableAutoFallback?: boolean;
                                                                                     
          strictModel?: boolean;
                                                                                  
                                                                                  
                                                                          
          historyRewoundTurns?: number;
                                                                         
                                                                                
                                                                       
          historyRewoundHadReply?: boolean;
                                                                                
                                                                            
                                                                                
                                                   
          historyRewoundHadToolActions?: boolean;
          apiKey?: string;
          requestId: string;
                                                                                       
          sessionId?: string;
                                                                                    
                                                                                      
                                                                                      
          assistantMessageId?: string;
                                                                                    
                                                                             
                                                                                     
                                                                  
          userMessageId?: string;
          enableTools?: boolean;
          permissionMode?: string;
          permissionEpoch?: number;
        }) => Promise<{ ok: boolean; error?: string }>;
        cancel: (requestId: string) => Promise<{ ok: boolean; stopped: boolean; unconsumed: string[]; resetCallbacksDrained: boolean }>;
        cancelNow: (requestId: string) => Promise<{ ok: boolean; stopped: boolean; unconsumed: string[] }>;
      stopAfterTool: (requestId: string) => Promise<{ armed: boolean; unconsumed: string[] }>;
                                                                               
                                                                               
                                                                                   
                                        
        steer: (
          requestId: string,
          text: string,
          opts?: { assistantMessageId?: string; mode?: 'note' | 'redirect' },
        ) => Promise<{ accepted: boolean; error?: string }>;
                                                                                    
                                                                                      
                                                                                 
                                                                                   
        setAssistantId: (requestId: string, assistantMessageId: string) => Promise<boolean>;
        onSteer: (
          id: string,
          cb: (info: { injected?: boolean; text?: string; assistantMessageId?: string; unconsumed?: string[] }) => void,
        ) => () => void;
        listModels: () => Promise<Model[]>;
        xaiStatus: () => Promise<GrokAuthStatus>;
        kimiStatus: () => Promise<KimiAuthStatus>;
        pullContinuationReceipts: (sessionIds: string[]) => Promise<ContinuationReceipt[]>;
        ackContinuationReceipt: (receiptId: string) => Promise<{ ok: boolean; already?: boolean; error?: string }>;
        onResumedTurn: (
          cb: (info: ResumedTurnEvent) => void,
        ) => () => void;
        onBehaviorEpoch: (
          cb: (info: { sessionId: string; epoch: number }) => void,
        ) => () => void;
        sideChat: (payload: {
          requestId: string;
          model: string;
          effort?: string;
          referenceText: string;
          userText?: string;
          history: Array<{ role: 'user' | 'assistant'; content: string }>;
        }) => Promise<{ ok: boolean }>;
        onSideChat: (
          id: string,
          cbs: {
            chunk?: (t: string) => void;
            thinking?: (t: string) => void;
            reset?: () => void;
            done?: (info: { usage?: unknown; aborted?: boolean }) => void;
            error?: (msg: string) => void;
          },
        ) => () => void;
        onChunk: (id: string, cb: (text: string) => void) => () => void;
        onThinking: (id: string, cb: (text: string) => void) => () => void;
        onReset: (id: string, cb: () => void | Promise<void>) => () => void;
        onDone: (id: string, cb: (info: unknown) => void) => () => void;
        onError: (id: string, cb: (err: string) => void) => () => void;
        onToolUse: (
          id: string,
          cb: (info: { id: string; name: string; input?: unknown; complete?: boolean }) => void,
        ) => () => void;
        onToolResult: (id: string, cb: (info: { id: string; name: string; result: string }) => void) => () => void;
        onUsage: (id: string, cb: (info: { input_tokens?: number; output_tokens?: number; speed?: string }) => void) => () => void;
        onHeartbeat: (
          id: string,
          cb: (info: {
            requestId: string;
            sessionId?: string;
            source: 'main-inflight' | 'provider-probe';
            provider?: AIProvider;
            status: 'active' | 'expired' | 'reconnecting';
            at: number;
            phase: 'provider' | 'tool' | 'subagent-wait';
            phaseStartedAt: number;
            lastProgressAt: number;
            hardDeadlineAt: number;
            retriable?: boolean;
            message?: string;
            attempt?: number;
            maxAttempts?: number;
            retryExhausted?: boolean;
            toolNames?: string[];
            threadId?: string;
            turnId?: string | null;
            quietMs?: number;
            hardLimitMs?: number;
          }) => void,
        ) => () => void;
        onProviderState: (id: string, cb: (info: { provider: AIProvider; state: SessionProviderState }) => void) => () => void;
      };
    };
  }
}
