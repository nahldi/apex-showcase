export type CodexTurnLineageIntent = 'inherit' | 'reset' | 'rewind';

export type CodexSessionTurnScope<Snapshot> = {
  kind: 'session';
  sessionId: string;
                                                                           
                                                                        
  submittedSnapshot?: Snapshot;
                                                                          
                                                                             
  lineageIntent?: CodexTurnLineageIntent;
                                                                     
                                                                          
                                                                             
                                                                             
  failureBarrierSnapshot?: Snapshot;
};

export type CodexThreadTurnScope = {
  kind: 'thread';
  threadId: string;
};

export type CodexWorkerTurnScope = {
  kind: 'worker';
                                                                        
  workerKey: string;
  parentSessionId?: string;
};

export type CodexIsolatedTurnScope = {
  kind: 'isolated';
                                                            
  isolatedKey: string;
  parentSessionId?: string;
};

export type CodexTurnAdmissionScope<Snapshot> =
  | CodexSessionTurnScope<Snapshot>
  | CodexThreadTurnScope
  | CodexWorkerTurnScope
  | CodexIsolatedTurnScope;

export type CodexTurnAdmissionRequest<Snapshot> = {
  requestId: string;
  scope: CodexTurnAdmissionScope<Snapshot>;
};

export type CodexSessionSnapshotSelection<Snapshot> = {
                                                                             
  present: boolean;
  value: Snapshot | undefined;
  source: 'none' | 'submitted' | 'latest' | 'reset' | 'rewind';
};

type CodexTurnStartContextBase = {
  requestId: string;
  queueKey: string;
};

export type CodexSessionTurnStartContext<Snapshot> = CodexTurnStartContextBase & {
  kind: 'session';
  sessionId: string;
  sessionSequence: number;
  lineageIntent: CodexTurnLineageIntent;
  sessionSnapshot: CodexSessionSnapshotSelection<Snapshot>;
                                                                            
                                                                      
  publishSessionSnapshot: (snapshot: Snapshot | undefined) => void;
};

export type CodexNonSessionTurnStartContext = CodexTurnStartContextBase & {
  kind: 'thread' | 'worker' | 'isolated';
  parentSessionId?: string;
};

export type CodexTurnStartContext<Snapshot> =
  | CodexSessionTurnStartContext<Snapshot>
  | CodexNonSessionTurnStartContext;

export type CodexTurnAdmissionHealth = {
  admittedTurns: number;
  pendingMutations: number;
  queueKeys: number;
  sessionSnapshots: number;
};

export type CodexTurnAdmissionOptions<Snapshot> = {
                                                              
  copySnapshot?: (snapshot: Snapshot) => Snapshot;
};

export type CodexAccountMutationLease = {
  id: number;
  label: string;
  readonly released: boolean;
  release: () => void;
};

export type CodexTurnAdmissionLease<Snapshot> = {
  requestId: string;
  queueKey: string;
  readonly released: boolean;
  release: () => void;
  run: <Result>(
    work: (context: CodexTurnStartContext<Snapshot>) => Result | PromiseLike<Result>,
    signal?: AbortSignal,
  ) => Promise<Result>;
};

type SessionSnapshotRecord<Snapshot> = {
  value: Snapshot | undefined;
};

type SessionLineageState<Snapshot> = {
  generation: number;
  nextSequence: number;
  admittedSequences: Set<number>;
  records: Map<number, SessionSnapshotRecord<Snapshot>>;
};

type CapturedSessionTurnRequest<Snapshot> = {
  requestId: string;
  scope: {
    kind: 'session';
    sessionId: string;
    lineageIntent: CodexTurnLineageIntent;
    submittedPresent: boolean;
    submittedSnapshot: Snapshot | undefined;
    storedSubmittedSnapshot: Snapshot | undefined;
    storedFailureBarrierSnapshot: Snapshot | undefined;
  };
};

