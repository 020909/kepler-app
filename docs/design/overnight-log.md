# Overnight K25 log (3 December 2026, 08:25 to 09:30 EST)

The owner is asleep. A session job wakes the work every 30 minutes until 09:30 EST. Each entry says
what changed, how it was checked, and the commit.

## Queue (top first)

1. Evaluate with a comparison loaded (find a fixture comparison, add a capture scene, restyle).
2. Record: T3 select for the discard reason, sentence-case Start / Keep / Discard.
3. Inspector: fold the "not measured" rows into one line; keep only what is known.
4. Visualise filter builder: T3 selects, the explanation behind a disclosure.
5. Design review vs Cursor, T3 Code and OpenHands per screen; write the findings here and fix.
6. Motion: station switch, dialog and drawer enter and exit, tooltips on icon buttons, skeletons.
7. Buttons and shapes: one button system across every station (T3 Button everywhere).
8. DESIGN.md rewritten for A3 and the reference apps.
9. Light theme and 1280 pass on every screen.

## Done
- 08:45 — Record: Start / Keep / Discard / Why in sentence case; the reason select styled as a T3 trigger (kept native, because its test guards that typing "d" in it never discards). Inspector and Data table: "not measured" drawn as a quiet dash, words kept in the accessible name. Inspector empty note cut to one line. `expectation-gate` test pinned to 27 Nov 2026 (its fixture date + 1 day): the calendar had made it overdue. Gate 3022 passed. Commit on backup/main.
- 08:40 — Visualise: filter as a compact bar (label voice above, T3-trigger selects, "Score filter"), explanation folded to one line, facts line shows the dataset's last two path parts (hub ids stay whole). Gate 3022 passed. Commit on backup/main.
- 08:50 — Motion: stations rise 4 px into place on open; Settings, the palette and the actions list settle from 98 % over a fading scrim; tokens only, off under reduced motion. Gate 3022 passed. Commit on backup/main.
