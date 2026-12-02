# Kepler UI redesign brief (start only after docs/LAUNCH-PLAN.md is 100% done)

## Goal
Kepler's interface is currently a 1/10 next to Cursor's 10/10. Redesign the whole look and feel (layout, colour, type, components, motion, density) so Kepler looks like it came out of a top AI lab or a unicorn devtools company. This is a visual and interaction overhaul: features, data flow and tests keep working.

## Bar
Cursor, Linear, Figma, Vercel, Raycast, Arc. Calm, dense, precise, fast. No decoration that doesn't do a job. No "AI slop": no gradient blobs, no glassy cards everywhere, no emoji, no generic dashboard tiles, no badges without meaning.

## Phase 0: learn from open-source IDEs (before any design work)
1. Clone (shallow, into ~/.capy/work/oss-ui, never into the repo) the open-source agent IDEs and editors with the best UI: OpenHands, the DeepSeek coding harness, Zed, Void, Continue, Cline, and any other well-regarded open-source IDE you find.
2. For each, check the licence first. MIT, Apache-2.0 and BSD code may be reused: copy components, tokens, layouts and patterns directly, keep their copyright and licence notices, and record every reuse in docs/licenses.md. GPL, AGPL or unclear licences: study only, never copy code.
3. Write docs/design/oss-study.md: for each project, what its UI does better than Kepler (sidebar, panels, chat and agent views, diff review, command palette, tokens, motion), the exact file paths of the code worth taking, its licence, and screenshots.
4. Pick the reusable pieces (component library, token system, layout shell) that can make Kepler look like Cursor or Codex quickly, and list them as candidates for Phase 2.

## Phase 1: research and direction (no code)
1. Study the reference apps above (their public sites, docs and screenshots). Write docs/design/references.md: for each, the specific things worth taking (sidebar density, tab bar, command palette, type scale, colour use, empty states, motion), with the source link.
2. Audit every current Kepler screen with screenshots at 1440 and 1280 (`pnpm capture`, fix it first if it's broken). Write docs/design/audit.md: what makes each screen look cheap, concretely.
3. Propose two distinct directions as static HTML mockups of three screens (Project, Code with physical lie diagnostics, Compare) in design-mockups/v2/. Same content, different visual systems.
4. Stop and write REDESIGN-REVIEW.md asking the owner to pick a direction, with screenshots of each mockup beside the matching Cursor and Codex screens. Don't build until the owner picks.

## Phase 2: design system (after the owner picks)
1. Tokens in one place: colour (dark first, light second, one accent, semantic success/warning/danger/info), type scale (one UI font, one mono), spacing on a 4 px grid, radii, borders, elevation, motion durations and curves.
2. Core components rebuilt on the tokens: button, icon button, input, select, tabs, sidebar item, tree, table with virtualisation, panel and dock, toolbar, command palette, menu, tooltip, dialog, toast, badge, empty state, skeleton, status bar, split panes.
3. A component gallery screen (dev only) showing every component in every state. tokens:check and pages:check extended to forbid raw colours and spacings outside tokens.

## Phase 3: apply, one screen at a time
1. The shell first (sidebar, context bar, docks, status bar, palette).
2. Compare (the demo screen) to a 10/10, screenshot it, and record it in REDESIGN-REVIEW.md for the owner.
3. Then Project, Code, Simulate, Inspect, Data, Train, Deploy, Agent, Settings, onboarding.
4. Every screen in its nine states (empty, loading, partial, missing asset, invalid config, offline, failed, cancelled, done).
5. Motion: short, purposeful, reduced-motion respected. Keyboard first everywhere.

## Quality gate per screen
- Screenshot at 1440 and 1280, light and dark, before and after, in docs/design/screens/.
- No raw colours or spacings, WCAG AA contrast, visible focus rings, 60 fps scroll, no layout shift.
- Typecheck, full suite and all guards green. No tests weakened.

## Rules
Same hard rules as the launch plan: never invent results, never weaken tests, no reset/force/clean, push only to backup/main, simulation-only claims stay. Use up to 5 crew members with separate file ownership. Read STEER.md at every step.