type CapturedNonSessionTurnRequest = {
  requestId: string;
  scope:
    | { kind: 'thread'; threadId: string }
    | { kind: 'worker'; workerKey: string; parentSessionId?: string }
    | { kind: 'isolated'; isolatedKey: string; parentSessionId?: string };
};

type CapturedTurnRequest<Snapshot> =
  | CapturedSessionTurnRequest<Snapshot>
  | CapturedNonSessionTurnRequest;

type SessionAdmission<Snapshot> = {
  sessionId: string;
  state: SessionLineageState<Snapshot>;
  sequence: number;
};

const RESOLVED_QUEUE = Promise.resolve();

function requiredKey(value: string, label: string): string {
  const normalized = String(value || '').trim();
  if (!normalized) throw new Error(`${label} is required for Codex turn admission`);
  return normalized;
}

export function codexTurnQueueKey<Snapshot>(scope: CodexTurnAdmissionScope<Snapshot>): string {
  if (!scope || typeof scope !== 'object') {
    throw new Error('A valid scope is required for Codex turn admission');
  }
  switch (scope.kind) {
    case 'session':
      return `session:${requiredKey(scope.sessionId, 'sessionId')}`;
    case 'thread':
      return `thread:${requiredKey(scope.threadId, 'threadId')}`;
    case 'worker':
      return `worker:${requiredKey(scope.workerKey, 'workerKey')}`;
    case 'isolated':
      return `isolated:${requiredKey(scope.isolatedKey, 'isolatedKey')}`;
    default:
      throw new Error('A valid scope is required for Codex turn admission');
  }
}

function abortReason(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const reason = typeof signal.reason === 'string' && signal.reason.trim()
    ? signal.reason
    : 'Cancelled';
  const error = new Error(reason);
  error.name = 'AbortError';
  return error;
}

function waitForQueue(previous: Promise<void>, signal?: AbortSignal): Promise<void> {
  if (!signal) return previous;
  if (signal.aborted) return Promise.reject(abortReason(signal));
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(abortReason(signal)));
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) {
      onAbort();
      return;
    }
    previous.then(
      () => finish(resolve),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}

export class CodexAccountMutationBlockedError extends Error {
  constructor() {
    super('Finish or stop the active ChatGPT turn before switching accounts');
    this.name = 'CodexAccountMutationBlockedError';
  }
}

export class CodexTurnBlockedByAccountMutationError extends Error {
  constructor() {
    super('ChatGPT account change in progress; retry when sign-in or switching finishes');
    this.name = 'CodexTurnBlockedByAccountMutationError';
  }
}

   
                                                                              
                                                                              
                                                                             
                                                                             
   
export class CodexTurnAdmission<Snapshot> {
  private readonly copySnapshot?: (snapshot: Snapshot) => Snapshot;
  private readonly queueTails = new Map<string, Promise<void>>();
  private readonly admittedRequestIds = new Set<string>();
  private readonly mutationLeaseIds = new Set<number>();
  private readonly sessionLineages = new Map<string, SessionLineageState<Snapshot>>();
  private nextMutationId = 1;
  private nextSessionGeneration = 1;

  constructor(options: CodexTurnAdmissionOptions<Snapshot> = {}) {
    this.copySnapshot = options.copySnapshot;
  }

  health(): CodexTurnAdmissionHealth {
    return {
      admittedTurns: this.admittedRequestIds.size,
      pendingMutations: this.mutationLeaseIds.size,
      queueKeys: this.queueTails.size,
      sessionSnapshots: [...this.sessionLineages.values()]
        .filter((state) => state.records.size > 0).length,
    };
  }

                                                                        
  seedSessionSnapshot(sessionId: string, snapshot: Snapshot | undefined): void {
    const id = requiredKey(sessionId, 'sessionId');
    const copied = this.copy(snapshot);
    const state = this.sessionLineage(id);
    const sequence = ++state.nextSequence;
    this.storeSessionSnapshot(id, state, sequence, copied, true);
  }

