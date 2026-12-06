# DESIGN.md, the Apex Design System ("EMBER")

`DESIGN.md` is the sole design authority for Apex. Brand research files are reference only and cannot override this contract.

> Plain-text design contract for the Apex desktop app AND the Apex mobile/web
> surfaces. Read this BEFORE building or editing any UI. Every value here is
> the REAL value in `src/index.css` (the `:root`, `html.light`,
> `html.high-contrast`, `html.light.high-contrast`, `html.theme-warm`,
> `html.theme-carbon` blocks) and `tailwind.config.js`. Treat those two files
> as the source of truth and this file as the human/agent guide.
>
> Hard rule: **use the tokens and the component primitives. Never hand-roll a
> raw hex color, a one-off button, or a bespoke modal overlay.** New UI routes
> through the library in `src/components/ui/`.
>
> Hard rule: no em dashes and no en dashes anywhere, in copy or code. Use a
> period, a colon, a comma, or a plain hyphen.

---

## 1. Visual Theme and Atmosphere

The system is called **EMBER**: a dark instrument, lit by a single warm
source, where every measurement is drawn like a gauge and every agent state
has a living face.

EMBER is not a mood. It is three rendering rules:

1. **One light.** There is exactly one warm source in the application: the
   ember bloom anchored behind the chat composer (6% alpha, static, painted by
   `.surface-lit:not(.rounded-lg)`). Everything else is lit by it or is in
   shadow. No second gradient anywhere. Colour behaves like light falling on a
   surface, never like a fill.
2. **Everything is an instrument.** Any number the operator cares about is
   drawn with a track, a fill, labelled endpoints and a tabular mono figure.
   Never a bare number, never a pie. Mono UPPERCASE micro labels frame every
   surface like instrument bezel printing. Each pane is a labelled bay
   (`BROWSER`, `CODE`, the chat header), not a box.
3. **Motion is a readout.** Nothing loops unless a process is running. Every
   animation answers "what is happening right now"; if it cannot, it is
   deleted. The two signature motions are the **state orb** (the agent state's
   face) and the **border beam** (the working container outlined in
   travelling light).

Grounds commit to an extreme: near-black ink (default) or warm paper
(`html.light`). **Nothing lives in mid-grey.** No surface fill may sit between
`#2E2A26` and `#6A625B`; that band belongs to borders and disabled text only.
A panel painted there is the "generic panel" failure and the guard trips.

The clay identity (`#cc785c`) is unchanged and is the ember itself.

---

## 2. Color Palette and Roles

All colors are CSS custom properties. In TSX use the Tailwind token classes
(`bg-bg-panel`, `text-text-secondary`, `border-border`, `text-accent`, or the
EMBER families `bg-ink-800`, `text-ember`, `bg-sig-live`) which map to vars
with `<alpha-value>` support (so `bg-accent/15` works). In raw CSS use
`var(--token)`. **Never inline a literal hex in a component.**

Three alias tiers live in `src/index.css`:
1. `--cd-*` SOURCE tokens (the raw scale; names kept from prior systems so
   guards, ThemeModal and arbitrary-value classes keep working; values are
   EMBER).
2. LEGACY ALIASES (`--bg-*`, `--text-*`, `--accent*`, `--border*`, status,
   shadows, radius, `--hairline*`, `--app-glow`, `--surface-bloom`, `--glass`).
3. EMBER NAMES (`--ink-*`, `--ember*`, `--sig-*`, `--text-hi/mid/low/dim`,
   `--hairline-lit`, `--grain`) for new code.

**Adding a token means adding BOTH the hex form and the `-rgb` space-separated
triplet in EVERY theme block, and mapping it in `tailwind.config.js`, or
opacity classes silently render transparent.** The guard checks the pairing
per block.

### Dark (default): the ink ladder

