---
name: apex-design-review
description: Review Apex UI work against the Apex design system (DESIGN.md + the src/components/ui primitives) before it ships. Use whenever you build or change UI in the Apex app or its mobile/web portal, or when the user says "design review", "does this match the design system", "review this UI/component/modal/page", "check the styling", or before committing/publishing a UI change. Enforces token-only styling, the component library (no hand-rolled buttons/inputs/modals), full state + a11y coverage, the warm-terracotta identity, and a real render-and-look verification loop.
---

# Apex Design Review

Gate Apex UI changes against the design system **before** they ship. The contract is
`DESIGN.md` (repo root); the implementation is `src/components/ui/` (the primitive
library) backed by the tokens in `src/index.css` + `tailwind.config.js`. Read DESIGN.md
first, then run this review.

This is a REVIEW skill: you read the diff/component, score it against the checklist,
then either approve it or fix it with the library. Always finish with a real render —
never approve UI you have not looked at.

## When to run
- After building or editing any component, modal, panel, settings surface, or the
  mobile portal (`mobile-portal/web/`).
- Before committing or publishing a UI change.
- When asked to "review the design / styling / UI".

## The checklist (score each; any ✗ blocks ship)

**1. Tokens, not raw values.**
- No raw hex / `rgb()` in components. Grep the diff: `#[0-9a-fA-F]{3,6}` and cold
  Tailwind palette (`bg-zinc-`, `text-gray-`, `blue-500`, `red-600`, …). All color,
  radius, shadow, motion come from tokens: `bg-bg-*`, `text-text-*`, `border-border*`,
  `text-accent` / `bg-accent` (+ `accent-foreground` on solid accent), `text-success/
  warn/danger`, `rounded-sm/md/lg/xl`, `shadow-e1..e4`, `duration-[var(--dur*)]`.

**2. Library, not hand-rolled.**
- Buttons → `<Button>` (variant primary/secondary/ghost/danger, size sm/md/lg). A link
  styled as a button → `buttonClasses()` on the `<a>`, never a nested `<button>`.
- Inputs/textarea/select/switch/checkbox → the `ui/` primitives (label + error wired).
- Dialogs → `<Modal>` (never a hand-rolled `fixed inset-0` overlay).
- Badge/Spinner/Skeleton/EmptyState/ErrorState/Toast → the `ui/` primitives.
- A NEW visual variant belongs in the primitive's VARIANTS map, not a one-off element.
- Legitimately-not-a-primitive (selection cards, segmented controls, canvas, list-row
  click targets) may stay raw — but must still be token-only + keyboard-accessible.

**3. Every state.**
- Interactive: default · hover · **focus-visible** (the shared `focusRing`) · active ·
  disabled · loading (`aria-busy`). Lists/data: **skeleton · empty · error** views — no
  dead-end blank, no spinner where a skeleton fits.

**4. Accessibility.**
- Icon-only controls have `aria-label`. Inputs have a `<label>` (or aria-label) and
  wire `aria-invalid` + `aria-describedby` on error. Visible focus ring everywhere.
- Contrast holds (tokens are engineered AA; on a solid accent use `text-accent-foreground`,
  never `text-white` — it is unreadable on the high-contrast cyan accent).
- `prefers-reduced-motion` respected on animated pieces.

**5. Identity + restraint.**
- Warm, editorial, calm; terracotta accent used for the ONE primary action per view.
- Soft radius, disciplined spacing (4px scale), elevation via the surface+shadow ladder.
- No layout restructure for a small change (low-regression edits only).

**6. Responsive.**
- Works at desktop / tablet / phone; ≥44px touch targets on touch surfaces; no
  hover-only essential info.

## Verify by looking (mandatory)
Do not approve from code alone. Render and screenshot:
- The living styleguide: build the renderer and open `index.html#ui-showcase` (a
  static `vite build` + `vite preview`, then load it in the browser — it renders every
  primitive in all states + a dark/light/high-contrast switcher). Confirm the change
  matches; switch all three themes; check focus rings by tabbing.
- For an in-app surface, build the dev app (`npm run package:dev`), launch with
  `--remote-debugging-port`, drive it over CDP, and screenshot the real surface.
- NOTE: the browser-pane screenshot pipeline can lag a theme transition — for
  ground-truth state, read computed values (e.g. write them to `document.title` and read
  it back) rather than trusting a single possibly-stale frame.

## Finish
- Run `npm run check:design-system` (the guard) and `npx tsc -b` — both must be clean.
- Report a short verdict: PASS, or the specific ✗ items with the exact primitive/token
  fix for each. Fix, re-render, re-check. Never ship UI you have not seen rendered.
