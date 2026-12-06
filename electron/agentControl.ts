                                                                              
                                                                                 
                                                                              
                                                                         
  
                                                                                
                                                                                   
                                                                           
                                                                                
                                                                            
  
                    
                                                                  
                                                                    
                                                            
                                                        
                                                                                
                                                                               
                           
                                                                                 
                                
  
                                                                              
                                                                                 
//                                                                            
// ---------------------------------------------------------------------------

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Socket } from 'node:net';
import type { BrowserWindow } from 'electron';

export interface AgentControlStatus {
                                                                             
  enabled: boolean;
                                                                            
  controlling: boolean;
                                                 
  port: number | null;
                             
  pid: number;
                                                                      
  lastAction: string | null;
                                            
  lastActionAt: number | null;
}

export interface AgentControlStateSummary {
  sessions: Array<{ id: string; title?: string; busy?: boolean }>;
  activeSessionId: string | null;
}

export interface AgentControlDeps {
  userDataDir: string;
                                                                   
  getWindow: () => BrowserWindow | null;
                                              
  getStateSummary: () => AgentControlStateSummary | Promise<AgentControlStateSummary>;
                                                                            
  onStatus: (status: AgentControlStatus) => void;
     
                                                                              
                                                                              
                                                                          
                                                                               
     
  runCommand?: (verb: string, args: Record<string, unknown>) => Promise<unknown>;
  log?: (...args: unknown[]) => void;
}

const CONTROL_FILE = 'agent-control.json';
const PULSE_MS = 1500;
const MAX_BODY = 8 * 1024 * 1024;                                         

export class AgentControl {
  private deps: AgentControlDeps;
  private server: http.Server | null = null;
  private token: string | null = null;
  private port: number | null = null;
  private enabled = false;
  private controlling = false;
  private lastAction: string | null = null;
  private lastActionAt: number | null = null;
  private pulseTimer: NodeJS.Timeout | null = null;
                                                                                           
  private lifecycleTail: Promise<void> = Promise.resolve();
  private sockets = new Set<Socket>();

  constructor(deps: AgentControlDeps) {
    this.deps = deps;
  }

  private get controlFilePath(): string {
    return path.join(this.deps.userDataDir, CONTROL_FILE);
  }

  private log(...args: unknown[]): void {
    try { this.deps.log?.('[agent-control]', ...args); } catch {}
  }

  status(): AgentControlStatus {
    return {
      enabled: this.enabled,
      controlling: this.controlling,
      port: this.port,
      pid: process.pid,
      lastAction: this.lastAction,
      lastActionAt: this.lastActionAt,
    };
  }

  private emit(): void {
    try { this.deps.onStatus(this.status()); } catch {}
  }

                                                                             
  private pulse(label: string): void {
    this.lastAction = label;
    this.lastActionAt = Date.now();
    this.controlling = true;
    if (this.pulseTimer) { clearTimeout(this.pulseTimer); this.pulseTimer = null; }
    this.pulseTimer = setTimeout(() => {
      this.controlling = false;
      this.pulseTimer = null;
      this.emit();
    }, PULSE_MS);
    this.emit();
  }

  isEnabled(): boolean { return this.enabled; }

  private enqueueLifecycle(run: () => Promise<AgentControlStatus>): Promise<AgentControlStatus> {
    const pending = this.lifecycleTail.then(run, run);
    this.lifecycleTail = pending.then(() => undefined, () => undefined);
    return pending;
  }

                                                                           
  enable(): Promise<AgentControlStatus> {
    return this.enqueueLifecycle(() => this.enableSerialized());
  }

