# Seam: slash registry + modal routing

How a typed slash command becomes either an immediate action or a named modal
without bypassing the shared app-level routing table.

## Entry points
- `src/lib/slashCommands.ts:158` **SLASH_COMMANDS** — declarative command registry and each command's run action.
- `src/lib/slashCommands.ts:1457` **parseSlash** — exact first-token lookup and argument split.
- `src/lib/slashCommands.ts:1467` **matchSlash** — prefix matcher that powers composer suggestions.
- `src/components/ChatPane.tsx:2137` **handleSlash** — builds the session-scoped SlashContext and executes the command.
- `src/App.tsx:2116` **openMap**: authoritative name-to-modal/window action table.
- `src/App.tsx:2470` **onOpenModal**: handles the `cab:open-modal` bridge event and invokes `openMap`.
- `src/components/Modal.tsx:36` **Modal**: shared dialog lifecycle/backdrop shell used by app modals.

## Dependency edges
- Composer input -> `matchSlash` for hints and keyboard selection.
- Submit -> `parseSlash`/`handleSlash`; unknown command-shaped tokens receive local feedback instead of reaching the model.
- Modal command -> `ctx.openModal(name)` -> `cab:open-modal` -> `onOpenModal` -> `openMap[name]`.
- `openMap` either sets modal state or invokes a typed native window bridge such as Mission Control.

## Boundary contracts
- Slash command names are declared once in `SLASH_COMMANDS`; parsing is exact while suggestions are prefix-based.
- Only command-shaped first tokens are intercepted; POSIX paths, bare `/`, and numeric/regex-like text remain normal prompts.
- A modal-opening command must use a name present in `openMap`.
- Settings/modals stay inside the app routing system; no `window.open` for in-app navigation.

## Critical flow
1. Typing `/` calls `matchSlash` and renders matching registry entries.
2. Submit calls `handleSlash`; `parseSlash` resolves the exact command and args.
3. The command runs against the current session's context.
4. Modal commands dispatch `cab:open-modal` with a stable name.
5. `onOpenModal` resolves `openMap` and mounts/focuses the matching surface.

## Invariants
- Unknown command-shaped input is never silently sent to the provider.
- Registry, context action, app route, and rendered modal must be added together for a new modal command.
- A command executes once per submit.
- Shared Modal lifecycle owns close/backdrop behavior; child content does not reimplement it.
