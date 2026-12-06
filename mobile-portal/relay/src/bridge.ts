                                                 
  
                                                                               
                                                                                   
                                                                            
  
                                                                           
                                                                                
                                                                       

import type { Env } from "./worker";

                                                                             
                                                                               
const MAX_MSG_BYTES = 2 * 1024 * 1024;
const MAX_CLIENTS = 8;
                                                                              
                                                                                  
                                                                                   
                                                                                    
const STALE_AGENT_MS = 60_000;
const LIVE_AUTH_RECHECK_MS = 15_000;
const TICKET_TTL_MS = 30_000;
const MAX_PENDING_TICKETS = 32;

type Role = "agent" | "client";
                                                                                    
                                                                             
type Attachment = {
  role: Role;
  device?: string;
  clientId?: string;
  lastSeen?: number;
  exp?: number;
  authGeneration?: string;
  primary?: boolean;
  deauthed?: boolean;
  pairingNonce?: string;
  paired?: boolean;
  needsProof?: boolean;
};

type RelayTicket = {
  role: Role;
  clientId?: string;
  device?: string;
  socketExp?: number;
  authGeneration: string;
  expiresAt: number;
};

type SecureChannel = {
  authGeneration: string;
  epoch: number;
  desktopDeviceId: string;
};

let generationCache: { raw: string; value: string } | null = null;

export async function authGenerationForAdminIds(raw: string): Promise<string> {
  if (generationCache?.raw === raw) return generationCache.value;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const value = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  generationCache = { raw, value };
  return value;
}

function currentAuthGeneration(env: Env): Promise<string> {
  return authGenerationForAdminIds(env.APEX_ADMIN_USER_IDS || "");
}

function cleanClientId(value: string | null): string | undefined {
  const id = String(value || "").trim();
  return /^[A-Za-z0-9._-]{8,128}$/.test(id) ? id : undefined;
}

