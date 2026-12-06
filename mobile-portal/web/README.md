# Apex Mobile Portal - PWA (`web/`)

The phone client for the Apex Mobile Portal. A premium, installable PWA
(iPhone-16-Pro first) that signs in with Supabase, connects to the relay over
WebSocket, and lets you watch and drive your real Apex desktop sessions from
anywhere. No build step - plain HTML/CSS/ES modules, Supabase loaded via CDN.

## Files
| File | Role |
|---|---|
| `index.html` | App shell: dark theme, `viewport-fit=cover`, safe-area insets, PWA + apple-touch-icon meta, registers the service worker. |
| `styles.css` | The whole look: near-black palette, amber/violet accent, system font stack, 60fps transitions, big tap targets, safe-area aware. |
| `app.js` | The entire client: Supabase auth, relay WebSocket w/ reconnect + ping, all four screens, the protocol. |
| `config.js` | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `RELAY_URL`. |
| `manifest.webmanifest` | Standalone install, dark theme, icons. |
| `sw.js` | Service worker: app-shell cache + offline fallback screen. |

## How it maps to the wire protocol (v2)
- **Connect:** POST `/ticket` with the Supabase token in the Authorization
  header, then open `/client?ticket=<single-use ticket>`. Reusable credentials
  never enter a URL.
- **Frames:** application payloads are encrypted and authenticated inside a
  directional `secure_frame_v1` envelope before dispatch. Only relay-owned
  presence, pairing, keepalive, toast, and deauth frames remain plaintext. The
  phone keeps non-extractable P-256 signing and exchange private keys in
  IndexedDB. `pair.grant` is end-to-end encrypted but contains only desktop
  public exchange metadata. localStorage contains public metadata only.
- Requests carry an `id`; the matching `*.result` echoes it and is correlated in
  `relay.pending`.
- **Reconnect:** exponential backoff (1s -> 20s cap), `ping` every 25s,
  auto-reconnect on `visibilitychange` / `online`.
- **Handled inbound frames:** `presence`, `ready`, `sessions.list.result`,
  `session.history`, `delta` (`chunk`/`thinking`/`tool`/`tool_result`/`usage`/
  `done`/`error`), `session.updated`, `session.created`, `toast`, `pong`.
- **Outbound:** `sessions.list`, `session.open`, `session.close`,
  `message.send` (`send`|`steer`), `session.stop`, `session.new`, `ping`.

## Screens
1. **Login** - Supabase email/password, desktop-presence indicator.
2. **Chats list** - every session (title, workspace chip, model chip, preview,
   streaming shimmer, relative time, unread dot), pull-to-refresh, New-chat FAB,
   "Desktop offline" banner driven by `presence`.
3. **Chat** - `session.history` then live `delta`s: streaming assistant text
   with a caret, collapsible thinking, collapsed tool-call chips, usage chip;
   sticky composer with Send + Steer toggle; Stop while streaming; auto-scroll
   that releases when you scroll up.
4. **New session** sheet - model picker + optional workspace.

## Deploy
Cloudflare Pages project `apex-portal`, domain `portal.example.com`. Serve `web/`
as static root. The relay must be live at `RELAY_URL`. The phone and desktop sign
in as the same allowed Supabase user. First connection requires matching the
six-digit phone and desktop code plus desktop approval. One-time tickets carry
transport admission only and never disclose device authority. Reconnects sign a
fresh relay nonce with the phone's non-extractable device key.
