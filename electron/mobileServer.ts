// Mobile relay server                                             
                                                                        
  
                                                                       
                                                        
                                                                 
                                                                           
                                                             
                                                                                   
                                                                              
                                                              
                                                                              
  
                                                                         
                                                                          
                 

import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import { URL } from 'node:url';
import type { MobileSideChatContext, MobileSideChatResult } from './mobileSideChatGate';

                                                                             
                                                                                
function lanIPv4s(): string[] {
  const out: string[] = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const ni of ifaces[name] || []) {
        if (ni.family === 'IPv4' && !ni.internal && !ni.address.startsWith('169.254.')) out.push(ni.address);
      }
    }
  } catch {
         
  }
  return out;
}

export interface MobilePairingRecord {
  token: string;
  createdAt: number;
  expiresAt: number;
  label?: string;
}

export interface MobilePairingStore {
  load(): MobilePairingRecord[];
  save(records: MobilePairingRecord[]): void;
}

export interface MobileServerConfig {
  port: number;
                                                                   
  pairingStore?: MobilePairingStore;
                                                                            
                                                                       
                                 
  bindHost?: string;
                                                                             
                                    
  startStream: (
    prompt: string,
    opts: { model?: string; permissionMode?: string; enableTools?: boolean; systemPrompt?: string },
    cb: (kind: 'chunk' | 'done' | 'error' | 'tool_use' | 'tool_result' | 'usage', data: any) => void,
  ) => string;
  cancelStream: (streamId: string) => void;
  listSessions: () => Array<{ id: string; title: string; model: string }>;
                                                                          
                                                                             
                                                                             
                                                           
  sideChatAsk?: (
    sessionId: string,
    question: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    context: MobileSideChatContext,
  ) => Promise<MobileSideChatResult>;
                                                                        
                                                                       
                                                                        
  listApprovals?: () => Array<{
    id: string; kind: string; summary: string; preview?: string;
    value_usd?: number; tier: string; created: number;
  }>;
  resolveApproval?: (id: string, decision: 'approved' | 'rejected') => boolean;
                                                                         
                                                                          
                                                                        
  consumeApprovalActionToken?: (
    token: string,
    id: string,
    decision: 'approved' | 'rejected',
  ) => boolean;
                                                                               
                                                             
  getBrief?: () => Promise<{ brief: string; pending: number }> | { brief: string; pending: number };
  iconPng?: Buffer;
}

export interface MobileServerHandle {
  server: http.Server;
  port: number;
  pairingToken: string;
  pairingExpiresAt: number;
  url: string;
                                                                                
                                                                           
  lanUrls: string[];
                                                       
  bindHost: string;
  close: () => Promise<void>;
                                                                          
                                                                     
  terminateStreamsForToken: (tok: string) => number;
}

let activeHandle: MobileServerHandle | null = null;
const validTokens = new Map<string, Omit<MobilePairingRecord, 'token'>>();
let pairingStore: MobilePairingStore | null = null;

function pairingSnapshot(): MobilePairingRecord[] {
  return Array.from(validTokens, ([token, record]) => ({ token, ...record }));
}

function persistPairings(): void {
  pairingStore?.save(pairingSnapshot());
}

function loadPairings(store: MobilePairingStore | undefined): void {
  pairingStore = store || null;
  validTokens.clear();
  if (!pairingStore) return;
  const now = Date.now();
  for (const record of pairingStore.load()) {
    if (!record || typeof record.token !== 'string' || record.token.length < 20) continue;
    if (!Number.isFinite(record.createdAt) || !Number.isFinite(record.expiresAt) || record.expiresAt <= now) continue;
    validTokens.set(record.token, {
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
      ...(record.label ? { label: String(record.label).slice(0, 200) } : {}),
    });
  }
}

function mutatePairings<T>(mutation: () => T): T {
  const before = new Map(validTokens);
  try {
    const result = mutation();
    persistPairings();
    return result;
  } catch (error) {
    validTokens.clear();
    for (const [token, record] of before) validTokens.set(token, record);
    throw error;
  }
}

function makePairingRecord(label?: string): { token: string; record: Omit<MobilePairingRecord, 'token'> } {
  const token = crypto.randomBytes(24).toString('base64url');
  const createdAt = Date.now();
  return {
    token,
    record: {
      createdAt,
      expiresAt: createdAt + 30 * 24 * 60 * 60 * 1000,
      ...(label ? { label } : {}),
    },
  };
}

function newPairingToken(label?: string): string {
  const next = makePairingRecord(label);
  return mutatePairings(() => {
    validTokens.set(next.token, next.record);
    return next.token;
  });
}

function tokenValid(tok: string | null | undefined): boolean {
  if (!tok) return false;
  const rec = validTokens.get(tok);
  if (!rec) return false;
  if (Date.now() > rec.expiresAt) {
    try {
      mutatePairings(() => validTokens.delete(tok));
    } catch {
      validTokens.delete(tok);
    }
    return false;
  }
  return true;
}

function authOf(req: http.IncomingMessage): string | null {
  const h = req.headers['authorization'];
  if (typeof h !== 'string') return null;
  if (!h.startsWith('Bearer ')) return null;
  return h.slice(7).trim();
}

function send(res: http.ServerResponse, status: number, body: string | Buffer, contentType = 'text/plain') {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  res.end(body);
}

function sendJSON(res: http.ServerResponse, status: number, obj: unknown) {
  send(res, status, JSON.stringify(obj), 'application/json');
}