| Token | Value | Role |
|---|---|---|
| `--ink-void` (`--cd-view`) | `#0b0a09` | True ground: code blocks, deepest wells |
| `--ink-900` (`--cd-canvas`, `--bg-base`) | `#121110` | P0 field, the gap between panes |
| `--ink-800` (`--cd-s1`, `--bg-panel`) | `#171512` | P1 pane surface |
| `--bg-hover` (`--cd-s15`) | `#1b1815` | Hover fill for rows/buttons |
| `--ink-700` (`--cd-s2`, `--bg-elevated`) | `#1e1b18` | P2 raised: composer, cards, tool blocks |
| `--ink-600` (`--cd-s3`, `--bg-overlay`) | `#262220` | P3 float base: menus, popovers |
| `--ink-500` (`--cd-s3h`, `--border`) | `#332e2a` | Strong border, meter track (border only) |
| `--bg-input` (`--cd-well`) | `#0e0d0c` | Recessed field wells |
| `--border-subtle` (`--cd-line`) | `#24201c` | Hairline dividers (solid) |
| `--hairline` | `rgba(245,239,232,0.07)` | The default 1px line |
| `--hairline-lit` (`--cd-edge3`) | `rgba(245,239,232,0.14)` | Top edge of a raised object |
| `--text-hi` (`--cd-t1`, `--text-primary`) | `#f5efe8` | Headings, chat prose |
| `--text-mid` (`--cd-t2`, `--text-secondary`) | `#b3a79c` | Body copy, secondary |
| `--text-tertiary` (`--cd-t3`) | `#9a8f84` | Captions, metadata (AA on pane) |
| `--text-low` (`--cd-t4`, `--text-muted`) | `#7c7269` | Mono instrument labels |
| `--text-dim` (`--cd-t5`) | `#544c46` | Disabled, tick marks |

### The ember (the one warm light; identity unchanged)

| Token | Value | Role |
|---|---|---|
| `--ember` (`--accent`, `--cd-ac`) | `#cc785c` | The one action colour |
| `--ember-hot` (`--accent-hover`, `--cd-acb`) | `#e8946f` | Hover, active, beam head, peak |
| `--ember-deep` | `#8a4a34` | Pressed, orb core shadow |
| `--ember-glow` | `rgb(ember / 0.28)` | Focus bloom |
| `--ember-wash` | `rgb(ember / 0.06)` | THE one ambient bloom (0.04 on paper) |
| `--accent-foreground` | `#fff8f4` | Text ON a solid ember fill |

### Signal: meaning only, never decoration

| Token | Value | Meaning |
|---|---|---|
| `--sig-live` (`--success`) | `#7fa88c` | Running. Muted sage, deliberately not neon |
| `--sig-warn` (`--warn`) | `#c9a227` | Caution, near a limit |
| `--sig-stop` (`--danger`) | `#b3564b` | Error, destructive |
| `--sig-cool` (`--info`) | `#6e8ca0` | Cached, inert, informational |

Provider marks are muted into the palette (one source of truth,
`--provider-*-rgb`): claude = clay, openai = sage, xai = neutral mid, moonshot
= clay, bedrock = ochre, vertex = slate. No provider dot reads as a second
accent. Browser tab groups ride `tabgroup-1..8` (user data colours).

### Paper (`html.light`)

Field `#fbf7f0`, pane `#f4ede3`, raised `#ede4d6`, float `#eae0d1`, ink
`#1c1917` / `#4a423a`, hairline `rgba(28,25,23,0.10)`, signal colours
darkened for AA, ember tokens unchanged, `--ember-wash` drops to 0.04. Same
token names throughout.

### Variants and accents

`html.theme-warm` (deeper amber-cast ink) and `html.theme-carbon` (achromatic)
override only the surface ladder. Accent classes (`accent-clay` default,
`accent-ocean/sage/iris/ember/amber/rose/teal`) redefine the `--cd-ac*` group;
high-contrast forces its cyan (`#00e5ff`, near-black on-accent) or blue
(`#003dff`) OVER any accent class, flattens every gradient and glow, kills the
grain and the bloom, and collapses provider/sig hues onto the forced accent.
Derive any new accent-dependent value from `rgb(var(--cd-ac-rgb) / a)` at
usage time; never mint a new accent token.

---

## 3. Typography Rules

Three families, zero downloads: `--font-ui` (Inter), `--font-serif` (system
serif, the greeting ONLY), `--font-mono` (JetBrains Mono, instrument labels
and figures).

**Two weight rules, both non-negotiable:**
- Only **400** and **550** exist. There is no 600 and no 700 anywhere.
  `tailwind.config.js` remaps every named weight (`font-medium`,
  `font-semibold`, `font-bold`) onto those two steps, and prose `strong`
  renders at 550. (With the bundled static fonts, 550 rasterises at the
  nearest available face; the declared token is what the guard checks.)
- Emphasis is carried by **colour** (`--ember`) or by **family** (mono/serif),
  never by weight.

**Nothing in the application renders larger than 28px**, and the only 28px
thing is a `t-figure` number. That constraint kills hero headlines at the
token level.

