# Apex Mobile Portal

Control live Apex desktop sessions from the installed phone PWA at
`portal.example.com`. Desktop and phone both dial outward through the Cloudflare
relay, so the PC exposes no inbound port.

## Current architecture

```text
iPhone PWA  <->  Cloudflare Worker + per-user Durable Object  <->  Apex desktop
```

- Phone and desktop authenticate ticket-mint requests with the same allowed
  Supabase account.
- Access tokens stay in HTTPS Authorization headers.
- WebSocket URLs carry only 30-second, single-use relay tickets.
- Application payloads use directional AES-GCM `secure_frame_v1` envelopes.
- Relay parses only presence and keepalive control. It never persists message
  content.
- Phone keeps one session-scoped client identity across reload. Relay replaces
  the matching stale socket before enforcing the eight-client cap.

## Security contract

| Surface | Enforcement |
|---|---|
| Authentication | JWKS signature, issuer, expiry, and `APEX_ADMIN_USER_IDS`. |
| URL credentials | Reusable access tokens are rejected from WebSocket URLs. |
| Ticket replay | Ticket hash is deleted before upgrade succeeds. A replay returns HTTP 401. |
| Device frames | Sender, receiver, direction, epoch, counter, operation id, and expiry are authenticated before payload parsing. |
| Cross-user routing | Each verified user maps to a distinct Durable Object. |
| Desktop ownership | One primary agent socket receives controls. Replacement revokes the old primary before close. |
| Phone ownership | Stable client identity scopes correlated replies to the owning tab. |
| Bounds | Eight live clients, 32 pending tickets, 2 MiB wire envelope, bounded phone outbound queue. |
| Content storage | Durable Object stores ticket/channel metadata only. |

## Protocol

Phone and desktop first POST `/ticket`, then open `/client?ticket=...` or
`/agent?ticket=...`. Relay-owned `presence`, `ping`, `pong`, `toast`, and
`deauth` frames remain plaintext so the bridge can operate. Every application
frame is encrypted and authenticated.

Authenticated payloads retain the versioned `{ v, t, id?, ...payload }`
application contract. Request ids correlate exact replies. Durable controls keep
stable delivery ids across reconnect and leave the bounded retransmit queue only
after a correlated terminal receipt.

Core families:

- Session list, open, create, rename, archive, delete, clear, compact, and stop.
- Message send, steer, retry, edit, regenerate, attachments, and queued delivery.
- Provider accounts, model and effort controls, usage, and update status.
- Files, browser view/input, tools, worker roster/control, VANTAGE, and ELXR.
- Live history chunks, deltas, thinking, tool state, receipts, and errors.

## Source map

- `web/app.js`: phone UI, ticket mint, secure transport, reconnect, queue, and
  application protocol.
- `relay/src/worker.ts`: JWT/admin boundary and ticket-only upgrades.
- `relay/src/bridge.ts`: ticket storage, hibernatable socket routing, presence,
  replacement, and caps.
- `electron/mobilePortal.ts`: desktop transport and application dispatcher.
- `electron/mobileSecureFrame.ts`: desktop ticket and secure-frame adapter.
- `electron/secureFrame.ts`: canonical directional frame primitive.
- `DEPLOY.md`: bounded source sync and intentional deploy steps.

## Release proof

Before release:

1. Run mobile secure-control and product-truth guards.
2. Run mobile auth, replay, compaction, cache, upload, queue, and deployment
   neighbor guards.
3. If you keep a separate deploy checkout, sync shell assets to it with
   `npm run mobile:sync` and set `APEX_PORTAL_DEPLOY_ROOT` so the mobile guards
   also assert source/deploy byte parity.
5. Package Apex Dev and exercise ticket mint, reconnect, raw-frame rejection,
   authentic bidirectional frames, compaction refusal, and reload replacement.

External Cloudflare deployment is intentional release work, never an implicit
local verification side effect.
