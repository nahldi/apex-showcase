import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export type InteractiveTerminalShell = 'cmd' | 'powershell';
export type InteractiveTerminalStatus = 'running' | 'exited' | 'interrupted';

export interface InteractiveTerminalPty {
  pid?: number;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(signal?: string): void;
  onData(cb: (data: string) => void): { dispose?: () => void } | void;
  onExit(cb: (event: { exitCode?: number; signal?: number }) => void): { dispose?: () => void } | void;
}

export interface InteractiveTerminalDescriptor {
  id: string;
  name: string;
  shell: InteractiveTerminalShell;
  cwd: string;
  pid: number | null;
  status: InteractiveTerminalStatus;
  ownerId: string;
  ownerLabel?: string;
  provider?: string;
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
  attached: boolean;
  pinned: boolean;
  exitCode: number | null;
  cols: number;
  rows: number;
}

export interface InteractiveTerminalOwner {
  ownerSessionId: string;
  ownerId?: string;
  ownerLabel?: string;
  provider?: string;
  ui?: boolean;
}

export interface InteractiveTerminalCreateOptions {
  shell: InteractiveTerminalShell;
  cwd: string;
  name?: string;
  idempotencyKey?: string;
  cols?: number;
  rows?: number;
}

interface RegistryRecord extends InteractiveTerminalDescriptor {
  pty?: InteractiveTerminalPty;
  closing?: boolean;
                                                                          
                                                              
  closingSince?: number;
  rawAnsi: string;
  seq: number;
  parsedSeq: number;
  outputRing: Array<{ seq: number; data: string; bytes: number }>;
  retainedBytes: number;
  attachers: Set<number>;
  headless?: { write(data: string, callback?: () => void): void; resize(cols: number, rows: number): void; dispose(): void };
  serializer?: { serialize(options?: { scrollback?: number }): string; dispose?(): void };
  parserReady?: Promise<void>;
  writeChain: Promise<void>;
  waiters: Set<OutputWaiter>;
  pendingInput: string;
  inputRevision: number;
  inputModelled: boolean;
  cwdMarkerToken: string;
  cwdMarkerBuffer: string;
  shellReady: boolean;
  closeAtNextPrompt: boolean;
}

export interface InteractiveTerminalInputPreview {
  terminalId: string;
  revision: number;
  cwd: string;
  projectedCommand: string;
  wireData: string;
  nextPendingInput: string;
  nextModelled: boolean;
  expectsPrompt: boolean;
                                                                                   
  closeAfterPrompt?: boolean;
}

interface OutputWaiter {
  sinceSeq: number;
  needle: string;
  resolve: (value: InteractiveTerminalWaitResult) => void;
  timer: ReturnType<typeof setTimeout>;
  abort?: () => void;
}

export interface InteractiveTerminalWaitResult {
  terminal: InteractiveTerminalDescriptor;
  chunks: Array<{ seq: number; data: string }>;
  seq: number;
  matched: boolean;
  timedOut: boolean;
  exited: boolean;
}

                                                                               
                                                                               
const WEDGED_CLOSE_GRACE_MS = 30_000;

interface PersistedRegistry {
  version: 1;
  terminals: InteractiveTerminalDescriptor[];
}

export interface RegistryOptions {
  stateFile: string;
  spawnPty: (shell: InteractiveTerminalShell, cwd: string, cols: number, rows: number, cwdMarkerToken: string) => InteractiveTerminalPty;
  killTree: (pty: InteractiveTerminalPty) => void | boolean | Promise<boolean>;
  metadataFs?: Pick<typeof fs, 'mkdirSync' | 'openSync' | 'writeFileSync' | 'fsyncSync' | 'closeSync' | 'renameSync' | 'unlinkSync'>;
  registerPid?: (pid: number) => void;
  unregisterPid?: (pid: number) => void;
  emitData?: (event: { id: string; seq: number; data: string }, subscriberIds: number[]) => void;
  emitExit?: (event: { id: string; seq: number; code: number | null; signal: number | null; endedAt: number }, subscriberIds: number[]) => void;
  emitShow?: (id: string) => void;
  emitChanged?: () => void;
  maximumTerminals?: number;
  maxPerOwner?: number;
}

const MAX_INPUT_BYTES = 65_536;
const MAX_RETAINED_BYTES = 1_000_000;
const MAX_WAITERS_PER_TERMINAL = 32;
const MAX_WAIT_MS = 120_000;
const MAX_TERMINAL_RECORDS = 128;
   
                                                                                 
                                                                                   
                                                   
   
