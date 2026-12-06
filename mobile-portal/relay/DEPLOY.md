# Deploy the Apex relay

Cloudflare Worker plus one Durable Object per allowed user at
`relay.example.com`.

## Prerequisites

```bash
cd mobile-portal/relay
npm install
npx wrangler login
```

Set `SUPABASE_PROJECT_URL` in `wrangler.toml`. The relay derives the JWKS URL
and expected issuer. Supabase must expose an asymmetric ES256 or RS256 signing
key. Legacy HS256 shared-secret tokens are not accepted.

## Configure access

Find the operator's Supabase user UUID in Authentication > Users, then set the
comma-separated allowlist:

```bash
wrangler secret put APEX_ADMIN_USER_IDS
```

`SUPABASE_JWKS_URL` is optional when the default derived URL is not correct:

```bash
wrangler secret put SUPABASE_JWKS_URL
```

Phone and desktop authenticate the `/ticket` request with their Supabase access
token in the Authorization header. The WebSocket URL receives only the returned
30-second, single-use transport ticket plus public channel metadata. Ticket mint
never returns device authority. No device key or reusable access token belongs
in an upgrade URL.

Desktop approval stores each phone's P-256 public keys. Phone private keys stay
non-extractable in IndexedDB. Reconnect proof signs the relay's fresh nonce plus
client id, epoch, and desktop receiver. A same-id replacement remains pending
and cannot close the live phone before valid proof.

## Deploy and verify

```bash
npm run typecheck
npm run deploy
curl -s https://relay.example.com/health
```

Expected health body: `apex-phone-relay ok`.

An upgrade with no ticket must fail:

```bash
curl -s -i -H "Upgrade: websocket" -H "Connection: Upgrade" \
  "https://relay.example.com/client"
```

Expected status: HTTP 401 with `missing or invalid ticket`.

Ticket mint is a CORS-enabled POST from `https://portal.example.com`. It requires
`Authorization: Bearer <fresh access token>` plus JSON body
`{"role":"client","clientId":"<stable tab id>"}`. The desktop uses role
`agent` and may include a device label. Spending the returned ticket twice must
produce one accepted upgrade and one HTTP 401.

## Apex setup

Leave Relay URL set to `wss://relay.example.com`, sign in to the Mobile
portal with the same allowed Supabase account, then enable the portal. Apex
mints its own agent ticket and reconnects with bounded backoff. First pairing
requires matching the six-digit phone and desktop code plus desktop approval.

## Logs

```bash
npm run tail
```
