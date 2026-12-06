# Claude Design reference for Apex

This research is reference only. `DESIGN.md` is the sole design authority for shipped Apex UI and overrides every conflict in this file. The notes below preserve the Claude brand research that informed earlier design work.

## The mechanism (what "Claude design system" actually is)
Anthropic ships **Claude Design (beta)** (canvas at claude.ai/design, sidebar in the Claude
desktop app) + a Claude Code command **`/design-sync`**: "pull your design system into your
repo, or push what you've built back into Claude Design" (blog:
claude.com/blog/claude-design-stays-on-brand-for-daily-work). There is NO downloadable npm
package / Figma kit, and the real fonts (Styrene A/B, Tiempos, Copernicus) are commercially
licensed (Commercial Type / Klim) — cannot be bundled. So integration = reconcile Apex's
tokens with Claude's publicly-observable language + free-licensed substitutes. Apex's
`DESIGN.md` (clay-ink) is Apex's own `/design-sync` artifact; THIS file is the Claude target.

## Real Claude brand tokens (verified from claude.com CSS, 2026-07-01)
- **Signature accent (clay/coral):** `#c46849` (claude.com `--heroes-accent`); brand family
  spans Crail `#C15F3C` → `#c96442` → book-cloth clay `#da7756`. Apex `--accent #cc785c` sits
  DEAD CENTER of this — already correct, DO NOT change it.
- **Warm paper (light):** Pampas `#F4F3EE`, cream `#FAF9F5` / `#F0EEE6`. Apex `--bg-base
  #faf8f3` ≈ match. Keep.
- **Warm neutral gray:** Cloudy `#B1ADA1` (neutrals are warm-tinted, never cold zinc).
- **Error text:** `#df6666`.
- **Illustration swatch palette (named):** clay, coral, peach, plum, olive, cactus, sky, fig,
  oat, heather, mineral. The Claude sunburst logo mark is filled with `--swatch--clay`.
- **Dark ladder (claude.com):** bg gray-950 → gray-900 → gray-850; fg gray-050 → gray-400 →
  gray-500; border gray-600. Primary button (dark) = WHITE bg (`gray-050`) + near-black text.
- **Radius:** generous — pill buttons, ~12-16px cards, ~20px+ containers (`--radius--large`,
  `--radius--main`).
- **Elevation:** soft, low-spread, slightly warm shadows; tooltip = `0 4px 24px rgba(0,0,0,.05)`.
  Depth comes from LIGHT (soft shadow + top highlight), not hard 1px outlines.
- **Type:** serif display (Tiempos/Copernicus) + grotesque UI (Styrene). Line-height 1.6.
  Free substitutes for the display serif: **Fraunces** (variable, optical-size — closest),
  Newsreader, or Source Serif 4. Body stays Inter/grotesque.
- **Motion:** gentle ease, micro press-scale, hover-lift, subtle translucency = the "iOS-smooth"
  feel. Button transitions box-shadow/background/color ~100ms ease-in-out; press ~50ms.