const PERSIST_DEBOUNCE_MS = 250;
const MAX_NAME_CHARS = 80;
const MAX_IDEMPOTENCY_CHARS = 160;
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 34;
const MIN_COLS = 2;
const MAX_COLS = 500;
const MIN_ROWS = 2;
const MAX_ROWS = 200;
const TERMINAL_KEY_WIRE_DATA: Readonly<Record<string, string>> = Object.freeze({
  CtrlC: '\x03',
  CtrlD: '\x04',
  CtrlZ: '\x1a',
  Enter: '\r',
  Tab: '\t',
  Escape: '\x1b',
  Backspace: '\x7f',
  Delete: '\x1b[3~',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowLeft: '\x1b[D',
  ArrowRight: '\x1b[C',
  Home: '\x1b[H',
  End: '\x1b[F',
  PageUp: '\x1b[5~',
  PageDown: '\x1b[6~',
});

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.floor(n))) : fallback;
}

function byteTail(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  const buffer = Buffer.from(value, 'utf8');
  return buffer.subarray(buffer.length - maxBytes).toString('utf8').replace(/^\uFFFD/, '');
}

function safeName(value: unknown, fallback: string): string {
  const clean = String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_NAME_CHARS);
  return clean || fallback;
}

function redactTelemetry(value: unknown): string {
  return String(value || '')
    .replace(/\b(authorization|password|token|secret)\s*[:=]\s*([^\s;]+)/gi, '$1=[redacted]')
    .slice(0, 240);
}

function publicDescriptor(record: RegistryRecord): InteractiveTerminalDescriptor {
  const { pty: _pty, closing: _closing, closingSince: _closingSince, rawAnsi: _raw, seq: _seq, parsedSeq: _parsedSeq, outputRing: _ring, retainedBytes: _bytes, attachers: _attachers, headless: _headless, serializer: _serializer, parserReady: _ready, writeChain: _chain, waiters: _waiters, pendingInput: _pending, inputRevision: _revision, inputModelled: _modelled, cwdMarkerToken: _cwdToken, cwdMarkerBuffer: _cwdBuffer, shellReady: _shellReady, closeAtNextPrompt: _closeAtPrompt, ...descriptor } = record;
  return { ...descriptor, attached: record.attachers.size > 0 };
}