  sessionSnapshot(sessionId: string): CodexSessionSnapshotSelection<Snapshot> {
    const id = requiredKey(sessionId, 'sessionId');
    const state = this.sessionLineages.get(id);
    const record = state && this.snapshotAtOrBefore(state, Number.POSITIVE_INFINITY);
    if (!record) return { present: false, value: undefined, source: 'none' };
    return { present: true, value: this.copy(record.record.value), source: 'latest' };
  }

                                                                         
                                                                             
                                                       
  forgetSession(sessionId: string): void {
    const id = requiredKey(sessionId, 'sessionId');
    const oldState = this.sessionLineages.get(id);
    this.sessionLineages.delete(id);
    oldState?.records.clear();
  }

                                                                               
                                                                                   
  acquireAccountMutation(label = 'ChatGPT account mutation'): CodexAccountMutationLease {
    if (this.admittedRequestIds.size > 0) throw new CodexAccountMutationBlockedError();
    const id = this.nextMutationId++;
    this.mutationLeaseIds.add(id);
    let released = false;
    return {
      id,
      label,
      get released() { return released; },
      release: () => {
        if (released) return;
        released = true;
        this.mutationLeaseIds.delete(id);
      },
    };
  }

                                                                           
                                                                                   
  runAccountMutation<Result>(
    work: () => Result | PromiseLike<Result>,
    label?: string,
  ): Promise<Result> {
    const lease = this.acquireAccountMutation(label);
    let result: Result | PromiseLike<Result>;
    try {
      result = work();
    } catch (error) {
      lease.release();
      return Promise.reject(error);
    }
    return Promise.resolve(result).finally(lease.release);
  }

     
                                                                              
                                                                                
     
  admitTurn(request: CodexTurnAdmissionRequest<Snapshot>): CodexTurnAdmissionLease<Snapshot> {
    if (this.mutationLeaseIds.size > 0) throw new CodexTurnBlockedByAccountMutationError();
    const captured = this.captureRequest(request);
    const requestId = captured.requestId;
    if (this.admittedRequestIds.has(requestId)) {
      throw new Error(`Codex request '${requestId}' is already admitted`);
    }
    const queueKey = codexTurnQueueKey(captured.scope);
    const previous = this.queueTails.get(queueKey) || RESOLVED_QUEUE;
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.queueTails.set(queueKey, tail);
    this.admittedRequestIds.add(requestId);

    let sessionAdmission: SessionAdmission<Snapshot> | undefined;
    if (captured.scope.kind === 'session') {
      sessionAdmission = this.reserveSessionSequence(captured.scope.sessionId);
      if (captured.scope.lineageIntent === 'reset' || captured.scope.lineageIntent === 'rewind') {
                                                                                 
                                                                            
                                                                              
        this.storeSessionSnapshot(
          sessionAdmission.sessionId,
          sessionAdmission.state,
          sessionAdmission.sequence,
          captured.scope.storedFailureBarrierSnapshot,
          true,
        );
      }
    }
    let released = false;
    let runClaimed = false;

    const finalizeRelease = () => {
      if (released) return;
      released = true;
      this.admittedRequestIds.delete(requestId);
      if (sessionAdmission) {
        sessionAdmission.state.admittedSequences.delete(sessionAdmission.sequence);
        this.compactSessionSnapshots(sessionAdmission.state);
      }
      releaseGate();
    };

    const release = () => {
      if (released) return;
      if (runClaimed) {
        throw new Error(`Codex request '${requestId}' admission is owned by run()`);
      }
      finalizeRelease();
    };

    void tail.then(() => {
      if (this.queueTails.get(queueKey) === tail) this.queueTails.delete(queueKey);
    });

    return {
      requestId,
      queueKey,
      get released() { return released; },
      release,
      run: async <Result>(
        work: (context: CodexTurnStartContext<Snapshot>) => Result | PromiseLike<Result>,
        signal?: AbortSignal,
      ): Promise<Result> => {
        if (runClaimed) throw new Error(`Codex request '${requestId}' admission was already consumed`);
        if (released) throw new Error(`Codex request '${requestId}' admission was released`);
        runClaimed = true;
        try {
          await waitForQueue(previous, signal);
          if (signal?.aborted) throw abortReason(signal);
          const context = this.turnStartContext(captured, queueKey, sessionAdmission);
          return await work(context);
        } finally {
          finalizeRelease();
        }
      },
    };
  }

                                                                               
                                                                             