| Role | Class | Size/line | Face | Use |
|---|---|---|---|---|
| Micro label | `.t-micro` / `.eyebrow` / `text-micro` | 10/12, +0.10em, UPPERCASE | mono 550 | pane bay labels, tick labels, timestamps, `QUEUED 2/3`, menu kickers |
| Meta | `.t-meta` | 11/16 | ui 550 | chip labels, tool names, orb labels |
| Body small | `text-caption`, `text-label` | 11 to 12 | ui 400 | dense rows, sidebar |
| Body | `text-body` | 14/22 | ui 400 | chat prose (in `--text-hi`), the workhorse |
| Title | `text-title` | 17/22, -0.01em | ui 550 | modal titles, sheet headers |
| Figure | `.t-figure` / `text-figure` | 28/30, tabular | mono 400 | the one big number per surface |
| Greeting | `.t-serif` / `text-display` | 22/30 | serif 400 | the empty-state greeting. Nothing else |

Rules: headings `text-primary`; long copy `text-secondary`; metadata
`text-tertiary`; instrument labels `text-muted` in mono. Numbers are
`tabular-nums`. The greeting is small, serif, mark-prefixed and rotating;
never `Good evening, <name>` at hero scale.

---

## 4. Component Stylings (with states)

Primitives live in **`src/components/ui/`** and are the ONLY sanctioned way to
render these controls: `Button`, `Input`, `Textarea`, `Select`, `Switch`,
`Checkbox`, `Badge`, `Spinner`, `Skeleton`, `EmptyState`, `ErrorState`,
`Toast`, `StateOrb`, `PaneHeader`, plus re-exported `Modal` and `Tooltip` and
the `cn` / `focusRing` / `focusRingInset` / `buttonClasses` helpers.

**Required states for every interactive component:** `default · hover ·
focus-visible · active/pressed · disabled (opacity 50) · loading (spinner,
aria-busy) · error (danger ring + message)`. Lists/data MUST provide
`skeleton (static) · empty · error` views.

**Focus is ONE rule, everywhere:** a 2px ember ring at the element's OWN
radius (`focusRing` from `ui/cn`), never an offset square. High-contrast keeps
its stronger outline.

- **Button** is a pill. `primary` = flat ember fill + inset top facet +
  `text-accent-foreground` (NEVER raw `text-white`, and NEVER a drop glow: a
  button is raised, not floating). `secondary` = elevated surface + hairline
  inset + lit facet. `ghost`, `danger` (soft stop fill). Sizes `sm h-7 · md
  h-9 · lg h-11`. Icon-only buttons MUST pass `aria-label`.
- **StateOrb**: the agent state's face. 12px on tabs, 16px inline, 28px in a
  pane header. States: `idle` (still, dimmed) · `listening` (2600ms breath) ·
  `thinking` (grain drifts) · `working` (fast drift + orbiting ember ring) ·
  `searching` (dashed ring) · `blocked` (stops dead in `--sig-stop`). Pair
  with a sentence-case label in the orb pill. Never a static coloured dot for
  a live process, never a generic spinner.
- **The border beam** (`.is-working` on any rounded container): a conic band
  of `--ember-hot` travelling the perimeter, 3200ms per lap, ONLY while a turn
  runs. The working container itself is lit; session tabs wear it while their
  session streams.
- **PaneHeader**: the 32px labelled band (mono micro label left, controls
  right, hairline bottom rule) that turns a box into an instrument bay.
- **Input / Textarea**: recessed well (`bg-input` + inset shadow),
  `rounded-md`, ember focus ring, danger ring + helper on error.
- **Select**: native select styled as a menu-trigger chip, same metrics.
- **Switch / Checkbox**: ember when on; recessed well when off.
- **Modal**: `Modal.tsx` only. `bg-overlay`, `rounded-2xl` (18px),
  `shadow-e4`, backdrop `black/60`.
- **Menus / popovers**: P3 float: `bg-overlay + shadow-e3 + rounded-xl`,
  `py-1.5`, an `.eyebrow` mono kicker per group, items `text-xs` with
  `hover:bg-bg-hover`. Opaque on purpose (readability over webviews).
- **Badge / Pill**: soft token fill + matching inset ring, `rounded-full`.
- **Skeleton**: `bg-elevated`, STATIC. Skeleton shimmer is banned.
- **EmptyState / ErrorState**: icon coin + one-line title + helper + ONE
  action.

### 4.1 Primitive conventions