export class InteractiveTerminalRegistry {
  private readonly records = new Map<string, RegistryRecord>();
  private readonly idempotency = new Map<string, string>();
  private readonly maximumTerminals: number;
  private readonly maxPerOwner: number;
  private nextId = 0;
                                                                
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: RegistryOptions) {
    this.maximumTerminals = boundedInt(options.maximumTerminals, 24, 1, 128);
    this.maxPerOwner = boundedInt(options.maxPerOwner, 6, 1, 32);
    this.restoreInterrupted();
  }

  private restoreInterrupted(): void {
    let parsed: PersistedRegistry | null = null;
    try { parsed = JSON.parse(fs.readFileSync(this.options.stateFile, 'utf8')) as PersistedRegistry; } catch {}
    for (const item of (parsed?.terminals || []).slice(-MAX_TERMINAL_RECORDS)) {
      if (!item || typeof item.id !== 'string' || typeof item.ownerId !== 'string') continue;
      const record: RegistryRecord = {
        ...item,
        pid: null,
        status: item.status === 'running' ? 'interrupted' : item.status,
        attached: false,
        updatedAt: Date.now(),
        rawAnsi: item.status === 'running' ? '\r\n\x1b[33m[Apex restarted; this terminal was interrupted]\x1b[0m\r\n' : '',
        seq: 0,
        parsedSeq: 0,
        outputRing: [],
        retainedBytes: 0,
        attachers: new Set(),
        writeChain: Promise.resolve(),
        waiters: new Set(),
        cols: boundedInt(item.cols, DEFAULT_COLS, MIN_COLS, MAX_COLS),
        rows: boundedInt(item.rows, DEFAULT_ROWS, MIN_ROWS, MAX_ROWS),
        pendingInput: '',
        inputRevision: 0,
        inputModelled: true,
        cwdMarkerToken: randomBytes(16).toString('hex'),
        cwdMarkerBuffer: '',
        shellReady: false,
        closeAtNextPrompt: false,
      };
      this.records.set(record.id, record);
    }
    this.persist();
  }

     
                                                                                 
                                                                                   
                                                                                 
     
  private schedulePersist(): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persist();
    }, PERSIST_DEBOUNCE_MS);
                                                                   
    try { (this.persistTimer as unknown as { unref?: () => void }).unref?.(); } catch {}
  }

  /**
   * Write current state out NOW                                                    
                                                                                      
                                                       
   */
  flushPersist(): void {
    this.persist();
  }

  private persist(): void {
                                                         
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    const metadataFs = this.options.metadataFs || fs;
    let temp = '';
    let fd: number | undefined;
    try {
      this.pruneHistory();
      metadataFs.mkdirSync(path.dirname(this.options.stateFile), { recursive: true });
      const data: PersistedRegistry = { version: 1, terminals: [...this.records.values()].map(publicDescriptor) };
      temp = `${this.options.stateFile}.${process.pid}.${Date.now()}.${randomBytes(8).toString('hex')}.tmp`;
      fd = metadataFs.openSync(temp, 'wx', 0o600);
      metadataFs.writeFileSync(fd, JSON.stringify(data), { encoding: 'utf8' });
      metadataFs.fsyncSync(fd);
      metadataFs.closeSync(fd);
      fd = undefined;
      metadataFs.renameSync(temp, this.options.stateFile);
      temp = '';
    } catch (error) {
      if (fd !== undefined) {
        try { metadataFs.closeSync(fd); } catch {}
      }
      if (temp) {
        try { metadataFs.unlinkSync(temp); } catch {}
      }
      console.warn('[interactive-terminal] persist failed:', redactTelemetry(error));
    }
  }

  private pruneHistory(): void {
    while (this.records.size > MAX_TERMINAL_RECORDS) {
      const victim = [...this.records.values()]
        .filter((record) => record.status !== 'running' && !record.closing)
        .sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (!victim) break;
      try { victim.headless?.dispose(); } catch {}
      this.records.delete(victim.id);
      for (const [key, value] of this.idempotency) if (value === victim.id) this.idempotency.delete(key);
    }
  }

  private ownedTerminal(id: string, owner: InteractiveTerminalOwner): RegistryRecord {
    const record = this.records.get(String(id || ''));
    if (!record) throw new Error(`terminal not found: ${String(id || '').slice(0, 80)}`);
    if (!owner.ui && record.ownerId !== (owner.ownerId || owner.ownerSessionId)) throw new Error('terminal belongs to another agent');
    return record;
  }

  private async ensureParser(record: RegistryRecord): Promise<void> {
    if (record.headless && record.serializer) return;
    if (record.parserReady) return record.parserReady;
    const bootstrapAnsi = record.rawAnsi;
    record.parserReady = (async () => {
                                                                        
                                                                               
                                                                            
                                                                                 
      const headlessPackage = '@xterm/headless';
      const serializePackage = '@xterm/addon-serialize';
      const [headlessModule, serializeModule] = await Promise.all([
        import(/* @vite-ignore */ headlessPackage),
        import(/* @vite-ignore */ serializePackage),
      ]);
                                                                                
                                                                                 
      const Terminal = (headlessModule as any).Terminal || (headlessModule as any).default?.Terminal;
      const SerializeAddon = (serializeModule as any).SerializeAddon || (serializeModule as any).default?.SerializeAddon;
      if (typeof Terminal !== 'function' || typeof SerializeAddon !== 'function') throw new Error('xterm headless exports unavailable');
                                                                               
                                                                               
                                                               
      const terminal = new Terminal({ cols: record.cols, rows: record.rows, scrollback: 5000, allowProposedApi: true });
      const serializer = new SerializeAddon();
      terminal.loadAddon(serializer as any);
      record.headless = terminal;
      record.serializer = serializer;
      if (bootstrapAnsi) await new Promise<void>((resolve) => terminal.write(bootstrapAnsi, resolve));
    })().catch((error) => {
      record.parserReady = undefined;
      console.warn('[interactive-terminal] headless parser unavailable:', redactTelemetry(error));
    });
    return record.parserReady;
  }

  private acceptOutput(record: RegistryRecord, data: string): void {
    if (!data) return;
    this.acceptCwdMarker(record, data);
                                                                            
                                                                            
                                                                      
    void this.ensureParser(record);
    record.seq += 1;
    record.updatedAt = Date.now();
    record.rawAnsi = byteTail(record.rawAnsi + data, MAX_RETAINED_BYTES);
    const seq = record.seq;
    const bytes = Buffer.byteLength(data, 'utf8');
    record.outputRing.push({ seq, data, bytes });
    record.retainedBytes += bytes;
    while (record.retainedBytes > MAX_RETAINED_BYTES && record.outputRing.length > 1) {
      const dropped = record.outputRing.shift();
      if (dropped) record.retainedBytes -= dropped.bytes;
    }
    record.writeChain = record.writeChain
      .then(async () => {
        await this.ensureParser(record);
        if (record.headless) await new Promise<void>((resolve) => record.headless!.write(data, resolve));
        record.parsedSeq = Math.max(record.parsedSeq, seq);
      })
      .catch((error) => console.warn('[interactive-terminal] parser write failed:', redactTelemetry(error)));
    this.options.emitData?.({ id: record.id, seq, data }, [...record.attachers]);
    this.resolveWaiters(record);
  }

  private acceptCwdMarker(record: RegistryRecord, data: string): void {
    record.cwdMarkerBuffer = (record.cwdMarkerBuffer + data).slice(-8192);
    const marker = /\x1b\]777;apex-cwd;([^;\x07\x1b]+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
    let match: RegExpExecArray | null;
    while ((match = marker.exec(record.cwdMarkerBuffer))) {
                                                                          
                                                                               
                                                                               
                                                                              
                                    
      record.cwdMarkerBuffer = record.cwdMarkerBuffer.slice(match.index + match[0].length);
      marker.lastIndex = 0;
      if (match[1] !== record.cwdMarkerToken) continue;
      if (record.closeAtNextPrompt && !record.shellReady) {
        record.closeAtNextPrompt = false;
        record.closing = true;
        record.closingSince = Date.now();
        record.updatedAt = record.closingSince;
        try { if (record.pty) this.options.killTree(record.pty); } catch {}
        this.persist();
        this.options.emitChanged?.();
        continue;
      }
      if (!record.shellReady) {
        record.shellReady = true;
        record.updatedAt = Date.now();
        record.inputRevision += 1;
        this.options.emitChanged?.();
      }
    }
  }

  create(owner: InteractiveTerminalOwner, input: InteractiveTerminalCreateOptions): InteractiveTerminalDescriptor {
    if (!owner.ownerSessionId) throw new Error('terminal owner session is required');
    const ownerId = owner.ownerId || owner.ownerSessionId;
    if (input.shell !== 'cmd' && input.shell !== 'powershell') throw new Error('shell must be cmd or powershell');
    const idem = String(input.idempotencyKey || '').slice(0, MAX_IDEMPOTENCY_CHARS);
    if (idem) {
      const priorId = this.idempotency.get(`${ownerId}\u0000${idem}`);
      const prior = priorId ? this.records.get(priorId) : undefined;
      if (prior?.status === 'running') return publicDescriptor(prior);
    }
    const active = [...this.records.values()].filter((item) => item.status === 'running');
    if (active.length >= this.maximumTerminals) throw new Error(`terminal cap reached (${this.maximumTerminals})`);
    if (active.filter((item) => item.ownerId === ownerId).length >= this.maxPerOwner) {
      throw new Error(`session terminal cap reached (${this.maxPerOwner})`);
    }
    const cols = boundedInt(input.cols, DEFAULT_COLS, MIN_COLS, MAX_COLS);
    const rows = boundedInt(input.rows, DEFAULT_ROWS, MIN_ROWS, MAX_ROWS);
    const fallbackName = `${input.shell === 'powershell' ? 'PowerShell' : 'CMD'} ${active.length + 1}`;
    const cwdMarkerToken = randomBytes(16).toString('hex');
    const pty = this.options.spawnPty(input.shell, input.cwd, cols, rows, cwdMarkerToken);
    if (!Number.isInteger(pty.pid) || Number(pty.pid) <= 0) {
      try { this.options.killTree(pty); } catch {}
      throw new Error('ConPTY did not return a process id');
    }
    const id = `term_${Date.now().toString(36)}_${(++this.nextId).toString(36)}`;
    const now = Date.now();
    const record: RegistryRecord = {
      id,
      name: safeName(input.name, fallbackName),
      shell: input.shell,
      cwd: input.cwd,
      pid: Number(pty.pid),
      status: 'running',
      ownerId,
      ownerLabel: owner.ownerLabel,
      provider: owner.provider,
      sessionId: owner.ownerSessionId,
      createdAt: now,
      updatedAt: now,
      attached: false,
      pinned: false,
      exitCode: null,
      cols,
      rows,
      pty,
      rawAnsi: '',
      seq: 0,
      parsedSeq: 0,
      outputRing: [],
      retainedBytes: 0,
      attachers: new Set(),
      writeChain: Promise.resolve(),
      waiters: new Set(),
      pendingInput: '',
      inputRevision: 0,
      inputModelled: true,
      cwdMarkerToken,
      cwdMarkerBuffer: '',
      shellReady: true,
      closeAtNextPrompt: false,
    };
    this.records.set(id, record);
    if (idem) this.idempotency.set(`${ownerId}\u0000${idem}`, id);
    this.options.registerPid?.(record.pid!);
    pty.onData((data) => this.acceptOutput(record, String(data || '')));
    pty.onExit((event) => {
      if (record.status !== 'running') return;
      record.status = 'exited';
      record.exitCode = event.exitCode ?? null;
      record.updatedAt = Date.now();
      record.seq += 1;
      this.options.unregisterPid?.(record.pid || 0);
      record.pid = null;
      record.pty = undefined;
      this.options.emitExit?.({ id, seq: record.seq, code: record.exitCode, signal: event.signal ?? null, endedAt: record.updatedAt }, [...record.attachers]);
      this.resolveWaiters(record, true);
      record.attachers.clear();
      if (record.closing) {
        try { record.headless?.dispose(); } catch {}
        try { record.serializer?.dispose?.(); } catch {}
        this.records.delete(record.id);
        for (const [key, value] of this.idempotency) if (value === record.id) this.idempotency.delete(key);
      }
      this.persist();
      this.options.emitChanged?.();
    });
    void this.ensureParser(record);
    this.persist();
    this.options.emitChanged?.();
    return publicDescriptor(record);
  }

  list(owner: InteractiveTerminalOwner): InteractiveTerminalDescriptor[] {
    return [...this.records.values()]
      .filter((record) => owner.ui || record.ownerId === (owner.ownerId || owner.ownerSessionId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(publicDescriptor);
  }

  async read(owner: InteractiveTerminalOwner, id: string): Promise<{ terminal: InteractiveTerminalDescriptor; snapshotAnsi: string; snapshotSeq: number }> {
    const record = this.ownedTerminal(id, owner);
    const writesAtRead = record.writeChain;
    await writesAtRead;
    await this.ensureParser(record);
    const snapshotAnsi = byteTail(record.serializer?.serialize({ scrollback: 5000 }) || record.rawAnsi, MAX_RETAINED_BYTES);
    return { terminal: publicDescriptor(record), snapshotAnsi, snapshotSeq: record.parsedSeq };
  }

  async attach(owner: InteractiveTerminalOwner, id: string, webContentsId: number) {
    const record = this.ownedTerminal(id, owner);
    record.attachers.add(webContentsId);
    record.updatedAt = Date.now();
    try {
      const snapshot = await this.read(owner, id);
      return { ...snapshot, terminal: publicDescriptor(record) };
    } catch (error) {
                                                                              
      record.attachers.delete(webContentsId);
      throw error;
    }
  }

  detach(owner: InteractiveTerminalOwner, id: string, webContentsId: number): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(id, owner);
    record.attachers.delete(webContentsId);
    record.updatedAt = Date.now();
    return publicDescriptor(record);
  }

  input(owner: InteractiveTerminalOwner, id: string, data: string): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(id, owner);
    if (record.status !== 'running' || !record.pty) throw new Error('terminal is not running');
    if (!data || Buffer.byteLength(data, 'utf8') > MAX_INPUT_BYTES) throw new Error(`terminal input must be 1-${MAX_INPUT_BYTES} bytes`);
    record.pty.write(data);
    this.updateInputShadowFromRaw(record, data);
    record.updatedAt = Date.now();
    return publicDescriptor(record);
  }

  previewInput(
    owner: InteractiveTerminalOwner,
    id: string,
    input: { data?: unknown; key?: unknown },
  ): InteractiveTerminalInputPreview {
    const record = this.ownedTerminal(id, owner);
    if (record.status !== 'running' || !record.pty) throw new Error('terminal is not running');
    const hasData = typeof input.data === 'string';
    const hasKey = input.key != null;
    if (hasData === hasKey) throw new Error('provide exactly one of data or key');
    const revision = record.inputRevision;
    if (hasData) {
      const data = String(input.data);
      if (!data || Buffer.byteLength(data, 'utf8') > MAX_INPUT_BYTES) throw new Error(`terminal input must be 1-${MAX_INPUT_BYTES} bytes`);
      if (!record.shellReady) throw new Error('terminal shell is not ready; wait for the next prompt or send CtrlC');
      if (!record.inputModelled) throw new Error('terminal input state is unmodelled; send CtrlC or create a new terminal');
      if (/[\u0000-\u001f\u007f]/u.test(data)) throw new Error('agent terminal text must be printable; use an explicitly modelled key');
      const nextPendingInput = record.pendingInput + data;
      if (Buffer.byteLength(nextPendingInput, 'utf8') > MAX_INPUT_BYTES) throw new Error(`projected terminal command must not exceed ${MAX_INPUT_BYTES} bytes`);
                                                                               
                                                                        
      return { terminalId: record.id, revision, cwd: record.cwd, projectedCommand: nextPendingInput, wireData: '', nextPendingInput, nextModelled: true, expectsPrompt: false };
    }
    const key = String(input.key || '');
    const wireData = TERMINAL_KEY_WIRE_DATA[key];
    if (wireData === undefined) throw new Error(`agent terminal key is not allowlisted: ${key.slice(0, 48)}`);
    if (key === 'CtrlC') {
      return { terminalId: record.id, revision, cwd: record.cwd, projectedCommand: '', wireData, nextPendingInput: '', nextModelled: true, expectsPrompt: true };
    }
    if (key === 'Enter') {
      if (!record.inputModelled) {
        throw new Error('terminal command state is unmodelled; send CtrlC or create a new terminal before Enter');
      }
                                                                                
                                                                             
                                                                              
      if (!record.shellReady || !record.pendingInput) {
        return {
          terminalId: record.id,
          revision,
          cwd: record.cwd,
          projectedCommand: record.inputModelled ? record.pendingInput : '',
          wireData,
          nextPendingInput: '',
          nextModelled: record.inputModelled,
          expectsPrompt: record.shellReady && record.inputModelled,
        };
      }
                                                                         
                                                                              
                                                                             
                                                                            
                                                                               
      if (Buffer.byteLength(`${record.pendingInput}\r`, 'utf8') > MAX_INPUT_BYTES) throw new Error(`terminal command must not exceed ${MAX_INPUT_BYTES} bytes`);
      return { terminalId: record.id, revision, cwd: record.cwd, projectedCommand: record.pendingInput, wireData: `${record.pendingInput}\r`, nextPendingInput: '', nextModelled: true, expectsPrompt: true };
    }
    if (key === 'Backspace') {
      const nextPendingInput = record.inputModelled ? [...record.pendingInput].slice(0, -1).join('') : record.pendingInput;
                                                                              
                                                                               
                                                           
      const editsBufferedCommand = record.shellReady && record.inputModelled && record.pendingInput.length > 0;
      return { terminalId: record.id, revision, cwd: record.cwd, projectedCommand: nextPendingInput, wireData: editsBufferedCommand ? '' : wireData, nextPendingInput, nextModelled: record.inputModelled, expectsPrompt: false };
    }
                                                                             
                                                                              
                                                                              
                                                                           
    return {
      terminalId: record.id,
      revision,
      cwd: record.cwd,
      projectedCommand: record.inputModelled ? record.pendingInput : '',
      wireData,
      nextPendingInput: record.pendingInput,
      nextModelled: false,
      expectsPrompt: false,
    };
  }

  commitInput(
    owner: InteractiveTerminalOwner,
    preview: InteractiveTerminalInputPreview,
  ): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(preview.terminalId, owner);
    if (record.status !== 'running' || !record.pty) throw new Error('terminal is not running');
    if (record.inputRevision !== preview.revision) throw new Error('terminal input changed during approval; retry from current state');
    if (Buffer.byteLength(preview.wireData, 'utf8') > MAX_INPUT_BYTES) throw new Error(`terminal input must not exceed ${MAX_INPUT_BYTES} bytes`);
    const priorReady = record.shellReady;
    if (preview.closeAfterPrompt) record.closeAtNextPrompt = true;
    if (preview.expectsPrompt) record.shellReady = false;
    if (preview.wireData) {
      try {
        record.pty.write(preview.wireData);
      } catch (error) {
        record.shellReady = priorReady;
        if (preview.closeAfterPrompt) record.closeAtNextPrompt = false;
        throw error;
      }
    }
    record.pendingInput = preview.nextPendingInput;
    record.inputModelled = preview.nextModelled;
    record.inputRevision += 1;
    record.updatedAt = Date.now();
    return publicDescriptor(record);
  }

  private updateInputShadowFromRaw(record: RegistryRecord, data: string): void {
    for (const char of data) {
      if (char === '\r' || char === '\n' || char === '\x03') {
        record.pendingInput = '';
        record.inputModelled = true;
        record.shellReady = false;
      } else if (char === '\x7f' || char === '\b') {
        if (record.inputModelled) record.pendingInput = [...record.pendingInput].slice(0, -1).join('');
      } else if (/^[^\u0000-\u001f\u007f]$/u.test(char) && record.inputModelled) {
        record.pendingInput += char;
      } else {
        record.inputModelled = false;
      }
    }
    record.inputRevision += 1;
  }

  resize(owner: InteractiveTerminalOwner, id: string, cols: number, rows: number): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(id, owner);
    if (record.status !== 'running' || !record.pty) throw new Error('terminal is not running');
    const safeCols = boundedInt(cols, DEFAULT_COLS, MIN_COLS, MAX_COLS);
    const safeRows = boundedInt(rows, DEFAULT_ROWS, MIN_ROWS, MAX_ROWS);
    record.pty.resize(safeCols, safeRows);
    try { record.headless?.resize(safeCols, safeRows); } catch {}
    record.cols = safeCols;
    record.rows = safeRows;
    record.updatedAt = Date.now();
                                                                                       
                                                                                       
                                                                                      
                                                                                     
                                                                                    
                                                                                  
    this.schedulePersist();
    return publicDescriptor(record);
  }

  detachSubscriber(webContentsId: number): void {
    for (const record of this.records.values()) record.attachers.delete(webContentsId);
  }

  wait(owner: InteractiveTerminalOwner, id: string, sinceSeq: number, needle: string, timeoutMs: number, signal?: AbortSignal): Promise<InteractiveTerminalWaitResult> {
    const record = this.ownedTerminal(id, owner);
    const since = boundedInt(sinceSeq, record.seq, 0, Number.MAX_SAFE_INTEGER);
    const text = String(needle || '');
    const chunks = this.chunksSince(record, since);
    const matched = !text || chunks.map((chunk) => chunk.data).join('').includes(text) || (since === 0 && record.rawAnsi.includes(text));
    if (matched || record.status !== 'running') {
      return Promise.resolve({ terminal: publicDescriptor(record), chunks, seq: record.seq, matched, timedOut: false, exited: record.status !== 'running' });
    }
    if (record.waiters.size >= MAX_WAITERS_PER_TERMINAL) return Promise.reject(new Error(`terminal waiter cap reached (${MAX_WAITERS_PER_TERMINAL})`));
    const timeout = boundedInt(timeoutMs, 30_000, 50, MAX_WAIT_MS);
    return new Promise((resolve) => {
      const waiter: OutputWaiter = {
        sinceSeq: since,
        needle: text,
        resolve,
        timer: setTimeout(() => {
          this.removeWaiter(record, waiter);
          resolve({ terminal: publicDescriptor(record), chunks: this.chunksSince(record, since), seq: record.seq, matched: false, timedOut: true, exited: record.status !== 'running' });
        }, timeout),
      };
      try { waiter.timer.unref?.(); } catch {}
      record.waiters.add(waiter);
      if (signal) {
        const onAbort = () => {
          this.removeWaiter(record, waiter);
          resolve({ terminal: publicDescriptor(record), chunks: this.chunksSince(record, since), seq: record.seq, matched: false, timedOut: false, exited: record.status !== 'running' });
        };
        waiter.abort = () => signal.removeEventListener('abort', onAbort);
        if (signal.aborted) { onAbort(); return; }
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  private chunksSince(record: RegistryRecord, sinceSeq: number): Array<{ seq: number; data: string }> {
    return record.outputRing.filter((chunk) => chunk.seq > sinceSeq).map(({ seq, data }) => ({ seq, data }));
  }

  private removeWaiter(record: RegistryRecord, waiter: OutputWaiter): void {
    if (!record.waiters.delete(waiter)) return;
    clearTimeout(waiter.timer);
    waiter.abort?.();
  }

  private resolveWaiters(record: RegistryRecord, exited = false): void {
    for (const waiter of [...record.waiters]) {
      const chunks = this.chunksSince(record, waiter.sinceSeq);
      const matched = !waiter.needle
        || chunks.map((chunk) => chunk.data).join('').includes(waiter.needle)
        || (waiter.sinceSeq === 0 && record.rawAnsi.includes(waiter.needle));
      if (!matched && !exited) continue;
      this.removeWaiter(record, waiter);
      waiter.resolve({ terminal: publicDescriptor(record), chunks, seq: record.seq, matched, timedOut: false, exited: exited || record.status !== 'running' });
    }
  }

  interrupt(owner: InteractiveTerminalOwner, id: string): InteractiveTerminalDescriptor {
    return this.input(owner, id, '\u0003');
  }

  show(owner: InteractiveTerminalOwner, id: string): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(id, owner);
    this.options.emitShow?.(record.id);
    return publicDescriptor(record);
  }

  pin(owner: InteractiveTerminalOwner, id: string, pinned: boolean): InteractiveTerminalDescriptor {
    const record = this.ownedTerminal(id, owner);
    record.pinned = !!pinned;
    if (record.pinned && owner.ui && record.ownerId.startsWith('worker:') && record.sessionId) {
      record.ownerId = record.sessionId;
      record.ownerLabel = 'Main agent';
    }
    record.updatedAt = Date.now();
    this.persist();
    this.options.emitChanged?.();
    return publicDescriptor(record);
  }

     
                                                                                
                                                                           
    
                                                                              
                                                                              
                                                                      
     
  private forceReapWedged(record: RegistryRecord, reason: string): void {
    const detail = {
      id: record.id,
      pid: record.pid,
      ownerId: record.ownerId,
      closingForMs: record.closingSince ? Date.now() - record.closingSince : null,
      reason,
    };
                                                                             
    let killConfirmation: void | boolean | Promise<boolean> = undefined;
    try { if (record.pty) killConfirmation = this.options.killTree(record.pty); } catch (error) {
      console.warn('[interactive-terminal] force-reap kill failed:', redactTelemetry(error));
    }
    console.warn('[interactive-terminal] force-reaped wedged terminal:', JSON.stringify(detail));
    try { record.headless?.dispose(); } catch {}
    try { record.serializer?.dispose?.(); } catch {}
    const ownedPid = record.pid;
    if (ownedPid) {
      if (killConfirmation && typeof (killConfirmation as Promise<boolean>).then === 'function') {
        void Promise.resolve(killConfirmation).then((confirmed) => {
          if (!confirmed) return;
          try { this.options.unregisterPid?.(ownedPid); } catch {}
        }, (error) => {
          console.warn('[interactive-terminal] force-reap confirmation failed; pid ownership retained:', redactTelemetry(error));
        });
      } else if (killConfirmation !== false) {
        try { this.options.unregisterPid?.(ownedPid); } catch {}
      }
    }
                                                                           
    record.status = record.status === 'running' ? 'interrupted' : record.status;
    record.updatedAt = Date.now();
    record.pid = null;
    record.pty = undefined;
    record.closing = false;
    record.closingSince = undefined;
    this.resolveWaiters(record, true);
    record.attachers.clear();
    this.records.delete(record.id);
    for (const [key, value] of this.idempotency) if (value === record.id) this.idempotency.delete(key);
    this.persist();
    this.options.emitChanged?.();
  }

     
                                                                               
                                                                                
                                    
     
  reapWedgedClosings(graceMs: number = WEDGED_CLOSE_GRACE_MS): number {
    const now = Date.now();
    const grace = Number.isFinite(graceMs) && graceMs >= 0 ? graceMs : WEDGED_CLOSE_GRACE_MS;
    let reaped = 0;
    for (const record of [...this.records.values()]) {
      if (!record.closing) continue;
      const since = record.closingSince ?? record.updatedAt;
      if (now - since < grace) continue;
      this.forceReapWedged(record, `close did not complete within ${grace}ms`);
      reaped += 1;
    }
    return reaped;
  }

  close(owner: InteractiveTerminalOwner, id: string): void {
    const record = this.ownedTerminal(id, owner);
    if (record.pty) {
      if (!record.closing) {
        record.closing = true;
        record.closingSince = Date.now();
        record.updatedAt = record.closingSince;
        try { this.options.killTree(record.pty); } catch {}
      } else if (Date.now() - (record.closingSince ?? record.updatedAt) >= WEDGED_CLOSE_GRACE_MS) {
                                                                          
        this.forceReapWedged(record, 'close() re-issued on a wedged teardown');
        return;
      }
      this.persist();
      this.options.emitChanged?.();
      return;
    }
    try { record.headless?.dispose(); } catch {}
    try { record.serializer?.dispose?.(); } catch {}
    record.status = record.status === 'running' ? 'interrupted' : record.status;
    this.resolveWaiters(record, true);
    this.records.delete(record.id);
    for (const [key, value] of this.idempotency) if (value === record.id) this.idempotency.delete(key);
    this.persist();
    this.options.emitChanged?.();
  }

  reconcileOwners(liveOwnerIds: Set<string>): number {
    let closed = 0;
    for (const record of [...this.records.values()]) {
      if (record.closing || record.ownerId === '__operator__' || (record.sessionId && liveOwnerIds.has(record.sessionId))) continue;
      this.close({ ownerSessionId: record.sessionId || record.ownerId, ownerId: record.ownerId }, record.id);
      closed += 1;
    }
    return closed;
  }

  closeOwner(ownerId: string): number {
    let closed = 0;
    for (const record of [...this.records.values()]) {
      if (record.ownerId !== ownerId || record.pinned || record.closing) continue;
      this.close({ ownerSessionId: record.sessionId || ownerId, ownerId }, record.id);
      closed += 1;
    }
    return closed;
  }

  closeIdle(idleMs: number): number {
                                                                            
    this.reapWedgedClosings();
    const now = Date.now();
    let closed = 0;
    for (const record of [...this.records.values()]) {
                                                                                
                                                                               
                                                        
      if (
        record.status !== 'running'
        || record.pinned
        || record.closing
        || record.attachers.size > 0
        || record.waiters.size > 0
        || now - record.updatedAt < idleMs
      ) continue;
      this.close({ ownerSessionId: record.sessionId || record.ownerId, ownerId: record.ownerId }, record.id);
      closed += 1;
    }
    return closed;
  }

  disposeAll(): void {
    for (const record of [...this.records.values()]) {
      try { this.close({ ownerSessionId: record.sessionId || record.ownerId, ownerId: record.ownerId }, record.id); } catch {}
    }
                                                                            
                                                          
    this.reapWedgedClosings(0);
                                                                                       
                                                                                     
                                                           
    this.flushPersist();
  }
}