function randomBase64Url(bytes = 32): string {
  const value = new Uint8Array(bytes);
  crypto.getRandomValues(value);
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function ticketStorageKey(ticket: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ticket));
  return "relay-ticket:" + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class PortalBridge {
  state: DurableObjectState;
  env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

                                                            
                                                                                 
                                    
  private agents(exclude?: WebSocket): WebSocket[] {
    return this.state.getWebSockets("agent").filter((w) => w !== exclude);
  }
  private clients(exclude?: WebSocket): WebSocket[] {
    return this.state.getWebSockets("client").filter((w) => w !== exclude);
  }

                                                                                   
                                                                                       
                                                                                      
                                                                                      
  private liveAgents(exclude?: WebSocket): WebSocket[] {
    const now = Date.now();
    return this.agents(exclude).filter((w) => {
      const attachment = this.attachmentOf(w);
      const ls = attachment.lastSeen;
      return attachment.primary !== false && (ls == null || now - ls < STALE_AGENT_MS);
    });
  }

  private primaryAgent(exclude?: WebSocket): WebSocket | undefined {
    return this.liveAgents(exclude)
      .sort((a, b) => (this.attachmentOf(b).lastSeen || 0) - (this.attachmentOf(a).lastSeen || 0))[0];
  }

  private clientById(clientId: string, exclude?: WebSocket): WebSocket | undefined {
    return this.clients(exclude)
      .filter((ws) => this.attachmentOf(ws).clientId === clientId)
      .sort((left, right) => {
        const leftAttachment = this.attachmentOf(left);
        const rightAttachment = this.attachmentOf(right);
        const leftReady = leftAttachment.paired === true && leftAttachment.needsProof !== true;
        const rightReady = rightAttachment.paired === true && rightAttachment.needsProof !== true;
        return Number(rightReady) - Number(leftReady)
          || Number(rightAttachment.paired) - Number(leftAttachment.paired);
      })[0];
  }

  private clientByPairingNonce(nonce: string): WebSocket | undefined {
    return this.clients().find((ws) => this.attachmentOf(ws).pairingNonce === nonce);
  }

  private attachmentOf(ws: WebSocket): Attachment {
    try {
      return (ws.deserializeAttachment() as Attachment) || { role: "client" };
    } catch {
      return { role: "client" };
    }
  }

                                                                                  
                                                                                       
                                                                                     
                                                                                       
                                                                                
  private touchAgent(ws: WebSocket): void {
    try {
      const a = this.attachmentOf(ws);
      const now = Date.now();
      const wasStale = a.lastSeen != null && now - a.lastSeen >= STALE_AGENT_MS;
      a.lastSeen = now;
      ws.serializeAttachment(a);
      void this.scheduleChecks();
      if (wasStale) this.presenceToClients();
    } catch {
                                                                                         
    }
  }

  private agentDevice(exclude?: WebSocket): string | undefined {
    const a = this.primaryAgent(exclude);
    return a ? this.attachmentOf(a).device : undefined;
  }

                                                                                  
                                                                                    
                                                        
  private isExpired(ws: WebSocket): boolean {
    const exp = this.attachmentOf(ws).exp;
    return typeof exp === "number" && exp > 0 && Date.now() >= exp * 1000;
  }

  private async isRevoked(ws: WebSocket): Promise<boolean> {
    const generation = this.attachmentOf(ws).authGeneration;
    return !generation || generation !== await currentAuthGeneration(this.env);
  }

  private async scheduleChecks(): Promise<void> {
    const sockets = [...this.agents(), ...this.clients()];
    if (!sockets.length) return;
    const now = Date.now();
    let next = now + LIVE_AUTH_RECHECK_MS;
    for (const ws of this.liveAgents()) {
      const lastSeen = this.attachmentOf(ws).lastSeen;
      if (lastSeen != null) next = Math.min(next, lastSeen + STALE_AGENT_MS);
    }
    try { await this.state.storage.setAlarm(Math.max(now + 1_000, next)); } catch {                   }
  }

  async alarm(): Promise<void> {
    for (const ws of [...this.agents(), ...this.clients()]) {
      if (this.isExpired(ws)) this.deauth(ws, "token expired");
      else if (await this.isRevoked(ws)) this.deauth(ws, "authorization changed");
    }
    this.presenceToClients();
    await this.scheduleChecks();
  }

                                                                                  
                                                                                 
                                                      
  private deauth(ws: WebSocket, reason: string): void {
    try {
      const a = this.attachmentOf(ws);
      a.deauthed = true;
      ws.serializeAttachment(a);
    } catch {
                                                            
    }
    try {
      ws.send(JSON.stringify({ v: 1, t: "deauth", reason }));
    } catch {
               
    }
                                                                  
    try {
      ws.close(4401, "deauthorized: " + reason);
    } catch {
               
    }
  }

  private send(ws: WebSocket, obj: unknown): void {
    try {
      ws.send(JSON.stringify(obj));
    } catch {
                                    
    }
  }

  private presenceToClients(exclude?: WebSocket): void {
    const online = this.liveAgents(exclude).length > 0;
    const frame = {
      v: 1,
      t: "presence",
      desktop: online ? "online" : "offline",
      device: online ? this.agentDevice(exclude) : undefined,
    };
    for (const c of this.clients(exclude)) this.send(c, frame);
  }

  private presenceToAgent(exclude?: WebSocket): void {
    const n = this.clients(exclude).length;
    const a = this.primaryAgent(exclude);
    if (a) this.send(a, { v: 1, t: "presence", clients: n });
  }

                      
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/_ticket/mint" && req.method === "POST") {
      let input: {
        role?: unknown;
        clientId?: unknown;
        device?: unknown;
        socketExp?: unknown;
        authGeneration?: unknown;
      };
      try { input = await req.json(); }
      catch { return new Response("invalid ticket request\n", { status: 400 }); }
      const role = input.role === "agent" ? "agent" : input.role === "client" ? "client" : null;
      const clientId = role === "client" ? cleanClientId(String(input.clientId || "")) : undefined;
      if (!role || (role === "client" && !clientId)) {
        return new Response("invalid ticket identity\n", { status: 400 });
      }
      const generation = String(input.authGeneration || await currentAuthGeneration(this.env));
      const now = Date.now();
      const channelKey = "secure-channel:current";
      const ticket = randomBase64Url(32);
      const key = await ticketStorageKey(ticket);
      const record: RelayTicket = {
        role,
        ...(clientId ? { clientId } : {}),
        ...(typeof input.device === "string" && input.device ? { device: input.device.slice(0, 64) } : {}),
        ...(Number.isFinite(Number(input.socketExp)) && Number(input.socketExp) > 0
          ? { socketExp: Number(input.socketExp) } : {}),
        authGeneration: generation,
        expiresAt: now + TICKET_TTL_MS,
      };
      const candidateChannel: SecureChannel = {
        authGeneration: generation,
        epoch: Math.max(1, crypto.getRandomValues(new Uint32Array(1))[0]),
        desktopDeviceId: `desktop-${randomBase64Url(12)}`,
      };
      const channel = await this.state.storage.transaction(async (txn) => {
        let activeChannel = await txn.get<SecureChannel>(channelKey);
        if (!activeChannel || activeChannel.authGeneration !== generation) {
          activeChannel = candidateChannel;
          await txn.put(channelKey, activeChannel);
        }

        const previous = await txn.get<string[]>("relay-ticket:index") || [];
        const live: string[] = [];
        for (const oldKey of previous.slice(-MAX_PENDING_TICKETS)) {
          const old = await txn.get<RelayTicket>(oldKey);
          if (old && old.expiresAt > now) live.push(oldKey);
          else await txn.delete(oldKey);
        }
        while (live.length >= MAX_PENDING_TICKETS) {
          const oldest = live.shift();
          if (oldest) await txn.delete(oldest);
        }
        await txn.put(key, record);
        await txn.put("relay-ticket:index", [...live, key]);
        return activeChannel;
      });
      return Response.json({
        ticket,
        expiresAt: record.expiresAt,
        epoch: channel.epoch,
        desktopDeviceId: channel.desktopDeviceId,
        phoneDeviceId: clientId || "phone-broadcast",
      });
    }

    if (url.pathname === "/_ticket/consume" && req.method === "POST") {
      let input: { ticket?: unknown };
      try { input = await req.json(); }
      catch { return new Response("invalid ticket\n", { status: 400 }); }
      const ticket = String(input.ticket || "");
      if (!/^[A-Za-z0-9_-]{40,96}$/.test(ticket)) return new Response("invalid ticket\n", { status: 401 });
      const key = await ticketStorageKey(ticket);
      const record = await this.state.storage.transaction(async (txn) => {
        const current = await txn.get<RelayTicket>(key);
                                                                               
                                                               
        await txn.delete(key);
        return current;
      });
      if (!record || record.expiresAt <= Date.now() || record.authGeneration !== await currentAuthGeneration(this.env)) {
        return new Response("expired, revoked, or used ticket\n", { status: 401 });
      }
      return Response.json(record);
    }

    const role = (url.searchParams.get("role") as Role) || "client";
    const device = url.searchParams.get("device") || undefined;
    const clientId = role === "client" ? cleanClientId(url.searchParams.get("clientId")) : undefined;
    const authGeneration = url.searchParams.get("authGeneration") || await currentAuthGeneration(this.env);
    if (role === "client" && !clientId) return new Response("missing client identity\n", { status: 400 });
                                                                                 
                                         
    const expRaw = Number(url.searchParams.get("exp") || 0);
    const exp = Number.isFinite(expRaw) && expRaw > 0 ? expRaw : undefined;

    if (role === "client") {
      const matching = this.clients().filter((ws) => this.attachmentOf(ws).clientId === clientId);
                                                                                
                                                                                   
      for (const pending of matching.filter((ws) => this.attachmentOf(ws).paired !== true)) {
        try { pending.close(1012, "replaced by newer pairing attempt"); } catch {                    }
      }
      const hasProvedMatch = matching.some((ws) => this.attachmentOf(ws).paired === true);
      const provedClients = this.clients().filter((ws) => this.attachmentOf(ws).paired === true).length;
      if ((!hasProvedMatch && provedClients >= MAX_CLIENTS) || this.clients().length >= MAX_CLIENTS * 2) {
        return new Response("too many clients\n", { status: 429 });
      }
    }

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

                                                                                      
                                                                                       
    this.state.acceptWebSocket(server, [role]);
    const pairingNonce = role === "client" ? randomBase64Url(24) : undefined;
    server.serializeAttachment({ role, device, clientId, lastSeen: Date.now(), exp, authGeneration, primary: role === "agent", pairingNonce, paired: false } satisfies Attachment);

    if (role === "agent") {
                                                                                  
                                                                         
      for (const old of this.agents()) {
        if (old !== server) {
          try {
            const attachment = this.attachmentOf(old);
            attachment.primary = false;
            old.serializeAttachment(attachment);
            old.close(1012, "replaced by new desktop");
          } catch {
                     
          }
        }
      }
                                                                                  
                                                                              
                                                                              
                                                                            
      for (const phone of this.clients()) {
        const attachment = this.attachmentOf(phone);
        attachment.needsProof = attachment.paired === true;
        attachment.pairingNonce = randomBase64Url(24);
        phone.serializeAttachment(attachment);
        this.send(phone, { v: 1, t: "pair.nonce", nonce: attachment.pairingNonce });
      }
                                                                                 
      this.presenceToClients();
      this.presenceToAgent();
    } else {
                                                                                
                                                                     
      this.presenceToAgent();
      const online = this.liveAgents().length > 0;
      this.send(server, {
        v: 1,
        t: "presence",
        desktop: online ? "online" : "offline",
        device: online ? this.agentDevice() : undefined,
      });
                                                                           
                                                                              
                                                        
      this.send(server, { v: 1, t: "pair.nonce", nonce: pairingNonce });
    }

    await this.scheduleChecks();
    return new Response(null, { status: 101, webSocket: client });
  }

                                   
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
                                                                                     
                                                                                   
                                                                            
    const sourceAttachment = this.attachmentOf(ws);
    if (sourceAttachment.deauthed) {
      try { ws.close(4401, "deauthorized"); } catch {              }
      return;
    }
                                                                                   
                                                       
    if (this.isExpired(ws)) {
      this.deauth(ws, "token expired");
      return;
    }
    if (await this.isRevoked(ws)) {
      this.deauth(ws, "authorization changed");
      return;
    }
    if (sourceAttachment.role === "agent" && sourceAttachment.primary === false) return;

                                                                                 
                                                                                
                                                                                  
                                                                                
    if (this.attachmentOf(ws).role === "agent") this.touchAgent(ws);

    const size =
      typeof message === "string"
        ? new TextEncoder().encode(message).length
        : message.byteLength;
    if (size > MAX_MSG_BYTES) {
                                                                                 
                                                                              
                                                                           


      try {
        ws.send(JSON.stringify({ v: 1, t: "toast", level: "warn", title: "Dropped a large update", body: "One frame was too big for the relay; reopen the chat to resync." }));
      } catch {
                 
      }
      return;
    }

                                                                           
    let frame: any = null;
    if (typeof message === "string") {
      try {
        frame = JSON.parse(message);
      } catch {
        return;
      }
                                                                              
                                                                          
                                                                                
                                                                               
                                                                                 
                          
      if (frame && frame.t === "ping") {
        try {
          ws.send(JSON.stringify({ v: 1, t: "pong" }));
        } catch {
                   
        }
        return;
      }
                                                                                
                                                                                 
                                                                                 
      if (frame && (frame.t === "deauth" || frame.t === "logout")) {
        this.deauth(ws, "logout");
        return;
      }
    }

    const { role, clientId } = this.attachmentOf(ws);
    if (role === "agent") {
                                                                                     
                                                                                         
      const owner = typeof frame?.clientId === "string"
        ? frame.clientId
        : (typeof frame?.id === "string" && frame.id.includes(":") ? frame.id.split(":", 1)[0] : "");
      if (owner) {
        const nonce = typeof frame?.nonce === "string" ? frame.nonce : "";
        const pairingReply = frame && ["pair.challenge", "pair.grant", "pair.ready", "pair.denied"].includes(String(frame.t || ""));
        const target = pairingReply && nonce ? this.clientByPairingNonce(nonce) : this.clientById(owner);
        if (target) {
          if (frame?.t === "pair.ready" && nonce === this.attachmentOf(target).pairingNonce) {
            const attachment = this.attachmentOf(target);
            attachment.paired = true;
            attachment.needsProof = false;
            target.serializeAttachment(attachment);
            for (const old of this.clients(target)) {
              if (this.attachmentOf(old).clientId === owner) {
                try { old.close(1012, "replaced by proved client"); } catch {                    }
              }
            }
          }
          target.send(typeof message === "string" ? JSON.stringify({ ...frame, clientId: owner }) : message);
        }
      } else {
        for (const client of this.clients().filter((socket) => {
          const attachment = this.attachmentOf(socket);
          return attachment.paired === true && attachment.needsProof !== true;
        })) {
          try { client.send(message); } catch {              }
        }
      }
    } else {
                                                                                  
                                                                       
      const pairingFrame = frame && (frame.t === "pair.request" || frame.t === "pair.prove");
      const clientAttachment = this.attachmentOf(ws);
      if ((!clientAttachment.paired || clientAttachment.needsProof === true) && !pairingFrame) return;
      const outbound = typeof message === "string"
        ? JSON.stringify({
            ...frame,
            clientId,
            ...(pairingFrame ? { nonce: this.attachmentOf(ws).pairingNonce } : {}),
          })
        : message;
      const agent = this.primaryAgent();
      let delivered = 0;
      if (agent) {
        try { agent.send(outbound); delivered = 1; }
        catch { try { agent.close(1011, "send failed"); } catch {              } }
      }
      if (delivered === 0) this.send(ws, { v: 1, t: "presence", desktop: "offline", device: undefined });
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const { role } = this.attachmentOf(ws);
                                                                                 
                                     
    if (role === "agent") {
                                                    
      this.presenceToClients(ws);
    } else {
                                                   
      this.presenceToAgent(ws);
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }
}