## The Claude sunburst logo (real SVG path, from claude.com nav)
The iconic asterisk/sunburst mark (fill `--swatch--clay` #c46849), viewBox `0 0 125 125`:
```
M54.375 118.75L56.125 111L58.125 101L59.75 93L61.25 83.125L62.125 79.875L62 79.625L61.375 79.75L53.875 90L42.5 105.375L33.5 114.875L31.375 115.75L27.625 113.875L28 110.375L30.125 107.375L42.5 91.5L50 81.625L54.875 76L54.75 75.25H54.5L21.5 96.75L15.625 97.5L13 95.125L13.375 91.25L14.625 90L24.5 83.125L49.125 69.375L49.5 68.125L49.125 67.5H47.875L43.75 67.25L29.75 66.875L17.625 66.375L5.75 65.75L2.75 65.125L0 61.375L0.25 59.5L2.75 57.875L6.375 58.125L14.25 58.75L26.125 59.5L34.75 60L47.5 61.375H49.5L49.75 60.5L49.125 60L48.625 59.5L36.25 51.25L23 42.5L16 37.375L12.25 34.75L10.375 32.375L9.625 27.125L13 23.375L17.625 23.75L18.75 24L23.375 27.625L33.25 35.25L46.25 44.875L48.125 46.375L49 45.875V45.5L48.125 44.125L41.125 31.375L33.625 18.375L30.25 13L29.375 9.75C29.0417 8.625 28.875 7.375 28.875 6L32.75 0.75L34.875 0L40.125 0.75L42.25 2.625L45.5 10L50.625 21.625L58.75 37.375L61.125 42.125L62.375 46.375L62.875 47.75H63.75V47L64.375 38L65.625 27.125L66.875 13.125L67.25 9.125L69.25 4.375L73.125 1.875L76.125 3.25L78.625 6.875L78.25 9.125L76.875 18.75L73.875 33.875L72 44.125H73.125L74.375 42.75L79.5 36L88.125 25.25L91.875 21L96.375 16.25L99.25 14H104.625L108.5 19.875L106.75 26L101.25 33L96.625 38.875L90 47.75L86 54.875L86.375 55.375H87.25L102.125 52.125L110.25 50.75L119.75 49.125L124.125 51.125L124.625 53.125L122.875 57.375L112.625 59.875L100.625 62.25L82.75 66.5L82.5 66.625L82.75 67L90.75 67.75L94.25 68H102.75L118.5 69.125L122.625 71.875L125 75.125L124.625 77.75L118.25 80.875L109.75 78.875L89.75 74.125L83 72.5H82V73L87.75 78.625L98.125 88L111.25 100.125L111.875 103.125L110.25 105.625L108.5 105.375L97 96.625L92.5 92.75L82.5 84.375H81.875V85.25L84.125 88.625L96.375 107L97 112.625L96.125 114.375L92.875 115.5L89.5 114.875L82.25 104.875L74.875 93.5L68.875 83.375L68.25 83.875L64.625 121.625L63 123.5L59.25 125L56.125 122.625L54.375 118.75Z
```

## The sweep spec (prioritized, low→high risk; from the design recon)
Apex color identity is ALREADY correct — the "static/square/meshed/not-iOS-smooth" feeling is
4 token-level fixes, NOT a color/rewrite. Ship P1+P2+P3 together (one token+Button pass).
- **P1 Motion (Button.tsx):** `transition-colors` → `transition-[colors,transform,box-shadow]`
  + `active:scale-[0.97] motion-reduce:active:scale-100`; primary `hover:shadow-e2`. Clickable
  cards: `hover:-translate-y-px`. Kills "static."
- **P2 Dark surface separation (index.css dark):** widen luminance ladder — `--bg-panel
  #141416→#161619`, `--bg-elevated #1d1d20→#212126`, `--bg-overlay #252528→#2a2a30`,
  `--border-subtle #1f1f22→#242429`; add panel top-highlight to `--shadow-e1: 0 1px 2px
  rgba(0,0,0,.32), inset 0 1px 0 rgba(255,255,255,.03)`. Update `*-rgb` triplets. Kills "meshed."
- **P3 Softer two-layer shadows (index.css):** `--shadow-e2/e3/e4` → ambient + contact +
  inset top-highlight (e.g. e2: `0 1px 2px rgba(0,0,0,.30), 0 6px 16px rgba(0,0,0,.34), inset
  0 1px 0 rgba(255,255,255,.04)`). Light: soften spread. Adds "depth."
- **P4 Radius:** align tailwind fallbacks to real index.css (`7/10/16/22`); add `--radius-2xl:
  28px` + `2xl` in tailwind for hero/empty/composer. Button `md` → `rounded-lg`.
- **P5 Padding:** Modal body `p-5→p-6`; EmptyState/ErrorState +1 step; Button md `px-3.5→px-4`.
- **P6 Display serif (biggest "feels like Claude", medium risk — opt-in, LAST):** add ONE free
  serif (Fraunces) as `--font-display` for HEADINGS ONLY (hero/empty-state/modal H1, 22-28px);
  never body. Fallback Georgia, serif.

## Model / provider logos (legit, requested)
Small MONOCHROME marks as neutral source-tags (16px, `text-tertiary`, currentColor, NOT
recolored into the accent), `aria-hidden` with model name as the label. `src/components/logos/`.
- Claude/Anthropic: use the sunburst mark above as a neutral provider identifier
  beside Claude sessions.
- OpenAI/Codex: openai.com/brand (official blossom mark).
- Grok/xAI: x.ai official assets.

## Mobile-portal site bugs (specs from the site recon — desktop = electron/, phone = mobile-portal/)
- **Bug 1 Codex usage missing (~15 lines, desktop only):** `computeUsageWindowsLite()`
  (main.ts:28210) parses ONLY anthropic-ratelimit-*; append `parseOpenAIRateLimitWindows(
  lastOpenAIUsage)` (src/lib/usageWindows.ts:129) as `codex-5h`/`codex-weekly` with a
  `provider:'codex'` label, and call `mobilePortal.pushUsage(...)` where `lastOpenAIUsage`
  updates (main.ts:22306, 23004). Phone renders generic windows already — no phone change.
- **Bug 2 Account switch (new protocol, both sides):** add `listAccounts`/`switchAccount` to
  PortalDeps (mobilePortal.ts:78) + wire in buildMobilePortalDeps (main.ts:26140) to
  accounts:list/switch; add `accounts.list`/`account.switch` relay cases (re-sendCapabilities
  + pushUsage after switch); phone drawer Account section (app.js ~1492) + `accounts.state`
  handler (~app.js:572). CAVEAT: desktop has ONE activeId → switch is global (moves desktop's
  account too); per-session pinning is a deeper change.
- **Bug 3 Send lag / "takes a minute":** the USER bubble echo is fine; the AGENT doesn't start
  because a cold NON-active session must bootstrap a hidden BackgroundSenders pane before the
  turn fires, gated by a 300ms poll (BackgroundSenders.tsx:44) + a 1000ms queueDrain backstop
  (queueDrain.ts:187). Fixes: (a) push a `send.ack`/`session.updated streaming:true` the moment
  the desktop accepts the message (App.tsx:1191 / main.ts:26286) so the phone's "working" state
  is confirmed; (b) event-driven drain (call drainSession when hasSender flips) or cut the polls
  to ~150-250ms while a remote send waits; (c) warm senders proactively for all sessions on app
  start so the first phone message skips the hidden-pane bootstrap.
