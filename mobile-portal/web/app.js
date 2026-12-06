                                                                            
                                                                                   

import { createClient } from './vendor/supabase.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, RELAY_URL } from '/config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'apex.portal.auth' },
});

                                                                         
                                                                         
                                                                              
                                                                               
                                                                        
                                                                              
                                                                             
                                                                             
                               
const LOCAL_PHONE_BUILD = 2;
const PORTAL_PROTOCOL_MIN = 2;
const BOOT_ID_LS_KEY = 'apex.portal.bootId';

                                                                                   
const MOTION_PHASES = ['idle', 'queued', 'thinking', 'tool', 'browser', 'streaming', 'compaction', 'steered', 'done', 'error', 'stopped'];
const PHONE_MOTION_OBSERVER = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (!entry.target.isConnected) { PHONE_MOTION_OBSERVER?.unobserve(entry.target); return; }
    entry.target.setAttribute('data-motion-paused', entry.isIntersecting ? 'false' : 'true');
  });
}, { threshold: 0.01 });
function motionAriaLabel(phase) {
  return ({
    idle: 'Idle', queued: 'Queued to begin', thinking: 'Thinking', tool: 'Using a tool',
    browser: 'Acting in the browser', streaming: 'Writing the response',
    compaction: 'Compacting context',
    steered: 'Applying operator guidance', done: 'Completed and settled',
    error: 'Stopped by an error', stopped: 'Stopped by the operator',
  })[phase] || 'Idle';
}
function liquidGlassStatus(phase, size = 'compact', staticFallback = false) {
  const safe = MOTION_PHASES.includes(phase) ? phase : 'idle';
  const phaseIsStatic = safe === 'idle' || safe === 'done' || safe === 'error' || safe === 'stopped';
  const isStatic = staticFallback || phaseIsStatic;
  const status = el('span', {
    class: 'liquid-glass-status liquid-glass-status-' + (size === 'hero' ? 'hero' : size === 'row' ? 'row' : 'compact'),
    'data-motion-phase': safe,
    'data-motion-static': isStatic ? 'true' : 'false',
    'data-motion-paused': 'false',
    'aria-hidden': 'true',
  });
  if (!isStatic) PHONE_MOTION_OBSERVER?.observe(status);
  return status;
}
function chatStateMark(phase) {
  return liquidGlassStatus(phase, 'compact');
}
function phoneMotionPhase(message, live) {
  if (!message) return 'idle';
  if (message.stopped || message._stopped) return 'stopped';
  if (message.compacting || message.compaction || message._compacting) return 'compaction';
  if (message.error) return /cancel|abort|stopp/i.test(message.error) ? 'stopped' : 'error';
  if (message.steered && live) return 'steered';
  const calls = message.toolCalls || [];
  const active = [...calls].reverse().find((call) => !call.done);
  if (active) return /browser|navigate|screenshot|click|web_search|open_url/i.test(active.name || '') ? 'browser' : 'tool';
  if (live && message.content) return 'streaming';
  if (live && (message.thinking || message.thinkingStartedAt != null || message._thinkStart != null)) return 'thinking';
  if (live) return 'queued';
  return message.role === 'assistant' ? 'done' : message.steered ? 'steered' : 'idle';
}
function phoneMotionPhaseFromFrame(frame) {
  const kind = frame && frame.kind || 'idle';
  if (kind === 'thinking') return 'thinking';
  if (kind === 'chunk') return 'streaming';
  if (kind === 'compaction' || kind === 'compacting') return 'compaction';
  if (kind === 'steer') return 'steered';
  if (kind === 'done') return 'done';
  if (kind === 'stopped') return 'stopped';
  if (kind === 'error') return /cancel|abort|stopp/i.test(frame.message || '') ? 'stopped' : 'error';
  if (kind === 'tool' || kind === 'tool_use') {
    return /browser|navigate|screenshot|click|web_search|open_url/i.test(frame.name || '') ? 'browser' : 'tool';
  }
  return kind === 'queued' || kind === 'start' ? 'queued' : 'idle';
}
function phoneProofState(call, settled) {
  if (!settled) return 'pending';
  if (call && call.ok === false) return 'error';
  if (call && (call.verified === true || call.ok === true)) return 'success';
  return 'partial';
}
function phoneExplicitToolOutcome(result) {
  let value = result;
  if (typeof result === 'string') {
    const text = result.trim();
    if (!text.startsWith('{') || !text.endsWith('}')) return {};
    try { value = JSON.parse(text); } catch { return {}; }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return {
    ...(typeof value.ok === 'boolean' ? { ok: value.ok } : {}),
    ...(typeof value.verified === 'boolean' ? { verified: value.verified } : {}),
  };
}
let lastAnnouncedMotionPhase = 'idle';
function announceMotionPhase(phase) {
  const safe = MOTION_PHASES.includes(phase) ? phase : 'idle';
  if (safe === 'idle' || safe === lastAnnouncedMotionPhase) return;
  lastAnnouncedMotionPhase = safe;
  let region = document.getElementById('motion-phase-live');
  if (!region) {
    region = el('div', { id: 'motion-phase-live', class: 'motion-live-region', role: 'status',
      'aria-live': 'polite', 'aria-atomic': 'true' });
    document.body.appendChild(region);
  }
  region.textContent = motionAriaLabel(safe);
}
function syncMotionVisibility() {
  document.documentElement.setAttribute('data-motion-paused', document.hidden ? 'true' : 'false');
}
document.addEventListener('visibilitychange', syncMotionVisibility);
syncMotionVisibility();

                                                                                       
                                                                                     
                                                                                      
                                                                             
const FALLBACK_MODELS = [
  { id: 'claude-opus-5', label: 'Opus 5', provider: 'claude' },
  { id: 'claude-fable-5', label: 'Fable 5', provider: 'claude' },
  { id: 'claude-opus-4-8', label: 'Opus 4.8', provider: 'claude' },
  { id: 'claude-sonnet-5', label: 'Sonnet 5', provider: 'claude' },
  { id: 'claude-sonnet-4-6', label: 'Sonnet 4.6', provider: 'claude' },
  { id: 'claude-haiku-4-5', label: 'Haiku 4.5', provider: 'claude' },
  { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol', provider: 'codex' },
  { id: 'gpt-5.6-terra', label: 'GPT-5.6 Terra', provider: 'codex' },
  { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', provider: 'codex' },
  { id: 'grok-4.5', label: 'Grok 4.5', provider: 'xai' },
];
const FALLBACK_EFFORTS = {
  claude: [
    { id: 'low', name: 'Low', short: 'Low' },
    { id: 'medium', name: 'Medium', short: 'Med' },
    { id: 'high', name: 'High', short: 'High' },
    { id: 'max', name: 'Max', short: 'Max' },
    { id: 'ultracode', name: 'Ultracode', short: 'Ultra' },
  ],
  codex: [
    { id: 'low', name: 'Low', short: 'Low' },
    { id: 'medium', name: 'Medium', short: 'Med' },
    { id: 'high', name: 'High', short: 'High' },
    { id: 'xhigh', name: 'X-High', short: 'X-Hi' },
    { id: 'ascend', name: 'Ascend', short: 'Asc' },
  ],
  xai: [
    { id: 'low', name: 'Low', short: 'Low' },
    { id: 'medium', name: 'Medium', short: 'Med' },
    { id: 'high', name: 'High', short: 'High' },
  ],
                                                                                     
                                                                                    
  kimi: [
    { id: 'high', name: 'High', short: 'Hi' },
  ],
};
const FAST_MODEL_RE = /^claude-opus-(?:5|4-8)(?:$|[-.])/;

                                                                                      
                                                                                      
                                                                                
                                                                                         
                                                                                       
                                                                  
const TRUSTED_HTML = new Set();
function trustedSvg(svg) { if (typeof svg === 'string') TRUSTED_HTML.add(svg); return svg; }
                                                                                          
                                                                                          
function trustedMarkup(svg) { return { __trustedHTML: String(svg) }; }

                                                             
const ICON = {
  folder: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  drive: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="7.5" cy="12" r="1"/><path d="M11 12h7"/></svg>',
  globe: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/></svg>',
  photo: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-5-5L5 20"/></svg>',
  chev: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h10"/><path d="M18 8h2"/><circle cx="16" cy="8" r="2"/><path d="M4 16h2"/><path d="M10 16h10"/><circle cx="8" cy="16" r="2"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v5h-5"/></svg>',
  menu: '<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>',
  chevronRight: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  palette: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r="1.3"/><circle cx="17.5" cy="10.5" r="1.3"/><circle cx="6.5" cy="12.5" r="1.3"/><circle cx="10.5" cy="7.5" r="1.3"/><path d="M12 3a9 9 0 0 0 0 18 2.5 2.5 0 0 0 2-4 2.5 2.5 0 0 1 2-4h1a4 4 0 0 0 4-4 9 9 0 0 0-9-6z"/></svg>',
  power: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v8"/><path d="M7.5 7.5a7 7 0 1 0 9 0"/></svg>',
  gauge: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13l3-3"/><path d="M4.5 18a9 9 0 1 1 15 0"/><path d="M12 13v.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M12 2c.5 4.2 1.8 5.5 6 6-4.2.5-5.5 1.8-6 6-.5-4.2-1.8-5.5-6-6 4.2-.5 5.5-1.8 6-6z"/><path d="M18.5 13c.25 2 .9 2.65 3 3-2.1.35-2.75 1-3 3-.25-2-.9-2.65-3-3 2.1-.35 2.75-1 3-3z" opacity="0.65"/></svg>',
                                                                                      
  wand: '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4V2"/><path d="M15 10V8"/><path d="M12.5 6.5h-2"/><path d="M19.5 6.5h-2"/><path d="m5 19 9-9"/><path d="M14 7l3 3"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-5-5L5 20"/></svg>',
  film: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16"/><path d="M17 4v16"/><path d="M3 9h4"/><path d="M17 9h4"/><path d="M3 15h4"/><path d="M17 15h4"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>',
                                 
  spark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M12 2c.5 4.2 1.8 5.5 6 6-4.2.5-5.5 1.8-6 6-.5-4.2-1.8-5.5-6-6 4.2-.5 5.5-1.8 6-6z"/></svg>',
  plug: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2v6"/><path d="M15 2v6"/><path d="M7 8h10v3a5 5 0 0 1-10 0z"/><path d="M12 16v6"/></svg>',
  wrench: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 5.5a4 4 0 0 0 5 5l-9 9a2.8 2.8 0 0 1-4-4z"/><path d="M14.5 5.5 18 2l4 4-3.5 3.5"/></svg>',
                                                                         
  pulse: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-7 5 14 2.5-7h4"/></svg>',
};
                                                                                    
for (const k in ICON) trustedSvg(ICON[k]);

                                                                                         
                                                                                  
                                                                             
                                                     
let _gidN = 0;
function logoMark(size) {
  const id = 'apxg' + (++_gidN);
  return trustedMarkup(`<svg class="apex-mark" viewBox="0 0 64 64" width="${size || 28}" height="${size || 28}" aria-hidden="true"><defs><linearGradient id="${id}" x1="9" y1="55" x2="55" y2="9" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/></linearGradient></defs><path fill="url(#${id})" fill-rule="evenodd" d="M32 6 57 56H45.7l-4.9-10.2H23.2L18.3 56H7L32 6Zm-4.8 31.2h9.6L32 25.8l-4.8 11.4Z"/></svg>`);
}
function logoTile(size) {
  const id = 'apxt' + (++_gidN);
  return trustedMarkup(`<svg class="apex-tile" viewBox="0 0 64 64" width="${size || 80}" height="${size || 80}" aria-hidden="true"><defs><linearGradient id="${id}" x1="6" y1="58" x2="58" y2="6" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#${id})"/><path fill="#0a0a0c" fill-rule="evenodd" d="M32 10 54 54H43.8l-4.2-9H24.4l-4.2 9H10L32 10Zm-4.1 27.3h8.2L32 27.5l-4.1 9.8Z"/></svg>`);
}

                                                                                
const $ = (sel, root = document) => root.querySelector(sel);
const root = $('#app');

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') {
                                                                                            
                                                                                             
                                                       
      if (v && typeof v === 'object' && typeof v.__trustedHTML === 'string') n.innerHTML = v.__trustedHTML;
      else if (typeof v === 'string' && TRUSTED_HTML.has(v)) n.innerHTML = v;
      else n.textContent = String(v);
    }
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return n;
}
const esc = (s) => String(s == null ? '' : s);
function haptic() { try { navigator.vibrate && navigator.vibrate(8); } catch {} }

                                                                              
                                                                              
                                                                                
                                                                           
                                                                            
function fmtMsgTime(ts) {
                                                                        
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts));
  } catch { return ''; }
}
function msgDayKey(ts) {
                                                                                
                                                      
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
  } catch { return ''; }
}
function sameDay(a, b) { return msgDayKey(a) === msgDayKey(b); }
function dayLabel(ts) {
  const key = msgDayKey(ts);
  const now = Date.now();
  if (key === msgDayKey(now)) return 'Today';
  if (key === msgDayKey(now - 86400000)) return 'Yesterday';
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(ts));
  } catch { return key; }
}

                                                                                    
                                                                                  
                                                                             
                                                                             
                                          
                                                                                
                                                                                   
                                                                               
                                                                           
const DIAG_LS_KEY = 'apex.diag.v1';
const DIAG_MAX = 200;
let DIAG_APP_REV = '';
try { DIAG_APP_REV = (new URL(import.meta.url)).searchParams.get('b') || ''; } catch {}
const diag = {
  buf: [],                                               
  frames: [],                                                                   
  _renderT: null,
  load() {
    try {
      const arr = JSON.parse(localStorage.getItem(DIAG_LS_KEY) || '[]');
      if (Array.isArray(arr)) this.buf = arr.slice(-DIAG_MAX).filter((e) => e && typeof e === 'object');
    } catch {}
  },
  _save() { try { localStorage.setItem(DIAG_LS_KEY, JSON.stringify(this.buf)); } catch {} },
  clear() { this.buf = []; this._save(); },
  tsLocal(d) {
    try {
      return d.toLocaleString('en-US', { timeZone: 'America/Chicago', hour12: true, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch { try { return d.toISOString(); } catch { return ''; } }
  },
};
function diagLog(type, message, extra) {
  try {
    const d = new Date();
    const e = { tsLocal: diag.tsLocal(d), tsISO: d.toISOString(), type: String(type || 'log').slice(0, 40), message: String(message == null ? '' : message).slice(0, 600) };
    if (extra != null) {
      try {
        const s = typeof extra === 'string' ? extra : JSON.stringify(extra);
        if (s && s !== '{}' && s !== 'null') e.extra = s.slice(0, 700);
      } catch {}
    }
                                                                                
                                                                                  
    const last = diag.buf[diag.buf.length - 1];
    if (last && last.type === e.type && last.message === e.message &&
        (Date.parse(e.tsISO) - Date.parse(last.tsISO || 0)) < 60000) {
      last.n = (last.n || 1) + 1;
      last.tsLocalLast = e.tsLocal; last.tsISO = e.tsISO;
    } else {
      diag.buf.push(e);
      if (diag.buf.length > DIAG_MAX) diag.buf.splice(0, diag.buf.length - DIAG_MAX);
    }
    diag._save();
    diagRerenderSoon();
  } catch {}
}
function diagError(type, err, extraObj) {
  try {
    const message = err && err.message != null ? String(err.message) : String(err == null ? 'unknown error' : err);
    const extra = Object.assign({}, extraObj || {});
    const stack = err && typeof err.stack === 'string' ? err.stack : '';
    if (stack) extra.stack = stack.split('\n').slice(0, 6).join('\n').slice(0, 480);                   
    if (!extra.url) { try { extra.url = String(location.href).slice(0, 160); } catch {} }
    diagLog(type, message, extra);
    diagPostBestEffort('error', type + ': ' + message);
  } catch {}
}
                                                                                
                                                                                
                                                                      
function diagPostBestEffort(level, message) {
  try {
    const ws = relay && relay.ws;
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ v: 1, t: 'client.log', level: String(level || 'error'), message: String(message || '').slice(0, 400), tsISO: new Date().toISOString() }));
    }
  } catch {}
}
                                                                               
function diagRerenderSoon() {
  try {
    if (!state || state.screen !== 'diag' || diag._renderT) return;
    diag._renderT = setTimeout(() => {
      diag._renderT = null;
      try { if (state.screen === 'diag') renderDiag(); } catch {}
    }, 400);
  } catch {}
}
diag.load();

                                                                               
                                                                            
try {
  window.addEventListener('error', (ev) => {
    try {
      const where = String((ev && ev.filename) || '').slice(0, 160) + (ev && ev.lineno ? (':' + ev.lineno + ':' + (ev.colno || 0)) : '');
      if (ev && ev.error) diagError('window.onerror', ev.error, { url: where || undefined });
      else diagLog('window.onerror', String((ev && ev.message) || 'script error'), where ? { url: where } : null);
    } catch {}
  });
  window.addEventListener('unhandledrejection', (ev) => {
    try { diagError('unhandledrejection', ev && ev.reason); } catch {}
  });
  window.addEventListener('online', () => diagLog('net', 'device online'));
  window.addEventListener('offline', () => diagLog('net', 'device offline'));
} catch {}
                                                                                   
                                                                                
try {
  const _diagFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (_diagFetch) {
    window.fetch = function (input, init) {
      let url = '';
      try { url = String(typeof input === 'string' ? input : (input && input.url) || '').slice(0, 200); } catch {}
      let p;
      try { p = _diagFetch(input, init); }
      catch (e) { try { diagError('fetch', e, { url }); } catch {} throw e; }
      return p.then(
        (res) => { try { if (res && res.status >= 500) diagLog('fetch', 'HTTP ' + res.status + ' ' + (res.statusText || ''), { url }); } catch {} return res; },
        (e) => { try { diagError('fetch', e, { url }); } catch {} throw e; });
    };
  }
} catch {}
                                                                                  
                                                                                 
                                                      
try {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => diagLog('sw', 'controller changed (new version active)'));
    navigator.serviceWorker.ready.then((reg) => {
      try {
        diagLog('sw', 'active', { waiting: !!reg.waiting, rev: DIAG_APP_REV || undefined });
        reg.addEventListener('updatefound', () => {
          diagLog('sw', 'update found - installing');
          const nw = reg.installing;
          if (nw) nw.addEventListener('statechange', () => diagLog('sw', 'installing worker → ' + nw.state));
        });
      } catch {}
    }).catch(() => {});
  }
} catch {}
diagLog('app', 'app.js loaded', { rev: DIAG_APP_REV || undefined, href: (() => { try { return String(location.href).slice(0, 160); } catch { return undefined; } })() });

                                                                               
                                                                                   
                                                                             
                                                                                 
function a11yButton(node, activate) {
  node.setAttribute('role', 'button');
  node.setAttribute('tabindex', '0');
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') { e.preventDefault(); activate(e); }
  });
  return node;
}

function relTime(ts) {
  if (!ts) return '';
  const d = Date.now() - ts, m = 60e3, h = 36e5, day = 864e5;
  if (d < m) return 'now';
  if (d < h) return Math.floor(d / m) + 'm';
  if (d < day) return Math.floor(d / h) + 'h';
  if (d < 7 * day) return Math.floor(d / day) + 'd';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

                                                                            
const state = {
  screen: 'boot',
  session: null,                               
  bootError: '',                                                                                    
  desktop: 'offline',                  
  deviceName: null,
  sessions: [],                             
  _sessionCreate: null,                                                                              

  openId: null,                                       
  openModel: null,                               
  openEffort: null,                               
  openFast: false,                                            
  openFastMode: false,                                                  
  chatWsOpen: false,                                                                  
  messages: [],                                   
  histComplete: {},                                                                                            
  historyRevision: {},                                                               
  _histChunks: {},                                                                              
  _pendingWhole: null,                                                                                                                               
  todos: [],                                                                                
  planOpen: false,                                 
  ask: null,                                                                                         
  rateLimit: null,                                                                                                                                                                                 
  askMulti: {},                                                                          
  agents: {},                                                           
  agentOrder: [],                                                          
  agentCache: {},                                                                           
                                                                                              
                                                                                        
  _histLoading: false,                                                                                        
  streaming: false,
  _compactPending: null,                                                                           
  _compactRetryId: null,                                                                                      
  _compactPendingTimer: null,
  _compactError: '',                                                                                 
                                                                            
                                                                                  
                                                                                  
                                                                                   
                                                                                    
                                                                                  
  activeTurnId: null,                                                     
  lastFinalizedTurnId: null,                                                  
  finalizedTurnIds: new Set(),                                                           
                                                                                          
                                                                                            
                                                                                       
                                                                                    
                                                                                             
  steer: (() => { try { return localStorage.getItem('apex.sendMode') !== 'queue'; } catch { return true; } })(),
  queue: [],                                                                                                   
  queuesBySession: {},                                                                                                        

                                                                    
  models: FALLBACK_MODELS.slice(),
  efforts: { claude: FALLBACK_EFFORTS.claude.slice(), codex: FALLBACK_EFFORTS.codex.slice(), xai: FALLBACK_EFFORTS.xai.slice(), kimi: FALLBACK_EFFORTS.kimi.slice() },
  defaultModel: 'claude-opus-5',
  attachmentChunking: false,                                                                 
  historyChunking: false,                                                                                    
  historyMessageFragmenting: false,                                                        
  grokReady: false,                                                                             
  grokMedia: false,                                                                              
                                                                                   
                                                                               
                                                                                         
  grokOpen: false,                                 
  grokTab: 'image',                                  
  grokBusy: false,                                                                 
  grokResults: [],                                                                
  grokError: null,                                                        
  _grokReq: new Map(),                                                 
  _mediaChunks: new Map(),                                                                                     
                      
  desktopBootId: null,                                                                  
  _lastDeltaTs: {},                                                                                                                           
  _lastDeltaSequence: {},                                                                       
  proto: {                                                                      
    phoneOutdated: false,                                                                                 
    desktopOutdated: false,                                                                                
    updating: false,                                                                              
    updatedTo: null,                                                            
  },
                  
  filesPath: null,                                             
  filesParent: null,                                 
  filesEntries: [],                       
  filesDrivesRoot: false,                                                       
  filesLoading: false,
  fileView: null,                                                                     
  filesPick: false,                                     
  filesOnPick: null,                                              
  filesReturn: null,                                                         
                         
  browserOn: false,                                                       
  browserControl: false,                                                                              
  browserFull: null,                                                                 
  browserFullLoading: false,                                        
  browserFullError: null,                                          
  browserFrameMeta: null,                                                                      
                                                                   
  elxrOpen: false,                                
  elxrData: null,                                             
  elxrErr: null,                                              
                         
  pendingAtts: [],                                        
                                                                                
                                                                                         
  usageWindows: [],                                                         
  usageAccounts: [],                                                              
                                                                                
                                                                                   
  accounts: [],                                             
  accountsSupported: true,                                                         
  _switchingAccount: null,                                                       
                                                                                    
                                                                                     
                                                                         
  providers: null,                                                                                                                   
  _providerBusy: null,                                                                  
  _providerBusyTimer: null,                                                     
  _providerAuth: {},                                                                     
                                                                      
                                                                                          
  _providerDevice: {},
                                                                
  update: {
    state: 'live',                                                         
    current: '',                                        
    latest: '',                                        
    hasUpdate: false,
    supported: true,                                                              
    error: '',
    applying: false,                                                             
    appliedFrom: null,                                                                 
  },
};

                                                                                
                                                                               
                                                                                
                                                                               
                                                                              
                                                                                
function createAssistantMessageIndex() {
  const byId = new Map();                                                         
  const attached = new Set();                                                    

  const addToBucket = (message) => {
    if (!message || message.role !== 'assistant' || message.id == null) return;
    let bucket = byId.get(message.id);
    if (!bucket) { bucket = new Set(); byId.set(message.id, bucket); }
    bucket.add(message);
  };
  const removeFromBucket = (id, message) => {
    if (id == null) return;
    const bucket = byId.get(id);
    if (!bucket) return;
    bucket.delete(message);
    if (!bucket.size) byId.delete(id);
  };

  return {
    rebuild(messages) {
      byId.clear();
      attached.clear();
      for (const message of Array.isArray(messages) ? messages : []) {
        if (!message || typeof message !== 'object') continue;
        attached.add(message);
        addToBucket(message);
      }
    },
    append(message) {
      if (!message || typeof message !== 'object') return;
      attached.add(message);
      addToBucket(message);
    },
    remove(message) {
      if (!message || typeof message !== 'object') return;
      attached.delete(message);
      removeFromBucket(message.id, message);
    },
    rekey(message, previousId) {
      if (!message || typeof message !== 'object' || !attached.has(message)) return;
      removeFromBucket(previousId, message);
      addToBucket(message);
    },
    get(id) {
      if (id == null) return null;
      const bucket = byId.get(id);
      if (!bucket) return null;
      for (const message of bucket) {
        if (attached.has(message) && message.role === 'assistant' && message.id === id) return message;
                                                                               
                                                                      
        bucket.delete(message);
      }
      if (!bucket.size) byId.delete(id);
      return null;
    },
  };
}

const assistantMessageIndex = createAssistantMessageIndex();
assistantMessageIndex.rebuild(state.messages);

function replaceMessages(messages) {
  state.messages = Array.isArray(messages) ? messages : [];
  assistantMessageIndex.rebuild(state.messages);
  return state.messages;
}
function appendMessage(message) {
  state.messages.push(message);
  assistantMessageIndex.append(message);
  return message;
}
function appendChronologicalUserTurn(message) {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!m || m.role !== 'assistant') continue;
    if (!m._closed) { m._closed = true; freezeThinkTime(m); markCallsDone(m); m._dirty = true; }
    break;
  }
  return appendMessage(message);
}
function appendProvisionalAssistantSegment() {
  const next = normMsg({ role: 'assistant', content: '' });
  next._provisional = true;
  next._closed = false;
                                                                             
                                                                       
  next._thinkStart = null;
  next.thinkingStartedAt = null;
  return appendMessage(next);
}
function removeMessageAt(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.messages.length) return null;
  const removed = state.messages.splice(index, 1)[0] || null;
  if (removed) assistantMessageIndex.remove(removed);
  return removed;
}
function assistantMessageById(id) { return assistantMessageIndex.get(id); }
function rekeyAssistantMessage(message, nextId) {
  if (!message) return;
  const previousId = message.id;
  message.id = nextId;
  assistantMessageIndex.rekey(message, previousId);
}

                                                                        
                                                                                 
                                                                                  
                                                                                
                                                                               
                                                                                 
                                                                            
let _seen = (() => { try { return JSON.parse(localStorage.getItem('apex.seen') || '{}') || {}; } catch { return {}; } })();
let _seenInit = false;
function saveSeen() { try { localStorage.setItem('apex.seen', JSON.stringify(_seen)); } catch {} }
function markSeen(id, ts) { if (!id) return; _seen[id] = Math.max(_seen[id] || 0, ts || Date.now()); saveSeen(); }
function isUnread(s) {
  if (!s || s.streaming || s.id === state.openId) return false;
  if (s.unread) return true;                                                                   
  return (s.updatedAt || 0) > (_seen[s.id] || 0);                                      
}
function baselineSeen(sessions) {
  if (_seenInit) return;
  _seenInit = true;
  for (const s of sessions) if (_seen[s.id] == null) _seen[s.id] = s.updatedAt || 0;
  saveSeen();
}

                                                 
                                                                                  
                                                                            
                                                                                  
                                                                      
                                                                                
                                                                                 
                                                                         
const THEME_STORE_KEY = 'apex.theme';
const THEMES = [
  { id: 'command-deck', name: 'Meridian', desc: 'The chart at night', bar: '#0A0A0B', scheme: 'dark', swatchBg: '#0A0A0B', swatchAc: '#CC785C' },
  { id: 'aether', name: 'Dawn', desc: 'The paper chart', bar: '#F4EFE9', scheme: 'light', swatchBg: '#F4EFE9', swatchAc: '#D92D20' },
];
function currentTheme() {
  let saved = null;
  try { saved = localStorage.getItem(THEME_STORE_KEY); } catch (e) {}
  return THEMES.find((t) => t.id === saved) ? saved : THEMES[0].id;
}
function applyTheme(id) {
  const theme = THEMES.find((t) => t.id === id) || THEMES[0];
  const d = document.documentElement;
  d.setAttribute('data-accent', 'clay');
  d.setAttribute('data-theme', theme.id);
  try { localStorage.setItem(THEME_STORE_KEY, theme.id); } catch (e) {}
                                                                         
                                                          
  const metas = document.querySelectorAll('meta[name="theme-color"]');
  for (const m of metas) m.setAttribute('content', theme.bar);
  d.style.colorScheme = theme.scheme || 'dark';
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.setAttribute('content', theme.scheme || 'dark');
}
applyTheme(currentTheme());

                                    
function modelById(id) {
  return state.models.find((m) => m.id === id) || null;
}
                                                                                 
                                                                               
                                                                            
                                                                                   
                  
function providerFromId(id) {
  const value = String(id || '');
  if (/^(grok|xai$)/i.test(value)) return 'xai';
  if (/^(kimi|moonshot)/i.test(value)) return 'kimi';
  return /^(gpt-|o\d|codex|chatgpt)/i.test(value) ? 'codex' : 'claude';
}
                                                                             
                                                                                   
function normProvider(provider, id) {
  const p = String(provider || '').toLowerCase();
  if (p === 'codex' || p === 'openai') return 'codex';
  if (p === 'xai') return 'xai';
  if (p === 'kimi' || p === 'moonshot') return 'kimi';
  if (p === 'claude' || p === 'anthropic') return 'claude';
  return providerFromId(id);
}
function providerOf(id) {
  const m = modelById(id);
  if (m && m.provider) return normProvider(m.provider, id);
  return providerFromId(id);
}
function canonicalEffort(id) {
  id = String(id || '').toLowerCase();
  return id === 'ascended' ? 'ascend' : id;
}
function effortsFor(provider) {
  const list = state.efforts[provider];
  const raw = (list && list.length) ? list : FALLBACK_EFFORTS[provider] || FALLBACK_EFFORTS.claude;
  const seen = new Set();
  return raw.map((e) => ({ ...e, id: canonicalEffort(e.id), name: e.id === 'ascended' ? 'Ascend' : e.name }))
    .filter((e) => { if (seen.has(e.id)) return false; seen.add(e.id); return true; });
}
function fastModelEligible(model) { return FAST_MODEL_RE.test(String(model || '')); }
function providerFastControl(provider, fast, fastMode) {
  const p = String(provider || '').toLowerCase();
  if (p === 'claude' || p === 'anthropic') {
    return {
      on: fast === true,
      fast: fast === true,
      fastMode: false,
      label: 'Fast',
      detail: 'Official Claude Fast keeps the selected reasoning effort and uses the supported speed tier.',
    };
  }
  if (p === 'codex' || p === 'openai') {
    return {
      on: fastMode === true,
      fast: false,
      fastMode: fastMode === true,
      label: 'Fast (no thinking)',
      detail: 'Fast disables Codex reasoning, so no thinking stream is expected.',
    };
  }
  if (p === 'kimi' || p === 'moonshot') {
                                                                                          
    return {
      on: false,
      fast: false,
      fastMode: false,
      label: 'Fast',
      detail: 'Kimi runs at its standard reasoning effort.',
    };
  }
  return {
    on: fastMode === true,
    fast: false,
    fastMode: fastMode === true,
    label: 'Fast (low reasoning)',
    detail: 'Fast uses Grok low reasoning effort for lower latency.',
  };
}
function normalizedFastFlags(model, fast, fastMode) {
  const provider = providerOf(model);
  const control = providerFastControl(provider, fast, fastMode);
  if (provider === 'claude' && !fastModelEligible(model)) {
    return { ...control, on: false, fast: false };
  }
  return control;
}
const sessionFieldPending = new Map();
const SESSION_FIELD_WIRE = {
  model: ['session.setModel', 'model'],
  effort: ['session.setEffort', 'effort'],
  fast: ['session.setFast', 'fast'],
  fastMode: ['session.setFastMode', 'fastMode'],
};
function sessionFieldKey(sessionId, kind) { return String(sessionId || '') + '\0' + kind; }
function adoptSessionFieldReceipt(frame) {
  const sid = String(frame && frame.sessionId || '');
  const meta = state.sessions.find((session) => String(session.id) === sid);
  if (meta) {
    if (frame.model != null) meta.model = frame.model;
    if (frame.effort != null) meta.effort = canonicalEffort(frame.effort);
    if (frame.fast != null) meta.fast = !!frame.fast;
    if (frame.fastMode != null) meta.fastMode = !!frame.fastMode;
  }
  if (sid === String(state.openId || '')) {
    if (frame.model != null) state.openModel = frame.model;
    if (frame.effort != null) state.openEffort = canonicalEffort(frame.effort);
    if (frame.fast != null) state.openFast = !!frame.fast;
    if (frame.fastMode != null) state.openFastMode = !!frame.fastMode;
    const truth = normalizedFastFlags(state.openModel, state.openFast, state.openFastMode);
    state.openFast = truth.fast;
    state.openFastMode = truth.fastMode;
    if (state.screen === 'chat') updateChatHeaderChips();
  }
}
function requestOpenSessionField(kind, value, onApplied) {
  const sid = String(state.openId || '');
  const wire = SESSION_FIELD_WIRE[kind];
  if (!sid || !wire) return false;
  const key = sessionFieldKey(sid, kind);
  if (sessionFieldPending.has(key)) {
    showToast('warn', 'Still applying', 'The desktop has not confirmed the previous change yet.');
    return false;
  }
  const requestId = relay.send(wire[0], { sessionId: sid, [wire[1]]: value }, true);
  if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
    showToast('error', 'Change not queued', requestId === RELAY_QUEUE_FULL ? 'The control queue is full.' : 'Reconnect and try again.');
    return false;
  }
  const pending = { requestId, sessionId: sid, kind, value };
  sessionFieldPending.set(key, pending);
  beginDeliveryWait(requestId, {
    ackTypes: ['session.field.result'],
    onAck: (frame) => {
      if (sessionFieldPending.get(key) === pending) sessionFieldPending.delete(key);
      adoptSessionFieldReceipt(frame);
      if (typeof onApplied === 'function') onApplied(frame);
    },
    onReject: (frame) => {
      if (sessionFieldPending.get(key) === pending) sessionFieldPending.delete(key);
      showToast('error', 'Change not applied', frame.error || 'The desktop did not confirm the session change.');
    },
  });
  return true;
}
function settleLegacySessionFieldUpdate(frame) {
  const sid = String(frame && frame.sessionId || '');
  for (const kind of Object.keys(SESSION_FIELD_WIRE)) {
    const key = sessionFieldKey(sid, kind);
    const pending = sessionFieldPending.get(key);
    if (!pending) continue;
    const actual = frame[kind];
    const expected = pending.value;
    const matches = kind === 'effort'
      ? canonicalEffort(actual) === canonicalEffort(expected)
      : actual === expected;
    if (!matches) continue;
    settleDeliveryFrame({ ...frame, id: pending.requestId, t: 'session.field.result', ok: true, kind });
    relay.send('sessions.list');
  }
}
                                                                           
function setOpenFastMode(fast, onApplied) {
  return requestOpenSessionField('fast', !!fast, (frame) => {
    showToast('ok', frame.fast ? 'Fast mode on' : 'Fast mode off', 'Confirmed by the desktop.');
    if (typeof onApplied === 'function') onApplied(frame);
  });
}
                                                                             
function setOpenProviderFastMode(fastMode, onApplied) {
  return requestOpenSessionField('fastMode', !!fastMode, (frame) => {
    showToast('ok', frame.fastMode ? 'Fast mode on' : 'Fast mode off', 'Confirmed by the desktop.');
    if (typeof onApplied === 'function') onApplied(frame);
  });
}
function defaultEffortFor(provider) {
  const list = effortsFor(provider);
  if (provider === 'codex') {
    return (list.find((e) => e.id === 'high') || list[list.length - 1] || {}).id;
  }
  return (list.find((e) => e.id === 'max') || list[list.length - 1] || {}).id;
}
function effortLabel(provider, id) {
  id = canonicalEffort(id);
  const e = effortsFor(provider).find((x) => x.id === id);
  return e ? (e.short || e.name || id) : id;
}

                                                                                 
                                                                               
                                                                              
                                                                     
                                                                                
const CTX_WINDOWS = {
  'claude-fable-5': 1000000, 'claude-opus-5': 1000000, 'claude-opus-4-8': 1000000, 'claude-opus-4-7': 1000000,
  'claude-sonnet-5': 1000000, 'claude-sonnet-4-6': 1000000, 'claude-haiku-4-5': 200000, 'claude-sonnet-4-5': 200000,
                                                                           
                                                                                     
};
function contextWindowForModel(id) {
  if (!id) return 200000;
  const m = (state.models || []).find((x) => x.id === id);
  if (m && m.contextWindow) return m.contextWindow;
  if (CTX_WINDOWS[id]) return CTX_WINDOWS[id];
  return /^(gpt-|o\d|chatgpt|codex|openai)/i.test(id) ? 258400 : 200000;
}
                                                                                     
function ctxTone(pct) {
  return pct > 90 ? 'var(--ctx-danger)' : pct > 70 ? 'var(--ctx-warn)' : pct > 40 ? 'var(--accent)' : 'var(--ctx-ok)';
}
function posNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function clampContext(used, win) {
  used = posNum(used); win = posNum(win);
  return win && used > win ? win : used;
}
function contextFromUsage(u, fallbackWindow) {
  const win = posNum(u && u.contextWindow) || posNum(fallbackWindow) || contextWindowForModel(state.openModel);
                                                                               
                                                                                   
                                                                                  
                                                                                  
                                             
  const entry = posNum(u && u.contextEntry);
  const peak = posNum(u && u.context);
  const inferred = (posNum(u && u.in) + posNum(u && u.cached) + posNum(u && u.cacheWrite) + posNum(u && u.out));
  const explicit = entry || peak;
  const raw = entry || peak || inferred;
  return {
    used: clampContext(raw, win),                                      
    peak: clampContext(peak || raw, win),                                               
    win,
    estimated: !!(u && u.contextEstimated) || (!explicit && inferred > 0),
    clamped: !!(win && raw > win),
  };
}
                                                                             
                                                                                
function openChatContext() {
  const meta = state.sessions.find((s) => s.id === state.openId) || {};
  let out = { used: 0, peak: 0, win: posNum(meta.contextWindow) || contextWindowForModel(state.openModel || meta.model), estimated: false, clamped: false };
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (m.role === 'assistant' && m.usage) {
      const c = contextFromUsage(m.usage, out.win);
      if (c.used) { out = c; break; }
    }
  }
  if (!out.used) {
                                                                              
                                                                                    
    const snap = posNum(meta.contextEntry) || posNum(meta.contextUsed);
    if (snap) {
      out.used = clampContext(snap, out.win);
      out.peak = clampContext(posNum(meta.contextUsed) || snap, out.win);
      out.clamped = !!(out.win && snap > out.win);
    }
  }
  return out;
}

                                                                                 
const RELAY_SEND_OVERSIZE = 'oversize';
const RELAY_QUEUE_FULL = 'queue-full';
const RELAY_MAX_FRAME_BYTES = 990 * 1024;
const OUTBOUND_MAX_FRAMES = 96;
const OUTBOUND_MAX_BYTES = 24 * 1024 * 1024;
const DELIVERY_TIMEOUT_MS = 12_000;
const DURABLE_OUTBOUND_TYPES = new Set([
  'message.send', 'att.chunk', 'ask.answer', 'session.stop',
  'session.rename', 'session.archive', 'session.delete', 'session.clear',
  'session.compact',
  'session.setModel', 'session.setEffort', 'session.setFast', 'session.setFastMode',
  'worker.add', 'worker.message', 'worker.stop',
]);
const relayFrameEncoder = (typeof TextEncoder !== 'undefined') ? new TextEncoder() : null;
const clientInstanceId = (() => {
  const storageKey = 'apex.relayClientId.v1';
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (/^[A-Za-z0-9._-]{8,128}$/.test(String(stored || ''))) return stored;
  } catch {}
  const secureCrypto = globalThis.crypto;
  if (!secureCrypto || typeof secureCrypto.getRandomValues !== 'function') return null;
  let created;
  if (typeof secureCrypto.randomUUID === 'function') created = secureCrypto.randomUUID();
  else {
    const bytes = new Uint8Array(16);
    secureCrypto.getRandomValues(bytes);
    created = 'page-' + Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  try { sessionStorage.setItem(storageKey, created); } catch {}
  return created;
})();

const SECURE_FRAME_SCHEMA = 'secure_frame_v1';
const SECURE_FRAME_VERSION = 1;
const secureFrameTextEncoder = new TextEncoder();
const secureFrameTextDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function secureFrameB64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function secureFrameUnb64(value) {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function secureFrameAssociatedData(frame) {
  return secureFrameTextEncoder.encode(JSON.stringify([
    SECURE_FRAME_SCHEMA,
    frame.v,
    frame.senderDeviceId,
    frame.receiverDeviceId,
    frame.role,
    frame.epoch,
    frame.counter,
    frame.opId,
    frame.expiresAt,
  ]));
}

async function secureFrameDirectionalKey(pairingSecret, role, epoch) {
  const key = await crypto.subtle.importKey('raw', pairingSecret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: secureFrameTextEncoder.encode('epoch:' + epoch),
    info: secureFrameTextEncoder.encode('apex/' + SECURE_FRAME_SCHEMA + '/' + role),
  }, key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const MOBILE_DEVICE_KEY_DB = 'apex-mobile-device-keys';
const MOBILE_DEVICE_KEY_STORE = 'keys';
const MOBILE_DEVICE_KEY_ID = 'device-v1';

function mobileDeviceKeyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('device key storage failed'));
  });
}

async function openMobileDeviceKeyDb() {
  if (!globalThis.indexedDB) return null;
  const request = indexedDB.open(MOBILE_DEVICE_KEY_DB, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(MOBILE_DEVICE_KEY_STORE)) db.createObjectStore(MOBILE_DEVICE_KEY_STORE, { keyPath: 'id' });
  };
  return mobileDeviceKeyRequest(request);
}

const mobileDeviceKeyStore = {
  pending: null,
  async load(create = false) {
    if (this.pending) return this.pending;
    this.pending = (async () => {
      const db = await openMobileDeviceKeyDb();
      if (!db) return null;
      let record;
      try {
        record = await mobileDeviceKeyRequest(db.transaction(MOBILE_DEVICE_KEY_STORE, 'readonly').objectStore(MOBILE_DEVICE_KEY_STORE).get(MOBILE_DEVICE_KEY_ID));
      } catch { record = null; }
      if (record && record.signPrivateKey && record.signPublicKey
          && record.exchangePrivateKey && record.exchangePublicKey
          && record.signPrivateKey.extractable === false
          && record.exchangePrivateKey.extractable === false) return record;
      if (!create) return null;
      const signing = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const exchange = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
      record = {
        id: MOBILE_DEVICE_KEY_ID,
        signPrivateKey: signing.privateKey,
        signPublicKey: signing.publicKey,
        exchangePrivateKey: exchange.privateKey,
        exchangePublicKey: exchange.publicKey,
      };
      await mobileDeviceKeyRequest(db.transaction(MOBILE_DEVICE_KEY_STORE, 'readwrite').objectStore(MOBILE_DEVICE_KEY_STORE).put(record));
      return record;
    })();
    try { return await this.pending; }
    finally { this.pending = null; }
  },
  async clear() {
    const db = await openMobileDeviceKeyDb();
    if (!db) return;
    await mobileDeviceKeyRequest(db.transaction(MOBILE_DEVICE_KEY_STORE, 'readwrite').objectStore(MOBILE_DEVICE_KEY_STORE).delete(MOBILE_DEVICE_KEY_ID));
  },
};

async function mobileDevicePublicKey(key) {
  return secureFrameB64(new Uint8Array(await crypto.subtle.exportKey('raw', key)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function mobileDeviceChannelSecret(keys, desktopExchangePublicKey, phoneDeviceId, epoch, desktopDeviceId) {
  const desktopPublic = await crypto.subtle.importKey(
    'raw', secureFrameUnb64(desktopExchangePublicKey),
    { name: 'ECDH', namedCurve: 'P-256' }, false, [],
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'ECDH', public: desktopPublic }, keys.exchangePrivateKey, 256,
  ));
  const key = await crypto.subtle.importKey('raw', shared, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, secureFrameTextEncoder.encode(JSON.stringify([
    'apex/mobile-device-channel/v2', phoneDeviceId, epoch, desktopDeviceId,
  ]))));
}

function mobileDeviceProofPayload(nonce, clientId, epoch, desktopDeviceId) {
  return secureFrameTextEncoder.encode(JSON.stringify([
    'apex/mobile-device-proof/v2', String(nonce || ''), clientId, epoch, desktopDeviceId,
  ]));
}

const mobileSecureFrame = {
  pairingSecret: null,
  epoch: 0,
  desktopDeviceId: '',
  phoneDeviceId: '',
  keys: new Map(),
  accepted: new Map(),
  pendingPair: null,
  deviceKeys: null,
  authorityStoragePrefix: 'apex.mobileRelayPairing.v3.',
  legacyAuthorityStorageKey: 'apex.mobileRelayPairing.v1',

  authorityStorageKey() {
    return this.authorityStoragePrefix + this.phoneDeviceId;
  },

  async configure(ticket) {
    const epoch = Number(ticket && ticket.epoch);
    const desktopDeviceId = String(ticket && ticket.desktopDeviceId || '');
    const phoneDeviceId = String(ticket && ticket.phoneDeviceId || '');
    if (!Number.isSafeInteger(epoch) || epoch <= 0
        || !/^[A-Za-z0-9._-]{8,128}$/.test(desktopDeviceId)
        || phoneDeviceId !== clientInstanceId) throw new Error('relay returned invalid secure frame authority');
    this.epoch = epoch;
    this.desktopDeviceId = desktopDeviceId;
    this.phoneDeviceId = phoneDeviceId;
    this.keys.clear();
    this.accepted.clear();
    this.pairingSecret = null;
    this.deviceKeys = null;
    let stored = null;
    const authorityStorageKey = this.authorityStorageKey();
    try { stored = JSON.parse(localStorage.getItem(authorityStorageKey) || 'null'); } catch {}
    try { localStorage.removeItem(this.legacyAuthorityStorageKey); } catch {}
    if (!stored || stored.version !== 3 || stored.epoch !== epoch
        || stored.phoneDeviceId !== phoneDeviceId
        || stored.desktopDeviceId !== desktopDeviceId
        || !/^[A-Za-z0-9_-]{80,120}$/.test(String(stored.desktopExchangePublicKey || ''))
        || !/^[A-Za-z0-9_-]{80,120}$/.test(String(stored.deviceSigningPublicKey || ''))
        || !/^[A-Za-z0-9_-]{80,120}$/.test(String(stored.deviceExchangePublicKey || ''))) {
      try { localStorage.removeItem(authorityStorageKey); } catch {}
      return false;
    }
    try {
      const deviceKeys = await mobileDeviceKeyStore.load(false);
      if (!deviceKeys
          || await mobileDevicePublicKey(deviceKeys.signPublicKey) !== stored.deviceSigningPublicKey
          || await mobileDevicePublicKey(deviceKeys.exchangePublicKey) !== stored.deviceExchangePublicKey) {
        try { localStorage.removeItem(authorityStorageKey); } catch {}
        return false;
      }
      this.deviceKeys = deviceKeys;
      this.pairingSecret = await mobileDeviceChannelSecret(
        deviceKeys, stored.desktopExchangePublicKey, phoneDeviceId, epoch, desktopDeviceId,
      );
      await this.keyFor('phone-to-desktop');
      await this.keyFor('desktop-to-phone');
      return true;
    } catch {
      this.pairingSecret = null;
      this.deviceKeys = null;
      this.keys.clear();
      this.accepted.clear();
      try { localStorage.removeItem(authorityStorageKey); } catch {}
      return false;
    }
  },

  clearAuthority(deleteDeviceKey = false) {
    this.pairingSecret = null;
    this.deviceKeys = null;
    this.keys.clear();
    this.accepted.clear();
    this.pendingPair = null;
    try { localStorage.removeItem(this.authorityStorageKey()); } catch {}
    try { localStorage.removeItem(this.legacyAuthorityStorageKey); } catch {}
    if (deleteDeviceKey) void mobileDeviceKeyStore.clear().catch(() => {});
  },

  async beginPairing(nonce) {
    if (!nonce || !this.phoneDeviceId) throw new Error('pairing nonce is missing');
    const deviceKeys = await mobileDeviceKeyStore.load(true);
    if (!deviceKeys) throw new Error('secure device key storage is unavailable');
    this.deviceKeys = deviceKeys;
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    );
    const clientPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey));
    this.pendingPair = { nonce, privateKey: keyPair.privateKey, requestId: '', grantKey: null };
    return {
      v: 1,
      t: 'pair.request',
      clientPublicKey: secureFrameB64(clientPublic).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, ''),
      deviceSigningPublicKey: await mobileDevicePublicKey(deviceKeys.signPublicKey),
      deviceExchangePublicKey: await mobileDevicePublicKey(deviceKeys.exchangePublicKey),
      deviceLabel: (typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'Phone').slice(0, 80),
    };
  },

  async acceptPairChallenge(frame) {
    if (!this.pendingPair || !frame || !frame.requestId || !frame.desktopPublicKey) throw new Error('unexpected pairing challenge');
    const desktopPublicKey = await crypto.subtle.importKey(
      'raw',
      secureFrameUnb64(frame.desktopPublicKey),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'ECDH', public: desktopPublicKey },
      this.pendingPair.privateKey,
      256,
    ));
    const requestId = String(frame.requestId);
    const material = new Uint8Array(
      secureFrameTextEncoder.encode('apex/mobile-pair-code/v1\0').length
      + secureFrameTextEncoder.encode(requestId).length
      + sharedSecret.length,
    );
    let offset = 0;
    const prefix = secureFrameTextEncoder.encode('apex/mobile-pair-code/v1\0');
    const requestBytes = secureFrameTextEncoder.encode(requestId);
    material.set(prefix, offset); offset += prefix.length;
    material.set(requestBytes, offset); offset += requestBytes.length;
    material.set(sharedSecret, offset);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', material));
    const codeValue = (((digest[0] * 256 + digest[1]) * 256 + digest[2]) * 256 + digest[3]) >>> 0;
    const baseKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveKey']);
    const grantKey = await crypto.subtle.deriveKey({
      name: 'HKDF',
      hash: 'SHA-256',
      salt: secureFrameTextEncoder.encode(requestId),
      info: secureFrameTextEncoder.encode('apex/mobile-pair-grant/v1'),
    }, baseKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    this.pendingPair = { ...this.pendingPair, requestId, grantKey };
    return String(codeValue % 1000000).padStart(6, '0');
  },

  async acceptPairGrant(frame) {
    const pending = this.pendingPair;
    if (!pending || !pending.grantKey || String(frame && frame.requestId || '') !== pending.requestId) {
      throw new Error('unexpected pairing grant');
    }
    const plaintext = await crypto.subtle.decrypt({
      name: 'AES-GCM',
      iv: secureFrameUnb64(frame.iv),
      additionalData: secureFrameTextEncoder.encode(pending.requestId),
      tagLength: 128,
    }, pending.grantKey, secureFrameUnb64(frame.ciphertext));
    const grant = JSON.parse(secureFrameTextDecoder.decode(plaintext));
    if (!this.deviceKeys || grant.epoch !== this.epoch
        || grant.desktopDeviceId !== this.desktopDeviceId || grant.phoneDeviceId !== this.phoneDeviceId
        || !/^[A-Za-z0-9_-]{80,120}$/.test(String(grant.desktopExchangePublicKey || ''))) {
      throw new Error('pairing grant authority mismatch');
    }
    this.pairingSecret = await mobileDeviceChannelSecret(
      this.deviceKeys, grant.desktopExchangePublicKey,
      this.phoneDeviceId, this.epoch, this.desktopDeviceId,
    );
    this.keys.clear();
    this.accepted.clear();
    this.pendingPair = null;
    localStorage.setItem(this.authorityStorageKey(), JSON.stringify({
      version: 3,
      epoch: this.epoch,
      desktopDeviceId: this.desktopDeviceId,
      phoneDeviceId: this.phoneDeviceId,
      desktopExchangePublicKey: String(grant.desktopExchangePublicKey),
      deviceSigningPublicKey: await mobileDevicePublicKey(this.deviceKeys.signPublicKey),
      deviceExchangePublicKey: await mobileDevicePublicKey(this.deviceKeys.exchangePublicKey),
    }));
    await this.keyFor('phone-to-desktop');
    await this.keyFor('desktop-to-phone');
  },

  async pairingProof(nonce) {
    if (!this.pairingSecret || !this.deviceKeys?.signPrivateKey) throw new Error('phone is not paired');
    const signature = new Uint8Array(await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      this.deviceKeys.signPrivateKey,
      mobileDeviceProofPayload(nonce, this.phoneDeviceId, this.epoch, this.desktopDeviceId),
    ));
    return secureFrameB64(signature).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  },

  async keyFor(role) {
    if (!this.pairingSecret) throw new Error('secure frame channel is not configured');
    if (!this.keys.has(role)) this.keys.set(role, secureFrameDirectionalKey(this.pairingSecret, role, this.epoch));
    return this.keys.get(role);
  },

  nextCounter() {
    const key = 'apex.secureFrame.send.' + this.epoch + '.' + this.phoneDeviceId;
    let previous = 0;
    try { previous = Number(localStorage.getItem(key) || 0); } catch {}
    const next = Math.max(previous + 1, Date.now() * 1000);
    try { localStorage.setItem(key, String(next)); } catch {}
    return next;
  },

  async seal(payload) {
    const counter = this.nextCounter();
    const header = {
      v: SECURE_FRAME_VERSION,
      senderDeviceId: this.phoneDeviceId,
      receiverDeviceId: this.desktopDeviceId,
      role: 'phone-to-desktop',
      epoch: this.epoch,
      counter,
      opId: String(payload && payload.id || (crypto.randomUUID ? crypto.randomUUID() : this.phoneDeviceId + '-' + counter)).slice(0, 128),
      expiresAt: Date.now() + 60_000,
    };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({
      name: 'AES-GCM',
      iv,
      additionalData: secureFrameAssociatedData(header),
      tagLength: 128,
    }, await this.keyFor(header.role), secureFrameTextEncoder.encode(JSON.stringify(payload))));
    const tagAt = encrypted.length - 16;
    return JSON.stringify({
      ...header,
      ciphertext: secureFrameB64(encrypted.slice(0, tagAt)),
      iv: secureFrameB64(iv),
      tag: secureFrameB64(encrypted.slice(tagAt)),
    });
  },

  async open(raw) {
    let frame;
    try { frame = JSON.parse(typeof raw === 'string' ? raw : ''); } catch { return null; }
    if (!frame || typeof frame !== 'object'
        || frame.v !== SECURE_FRAME_VERSION
        || frame.role !== 'desktop-to-phone'
        || frame.epoch !== this.epoch
        || (frame.receiverDeviceId !== this.phoneDeviceId && frame.receiverDeviceId !== 'phone-broadcast')
        || !/^[A-Za-z0-9._-]{8,128}$/.test(String(frame.senderDeviceId || ''))
        || !Number.isSafeInteger(frame.counter) || frame.counter < 0
        || !Number.isSafeInteger(frame.expiresAt) || frame.expiresAt <= Date.now()) return null;
    const acceptedKey = String(frame.senderDeviceId);
    const storageKey = 'apex.secureFrame.receive.' + this.epoch + '.' + acceptedKey;
    let lastCounter = this.accepted.get(acceptedKey) || 0;
    try { lastCounter = Math.max(lastCounter, Number(localStorage.getItem(storageKey) || 0)); } catch {}
    if (frame.counter <= lastCounter) return null;
    let plaintext;
    try {
      const ciphertext = secureFrameUnb64(frame.ciphertext);
      const tag = secureFrameUnb64(frame.tag);
      const combined = new Uint8Array(ciphertext.length + tag.length);
      combined.set(ciphertext, 0);
      combined.set(tag, ciphertext.length);
      plaintext = await crypto.subtle.decrypt({
        name: 'AES-GCM',
        iv: secureFrameUnb64(frame.iv),
        additionalData: secureFrameAssociatedData(frame),
        tagLength: 128,
      }, await this.keyFor(frame.role), combined);
    } catch { return null; }
    let payload;
    if (!secureFrameTextDecoder) return null;
    try { payload = JSON.parse(secureFrameTextDecoder.decode(plaintext)); } catch { return null; }
    this.accepted.set(acceptedKey, frame.counter);
    try { localStorage.setItem(storageKey, String(frame.counter)); } catch {}
    return payload;
  },
};

function relayTokenRefreshRequired(reason) {
  const normalized = String(reason || '').trim().toLowerCase();
  return normalized === '' || normalized === 'token expired';
}

function safeProviderAuthUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function mintPhoneRelayTicket(accessToken) {
  const endpoint = new URL(RELAY_URL);
  endpoint.protocol = endpoint.protocol === 'ws:' ? 'http:' : 'https:';
  endpoint.pathname = '/ticket';
  endpoint.search = '';
  endpoint.hash = '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(endpoint.toString(), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'client', clientId: clientInstanceId }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('relay ticket request failed (' + response.status + ')');
    const ticket = await response.json();
    if (!/^[a-f0-9]{64}\.[A-Za-z0-9_-]{40,96}$/.test(String(ticket && ticket.ticket || ''))
        || Number(ticket && ticket.expiresAt) <= Date.now()) throw new Error('relay returned an invalid ticket');
    return {
      ticket: String(ticket.ticket),
      expiresAt: Number(ticket.expiresAt),
      epoch: Number(ticket.epoch),
      desktopDeviceId: String(ticket.desktopDeviceId),
      phoneDeviceId: String(ticket.phoneDeviceId),
    };
  } finally {
    clearTimeout(timer);
  }
}

function encodeRelayFrame(frame) {
  let json;
  try { json = JSON.stringify(frame); }
  catch (error) { return { ok: false, error, bytes: 0, json: '' }; }
  const bytes = relayFrameEncoder ? relayFrameEncoder.encode(json).length : json.length;
  if (bytes > RELAY_MAX_FRAME_BYTES) return { ok: false, error: null, bytes, json: '' };
  return { ok: true, error: null, bytes, json };
}

const relay = {
  ws: null,
  status: 'idle',                                                  
  backoff: 1000,
  pingT: null,
  seq: 0,
  clientId: clientInstanceId,
  pending: new Map(),                         
  handlers: new Map(),                          
  _ticket: null,
  _paired: false,
  _pairNonce: '',
  _forceRefresh: false,

  on(type, fn) { this.handlers.set(type, fn); },
  nextRequestId() { return this.clientId ? this.clientId + ':' + (++this.seq).toString(36) : null; },

  connect() {
    if (!state.session) return;
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
                                                                                    
                                                                                   
                                                                                       
                                                                                      
                                                                                      
                                                                                       
                                                                                 
    const expMs = (state.session && state.session.expires_at) ? state.session.expires_at * 1000 : 0;
    if ((this._forceRefresh || (expMs && expMs - Date.now() < 60000))
        && !this._refreshing && supabase && supabase.auth && supabase.auth.refreshSession) {
      this._refreshing = true;
      this.setStatus('connecting');
      supabase.auth.refreshSession()
        .then((r) => {
          if (r && r.data && r.data.session) {
            state.session = r.data.session;
            this._forceRefresh = false;
          }
        })
        .catch(() => {})
        .finally(() => { this._refreshing = false; this._dial(); });
      return;
    }
    this._dial();
  },

  _dial() {
    if (!state.session) return;
    if (!this.clientId) {
      this.setStatus('offline');
      try { showToast('error', 'Secure connection required', 'This browser cannot create a secure request identity.'); } catch {}
      return;
    }
    if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
    this.setStatus('connecting');
    const token = state.session.access_token;
    diagLog('relay', 'connecting');
    const attempt = (this._ticketAttempt || 0) + 1;
    this._ticketAttempt = attempt;
    return (async () => {
      let ticket;
      try {
        ticket = await mintPhoneRelayTicket(token);
        await mobileSecureFrame.configure(ticket);
        this._ticket = ticket;
        this._paired = false;
        this._pairNonce = '';
      } catch (e) {
        if (this._ticketAttempt !== attempt) return;
        diagError('relay', e, { step: 'secure ticket' });
        this.setStatus('offline');
        this.scheduleReconnect();
        return;
      }
      if (this._ticketAttempt !== attempt || !state.session) return;
      let ws;
      try {
                                                                               
                                                                      
        ws = new WebSocket(`${RELAY_URL}/client?ticket=${encodeURIComponent(ticket.ticket)}&v=2`);
      } catch (e) {
        diagError('relay', e, { url: 'ws constructor' });
        this.scheduleReconnect();
        return;
      }
      this._secureSendChain = Promise.resolve();
      this._secureReceiveChain = Promise.resolve();
      this.ws = ws;

      ws.onopen = () => {
      if (this.ws !== ws) return;
      diagLog('relay', 'connected');
      this.setStatus('connecting');
      this.startPing();
      };
      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        let relayFrame = null;
        try {
          const candidate = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
          if (candidate && [
            'presence', 'pong', 'deauth',
            'pair.nonce', 'pair.challenge', 'pair.grant', 'pair.ready', 'pair.denied',
          ].includes(String(candidate.t || ''))) relayFrame = candidate;
        } catch {}
        if (relayFrame) {
          if (String(relayFrame.t || '').startsWith('pair.')) {
                                                                               
                                                                             
                                                                                
                                                                          
                                                                               
                                                                               
                                                                        
            this._pairQueue = (this._pairQueue || Promise.resolve())
              .then(() => this._handlePairFrame(relayFrame, ws))
              .catch(() => {});
            return;
          }
          this.dispatch(relayFrame);
          return;
        }
        if (!this._paired) return;
        const previous = this._secureReceiveChain || Promise.resolve();
        this._secureReceiveChain = previous.then(() => mobileSecureFrame.open(ev.data)).then((frame) => {
          if (this.ws === ws && frame) this.dispatch(frame);
        }).catch((error) => diagError('relay', error, { step: 'secure frame open' }));
      };
      ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      diagLog('relay', 'disconnected', {
        code: ev && ev.code,
        reason: ev && ev.reason ? String(ev.reason).slice(0, 120) : undefined,
        clean: !!(ev && ev.wasClean),
      });
      this.stopPing();
      this.ws = null;
      this._paired = false;
      this._pairNonce = '';
      this.setStatus('offline');
      this.scheduleReconnect();
      };
      ws.onerror = () => {
      if (this.ws === ws) {
        diagLog('relay', 'socket error');
        diagPostBestEffort('warn', 'relay: socket error');
        try { ws.close(); } catch {}
      }
      };
    })();
  },

  _sendPairRaw(frame, socket = this.ws) {
    if (!socket || socket !== this.ws || socket.readyState !== 1) return false;
    try { socket.send(JSON.stringify({ v: 1, ...frame, clientId: this.clientId })); return true; }
    catch { return false; }
  },

  async _handlePairFrame(frame, socket) {
    if (!frame || socket !== this.ws || (frame.clientId && frame.clientId !== this.clientId)) return;
    try {
      if (frame.t === 'pair.nonce') {
        this._pairNonce = String(frame.nonce || '');
        if (mobileSecureFrame.pairingSecret) {
          const proof = await mobileSecureFrame.pairingProof(this._pairNonce);
          this._sendPairRaw({ t: 'pair.prove', proof }, socket);
        } else {
          this._sendPairRaw(await mobileSecureFrame.beginPairing(this._pairNonce), socket);
        }
        return;
      }
      if (frame.t === 'pair.challenge') {
                                                                                
                                                                            
                                                                               
                                                                     
        await mobileSecureFrame.acceptPairChallenge(frame);
        return;
      }
      if (frame.t === 'pair.grant') {
        try {
          await mobileSecureFrame.acceptPairGrant(frame);
        } catch (grantError) {
                                                                                
                                                                                
                                                                                
                                                     
          if (!this._pairNonce) throw grantError;
          mobileSecureFrame.clearAuthority();
          this._sendPairRaw(await mobileSecureFrame.beginPairing(this._pairNonce), socket);
          return;
        }
        const proof = await mobileSecureFrame.pairingProof(this._pairNonce);
        this._sendPairRaw({ t: 'pair.prove', proof }, socket);
        return;
      }
      if (frame.t === 'pair.ready') {
        this._activatePaired(socket);
        return;
      }
      if (frame.t === 'pair.denied') {
        const reason = String(frame.reason || 'Pairing was denied.');
        if (reason === 'device proof was rejected' && this._pairNonce) {
          mobileSecureFrame.clearAuthority();
          this._sendPairRaw(await mobileSecureFrame.beginPairing(this._pairNonce), socket);
          return;
        }
        showToast('error', 'Phone not paired', reason);
      }
    } catch (error) {
      diagError('relay', error, { step: 'device pairing' });
      showToast('error', 'Phone pairing failed', error && error.message ? error.message : 'Try reconnecting.');
    }
  },

  _activatePaired(socket) {
    if (!socket || socket !== this.ws || socket.readyState !== 1 || this._paired) return;
    this._paired = true;
    this.backoff = 1000;
    this.setStatus('online');
    this.send('sessions.list');
    if (state._sessionCreate) sendPendingSessionCreate(true);
    if (state.openId) this.send('session.open', sessionOpenParams(state.openId, true));
    this._flushOutbound();
    if (state.openId && !state.streaming) flushQueue();
    for (const sid of Object.keys(state.queuesBySession || {})) flushQueueFor(sid);
  },

  scheduleReconnect() {
      if (!state.session) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                                                                                
                                                                
        this.setStatus('offline');
        return;
      }
      clearTimeout(this._rt);
                                                                                   
                                                      
      const delay = Math.round(this.backoff * (0.85 + Math.random() * 0.3));
      diagLog('relay', 'reconnect scheduled', { inMs: delay });
      this._rt = setTimeout(() => this.connect(), delay);
      this.backoff = Math.min(this.backoff * 1.7, 20000);
    },

    rotateAuthorization(reason) {
      if (!state.session) return;
      clearTimeout(this._rt);
      this._ticketAttempt = (this._ticketAttempt || 0) + 1;
      const socket = this.ws;
      this.ws = null;
      this.stopPing();
      this._paired = false;
      this._pairNonce = '';
      this.backoff = 1000;
      this.setStatus('connecting');
      diagLog('relay', 'rotating authorization', { reason: reason || 'token refreshed' });
      try { if (socket) socket.close(1000, 'authorization rotation'); } catch {}
      this.connect();
    },
  
                                                                          
                                                                                 
                                                                               
                                                                                
                                                                                   
    resync() {
      if (!state.session) return;
      const now = Date.now();
      if (now - (this._lastResync || 0) < 800) return;
      this._lastResync = now;
      diagLog('relay', 'resync (foreground/network change)', { ws: this.ws ? this.ws.readyState : 'none', online: typeof navigator !== 'undefined' ? navigator.onLine : undefined });
                                                                           
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        this.stopPing();
        clearTimeout(this._rt);
        if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
        this.setStatus('offline');
        return;
      }
      if (!this.ws || this.ws.readyState !== 1) {
        this.backoff = 1000;
        clearTimeout(this._rt);
        this.connect();
        return;
      }
                                                                              
                                         
      this.send('sessions.list');
                                                                             
                                                                               
                                                 
      if (state._sessionCreate) sendPendingSessionCreate(true);
      if (state.openId) this.send('session.open', sessionOpenParams(state.openId, true));
                                                                               
                                                                               
      this.expectPong(4000);
    },
  
    expectPong(timeoutMs = 2500) {
      clearTimeout(this._pongT);
      this._gotPong = false;
      const ws = this.ws;
      this.send('ping');
      this._pongT = setTimeout(() => {
        if (this.ws !== ws) return;
        if (this._gotPong) return;
        diagLog('relay', 'zombie socket (no pong in ' + timeoutMs + 'ms) - forcing reconnect');
        try { if (this.ws) this.ws.close(); } catch {}
        this.backoff = 1000;
        this.connect();
      }, timeoutMs);
    },
  
    startPing() {
      this.stopPing();
                                                                           
                                                                    
      this.pingT = setInterval(() => {
        if (!this.ws || this.ws.readyState !== 1) return;
        this.send('ping');
      }, 20000);
    },
    stopPing() {
      if (this.pingT) clearInterval(this.pingT);
      this.pingT = null;
      clearTimeout(this._pongT);
      this._pongT = null;
    },

                                                                                    
                                                                                    
                                                                                    
                                                          
                                                                                        
                                                                                        
                                                 
                                                                              
                                                                   
  send(t, payload = {}, withId = false) {
    const durable = DURABLE_OUTBOUND_TYPES.has(t);
    const frame = { v: 1, t, ...payload, clientId: this.clientId };
    if ((withId || durable) && !frame.id) {
      frame.id = this.nextRequestId();
      if (!frame.id) return null;
    }
    const encoded = encodeRelayFrame(frame);
    if (!encoded.ok) {
      if (t === 'message.send' && Array.isArray(payload.attachments) && payload.attachments.length) {
        try { showToast('warn', 'Attachment too large', 'Remove an attachment or send a smaller file.'); } catch {}
      }
      if (encoded.error) diagError('send', encoded.error, { t, id: frame.id, note: 'frame serialization failed' });
      else diagLog('send', 'refused: frame oversize (' + Math.round(encoded.bytes / 1024) + 'KB)', { t, id: frame.id });
      return RELAY_SEND_OVERSIZE;
    }

    if (durable && !this._queueOutbound(frame)) return RELAY_QUEUE_FULL;

    if (this.ws && this.ws.readyState === 1) {
      try {
        this._putOnWire(frame, this.ws);
        return frame.id;
      } catch (error) {
        diagError('send', error, { t, id: frame.id, note: 'ws.send threw' });
        if (durable) {
          try { this.scheduleReconnect(); } catch {}
          return frame.id || 'queued';
        }
        return null;
      }
    }

    if (durable) {
      diagLog('send', 'socket not open - retained for reconnect', { t, id: frame.id });
      try { this.scheduleReconnect(); } catch {}
      return frame.id || 'queued';
    }
    return null;
  },

  _queueOutbound(frame) {
    if (!this._outbound) this._outbound = [];
    if (frame && frame.id && this._outbound.some((item) => item.id === frame.id)) return true;
    const encoded = encodeRelayFrame(frame);
    if (!encoded.ok) return false;
    const queuedBytes = this._outbound.reduce((sum, item) => {
      const measured = encodeRelayFrame(item);
      return sum + (measured.ok ? measured.bytes : 0);
    }, 0);
    if (this._outbound.length >= OUTBOUND_MAX_FRAMES || queuedBytes + encoded.bytes > OUTBOUND_MAX_BYTES) {
      diagLog('send', 'outbound queue full', { frames: this._outbound.length, bytes: queuedBytes, t: frame && frame.t });
      try { showToast('error', 'Send queue is full', 'Wait for your desktop to reconnect. Nothing was silently removed.'); } catch {}
      return false;
    }
    this._outbound.push(frame);
    return true;
  },

  _flushOutbound() {
    if (!this._outbound || !this._outbound.length) return;
    if (!this.ws || this.ws.readyState !== 1) return;
    if (!this._paired) return;
    diagLog('send', 'replaying ' + this._outbound.length + ' retained frame(s)');
    for (const frame of [...this._outbound]) {
      const encoded = encodeRelayFrame(frame);
      if (!encoded.ok) {
        this._outbound = this._outbound.filter((item) => item !== frame);
        diagLog('send', 'rejected invalid retained frame', { t: frame && frame.t, id: frame && frame.id, bytes: encoded.bytes });
        try { showToast('error', 'Queued send rejected', 'A retained frame became invalid and was not sent.'); } catch {}
        continue;
      }
      try { this._putOnWire(frame, this.ws); }
      catch { break; }
    }
  },

  _putOnWire(frame, socket) {
    if (!socket || socket.readyState !== 1) return false;
    const relayOwned = frame && [
      'ping', 'deauth', 'logout', 'pair.request', 'pair.prove',
    ].includes(String(frame.t || ''));
    if (relayOwned) {
      socket.send(JSON.stringify(frame));
      return true;
    }
    if (!this._paired) return false;
                                                                               
                                                                               
    const previous = this._secureSendChain || Promise.resolve();
    this._secureSendChain = previous.then(async () => {
      const secured = await mobileSecureFrame.seal(frame);
      if (this.ws !== socket || socket.readyState !== 1) return;
      socket.send(secured);
    }).catch((error) => {
      diagError('relay', error, { step: 'secure frame seal', t: frame && frame.t, id: frame && frame.id });
      if (this.ws === socket) {
        try { socket.close(); } catch {}
      }
    });
    return true;
  },

  ackOutbound(deliveryId) {
    if (!deliveryId || !this._outbound) return;
    const id = String(deliveryId);
    this._outbound = this._outbound.filter((frame) =>
      String(frame && frame.id || '') !== id && String(frame && frame.deliveryId || '') !== id);
  },

  clearOutbound() {
    this._outbound = [];
  },

  setStatus(s) {
    this.status = s;
                                                                            
                                                           
    updatePresenceUI();
  },

  dispatch(f) {
    if (!f || (f.clientId && f.clientId !== this.clientId)) return;
                                                                                  
                                                                                
    try {
      if (f.t) {
        const fr = diag.frames;
        const lastf = fr[fr.length - 1];
        if (lastf && lastf.t === f.t) { lastf.n++; lastf.ts = Date.now(); }
        else { fr.push({ t: f.t, n: 1, ts: Date.now() }); if (fr.length > 12) fr.shift(); }
      }
    } catch {}
    settleDeliveryFrame(f);
    if (f.id && this.pending.has(f.id)) {
      const p = this.pending.get(f.id); this.pending.delete(f.id); p.resolve(f);
    }
    const fn = this.handlers.get(f.t);
    if (fn) fn(f);
  },

  close() {
    this.stopPing();
    clearTimeout(this._rt);
    if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
    this._paired = false;
    this._pairNonce = '';
    this.setStatus('idle');
  },

                                                                                 
                                                                                
                                                                                   
                                                  
  deauth() {
    try { this.send('deauth'); } catch {}
    this.close();
  },
};

const deliveryPending = new Map();
function beginDeliveryWait(id, { ackTypes = [], timeoutMs = DELIVERY_TIMEOUT_MS, onAck, onReject } = {}) {
  if (!id || id === RELAY_SEND_OVERSIZE || id === RELAY_QUEUE_FULL || id === 'queued') return false;
  const key = String(id);
  const previous = deliveryPending.get(key);
  if (previous) clearTimeout(previous.timer);
  const timer = setTimeout(() => {
    const pending = deliveryPending.get(key);
    if (!pending) return;
    deliveryPending.delete(key);
    relay.ackOutbound(key);
    if (typeof pending.onReject === 'function') pending.onReject({ id: key, ok: false, error: 'Desktop acknowledgement timed out.' });
  }, Math.max(1000, timeoutMs));
  deliveryPending.set(key, { ackTypes: new Set(ackTypes), onAck, onReject, timer });
  return true;
}
function settleDeliveryFrame(frame) {
  const key = frame && frame.id != null ? String(frame.id) : '';
  if (!key) return false;
  const pending = deliveryPending.get(key);
  if (!pending) {
    if (frame.t === 'send.ack') relay.ackOutbound(frame.deliveryId || key);
    else if (frame.t === 'delivery.ack') relay.ackOutbound(frame.complete === true ? (frame.deliveryId || key) : key);
    return false;
  }
  if (pending.ackTypes.size && !pending.ackTypes.has(frame.t) && frame.t !== 'delivery.ack') return false;
  deliveryPending.delete(key);
  clearTimeout(pending.timer);
  const ok = frame.ok !== false && frame.accepted !== false;
  if (ok) {
    relay.ackOutbound(frame.deliveryId || key);
    if (typeof pending.onAck === 'function') pending.onAck(frame);
  } else {
    relay.ackOutbound(frame.deliveryId || key);
    if (typeof pending.onReject === 'function') pending.onReject(frame);
  }
  return true;
}
function clearDeliveryWaits(reason = 'Signed out') {
  for (const [id, pending] of deliveryPending) {
    clearTimeout(pending.timer);
    if (typeof pending.onReject === 'function') pending.onReject({ id, ok: false, error: reason });
  }
  deliveryPending.clear();
}
relay.on('delivery.ack', (frame) => {
  markDesktopAlive();
  if (frame && frame.ok === false) showToast('error', 'Action rejected', frame.error || 'The desktop rejected the action.');
});

                                                                            
                                                                
                                                                  
                                                                      
                                                                                  
                                                                           
                                                                                
                                                               
function shouldApplyLiveFrame(currentStreaming, currentTurnId, frame) {
  if (!frame || frame.streaming == null) return true;
                                                                              
                                                                                
                                                                         
                                                                               
                                                                              
                                                                   
  if (frame.streaming === false && frame.hbAt != null) return false;
  const turnId = frame.turnId != null ? frame.turnId : null;
  if (frame.streaming === true) {
    if (turnId == null) return !!currentStreaming;
    return !isFinalizedTurn(turnId);
  }
  if (currentStreaming && currentTurnId != null) {
    return turnId != null && turnId === currentTurnId;
  }
                                                                                   
                                                                                    
  if (currentStreaming && turnId != null && isFinalizedTurn(turnId)) return false;
  return true;
}

                                                                                 
                                                                                 
                                                                                   
                                                                                 
                                                                                    
                                                                                    
                                                                              
                                                                                  
                                                                              
const LIVE_SNAPSHOT_TRUST_MS = 12_000;
function mergeSessionListLiveState(prev, next, now) {
  if (!prev || !next) return next;
  const out = { ...next };
  if (prev._liveAt != null) out._liveAt = prev._liveAt;                            
  if (next.streaming !== false || !prev.streaming) return out;
  const prevTurn = prev.turnId != null ? prev.turnId : null;
  if (prevTurn != null && isFinalizedTurn(prevTurn)) return out;                     
  const heard = prev._liveAt != null ? prev._liveAt : 0;
  if (now - heard >= LIVE_SNAPSHOT_TRUST_MS) return out;                                
  out.streaming = true;                                                               
  if (prevTurn != null) out.turnId = prevTurn;
  if (prev.assistantId != null && out.assistantId == null) out.assistantId = prev.assistantId;
  if (prev.thinkingStartedAt != null && out.thinkingStartedAt == null) out.thinkingStartedAt = prev.thinkingStartedAt;
  return out;
}

                                                                                 
                                                                                
                                                                                  
function applySessionLiveMeta(target, frame, accepted) {
  if (!target || !frame || frame.streaming == null || !accepted) return false;
  const turnId = frame.turnId != null ? frame.turnId : null;
  if (frame.streaming === true) {
    target._liveAt = Date.now();                                                           
    const changedTurn = turnId != null && target.turnId !== turnId;
    const changedAssistant = frame.assistantId != null && target.assistantId !== frame.assistantId;
    target.streaming = true;
    if (turnId != null) target.turnId = turnId;
    if (frame.assistantId != null) target.assistantId = frame.assistantId;
    if (changedTurn || changedAssistant) target.thinkingStartedAt = null;
    const startedAt = Number(frame.thinkingStartedAt);
    if (Number.isFinite(startedAt) && startedAt > 0 &&
        (target.thinkingStartedAt == null || startedAt < target.thinkingStartedAt)) {
      target.thinkingStartedAt = startedAt;
    }
  } else {
    target.streaming = false;
    target.lastTurnId = turnId != null ? turnId : (target.turnId != null ? target.turnId : target.lastTurnId);
    target.turnId = null;
    target.assistantId = null;
    target.thinkingStartedAt = null;
  }
  return true;
}

                          
relay.on('presence', (f) => {
  if (typeof f.desktop === 'string') {
    if (f.desktop !== state.desktop) diagLog('presence', 'desktop ' + f.desktop);
    state.desktop = f.desktop; state.deviceName = f.device || state.deviceName;
  }
  updatePresenceUI();
});
                                                                                  
                                                                                   
                                                                                 
                                                                              
relay.on('deauth', (f) => {
  const reason = f && f.reason;
  diagLog('auth', 'relay deauth', { reason: reason || 'token expired' });
  if (relayTokenRefreshRequired(reason)) {
    relay._forceRefresh = true;
    relay.rotateAuthorization('token expired');
  } else if (reason) {
    void doLogout({ skipRelayDeauth: true });
  }
});
relay.on('ready', (f) => {
  diagLog('relay', 'ready (desktop handshake)', { desktopVersion: f && f.version != null ? String(f.version) : undefined });
  state.deviceName = f.device || state.deviceName;
                                                                              
                                                                                   
                                                                 
  if (f.version != null) {
    state.appVersion = String(f.version);
    const verEl = state._drawer && state._drawer.querySelector('.drawer-ver');
    if (verEl) verEl.textContent = 'v' + state.appVersion;
  }
  markDesktopAlive();
});
relay.on('capabilities', (f) => {
  markDesktopAlive();
  if (Array.isArray(f.models) && f.models.length) {
    state.models = f.models.map((m) => ({
      id: m.id, label: m.label || shortModel(m.id),
                                                                                  
                                                                                    
      provider: normProvider(m.provider, m.id),
      contextWindow: Number(m.contextWindow) || undefined,
    }));
  }
  if (f.efforts && typeof f.efforts === 'object') {
    if (Array.isArray(f.efforts.claude) && f.efforts.claude.length) state.efforts.claude = f.efforts.claude;
    if (Array.isArray(f.efforts.codex) && f.efforts.codex.length) state.efforts.codex = f.efforts.codex;
    if (Array.isArray(f.efforts.xai) && f.efforts.xai.length) state.efforts.xai = f.efforts.xai;
    if (Array.isArray(f.efforts.kimi) && f.efforts.kimi.length) state.efforts.kimi = f.efforts.kimi;
  }
  if (f.defaultModel && modelById(f.defaultModel)) state.defaultModel = f.defaultModel;
  else if (state.models[0]) state.defaultModel = state.models[0].id;
                                                                              
                                                                                
  state.attachmentChunking = !!f.attachmentChunking;
                                                                               
                                                                                 
                                           
  state.historyChunking = !!f.historyChunking;
  state.historyMessageFragmenting = !!f.historyMessageFragmenting;
                                                                                
                                                                                    
                                                                                  
                                                                       
  const wasReady = state.grokReady;
  state.grokReady = !!f.grokReady;
  state.grokMedia = !!f.grokMedia;
                                                                             
  if (state.grokOpen && state.grokReady !== wasReady) renderGrokPanelBody();
                                                                                               
  const minPhone = Number(f.minPhoneBuild);
  state.proto.phoneOutdated = Number.isFinite(minPhone) && minPhone > LOCAL_PHONE_BUILD;
  const proto = Number(f.protocolVersion);
  state.proto.desktopOutdated = !Number.isFinite(proto) || proto < PORTAL_PROTOCOL_MIN;
  if (f.desktopVersion) state.appVersion = String(f.desktopVersion);
  renderProtoBanner();
                                                                                  
                                                                                 
  adoptBootId(f.bootId);
});
                                                                              
                                                                            
                                                                                 
                                                                                
                                                                                 
                                                                                
                                                                           
                                                                
function adoptBootId(bootId) {
  if (bootId == null || bootId === '') return;
  const next = String(bootId);
  let prev = state.desktopBootId;
  if (prev == null) { try { prev = localStorage.getItem(BOOT_ID_LS_KEY); } catch { prev = null; } }
  state.desktopBootId = next;
  try { localStorage.setItem(BOOT_ID_LS_KEY, next); } catch {}
  if (!prev || prev === next) return;
  state._lastDeltaSequence = {};
                                                                                
                                                                                 
                                                                                    
  if (state.activeTurnId != null) {
    markTurnFinalized(state.activeTurnId);
    state.activeTurnId = null;
  }
  if (state.openId) {
                                                                                  
                                                                                   
                                                                
    delete state.histComplete[state.openId];
    relay.send('session.open', sessionOpenParams(state.openId, true));
  }
}

function noteMobileReplaySequence(frame) {
  const sid = frame && frame.sessionId;
  const sequence = Number(frame && (frame.replaySequence != null ? frame.replaySequence : frame.replayFence));
  if (!sid || !Number.isSafeInteger(sequence) || sequence < 0) return;
  if (sequence > (state._lastDeltaSequence[sid] || 0)) state._lastDeltaSequence[sid] = sequence;
}
                                                                                   
                                                                                  
                                                                                 
let _protoUpdatedTimer = 0;
function renderProtoBanner() {
  let host = document.getElementById('proto-banner');
  const p = state.proto;
  const wantBanner = p.phoneOutdated || p.updating || p.updatedTo || p.desktopOutdated;
  if (!wantBanner) { if (host) host.remove(); return; }
  if (!host) {
    host = document.createElement('div');
    host.id = 'proto-banner';
    document.body.appendChild(host);
  }
  host.textContent = '';
  if (p.phoneOutdated) {
    const b = el('button', { class: 'proto-strip refresh', onclick: () => { try { haptic(); } catch {} location.reload(); } },
      el('span', { class: 'proto-dot' }),
      'Refresh to reconnect (app updated)');
    host.appendChild(b);
  } else if (p.updating) {
    host.appendChild(el('div', { class: 'proto-chip pending' }, el('span', { class: 'proto-spin' }), 'Desktop updating…'));
  } else if (p.updatedTo) {
    host.appendChild(el('div', { class: 'proto-chip ok' }, '✓ Updated to ' + p.updatedTo));
  } else if (p.desktopOutdated) {
    host.appendChild(el('div', { class: 'proto-chip subtle' }, 'Desktop update required'));
  }
}
relay.on('usage.windows', (f) => {
  markDesktopAlive();
  if (Array.isArray(f.windows)) {
    state.usageWindows = f.windows.filter((w) => w);
    if (state._usageSheetOpen) renderUsageWindowsInto(state._usageSheetOpen);
  }
});
relay.on('usage.accounts', (f) => {
  markDesktopAlive();
  const rows = Array.isArray(f.accounts) ? f.accounts : (Array.isArray(f.results) ? f.results : []);
  state.usageAccounts = rows.filter((row) => row && (row.id || row.accountId || row.provider));
  if (Array.isArray(f.windows)) state.usageWindows = f.windows.filter(Boolean);
  if (state._usageSheetOpen) renderUsageWindowsInto(state._usageSheetOpen);
});
relay.on('accounts.state', (f) => {
  markDesktopAlive();
  state.accountsSupported = f.supported !== false;
  state.accounts = Array.isArray(f.accounts) ? f.accounts : [];
  state._switchingAccount = null;
                                                             
  if (state._accountsSheetOpen) refreshDrawerAccounts();
});
                                                                                 
                                                                                 
                                                                                
                                                
relay.on('providers.state', (f) => {
  markDesktopAlive();
  state.providers = Array.isArray(f.providers) ? f.providers.filter((p) => p && p.id) : [];
  state._providerBusy = null;
  clearTimeout(state._providerBusyTimer);
                                                                                         
  state.providers.forEach((p) => {
    if (p.signedIn) {
      delete state._providerAuth[p.id];
      delete state._providerDevice[p.id];
    }
  });
  if (state._accountsSheetOpen) refreshDrawerAccounts();
});
                                                                                
                                                                            
                                                                             
                                                                    
relay.on('provider.signin.result', (f) => {
  markDesktopAlive();
  state._providerBusy = null;
  clearTimeout(state._providerBusyTimer);
  const label = providerLabel(f.provider);
  const pid = f.provider ? String(f.provider) : '';
  if (!f.ok) {
    if (pid) {
      delete state._providerDevice[pid];
      delete state._providerAuth[pid];
    }
    showToast('error', label + ' sign-in failed', f.error || 'The desktop could not start the sign-in.');
  } else {
    const userCode = typeof f.userCode === 'string' && f.userCode.trim() ? f.userCode.trim() : '';
    const verificationUrl = (typeof f.verificationUrl === 'string' && f.verificationUrl)
      || (typeof f.authUrl === 'string' && f.authUrl)
      || '';
                                                                                      
    if (pid && (userCode || (f.status === 'pending' && verificationUrl))) {
      state._providerDevice[pid] = {
        userCode: userCode || (state._providerDevice[pid] && state._providerDevice[pid].userCode) || '',
        verificationUrl: verificationUrl || '',
        status: f.status === 'complete' ? 'complete' : (f.status === 'error' ? 'error' : 'pending'),
        message: typeof f.note === 'string' ? f.note : '',
        phase: 'waiting',
      };
      if (verificationUrl) state._providerAuth[pid] = verificationUrl;
      showToast('info', label + ' sign-in',
        userCode
          ? ('Code ' + userCode + ' - open the sign-in page and enter it, or tap the link below.')
          : (f.note || 'Finish sign-in in the browser, then this card will update.'));
    } else {
      if (verificationUrl && pid) state._providerAuth[pid] = verificationUrl;
      showToast(verificationUrl ? 'info' : 'success', label + ' sign-in',
        f.note || (verificationUrl ? 'Tap "Open sign-in page" in Accounts to finish.' : 'Sign-in opened on your desktop.'));
    }
  }
  if (state._accountsSheetOpen) refreshDrawerAccounts();
});
                                                                                     
                                                                        
relay.on('account.oauth.progress', (f) => {
  markDesktopAlive();
  const pid = f && f.provider ? String(f.provider) : '';
  if (!pid) return;
                                                            
  const id = (pid === 'grok') ? 'xai' : pid;
  const prev = state._providerDevice[id] || {};
  const status = f.status === 'complete' ? 'complete'
    : f.status === 'error' ? 'error'
    : 'pending';
  const userCode = (typeof f.userCode === 'string' && f.userCode.trim())
    ? f.userCode.trim()
    : (prev.userCode || '');
  const verificationUrl = (typeof f.verificationUrl === 'string' && f.verificationUrl)
    ? f.verificationUrl
    : (prev.verificationUrl || state._providerAuth[id] || '');
  if (status === 'complete') {
    delete state._providerDevice[id];
    delete state._providerAuth[id];
    state._providerBusy = null;
    clearTimeout(state._providerBusyTimer);
    showToast('success', providerLabel(id) + ' signed in',
      (typeof f.message === 'string' && f.message) || 'Account connected.');
                                                                             
    if (state._accountsSheetOpen) refreshDrawerAccounts();
    return;
  }
  if (status === 'error') {
    state._providerDevice[id] = {
      userCode,
      verificationUrl,
      status: 'error',
      message: (typeof f.message === 'string' && f.message) || 'Sign-in failed or expired.',
      phase: f.phase || 'error',
    };
    state._providerBusy = null;
    clearTimeout(state._providerBusyTimer);
    showToast('error', providerLabel(id) + ' sign-in',
      state._providerDevice[id].message);
    if (state._accountsSheetOpen) refreshDrawerAccounts();
    return;
  }
                                            
  state._providerDevice[id] = {
    userCode,
    verificationUrl,
    status: 'pending',
    message: (typeof f.message === 'string' && f.message) || prev.message || 'Waiting for you to finish…',
    phase: f.phase || prev.phase || 'waiting',
  };
  if (verificationUrl) state._providerAuth[id] = verificationUrl;
  if (state._accountsSheetOpen) refreshDrawerAccounts();
});
relay.on('account.switch.result', (f) => {
  markDesktopAlive();
  state._switchingAccount = null;
  if (!f.ok) {
    showToast('error', 'Could not switch account', f.error || 'The desktop refused the switch.');
    if (state._accountsSheetOpen) refreshDrawerAccounts();
    return;
  }
                                                                   
  clearPendingSessionCreate();
                                                                                        
                                                                                     
                                                                                         
                                                                                      
                                                                                           
  const reopenId = state.openId;
  state.openId = null;
  replaceMessages([]);
  state.sessions = [];
  state.histComplete = {};
  state._histChunks = {};
  state._pendingWhole = null;
  state.todos = [];
  state.ask = null;
  state.rateLimit = null;                                                                
  state.agents = {};
  state.agentOrder = [];
  state.streaming = false;
  setComposerStreaming(false);
  clearTimeout(state._histLoadTimer);
  closeSheet();
  showChats();
  relay.send('accounts.list');
  relay.send('sessions.list');
  relay.send('usage.windows.get');
  if (reopenId) {
    state._reopenAfterSwitch = reopenId;
    showToast('success', 'Account switched', 'Reopening your session on the new account…');
  }
});
                                                                                 
                                                                                   
                                                                                  
relay.on('send.ack', (f) => {
  diagLog('send', 'ack', { id: f && f.id, sessionId: f && f.sessionId, mode: f && f.mode });
  markDesktopAlive();
                                                                               
                                                                                
                                               
  if (f && f.mode === 'stopAfterTool') {
    if (f.sessionId === state.openId && state.streaming) {
      state._stopAfterPending = true;
      setComposerStreaming(true);
    }
    return;
  }
  relay.ackOutbound(f && (f.deliveryId || f.id));
  finishComposerAckWait(f && f.id);
  resolveChipAck(f && f.id);                                                                        
  const s = state.sessions.find((x) => x.id === f.sessionId);
  const ackTurnId = f.turnId != null ? f.turnId : f.liveRequestId;
  if (s) {
    if (ackTurnId != null) {
      applySessionLiveMeta(s, { streaming: true, turnId: ackTurnId }, !isFinalizedTurn(ackTurnId));
    } else if (f.mode !== 'steer') {
                                                                                  
                                                                                 
      s.streaming = true;
    }
  }
  if (f.sessionId === state.openId) {
    if (ackTurnId != null && !isFinalizedTurn(ackTurnId)) state.activeTurnId = ackTurnId;
    if (f.mode !== 'steer' || (ackTurnId != null && !isFinalizedTurn(ackTurnId))) {
      state.streaming = true; setComposerStreaming(true);
    }
    if (typeof closeStaleStopSheet === 'function') closeStaleStopSheet();
  }
  requestDeckRender();
});
relay.on('sessions.list.result', (f) => {
  markDesktopAlive();                                                            
  state.sessions = (f.sessions || [])
    .map((s) => {
      const fastTruth = normalizedFastFlags(s.model, s.fast, s.fastMode);
      const liveWorkers = filterSettledWorkers(s.id, s.workers);
      const previous = state.sessions.find((item) => item && String(item.id) === String(s.id));
      const remoteWorkerCount = Math.max(0, Number(s.workersActive) || 0);
      const countOnlyWorkers = previous && hasSettledWorkerForSession(s.id)
        ? Math.min(Math.max(0, Number(previous.workersActive) || 0), remoteWorkerCount)
        : remoteWorkerCount;
      return mergeSessionListLiveState(previous, {
        ...s,
        effort: canonicalEffort(s.effort) || s.effort,
        fast: fastTruth.fast,
        fastMode: fastTruth.fastMode,
        ...(Array.isArray(liveWorkers)
          ? { workers: liveWorkers, workersActive: liveWorkers.length }
          : { workersActive: countOnlyWorkers }),
      }, Date.now());
    })
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  baselineSeen(state.sessions);                                                          
  if (state.openId) markSeen(state.openId);                                          
                                                                                     
                                                                                       
                                                 
  if (state._reopenAfterSwitch) {
    const rid = state._reopenAfterSwitch; state._reopenAfterSwitch = null;
    if (state.sessions.some((s) => s.id === rid)) { closeSheet(); openChat(rid); return; }
  }
                                                                               
                                                                          
  if (state.openId) {
    const om = state.sessions.find((s) => s.id === state.openId);
    if (om) reconcileWorkersRoster(om.id, om.workers);
                                                                                   
                                                                                    
    if (state.screen === 'chat') updateChatHeaderChips();
  }
  requestDeckRender();
});
relay.on('session.created', (f) => {
  const pending = state._sessionCreate;
  const createId = typeof f.createId === 'string' ? f.createId : '';
  const frameId = f.id == null ? '' : String(f.id);
  const pendingFrameId = pending && pending.frameId != null ? String(pending.frameId) : '';
  const legacyPendingReply = !createId && !!pending && !!frameId && frameId === pendingFrameId;

                                                                              
                                                                          
                                                                              
                                                                               
  if (createId) {
    if (!pending || createId !== pending.createId) return;
  } else if (pending && !legacyPendingReply) {
    return;
  }

  if (!createId && !legacyPendingReply) {
    if (f.ok === false || !f.sessionId) {
      showToast('error', 'Could not open app', f.error || 'Desktop did not return a session.');
      return;
    }
    closeSheet();
    openChat(f.sessionId);
    relay.send('sessions.list');
    return;
  }

  clearTimeout(pending.timer);
  pending.timer = null;
  if (f.ok === false || !f.sessionId) {
    restoreSessionCreateButton(pending);
    if (f.retryable === true) {
      pending.frameId = null;
      showToast('warn', 'Still waiting for desktop', f.error || 'Tap Start chat to safely retry the same request.');
      return;
    }
    clearPendingSessionCreate();
    showToast('error', 'Could not start chat', f.error || 'Desktop did not return a session. Try again.');
    return;
  }

                                                                               
                                                                              
  const shouldOpen = !!(pending.button && pending.button.isConnected && state.openId === pending.originOpenId);
  clearPendingSessionCreate();
  relay.send('sessions.list');
  if (shouldOpen) {
    closeSheet();
    openChat(f.sessionId);
  } else {
    showToast('success', 'Chat started', 'It is ready in your sessions.');
  }
});
relay.on('worker.action.result', (f) => {
  applyWorkerActionResult(workerSettlementRuntime(), f);
});
relay.on('session.updated', (f) => {
  noteMobileReplaySequence(f);
  markDesktopAlive();
                                                                                   
                                                                                   
                                                                           
  if (f.hbAt != null && (f.sessionId === state.openId || f.sessionId == null)) {
    state._hbAt = f.hbAt; state._hbRecv = Date.now();
    if (state.screen === 'chat') { const age = $('#agents-age'); if (age) age.textContent = livenessLabel(); ensureLivenessTicker(); }
  }
  const s = state.sessions.find((x) => x.id === f.sessionId);
                                                                              
                                                                               
                                                                            
  if (!s) { relay.send('sessions.list'); return; }
                                                                                 
                                                                                 
  settleLegacySessionFieldUpdate(f);
                                                                                
                                                                               
  const sessionLiveAccepted = f.streaming == null || shouldApplyLiveFrame(!!(s && s.streaming), s && s.turnId, f);
  const openLiveAccepted = f.streaming == null || shouldApplyLiveFrame(state.streaming, state.activeTurnId, f);
  if (s) {
    if (f.title != null) s.title = f.title;
                                                                                  
                                                                      
    if (f.workspaceDir != null) s.workspaceDir = f.workspaceDir;
    if (f.streaming != null) applySessionLiveMeta(s, f, sessionLiveAccepted);
    else if (s.streaming && f.thinkingStartedAt != null) {
      const startedAt = Number(f.thinkingStartedAt);
      if (Number.isFinite(startedAt) && startedAt > 0 && (s.thinkingStartedAt == null || startedAt < s.thinkingStartedAt)) {
        s.thinkingStartedAt = startedAt;
      }
    }
                                                                                  
                                                                                    
                                                                                       
    if (f.streaming === false && sessionLiveAccepted) {
      if (f.turnId != null) markTurnFinalized(f.turnId);
      flushQueueFor(f.sessionId);
    }
    if (Array.isArray(f.workers)) {
                                                                                 
                                                                                  
      const liveWorkers = reconcileWorkersRoster(f.sessionId, f.workers);
      s.workers = liveWorkers;
      s.workersActive = liveWorkers.length;
    } else if (f.workersActive != null) {
      const nextCount = Math.max(0, Number(f.workersActive) || 0);
      s.workersActive = hasSettledWorkerForSession(f.sessionId)
        ? Math.min(Math.max(0, Number(s.workersActive) || 0), nextCount)
        : nextCount;                                                                                
    }
    if (f.lastMessagePreview != null) s.lastMessagePreview = f.lastMessagePreview;
    if (f.updatedAt != null) s.updatedAt = f.updatedAt;
    const priorProvider = f.model != null ? providerOf(s.model) : null;
    if (f.model != null) s.model = f.model;
    if (f.effort != null) s.effort = canonicalEffort(f.effort);
    if (f.fast != null) s.fast = f.fast;
    if (f.fastMode != null) s.fastMode = f.fastMode;
    else if (f.model != null && priorProvider !== providerOf(s.model)) s.fastMode = false;
    if (f.model != null || f.fast != null || f.fastMode != null) {
      const fastTruth = normalizedFastFlags(s.model, s.fast, s.fastMode);
      s.fast = fastTruth.fast;
      s.fastMode = fastTruth.fastMode;
    }
    if (f.contextUsed != null) s.contextUsed = f.contextUsed;
                                                                                 
                                                                                  
                                                                          
    if (f.contextEntry != null) s.contextEntry = f.contextEntry;
    if (f.contextWindow != null) s.contextWindow = f.contextWindow;
    state.sessions.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    requestDeckRender();
  }
                                                   
  if (f.sessionId === state.openId) {
    const priorOpenProvider = f.model != null ? providerOf(state.openModel) : null;
    if (f.model != null) state.openModel = f.model;
    if (f.effort != null) state.openEffort = canonicalEffort(f.effort);
    if (f.fast != null) state.openFast = !!f.fast;
    if (f.fastMode != null) state.openFastMode = !!f.fastMode;
    else if (f.model != null && priorOpenProvider !== providerOf(state.openModel)) state.openFastMode = false;
    if (f.model != null || f.fast != null || f.fastMode != null) {
      const fastTruth = normalizedFastFlags(state.openModel, state.openFast, state.openFastMode);
      state.openFast = fastTruth.fast;
      state.openFastMode = fastTruth.fastMode;
    }
    if ((f.model != null || f.effort != null || f.fast != null || f.fastMode != null || f.workspaceDir != null) && state.screen === 'chat') updateChatHeaderChips();
                                                                                   
                                                                              
    if (f.workersActive != null && state.screen === 'chat') refreshAgentsBadge();
                                                                              
                                                                                
                                                                                
                                                          
    if (f.streaming != null && openLiveAccepted) {
          state._metaStreamTs = Date.now();
          if (f.streaming) {
                                                                                      
            if (f.turnId != null) state.activeTurnId = f.turnId;
            state.streaming = true;
                                                                                   
                                                                                   
            applySessionThinkingStart(f.thinkingStartedAt);
          } else {
                                                                                     
                                                                                     
            if (f.turnId != null) markTurnFinalized(f.turnId);
            state.activeTurnId = null;
            state.streaming = false;
                                                                                         
                                                                                          
                                                                                         
                                                                                                
                                                                                              
                                                                                 
            for (let k = state.messages.length - 1; k >= 0; k--) {
              const cm = state.messages[k];
              if (!cm || cm.role !== 'assistant') continue;
              if (!cm._closed) { cm._closed = true; freezeThinkTime(cm); markCallsDone(cm); }
              break;                               
            }
            cacheOpenMessages();                                                           
          }
          if (typeof closeStaleStopSheet === 'function') closeStaleStopSheet();
          setComposerStreaming(state.streaming);
                                                                                   
                                                                                        
          clearStuckWatchdog();
                                                                                     
                                                                                        
          if (!state.streaming) flushQueue();
        } else if (f.streaming == null && f.thinkingStartedAt != null) {
                                                                                       
                                                                                  
          applySessionThinkingStart(f.thinkingStartedAt);
        }
      }
    });
// One slice of a chunked full-history delivery                                    
                                                                              
                                                                               
function reassembleHistoryMessageFragments(records) {
  const groups = new Map();
  const ordered = [];
  for (const record of records) {
    const fragment = record && record.__apexHistoryFragment;
    if (!fragment) { ordered.push(record); continue; }
    const key = typeof fragment.key === 'string' ? fragment.key : '';
    const index = Number(fragment.index);
    const total = Number(fragment.total);
    const data = typeof fragment.data === 'string' ? fragment.data : '';
    if (!key || !Number.isInteger(index) || !Number.isInteger(total) || total <= 0 || total > 64 || index < 0 || index >= total || data.length > 450 * 1024) {
      ordered.push({ id: 'history-fragment-invalid', role: 'assistant', content: '[A history message could not be reassembled safely.]', ts: Date.now(), error: 'invalid history fragment' });
      continue;
    }
    let group = groups.get(key);
    if (!group) {
      group = { total, parts: new Array(total), encodedBytes: 0 };
      groups.set(key, group);
      ordered.push({ __apexHistoryFragmentSlot: key });
    }
    if (group.total !== total || group.parts[index] !== undefined) continue;
    group.parts[index] = data;
    group.encodedBytes += data.length;
  }
  return ordered.flatMap((record) => {
    const key = record && record.__apexHistoryFragmentSlot;
    if (!key) return [record];
    const group = groups.get(key);
    if (!group || group.encodedBytes > 32 * 1024 * 1024 || group.parts.some((part) => typeof part !== 'string')) {
      return [{ id: `history-fragment-missing-${key}`, role: 'assistant', content: '[A history message is incomplete; reopen this chat to request it again.]', ts: Date.now(), error: 'incomplete history fragment' }];
    }
    try {
      const binary = atob(group.parts.join(''));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const parsed = JSON.parse(new TextDecoder().decode(bytes));
      return parsed && typeof parsed === 'object' ? [parsed] : [];
    } catch {
      return [{ id: `history-fragment-decode-${key}`, role: 'assistant', content: '[A history message could not be decoded; reopen this chat to retry.]', ts: Date.now(), error: 'history fragment decode failed' }];
    }
  });
}

function markPendingWholeSuperseded(sessionId) {
  const pending = state._pendingWhole;
  if (pending && pending.frame && pending.frame.sessionId === sessionId) pending.superseded = true;
}

function historyFrameAfterLiveReplay(pending, messages) {
  if (pending.superseded) return undefined;
  const frame = {
    ...pending.frame,
    messages,
    histId: undefined,
    histChunks: undefined,
  };
  return frame;
}

relay.on('history.chunk', (f) => {
  markDesktopAlive();
  const histId = f && f.histId;
  const total = Number(f && f.total);
  const idx = Number(f && (f.idx != null ? f.idx : f.index));                               
  const MAX_HIST_CHUNKS = 24;
  const MAX_HIST_CHUNK_MESSAGES = 250;
  if (!histId || !Number.isInteger(total) || total <= 0 || !Number.isInteger(idx) || idx < 0 || idx >= total) return;
  if (total > MAX_HIST_CHUNKS || (Array.isArray(f.messages) && f.messages.length > MAX_HIST_CHUNK_MESSAGES)) return;
  let buf = state._histChunks[histId];
  if (!buf) { buf = { total, parts: new Array(total), sid: f.sessionId, at: Date.now(), retries: 0 }; state._histChunks[histId] = buf; }
  if (buf.total !== total) { clearTimeout(buf.gapTimer); delete state._histChunks[histId]; return; }
  if (Array.isArray(f.messages) && buf.parts[idx] === undefined) buf.parts[idx] = f.messages;
  buf.at = Date.now();
                                                                                         
                                                                                          
                                                                                               
  const pending = state._pendingWhole;
  if (pending && pending.histId === histId && buf.parts.filter((p) => p !== undefined).length === buf.total) {
    const whole = reassembleHistoryMessageFragments([].concat(...buf.parts));
    clearTimeout(buf.gapTimer);
    delete state._histChunks[histId];
    state._pendingWhole = null;
    try {
      const completedFrame = historyFrameAfterLiveReplay(pending, whole);
      if (completedFrame) applySessionHistory(completedFrame);
    } catch (e) {}
  } else {
                                                                                 
                                                                                 
    scheduleChunkGapCheck(buf, 'history.chunk.missing', { histId }, () => state._histChunks[histId] === buf);
  }
  const now = Date.now();
  for (const id of Object.keys(state._histChunks)) {
    const b = state._histChunks[id];
    if (b && now - (b.at || 0) > 120000) { delete state._histChunks[id]; if (state._pendingWhole && state._pendingWhole.histId === id) state._pendingWhole = null; }
  }
                                                                                
  const ids = Object.keys(state._histChunks);
  if (ids.length > 6) { const drop = ids[0]; delete state._histChunks[drop]; if (state._pendingWhole && state._pendingWhole.histId === drop) state._pendingWhole = null; }
});

                                                                  
                                                                                  
                                                                                 
                                                                                   
                                                                                    
                                                                                     
const MEDIA_CHUNK_TTL = 120000;                                                    
const MEDIA_CHUNK_MAX_TOTAL = 128;
const MEDIA_CHUNK_MAX_SLICE = 768 * 1024;
                                                                            
                                                                                 
                                                                                 
                                                                         
const _fnvEnc = new TextEncoder();
function fnv1a32(str) {
  const bytes = _fnvEnc.encode(str);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
                                                                                 
                                                                                  
                                                                                 
                                                                            
                                                                      
const CHUNK_GAP_WAIT_MS = 1500;
const CHUNK_GAP_RETRIES = 3;
function scheduleChunkGapCheck(buf, missingType, idFields, stillLive) {
  clearTimeout(buf.gapTimer);
  if (buf.parts.filter((p) => p !== undefined).length >= buf.total) return;             
  buf.gapTimer = setTimeout(() => {
    if (!stillLive()) return;                                                            
    const missing = [];
    for (let i = 0; i < buf.total; i++) if (buf.parts[i] === undefined) missing.push(i);
    if (!missing.length || (buf.retries || 0) >= CHUNK_GAP_RETRIES) return;
    buf.retries = (buf.retries || 0) + 1;
    relay.send(missingType, { ...idFields, indices: missing });
                                                                               
                                      
    scheduleChunkGapCheck(buf, missingType, idFields, stillLive);
  }, CHUNK_GAP_WAIT_MS);
}
relay.on('media.chunk', (f) => {
  markDesktopAlive();
                                                                                   
  const mediaId = (f && (f.mediaId || f.uploadId)) || '';
  const total = Number(f && f.total);
  const idx = Number(f && (f.idx != null ? f.idx : f.index));
  if (!mediaId || !Number.isInteger(total) || total <= 0 || !Number.isInteger(idx) || idx < 0 || idx >= total) return;
  if (total > MEDIA_CHUNK_MAX_TOTAL || (typeof f.slice === 'string' && f.slice.length > MEDIA_CHUNK_MAX_SLICE)) return;
  let buf = state._mediaChunks.get(mediaId);
  if (!buf) { buf = { total, parts: new Array(total), at: Date.now(), retries: 0 }; state._mediaChunks.set(mediaId, buf); }
  if (buf.total !== total) { clearTimeout(buf.gapTimer); state._mediaChunks.delete(mediaId); return; }
  if (typeof f.slice === 'string' && buf.parts[idx] === undefined) {
                                                                              
                                                                             
    const ok = f.checksumAlg !== 'fnv1a32' || typeof f.checksum !== 'string' || fnv1a32(f.slice) === f.checksum.toLowerCase();
    if (ok) buf.parts[idx] = f.slice;                                                        
  }
  buf.at = Date.now();
  scheduleChunkGapCheck(buf, 'media.chunk.missing', { mediaId }, () => state._mediaChunks.get(mediaId) === buf);
  pruneMediaChunks();
});
function pruneMediaChunks() {
  const now = Date.now();
  for (const [id, buf] of state._mediaChunks) {
    if (now - (buf.at || 0) > MEDIA_CHUNK_TTL) state._mediaChunks.delete(id);
  }
                                                                  
  while (state._mediaChunks.size > 8) state._mediaChunks.delete(state._mediaChunks.keys().next().value);
}
setInterval(pruneMediaChunks, 30000);
                                                                               
                                                                                   
                                                                                     
function resolveMediaItem(item) {
  if (!item || typeof item !== 'object') return '';
  if (typeof item.dataUrl === 'string' && item.dataUrl) return item.dataUrl;
                                                                                  
  const uploadId = item.mediaId || item.uploadId;
  const want = Number(item.chunks);
  if (!uploadId || !Number.isInteger(want) || want <= 0) return '';
  const buf = state._mediaChunks.get(uploadId);
  if (!buf) return '';
  if (buf.total !== want) { clearTimeout(buf.gapTimer); state._mediaChunks.delete(uploadId); return ''; }
  if (buf.parts.filter((p) => p !== undefined).length !== want) return '';
  const dataUrl = buf.parts.join('');
  clearTimeout(buf.gapTimer);
  state._mediaChunks.delete(uploadId);
  item.dataUrl = dataUrl;                                                        
  return dataUrl;
}
function applySessionHistory(f) {
  markDesktopAlive();
  if (f.sessionId !== state.openId) return;
  const incomingRevision = Number(f.historyRevision != null ? f.historyRevision : f.revision);
  const currentRevision = Number(state.historyRevision[f.sessionId] || 0);
  if (Number.isFinite(incomingRevision) && incomingRevision < currentRevision) return;
  markSeen(f.sessionId);                                                               
                                                                                
                                                                                  
                                                                                   
                                                                                 
                                                                                      
                                                            
  state._histLoading = false;
  clearTimeout(state._histLoadTimer);
                                                                                    
                                                                                    
                                                                                    
  if (f.bootId != null) adoptBootId(f.bootId);
  noteMobileReplaySequence(f);
                                                                               
                                                                           
                                                                                    
  reconcileWorkersRoster(f.sessionId, (f.meta && f.meta.workers) || f.workers);
                                                                                  
                                                                               
                                                                                  
                                                                                
  let incoming = f.messages || [];
  let usedWhole = !f.histId;                                                                                         
  if (f.histId) {
    const buf = state._histChunks[f.histId];
    const want = Number(f.histChunks) || (buf && buf.total) || 0;
    if (buf && want && buf.parts.filter((p) => p !== undefined).length === want) {
                                                                                                 
      incoming = [].concat(...buf.parts);
      usedWhole = true;
      clearTimeout(buf.gapTimer);
      delete state._histChunks[f.histId];
      state._pendingWhole = null;
    } else if (want) {
                                                                                            
                                                                                             
                                                                                            
                                                                                           
      state._pendingWhole = { histId: f.histId, want, frame: f, superseded: false };
                                                                                   
                                                                                  
                                                                                    
      {
        const hid = f.histId;
        let b = state._histChunks[hid];
        if (!b) { b = { total: want, parts: new Array(want), sid: f.sessionId, at: Date.now(), retries: 0 }; state._histChunks[hid] = b; }
        if (b.total === want) scheduleChunkGapCheck(b, 'history.chunk.missing', { histId: hid }, () => state._histChunks[hid] === b);
      }
    } else {
      delete state._histChunks[f.histId];
    }
  }
                                                                                  
                                                                            
  if (usedWhole && !f.partial && f.complete === true &&
      Number.isFinite(incomingRevision) && incomingRevision >= currentRevision) {
    state.historyRevision[f.sessionId] = incomingRevision;
    if (incoming.length === 0 || f.tombstone === true) {
      replaceMessages([]);
      state.msgCache = state.msgCache || {};
      state.msgCache[f.sessionId] = [];
      state.histComplete[f.sessionId] = true;
      state.streaming = false;
      state.activeTurnId = null;
      setComposerStreaming(false);
      try {
        const cached = JSON.parse(localStorage.getItem('apex.openThread') || 'null');
        if (cached && cached.sid === f.sessionId) localStorage.removeItem('apex.openThread');
      } catch {}
      renderThread(true);
      return;
    }
  } else if (Number.isFinite(incomingRevision) && incomingRevision > currentRevision) {
    state.historyRevision[f.sessionId] = incomingRevision;
  }
                                                                                    
                                                                                 
                                                                               
                                             
  settleComposerPendingFromHistory(incoming);
                                                                             
                                                                                  
                                                                            




  const isPartial = !!f.partial;
                                                                                
                                                                                  
  const authoritativeFrame = !!f.authoritative && usedWhole && !isPartial && f.complete === true;
                                                                                       
                                                                                     
                                                                                     
                                                                                     
                          
  const meta = (f && f.meta) || f;
  const metaStreaming = meta ? meta.streaming : undefined;
  const metaTurnId = meta ? meta.turnId : undefined;
  const metaAssistantId = meta ? meta.assistantId : undefined;
  const metaLastAssistantId = meta ? meta.lastAssistantId : undefined;
                                                                                 
                                                                                    
                                                                         
  const historyTurnId = metaStreaming === false
    ? (meta && meta.lastTurnId != null ? meta.lastTurnId : metaTurnId)
    : metaTurnId;
  const priorActiveTurnId = state.activeTurnId;
  const optimisticTail = Array.isArray(state.messages) && state.messages.slice(-2).some((m) => m && m._local);
  const anonymousOptimistic = metaStreaming === false && state.streaming && priorActiveTurnId == null &&
    (!!state._composerSendPending || optimisticTail);
  const historyLiveAccepted = !anonymousOptimistic && (metaStreaming == null || shouldApplyLiveFrame(
    state.streaming, priorActiveTurnId, { streaming: metaStreaming, turnId: historyTurnId }));
                                                                                  
                                                                          
  const frameActiveStreaming = (metaStreaming === true && historyLiveAccepted) ||
    (metaStreaming === false && !historyLiveAccepted && state.streaming);
  const frameActiveAssistantId = metaStreaming === false && !historyLiveAccepted
    ? undefined
    : (metaStreaming === true
      ? credibleActiveAssistantId(incoming, metaAssistantId)
      : metaLastAssistantId);
  if (!isPartial) {
    state._histLoading = false;                                                                 
                                                                                  
                                                                                   
                                                                                   
                                                                                    
                                                                                      
                                                                                   
                            
    replaceMessages(reconcileHistory(state.messages, incoming.map(normMsg), false,
      { activeStreaming: frameActiveStreaming, activeAssistantId: frameActiveAssistantId, authoritative: authoritativeFrame }));
                                                                                     
                                                                                   
                                                                                    
    if (usedWhole && f.complete) state.histComplete[f.sessionId] = true;
    cacheOpenMessages();                                                                            
  } else if (!(state.messages && state.messages.length) && incoming.length) {
                                                                                 
                                                                                 
                                                                                 
                                                                                    
                                                                                    
                                                                          
                                                                                       
    state._histLoading = false;
    replaceMessages(markSnapshotSettledForSeed(incoming.map(normMsg), frameActiveStreaming, frameActiveAssistantId));
    cacheOpenMessages();
  } else if (incoming.length > state.messages.length) {
                                                                              
                                                                              
                                                                              
                                                               
                                                                                
                                                                                
                                                                        








    state._histLoading = false;
    replaceMessages(reconcileHistory(state.messages, incoming.map(normMsg), true,
      { activeStreaming: frameActiveStreaming, activeAssistantId: frameActiveAssistantId }));
    cacheOpenMessages();
  } else {
                                                                                    
                                                                                       
                                                                                     
                                                                                          
                                                                                          
                                                                                        
                                                                                          
                                                                                       
                                                                                          
                                                                                      
    state._histLoading = false;
    if (overlaySnapshotTail(state.messages, incoming.map(normMsg),
        { activeStreaming: frameActiveStreaming, activeAssistantId: frameActiveAssistantId })) {
      replaceMessages(state.messages.slice());                                        
      cacheOpenMessages();
    }
  }
                                                                                
                                                                                      
  if (frameActiveStreaming && frameActiveAssistantId != null &&
      enforceActiveAssistantIdentity(state.messages, true, frameActiveAssistantId)) {
    cacheOpenMessages();
  }
  const priorHistoryProvider = f.model != null ? providerOf(state.openModel) : null;
  if (f.model != null) state.openModel = f.model;
  if (f.effort != null) state.openEffort = canonicalEffort(f.effort);
  if (f.model != null || f.fast != null || f.fastMode != null) {
    if (f.fast != null) state.openFast = !!f.fast;
    if (f.fastMode != null) state.openFastMode = !!f.fastMode;
    else if (f.model != null && priorHistoryProvider !== providerOf(state.openModel)) state.openFastMode = false;
    const historyFastTruth = normalizedFastFlags(state.openModel, state.openFast, state.openFastMode);
    state.openFast = historyFastTruth.fast;
    state.openFastMode = historyFastTruth.fastMode;
    const historySession = state.sessions.find((x) => x.id === f.sessionId);
    if (historySession) {
      historySession.fast = state.openFast;
      historySession.fastMode = state.openFastMode;
    }
  }
  if (meta && meta.contextEntry != null) {
    const sm = state.sessions.find((x) => x.id === f.sessionId);
    if (sm) sm.contextEntry = meta.contextEntry;
  }
  if (metaStreaming != null) {
    const sm = state.sessions.find((x) => x.id === f.sessionId);
    if (sm) applySessionLiveMeta(sm, {
      streaming: metaStreaming,
      turnId: historyTurnId,
      assistantId: metaStreaming === true ? frameActiveAssistantId : metaAssistantId,
      thinkingStartedAt: meta && meta.thinkingStartedAt,
    }, historyLiveAccepted);
  }
  if (metaStreaming === true && historyLiveAccepted) {
                                                                                    
                                                                            
      if (metaTurnId == null || !isFinalizedTurn(metaTurnId)) {
        if (metaTurnId != null) state.activeTurnId = metaTurnId;
        state.streaming = true; setComposerStreaming(true);
                                                                                 
                                                                                
        applySessionThinkingStart(meta.thinkingStartedAt);
      }
    } else if (metaStreaming === false && historyLiveAccepted) {
                                                                               
                                                                              
                                                                        
                                                                            
    if (historyTurnId != null) markTurnFinalized(historyTurnId);
                                                                                      
                                                                                          
                                                                                         
                                                                                         
                                                                                           
                                                                                         
                                                                                           
                                                                                   
                                                                                          
                                                                                       
                                      
    {
      const lastTurnId = historyTurnId;
      const lastAsstId = meta ? meta.lastAssistantId : undefined;
      const newerLiveTurn = priorActiveTurnId != null && priorActiveTurnId !== lastTurnId;
      if (!newerLiveTurn) {
        const tailAsst = state.messages[state.messages.length - 1];
        const matchesLast = tailAsst && tailAsst.role === 'assistant' && !tailAsst._closed &&
          (lastAsstId == null || tailAsst.id === lastAsstId || priorActiveTurnId == null);
        if (matchesLast) {
          tailAsst._closed = true;
          freezeThinkTime(tailAsst); markCallsDone(tailAsst);
        }
        if (lastTurnId != null) markTurnFinalized(lastTurnId);
        state.activeTurnId = null;
        state.streaming = false;
        setComposerStreaming(false);
      }
    }
  } else {
                                                                                  
    if (!hasPendingTurn()) { state.streaming = false; setComposerStreaming(false); }
  }
  if (state.screen === 'chat') updateChatHeaderChips();
  renderThread(true);
}
relay.on('session.history', applySessionHistory);
relay.on('delta', (f) => {
  noteMobileReplaySequence(f);
  markDesktopAlive();                                                             
                                                                                  
                                                                                   
                                                                              
  if (f.sessionId && Number.isFinite(Number(f.ts))) {
    const t = Number(f.ts);
    if (t > (state._lastDeltaTs[f.sessionId] || 0)) state._lastDeltaTs[f.sessionId] = t;
  }
  if (f.sessionId !== state.openId) return;
  markSeen(f.sessionId);                                                                  
                                                                          
  if (f.kind === 'todos') { applyTodos(f); return; }
  if (f.kind === 'workflow') { applyWorkflow(f); return; }
  applyDelta(f);
});
                                                                                    
                                                                                 
                                                                                   
                                                                                  
                                                                                     
                                                               
                                                                             
                                                                               
                                                                              
                                                                                
                                                                         
const WORKER_CONTROL_LINE_RE = /^\s*(?:STATUS:\s*(?:complete|blocked)\b.*|_?\(auto-continued from background workers\)_?)\s*$/i;
function stripWorkerControlLines(text) {
  return String(text || '').split(/\r?\n/).filter((ln) => !WORKER_CONTROL_LINE_RE.test(ln)).join('\n');
}
                                                                                 
                                                                                
                                                                         
                                                                            
                                                                                
                                                                             
                                                                                
                                                                            
                                                                           
                                                                         
                                                                                    
const CONTROL_WS = { ws: true };
const CONTROL_REST = { rest: true };
const CONTROL_LINE_TEMPLATES = [
  [CONTROL_WS, 'status:', CONTROL_WS, 'complete', CONTROL_REST],
  [CONTROL_WS, 'status:', CONTROL_WS, 'blocked', CONTROL_REST],
  [CONTROL_WS, '_(auto-continued from background workers)_', CONTROL_WS],
  [CONTROL_WS, '_(auto-continued from background workers)', CONTROL_WS],
  [CONTROL_WS, '(auto-continued from background workers)_', CONTROL_WS],
  [CONTROL_WS, '(auto-continued from background workers)', CONTROL_WS],
];
function controlTplPrefix(s, tpl, si, ti) {
  if (si >= s.length) return true;                                                            
  if (ti >= tpl.length) return false;                                                     
  const tok = tpl[ti];
  if (tok === CONTROL_WS) {
    let i = si;
    while (i < s.length && /\s/.test(s[i])) i++;
    return controlTplPrefix(s, tpl, i, ti + 1);
  }
  if (tok === CONTROL_REST) return true;                                        
  for (let k = 0; k < tok.length; k++) {
    if (si + k >= s.length) return true;                                                     
    if (s[si + k] !== tok[k]) return false;
  }
  return controlTplPrefix(s, tpl, si + tok.length, ti + 1);
}
function couldBecomeControlLine(fragment) {
  const s = String(fragment).toLowerCase();
  return CONTROL_LINE_TEMPLATES.some((tpl) => controlTplPrefix(s, tpl, 0, 0));
}
function projectStreamingRaw(raw) {
  const s = String(raw || '');
  const cut = s.lastIndexOf('\n');
  const head = s.slice(0, cut + 1);                                                       
  const tail = s.slice(cut + 1);                                               
  const visible = stripWorkerControlLines(head);
  return couldBecomeControlLine(tail) ? visible : visible + tail;
}
const RESUMED_RAW_MAX_CHARS = 64 * 1024;
function appendBoundedResumedRaw(current, addition) {
  const next = String(current || '') + String(addition || '');
  if (next.length <= RESUMED_RAW_MAX_CHARS) return next;
  const marker = '\n\n[earlier resumed output omitted]\n\n';
  const room = RESUMED_RAW_MAX_CHARS - marker.length;
  const head = Math.floor(room * 0.25);
  return next.slice(0, head) + marker + next.slice(-(room - head));
}
function shouldAcceptResumedStart(finalizedTurnIds, turnId) {
  return !finalizedTurnIds.has(turnId);
}
relay.on('resumed.turn', (f) => {
  noteMobileReplaySequence(f);
  markDesktopAlive();
  if (!f || f.sessionId !== state.openId || !f.msgId) return;
  markPendingWholeSuperseded(f.sessionId);
  markSeen(f.sessionId);
  const bubble = () => {
    let a = assistantMessageById(f.msgId);
    if (!a) { a = normMsg({ id: f.msgId, role: 'assistant', content: '' }); appendMessage(a); }
    return a;
  };
  if (f.phase === 'start') {
    const turnId = f.turnId || f.msgId;
    if (!shouldAcceptResumedStart(state.finalizedTurnIds, turnId)) return;
    state.activeTurnId = turnId;
    state.streaming = true; setComposerStreaming(true);
    const a = bubble();
    a.content = ''; a._raw = ''; a._closed = false;                                              
    renderThreadIncremental(a);
    return;
  }
  if (f.phase === 'chunk') {
    if (isFinalizedTurn(f.turnId)) return;                                 
    const a = bubble();
                                                                             
                                                                              
    a._raw = appendBoundedResumedRaw(a._raw || a.content || '', f.text || '');
    a.content = projectStreamingRaw(a._raw);
    renderThreadIncremental(a);
    return;
  }
  if (f.phase === 'done') {
    const a = assistantMessageById(f.msgId);
    if (a) {
                                                                              
                                                                            
                                                                          
                                                                         
                                                                            
                                                                           
                                                               
      if (typeof f.text === 'string' && f.text) a.content = stripWorkerControlLines(f.text);
      else if (typeof a._raw === 'string') a.content = stripWorkerControlLines(a._raw);
      delete a._raw;
      a._closed = true;
                                                                                
      if (!(a.content || '').trim() && !(a.toolCalls && a.toolCalls.length)) {
        replaceMessages(state.messages.filter((m) => m !== a));
      }
    }
    if (f.turnId != null) markTurnFinalized(f.turnId);
                                                                    
                                                                                
                                                                                
                                                                             
                                                                                
                                                                            
    const doneTurnId = f.turnId || f.msgId;
    if (state.activeTurnId == null || state.activeTurnId === doneTurnId) {
      state.activeTurnId = null;
      state.streaming = false; setComposerStreaming(false);
    } else if (!hasPendingTurn()) { state.streaming = false; setComposerStreaming(false); }
    renderThread(false);
    return;
  }
  if (f.phase === 'reset') {
                                                                           
                                                                               
                                           
    if (isFinalizedTurn(f.turnId)) return;
    const a = assistantMessageById(f.msgId);
    if (a && !a._closed) {
      a._raw = appendBoundedResumedRaw('', typeof f.text === 'string' ? f.text : '');
      a.content = projectStreamingRaw(a._raw);
      renderThreadIncremental(a);
      cacheOpenMessages();
    }
    return;
  }
});
                                                                          
                                                                               
                              


relay.on('message.user', (f) => {
  noteMobileReplaySequence(f);
  markDesktopAlive();
  if (!f || f.sessionId !== state.openId || !f.id) return;
  markSeen(f.sessionId);
                                                                                                 
  if (state.messages.some((m) => m && m.role === 'user' && m.id === f.id)) return;
  const txt = (f.text || '').trim();
                                                                                   
                                                                                       
                                                                                         
                                                                                          
                                                                                           
                   
                                                                              
                                                                                        
                                                                                      
                                                                                        
  let adopt = null;
  for (let i = 0; i < state.messages.length; i++) {
    const m = state.messages[i];
    if (!m || m.role !== 'user' || !m._local || m._mirrored || m.id === f.id) continue;
    if (Date.now() - (m.ts || 0) >= 60000) continue;                             
    const mt = (m.content || '').trim();
    if (txt && mt === txt) { adopt = m; break; }
    if (!txt && !mt && Array.isArray(m.attachments) && m.attachments.length) { adopt = m; break; }
  }
  if (adopt) {
    const p = state._composerSendPending;
    if (p && p.localId === adopt.id) finishComposerAckWait(p.id);
    adopt.id = f.id; adopt._mirrored = true; renderThreadIncremental(); return;
  }
                                                                                       
                                                                                      
                                                                                     
                                                                                     
                                                                                        
                                                                                        
                                                                       
  if (txt) {
    const recent = [];
    for (let i = state.messages.length - 1; i >= 0 && recent.length < 6; i--) {
      const m = state.messages[i];
      if (!m || m.role !== 'user' || m.id === f.id) continue;
      if (Date.now() - (m.ts || 0) >= 90000) break;
      recent.push(m);
    }
    const exact = recent.find((m) => (m.content || '').trim() === txt && !m._mirrored);
    if (exact) { const p = state._composerSendPending; if (p && p.localId === exact.id) finishComposerAckWait(p.id); exact.id = f.id; exact._mirrored = true; renderThreadIncremental(); return; }
                                                                                                     
    const joined = recent.map((m) => (m.content || '').trim()).filter(Boolean).reverse().join('\n\n');
    if (recent.length > 1 && joined === txt) {
      recent[0].id = f.id; recent[0]._mirrored = true;                                                             
      recent[0].content = txt;                                                                          
      const dropIds = new Set(recent.slice(1).map((m) => m.id));
      replaceMessages(state.messages.filter((m) => !dropIds.has(m.id)));                                 
      renderThreadIncremental(); return;
    }
  }
                                                                                         
                                                                                       
                             
  appendChronologicalUserTurn(normMsg({
    id: f.id,
    role: 'user',
    content: f.text || '',
    ts: f.ts || Date.now(),
    attachments: Array.isArray(f.attachments) ? f.attachments : [],
  }));
  cacheOpenMessages();
  renderThreadIncremental();
});
// Agent ask_user                                                                 
                                                                                   
                                                                 
relay.on('ask.request', (f) => {
  markDesktopAlive();
  const a = f && f.ask;
  if (!a || !a.id) return;
  applyAsk({ ...a, sessionId: f.sessionId || a.sessionId || state.openId });
});
                                                                                
relay.on('ask.cancel', (f) => {
  if (!f || !state.ask) return;
  if (!f.id || f.id === state.ask.id) clearAsk();
});
                                                                                 
                                                                                  
                                                        
relay.on('toast', (f) => showToast(f.level || f.tone, f.title, f.body));
relay.on('session.compact.result', (f) => {
  markDesktopAlive();
  relay.ackOutbound(f.id);
  const pendingId = state._compactPending || state._compactRetryId;
  if (!pendingId || f.id == null || String(f.id) !== String(pendingId)) return;
  clearTimeout(state._compactPendingTimer);
  state._compactPendingTimer = null;
  state._compactPending = null;
  state._compactRetryId = null;
  if (f.ok) {
    state._compactError = '';
    showToast('success', 'Compaction started', 'Apex is compacting this conversation on the desktop.');
  } else {
    state._compactError = f.error || 'The desktop could not start compaction.';
    showToast('error', 'Compaction failed', state._compactError);
  }
  updateChatCompactButton();
});
                                                                            
                                                                                     
                                                                                  
                                                                                  
                                                                           
relay.on('app.error', (f) => {
  diagLog('desktop', 'app.error frame', { level: f && f.level, code: f && f.code, message: f && typeof f.message === 'string' ? f.message.slice(0, 200) : undefined });
  try { applyAppError(f); } catch (e) {}
});
relay.on('update.state', (f) => {
  markDesktopAlive();
  const prev = state.update || {};
  const next = {
    state: f.state || 'live',
    current: f.current != null ? String(f.current) : prev.current,
    latest: f.latest != null ? String(f.latest) : prev.latest,
    hasUpdate: !!f.hasUpdate,
    staged: !!f.staged,
    supported: f.supported !== false,
    error: f.error ? String(f.error) : '',
                                                                                  
                                                                                
                                                          
    applying: f.state === 'updating' ? true : (f.state === 'live' || f.state === 'error' ? false : prev.applying),
    appliedFrom: f.state === 'updating' ? (prev.appliedFrom || prev.current || f.current) : prev.appliedFrom,
  };
                                                                                
                                                                           
  if (prev.applying && next.state === 'live' && next.appliedFrom && next.current && next.current !== next.appliedFrom) {
    showToast('success', 'Desktop updated', 'Now on v' + next.current + ' and live again.');
    next.appliedFrom = null;
  }
  if (f.state === 'error' && f.error) showToast('error', 'Update failed', String(f.error));
                                                                                     
                                                                                
                                                                                
                                                                                   
  const appliedFrom = f.appliedFrom != null ? String(f.appliedFrom) : null;
  if (appliedFrom && next.current && next.current !== appliedFrom) {
    state.proto.updating = false;
    state.proto.phoneOutdated = false;
    state.proto.updatedTo = 'v' + next.current;
    clearTimeout(_protoUpdatedTimer);
    _protoUpdatedTimer = setTimeout(() => { state.proto.updatedTo = null; renderProtoBanner(); }, 4000);
    next.appliedFrom = null;
  } else if (f.state === 'staged' || f.state === 'updating') {
                                                                            
                                                                        
    state.proto.updating = true;
  } else if (f.state === 'live' || f.state === 'error') {
    state.proto.updating = false;
  }
  renderProtoBanner();
  state.update = next;
                                                                            
                                                                        
  if (next.current) {
    state.appVersion = String(next.current);
    const verEl = state._drawer && state._drawer.querySelector('.drawer-ver');
    if (verEl) verEl.textContent = 'v' + state.appVersion;
  }
  refreshUpdateUI();
});
relay.on('elxr.panel.result', (f) => {
  markDesktopAlive();
  if (state._elxrReqId && f && f.id && f.id !== state._elxrReqId) return;
  state._elxrReqId = null;
  clearTimeout(state._elxrReqTimeout);                                                 
  if (!state.elxrOpen) return;                                                        
  if (f && f.ok === false) { state.elxrErr = f.error || 'Could not load the ELXR panel.'; state.elxrData = null; }
  else { state.elxrErr = null; state.elxrData = f; }
  renderElxrPanelBody();
});
                                                                                  
                                                                            
                                                                                   
                                                                                
                                                                           
relay.on('grok.generate.result', (f) => {
  markDesktopAlive();
  const id = f && f.id;
  const req = id && state._grokReq.get(id);
  if (!req) return;                                                     
  if (f && f.ok === false) {
    state._grokReq.delete(id);
    clearTimeout(req.timer);
    req.reject(new Error(f.error || 'Generation failed.'));
    return;
  }
  const items = Array.isArray(f.items) ? f.items : [];
  const settle = () => {
                                                                               
                                                                                 
                                                                          
    if (!state._grokReq.has(id)) { clearTimeout(req._wait); return; }
    const ready = items.every((it) => !!resolveMediaItem(it));
    if (!ready) { req._wait = setTimeout(settle, 250); return; }
    state._grokReq.delete(id);
    clearTimeout(req.timer);
    clearTimeout(req._wait);
    req.resolve(items.map((it) => ({ kind: it.kind, name: it.name, mime: it.mime, dataUrl: resolveMediaItem(it) })));
  };
  settle();
});
relay.on('pong', () => { relay._gotPong = true; });
relay.on('files.list.result', (f) => {
  if (state.screen !== 'files') return;
  state.filesLoading = false;
  if (f.ok === false) {
                                                                  
    showToast('error', 'Cannot open folder', f.error || 'Access denied.');
    renderFiles();
    return;
  }
  state.filesPath = f.path != null && f.path !== '' ? f.path : null;
  state.filesParent = f.parent != null && f.parent !== '' ? f.parent : null;
  state.filesEntries = f.entries || [];
  state.filesDrivesRoot = !!f.isDrivesRoot || state.filesPath == null;
  state.fileView = null;
  renderFiles();
});
relay.on('files.read.result', (f) => {
  if (state.screen !== 'files') return;
  if (f.ok === false) {
    showToast('error', 'Cannot open file', f.error || 'This file could not be read.');
    state.fileView = null;                                                   
    renderFiles();
    return;
  }
  state.fileView = { path: f.path, kind: f.kind, content: f.content, dataUrl: f.dataUrl, truncated: f.truncated };
  renderFiles();
});
relay.on('browser.frame', (f) => {
                                                                       
  if (state.screen !== 'browser' || !state.browserControl || !state.browserOn || !f.dataUrl) return;
  state.browserFrameMeta = {
    width: Number(f.width || f.w || 0) || 0,
    height: Number(f.height || f.h || 0) || 0,
    sourceWidth: Number(f.sourceWidth || 0) || 0,
    sourceHeight: Number(f.sourceHeight || 0) || 0,
  };
  if (browserImg) {
    browserImg.src = f.dataUrl;
    if (state.browserFrameMeta.width && state.browserFrameMeta.height) {
      browserImg.width = state.browserFrameMeta.width;
      browserImg.height = state.browserFrameMeta.height;
    }
    browserImg.classList.add('live');
  }
  if (browserWaitEl) browserWaitEl.style.display = 'none';
});
                                                                            
                                                                               
relay.on('browser.fullframe', (f) => {
  if (state.screen !== 'browser' || state.browserControl) return;
  if (state._browserFullReq && f && f.id && f.id !== state._browserFullReq) return;
  state._browserFullReq = null;
  clearTimeout(state._browserFullTimer);
  state.browserFullLoading = false;
  if (f.error || !f.dataUrl) {
    state.browserFullError = f.error || 'Could not capture the page.';
    renderBrowser();
    return;
  }
  state.browserFullError = null;
  state.browserFull = { dataUrl: f.dataUrl, width: f.width || 0, height: f.height || 0 };
  renderBrowser();
});
                                                                                    
                                                                            
relay.on('browser.tabs.result', (f) => {
  markDesktopAlive();
  const tabs = Array.isArray(f && f.tabs) ? f.tabs.filter((t) => t && (t.id != null)) : [];
  state.browserTabs = tabs;
  state.browserTabsLoading = false;
  if (state.screen === 'browser') renderBrowserTabs();
});
                                                                                       
                                                                                     
relay.on('session.access.result', (f) => {
  markDesktopAlive();
  if (!f || !state.access) return;
  const expectedSession = state.access.sessionId || state.openId;
  if (!expectedSession || f.sessionId !== expectedSession) return;
  if (state.access.requestId && String(f.id || '') !== String(state.access.requestId)) return;
  clearTimeout(state.access.timer);
  if (f.supported === false) {
    state.access = { loading: false, error: null, data: null, supported: false, busy: null, sessionId: expectedSession };
  } else {
    state.access = {
      loading: false,
      error: f.error || null,
      supported: true,
      busy: null,
      sessionId: expectedSession,
      data: { skills: f.skills || null, connectors: f.connectors || null, tools: f.tools || null },
    };
    if (f.error) showToast('error', 'Couldn’t change access', f.error);
  }
  const s = $('#access-sheet');
  if (s) renderAccessBody(s);
                                                                                  
  const plus = $('#plus-cap-body');
  if (plus) renderPlusCapabilities(plus);
});
                                                                                  
                                               
relay.on('tool.detail.result', (f) => {
  markDesktopAlive();
  if (!f || f.callId == null) return;
  const cid = String(f.callId);
                                                                                 
  if (toolDetailCache.size > 150) { const k = toolDetailCache.keys().next().value; toolDetailCache.delete(k); }
  toolDetailCache.set(cid, f);
  const body = toolDetailPending.get(cid);
  toolDetailPending.delete(cid);
  if (body && body.isConnected) fillToolDetail(body, { callId: cid, name: f.name }, f);
});

                                                                    
async function boot() {
                                                                                
                                                                               
                                                                               
                                          
  loadOutbox();
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    state.session = (data && data.session) || null;
    state.bootError = '';
    diagLog('auth', state.session ? 'stored session restored' : 'no stored session (login screen)');
  } catch (error) {
    state.session = null;
    state.bootError = 'Couldn’t restore sign-in. Check your connection and sign in again.';
    diagLog('auth', 'session restore failed: ' + String((error && error.message) || error));
  }
  try {
    supabase.auth.onAuthStateChange((_e, s) => {
      diagLog('auth', 'auth state: ' + _e);
      if (_e === 'SIGNED_OUT') {
        void doLogout({ skipSupabaseSignOut: true });
        return;
      }
      state.session = s;
      if (_e === 'TOKEN_REFRESHED' && relay.ws && relay.ws.readyState <= 1) {
        relay.rotateAuthorization('TOKEN_REFRESHED');
      }
    });
  } catch (error) {
    diagLog('auth', 'auth listener failed: ' + String((error && error.message) || error));
  }
  if (state.session) { relay.connect(); showChats(); }
  else showLogin();
}

async function doLogin(email, password, onErr) {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) { diagLog('auth', 'login failed: ' + error.message); onErr(error.message); return; }
    diagLog('auth', 'login ok');
    state.bootError = '';
    state.session = data.session;
    relay.connect();
    showChats();
  } catch (error) {
    const message = String((error && error.message) || 'Sign-in service unavailable.');
    diagLog('auth', 'login failed: ' + message);
    onErr(message);
  }
}

function clearUserScopedMobileState() {
  clearPendingSessionCreate();
  clearDeliveryWaits('Signed out');
  relay.clearOutbound();
  mobileSecureFrame.clearAuthority(true);
  replaceMessages([]);
  state.msgCache = {};
  state.sessions = [];
  state.openId = null;
  state.histComplete = {};
  state.historyRevision = {};
  state._histChunks = {};
  state._pendingWhole = null;
  state.todos = [];
  state.ask = null;
  state.askMulti = {};
  state.rateLimit = null;
  state.agents = {};
  state.agentOrder = [];
  state.agentCache = {};
  state.queue = [];
  state.queuesBySession = {};
  state._btwHist = {};
  state.pendingAtts = [];
  state.access = null;
  state.streaming = false;
  state.activeTurnId = null;
  state.finalizedTurnIds.clear();
  pendingWorkerStops.clear();
  settledWorkerKeys.clear();
  if (typeof btwAskQueue.clear === 'function') btwAskQueue.clear('Signed out');
  _seen = {};
  _seenInit = false;
  try {
    localStorage.removeItem('apex.seen');
    localStorage.removeItem('apex.openThread');
    localStorage.removeItem('cab_grok_gallery_mobile');
    localStorage.removeItem('apex.diag.v1');
                                                                              
                                                                         
    localStorage.removeItem(OUTBOX_LS_KEY);
  } catch {}
}

async function doLogout({ skipSupabaseSignOut = false, skipRelayDeauth = false } = {}) {
  if (state._logoutInFlight) return state._logoutInFlight;
  state._logoutInFlight = (async () => {
    diagLog('auth', 'logout');
    if (!skipRelayDeauth) relay.deauth();
    else relay.close();
    if (!skipSupabaseSignOut) {
      try { await supabase.auth.signOut(); } catch (error) { diagLog('auth', 'signout failed: ' + String(error && error.message || error)); }
    }
    state.session = null;
    clearUserScopedMobileState();
    closeSheet();
    showLogin();
  })().finally(() => { state._logoutInFlight = null; });
  return state._logoutInFlight;
}

                                                                             
                                                                              
                                                                                
                                                                              
                                                                             
let _navDir = null;
function navReduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } }
function mount(nodes, isSub = false) {
                                                                              
                                                                        
                                                                               
                                                                               
                                                                            
                                                                             
                                                                            
  const kids = (Array.isArray(nodes) ? nodes : [nodes]).filter(Boolean);
  const screen = el('div', { class: 'screen' + (isSub ? ' is-sub' : '') }, ...kids);
  const dir = _navDir; _navDir = null;
  const prev = root.querySelector(':scope > .screen:not(.nav-exit)');
  if (dir && prev && !navReduced()) {
                                                                             
                                                                          
                                                                      
    for (const stale of root.querySelectorAll(':scope > .screen.nav-exit')) stale.remove();
    prev.classList.add('nav-exit', dir === 'push' ? 'nav-exit-left' : 'nav-exit-right');
    try { prev.inert = true; } catch {}
    prev.setAttribute('aria-hidden', 'true');
    const reap = () => { if (prev.parentNode) prev.remove(); };
    prev.addEventListener('animationend', (e) => { if (e.target === prev) reap(); });
    setTimeout(reap, 520);
    screen.classList.add(dir === 'push' ? 'nav-push' : 'nav-pop');
    const settle = (e) => {
      if (e.target !== screen || !/^nav-/.test(e.animationName || '')) return;
      screen.removeEventListener('animationend', settle);
      screen.classList.remove('nav-push', 'nav-pop');
    };
    screen.addEventListener('animationend', settle);
    root.appendChild(screen);
  } else {
    root.innerHTML = '';
    root.appendChild(screen);
  }
                                                                                 
                                                                                 
                                                                                   
                                                                                
                                                                                   
                                                                                    
                                                                                        
  if (state._sheet) {
    root.appendChild(state._sheet);
    applySheetBackgroundInert(true);
  }
  if (state._drawer) root.appendChild(state._drawer);
  ensureToastWrap();
}

function showLogin() { state.screen = 'login'; renderLogin(); }
                                                                               
                                                                               
                                                                                 
                           
let staggerChats = false;
function showChats() { staggerChats = true; state.screen = 'chats'; renderChats(); relay.send('sessions.list'); }

                                                                            
const ICON_EYE = trustedSvg('<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>');
function renderLogin() {
                                                                                  
  const errEl = el('div', { class: 'login-err', role: 'alert', 'aria-live': 'polite' });
  if (state.bootError) errEl.textContent = state.bootError;
  const emailIn = el('input', { id: 'login-email', type: 'email', inputmode: 'email', autocomplete: 'username', placeholder: 'you@example.com' });
  const passIn = el('input', { id: 'login-pass', type: 'password', autocomplete: 'current-password', placeholder: '••••••••' });
  const btn = el('button', { class: 'btn-primary' }, 'Sign in');
  function markInvalid(bad) {
    emailIn.setAttribute('aria-invalid', bad && !emailIn.value.trim() ? 'true' : 'false');
    passIn.setAttribute('aria-invalid', bad && !passIn.value ? 'true' : 'false');
  }

  async function submit() {
    const email = emailIn.value.trim(), pw = passIn.value;
    if (!email || !pw) { errEl.textContent = 'Enter your email and password.'; markInvalid(true); return; }
    markInvalid(false);
    if (SUPABASE_ANON_KEY.includes('SET_ANON_KEY')) { errEl.textContent = 'Config missing: set SUPABASE_ANON_KEY in config.js.'; return; }
    errEl.textContent = ''; btn.disabled = true; btn.innerHTML = ''; btn.appendChild(el('div', { class: 'spin btn-spin' }));
    haptic();
    await doLogin(email, pw, (m) => {
      errEl.textContent = m; btn.disabled = false; btn.textContent = 'Sign in';
    });
  }
  passIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  btn.addEventListener('click', submit);

  const presence = el('div', { class: 'login-presence' + (state.desktop === 'online' ? ' online' : '') },
    el('span', { class: 'dot' }), state.desktop === 'online' ? 'Desktop online' : 'Desktop offline');

                                                                                
                                                                         
  mount(el('div', { class: 'login' },
    el('div', { class: 'login-brand' },
      liquidGlassStatus(state.desktop === 'online' ? 'done' : 'idle', 'hero', true),
      el('h1', {}, 'Apex'),
      el('p', {}, 'Desktop sessions, live in your pocket'),
    ),
    el('div', { class: 'login-card' },
      el('div', { class: 'field' }, el('label', { for: 'login-email' }, 'Email'), emailIn),
      el('div', { class: 'field' },
        el('label', { for: 'login-pass' }, 'Password'),
        el('div', { class: 'field-pass' },
          passIn,
          el('button', { class: 'pass-eye', type: 'button', 'aria-label': 'Show password', 'aria-pressed': 'false',
            html: ICON_EYE,
            onclick: (e) => {
              const b = e.currentTarget;
              const show = passIn.type === 'password';
              passIn.type = show ? 'text' : 'password';
              b.setAttribute('aria-pressed', show ? 'true' : 'false');
              b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
              b.classList.toggle('on', show);
              try { passIn.focus({ preventScroll: true }); } catch {}
            } }))),
      btn,
      errEl),
    el('div', { class: 'login-foot' }, presence),
  ));
}

                                                                                 
                                                                          
                                                                                
                                                                             
const LOGO_MARK = trustedSvg('<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M12 2.4 22.4 20.4a1 1 0 0 1-.87 1.5H2.47a1 1 0 0 1-.87-1.5Z" fill="var(--clay)"/><path d="M12 8.6 16.7 16.8H7.3Z" fill="var(--clay-ink)"/></svg>');
function isAsking(s) { return !!(s && (s.asking || s.needsYou || s.ask)); }

                                                                             
                                                                               
                                                                                 
                                                                                    
                                                                                      
                                                                                    
                                                                                   
                                                                                  
                                                                                   
                                                       
let _deckInteractTs = 0;
let _deckDirty = false;
let _deckFlushTimer = null;
function deckBusy() { return Date.now() - _deckInteractTs < 300; }
function markDeckInteract() { _deckInteractTs = Date.now(); }
function requestDeckRender() {
  if (state.screen !== 'chats') return;
  if (deckBusy()) {
    _deckDirty = true;
    scheduleDeckFlush();
                                                                                   
                                                                                  
                                                                                
    try { fillHomeSubtitle(); updateDeskDot(); updateMenuBadge(); } catch (e) {}
    return;
  }
  renderChats();
}
function scheduleDeckFlush() {
  if (_deckFlushTimer) return;
  _deckFlushTimer = setTimeout(function tick() {
    _deckFlushTimer = null;
    if (!_deckDirty || state.screen !== 'chats') { _deckDirty = false; return; }
    if (deckBusy()) { scheduleDeckFlush(); return; }                                       
    _deckDirty = false;
    renderChats();
  }, 320);
}

function renderChats() {
  const stagger = staggerChats; staggerChats = false;
  _deckDirty = false;                                                                             
                                                                                      
                                                                                
  const prevBody = document.querySelector('.body.deck-body');
  const savedTop = (!stagger && prevBody) ? prevBody.scrollTop : 0;
  const body = el('div', { class: 'body deck-body' });
                                                                                 
  const onInteract = () => markDeckInteract();
  body.addEventListener('touchstart', onInteract, { passive: true });
  body.addEventListener('touchmove', onInteract, { passive: true });
  body.addEventListener('scroll', onInteract, { passive: true });
  body.addEventListener('wheel', onInteract, { passive: true });

  const ptr = el('div', { class: 'ptr' }, el('div', { class: 'spin', style: 'width:18px;height:18px' }));
  body.appendChild(ptr);
  attachPullToRefresh(body, ptr);

                                                                             
                                                                                
                                                                  
                                                                            
                                                                               
  body.appendChild(el('div', { class: 'deck-topbar' },
    el('button', { class: 'bar-orb deck-menu-btn', type: 'button', onclick: () => { haptic(); openDrawer(); }, 'aria-label': 'Desk', html: ICON.menu },
      el('span', { class: 'desk-dot', id: 'desk-dot' })),
    el('div', { class: 'deck-brand', 'aria-label': 'Apex' },
      el('span', { class: 'deck-mark', html: LOGO_MARK })),
    el('span', { class: 'deck-topbar-spacer', 'aria-hidden': 'true' })));

  body.appendChild(deckHeadlineNode());

                                                                                
                                                                             
                                                                
  const smallbar = el('div', { class: 'deck-smallbar', 'aria-hidden': 'true' },
    el('span', { class: 'deck-smallbar-mark', html: LOGO_MARK }),
    el('span', { class: 'deck-smallbar-title' }, 'Apex'));
  let _sbRaf = 0;
  const syncSmallbar = () => {
    _sbRaf = 0;
                                                                                     
                                                        
    const on = body.scrollTop > 132;
    if (on !== smallbar.classList.contains('on')) smallbar.classList.toggle('on', on);
  };
  body.addEventListener('scroll', () => { if (!_sbRaf) _sbRaf = requestAnimationFrame(syncSmallbar); }, { passive: true });

  const sessions = state.sessions || [];
  if (!sessions.length) {
    if (relay.status === 'online' && state.desktop === 'online') {
                                                                            
                                                                               
                                                                  
      body.appendChild(el('div', { class: 'deck-empty deck-welcome' },
        el('div', { class: 'deck-empty-sub' }, 'Your desk is clear. Start a session and it streams here live.')));
    } else {
      body.appendChild(skeletonList());
    }
  } else {
    const asking  = sessions.filter((s) => isAsking(s));
    const working = sessions.filter((s) => !isAsking(s) && isWorking(s));
    const unread  = sessions.filter((s) => !isAsking(s) && !isWorking(s) && isUnread(s));
    const resting = sessions.filter((s) => !isAsking(s) && !isWorking(s) && !isUnread(s));
    const groups = el('div', { class: 'deck-groups' + (stagger ? ' stagger' : '') });
    const addReg = (label, arr, st) => {
      if (!arr.length) return;
      groups.appendChild(deckLabel(label));
      const reg = el('div', { class: 'register' });
      for (const s of arr) reg.appendChild(registerRow(s, st));
      groups.appendChild(reg);
    };
    if (asking.length) { groups.appendChild(deckLabel('Needs you')); for (const s of asking) groups.appendChild(needsYouBand(s)); }
    addReg('Working', working, 'working');
                                                                                
                                                                               
    if (unread.length || resting.length) {
      const reg = el('div', { class: 'register' });
      for (const s of unread) reg.appendChild(registerRow(s, 'unread'));
      for (const s of resting) reg.appendChild(registerRow(s, 'resting'));
      groups.appendChild(reg);
    }
    body.appendChild(groups);
  }

                                                                             
                                                                                 
  const dock = el('div', { class: 'deck-dock' },
    el('button', { class: 'dock-new', type: 'button', onclick: () => { haptic(); openSheet(); }, 'aria-label': 'New session', html: ICON.plus }));

  state.screen = 'chats';
  mount([body, smallbar, dock]);
                                                                                       
  if (savedTop > 0) body.scrollTop = savedTop;
  updateMenuBadge();
  updateDeskDot();
}

                                                                               
                                                                               
                                                                           
                                                                     
function deckHeadlineNode() {
  const ss = state.sessions || [];
  const asking = ss.filter(isAsking);
  const busy = ss.filter((s) => !isAsking(s) && isWorking(s));
  const unread = ss.filter((s) => !isAsking(s) && !isWorking(s) && isUnread(s));
  const workerCount = busy.reduce((sum, s) => sum + visibleWorkersActive(s), 0);
  const p = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const num = (n) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'][n] || String(n);
  let title = emberGreeting();
  let detail = '';
  if (asking.length) {
    title = asking.length === 1 ? 'One decision waits.' : num(asking.length) + ' decisions wait.';
  } else if (workerCount) {
    title = workerCount === 1 ? 'One agent at work.' : num(workerCount) + ' agents at work.';
    if (busy.length > 1) detail = 'Across ' + p(busy.length, 'session') + '.';
  } else if (busy.length) {
    title = busy.length === 1 ? 'One session thinking.' : num(busy.length) + ' sessions thinking.';
  } else if (unread.length) {
    title = unread.length === 1 ? 'One reply ready.' : num(unread.length) + ' replies ready.';
  }

  const lead = asking[0] || busy[0] || unread[0] || ss[0];
  let phase = 'idle';
  if (asking.length) phase = 'queued';
  else if (lead && isWorking(lead)) {
    phase = /browser|navigate|click|screenshot|web/i.test(lead.toolLine || '')
      ? 'browser'
      : (lead.toolLine ? 'tool' : 'thinking');
  } else if (unread.length) phase = 'done';

  const subtitle = el('div', { class: 'now-presence', id: 'home-sub' });
  fillHomeSubtitle(subtitle);
                                                                               
                                                                               
                                                                            
                                                                               
  const live = phase === 'queued' || phase === 'thinking' || phase === 'tool' || phase === 'browser';
  return el('section', { class: 'now-inbox' + (live ? ' has-lens' : ''), 'aria-labelledby': 'now-title', 'data-motion-phase': phase },
    el('div', { class: 'now-copy' },
      el('div', { class: 'now-kicker' }, dateEyebrow()),
      el('h1', { id: 'now-title' }, title),
      detail ? el('p', { class: 'now-summary' }, detail) : null,
      subtitle),
    live ? liquidGlassStatus(phase, 'hero', false) : null);
}

                                                                         
function dateEyebrow() {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
  } catch { return ''; }
}

function deckLabel(t) { return el('div', { class: 'deck-label' }, t); }

                                                              
const EMBER_GREETINGS = {
  night: ['Night watch.', 'All quiet.', 'Dead reckoning.'],
  morning: ['On course.', 'First fix of the day.', 'Clear morning.'],
  afternoon: ['Holding course.', 'Deep in the work.', 'Steady as she goes.'],
  evening: ['Evening watch.', 'Charting on.', 'The desk holds.'],
};
function emberGreeting() {
  const h = new Date().getHours();
  const set = EMBER_GREETINGS[h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'];
  return set[Math.floor(Date.now() / 86400e3) % set.length];
}

                                                                   
function timeGreeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

function updateDeskDot() {
  const d = $('#desk-dot'); if (!d) return;
  const online = relay.status === 'online' && state.desktop === 'online';
  d.className = 'desk-dot' + (online ? ' online' : (relay.status === 'connecting' ? ' connecting' : ' off'));
}

                                                                    
function arcTone(p) {
  return p > 0.92 ? 'var(--danger)' : p > 0.80 ? 'var(--warn)' : 'var(--accent)';
}
function emberArcNode(pct01) {
  const p = Math.min(1, Math.max(0, Number(pct01) || 0));
  const off = (138.2 * (1 - p)).toFixed(1);
  return el('span', { class: 'arc', 'aria-hidden': 'true',
    html: trustedMarkup('<svg class="arc-svg" viewBox="0 0 100 58">'
      + '<path class="arc-track" d="M6 52 A 44 44 0 0 1 94 52" fill="none" stroke-width="6" stroke-linecap="round"/>'
      + '<path class="arc-fill ring-prog" d="M6 52 A 44 44 0 0 1 94 52" fill="none" stroke="' + arcTone(p) + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="138.2" stroke-dashoffset="' + off + '"/>'
      + '<line class="arc-tick" x1="6" y1="44" x2="6" y2="52"/><line class="arc-tick" x1="94" y1="44" x2="94" y2="52"/>'
      + '</svg>') });
}

                                                                           
                                                                               
                                                                             
                                                          
function registerRow(s, st) {
  const phase = st === 'working'
    ? (/browser|navigate|click|screenshot|web/i.test(s.toolLine || '') ? 'browser' : (s.toolLine ? 'tool' : 'thinking'))
    : st === 'unread' ? 'done' : 'idle';
  const meta = [
    s.workspaceDir ? baseName(s.workspaceDir) : null,
    s.model ? shortModel(s.model) : null,
    relTime(s.updatedAt),
  ].filter(Boolean).join(' \u00b7 ');
  const sub = el('div', { class: 'row-sub' + (st === 'working' ? ' mono live' : '') },
    st === 'working' ? (s.toolLine || s.lastMessagePreview || 'working...') : meta);
  const row = el('button', { class: 'row', type: 'button', 'data-state': st, 'aria-label': (s.title || 'Untitled') + (s.workspaceDir ? ', in ' + baseName(s.workspaceDir) : '') + ', ' + st },
    st === 'working' ? liquidGlassStatus(phase, 'row', false) : null,
    el('div', { class: 'row-main' },
      el('div', { class: 'row-top' },
        el('span', { class: 'row-title' }, s.title || 'Untitled')),
      sub),
    st === 'unread' ? el('span', { class: 'unread', 'aria-hidden': 'true' }) : null);
  attachLongPress(row, () => openSessionSheet(s), () => { haptic(); openChat(s.id); });
  return row;
}

                                                                            
function needsYouBand(s) {
  const q = s.askQuestion || (s.ask && s.ask.question) || s.title || 'Waiting on you';
  return el('div', { class: 'ask-band' },
    el('div', { class: 'ask-band-meta' },
      el('span', { class: 'dot', 'data-state': 'asking' }),
      el('span', { class: 'ask-band-wait' }, 'Waiting on you' + (s.askAgo ? ' \u00b7 ' + s.askAgo : '')),
      s.model ? el('span', { class: 'ask-band-model' }, shortModel(s.model)) : null),
    el('div', { class: 'ask-band-q' }, q),
    s.lastMessagePreview ? el('div', { class: 'ask-band-prev' }, s.lastMessagePreview) : null,
    el('div', { class: 'ask-band-actions' },
      el('button', { class: 'band-btn', type: 'button', onclick: () => { haptic(); openChat(s.id); } }, 'Review'),
      el('button', { class: 'band-btn primary', type: 'button', onclick: () => { haptic(); openChat(s.id); } }, 'Approve')));
}

                                                                                
                                                                              
                                                                                
function fillHomeSubtitle(node) {
  node = node || $('#home-sub');
  if (!node) return;
  let cls, text;
  if (relay.status !== 'online') {
    cls = relay.status === 'connecting' ? 'connecting' : 'off';
    text = relay.status === 'connecting' ? 'Connecting…' : 'Offline';
  } else if (state.desktop === 'online') {
                                                                         
                                                                              
    const dev = (state.deviceName || '').trim();
    cls = 'live'; text = dev ? 'Live · ' + dev : 'Live';
  } else {
    cls = 'off'; text = 'Desktop offline';
  }
  node.className = 'hdr-large-sub ' + cls;
  node.innerHTML = '';
  node.appendChild(el('span', { class: 'sub-dot' }));
  node.appendChild(document.createTextNode(text));
  updateMenuBadge();                                                        
}

                                                                                  
                                                                                    
                                                                   
function isWorking(s) { return !!(s && (s.streaming || visibleWorkersActive(s) > 0)); }

                                                                                
function updatePresenceUI() {
  updateConnPill();
  if (state.screen === 'chats') { fillHomeSubtitle(); updateDeskDot(); }
  if (state.screen === 'login') renderLogin();
                                                                               
                                                          
  refreshUpdateUI();
}

                                                                               
                                                                               

function markDesktopAlive() {
  if (state.desktop !== 'online') {
    state.desktop = 'online';
    diagLog('presence', 'desktop online (inferred from live frame)');
    updatePresenceUI();
                                                                                  
                                                                                
                                                                    
    try { relay.send('update.status'); } catch {}
                                                                                  
                                                                                    
                                                                          
                                                                                 
    if (state.queue.length && !state.streaming) flushQueue();
  }
}

function avatarHue(str) {
  let h = 0; const t = String(str || 'A');
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h % 360;
}

                                                                             
                                                                            
function attachLongPress(node, onLong, onTap) {
  let timer = null, longFired = false, sx = 0, sy = 0, moved = false;
  let activePointer = null, suppressClick = false, suppressTimer = null;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const armClickSuppression = () => {
    suppressClick = true;
    clearTimeout(suppressTimer);
    suppressTimer = setTimeout(() => { suppressClick = false; }, 700);
  };
  const begin = (x, y, pointerId) => {
    sx = x; sy = y; moved = false; longFired = false; activePointer = pointerId; clear();
    timer = setTimeout(() => { timer = null; longFired = true; haptic(); onLong(); }, 450);
  };
  const move = (x, y, pointerId) => {
    if (activePointer !== pointerId) return;
    if (Math.abs(x - sx) > 10 || Math.abs(y - sy) > 10) { moved = true; clear(); }
  };
  const end = (pointerId, cancelled) => {
    if (activePointer !== pointerId) return;
    clear();
    activePointer = null;
    armClickSuppression();
    if (!cancelled && !moved && !longFired) onTap();
  };

  if ('PointerEvent' in window) {
    node.addEventListener('pointerdown', (e) => {
      if (e.button != null && e.button !== 0) return;
      begin(e.clientX, e.clientY, e.pointerId);
    }, { passive: true });
    node.addEventListener('pointermove', (e) => move(e.clientX, e.clientY, e.pointerId), { passive: true });
    node.addEventListener('pointerup', (e) => end(e.pointerId, false), { passive: true });
    node.addEventListener('pointercancel', (e) => end(e.pointerId, true), { passive: true });
  } else {
    node.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0]; if (t) begin(t.clientX, t.clientY, t.identifier);
    }, { passive: true });
    node.addEventListener('touchmove', (e) => {
      const t = e.changedTouches[0]; if (t) move(t.clientX, t.clientY, t.identifier);
    }, { passive: true });
    node.addEventListener('touchend', (e) => {
      const t = e.changedTouches[0]; if (t) end(t.identifier, false);
    }, { passive: true });
    node.addEventListener('touchcancel', (e) => {
      const t = e.changedTouches[0]; end(t ? t.identifier : activePointer, true);
    }, { passive: true });
  }
  node.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; clearTimeout(suppressTimer); e.preventDefault(); e.stopPropagation(); return; }
                                                            
    if (e.detail === 0) onTap();
  });
  node.addEventListener('contextmenu', (e) => {
    e.preventDefault(); clear(); activePointer = null;
    if (!longFired) { longFired = true; haptic(); onLong(); }
    armClickSuppression();
  });
}

// Per-session settings sheet                                            
function openSessionSheet(s) {
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Session'));
    sheet.appendChild(el('div', { class: 'sub' }, s.title || 'Untitled'));

    const drop = () => {
      state.sessions = state.sessions.filter((item) => item.id !== s.id);
      closeSheet();
      if (state.screen === 'chats') renderChats();
      relay.send('sessions.list');
      haptic();
    };
    const mutate = (type, payload, button, onAck) => {
      const requestId = relay.send(type, { sessionId: s.id, ...payload }, true);
      if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
        showToast('error', 'Action not queued', requestId === RELAY_QUEUE_FULL ? 'The control queue is full.' : 'Reconnect and try again.');
        return;
      }
      const original = button.textContent;
      button.textContent = 'Waiting for desktop…';
      setSheetLocked(true);
      beginDeliveryWait(requestId, {
        ackTypes: [type + '.result'],
        onAck: (frame) => {
          setSheetLocked(false);
          button.textContent = original;
          onAck(frame);
        },
        onReject: (frame) => {
          setSheetLocked(false);
          button.textContent = original;
          showToast('error', 'Action not confirmed', frame.error || 'The session was not changed.');
        },
      });
    };

    sheet.appendChild(el('div', { class: 'opt-label' }, 'Rename'));
    const input = el('input', { type: 'text', value: s.title || '', placeholder: 'Session name', autocapitalize: 'sentences', autocomplete: 'off', enterkeyhint: 'done' });
    const save = el('button', { class: 'btn-primary', style: 'margin-top:10px' }, 'Save name');
    const saveRename = () => {
      const title = input.value.trim();
      if (!title) return;
      haptic();
      mutate('session.rename', { title }, save, (frame) => {
        const local = state.sessions.find((item) => item.id === s.id);
        if (local) local.title = frame.title || title;
        closeSheet();
        if (state.screen === 'chats') renderChats();
      });
    };
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); saveRename(); } });
    save.addEventListener('click', saveRename);
    sheet.appendChild(el('div', { class: 'field' }, input));
    sheet.appendChild(save);

    sheet.appendChild(el('div', { class: 'opt-label' }, 'Actions'));
    const archive = el('button', { class: 'sheet-action' }, 'Archive');
    archive.addEventListener('click', () => mutate('session.archive', {}, archive, drop));
    const del = el('button', { class: 'sheet-action danger' }, 'Delete');
    del.addEventListener('click', () => {
      if (!del._armed) { del._armed = true; del.textContent = 'Tap again to delete'; haptic(); return; }
      mutate('session.delete', {}, del, drop);
    });
    sheet.appendChild(el('div', { class: 'sheet-actions' }, archive, del));
    setTimeout(() => { try { input.focus(); } catch {} }, 140);
  });
}

function skeletonList() {
  const wrap = el('div', { class: 'skel-anim' });
  for (let i = 0; i < 6; i++) {
    wrap.appendChild(el('div', { class: 'skel' },
      el('div', { class: 'sq' }),
      el('div', { class: 'ln' }, el('div', { class: 'b' }), el('div', { class: 'b s' }))));
  }
  return wrap;
}

                     
function attachPullToRefresh(scroller, ptr) {
  let startY = 0, pulling = false, dist = 0;
  scroller.addEventListener('touchstart', (e) => {
    if (scroller.scrollTop <= 0) { startY = e.touches[0].clientY; pulling = true; }
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!pulling) return;
    dist = e.touches[0].clientY - startY;
    if (dist > 0) { ptr.style.height = Math.min(dist * 0.5, 56) + 'px'; }
  }, { passive: true });
  scroller.addEventListener('touchend', () => {
    if (pulling && dist > 70) { haptic(); ptr.classList.add('show'); relay.send('sessions.list'); setTimeout(() => { ptr.classList.remove('show'); ptr.style.height = ''; }, 900); }
    else { ptr.style.height = ''; }
    pulling = false; dist = 0;
  });
}

                                                                                          
                                                                                             
                                                                                  
                                                                                 
                                                                              
function showDiagnostics() {
  state.screen = 'diag';
  renderDiag();
}

function diagText() {
                                                       
  const lines = [];
  for (let i = diag.buf.length - 1; i >= 0; i--) {
    const e = diag.buf[i] || {};
    let line = '[' + (e.tsLocal || '?') + ' CDT] ' + (e.type || 'log') + (e.n > 1 ? ' ×' + e.n : '') + ' - ' + (e.message || '');
    if (e.n > 1 && e.tsLocalLast) line += ' (last ' + e.tsLocalLast + ')';
    if (e.extra) line += '\n    ' + String(e.extra).replace(/\n/g, '\n    ');
    lines.push(line);
  }
  return lines.join('\n');
}

function renderDiag() {
  const header = el('div', { class: 'hdr' },
    el('div', { class: 'hdr-row' },
      el('button', { class: 'hdr-btn icon', onclick: () => { haptic(); showChats(); }, 'aria-label': 'Close', html: ICON.close }),
      el('div', { class: 'hdr-title' }, 'Diagnostics'),
      el('div', { style: 'min-width:44px' }, connPillNode()),
    ));

  const body = el('div', { class: 'body' });

  let swState = 'unsupported';
  try {
    if ('serviceWorker' in navigator) swState = navigator.serviceWorker.controller ? 'active (controlling)' : 'not controlling';
  } catch {}
  let devOnline = true;
  try { devOnline = navigator.onLine !== false; } catch {}
  const frames = diag.frames.slice(-6).reverse().map((f) => f.t + (f.n > 1 ? '×' + f.n : '')).join('  ') || '-';

  const meta = el('div', { class: 'diag-meta' },
    diagMetaRow('App rev', DIAG_APP_REV || 'unknown'),
    diagMetaRow('Desktop', (state.appVersion ? 'v' + state.appVersion + ' · ' : '') + (state.desktop || 'unknown')),
    diagMetaRow('Relay', relay.status + (devOnline ? '' : ' · device offline')),
    diagMetaRow('Service worker', swState),
    diagMetaRow('Recent frames', frames),
    diagMetaRow('Entries', diag.buf.length + ' of ' + DIAG_MAX + ' (persisted, CDT times)'));

  const actions = el('div', { class: 'diag-actions' },
    el('button', { class: 'diag-btn', onclick: () => { haptic(); diagCopyAll(); } }, 'Copy all'),
    el('button', { class: 'diag-btn danger', onclick: () => { haptic(); diag.clear(); renderDiag(); } }, 'Clear'));

  const list = el('div', { class: 'diag-list' });
  if (!diag.buf.length) {
    list.appendChild(el('div', { class: 'diag-empty' }, 'Nothing captured yet. Errors, connection changes, and send attempts land here automatically.'));
  }
  for (let i = diag.buf.length - 1; i >= 0; i--) {
    const e = diag.buf[i] || {};
    const isErr = /error|unhandled|fetch/i.test(e.type || '');
    const row = el('div', { class: 'diag-row' + (isErr ? ' err' : '') },
      el('div', { class: 'diag-row-top' },
        el('span', { class: 'diag-type' }, (e.type || 'log') + (e.n > 1 ? ' ×' + e.n : '')),
        el('span', { class: 'diag-ts' }, (e.tsLocal || '') + ' CDT')),
      el('div', { class: 'diag-msg' }, e.message || ''));
    if (e.extra) row.appendChild(el('div', { class: 'diag-extra' }, String(e.extra)));
    list.appendChild(row);
  }

  body.appendChild(meta);
  body.appendChild(actions);
  body.appendChild(list);
  mount([header, body], true);
}

function diagMetaRow(k, v) {
  return el('div', { class: 'diag-meta-row' }, el('span', { class: 'diag-k' }, k), el('span', { class: 'diag-v' }, v));
}

function diagCopyAll() {
  let head = 'Apex mobile diagnostics - copied ' + diag.tsLocal(new Date()) + ' CDT\n';
  try { head += 'rev=' + (DIAG_APP_REV || '?') + ' relay=' + relay.status + ' desktop=' + (state.desktop || '?') + (state.appVersion ? ' v' + state.appVersion : '') + '\n'; } catch {}
  const text = head + '\n' + diagText();
  const done = () => { try { showToast('info', 'Copied', 'Diagnostics copied as text.'); } catch {} };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => diagCopyFallback(text, done));
      return;
    }
  } catch {}
  diagCopyFallback(text, done);
}

function diagCopyFallback(text, done) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    done();
  } catch {}
}

function openDrawer() {
  closeDrawer();
  const scrim = el('div', { class: 'drawer-scrim', onclick: (e) => { if (e.target === scrim) closeDrawer(); } });
  const panel = el('div', { class: 'drawer' });

  panel.appendChild(el('div', { class: 'drawer-head' },
    el('div', { class: 'drawer-logo', html: logoTile(46) }),
    el('div', { class: 'drawer-id' },
      el('div', { class: 'drawer-name' }, 'Apex'),
      el('div', { class: 'drawer-email' }, (state.session && state.session.user && state.session.user.email) || 'Signed in'),
    ),
    el('div', { class: 'drawer-mini-title', 'aria-hidden': 'true' }, 'Desk'),
  ));

                                                                                     
                                                                                      
                                                                                      
  const body = el('div', { class: 'drawer-body' });

                                                                           
                                                                           
  body.appendChild(el('div', { class: 'drawer-large-title' }, 'Desk'));
  let _dtRaf = 0;
  body.addEventListener('scroll', () => {
    if (_dtRaf) return;
    _dtRaf = requestAnimationFrame(() => {
      _dtRaf = 0;
      panel.classList.toggle('scrolled', body.scrollTop > 34);
    });
  }, { passive: true });

  const online = state.desktop === 'online';
  body.appendChild(el('div', { class: 'drawer-status' + (online ? ' online' : '') },
    el('span', { class: 'dot' }),
    online ? ('Desktop online' + (state.deviceName ? ' · ' + state.deviceName : '')) : 'Desktop offline'));

                                                                          
                                                                         
  const nav = el('div', { class: 'drawer-nav focused-nav' });
  nav.appendChild(drawerItem(ICON.plus, 'New chat', () => { closeDrawer(); openSheet(); }));
  nav.appendChild(drawerItem(ICON.folder, 'Files', () => { closeDrawer(); showFiles(); }));
  if (state.openId) nav.appendChild(drawerItem(ICON.pulse, 'Agents', () => { closeDrawer(); openAgentsSheet(); }));
  nav.appendChild(drawerItem(ICON.wand, 'Grok Create', () => {
    closeDrawer();
    if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
    openGrokPanel();
  }));
  nav.appendChild(drawerItem(ICON.gauge || ICON.info, 'Control center', () => { closeDrawer(); openControlCenterSheet(); }));
  body.appendChild(nav);
  panel.appendChild(body);
  panel.appendChild(el('button', { class: 'drawer-signout', onclick: () => { closeDrawer(); doLogout(); } },
    el('span', { class: 'so-ic', html: ICON.power }), 'Sign out'));

  scrim.appendChild(panel);
  root.appendChild(scrim);
  state._drawer = scrim;
  const onKey = (e) => { if (e.key === 'Escape') closeDrawer(); };
  document.addEventListener('keydown', onKey); state._drawerKey = onKey;
  requestAnimationFrame(() => panel.classList.add('in'));
}
function closeDrawer() {
  if (state._drawerKey) { document.removeEventListener('keydown', state._drawerKey); state._drawerKey = null; }
  const scrim = state._drawer; if (!scrim) return;
  state._drawer = null;
  state._drawerUsage = null;
  state._drawerAccounts = null;
  state._drawerUpdate = null;
  const panel = scrim.querySelector('.drawer');
  if (panel) panel.classList.remove('in');
  scrim.classList.add('out');
  setTimeout(() => { try { scrim.remove(); } catch {} }, 300);
}
function drawerItem(icon, label, onClick) {
  return el('button', { class: 'drawer-item', onclick: () => { haptic(); onClick(); } },
    el('span', { class: 'di-ic', html: icon }), el('span', { class: 'di-lbl' }, label),
    el('span', { class: 'di-go', html: ICON.chev }));
}
function openControlCenterSheet() {
  openSheetNode((sheet) => {
    sheet.classList.add('control-center-sheet');
    sheet.appendChild(el('h2', {}, 'Control center'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Account, usage, appearance, updates, and diagnostics.'));
    const nav = el('div', { class: 'drawer-nav focused-nav control-center-nav' });
    nav.appendChild(drawerItem(ICON.shield || ICON.info, 'Accounts', openAccountsSheet));
    nav.appendChild(drawerItem(ICON.gauge || ICON.info, 'Usage', openUsageWindowsSheet));
    nav.appendChild(drawerItem(ICON.palette, 'Appearance', openAppearanceSheet));
    nav.appendChild(drawerItem(ICON.download || ICON.refresh, 'Desktop update', openUpdateSheet));
    nav.appendChild(drawerItem(ICON.refresh, 'Refresh sessions', () => {
      relay.send('sessions.list');
      closeSheet();
      showToast('success', 'Refreshing', 'Session state requested from Apex Desktop.');
    }));
    nav.appendChild(drawerItem(ICON.pulse, 'Diagnostics', () => {
      closeSheet();
      showDiagnostics();
    }));
    sheet.appendChild(nav);
  });
}
function openAccountsSheet() {
  closeDrawer();
  openSheetNode((sheet, scrim) => {
    sheet.classList.add('accounts-sheet');
    sheet.appendChild(el('h2', {}, 'Accounts'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Provider sign-in and account switching. Changes apply to desktop and phone.'));
    const body = el('div', { class: 'drawer-accounts sheet-account-body' });
    state._drawerAccounts = body;
    state._accountsSheetOpen = body;
    refreshDrawerAccounts();
    sheet.appendChild(body);
    if (state.desktop === 'online') {
      try { relay.send('providers.list'); relay.send('accounts.list'); } catch {}
    }
    const orig = scrim.remove.bind(scrim);
    scrim.remove = () => {
      state._accountsSheetOpen = null;
      if (state._drawerAccounts === body) state._drawerAccounts = null;
      orig();
    };
  });
}

function openAppearanceSheet() {
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Appearance'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Choose the same quiet surface in light or dark system conditions.'));
    sheet.appendChild(themePickerNode());
  });
}

function openUpdateSheet() {
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Desktop update'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Check and apply the desktop build without leaving Apex Mobile.'));
    sheet.appendChild(updateSectionNode());
    if (state.desktop === 'online') { try { relay.send('update.status'); } catch {} }
  });
}

                                                                               
                                                                              
                                                                    
function themePickerNode() {
  const wrap = el('div', { class: 'theme-pick', role: 'radiogroup', 'aria-label': 'Appearance' });
  const fill = () => {
    wrap.innerHTML = '';
    const cur = currentTheme();
    for (const t of THEMES) {
      const on = t.id === cur;
      wrap.appendChild(el('button', {
        class: 'tp-tile' + (on ? ' on' : ''),
        role: 'radio', 'aria-checked': on ? 'true' : 'false',
        onclick: () => { haptic(); applyTheme(t.id); fill(); },
      },
        el('span', { class: 'tp-swatch', style: '--tp-bg:' + t.swatchBg + ';--tp-ac:' + t.swatchAc }),
        el('span', { class: 'tp-name' }, t.name),
        el('span', { class: 'tp-desc' }, t.desc)));
    }
  };
  fill();
  return wrap;
}

                                                           
                                                                             
                                                             
function usageColor(pct) {
                                                                                 
  const p = pct * 100;
  return p > 90 ? 'var(--ctx-danger)' : p > 70 ? 'var(--ctx-warn)' : p > 40 ? 'var(--accent)' : 'var(--ctx-ok)';
}
function fmtReset(ts) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((ts - Date.now()) / 1000));
  if (s < 60) return 'resets in ' + s + 's';
                                                                              
  if (s < 600) return 'resets in ' + Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  const m = Math.round(s / 60);
  if (m < 60) return 'resets in ' + m + 'm';
  const h = Math.floor(m / 60), rm = m % 60;
  if (h < 48) return 'resets in ' + (rm ? h + 'h ' + rm + 'm' : h + 'h');
  return 'resets in ' + Math.round(h / 24) + 'd';
}
                                                                            
                                                              
function usageMeterRow(w, compact) {
  const raw = Number(w && w.usedPct);
  const reported = Number.isFinite(raw);
  const pct = reported ? Math.min(1, Math.max(0, raw > 1 ? raw / 100 : raw)) : 0;
  const col = usageColor(pct);
  const rejected = String(w && w.status || '').toLowerCase() === 'rejected';
  const unavailable = !reported || String(w && w.status || '').toLowerCase() === 'unavailable';
  const value = w && w.error ? 'Error' : (unavailable ? 'Not reported' : (rejected ? 'Limit reached' : Math.round(pct * 100) + '%'));
  const reset = w && w.resetAt ? fmtReset(Number(w.resetAt)) : '';
  const source = [w && (w.model || w.provider), !compact && reset].filter(Boolean).join(' · ');
                                                                            
                                                                                
  const liveReset = !compact && w && w.resetAt ? String(Number(w.resetAt) || '') : '';
  if (reported && !compact && !(w && w.error)) {
                                                                           
    const label = (w && (w.label || w.key || w.model)) || 'Provider quota';
    return el('div', { class: 'uarc' + (rejected ? ' rejected' : ''),
      role: 'img', 'aria-label': label + ' ' + value + (reset ? ', ' + reset : '') },
      emberArcNode(pct),
      el('div', { class: 'uarc-pct' }, rejected ? 'MAX' : String(Math.round(pct * 100)),
        rejected ? null : el('span', { class: 'u' }, '%')),
      el('div', { class: 'uarc-label' }, label),
      liveReset
        ? el('div', { class: 'uarc-reset', 'data-reset-at': liveReset }, fmtReset(Number(w.resetAt)))
        : el('div', { class: 'uarc-reset' }, (w && (w.model || w.provider)) || '\u00a0'));
  }
  return el('div', { class: 'umeter' + (rejected ? ' rejected' : '') + (unavailable ? ' unavailable' : '') },
    el('div', { class: 'um-top' },
      el('span', { class: 'um-label' }, (w && (w.label || w.key || w.model)) || 'Provider quota'),
      el('span', { class: 'um-pct', style: reported ? 'color:' + col : null }, value)),
    reported ? el('div', { class: 'um-track', 'aria-label': value + ' used' },
      el('div', { class: 'um-fill', style: 'width:' + Math.round(pct * 100) + '%;background:' + col })) : null,
    source ? el('div', { class: 'um-reset',
      'data-reset-at': liveReset || null,
      'data-reset-prefix': liveReset ? ((w && (w.model || w.provider)) || '') : null }, source) : null,
    w && w.error ? el('div', { class: 'usage-error', role: 'status' }, String(w.error)) : null);
}
function usageFreshnessLabel(row) {
  if (!row) return '';
  if (row.error) return 'Error';
  if (row.freshness) return String(row.freshness);
  const ts = Number(row.updatedAt || row.checkedAt || row.cachedAt);
  if (!Number.isFinite(ts) || ts <= 0) return 'Freshness not reported';
  const age = Math.max(0, Math.round((Date.now() - ts) / 60000));
  return age < 1 ? 'Updated now' : 'Updated ' + age + 'm ago';
}
function normalizedUsageGroups() {
  const rich = Array.isArray(state.usageAccounts) ? state.usageAccounts : [];
  const groups = rich.map((row) => ({
      id: row.id || row.accountId || row.email || row.provider,
      title: row.email || row.label || providerLabel(row.provider),
      provider: row.provider || '',
      active: !!row.active,
      freshness: usageFreshnessLabel(row),
      error: row.error || '',
      windows: Array.isArray(row.windows) ? row.windows : (Array.isArray(row.usage) ? row.usage : []),
    }));
  const hasClaudeAccounts = groups.some((group) => group.provider === 'claude');
  const windows = Array.isArray(state.usageWindows) ? state.usageWindows : [];
  if (windows.length) {
    const windowGroups = new Map();
    windows.forEach((w) => {
      if (w.provider === 'claude' && hasClaudeAccounts) return;
      const key = w.accountId || w.accountEmail || w.provider || 'active';
      if (!windowGroups.has(key)) windowGroups.set(key, {
        id: key,
        title: w.accountEmail || w.accountLabel || providerLabel(w.provider) || 'Active account',
        provider: w.provider || '',
        active: w.active !== false,
        freshness: usageFreshnessLabel(w),
        error: '',
        windows: [],
      });
      windowGroups.get(key).windows.push(w);
    });
    groups.push(...windowGroups.values());
  }
  const providers = Array.isArray(state.providers) ? state.providers : [];
  providers.forEach((provider) => {
    if (groups.some((group) => group.provider === provider.id)) return;
    groups.push({
      id: provider.id,
      title: provider.activeEmail || provider.label || provider.id,
      provider: provider.id,
      active: !!provider.signedIn,
      freshness: 'Freshness not reported',
      error: '',
      windows: [],
    });
  });
  return groups;
}
function renderUsageWindowsInto(container, compact) {
  if (!container) return;
  container.innerHTML = '';
  const groups = normalizedUsageGroups();
  if (!groups.length) {
    container.appendChild(el('div', { class: 'um-empty' },
      el('strong', {}, 'Not reported'),
      el('span', {}, ' No provider or model quota is available from the desktop yet.')));
    return;
  }
  groups.forEach((group) => {
    const card = el('section', { class: 'usage-account', 'aria-label': group.title + ' usage' },
      el('div', { class: 'usage-account-head' },
        el('div', { class: 'usage-account-title' }, group.title),
        group.active ? el('span', { class: 'usage-active' }, 'Active') : null),
      el('div', { class: 'usage-account-meta' },
        [providerLabel(group.provider), group.freshness].filter(Boolean).join(' · ')));
    if (group.error) card.appendChild(el('div', { class: 'usage-error', role: 'status' }, group.error));
    if (group.windows.length) {
      const gauges = [];
      group.windows.forEach((w) => {
        const node = usageMeterRow(w, compact);
        if (node.classList && node.classList.contains('uarc')) gauges.push(node);
        else card.appendChild(node);
      });
      if (gauges.length) {
        const grid = el('div', { class: 'uarc-grid' });
        gauges.forEach((g) => grid.appendChild(g));
        card.insertBefore(grid, card.children[2] || null);
      }
    } else card.appendChild(usageMeterRow({ label: 'Provider/model quota', status: 'unavailable' }, compact));
    container.appendChild(card);
  });
}
function refreshDrawerUsage() {
  if (state._usageSheetOpen) renderUsageWindowsInto(state._usageSheetOpen, false);
}
                                                                             
                                                                               
                                                                    
function switchAccount(id) {
  if (!id || state._switchingAccount) return;
  const cur = (state.accounts || []).find((a) => a.active);
  if (cur && cur.id === id) return;                    
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  haptic();
  state._switchingAccount = id;
  refreshDrawerAccounts();
  if (relay.send('account.switch', { id }) === null) {
    state._switchingAccount = null;
    reconnectingToast();
    refreshDrawerAccounts();
  }
}
                                                                                   
                                                                               
                                                                              
                                                                        
function refreshDrawerAccounts() {
  const sec = state._drawerAccounts;
  if (!sec) return;
  sec.innerHTML = '';
  if (Array.isArray(state.providers)) {
    try { renderProviderAccounts(sec); return; } catch { sec.innerHTML = '';                              }
  }
  sec.appendChild(el('div', { class: 'du-head' },
    el('span', { class: 'du-ic', html: ICON.shield || ICON.info }), 'Account'));
                                                  
  if (!state.accountsSupported) {
    sec.appendChild(el('div', { class: 'da-note' }, 'Update the desktop app to switch accounts from your phone.'));
    return;
  }
  const accts = state.accounts || [];
  if (!accts.length) {
    sec.appendChild(el('div', { class: 'da-note' }, 'No linked accounts yet.'));
    return;
  }
  const listWrap = el('div', { class: 'da-list' });
  accts.forEach((a) => {
    const active = !!a.active;
    const busy = state._switchingAccount === a.id;
    const title = a.email || a.label || 'Claude account';
    const sub = [a.plan, a.role].filter(Boolean).join(' · ');
    const row = el('button', {
      class: 'da-row' + (active ? ' on' : '') + (busy ? ' busy' : ''),
      disabled: (active || !!state._switchingAccount) ? 'disabled' : null,
      onclick: () => switchAccount(a.id),
    },
      el('span', { class: 'da-av', style: `--ah:${avatarHue(title)}` }, (title[0] || 'A').toUpperCase()),
      el('span', { class: 'da-meta' },
        el('span', { class: 'da-name' }, title),
        sub ? el('span', { class: 'da-sub' }, sub) : null),
                                                                                    
                                                                                      
                                                                                     
      el('span', { class: 'da-state' }, busy ? '…' : (active ? el('span', { class: 'da-chk', html: ICON.check }) : null)));
    listWrap.appendChild(row);
  });
  sec.appendChild(listWrap);
                                                                           
  if (accts.length > 1) {
    sec.appendChild(el('div', { class: 'da-note' }, 'Switching changes the active account app-wide, including the desktop.'));
  }
}

                                                                                                                                                                                  
                                                                             
                                                                            
                                                                              
                                                                    
                                                                    
function providerLabel(id) {
  const p = (state.providers || []).find((x) => x && x.id === id);
  return (p && p.label) ||
    ({ claude: 'Claude', openai: 'ChatGPT', xai: 'Grok', kimi: 'Kimi' })[id] || id || 'Provider';
}
                                                                              
                                                                                
function beginProviderAction(id, frameType, payload) {
  if (state._providerBusy) return false;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return false; }
  haptic();
  state._providerBusy = id;
  refreshDrawerAccounts();
  if (relay.send(frameType, payload) === null) {
                                                                        
    state._providerBusy = null;
    reconnectingToast();
    refreshDrawerAccounts();
    return false;
  }
                                                                              
                                                                           
                                         
  clearTimeout(state._providerBusyTimer);
  state._providerBusyTimer = setTimeout(() => {
    if (state._providerBusy === id) {
      state._providerBusy = null;
      if (state._accountsSheetOpen) refreshDrawerAccounts();
    }
  }, 15000);
  return true;
}
function renderProviderAccounts(sec) {
  sec.appendChild(el('div', { class: 'du-head' },
    el('span', { class: 'du-ic', html: ICON.shield || ICON.info }), 'Accounts'));
  const provs = state.providers || [];
  if (!provs.length) {
    sec.appendChild(el('div', { class: 'da-note' }, 'The desktop reported no providers yet.'));
    return;
  }
  const list = el('div', { class: 'pa-list' });
  provs.forEach((p) => list.appendChild(providerCardNode(p)));
  sec.appendChild(list);
  sec.appendChild(el('div', { class: 'da-note' }, 'Account changes are global - they move the desktop too.'));
}
function providerCardNode(p) {
  const busy = state._providerBusy === p.id;
  const lockOthers = !!state._providerBusy;                                      
  const deviceEarly = state._providerDevice[p.id];
  const label = p.label || p.id;
  const card = el('div', { class: 'pa-card' + (busy ? ' busy' : '') + (deviceEarly && !p.signedIn && deviceEarly.status === 'pending' ? ' device-pending' : '') });

                                                                                 
                                                            
  const modeTag = p.signedIn
    ? (({ oauth: 'OAuth', apikey: 'API key', cli: 'CLI' })[p.mode] || '')
    : '';
  const subText = busy
    ? 'Working…'
    : (p.signedIn
      ? (p.activeEmail || 'Signed in')
      : (deviceEarly && deviceEarly.status === 'pending'
        ? 'Waiting for you…'
        : (deviceEarly && deviceEarly.status === 'error' ? 'Sign-in failed' : 'Not signed in')));
  card.appendChild(el('div', { class: 'pa-head' },
    el('span', { class: 'pa-av', style: `--ah:${avatarHue(label)}` }, (label[0] || '?').toUpperCase()),
    el('span', { class: 'pa-meta' },
      el('span', { class: 'pa-name' }, label,
        modeTag ? el('span', { class: 'pa-mode' }, modeTag) : null),
      el('span', { class: 'pa-sub' + (p.signedIn ? ' on' : '') }, subText)),
    el('span', { class: 'pa-dot' + (p.signedIn ? ' on' : ''), 'aria-hidden': 'true' })));

                                                                                
  const accts = Array.isArray(p.accounts) ? p.accounts.filter((a) => a && a.id) : [];
  if (accts.length > 1 || (accts.length === 1 && !accts[0].active)) {
    const rows = el('div', { class: 'pa-accts' });
    accts.forEach((a) => {
      const active = !!a.active;
      const title = a.email || a.label || label + ' account';
      const sub = [a.plan, a.role].filter(Boolean).join(' · ');
      rows.appendChild(el('button', {
        class: 'pa-acct' + (active ? ' on' : ''),
        disabled: (active || lockOthers) ? 'disabled' : null,
        onclick: () => beginProviderAction(p.id, 'provider.switch', { provider: p.id, accountId: a.id }),
      },
        el('span', { class: 'pa-acct-meta' },
          el('span', { class: 'pa-acct-name' }, title),
          sub ? el('span', { class: 'pa-acct-sub' }, sub) : null),
        active ? el('span', { class: 'da-chk', html: ICON.check }) : null));
    });
    card.appendChild(rows);
  }

                                                                                   
                                                                                  
  const device = state._providerDevice[p.id];
  const authUrl = (device && device.verificationUrl) || state._providerAuth[p.id];
  const safeAuthUrl = safeProviderAuthUrl(authUrl);
  if (device && !p.signedIn && (device.userCode || safeAuthUrl || device.status === 'pending' || device.status === 'error')) {
    const panel = el('div', { class: 'pa-device' + (device.status === 'error' ? ' err' : '') });
    if (device.userCode) {
      const codeBtn = el('button', {
        class: 'pa-device-code',
        type: 'button',
        'aria-label': 'Copy sign-in code ' + device.userCode,
        onclick: () => {
          haptic();
          const code = device.userCode;
          const done = () => showToast('success', 'Code copied', code);
          try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(code).then(done).catch(() => {
                try { window.prompt('Copy this code', code); } catch {}
              });
            } else {
              try { window.prompt('Copy this code', code); } catch {}
            }
          } catch {
            try { window.prompt('Copy this code', code); } catch {}
          }
        },
      }, device.userCode);
      panel.appendChild(codeBtn);
      panel.appendChild(el('div', { class: 'pa-device-caption' }, 'Tap code to copy'));
    }
    if (safeAuthUrl) {
      panel.appendChild(el('button', {
        class: 'pa-btn accent pa-device-open',
        type: 'button',
        onclick: () => { haptic(); try { window.open(safeAuthUrl, '_blank', 'noopener'); } catch {} },
      }, 'Open sign-in page'));
    }
    if (device.status === 'error') {
      panel.appendChild(el('div', { class: 'pa-device-wait err' },
        device.message || 'Sign-in failed or expired. Tap Sign in to try again.'));
    } else {
      panel.appendChild(el('div', { class: 'pa-device-wait' },
        el('span', { class: 'pa-device-pulse', 'aria-hidden': 'true' }),
        el('span', null, device.message || 'Waiting for you to finish…')));
    }
    card.appendChild(panel);
  } else if (safeAuthUrl && !p.signedIn) {
                                                                     
    card.appendChild(el('button', {
      class: 'pa-btn accent',
      onclick: () => { haptic(); try { window.open(safeAuthUrl, '_blank', 'noopener'); } catch {} },
    }, 'Continue on this phone'));
  }

                                                                                
                                                                             
                                                                                  
  if (p.supportsApiKey && !(device && !p.signedIn && device.status === 'pending')) {
    const input = el('input', {
      class: 'pa-key', type: 'password', autocomplete: 'off', autocapitalize: 'none',
      spellcheck: 'false', 'aria-label': label + ' API key',
      placeholder: (p.signedIn && p.mode === 'apikey') ? 'Replace API key' : 'Paste API key',
    });
    card.appendChild(el('div', { class: 'pa-keyrow' },
      input,
      el('button', {
        class: 'pa-btn', disabled: lockOthers ? 'disabled' : null,
        onclick: () => {
          const key = (input.value || '').trim();
          if (!key) { showToast('warn', 'No key entered', 'Paste your ' + label + ' API key first.'); return; }
          if (beginProviderAction(p.id, 'provider.apikey', { provider: p.id, key })) input.value = '';
        },
      }, 'Save')));
  }

                                                                    
  const actions = [];
  const devicePending = !!(device && device.status === 'pending' && !p.signedIn);
  if (p.canSignIn) {
    const signLabel = busy
      ? '…'
      : (p.signedIn
        ? (p.canAddAccount ? 'Add account' : 'Re-sign in')
        : (devicePending ? 'Restart sign-in' : 'Sign in'));
    actions.push(el('button', {
      class: 'pa-btn' + (p.signedIn || devicePending ? '' : ' accent'),
      disabled: lockOthers ? 'disabled' : null,
      onclick: () => beginProviderAction(p.id, 'provider.signin', { provider: p.id }),
    }, signLabel));
  }
  if (p.signedIn) {
    actions.push(el('button', {
      class: 'pa-btn quiet', disabled: lockOthers ? 'disabled' : null,
      onclick: () => beginProviderAction(p.id, 'provider.signout', { provider: p.id }),
    }, 'Sign out'));
  }
  if (actions.length) card.appendChild(el('div', { class: 'pa-actions' }, ...actions));

                                                                              
                                                                              
                                                 
  if (!(device && !p.signedIn)) {
    const hint = p.hint ||
      ((!p.signedIn && p.canSignIn && p.signInKind === 'oauth-desktop') ? 'Sign-in opens on your desktop.' : '');
    if (hint) card.appendChild(el('div', { class: 'pa-hint' }, hint));
  }
  return card;
}

                                                                                                        
                                                                            
                                                                          
function updateSectionNode() {
  const sec = el('div', { class: 'drawer-update' });
  state._drawerUpdate = sec;
  fillUpdateSection(sec);
  return sec;
}
function fillUpdateSection(sec) {
  if (!sec) return;
  const u = state.update || {};
  const online = state.desktop === 'online';
  sec.innerHTML = '';

  let tone = 'live', title = 'Up to date', sub = u.current ? ('v' + u.current + ' · live') : 'Live';
                                                                                 
                                                                                  
                                                                
  if (u.applying || u.state === 'updating') {
    tone = 'updating'; title = 'Updating & restarting…';
    sub = online
      ? ('Applying' + (u.latest ? ' v' + u.latest : '') + '. Your desktop will reconnect in a moment.')
      : 'Your desktop is restarting to finish the update…';
  } else if (!online) {
    tone = 'off'; title = 'Desktop offline';
    sub = u.current ? ('v' + u.current + ' · reconnect to update') : 'Reconnect to manage updates';
  } else if (u.state === 'error') {
    tone = 'error'; title = 'Update check failed'; sub = u.error || 'Could not reach the update channel.';
  } else if (u.hasUpdate) {
    tone = 'avail'; title = 'Update available';
    sub = 'v' + (u.current || '?') + '  →  v' + (u.latest || '?');
  }

  sec.appendChild(el('div', { class: 'upd-head ' + tone },
    el('span', { class: 'upd-dot' }),
    el('div', { class: 'upd-text' },
      el('div', { class: 'upd-title' }, title),
      el('div', { class: 'upd-sub' }, sub))));

  if (online && u.hasUpdate && !u.applying && u.state !== 'updating') {
    if (u.supported === false) {
      sec.appendChild(el('div', { class: 'upd-note' },
        'This desktop build predates phone updates. Apply this one from the desktop About panel. The phone button works for every update after.'));
    } else {
      sec.appendChild(el('button', { class: 'upd-btn', onclick: () => onApplyUpdate() },
        el('span', { class: 'upd-btn-ic', html: ICON.refresh }), 'Update & restart'));
    }
  } else if (online && (u.applying || u.state === 'updating')) {
    sec.appendChild(el('div', { class: 'upd-btn updating' },
      el('span', { class: 'upd-spin' }), 'Updating…'));
  } else if (online && u.state === 'error') {
    sec.appendChild(el('button', { class: 'upd-btn ghost', onclick: () => { haptic(); relay.send('update.status'); } }, 'Check again'));
  } else if (online) {
    sec.appendChild(el('button', { class: 'upd-check', onclick: () => { haptic(); relay.send('update.status'); showToast('info', 'Checking…', 'Asked your desktop to check for updates.'); } }, 'Check for updates'));
  }
}
function onApplyUpdate() {
  const u = state.update || {};
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Reconnect before updating.'); return; }
  if (u.supported === false) { showToast('warn', 'Update from desktop', 'Apply this one from the desktop; the phone button works for the next update.'); return; }
  haptic();
                                                                               
                                                                                 
  state.update = { ...u, applying: true, appliedFrom: u.current, state: 'updating' };
  refreshUpdateUI();
  relay.send('update.apply');
}
                                                         
function refreshUpdateUI() {
  if (state._drawerUpdate) fillUpdateSection(state._drawerUpdate);
  updateMenuBadge();
}
                                                                                 
                               
function updateMenuBadge() {
  const u = state.update || {};
  const show = !!u.hasUpdate && state.desktop === 'online';
  document.querySelectorAll('.hdr-btn.icon[aria-label="Menu"]').forEach((btn) => {
    btn.classList.toggle('has-update', show);
  });
}

                                                                                   
function openUsageWindowsSheet() {
  closeDrawer();
  openSheetNode((sheet, scrim) => {
    sheet.classList.add('usage-sheet');
    sheet.appendChild(el('h2', {}, 'Usage'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Measured rolling windows by provider and account. Missing quotas stay marked Not reported.'));
    const body = el('div', { class: 'usage-windows' });
    state._usageSheetOpen = body;
    renderUsageWindowsInto(body, false);
    sheet.appendChild(body);
    if (state.desktop === 'online') {
      try { relay.send('usage.accounts.get'); relay.send('usage.windows.get'); } catch {}
    }
                                                                                  
                                                                                 
                                                                       
    const tickResets = () => {
      for (const node of body.querySelectorAll('[data-reset-at]')) {
        const at = Number(node.getAttribute('data-reset-at'));
        if (!Number.isFinite(at) || at <= 0) continue;
        const prefix = node.getAttribute('data-reset-prefix') || '';
        const next = [prefix, fmtReset(at)].filter(Boolean).join(' · ');
        if (node.textContent !== next) node.textContent = next;
      }
    };
    const resetTicker = setInterval(tickResets, 1000);
    const orig = scrim.remove.bind(scrim);
    scrim.remove = () => {
      clearInterval(resetTicker);
      if (state._usageSheetOpen === body) state._usageSheetOpen = null;
      orig();
    };
  });
}

                                                                                
                                                                               
                                                                             
                                                                                
                                                                               
                                                                       
function cacheOpenMessages() {
  if (!state.openId) return;
  state.msgCache = state.msgCache || {};
  const next = (state.messages || []).slice(-200);
                                                                                    
                                                                              
                                                                                    
                                                                                      
                                                                                    
                                                                                     
                                                                                      
  const prev = state.msgCache[state.openId];
  state.msgCache[state.openId] = (next.length === 0 && Array.isArray(prev) && prev.length) ? prev : next;
                                                                                    
                                                                                
                                                                                  
                                                                                     
                                                                            
  state.agentCache = state.agentCache || {};
  state.agentCache[state.openId] = { agents: state.agents || {}, order: (state.agentOrder || []).slice() };
  persistOpenThread();                                                          
}

                                                                              
                                                                              
                                                                               
                                                                                
                         







const THREAD_LS_KEY = 'apex.openThread';
function persistOpenThread() {
  if (!state.openId) return;
  try {
                                                                                    
                                                                                    
                                                                                   
                                                            
    if (!(state.messages && state.messages.length)) {
      const cur = JSON.parse(localStorage.getItem(THREAD_LS_KEY) || 'null');
      if (cur && cur.sid === state.openId && Array.isArray(cur.msgs) && cur.msgs.length) return;
    }
    const cap = (v, n) => (typeof v === 'string' && v.length > n ? v.slice(0, n) : (v || ''));
    const msgs = (state.messages || []).slice(-200).map((m) => ({
                                                                     
                                                                    
      id: m.id, role: m.role,
      content: m.role === 'assistant' ? healRunawayRepetition(cap(m.content, 12000)) : cap(m.content, 12000),
      thinking: cap(m.thinking, 1500),
      thinkingMs: m.thinkingMs != null ? m.thinkingMs : null,
                                                                                   
                                                                                   
      _thinkStart: m._thinkStart != null ? m._thinkStart : null,
      thinkingStartedAt: m.thinkingStartedAt != null ? m.thinkingStartedAt : null,
                                                                                   
                                                                                      
      closed: !!m._closed,
      toolCalls: (m.toolCalls || []).slice(0, 50).map((t) => ({ name: t.name, summary: cap(t.summary, 200), callId: t.callId, done: !!t.done, seq: typeof t.seq === 'number' ? t.seq : null })),
      _roundBase: m._roundBase && typeof m._roundBase === 'object' && !m._closed ? {
        v: 2,
        epoch: Math.max(0, Number(m._roundBase.epoch) || 0),
        contentLength: Math.min(12_000, Math.max(0, Number(m._roundBase.contentLength) || 0)),
        thinkingLength: Math.min(1_500, Math.max(0, Number(m._roundBase.thinkingLength) || 0)),
        contentFullLength: Math.max(0, Number(m._roundBase.contentFullLength ?? m._roundBase.contentLength) || 0),
        thinkingFullLength: Math.max(0, Number(m._roundBase.thinkingFullLength ?? m._roundBase.thinkingLength) || 0),
        contentProjected: cap(
          typeof m._roundBase.contentProjected === 'string'
            ? m._roundBase.contentProjected
            : String(m.content || '').slice(0, Math.max(0, Number(m._roundBase.contentLength) || 0)),
          12_000,
        ),
        thinkingProjected: cap(
          typeof m._roundBase.thinkingProjected === 'string'
            ? m._roundBase.thinkingProjected
            : String(m.thinking || '').slice(0, Math.max(0, Number(m._roundBase.thinkingLength) || 0)),
          1_500,
        ),
        projectedToolCount: Math.max(0, Math.min(
          50,
          Number(m._roundBase.projectedToolCount ?? m._roundBase.toolCallCount ?? m._roundBase.toolCallIds?.length ?? 0) || 0,
        )),
        toolCallCount: Math.max(0, Number(m._roundBase.toolCallCount ?? m._roundBase.projectedToolCount ?? 0) || 0),
        thinkingStartedAt: m._roundBase.thinkingStartedAt != null ? m._roundBase.thinkingStartedAt : null,
        thinkingMs: m._roundBase.thinkingMs != null ? m._roundBase.thinkingMs : null,
        thinkStart: m._roundBase.thinkStart != null ? m._roundBase.thinkStart : null,
      } : null,
      usage: m.usage || null, steered: !!m.steered, ts: m.ts || 0,
      sharedContext: m.sharedContext && typeof m.sharedContext === 'object' ? { ...m.sharedContext } : null,
      attachments: (m.attachments || []).map((a) => ({ name: a && a.name, mime: a && a.mime })),
                                                                               
      level: m.role === 'app-error' ? m.level : undefined,
      code: m.role === 'app-error' ? m.code : undefined,
    }));
    const liveTail = [...(state.messages || [])].reverse().find((m) => m && m.role === 'assistant' && !m._closed);
    const live = state.streaming ? {
      streaming: true,
      turnId: state.activeTurnId != null ? state.activeTurnId : null,
      assistantId: liveTail && liveTail.id != null ? liveTail.id : null,
      thinkingStartedAt: liveTail && liveTail.thinkingStartedAt != null
        ? liveTail.thinkingStartedAt
        : (liveTail && liveTail._thinkStart != null ? liveTail._thinkStart : null),
    } : null;
    localStorage.setItem(THREAD_LS_KEY, JSON.stringify({ sid: state.openId, ts: Date.now(), msgs, live }));
  } catch {}
}
function loadPersistedThread(sid) {
  try {
    const o = JSON.parse(localStorage.getItem(THREAD_LS_KEY) || 'null');
    if (!o || o.sid !== sid || !Array.isArray(o.msgs) || !o.msgs.length) return null;
                                                                                  
                                                                                    
                                                                                  
    return o.msgs.map((m) => {
      const n = normMsg(m);
      if (n.role === 'assistant') n._closed = m.closed === false ? false : true;
      return n;
    });
  } catch { return null; }
}
function loadPersistedLiveState(sid) {
  try {
    const o = JSON.parse(localStorage.getItem(THREAD_LS_KEY) || 'null');
    if (!o || o.sid !== sid || !o.live || o.live.streaming !== true) return null;
    return {
      streaming: true,
      turnId: o.live.turnId != null ? o.live.turnId : null,
      assistantId: o.live.assistantId != null ? o.live.assistantId : null,
      thinkingStartedAt: Number.isFinite(Number(o.live.thinkingStartedAt)) && Number(o.live.thinkingStartedAt) > 0
        ? Number(o.live.thinkingStartedAt) : null,
    };
  } catch { return null; }
}

                                                                              
  
                                                                            
                                                                           
                                                                               
                                                                               
                                                                        
  
                                                                                 
                                                                          
                                                                              
                                                                             
                                                                               
                                                                              
                                                                           
  
                                                                               
                                                                              
                                                       
   
const OUTBOX_LS_KEY = 'apex.outbox.v1';
const OUTBOX_MAX_SESSIONS = 20;
const OUTBOX_MAX_ITEMS_PER_SESSION = 50;
const OUTBOX_MAX_BYTES = 2 * 1024 * 1024;                                                                   
let outboxDurable = true;                                                                                             
                                                                         
                                                                                
                                                                                
                                                                               
let outboxLoaded = false;

function outboxRecordFor(item) {
                                                                                
                                                                               
                                                       
  const atts = Array.isArray(item.atts) ? item.atts : [];
  return {
    id: item.id,
    text: typeof item.text === 'string' ? item.text.slice(0, 16000) : '',
    deliveryId: item._deliveryId || item._priorDeliveryId || null,
    attNames: atts.map((a) => String((a && a.name) || 'attachment')).slice(0, 8),
    attCount: atts.length,
  };
}

function persistOutbox() {
  try {
    const sessions = {};
    const source = { ...(state.queuesBySession || {}) };
    if (state.openId) source[state.openId] = state.queue || [];
    let budget = OUTBOX_MAX_BYTES;
    for (const sid of Object.keys(source).slice(0, OUTBOX_MAX_SESSIONS)) {
      const items = (source[sid] || []).slice(0, OUTBOX_MAX_ITEMS_PER_SESSION).map(outboxRecordFor);
      if (!items.length) continue;
      const encoded = JSON.stringify(items);
      if (encoded.length > budget) break;                                                         
      budget -= encoded.length;
      sessions[sid] = items;
    }
    if (!Object.keys(sessions).length) {
      if (!outboxLoaded) return;                                                                          
      localStorage.removeItem(OUTBOX_LS_KEY);
      outboxDurable = true;
      return;
    }
    localStorage.setItem(OUTBOX_LS_KEY, JSON.stringify({ v: 1, at: Date.now(), sessions }));
    outboxDurable = true;
  } catch (error) {
                                                                                 
                                                                               
    if (outboxDurable) {
      outboxDurable = false;
      showToast('warn', 'Queue is memory-only', 'This browser refused to save queued messages. They will be lost if the app reloads.');
    }
  }
}

function loadOutbox() {
  outboxLoaded = true;
  try {
    const parsed = JSON.parse(localStorage.getItem(OUTBOX_LS_KEY) || 'null');
    if (!parsed || parsed.v !== 1 || !parsed.sessions) return;
    const restored = {};
    let items = 0;
    for (const sid of Object.keys(parsed.sessions)) {
      const list = Array.isArray(parsed.sessions[sid]) ? parsed.sessions[sid] : [];
      const mapped = list.filter((r) => r && typeof r.id === 'string').map((r) => ({
        id: r.id,
        text: typeof r.text === 'string' ? r.text : '',
        atts: [],
                                                                             
                                                                             
                                                        
        _priorDeliveryId: r.deliveryId || null,
        _restored: true,
        _lostAttachments: Number(r.attCount) > 0 ? (r.attNames || []) : null,
      }));
      if (mapped.length) { restored[sid] = mapped; items += mapped.length; }
    }
    if (!items) return;
    state.queuesBySession = { ...(state.queuesBySession || {}), ...restored };
    const lostAtts = Object.values(restored).flat().filter((i) => i._lostAttachments && i._lostAttachments.length);
    showToast('info', 'Restored queued messages',
      `${items} queued message${items === 1 ? '' : 's'} survived the reload.`
      + (lostAtts.length ? ' Attachments must be re-added.' : ''));
  } catch {
                                                                 
  }
}

                                                                         
                                                                              
                                                                              
                                                                          
function newestAssistantIndexByTimestamp(messages) {
  if (!Array.isArray(messages)) return -1;
  let best = -1, bestTs = -Infinity;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m || m.role !== 'assistant') continue;
    const ts = Number(m.ts);
    const score = Number.isFinite(ts) && ts > 0 ? ts : -Infinity;
    if (best < 0 || score > bestTs || (score === bestTs && i > best)) {
      best = i; bestTs = score;
    }
  }
  return best;
}

function credibleActiveAssistantId(messages, advertisedId) {
  const newestIdx = newestAssistantIndexByTimestamp(messages);
  if (newestIdx < 0) return advertisedId != null ? advertisedId : null;
  const newest = messages[newestIdx];
  const advertised = advertisedId != null
    ? messages.find((m) => m && m.role === 'assistant' && m.id === advertisedId)
    : null;
  if (!advertised || Number(newest.ts) > Number(advertised.ts)) return newest.id != null ? newest.id : advertisedId;
  return advertisedId;
}

function enforceActiveAssistantIdentity(messages, activeStreaming, activeAssistantId) {
  if (!activeStreaming || activeAssistantId == null || !Array.isArray(messages)) return false;
  const active = messages.find((m) => m && m.role === 'assistant' && m.id === activeAssistantId);
  if (!active) return false;
  for (const m of messages) {
    if (!m || m.role !== 'assistant') continue;
    if (m === active) delete m._closed;
    else m._closed = true;
  }
  return true;
}

                                                                            
                                                                                  
                                                                                   
function restoreOpenLiveState(meta, persistedLive) {
  meta = meta || {};
  const liveMeta = meta.streaming === true
    ? { ...(persistedLive || {}), ...meta, streaming: true }
    : (meta.streaming == null ? persistedLive : null);
  if (!liveMeta || !shouldApplyLiveFrame(true, liveMeta.turnId, liveMeta)) return false;
  state.streaming = true;
  if (liveMeta.turnId != null) state.activeTurnId = liveMeta.turnId;
  const credibleId = credibleActiveAssistantId(state.messages, liveMeta.assistantId);
  const liveAssistant = credibleId != null ? assistantMessageById(credibleId) : null;
  if (liveAssistant && liveAssistant.thinkingMs == null) {
    liveAssistant._closed = false;
    adoptThinkingStartedAt(liveAssistant, liveMeta.thinkingStartedAt);
    enforceActiveAssistantIdentity(state.messages, true, liveAssistant.id);
  }
  return true;
}

                                                                       
                                                                             
                                                                                



function sessionOpenParams(id, authoritative = false) {
                                                                                   
                                                                                 
                                                                                  
                                                                                    
                                                                             
  const wantAuthority = authoritative === true;
  return {
    sessionId: id,
    histChunk: 1,
    wantFull: wantAuthority ? 1 : ((id && state.histComplete[id]) ? 0 : 1),
    authoritative: wantAuthority ? 1 : 0,
    since: (id && state._lastDeltaTs[id]) || 0,
    sinceSequence: (id && state._lastDeltaSequence[id]) || 0,
    historyRevision: (id && state.historyRevision[id]) || 0,
  };
}

function openChat(id) {
                                                                               
                                                                           
  if (state.screen !== 'chat') _navDir = 'push';
  closeStopSheet();                                                                      
                                                                              
                                                                                 
                                                                                  
                                                                                  
                                                                                
                                                                          
  const sameChat = state.openId != null && state.openId === id;
  if (state.openId && state.openId !== id) {
    cacheOpenMessages();                                    
                                                                                   
                                                                                  
    if (state.queue.length) { state.queuesBySession = state.queuesBySession || {}; state.queuesBySession[state.openId] = state.queue.slice(); }
  }
  state.openId = id;
                                                                                  
                                           
  if (!sameChat) state.chatWsOpen = false;
  state.msgCache = state.msgCache || {};
  const persistedLive = loadPersistedLiveState(id);
                                                                                
                                                                                  
                                                                              
                                                                               
                                                                                      
                                                                                           
                                                                                      
                                                                      
                                                                                  
                                                                                        
                                                                                        
                                                                                          
  {
    const cached = (state.msgCache[id] && state.msgCache[id].length) ? state.msgCache[id] : null;
    const persisted = loadPersistedThread(id);
    const pick = (cached && persisted) ? (persisted.length > cached.length ? persisted : cached) : (cached || persisted || []);
    replaceMessages(pick.slice());
  }
                                                                                  
                                                                                   
                                                                           
  state._histLoading = true;
  state.streaming = false;
  state._stopTs = 0;                                                          
  state._metaStreamTs = 0;
  if (!sameChat) {
                                                                                      
    state.activeTurnId = null;
    state.lastFinalizedTurnId = null;
                                                                                  
                                                                                   
                                                                                    




  }
  clearStuckWatchdog();                                                                           
                                                                                  
                                                                                   
                                                                                    
                                                                                        
  if (!sameChat) {
    state.queuesBySession = state.queuesBySession || {};
    state.queue = state.queuesBySession[id] ? state.queuesBySession[id].slice() : [];
    delete state.queuesBySession[id];
  }
                                                                                 
  state.todos = [];
  state.planOpen = false;
                                                                                     
                                                                                     
                                                                                     
                                                                                 
                                                                                        
  state.agentCache = state.agentCache || {};
  const _ac = state.agentCache[id];
  if (_ac && _ac.agents) {
    state.agents = _ac.agents;
    state.agentOrder = Array.isArray(_ac.order) ? _ac.order.slice() : [];
  } else if (!sameChat) {
    state.agents = {};
    state.agentOrder = [];
  }                                                                                       
  state.screen = 'chat';
  const meta = state.sessions.find((s) => s.id === id) || {};
                                                                                
                                                                            
                                                                                
  reconcileWorkersRoster(id, meta.workers);
  state.openModel = meta.model || state.defaultModel;
  state.openEffort = canonicalEffort(meta.effort) || null;
  const openedFastTruth = normalizedFastFlags(state.openModel, meta.fast, meta.fastMode);
  state.openFast = openedFastTruth.fast;
  state.openFastMode = openedFastTruth.fastMode;
                                                                                    
                                                                                   
                                                                                    
                                                                                  
  restoreOpenLiveState(meta, persistedLive);
  markSeen(id, meta.updatedAt);                                                   
  relay.send('session.open', sessionOpenParams(id, true));
                                                                                
                                                                                 
                                                                             
                                                                                







  clearTimeout(state._histLoadTimer);
  state._histRetriedFor = null;
  const armHistFallback = (ms) => {
    clearTimeout(state._histLoadTimer);
    state._histLoadTimer = setTimeout(() => {
      if (state.openId !== id || !state._histLoading) return;                          
      const live = relay.ws && relay.ws.readyState === 1;
      if (live && state._histRetriedFor !== id) {
        state._histRetriedFor = id;                                                  
        relay.send('session.open', sessionOpenParams(id, true));
        armHistFallback(6000);
        return;
      }
      state._histLoading = false; renderThread();                                           
    }, ms);
  };
  armHistFallback(4000);
  renderChat();
}

function backToChats() {
  if (state.openId) {
    cacheOpenMessages();
                                                                                      
    if (state.queue.length) { state.queuesBySession = state.queuesBySession || {}; state.queuesBySession[state.openId] = state.queue.slice(); }
    relay.send('session.close', { sessionId: state.openId });
  }
  resetOpenChatStreamingState();
  state.openId = null;
  state.queue = []; renderQueueChips();                                                     
  _navDir = 'pop';                                                                    
  showChats();
}

function resetOpenChatStreamingState() {
  state.streaming = false;
  state.activeTurnId = null;
  clearTimeout(state._composerAckTimer);
  state._composerSendPending = null;
                                                                             
                                                                             
                                                                             
  state._unconfirmedSend = null;
  if (composerInput) composerInput.disabled = false;
  setComposerStreaming(false);
  removeWorkingIndicator(threadEl);
  stopThinkTicker();
}

let threadEl = null, stickBottom = true, suppressScrollEval = false;
                                                                            
                                                                              
                                      
                                                                                    
                                                                            
let workingIndEl = null;
function workingIndicatorNode() {
  const node = el('div', { class: 'msg assistant working-ind' });
  const bubble = el('div', { class: 'bubble empty-stream working-status' });
  bubble.appendChild(liquidGlassStatus('queued', 'compact'));
  node.appendChild(bubble);
  return node;
}
function syncWorkingIndicator(thread) {
  const msgs = state.messages;
  const lastMsg = msgs[msgs.length - 1];
                                                                                   
                                                                              
                                                                                    
                                                                
  let openAsst = false;
  for (let i = msgs.length - 1; i >= 0; i--) { const m = msgs[i]; if (m && m.role === 'assistant') { openAsst = !m._closed; break; } }
  const show = state.streaming && lastMsg && lastMsg.role === 'user' && !openAsst;
  const present = workingIndEl && workingIndEl.parentNode === thread;
  if (show && !present) { workingIndEl = workingIndicatorNode(); thread.appendChild(workingIndEl); }
  else if (!show && present) { thread.removeChild(workingIndEl); workingIndEl = null; }
}
function removeWorkingIndicator(thread) {
  if (workingIndEl && workingIndEl.parentNode === thread) thread.removeChild(workingIndEl);
  workingIndEl = null;
}

function renderChat() {
  const meta = state.sessions.find((s) => s.id === state.openId) || {};
  threadEl = el('div', { class: 'body chat-body' });
  const thread = el('div', { class: 'thread chat-thread' });
  threadEl.appendChild(thread);
  threadEl._thread = thread;

  threadEl.addEventListener('scroll', () => {
                                                                              
                                                                             
                                                                
    if (suppressScrollEval) return;
    const nearBottom = threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 80;
    stickBottom = nearBottom;
    updateJumpLatest();
  }, { passive: true });

                                                                              
                                                                             
                                             
  const jumpWrap = el('div', { class: 'jump-latest-wrap' },
    el('button', { class: 'jump-latest', id: 'jump-latest', type: 'button', 'aria-label': 'Jump to latest',
      onclick: () => { haptic(); stickBottom = true; scrollThread(); updateJumpLatest(); } },
      el('span', { class: 'jump-latest-ic' }, '↓'),
      el('span', { class: 'jump-latest-label' }, 'Latest')));

                                                                               
                                                                                
                                                                           
                                                                                  
  const header = el('div', { class: 'hdr hdr-chat' },
    el('div', { class: 'hdr-row' },
      el('button', { class: 'hdr-btn icon', onclick: () => { haptic(); backToChats(); }, html: ICON.back, 'aria-label': 'Back' }),
      el('button', { class: 'chat-id', onclick: () => { haptic(); openControlsSheet(); }, 'aria-label': 'Session controls' },
        el('div', { class: 'chat-id-title' }, meta.title || 'Chat'),
        chatHeaderSubNode(meta),
      ),
      el('div', { class: 'hdr-actions' },
        isElxrSession(meta) && el('button', { class: 'hdr-btn icon elxr-hdr-btn', onclick: () => { haptic(); openElxrPanel(); }, html: ICON.shield, 'aria-label': 'ELXR control panel' }),
        el('button', { class: 'hdr-btn icon', onclick: () => { haptic(); showBrowserView(); }, html: ICON.globe, 'aria-label': 'Browser' }),
        chatCompactButtonNode(),
        chatContextMeterNode(),
      ),
    ),
                                                                                      
                                                                                      
                                
    chatWorkspaceNode(meta),
  );

  const plan = planStripNode();
  const ask = askBannerNode();
  const rl = rateLimitBannerNode();

                                                                                      
  mount([header, agentsBadgeNode(), plan, ask, rl, threadEl, jumpWrap, composerNode()], true);
  renderThread(true);
}

                                                                                
                                                                               
function chatHeaderSubNode(meta) {
  const sub = el('div', { class: 'chat-id-sub', id: 'chat-hdr-sub' });
  fillChatHeaderSub(sub, meta);
  return sub;
}
function fillChatHeaderSub(sub, meta) {
  sub = sub || $('#chat-hdr-sub');
  if (!sub) return;
  meta = meta || state.sessions.find((s) => s.id === state.openId) || {};
  const model = state.openModel || meta.model;
  const bits = [];
  if (model) bits.push(shortModel(model));
  if (state.openEffort) bits.push(effortLabel(providerOf(model), state.openEffort));
  const fastTruth = normalizedFastFlags(model, state.openFast, state.openFastMode);
  if (fastTruth.on) bits.push(fastTruth.label);
  const t = relTime(meta.updatedAt);
  if (t) bits.push(t);
  sub.innerHTML = '';
                                                                                        
  const dot = el('span', { class: 'chat-id-dot dot' });
  dot.setAttribute('data-state', state.streaming ? 'working' : 'idle');
  sub.appendChild(dot);
  sub.appendChild(el('span', { class: 'chat-id-sub-txt' }, bits.join(' · ') || 'Tap to configure'));
}
function updateChatHeaderChips() { fillChatHeaderSub($('#chat-hdr-sub')); fillChatWorkspace($('#chat-ws')); fillChatContextMeter(); }

                                                                                 
                                                                                  
                                                                                   
                                                                                  
                                                                                     
                                                                                    
function chatWorkspaceNode(meta) {
  const wrap = el('div', { class: 'chat-ws', id: 'chat-ws' });
  fillChatWorkspace(wrap, meta);
  return wrap;
}
function fillChatWorkspace(wrap, meta) {
  wrap = wrap || $('#chat-ws');
  if (!wrap) return;
  meta = meta || state.sessions.find((s) => s.id === state.openId) || {};
  const dir = typeof meta.workspaceDir === 'string' ? meta.workspaceDir.trim() : '';
  wrap.innerHTML = '';
                                                                             
  if (!dir) { wrap.removeAttribute('data-open'); return; }
  const open = !!state.chatWsOpen;
  const name = baseName(dir);
  const chip = el('button', {
    class: 'chat-ws-chip', type: 'button',
    'aria-expanded': open ? 'true' : 'false',
    'aria-label': 'Workspace ' + name + ', tap for the full folder path',
    onclick: () => { haptic(); state.chatWsOpen = !state.chatWsOpen; fillChatWorkspace(wrap, meta); },
  },
    el('span', { class: 'chat-ws-ic', 'aria-hidden': 'true', html: ICON.folder || '' }),
    el('span', { class: 'chat-ws-name mono' }, name),
    el('span', { class: 'chat-ws-chev', 'aria-hidden': 'true' }, '›'));
  wrap.appendChild(chip);
  if (!open) { wrap.removeAttribute('data-open'); return; }
  wrap.setAttribute('data-open', 'true');
                                                                                
                                                                                
  wrap.appendChild(el('div', { class: 'chat-ws-full' },
    el('span', { class: 'chat-ws-path mono' }, dir),
    el('button', {
      class: 'chat-ws-copy', type: 'button', 'aria-label': 'Copy workspace path',
      onclick: (e) => { e.stopPropagation(); copyToClipboard(dir, e.currentTarget); },
    }, 'Copy')));
}

                                                                      
                                                                              
                                                                               
                                                     
                                                                               
                                                                        
                                                                          
                                                                            
                                                                     
                                                                              
const RUNAWAY_TAG_RUN_RE = /(?:<\/parameter>(?:"\})?[ \t]*(?:\r?\n)?){3,}/g;
function healRunawayRepetition(text) {
  if (!text || typeof text !== 'string' || text.length < 36) return text;
  let out = text;
  if (out.indexOf('</parameter>') !== -1) {
    out = out.replace(RUNAWAY_TAG_RUN_RE, (run) => (run.split('</parameter>').length - 1 >= 3 ? '' : run));
    out = out.replace(/[ \t]+$/, '');
  }
  const n = out.length;
  let bestSpan = 0, bestUnitLen = 0;
  const maxUnit = Math.min(128, Math.floor(n / 2));
  for (let L = 1; L <= maxUnit; L++) {
    let eq = true;
    for (let i = 0; i < L; i++) { if (out.charCodeAt(n - 1 - i) !== out.charCodeAt(n - 1 - L - i)) { eq = false; break; } }
    if (!eq) continue;
    let count = 0, pos = n;
    while (pos - L >= 0) {
      let ok = true;
      for (let i = 0; i < L; i++) { if (out.charCodeAt(pos - L + i) !== out.charCodeAt(n - L + i)) { ok = false; break; } }
      if (!ok) break;
      count++; pos -= L;
    }
    const span = count * L;
    const unit = out.slice(n - L);
    let degenerate = false;
    if (unit.trim()) { const c0 = unit[0]; for (let i = 1; i < L; i++) { if (unit[i] !== c0) { degenerate = true; break; } } }
    if (((degenerate && L >= 4 && count >= 8) || span >= 256) && span > bestSpan) { bestSpan = span; bestUnitLen = L; }
  }
  if (bestSpan > 0) out = out.slice(0, n - bestSpan + bestUnitLen);
  return out;
}

                                                                             
                                                                                 
                                                                                
                                                                          
function plausibleThinkingStart(startedAt, messageTs) {
  const n = Number(startedAt);
  if (!Number.isFinite(n) || n <= 0 || n > Date.now() + 5 * 60 * 1000) return false;
  const ts = Number(messageTs);
  return !Number.isFinite(ts) || ts <= 0 || n >= ts - 5 * 60 * 1000;
}

function normMsg(m) {
                                                                              
                                                                              
  const toolCalls = (m.toolCalls || []).map((t) => {
                                                                                  
                                                                                 
                                                                          
    const explicit = phoneExplicitToolOutcome(t.result);
    return {
      name: t.name, summary: t.summary, callId: t.callId,
      done: t.done != null ? !!t.done : false,
      seq: typeof t.seq === 'number' ? t.seq : null,
      ...(typeof t.ok === 'boolean' ? { ok: t.ok } : typeof explicit.ok === 'boolean' ? { ok: explicit.ok } : {}),
      ...(typeof t.verified === 'boolean' ? { verified: t.verified } : typeof explicit.verified === 'boolean' ? { verified: explicit.verified } : {}),
    };
  });
                                                                                   
                                                                                     
                                                                                     
                                                                                       
                                                                                     
                                                                                   
                                            
  const out = {
    id: m.id || 'm' + Math.random().toString(36).slice(2),
    role: m.role,
                                                                            
                                                                        
    content: m.role === 'assistant' ? healRunawayRepetition(m.content || '') : (m.content || ''),
    thinking: m.thinking || '',
    thinkingMs: m.thinkingMs != null ? m.thinkingMs : null,
    toolCalls,
    usage: m.usage || null,
                                                                                    
                                                                                   
                                                                
    steered: !!m.steered,
    sharedContext: m.sharedContext && typeof m.sharedContext === 'object' ? { ...m.sharedContext } : null,
    attachments: m.attachments || [],
    ts: m.ts || Date.now(),
  };
  if (m._thinkStart != null) out._thinkStart = Number(m._thinkStart);
  if (m.thinkingStartedAt != null) out.thinkingStartedAt = Number(m.thinkingStartedAt);
                                                                               
                                                                       
  if (!plausibleThinkingStart(out._thinkStart, out.ts)) delete out._thinkStart;
  if (!plausibleThinkingStart(out.thinkingStartedAt, out.ts)) delete out.thinkingStartedAt;
                                                                                
                                                                                     
  if (m.role === 'app-error') { out.level = m.level; out.code = m.code; out._closed = true; }
                                                                                    
                                                                               
  if (out.thinkingStartedAt != null && (out._thinkStart == null || out.thinkingStartedAt < out._thinkStart)) {
    out._thinkStart = out.thinkingStartedAt;
  }
  const incomingRoundBase = m.roundBase && typeof m.roundBase === 'object'
    ? m.roundBase
    : m._roundBase;
  const normalizedRoundBase = normalizeAssistantRoundBase(incomingRoundBase, out);
  if (normalizedRoundBase) out._roundBase = normalizedRoundBase;
  return out;
}

function normalizeAssistantRoundBase(roundBase, assistant) {
  if (!roundBase || typeof roundBase !== 'object') return undefined;
  const contentLength = String(assistant.content || '').length;
  const thinkingLength = String(assistant.thinking || '').length;
  const fullContentLength = Math.max(0, Number(
    roundBase.contentFullLength != null ? roundBase.contentFullLength : roundBase.contentLength,
  ) || 0);
  const fullThinkingLength = Math.max(0, Number(
    roundBase.thinkingFullLength != null ? roundBase.thinkingFullLength : roundBase.thinkingLength,
  ) || 0);
  const rawContentProjection = typeof roundBase.contentProjected === 'string'
    ? roundBase.contentProjected
    : undefined;
  const rawThinkingProjection = typeof roundBase.thinkingProjected === 'string'
    ? roundBase.thinkingProjected
    : undefined;
  const contentProjected = rawContentProjection != null && rawContentProjection.length <= contentLength
    ? rawContentProjection
    : undefined;
  const thinkingProjected = rawThinkingProjection != null && rawThinkingProjection.length <= thinkingLength
    ? rawThinkingProjection
    : undefined;
  const legacyToolCount = Array.isArray(roundBase.toolCallIds) ? roundBase.toolCallIds.length : 0;
  const projectedToolCount = Math.max(0, Math.min(
    (assistant.toolCalls || []).length,
    Number(roundBase.projectedToolCount ?? roundBase.toolCallCount ?? legacyToolCount) || 0,
  ));
  return {
    v: 2,
    epoch: Math.max(0, Number(roundBase.epoch) || 0),
    contentLength: Math.min(contentLength, Math.max(0, Number(roundBase.contentLength) || fullContentLength)),
    thinkingLength: Math.min(thinkingLength, Math.max(0, Number(roundBase.thinkingLength) || fullThinkingLength)),
    contentFullLength: fullContentLength,
    thinkingFullLength: fullThinkingLength,
    ...(contentProjected != null ? { contentProjected } : {}),
    ...(thinkingProjected != null ? { thinkingProjected } : {}),
    projectedToolCount,
    toolCallCount: Math.max(0, Number(roundBase.toolCallCount ?? projectedToolCount) || 0),
    thinkingStartedAt: roundBase.thinkingStartedAt,
    thinkingMs: roundBase.thinkingMs,
    thinkStart: roundBase.thinkStart,
  };
}

function captureAssistantRoundBase(assistant) {
  const previous = assistant._roundBase;
  const toolCalls = assistant.toolCalls || [];
  if (toolCalls.some((toolCall) => toolCall.done !== true)) {
    if (!previous) {
      assistant._roundBase = {
        v: 2,
        epoch: 0,
        contentLength: 0,
        thinkingLength: 0,
        contentFullLength: 0,
        thinkingFullLength: 0,
        projectedToolCount: 0,
        toolCallCount: 0,
      };
    }
    return;
  }
  const candidate = {
    v: 2,
    contentLength: String(assistant.content || '').length,
    thinkingLength: String(assistant.thinking || '').length,
    contentFullLength: String(assistant.content || '').length,
    thinkingFullLength: String(assistant.thinking || '').length,
    thinkingStartedAt: assistant.thinkingStartedAt,
    thinkingMs: assistant.thinkingMs,
    thinkStart: assistant._thinkStart,
    projectedToolCount: toolCalls.length,
    toolCallCount: toolCalls.length,
  };
  const same = !!previous
    && previous.contentLength === candidate.contentLength
    && previous.thinkingLength === candidate.thinkingLength
    && previous.thinkingStartedAt === candidate.thinkingStartedAt
    && previous.thinkingMs === candidate.thinkingMs
    && Number(previous.toolCallCount ?? previous.projectedToolCount ?? 0) === candidate.toolCallCount;
  candidate.epoch = same && Number(previous.epoch) > 0
    ? Number(previous.epoch)
    : Math.max(0, Number(previous?.epoch) || 0) + 1;
  assistant._roundBase = candidate;
}

function rollbackAssistantToRoundBase(assistant, expectedEpoch) {
  const base = assistant._roundBase || {
    v: 2,
    epoch: 0,
    contentLength: 0,
    thinkingLength: 0,
    thinkingStartedAt: undefined,
    thinkingMs: undefined,
    thinkStart: undefined,
    projectedToolCount: 0,
  };
  if (expectedEpoch != null && Number(base.epoch) !== Number(expectedEpoch)) return false;
  const content = String(assistant.content || '');
  const thinking = String(assistant.thinking || '');
  assistant.content = typeof base.contentProjected === 'string'
    ? base.contentProjected
    : content.slice(0, Math.max(0, Number(base.contentLength) || 0));
  assistant.thinking = typeof base.thinkingProjected === 'string'
    ? base.thinkingProjected
    : thinking.slice(0, Math.max(0, Number(base.thinkingLength) || 0));
  assistant.thinkingStartedAt = base.thinkingStartedAt;
  assistant.thinkingMs = base.thinkingMs;
  assistant._thinkStart = base.thinkStart;
  const legacyToolCount = Array.isArray(base.toolCallIds) ? base.toolCallIds.length : 0;
  const toolCount = Math.max(0, Math.min(
    (assistant.toolCalls || []).length,
    Number(base.projectedToolCount ?? base.toolCallCount ?? legacyToolCount) || 0,
  ));
  assistant.toolCalls = (assistant.toolCalls || []).slice(0, toolCount);
  return true;
}

function selectAssistantRoundBase(incoming, local, assistant, preference) {
  const incomingBase = normalizeAssistantRoundBase(incoming, assistant);
  const localBase = normalizeAssistantRoundBase(local, assistant);
  if (!incomingBase) return localBase;
  if (!localBase) return incomingBase;
  const localPreference = preference && typeof preference === 'object'
    ? preference
    : { content: !!preference, thinking: !!preference, tools: !!preference };
  const preferLocal = !!(localPreference.content || localPreference.thinking || localPreference.tools);
  const incomingEpoch = Math.max(0, Number(incomingBase.epoch) || 0);
  const localEpoch = Math.max(0, Number(localBase.epoch) || 0);
  const selected = incomingEpoch > localEpoch
    ? incomingBase
    : localEpoch > incomingEpoch
      ? localBase
      : preferLocal ? localBase : incomingBase;
  const alternate = selected === incomingBase ? localBase : incomingBase;
  const selectedIsIncoming = selected === incomingBase;
  const selectedFullCount = Math.max(0, Number(
    selected.toolCallCount ?? selected.projectedToolCount ?? 0,
  ) || 0);
  const selectedProjectedCount = Math.max(0, Number(selected.projectedToolCount) || 0);
  const alternateProjectedCount = selectedIsIncoming && localPreference.tools
    ? Math.max(0, Number(alternate.projectedToolCount) || 0)
    : 0;
  const representedCommittedCount = Math.max(0, Math.min(
    (assistant.toolCalls || []).length,
    selectedFullCount,
    Math.max(selectedProjectedCount, alternateProjectedCount),
  ));
  const contentProjected = selectedIsIncoming && localPreference.content
    && typeof selected.contentProjected !== 'string'
    && typeof alternate.contentProjected === 'string'
    ? alternate.contentProjected
    : selected.contentProjected;
  const thinkingProjected = selectedIsIncoming && localPreference.thinking
    && typeof selected.thinkingProjected !== 'string'
    && typeof alternate.thinkingProjected === 'string'
    ? alternate.thinkingProjected
    : selected.thinkingProjected;
  return representedCommittedCount === selectedProjectedCount
    && contentProjected === selected.contentProjected
    && thinkingProjected === selected.thinkingProjected
    ? selected
    : {
        ...selected,
        projectedToolCount: representedCommittedCount,
        ...(contentProjected != null ? { contentProjected } : {}),
        ...(thinkingProjected != null ? { thinkingProjected } : {}),
      };
}

                                                                                  
                                                                                 
                                                                        
function localMsg(init) { const m = normMsg(init); m._local = true; return m; }

                                                                             
                                                                                 
                                                                                  
                                                                                  
                                                                                  
                         
function attachmentNode(a) {
  a = a || {};
  const src = a.dataUrl || a.url || a.src || '';
  const mime = String(a.mime || a.type || '').toLowerCase();
  const name = a.name || a.filename || 'attachment';
  const isImage = mime.startsWith('image/') || /^data:image\//.test(src) || /\.(png|jpe?g|gif|webp|bmp|svg|heic|heif|avif)$/i.test(name);
  const isVideo = mime.startsWith('video/') || /^data:video\//.test(src) || /\.(mp4|mov|webm|m4v|avi|mkv)$/i.test(name);
  const isAudio = a.type === 'audio' || mime.startsWith('audio/') || /^data:audio\//.test(src) || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(name);
  if (isImage && src) {
    const image = el('img', { class: 'msg-att', src, alt: name, loading: 'lazy',
      role: 'button', tabindex: '0', 'aria-label': 'Open ' + name,
      onclick: () => { haptic(); openLightbox(src, name); } });
    image.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); haptic(); openLightbox(src, name); }
    });
    return image;
  }
  if (isVideo && src) {
    return el('video', { class: 'msg-att msg-att-vid', src, controls: true, preload: 'metadata', playsinline: true, 'aria-label': 'Video attachment: ' + name });
  }
  if (isAudio && src) {
    return el('audio', { class: 'msg-att-audio', src, controls: true, preload: 'metadata', 'aria-label': 'Audio attachment: ' + name });
  }
                                                                        
  const icon = isVideo ? '🎬' : isAudio ? '🔊' : isImage ? '🖼️' : '📎';
  const chip = el('div', { class: 'msg-att-chip' + (src ? ' tappable' : '') },
    el('span', { class: 'msg-att-ic' }, icon),
    el('span', { class: 'msg-att-name' }, name));
  if (src) {
    const open = () => { haptic(); openLightbox(src, name); };
    chip.addEventListener('click', open);
    a11yButton(chip, open);
  }
  return chip;
}

                                                                            
function openLightbox(src, name) {
  const isVid = /^data:video\//.test(src) || /\.(mp4|mov|webm|m4v)$/i.test(name || '');
  const returnFocus = document.activeElement;
  const scrim = el('div', {
    class: 'lightbox',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Attachment preview',
    onclick: (event) => { if (event.target === scrim) scrim.remove(); },
  });
  const media = isVid
    ? el('video', { class: 'lightbox-media', src, controls: true, autoplay: true, playsinline: true, 'aria-label': 'Video preview: ' + (name || 'attachment') })
    : el('img', { class: 'lightbox-media', src, alt: name || 'image', tabindex: '0' });
  scrim.appendChild(media);
  const onKey = (event) => {
    if (event.key === 'Escape') scrim.remove();
    else if (event.key === 'Tab') { event.preventDefault(); media.focus(); }
  };
  document.addEventListener('keydown', onKey);
  const origRemove = scrim.remove.bind(scrim);
  scrim.remove = () => {
    document.removeEventListener('keydown', onKey);
    applySheetBackgroundInert(false);
    origRemove();
    if (returnFocus && returnFocus.isConnected) returnFocus.focus();
  };
  root.appendChild(scrim);
  applySheetBackgroundInert(true);
  requestAnimationFrame(() => media.focus());
}

function renderThread(scroll) {
  if (!threadEl) return;
  syncQuickChips();                                                  
  const thread = threadEl._thread;
                                                                             
                                                                                  
                                                                                
                                                                                 
                                                                               
  const prevTop = threadEl.scrollTop;
  const pin = scroll || stickBottom;
  suppressScrollEval = true;                                                                       
  thread.innerHTML = '';
  workingIndEl = null;                                                                             
  if (!state.messages.length) {
                                                                               
                                                                                
                                                                             
                                                                            
                                                                      
                                                                          
                                                                    
    const loading = !!state._histLoading || !!state.streaming || !!state.activeTurnId;
    if (loading) {
      thread.appendChild(el('div', { class: 'empty', style: 'padding:60px 30px' },
        el('div', { class: 'big' }, '✦'),
        el('div', { class: 's' }, 'Loading conversation…')));
    } else {
                                                                                 
                                                                                         
                                                                                     
      thread.appendChild(el('div', { class: 'empty chat-welcome' },
        el('div', { class: 'cw-mark', html: ICON.sparkle || '✦' }),
        el('div', { class: 'cw-title' }, timeGreeting() + '. What can I help with?'),
        el('div', { class: 'cw-sub' }, 'Type below - or grab a quick prompt.')));
    }
  }
  for (const m of state.messages) thread.appendChild(messageNode(m));
  syncWorkingIndicator(thread);                                                                                 
  if (pin) {
                                                                      
    scrollThread();
  } else {
                                                                         
                                                                               
                                                                          
    threadEl.scrollTop = prevTop;
    requestAnimationFrame(() => { suppressScrollEval = false; });
  }
}

                                                                               
                                                                               
                                                                             
  
                                                                                
                                                                                 
                                                                        
                                                                                   
function renderThreadIncremental(changedMsg) {
  if (!threadEl) return;
  const thread = threadEl._thread;
  removeWorkingIndicator(thread);                                                                        
  if (!state.messages.length) { renderThread(false); return; }
                                                                                  
                                                                                  
                                                                               
                                                                                 
                                                                                
                                                                                 
                                                                                   
                                           
  if (thread.childElementCount < state.messages.length) {
    let prefixOk = true;
    for (let i = 0; i < thread.childElementCount; i++) {
      if (thread.children[i]._msg !== state.messages[i]) { prefixOk = false; break; }
    }
    if (!prefixOk) { renderThread(false); return; }
    suppressScrollEval = true;
    for (let i = 0; i < thread.childElementCount; i++) {
      const m = state.messages[i];
      if (m && (m._dirty || m === changedMsg)) { delete m._dirty; thread.replaceChild(messageNode(m), thread.children[i]); }
    }
    for (let i = thread.childElementCount; i < state.messages.length; i++) {
      const m = state.messages[i];
      if (m) delete m._dirty;
      thread.appendChild(messageNode(m));
    }
    syncWorkingIndicator(thread);
    if (stickBottom) scrollThread();
    else suppressScrollEval = false;
    return;
  }
  if (thread.childElementCount !== state.messages.length) { renderThread(false); return; }
                                                                                  
                                                                                  
  for (let i = 0; i < thread.children.length; i++) {
    const m = thread.children[i]._msg;
    if (m && m._dirty) {
      delete m._dirty;
      suppressScrollEval = true;
      thread.replaceChild(messageNode(m), thread.children[i]);
    }
  }
  const lastMsg = state.messages[state.messages.length - 1];
                                                                                         
  if (changedMsg && changedMsg !== lastMsg) {
    let node = null;
    for (let i = 0; i < thread.children.length; i++) {
      if (thread.children[i]._msg === changedMsg) { node = thread.children[i]; break; }
    }
    if (!node) { renderThread(false); return; }                                         
    suppressScrollEval = true;
    thread.replaceChild(messageNode(changedMsg), node);
    syncWorkingIndicator(thread);
    if (stickBottom) scrollThread();
    else suppressScrollEval = false;
    return;
  }
  const lastNode = thread.lastElementChild;
  if (!lastNode) { renderThread(false); return; }
  suppressScrollEval = true;
  thread.replaceChild(messageNode(lastMsg), lastNode);
  syncWorkingIndicator(thread);
  if (stickBottom) scrollThread();
  else suppressScrollEval = false;
}

                                                                                                                                              
                                                                               
                                                                               
                                                                                 
                                                                       
                                                                               
function mdInline(text, parent) {
  const s = String(text == null ? '' : text);
  let i = 0, buf = '';
                                                                              
                                                                            
  let noCode = false, noBracket = false, noStar2 = false, noUnd2 = false, noTilde = false;
  const flush = () => { if (buf) { parent.appendChild(document.createTextNode(buf)); buf = ''; } };
  while (i < s.length) {
    const c = s[i];
                                               
    if (c === '`' && !noCode) {
      const end = s.indexOf('`', i + 1);
      if (end > i) { flush(); const n = document.createElement('code'); n.textContent = s.slice(i + 1, end); parent.appendChild(n); i = end + 1; continue; }
      noCode = true;
    }
                                                                          
    if (c === '[' && !noBracket) {
      const close = s.indexOf(']', i + 1);
      if (close < 0) { noBracket = true; }
      else if (s[close + 1] === '(') {
        let j = close + 2, depth = 1, url = '';
        while (j < s.length && depth > 0) {
          const ch = s[j];
          if (ch === '\\' && j + 1 < s.length) { url += s[j + 1]; j += 2; continue; }
          if (ch === '(') { depth++; url += ch; }
          else if (ch === ')') { depth--; if (depth === 0) { j++; break; } url += ch; }
          else url += ch;
          j++;
        }
        if (depth === 0) {
          const u = url.trim();
          if (/^(https?:\/\/|mailto:)/i.test(u)) {
            flush(); const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer';
            mdInline(s.slice(i + 1, close), a); parent.appendChild(a); i = j; continue;
          }
        }
      }
    }
                  
    if (c === '*' && s[i + 1] === '*' && !noStar2) {
      const end = s.indexOf('**', i + 2);
      if (end > i + 1) { flush(); const n = document.createElement('strong'); mdInline(s.slice(i + 2, end), n); parent.appendChild(n); i = end + 2; continue; }
      noStar2 = true;
    }
                  
    if (c === '_' && s[i + 1] === '_' && !noUnd2) {
      const end = s.indexOf('__', i + 2);
      if (end > i + 1) { flush(); const n = document.createElement('strong'); mdInline(s.slice(i + 2, end), n); parent.appendChild(n); i = end + 2; continue; }
      noUnd2 = true;
    }
                    
    if (c === '~' && s[i + 1] === '~' && !noTilde) {
      const end = s.indexOf('~~', i + 2);
      if (end > i + 1) { flush(); const n = document.createElement('del'); mdInline(s.slice(i + 2, end), n); parent.appendChild(n); i = end + 2; continue; }
      noTilde = true;
    }
                                                                    
    if ((c === '*' || c === '_') && s[i + 1] && s[i + 1] !== ' ') {
      const end = s.indexOf(c, i + 1);
      if (end > i + 1 && s[end - 1] !== ' ') { flush(); const n = document.createElement('em'); mdInline(s.slice(i + 1, end), n); parent.appendChild(n); i = end + 1; continue; }
    }
    buf += c; i++;
  }
  flush();
}
                                                                                
                                                                          
function mdRenderInto(container, text, depth) {
  depth = depth || 0;
  const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  const blank = (l) => !l.trim();
  const parseRow = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const listItem = (l) => {
    let m = l.match(/^(\s*)([-*+])\s+(.*)$/);
    if (m) return { indent: m[1].length, ordered: false, start: 1, text: m[3] };
    m = l.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (m) return { indent: m[1].length, ordered: true, start: Number(m[2]), text: m[3] };
    return null;
  };
  let guard = 0;
  while (i < lines.length && guard++ < 100000) {
    const line = lines[i];
                                  
    const fence = line.match(/^\s*(```|~~~)(.*)$/);
    if (fence) {
      const mk = fence[1], lang = fence[2].trim(); i++;
      const code = [];
      while (i < lines.length && !new RegExp('^\\s*' + mk).test(lines[i])) { code.push(lines[i]); i++; }
      i++;                                  
      const pre = document.createElement('pre'), cd = document.createElement('code');
      if (lang) cd.setAttribute('data-lang', lang);
      cd.textContent = code.join('\n'); pre.appendChild(cd); container.appendChild(pre); continue;
    }
    if (blank(line)) { i++; continue; }
                          
    const h = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (h) { const n = document.createElement('h' + h[1].length); mdInline(h[2].trim(), n); container.appendChild(n); i++; continue; }
                      
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { container.appendChild(document.createElement('hr')); i++; continue; }
                                                     
    if (/^\s*>/.test(line)) {
      const q = []; while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      const bq = document.createElement('blockquote');
      if (depth < 24) mdRenderInto(bq, q.join('\n'), depth + 1); else mdInline(q.join('\n'), bq);
      container.appendChild(bq); continue;
    }
                                              
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1])) {
      const header = parseRow(line); i += 2;
      const table = document.createElement('table'), thead = document.createElement('thead'), htr = document.createElement('tr');
      header.forEach((c) => { const th = document.createElement('th'); mdInline(c, th); htr.appendChild(th); });
      thead.appendChild(htr); table.appendChild(thead);
      const tbody = document.createElement('tbody');
      while (i < lines.length && lines[i].includes('|') && !blank(lines[i])) {
        const tr = document.createElement('tr');
        parseRow(lines[i]).forEach((c) => { const td = document.createElement('td'); mdInline(c, td); tr.appendChild(td); });
        tbody.appendChild(tr); i++;
      }
      table.appendChild(tbody); container.appendChild(table); continue;
    }
                                                                           
    const root = listItem(line);
    if (root) {
      const rootEl = document.createElement(root.ordered ? 'ol' : 'ul');
      if (root.ordered && root.start !== 1) rootEl.setAttribute('start', root.start);
      const stack = [{ indent: root.indent, el: rootEl }];
      while (i < lines.length) {
        const info = listItem(lines[i]);
        if (!info) {
          if (!blank(lines[i]) && /^\s+\S/.test(lines[i])) {
            const top = stack[stack.length - 1].el;
            if (top.lastChild) { top.lastChild.appendChild(document.createTextNode(' ')); mdInline(lines[i].trim(), top.lastChild); i++; continue; }
          }
          break;
        }
        while (stack.length > 1 && info.indent < stack[stack.length - 1].indent) stack.pop();
        let top = stack[stack.length - 1];
        if (info.indent > top.indent) {
          let host = top.el.lastChild;
          if (!host) { host = document.createElement('li'); top.el.appendChild(host); }
          const sub = document.createElement(info.ordered ? 'ol' : 'ul');
          if (info.ordered && info.start !== 1) sub.setAttribute('start', info.start);
          host.appendChild(sub); stack.push({ indent: info.indent, el: sub }); top = stack[stack.length - 1];
        }
        const li = document.createElement('li'); mdInline(info.text, li); top.el.appendChild(li); i++;
      }
      container.appendChild(rootEl); continue;
    }
                                                     
    const para = [];
    while (i < lines.length && !blank(lines[i]) && !/^\s*(```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(lines[i])) { para.push(lines[i]); i++; }
    if (para.length) { const p = document.createElement('p'); mdInline(para.join('\n'), p); container.appendChild(p); }
    else { const p = document.createElement('p'); mdInline(line, p); container.appendChild(p); i++; }
  }
}

function dayDividerFor(m) {
                                                                                
                                                                                  
                                                                                
                                                                               
                                                                                
                                                                             
                           
  const ts = m && m.ts;
  if (!Number.isFinite(ts)) return null;
  const idx = state.messages.indexOf(m);
  if (idx < 0) return null;
  const prev = idx > 0 ? state.messages[idx - 1] : null;
  if (prev && Number.isFinite(prev.ts) && sameDay(prev.ts, ts)) return null;
  return el('div', { class: 'day-divider', 'aria-hidden': 'true' }, el('span', { class: 'day-divider-label' }, dayLabel(ts)));
}

function sharedContextMeta(m) {
  if (!m || m.role !== 'user') return null;
  const structured = m.sharedContext;
  if (structured && typeof structured === 'object' && String(structured.fromTitle || '').trim()) {
    return {
      fromTitle: String(structured.fromTitle).trim(),
      msgCount: Number(structured.msgCount) || 0,
      live: structured.live === true,
      stopped: structured.stopped === true,
    };
  }
                                                                                 
                                                                           
  const content = String(m.content || '');
  let match = /^\[Read-only context shared from session "([^"]+)"\]/.exec(content);
  if (match) return { fromTitle: match[1], msgCount: 0, live: false, stopped: false };
  match = /^\[Live shared context stopped\][\s\S]*?sharing session "([^"]+)"/.exec(content);
  if (match) return { fromTitle: match[1], msgCount: 0, live: false, stopped: true };
  return null;
}

function sharedContextNode(m, info) {
  const node = el('div', { class: 'msg shared-context-wrap' });
  const divider = dayDividerFor(m);
  if (divider) node.appendChild(divider);
  const details = el('details', { class: 'shared-context' });
  const label = 'Shared from “' + info.fromTitle + '”';
  const summary = el('summary', {
    class: 'shared-context-pill',
    'aria-label': info.stopped
      ? 'Stopped sharing context from ' + info.fromTitle
      : label + (info.live ? '. Updates automatically.' : '. Expand to read.'),
  },
  info.live && el('span', { class: 'shared-context-live', 'aria-hidden': 'true' }),
  el('span', { class: 'shared-context-label' }, label),
  el('span', { class: 'shared-context-state' }, info.stopped ? 'stopped' : info.live ? 'live' : (info.msgCount ? info.msgCount + ' items' : 'snapshot')));
  details.appendChild(summary);
  if (!info.stopped) details.appendChild(el('div', { class: 'shared-context-body' }, m.content || ''));
  node.appendChild(details);
  node._msg = m;
  return node;
}

function messageNode(m) {
                                                                               
                                                                                 
                                                                                  
                                                    
  if (m.role === 'app-error') {
    const node = el('div', { class: 'msg app-error-msg' },
      el('div', { class: 'app-error-inline lvl-' + (m.level === 'error' ? 'error' : 'warn'), role: 'status' },
        el('span', { class: 'aei-code' }, appErrorLabel(m.code)),
        el('span', { class: 'aei-txt' }, m.content || '')));
    const dv0 = dayDividerFor(m);
    if (dv0) node.insertBefore(dv0, node.firstChild);
    node._msg = m;
    return node;
  }
  const sharedInfo = sharedContextMeta(m);
  if (sharedInfo) return sharedContextNode(m, sharedInfo);
  if (m.role === 'user') {
    const userPhase = m.steered ? 'steered' : 'idle';
    const node = el('div', { class: 'msg user' });
    const dvU = dayDividerFor(m);
    if (dvU) node.appendChild(dvU);
    if (m.steered) {
      node.setAttribute('data-motion-phase', userPhase);
    }
    if (m.attachments && m.attachments.length) {
      const atts = el('div', { class: 'msg-atts' });
      for (const a of m.attachments) atts.appendChild(attachmentNode(a));
      node.appendChild(atts);
    }
    if (m.content) node.appendChild(el('div', { class: 'bubble' }, m.content));
                                                                
    if (Number.isFinite(m.ts)) node.appendChild(el('div', { class: 'msg-time' }, fmtMsgTime(m.ts)));
    if (m.steered) node.appendChild(el('div', { class: 'steer-badge' }, '⇡ Steered mid-turn'));
                                                                               
                                                                             
                                                                           
                                    
    node._msg = m;
                                                                             
                                                         
    attachLongPress(node, () => openMessageSheet(m), () => {});
    return node;
  }
  const node = el('div', { class: 'msg assistant' });
  const dvA = dayDividerFor(m);
  if (dvA) node.appendChild(dvA);
                                                                                   
                                                                                       
                                                                                      
                                                                                         
                                                                                           
  const liveThis = m.role === 'assistant' && state.streaming && m._closed !== true;
  const messagePhase = phoneMotionPhase(m, liveThis);
  node.setAttribute('data-motion-phase', messagePhase);

                                                                                
                                                                            
  const segs = buildTimeline(m.content || '', m.toolCalls || []);
  let lastTextIdx = -1;
  for (let j = segs.length - 1; j >= 0; j--) {
    if (segs[j].kind === 'text' && segs[j].text.trim()) { lastTextIdx = j; break; }
  }
  let renderedAnyText = false;
  segs.forEach((seg, i) => {
    if (seg.kind === 'tools') {
                                                                                    
                                                                            
      node.appendChild(toolRun(seg.calls, !liveThis));
      return;
    }
    if (!seg.text.trim()) return;
    renderedAnyText = true;
    const isTail = liveThis && i === lastTextIdx;
    const bubble = el('div', { class: 'bubble' });
                                                                              
                                                                          
                                                                          
    if (isTail && seg.text.length > 40000) {
      bubble.textContent = seg.text;
      bubble.appendChild(el('span', { class: 'cursor' }));
    } else {
      mdRenderInto(bubble, seg.text);
      if (isTail) {
        const cur = el('span', { class: 'cursor' });
        const last = bubble.lastElementChild;
                                                                                         
        if (last && /^(P|LI|H1|H2|H3|H4|H5|H6|BLOCKQUOTE)$/.test(last.tagName)) last.appendChild(cur);
        else bubble.appendChild(cur);
      }
    }
    node.appendChild(bubble);
  });

                                                                         
                                                                                
                                                                                    
    if (!renderedAnyText && liveThis && !(m.content || '').trim()) {
      const bubble = el('div', { class: 'bubble empty-stream' });
      const thinkingPhase = !!(m.thinking || ((m.thinkingStartedAt != null || m._thinkStart != null) && m.thinkingMs == null));
      bubble.appendChild(document.createTextNode(thinkingPhase ? 'Thinking…' : 'Working…'));
      bubble.appendChild(el('span', { class: 'cursor' }));
      node.appendChild(bubble);
    }

                                                                                         
                                                                                    
                                                                                        
                              
  if (!renderedAnyText && !liveThis && !(m.content || '').trim() && !m.thinking && !m.error
      && !(m.toolCalls && m.toolCalls.length) && !(m.attachments && m.attachments.length)) {
    node.appendChild(el('div', { class: 'bubble no-reply' }, 'The agent ended this turn without a reply.'));
  }

                                                                                    
                                                                                     
                                                                                  
                                                                               
  if (m.attachments && m.attachments.length) {
    const atts = el('div', { class: 'msg-atts assistant-atts' });
    for (const a of m.attachments) atts.appendChild(attachmentNode(a));
    node.appendChild(atts);
  }

                                                                                  
                                                                             
                                                                                 
                                                                           
  const foot = el('div', { class: 'msg-foot' });
                                                                                  
                                                                                      
                                                                    
  if (m._provisional || m.thinking || m.thinkingStartedAt != null || m._thinkStart != null || m.thinkingMs != null) {
    foot.appendChild(thinkingPill(m, liveThis));
  }
  if (m.error) foot.appendChild(el('span', { class: 'err-tag' }, '⚠ ' + m.error));
                                                                              
                                                                                
                                                                              
  if (m.error && !liveThis && isLastAssistant(m)) {
    foot.appendChild(el('button', { class: 'msg-retry-btn', type: 'button',
      onclick: (e) => { e.stopPropagation(); sendRetryLast(); } }, '↻ Retry'));
  }
  if (m.usage) foot.appendChild(usageNode(m.usage));
                                                                              
  if (Number.isFinite(m.ts)) foot.appendChild(el('span', { class: 'msg-time' }, fmtMsgTime(m.ts)));
                                                                                    
                                                                                   
  if (!liveThis) {
    foot.appendChild(el('button', { class: 'msg-more', type: 'button', 'aria-label': 'Message actions',
      onclick: (e) => { e.stopPropagation(); haptic(); openMessageSheet(m); } }, '⋯'));
  }
  if (foot.childElementCount) node.appendChild(foot);
  node._msg = m;
                                                                               
  attachLongPress(node, () => openMessageSheet(m), () => {});
  return node;
}

function isLastAssistant(m) {
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const x = state.messages[i];
    if (x.role === 'assistant') return x === m;
  }
  return false;
}

                                                                             
                                                                                 
                                                                                 
                                                                   
function buildTimeline(content, calls) {
  const text = content || '';
  if (!calls.length) return text ? [{ kind: 'text', text }] : [];
  const len = text.length;
  const clamp = (n) => Math.min(Math.max(n, 0), len);
                                                         
  const sorted = calls
    .map((c, i) => ({ c, i }))
    .sort((a, b) => {
      const sa = a.c.seq == null ? len : a.c.seq;
      const sb = b.c.seq == null ? len : b.c.seq;
      return sa - sb || a.i - b.i;
    })
    .map((x) => x.c);
                                                               
  const runs = [];
  for (const c of sorted) {
    const anchor = clamp(c.seq == null ? len : c.seq);
    const last = runs[runs.length - 1];
    if (last && last.anchor === anchor) last.calls.push(c);
    else runs.push({ anchor, calls: [c] });
  }
  const segs = [];
  let cursor = 0;
  for (const run of runs) {
                                                                                   
                                                                             
                                                                                      
                                                                                      
    let a = clamp(run.anchor);
    if (a > cursor && a < len && !/\s/.test(text[a - 1]) && !/\s/.test(text[a])) {
      for (let k = a - 1; k > cursor; k--) { if (/\s/.test(text[k])) { a = k + 1; break; } }
    }
    if (a > cursor) { segs.push({ kind: 'text', text: text.slice(cursor, a) }); cursor = a; }
    segs.push({ kind: 'tools', calls: run.calls });
  }
  if (cursor < len) segs.push({ kind: 'text', text: text.slice(cursor) });
  return segs;
}

                                                                                 
                                                                    
  
                                                           
                                                             
                                                                               
                                                                 
function thinkingPill(m, streaming) {
                                                                                
                                                                                    
                                                                             
  const rawThinkStart = (m.thinkingStartedAt != null ? m.thinkingStartedAt : m._thinkStart) || 0;
  const thinkStart = plausibleThinkingStart(rawThinkStart, m.ts) ? rawThinkStart : 0;
  const isLiveThinking = !!(streaming && m.thinkingMs == null && thinkStart);
  const isPendingThinking = !!(streaming && m.thinkingMs == null && !thinkStart && m._provisional);
  if (isLiveThinking && !m._thinkWasLive) {
    m._thinkWasLive = true;
    if (!m._thinkUserToggled) m._thinkOpen = true;
  } else if (!isLiveThinking && m._thinkWasLive) {
    m._thinkWasLive = false;
    if (!m._thinkUserToggled) m._thinkOpen = false;
  }
  const open = !!m._thinkOpen;
  const phase = isLiveThinking ? 'thinking' : (isPendingThinking ? 'queued' : 'done');
  const thoughtProvider = providerOf(state.openModel);
  const thoughtAuthor = thoughtProvider === 'codex' || thoughtProvider === 'openai'
    ? 'Codex'
    : (thoughtProvider === 'claude' ? 'Claude' : shortModel(state.openModel || 'Assistant'));
  const f = el('div', { class: 'think-pill' + (open ? ' open' : '') + (isLiveThinking ? ' live' : ''), 'data-motion-phase': phase });
  let label, startMs = 0;
  if (isPendingThinking) {
    label = thoughtAuthor + ' thinking…';
  } else if (isLiveThinking) {
    startMs = thinkStart;
    label = thoughtAuthor + ' thinking… ' + fmtDur(Math.max(0, (Date.now() - startMs) / 1000));
                                                                                    
                                                                            
    ensureThinkTicker();
  } else {
                                                                                
                                                                                     
    const dur = m.thinkingMs != null ? fmtDur(m.thinkingMs / 1000) : null;
    label = dur ? thoughtAuthor + ' thought for ' + dur : thoughtAuthor + ' thought';
  }
  const head = el('button', { class: 'think-head', type: 'button',
    'aria-expanded': String(open),
    'aria-label': label + (open ? ', hide reasoning' : ', show reasoning'),
    onclick: (event) => {
                                                                                   
                                                                                    
                                                                                  
    const sc = threadEl ? threadEl.scrollTop : 0;
    m._thinkUserToggled = true;
    m._thinkOpen = !m._thinkOpen; f.classList.toggle('open', m._thinkOpen);
    event.currentTarget.setAttribute('aria-expanded', String(m._thinkOpen));
    event.currentTarget.setAttribute('aria-label', label + (m._thinkOpen ? ', hide reasoning' : ', show reasoning'));
    if (threadEl) { threadEl.scrollTop = sc; requestAnimationFrame(() => { if (threadEl) threadEl.scrollTop = sc; }); }
  } },
    chatStateMark(isLiveThinking ? 'thinking' : 'done'),
    el('span', { class: 'think-label' + (isLiveThinking ? ' shimmer live-think' : ''),
      'data-think-start': isLiveThinking ? String(startMs) : null,
      'data-think-author': isLiveThinking ? thoughtAuthor : null }, label),
    el('span', { class: 'think-caret' }, '›'));
  f.appendChild(head);
                                                                                
                                                                              
                                                     



  const body = el('div', { class: 'think-body' }, m.thinking);
  body.addEventListener('scroll', () => {
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 24;
    m._thinkStick = atBottom;
    m._thinkScroll = body.scrollTop;
  }, { passive: true });
  requestAnimationFrame(() => {
    if (!body.isConnected) return;
    if (m._thinkStick === false && m._thinkScroll != null) body.scrollTop = m._thinkScroll;
    else body.scrollTop = body.scrollHeight;                                                  
  });
  f.appendChild(body);
  return f;
}

                                                                                 
                                                       
let _thinkTicker = null;
function stopThinkTicker() {
  if (_thinkTicker) { clearInterval(_thinkTicker); _thinkTicker = null; }
}
function ensureThinkTicker() {
  if (_thinkTicker) return;
  const tick = () => {
                                                                               
                                                                             
    if (!state.streaming) { stopThinkTicker(); return; }
    const nodes = document.querySelectorAll('.think-label.live-think[data-think-start]');
    if (!nodes.length) { stopThinkTicker(); return; }
    const now = Date.now();
    nodes.forEach((n) => {
      const st = +n.getAttribute('data-think-start');
      if (st) {
        const author = n.getAttribute('data-think-author') || 'Assistant';
        const next = author + ' thinking… ' + fmtDur((now - st) / 1000);
        if (n.textContent !== next) n.textContent = next;
      }
    });
  };
                                                                              
                                                                                 
  _thinkTicker = setInterval(tick, 250);
  tick();                                                                       
}

function fmtDur(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return s + 's';
  const mm = Math.floor(s / 60), rem = s % 60;
  return rem ? mm + 'm ' + rem + 's' : mm + 'm';
}

                                                                                  
                                                                                  
                                                                                
                                                                                  
                                                                                 
                                                                                    
                                                                                   
                                                                                    
                                                                                
function freezeThinkTime(x) {
  if (!x || x.thinkingMs != null) return;
  const st = x.thinkingStartedAt != null ? x.thinkingStartedAt : x._thinkStart;
  if (plausibleThinkingStart(st, x.ts)) x.thinkingMs = Math.max(0, Date.now() - st);
                                                                            
                                                                              
}
                                                                                 
                                                                                    
                                                                                     
function adoptThinkingStartedAt(target, startedAt) {
  if (startedAt == null) return false;
  const n = Number(startedAt);
  if (!plausibleThinkingStart(n, target && target.ts)) return false;
  if (target) {
    if (target.thinkingStartedAt == null || n < target.thinkingStartedAt) target.thinkingStartedAt = n;
                                                                                  
                                                                               
    if (target._thinkStart == null || n < target._thinkStart) target._thinkStart = n;
  }
  if (state.openId) {
    const s = state.sessions.find((x) => x.id === state.openId);
    if (s && (s.thinkingStartedAt == null || n < s.thinkingStartedAt)) s.thinkingStartedAt = n;
  }
  return true;
}
                                                                              
                                                                           
function applySessionThinkingStart(startedAt) {
  if (startedAt == null || !state.streaming) return;
  const sessionMeta = state.sessions.find((x) => x.id === state.openId);
  const credibleId = credibleActiveAssistantId(state.messages, sessionMeta && sessionMeta.assistantId);
  const last = credibleId != null ? assistantMessageById(credibleId) : null;
  if (last && last.role === 'assistant' && !last._closed && last.thinkingMs == null) {
    adoptThinkingStartedAt(last, startedAt);
    ensureThinkTicker();
  }
}
                                                                                       
                                                                                        
                                                                                         
                                                                                       
function markCallsDone(x) {
  if (x && Array.isArray(x.toolCalls)) { for (const c of x.toolCalls) { if (c && !c.done) c.done = true; } }
}

                                                                          
                                                                           
                                                
  
                                                                            
                                                                               
                                                                              
                                                                        










function overlaySnapshotTail(local, snap, opts) {
  if (!Array.isArray(local) || !local.length || !Array.isArray(snap) || !snap.length) return false;
  const activeStreaming = !!(opts && opts.activeStreaming);
  const byId = new Map();
  for (const s of snap) { if (s && s.id) byId.set(s.id, s); }
                                                                                      
                                                                                        
                                                                                    
  let liveTailId = null;
  if (activeStreaming) { for (let i = local.length - 1; i >= 0; i--) { const m = local[i]; if (m && m.role === 'assistant' && !m._closed) { liveTailId = m.id; break; } } }
  let changed = false;
  for (const m of local) {
    if (!m || m.role !== 'assistant' || !m.id) continue;
    if (activeStreaming && m.id === liveTailId) continue;                          
    const s = byId.get(m.id);
    if (!s) continue;
                                                                                         
                                                                            
    const sc = typeof s.content === 'string' ? s.content : '';
    const mc = typeof m.content === 'string' ? m.content : '';
    if (sc && sc.length > mc.length) { m.content = sc; changed = true; }
    if (s.thinking && (!m.thinking || String(s.thinking).length > String(m.thinking).length)) { m.thinking = s.thinking; changed = true; }
                                                                                           
        if (s.thinkingMs != null && m.thinkingMs == null) { m.thinkingMs = s.thinkingMs; changed = true; }
                                                                                            
        if (s.thinkingStartedAt != null && (m.thinkingStartedAt == null || s.thinkingStartedAt < m.thinkingStartedAt)) {
          m.thinkingStartedAt = s.thinkingStartedAt;
          if (m._thinkStart == null || s.thinkingStartedAt < m._thinkStart) m._thinkStart = s.thinkingStartedAt;
          changed = true;
        }
        if (s.usage && !m.usage) { m.usage = s.usage; changed = true; }
                                                                                          
                                                                                           
    if (!activeStreaming) {
      if (!m._closed) { m._closed = true; changed = true; }
      if ((m.toolCalls || []).some((c) => c && !c.done)) changed = true;
      freezeThinkTime(m); markCallsDone(m);
    }
  }
                                                                                         
                                                                                         
                                                                                          
                                                                                           
                                                                                           
                                                                                          
                                                                                      
                                                            
  if (!activeStreaming) {
    const localIds = new Set();
    let lastRealIdx = -1;
    for (let i = 0; i < local.length; i++) { const m = local[i]; if (!m) continue; if (m.id) localIds.add(m.id); if (!m._local) lastRealIdx = i; }
    let lastOverlapIdx = -1;
    for (let i = snap.length - 1; i >= 0; i--) { if (snap[i] && snap[i].id && localIds.has(snap[i].id)) { lastOverlapIdx = i; break; } }
    if (lastOverlapIdx >= 0 && lastOverlapIdx < snap.length - 1 &&
        lastRealIdx >= 0 && local[lastRealIdx].id === snap[lastOverlapIdx].id) {
      const fresh = [];
      for (let i = lastOverlapIdx + 1; i < snap.length; i++) {
        const s = snap[i];
        if (s && s.id && !localIds.has(s.id)) {
          localIds.add(s.id);
          s._closed = true;                                                                   
          if (s.role === 'assistant') { freezeThinkTime(s); markCallsDone(s); }
          fresh.push(s);
        }
      }
      if (fresh.length) { local.splice(lastRealIdx + 1, 0, ...fresh); changed = true; }                                         
    }
  }
  return changed;
}

                                                                             
                                                                              
                                                                        
                                                                               
                                                                         
                                                                                
function toolRun(calls, settled) {
  const list = calls || [];
  if (!list.length) return el('div', { class: 'tool-run' });
                                                                           
  if (list.length === 1) {
    const run = el('div', { class: 'tool-run' });
    run.appendChild(toolRow(list[0], settled));
    return run;
  }
                                                                                   
                                                                     
                                                                                   
                                                                                        
                                                                                           
  const running = settled ? [] : list.filter((c) => !c.done);
  const live = running.length > 0;
  const label = live ? ('Running ' + (running[0].name || 'tool')) : ('Ran ' + list.length + ' tools');
  const run = el('div', { class: 'tool-run cluster' + (live ? ' live' : '') });
  const aggregateStatus = liquidGlassStatus(live ? 'tool' : 'done', 'compact', !live);
  const head = el('button', { class: 'tool-run-head', onclick: () => {
    haptic();
    const sc = threadEl ? threadEl.scrollTop : 0;
    const expanded = run.classList.toggle('open');
    aggregateStatus.setAttribute('data-motion-static', expanded || !live ? 'true' : 'false');
    aggregateStatus.setAttribute('data-motion-paused', expanded ? 'true' : 'false');
    if (threadEl) {
      threadEl.scrollTop = sc;
      requestAnimationFrame(() => { if (threadEl) threadEl.scrollTop = sc; });
    }
  } },
    aggregateStatus,
    el('span', { class: 'tool-run-label' }, label),
    el('span', { class: 'tool-run-caret' }, '›'));
  run.appendChild(head);
  const body = el('div', { class: 'tool-run-body' });
  for (const t of list) body.appendChild(toolRow(t, settled));
  run.appendChild(body);
  return run;
}

function toolRow(t, settled) {
  const done = settled || t.done;
  const phase = done ? 'done' : /browser|navigate|screenshot|click|web_search|open_url/i.test(t.name || '') ? 'browser' : 'tool';
  const proofState = phoneProofState(t, done);
  const animateProof = done && !settled && !t._motionProofed;
  if (animateProof) t._motionProofed = true;
  const wrap = el('div', { class: 'tool-row-wrap proof-press-phone' + (t._detailOpen ? ' open' : ''),
    'data-motion-phase': phase, 'data-proof-state': proofState,
    'data-proof-animate': animateProof ? 'true' : 'false' });
  const chip = el('button', { class: 'tool-chip' + (done ? ' done' : ''), type: 'button',
    'aria-expanded': t._detailOpen ? 'true' : 'false' },
    chatStateMark(phase),
    el('span', { class: 'nm' }, t.name || 'tool'),
    t.summary ? el('span', { class: 'sm' }, t.summary) : null,
    el('span', { class: 'tool-chip-caret' }, '›'));
  chip.addEventListener('click', (e) => {
    e.stopPropagation(); haptic();
    t._detailOpen = !t._detailOpen;
    chip.setAttribute('aria-expanded', t._detailOpen ? 'true' : 'false');
    wrap.classList.toggle('open', !!t._detailOpen);
    const old = wrap.querySelector('.tool-detail');
    if (old) { if (old._to) clearTimeout(old._to); old.remove(); }
    if (t._detailOpen) wrap.appendChild(toolDetailNode(t));
  });
  wrap.appendChild(chip);
                                                                            
                                                                              
  if (t._detailOpen) wrap.appendChild(toolDetailNode(t));
  return wrap;
}

                                                                                 
                                                                     
                                        
                                                                            
                                                                                  
                                                                             
                                                                           
const toolDetailCache = new Map();                              
const toolDetailPending = new Map();                                                 

function toolDetailNode(t) {
  const body = el('div', { class: 'tool-detail' });
  const cid = t.callId != null ? String(t.callId) : '';
  if (!cid) {
    body.appendChild(el('div', { class: 'tool-detail-note' }, 'No detail is available for this tool call.'));
    return body;
  }
  const cached = toolDetailCache.get(cid);
  if (cached) { fillToolDetail(body, t, cached); return body; }
  if (state.desktop !== 'online') {
    body.appendChild(el('div', { class: 'tool-detail-note' }, 'Connect your PC to view tool details.'));
    return body;
  }
  body.appendChild(el('div', { class: 'tool-detail-load' },
    el('div', { class: 'spin', style: 'width:16px;height:16px' }),
    el('span', {}, 'Fetching detail…')));
  const reqId = relay.send('tool.detail', { sessionId: state.openId, callId: cid }, true);
  if (reqId === null) {
    body.textContent = '';
    body.appendChild(el('div', { class: 'tool-detail-note' }, 'Reconnecting - tap again in a moment.'));
    return body;
  }
  toolDetailPending.set(cid, body);
  body._to = setTimeout(() => {
    toolDetailPending.delete(cid);
    if (!body.isConnected) return;
    body.textContent = '';
    body.appendChild(el('div', { class: 'tool-detail-note' },
      'No detail arrived. Your desktop Apex may be too old for tool inspection - update it.'));
  }, 12000);
  return body;
}

function fillToolDetail(body, t, d) {
  if (body._to) { clearTimeout(body._to); body._to = null; }
  body.textContent = '';
  const masked = !!d.masked;
  const content = el('div', { class: 'tool-detail-content' + (masked ? ' masked' : '') });
  const section = (label, text) => {
    if (text == null || text === '') return;
    content.appendChild(el('div', { class: 'tool-detail-label' }, label));
                                                                         
    content.appendChild(el('pre', { class: 'tool-detail-pre' }, String(text)));
  };
  section('Input', d.input);
  section('Result', d.result);
  if (!content.childElementCount) {
    content.appendChild(el('div', { class: 'tool-detail-note' }, 'The desktop returned no payload for this call.'));
  }
  if (masked) {
                                                                                  
                                                                            
    const revealBtn = el('button', { class: 'tool-detail-reveal', type: 'button' }, 'Reveal');
    revealBtn.addEventListener('click', (e) => {
      e.stopPropagation(); haptic();
      const on = content.classList.toggle('revealed');
      revealBtn.textContent = on ? 'Hide' : 'Reveal';
    });
    body.appendChild(el('div', { class: 'tool-detail-mask-row' },
      el('span', { class: 'tool-detail-mask-note' }, '⚠ Contains sensitive values'),
      revealBtn));
  }
  body.appendChild(content);
  const foot = el('div', { class: 'tool-detail-foot' });
  if (d.truncated) foot.appendChild(el('span', { class: 'tool-detail-trunc' }, 'Long payload truncated by desktop'));
  const copyBtn = el('button', { class: 'tool-detail-copy', type: 'button' }, 'Copy');
  copyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const parts = ['Tool: ' + (d.name || t.name || 'tool')];
    if (d.input) parts.push('- Input -\n' + String(d.input));
    if (d.result) parts.push('- Result -\n' + String(d.result));
    copyToClipboard(parts.join('\n\n'), copyBtn);
  });
  foot.appendChild(copyBtn);
  body.appendChild(foot);
}

function fmtNum(n) {
  if (n == null || isNaN(n)) return '0';
  return Math.round(n).toLocaleString('en-US');
}

                                                                                                
                                             
function fmtCompact(n) {
  if (n == null || isNaN(n)) return '0';
  const a = Math.abs(n);
  if (a >= 1e6) return +(n / 1e6).toFixed(1) + 'M';
  if (a >= 1e4) return Math.round(n / 1e3) + 'k';
  if (a >= 1e3) return +(n / 1e3).toFixed(1) + 'k';
  return String(Math.round(n));
}

                                                                                 
                                                                                
                                                                             
function chatContextMeterNode() {
                                                                                    
                                                                                    
                                                             
  const wrap = el('button', { class: 'ctx-ring', id: 'chat-ctx-meter', type: 'button',
    'aria-label': 'Context window usage', onclick: (e) => { e.stopPropagation(); haptic(); openContextSheet(); } });
  fillChatContextMeter(wrap);
  return wrap;
}
function fillChatContextMeter(wrap) {
  wrap = wrap || $('#chat-ctx-meter');
  if (!wrap) return;
  const { used, win, estimated, clamped } = openChatContext();
  const pct = win > 0 ? Math.min(100, (used / win) * 100) : 0;
  const off = (138.2 * (1 - pct / 100)).toFixed(1);
  const stroke = arcTone(pct / 100);
                                                                            
  wrap.classList.toggle('unread', !used);
  const fill = wrap.querySelector('.arc-fill');
  if (fill) {
                                                              
    fill.setAttribute('stroke-dashoffset', off);
    fill.setAttribute('stroke', stroke);
    const pctEl = wrap.querySelector('.ctx-pct');
    const next = String(Math.round(pct));
    if (pctEl && pctEl.textContent !== next) pctEl.textContent = next;
  } else {
    wrap.innerHTML = '';
    wrap.appendChild(emberArcNode(pct / 100));
    wrap.appendChild(el('span', { class: 'ctx-pct' }, String(Math.round(pct))));
  }
  wrap.setAttribute('aria-label', 'Context ' + Math.round(pct) + '% of window' + (estimated || clamped ? ', estimated' : ''));
}
function updateChatContextMeter() { if (state.screen === 'chat') fillChatContextMeter(); }

                                                                                  
                                                                                    
                                          
function chatCompactButtonNode() {
  const button = el('button', { class: 'hdr-btn icon', id: 'chat-compact', type: 'button',
    onclick: () => { haptic(); requestSessionCompact(); },
    html: ICON.spark, 'aria-label': 'Compact now' });
  updateChatCompactButton(button);
  return button;
}
function updateChatCompactButton(button) {
  button = button || $('#chat-compact');
  if (!button) return;
  const pending = !!state._compactPending;
  const error = String(state._compactError || '');
  button.disabled = pending || state.streaming || state.desktop !== 'online';
  button.classList.toggle('pending', pending);
  button.classList.toggle('error', !!error && !pending);
  button.setAttribute('aria-busy', pending ? 'true' : 'false');
  button.setAttribute('aria-label', pending
    ? 'Compacting conversation'
    : error ? 'Compaction failed: ' + error + '. Tap to retry' : 'Compact now');
  button.innerHTML = pending ? ICON.refresh : ICON.spark;
}

function requestSessionCompact() {
  const sid = String(state.openId || '').trim();
  if (!sid) {
    showToast('error', 'Compaction failed', 'No conversation is open.');
    return false;
  }
  if (state.streaming) {
    showToast('info', 'Turn still running', 'Wait for the current response to finish before compacting.');
    return false;
  }
  if (state.desktop !== 'online') {
    showToast('error', 'Desktop offline', 'Reconnect to Apex before compacting.');
    return false;
  }
  if (state._compactPending) {
    showToast('info', 'Compaction starting', 'The desktop is already handling this request.');
    return false;
  }
  const retryId = typeof state._compactRetryId === 'string' ? state._compactRetryId : '';
  const requestId = relay.send('session.compact', { sessionId: sid, ...(retryId ? { id: retryId } : {}) }, true);
  if (requestId === null || requestId === 'oversize' || requestId === 'queue-full') {
    state._compactError = requestId === 'oversize'
      ? 'The compaction request was too large to send.'
      : requestId === 'queue-full'
        ? 'The send queue is full. Reconnect the desktop, then try again.'
        : 'The request could not reach the desktop.';
    updateChatCompactButton();
    showToast('error', 'Compaction failed', state._compactError);
    return false;
  }
  state._compactError = '';
  state._compactPending = requestId;
  state._compactRetryId = requestId;
  updateChatCompactButton();
  clearTimeout(state._compactPendingTimer);
  state._compactPendingTimer = setTimeout(() => {
    if (state._compactPending !== requestId) return;
    state._compactPending = null;
    state._compactRetryId = requestId;
    state._compactPendingTimer = null;
    state._compactError = 'The desktop did not answer. Try again.';
    updateChatCompactButton();
    showToast('error', 'Compaction failed', state._compactError);
  }, 12_000);
  showToast('info', 'Compaction starting', 'Asked the desktop to compact this conversation.');
  return true;
}

                                                                             
                                                                      
function openContextSheet() {
  openSheetNode((sheet) => {
    const { used, peak, win, estimated, clamped } = openChatContext();
    const pct = win > 0 ? Math.min(100, (used / win) * 100) : 0;
    const tone = ctxTone(pct);
    const left = Math.max(0, win - used);
    sheet.appendChild(el('h2', {}, 'Context window'));
    sheet.appendChild(el('div', { class: 'sub' }, "How full the model's memory is for this chat."));

    sheet.appendChild(el('div', { class: 'ctx-big-bar' }, el('i', { style: `width:${pct}%;background:${tone}` })));
    sheet.appendChild(el('div', { class: 'ctx-big-row' },
      el('span', { class: 'ctx-big-used' }, fmtNum(used) + ' / ' + fmtNum(win) + ' tok'),
      el('span', { class: 'ctx-big-pct', style: `color:${tone}` }, pct.toFixed(1) + '%')));
                                                                              
                                                                                  
                                                                                     
    if (peak && peak > used * 1.02) {
      const ppct = win > 0 ? Math.min(100, (peak / win) * 100) : 0;
      sheet.appendChild(el('div', { class: 'context-note compact' },
        'Peak this turn: ' + fmtCompact(peak) + ' (' + ppct.toFixed(0) + '%). Includes thinking not kept next turn.'));
    }
    sheet.appendChild(el('div', { class: 'context-note compact' },
      'The headline is the whole conversation so far (it grows each turn).'));

    const rows = el('div', { class: 'usage-rows', style: 'margin-top:14px' });
    const addRow = (val, label, desc) => {
      rows.appendChild(el('div', { class: 'usage-row' },
        el('div', { class: 'usage-row-top' },
          el('span', { class: 'usage-row-label' }, label),
          el('span', { class: 'usage-row-val' }, fmtNum(val))),
        el('div', { class: 'usage-row-desc' }, desc)));
    };
    addRow(used, 'Context used', "Tokens filling the model's window right now (input + cached + output of the latest turn).");
    addRow(left, 'Headroom left', 'Room before the window is full. Auto-compaction folds older turns into a summary near the top to free space.');
    addRow(win, 'Window size', 'This model’s maximum context. Bigger windows hold longer conversations before compacting.');
    sheet.appendChild(rows);
    if (estimated || clamped) {
      sheet.appendChild(el('div', { class: 'context-note' },
        clamped
          ? 'Legacy usage for this turn exceeded the model window, so the meter is capped until the next exact reading arrives.'
          : 'Legacy usage for this turn did not include an exact context reading, so this is an estimate until the next reply.'));
    }

    sheet.appendChild(el('button', {
      class: 'sheet-action',
      type: 'button',
      disabled: state.streaming || !!state._compactPending,
      'aria-label': 'Compact this conversation now',
      onclick: () => { haptic(); if (requestSessionCompact()) closeSheet(); },
    }, 'Compact now'));
    sheet.appendChild(el('button', { class: 'btn-primary', style: 'margin-top:18px',
      onclick: () => { haptic(); closeSheet(); } }, 'Done'));
  });
}

// Tappable token-usage chip.                                                   
                                                                           
                                                     
function usageNode(u) {
                                                                                 
                                                                                 
                                                                                   
                                                                                  
                                                                                
                                                                                   
                                                                                 
                                                                                 
                                                                                   
                                                    
  const fresh = u.in != null ? posNum(u.in) : null;
  const out = u.out != null ? posNum(u.out) : null;
  let labelTxt;
  if (fresh != null && out != null) labelTxt = fmtCompact(fresh) + ' in · ' + fmtCompact(out) + ' out';
  else if (fresh != null) labelTxt = fmtCompact(fresh) + ' in';
  else if (out != null) labelTxt = fmtCompact(out) + ' out';
  else labelTxt = 'Usage';
  return el('button', { class: 'usage-chip', type: 'button', title: "This message's own tokens (fresh input · output) - tap for the full breakdown incl. context",
    onclick: (e) => { e.stopPropagation(); haptic(); openUsageSheet(u); } },
    el('span', { class: 'usage-ic' }, '◷'),
    el('span', { class: 'usage-txt' }, labelTxt),
    el('span', { class: 'usage-caret' }, '›'));
}

                                                                           
                                     
function openUsageSheet(u) {
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Token usage'));
    sheet.appendChild(el('div', { class: 'sub' }, 'What this turn cost. The whole chat is re-sent every turn (the model has no server-side memory) - but prior context is billed cheaply as cached, so only "fresh input" is full price.'));

                                                                             
                                                       
    const ctx = contextFromUsage(u, contextWindowForModel(state.openModel));
    const win = ctx.win;
    if (ctx.used && win) {
      const pct = Math.min(100, (ctx.used / win) * 100);
      const tone = ctxTone(pct);
      sheet.appendChild(el('div', { class: 'ctx-big-bar' }, el('i', { style: `width:${pct}%;background:${tone}` })));
      sheet.appendChild(el('div', { class: 'ctx-big-row', style: 'margin-bottom:6px' },
        el('span', { class: 'ctx-big-used' }, fmtCompact(ctx.used) + ' / ' + fmtCompact(win) + ' context'),
        el('span', { class: 'ctx-big-pct', style: `color:${tone}` }, pct.toFixed(1) + '%')));
      if (ctx.estimated || ctx.clamped) {
        sheet.appendChild(el('div', { class: 'context-note compact' },
          ctx.clamped ? 'Context is capped to the model window for this legacy usage frame.' : 'Context is estimated from this legacy usage frame.'));
      }
    }

    const rows = el('div', { class: 'usage-rows' });
    const addRow = (val, label, desc) => {
      if (val == null) return;
      rows.appendChild(el('div', { class: 'usage-row' },
        el('div', { class: 'usage-row-top' },
          el('span', { class: 'usage-row-label' }, label),
          el('span', { class: 'usage-row-val' }, fmtNum(val))),
        el('div', { class: 'usage-row-desc' }, desc)));
    };
    addRow(u.in, 'Fresh input', 'New tokens sent this turn (full input price).');
    addRow(u.cached, 'Cached input', 'Context re-used from the prompt cache, billed about 10% of input price. This is why long chats stay cheap.');
    addRow(u.cacheWrite, 'Cache write', 'Tokens written into the cache this turn (slightly above input price once, then cheap to reuse).');
    addRow(u.out, 'Output', 'Tokens the model generated.');
    addRow(ctx.used || u.context, 'Context used', "Total tokens filling the model's context window right now.");

    if (!rows.children.length) {
      rows.appendChild(el('div', { class: 'usage-row-desc' }, 'No usage details for this message.'));
    }
    sheet.appendChild(rows);

    sheet.appendChild(el('button', { class: 'btn-primary', style: 'margin-top:18px',
      onclick: () => { haptic(); closeSheet(); } }, 'Done'));
  });
}

function scrollThread() {
  requestAnimationFrame(() => {
    if (threadEl) threadEl.scrollTop = threadEl.scrollHeight;
                                                                                
    requestAnimationFrame(() => { suppressScrollEval = false; });
  });
}

                                                                               
                                                                                 
                                  
function updateJumpLatest() {
  const b = $('#jump-latest');
  if (!b || !threadEl) return;
  const distanceFromBottom = threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight;
  const hasMeaningfulOverflow = threadEl.scrollHeight > threadEl.clientHeight + 120;
  const show = !stickBottom && hasMeaningfulOverflow && distanceFromBottom > 120;
  b.classList.toggle('show', show);
  b.parentElement?.classList.toggle('show', show);
}

   
                                                                           
                                                                          
                                                                            
                                                                           
                
   









function hasPendingTurn() {
  if (state.streaming) return true;
  const last = state.messages[state.messages.length - 1];
  return !!(last && (last._local || (last.role === 'assistant' && !last._closed)));
}

                                                                            
                                                                               
                                                                               
                                                                              








function preserveLocalProse(chosen, local, live) {
  if (!Array.isArray(chosen) || !Array.isArray(local) || !local.length) return chosen;
                                                                           
                                                                                  
                                                                               
                                                             





  const liveId = live && live.streaming && live.assistantId != null ? live.assistantId : null;
  const byId = new Map();
  for (const m of local) { if (m && m.id) byId.set(m.id, m); }
                                                                                 
                                                                                 
                                             
  const lastLocalAsst = (() => { for (let i = local.length - 1; i >= 0; i--) if (local[i] && local[i].role === 'assistant') return local[i]; return null; })();
  let lastChosenAsstIdx = -1;
  for (let i = chosen.length - 1; i >= 0; i--) { if (chosen[i] && chosen[i].role === 'assistant') { lastChosenAsstIdx = i; break; } }
  const fullerHead = (snap, loc) => {                                                                                   
    if (typeof loc !== 'string' || !loc) return null;                                        
                                                                                       
                                                                                     
                                                                                         
                                                                                         
                                                                                       
    if (typeof snap !== 'string' || !snap) return loc;
    const core = snap.endsWith('…') ? snap.slice(0, -1) : snap;
    return (core && loc.length > snap.length && loc.startsWith(core)) ? loc : null;
  };
  const fullerTail = (snap, loc) => {                                                                                
    if (typeof loc !== 'string' || !loc) return null;
    if (typeof snap !== 'string' || !snap) return loc;                                                               
    const core = snap.startsWith('…') ? snap.slice(1) : snap;
    return (core && loc.length > snap.length && loc.endsWith(core)) ? loc : null;
  };
  for (let idx = 0; idx < chosen.length; idx++) {
    const m = chosen[idx];
    if (!m || m.role !== 'assistant') continue;
    let loc = (m.id && byId.get(m.id)) || null;
                                                                                 
                                                                                   
                                                            
    const positionalLiveMatch = !loc && idx === lastChosenAsstIdx && lastLocalAsst &&
      liveId != null && m.id === liveId && lastLocalAsst._closed !== true &&
      (!Number.isFinite(Number(m.ts)) || !Number.isFinite(Number(lastLocalAsst.ts)) ||
        Math.abs(Number(m.ts) - Number(lastLocalAsst.ts)) < 5 * 60 * 1000);
    if (positionalLiveMatch) loc = lastLocalAsst;
    if (!loc) continue;
    const sameIdentity = !!(m.id && loc.id && m.id === loc.id);
    if (liveId != null && m.id === liveId) {
                                                                                   
                                                                               
                                                                                 
      const locC = typeof loc.content === 'string' ? loc.content : '';
      const snapC = typeof m.content === 'string' ? m.content : '';
      const localContentWon = !!(locC && locC.length >= snapC.length);
      if (localContentWon) m.content = locC;
      const locT = typeof loc.thinking === 'string' ? loc.thinking : '';
      const snapT = typeof m.thinking === 'string' ? m.thinking : '';
      const localThinkingWon = !!(locT && locT.length >= snapT.length);
      if (localThinkingWon) m.thinking = locT;
      if (loc.thinkingMs != null && m.thinkingMs == null) m.thinkingMs = loc.thinkingMs;
                                                                                 
                                                                               
      if (sameIdentity) {
        if (loc.thinkingStartedAt != null && plausibleThinkingStart(loc.thinkingStartedAt, m.ts) &&
            (m.thinkingStartedAt == null || loc.thinkingStartedAt < m.thinkingStartedAt)) {
          m.thinkingStartedAt = loc.thinkingStartedAt;
        }
        if (loc._thinkStart != null && plausibleThinkingStart(loc._thinkStart, m.ts) &&
            (m._thinkStart == null || loc._thinkStart < m._thinkStart)) {
          m._thinkStart = loc._thinkStart;
        }
        if (m.thinkingStartedAt != null && (m._thinkStart == null || m.thinkingStartedAt < m._thinkStart)) {
          m._thinkStart = m.thinkingStartedAt;
        }
      }
      const localToolsWon = (loc.toolCalls || []).length > (m.toolCalls || []).length;
      if (localToolsWon) m.toolCalls = loc.toolCalls;
      if (sameIdentity && (m._roundBase || loc._roundBase)) {
        m._roundBase = selectAssistantRoundBase(
          m._roundBase,
          loc._roundBase,
          m,
          { content: localContentWon, thinking: localThinkingWon, tools: localToolsWon },
        );
      }
      continue;
    }
    const fc = fullerHead(m.content, loc.content); if (fc) m.content = fc;
    const ft = fullerTail(m.thinking, loc.thinking); if (ft) m.thinking = ft;
    if (loc.thinkingMs != null && m.thinkingMs == null) m.thinkingMs = loc.thinkingMs;
    if (sameIdentity) {
          if (loc.thinkingStartedAt != null && (m.thinkingStartedAt == null || loc.thinkingStartedAt < m.thinkingStartedAt)) {
            m.thinkingStartedAt = loc.thinkingStartedAt;
          }
          if (loc._thinkStart != null && (m._thinkStart == null || loc._thinkStart < m._thinkStart)) {
            m._thinkStart = loc._thinkStart;
          }
          if (m.thinkingStartedAt != null && (m._thinkStart == null || m.thinkingStartedAt < m._thinkStart)) {
            m._thinkStart = m.thinkingStartedAt;
          }
    }
                                                                               
                                                                             
    const localToolsWon = (loc.toolCalls || []).length > (m.toolCalls || []).length;
    if (localToolsWon) m.toolCalls = loc.toolCalls;
    if (sameIdentity && (m._roundBase || loc._roundBase)) {
      m._roundBase = selectAssistantRoundBase(
        m._roundBase,
        loc._roundBase,
        m,
        { content: !!fc, thinking: !!ft, tools: localToolsWon },
      );
    }
  }
  return chosen;
}

                                                                                 
                                                                               
                                                                                    
                                                                     
                                                                        
function markSnapshotSettledForSeed(snap, activeStreaming, activeAssistantId) {
  if (!Array.isArray(snap)) return snap;
  const lastIdx = newestAssistantIndexByTimestamp(snap);
  for (let i = 0; i < snap.length; i++) {
    const m = snap[i];
    if (!m || m.role !== 'assistant') continue;
    const keepOpen = (activeStreaming && m.id != null && activeAssistantId != null && m.id === activeAssistantId) ||
      (activeStreaming && activeAssistantId == null && i === lastIdx);
    if (!keepOpen) m._closed = true;
  }
  return snap;
}

function reconcileHistory(local, incoming, partial, opts) {
  incoming = incoming || [];
                                                                                  
                                                                                    
                                                                               
                                                                                  
                                                                              
                                                                                    
                                                       
  const activeStreaming = opts && opts.activeStreaming != null ? !!opts.activeStreaming : state.streaming;
  const activeAssistantId = opts ? opts.activeAssistantId : undefined;
  const authoritative = !!(opts && opts.authoritative);
                                                                                    
                                                                                   
  const live = { streaming: activeStreaming, assistantId: activeAssistantId };
                                                                                   
                                                                                 
                                                                            
                                                                                    
                                                                                 
                                                                                 
                                                                                   
                                                                                   
                                                                                     
                                                                                     
  const markSnapshotSettled = (snap, keepOpenIds) => {
    if (!Array.isArray(snap)) return snap;
    const lastIdx = newestAssistantIndexByTimestamp(snap);
    for (let i = 0; i < snap.length; i++) {
      const m = snap[i];
      if (!m || m.role !== 'assistant') continue;
      const keepOpen = (m.id && keepOpenIds && keepOpenIds.has(m.id)) ||
        (activeStreaming && m.id != null && activeAssistantId != null && m.id === activeAssistantId) ||
        (activeStreaming && activeAssistantId == null && i === lastIdx);                                   
      if (!keepOpen) m._closed = true;
    }
    return snap;
  };
                                                                                  
                                                                                
                                                                                   
                                                                                   
                                                                             
                                                  
  if (!incoming.length) {
    if (!authoritative) return Array.isArray(local) ? local : [];
                                                                                 
                                                                           
    local = Array.isArray(local) ? local : [];
    let liveCut = local.length;
    while (liveCut > 0) {
      const m = local[liveCut - 1];
      if (m && (m._local || (m.role === 'assistant' && !m._closed))) liveCut--;
      else break;
    }
    return local.slice(liveCut);
  }
                                                                           
                                                                               
                                                                              
                                                                               
                                                                                
                                                                                
                                                                                  
  const attOnlyMatch = (loc, snap) => {
    if (!snap || snap.role !== 'user') return false;
    if ((snap.content || '').trim()) return false;                                                               
    const a = Array.isArray(loc.attachments) ? loc.attachments : [];
    const b = Array.isArray(snap.attachments) ? snap.attachments : [];
    if (!a.length || a.length !== b.length) return false;
    const namesA = a.map((x) => ((x && x.name) || '').trim()).filter(Boolean).sort();
    const namesB = b.map((x) => ((x && x.name) || '').trim()).filter(Boolean).sort();
    const haveNames = namesA.length === a.length && namesB.length === b.length;
    if (haveNames) return namesA.every((n, i) => n === namesB[i]);                                             
    return Math.abs((loc.ts || 0) - (snap.ts || 0)) < 5 * 60 * 1000;                                  
  };
  if (!local || !local.length) {                                                              
                                                                                    
                                                                                    
                                                                               
                                                                                    
                                                                              
                                                 
    markSnapshotSettled(incoming, null);
    return incoming;
  }
                                                                           
  let cut = local.length;
  while (cut > 0) {
    const m = local[cut - 1];
    if (m && (m._local || (m.role === 'assistant' && !m._closed))) cut--;
    else break;
  }
  const tail = local.slice(cut);
  if (!tail.length) {
                                                                          
                                                                                   
                                                                             
                                                                                   
                                                                                  
                                                                               
                                                                                    
                                                                                   
                                                                                 
                                                                                 
                                                                                   
                                                                                  
    if (incoming.length >= local.length || authoritative) markSnapshotSettled(incoming, null);
    return authoritative ? incoming : (incoming.length >= local.length ? preserveLocalProse(incoming, local, live) : local);
  }
                                                                            
                                                                                   
                                                                                   
                                                                                 
                                                                                  
                                                                             
                                             
  const snapUsers = incoming.filter((x) => x && x.role === 'user');
  const taken = new Set();
                                                                               
                                                                             
                                                                           
                                                                                 
                                                                                
                                                                               
                                
  const snapAsstIds = new Set();
  let lastSnapAsst = null, lastSnapAsstIdx = -1;
  for (let i = 0; i < incoming.length; i++) {
    const x = incoming[i];
    if (x && x.role === 'assistant') { if (x.id) snapAsstIds.add(x.id); lastSnapAsst = x; lastSnapAsstIdx = i; }
  }
                                                                                
                                                                                 
                                                                                  
  const snapPrevUserText = (() => {
    if (lastSnapAsstIdx <= 0) return null;
    for (let i = lastSnapAsstIdx - 1; i >= 0; i--) { const x = incoming[i]; if (x && x.role === 'user') return (x.content || '').trim(); }
    return null;
  })();
  const localPrevUserText = (() => {
    for (let i = cut - 1; i >= 0; i--) { const x = local[i]; if (x && x.role === 'user') return (x.content || '').trim(); }
    return null;
  })();
  const keep = [];
  for (const m of tail) {
    if (m.role === 'user' && m._local) {
      const txt = (m.content || '').trim();
      let hit = -1;
      if (txt) {
        for (let j = snapUsers.length - 1; j >= 0; j--) {
          if (taken.has(j)) continue;
          if (((snapUsers[j].content || '').trim()) === txt) { hit = j; break; }
        }
      } else if (Array.isArray(m.attachments) && m.attachments.length) {
        for (let j = snapUsers.length - 1; j >= 0; j--) {
          if (taken.has(j)) continue;
          if (attOnlyMatch(m, snapUsers[j])) { hit = j; break; }
        }
      }
      if (hit !== -1) { taken.add(hit); continue; }                                           
      keep.push(m);
    } else if (m.role === 'assistant') {
                                                                               
                                                                    
      if (m.id && snapAsstIds.has(m.id)) continue;
                                                                                 
                                                                                   
                                                                                   
                                                                                  
                                                                                     
      if (!m.id && !partial && lastSnapAsst && snapPrevUserText != null &&
          localPrevUserText != null && snapPrevUserText === localPrevUserText) {
        const loc = (m.content || '').trim();
        const snp = (lastSnapAsst.content || '').trim();
                                                                                    
                                                                              
        const core = snp.endsWith('…') ? snp.slice(0, -1) : snp;
        if (loc && (snp === loc || (core && snp.length >= loc.length && (snp.startsWith(loc) || loc.startsWith(core))))) {
          continue;                                                                     
        }
      }
      keep.push(m);                                                                                      
    } else {
      keep.push(m);                                                                       
    }
  }
                                                                            
                                                                            
                                               
  if (keep.length === 1 && keep[0].role === 'assistant' && !keep[0].content &&
      !keep[0].thinking && !(keep[0].toolCalls || []).length) {
    const lastIn = incoming[incoming.length - 1];
    if (lastIn && lastIn.role === 'assistant') keep.pop();
  }
                                                                                 
                                                                              
                                                                            
                                                                                   
                                                                                 
                                                                              
  const keepOpenIds = new Set(keep.filter((m) => m && m.role === 'assistant' && m.id).map((m) => m.id));
  markSnapshotSettled(incoming, keepOpenIds);
                                                                                 
                                                                               
                                                                      
  const preservationSource = authoritative
    ? local.filter((m) => m && m.role === 'assistant' && !m._closed)
    : local;
  const settled = preserveLocalProse(incoming, preservationSource, live);
  return keep.length ? settled.concat(keep) : settled;
}

                            
                                                                                
                                                                                 
                                                                                 
                                                                                
                                                                             
function clearStuckWatchdog() {
  if (state._stuckWatchdog) { clearTimeout(state._stuckWatchdog); state._stuckWatchdog = null; }
  state._watchdogVerifyTs = 0;
}
function armStuckWatchdog(delayMs) {
  clearStuckWatchdog();
  const sid = state.openId;
  state._stuckWatchdog = setTimeout(() => {
    state._stuckWatchdog = null;
    if (!sid || sid !== state.openId || !state.streaming) return;                            
    const stamp = Date.now();
    state._watchdogVerifyTs = stamp;
    relay.send('sessions.list');
    setTimeout(() => {
      if (state._watchdogVerifyTs !== stamp) return;                                                        
      state._watchdogVerifyTs = 0;
      if (!state.streaming || sid !== state.openId) return;
      const meta = (state.sessions || []).find((s) => s.id === sid);
      if (meta && meta.streaming === false) {
        state.streaming = false; setComposerStreaming(false);
                                                                                      
                                                                                          
                                                                                           
                                                   
        for (let k = state.messages.length - 1; k >= 0; k--) {
          const cm = state.messages[k];
          if (!cm || cm.role !== 'assistant') continue;
          if (!cm._closed) { cm._closed = true; freezeThinkTime(cm); markCallsDone(cm); }
          break;
        }
        cacheOpenMessages();
        flushQueue();                                                                                    
                                                                                          
                                                                                     
                                                                                        
                                                                                            
        if (state.openId) relay.send('session.open', { sessionId: state.openId, histChunk: 1, wantFull: 1 });
        return;
      }
                                                                                 
                                                                                
                                     
      armStuckWatchdog(15000);
    }, 1800);
  }, delayMs || 6000);
}

function applyDelta(f) {
                                                                                  
                                                                                
                                                                                  
                                                                           
  if (isFinalizedTurn(f.turnId) && f.kind !== 'done' && f.kind !== 'error' && f.kind !== 'stopped') return;
  markPendingWholeSuperseded(f.sessionId);
                                                                      
                                                                             
  clearStuckWatchdog();
  let last = state.messages[state.messages.length - 1];
                                                                                  
                                                                                  
                                                                                     
                                                       
  const staleTerminal = (f.kind === 'done' || f.kind === 'error' || f.kind === 'stopped') && state.streaming && f.turnId != null && (
    (state.activeTurnId != null && f.turnId !== state.activeTurnId) ||
    (state.activeTurnId == null && isFinalizedTurn(f.turnId))
  );
  if (staleTerminal) {
    const stale = f.msgId != null ? assistantMessageById(f.msgId) : null;
    if (stale) {
      stale._closed = true;
      freezeThinkTime(stale);
      markCallsDone(stale);
      if (f.kind === 'stopped') stale._stopped = true;
      if (f.kind === 'error' && !/cancel|abort/i.test(f.message || '')) stale.error = f.message || 'Error';
    }
    markTurnFinalized(f.turnId);
    cacheOpenMessages();
    if (stale) renderThreadIncremental(stale);
    return;
  }
                                                                             
                                                                               
                                                                             
                                                                            
                                                                              
                                                                             
                                                               
  function ensureAssistant() {
    if (f.msgId != null) {
      let a = assistantMessageById(f.msgId);
      if (!a) {
                                                                                 
                                                                                 
                                                                                
                                                                               
                                             
        const tail = state.messages[state.messages.length - 1];
        if (tail && tail.role === 'assistant' && !tail._closed && tail._provisional) {
          rekeyAssistantMessage(tail, f.msgId);
          delete tail._provisional;
          a = tail;
        } else {
          a = normMsg({ id: f.msgId, role: 'assistant', content: '' });
          appendMessage(a);
        }
      }
      last = a;                                                                                  
      return a;
    }
    if (!last || last.role !== 'assistant' || last._closed) {
      last = normMsg({ role: 'assistant', content: '' });
      appendMessage(last);
    }
    return last;
  }
  if (typeof announceMotionPhase === 'function') announceMotionPhase(phoneMotionPhaseFromFrame(f));
  switch (f.kind) {
    case 'steer': {
                                                                                  
                                                                                   
                                                                                   
                                                                               
      if (!f.injected) break;
      const nextAssistantId = f.assistantMessageId || f.msgId;
      let next = nextAssistantId != null ? assistantMessageById(nextAssistantId) : null;
      if (!next) {
        const tail = state.messages[state.messages.length - 1];
        if (tail && tail.role === 'assistant' && !tail._closed && tail._provisional) {
          next = tail;
          if (nextAssistantId != null) rekeyAssistantMessage(next, nextAssistantId);
          delete next._provisional;
        }
      }
      for (let i = state.messages.length - 1; i >= 0; i--) {
        const m = state.messages[i];
        if (!m || m.role !== 'assistant' || m === next || (nextAssistantId != null && m.id === nextAssistantId)) continue;
        if (!m._closed) {
          m._closed = true; freezeThinkTime(m); markCallsDone(m);
                                                                                    
                                                                                     
                                                                           
          m._dirty = true;
        }
        break;
      }
      const steerText = String(f.text || '').trim();
      const optimistic = steerText && state.messages.find((m) => m && m.role === 'user' && m.steered &&
        (m.content || '').trim() === steerText && (m._local || Date.now() - (m.ts || 0) < 90000));
      if (!optimistic && steerText) {
        const injectedUser = normMsg({ role: 'user', content: steerText, steered: true, ts: Date.now() });
        injectedUser._local = true;                                                                           
        appendMessage(injectedUser);
      }
      if (!next) {
        next = normMsg({ id: nextAssistantId, role: 'assistant', content: '' });
        next._thinkStart = null;
        next.thinkingStartedAt = null;
        next.thinkingMs = null;
                                                                                
                                                                            
                                                 
        if (nextAssistantId == null) next._provisional = true;
        appendMessage(next);
      }
      next._closed = false;
      last = next;
      if (f.turnId != null && !isFinalizedTurn(f.turnId)) state.activeTurnId = f.turnId;
      state.streaming = true;
      const sm = state.sessions.find((x) => x.id === state.openId);
      if (sm) {
        sm.streaming = true;
        if (f.turnId != null) sm.turnId = f.turnId;
        sm.assistantId = nextAssistantId != null ? nextAssistantId : null;
        if (next.thinkingStartedAt == null) sm.thinkingStartedAt = null;
      }
      cacheOpenMessages();
      setComposerStreaming(true);
      break;
    }
    case 'chunk': {
                                                                                
                                                                                 
                                                                               
                                                                         
                                                                
        const a = ensureAssistant();
                                                                                      
                                                                                     
                                                                  
        freezeThinkTime(a);
        const text = f.text || '';
        let next = (a.content || '') + text;
        const n0 = next.length;
        const probe = n0 >= 24 ? next.slice(n0 - 12) : '';
        if (
          text.indexOf('</parameter>') !== -1 ||
          (probe !== '' && next.lastIndexOf(probe, n0 - 13) >= Math.max(0, n0 - 152))
        ) {
          next = healRunawayRepetition(next);
        }
        a.content = next;
        break;
      }
                                                                                
                                                                              
                                                                               
                                                                                  
      case 'reset': {
        let a = null;
        if (f.msgId != null) a = assistantMessageById(f.msgId);
        else if (last && last.role === 'assistant' && !last._closed) a = last;
        if (a) {
          rollbackAssistantToRoundBase(a);
          cacheOpenMessages();
        }
        break;
      }
      case 'thinking': {
        const a = ensureAssistant();
        a._compacting = false;
                                                                            
                                                                              
                                                                         
        adoptThinkingStartedAt(a, f.thinkingStartedAt);
        a.thinking += (f.text || '');
                                                                               
                                                              
        ensureThinkTicker();
        break;
      }
      case 'tool': {
        const a = ensureAssistant();
                                                                                   
                                                      
        freezeThinkTime(a);
                                                                                       
                                                                                        
                                                                                       
                                                                                 
        const existing = f.callId != null ? a.toolCalls.find((x) => x.callId === f.callId) : null;
        if (existing) {
          if (f.name) existing.name = f.name;
          if (f.summary) existing.summary = f.summary;
        } else {
                                                                                   
                                                                       
          a.toolCalls.push({ name: f.name, summary: f.summary, callId: f.callId, done: false, seq: (a.content || '').length });
        }
        break;
      }
    case 'compaction':
    case 'compacting': {
      const a = ensureAssistant();
      a._compacting = true;
      break;
    }
    case 'stopped': {
      const a = ensureAssistant();
      a._stopped = true;
      a._closed = true;
      freezeThinkTime(a);
      markCallsDone(a);
      delete a._roundBase;
      markTurnFinalized(f.turnId);
      state.activeTurnId = null;
      cacheOpenMessages();
      state.streaming = false;
      setComposerStreaming(false);
      flushQueue();
      break;
    }
    case 'tool_result': {
      const a = ensureAssistant();
      const tc = a.toolCalls.find((x) => x.callId === f.callId);
      const wasDone = tc?.done === true;
      if (tc) {
        tc.done = true;
        if (f.summary) tc.summary = f.summary;
        if (typeof f.ok === 'boolean') tc.ok = f.ok;
        if (typeof f.verified === 'boolean') tc.verified = f.verified;
      }
      if (tc && !wasDone && a.toolCalls.every((toolCall) => toolCall.done === true)) {
        captureAssistantRoundBase(a);
      }
      break;
    }
    case 'usage': {
      ensureAssistant().usage = {
        in: f.in,
        out: f.out,
        cached: f.cached,
        cacheWrite: f.cacheWrite,
        context: f.context,                                                                         
        contextEntry: f.contextEntry,                                                           
        contextWindow: f.contextWindow,
        contextEstimated: !!f.contextEstimated,
      };
                                                                           
      updateChatContextMeter();
                                                                                
                                                                                   
                                                          
      if (state.openId) {
        const s = state.sessions.find((x) => x.id === state.openId);
        if (s) {
          if (f.context != null) s.contextUsed = f.context;
          if (f.contextEntry != null) s.contextEntry = f.contextEntry;
          if (f.contextWindow != null) s.contextWindow = f.contextWindow;
        }
      }
      break;
    }
    case 'error': {
      const msg = f.message || 'Error';
                                                                                
                                                                               
                                                                                   
                                                                                   
                                                                                 
                                                                                 
                                                                             
      const benign = /cancel|abort/i.test(msg);
      const userStopped = Date.now() - (state._stopTs || 0) < 3000;
                                                                                  
                                                                                  
                                                                                  
                                                                                    
                                                                                 
                                                                                    
      if (benign && !userStopped) { armStuckWatchdog(); break; }                                                                                               
                                                                                   
                                                                                     
                                                                                     
                                                                                      
                                                                                         
      const closeErrAssistant = () => {
        const ct = (f.msgId != null && assistantMessageById(f.msgId)) || last;
        if (ct) { ct._closed = true; freezeThinkTime(ct); markCallsDone(ct); delete ct._roundBase; last = ct; }                                                                                                                        
        return ct;
      };
      if (benign) {
        markTurnFinalized(f.turnId);
        const stoppedAssistant = closeErrAssistant();
        if (stoppedAssistant) stoppedAssistant._stopped = true;
        cacheOpenMessages(); state.streaming = false; setComposerStreaming(false); break;
      }                                                      
      markTurnFinalized(f.turnId);                                                     
      { const ct = closeErrAssistant() || ensureAssistant(); ct.error = msg; }
      cacheOpenMessages();                                                                            
      state.activeTurnId = null;
      state.streaming = false; setComposerStreaming(false);
                                                                                             
                                                                                           
                                                                                        
                                                                                           
      if (/rate limit|plan limit|resets in|hit your (claude|account|plan)|too many requests|\b429\b/i.test(msg)) {
        const rlSid = (f.sessionId != null ? f.sessionId : state.openId);
                                                                                       
                                                                                        
                                                                                       
                                                                                         
        const wasLimited = !!(state.rateLimit && state.rateLimit.sessionId === rlSid);
        state.rateLimit = { sessionId: rlSid, msg, ts: Date.now() };
        refreshRateLimitBanner();
        if (!wasLimited) {
          haptic();
          showToast('error', 'Rate limit reached', (state.accounts && state.accounts.length > 1) ? 'Switch account to continue this turn.' : 'Wait for reset, or add another account.');
        }
      }
      break;
    }
    case 'done': {
      const ct = (f.msgId != null && assistantMessageById(f.msgId)) || last;                                        
      if (ct) { ct._closed = true; ct._compacting = false; freezeThinkTime(ct); markCallsDone(ct); delete ct._roundBase; last = ct; }                                                                                                                        
      markTurnFinalized(f.turnId);                    
      state.activeTurnId = null;
      cacheOpenMessages();                                                                             
      state.streaming = false;
      setComposerStreaming(false);
      flushQueue();
      break;
    }
  }
                                                                                 
                                                                              
                                                                              
                                                                            
                                                                      
                                                                                 
                                                                                 
                                                               
  if (f.turnId != null && !isFinalizedTurn(f.turnId) && f.kind !== 'done' && f.kind !== 'error') {
    state.activeTurnId = f.turnId;
                                                                                     
                                                                                       
    if (state.rateLimit && (state.rateLimit.sessionId == null || state.rateLimit.sessionId === f.sessionId)) clearRateLimit();
  }
  const finalizedDelta = isFinalizedTurn(f.turnId);
  if (f.kind !== 'done' && f.kind !== 'error' && f.kind !== 'stopped' && !state.streaming && !finalizedDelta) {
    const sinceStop = Date.now() - (state._stopTs || 0);
    const sinceMeta = Date.now() - (state._metaStreamTs || 0);
    if (sinceStop > 3000 && sinceMeta > 1500) { state.streaming = true; setComposerStreaming(true); }
  }
                                                                                  
                                                                                    
                                                                      
  renderThreadIncremental(last);
}

                                                                                
                                                                                 
                                                                                  
function markTurnFinalized(turnId) {
  if (turnId == null) return;
  state.lastFinalizedTurnId = turnId;
  state.finalizedTurnIds.add(turnId);
                                                                                      
                                                                                   
                                                                                     
  if (state.finalizedTurnIds.size > 800) {
    const oldest = state.finalizedTurnIds.values().next().value;
    state.finalizedTurnIds.delete(oldest);
  }
  if (state.activeTurnId === turnId) state.activeTurnId = null;
}
                                                                                  
                                                            
function isFinalizedTurn(turnId) {
  return turnId != null && state.finalizedTurnIds.has(turnId);
}

                                                                          
                                                                                 
                                                                             
                                                              
function applyTodos(f) {
  state.todos = Array.isArray(f.todos) ? f.todos.filter((t) => t && t.content) : [];
  refreshPlanStrip();
}

function planStripNode() {
  const wrap = el('div', { class: 'plan-strip', id: 'plan-strip' });
  fillPlanStrip(wrap);
  return wrap;
}
function refreshPlanStrip() {
  const wrap = $('#plan-strip');
  if (wrap) fillPlanStrip(wrap);
}
function fillPlanStrip(wrap) {
  wrap.innerHTML = '';
  const todos = state.todos || [];
  if (!todos.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.classList.toggle('open', !!state.planOpen);

  const total = todos.length;
  const done = todos.filter((t) => t.status === 'completed').length;
  const active = todos.find((t) => t.status === 'in_progress');
  const allDone = done === total;
  const current = active ? active.content : (allDone ? 'All steps complete' : (todos.find((t) => t.status !== 'completed') || {}).content || '');

  const head = el('button', { class: 'plan-head', onclick: () => { haptic(); state.planOpen = !state.planOpen; fillPlanStrip(wrap); } },
    el('span', { class: 'plan-ic' + (allDone ? ' done' : '') }, allDone ? '✓' : '◔'),
    el('span', { class: 'plan-count' }, done + '/' + total + ' done'),
    el('span', { class: 'plan-current' + (active ? ' live' : '') }, current || 'Plan'),
    el('span', { class: 'plan-caret' }, '›'));
  wrap.appendChild(head);

  if (state.planOpen) {
    const list = el('div', { class: 'plan-list' });
    for (const t of todos) {
      const st = t.status === 'completed' ? 'done' : t.status === 'in_progress' ? 'active' : 'pending';
      const glyph = st === 'done' ? '✓' : st === 'active' ? '◔' : '○';
      list.appendChild(el('div', { class: 'plan-item ' + st },
        el('span', { class: 'plan-item-ic' }, glyph),
        el('span', { class: 'plan-item-txt' }, t.content)));
    }
    wrap.appendChild(list);
  }
}

                                                                                       
                                                                                 
                                                                                    
                                                                           
function applyAsk(ask) {
  state.ask = ask;
  state.askMulti = {};
  refreshAskBanner();
                                                                             
  if (state.screen === 'chat' && ask.sessionId === state.openId) openAskSheet();
  else {
    haptic();
    showToast('info', 'Input needed', ask.title || ask.message || 'The agent is asking you something.');
  }
}
function clearAsk() {
  state.ask = null;
  state.askMulti = {};
  if (state._askSheet) closeSheet();
  refreshAskBanner();
}
                                                                                
                                                                                 
function askBannerNode() {
  const wrap = el('div', { class: 'ask-banner', id: 'ask-banner' });
  fillAskBanner(wrap);
  return wrap;
}
function refreshAskBanner() { const w = $('#ask-banner'); if (w) fillAskBanner(w); }
function fillAskBanner(wrap) {
  wrap.innerHTML = '';
  const ask = state.ask;
  if (!ask || ask.sessionId !== state.openId) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.appendChild(el('button', { class: 'ask-banner-btn', onclick: () => { haptic(); openAskSheet(); } },
    el('span', { class: 'ask-banner-dot' }),
    el('span', { class: 'ask-banner-txt' }, ask.title || ask.message || 'The agent needs your input'),
    el('span', { class: 'ask-banner-cta' }, 'Answer')));
}

                                                                                      
                                                                                         
                                                                                            
function rateLimitBannerNode() {
  const wrap = el('div', { class: 'rl-banner', id: 'rl-banner' });
  fillRateLimitBanner(wrap);
  return wrap;
}
function refreshRateLimitBanner() { const w = $('#rl-banner'); if (w) fillRateLimitBanner(w); }
function fillRateLimitBanner(wrap) {
  wrap.innerHTML = '';
  const rl = state.rateLimit;
                                                                               
  if (!rl || (rl.sessionId != null && rl.sessionId !== state.openId)) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  const multi = (state.accounts && state.accounts.length > 1);
                                                                                        
                                                                                          
                                                                            
  const raw = (state.rateLimit && state.rateLimit.msg) || '';
  const resetHint = (raw.match(/reset[^.]*?(?:at|in|by)\s[^.]+/i) || raw.match(/resets?\s[^.]+/i) || [])[0];
  const sub = resetHint ? resetHint.trim().slice(0, 80) : (multi ? 'Plan limit hit on this account (all models). Switch account to continue.' : 'Plan limit hit (all models). Wait for reset, or add another account.');
  wrap.appendChild(el('button', { class: 'rl-banner-btn', onclick: () => { haptic(); openDrawer(); } },
    el('span', { class: 'rl-banner-ic', html: ICON.bolt || '⚠' }),
    el('span', { class: 'rl-banner-txt' },
      el('span', { class: 'rl-banner-ttl' }, 'Rate limit reached'),
      el('span', { class: 'rl-banner-sub' }, sub)),
    el('span', { class: 'rl-banner-cta' }, multi ? 'Switch' : 'Accounts')));
  wrap.appendChild(el('button', { class: 'rl-banner-x', 'aria-label': 'Dismiss', onclick: (e) => { e.stopPropagation(); haptic(); clearRateLimit(); }, html: ICON.close }));
}
function clearRateLimit() { if (!state.rateLimit) return; state.rateLimit = null; refreshRateLimitBanner(); }

const ASK_KINDS = { ask: 1, confirm: 1, choice: 1, form: 1 };
function openAskSheet() {
  const ask = state.ask;
  if (!ask) return;
  const kind = ASK_KINDS[ask.kind] ? ask.kind : (Array.isArray(ask.options) && ask.options.length ? 'choice' : 'ask');
  const { scrim } = openSheetNode((sheet) => {
    sheet.classList.add('ask-sheet');
    sheet.appendChild(el('h2', {}, ask.title || 'Agent needs your input'));
    if (ask.message) sheet.appendChild(el('div', { class: 'sub' }, ask.message));
    if (kind === 'confirm') buildAskConfirm(sheet, ask);
    else if (kind === 'choice') buildAskChoice(sheet, ask);
    else if (kind === 'form') buildAskForm(sheet, ask);
    else buildAskText(sheet, ask);
  });
                                                                                    
                                                                   
  state._askSheet = scrim;
  const orig = scrim.remove.bind(scrim);
  scrim.remove = () => { state._askSheet = null; orig(); };
}

                                    
function buildAskConfirm(sheet, ask) {
  const row = el('div', { class: 'ask-actions' });
  row.appendChild(el('button', { class: 'ask-btn primary', onclick: () => answerAsk({ confirmed: true }) },
    ask.confirmLabel || ask.confirm_label || 'Yes'));
  row.appendChild(el('button', { class: 'ask-btn ghost', onclick: () => answerAsk({ confirmed: false }) },
    ask.cancelLabel || ask.cancel_label || 'No'));
  sheet.appendChild(row);
}

                                                                                     
                                                                                       
function buildAskChoice(sheet, ask) {
  const opts = (Array.isArray(ask.options) ? ask.options : []).map(String);
  const rec = ask.recommended != null ? String(ask.recommended) : null;
  const ordered = rec && opts.includes(rec) ? [rec, ...opts.filter((o) => o !== rec)] : opts;
  const multi = !!ask.multi;
  const list = el('div', { class: 'ask-opts' });
  for (const o of ordered) {
    const isRec = rec != null && o === rec;
    const btn = el('button', { class: 'ask-opt' + (isRec ? ' recommended' : ''), onclick: () => {
      haptic();
      if (multi) { state.askMulti[o] = !state.askMulti[o]; btn.classList.toggle('on', !!state.askMulti[o]); }
      else answerAsk({ selected: o });
    } },
      multi ? el('span', { class: 'ask-check' }) : null,
      el('span', { class: 'ask-opt-txt' }, o),
      isRec ? el('span', { class: 'ask-badge' }, 'Recommended') : null);
    if (multi && state.askMulti[o]) btn.classList.add('on');
    list.appendChild(btn);
  }
  sheet.appendChild(list);

  const allowOther = ask.allowOther !== false && ask.allow_other !== false;
  let otherInput = null;
  if (allowOther) {
    otherInput = el('input', { class: 'ask-input', type: 'text',
      placeholder: ask.placeholder || 'Other…', enterkeyhint: 'send' });
    otherInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && otherInput.value.trim()) { e.preventDefault(); answerAsk({ selected: otherInput.value.trim() }); }
    });
    sheet.appendChild(el('div', { class: 'ask-other' }, otherInput));
  }
  if (multi || allowOther) {
    sheet.appendChild(el('button', { class: 'ask-btn primary wide', onclick: () => {
      const typed = otherInput && otherInput.value.trim();
      if (multi) {
        const picked = ordered.filter((o) => state.askMulti[o]);
        if (typed) picked.push(typed);
        if (!picked.length) { showToast('info', 'Pick at least one', 'Select an option or type one.'); return; }
        answerAsk({ selected: picked });
      } else if (typed) {
        answerAsk({ selected: typed });
      } else {
        showToast('info', 'Pick an option', 'Tap a choice or type your own.');
      }
    } }, multi ? 'Send selection' : 'Send'));
  }
}

                                       
function buildAskText(sheet, ask) {
  const ta = el('textarea', { class: 'ask-input ask-textarea', rows: '3',
    placeholder: ask.placeholder || 'Type your answer…' });
  sheet.appendChild(ta);
  const row = el('div', { class: 'ask-actions' });
  row.appendChild(el('button', { class: 'ask-btn primary', onclick: () => {
    const v = ta.value.trim();
    if (!v) { showToast('info', 'Empty answer', 'Type something to send.'); return; }
    answerAsk({ answer: v });
  } }, 'Send'));
  sheet.appendChild(row);
  setTimeout(() => { try { ta.focus(); } catch {} }, 80);
}

                                                                                   
function buildAskForm(sheet, ask) {
  const qs = (Array.isArray(ask.questions) ? ask.questions : []).filter((q) => q && (q.id || q.label));
  const fields = el('div', { class: 'ask-form' });
  const getters = [];
  qs.forEach((q, i) => {
    const qid = q.id || ('q' + i);
    const type = q.type === 'confirm' ? 'confirm' : q.type === 'choice' ? 'choice' : 'text';
    const field = el('div', { class: 'ask-field' });
    field.appendChild(el('label', { class: 'ask-field-lbl' }, esc(q.label || qid) + (q.required ? ' *' : '')));
    if (type === 'confirm') {
      let val = null;
      const yn = el('div', { class: 'ask-yn' });
      const yes = el('button', { class: 'ask-yn-btn', onclick: () => { val = true; yes.classList.add('on'); no.classList.remove('on'); haptic(); } }, 'Yes');
      const no = el('button', { class: 'ask-yn-btn', onclick: () => { val = false; no.classList.add('on'); yes.classList.remove('on'); haptic(); } }, 'No');
      yn.appendChild(yes); yn.appendChild(no); field.appendChild(yn);
      getters.push(() => ({ id: qid, value: val, required: !!q.required, ok: val !== null }));
    } else if (type === 'choice') {
      const opts = (Array.isArray(q.options) ? q.options : []).map(String);
      const rec = q.recommended != null ? String(q.recommended) : null;
      const ordered = rec && opts.includes(rec) ? [rec, ...opts.filter((o) => o !== rec)] : opts;
      let val = null;
      const wrap = el('div', { class: 'ask-opts compact' });
      for (const o of ordered) {
        const isRec = rec != null && o === rec;
        const b = el('button', { class: 'ask-opt' + (isRec ? ' recommended' : ''), onclick: () => {
          val = o; haptic();
          [...wrap.children].forEach((c) => c.classList.remove('on')); b.classList.add('on');
        } }, el('span', { class: 'ask-opt-txt' }, o), isRec ? el('span', { class: 'ask-badge' }, 'Rec') : null);
        wrap.appendChild(b);
      }
      field.appendChild(wrap);
      getters.push(() => ({ id: qid, value: val, required: !!q.required, ok: val !== null }));
    } else {
      const inp = el('input', { class: 'ask-input', type: 'text', placeholder: q.placeholder || '' });
      field.appendChild(inp);
      getters.push(() => ({ id: qid, value: inp.value.trim(), required: !!q.required, ok: !!inp.value.trim() }));
    }
    fields.appendChild(field);
  });
  sheet.appendChild(fields);
  sheet.appendChild(el('button', { class: 'ask-btn primary wide', onclick: () => {
    const answers = {};
    let missing = false;
    for (const g of getters) { const r = g(); if (r.required && !r.ok) missing = true; answers[r.id] = r.value; }
    if (missing) { showToast('info', 'Missing answers', 'Fill the required fields (*).'); return; }
    answerAsk({ answers });
  } }, 'Submit'));
}

                                                                            
                                                                 
                                                                         
function answerAsk(payload) {
  const ask = state.ask;
  if (!ask || state._askDelivery) return;
  haptic();
  const requestId = relay.send('ask.answer', {
    askId: ask.id,
    sessionId: ask.sessionId,
    kind: ask.kind,
    ...payload,
  }, true);
  if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
    showToast('error', 'Answer not sent', requestId === RELAY_QUEUE_FULL ? 'The send queue is full.' : 'Reconnect and try again.');
    return;
  }
  state._askDelivery = requestId;
  setSheetLocked(true);
  beginDeliveryWait(requestId, {
    ackTypes: ['ask.answer.result'],
    onAck: () => {
      if (state._askDelivery !== requestId) return;
      state._askDelivery = null;
      setSheetLocked(false);
      clearAsk();
    },
    onReject: (frame) => {
      if (state._askDelivery !== requestId) return;
      state._askDelivery = null;
      setSheetLocked(false);
      showToast('error', 'Answer not confirmed', frame.error || 'The desktop did not confirm your answer.');
    },
  });
}

                                                                                      
                                                                                 
                                                                            
const AGENT_EVENT_CAP = 50;
const pendingWorkerStops = new Map();
const settledWorkerKeys = new Set();

function workerSettlementKey(sessionId, workerId) {
  return String(sessionId || '') + '::' + String(workerId || '');
}
function rearmWorkerSettlement(sessionId, workerId) {
  settledWorkerKeys.delete(workerSettlementKey(sessionId, workerId));
}
function hasSettledWorkerForSession(sessionId) {
  const prefix = String(sessionId || '') + '::';
  for (const key of settledWorkerKeys) if (key.startsWith(prefix)) return true;
  return false;
}
function filterSettledWorkers(sessionId, workers) {
  if (!Array.isArray(workers)) return workers;
  return workers.filter((worker) => {
    const id = worker && worker.id != null ? String(worker.id) : '';
    return !id || !settledWorkerKeys.has(workerSettlementKey(sessionId, id));
  });
}
function settleWorkerInSession(sessionId, workerId) {
  const sid = String(sessionId || '');
  const id = String(workerId || '');
  if (!sid || !id) return false;
  const key = workerSettlementKey(sid, id);
  if (settledWorkerKeys.has(key)) return false;
  settledWorkerKeys.add(key);
  if (settledWorkerKeys.size > 800) settledWorkerKeys.delete(settledWorkerKeys.values().next().value);

  const session = state.sessions.find((item) => item && String(item.id) === sid);
  if (!session) return false;
  if (Array.isArray(session.workers)) {
    const next = session.workers.filter((worker) => String(worker && worker.id) !== id);
    const changed = next.length !== session.workers.length || Number(session.workersActive || 0) !== next.length;
    session.workers = next;
    session.workersActive = next.length;
    return changed;
  }
  const count = Math.max(0, Number(session.workersActive) || 0);
  if (!count) return false;
  session.workersActive = count - 1;
  return true;
}

                                                                            
                                                                                 
                                                                       
function workerSettlementRuntime() {
  return {
    state,
    pendingWorkerStops,
    filterSettledWorkers,
    settleWorkerInSession,
    agentList,
    refreshAgentsBadge,
    fillAgentsSheet,
    relay,
    markDesktopAlive,
    showToast,
    requestDeckRender,
    now: () => Date.now(),
  };
}

function settleWorkerTerminal(runtime, sessionId, workerId, phase) {
  const id = String(workerId || '');
  if (!id) return false;
  const agent = runtime.state.agents[id];
  if (agent) {
    agent.done = true;
    if (phase) agent.phase = phase;
  }
  runtime.pendingWorkerStops.delete(id);
  return runtime.settleWorkerInSession(sessionId, id);
}

function applyWorkerActionResult(runtime, f) {
  runtime.markDesktopAlive();
  const action = String(f.action || '');
  const id = String(f.workerId || f.agentId || '');
  if (action !== 'stop') {
    if (f.ok === false) runtime.showToast('error', 'Agent action failed', f.error || 'The desktop rejected that agent action.');
    return;
  }
  if (!id) return;
  const pending = runtime.pendingWorkerStops.get(id);
                                                                               
                                                                            
  const terminal = f.ok === true
    || f.code === 'worker-not-running'
    || f.code === 'worker-not-found'
    || f.code === 'conflict'
    || f.code === 'not_found';
  if (terminal) {
    settleWorkerTerminal(runtime, f.sessionId || runtime.state.openId, id, 'Stopped');
    runtime.relay.send('sessions.list');
  } else {
    runtime.pendingWorkerStops.delete(id);
    const agent = runtime.state.agents[id];
    if (agent) agent.phase = (pending && pending.previousPhase) || '';
    runtime.showToast('error', 'Could not stop agent', f.error || 'The desktop rejected the Stop request.');
  }
  runtime.refreshAgentsBadge();
  if (runtime.state._agentsSheetOpen) runtime.fillAgentsSheet();
  runtime.requestDeckRender();
}

function applyWorkflow(f) {
  const ev = f.event;
  if (!ev || !ev.agentId) return;
  const id = String(ev.agentId);
  const sessionId = String(f.sessionId || state.openId || '');
  if (ev.type === 'spawn') rearmWorkerSettlement(sessionId, id);
  let a = state.agents[id];
  if (!a) {
    a = { agentId: id, label: ev.label || 'Agent', phase: '', lastSummary: '', lastTool: '', done: false, events: [] };
    state.agents[id] = a;
    state.agentOrder.push(id);
  }
  if (ev.label) a.label = ev.label;
  if (ev.phase) a.phase = ev.phase;
  if (ev.tool) a.lastTool = ev.tool;
  if (ev.summary) a.lastSummary = ev.summary;
  if (ev.model) a.model = ev.model;                                                       
  if (ev.provider) a.provider = ev.provider;
  if (ev.effort) a.effort = ev.effort;
  if (ev.type === 'done') {
    a.done = true;
    pendingWorkerStops.delete(id);
    settleWorkerInSession(sessionId, id);
  }
  if (ev.type === 'spawn') {
    a.done = false;
    const session = state.sessions.find((item) => item && String(item.id) === sessionId);
    if (session && !Array.isArray(session.workers)) {
      session.workersActive = Math.max(Number(session.workersActive) || 0, activeAgentCount());
    }
  }
  a.events.push({ type: ev.type || 'event', summary: ev.summary || '', tool: ev.tool || '', phase: ev.phase || '', ok: ev.ok, ts: ev.ts || Date.now() });
  if (a.events.length > AGENT_EVENT_CAP) a.events.splice(0, a.events.length - AGENT_EVENT_CAP);
  refreshAgentsBadge();
  requestDeckRender();
                                                        
  if (state._agentsSheetOpen) fillAgentsSheet();
}

function agentList() { return state.agentOrder.map((id) => state.agents[id]).filter(Boolean); }

                                                                            
                                                                                
                                                                           
                                                                                
                                                                              
                                                                       
                                                                               
                                                                                 
                                                                                 
                                                                        
                                                                 
function reconcileWorkersRosterState(runtime, sessionId, workers) {
  if (!sessionId || !Array.isArray(workers)) return workers;
  const liveWorkers = runtime.filterSettledWorkers(sessionId, workers);
  const runtimeState = runtime.state;
  if (String(sessionId) !== String(runtimeState.openId)) return liveWorkers;

  const liveIds = new Set();
  let touched = false;
  for (const worker of liveWorkers) {
    if (!worker || worker.id == null) continue;
    const id = String(worker.id);
    liveIds.add(id);
    let agent = runtimeState.agents[id];
    if (!agent) {
      agent = { agentId: id, label: '', phase: '', lastSummary: '', lastTool: '', done: false, events: [] };
      runtimeState.agents[id] = agent;
      runtimeState.agentOrder.push(id);
    }
    if (worker.title && (!agent.label || agent.label === 'Agent')) agent.label = worker.title;
    if (worker.model && !agent.model) agent.model = worker.model;
    if (worker.mode && !agent.effort) agent.effort = worker.mode;                                                   
    if (worker.startedAt && !agent.startedAt) agent.startedAt = worker.startedAt;
    if (!agent.phase && worker.phase) agent.phase = worker.phase === 'running' ? '' : worker.phase;
    const pendingStop = runtime.pendingWorkerStops.get(id);
                                                                            
                                                                 
    if (pendingStop && runtime.now() - (pendingStop.requestedAt || 0) >= 5000) {
      runtime.pendingWorkerStops.delete(id);
      agent.phase = worker.phase || pendingStop.previousPhase || agent.phase || '';
    }
                                                                                   
                                                                             
                                                                  
    if (worker.phase === 'done' || worker.phase === 'error') {
      settleWorkerTerminal(runtime, sessionId, id, '');
    } else if (!runtime.pendingWorkerStops.has(id) && !agent.events.length) {
      agent.done = false;
    }
    touched = true;
  }
                                                                              
                                                                                 
  for (const agent of runtime.agentList()) {
    if (!agent || agent.done || liveIds.has(String(agent.agentId))) continue;
    const id = String(agent.agentId);
    const wasStopping = runtime.pendingWorkerStops.has(id);
    settleWorkerTerminal(runtime, sessionId, id, wasStopping ? 'Stopped' : 'Done');
    touched = true;
  }
  if (touched) {
    runtime.refreshAgentsBadge();
    if (runtimeState._agentsSheetOpen) runtime.fillAgentsSheet();
  }
                                                                               
                                                                           
  return runtime.filterSettledWorkers(sessionId, workers);
}

function reconcileWorkersRoster(sessionId, workers) {
  if (!Array.isArray(workers)) return;
  return reconcileWorkersRosterState(workerSettlementRuntime(), sessionId, workers);
}

                                                                                            
                                                                                             
                                                  
function agentProviderColor(provider, model) {
  const p = String(provider || providerOf(model) || '').toLowerCase();
  if (p === 'openai' || p === 'codex') return '#7FA88C';                  
  if (p === 'xai' || p === 'grok') return '#B3A79C';                     
  if (p === 'kimi' || p === 'moonshot') return '#6E8CA0';                   
  if (p === 'bedrock') return '#C9A227';
  if (p === 'vertex') return '#6E8CA0';
  return 'rgb(var(--accent-rgb))';                                                   
}
function agentModelMetaNode(a) {
  if (!a || !a.model) return null;
  const bits = [shortModel(a.model)];
  if (a.effort) bits.push(effortLabel(a.provider || providerOf(a.model), a.effort));
  return el('div', { class: 'agent-model' },
    el('span', { class: 'agent-model-dot', style: (function(){ const c = agentProviderColor(a.provider, a.model); return 'background:' + c + ';color:' + c; })() }),
    el('span', { class: 'agent-model-txt' }, bits.join(' · ')));
}
function activeAgentCount() {
  return agentList().filter((a) => !a.done && !pendingWorkerStops.has(String(a.agentId))).length;
}

function visibleWorkersActive(session, pendingStops = pendingWorkerStops) {
  if (!session) return 0;
  const sid = String(session.id || '');
  const remoteCount = Math.max(0, Number(session.workersActive) || 0);
  let pending = 0;
  for (const value of pendingStops.values()) {
    if (value && String(value.sessionId || '') === sid) pending += 1;
  }
  return Math.max(0, remoteCount - pending);
}

                                                                                 
                                                                                  
                                                                                 
                                                                                 
                                                                                 
function openWorkersActive() {
  const s = (state.sessions || []).find((x) => x && x.id === state.openId);
  return visibleWorkersActive(s);
}
function agentsBadgeNode() {
                                                                                   
  const count = Math.max(activeAgentCount(), openWorkersActive());
  const working = state.streaming || count > 0;
                                                                                   
                                                                                     
                                                                                       
                                                                            
  if (count <= 0 && !working) return el('span', { id: 'agents-badge', style: 'display:none' });
                                                                                
                                                                              
  const running = agentList().find((a) => !a.done && !pendingWorkerStops.has(String(a.agentId)));
  const bits = [];
                                                                               
                                                                                  
  if (count > 0) { bits.push(count + (count === 1 ? ' worker' : ' workers')); if (running && running.label) bits.push(running.label); }
  else bits.push('Thinking');
  const badge = el('button', { class: 'agents-badge live', id: 'agents-badge',
    onclick: () => { haptic(); openAgentsSheet(); }, 'aria-label': (count > 0 ? count + ' workers running' : 'Assistant is thinking') },
    el('span', { class: 'agents-pulse' }),
    el('span', { class: 'agents-lbl' }, bits.join(' · ')),
    el('span', { class: 'agents-run', id: 'agents-age' }, livenessLabel()),
    el('span', { class: 'agents-chev', html: ICON.chev }));
  if (working) ensureLivenessTicker();
  return badge;
}

                                                                                  
                                                                                   
                                                                                   
function livenessLabel() {
  if (!state.streaming && !(state.sessions.find((s) => s.id === state.openId) || {}).workersActive) return 'running';
  const recv = state._hbRecv || 0;
  if (!recv) return 'running';
  const age = Math.max(0, Math.round((Date.now() - recv) / 1000));
  if (age <= 6) return 'running';
  if (age <= 16) return age + 's';
  return 'reconnecting…';
}
let _liveTicker = null;
function stopLivenessTicker() { if (_liveTicker) { clearInterval(_liveTicker); _liveTicker = null; } }
function ensureLivenessTicker() {
  if (_liveTicker) return;
  _liveTicker = setInterval(() => {
    if (state.screen !== 'chat') { stopLivenessTicker(); return; }
    const working = state.streaming || Math.max(activeAgentCount(), openWorkersActive()) > 0;
    const age = $('#agents-age');
    if (age) age.textContent = livenessLabel();
    if (!working) stopLivenessTicker();
  }, 1000);
}
function refreshAgentsBadge() {
  const old = $('#agents-badge');
  if (old && old.parentNode) old.parentNode.replaceChild(agentsBadgeNode(), old);
}

                                                                               
                                                                               
let agentsSheetBodyEl = null;
function sendWorkerControl(type, worker, payload = {}) {
  if (!state.openId) return null;
  const frame = {
    sessionId: state.openId,
    ...(worker ? { workerId: worker.agentId } : {}),
    ...payload,
  };
  const requestId = relay.send(type, frame, true);
  if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
    showToast('error', 'Agent action not queued', requestId === RELAY_QUEUE_FULL ? 'The control queue is full.' : 'Reconnect and try again.');
    return null;
  }
  haptic();
  return requestId;
}

function requestWorkerStop(worker) {
  if (!worker || !worker.agentId) return;
  if (worker.done) return;
  if (pendingWorkerStops.has(worker.agentId)) return;
  const requestId = sendWorkerControl('worker.stop', worker);
  if (!requestId) return;
  pendingWorkerStops.set(worker.agentId, {
    requestId,
    sessionId: state.openId,
    previousPhase: worker.phase || '',
    requestedAt: Date.now(),
  });
  beginDeliveryWait(requestId, {
    ackTypes: ['worker.action.result'],
    onReject: (frame) => {
      const pending = pendingWorkerStops.get(worker.agentId);
      if (!pending || pending.requestId !== requestId) return;
      pendingWorkerStops.delete(worker.agentId);
      worker.phase = pending.previousPhase || '';
      fillAgentsSheet();
      refreshAgentsBadge();
      showToast('error', 'Could not stop agent', frame.error || 'The desktop did not confirm Stop.');
    },
  });
  worker.phase = 'Stopping';
  refreshAgentsBadge();
  requestDeckRender();
  fillAgentsSheet();
                                                                            
                                                                        
  setTimeout(() => {
    if (pendingWorkerStops.has(worker.agentId)) relay.send('sessions.list');
  }, 1200);
  setTimeout(() => {
    if (pendingWorkerStops.has(worker.agentId)) relay.send('sessions.list');
  }, 6000);
}

function openWorkerPrompt(worker, kind) {
  closeSheet();
  requestAnimationFrame(() => openSheetNode((sheet) => {
    const adding = kind === 'add';
    sheet.classList.add('worker-control-sheet');
    sheet.appendChild(el('h2', {}, adding ? 'Request an agent' : 'Steer ' + (worker.label || 'agent')));
    sheet.appendChild(el('div', { class: 'sub' }, adding
      ? 'Describe one bounded job. Apex chooses the worker and reports it here.'
      : 'Send guidance into this running worker without interrupting its parent chat.'));
    const input = el('textarea', {
      class: 'worker-control-input',
      rows: '4',
      placeholder: adding ? 'What should the agent do?' : 'What should change?',
      'aria-label': adding ? 'Agent request' : 'Agent guidance',
    });
    sheet.appendChild(input);
    const send = el('button', { class: 'sheet-action primary', type: 'button', onclick: () => {
      const message = input.value.trim();
      if (!message) { input.focus(); return; }
      const requestId = adding
        ? sendWorkerControl('worker.add', null, { request: message, prompt: message })
        : sendWorkerControl('worker.message', worker, { message });
      if (!requestId) return;
      input.disabled = true;
      send.disabled = true;
      setSheetLocked(true);
      beginDeliveryWait(requestId, {
        ackTypes: ['worker.action.result'],
        onAck: () => {
          setSheetLocked(false);
          closeSheet();
          showToast('success', adding ? 'Agent accepted' : 'Guidance accepted', adding ? 'The desktop confirmed the worker request.' : 'The worker confirmed the guidance.');
        },
        onReject: (frame) => {
          input.disabled = false;
          send.disabled = false;
          setSheetLocked(false);
          showToast('error', 'Agent action not confirmed', frame.error || 'Your text is still here to retry.');
        },
      });
    } }, adding ? 'Add agent' : 'Send guidance');
    sheet.appendChild(send);
    requestAnimationFrame(() => input.focus());
  }));
}

function openAgentsSheet() {
  state._agentsSheetOpen = true;
  state._agentExpanded = state._agentExpanded || {};
  openSheetNode((sheet, scrim) => {
    sheet.classList.add('agents-sheet');
    const titleRow = el('div', { class: 'agents-sheet-title' },
      el('div', {}, el('h2', {}, 'Agents'), el('div', { class: 'sub' }, 'Live workers attached to this chat.')),
      el('button', { class: 'agent-add', type: 'button', onclick: () => openWorkerPrompt(null, 'add') }, 'Add'));
    sheet.appendChild(titleRow);
    agentsSheetBodyEl = el('div', { class: 'agents-list' });
    sheet.appendChild(agentsSheetBodyEl);
    fillAgentsSheet();
    const orig = scrim.remove.bind(scrim);
    scrim.remove = () => { state._agentsSheetOpen = false; agentsSheetBodyEl = null; orig(); };
  });
}
function fillAgentsSheet() {
  if (!agentsSheetBodyEl) return;
  agentsSheetBodyEl.innerHTML = '';
  const agents = agentList();
  if (!agents.length) {
    const wa = openWorkersActive();
    agentsSheetBodyEl.appendChild(el('div', { class: 'sub', style: 'padding:8px 0' },
      wa > 0
        ? (wa + (wa === 1 ? ' agent is' : ' agents are') + ' working in the background right now. What each one is doing shows up here as they report in.')
        : 'No agents yet.'));
    return;
  }
  for (const a of agents) {
    const expanded = !!state._agentExpanded[a.agentId];
    const card = el('div', { class: 'agent-card' + (expanded ? ' open' : '') });
    const phaseTxt = [a.phase, a.lastTool].filter(Boolean).join(' · ');
    const head = el('button', { class: 'agent-head', onclick: () => {
      haptic(); state._agentExpanded[a.agentId] = !expanded; fillAgentsSheet();
    } },
      el('span', { class: 'agent-state ' + (a.done ? 'done' : 'active') }),
      el('div', { class: 'agent-main' },
        el('div', { class: 'agent-label' }, a.label || 'Agent'),
        agentModelMetaNode(a),
        el('div', { class: 'agent-sub' }, phaseTxt || (a.done ? 'Done' : 'Working') ),
        a.lastSummary ? el('div', { class: 'agent-summary' }, a.lastSummary) : null),
      el('span', { class: 'agent-caret' }, '›'));
    card.appendChild(head);
    const controls = el('div', { class: 'agent-controls', role: 'group', 'aria-label': 'Controls for ' + (a.label || 'agent') },
      el('button', { type: 'button', onclick: () => {
        haptic(); state._agentExpanded[a.agentId] = !expanded; fillAgentsSheet();
      } }, expanded ? 'Hide detail' : 'Inspect'));
    if (!a.done) {
      controls.appendChild(el('button', { type: 'button', onclick: () => openWorkerPrompt(a, 'message') }, 'Steer'));
      const stopping = pendingWorkerStops.has(a.agentId);
      controls.appendChild(el('button', {
        type: 'button',
        class: 'danger',
        disabled: stopping,
        onclick: () => requestWorkerStop(a),
      }, stopping ? 'Stopping' : 'Stop'));
    }
    card.appendChild(controls);
    if (expanded) {
      const evs = el('div', { class: 'agent-events' });
      const list = a.events.slice().reverse();
      if (!list.length) evs.appendChild(el('div', { class: 'agent-ev-empty' }, 'No events.'));
      for (const e of list) {
        const line = [e.tool, e.summary].filter(Boolean).join(': ') || e.phase || '';
        evs.appendChild(el('div', { class: 'agent-ev' },
          el('span', { class: 'agent-ev-type' }, e.type),
          el('span', { class: 'agent-ev-txt' }, line)));
      }
      card.appendChild(evs);
    }
    agentsSheetBodyEl.appendChild(card);
  }
}

                                                                        
let composerInput = null, sendBtn = null, sendModeEl = null, streamToolsEl = null, streamToolsLabelEl = null, attChipsEl = null, attInputEl = null, queueChipsEl = null;
let _composerGrowRaf = 0;

function composerNode() {
  composerInput = el('textarea', { class: 'comp-input', rows: '1', placeholder: 'Message', enterkeyhint: 'send' });
  composerInput.addEventListener('input', onComposerInput);
  composerInput.addEventListener('blur', () => setTimeout(closeSlashMenu, 150));
  composerInput.addEventListener('keydown', (e) => {
    if (slashKeydown(e)) return;                                                
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
                                                                               
                                                       
      if (e.altKey && state.streaming) onSteerNow();
      else onPrimary();
    }
  });

  sendBtn = el('button', { class: 'comp-send', disabled: true, 'aria-label': 'Send' }, '↑');
                                                                                         
                                                                                          
                                                                                       
                                                                                  
                                                                              
                                                                                
  attachLongPress(sendBtn, () => {
    if (state.streaming && composerHasContent()) onSteerNow();
    else if (state.streaming) openStopSheet();
  }, onSendBtn);
                                                                                
                                                                                 
                                                                   
  sendModeEl = el('div', { class: 'send-mode' },
    el('button', { class: 'sm-opt' + (state.steer ? ' on' : ''), onclick: () => setSendMode(true), title: 'Inject into the running turn ASAP' }, '⚡ Steer'),
    el('button', { class: 'sm-opt' + (!state.steer ? ' on' : ''), onclick: () => setSendMode(false), title: 'Send as a new turn when this one ends' }, 'Queue'));
  streamToolsLabelEl = el('span', { class: 'cst-label' }, 'On send');
  streamToolsEl = el('div', { class: 'comp-stream-tools' }, streamToolsLabelEl, sendModeEl);

  attInputEl = el('input', { type: 'file', accept: 'image/*,video/*,application/pdf', multiple: true, style: 'display:none' });
  attInputEl.addEventListener('change', onPickAttachment);
                                                                               
                                                                   
  const attBtn = el('button', { class: 'att-btn', onclick: () => { if (state._composerSendPending) return; haptic(); openPlusSheet(); }, html: ICON.plus, 'aria-label': 'Add attachment or manage capabilities' });

  attChipsEl = el('div', { class: 'att-chips' });
  queueChipsEl = el('div', { class: 'queue-chips' });
  qaChipsEl = quickChipsNode();

  slashMenuEl = el('div', { class: 'slash-menu' });
  slashMenuEl.hidden = true;

  const node = el('div', { class: 'composer', 'data-composer-state': 'idle' },
    qaChipsEl,
    queueChipsEl,
    attChipsEl,
    streamToolsEl,
    slashMenuEl,
    el('div', { class: 'comp-row' },
      attInputEl, attBtn,
      el('div', { class: 'comp-field' }, composerInput),
      sendBtn));

  setComposerStreaming(state.streaming);
  renderAttChips();
  renderQueueChips();
  syncQuickChips();
                                                                            
                                                                          
  requestAnimationFrame(() => {
    try { syncComposerVisualState(); syncThreadPad(); } catch {}
  });
  return node;
}

// Composer-docked                                                              
                                                                              
                                                       
let qaChipsEl = null;
const QUICK_PROMPTS = [
  ['Status', 'Give me a quick status update - what are you working on and what\u2019s next?'],
  ['Continue', 'Continue where we left off.'],
  ['Summarize', 'Summarize this session so far in a few bullets.'],
  ['Needs me?', 'Is anything blocked waiting on me right now?'],
];
function quickChipsNode() {
  const wrap = el('div', { class: 'qa-chips', role: 'group', 'aria-label': 'Quick prompts' });
  for (const [label, text] of QUICK_PROMPTS) {
    wrap.appendChild(el('button', { class: 'qa-chip', type: 'button', onclick: () => {
      if (!composerInput) return;
      haptic();
      composerInput.value = text;
      autoGrow();
      updateSendEnabled();
      composerInput.focus();
    } }, label));
  }
  return wrap;
}
function syncQuickChips() {
  if (!qaChipsEl) return;
  const show = state.screen === 'chat' && !state.streaming && !state.messages.length && !state._histLoading;
  qaChipsEl.style.display = show ? '' : 'none';
  try { syncThreadPad(); } catch {}
}

                                                                             
                                                                              
                                                                               
                                                                               
function composerHasContent() {
  return !!(composerInput && composerInput.value.trim()) ||
    !!(state.pendingAtts && state.pendingAtts.length);
}

                                                             
                                                  
                                               
                                                                                
                                                                                 
                                                                               
function onSendBtn() {
                                                                                    
                                                                                      
                                                                                    
                                                                                     
                                                                                         
                                                                                         
  const _now = Date.now();
  if (_now - (state._sendBtnAt || 0) < 350) return;
  state._sendBtnAt = _now;
  if (state.streaming && !composerHasContent()) {
                                                                               
                                                                                   
                                                                    



    if (Date.now() - (state._lastSendTs || 0) < 600) return;
    onStop();
  } else onPrimary();
}

                          
                              
                                                                                    
                                                                          
                                                                  
                                                                  
function onPrimary() {
                                                                                
                                                                             
  const typed = composerInput ? composerInput.value.trim() : '';
  if (typed && typed[0] === '/' && handleSlashSubmit(typed)) return;
  if (state.streaming) {
    const hasAtts = !!(state.pendingAtts && state.pendingAtts.length);
                                                                          
    if (!state.steer || hasAtts) {
      queueTyped();
      return;
    }
    onSteerNow();
    return;
  }
  onSend();
}

const ATTACHMENT_MAX_COUNT = 4;
const ATTACHMENT_MAX_FILE_BYTES = 12 * 1024 * 1024;
const ATTACHMENT_MAX_TOTAL_BYTES = 24 * 1024 * 1024;

async function onPickAttachment() {
  const files = attInputEl.files ? Array.from(attInputEl.files) : [];
  attInputEl.value = '';
  if (state._composerSendPending || !files.length) return;
  const room = Math.max(0, ATTACHMENT_MAX_COUNT - state.pendingAtts.length);
  if (!room) {
    showToast('warn', 'Attachment limit reached', 'Send or remove an attachment before adding another.');
    return;
  }
  if (files.length > room) showToast('warn', 'Some files were not added', 'You can attach up to ' + ATTACHMENT_MAX_COUNT + ' files per message.');
  let totalBytes = state.pendingAtts.reduce((sum, item) => sum + String(item && item.dataUrl || '').length, 0);
  let added = 0;
                                                                             
                                                      
  for (const file of files.slice(0, room)) {
    if (file.size > ATTACHMENT_MAX_FILE_BYTES) {
      showToast('warn', 'File too large', (file.name || 'This file') + ' is over the 12 MB limit.');
      continue;
    }
    const attachment = await prepAttachment(file);
    if (!attachment) {
      showToast('warn', 'Could not read attachment', file.name || 'The selected file could not be read.');
      continue;
    }
    const bytes = String(attachment.dataUrl || '').length;
    if (totalBytes + bytes > ATTACHMENT_MAX_TOTAL_BYTES) {
      showToast('warn', 'Attachment total too large', 'Keep the combined attachments under 24 MB.');
      continue;
    }
    totalBytes += bytes;
    state.pendingAtts.push(attachment);
    added++;
  }
  if (added) { renderAttChips(); haptic(); }
}

                                                                                
                                                      
function prepAttachment(file) {
  return new Promise((resolve) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const raw = String(reader.result || '');
      if (!file.type || !file.type.startsWith('image/')) {
        return resolve({ name: file.name || 'file', mime: file.type || 'application/octet-stream', dataUrl: raw });
      }
      const img = new Image();
      img.onerror = () => resolve({ name: file.name || 'image', mime: file.type || 'image/png', dataUrl: raw });
      img.onload = () => {
        try {
                                                                                 
                                                                                   
                                                                                
                                                                                 
                                                           
          const MAX = 1568;
          const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          const scale = Math.min(1, MAX / Math.max(w, h || 1));
                                                                        
          if (scale >= 1 && raw.length < 900 * 1024) {
            return resolve({ name: file.name || 'image', mime: file.type || 'image/png', dataUrl: raw });
          }
          const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round((h || w) * scale));
          const cv = document.createElement('canvas');
          cv.width = cw; cv.height = ch;
          const ctx = cv.getContext('2d');
                                                                                  
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          const out = cv.toDataURL('image/jpeg', 0.82);
                                                                              
          const dataUrl = (out && out.length < raw.length) ? out : raw;
          const mime = dataUrl === out ? 'image/jpeg' : (file.type || 'image/png');
          const name = dataUrl === out ? (file.name || 'image').replace(/\.(png|webp|heic|heif)$/i, '.jpg') : (file.name || 'image');
          resolve({ name, mime, dataUrl });
        } catch {
          resolve({ name: file.name || 'image', mime: file.type || 'image/png', dataUrl: raw });
        }
      };
      img.src = raw;
    };
    reader.readAsDataURL(file);
  });
}

function renderAttChips() {
  if (!attChipsEl) return;
  attChipsEl.innerHTML = '';
  attChipsEl.style.display = state.pendingAtts.length ? 'flex' : 'none';
  state.pendingAtts.forEach((a, i) => {
                                                                                    
                                                                                   
    const isImg = /^image\//.test(String(a.mime || ''));
    const preview = isImg
      ? el('img', { src: a.dataUrl, alt: a.name })
      : el('span', { class: 'att-file' },
          el('span', { class: 'att-file-ext' }, (String(a.name || '').split('.').pop() || 'file').slice(0, 5).toUpperCase()),
          el('span', { class: 'att-file-name' }, a.name || 'attachment'));
    attChipsEl.appendChild(el('div', { class: 'att-chip' + (isImg ? '' : ' is-file') },
      preview,
      el('button', { class: 'att-x', 'aria-label': 'Remove ' + (a.name || 'attachment'), onclick: () => { if (state._composerSendPending) return; state.pendingAtts.splice(i, 1); renderAttChips(); haptic(); } }, 'x')));
  });
  updateSendEnabled();
  try { syncThreadPad(); } catch {}
}

function syncComposerVisualState() {
  const composer = document.querySelector('.composer');
  if (!composer) return;
  let mode = 'idle';
  if (state._composerSendPending) mode = 'pending';
  else if (state.streaming && !composerHasContent()) mode = 'stop';
  else if (state.streaming) mode = state.steer ? 'steer' : 'queue';
  else if (composerHasContent()) mode = 'send';
  if (composer.getAttribute('data-composer-state') !== mode) {
    composer.setAttribute('data-composer-state', mode);
  }
}

function updateSendEnabled() {
  updateStreamTools();
  syncComposerVisualState();
  if (!sendBtn) return;
  if (state._composerSendPending || state._steerDelivery || state._stopDelivery) { sendBtn.disabled = true; return; }
  if (state.streaming) {
                                                                               
                                                                               
                                                                               
    const hasContent = composerHasContent();
    sendBtn.classList.toggle('stop', !hasContent);
    const nextText = hasContent ? '↑' : '■';
    if (sendBtn.textContent !== nextText) sendBtn.textContent = nextText;
    syncSendAria();
    sendBtn.disabled = false;
    return;
  }
  sendBtn.disabled = !composerHasContent();
  syncSendAria();
}

                                                                                     
function syncSendAria() {
  if (!sendBtn) return;
  sendBtn.setAttribute('aria-label', sendBtn.classList.contains('stop') ? 'Stop generating' : 'Send');
}

function autoGrow() {
  if (!composerInput) return;
  composerInput.style.height = 'auto';
  composerInput.style.height = Math.min(composerInput.scrollHeight, 130) + 'px';
                                                                                     
                                                                         
  syncThreadPad();
}

                                                                             
                                                                               
                                                                             
function onComposerInput() {
  updateSlashMenu();
  updateSendEnabled();
  if (_composerGrowRaf) return;
  _composerGrowRaf = requestAnimationFrame(() => {
    _composerGrowRaf = 0;
    autoGrow();
  });
}

                                                                                 
                                                                                    
                                                                            
let _composerRo = null;
let _composerRoTarget = null;
let _threadPadRaf = 0;
function syncThreadPad() {
                                                                            
  if (_threadPadRaf) return;
  _threadPadRaf = requestAnimationFrame(() => {
    _threadPadRaf = 0;
    try {
      const composer = document.querySelector('.composer');
      const scroller = threadEl || document.querySelector('.body.chat-body') || document.querySelector('.chat-body');
      if (!composer || !scroller) return;
                                                                                   
                                                                                  
                                                                                    
                                                                              
                                                                    
      const cRect = composer.getBoundingClientRect();
      const sRect = scroller.getBoundingClientRect();
      const overlap = Math.ceil(Math.max(0, sRect.bottom - cRect.top));
      const pad = Math.max(18, overlap + 12);
      const val = pad + 'px';
      scroller.style.setProperty('--thread-pad-b', val);
      const thread = scroller.querySelector('.thread, .chat-thread') || document.querySelector('.thread, .chat-thread');
      if (thread && thread !== scroller) thread.style.setProperty('--thread-pad-b', val);
                                                                            
      if (typeof ResizeObserver !== 'undefined') {
        if (!_composerRo) _composerRo = new ResizeObserver(() => { syncThreadPad(); });
        if (_composerRoTarget !== composer) {
          try { if (_composerRoTarget) _composerRo.unobserve(_composerRoTarget); } catch {}
          _composerRo.observe(composer);
          _composerRoTarget = composer;
        }
      }
    } catch {}
  });
}

function setSendMode(steer) {
  state.steer = !!steer;
  try { localStorage.setItem('apex.sendMode', state.steer ? 'steer' : 'queue'); } catch {}
  if (sendModeEl) [...sendModeEl.children].forEach((b, i) => b.classList.toggle('on', i === (state.steer ? 0 : 1)));
                                                                               
                                                                                    
  updateStreamTools();
  haptic();
}
                                                                                 
                                                                         
function updateStreamTools() {
  if (streamToolsEl) {
                                                                              
                                                                                 
    const nextDisplay = (state.streaming && composerHasContent()) ? 'flex' : 'none';
    if (streamToolsEl.style.display !== nextDisplay) streamToolsEl.style.display = nextDisplay;
    if (streamToolsLabelEl && streamToolsLabelEl.textContent !== 'On send') streamToolsLabelEl.textContent = 'On send';
    const steerBtn = sendModeEl && sendModeEl.children && sendModeEl.children[0];
    if (steerBtn) {
      if (steerBtn.textContent !== '⚡ Steer') steerBtn.textContent = '⚡ Steer';
      if (steerBtn.title !== 'Inject into the running turn ASAP') steerBtn.title = 'Inject into the running turn ASAP';
    }
  }
                                                                             
  try { syncThreadPad(); } catch {}
}

function setComposerStreaming(on) {
  updateStreamTools();
  syncComposerVisualState();
  syncQuickChips();
  updateChatCompactButton();
                                                                                  
  if (composerInput) composerInput.placeholder = on ? 'Steer this turn…' : 'Message';
  if (on) ensureThinkTicker();                                                                  
  if (!sendBtn) return;
  if (on) {
                                                                                
                                                                                     
    const hasContent = composerHasContent();
    sendBtn.classList.toggle('stop', !hasContent);
    sendBtn.classList.toggle('stop-after', !hasContent && !!state._stopAfterPending);
    sendBtn.textContent = hasContent ? '↑' : '■';
    syncSendAria();
    sendBtn.disabled = false;
  } else {
    closeStopSheet();                                                                       
    state._stopAfterPending = false;                                                     
                                                                               
                                                                                   
    stopThinkTicker();
    stopLivenessTicker();                                                           
    sendBtn.classList.remove('stop'); sendBtn.textContent = '↑'; syncSendAria(); updateSendEnabled();
                                                                           
    try { if (typeof window.__apexTryReload === 'function') window.__apexTryReload(); } catch {}
  }
}

                                                                           
                                                                             
                                                                             
                                                                            
                                                                              
                                                                               
                                                                            
                                                                             
                                                                                
const ATT_CHUNK_BYTES = 600 * 1024;                                           
const ATT_INLINE_MAX = 256 * 1024;                                         
function sendMessageFrame(payload) {
  const atts = Array.isArray(payload.attachments) ? payload.attachments : [];
  diagLog('send', 'attempt', {
    sessionId: payload && payload.sessionId,
    chars: payload && typeof payload.text === 'string' ? payload.text.length : undefined,
    atts: atts.length,
  });
  if (atts.length > ATTACHMENT_MAX_COUNT) {
    showToast('warn', 'Too many attachments', 'Send at most ' + ATTACHMENT_MAX_COUNT + ' files at once.');
    return false;
  }
  const totalAttachmentBytes = atts.reduce((sum, item) => sum + String(item && item.dataUrl || '').length, 0);
  if (totalAttachmentBytes > ATTACHMENT_MAX_TOTAL_BYTES) {
    showToast('warn', 'Attachments too large', 'Keep the combined attachments under 24 MB.');
    return false;
  }
  if (atts.length && !state.attachmentChunking) {
    const tooBig = atts.some((a) => a && typeof a.dataUrl === 'string' && a.dataUrl.length > ATT_INLINE_MAX);
    if (tooBig) {
      showToast('warn', 'Attachment too large to send', 'Update the desktop app to use bounded attachment chunks.');
      return false;
    }
  }

                                                                           
                                                                          
                                                                               
                                                             
  const unconfirmed = state._unconfirmedSend;
  const payloadFingerprint = composerPayloadFingerprint(payload.sessionId, payload.text, atts);
  const withinRetryHorizon = !!unconfirmed
    && typeof unconfirmed.at === 'number'
    && (Date.now() - unconfirmed.at) <= UNCONFIRMED_SEND_REUSE_MS;
  const reusableId = withinRetryHorizon && unconfirmed.id && unconfirmed.fingerprint === payloadFingerprint
    ? unconfirmed.id
    : '';
  if (unconfirmed) state._unconfirmedSend = null;
  const deliveryId = reusableId || relay.nextRequestId();
  if (!deliveryId) {
    showToast('error', 'Secure connection required', 'This browser cannot create a secure delivery identity.');
    return false;
  }
  if (!atts.length || !state.attachmentChunking) {
    payload = { ...payload, id: deliveryId, deliveryId };
    const result = relay.send('message.send', payload, true);
    if (result === RELAY_SEND_OVERSIZE || result === RELAY_QUEUE_FULL || result === null) {
      relay.ackOutbound(deliveryId);
      if (result === RELAY_SEND_OVERSIZE) showToast('warn', 'Message too long', 'Shorten the message before sending it again.');
      else if (result === RELAY_QUEUE_FULL) showToast('error', 'Send queue is full', 'Wait for the desktop to confirm earlier sends.');
      else reconnectingToast();
      return false;
    }
    return deliveryId;
  }

  const wire = [];
  for (let attachmentIndex = 0; attachmentIndex < atts.length; attachmentIndex++) {
    const attachment = atts[attachmentIndex];
    const dataUrl = attachment && typeof attachment.dataUrl === 'string' ? attachment.dataUrl : '';
    if (dataUrl.length > ATT_INLINE_MAX) {
      const uploadId = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const total = Math.ceil(dataUrl.length / ATT_CHUNK_BYTES);
      for (let chunkIndex = 0; chunkIndex < total; chunkIndex++) {
        const chunkId = deliveryId + '.att.' + attachmentIndex + '.' + chunkIndex;
        const result = relay.send('att.chunk', {
          id: chunkId,
          deliveryId,
          uploadId,
          idx: chunkIndex,
          total,
          data: dataUrl.slice(chunkIndex * ATT_CHUNK_BYTES, (chunkIndex + 1) * ATT_CHUNK_BYTES),
        }, false);
        if (result === RELAY_SEND_OVERSIZE || result === RELAY_QUEUE_FULL || result === null) {
          relay.ackOutbound(deliveryId);
          showToast('error', 'Attachment not queued', result === RELAY_QUEUE_FULL ? 'The send queue is full; no part of this message was kept.' : 'The attachment could not be retained.');
          return false;
        }
      }
      wire.push({ name: attachment.name, mime: attachment.mime, uploadId, chunks: total });
    } else {
      wire.push(attachment);
    }
  }

  payload = {
    ...payload,
    id: deliveryId,
    deliveryId,
    attachments: wire,
  };
  const result = relay.send('message.send', payload, true);
  if (result === RELAY_SEND_OVERSIZE || result === RELAY_QUEUE_FULL || result === null) {
    relay.ackOutbound(deliveryId);
    showToast('error', 'Message not queued', result === RELAY_QUEUE_FULL ? 'The send queue is full.' : 'The message could not be retained.');
    return false;
  }
  return deliveryId;
}

                                                                        
                                                                                     
                                            
function reconnectingToast() {
  diagLog('send', 'not sent: socket not open (user told to tap again)');
  try { showToast('warn', 'Reconnecting, tap again', 'Your connection blipped. Send it once more.'); } catch {}
}

                                                                             
                                                                                 
                                                                             
                                                                           
                                                                                
                     
                                                                             
                                                                             
                                                                           
                             
const UNCONFIRMED_SEND_REUSE_MS = 120000;

function composerPayloadFingerprint(sessionId, text, atts) {
  const parts = [String(sessionId || ''), String(text == null ? '' : text).trim()];
  for (const item of (Array.isArray(atts) ? atts : [])) {
    parts.push(String(item && item.name || ''), String(String(item && item.dataUrl || '').length));
  }
  return parts.join('\u0000');
}

function beginComposerAckWait(id, localId, text, atts, sessionId) {
  if (!id || typeof id !== 'string') {
    clearComposerAfterAcceptedSend();
    return;
  }
  clearTimeout(state._composerAckTimer);
  state._composerSendPending = { id, localId, text, atts: Array.isArray(atts) ? atts : [], sessionId };
  if (composerInput) composerInput.disabled = true;
  updateSendEnabled();
  state._composerAckTimer = setTimeout(() => rollbackComposerAckWait(id), 10000);
}

function clearComposerAfterAcceptedSend() {
  if (composerInput) {
    composerInput.value = '';
    composerInput.disabled = false;
    autoGrow();
  }
  state.pendingAtts = [];
  renderAttChips();
  updateSendEnabled();
}

function finishComposerAckWait(id) {
  const p = state._composerSendPending;
  if (!p || p.id !== id) return;
  clearTimeout(state._composerAckTimer);
  state._composerSendPending = null;
                                                                                
  state._unconfirmedSend = null;
  clearComposerAfterAcceptedSend();
}

function rollbackComposerAckWait(id) {
  const p = state._composerSendPending;
  if (!p || p.id !== id) return;
  state._composerSendPending = null;
                                                                             
                                                                               
                                                                                
                                                                            
                                                                              
                                                                    
  state._unconfirmedSend = {
    id: p.id,
    fingerprint: composerPayloadFingerprint(p.sessionId, p.text, p.atts),
                                                                                  
                                                                                  
                                                                               
                                                                           
                                                                            
    at: Date.now(),
  };
  state.streaming = false;
  setComposerStreaming(false);
  if (composerInput) {
    composerInput.disabled = false;
    if (!composerInput.value.trim()) composerInput.value = p.text || '';
    autoGrow();
  }
  if ((!state.pendingAtts || !state.pendingAtts.length) && p.atts && p.atts.length) {
    state.pendingAtts = p.atts.slice();
    renderAttChips();
  }
  const idx = state.messages.findIndex((m) => m && m.id === p.localId && m._local && !m._mirrored);
  if (idx >= 0) {
    removeMessageAt(idx);
    renderThread(true);
  }
  updateSendEnabled();
  try { showToast('warn', 'Send not confirmed', 'Your message is still in the composer. Try again.'); } catch {}
}

                                                                                  
                                                                                  
                                                                                
                                                                                 
                                                                                 
function settleComposerPendingFromHistory(incoming) {
  const p = state._composerSendPending;
  if (!p || !Array.isArray(incoming) || !incoming.length) return;
  const want = (p.text || '').trim();
  const wantAtts = Array.isArray(p.atts) ? p.atts.length : 0;
  for (const x of incoming) {
    if (!x || x.role !== 'user') continue;
    const txt = (x.content || '').trim();
    const nAtt = Array.isArray(x.attachments) ? x.attachments.length : 0;
    if (txt === want && nAtt === wantAtts) { finishComposerAckWait(p.id); return; }
  }
}

                                                                                    
                                                                                  
                                                                                    
                                                                                  
                                                                                     
const _pendingChipAcks = new Map();                              
function beginChipAckWait(sendId, onAck, onReject) {
  if (!sendId || typeof sendId !== 'string') {
    if (typeof onReject === 'function') onReject();
    return;
  }
  const timer = setTimeout(() => {
    _pendingChipAcks.delete(sendId);
    relay.ackOutbound(sendId);
    if (typeof onReject === 'function') onReject();
    try { showToast('warn', 'Send not confirmed', 'Still queued - tap the chip to try again.'); } catch {}
  }, 10000);
  _pendingChipAcks.set(sendId, { onAck, onReject, timer });
}
function resolveChipAck(id) {
  const p = id && _pendingChipAcks.get(id);
  if (!p) return;
  clearTimeout(p.timer);
  _pendingChipAcks.delete(id);
  try { p.onAck(); } catch {}
}

                                                                                               
                                                                                
                                                                             
                                                                                 
                                                        
const SLASH_COMMANDS = [
  { name: '/btw', desc: 'Side question \u2014 doesn\u2019t interrupt the agent', kind: 'sidechat' },
  { name: '/recap', desc: 'Summarize this session: decisions, files, open questions', kind: 'prompt',
    prompt: 'Summarize this session in 1 paragraph: decisions, files touched, open questions, next steps. No tools.' },
  { name: '/security-review', desc: 'Security review of the recent changes', kind: 'prompt',
    prompt: 'Do a focused security review of the changes discussed in this session: injection risks, path/scope escapes, secret leaks, missing auth. List concrete findings with file:line and a one-line fix each.' },
  { name: '/init', desc: 'Analyze the codebase and refresh CLAUDE.md', kind: 'prompt',
    prompt: 'Analyze this codebase and create or update its CLAUDE.md working-memory file: build commands, architecture overview, key conventions. Keep it concise.' },
  { name: '/latest', desc: 'Jump to the latest reply', kind: 'client' },
  { name: '/clear', desc: 'Clear this session after confirmation', kind: 'client' },
  { name: '/model', desc: 'Change model for this session', kind: 'control' },
  { name: '/effort', desc: 'Change reasoning effort for this session', kind: 'control' },
  { name: '/stop', desc: 'Stop the current turn', kind: 'control' },
  { name: '/fast', desc: 'Toggle fast mode for this session', kind: 'control' },
];
                                                                                 
const CONTROL_COMMANDS = ['/resume'];
let slashMenuEl = null;
let slashSel = 0;
let slashMatches = [];

function slashFilter(text) {
  if (!text || text[0] !== '/' || /\s/.test(text)) return [];
  const q = text.toLowerCase();
  return SLASH_COMMANDS.filter((c) => c.name.indexOf(q) === 0);
}

function renderSlashMenu() {
  if (!slashMenuEl) return;
  slashMenuEl.innerHTML = '';
  if (!slashMatches.length) { slashMenuEl.hidden = true; return; }
  slashMatches.forEach((c, i) => {
    const it = el('div', { class: 'slash-item' + (i === slashSel ? ' sel' : '') },
      el('span', { class: 'slash-nm' }, c.name),
      el('span', { class: 'slash-ds' }, c.desc));
                                                                                       
                                                                      
    it.addEventListener('mousedown', (ev) => { ev.preventDefault(); pickSlash(c); });
    slashMenuEl.appendChild(it);
  });
  slashMenuEl.hidden = false;
}

function updateSlashMenu() {
  if (!composerInput) return;
  const nextMatches = slashFilter(composerInput.value);
  if (!nextMatches.length && !slashMatches.length && slashMenuEl?.hidden) return;
  slashMatches = nextMatches;
  if (slashSel >= slashMatches.length) slashSel = 0;
  renderSlashMenu();
}

function closeSlashMenu() { slashMatches = []; if (slashMenuEl) slashMenuEl.hidden = true; }

function pickSlash(c) {
  haptic();
  if (!composerInput) return;
  composerInput.value = '';
  autoGrow(); updateSendEnabled();
  closeSlashMenu();
  runSlashCommand(c, '');
}

                                                                              
function slashKeydown(e) {
  if (!slashMenuEl || slashMenuEl.hidden || !slashMatches.length) return false;
  if (e.key === 'ArrowDown') { e.preventDefault(); slashSel = (slashSel + 1) % slashMatches.length; renderSlashMenu(); return true; }
  if (e.key === 'ArrowUp') { e.preventDefault(); slashSel = (slashSel - 1 + slashMatches.length) % slashMatches.length; renderSlashMenu(); return true; }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); pickSlash(slashMatches[slashSel]); return true; }
  if (e.key === 'Tab') { e.preventDefault(); composerInput.value = slashMatches[slashSel].name + ' '; autoGrow(); updateSlashMenu(); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closeSlashMenu(); return true; }
  return false;
}

function openClearSessionSheet() {
  const sid = state.openId;
  if (!sid) return;
  if (state.streaming) {
    showToast('warn', 'Session is working', 'Stop the active turn before clearing its history.');
    return;
  }
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Clear this session?'));
    sheet.appendChild(el('div', { class: 'sub' }, 'This removes the transcript from Apex. This cannot be undone.'));
    const confirm = el('button', { class: 'sheet-action danger' }, 'Clear session');
    confirm.addEventListener('click', () => {
      if (!confirm._armed) {
        confirm._armed = true;
        confirm.textContent = 'Tap again to clear permanently';
        haptic();
        return;
      }
      const requestId = relay.send('session.clear', {
        sessionId: sid,
        baseRevision: Number(state.historyRevision[sid] || 0),
      }, true);
      if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
        showToast('error', 'Clear not queued', requestId === RELAY_QUEUE_FULL ? 'The control queue is full.' : 'Reconnect and try again.');
        return;
      }
      setSheetLocked(true);
      beginDeliveryWait(requestId, {
        ackTypes: ['session.clear.result'],
        onAck: (frame) => {
          setSheetLocked(false);
          const revision = Number(frame.historyRevision);
          if (Number.isFinite(revision)) state.historyRevision[sid] = revision;
          replaceMessages([]);
          state.msgCache = state.msgCache || {};
          state.msgCache[sid] = [];
          state.histComplete[sid] = true;
          try { localStorage.removeItem('apex.openThread'); } catch {}
          closeSheet();
          renderThread(true);
          relay.send('session.open', sessionOpenParams(sid, true));
        },
        onReject: (frame) => {
          setSheetLocked(false);
          showToast('error', 'Session not cleared', frame.error || 'The desktop did not confirm the clear.');
        },
      });
    });
    sheet.appendChild(confirm);
  });
}

function runSlashCommand(c, args) {
  if (c.kind === 'client') {
    if (c.name === '/latest') { if (threadEl) { stickBottom = true; threadEl.scrollTop = threadEl.scrollHeight; } }
    else if (c.name === '/clear') openClearSessionSheet();
    return;
  }
  if (c.kind === 'sidechat') { openBtwSheet(args); return; }
  if (c.kind === 'prompt') {
                                                                                    
                                                                                 
      composerInput.value = c.prompt;
      autoGrow(); updateSendEnabled();
      onPrimary();
      return;
    }
  if (c.kind === 'control') {
    if (c.name === '/model' || c.name === '/effort') { openControlsSheet(); return; }
                                                                           
                                                                             
                                                                     
    if (c.name === '/stop') {
      if (!state.streaming) { showToast('warn', 'Nothing to stop', 'No turn is running in this chat.'); return; }
      onStop();
      return;
    }
    if (c.name === '/fast') {
      const p = providerOf(state.openModel);
      const next = p === 'claude' ? !state.openFast : !state.openFastMode;
      if (p === 'claude') setOpenFastMode(next);
      else setOpenProviderFastMode(next);
      return;
    }
    return;
  }
}

// Composer submit hook.                                                
function handleSlashSubmit(text) {
  if (!text || text[0] !== '/') return false;
  const sp = text.indexOf(' ');
  const name = (sp === -1 ? text : text.slice(0, sp)).toLowerCase();
  const args = sp === -1 ? '' : text.slice(sp + 1).trim();
  const exact = SLASH_COMMANDS.find((c) => c.name === name);
  if (exact) {
    composerInput.value = ''; autoGrow(); updateSendEnabled(); closeSlashMenu();
    runSlashCommand(exact, args);
    return true;
  }
  if (name === '/compact') {
    composerInput.value = ''; autoGrow(); updateSendEnabled(); closeSlashMenu();
    requestSessionCompact();
    return true;
  }
  if (CONTROL_COMMANDS.indexOf(name) !== -1) {
  	    composerInput.value = ''; autoGrow(); updateSendEnabled(); closeSlashMenu();
  	    showToast('warn', 'Desktop-only command', name + ' requires a desktop relay handler that is not yet wired.');
  	    return true;
  	  }
  return false;                                               
}

/* ---- /btw:                                                                  */
                                                                             
                                                                  
function createBtwAskQueue(dispatch) {
  const pending = [];
  let active = null;
  const pump = () => {
    if (active || !pending.length) return;
    const item = pending.shift();
    active = item;
    let requestId = null;
    try { requestId = dispatch(item); } catch {}
    if (!requestId) {
      active = null;
      item.onResult({ ok: false, code: 'SIDECHAT_SEND_FAILED', error: 'side chat request was not sent' });
      queueMicrotask(pump);
      return;
    }
    item.requestId = requestId;
  };
  return {
    enqueue(item) { pending.push(item); pump(); return item.id; },
    settle(requestId, clientAskId, result) {
      if (!active || active.requestId !== requestId || active.id !== clientAskId) return false;
      const item = active;
      active = null;
      try { item.onResult(result); }
      finally { pump(); }
      return true;
    },
    clear(reason = 'Side chat cancelled') {
      const cancelled = active ? [active, ...pending.splice(0)] : pending.splice(0);
      active = null;
      for (const item of cancelled) {
        clearTimeout(item.timer);
        try { item.onResult({ ok: false, code: 'SIDECHAT_CANCELLED', error: reason }); } catch {}
      }
    },
    size() { return pending.length + (active ? 1 : 0); },
  };
}

function btwHistoryFor(sessionId) {
  if (!state._btwHist) state._btwHist = {};
  const sid = String(sessionId || '');
  if (!state._btwHist[sid]) state._btwHist[sid] = [];
  return state._btwHist[sid];
}

                                                                                
                                                                                   
const btwClientId = (() => {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().replace(/[^a-zA-Z0-9_-]/g, '');
  }
  return String(clientInstanceId || 'secure-id-unavailable').replace(/[^a-zA-Z0-9_-]/g, '');
})();
let btwAskSeq = 0;
const btwAskQueue = createBtwAskQueue((item) => {
  const reqId = relay.send('sidechat.ask', {
    clientAskId: item.id,
    sessionId: item.sessionId,
    question: item.question,
    history: btwHistoryFor(item.sessionId).slice(-20),
  }, true);
  if (!reqId || reqId === RELAY_SEND_OVERSIZE) return null;
  item.timer = setTimeout(() => {
    btwAskQueue.settle(reqId, item.id, { ok: false, clientAskId: item.id, code: 'SIDECHAT_TIMEOUT', error: 'side chat timed out' });
  }, 45000);
  return reqId;
});

relay.on('sidechat.result', (f) => {
  markDesktopAlive();
  if (!f || !f.id || !f.clientAskId) return;
  btwAskQueue.settle(f.id, f.clientAskId, f);
});

function openBtwSheet(preAsk) {
  if (!state.openId) { showToast('warn', 'Open a session first', '/btw asks about the open session.'); return; }
  const sessionId = state.openId;
  const { sheet } = openSheetNode((sheetEl) => {
    sheetEl.appendChild(el('div', { class: 'btw-head' },
      el('div', {},
        el('div', { class: 'btw-title' }, 'Side question'),
        el('div', { class: 'btw-sub' }, 'Doesn\u2019t interrupt the agent')),
      el('button', { class: 'btw-close', type: 'button', onclick: () => closeSheet() }, 'Close')));
    const feed = el('div', { class: 'btw-feed' });
                                                                                 
    for (const m of btwHistoryFor(sessionId)) feed.appendChild(el('div', { class: 'btw-msg ' + m.role }, m.content));
    const input = el('textarea', { class: 'btw-input', rows: '1', placeholder: 'Ask on the side\u2026', enterkeyhint: 'send' });
    const askBtn = el('button', { class: 'btw-ask', type: 'button' }, '↑');
    const ask = () => {
      const q = input.value.trim();
      if (!q) return;
      haptic();
      input.value = '';
      feed.appendChild(el('div', { class: 'btw-msg user' }, q));
      const wait = el('div', { class: 'btw-msg assistant pending' }, '\u2026');
      feed.appendChild(wait);
      feed.scrollTop = feed.scrollHeight;
      if (state.desktop !== 'online') { wait.textContent = 'Desktop offline \u2014 try again when it reconnects.'; return; }
      const localId = `btw-${btwClientId}-${(++btwAskSeq).toString(36)}`;
      const queuedAsk = {
        id: localId,
        sessionId,
        question: q,
        node: wait,
        timer: null,
        onResult: (result) => {
          if (queuedAsk.timer) clearTimeout(queuedAsk.timer);
          if (result.ok && result.answer) {
            const h = btwHistoryFor(sessionId);
            h.push({ role: 'user', content: q });
            h.push({ role: 'assistant', content: String(result.answer) });
            if (wait.isConnected) wait.textContent = result.answer;
          } else if (result.notSupported) {
            if (wait.isConnected) wait.textContent = 'Side chat needs a desktop update \u2014 coming in this build.';
          } else if (wait.isConnected) {
            wait.textContent = 'Side question failed: ' + (result.error || result.code || 'unknown error');
          }
        },
      };
      btwAskQueue.enqueue(queuedAsk);
    };
    askBtn.addEventListener('click', ask);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } });
    sheetEl.appendChild(feed);
    sheetEl.appendChild(el('div', { class: 'btw-row' }, input, askBtn));
    if (preAsk) { input.value = preAsk; setTimeout(ask, 0); }
    else setTimeout(() => { try { input.focus(); } catch {} }, 60);
  });
  sheet.classList.add('btw-sheet');
}

function onSend() {
  const text = composerInput.value.trim();
  const atts = state.pendingAtts.slice();
  if ((!text && !atts.length) || !state.openId) return;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Cannot send right now.'); return; }
  haptic();
  state._stopTs = 0;                                                           
                                                                             
                                                                               
                                                                                
                                                                                    
                                                                               
                                                  
  const payload = { sessionId: state.openId, text, mode: 'send' };
  if (atts.length) payload.attachments = atts;
  const sendId = sendMessageFrame(payload);
  if (!sendId) return;
                                                                                
                                                                              
  state.activeTurnId = null;
  const msg = localMsg({ role: 'user', content: text, attachments: atts });
  appendChronologicalUserTurn(msg);
  state.streaming = true; setComposerStreaming(true);
  state._lastSendTs = Date.now();                                                                    
  beginComposerAckWait(sendId, msg.id, text, atts, payload.sessionId);
  renderThread(true);
}

function isLiveStopOwner(runtimeState, sessionId, turnId) {
  if (!runtimeState || !runtimeState.streaming) return false;
  if (String(runtimeState.openId || '') !== String(sessionId || '')) return false;
  if (turnId == null || runtimeState.activeTurnId == null) return turnId == null && runtimeState.activeTurnId == null;
  return String(runtimeState.activeTurnId) === String(turnId);
}

function closeStopSheet() {
  const owner = state._stopSheetOwner;
  if (!owner) return;
  state._stopSheetOwner = null;
  if (!owner.scrim || state._sheet === owner.scrim) closeSheet();
}

function closeStaleStopSheet() {
  const owner = state._stopSheetOwner;
  if (owner && !isLiveStopOwner(state, owner.sessionId, owner.turnId)) closeStopSheet();
}

function commitStoppedTurn(sid, stoppingTurnId) {
  state._stopTs = Date.now();
  clearStuckWatchdog();
  if (stoppingTurnId != null) markTurnFinalized(stoppingTurnId);
  state.activeTurnId = null;
  let stoppedMessage = null;
  for (let i = state.messages.length - 1; i >= 0; i--) {
    const m = state.messages[i];
    if (!m || m.role !== 'assistant') continue;
    if (!m._closed) { m._closed = true; freezeThinkTime(m); markCallsDone(m); }
    m._stopped = true;
    stoppedMessage = m;
    break;
  }
  state.streaming = false;
  setComposerStreaming(false);
  const openSession = state.sessions.find((s) => s && String(s.id) === String(sid));
  if (openSession) {
    openSession.streaming = false;
    openSession.turnId = null;
    openSession.thinkingStartedAt = null;
  }
  if (stoppedMessage) renderThreadIncremental(stoppedMessage);
  updateChatHeaderChips();
  refreshAgentsBadge();
  requestDeckRender();
  cacheOpenMessages();
}

function onStop() {
  const ownerSessionId = arguments[0];
  const ownerTurnId = arguments[1];
  const sid = ownerSessionId === undefined ? state.openId : ownerSessionId;
  const stoppingTurnId = arguments.length < 2 ? state.activeTurnId : ownerTurnId;
  const sameSession = String(state.openId || '') === String(sid || '');
  const sameTurn = stoppingTurnId == null || state.activeTurnId == null
    ? stoppingTurnId == null && state.activeTurnId == null
    : String(state.activeTurnId) === String(stoppingTurnId);
  if (!state.streaming || !sameSession || !sameTurn) {
    if (typeof closeStopSheet === 'function') closeStopSheet();
    return;
  }
  if (state._stopDelivery) return;
  haptic();
  const requestId = relay.send('session.stop', {
    sessionId: sid,
    turnId: stoppingTurnId,
  }, true);
  if (!requestId || requestId === RELAY_SEND_OVERSIZE || requestId === RELAY_QUEUE_FULL) {
    showToast('error', 'Stop not sent', requestId === RELAY_QUEUE_FULL ? 'The control queue is full.' : 'Reconnect and try again.');
    return;
  }
  state._stopDelivery = { requestId, sessionId: sid, turnId: stoppingTurnId };
  setSheetLocked(true);
  beginDeliveryWait(requestId, {
    ackTypes: ['session.stop.result'],
    onAck: () => {
      if (!state._stopDelivery || state._stopDelivery.requestId !== requestId) return;
      state._stopDelivery = null;
      setSheetLocked(false);
      if (typeof closeStopSheet === 'function') closeStopSheet();
      commitStoppedTurn(sid, stoppingTurnId);
    },
    onReject: (frame) => {
      if (!state._stopDelivery || state._stopDelivery.requestId !== requestId) return;
      state._stopDelivery = null;
      setSheetLocked(false);
      showToast('error', 'Stop not confirmed', frame.error || 'The desktop did not confirm Stop.');
    },
  });
}

/* ---- local send queue                                      */
function queueTyped() {
  const text = composerInput.value.trim();
  const atts = state.pendingAtts.slice();
                                                                                   
  if ((!text && !atts.length) || !state.openId) return;
  haptic();
                                                                              
                                                                                 
                     
  state.queue.push({ id: 'q' + Math.random().toString(36).slice(2), text, atts });
  state._lastSendTs = Date.now();                                                                    
  composerInput.value = ''; autoGrow();
  state.pendingAtts = []; renderAttChips(); updateSendEnabled();
  renderQueueChips();
}

                                                                                    
function sendLiveSteer(text, atts, { onAck, onReject } = {}) {
  if (Array.isArray(atts) && atts.length) {
    showToast('info', 'Attachment stays queued', 'Attachments can only start a new turn.');
    return null;
  }
  const payload = {
    sessionId: state.openId,
    text,
    mode: 'steer',
    ...(state.activeTurnId != null ? { turnId: state.activeTurnId, liveRequestId: state.activeTurnId } : {}),
  };
  const deliveryId = sendMessageFrame(payload);
  if (!deliveryId) return null;
  beginDeliveryWait(deliveryId, {
    ackTypes: ['send.ack'],
    onAck,
    onReject: (frame) => {
      if (typeof onReject === 'function') onReject(frame);
      else showToast('warn', 'Steer not confirmed', frame.error || 'The text was not accepted.');
    },
  });
  return deliveryId;
}

// Send the currently-typed text as an immediate steer                   
function onSteerNow() {
  const text = composerInput.value.trim();
  const atts = state.pendingAtts.slice();
                                                                               
                                                                     
  if ((!text && !atts.length) || !state.openId) return;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Cannot steer right now.'); return; }
  haptic();
  state._stopTs = 0;                                                                              
  state._lastSendTs = Date.now();                                                                          
                                                                                   
                                                                             
                                                                                   
                                                                                  
                                                                                   
                                                                                     
                                                                                  
                                                                                  
                                                                                  
  if (atts.length) {
    state.queue.push({ id: 'q' + Math.random().toString(36).slice(2), text, atts });
    composerInput.value = ''; autoGrow();
    state.pendingAtts = []; renderAttChips(); updateSendEnabled();
    renderQueueChips();
    showToast('info', 'Queued', 'Image will send as a new turn when this one ends.');
    return;
  }
                                                                                  
                                                                                
                                                                                    
                                                             
                                                                               
                                                
  const deliveryId = sendLiveSteer(text, [], {
    onAck: () => {
      if (!state._steerDelivery || state._steerDelivery.id !== deliveryId) return;
      state._steerDelivery = null;
      composerInput.disabled = false;
      appendChronologicalUserTurn(localMsg({ role: 'user', content: text, steered: true }));
      appendProvisionalAssistantSegment();
      state.streaming = true;
      setComposerStreaming(true);
      composerInput.value = '';
      autoGrow();
      state.pendingAtts = [];
      renderAttChips();
      updateSendEnabled();
      stickBottom = true;
      renderThreadIncremental();
    },
    onReject: (frame) => {
      if (!state._steerDelivery || state._steerDelivery.id !== deliveryId) return;
      state._steerDelivery = null;
      composerInput.disabled = false;
      updateSendEnabled();
      showToast('warn', 'Steer not confirmed', frame.error || 'Your text is still in the composer.');
    },
  });
  if (!deliveryId) return;
  state._steerDelivery = { id: deliveryId, text };
  composerInput.disabled = true;
  updateSendEnabled();
}

// Called on the `done` delta                                                      
                            
  
                                                                                  
                                                                                  
                                                                                  
                                                                                      
                                                                                   
                                                                                   
                                                                                    
function flushQueue() {
  if (!state.queue.length || !state.openId) return;
  if (Date.now() - (state._stopTs || 0) < 3000) return;
  const items = state.queue.filter((item) => !item._deliveryId);
  if (!items.length) return;
  const combined = items.map((item) => item.text || '').filter(Boolean).join('\n\n');
  const atts = [];
  for (const item of items) if (Array.isArray(item.atts)) atts.push(...item.atts);
  if (!combined && !atts.length) {
    const emptyIds = new Set(items.map((item) => item.id));
    state.queue = state.queue.filter((item) => !emptyIds.has(item.id));
    renderQueueChips();
    return;
  }
                                                                              
                                                                              
                                                                            
                                                                               
                                                                                
                                                                        
  const priorIds = items.map((item) => item._priorDeliveryId).filter(Boolean);
  if (priorIds.length === items.length && new Set(priorIds).size === 1) {
    state._unconfirmedSend = {
      id: priorIds[0],
      fingerprint: composerPayloadFingerprint(state.openId, combined, atts),
      at: Date.now(),
    };
  }
  const payload = { sessionId: state.openId, text: combined, mode: 'send' };
  if (atts.length) payload.attachments = atts;
  const deliveryId = sendMessageFrame(payload);
  if (!deliveryId) { renderQueueChips(); return; }
  const itemIds = new Set(items.map((item) => item.id));
  for (const item of state.queue) if (itemIds.has(item.id)) item._deliveryId = deliveryId;
  renderQueueChips();
  beginDeliveryWait(deliveryId, {
    ackTypes: ['send.ack'],
    onAck: () => {
      state.queue = state.queue.filter((item) => !itemIds.has(item.id));
      if (state.queuesBySession) delete state.queuesBySession[state.openId];
      renderQueueChips();
      appendChronologicalUserTurn(localMsg({ role: 'user', content: combined, attachments: atts }));
      appendProvisionalAssistantSegment();
      state.streaming = true;
      setComposerStreaming(true);
      renderThread(true);
    },
    onReject: (frame) => {
                                                                                 
                                                                            
                        
      for (const item of state.queue) {
        if (!itemIds.has(item.id)) continue;
        item._priorDeliveryId = item._deliveryId || item._priorDeliveryId || null;
        delete item._deliveryId;
      }
      renderQueueChips();
      showToast('warn', 'Queued send not confirmed', frame.error || 'The messages are still queued.');
    },
  });
}

                                                                              
                                                                                   
                                                                                 
                                                                                  
                                                                              
                                                                                 
function flushQueueFor(sid) {
  if (!sid || sid === state.openId) return;
  const queue = state.queuesBySession && state.queuesBySession[sid];
  if (!queue || !queue.length || queue.some((item) => item._deliveryId)) return;
  const combined = queue.map((item) => item.text || '').filter(Boolean).join('\n\n');
  const atts = [];
  for (const item of queue) if (Array.isArray(item.atts)) atts.push(...item.atts);
  if (!combined && !atts.length) { delete state.queuesBySession[sid]; persistOutbox(); return; }
  const payload = { sessionId: sid, text: combined, mode: 'send' };
  if (atts.length) payload.attachments = atts;
                                                                                
                                                                   
  const bgPriorIds = queue.map((item) => item._priorDeliveryId).filter(Boolean);
  if (bgPriorIds.length === queue.length && new Set(bgPriorIds).size === 1) {
    state._unconfirmedSend = {
      id: bgPriorIds[0],
      fingerprint: composerPayloadFingerprint(sid, combined, atts),
      at: Date.now(),
    };
  }
  const deliveryId = sendMessageFrame(payload);
  if (!deliveryId) return;
  for (const item of queue) item._deliveryId = deliveryId;
  persistOutbox();
  beginDeliveryWait(deliveryId, {
    ackTypes: ['send.ack'],
    onAck: () => {
      if (state.queuesBySession[sid] === queue) delete state.queuesBySession[sid];
      persistOutbox();
    },
    onReject: (frame) => {
                                                                              
      for (const item of queue) { item._priorDeliveryId = item._deliveryId || item._priorDeliveryId || null; delete item._deliveryId; }
      persistOutbox();
      showToast('warn', 'Background send not confirmed', frame.error || 'The message remains queued.');
    },
  });
}

function renderQueueChips() {
                                                                           
                                                                 
  persistOutbox();
  if (!queueChipsEl) return;
  queueChipsEl.innerHTML = '';
  queueChipsEl.style.display = state.queue.length ? 'flex' : 'none';
  state.queue.forEach((q) => {
    const nAtt = Array.isArray(q.atts) ? q.atts.length : 0;
    const kids = [
      el('span', { class: 'qc-ic' }, '⏱'),
      el('span', { class: 'qc-text' }, q.text || (nAtt ? (nAtt + (nAtt > 1 ? ' images' : ' image')) : '')),
    ];
                                                                                   
                                                        
    if (nAtt) kids.push(el('span', { class: 'qc-att' }, '📎' + (nAtt > 1 ? nAtt : '')));
                                                                             
                                                                           
    if (q._restored && q._lostAttachments && q._lostAttachments.length) {
      kids.push(el('span', { class: 'qc-att', title: 'Attachments were not saved: ' + q._lostAttachments.join(', ') }, '📎 re-add'));
    }
    const chip = el('div', { class: 'queue-chip' }, ...kids);
    attachLongPress(chip, () => openQueueChipSheet(q), () => openQueueChipSheet(q));
    queueChipsEl.appendChild(chip);
  });
  try { syncThreadPad(); } catch {}
}

function removeQueued(id) {
  state.queue = state.queue.filter((x) => x.id !== id);
  renderQueueChips();
}

function appendAcceptedQueuedMessage(q, mode, atts) {
  state._stopTs = 0;
  state._lastSendTs = Date.now();
  appendChronologicalUserTurn(localMsg({
    role: 'user',
    content: q.text,
    steered: mode === 'steer',
    attachments: atts,
  }));
  if (mode === 'steer') appendProvisionalAssistantSegment();
  else state.activeTurnId = null;
  state.streaming = true;
  setComposerStreaming(true);
  stickBottom = true;
  renderThreadIncremental();
}

                                                                                        
function openQueueChipSheet(q) {
                                                                                  
                                                                  
  const qAtts = () => (Array.isArray(q.atts) ? q.atts.slice() : []);
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Queued message'));
    const nAtt = qAtts().length;
    sheet.appendChild(el('div', { class: 'sub queue-preview' }, q.text || (nAtt ? (nAtt > 1 ? nAtt + ' images' : '1 image') : '')));

    const canSteerNow = state.streaming && qAtts().length === 0;
    const steerLabel = qAtts().length
      ? '⇡  Attachments must start a new turn'
      : (state.streaming ? '⇡  Steer now (inject mid-turn)' : '⇡  Steer when agent is working');
    const steer = el('button', { class: 'sheet-action', disabled: !canSteerNow }, steerLabel);
    steer.addEventListener('click', () => {
      if (!state.streaming) return;
      if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Cannot steer right now.'); return; }
      haptic();
      const atts = qAtts();
      setSheetLocked(true);
      const sendId = sendLiveSteer(q.text, atts, {
        onAck: () => {
          setSheetLocked(false);
          removeQueued(q.id);
          closeSheet();
          appendAcceptedQueuedMessage(q, 'steer', atts);
        },
        onReject: (frame) => {
          setSheetLocked(false);
          showToast('warn', 'Steer not confirmed', frame.error || 'The queued chip was kept.');
        },
      });
      if (!sendId) setSheetLocked(false);
    });

    const edit = el('button', { class: 'sheet-action' }, '✎  Edit');
    edit.addEventListener('click', () => {
      const atts = qAtts();
      removeQueued(q.id); closeSheet();
      composerInput.value = composerInput.value ? (composerInput.value + '\n' + q.text) : q.text;
                                                                                 
                                                                 
      if (atts.length) { state.pendingAtts.push(...atts); renderAttChips(); }
      autoGrow(); updateSendEnabled();
      try { composerInput.focus(); } catch {}
    });

    const sendNow = el('button', { class: 'sheet-action' }, '↑  Send now');
    sendNow.addEventListener('click', () => {
      const atts = qAtts();
      if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Cannot send right now.'); return; }
      haptic();
                                                                                 
                                                                                 
                                                                                    
                                                                                    
                                                                              
      if (state.streaming && atts.length) {
        closeSheet();
        showToast('info', 'Still queued', 'Image will send as a new turn when this one ends.');
        return;
      }
                                                                                 
                                                                            
      const mode = state.streaming ? 'steer' : 'send';
      if (mode === 'steer') {
        setSheetLocked(true);
        const sendId = sendLiveSteer(q.text, [], {
          onAck: () => {
            setSheetLocked(false);
            removeQueued(q.id);
            closeSheet();
            appendAcceptedQueuedMessage(q, mode, atts);
          },
          onReject: (frame) => {
            setSheetLocked(false);
            showToast('warn', 'Steer not confirmed', frame.error || 'The queued chip was kept.');
          },
        });
        if (!sendId) setSheetLocked(false);
        return;
      }
      const payload = { sessionId: state.openId, text: q.text, mode };
      if (atts.length) payload.attachments = atts;
      const sendId = sendMessageFrame(payload);
      if (!sendId) return;
      setSheetLocked(true);
      beginChipAckWait(sendId, () => {
        setSheetLocked(false);
        removeQueued(q.id);
        closeSheet();
        appendAcceptedQueuedMessage(q, mode, atts);
      }, () => setSheetLocked(false));
    });

    const remove = el('button', { class: 'sheet-action danger' }, '✕  Remove');
    remove.addEventListener('click', () => { removeQueued(q.id); closeSheet(); haptic(); });

    sheet.appendChild(el('div', { class: 'opt-label' }, 'Actions'));
    sheet.appendChild(el('div', { class: 'sheet-actions' }, steer, edit, sendNow, remove));
  });
}

/* ============================ shared option pickers                              */
                                                                                
                                                       
function optionRow(opts, selectedId, onPick) {
  const row = el('div', { class: 'opts' });
  const select = (id) => {
    [...row.children].forEach((c) => c.classList.toggle('sel', c._id === id));
  };
  for (const o of opts) {
    const pill = el('div', { class: 'opt' + (o.id === selectedId ? ' sel' : '') }, o.label);
    pill._id = o.id;
    const pick = () => { haptic(); select(o.id); onPick(o.id); };
    pill.addEventListener('click', pick);
    a11yButton(pill, pick);                                                       
    row.appendChild(pill);
  }
  row._select = select;
  return row;
}

                                                                                   
                                                           
                                                                                
function modelPickerNode(selectedId, onPick) {
  const wrap = el('div', { class: 'model-pick' });
  const pills = [];
  const grpNodes = [];
  const select = (id) => pills.forEach((p) => p.classList.toggle('sel', p._id === id));

  const searchWrap = el('div', { class: 'model-search-wrap' });
  const search = el('input', {
    class: 'model-search',
    type: 'search',
    placeholder: 'Search models',
    enterkeyhint: 'search',
    autocomplete: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    'aria-label': 'Search models',
  });
  searchWrap.appendChild(search);
  wrap.appendChild(searchWrap);

  const empty = el('div', { class: 'model-empty', hidden: true }, 'No models match.');
  wrap.appendChild(empty);

  const groups = [['claude', 'Claude'], ['codex', 'Codex'], ['xai', 'Grok'], ['kimi', 'Kimi']];
  for (const [prov, label] of groups) {
    const ms = state.models.filter((m) => providerOf(m.id) === prov);
    if (!ms.length) continue;
    const grp = el('div', { class: 'model-grp', 'data-prov': prov, 'data-label': label },
      el('span', { class: 'model-grp-dot', style: 'background:' + agentProviderColor(prov, ms[0].id) }),
      el('span', {}, label));
    wrap.appendChild(grp);
    const row = el('div', { class: 'opts', 'data-prov': prov });
    for (const m of ms) {
      const pill = el('div', {
        class: 'opt' + (m.id === selectedId ? ' sel' : ''),
        'data-prov': prov,
        'data-label': (m.label || ''),
        'data-id': m.id,
      }, m.label);
      pill._id = m.id;
      const pick = () => { haptic(); select(m.id); onPick(m.id); };
      pill.addEventListener('click', pick);
      a11yButton(pill, pick);                                                      
      row.appendChild(pill); pills.push(pill);
    }
    wrap.appendChild(row);
    grpNodes.push({ grp, row, prov, label });
  }

  const applyFilter = () => {
    const q = String(search.value || '').trim().toLowerCase();
    let any = false;
    for (const g of grpNodes) {
      let shown = 0;
      for (const pill of g.row.children) {
        if (!q) {
          pill.hidden = false;
          shown++;
          continue;
        }
        const hay = [
          pill._id || '',
          pill.getAttribute('data-label') || '',
          pill.getAttribute('data-id') || '',
          g.prov || '',
          g.label || '',
          pill.getAttribute('data-prov') || '',
        ].join(' ').toLowerCase();
        const hit = hay.indexOf(q) !== -1;
        pill.hidden = !hit;
        if (hit) shown++;
      }
      const hideGroup = shown === 0;
      g.grp.hidden = hideGroup;
      g.row.hidden = hideGroup;
      if (!hideGroup) any = true;
    }
    empty.hidden = any || !q;
    if (!q) empty.hidden = true;
  };
  search.addEventListener('input', applyFilter);
  search.addEventListener('search', applyFilter);

  return wrap;
}

                                                                                    
function openSheetNode(buildBody) {
  closeSheet();
  state._sheetReturnFocus = document.activeElement;
  state._sheetLocked = false;
  const scrim = el('div', { class: 'sheet-scrim', onclick: (e) => { if (e.target === scrim && !state._sheetLocked) closeSheet(); } });
  const sheet = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
  const handle = el('div', { class: 'sheet-handle' }, el('div', { class: 'sheet-grab' }));
  sheet.appendChild(handle);
  buildBody(sheet, scrim);
  const title = sheet.querySelector('h1,h2,h3');
  if (title) {
    if (!title.id) title.id = 'sheet-title-' + Math.random().toString(36).slice(2, 9);
    sheet.setAttribute('aria-labelledby', title.id);
  }
  scrim.appendChild(sheet);
  root.appendChild(scrim);
  state._sheet = scrim;
  applySheetBackgroundInert(true);
  requestAnimationFrame(() => {
    if (state._sheet === scrim && !sheet.contains(document.activeElement)) {
      try { sheet.focus({ preventScroll: true }); } catch {}
    }
  });
                                                                                             
  const onKey = (e) => {
    if (e.key === 'Escape') {
      if (!state._sheetLocked) closeSheet();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusable = Array.from(sheet.querySelectorAll('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])'))
      .filter((node) => !node.hidden && node.getClientRects().length > 0);
    if (!focusable.length) { e.preventDefault(); sheet.focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', onKey);
  state._sheetKey = onKey;
  attachSheetDrag(sheet, scrim, handle);
  return { scrim, sheet };
}
function applySheetBackgroundInert(on) {
  const screen = root && root.querySelector(':scope > .screen:not(.nav-exit)');
  if (!screen) return;
  if (on) {
    screen.inert = true;
    screen.setAttribute('aria-hidden', 'true');
  } else {
    screen.inert = false;
    screen.removeAttribute('aria-hidden');
  }
}
function setSheetLocked(locked) {
  state._sheetLocked = !!locked;
  const sheet = state._sheet && state._sheet.querySelector('.sheet');
  if (!sheet) return;
  sheet.setAttribute('aria-busy', locked ? 'true' : 'false');
  for (const control of sheet.querySelectorAll('button,input,textarea,select')) {
    if (locked && !control.disabled) {
      control.dataset.apexLockDisabled = '1';
      control.disabled = true;
    } else if (!locked && control.dataset.apexLockDisabled === '1') {
      delete control.dataset.apexLockDisabled;
      control.disabled = false;
    }
  }
}
function closeSheet() {
  if (state._sheetLocked) return;
  state._stopSheetOwner = null;
  if (state._sheetKey) { document.removeEventListener('keydown', state._sheetKey); state._sheetKey = null; }
  if (state._sheet) { state._sheet.remove(); state._sheet = null; }
  applySheetBackgroundInert(false);
  const returnFocus = state._sheetReturnFocus;
  state._sheetReturnFocus = null;
  if (returnFocus && returnFocus.isConnected) {
    try { returnFocus.focus({ preventScroll: true }); } catch {}
  }
  state._usageSheetOpen = null;                                               
                                                               
  if (state.elxrOpen) { state.elxrOpen = false; state._elxrSheet = null; clearInterval(state._elxrTimer); }
                                                                               
                                                                                  
                                                             
  if (state.grokOpen) {
    state.grokOpen = false; state._grokSheet = null;
    for (const [, req] of state._grokReq) { clearTimeout(req.timer); clearTimeout(req._wait); }
    state._grokReq.clear();
    state.grokBusy = false;
  }
}

// iOS-native drag-to-dismiss                                                  
                                                                                  
                                                                              
                                                                            
                                                                                  
function attachSheetDrag(sheet, scrim, handle) {
  let startY = 0, dy = 0, dragging = false, t0 = 0;
  let armY = 0, armX = 0, armed = false, decided = false;
  const pt = (e) => (e.touches && e.touches[0] ? e.touches[0] : e);
  const start = (e) => { if (state._sheetLocked) return; startY = pt(e).clientY; dy = 0; dragging = true; t0 = Date.now(); sheet.style.transition = 'none'; };
  const move = (e) => {
    if (!dragging) return;
    dy = pt(e).clientY - startY;
    const eff = dy < 0 ? dy * 0.2 : dy;                      
    sheet.style.transform = 'translateY(' + Math.max(eff, -28) + 'px)';
    scrim.style.background = 'rgba(0,0,0,' + Math.max(0.55 - dy / 700, 0.04) + ')';
    if (dy > 0 && e.cancelable) e.preventDefault();
  };
  const end = () => {
    if (!dragging) return; dragging = false;
    const v = dy / Math.max(Date.now() - t0, 1);
    sheet.style.transition = 'transform .26s cubic-bezier(.32,.72,0,1)';
    if (dy > 110 || v > 0.55) {
      sheet.style.transform = 'translateY(100%)';
      scrim.style.transition = 'background .26s'; scrim.style.background = 'rgba(0,0,0,0)';
      setTimeout(closeSheet, 240);
    } else {
      sheet.style.transform = 'translateY(0)';
      scrim.style.background = '';
    }
  };
  handle.addEventListener('touchstart', start, { passive: true });
  handle.addEventListener('touchmove', move, { passive: false });
  handle.addEventListener('touchend', end, { passive: true });
  handle.addEventListener('touchcancel', end, { passive: true });
                                                                                   
  sheet.addEventListener('touchstart', (e) => {
    if (state._sheetLocked || dragging) { armed = false; return; }
    const t = e.target;
    armed = sheet.scrollTop <= 0
      && !(t && t.closest && t.closest('input,textarea,select,[contenteditable="true"],.browser-shot,.no-sheet-drag'));
    decided = false;
    const p = pt(e); armY = p.clientY; armX = p.clientX;
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (dragging) { move(e); return; }
    if (!armed || decided) return;
    const p = pt(e);
    const ddy = p.clientY - armY, ddx = p.clientX - armX;
    if (ddy > 8 && Math.abs(ddy) > Math.abs(ddx) * 1.2 && sheet.scrollTop <= 0) {
      decided = true; start(e); move(e);
    } else if (ddy < -2 || Math.abs(ddx) > 12 || sheet.scrollTop > 0) {
      decided = true; armed = false;
    }
  }, { passive: false });
  sheet.addEventListener('touchend', () => { armed = false; if (dragging) end(); }, { passive: true });
  sheet.addEventListener('touchcancel', () => { armed = false; if (dragging) end(); }, { passive: true });
  handle.addEventListener('mousedown', (e) => {
    start(e);
    const mm = (ev) => move(ev);
    const mu = () => { end(); document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); };
    document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu);
  });
}

                                                                                 
let pickedModel = null, pickedEffort = null, pickedWs = '';

function newSessionCreateId() {
  try { if (crypto && typeof crypto.randomUUID === 'function') return crypto.randomUUID(); } catch {}
  return 'create_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

function setSessionCreateBusy(button) {
  if (!button || !button.isConnected) return;
  button.disabled = true;
  button.innerHTML = '';
  button.appendChild(el('div', { class: 'spin btn-spin' }));
}

function restoreSessionCreateButton(pending) {
  const button = pending && pending.button;
  if (!button || !button.isConnected) return;
  button.disabled = false;
  button.textContent = 'Retry start';
}

function clearPendingSessionCreate(restore = false) {
  const pending = state._sessionCreate;
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.timer = null;
  if (restore) restoreSessionCreateButton(pending);
  state._sessionCreate = null;
}

function sendPendingSessionCreate(fromReconnect = false) {
  const pending = state._sessionCreate;
  if (!pending) return false;
  clearTimeout(pending.timer);
  const frameId = relay.send('session.new', { ...pending.payload, createId: pending.createId }, true);
  if (frameId === null) {
    restoreSessionCreateButton(pending);
    if (!fromReconnect) showToast('error', 'Desktop reconnecting', 'Chat was not sent. Tap Start chat to retry.');
    return false;
  }
  pending.frameId = frameId;
  setSessionCreateBusy(pending.button);
  pending.timer = setTimeout(() => {
    restoreSessionCreateButton(pending);
    showToast('warn', 'Still waiting for desktop', 'Tap Start chat to safely retry the same request.');
  }, 8_000);
  return true;
}

function pendingSessionCreateSelection() {
  const payload = state._sessionCreate && state._sessionCreate.payload;
  if (!payload) return null;
  return {
    model: payload.model || null,
    effort: payload.effort || null,
    workspaceDir: payload.workspaceDir || '',
  };
}

function blockPendingSessionCreateChange() {
  if (!state._sessionCreate) return false;
  showToast('warn', 'Chat request pending', 'Wait for it to finish or retry the same request.');
  return true;
}

function openSheet(keep) {
  const pendingSelection = pendingSessionCreateSelection();
  if (pendingSelection) {
    pickedModel = pendingSelection.model || state.defaultModel || state.models[0].id;
    pickedEffort = pendingSelection.effort || defaultEffortFor(providerOf(pickedModel));
    pickedWs = pendingSelection.workspaceDir;
  } else if (!keep) {
    pickedModel = state.defaultModel || state.models[0].id;
    pickedEffort = defaultEffortFor(providerOf(pickedModel));
    pickedWs = '';
  }

  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'New chat'));
    sheet.appendChild(el('div', { class: 'sub' }, pendingSelection
      ? 'This chat request is pending. Retry keeps the same model, effort, and workspace.'
      : 'Starts a fresh session on your desktop.'));

                                                                             
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Quick open'));
    const quick = el('div', { class: 'quick-apps' });
    for (const [k, lbl, sub] of [['develop', 'Develop', 'Apex repo'], ['vantage', 'Vantage', 'Trading'], ['elxr', 'ELXR', 'Bounty']]) {
      quick.appendChild(el('button', { class: 'quick-app', onclick: () => {
        if (blockPendingSessionCreateChange()) return;
        if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
        haptic();
        relay.send('session.openApp', { kind: k });
        showToast('', 'Opening ' + lbl + '...', '');
      } }, el('span', { class: 'qa-name' }, lbl), el('span', { class: 'qa-sub' }, sub)));
    }
    sheet.appendChild(quick);

            
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Model'));
    sheet.appendChild(modelPickerNode(pickedModel, (id) => {
      if (blockPendingSessionCreateChange()) return;
      pickedModel = id;
      const prov = providerOf(id);
      pickedEffort = defaultEffortFor(prov);
      rebuildEffort(prov);
    }));

             
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Thinking effort'));
    const effortWrap = el('div', {});
    sheet.appendChild(effortWrap);
    function rebuildEffort(prov) {
      effortWrap.innerHTML = '';
      effortWrap.appendChild(optionRow(
        effortsFor(prov).map((e) => ({ id: e.id, label: e.name || e.short || e.id })),
        pickedEffort,
        (id) => { if (!blockPendingSessionCreateChange()) pickedEffort = id; }));
    }
    rebuildEffort(providerOf(pickedModel));

                
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Workspace'));
    const wsLabel = el('span', { class: 'browse-val' }, pickedWs ? baseName(pickedWs) : 'Default');
    const browse = el('button', { class: 'browse-btn' },
      el('span', { class: 'browse-ic', html: ICON.folder }), wsLabel,
      el('span', { class: 'browse-go', html: ICON.chev }));
    const clearWs = el('button', { class: 'browse-clear', style: pickedWs ? '' : 'display:none' }, 'Clear');
    browse.addEventListener('click', () => {
      if (blockPendingSessionCreateChange()) return;
      haptic();
                                                                            
      showFiles({
        pick: true,
        onPick: (p) => { if (p) pickedWs = p; },
        onReturn: () => openSheet(true),
      });
    });
    clearWs.addEventListener('click', () => {
      if (blockPendingSessionCreateChange()) return;
      pickedWs = ''; wsLabel.textContent = 'Default'; clearWs.style.display = 'none'; haptic();
    });
    sheet.appendChild(el('div', { class: 'browse-row' }, browse, clearWs));

    const create = el('button', { class: 'btn-primary', style: 'margin-top:18px' }, pendingSelection ? 'Retry start' : 'Start chat');
    if (state._sessionCreate) state._sessionCreate.button = create;
    create.addEventListener('click', () => {
      if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
      haptic();
      if (!state._sessionCreate) {
        const payload = { model: pickedModel, effort: pickedEffort };
        if (pickedWs) payload.workspaceDir = pickedWs;
        state._sessionCreate = {
          createId: newSessionCreateId(), payload, button: create,
          frameId: null, timer: null, originOpenId: state.openId,
        };
      } else {
                                                                               
                                                                                       
        state._sessionCreate.button = create;
      }
      sendPendingSessionCreate();
    });
    sheet.appendChild(create);
  });
}

                                                                                        
function openControlsSheet() {
  const meta = state.sessions.find((s) => s.id === state.openId) || {};
  let model = state.openModel || meta.model || state.defaultModel;
  let effort = state.openEffort || defaultEffortFor(providerOf(model));

  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Session controls'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Changes apply live to this chat.'));

                   
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Model'));
    sheet.appendChild(modelPickerNode(model, (id) => {
      requestOpenSessionField('model', id, (frame) => {
        model = frame.model || id;
        effort = canonicalEffort(frame.effort) || defaultEffortFor(providerOf(model));
        const provider = providerOf(model);
        rebuildEffort(provider);
        rebuildProviderFast(provider);
      });
    }));

                    
    sheet.appendChild(el('div', { class: 'opt-label' }, 'Thinking effort'));
    const effortWrap = el('div', {});
    sheet.appendChild(effortWrap);
    function rebuildEffort(prov) {
      effortWrap.innerHTML = '';
      const opts = effortsFor(prov).map((e) => ({ id: e.id, label: e.name || e.short || e.id }));
      if (prov === 'claude' && fastModelEligible(model)) opts.unshift({ id: 'fast', label: 'Fast' });
      effortWrap.appendChild(optionRow(
        opts,
        prov === 'claude' && state.openFast && fastModelEligible(model) ? 'fast' : effort,
        (id) => {
          if (id === 'fast') {
            setOpenFastMode(true, () => rebuildEffort(prov));
            return;
          }
          const applyEffort = () => requestOpenSessionField('effort', id, (frame) => {
            effort = canonicalEffort(frame.effort) || id;
            rebuildEffort(prov);
          });
          if (state.openFast) setOpenFastMode(false, applyEffort);
          else applyEffort();
        }));
    }
    const providerFastWrap = el('div', {});
    sheet.appendChild(providerFastWrap);
    function rebuildProviderFast(prov) {
      providerFastWrap.innerHTML = '';
      if (prov === 'claude') return;
      if (prov === 'kimi') return;                                                    
      const truth = providerFastControl(prov, state.openFast, state.openFastMode);
      providerFastWrap.appendChild(el('div', { class: 'opt-label' }, 'Fast mode'));
      providerFastWrap.appendChild(optionRow(
        [{ id: 'standard', label: 'Standard' }, { id: 'fastMode', label: 'Fast' }],
        truth.on ? 'fastMode' : 'standard',
        (id) => {
          setOpenProviderFastMode(id === 'fastMode', () => rebuildProviderFast(prov));
        },
      ));
      providerFastWrap.appendChild(el('div', { class: 'sub', style: 'margin-top:8px' }, truth.detail));
    }
    const initialProvider = providerOf(model);
    rebuildEffort(initialProvider);
    rebuildProviderFast(initialProvider);

                                                                                    
                                                                               
    const accessBtn = el('button', { class: 'sheet-link-row', onclick: () => { haptic(); openAccessSheet(); } },
      el('span', { class: 'slr-ic', html: ICON.shield }),
      el('span', { class: 'slr-main' },
        el('span', { class: 'slr-title' }, 'Access'),
        el('span', { class: 'slr-sub' }, 'Skills, connectors & tools for this session')),
      el('span', { class: 'slr-caret' }, '›'));
    sheet.appendChild(el('div', { class: 'sheet-sep' }));
    sheet.appendChild(accessBtn);

    const done = el('button', { class: 'btn-primary', style: 'margin-top:18px', onclick: () => { haptic(); closeSheet(); } }, 'Done');
    sheet.appendChild(done);
  });
}

                                                                                  
                                                                            
                                                               


function openAccessSheet() {
  const sid = state.openId;
  if (!sid) return;
  state.access = { loading: true, error: null, data: null, supported: true, busy: null, sessionId: sid, requestId: null, timer: null };
  requestSessionAccess(sid);
  openSheetNode((sheet) => {
    sheet.id = 'access-sheet';
    renderAccessBody(sheet);
  });
}
function requestSessionAccess(sid) {
                                                                               
                                                                   
  const myReq = (requestSessionAccess._seq = (requestSessionAccess._seq || 0) + 1);
  if (state.desktop !== 'online') {
                                                                              
    state.access = { loading: false, error: 'Connect your PC to view access.', data: null, supported: true, busy: null, sessionId: sid };
    const s = $('#access-sheet'); if (s) renderAccessBody(s);
    return;
  }
  const reqId = relay.send('session.access', { sessionId: sid }, true);
  if (!reqId || reqId === RELAY_SEND_OVERSIZE || reqId === RELAY_QUEUE_FULL) {
    state.access = { loading: false, error: 'Reconnecting. Try again.', data: null, supported: true, busy: null, sessionId: sid };
    const s = $('#access-sheet'); if (s) renderAccessBody(s);
    return;
  }
  state.access.requestId = reqId;
  state.access.timer = setTimeout(() => {
    if (requestSessionAccess._seq !== myReq) return;
    if (!state.access || !state.access.loading || state.access.sessionId !== sid || state.access.requestId !== reqId) return;
    state.access = { loading: false, error: 'The desktop didn’t answer. Try again.', data: null, supported: true, busy: null, sessionId: sid };
    const s = $('#access-sheet'); if (s) renderAccessBody(s);
  }, 8000);
}
function renderAccessBody(sheet) {
                                                       
  const handle = sheet.querySelector('.sheet-handle');
  sheet.innerHTML = '';
  if (handle) sheet.appendChild(handle);
  sheet.appendChild(el('h2', {}, 'Session access'));

  const a = state.access || {};
  if (a.loading) {
    sheet.appendChild(el('div', { class: 'access-load' },
      el('div', { class: 'spin', style: 'width:22px;height:22px' }),
      el('div', { class: 'sub', style: 'margin-top:12px' }, 'Reading this session’s access…')));
    return;
  }
  if (a.error) {
    sheet.appendChild(el('div', { class: 'access-empty' },
      el('div', { class: 'access-empty-t' }, 'Couldn’t load access'),
      el('div', { class: 'access-empty-s' }, a.error),
      el('button', { class: 'btn-ghost', style: 'margin-top:14px', onclick: () => { haptic(); state.access.loading = true; renderAccessBody(sheet); requestSessionAccess(state.openId); } }, 'Try again')));
    return;
  }
  if (a.supported === false) {
    sheet.appendChild(el('div', { class: 'access-empty' },
      el('div', { class: 'access-empty-t' }, 'Not supported'),
      el('div', { class: 'access-empty-s' }, 'This desktop build is too old to report session access. Update Apex on your PC.')));
    return;
  }
  const d = a.data || {};
  const groups = [
    ['skills', 'Skills', ICON.spark],
    ['connectors', 'Connectors', ICON.plug],
    ['tools', 'Tools', ICON.wrench],
  ];
  let any = false;
  for (const [key, label, icon] of groups) {
    const grp = d[key];
    if (!grp || !Array.isArray(grp.items) || !grp.items.length) continue;
    any = true;
    const sec = el('div', { class: 'access-sec' });
    sec.appendChild(el('div', { class: 'access-sec-head' },
      el('span', { class: 'access-sec-ic', html: icon }),
      el('span', { class: 'access-sec-title' }, label),
      el('span', { class: 'access-sec-count' }, String(grp.items.length))));
    if (grp.note) sec.appendChild(el('div', { class: 'access-note' }, grp.note));
    const listEl = el('div', { class: 'access-list' });
    for (const item of grp.items) listEl.appendChild(accessItemRow(key, item));
    sec.appendChild(listEl);
    sheet.appendChild(sec);
  }
  if (!any) {
    sheet.appendChild(el('div', { class: 'access-empty' },
      el('div', { class: 'access-empty-t' }, 'Nothing to show'),
      el('div', { class: 'access-empty-s' }, 'This session has no skills, connectors or tool overrides reported.')));
  }
}
function accessItemRow(kind, item) {
  const real = item && item.viewOnly === false && (kind === 'connectors');
  const available = item.available !== false;
  const row = el('div', { class: 'access-row' + (available ? '' : ' unavail') });
  const main = el('div', { class: 'access-row-main' },
    el('span', { class: 'access-row-name' }, item.name || item.id),
    item.detail ? el('span', { class: 'access-row-detail' }, item.detail) : null);
  row.appendChild(main);
  if (real) {
    const busy = state.access && state.access.busy === (kind + ':' + item.id);
    const tgl = el('button', { class: 'access-toggle' + (item.enabled ? ' on' : '') + (busy ? ' busy' : ''),
      role: 'switch', 'aria-checked': item.enabled ? 'true' : 'false',
      'aria-label': (item.enabled ? 'Disable ' : 'Enable ') + (item.name || item.id),
      onclick: () => {
        if (state.access && state.access.busy) return;
        haptic();
        setSessionAccess(kind, item.id, !item.enabled);
      } },
      el('span', { class: 'access-knob' }));
    row.appendChild(tgl);
  } else {
    row.appendChild(el('span', { class: 'access-viewonly' }, 'View only'));
  }
  return row;
}
function setSessionAccess(kind, itemId, enabled) {
  const sid = state.openId;
  if (!sid) return;
                                                                           
  const relayKind = (kind === 'connectors') ? 'connector' : kind;
  state.access.busy = kind + ':' + itemId;
  const s = $('#access-sheet'); if (s) renderAccessBody(s);
  const reqId = relay.send('session.access.set', { sessionId: sid, kind: relayKind, itemId, enabled }, true);
  if (!reqId || reqId === RELAY_SEND_OVERSIZE || reqId === RELAY_QUEUE_FULL) {
    state.access.busy = null;
    showToast('error', 'Reconnecting', 'Try the toggle again in a moment.');
    if (s) renderAccessBody(s);
    return;
  }
  clearTimeout(state.access.timer);
  state.access.requestId = reqId;
  state.access.sessionId = sid;
  state.access.timer = setTimeout(() => {
    if (!state.access || state.access.requestId !== reqId || state.access.sessionId !== sid) return;
    state.access.busy = null;
    state.access.requestId = null;
    showToast('error', 'Access change timed out', 'The desktop did not confirm the connector change.');
    const sheet = $('#access-sheet'); if (sheet) renderAccessBody(sheet);
  }, 8000);
}

                                                                         
                                                                              
                                                                     




                                                                                  
                                                                     
function copyToClipboard(text, btn) {
  const ok = () => {
    haptic();
    if (btn) {
                                                                               
                                             
      const prevNodes = Array.from(btn.childNodes);
      btn.textContent = '✓ Copied'; btn.disabled = true;
      setTimeout(() => {
        btn.textContent = '';
        for (const n of prevNodes) btn.appendChild(n);
        btn.disabled = false;
      }, 1200);
    } else {
      showToast('info', 'Copied', 'Text is on your clipboard.');
    }
  };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta); ta.select();
      const done = document.execCommand('copy');
      ta.remove();
      if (done) ok(); else showToast('error', 'Copy failed', 'Your browser blocked clipboard access.');
    } catch { showToast('error', 'Copy failed', 'Your browser blocked clipboard access.'); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(ok).catch(fallback);
  } else fallback();
}

                                                                                   
                                                                                    
                                                 
function msgPlainText(m) {
  const raw = (m.content || '').trim();
  if (!raw) return '';
  if (m.role !== 'assistant') return raw;
  try {
    const tmp = document.createElement('div');
    mdRenderInto(tmp, raw);
    const parts = [];
    for (const child of tmp.children) {
      const t = child.textContent;
      if (t && t.trim()) parts.push(t.replace(/\u00a0/g, ' ').trim());
    }
    return parts.length ? parts.join('\n\n') : raw;
  } catch { return raw; }
}

function sendRetryLast() {
  const sid = state.openId;
  if (!sid) return;
  if (state.streaming) { showToast('info', 'Still responding', 'Stop the current turn before retrying.'); return; }
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  haptic();
  const reqId = relay.send('message.retry', { sessionId: sid }, true);
  if (reqId === null) { showToast('error', 'Reconnecting', 'Try again in a moment.'); return; }
  state._lastSendTs = Date.now();
  showToast('info', 'Retrying', 'Re-running the last turn.');
}

                                                                             
function openMessageSheet(m) {
  const sid = state.openId;
  if (!sid || !m || m.role === 'app-error') return;
  const isUser = m.role === 'user';
  const raw = (m.content || '').trim();
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, isUser ? 'Your message' : 'Reply'));
    if (raw) {
      sheet.appendChild(el('div', { class: 'sub msg-sheet-preview' },
        raw.length > 140 ? raw.slice(0, 140) + '…' : raw));
    }
    const list = el('div', { class: 'msg-sheet-actions' });
    const action = (label, icon, fn, cls) => {
      const b = el('button', { class: 'sheet-action' + (cls ? ' ' + cls : ''), type: 'button' },
        el('span', { class: 'msg-sheet-ic' }, icon), label);
      b.addEventListener('click', fn);
      list.appendChild(b);
      return b;
    };
    if (raw) {
      const copyBtn = action('Copy', '⧉', () => copyToClipboard(msgPlainText(m), copyBtn));
      if (!isUser) {
        const copyMdBtn = action('Copy as Markdown', 'M↓', () => copyToClipboard(raw, copyMdBtn));
      }
      action('Quote in composer', '❝', () => { quoteInComposer(raw); });
    }
                                                                            
                                                                  
    const idle = !state.streaming;
    const persisted = !!m.id && !m._local;
    if (!isUser && idle && isLastAssistant(m)) {
      action('Retry last turn', '↻', () => { closeSheet(); sendRetryLast(); });
    }
    if (!isUser && idle && persisted) {
      action('Regenerate this reply', '⟳', () => {
        if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
        closeSheet(); haptic();
        const reqId = relay.send('message.regenerate', { sessionId: sid, messageId: m.id }, true);
        if (reqId === null) { showToast('error', 'Reconnecting', 'Try again in a moment.'); return; }
        state._lastSendTs = Date.now();
        showToast('info', 'Regenerating', 'Asking the agent to redo this reply.');
      });
    }
    if (isUser && idle && persisted && raw) {
                                                                   
      action('Edit & resubmit', '✎', () => {
        list.textContent = '';
        const ta = el('textarea', { class: 'msg-edit-ta', rows: '5', autocapitalize: 'sentences' });
        ta.value = raw;
        const send = el('button', { class: 'btn-primary', style: 'margin-top:10px' }, 'Resubmit');
        send.addEventListener('click', () => {
          const text = ta.value.trim();
          if (!text) { showToast('info', 'Empty message', 'Type something to resubmit.'); return; }
          if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
          const reqId = relay.send('message.edit', { sessionId: sid, messageId: m.id, text }, true);
          if (reqId === null) { showToast('error', 'Reconnecting', 'Try again in a moment.'); return; }
          state._lastSendTs = Date.now();
          haptic(); closeSheet();
          showToast('info', 'Resubmitted', 'The thread will replay from your edited message.');
        });
        list.appendChild(el('div', { class: 'opt-label' }, 'Edit & resubmit'));
        list.appendChild(el('div', { class: 'field' }, ta));
        list.appendChild(send);
        ta.focus();
      });
    }
    sheet.appendChild(list);
  });
}

                                                                                 
function quoteInComposer(text) {
  if (!composerInput) return;
  const quoted = String(text || '').split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
  const cur = composerInput.value;
  composerInput.value = quoted + cur;
  closeSheet();
  haptic();
  try { autoGrow(); } catch {}
  try { updateSendEnabled(); } catch {}
  composerInput.focus();
}

                                                                                   
                                                                       
function openStopSheet() {
  if (!state.streaming || !state.openId) return;
  const ownerSessionId = state.openId;
  const ownerTurnId = state.activeTurnId;
  const opened = openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Stop responding'));
    sheet.appendChild(el('div', { class: 'sub' }, 'Tap ■ any time for an immediate stop.'));
    const now = el('button', { class: 'sheet-action danger', type: 'button' }, 'Stop now');
    now.addEventListener('click', () => onStop(ownerSessionId, ownerTurnId));
    const after = el('button', { class: 'sheet-action', type: 'button' },
      state._stopAfterPending ? 'Stopping after the current tool…' : 'Stop after current tool');
    if (state._stopAfterPending) after.disabled = true;
    after.addEventListener('click', () => sendStopAfterTool(ownerSessionId, ownerTurnId));
    sheet.appendChild(now);
    sheet.appendChild(after);
  });
  state._stopSheetOwner = { sessionId: ownerSessionId, turnId: ownerTurnId, scrim: opened.scrim };
}

function sendStopAfterTool(ownerSessionId, ownerTurnId) {
  const sid = ownerSessionId === undefined ? state.openId : ownerSessionId;
  const turnId = arguments.length < 2 ? state.activeTurnId : ownerTurnId;
  if (!isLiveStopOwner(state, sid, turnId) || state._stopAfterPending) { closeStopSheet(); return; }
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Cannot reach the agent right now.'); return; }
  const reqId = relay.send('message.stopAfterTool', { sessionId: sid }, true);
  if (reqId === null) { showToast('error', 'Reconnecting', 'Try again in a moment.'); return; }
  closeStopSheet();
  haptic();
  state._stopAfterPending = true;
  setComposerStreaming(true);                                          
  showToast('info', 'Stopping gently', 'The turn ends after the current tool finishes.');
}

                                                                                
                                                                              
                                                                            
                                                                      
let _plusOpenGroups = new Set();

function openPlusSheet() {
  const sid = state.openId;
  if (!sid) { if (attInputEl) attInputEl.click(); return; }
  _plusOpenGroups = new Set();                                                  
  state.access = { loading: true, error: null, data: null, supported: true, busy: null };
  requestSessionAccess(sid);                                                      
  openSheetNode((sheet) => {
    sheet.appendChild(el('h2', {}, 'Add to this chat'));
                                                                               
                                         
    const attach = el('button', { class: 'sheet-action plus-attach', type: 'button' },
      el('span', { class: 'plus-attach-ic', html: ICON.plus }),
      el('span', { class: 'plus-attach-txt' },
        el('span', { class: 'plus-attach-title' }, 'Photo or file'),
        el('span', { class: 'plus-attach-sub' }, 'Attach from this phone')));
    attach.addEventListener('click', () => { closeSheet(); haptic(); if (attInputEl) attInputEl.click(); });
    sheet.appendChild(attach);
    sheet.appendChild(el('div', { class: 'opt-label' }, 'This session can use'));
    const cap = el('div', { class: 'plus-cap-body', id: 'plus-cap-body' });
    renderPlusCapabilities(cap);
    sheet.appendChild(cap);
  });
}

function renderPlusCapabilities(body) {
  body.textContent = '';
  const a = state.access || {};
  if (a.loading) {
    body.appendChild(el('div', { class: 'access-load', style: 'padding:18px 0' },
      el('div', { class: 'spin', style: 'width:18px;height:18px' }),
      el('div', { class: 'sub', style: 'margin-top:10px' }, 'Reading capabilities…')));
    return;
  }
  if (a.error || a.supported === false) {
    body.appendChild(el('div', { class: 'access-empty' },
      el('div', { class: 'access-empty-s' },
        a.error || 'This desktop build is too old to control capabilities from your phone.')));
    return;
  }
  const d = a.data || {};
                                                                                      
  const groups = [
    ['skills', 'Skills', ICON.spark, 'skill'],
    ['connectors', 'Connectors', ICON.plug, 'connector'],
    ['apps', 'Apps', ICON.grid || ICON.plug, 'app'],
    ['tools', 'Tools', ICON.wrench, null],                          
  ];
  let any = false;
  for (const [key, label, icon, wireKind] of groups) {
    const grp = d[key];
    if (!grp || !Array.isArray(grp.items) || !grp.items.length) continue;
    any = true;
    const open = _plusOpenGroups.has(key);
    const sec = el('div', { class: 'access-sec cap-group' + (open ? ' open' : '') });
                                                                               
                                                                           
                                                                 
    const enabledCount = grp.items.filter((i) => i && i.enabled).length;
    const summary = wireKind
      ? (enabledCount ? enabledCount + ' on · ' + grp.items.length + ' total' : grp.items.length + ' available')
      : grp.items.length + ' · view only';
    const head = el('button', { class: 'access-sec-head cap-group-head', type: 'button',
      'aria-expanded': open ? 'true' : 'false' },
      el('span', { class: 'access-sec-ic', html: icon }),
      el('span', { class: 'access-sec-title' }, label),
      el('span', { class: 'cap-group-sum' }, summary),
      el('span', { class: 'cap-group-caret', html: ICON.chev }));
    head.addEventListener('click', () => {
      haptic();
      if (_plusOpenGroups.has(key)) _plusOpenGroups.delete(key); else _plusOpenGroups.add(key);
      const c = $('#plus-cap-body'); if (c) renderPlusCapabilities(c);
    });
    sec.appendChild(head);
    if (open) {
      const listEl = el('div', { class: 'access-list' });
      for (const item of grp.items) listEl.appendChild(plusCapRow(key, wireKind, item));
      sec.appendChild(listEl);
    }
    body.appendChild(sec);
  }
  if (!any) {
    body.appendChild(el('div', { class: 'access-empty' },
      el('div', { class: 'access-empty-s' }, 'No skills, connectors or tools reported for this session yet.')));
  }
}

function plusCapRow(groupKey, wireKind, item) {
                                                                                  
                                                                                 
  const toggleable = !!wireKind && item && item.viewOnly === false;
  const available = item.available !== false;
  const row = el('div', { class: 'access-row' + (available ? '' : ' unavail') });
  row.appendChild(el('div', { class: 'access-row-main' },
    el('span', { class: 'access-row-name' }, item.name || item.id),
    item.detail ? el('span', { class: 'access-row-detail' }, item.detail) : null));
  if (!toggleable) {
    row.appendChild(el('span', { class: 'access-viewonly' }, 'View only'));
    return row;
  }
  const busyKey = groupKey + ':' + item.id;
  const busy = state.access && state.access.busy === busyKey;
  const tgl = el('button', { class: 'access-toggle' + (item.enabled ? ' on' : '') + (busy ? ' busy' : ''),
    role: 'switch', 'aria-checked': item.enabled ? 'true' : 'false',
    'aria-label': (item.enabled ? 'Disable ' : 'Enable ') + (item.name || item.id) },
    el('span', { class: 'access-knob' }));
  tgl.addEventListener('click', () => {
    if (state.access && state.access.busy) return;
    haptic();
    sendCapabilitySet(groupKey, wireKind, item);
  });
  row.appendChild(tgl);
  return row;
}

function sendCapabilitySet(groupKey, wireKind, item) {
  const sid = state.openId;
  if (!sid) return;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  const busyKey = groupKey + ':' + item.id;
  state.access.busy = busyKey;
  const cap = $('#plus-cap-body'); if (cap) renderPlusCapabilities(cap);
                                                                                 
                                                                                   
  const reqId = relay.send('session.capability.set', { sessionId: sid, kind: wireKind, capabilityId: item.id, on: !item.enabled }, true);
  if (reqId === null) {
    state.access.busy = null;
    showToast('error', 'Reconnecting', 'Try the toggle again in a moment.');
    if (cap) renderPlusCapabilities(cap);
    return;
  }
                                                                                 
                                                                                  
  setTimeout(() => {
    if (state.access && state.access.busy === busyKey) {
      state.access.busy = null;
      const c = $('#plus-cap-body'); if (c) renderPlusCapabilities(c);
      showToast('warn', 'No response', 'Your desktop Apex may be too old for capability toggles - update it.');
    }
  }, 6000);
}

                                                                            
                                                                               
                                                                                               
function showFiles(opts) {
  opts = opts || {};
  state.screen = 'files';
  state.fileView = null;
  state.filesPick = !!opts.pick;
  state.filesOnPick = opts.onPick || null;
  state.filesReturn = opts.onReturn || null;
                                                                  
  state.filesPath = null;
  state.filesParent = null;
  state.filesEntries = [];
  state.filesDrivesRoot = true;
  state.filesLoading = true;
  relay.send('files.list', { sessionId: state.openId });
  renderFiles();
}

                                                        
function navigateDir(path) {
  state.fileView = null;
  state.filesLoading = true;
  if (path != null && path !== '') { relay.send('files.list', { sessionId: state.openId, path }); }
  else { state.filesDrivesRoot = true; relay.send('files.list', { sessionId: state.openId }); }
  renderFiles();
}

function backFromFiles() {
  if (state.fileView) { state.fileView = null; renderFiles(); return; }
  if (!state.filesDrivesRoot) {
                                                                       
    navigateDir(state.filesParent != null ? state.filesParent : null);
    return;
  }
                                         
  leaveFiles(true);
}

function leaveFiles(cancelled) {
  const onPick = state.filesOnPick;
  const onReturn = state.filesReturn;
  const wasPick = state.filesPick;
  state.filesPick = false; state.filesOnPick = null; state.filesReturn = null;
  if (wasPick && cancelled && onPick) onPick(null);
  if (onReturn) { onReturn(); return; }
  showChats();
}

function choosePicked(path) {
  const onPick = state.filesOnPick;
  state.filesPick = false; state.filesOnPick = null;
  const onReturn = state.filesReturn; state.filesReturn = null;
  if (onPick) onPick(path);
  if (onReturn) { onReturn(); return; }
  showChats();
}

function openFile(entry) {
  if (state.filesPick) return;                                         
  const p = entry.path || joinPath(state.filesPath, entry.name);
  state.fileView = { path: p, loading: true };
  relay.send('files.read', { sessionId: state.openId, path: p });
  renderFiles();
}

function renderFiles() {
  const inViewer = !!state.fileView;
  const title = inViewer ? baseName(state.fileView.path) : (state.filesPick ? 'Choose folder' : 'Files');
  const header = el('div', { class: 'hdr' },
    el('div', { class: 'hdr-row' },
      el('button', { class: 'hdr-btn icon', onclick: () => { haptic(); if (inViewer) backFromFiles(); else leaveFiles(true); },
        'aria-label': inViewer ? 'Back' : (state.filesPick ? 'Cancel' : 'Close'),
                                                                                      
                                                                                     
                                                         


        html: inViewer ? ICON.back : ICON.close }),
      el('div', { class: 'hdr-title' }, title),
      el('div', { style: 'min-width:44px' }, connPillNode()),
    ));

  const body = el('div', { class: 'body' });
  if (inViewer) {
    body.appendChild(fileViewerNode());
  } else {
    body.appendChild(breadcrumbNode());
    body.appendChild(filesListNode());
  }

  const kids = [header, body];
  if (state.filesPick && !inViewer) kids.push(pickBarNode());

  state.screen = 'files';
  mount(kids, true);
}

function pickBarNode() {
  const atRoot = state.filesDrivesRoot || state.filesPath == null;
  const use = el('button', { class: 'btn-primary pick-use', disabled: atRoot },
    atRoot ? 'Pick a folder' : 'Use this folder');
  if (!atRoot) use.addEventListener('click', () => { haptic(); choosePicked(state.filesPath); });
  return el('div', { class: 'pick-bar' },
    el('div', { class: 'pick-path' }, atRoot ? 'Open a drive, then a folder' : state.filesPath),
    use);
}

function breadcrumbNode() {
  const bar = el('div', { class: 'crumbs' });
  bar.appendChild(el('button', { class: 'crumb root' + (state.filesDrivesRoot ? ' on' : ''), onclick: () => { haptic(); navigateDir(null); } }, 'Drives'));
  if (!state.filesDrivesRoot) {
    for (const c of crumbs(state.filesPath)) {
      bar.appendChild(el('span', { class: 'crumb-sep', html: ICON.chev }));
      bar.appendChild(el('button', { class: 'crumb', onclick: () => { haptic(); navigateDir(c.path); } }, c.name));
    }
  }
  return bar;
}

function filesListNode() {
  if (state.filesLoading) return skeletonList();
  const list = el('div', { class: 'list files-list' });

                                                                      
  if (!state.filesDrivesRoot) {
    list.appendChild(fileRow({ name: '..', kind: 'dir', _up: true }, () =>
      navigateDir(state.filesParent != null ? state.filesParent : null)));
  }

  if (!state.filesEntries.length) {
    list.appendChild(el('div', { class: 'empty', style: 'padding:54px 30px' },
      el('div', { class: 't' }, state.filesDrivesRoot ? 'No drives found' : 'Empty folder')));
    return list;
  }

  const isRoot = state.filesDrivesRoot;
  const entries = state.filesEntries.slice().sort((a, b) =>
    a.kind === b.kind ? String(a.name).localeCompare(String(b.name)) : (a.kind === 'dir' ? -1 : 1));
  for (const e of entries) {
    const dir = e.kind === 'dir' || isRoot;                                         
    const dimmed = state.filesPick && !dir;
    list.appendChild(fileRow(e, () => {
      if (dir) {
                                                                      
        navigateDir(e.path != null ? e.path : joinPath(state.filesPath, e.name));
      } else {
        openFile(e);
      }
    }, { dimmed, isDrive: isRoot }));
  }
  return list;
}

function fileRow(e, onClick, opts) {
  opts = opts || {};
  const isDir = e.kind === 'dir' || opts.isDrive;
  const sub = (!isDir && (e.size != null || e.mtime))
    ? [fmtSize(e.size), e.mtime ? relTime(e.mtime) : ''].filter(Boolean).join('  ')
    : (opts.isDrive && e.path ? e.path : '');
  const icon = e._up ? ICON.folder : (opts.isDrive ? ICON.drive : (isDir ? ICON.folder : ICON.file));
  const cls = 'cell file-cell' + (opts.dimmed ? ' dimmed' : '');
  const activate = () => { haptic(); onClick(); };
  const onclick = opts.dimmed ? null : activate;
  const node = el('div', { class: cls, onclick },
    el('div', { class: 'file-ic ' + (isDir ? 'dir' : 'file'), html: icon }),
    el('div', { class: 'file-main' },
      el('div', { class: 'file-name' }, e.name),
      sub ? el('div', { class: 'file-sub' }, sub) : null),
    isDir ? el('div', { class: 'file-caret', html: ICON.chev }) : null);
                                                                           
  if (!opts.dimmed) { a11yButton(node, activate); node.setAttribute('aria-label', e.name + (isDir ? ', folder' : '')); }
  return node;
}

function fileViewerNode() {
  const fv = state.fileView;
  const wrap = el('div', { class: 'file-view' });
  if (fv.loading) {
    wrap.appendChild(el('div', { class: 'empty', style: 'padding:60px 30px' },
      el('div', { class: 'spin', style: 'width:22px;height:22px;margin:0 auto' })));
    return wrap;
  }
  const isImg = fv.kind === 'image' || (fv.dataUrl && /^data:image\//.test(fv.dataUrl));
  if (isImg && fv.dataUrl) {
    wrap.appendChild(el('img', { class: 'file-img', src: fv.dataUrl, alt: baseName(fv.path) }));
  } else if (fv.content != null) {
    wrap.appendChild(el('pre', { class: 'file-text' }, fv.content));
    if (fv.truncated) wrap.appendChild(el('div', { class: 'file-trunc' }, 'Content truncated'));
  } else {
    wrap.appendChild(el('div', { class: 'empty', style: 'padding:60px 30px' },
      el('div', { class: 't' }, 'Cannot preview'),
      el('div', { class: 's' }, 'This file type is not viewable.')));
  }
  return wrap;
}

                                                                                           
                                                                                  
                                                                               
                                                                                 
                                                                             
                                                                               
                                                 
function isElxrSession(meta) {
  if (!meta) return false;
  if (meta.appView === 'elxr') return true;
                                                                               
  return !!(meta.workspaceDir && /elxr/i.test(meta.workspaceDir));
}
function elxrUsd(n) {
  n = Number(n); if (!isFinite(n)) n = 0;
  const a = Math.abs(n);
  if (a >= 1e6) return '$' + (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (a >= 1e3) return '$' + Math.round(n).toLocaleString('en-US');
  return '$' + (Math.round(n * 100) / 100).toLocaleString('en-US');
}
const elxrRec = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
const elxrArr = (v) => Array.isArray(v) ? v : [];
const elxrN = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };

function openElxrPanel() {
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  state.elxrData = null; state.elxrErr = null;
  const { sheet } = openSheetNode((s) => { s.classList.add('elxr-sheet'); });
                                                                                  
                                                                                   
                                                                                       
                                                                                       
                                        
  state.elxrOpen = true;
  state._elxrSheet = sheet;
  renderElxrPanelBody();
  requestElxrPanel();
  clearInterval(state._elxrTimer);
  state._elxrTimer = setInterval(() => {
    if (!state.elxrOpen) { clearInterval(state._elxrTimer); return; }
    if (state.desktop === 'online') requestElxrPanel();
  }, 20000);
}
function requestElxrPanel() {
  if (state.desktop !== 'online') { state.elxrErr = 'Desktop offline. Connect your PC.'; renderElxrPanelBody(); return; }
  const reqId = relay.send('elxr.panel', { sessionId: state.openId }, true);
  if (reqId === null) {
    state._elxrReqId = null;
    state.elxrErr = 'Could not reach the ELXR panel. Tap refresh to retry.';
    renderElxrPanelBody();
    reconnectingToast();
    return;
  }
  state._elxrReqId = reqId;
                                                                                  
                                                                         

  clearTimeout(state._elxrReqTimeout);
  state._elxrReqTimeout = setTimeout(() => {
    if (state.elxrOpen && !state.elxrData) {
      state.elxrErr = 'Could not reach the ELXR panel. Tap refresh to retry.';
      renderElxrPanelBody();
    }
  }, 12000);
}
function renderElxrPanelBody() {
  const sheet = state._elxrSheet;
  if (!sheet || !state.elxrOpen) return;
  [...sheet.children].forEach((c) => { if (!c.classList || !c.classList.contains('sheet-handle')) c.remove(); });
  const data = state.elxrData;
  const body = el('div', { class: 'elxr-body' });

                                                                           
  body.appendChild(el('div', { class: 'elxr-top' },
    el('div', { class: 'elxr-top-l' },
      el('span', { class: 'elxr-shield', html: ICON.shield }),
      el('div', { class: 'elxr-top-tt' },
        el('div', { class: 'elxr-h1' }, 'ELXR'),
        el('div', { class: 'elxr-h2' }, 'your agent at work')),
    ),
    el('div', { class: 'elxr-top-r' },
      el('button', { class: 'elxr-refresh', onclick: () => { haptic(); requestElxrPanel(); }, html: ICON.refresh, 'aria-label': 'Refresh' }),
    ),
  ));

  if (state.elxrErr) {
    body.appendChild(el('div', { class: 'elxr-err' }, state.elxrErr));
  }
  if (!data && !state.elxrErr) {
    body.appendChild(el('div', { class: 'elxr-skel' },
      el('div', { class: 'elxr-skel-hero shimmer' }),
      el('div', { class: 'elxr-skel-row shimmer' }),
      el('div', { class: 'elxr-skel-row shimmer' }),
      el('div', { class: 'elxr-loading-txt' }, 'Loading…')));
  }

  if (data) {
    const dash = elxrRec(data.dashboard);
    const desk = elxrRec(dash.desk);
    const money = elxrRec(dash.money);
    const counts = elxrRec(elxrRec(dash.funnel).counts);
    const needs = elxrArr(desk.needs_you).filter((x) => typeof x === 'string' && x.trim());
                                                                           
    body.appendChild(elxrDoingNode(desk));
    body.appendChild(elxrMoneyNode(money, counts));
    const ny = elxrNeedsYouNode(needs);
    if (ny) body.appendChild(ny);
    body.appendChild(elxrProgressNode(counts));
  }

  sheet.appendChild(body);
}

                                                                           
                                                                           
                                                 
function elxrDoingNode(desk) {
  const headline = typeof desk.headline === 'string' ? desk.headline.trim() : '';
  const focus = typeof desk.focus === 'string' ? desk.focus.trim() : '';
  const status = (typeof desk.status === 'string' ? desk.status : '').trim().toLowerCase();
  const resting = status === 'resting' || status === 'idle' || status === '';
  const tone = resting ? 'resting' : 'working';
  const card = el('div', { class: 'elxr-doing ' + tone });
  card.appendChild(el('div', { class: 'elxr-doing-head' },
    el('div', { class: 'elxr-doing-tag' }, 'What I\'m doing'),
    el('div', { class: 'elxr-doing-status ' + tone },
      el('span', { class: 'elxr-doing-dot ' + tone }),
      resting ? 'Resting' : 'Working')));
  if (headline) card.appendChild(el('div', { class: 'elxr-doing-headline' }, headline));
  if (focus) card.appendChild(el('div', { class: 'elxr-doing-focus' }, focus));
  if (!headline && !focus) {
    card.appendChild(el('div', { class: 'elxr-doing-focus dim' },
      resting ? 'Resting right now. Nothing in progress.' : 'Getting to work.'));
  }
  return card;
}

                                                                                  
                                                                                    
                                                                        
function elxrMoneyNode(money, counts) {
  const made = elxrN(money.landed_total_usd);
  const fb = elxrRec(money.filed);
  const total = elxrN(fb.total) || elxrN(counts.submissions);
  const paid = elxrN(fb.paid), waiting = elxrN(fb.waiting), turned = elxrN(fb.turned_down);
  const card = el('div', { class: 'elxr-money' });
  card.appendChild(el('div', { class: 'elxr-money-tag' }, 'Money'));
  card.appendChild(el('div', { class: 'elxr-money-big' },
    el('div', { class: 'l' }, 'Made'),
    el('div', { class: 'v' }, elxrUsd(made)),
    el('div', { class: 'n' }, 'real money, in the bank')));
                                                                               
                                                                             
  const box = el('div', { class: 'elxr-filed-box', style: 'border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:7px' });
  box.appendChild(el('div', { class: 'elxr-filed-head', style: 'font-size:13px;font-weight:700;color:var(--text-dim)' },
    total + (total === 1 ? ' report filed' : ' reports filed')));
  const row = (n, label, color) => el('div', { class: 'elxr-filed-row', style: 'display:flex;align-items:baseline;gap:8px' },
    el('span', { style: 'font-size:17px;font-weight:780;min-width:26px;color:' + color + ';font-variant-numeric:tabular-nums' }, String(n)),
    el('span', { style: 'font-size:13px;color:var(--text-dim)' }, label));
  box.appendChild(row(paid, paid === 1 ? 'paid out (real cash)' : 'paid out (real cash)', 'var(--online)'));
  box.appendChild(row(waiting, 'waiting to hear back', 'var(--text)'));
  box.appendChild(row(turned, 'turned down', 'var(--text-faint)'));
  card.appendChild(box);
  return card;
}

                                                                             
                                                                               
                                                                          
function elxrNeedsYouNode(needs) {
  if (!needs || !needs.length) return null;
  return el('div', { class: 'elxr-needs' },
    el('div', { class: 'elxr-needs-t' }, el('span', { class: 'elxr-needs-dot' }), 'Needs you'),
    el('div', { class: 'elxr-needs-list' },
      ...needs.map((n) => el('div', { class: 'elxr-needs-row' }, String(n)))));
}

                                                                      
function elxrProgressNode(counts) {
  const stages = [
    ['Found', elxrN(counts.findings)],
    ['Filed', elxrN(counts.submissions)],
    ['Paid', elxrN(counts.payouts)],
  ];
                                                                         
                                                                              
  const row = el('div', { class: 'elxr-progress', style: 'display:flex;align-items:stretch;gap:6px' });
  stages.forEach(([lbl, n], i) => {
    row.appendChild(el('div', { class: 'elxr-progress-cell', style: 'flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px' },
      el('span', { class: 'pg-n' }, String(n)),
      el('span', { class: 'pg-l' }, lbl)));
    if (i < stages.length - 1) row.appendChild(el('span', { class: 'elxr-progress-arrow', style: 'flex:none;align-self:center' }, '→'));
  });
  return el('div', { class: 'elxr-progress-card' },
    el('div', { class: 'elxr-progress-tag' }, 'Progress'),
    row);
}

                                                                                          
                                                                              
                                                                                  
                                                                                    
                                                                                   
                                                                                  

const GROK_GALLERY_KEY = 'cab_grok_gallery_mobile';
const GROK_GALLERY_CAP = 40;
                                                                                      
const GROK_VOICES = [
  { id: 'eve', name: 'Eve' }, { id: 'leo', name: 'Leo' }, { id: 'ara', name: 'Ara' },
  { id: 'rex', name: 'Rex' }, { id: 'sal', name: 'Sal' },
];
const GROK_IMAGE_MODELS = [
  { id: 'grok-imagine-image-quality', name: 'Quality' },
  { id: 'grok-imagine-image', name: 'Fast' },
];
const GROK_VIDEO_MODELS = [
  { id: 'grok-imagine-video-1.5', name: '1.5' },
  { id: 'grok-imagine-video', name: 'Base' },
];
                                                                               
let grokForm = null;
function freshGrokForm() {
  return {
    image: { prompt: '', model: GROK_IMAGE_MODELS[0].id, aspect: '1:1', resolution: '1k', n: 1 },
    video: { prompt: '', model: GROK_VIDEO_MODELS[0].id, duration: 6 },
    voice: { text: '', voice: GROK_VOICES[0].id, speed: 1 },
  };
}
function loadGrokGallery() {
  try { const g = JSON.parse(localStorage.getItem(GROK_GALLERY_KEY) || '[]'); return Array.isArray(g) ? g : []; }
  catch { return []; }
}
function saveGrokGallery(list) {
  try { localStorage.setItem(GROK_GALLERY_KEY, JSON.stringify(list.slice(0, GROK_GALLERY_CAP))); } catch {}
}
function addToGrokGallery(item) {
  if (!item || !item.dataUrl) return;
  const list = loadGrokGallery();
  list.unshift({ kind: item.kind, dataUrl: item.dataUrl, prompt: item.prompt || '', ts: Date.now() });
  saveGrokGallery(list);
}

function openGrokPanel() {
  state.grokTab = 'image';
  state.grokBusy = false;
  state.grokResults = [];
  state.grokError = null;
  grokForm = freshGrokForm();
  const { sheet } = openSheetNode((s) => { s.classList.add('grok-sheet'); });
                                                                             
                                                                                
  state.grokOpen = true;
  state._grokSheet = sheet;
  renderGrokPanelBody();
                                                                                  
                                                                     
  if (state.desktop === 'online') { try { relay.send('sessions.list'); } catch {} }
}

function renderGrokPanelBody() {
  const sheet = state._grokSheet;
  if (!sheet || !state.grokOpen) return;
  [...sheet.children].forEach((c) => { if (!c.classList || !c.classList.contains('sheet-handle')) c.remove(); });
  const body = el('div', { class: 'grok-body' });

                                
  body.appendChild(el('div', { class: 'grok-top' },
    el('div', { class: 'grok-top-l' },
      el('span', { class: 'grok-mark', html: ICON.wand }),
      el('div', { class: 'grok-top-tt' },
        el('div', { class: 'grok-h1' }, 'Grok Create'),
        el('div', { class: 'grok-h2' }, 'image · video · voice'))),
  ));

                                                                      
  if (!state.grokReady) {
    body.appendChild(el('div', { class: 'grok-gate' },
      el('div', { class: 'grok-gate-ic', html: ICON.wand }),
      el('div', { class: 'grok-gate-t' }, 'Grok is connecting on the desktop…'),
      el('div', { class: 'grok-gate-s' }, 'It starts up with your PC. This resolves on its own once it is ready.'),
      el('button', { class: 'grok-gate-retry', onclick: () => {
        haptic();
                                                                                    
                                                                           
        if (state.desktop === 'online') { try { relay.send('sessions.list'); } catch {} }
        renderGrokPanelBody();
      } }, 'Retry')));
    sheet.appendChild(body);
    return;
  }

                                             
  const tabs = el('div', { class: 'grok-tabs' });
  const tabDefs = [['image', ICON.image, 'Image'], ['video', ICON.film, 'Video'], ['voice', ICON.mic, 'Voice']];
  for (const [id, icon, label] of tabDefs) {
    const t = el('button', { class: 'grok-tab' + (state.grokTab === id ? ' on' : ''),
      onclick: () => { if (state.grokBusy) return; haptic(); state.grokTab = id; renderGrokPanelBody(); } },
      el('span', { class: 'grok-tab-ic', html: icon }), el('span', {}, label));
    tabs.appendChild(t);
  }
  body.appendChild(tabs);

                                    
  if (state.grokTab === 'image') body.appendChild(grokImageForm());
  else if (state.grokTab === 'video') body.appendChild(grokVideoForm());
  else body.appendChild(grokVoiceForm());

                                              
  if (state.grokError) body.appendChild(el('div', { class: 'grok-err' }, state.grokError));
  if (state.grokResults && state.grokResults.length) {
    const res = el('div', { class: 'grok-results' });
    res.appendChild(el('div', { class: 'grok-sec-tag' }, 'Result'));
    for (const r of state.grokResults) res.appendChild(grokResultNode(r));
    body.appendChild(res);
  }

                                           
  const gallery = loadGrokGallery();
  if (gallery.length) {
    const g = el('div', { class: 'grok-gallery' });
    g.appendChild(el('div', { class: 'grok-sec-tag' }, 'Recent'));
    const strip = el('div', { class: 'grok-gallery-strip' });
    for (const item of gallery) strip.appendChild(grokGalleryTile(item));
    g.appendChild(strip);
    body.appendChild(g);
  }

  sheet.appendChild(body);
}

                                                         
function grokFieldLabel(text) { return el('div', { class: 'grok-flabel' }, text); }
                                                                                     
                                          
function grokPills(opts, cur, onPick) {
  const row = el('div', { class: 'grok-pills' });
  for (const o of opts) {
    const p = el('button', { class: 'grok-pill' + (cur === o.id ? ' on' : ''),
      onclick: () => { if (state.grokBusy) return; haptic(); onPick(o.id); } }, o.name);
    row.appendChild(p);
  }
  return row;
}

function grokImageForm() {
  const f = grokForm.image;
  const wrap = el('div', { class: 'grok-form' });
  const ta = el('textarea', { class: 'grok-input', rows: '3', placeholder: 'Describe the image…',
    oninput: (e) => { f.prompt = e.target.value; } });
  ta.value = f.prompt;
  wrap.appendChild(grokFieldLabel('Prompt'));
  wrap.appendChild(ta);
  wrap.appendChild(grokFieldLabel('Model'));
  wrap.appendChild(grokPills(GROK_IMAGE_MODELS, f.model, (id) => { f.model = id; renderGrokPanelBody(); }));
  wrap.appendChild(grokFieldLabel('Aspect'));
  wrap.appendChild(grokPills(
    ['1:1', '16:9', '9:16', '4:3', '3:4'].map((a) => ({ id: a, name: a })),
    f.aspect, (id) => { f.aspect = id; renderGrokPanelBody(); }));
  wrap.appendChild(grokFieldLabel('Resolution'));
  wrap.appendChild(grokPills(
    [{ id: '1k', name: '1K' }, { id: '2k', name: '2K' }],
    f.resolution, (id) => { f.resolution = id; renderGrokPanelBody(); }));
  wrap.appendChild(grokFieldLabel('Count'));
  wrap.appendChild(grokPills(
    [1, 2, 3, 4].map((n) => ({ id: n, name: String(n) })),
    f.n, (id) => { f.n = id; renderGrokPanelBody(); }));
  wrap.appendChild(grokGenerateBtn('image', () => {
    const prompt = (f.prompt || '').trim();
    if (!prompt) { showToast('warn', 'Add a prompt', 'Describe what to generate.'); return null; }
    return { prompt, model: f.model, aspect_ratio: f.aspect, resolution: f.resolution, n: f.n };
  }, 'Generate image'));
  return wrap;
}

function grokVideoForm() {
  const f = grokForm.video;
  const wrap = el('div', { class: 'grok-form' });
  const ta = el('textarea', { class: 'grok-input', rows: '3', placeholder: 'Describe the video…',
    oninput: (e) => { f.prompt = e.target.value; } });
  ta.value = f.prompt;
  wrap.appendChild(grokFieldLabel('Prompt'));
  wrap.appendChild(ta);
  wrap.appendChild(grokFieldLabel('Model'));
  wrap.appendChild(grokPills(GROK_VIDEO_MODELS, f.model, (id) => { f.model = id; renderGrokPanelBody(); }));
                           
  wrap.appendChild(el('div', { class: 'grok-slider-row' },
    grokFieldLabel('Duration'),
    el('span', { class: 'grok-slider-val' }, f.duration + 's')));
  const slider = el('input', { class: 'grok-slider', type: 'range', min: '1', max: '15', step: '1', value: String(f.duration),
    oninput: (e) => { f.duration = Number(e.target.value); const v = wrap.querySelector('.grok-slider-val'); if (v) v.textContent = f.duration + 's'; } });
  wrap.appendChild(slider);
  wrap.appendChild(el('div', { class: 'grok-note' }, 'Video can take up to a few minutes.'));
  wrap.appendChild(grokGenerateBtn('video', () => {
    const prompt = (f.prompt || '').trim();
    if (!prompt) { showToast('warn', 'Add a prompt', 'Describe what to generate.'); return null; }
    return { prompt, model: f.model, duration: f.duration };
  }, 'Generate video'));
  return wrap;
}

function grokVoiceForm() {
  const f = grokForm.voice;
  const wrap = el('div', { class: 'grok-form' });
  const ta = el('textarea', { class: 'grok-input', rows: '3', placeholder: 'Text to speak…',
    oninput: (e) => { f.text = e.target.value; } });
  ta.value = f.text;
  wrap.appendChild(grokFieldLabel('Text'));
  wrap.appendChild(ta);
  wrap.appendChild(grokFieldLabel('Voice'));
  wrap.appendChild(grokPills(GROK_VOICES, f.voice, (id) => { f.voice = id; renderGrokPanelBody(); }));
                          
  wrap.appendChild(el('div', { class: 'grok-slider-row' },
    grokFieldLabel('Speed'),
    el('span', { class: 'grok-slider-val' }, f.speed.toFixed(2) + '×')));
  const slider = el('input', { class: 'grok-slider', type: 'range', min: '0.7', max: '1.5', step: '0.05', value: String(f.speed),
    oninput: (e) => { f.speed = Number(e.target.value); const v = wrap.querySelector('.grok-slider-val'); if (v) v.textContent = f.speed.toFixed(2) + '×'; } });
  wrap.appendChild(slider);
  wrap.appendChild(grokGenerateBtn('voice', () => {
    const text = (f.text || '').trim();
    if (!text) { showToast('warn', 'Add text', 'Type the words to speak.'); return null; }
    return { text, voice_id: f.voice, speed: f.speed };
  }, 'Generate voice'));
  return wrap;
}

                                                                                   
                                                                               
                                                                        
function grokGenerateBtn(kind, buildArgs, label) {
  const btn = el('button', { class: 'grok-gen' + (state.grokBusy ? ' busy' : ''), disabled: state.grokBusy ? true : null,
    onclick: () => {
      if (state.grokBusy) return;
      const args = buildArgs();
      if (!args) return;
      haptic();
      runGrokGenerate(kind, args);
    } });
  if (state.grokBusy) {
    btn.appendChild(el('span', { class: 'grok-gen-spin spin' }));
    btn.appendChild(el('span', {}, kind === 'video' ? 'Generating video…' : 'Generating…'));
  } else {
    btn.appendChild(el('span', { class: 'grok-gen-ic', html: ICON.wand }));
    btn.appendChild(el('span', {}, label));
  }
  return btn;
}

                                                                                   
                                                                                     
                                                                              
function runGrokGenerate(kind, args) {
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  state.grokBusy = true;
  state.grokError = null;
  state.grokResults = [];
  renderGrokPanelBody();
  const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const timeoutMs = kind === 'video' ? 300000 : 90000;
  const p = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const r = state._grokReq.get(id);
      if (r && r._wait) clearTimeout(r._wait);                                    
      state._grokReq.delete(id);
      reject(new Error('Timed out waiting for the desktop. Try again.'));
    }, timeoutMs);
    state._grokReq.set(id, { resolve, reject, timer });
    if (relay.send('grok.generate', { id, kind, args }) === null) {
      clearTimeout(timer);
      state._grokReq.delete(id);
      reject(new Error('Reconnecting. Try again.'));
    }
  });
  p.then((items) => {
    if (!state.grokOpen) return;                                               
    const prompt = args.prompt || args.text || '';
    const out = (items || []).filter((it) => it && it.dataUrl).map((it) => ({ ...it, prompt }));
    state.grokBusy = false;
    state.grokResults = out;
    state.grokError = out.length ? null : 'No media came back. Try again.';
    for (const it of out) addToGrokGallery(it);
    renderGrokPanelBody();
  }).catch((err) => {
    if (!state.grokOpen) return;
    state.grokBusy = false;
    state.grokError = (err && err.message) || 'Generation failed.';
    renderGrokPanelBody();
  });
}

                                                                                    
                  
function grokResultNode(r) {
  const kind = r.kind || '';
  const src = r.dataUrl || '';
  const mime = String(r.mime || '').toLowerCase();
  const isVid = kind === 'video' || mime.startsWith('video/') || /^data:video\//.test(src);
  const isAud = kind === 'voice' || kind === 'audio' || mime.startsWith('audio/') || /^data:audio\//.test(src);
  if (isVid && src) return el('video', { class: 'grok-result-media', src, controls: true, playsinline: true, preload: 'metadata', 'aria-label': 'Generated video' });
  if (isAud && src) return el('audio', { class: 'grok-result-audio', src, controls: true, preload: 'metadata', 'aria-label': 'Generated audio' });
  if (src) return el('img', { class: 'grok-result-media', src, alt: r.name || 'image',
    onclick: () => { haptic(); openLightbox(src, r.name || 'image'); } });
  return el('div', { class: 'grok-err' }, 'Could not display the result.');
}

                                                                                 
                                            
function grokGalleryTile(item) {
  const src = item.dataUrl || '';
  const kind = item.kind || '';
  if (kind === 'video') {
    return el('div', { class: 'grok-gtile vid', onclick: () => { haptic(); openLightbox(src, item.prompt || 'video'); },
      title: item.prompt || '' }, el('span', { class: 'grok-gtile-badge', html: ICON.film }));
  }
  if (kind === 'voice' || kind === 'audio') {
    const tile = el('div', { class: 'grok-gtile aud' }, el('span', { class: 'grok-gtile-badge', html: ICON.mic }));
    tile.addEventListener('click', () => {
      haptic();
      const a = new Audio(src); a.play().catch(() => {});
    });
    return tile;
  }
  return el('img', { class: 'grok-gtile', src, alt: item.prompt || 'image', loading: 'lazy',
    onclick: () => { haptic(); openLightbox(src, item.prompt || 'image'); } });
}

                                                                                      
                                                                                 
                                                                                  
                                                                                  
let browserImg = null, browserWaitEl = null;

function showBrowserView() {
  if (!state.openId) return;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  state.screen = 'browser';
  state.browserControl = false;                                                
  state.browserOn = false;
  state.browserFull = null;
  state.browserFullError = null;
  state.browserTabs = state.browserTabs || [];
  state.browserTabsLoading = true;
  renderBrowser();
  requestFullPage();                                               
  requestBrowserTabs();                                                   
}

                                                                                      
                                                                           
function requestBrowserTabs() {
  if (!state.openId || state.desktop !== 'online') { state.browserTabsLoading = false; return; }
  state.browserTabsLoading = true;
  const reqId = relay.send('browser.tabs', { sessionId: state.openId }, true);
  if (reqId === null) state.browserTabsLoading = false;
}
function activateBrowserTab(tabId) {
  if (!state.openId || tabId == null) return;
  haptic();
                                                                            
  if (Array.isArray(state.browserTabs)) {
    state.browserTabs = state.browserTabs.map((t) => ({ ...t, active: t.id === tabId }));
    renderBrowserTabs();
  }
  relay.send('browser.tab.activate', { sessionId: state.openId, tabId });
                                                                          
  if (!state.browserControl) { clearTimeout(state._tabSnapTimer); state._tabSnapTimer = setTimeout(() => { if (state.screen === 'browser' && !state.browserControl) requestFullPage(); }, 260); }
}

                                                                      
function requestFullPage() {
  if (!state.openId) return;
  if (state.desktop !== 'online') { showToast('error', 'Desktop offline', 'Connect your PC first.'); return; }
  state.browserFullLoading = true;
  state.browserFullError = null;
  clearTimeout(state._browserFullTimer);
  const reqId = relay.send('browser.fullpage', { sessionId: state.openId }, true);
  if (reqId === null) {
    state._browserFullReq = null;
    state.browserFullLoading = false;
    state.browserFullError = 'Reconnecting. Try again.';
    reconnectingToast();
    renderBrowser();
    return;
  }
  state._browserFullReq = reqId;
  state._browserFullTimer = setTimeout(() => {
    if (state._browserFullReq !== reqId) return;
    state._browserFullReq = null;
    state.browserFullLoading = false;
    state.browserFullError = 'Timed out waiting for the desktop. Try again.';
    renderBrowser();
  }, 20000);
  renderBrowser();
}

                                                            
function setBrowserControl(on) {
  if (state.browserControl === on) return;
  state.browserControl = on;
  haptic();
  if (on) {
                                                                            
    state.browserOn = true;
    relay.send('browser.view', { sessionId: state.openId, on: true });
  } else {
                                                                      
    if (state.browserOn) relay.send('browser.view', { sessionId: state.openId, on: false });
    state.browserOn = false;
    browserImg = null; browserWaitEl = null;
    renderBrowser();
    requestFullPage();
    return;
  }
  renderBrowser();
}

function leaveBrowserView() {
  if (state.browserOn && state.openId) relay.send('browser.view', { sessionId: state.openId, on: false });
  state.browserOn = false;
  state.browserControl = false;
  state.browserFull = null;
  browserImg = null; browserWaitEl = null;
  renderChat();
}

                                                                                      
                                                                                       
                                                                                         
function browserTabsBarNode() {
  const bar = el('div', { class: 'browser-tabs', id: 'browser-tabs' });
  fillBrowserTabs(bar);
  return bar;
}
function renderBrowserTabs() {
  const bar = $('#browser-tabs');
  if (bar) fillBrowserTabs(bar);
}
function fillBrowserTabs(bar) {
  const tabs = Array.isArray(state.browserTabs) ? state.browserTabs : [];
  bar.innerHTML = '';
  if (!tabs.length) {
    if (state.browserTabsLoading) {
      bar.classList.add('loading');
      bar.appendChild(el('div', { class: 'browser-tab skeleton' }));
      bar.appendChild(el('div', { class: 'browser-tab skeleton' }));
    } else {
      bar.classList.remove('loading');
      bar.classList.add('empty');
    }
    return;
  }
  bar.classList.remove('loading', 'empty');
  for (const t of tabs) {
    const active = !!t.active;
    const chip = el('button', { class: 'browser-tab' + (active ? ' active' : ''),
      title: t.url || t.title || '', 'aria-current': active ? 'true' : null,
      onclick: () => { if (!active) activateBrowserTab(t.id); } });
    if (t.faviconUrl) {
      const fav = el('img', { class: 'browser-tab-fav', src: t.faviconUrl, alt: '', loading: 'lazy' });
                                                                                  
      fav.addEventListener('error', () => { try { fav.replaceWith(tabMonogram(t)); } catch { fav.remove(); } });
      chip.appendChild(fav);
    } else {
      chip.appendChild(tabMonogram(t));
    }
    chip.appendChild(el('span', { class: 'browser-tab-title' }, t.title || hostOf(t.url) || 'Tab'));
    bar.appendChild(chip);
  }
}
                                                
function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch (_) { return ''; }
}
                                                                                
                                                  
function tabMonogram(t) {
  const label = (hostOf(t && t.url) || (t && t.title) || '').trim();
  const ch = label ? label[0].toUpperCase() : '•';
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return el('span', { class: 'browser-tab-fav mono', 'aria-hidden': 'true', style: '--fav-h:' + (h % 360) }, ch);
}

function renderBrowser() {
  const control = state.browserControl;
  const modePill = el('button', { class: 'browser-mode' + (control ? ' control' : ''),
    onclick: () => setBrowserControl(!control) },
    el('span', { class: 'bm-dot' }),
    el('span', {}, control ? 'Controlling' : 'Viewing'));

  const header = el('div', { class: 'hdr' },
    el('div', { class: 'hdr-row' },
      el('button', { class: 'hdr-btn icon', onclick: () => { haptic(); leaveBrowserView(); }, html: ICON.back, 'aria-label': 'Back' }),
      el('div', { class: 'hdr-title' }, 'Desktop browser'),
      el('div', { class: 'hdr-actions' },
        modePill,
        connPillNode(),
      ),
    ),
    browserTabsBarNode());

  const stage = control ? controlStageNode() : fullPageStageNode();

  state.screen = 'browser';
  if (control) {
                                                                        
    const keyIn = el('input', { class: 'browser-key', placeholder: 'Type to send keys', autocapitalize: 'off', autocomplete: 'off', autocorrect: 'off', enterkeyhint: 'send' });
    keyIn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = keyIn.value;
      if (v) { relay.send('browser.input', { sessionId: state.openId, kind: 'key', key: v }); keyIn.value = ''; haptic(); }
    });
    const enterBtn = el('button', { class: 'browser-enter', onclick: () => { relay.send('browser.input', { sessionId: state.openId, kind: 'key', key: 'Enter' }); haptic(); } }, 'Enter');
    const bar = el('div', { class: 'browser-bar' },
      el('div', { class: 'browser-field' }, keyIn), enterBtn);
    mount([header, stage, bar], true);
  } else {
                                                                           
    const refresh = el('button', { class: 'browser-refresh', onclick: () => { haptic(); requestFullPage(); } },
      el('span', { html: ICON.refresh }), 'Refresh');
    const bar = el('div', { class: 'browser-bar view' },
      el('span', { class: 'browser-view-hint' }, 'Viewing - not controlling. Scroll and pinch to read.'),
      refresh);
    mount([header, stage, bar], true);
  }
}

                                           
function fullPageStageNode() {
  const stage = el('div', { class: 'fp-stage' });
                                    
  if (state.browserFullError) {
    stage.appendChild(el('div', { class: 'fp-msg' },
      el('div', { class: 'fp-msg-ic' }, '!'),
      el('div', { class: 'fp-msg-t' }, 'Could not capture the page'),
      el('div', { class: 'fp-msg-s' }, state.browserFullError),
      el('button', { class: 'fp-retry', onclick: () => { haptic(); requestFullPage(); } }, 'Try again')));
    return stage;
  }
  if (!state.browserFull) {
    stage.appendChild(el('div', { class: 'fp-msg' },
      el('div', { class: 'spin', style: 'width:22px;height:22px;margin:0 auto' }),
      el('div', { class: 'fp-msg-s', style: 'margin-top:14px' }, 'Capturing the full page...')));
    return stage;
  }
                                                                                 
                                                                                 
  const scroller = el('div', { class: 'fp-scroll' });
  const img = el('img', { class: 'fp-img', src: state.browserFull.dataUrl, alt: 'Full page' });
  scroller.appendChild(img);
  attachFullPageZoom(scroller, img);
  stage.appendChild(scroller);
  if (state.browserFullLoading) stage.appendChild(el('div', { class: 'fp-reload' }, el('div', { class: 'spin', style: 'width:16px;height:16px' })));
  return stage;
}

                                                                                
                                                                             
                                                                                  
                                                        
function attachFullPageZoom(scroller, img) {
  let scale = 1, tx = 0, ty = 0;                                                          
  const MIN = 1, MAX = 4;
  let pinching = false, startDist = 0, startScale = 1, pivotX = 0, pivotY = 0, pivotImgX = 0, pivotImgY = 0;
  let panning = false, panSX = 0, panSY = 0, panTX = 0, panTY = 0;
  let lastTap = 0;

  const apply = () => {
    img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
    scroller.classList.toggle('zoomed', scale > 1.01);
  };
  const clampPan = () => {
                                                                                
    const w = img.clientWidth || scroller.clientWidth;
    const extraX = (w * scale - scroller.clientWidth) / 2;
    const maxX = Math.max(0, extraX);
    tx = Math.min(maxX, Math.max(-maxX, tx));
                                                                                
    const h = img.clientHeight || 0;
    const extraY = Math.max(0, (h * scale - h) / 2);
    ty = Math.min(extraY, Math.max(-extraY, ty));
  };
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  scroller.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      pinching = true; panning = false;
      startDist = dist(e.touches); startScale = scale;
      const r = scroller.getBoundingClientRect();
      pivotX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
      pivotY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      pivotImgX = (pivotX - r.width / 2 - tx) / scale;
      pivotImgY = (pivotY - r.height / 2 - ty) / scale;
    } else if (e.touches.length === 1 && scale > 1.01) {
                                                                                  
                                                                                 
      panning = true;
      panSX = e.touches[0].clientX; panSY = e.touches[0].clientY; panTX = tx; panTY = ty;
    }
  }, { passive: true });

  scroller.addEventListener('touchmove', (e) => {
    if (pinching && e.touches.length === 2) {
      if (e.cancelable) e.preventDefault();
      const d = dist(e.touches);
      scale = Math.min(MAX, Math.max(MIN, startScale * (d / (startDist || 1))));
      const r = scroller.getBoundingClientRect();
                                               
      tx = pivotX - r.width / 2 - pivotImgX * scale;
      ty = pivotY - r.height / 2 - pivotImgY * scale;
      clampPan(); apply();
    } else if (panning && e.touches.length === 1) {
      const dx = e.touches[0].clientX - panSX;
      const dy = e.touches[0].clientY - panSY;
                                                                                
                                                                 
      if (Math.abs(dx) > Math.abs(dy)) {
        if (e.cancelable) e.preventDefault();
        tx = panTX + dx; ty = panTY; clampPan(); apply();
      } else {
        panning = false;                                       
      }
    }
  }, { passive: false });

  scroller.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
      pinching = false; panning = false;
      if (scale < 1.02) { scale = 1; tx = 0; ty = 0; apply(); }
    }
                                                                          
    if (e.changedTouches && e.changedTouches.length === 1 && !pinching) {
      const now = Date.now();
      if (now - lastTap < 300) {
        const r = scroller.getBoundingClientRect();
        const cx = e.changedTouches[0].clientX - r.left;
        const cy = e.changedTouches[0].clientY - r.top;
        if (scale > 1.01) { scale = 1; tx = 0; ty = 0; }
        else {
          scale = 2.4;
          const imgX = (cx - r.width / 2) / 1;
          const imgY = (cy - r.height / 2) / 1;
          tx = -imgX * (scale - 1);
          ty = -imgY * (scale - 1);
          clampPan();
        }
        apply(); haptic();
        lastTap = 0;
      } else { lastTap = now; }
    }
  }, { passive: true });

  apply();
}

                                                   
function controlStageNode() {
  browserImg = el('img', { class: 'browser-img', alt: 'Desktop browser' });
  browserWaitEl = el('div', { class: 'browser-wait' },
    el('div', { class: 'spin', style: 'width:20px;height:20px' }),
    el('div', {}, 'Waiting for desktop frames...'));
  const stage = el('div', { class: 'browser-stage' }, browserImg, browserWaitEl);
  attachBrowserInput(stage);
  return stage;
}

function sendBrowserClick(clientX, clientY) {
  if (!browserImg || !browserImg.naturalWidth) return;
  const r = browserImg.getBoundingClientRect();
  if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return;
  const frame = state.browserFrameMeta || {};
  const encodedW = frame.width || browserImg.naturalWidth;
  const encodedH = frame.height || browserImg.naturalHeight;
  const sourceW = frame.sourceWidth || encodedW;
  const sourceH = frame.sourceHeight || encodedH;
  const imgX = (clientX - r.left) * (encodedW / r.width);
  const imgY = (clientY - r.top) * (encodedH / r.height);
  const x = Math.round(imgX * (sourceW / encodedW));
  const y = Math.round(imgY * (sourceH / encodedH));
  relay.send('browser.input', { sessionId: state.openId, kind: 'click', x, y });
  haptic();
}

function attachBrowserInput(stage) {
  let sx = 0, sy = 0, ly = 0, moved = false;
  stage.addEventListener('touchstart', (e) => {
    const t = e.touches[0]; sx = t.clientX; sy = t.clientY; ly = t.clientY; moved = false;
  }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    const t = e.touches[0];
    if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) moved = true;
    const dy = ly - t.clientY;
    if (Math.abs(dy) >= 2) { relay.send('browser.input', { sessionId: state.openId, kind: 'scroll', dy: Math.round(dy) }); ly = t.clientY; }
  }, { passive: true });
  stage.addEventListener('touchend', () => { if (!moved) sendBrowserClick(sx, sy); }, { passive: true });
                                                 
  if (!('ontouchstart' in window)) {
    stage.addEventListener('click', (e) => sendBrowserClick(e.clientX, e.clientY));
    stage.addEventListener('wheel', (e) => relay.send('browser.input', { sessionId: state.openId, kind: 'scroll', dy: Math.round(e.deltaY) }), { passive: true });
  }
}

                                                                                 
function connPillNode() {
  const cls = relay.status === 'online' && state.desktop === 'online' ? 'online'
    : relay.status === 'connecting' ? 'connecting' : '';
  const label = relay.status === 'online'
    ? (state.desktop === 'online' ? 'Live' : 'No desktop')
    : relay.status === 'connecting' ? 'Connecting' : 'Offline';
  return el('div', { class: 'conn-pill ' + cls, id: 'conn-pill' }, el('span', { class: 'dot' }), label);
}
function updateConnPill() {
  const old = $('#conn-pill');
  if (old && old.parentNode) old.parentNode.replaceChild(connPillNode(), old);
}

function ensureToastWrap() {
  if (!$('.toast-wrap')) root.appendChild(el('div', { class: 'toast-wrap' }));
}
function showToast(tone, title, body) {
  ensureToastWrap();
  const wrap = $('.toast-wrap');
  const t = el('div', { class: 'toast ' + (tone || '') },
    title ? el('div', { class: 'tt' }, title) : null,
    body ? el('div', { class: 'tb' }, body) : null);
  wrap.appendChild(t);
  haptic();
  setTimeout(() => { t.style.transition = 'opacity .3s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(-12px)'; setTimeout(() => t.remove(), 320); }, 3400);
}

                                                                                          
                                                                                       
                                                                                     
                                                                                      
                                                                                      
                                                                                    
                                                                                 
                          
const APP_ERROR_LABELS = {
  rate_limit: 'Rate limit',
  usage_cap: 'Usage cap',
  provider_error: 'Provider error',
  auth: 'Auth needed',
};
function appErrorLabel(code) {
  const c = String(code || '').trim();
  return APP_ERROR_LABELS[c] || (c ? c.replace(/[_-]+/g, ' ') : 'App error');
}
let _appErrSeq = 0;
const _appErrRecent = [];                                                                               
function applyAppError(f) {
  if (!f || typeof f !== 'object') return;
  const level = f.level === 'error' ? 'error' : 'warn';
  const code = typeof f.code === 'string' && f.code.trim() ? f.code.trim() : 'app_error';
  const rawMsg = typeof f.message === 'string' ? f.message.trim() : '';
  const message = (rawMsg || 'The desktop app reported a problem.').slice(0, 400);
  const sessionId = f.sessionId != null ? String(f.sessionId) : null;
  const ts = Number(f.ts) || Date.now();
                                                                                    
  const key = code + '|' + (sessionId || '') + '|' + message;
  const now = Date.now();
  while (_appErrRecent.length && now - _appErrRecent[0].ts > 15000) _appErrRecent.shift();
  if (_appErrRecent.some((r) => r.key === key)) return;
  _appErrRecent.push({ key, ts: now });

  const err = { id: 'apperr' + (++_appErrSeq) + '-' + now, level, code, message, sessionId, ts };
  showAppErrorBanner(err);
                                                                                    
  if (sessionId && state.screen === 'chat' && sessionId === state.openId) {
    appendMessage({ id: err.id, role: 'app-error', level, code, content: message, ts, _closed: true });
    cacheOpenMessages();
    renderThreadIncremental();
  }
  haptic();
}
function ensureAppErrorWrap() {
  let w = $('.app-error-wrap');
  if (!w) { w = el('div', { class: 'app-error-wrap' }); root.appendChild(w); }
  return w;
}
function showAppErrorBanner(err) {
  const wrap = ensureAppErrorWrap();
                                                                    
  while (wrap.children.length >= 3) wrap.removeChild(wrap.firstChild);
  const sess = err.sessionId ? (state.sessions || []).find((s) => s && s.id === err.sessionId) : null;
  const sub = sess && (sess.title || sess.name) ? String(sess.title || sess.name).slice(0, 60) : '';
  const banner = el('div', { class: 'app-error-banner lvl-' + err.level, role: 'alert' },
    el('div', { class: 'aeb-main' },
      el('span', { class: 'aeb-code' }, appErrorLabel(err.code)),
      el('div', { class: 'aeb-msg' }, err.message),
      sub ? el('div', { class: 'aeb-sub' }, sub) : null),
    el('button', { class: 'aeb-x', 'aria-label': 'Dismiss', onclick: () => { haptic(); dismissAppErrorBanner(banner); } }, '\u00d7'));
  wrap.appendChild(banner);
                                                                        
  if (err.level === 'warn') setTimeout(() => dismissAppErrorBanner(banner), 8000);
}
function dismissAppErrorBanner(banner) {
  if (!banner || !banner.parentNode) return;
  banner.classList.add('leaving');
  setTimeout(() => banner.remove(), 320);
}

                                                                            
function baseName(p) {
  if (!p) return '';
  const parts = String(p).split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || p;
}
function joinPath(dir, name) {
  if (!dir) return name;
  const sep = String(dir).indexOf('\\') >= 0 ? '\\' : '/';
  return String(dir).replace(/[\\/]+$/, '') + sep + name;
}
function crumbs(path) {
  if (!path) return [];
  const sep = String(path).indexOf('\\') >= 0 ? '\\' : '/';
  const leadSlash = /^[\\/]/.test(path);
  const parts = String(path).split(/[\\/]/).filter(Boolean);
  const out = [];
  let acc = '';
  for (let i = 0; i < parts.length; i++) {
    if (i === 0) {
                                                                                
                                                                              
                                                                                
      acc = /^[A-Za-z]:$/.test(parts[0]) ? parts[0] + sep : (leadSlash ? sep + parts[0] : parts[0]);
    } else {
      acc = acc.replace(/[\\/]+$/, '') + sep + parts[i];
    }
    out.push({ name: parts[i], path: acc });
  }
  return out;
}
function fmtSize(n) {
  if (n == null) return '';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}
function shortModel(m) {
  if (!m) return '';
  const known = (state.models || []).find((x) => x.id === m);
  if (known && known.label) return known.label;
                                                                                   
                                                                                  
  return String(m)
    .replace('gpt-5.6-sol', 'GPT-5.6 Sol').replace('gpt-5.6-terra', 'GPT-5.6 Terra').replace('gpt-5.6-luna', 'GPT-5.6 Luna')
    .replace('gpt-5.5', 'GPT-5.5').replace('gpt-5.1-codex', 'Codex 5.1')
    .replace('claude-', '').replace('-latest', '')
    .replace('fable-5', 'Fable 5')
    .replace('opus-5', 'Opus 5').replace('opus-4-8', 'Opus 4.8').replace('sonnet-5', 'Sonnet 5').replace('sonnet-4-6', 'Sonnet 4.6').replace('sonnet-4-5', 'Sonnet 4.5')
    .replace('haiku-4-5', 'Haiku 4.5');
}

                                                                            
                                                                               
                                                                         
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
                                                                                  
                                                        
    try { relay.stopPing(); } catch {}
  } else {
    relay.resync();
    try { if (relay.ws && relay.ws.readyState === 1) relay.startPing(); } catch {}
  }
});
window.addEventListener('pageshow', (e) => {
                                                                     
  if (e && e.persisted) {
    try {
      if (relay.ws) { try { relay.ws.close(); } catch {} relay.ws = null; }
    } catch {}
    relay.backoff = 1000;
  }
  relay.resync();
});
window.addEventListener('focus', () => relay.resync());
window.addEventListener('online', () => {
  relay.backoff = 1000;
  relay.resync();
});
window.addEventListener('offline', () => {
                                                                             
  try {
    relay.stopPing();
    clearTimeout(relay._rt);
    if (relay.ws) { try { relay.ws.close(); } catch {} relay.ws = null; }
    relay.setStatus('offline');
  } catch {}
});
                                                                                    
document.addEventListener('freeze', () => { try { relay.stopPing(); } catch {} });
document.addEventListener('resume', () => { relay.resync(); });

                                                                              
                                                                                
                                                                             
                                                                                
window.__apexBusy = function () {
  try {
    if (state._sessionCreate) return true;
    if (state.pendingAtts && state.pendingAtts.length) return true;
    if (state.queue && state.queue.length) return true;
    if (state.ask) return true;
    if (state.grokBusy || (state._grokReq && state._grokReq.size)) return true;
    if (state.browserFullLoading || state._browserFullReq) return true;
    if (state.update && (state.update.applying || state.update.state === 'updating')) return true;
    const ci = document.querySelector('.comp-input');
    if (ci && ci.value && ci.value.trim()) return true;
  } catch {}
  return false;
};

                                                                            
                                                                       
                                                                                 
                                                                          
                                                                                 
   
const MOCK = (() => { try { return new URLSearchParams(location.search).get('mock') === '1'; } catch { return false; } })();

function mockInit() {
  state.session = { access_token: 'mock', user: { email: 'you@example.com' } };
  state.desktop = 'online';
  state.deviceName = "Workstation";
  state.appVersion = '2.1.0';
  relay.status = 'online';
                                                                             
                                                                               
  relay.connect = () => {}; relay.resync = () => {}; relay.close = () => {};
                                                                                     
                                                                               
  relay.send = (type, payload, wantReply) => {
    const rid = wantReply ? ('mock-' + Math.random().toString(36).slice(2, 8)) : undefined;
    setTimeout(() => mockReplyFor(type, payload, rid), 240);
    return rid || undefined;
  };
                                                                                 
                                                            
  state.models = state.models.concat([
    { id: 'kimi-k3', label: 'Kimi K3', provider: 'kimi', contextWindow: 1000000 },
    { id: 'kimi-k2.7-code', label: 'Kimi K2.7 Code', provider: 'kimi', contextWindow: 256000 },
    { id: 'kimi-k2.6', label: 'Kimi K2.6', provider: 'kimi', contextWindow: 256000 },
  ]);
  const now = Date.now();
  state.sessions = [
    { id: 's_work', title: 'Polish the mobile portal UI', streaming: true, turnId: 'mock-turn-1', thinkingStartedAt: now - 35e3, updatedAt: now - 40e3, messageCount: 14, lastMessagePreview: 'Wiring the working / waiting / idle row states into renderChats…', model: 'claude-opus-5', effort: 'high', workspaceDir: 'C:/Users/you/projects/apex', contextUsed: 141000, contextWindow: 1000000,
                                                                                
                                                                           
      workersActive: 2, workers: [
        { id: 'w_css', title: 'Styles lane - row states', model: 'claude-fable-5', mode: 'high', phase: 'running', startedAt: now - 95e3 },
        { id: 'w_js', title: 'renderChats wiring', model: 'gpt-5.6-sol', mode: 'xhigh', phase: 'running', startedAt: now - 60e3 },
      ] },
    { id: 's_new', title: 'ELXR daemon arming', streaming: false, updatedAt: now - 70e3, messageCount: 9, lastMessagePreview: 'Done - the governor is armed and the first tick is queued for 9pm.', model: 'claude-opus-5', unread: true, contextUsed: 735000, contextWindow: 1000000 },
    { id: 's_recon', title: 'Vendor API integration recon', streaming: false, updatedAt: now - 3 * 3600e3, messageCount: 42, lastMessagePreview: 'Here are the three objectives and the prompt-injection surface…', model: 'gpt-5.1-codex', effort: 'high', workspaceDir: 'C:/Users/you/projects/vendor-api', contextUsed: 242000, contextWindow: 258400 },
    { id: 's_done', title: 'Fix update-apply ENOENT', streaming: false, updatedAt: now - 26 * 3600e3, messageCount: 7, lastMessagePreview: 'Shipped v2.0.9 to the prod update channel; rollback verified.', model: 'claude-opus-4-8', contextUsed: 38000, contextWindow: 1000000 },
    { id: 's_files', title: 'Repo cleanup + hygiene', streaming: false, updatedAt: now - 3 * 86400e3, messageCount: 18, lastMessagePreview: 'Archived the historical roadmaps; the repo root is clean.', model: 'claude-haiku-4-5', contextUsed: 96000, contextWindow: 200000 },
  ];
                                                                  
  state.usageWindows = [
    { key: 'unified-5h', label: '5-hour', provider: 'openai', model: 'GPT/Codex pool', usedPct: 0.41, resetAt: now + 2 * 3600e3 + 5 * 60e3, status: 'allowed' },
    { key: 'unified-7d', label: 'Weekly', provider: 'openai', model: 'GPT/Codex pool', usedPct: 0.78, resetAt: now + 4 * 86400e3, status: 'allowed' },
  ];
  state.usageAccounts = [
    {
      id: 'claude-primary', email: 'primary@example.com', provider: 'claude', active: true,
      freshness: 'fresh', fetchedAt: now - 30e3,
      windows: [
        { key: 'unified-5h', label: '5-hour', usedPct: 0.33, resetAt: now + 90 * 60e3, status: 'allowed' },
        { key: 'unified-7d', label: 'Weekly', usedPct: 0.62, resetAt: now + 3 * 86400e3, status: 'allowed' },
      ],
    },
    {
      id: 'claude-secondary', email: 'secondary@example.com', provider: 'claude', active: false,
      freshness: 'stale', fetchedAt: now - 8 * 60e3, windows: [], error: 'retry-later',
    },
  ];
                                                                                   
                                                                                    
  state.accountsSupported = true;
  state.accounts = [
    { id: 'claude-primary', email: 'primary@example.com', plan: 'Max', active: true },
    { id: 'claude-secondary', email: 'secondary@example.com', plan: 'Max', active: false },
  ];
  state.providers = [
    { id: 'claude', label: 'Claude', signedIn: true, mode: 'oauth', activeEmail: 'primary@example.com', accounts: state.accounts },
    { id: 'openai', label: 'ChatGPT', signedIn: true, mode: 'oauth', activeEmail: 'you@example.com', accounts: [] },
    { id: 'xai', label: 'Grok', signedIn: false, accounts: [] },
    { id: 'kimi', label: 'Kimi', signedIn: false, accounts: [] },
  ];
                                                                              
  _seen = {}; for (const s of state.sessions) _seen[s.id] = s.id === 's_new' ? 0 : (s.updatedAt || 0); _seenInit = true; saveSeen();
  window.__apex = {
    state, relay,
    chats: () => { state.openId = null; state.screen = 'chats'; renderChats(); },
    chat: (id) => mockOpenChat(id || 's_work'),
                                                                
    blank: () => { mockOpenChat('s_done'); replaceMessages([]); state.streaming = false; state.activeTurnId = null; state._histLoading = false; renderThread(); setComposerStreaming(false); },
    files: () => mockFiles(),
    browser: () => { state.openId = 's_work'; showBrowserView(); },
    sheetNew: () => openSheet(),
    sheetControls: () => { state.openId = 's_work'; state.openModel = 'claude-opus-5'; state.openEffort = 'high'; openControlsSheet(); },
    sessionMenu: (i) => openSessionSheet(state.sessions[i || 1]),
    login: () => { state.screen = 'login'; renderLogin(); },
  };
  state.screen = 'chats';
  const previewView = new URLSearchParams(location.search).get('view');
  if (previewView === 'chat' || previewView === 'agents') {
    mockOpenChat('s_work');
    if (previewView === 'agents') setTimeout(openAgentsSheet, 0);
  } else {
    renderChats();
    if (previewView === 'usage') setTimeout(openUsageWindowsSheet, 0);
    if (previewView === 'accounts') setTimeout(openAccountsSheet, 0);
  }
}

                                                                                    
                                                                          
let _mockAccess = null;
function mockAccessData() {
  if (_mockAccess) return _mockAccess;
  _mockAccess = {
    skills: { note: 'Enabled skills are managed on your PC (view only here).', items: [
      { id: 'ui-design', name: 'ui-design', enabled: true, available: true, viewOnly: false, detail: 'Auto' },
      { id: 'root-cause-debug', name: 'root-cause-debug', enabled: true, available: true, viewOnly: true, detail: 'Auto' },
      { id: 'session-orient', name: 'session-orient', enabled: true, available: true, viewOnly: true, detail: 'Auto' },
    ] },
    connectors: { items: [
      { id: 'gmail', name: 'gmail', enabled: true, available: true, viewOnly: false, detail: '9 tools · running' },
      { id: 'grok-mcp', name: 'grok-mcp', enabled: true, available: true, viewOnly: false, detail: 'Media + X search' },
      { id: 'codex', name: 'codex', enabled: false, available: true, viewOnly: false, detail: 'On-demand' },
      { id: 'postgres', name: 'postgres', enabled: false, available: false, viewOnly: false, detail: 'Not configured' },
    ] },
    tools: { note: 'Tool gating is set per-session on your PC.', items: [
      { id: 'browser', name: 'Browser', enabled: true, available: true, viewOnly: true, detail: 'Full access' },
      { id: 'shell', name: 'Shell / exec', enabled: true, available: true, viewOnly: true, detail: 'Sandbox preferred' },
      { id: 'files', name: 'File edits', enabled: true, available: true, viewOnly: true },
    ] },
  };
  return _mockAccess;
}
function mockReplyFor(type, payload, rid) {
  if (type === 'browser.tabs') {
    relay.dispatch({ t: 'browser.tabs.result', id: rid, tabs: [
      { id: 1, title: 'GitHub - apex', url: 'https://github.com/nahldi/apex', active: true },
      { id: 2, title: 'localhost:5173', url: 'http://localhost:5173', active: false },
      { id: 3, title: 'Anthropic Docs', url: 'https://docs.anthropic.com', active: false },
      { id: 4, title: 'X', url: 'https://x.com/home', active: false },
    ] });
  } else if (type === 'browser.fullpage') {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="760" height="1200"><rect width="760" height="1200" fill="#0f0d0b"/><rect x="0" y="0" width="760" height="60" fill="#1a1512"/><text x="30" y="38" fill="#e8ded4" font-family="sans-serif" font-size="20">Desktop browser preview</text><text x="30" y="120" fill="#a89e93" font-family="sans-serif" font-size="16">Mock full-page snapshot (?mock=1)</text></svg>';
    relay.dispatch({ t: 'browser.fullframe', id: rid, dataUrl: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg), width: 760, height: 1200 });
  } else if (type === 'session.access') {
    const d = mockAccessData();
    relay.dispatch({ t: 'session.access.result', id: rid, supported: true, sessionId: payload && payload.sessionId, skills: d.skills, connectors: d.connectors, tools: d.tools });
  } else if (type === 'session.access.set') {
    const d = mockAccessData();
    if (payload && payload.kind === 'connector' && d.connectors) {
      const it = d.connectors.items.find((x) => x.id === payload.itemId);
      if (it) it.enabled = !!payload.enabled;
    }
    relay.dispatch({ t: 'session.access.result', id: rid, supported: true, sessionId: payload && payload.sessionId, skills: d.skills, connectors: d.connectors, tools: d.tools });
  } else if (type === 'session.capability.set') {
                                                                             
    const d = mockAccessData();
    const groupKey = payload && payload.kind === 'skill' ? 'skills' : 'connectors';
    const grp = d[groupKey];
    const it = grp && grp.items.find((x) => x.id === (payload && payload.id));
    if (it) it.enabled = !!payload.on;
    relay.dispatch({ t: 'session.access.result', id: rid, supported: true, sessionId: payload && payload.sessionId, skills: d.skills, connectors: d.connectors, tools: d.tools });
  } else if (type === 'tool.detail') {
    const cid = payload && payload.callId;
    const masked = cid === 'c_bash';                                      
    relay.dispatch({ t: 'tool.detail.result', id: rid, callId: cid, name: masked ? 'bash' : 'read_file',
      input: masked
        ? 'export API_KEY=●●●●●●●●\nnpx tsc -b'
        : JSON.stringify({ path: 'mobile-portal/web/styles.css', offset: 2400, limit: 80 }, null, 2),
      result: masked
        ? 'exit_code: 0\n--- stdout ---\n(clean build, 0 errors)'
        : '.chat-cell { display:flex; gap:12px; }\n.chat-cell .ring { background: conic-gradient(var(--accent), transparent); }\n…',
      masked, truncated: cid === 'c_grep' });
  } else if (type === 'message.stopAfterTool') {
    relay.dispatch({ t: 'send.ack', id: rid, mode: 'stopAfterTool', sessionId: payload && payload.sessionId });
  } else if (type === 'session.open') {
                                                                              
                                                                                 
                                                                              
                                                                
    mockOpenChat((payload && payload.sessionId) || state.openId || 's_work');
  } else if (type === 'message.retry' || type === 'message.regenerate' || type === 'message.edit') {
                                                                                  
    console.log('[mock] would ' + type, payload);
  }
}

function mockOpenChat(id) {
  const meta = state.sessions.find((s) => s.id === id) || state.sessions[0];
  state.openId = id;
  state.openModel = meta.model; state.openEffort = meta.effort || null; state.openFast = false; state.openFastMode = false;
  state.queue = []; state.agents = {}; state.agentOrder = []; state.planOpen = false;
  state.streaming = !!meta.streaming;
  state.activeTurnId = meta.streaming ? (meta.turnId || 'mock-turn-1') : null;
  state._histLoading = false;                                                            
                                                                                           
  if (Array.isArray(meta.workers)) reconcileWorkersRoster(id, meta.workers);
  state.todos = [
    { content: 'Map the design system + status states', status: 'completed' },
    { content: 'Add working / waiting / idle row states', status: 'in_progress' },
    { content: 'Polish across every screen', status: 'pending' },
    { content: 'Deploy + verify on device', status: 'pending' },
  ];
                                                                                 
                                                                                
  const a2 = 'Yes. I’ll give every chat row a live status:\n\n• Working - animated ring + shimmering “Working…” line\n• Waiting - a glowing “New reply” pill when a turn finished and you haven’t opened it\n• Idle - clean and quiet\n\nMapping the stylesheet now so the states share the accent system.';
  const a2s1 = a2.indexOf('\n\n') + 2;
  const a2s2 = a2.indexOf('\n\n', a2s1) + 2;
  const msgs = [
    { role: 'user', content: 'make the chats list show when something is actively working vs has a reply waiting for me - and make it look really cool', ts: Date.now() - 120e3 },
    { role: 'assistant',
      content: a2,
      thinking: 'The list already has a streaming shimmer and an unused unread dot. I can promote that into a real status model: working (streaming), new (unread & not open), idle. Add a conic-gradient avatar ring for working, a pulsing accent pill for new, and a soft card glow.',
      thinkingMs: 9200,
      toolCalls: [
        { name: 'read_file', summary: 'styles.css', done: true, seq: a2s1, callId: 'c_read' },
        { name: 'grep', summary: 'chatCell · renderChats', done: true, seq: a2s2, callId: 'c_grep' },
      ],
      usage: { context: 48200, in: 41000, out: 1800, cached: 39000, contextWindow: 1000000 },
      ts: Date.now() - 90e3 },
    { role: 'assistant',
      content: 'Verifying the change across the stack before I deploy.',
      toolCalls: [
        { name: 'edit_file', summary: 'styles.css', done: true, seq: 56, callId: 'c_edit' },
        { name: 'bash', summary: 'npx tsc -b', done: true, seq: 56, callId: 'c_bash' },
        { name: 'grep', summary: 'tool-run', done: true, seq: 56, callId: 'c_grep' },
      ],
      usage: { context: 141000, in: 2400, out: 1500, cached: 137000, contextWindow: 1000000 },
      ts: Date.now() - 60e3 },
    { role: 'assistant',
      content: [
        '## Status system shipped',
        '',
        "Here's the **plan** and why it reads *better* than the old `renderChats()` path.",
        '',
        '- Working - animated ring + shimmer',
        '- Waiting - a glowing **New reply** pill',
        '- Idle - clean and quiet',
        '',
        '### Steps',
        '1. Map the design tokens',
        '2. Wire the `chatCell` states',
        '3. Deploy + verify',
        '',
        '```js',
        'function statusOf(s) {',
        "  if (s.streaming) return 'working';",
        "  return s.unread ? 'waiting' : 'idle';",
        '}',
        '```',
        '',
        '> The ring uses a conic-gradient so it shares the accent system.',
        '',
        '| State | Color | Motion |',
        '| --- | --- | --- |',
        '| Working | accent | ring spin |',
        '| Waiting | clay | pulse |',
        '',
        'Full tokens in [the docs](https://example.com/docs).',
      ].join('\n'),
      usage: { context: 143000, in: 320, out: 210, cached: 137000, contextWindow: 1000000 },
      ts: Date.now() - 30e3 },
  ];
  if (meta.streaming) {
    msgs.push({ id: 'mock-live-assistant', role: 'assistant',
      content: 'Adding the status system to each row now - wiring the avatar ring and the “New reply” pill into',
      thinking: 'Checking the authoritative turn and reconnect state.',
      thinkingStartedAt: meta.thinkingStartedAt || (Date.now() - 35e3),
      toolCalls: [
        { name: 'edit_file', summary: 'styles.css', done: false, seq: null },
        { name: 'browser_wait_for', summary: 'visual stability', done: false, seq: null },
      ],
      ts: Date.now() });
  }
                                                                                 
                                                                            
  replaceMessages(msgs.map(normMsg));
  for (const m of state.messages) { if (m.role === 'assistant') m._closed = true; }
  if (meta.streaming && state.messages.length) state.messages[state.messages.length - 1]._closed = false;
                                                                                        
  try {
    if (!meta.streaming && new URLSearchParams(location.search).get('err') === '1') {
      for (let i = state.messages.length - 1; i >= 0; i--) {
        if (state.messages[i].role === 'assistant') { state.messages[i].error = 'Provider overloaded (mock)'; break; }
      }
    }
  } catch {}
  state.screen = 'chat';
  renderChat();
}

function mockFiles() {
  state.screen = 'files';
  state.filesPath = 'C:/Users/you/projects/apex';
  state.filesParent = 'C:/Users/you/projects';
  state.filesDrivesRoot = false;
  state.fileView = null;
  state.filesEntries = [
    { name: 'electron', kind: 'dir' }, { name: 'src', kind: 'dir' }, { name: 'mobile-portal', kind: 'dir' },
    { name: 'release', kind: 'dir' }, { name: 'CLAUDE.md', kind: 'file', size: 18400, mtime: Date.now() - 3600e3 },
    { name: 'package.json', kind: 'file', size: 4200, mtime: Date.now() - 7200e3 },
    { name: 'README.md', kind: 'file', size: 5200, mtime: Date.now() - 86400e3 },
  ];
  renderFiles();
}

        
if (MOCK) mockInit(); else boot();
