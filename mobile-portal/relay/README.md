# apex-phone-relay

Cloudflare Worker plus Durable Object bridge for the Apex phone PWA and desktop.
Both endpoints dial outward, so the PC exposes no inbound port.

## Connection flow

1. Phone and desktop each POST `/ticket` with a fresh Supabase access token in
   the Authorization header.
2. Worker verifies JWKS signature, expiry, issuer, and
   `APEX_ADMIN_USER_IDS` membership.
3. Per-user Durable Object returns a 30-second, single-use transport ticket and
   public channel metadata. It never returns or stores device authority.
4. Each endpoint opens `/client?ticket=...` or `/agent?ticket=...`. Worker spends
   the ticket before completing the WebSocket upgrade.
5. On first connection, phone and desktop exchange ephemeral P-256 keys and
   show the same six-digit code. Desktop approval records that phone's signing
   and exchange public keys. The AES-GCM grant returns only desktop public
   exchange metadata.
6. The phone's P-256 private keys are non-extractable CryptoKeys held in
   IndexedDB. Reconnects sign a fresh socket nonce, client id, epoch, and desktop
   receiver. Copying localStorage and sessionStorage cannot authorize a clone.
   Application payloads then cross only inside directional
   `secure_frame_v1` envelopes.

One primary desktop receives phone controls. Correlated replies return to the
stable owning phone client identity. Unsolicited state may fan out to every
authenticated phone client for the same user.

## Files

- `src/worker.ts`: ticket mint, JWT/admin boundary, ticket-only upgrade routing.
- `src/jwt.ts`: dependency-free JWKS verification for RS256 and ES256.
- `src/bridge.ts`: hibernatable sockets, single-use ticket storage, routing,
  presence, replacement, and bounds.
- `wrangler.toml`: Worker route, Durable Object binding, and project URL.
- `DEPLOY.md`: configuration and smoke checks.

## Enforced bounds

- One primary desktop.
- Eight proved phone clients per user, with one bounded pending proof attempt per
  identity and a hard 16-socket ceiling.
- A replacement with the same stable client identity cannot displace the live
  phone until it proves possession of that phone's private signing key.
- 32 pending tickets per user, each expiring in 30 seconds and spent once.
- One fresh pairing nonce per admitted phone socket. A captured proof cannot
  authorize a replacement socket.
- 2 MiB maximum authenticated wire envelope.
- No application message content persisted by the relay.

## Develop

```bash
npm install
npm run typecheck
npm run dev
```

Use `npm run deploy` only for an intentional external relay deployment.
