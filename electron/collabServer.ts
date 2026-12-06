import crypto from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import os from 'node:os';

export type CollabSignalEnvelope = {
  shareId: string;
  peerId: string;
  type: 'offer' | 'answer' | 'candidate' | 'leave';
  payload?: unknown;
};

export type CollabShareStatus = {
  running: boolean;
  shareId: string;
  sessionId: string;
  url: string;
  bindHost: string;
  port: number;
  peers: Array<{ peerId: string; connected: boolean; lastSeen: number }>;
};

type Share = {
  shareId: string;
  sessionId: string;
  token: string;
  createdAt: number;
  bindHost: string;
  port: number;
  peers: Map<string, PeerState>;
};

type PeerState = {
  connected: boolean;
  lastSeen: number;
  sse?: ServerResponse;
  pendingSignals?: Array<{ type: CollabSignalEnvelope['type']; payload?: unknown }>;
};

let server: Server | null = null;
let bindHost = '127.0.0.1';
let port = 0;
const shares = new Map<string, Share>();
let onSignal: ((signal: CollabSignalEnvelope) => void) | null = null;
let onPeerStatus: ((info: { shareId: string; peerId: string; connected: boolean }) => void) | null = null;

function token(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function normalizeBindHost(host?: string): string {
  return host === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function guestHtml(): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Apex Live Session</title>
<style>
body{margin:0;background:#111;color:#eee;font:13px system-ui,Segoe UI,sans-serif}
header{height:42px;border-bottom:1px solid #333;display:flex;align-items:center;padding:0 14px;font-weight:700}
main{padding:14px;max-width:920px;margin:0 auto}.msg{border:1px solid #333;border-radius:8px;padding:10px;margin:8px 0;background:#181818;white-space:pre-wrap}.role{font-size:11px;text-transform:uppercase;color:#aaa;margin-bottom:4px}
#state{color:#aaa;font-size:12px;margin-left:auto}
</style></head><body><header>Apex live session <span id="state">connecting</span></header><main id="log"></main>
<script>
const params=new URLSearchParams(location.search); const shareId=params.get('s'); const initialToken=params.get('t');
if(initialToken){sessionStorage.setItem('cab_collab_token_'+shareId, initialToken); history.replaceState(null,'',location.pathname+'?s='+encodeURIComponent(shareId));}
const auth=sessionStorage.getItem('cab_collab_token_'+shareId); const peerId=crypto.randomUUID(); const state=document.getElementById('state'); const log=document.getElementById('log');
let channel; function render(snapshot){ if(!snapshot||!snapshot.messages)return; log.innerHTML=''; for(const m of snapshot.messages){const d=document.createElement('div');d.className='msg';d.innerHTML='<div class="role"></div><div></div>';d.children[0].textContent=m.role;d.children[1].textContent=m.content||'';log.appendChild(d);} }
const pc=new RTCPeerConnection({iceServers:[]}); channel=pc.createDataChannel('cab-collab-session-v1'); channel.onopen=()=>state.textContent='live'; channel.onclose=()=>state.textContent='closed'; channel.onmessage=(ev)=>{try{const msg=JSON.parse(ev.data); if(msg.type==='snapshot')render(msg.session);}catch{}};
pc.onicecandidate=(ev)=>{if(ev.candidate)signal('candidate',ev.candidate);};
function signal(type,payload){return fetch('/collab/api/signal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({shareId,peerId,token:auth,type,payload})});}
const es=new EventSource('/collab/api/events/'+encodeURIComponent(shareId)+'/'+encodeURIComponent(peerId)+'?token='+encodeURIComponent(auth));
let sseReady; const sseReadyPromise=new Promise((resolve)=>{sseReady=resolve;});
es.onmessage=async(ev)=>{const msg=JSON.parse(ev.data); if(msg.type==='hello')sseReady(); if(msg.type==='answer')await pc.setRemoteDescription(msg.payload); if(msg.type==='candidate'&&msg.payload)await pc.addIceCandidate(msg.payload); if(msg.type==='stop'){state.textContent='stopped';es.close();pc.close();}};
(async()=>{await sseReadyPromise; const offer=await pc.createOffer(); await pc.setLocalDescription(offer); await signal('offer',offer);})();
</script></body></html>`;
}

async function readBody(req: IncomingMessage, limit = 64_000): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += b.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(b);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

function publicHost(host: string): string {
  if (host !== '0.0.0.0') return host;
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    for (const n of entries || []) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return '127.0.0.1';
}

function statusOf(share: Share): CollabShareStatus {
  return {
    running: true,
    shareId: share.shareId,
    sessionId: share.sessionId,
    bindHost: share.bindHost,
    port: share.port,
    url: `http://${publicHost(share.bindHost)}:${share.port}/collab/?s=${encodeURIComponent(share.shareId)}&t=${encodeURIComponent(share.token)}`,
    peers: [...share.peers.entries()].map(([peerId, p]) => ({ peerId, connected: p.connected, lastSeen: p.lastSeen })),
  };
}

function validate(shareId: string, supplied: string | null): Share | null {
  const share = shares.get(shareId);
  if (!share || !supplied || supplied !== share.token) return null;
  return share;
}

function sendPeerEvent(peer: PeerState, type: CollabSignalEnvelope['type'] | 'stop', payload?: unknown): boolean {
  if (!peer.sse) return false;
  peer.sse.write(`data: ${JSON.stringify({ type, payload })}\n\n`);
  return true;
}

function flushPendingSignals(peer: PeerState) {
  if (!peer.sse || !peer.pendingSignals?.length) return;
  const queued = peer.pendingSignals.splice(0);
  for (const signal of queued) sendPeerEvent(peer, signal.type, signal.payload);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  if (req.method === 'GET' && url.pathname === '/collab/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(guestHtml());
    return;
  }
  const eventMatch = url.pathname.match(/^\/collab\/api\/events\/([^/]+)\/([^/]+)$/);
  if (req.method === 'GET' && eventMatch) {
    const share = validate(decodeURIComponent(eventMatch[1]), url.searchParams.get('token'));
    if (!share) return json(res, 403, { error: 'invalid share token' });
    const peerId = decodeURIComponent(eventMatch[2]);
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    const peer: PeerState = { ...(share.peers.get(peerId) || { connected: true, lastSeen: Date.now() }), connected: true, lastSeen: Date.now(), sse: res };
    share.peers.set(peerId, peer);
    onPeerStatus?.({ shareId: share.shareId, peerId, connected: true });
    req.on('close', () => {
      const p = share.peers.get(peerId);
      if (p) share.peers.set(peerId, { ...p, connected: false, sse: undefined, lastSeen: Date.now() });
      onPeerStatus?.({ shareId: share.shareId, peerId, connected: false });
    });
    res.write(`data: ${JSON.stringify({ type: 'hello' })}\n\n`);
    flushPendingSignals(peer);
    return;
  }
  if (req.method === 'POST' && url.pathname === '/collab/api/signal') {
    const body = (await readBody(req)) as any;
    const share = validate(String(body.shareId || ''), String(body.token || ''));
    if (!share) return json(res, 403, { error: 'invalid share token' });
    const peerId = String(body.peerId || '');
    if (!peerId) return json(res, 400, { error: 'missing peerId' });
    share.peers.set(peerId, { ...(share.peers.get(peerId) || { connected: true }), connected: true, lastSeen: Date.now() });
    onSignal?.({ shareId: share.shareId, peerId, type: body.type, payload: body.payload });
    return json(res, 200, { ok: true });
  }
  json(res, 404, { error: 'not found' });
}

export async function startCollabServer(opts: { bindHost?: string; onSignal?: typeof onSignal; onPeerStatus?: typeof onPeerStatus } = {}) {
  onSignal = opts.onSignal || onSignal;
  onPeerStatus = opts.onPeerStatus || onPeerStatus;
  const targetBindHost = normalizeBindHost(opts.bindHost);
  if (server) {
    if (targetBindHost !== bindHost) {
      if (shares.size > 0) {
        throw new Error(`Collab server is already running on ${bindHost}; stop active shares before switching to ${targetBindHost}.`);
      }
      const current = server;
      server = null;
      port = 0;
      await new Promise<void>((resolve) => current.close(() => resolve()));
    } else {
      return { port, bindHost };
    }
  }
  bindHost = targetBindHost;
  server = createServer((req, res) => {
    handle(req, res).catch((err) => json(res, 500, { error: err instanceof Error ? err.message : String(err) }));
  });
  await new Promise<void>((resolve) => server!.listen(0, bindHost, resolve));
  port = (server.address() as any).port;
  return { port, bindHost };
}

export async function createShare(sessionId: string, opts: { bindHost?: string } = {}): Promise<CollabShareStatus> {
  const running = await startCollabServer({ bindHost: opts.bindHost });
  const share: Share = { shareId: token(), sessionId, token: token(), createdAt: Date.now(), bindHost: running.bindHost, port: running.port, peers: new Map() };
  shares.set(share.shareId, share);
  return statusOf(share);
}

export function getCollabHandle(shareId: string): CollabShareStatus | null {
  const share = shares.get(shareId);
  return share ? statusOf(share) : null;
}

export function getActiveShares(): CollabShareStatus[] {
  return [...shares.values()].map(statusOf);
}

export function sendSignalToPeer(signal: CollabSignalEnvelope): boolean {
  const share = shares.get(signal.shareId);
  if (!share) return false;
  const peer = share.peers.get(signal.peerId) || { connected: false, lastSeen: Date.now() };
  share.peers.set(signal.peerId, peer);
  if (sendPeerEvent(peer, signal.type, signal.payload)) return true;
  peer.pendingSignals = peer.pendingSignals || [];
  peer.pendingSignals.push({ type: signal.type, payload: signal.payload });
  return true;
}

export function stopShare(shareId: string): boolean {
  const share = shares.get(shareId);
  if (!share) return false;
  for (const peer of share.peers.values()) {
    sendPeerEvent(peer, 'stop');
    peer.sse?.end();
  }
  shares.delete(shareId);
  return true;
}

export function stopCollabServer() {
  for (const id of [...shares.keys()]) stopShare(id);
  server?.close();
  server = null;
  port = 0;
}
