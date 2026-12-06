# Deploying the Apex Mobile Portal

The phone portal has three parts, and you host all of them yourself. Nothing in
this repository points at a shared or hosted service:

1. **Supabase project** - the sign-in identity both phone and desktop present.
2. **Relay Worker** (`relay/`) - a Cloudflare Worker that brokers the connection
   so your PC needs no open ports. Deploys straight from this repository.
3. **PWA shell** (`web/`) - a static site you deploy anywhere that honours
   `_headers` (Cloudflare Pages, Netlify, and similar).

Apex desktop itself ships through its normal app release.

## 1. Create the Supabase project

Create a project, then copy its URL and anon (publishable) key from
**Project Settings -> API**. Create the account you will sign in with under
**Authentication -> Users**, and note its user UUID for step 3.

## 2. Fill in the client config

Copy the template and edit it:

```bash
cp mobile-portal/web/config.example.js mobile-portal/web/config.js
```

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `RELAY_URL` (the `wss://` origin of
the Worker you deploy in step 4). Then update the `connect-src` directive in
`mobile-portal/web/_headers` so it lists exactly those two origins. If the CSP
and the config disagree, the browser blocks the connection.

## 3. Configure the relay

In `relay/wrangler.toml`, set `name` to your Worker name, point `routes` at your
own custom domain (or delete the `routes` block and set `workers_dev = true` to
use the free `*.workers.dev` hostname), and set `SUPABASE_PROJECT_URL` under
`[vars]` to the project URL from step 1.

Then set the secrets:

```bash
cd mobile-portal/relay
npx --no-install wrangler secret put APEX_ADMIN_USER_IDS   # your Supabase user UUID(s), comma-separated
npx --no-install wrangler secret put APEX_PORTAL_ORIGINS   # optional: extra PWA origins allowed to mint tickets
```

Phone and desktop each POST `/ticket` with a fresh Supabase access token in the
Authorization header. The Worker returns a short-lived, single-use transport
ticket plus public channel metadata. Ticket mint never returns device authority.
Only that ticket enters the WebSocket URL.

## 4. Deploy the relay

```bash
cd mobile-portal/relay
npm ci
npm run typecheck
npx --no-install wrangler deploy
```

Verify `https://<your-relay-host>/health` returns `apex-phone-relay ok`.

## 5. Deploy the PWA

Deploy `mobile-portal/web/` as a static site. With Cloudflare Pages:

```bash
npx wrangler pages deploy mobile-portal/web --project-name=<your-project> --branch=main --commit-dirty=true
```

Run it from outside the static `web/` directory so Wrangler cache state cannot
enter the upload. The production branch is `main`.

If you keep the deployed copy in a separate checkout, the helper script can sync
and verify it for you. It is entirely environment-driven:

```bash
export APEX_PORTAL_DEPLOY_REPO=/path/to/your/pages/checkout
export APEX_PORTAL_DEPLOY_SUBDIR=apex-portal/web      # default
export APEX_PORTAL_DEPLOY_PROJECT=apex-portal         # default
export APEX_PORTAL_DEPLOY_SECRETS=shared/load-secrets.sh   # default; sourced before wrangler runs
export APEX_PORTAL_ORIGIN=https://<your-portal-host>  # used to verify the live upload

node scripts/sync-mobile-cachebust.mjs
npm run mobile:sync
npm run mobile:deploy
```

Setting `APEX_PORTAL_DEPLOY_ROOT` to that checkout's `web/` directory also turns
on the optional source/deploy byte-parity assertions inside the mobile guards.
Without it they skip that half and check the source tree only.

## 6. Turn it on

Enable Mobile in Apex, and point the desktop at your own hosts:

```
APEX_PORTAL_ORIGIN=https://<your-portal-host>
APEX_RELAY_URL=wss://<your-relay-host>
APEX_PORTAL_SUPABASE_URL=https://<your-project>.supabase.co
APEX_PORTAL_SUPABASE_ANON_KEY=<your anon key>
```

Open your portal host on the phone and sign in with the same allowed Supabase
account. The phone keeps one stable per-tab client identity across reload, so a
reload replaces its stale relay socket instead of consuming another client slot.
First connection shows the same six-digit code on phone and desktop. Approve it
on desktop. Reconnects prove the phone's non-extractable device key. A
replacement socket stays pending until proof and cannot evict the live phone
first.

## Security contract

- Reusable access tokens travel only in HTTPS Authorization headers.
- WebSocket admission tickets expire after 30 seconds and are spent once.
- First pairing uses ephemeral P-256 and a human-checked code. Desktop stores
  only the approved phone's public keys. Phone private signing and exchange keys
  remain non-extractable in IndexedDB.
- Each reconnect signs a fresh socket nonce plus client, epoch, and desktop
  receiver. Copying localStorage and sessionStorage alone cannot clone a phone.
- Every application control and reply uses directional `secure_frame_v1`
  authentication before its payload is parsed.
- The relay persists bounded ticket/channel metadata but no message content.
- Relay admission is capped at eight proved clients, one pending proof attempt
  per identity, a hard 16 live sockets, and 32 pending tickets per user.