  runTurn<Result>(
    request: CodexTurnAdmissionRequest<Snapshot>,
    work: (context: CodexTurnStartContext<Snapshot>) => Result | PromiseLike<Result>,
    signal?: AbortSignal,
  ): Promise<Result> {
    const lease = this.admitTurn(request);
    return lease.run(work, signal);
  }

  private captureRequest(request: CodexTurnAdmissionRequest<Snapshot>): CapturedTurnRequest<Snapshot> {
    if (!request || typeof request !== 'object') {
      throw new Error('request is required for Codex turn admission');
    }
    const requestId = requiredKey(request.requestId, 'requestId');
    const scope = request.scope;
    if (!scope || typeof scope !== 'object') {
      throw new Error('A valid scope is required for Codex turn admission');
    }
    switch (scope.kind) {
      case 'session': {
        const sessionId = requiredKey(scope.sessionId, 'sessionId');
        const intent = scope.lineageIntent || 'inherit';
        if (intent !== 'inherit' && intent !== 'reset' && intent !== 'rewind') {
          throw new Error(`Unsupported Codex session lineage intent '${String(intent)}'`);
        }
        const submittedPresent = Object.prototype.hasOwnProperty.call(scope, 'submittedSnapshot');
        const submittedSnapshot = this.copy(scope.submittedSnapshot);
        const storedSubmittedSnapshot = this.copy(submittedSnapshot);
        const failureBarrierPresent = Object.prototype.hasOwnProperty.call(scope, 'failureBarrierSnapshot');
        const failureBarrierSnapshot = this.copy(
          failureBarrierPresent ? scope.failureBarrierSnapshot : submittedSnapshot,
        );
        const storedFailureBarrierSnapshot = this.copy(failureBarrierSnapshot);
        return {
          requestId,
          scope: {
            kind: 'session',
            sessionId,
            lineageIntent: intent,
            submittedPresent,
            submittedSnapshot,
            storedSubmittedSnapshot,
            storedFailureBarrierSnapshot,
          },
        };
      }
      case 'thread':
        return {
          requestId,
          scope: { kind: 'thread', threadId: requiredKey(scope.threadId, 'threadId') },
        };
      case 'worker': {
        const parentSessionId = String(scope.parentSessionId || '').trim();
        return {
          requestId,
          scope: {
            kind: 'worker',
            workerKey: requiredKey(scope.workerKey, 'workerKey'),
            ...(parentSessionId ? { parentSessionId } : {}),
          },
        };
      }
      case 'isolated': {
        const parentSessionId = String(scope.parentSessionId || '').trim();
        return {
          requestId,
          scope: {
            kind: 'isolated',
            isolatedKey: requiredKey(scope.isolatedKey, 'isolatedKey'),
            ...(parentSessionId ? { parentSessionId } : {}),
          },
        };
      }
      default:
        throw new Error('A valid scope is required for Codex turn admission');
    }
  }

  private sessionLineage(sessionId: string): SessionLineageState<Snapshot> {
    const existing = this.sessionLineages.get(sessionId);
    if (existing) return existing;
    const state: SessionLineageState<Snapshot> = {
      generation: this.nextSessionGeneration++,
      nextSequence: 0,
      admittedSequences: new Set<number>(),
      records: new Map<number, SessionSnapshotRecord<Snapshot>>(),
    };
    this.sessionLineages.set(sessionId, state);
    return state;
  }

  private reserveSessionSequence(rawSessionId: string): SessionAdmission<Snapshot> {
    const sessionId = requiredKey(rawSessionId, 'sessionId');
    const state = this.sessionLineage(sessionId);
    const sequence = ++state.nextSequence;
    state.admittedSequences.add(sequence);
    return { sessionId, state, sequence };
  }

