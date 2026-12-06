# Seam: mobile portal relay + /btw side chat

How a phone tab asks a non-interrupting `/btw` question, relays it through an
authenticated desktop path, and correlates the result to the exact browser tab.

## Entry points
- `mobile-portal/web/app.js:10138` **createBtwAskQueue**: owns pending asks, timeouts, and two-key reply settlement.
- `mobile-portal/web/app.js:10213` **openBtwSheet**: opens the phone-local side-chat sheet and enqueues a question.
- `electron/mobilePortal.ts:686` **MobilePortal**: authenticated WebSocket relay; handles `sidechat.ask` and replies `sidechat.result`.
- `electron/mobileServer.ts:872` **startMobileServer**: exposes the authenticated LAN fallback route, including `POST /mobile/api/sidechat`.
- `electron/main.ts:54263` **runMobileSideChat**: validates session/history/principal, applies the side-chat gate, and invokes isolated inference.
- `electron/main.ts:54224` **runIsolatedSideChat**: runs a tools-disabled provider request outside the live session turn.

## Dependency edges
- In: phone slash registry `/btw` -> `openBtwSheet` -> `createBtwAskQueue`.
- Relay path: phone sends `sidechat.ask` with relay frame id + page-stable `clientAskId` -> `MobilePortal` -> `runMobileSideChat`.
- LAN path: authenticated POST `/mobile/api/sidechat` -> the same `runMobileSideChat` capability.
- Out: `sidechat.result` settles only the ask matching both relay id and `clientAskId`.

## Boundary contracts
- `/btw` never attaches to, steers, or interrupts the session's live request.
- The phone supplies recent display history, but main requires renderer proof that the target session exists and is not archived.
- Side-chat inference has tools disabled, a deadline, client cancellation, and per-principal concurrency limits.
- Relay disconnect/presence loss aborts that connection's in-flight asks.

## Critical flow
1. A phone tab creates a cryptographically namespaced `clientAskId` and sends `sidechat.ask`.
2. `MobilePortal` binds the request to the authenticated connection generation and owns an AbortController.
3. `runMobileSideChat` validates the principal, session proof, history, deadline, and provider gate.
4. `runIsolatedSideChat` asks the model with no tool surface and no live-thread attachment.
5. The reply carries `clientAskId`; the phone settles only the matching pending ask.

## Invariants
- Two tabs sharing a relay frame id cannot settle each other's asks.
- Unknown, archived, unauthenticated, timed-out, or cancelled asks fail before or during isolated inference.
- A timed-out provider task holds its principal slot until the provider actually settles.
- `/btw` degrades to an explicit not-supported result when the desktop capability is unwired.