const MOBILE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Claude">
<link rel="manifest" href="/mobile/manifest.webmanifest">
<link rel="apple-touch-icon" href="/mobile/icon.png">
<title>Apex</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #0d0c0a;
    --panel: #15140f;
    --border: #2a261d;
    --text: #e8e2d1;
    --muted: #807968;
    --accent: #cc785c;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; height: 100dvh; background: var(--bg); color: var(--text); font: 14px -apple-system,system-ui,Segoe UI,Roboto,sans-serif; }
  body { display: flex; flex-direction: column; padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
  header { padding: 12px 16px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 8px; }
  header .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
  header h1 { margin: 0; font-size: 16px; font-weight: 600; }
  header .conn { margin-left: auto; font-size: 11px; color: var(--muted); }
  .feed { flex: 1; overflow-y: auto; padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; }
  .bubble { padding: 10px 12px; border-radius: 12px; max-width: 85%; white-space: pre-wrap; word-wrap: break-word; }
  .bubble.user { align-self: flex-end; background: var(--panel); border: 1px solid var(--border); }
  .bubble.assistant { align-self: flex-start; }
  .bubble .meta { font-size: 10px; color: var(--muted); margin-top: 4px; }
  .sessbar { display: flex; align-items: center; gap: 8px; padding: 8px 12px 0; }
  .sessbar label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .08em; font-weight: 600; }
  .sessbar select { flex: 1; min-width: 0; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 7px 9px; font: inherit; font-size: 13px; }
  form { padding: 8px 12px 12px; border-top: 1px solid var(--border); display: flex; gap: 8px; }
  textarea { flex: 1; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 12px; padding: 10px 12px; font: inherit; resize: none; min-height: 44px; outline: none; }
  textarea:focus { border-color: var(--accent); }
  button { background: var(--accent); color: #1a1612; border: 0; border-radius: 12px; padding: 0 18px; font-weight: 700; font-size: 13px; min-width: 64px; }
  button:disabled { opacity: 0.3; }
  .err { background: #3a1a14; border: 1px solid #6a2a1a; color: #ffb8a0; padding: 8px 12px; border-radius: 8px; font-size: 12px; }
  .pair { padding: 24px; }
  .pair input { width: 100%; background: var(--panel); border: 1px solid var(--border); color: var(--text); border-radius: 8px; padding: 12px; font: inherit; }
  .pair button { width: 100%; height: 44px; margin-top: 12px; }
  .brief { margin: 8px 12px 0; padding: 10px 12px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; font-size: 12px; color: var(--muted); white-space: pre-wrap; word-wrap: break-word; }
  .brief b { color: var(--text); font-size: 12px; display: block; margin-bottom: 4px; }
  .approvals { display: flex; flex-direction: column; gap: 8px; padding: 0 12px; }
  .approvals:empty { display: none; }
  .acard { background: var(--panel); border: 1px solid var(--border); border-left: 3px solid var(--accent); border-radius: 12px; padding: 12px; }
  .acard.red { border-left-color: #d2453a; }
  .acard .top { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
  .acard .tier { font-size: 10px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; padding: 2px 7px; border-radius: 999px; background: rgba(204,120,92,.18); color: var(--accent); }
  .acard .tier.red { background: rgba(210,69,58,.18); color: #ff8d80; }
  .acard .kind { font-weight: 700; font-size: 13px; }
  .acard .usd { margin-left: auto; font-weight: 700; font-size: 13px; color: var(--accent); }
  .acard .summary { font-size: 13px; color: var(--text); margin-bottom: 6px; white-space: pre-wrap; word-wrap: break-word; }
  .acard .preview { font-size: 11px; color: var(--muted); background: rgba(0,0,0,.25); border-radius: 8px; padding: 8px; max-height: 140px; overflow: auto; white-space: pre-wrap; word-wrap: break-word; margin-bottom: 8px; font-family: ui-monospace,SFMono-Regular,Menlo,monospace; }
  .acard .acts { display: flex; gap: 8px; }
  .acard .acts button { flex: 1; height: 40px; min-width: 0; }
  .acard .reject { background: transparent; color: #ff8d80; border: 1px solid #6a2a1a; }
  .acard .redonly { font-size: 11px; color: #ff8d80; padding-top: 4px; }
  .slashmenu { margin: 0 12px 4px; background: var(--panel); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; max-height: 220px; overflow-y: auto; }
  .slashmenu[hidden] { display: none; }
  .slash-item { display: flex; align-items: baseline; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border); cursor: pointer; }
  .slash-item:last-child { border-bottom: 0; }
  .slash-item.sel { background: rgba(204,120,92,.14); }
  .slash-item .nm { font-weight: 700; font-size: 13px; color: var(--accent); font-family: ui-monospace,SFMono-Regular,Menlo,monospace; }
  .slash-item .ds { font-size: 12px; color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sidechat { position: fixed; inset: 0; z-index: 40; background: rgba(0,0,0,.55); display: flex; flex-direction: column; justify-content: flex-end; }
  .sidechat[hidden] { display: none; }
  .sidechat .sheet { background: var(--bg); border-top: 1px solid var(--border); border-radius: 16px 16px 0 0; max-height: 78dvh; display: flex; flex-direction: column; padding-bottom: env(safe-area-inset-bottom); }
  .sidechat .schead { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
  .sidechat .schead b { font-size: 14px; }
  .sidechat .schead .sub { font-size: 11px; color: var(--muted); }
  .sidechat .schead .close { margin-left: auto; background: transparent; color: var(--muted); border: 1px solid var(--border); border-radius: 8px; min-width: 0; padding: 4px 10px; font-weight: 600; }
  .sidechat .scfeed { flex: 1; overflow-y: auto; padding: 12px 16px; display: flex; flex-direction: column; gap: 10px; min-height: 120px; }
  .sidechat .scform { display: flex; gap: 8px; padding: 8px 12px 12px; border-top: 1px solid var(--border); }
  /* Apex motion language: CSS-only LAN mapping of the desktop lifecycle. */
  .motion-live-region { position: fixed; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
  .bubble[data-motion-phase] { position: relative; padding-left: 42px; contain: paint; }
  .bubble[data-motion-phase]::before { content: ''; position: absolute; left: 12px; top: 11px; width: 22px; height: 13px; pointer-events: none; opacity: .58; background: repeating-linear-gradient(to bottom, var(--accent) 0 1px, transparent 1px 3px); transform-origin: center; }
  .bubble[data-motion-phase]::after { content: ''; position: absolute; left: 12px; top: 27px; width: 20px; height: 2px; pointer-events: none; background: var(--accent); opacity: 0; transform: translateX(-16px); }
  [data-motion-phase="idle"]::before { opacity: .22; }
  [data-motion-phase="queued"]::before { animation: lan-map-enter 180ms ease-out 1 both; }
  [data-motion-phase="thinking"]::before { animation: lan-map-think 2.4s ease-in-out infinite alternate; }
  [data-motion-phase="tool"]::before { transform: skewY(-8deg) scaleX(.88); }
  [data-motion-phase="browser"]::before { transform: skewX(12deg) scaleX(.82); }
  [data-motion-phase="tool"]::after, [data-motion-phase="browser"]::after, [data-motion-phase="steered"]::after { animation: lan-ember-transit 420ms ease-out 1 both; }
  [data-motion-phase="streaming"]::before { animation: lan-map-read 420ms ease-out 1 both; }
  [data-motion-phase="compaction"]::before { animation: lan-map-fold 700ms ease-out 1 both; }
  [data-motion-phase="steered"]::before { transform: translateX(3px) skewX(-12deg); }
  [data-motion-phase="done"]::before { animation: lan-map-settle 700ms ease-out 1 both; }
  [data-motion-phase="done"]::after { left: auto; right: 4px; top: 4px; width: 6px; height: 6px; opacity: 1; transform: none; background: transparent; border-top: 1px solid var(--accent); border-right: 1px solid var(--accent); }
  [data-motion-phase="error"]::before { background: repeating-linear-gradient(to right, var(--accent) 0 8px, transparent 8px 11px); height: 1px; }
  [data-motion-phase="error"]::after { opacity: .8; transform: none; background: var(--accent); }
  [data-motion-phase="stopped"]::before { height: 1px; top: 17px; }
  html[data-motion-paused="true"] [data-motion-phase]::before, html[data-motion-paused="true"] [data-motion-phase]::after, [data-motion-paused="true"]::before, [data-motion-paused="true"]::after { animation-play-state: paused !important; }
  @keyframes lan-map-enter { from { opacity: 0; transform: translateX(-4px); } }
  @keyframes lan-map-think { from { transform: scaleX(.78); } to { transform: scaleX(1); } }
  @keyframes lan-map-read { from { transform: scaleY(1.3); } to { transform: scaleY(1); } }
  @keyframes lan-map-fold { to { transform: scaleX(.08); opacity: .62; } }
  @keyframes lan-map-settle { to { opacity: .24; transform: scaleY(.2); } }
  @keyframes lan-ember-transit { from { opacity: 0; transform: translateX(-16px); } 20% { opacity: 1; } to { opacity: 0; transform: translateX(12px); } }
  @media (prefers-reduced-motion: reduce) { .bubble[data-motion-phase]::before, .bubble[data-motion-phase]::after { animation: none !important; transition-duration: 120ms !important; } }
  @media (forced-colors: active) { .bubble[data-motion-phase]::before, .bubble[data-motion-phase]::after { background-color: CanvasText; } }
</style>
</head>
<body>
<div id="root"></div>
<script src="/mobile/app.js"></script>
</body>
</html>
`;

const MOBILE_JS = `(function(){
  const KEY = 'cab.mobile.token';
  const tokenInUrl = new URLSearchParams(location.search).get('t');
  if (tokenInUrl) {
    localStorage.setItem(KEY, tokenInUrl);
    history.replaceState({}, '', '/mobile/');
  }
  const token = localStorage.getItem(KEY);
  const root = document.getElementById('root');

  if (!token) {
    root.innerHTML =
      '<div class="pair">' +
      '<h2>Pair this device</h2>' +
      '<p style="color:var(--muted);font-size:13px">Open Apex on your desktop, scan the QR or paste the pairing token below.</p>' +
      '<input id="tok" placeholder="Pairing token" autocomplete="off" />' +
      '<button id="connectBtn">Connect</button>' +
      '</div>';
    document.getElementById('connectBtn').addEventListener('click', function() {
      var v = document.getElementById('tok').value.trim();
      if (!v) return;
      localStorage.setItem(KEY, v);
      location.reload();
    });
    return;
  }

  root.innerHTML =
    '<header><span class="dot"></span><h1>Claude</h1><span class="conn" id="conn">connecting…</span></header>' +
    '<div id="motionPhaseLive" class="motion-live-region" role="status" aria-live="polite" aria-atomic="true"></div>' +
    '<div class="brief" id="brief" hidden></div>' +
    '<div class="approvals" id="approvals"></div>' +
    '<div class="feed" id="feed"></div>' +
    '<div class="sessbar"><label>Send into</label><select id="sess"><option value="__detached__">Quick ask (no session)</option></select></div>' +
    '<div class="slashmenu" id="slashmenu" hidden></div>' +
    '<form id="form"><textarea id="input" placeholder="Message Claude…" rows="1"></textarea><button id="send" type="submit">Send</button></form>' +
    '<div class="sidechat" id="sidechat" hidden><div class="sheet">' +
    '<div class="schead"><div><b>Side question</b><div class="sub">Doesn\u2019t interrupt the agent</div></div><button type="button" class="close" id="scClose">Close</button></div>' +
    '<div class="scfeed" id="scFeed"></div>' +
    '<div class="scform"><textarea id="scInput" placeholder="Ask on the side\u2026" rows="1"></textarea><button type="button" id="scAsk">Ask</button></div>' +
    '</div></div>';

  const feed = document.getElementById('feed');
  const form = document.getElementById('form');
  const inp = document.getElementById('input');
  const conn = document.getElementById('conn');
  const sessSel = document.getElementById('sess');
  let lastAssistant = null;
  var lastAnnouncedMotionPhase = 'idle';
  var MOTION_PHASES = ['idle', 'queued', 'thinking', 'tool', 'browser', 'streaming', 'compaction', 'steered', 'done', 'error', 'stopped'];
  var phoneMotionObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (!entry.target.isConnected) { phoneMotionObserver.unobserve(entry.target); return; }
      entry.target.setAttribute('data-motion-paused', entry.isIntersecting ? 'false' : 'true');
    });
  }, { threshold: 0.01 });
  function motionAriaLabel(phase) {
    return ({ idle:'Idle', queued:'Queued to begin', thinking:'Thinking', tool:'Using a tool', browser:'Acting in the browser', streaming:'Writing the response', compaction:'Compacting context', steered:'Applying operator guidance', done:'Completed and settled', error:'Stopped by an error', stopped:'Stopped by the operator' })[phase] || 'Idle';
  }
  function lanMotionPhaseForEvent(kind, data) {
    if (kind === 'start' || kind === 'queued') return 'queued';
    if (kind === 'thinking') return 'thinking';
    if (kind === 'chunk') return 'streaming';
    if (kind === 'compaction' || kind === 'compacting') return 'compaction';
    if (kind === 'steer') return 'steered';
    if (kind === 'done') return 'done';
    if (kind === 'stopped') return 'stopped';
    if (kind === 'error') return /cancel|abort|stopp/i.test(String(data && (data.message || data) || '')) ? 'stopped' : 'error';
    if (kind === 'tool' || kind === 'tool_use') return /browser|navigate|screenshot|click|web_search|open_url/i.test(String(data && data.name || '')) ? 'browser' : 'tool';
    return 'idle';
  }
  function announceMotionPhase(phase) {
    if (phase === 'idle' || phase === lastAnnouncedMotionPhase) return;
    lastAnnouncedMotionPhase = phase;
    var region = document.getElementById('motionPhaseLive');
    if (region) region.textContent = motionAriaLabel(phase);
  }
  function motionMark(node, phase) {
    var safe = MOTION_PHASES.indexOf(phase) >= 0 ? phase : 'idle';
    node.setAttribute('data-motion-phase', safe);
    announceMotionPhase(safe);
    if (phoneMotionObserver) phoneMotionObserver.observe(node);
    return node;
  }
  function syncMotionVisibility() { document.documentElement.setAttribute('data-motion-paused', document.hidden ? 'true' : 'false'); }
  document.addEventListener('visibilitychange', syncMotionVisibility);
  syncMotionVisibility();

  /* ---- slash-command registry + autocomplete menu ---- */
  // Phone-local registry (the desktop's slashCommands.ts needs window.api/React
  // and cannot run here). Live-session prompt entries retain the legacy request
  // shape only so the disabled route can direct users to secure Mobile Portal.
  var SLASH_COMMANDS = [
    { name: '/btw', desc: 'Side question \u2014 doesn\u2019t interrupt the agent', kind: 'sidechat' },
    { name: '/recap', desc: 'Summarize this session: decisions, files, open questions', kind: 'prompt',
      prompt: 'Summarize this session in 1 paragraph: decisions, files touched, open questions, next steps. No tools.' },
    { name: '/security-review', desc: 'Security review of the recent changes', kind: 'prompt',
      prompt: 'Do a focused security review of the changes discussed in this session: injection risks, path/scope escapes, secret leaks, missing auth. List concrete findings with file:line and a one-line fix each.' },
    { name: '/init', desc: 'Analyze the codebase and refresh CLAUDE.md', kind: 'prompt',
      prompt: 'Analyze this codebase and create or update its CLAUDE.md working-memory file: build commands, architecture overview, key conventions. Keep it concise.' },
    { name: '/latest', desc: 'Scroll to the latest reply', kind: 'client' },
  ];
  // Desktop-only controls: recognized so we can say so, not silently misfire.
  var CONTROL_COMMANDS = ['/model', '/effort', '/compact', '/stop', '/clear', '/resume', '/fast'];
  var slashMenu = document.getElementById('slashmenu');
  var slashSel = 0;
  var slashMatches = [];

  function slashFilter(text) {
    if (!text || text[0] !== '/' || /\\s/.test(text)) return [];
    var q = text.toLowerCase();
    return SLASH_COMMANDS.filter(function(c) { return c.name.indexOf(q) === 0; });
  }

  function renderSlashMenu() {
    slashMenu.innerHTML = '';
    if (!slashMatches.length) { slashMenu.hidden = true; return; }
    slashMatches.forEach(function(c, i) {
      var it = document.createElement('div');
      it.className = 'slash-item' + (i === slashSel ? ' sel' : '');
      var nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = c.name;
      var ds = document.createElement('span'); ds.className = 'ds'; ds.textContent = c.desc;
      it.appendChild(nm); it.appendChild(ds);
      // mousedown (not click) so the tap wins over the textarea blur closing the menu.
      it.addEventListener('mousedown', function(ev) { ev.preventDefault(); pickSlash(c); });
      slashMenu.appendChild(it);
    });
    slashMenu.hidden = false;
  }

  function updateSlashMenu() {
    slashMatches = slashFilter(inp.value);
    if (slashSel >= slashMatches.length) slashSel = 0;
    renderSlashMenu();
  }

  function closeSlashMenu() { slashMatches = []; slashMenu.hidden = true; }

  function pickSlash(c) {
    if (c.kind === 'sidechat') { inp.value = ''; openSideChat(''); closeSlashMenu(); return; }
    if (c.kind === 'client' || c.kind === 'prompt') { inp.value = ''; runSlashCommand(c, ''); closeSlashMenu(); return; }
    inp.value = c.name + ' ';
    closeSlashMenu();
    inp.focus();
  }

  function runSlashCommand(c, args) {
    if (c.kind === 'client') {
      if (c.name === '/latest') feed.scrollTop = feed.scrollHeight;
      return;
    }
    if (c.kind === 'sidechat') { openSideChat(args); return; }
    if (c.kind === 'prompt') {
      var target = sessSel ? sessSel.value : '__detached__';
      if (!target || target === '__detached__') {
        addBubble('assistant', 'Pick a live session in \u201CSend into\u201D first \u2014 ' + c.name + ' runs inside a session.');
        return;
      }
      addBubble('user', c.name);
      var ack = addBubble('assistant', 'Sending ' + c.name + ' into session\u2026');
      api('/mobile/api/inject', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: target, prompt: c.prompt }) })
        .then(function(ir) { return ir.json().then(function(ij) { return { ir: ir, ij: ij }; }); })
        .then(function(r) {
          ack.textContent = r.ij && r.ij.ok
            ? 'Sent into "' + (r.ij.title || 'session') + '". Answering on the desktop in that thread.'
            : '(error: ' + ((r.ij && r.ij.error) || ('HTTP ' + r.ir.status)) + ')';
        })
        .catch(function(err) { ack.textContent = '(send failed: ' + (err && err.message || err) + ')'; });
      return;
    }
  }

  // Returns true when the submitted text was a slash command (handled here).
  function handleSlashSubmit(text) {
    if (!text || text[0] !== '/') return false;
    var sp = text.indexOf(' ');
    var name = (sp === -1 ? text : text.slice(0, sp)).toLowerCase();
    var args = sp === -1 ? '' : text.slice(sp + 1).trim();
    var exact = null;
    for (var i = 0; i < SLASH_COMMANDS.length; i++) if (SLASH_COMMANDS[i].name === name) exact = SLASH_COMMANDS[i];
    if (exact) { inp.value = ''; closeSlashMenu(); runSlashCommand(exact, args); return true; }
    if (CONTROL_COMMANDS.indexOf(name) !== -1) {
      inp.value = ''; closeSlashMenu();
      addBubble('assistant', 'Control commands aren\u2019t on the phone yet \u2014 ' + name + ' works on the desktop.');
      return true;
    }
    // Unknown /word (no matching command): treat as a normal message.
    return false;
  }

  inp.addEventListener('input', updateSlashMenu);
  inp.addEventListener('blur', function() { setTimeout(closeSlashMenu, 150); });
  inp.addEventListener('keydown', function(e) {
    if (slashMenu.hidden || !slashMatches.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); slashSel = (slashSel + 1) % slashMatches.length; renderSlashMenu(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); slashSel = (slashSel - 1 + slashMatches.length) % slashMatches.length; renderSlashMenu(); }
    else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); pickSlash(slashMatches[slashSel]); }
    else if (e.key === 'Tab') { e.preventDefault(); inp.value = slashMatches[slashSel].name + ' '; closeSlashMenu(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeSlashMenu(); }
  });

  /* ---- /btw side-question panel (isolated; never steers the live turn) ---- */
  var scRoot = document.getElementById('sidechat');
  var scFeed = document.getElementById('scFeed');
  var scInput = document.getElementById('scInput');
  var scAsk = document.getElementById('scAsk');

  function createSideChatHistoryStore() {
    var histories = Object.create(null);
    return function historyFor(sessionId) {
      var key = String(sessionId || '');
      if (!histories[key]) histories[key] = [];
      return histories[key];
    };
  }
  var scHistoryFor = createSideChatHistoryStore();

  function scBubble(role, text) {
    var d = document.createElement('div');
    d.className = 'bubble ' + role;
    d.textContent = text;
    scFeed.appendChild(d);
    scFeed.scrollTop = scFeed.scrollHeight;
    return d;
  }

  function openSideChat(preAsk) {
    scRoot.hidden = false;
    var target = sessSel ? sessSel.value : '__detached__';
    var sid = target && target !== '__detached__' ? target : '';
    scFeed.innerHTML = '';
    scHistoryFor(sid).forEach(function(m) { scBubble(m.role, m.content); });
    if (preAsk) { scInput.value = preAsk; askSideChat(); }
    else scInput.focus();
  }

  function askSideChat() {
    var q = scInput.value.trim();
    if (!q) return;
    scInput.value = '';
    scBubble('user', q);
    var wait = scBubble('assistant', '\u2026');
    var target = sessSel ? sessSel.value : '__detached__';
    var sid = target && target !== '__detached__' ? target : '';
    var history = scHistoryFor(sid);
    var requestId = 'lan-btw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    api('/mobile/api/sidechat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: requestId, sessionId: sid, question: q, history: history.slice(-20) }) })
      .then(function(r) { return r.json().then(function(j) { return { status: r.status, j: j }; }).catch(function() { return { status: r.status, j: null }; }); })
      .then(function(r) {
        if (r.status === 501) { wait.textContent = 'Side chat needs a desktop update \u2014 coming in this build.'; return; }
        if (r.j && r.j.ok && r.j.answer) {
          wait.textContent = r.j.answer;
          history.push({ role: 'user', content: q });
          history.push({ role: 'assistant', content: r.j.answer });
        } else {
          wait.textContent = '(error: ' + ((r.j && r.j.error) || ('HTTP ' + r.status)) + ')';
        }
      })
      .catch(function(err) { wait.textContent = '(failed: ' + (err && err.message || err) + ')'; });
  }

  scAsk.addEventListener('click', askSideChat);
  scInput.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); askSideChat(); }
  });
  document.getElementById('scClose').addEventListener('click', function() { scRoot.hidden = true; });
  scRoot.addEventListener('click', function(e) { if (e.target === scRoot) scRoot.hidden = true; });
  sessSel.addEventListener('change', function() {
    if (!scRoot.hidden) openSideChat('');
  });

  // Populate the session picker so a phone prompt can land in a LIVE desktop
  // session (default = the newest one = "this session"), not a detached turn.
  async function loadSessions() {
    try {
      const r = await api('/mobile/api/sessions');
      if (!r.ok) return;
      const j = await r.json();
      const list = (j && j.sessions) || [];
      // Keep the detached option first, then real sessions newest-first.
      sessSel.length = 1;
      list.forEach(function(s) {
        var o = document.createElement('option');
        o.value = s.id; o.textContent = s.title || 'Session';
        sessSel.appendChild(o);
      });
      // Keep detached, no-tools chat as the safe default. Session selection is
      // still useful for viewing and isolated /btw questions.
      sessSel.value = '__detached__';
    } catch (e) {}
  }
  loadSessions();

  async function api(path, init) {
    const headers = Object.assign({}, init && init.headers, { 'Authorization': 'Bearer ' + token });
    const r = await fetch(path, Object.assign({}, init, {
      headers
    }));
    if (r.status === 401) {
      localStorage.removeItem(KEY);
      location.reload();
      throw new Error('unauthorized');
    }
    return r;
  }

  async function checkAuth() {
    try {
      const r = await api('/mobile/api/sessions');
      conn.textContent = r.ok ? 'connected' : 'auth failed';
    } catch { conn.textContent = 'offline'; }
  }
  checkAuth();

  // ----- ELXR E1: pending approval cards (poll + one-tap decide) -----
  const approvalsEl = document.getElementById('approvals');
  async function decide(id, decision) {
    var node = document.getElementById('ac-' + id);
    if (node) node.style.opacity = '0.4';
    try {
      await api('/mobile/api/approve', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: id, decision: decision }),
      });
    } catch (e) {}
    pollApprovals();
  }
  function renderApprovals(list) {
    // All untrusted text is written via textContent (never innerHTML) so a
    // hostile finding summary / vendor preview cannot inject script.
    approvalsEl.innerHTML = '';
    (list || []).forEach(function(a) {
      var red = a.tier === 'red';
      var card = document.createElement('div');
      card.className = 'acard' + (red ? ' red' : '');
      card.id = 'ac-' + a.id;
      var top = document.createElement('div'); top.className = 'top';
      var tier = document.createElement('span'); tier.className = 'tier' + (red ? ' red' : ''); tier.textContent = red ? 'RED' : 'YELLOW';
      var kind = document.createElement('span'); kind.className = 'kind'; kind.textContent = a.kind || 'action';
      top.appendChild(tier); top.appendChild(kind);
      if (a.value_usd != null && !isNaN(a.value_usd)) {
        var usd = document.createElement('span'); usd.className = 'usd'; usd.textContent = '$' + Number(a.value_usd).toLocaleString();
        top.appendChild(usd);
      }
      card.appendChild(top);
      var sm = document.createElement('div'); sm.className = 'summary'; sm.textContent = a.summary || ''; card.appendChild(sm);
      if (a.preview) { var pv = document.createElement('div'); pv.className = 'preview'; pv.textContent = a.preview; card.appendChild(pv); }
      if (red) {
        var note = document.createElement('div'); note.className = 'redonly';
        note.textContent = 'RED action: do this manually on desktop. Tap Dismiss once handled.';
        card.appendChild(note);
        var acts = document.createElement('div'); acts.className = 'acts';
        var dis = document.createElement('button'); dis.className = 'reject'; dis.textContent = 'Dismiss';
        dis.addEventListener('click', function() { decide(a.id, 'rejected'); });
        acts.appendChild(dis); card.appendChild(acts);
      } else {
        var acts2 = document.createElement('div'); acts2.className = 'acts';
        var ap = document.createElement('button'); ap.textContent = 'Approve';
        ap.addEventListener('click', function() { decide(a.id, 'approved'); });
        var rj = document.createElement('button'); rj.className = 'reject'; rj.textContent = 'Reject';
        rj.addEventListener('click', function() { decide(a.id, 'rejected'); });
        acts2.appendChild(ap); acts2.appendChild(rj); card.appendChild(acts2);
      }
      approvalsEl.appendChild(card);
    });
  }
  async function pollApprovals() {
    try {
      const r = await api('/mobile/api/approvals');
      if (!r.ok) return;
      const j = await r.json();
      renderApprovals(j && j.approvals);
    } catch (e) {}
  }
  pollApprovals();
  setInterval(pollApprovals, 4000);
  document.addEventListener('visibilitychange', function() { if (!document.hidden) { pollApprovals(); pollBrief(); } });

  // ----- ELXR E17: daily exec brief banner -----
  const briefEl = document.getElementById('brief');
  async function pollBrief() {
    try {
      const r = await api('/mobile/api/brief');
      if (!r.ok) return;
      const j = await r.json();
      var text = j && j.brief ? String(j.brief) : '';
      if (!text) { briefEl.hidden = true; return; }
      // textContent only (untrusted), with a bold first line as the title.
      briefEl.textContent = '';
      var lines = text.split('\\n');
      var title = document.createElement('b');
      title.textContent = lines.shift() || 'ELXR brief';
      briefEl.appendChild(title);
      briefEl.appendChild(document.createTextNode(lines.join('\\n')));
      briefEl.hidden = false;
    } catch (e) {}
  }
  pollBrief();
  setInterval(pollBrief, 60000);

  function addBubble(role, text) {
    const div = document.createElement('div');
    div.className = 'bubble ' + role;
    div.textContent = text;
    if (role === 'assistant') motionMark(div, 'queued');
    feed.appendChild(div);
    feed.scrollTop = feed.scrollHeight;
    return div;
  }

  form.addEventListener('submit', async function(e) {
    e.preventDefault();
    const prompt = inp.value.trim();
    if (!prompt) return;
    if (handleSlashSubmit(prompt)) return;
    const target = sessSel ? sessSel.value : '__detached__';
    // The legacy LAN mirror is view-only for live sessions. Keep the request so
    // older clients receive the route's explicit secure-portal direction.
    if (target && target !== '__detached__') {
      addBubble('user', prompt);
      inp.value = '';
      var ack = addBubble('assistant', 'Sending into session…');
      motionMark(ack, 'queued');
      try {
        const ir = await api('/mobile/api/inject', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: target, prompt: prompt }) });
        const ij = await ir.json();
        ack.textContent = ij && ij.ok
          ? 'Sent into "' + (ij.title || 'session') + '". Answering on the desktop in that thread.'
          : '(error: ' + ((ij && ij.error) || ('HTTP ' + ir.status)) + ')';
        motionMark(ack, ij && ij.ok ? 'done' : 'error');
      } catch (err) {
        ack.textContent = '(send failed: ' + (err && err.message || err) + ')';
        motionMark(ack, 'error');
      }
      return;
    }
    addBubble('user', prompt);
    inp.value = '';
    lastAssistant = addBubble('assistant', '');
    motionMark(lastAssistant, 'thinking');
    try {
      const r = await api('/mobile/api/prompt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt }) });
      const j = await r.json();
      if (!j.streamId) { lastAssistant.textContent = '(error: ' + (j.error || 'no streamId') + ')'; motionMark(lastAssistant, 'error'); return; }
      // SSE via fetch + ReadableStream so we can send Authorization header
      // (EventSource doesn't allow custom headers). Token previously rode
      // in ?t= URL param which leaked into HTTP logs / browser history.
      try {
        const sresp = await fetch('/mobile/api/stream/' + j.streamId, {
          headers: { Authorization: 'Bearer ' + token, Accept: 'text/event-stream' },
        });
        if (!sresp.ok || !sresp.body) {
          lastAssistant.textContent = '(stream error: HTTP ' + sresp.status + ')';
          motionMark(lastAssistant, 'error');
          return;
        }
        const reader = sresp.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        let curEvent = 'message';
        outer: while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          var nl;
          while ((nl = buf.indexOf('\\n\\n')) !== -1) {
            const frame = buf.slice(0, nl);
            buf = buf.slice(nl + 2);
            // Parse SSE frame: lines like "event: chunk" + "data: ...".
            const lines = frame.split('\\n');
            let evName = curEvent;
            let evData = '';
            for (const ln of lines) {
              if (ln.startsWith('event:')) evName = ln.slice(6).trim();
              else if (ln.startsWith('data:')) evData += (evData ? '\\n' : '') + ln.slice(5).trimStart();
            }
            if (evName === 'chunk') {
              motionMark(lastAssistant, lanMotionPhaseForEvent(evName, evData));
              lastAssistant.textContent += evData.replace(/\\\\n/g, '\\n');
              feed.scrollTop = feed.scrollHeight;
            } else if (evName === 'thinking' || evName === 'compaction' || evName === 'compacting' || evName === 'steer') {
              motionMark(lastAssistant, lanMotionPhaseForEvent(evName, evData));
            } else if (evName === 'tool_use' || evName === 'tool') {
              var toolData = {};
              try { toolData = JSON.parse(evData); } catch { toolData = { name: evData }; }
              motionMark(lastAssistant, lanMotionPhaseForEvent(evName, toolData));
            } else if (evName === 'tool_result') {
              var resultData = {};
              try { resultData = JSON.parse(evData); } catch { resultData = {}; }
              motionMark(lastAssistant, resultData && resultData.ok === false ? 'error' : 'streaming');
            } else if (evName === 'done') {
              motionMark(lastAssistant, lanMotionPhaseForEvent(evName, evData));
              break outer;
            } else if (evName === 'error' || evName === 'stopped') {
              var terminalPhase = lanMotionPhaseForEvent(evName, evData);
              motionMark(lastAssistant, terminalPhase);
              var meta = document.createElement('div');
              meta.className = 'meta';
              meta.textContent = terminalPhase === 'stopped' ? '(stopped)' : '(error: ' + evData + ')';
              lastAssistant.appendChild(meta);
              break outer;
            }
          }
        }
      } catch (err) {
        motionMark(lastAssistant, 'error');
        lastAssistant.textContent += '\\n(stream failed: ' + (err && err.message || err) + ')';
      }
    } catch (err) {
      motionMark(lastAssistant, 'error');
      lastAssistant.textContent = '(send failed: ' + (err && err.message || err) + ')';
    }
  });

  inp.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
})();
`;

const MANIFEST = JSON.stringify({
  name: 'Apex',
  short_name: 'Claude',
  start_url: '/mobile/',
  scope: '/mobile/',
  display: 'standalone',
  background_color: '#0d0c0a',
  theme_color: '#cc785c',
  icons: [{ src: '/mobile/icon.png', sizes: '192x192', type: 'image/png' }],
});

const SW = `self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => self.clients.claim());
self.addEventListener('fetch', e => { /* network-first, no cache for now */ });`;

                                                                                           
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

export function startMobileServer(cfg: MobileServerConfig): Promise<MobileServerHandle> {
  return new Promise((resolve, reject) => {
    if (activeHandle) {
      resolve(activeHandle);
      return;
    }
    try {
      loadPairings(cfg.pairingStore);
    } catch (error) {
      reject(error);
      return;
    }
    let pairingToken: string;
    try {
      pairingToken = newPairingToken('initial');
    } catch (error) {
      reject(error);
      return;
    }
    const STREAM_ATTACH_TTL_MS = 60_000;
    const COMPLETED_STREAM_TTL_MS = 60_000;
    const MAX_MANAGED_STREAMS = 32;
    const MAX_PREATTACH_EVENTS = 256;
    const MAX_PREATTACH_BYTES = 1024 * 1024;
    const MAX_SSE_FRAME_BYTES = 990 * 1024;

    type EncodedStreamEvent = { frame: string; bytes: number; terminal: boolean };
    type ActiveStream = {
      res: http.ServerResponse | null;
      token: string;
      buffer: EncodedStreamEvent[];
      bufferBytes: number;
      attachTimer: ReturnType<typeof setTimeout> | null;
    };
    type CompletedStream = {
      token: string;
      buffer: EncodedStreamEvent[];
      expiresTimer: ReturnType<typeof setTimeout>;
    };

    const streams = new Map<string, ActiveStream>();
    const completedStreams = new Map<string, CompletedStream>();

    function errorEvent(message: string): EncodedStreamEvent {
      const frame = `event: error\ndata: ${message.replace(/[\r\n]+/g, ' ')}\n\n`;
      return { frame, bytes: Buffer.byteLength(frame, 'utf8'), terminal: true };
    }

    function encodeStreamEvent(kind: string, data: any): EncodedStreamEvent | null {
      let frame = '';
      try {
        if (kind === 'chunk') {
          frame = `event: chunk\ndata: ${String(data).replace(/\r\n|\r|\n/g, '\\n')}\n\n`;
        } else if (kind === 'done') {
          frame = 'event: done\ndata: ok\n\n';
        } else if (kind === 'error') {
          frame = `event: error\ndata: ${String(data).replace(/[\r\n]+/g, ' ')}\n\n`;
        } else if (kind === 'tool_use' || kind === 'tool_result' || kind === 'usage') {
          frame = `event: ${kind}\ndata: ${JSON.stringify(data)}\n\n`;
        } else {
          return null;
        }
      } catch {
        return null;
      }
      const bytes = Buffer.byteLength(frame, 'utf8');
      return bytes <= MAX_SSE_FRAME_BYTES
        ? { frame, bytes, terminal: kind === 'done' || kind === 'error' }
        : null;
    }

    function safeCancelStream(streamId: string): void {
      try { cfg.cancelStream(streamId); } catch {}
    }

    function deleteCompletedStream(streamId: string): CompletedStream | null {
      const completed = completedStreams.get(streamId);
      if (!completed) return null;
      completedStreams.delete(streamId);
      clearTimeout(completed.expiresTimer);
      return completed;
    }

    function evictOldestCompleted(): boolean {
      const oldest = completedStreams.keys().next().value as string | undefined;
      return oldest ? !!deleteCompletedStream(oldest) : false;
    }

    function makeStreamRoom(): boolean {
      while (streams.size + completedStreams.size >= MAX_MANAGED_STREAMS && evictOldestCompleted()) {}
      return streams.size + completedStreams.size < MAX_MANAGED_STREAMS;
    }

    function rememberCompletedStream(streamId: string, token: string, buffer: EncodedStreamEvent[]): void {
      deleteCompletedStream(streamId);
      while (completedStreams.size >= MAX_MANAGED_STREAMS) evictOldestCompleted();
      const expiresTimer = setTimeout(() => deleteCompletedStream(streamId), COMPLETED_STREAM_TTL_MS);
      expiresTimer.unref?.();
      completedStreams.set(streamId, { token, buffer, expiresTimer });
    }

    function clearAttachTimer(sub: ActiveStream): void {
      if (sub.attachTimer) clearTimeout(sub.attachTimer);
      sub.attachTimer = null;
    }

    function removeActiveStream(
      streamId: string,
      sub: ActiveStream,
      opts: { cancel: boolean; error?: string },
    ): void {
      if (streams.get(streamId) !== sub) return;
      streams.delete(streamId);
      clearAttachTimer(sub);
      if (sub.res) {
        try {
          if (opts.error) sub.res.write(errorEvent(opts.error).frame);
          sub.res.end();
        } catch {
          try { sub.res.destroy(); } catch {}
        }
      }
      sub.buffer = [];
      sub.bufferBytes = 0;
      if (opts.cancel) safeCancelStream(streamId);
    }

    function writeAttachedEvent(streamId: string, sub: ActiveStream, event: EncodedStreamEvent): void {
      if (!sub.res || streams.get(streamId) !== sub) return;
      try {
        sub.res.write(event.frame);
      } catch {
        removeActiveStream(streamId, sub, { cancel: true });
        return;
      }
      if (!event.terminal) return;
      streams.delete(streamId);
      clearAttachTimer(sub);
      try { sub.res.end(); } catch {}
      sub.buffer = [];
      sub.bufferBytes = 0;
    }

    function acceptStreamEvent(streamId: string, sub: ActiveStream, event: EncodedStreamEvent | null): void {
      if (streams.get(streamId) !== sub) return;
      if (!event) {
        if (sub.res) {
          removeActiveStream(streamId, sub, { cancel: true, error: 'stream event exceeded size limit' });
        } else {
          streams.delete(streamId);
          clearAttachTimer(sub);
          rememberCompletedStream(streamId, sub.token, [errorEvent('stream event exceeded size limit')]);
          safeCancelStream(streamId);
        }
        return;
      }
      if (sub.res) {
        writeAttachedEvent(streamId, sub, event);
        return;
      }
      if (
        sub.buffer.length >= MAX_PREATTACH_EVENTS ||
        sub.bufferBytes + event.bytes > MAX_PREATTACH_BYTES
      ) {
        streams.delete(streamId);
        clearAttachTimer(sub);
        rememberCompletedStream(streamId, sub.token, [errorEvent('stream buffer limit exceeded')]);
        sub.buffer = [];
        sub.bufferBytes = 0;
        safeCancelStream(streamId);
        return;
      }
      sub.buffer.push(event);
      sub.bufferBytes += event.bytes;
      if (!event.terminal) return;
      streams.delete(streamId);
      clearAttachTimer(sub);
      rememberCompletedStream(streamId, sub.token, sub.buffer);
      sub.buffer = [];
      sub.bufferBytes = 0;
    }

    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

                       
      if (req.method === 'OPTIONS') {
        send(res, 204, '');
        return;
      }

                                
      if (pathname === '/mobile/' || pathname === '/mobile' || pathname === '/mobile/index.html') {
        send(res, 200, MOBILE_HTML, 'text/html; charset=utf-8');
        return;
      }
      if (pathname === '/mobile/manifest.webmanifest') {
        send(res, 200, MANIFEST, 'application/manifest+json');
        return;
      }
      if (pathname === '/mobile/sw.js') {
        send(res, 200, SW, 'application/javascript');
        return;
      }
      if (pathname === '/mobile/app.js') {
        send(res, 200, MOBILE_JS, 'application/javascript; charset=utf-8');
        return;
      }
      if (pathname === '/mobile/icon.png') {
        send(res, 200, cfg.iconPng || TINY_PNG, 'image/png');
        return;
      }

                                                                             
                                                                               
                                                                            
                                                                 
      const origin = req.headers.origin;
      if (origin && typeof origin === 'string') {
        try {
          const oh = new URL(origin).host;
          const reqHost = req.headers.host;
          if (typeof reqHost === 'string' && oh.toLowerCase() !== reqHost.toLowerCase()) {
            sendJSON(res, 403, { error: 'origin mismatch' });
            return;
          }
        } catch {
          sendJSON(res, 403, { error: 'invalid origin' });
          return;
        }
      }

                                                                            
                                                                           
                                                                            
                                                                            
                                 
      const bearerFromHeader = authOf(req);
      const bearerFromQuery = url.searchParams.get('t');
      const bearer = bearerFromHeader || bearerFromQuery;
      const pairingAuthorized = tokenValid(bearer);
      const approvalActionCandidate =
        !pairingAuthorized &&
        req.method === 'POST' &&
        pathname === '/mobile/api/approve' &&
        Boolean(bearerFromHeader) &&
        Boolean(cfg.consumeApprovalActionToken);
      if (!pairingAuthorized && !approvalActionCandidate) {
        sendJSON(res, 401, { error: 'unauthorized' });
        return;
      }
      if (!bearerFromHeader && bearerFromQuery) {
        console.warn('[mobile] deprecated ?t= auth used on', pathname);
      }

      if (req.method === 'GET' && pathname === '/mobile/api/sessions') {
        sendJSON(res, 200, { sessions: cfg.listSessions() });
        return;
      }

                                                                              
                                                                              
      if (req.method === 'POST' && pathname === '/mobile/api/inject') {
        sendJSON(res, 403, {
          error: 'Legacy LAN live control is disabled. Use the secure paired Mobile Portal for live session steering.',
        });
        return;
      }

                                                                            
                                                                          
                                                                           
      if (req.method === 'POST' && pathname === '/mobile/api/sidechat') {
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 200_000) req.destroy();
        });
        req.on('end', () => {
          let parsed: any;
          try {
            parsed = JSON.parse(body);
          } catch {
            sendJSON(res, 400, { error: 'invalid json' });
            return;
          }
          const sid = typeof parsed?.sessionId === 'string' ? parsed.sessionId : '';
          const question = typeof parsed?.question === 'string' ? parsed.question.trim() : '';
          const requestId = typeof parsed?.requestId === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(parsed.requestId)
            ? parsed.requestId
            : `lan-sidechat-${crypto.randomUUID()}`;
          const rawHist = Array.isArray(parsed?.history) ? parsed.history : [];
          const history = rawHist
            .filter((h: any) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
            .slice(-20)
            .map((h: any) => ({ role: h.role as 'user' | 'assistant', content: String(h.content).slice(0, 8_000) }));
          if (!question) {
            sendJSON(res, 400, { error: 'need question' });
            return;
          }
          if (!cfg.sideChatAsk) {
            sendJSON(res, 501, { error: 'side chat not available' });
            return;
          }
          const controller = new AbortController();
          const principal = `lan:${crypto.createHash('sha256').update(String(bearer || '')).digest('hex')}`;
          const onDisconnect = () => controller.abort(new Error('mobile side-chat client disconnected'));
          req.once('aborted', onDisconnect);
          res.once('close', () => { if (!res.writableEnded) onDisconnect(); });
          Promise.resolve(cfg.sideChatAsk(sid, question, history, {
            signal: controller.signal,
            principal,
            requestId,
          }))
            .then((r) => {
              if (controller.signal.aborted || res.writableEnded || res.destroyed) return;
              const status = r.ok ? 200
                : r.code === 'SIDECHAT_BUSY' ? 429
                : r.code === 'SIDECHAT_TIMEOUT' ? 408
                : r.code === 'SIDECHAT_INVALID_SESSION' ? 404
                : r.code === 'SIDECHAT_ARCHIVED_SESSION' ? 410
                : r.code === 'SIDECHAT_CANCELLED' ? 499
                : 409;
              sendJSON(res, status, r);
            })
            .catch(() => {
              if (!controller.signal.aborted && !res.writableEnded && !res.destroyed) {
                sendJSON(res, 500, { ok: false, code: 'SIDECHAT_PROVIDER_ERROR', error: 'side chat provider failed' });
              }
            })
            .finally(() => { req.removeListener('aborted', onDisconnect); });
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/mobile/api/prompt') {
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 200_000) {
            req.destroy();
          }
        });
        req.on('end', () => {
          let parsed: any;
          try {
            parsed = JSON.parse(body);
          } catch {
            sendJSON(res, 400, { error: 'invalid json' });
            return;
          }
          if (typeof parsed?.prompt !== 'string') {
            sendJSON(res, 400, { error: 'missing prompt' });
            return;
          }
          if (!makeStreamRoom()) {
            sendJSON(res, 429, { error: 'too many active streams' });
            return;
          }
          try {
                                                                                
                                                                             
                                                                               
            let streamId = '';
            let registered = false;
            let earlyBytes = 0;
            let earlyTerminal = false;
            let earlyOverflow = false;
            const earlyEvents: EncodedStreamEvent[] = [];
            const returnedStreamId = cfg.startStream(
              parsed.prompt,
              {
                model: parsed.model,
                permissionMode: parsed.permissionMode,
                enableTools: !!parsed.enableTools,
                systemPrompt: parsed.systemPrompt,
              },
              (kind, data) => {
                const event = encodeStreamEvent(kind, data);
                if (!registered) {
                  if (earlyTerminal || earlyOverflow) return;
                  if (
                    !event ||
                    earlyEvents.length >= MAX_PREATTACH_EVENTS ||
                    earlyBytes + event.bytes > MAX_PREATTACH_BYTES
                  ) {
                    earlyOverflow = true;
                    earlyEvents.length = 0;
                    earlyBytes = 0;
                    return;
                  }
                  earlyEvents.push(event);
                  earlyBytes += event.bytes;
                  if (event.terminal) earlyTerminal = true;
                  return;
                }
                const sub = streams.get(streamId);
                if (!sub) return;
                acceptStreamEvent(streamId, sub, event);
              },
            );
            streamId = String(returnedStreamId || '');
            if (!streamId) throw new Error('startStream returned no streamId');
            if (streams.has(streamId) || completedStreams.has(streamId)) {
              throw new Error('startStream returned a duplicate streamId');
            }
            const sub: ActiveStream = {
              res: null,
              token: bearer || '',
              buffer: [],
              bufferBytes: 0,
              attachTimer: null,
            };
            streams.set(streamId, sub);
            registered = true;
            sub.attachTimer = setTimeout(() => {
              const current = streams.get(streamId);
              if (current === sub && !current.res) {
                removeActiveStream(streamId, current, { cancel: true });
              }
            }, STREAM_ATTACH_TTL_MS);
            sub.attachTimer.unref?.();
            if (earlyOverflow) {
              acceptStreamEvent(streamId, sub, null);
            } else {
              for (const event of earlyEvents) {
                acceptStreamEvent(streamId, sub, event);
                if (event.terminal || !streams.has(streamId)) break;
              }
            }
            sendJSON(res, 200, { streamId });
          } catch (err) {
            sendJSON(res, 500, { error: err instanceof Error ? err.message : 'startStream failed' });
          }
        });
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/mobile/api/stream/')) {
        const streamId = pathname.slice('/mobile/api/stream/'.length);
        const active = streams.get(streamId);
        const completed = completedStreams.get(streamId);
        const ownerToken = active?.token || completed?.token;
        if (!ownerToken || ownerToken !== bearer) {
          sendJSON(res, 404, { error: 'no such stream' });
          return;
        }
        if (active?.res) {
          sendJSON(res, 409, { error: 'stream already attached' });
          return;
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.flushHeaders?.();

        if (completed) {
          const ready = deleteCompletedStream(streamId);
          if (!ready) {
            res.end();
            return;
          }
          try {
            res.write('event: hello\ndata: connected\n\n');
            for (const event of ready.buffer) {
              if (event.bytes > MAX_SSE_FRAME_BYTES) throw new Error('invalid buffered stream frame');
              res.write(event.frame);
            }
            res.end();
          } catch {
            try {
              res.destroy();
            } catch {}
          }
          return;
        }

        const sub = active!;
        sub.res = res;
        clearAttachTimer(sub);
        res.once('close', () => {
          const current = streams.get(streamId);
          if (current === sub) removeActiveStream(streamId, current, { cancel: true });
        });
        try {
          res.write('event: hello\ndata: connected\n\n');
        } catch {
          removeActiveStream(streamId, sub, { cancel: true });
          return;
        }

                                                                              
                                                                          
        const buffered = sub.buffer;
        sub.buffer = [];
        sub.bufferBytes = 0;
        for (const event of buffered) {
          if (event.bytes > MAX_SSE_FRAME_BYTES) {
            removeActiveStream(streamId, sub, { cancel: true, error: 'invalid buffered stream frame' });
            break;
          }
          writeAttachedEvent(streamId, sub, event);
          if (!streams.has(streamId)) break;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/mobile/api/cancel') {
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 20_000) req.destroy();
        });
        req.on('end', () => {
          let cancelled = false;
          try {
            const parsed = JSON.parse(body);
            const streamId = typeof parsed?.streamId === 'string' ? parsed.streamId : '';
            const active = streams.get(streamId);
            if (active?.token === bearer) {
              removeActiveStream(streamId, active, { cancel: true, error: 'stream cancelled' });
              cancelled = true;
            } else if (completedStreams.get(streamId)?.token === bearer) {
              deleteCompletedStream(streamId);
              cancelled = true;
            }
          } catch {}
          sendJSON(res, 200, { ok: true, cancelled });
        });
        return;
      }

                                                            
      if (req.method === 'GET' && pathname === '/mobile/api/brief') {
        if (!cfg.getBrief) {
          sendJSON(res, 200, { brief: '', pending: 0 });
          return;
        }
        Promise.resolve(cfg.getBrief())
          .then((b) => sendJSON(res, 200, { brief: String(b?.brief || ''), pending: Number(b?.pending || 0) }))
          .catch(() => sendJSON(res, 200, { brief: '', pending: 0 }));
        return;
      }

                                                          
      if (req.method === 'GET' && pathname === '/mobile/api/approvals') {
        const list = cfg.listApprovals ? cfg.listApprovals() : [];
        sendJSON(res, 200, { approvals: list });
        return;
      }
                                                                                 
      if (req.method === 'POST' && pathname === '/mobile/api/approve') {
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 50_000) req.destroy();
        });
        req.on('end', () => {
          let parsed: any;
          try {
            parsed = JSON.parse(body);
          } catch {
            sendJSON(res, 400, { error: 'invalid json' });
            return;
          }
          const id = String(parsed?.id || '');
          const decision =
            parsed?.decision === 'approved' ? 'approved' : parsed?.decision === 'rejected' ? 'rejected' : null;
          if (!id || !decision) {
            sendJSON(res, 400, { error: 'need id + decision (approved|rejected)' });
            return;
          }
          if (!pairingAuthorized) {
            let actionAuthorized = false;
            try {
              actionAuthorized =
                cfg.consumeApprovalActionToken?.(bearerFromHeader || '', id, decision) === true;
            } catch {
                                                                               
                                                                                  
            }
            if (!actionAuthorized) {
              sendJSON(res, 401, { error: 'unauthorized' });
              return;
            }
          }
          try {
            const ok = cfg.resolveApproval?.(id, decision) === true;
            sendJSON(res, ok ? 200 : 409, { ok, id, decision });
          } catch {
            sendJSON(res, 500, { error: 'approval resolution failed' });
          }
        });
        return;
      }

      sendJSON(res, 404, { error: 'not found' });
    });

    server.listen(cfg.port, cfg.bindHost || '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : cfg.port;
      const boundLan = (cfg.bindHost && cfg.bindHost !== '127.0.0.1' && cfg.bindHost !== 'localhost');
      activeHandle = {
        server,
        port,
        pairingToken,
        pairingExpiresAt: validTokens.get(pairingToken)!.expiresAt,
        url: `http://localhost:${port}/mobile/?t=${pairingToken}`,
                                                                             
                                     
        lanUrls: boundLan ? lanIPv4s().map((ip) => `http://${ip}:${port}/mobile/?t=${pairingToken}`) : [],
        bindHost: cfg.bindHost || '127.0.0.1',
        close: () =>
          new Promise<void>((r) => {
                                                                               
            for (const [id, sub] of [...streams]) {
              removeActiveStream(id, sub, { cancel: true, error: 'server stopping' });
            }
            for (const id of [...completedStreams.keys()]) deleteCompletedStream(id);
            server.close(() => {
              activeHandle = null;
              r();
            });
          }),
        terminateStreamsForToken: (tok: string) => {
          let n = 0;
          for (const [id, sub] of [...streams]) {
            if (sub.token === tok) {
              removeActiveStream(id, sub, { cancel: true, error: 'token revoked' });
              n++;
            }
          }
          for (const [id, completed] of [...completedStreams]) {
            if (completed.token !== tok) continue;
            deleteCompletedStream(id);
            n++;
          }
          return n;
        },
      };
      resolve(activeHandle);
    });
    server.on('error', (err) => {
      if (activeHandle === null) reject(err);
    });
  });
}

export function getMobileHandle(): MobileServerHandle | null {
  return activeHandle;
}

export function rotatePairingToken(): string {
  const prev = activeHandle ? activeHandle.pairingToken : null;
  const next = makePairingRecord();
  mutatePairings(() => {
    validTokens.set(next.token, next.record);
    if (prev && prev !== next.token) validTokens.delete(prev);
  });
  if (activeHandle) {
    activeHandle.pairingToken = next.token;
    activeHandle.pairingExpiresAt = next.record.expiresAt;
    const query = `t=${next.token}`;
    activeHandle.url = `http://localhost:${activeHandle.port}/mobile/?${query}`;
    activeHandle.lanUrls = activeHandle.bindHost !== '127.0.0.1' && activeHandle.bindHost !== 'localhost'
      ? lanIPv4s().map((ip) => `http://${ip}:${activeHandle!.port}/mobile/?${query}`)
      : [];
    if (prev && prev !== next.token) {
      try { activeHandle.terminateStreamsForToken(prev); } catch {}
    }
  }
  return next.token;
}