  private turnStartContext(
    request: CapturedTurnRequest<Snapshot>,
    queueKey: string,
    sessionAdmission?: SessionAdmission<Snapshot>,
  ): CodexTurnStartContext<Snapshot> {
    const scope = request.scope;
    if (scope.kind !== 'session') {
      return {
        kind: scope.kind,
        requestId: request.requestId,
        queueKey,
        ...((scope.kind === 'worker' || scope.kind === 'isolated') && scope.parentSessionId
          ? { parentSessionId: scope.parentSessionId }
          : {}),
      };
    }

    if (!sessionAdmission) throw new Error('Session admission state is missing');
    const sessionId = scope.sessionId;
    const state = sessionAdmission.state;
    const sequence = sessionAdmission.sequence;
    const intent = scope.lineageIntent;
    const submittedPresent = scope.submittedPresent;
    const submitted = this.copy(scope.submittedSnapshot);
    const latest = this.snapshotAtOrBefore(state, sequence);
    let selection: CodexSessionSnapshotSelection<Snapshot>;

    if (intent === 'reset' || intent === 'rewind') {
      selection = { present: true, value: submitted, source: intent };
    } else if (latest) {
      selection = { present: true, value: this.copy(latest.record.value), source: 'latest' };
    } else if (submittedPresent) {
      selection = { present: true, value: submitted, source: 'submitted' };
      this.storeSessionSnapshot(sessionId, state, sequence, scope.storedSubmittedSnapshot, true);
    } else {
      selection = { present: false, value: undefined, source: 'none' };
    }

    return {
      kind: 'session',
      requestId: request.requestId,
      queueKey,
      sessionId,
      sessionSequence: sequence,
      lineageIntent: intent,
      sessionSnapshot: selection,
      publishSessionSnapshot: (snapshot) => {
        this.storeSessionSnapshot(sessionId, state, sequence, snapshot);
      },
    };
  }

  private snapshotAtOrBefore(
    state: SessionLineageState<Snapshot>,
    sequence: number,
  ): { sequence: number; record: SessionSnapshotRecord<Snapshot> } | undefined {
    let selectedSequence = Number.NEGATIVE_INFINITY;
    let selected: SessionSnapshotRecord<Snapshot> | undefined;
    for (const [candidateSequence, record] of state.records) {
      if (candidateSequence <= sequence && candidateSequence > selectedSequence) {
        selectedSequence = candidateSequence;
        selected = record;
      }
    }
    return selected ? { sequence: selectedSequence, record: selected } : undefined;
  }

  private storeSessionSnapshot(
    sessionId: string,
    state: SessionLineageState<Snapshot>,
    sequence: number,
    snapshot: Snapshot | undefined,
    alreadyCopied = false,
  ): void {
                                                                               
                                                                               
    if (this.sessionLineages.get(sessionId) !== state) return;
    state.records.set(sequence, {
      value: alreadyCopied ? snapshot : this.copy(snapshot),
    });
    this.compactSessionSnapshots(state);
  }

  private compactSessionSnapshots(state: SessionLineageState<Snapshot>): void {
    if (state.records.size <= 1) return;
    const recordSequences = [...state.records.keys()].sort((a, b) => a - b);
    const keep = new Set<number>([recordSequences[recordSequences.length - 1]]);
    for (const admittedSequence of state.admittedSequences) {
      let predecessor: number | undefined;
      for (const recordSequence of recordSequences) {
        if (recordSequence > admittedSequence) break;
        predecessor = recordSequence;
      }
      if (predecessor !== undefined) keep.add(predecessor);
    }
    for (const recordSequence of recordSequences) {
      if (!keep.has(recordSequence)) state.records.delete(recordSequence);
    }
  }

  private copy(snapshot: Snapshot | undefined): Snapshot | undefined {
    return snapshot === undefined || !this.copySnapshot ? snapshot : this.copySnapshot(snapshot);
  }
}