- Import from the barrel: `import { Button, StateOrb } from '../ui'`.
- Each primitive exports its `...Props` and variant/size unions; reuse them.
- `className` is ADDITIVE (layout/spacing only), never a style override.
- Interactive primitives `forwardRef` + `displayName`; caller props spread
  FIRST so controlled attributes win.
- New look = new variant in the primitive's VARIANTS map, token classes only.
- Touch targets >= 44x44px on touch surfaces.

---

## 5. Layout Principles

- **Shell:** the field (`--ink-900` + grain lattice) runs edge to edge under
  everything. Title bar and session strip sit ON it, transparent, speaking the
  mono instrument voice. Three panes TILE on the field at `--radius-pane`
  14px with `--pane-gap` 8px seams and a `--pane-edge` 5px outer frame (the
  shipped tuning; do not change it).
- **Every pane is a labelled bay:** a 32px header with a `t-micro` mono
  UPPERCASE label at `--text-low` on the left (`BROWSER`, `CODE · main.ts`,
  the chat session header), controls right, hairline bottom rule. The browser
  bay label is injected by CSS (`.pane-float:has(...)`); chat and editor print
  their own. New panes use the `PaneHeader` primitive.
- **The void is clean flat ink**: the halftone
  grain lattice is retired; `--grain` resolves to `none`. The token and its
  consumers (`.app-shell-glow`, `.surface-lit`) remain wired so a future
  texture is one token change; high-contrast behavior is unchanged.
- **Spacing scale (Tailwind 4px base):** `1(4) · 1.5(6) · 2(8) · 3(12) ·
  4(16) · 5(20) · 6(24) · 8(32)`. Modal body `p-5`. Control gap `gap-2`.
- **Whitespace before dividers.** Hairlines only when space alone is
  ambiguous. Full-bleed hairline-separated rows, never card grids.
- **Alignment:** consistent left edges; mono micro labels above values;
  actions right-aligned in footers.

---

## 6. Depth and Elevation: four planes, and only four

| Plane | Surface | Radius | Shadow | Use |
|---|---|---|---|---|
| P0 field | `bg-base` (flat; grain retired) | 0 | none | the gap between panes |
| P1 pane | `bg-panel` | 14 | **none** (hairline ring + lit top facet via `--shadow-pane`) | the three panes. Panes TILE, they do not float |
| P2 raised | `bg-elevated` | 10 to 12 | `shadow-e2` | composer, cards, tool blocks, active pills (`.tab-raised` for chips: inset ring only) |
| P3 float | `bg-overlay` | 12 | `shadow-e3` (menus) / `shadow-e4` (modals) | genuine overlays. The ONLY things that cast |

**No box-shadow on anything that is not genuinely floating.** Buttons, chips,
tabs and rows get a hairline plus an inset top facet, never a drop shadow.
The lit-depth recipe (three layers, all agreeing on one light direction): the
inset top facet (`--hairline-lit`), an optional specular falloff gradient, and
the single ember bloom supplying ambient warmth.

Radius scale: `xs 6 · sm 8 · md 10 · lg 12 · xl 14 · 2xl 18 · pane 14 · pill
999`. `backdrop-filter` is permitted only on small short-lived P3 overlays,
never on the transcript, composer or panes.

**Motion tokens:** `--ease-quiet` (default: fast start, long settle) ·
`--ease-nav` (A to B) · `--ease-spring` (ONE overshoot: send + sheet) ·
`--ease-loop` (continuous only, never entrances). Durations: `--dur-instant`
90 (hover, press) · `--dur-quick` 160 (chips, focus, message enter) ·
`--dur-base` 240 (popover, expand, session switch) · `--dur-slow` 420 (pane
layout, sheet, meter sweep). Ambient loops: orb 2600ms, beam 3200ms, and they
exist only while a process runs. Respect `prefers-reduced-motion`: beams,
orbs and pulses die; transitions collapse.

**What must never animate:** existing transcript messages when a new one
arrives; anything on scroll; the pane layout during streaming; any idle
element; staggers past 6 items; typewriter reveals, skeleton shimmer,
parallax, confetti.

---

## 7. Do's and Don'ts

**Do**
- Use token classes / `var(--token)` for every colour, radius, shadow, motion
  value; both hex and `-rgb` forms in every theme block.
- Render controls via `src/components/ui/`; label every bay in mono micro.
- Draw every measurement as an instrument: track, fill, labelled endpoints,
  tabular mono figure.
- Give live state a face (StateOrb) and light the working container
  (`.is-working`).
- Keyboard-complete every flow; `aria-label` on icon-only controls; AA
  contrast in every theme block.

