# Handoff: Kepler UI makeover (K25–K26), 3 December 2026

State: about 88 % of the makeover done. Last commit `016dc8079` on `backup/main`, gate green (3026 tests).

## The owner's rules
- Kepler is "Cursor for physical AI" and must look SOTA (OpenAI / Anthropic / Google Labs level).
- Minimal text. No explainer copy. One line, full sentence on hover.
- **Reference-first.** Run the reference apps from source, take real screenshots, port their real code (with licence notice). Never build UI from scratch, never use marketing screenshots.
  - References: T3 Code, OpenHands, OpenWork, Traycer, DeepSeek Harness, Magic UI, shadcn. Cursor is study only. ROBOTIS physical_ai_tools is excluded.
  - Sources are in `~/Desktop/kepler-refs/`. Findings so far are in `docs/design/reference-comparison.md`.
- Push only with `git push origin HEAD:backup/main`. Never weaken tests. CSS uses tokens only (`pnpm tokens:check`). Commit attribution: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## How to work
- Prefix commands with `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`. Node 20 breaks `tokens:check`.
- Build with `npx electron-vite build`, then capture with `npx electron scripts/capture-surface.mjs <outDir> <scene...>`.
  - Scenes include:
    - `demo-<station>-1280x800`, `demo-train-lower-1440x900`, `demo-project-lower-1440x900`
    - `pusht-{visualise,data,evaluate,replay}-1440x900`, `ab-evaluate-1440x900`
    - `pair-replay-1440x900`, `code-project-1440x900`, `settings-1280x800`
    - `light-demo-{train,code,replay,loop}-1280x800`, `hint-train-1280x800`, `state-partial-1280x800` (a running Home)
  - Scene options: `params`, `clicks`, `keys`, `hover`, `theme`, `runSentence`, `waitUntil`.
  - Debugging env vars: `KEPLER_BUTTON_AUDIT=1` writes every visible button's computed shape; `KEPLER_PROBE_JS='<expr>'` logs an expression evaluated in the page.
- Run `pnpm gate` before every commit. `tests/episode-budget.test.ts` is load-sensitive: rerun it alone before judging a failure.

## Built (see DESIGN.md: Components, Motion)
- **Buttons:** one system at the end of `design/kit.css`.
- **Hover label:** `design/hint.ts`. Shows for titles, icon-only controls, and any line cut short.
- **Long lines:** clamped to one line in `kit.css`. Scope lines hide under empty states (`shell.css`).
- **Effects:**
  - spotlight on cards (Magic Card)
  - working beam on Home's composer (Border Beam)
  - rise and settle motion
- **Synthetic test data:** `~/Desktop/kepler-refs/replay-pair`, for capture only (see its `SYNTHETIC.txt`).

## Left (the ~12 %)
1. **Visualise:** simplify the filter box (`DiscriminateBuilder`) and the three amber labels on the 3D view (`SpatialViewport`); give the empty right pane beside the table a purpose or remove it.
2. **Code:** drop or compact the page title and tab row so the workbench fills the screen like Cursor. The Bindings panel shows a stray input when no config is open.
3. **Record:** turn the "Press S to open a session…" hint into keycaps. The reason menu is a native `<select>`; a test guards that typing "d" in it never discards.
4. **Replay:** the cross-sim "coming soon" note is long, but a test requires it to stay visible. Redesign it as a compact badge that keeps the required text.
5. **Home:** the answer paragraph repeats the Reachability step's detail.
6. **Final check against the references:** capture each surface next to its reference (T3, OpenHands, OpenWork) and fix what's missing.
   - Cursor needs screen-recording permission for the Claude app (System Settings → Privacy → Screen Recording).
   - Figma needs the owner to authorise it via `/mcp`.

## K27 (3 December 2026)
Done: items 1–5 (Visualise, Code, Record, Replay, Home). Gate green, 3026 tests.
Not done: item 6. Re-run on 3 Dec: OpenHands `dev:mock` now stops at "Manage backends" (the MSW worker
also fails to register in the in-app browser); T3 Code `vp run dev` stays on its splash after pairing.
No reference frame was taken, so no side-by-side exists yet. Next: give OpenHands a mock backend entry
and check T3's websocket in its server log, then capture Home, thread and Settings against Kepler.
Also open: Visualise still has the long arrival line and the amber "sync assumed" chip.
