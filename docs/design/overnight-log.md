# Overnight K25 log (3 December 2026, 08:25 to 09:30 EST)

The owner is asleep. A session job wakes the work every 30 minutes until 09:30 EST. Each entry says
what changed, how it was checked, and the commit.

## Queue (top first)

1. ~~Evaluate with a comparison loaded~~ (done 08:49)
2. ~~Record keys and reason select~~ (done)
3. ~~Inspector unknown rows~~ (done)
4. ~~Visualise filter builder~~ (done)
5. ~~Project Rescan on the jump-chip row~~ (done)
6. ~~Agent pane round send~~ (done)
7. Tooltips: T3 Tooltip on the collapsed rail's icons and every icon-only button.
8. Replay with a real pair (no fixture yet: two evaluations with a shared seed prefix).
9. One button system: retire the legacy station buttons for T3 `Button` variants.
10. Light theme and 1280 pass on Train, Code and Replay.

## Done
- 08:32 — Record: Start / Keep / Discard / Why in sentence case; the reason select styled as a T3 trigger (kept native, because its test guards that typing "d" in it never discards). Inspector and Data table: "not measured" drawn as a quiet dash, words kept in the accessible name. Inspector empty note cut to one line. `expectation-gate` test pinned to 27 Nov 2026 (its fixture date + 1 day): the calendar had made it overdue. Gate 3022 passed. Commit on backup/main.
- 08:40 — Visualise: filter as a compact bar (label voice above, T3-trigger selects, "Score filter"), explanation folded to one line, facts line shows the dataset's last two path parts (hub ids stay whole). Gate 3022 passed. Commit on backup/main.
- 08:42 — Motion: stations rise 4 px into place on open; Settings, the palette and the actions list settle from 98 % over a fading scrim; tokens only, off under reduced motion. Gate 3022 passed. Commit on backup/main.
- 08:45 — DESIGN.md: Layout, Components, Motion and Reference apps rewritten for what is built. Commit on backup/main.
- 08:49 — Evaluate with the honest A/B comparison: metric-row verdict, card matrix with pass/fail dots, new ab-evaluate capture scene. Gate green. Commit on backup/main.
- 08:53 — Evaluate preflight as chips; light Evaluate and Settings checked (both clean). Gate green. Commit on backup/main.
- 08:59 — Train lower panels: shelf absence said once and quietly, lanes legend only with lanes, fit hint grey. New demo-train-lower scene. Gate green. Commit on backup/main.
- 09:04 — Train run folder shortened (full path on hover); Project import caveat muted. Gate green. Commits on backup/main.
- 09:08 — Agent pane: round arrow send like Home, Stop hidden until a run works. Gate green. Commit on backup/main.
- 09:12 — Agent pane keyless card: one short line under its title (the constant's full wording on hover). Gate 3022 passed. Commit on backup/main.
- 09:19 — Project: Rescan on the station-chip row, right-aligned. Captured demo-project-lower. Gate green. Commit on backup/main.

## Final summary (09:20 EST)
The hour's loop is stopped. Pushed to backup/main: Record keys, Inspector and Data dashes, the Visualise filter bar, open and settle motion, the DESIGN.md rewrite, Evaluate (verdict, card matrix, preflight chips), Train's lower panels and run folder, the Project caveat and Rescan row, and the Agent pane's round send and one-line keyless card. Every commit passed the full gate (3022 tests).
Still queued: 7 tooltips on the collapsed rail and icon-only buttons; 8 Replay with a real pair (needs a fixture); 9 one button system; 10 a light-theme and 1280 pass on Train, Code and Replay.

## K26, 3 December 2026 (owner awake, one-shot pass)
- One button system across every station (28 px / 8 px radius, one hover, one press; small size in rows; disabled primary drops its fill). Measured: 503 buttons in 54 shapes before; the action buttons now share three.
- One hover label for the window (titles, icon-only controls, any line cut short).
- Train before its first attempt: no gap, no untouched refusals. Top bar keeps the breadcrumb whole at 1280.
- Code: model rows, centred empty editor, idle probe line hidden.
- Replay with a real pair (capture-only synthetic copy of the demo in `~/Desktop/kepler-refs/replay-pair`): filled interval spans, axis aligned to the bars, keycap hints.
- Home: examples fill the row, one-line promise, the working beam.
- Evaluate matrix quiets agreeing rows. Data and Inspector lose their explainers and the hard-coded build-step block.
- Light theme checked on Train, Code, Replay and Home.