  private async enableSerialized(): Promise<AgentControlStatus> {
    if (this.enabled && this.server) return this.status();
    const token = crypto.randomBytes(32).toString('hex');
                                                                            
                                                                                  
    const server = http.createServer((req, res) => this.handle(req, res, token));
    server.requestTimeout = 15_000;
    server.headersTimeout = 10_000;
    server.keepAliveTimeout = 5_000;
    server.maxRequestsPerSocket = 20;
    server.setTimeout(15_000, (socket) => socket.destroy());
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    });
    server.on('error', (e) => { this.log('server error', e); });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
                                             
        server.listen(0, '127.0.0.1', () => {
          server.removeListener('error', reject);
          resolve();
        });
      });
    } catch (error) {
      try { server.close(); } catch {}
      throw error;
    }
    const addr = server.address();
    this.port = typeof addr === 'object' && addr ? addr.port : null;
    this.token = token;
    this.server = server;
    this.enabled = true;
    this.writeControlFile();
    this.log('enabled on 127.0.0.1:' + this.port);
    this.emit();
    return this.status();
  }

                                                                                 
  disable(): Promise<AgentControlStatus> {
    return this.enqueueLifecycle(() => this.disableSerialized());
  }

  private async disableSerialized(): Promise<AgentControlStatus> {
    if (this.pulseTimer) { clearTimeout(this.pulseTimer); this.pulseTimer = null; }
    this.controlling = false;
    const server = this.server;
    this.server = null;
    this.token = null;
    this.port = null;
    this.enabled = false;
    this.lastAction = null;
    this.lastActionAt = null;
    this.deleteControlFile();
    if (server) {
      await new Promise<void>((resolve) => {
        let settled = false;
        let timer: NodeJS.Timeout | undefined;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve();
        };
        timer = setTimeout(() => {
          try { server.closeAllConnections(); } catch {}
          for (const socket of this.sockets) {
            try { socket.destroy(); } catch {}
          }
          this.sockets.clear();
          finish();
        }, 500);
        try {
          server.close(finish);
          server.closeAllConnections();
          for (const socket of this.sockets) {
            try { socket.destroy(); } catch {}
          }
          this.sockets.clear();
        } catch {
          finish();
        }
      });
    }
    this.log('disabled');
    this.emit();
    return this.status();
  }

  private writeControlFile(): void {
    try {
      const payload = JSON.stringify({ port: this.port, token: this.token, pid: process.pid }, null, 2);
                                                                                    
                                                        
      fs.writeFileSync(this.controlFilePath, payload, { mode: 0o600 });
      try { fs.chmodSync(this.controlFilePath, 0o600); } catch {}
    } catch (e) { this.log('writeControlFile failed', e); }
  }

  private deleteControlFile(): void {
    try { if (fs.existsSync(this.controlFilePath)) fs.unlinkSync(this.controlFilePath); } catch {}
  }

                                                                              
         
                                                                              

  private send(res: http.ServerResponse, code: number, body: unknown): void {
    const json = JSON.stringify(body);
    res.writeHead(code, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
                                                                           
      'access-control-allow-origin': 'null',
    });
    res.end(json);
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) { reject(new Error('body too large')); try { req.destroy(); } catch {} return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
      req.on('error', reject);
    });
  }

  private authOk(req: http.IncomingMessage, expectedToken: string): boolean {
    const h = req.headers['x-apex-control-token'];
    const got = Array.isArray(h) ? h[0] : h;
    if (!got) return false;
                             
    try {
      const a = Buffer.from(String(got));
      const b = Buffer.from(expectedToken);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    } catch { return false; }
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse, expectedToken: string): Promise<void> {
    try {
      if (!this.authOk(req, expectedToken)) { this.send(res, 401, { ok: false, error: 'unauthorized' }); return; }
      const url = (req.url || '/').split('?')[0];
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'GET' && url === '/state') {
        const summary = await this.deps.getStateSummary();
        this.send(res, 200, { ok: true, ...summary, controlling: this.controlling, enabled: this.enabled });
        return;
      }

      const win = this.deps.getWindow();
      const wc = win && !win.isDestroyed() ? win.webContents : null;

      if (method === 'POST' && url === '/screenshot') {
        if (!wc) { this.send(res, 503, { ok: false, error: 'no window' }); return; }
        this.pulse('Reading screen');
        const img = await win!.webContents.capturePage();
        const png = img.toPNG().toString('base64');
        this.send(res, 200, { ok: true, mime: 'image/png', base64: png });
        return;
      }

      if (method === 'POST' && url === '/eval') {
        if (!wc) { this.send(res, 503, { ok: false, error: 'no window' }); return; }
        const raw = await this.readBody(req);
        let js = '';
        try { js = String(JSON.parse(raw || '{}').js || ''); } catch { this.send(res, 400, { ok: false, error: 'bad json' }); return; }
        if (!js) { this.send(res, 400, { ok: false, error: 'missing js' }); return; }
        this.pulse('Running a command');
        try {
          const result = await wc.executeJavaScript(js, true);
          this.send(res, 200, { ok: true, result: safeSerialize(result) });
        } catch (e) {
          this.send(res, 200, { ok: false, error: String((e as Error)?.message || e) });
        }
        return;
      }

      if (method === 'POST' && url === '/cmd') {
        if (!this.deps.runCommand) { this.send(res, 501, { ok: false, error: 'commands not wired' }); return; }
        const raw = await this.readBody(req);
        let verb = '';
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(raw || '{}');
          verb = String(parsed.verb || '');
          args = parsed.args && typeof parsed.args === 'object' ? parsed.args : {};
        } catch { this.send(res, 400, { ok: false, error: 'bad json' }); return; }
        if (!verb) { this.send(res, 400, { ok: false, error: 'missing verb' }); return; }
        this.pulse(`Command: ${verb}`);
        try {
          const result = await this.deps.runCommand(verb, args);
          this.send(res, 200, { ok: true, result: safeSerialize(result) });
        } catch (e) {
          this.send(res, 200, { ok: false, error: String((e as Error)?.message || e) });
        }
        return;
      }

      if (method === 'POST' && url === '/input') {
        if (!wc) { this.send(res, 503, { ok: false, error: 'no window' }); return; }
        const raw = await this.readBody(req);
        let body: { kind?: string; selector?: string; text?: string } = {};
        try { body = JSON.parse(raw || '{}'); } catch { this.send(res, 400, { ok: false, error: 'bad json' }); return; }
        const kind = String(body.kind || '');
        if (kind !== 'click' && kind !== 'type') { this.send(res, 400, { ok: false, error: 'kind must be click|type' }); return; }
        this.pulse(kind === 'click' ? 'Clicking' : 'Typing');
        const js = kind === 'click'
          ? clickSnippet(body.selector || '')
          : typeSnippet(body.text || '', body.selector);
        try {
          const result = await wc.executeJavaScript(js, true);
          this.send(res, 200, { ok: true, result: safeSerialize(result) });
        } catch (e) {
          this.send(res, 200, { ok: false, error: String((e as Error)?.message || e) });
        }
        return;
      }

      this.send(res, 404, { ok: false, error: 'not found' });
    } catch (e) {
      try { this.send(res, 500, { ok: false, error: String((e as Error)?.message || e) }); } catch {}
    }
  }
}

                                                                              
function safeSerialize(v: unknown): unknown {
  try {
    JSON.stringify(v);
    return v;
  } catch {
    try { return String(v); } catch { return null; }
  }
}

                                                                                
                                                                               
                                                                         
function clickSnippet(selector: string): string {
  const sel = JSON.stringify(selector);
  return `(() => {
    try {
      const el = document.querySelector(${sel});
      if (!el) return { ok: false, error: 'no element for selector' };
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const opts = { bubbles: true, cancelable: true, view: window, clientX: cx, clientY: cy };
      for (const t of ['pointerdown','mousedown','pointerup','mouseup','click']) {
        try { el.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, opts)); } catch { el.dispatchEvent(new MouseEvent(t.replace('pointer','mouse'), opts)); }
      }
      if (typeof el.click === 'function') { try { el.click(); } catch {} }
      return { ok: true, tag: el.tagName, text: (el.textContent||'').trim().slice(0,80) };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  })()`;
}

function typeSnippet(text: string, selector?: string): string {
  const t = JSON.stringify(text);
  const sel = JSON.stringify(selector || '');
  return `(() => {
    try {
      const el = ${selector ? `document.querySelector(${sel})` : 'document.activeElement'};
      if (!el) return { ok: false, error: 'no target element' };
      el.focus();
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : el instanceof HTMLInputElement ? HTMLInputElement.prototype : null;
      if (proto) {
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, ${t}); else el.value = ${t};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable) {
        el.textContent = ${t};
        el.dispatchEvent(new InputEvent('input', { bubbles: true }));
      } else {
        return { ok: false, error: 'element not typeable' };
      }
      return { ok: true, tag: el.tagName };
    } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
  })()`;
}