**Don't (the anti-slop contract, guard-enforced where possible)**
- No hero greeting headline; nothing above 28px.
- No equal-weight rounded card grid; hairline-separated rows instead.
- No decorative gradient fill: ONE bloom exists, at 6% alpha, behind the
  composer. A gradient that is not modelling light is banned.
- No blue or purple gradients anywhere.
- No emoji in application chrome; mono micro labels or SVG glyphs.
- No "LIVE" badges: live state is the orb, a 6px `--sig-live` dot, mono text.
- No box-shadow on anything that is not genuinely floating; panes tile.
- No glassmorphism on the hot path.
- No decorative motion; if it cannot answer "what is happening right now",
  delete it. No scroll-triggered reveals.
- No typewriter reveal, no skeleton shimmer, no parallax, no confetti.
- No adjacent font weights: 400 and 550 only.
- No icon-only control in a daily surface without a mono micro label or
  aria-label plus tooltip.
- No mid-grey surfaces: nothing painted between `#2E2A26` and `#6A625B`.
- No stagger past 6 items.
- No second accent hue: `--sig-*` carries meaning only, never decoration.

---

## 8. Responsive Behavior

- **Targets:** desktop (primary), tablet, phone (the Apex Mobile Portal PWA
  plus the in-app phone-view emulator 402x874 @3x).
- **Breakpoints (Tailwind):** `sm 640 · md 768 · lg 1024 · xl 1280`. Panes
  collapse to a single focused column on narrow widths; side panels become
  sheets/drawers.
- **Touch targets** >= 44x44px; hover-revealed controls have coarse-pointer
  fallbacks (the `(hover:none)` rules in index.css).
- **Phone home** is full-bleed hairline-separated rows (72px), each with a
  state orb, a `t-micro` mono sub-line, and a context arc. No cards.
- **Sheets** rise on `--ease-spring`; first 6 rows stagger 24ms; grabber
  36x4 in `--ink-500`.
- **Motion budget:** compositor-friendly properties only; loops only while a
  process runs; `prefers-reduced-motion` kills them.
- Missing provider quota shows as "not reported"; never infer it.

---

## 9. Agent Prompt Guide

**Before any UI work:** read this file. Match the dark-instrument EMBER look:
one warm light, four planes, mono-labelled bays, instrument-drawn
measurements, motion only as a readout. Build with tokens +
`src/components/ui/` primitives, cover every state, keep it keyboard- and
screen-reader-complete, verify at desktop and phone widths, and LOOK at the
result (self-test screenshots) before calling it done.

**Quick token reference**
- Ink: `void #0b0a09 · 900 #121110 (field) · 800 #171512 (pane) · 700 #1e1b18
  (raised) · 600 #262220 (float) · 500 #332e2a (border only)`
- Text: `hi #f5efe8 · mid #b3a79c · tertiary #9a8f84 · low #7c7269 · dim #544c46`
- Ember: `#cc785c · hot #e8946f · deep #8a4a34 · wash 6% · glow 28%`
- Signal: `live #7fa88c · warn #c9a227 · stop #b3564b · cool #6e8ca0`
- Radius `xs6 sm8 md10 lg12 xl14 2xl18 pane14 pill` · Shadows `e2 raised / e3
  float / e4 modal; panes NONE`
- Type: micro 10 mono / meta 11 / body 14 / title 17 / figure 28 mono /
  greeting 22 serif · weights 400 + 550 only
- Motion: quiet 90/160/240/420 · orb 2600 · beam 3200 · loops only while
  running

**Ready-to-use prompts**
- "Build `<Name>` as a primitive in `src/components/ui/`, token-only, EMBER
  four-plane depth (no drop shadow unless it genuinely floats), covering
  default/hover/focus-visible/active/disabled/loading, with aria labels.
  Match DESIGN.md."
- "Refactor this hand-rolled control to the `src/components/ui/` primitive.
  Preserve behavior; tokens only; no visual regression."
- "Draw this measurement as an EMBER instrument: track, fill, labelled
  endpoints, tabular mono figure, per DESIGN.md 1."

> EMBER uses warm light against dark surfaces, instrument iconography, clear
> activity states, illuminated working-container boundaries, and restrained
> serif accents. Avoid decorative shadows, LIVE badges, and blue/purple
> gradients. The `--cd-*` source names remain for compatibility; the values,
> geometry, and motion defined here supersede earlier specifications. Keep this
> file synchronized with `src/index.css` and `tailwind.config.js`.
