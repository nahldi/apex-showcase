                                           
  
                                                                                 
                                                                             
                                                  
  
                                                                             
                                                                              
                                                          

import { verifySupabaseJwtClaims } from "./jwt";

export { PortalBridge } from "./bridge";

export interface Env {
  PORTAL_BRIDGE: DurableObjectNamespace;

                                                          
  SUPABASE_PROJECT_URL?: string;
  SUPABASE_JWKS_URL?: string;

                                                                 
  APEX_ADMIN_USER_IDS?: string;

                                                                                 
  APEX_PORTAL_ORIGINS?: string;
}

function parseAdminIds(env: Env): Set<string> {
  return new Set(
    (env.APEX_ADMIN_USER_IDS || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

let generationCache: { raw: string; value: string } | null = null;

export async function authGenerationForAdminIds(raw: string): Promise<string> {
  if (generationCache?.raw === raw) return generationCache.value;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const value = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  generationCache = { raw, value };
  return value;
}

function authGeneration(env: Env): Promise<string> {
  return authGenerationForAdminIds(env.APEX_ADMIN_USER_IDS || "");
}

function isUpgrade(req: Request): boolean {
  return (req.headers.get("Upgrade") || "").toLowerCase() === "websocket";
}

function bad(status: number, msg: string): Response {
  return new Response(msg + "\n", { status });
}

const DEFAULT_PORTAL_ORIGIN = "https://portal.example.com";

function allowedPortalOrigins(env: Env): Set<string> {
  return new Set([
    DEFAULT_PORTAL_ORIGIN,
    ...(String(env.APEX_PORTAL_ORIGINS || "")
      .split(",").map((value) => value.trim()).filter(Boolean)),
  ]);
}

function corsOrigin(req: Request, env: Env): string | null {
  const origin = req.headers.get("Origin");
  if (!origin) return "";                           
  return allowedPortalOrigins(env).has(origin) ? origin : null;
}

export function ticketRoleAllowedForOrigin(origin: string, role: 'agent' | 'client'): boolean {
  return origin ? role === 'client' : role === 'agent';
}

function ticketCorsHeaders(origin: string): HeadersInit {
  return {
    ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
  };
}

async function authenticatedAdmin(req: Request, env: Env): Promise<{ userId: string; tokenExp: number } | Response> {
  const authorization = req.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
  if (!token) return bad(401, "missing bearer token");
  try {
    const claims = await verifySupabaseJwtClaims(token, env);
    if (!parseAdminIds(env).has(claims.sub)) return bad(403, "not an admin user");
    return { userId: claims.sub, tokenExp: claims.exp };
  } catch (error) {
    return bad(401, "invalid token: " + (error as Error).message);
  }
}

function splitRelayTicket(ticket: string): { objectId: string; nonce: string } | null {
  const match = /^([a-f0-9]{64})\.([A-Za-z0-9_-]{40,96})$/.exec(ticket);
  return match ? { objectId: match[1], nonce: match[2] } : null;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/health" || url.pathname === "/") {
      return new Response("apex-phone-relay ok\n", {
        status: 200,
        headers: { "content-type": "text/plain" },
      });
    }

    if (url.pathname === "/ticket" && req.method === "OPTIONS") {
      const origin = corsOrigin(req, env);
      return origin === null
        ? bad(403, "origin is not allowed")
        : new Response(null, { status: 204, headers: ticketCorsHeaders(origin) });
    }

    if (url.pathname === "/ticket" && req.method === "POST") {
      const origin = corsOrigin(req, env);
      if (origin === null) return bad(403, "origin is not allowed");
      const authenticated = await authenticatedAdmin(req, env);
      if (authenticated instanceof Response) return new Response(authenticated.body, {
        status: authenticated.status,
        headers: ticketCorsHeaders(origin),
      });
      let input: { role?: unknown; clientId?: unknown; device?: unknown };
      try { input = await req.json(); }
      catch { return new Response("invalid ticket request\n", { status: 400, headers: ticketCorsHeaders(origin) }); }
      const role = input.role === "agent" ? "agent" : input.role === "client" ? "client" : null;
      const clientId = role === "client" ? String(input.clientId || "").slice(0, 128) : "";
      if (!role || !ticketRoleAllowedForOrigin(origin, role)
          || (role === "client" && !/^[A-Za-z0-9._-]{8,128}$/.test(clientId))) {
        return new Response("invalid ticket identity\n", { status: 400, headers: ticketCorsHeaders(origin) });
      }
      const id = env.PORTAL_BRIDGE.idFromName(authenticated.userId);
      const stub = env.PORTAL_BRIDGE.get(id);
      const minted = await stub.fetch("https://bridge.invalid/_ticket/mint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          role,
          ...(clientId ? { clientId } : {}),
          ...(typeof input.device === "string" ? { device: input.device } : {}),
          socketExp: authenticated.tokenExp,
          authGeneration: await authGeneration(env),
        }),
      });
      if (!minted.ok) return new Response(await minted.text(), { status: minted.status, headers: ticketCorsHeaders(origin) });
      const payload = await minted.json() as Record<string, unknown>;
      const nonce = String(payload.ticket || "");
      if (!/^[A-Za-z0-9_-]{40,96}$/.test(nonce)) {
        return new Response("ticket service failed\n", { status: 503, headers: ticketCorsHeaders(origin) });
      }
      return Response.json({ ...payload, ticket: `${id.toString()}.${nonce}` }, { headers: ticketCorsHeaders(origin) });
    }

    if (url.pathname === "/agent" || url.pathname === "/client") {
      if (!isUpgrade(req)) return bad(426, "expected websocket upgrade");

      const parsedTicket = splitRelayTicket(url.searchParams.get("ticket") || "");
      if (!parsedTicket) return bad(401, "missing or invalid ticket");
      let id: DurableObjectId;
      try { id = env.PORTAL_BRIDGE.idFromString(parsedTicket.objectId); }
      catch { return bad(401, "invalid ticket route"); }
      const stub = env.PORTAL_BRIDGE.get(id);
      const consumed = await stub.fetch("https://bridge.invalid/_ticket/consume", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticket: parsedTicket.nonce }),
      });
      if (!consumed.ok) return bad(401, "expired or used ticket");
      const authority = await consumed.json() as {
        role?: "agent" | "client";
        clientId?: string;
        device?: string;
        socketExp?: number;
        authGeneration?: string;
      };
      const role = url.pathname === "/agent" ? "agent" : "client";
      if (authority.role !== role) return bad(403, "ticket role mismatch");

      const fwd = new URL(req.url);
      fwd.searchParams.delete("ticket");
      fwd.searchParams.set("role", role);
      fwd.searchParams.set("authGeneration", authority.authGeneration || await authGeneration(env));
      if (role === "client") {
        if (!authority.clientId) return bad(400, "ticket has no client identity");
        fwd.searchParams.set("clientId", authority.clientId);
      }
      if (authority.device) fwd.searchParams.set("device", authority.device);
      if (authority.socketExp && authority.socketExp > 0) fwd.searchParams.set("exp", String(authority.socketExp));

      return stub.fetch(new Request(fwd.toString(), req));
    }

    return bad(404, "not found");
  },
};
