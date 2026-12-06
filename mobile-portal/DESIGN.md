# Apex Mobile Portal Design Standard

Purpose: the mobile portal is a pocket command surface for the desktop app. It should feel like a calm, premium operator console: dense enough for real work, clear about agent state, and easy to drive with one thumb.

## Research Notes

- Microsoft HAX: AI UI must set expectations, show current system state, support efficient correction, and improve over time. Source: https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/
- Google PAIR Guidebook: useful AI products need user-centered framing, feedback loops, and graceful failure states. Source: https://pair.withgoogle.com/guidebook/
- NN/g AI design guidance: AI-era products should move from single fixed flows to adaptive frameworks focused on user outcomes. Source: https://www.nngroup.com/articles/designing-ai-study-guide/
- WCAG 2.2: keep focus visible, avoid obscuring focused controls, and preserve practical target sizes. Source: https://www.w3.org/TR/WCAG22/
- Apple HIG sheet pattern: use sheets for contained decisions or short tasks, then return the user to the parent context. Source: https://developer.apple.com/design/human-interface-guidelines/sheets

## Product Feel

- The first screen is the actual working surface, not marketing.
- Prioritize live state: online/offline, working/new/idle, model, effort, workspace, context, update status.
- Avoid generic "AI slop": no decorative blobs, no fake complexity, no wallpaper effects that make text harder to read.
- Use restrained depth: hairline borders, soft shadows, quiet materials, and a few meaningful accents.
- Motion should confirm state changes, not decorate them. Reduced-motion users get the same information without animation.

## Mobile Rules

- Treat 44px as the minimum practical touch target, even when the visible chip is smaller.
- Prefer bottom sheets for session controls, usage details, account usage, update status, and other contained tasks.
- Keep text readable under narrow widths. Labels may truncate, but numbers and action labels must not collide.
- Never disable zoom globally. Prevent accidental iOS input zoom with 16px inputs instead.
- Context displays must distinguish context-window occupancy from token traffic. Never let cached billing totals render as impossible context occupancy.

## Agent UI Rules

- Show what the agent is doing, what is queued, and what needs the operator.
- Human controls stay close to the live state: steer/queue, stop, approve/deny, update/restart.
- When the app estimates or clamps a metric, say so plainly in the relevant sheet.
- New orchestration features should advertise capability without hiding control or making irreversible actions easier.
