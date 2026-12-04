# Overnight K30 — 4 Dec 2026, 00:05 → 10:05 EST

The owner is asleep and gave full authority: UI, features, connectors, MCP, skills, onboarding,
security, settings, customisation. Goal: Kepler at Antigravity / Cursor level on every page.

## Method (the one the owner confirmed works)
1. Read the reference's real values: Antigravity's live window over its DevTools port
   (`node <scratchpad>/cdp.mjs 58943 127.0.0.1:58950 <query.js>`, screenshots with `cdpshot.mjs`;
   if the port changed, `lsof -nP -iTCP -sTCP:LISTEN | grep -i antigrav`), Cursor's
   `/Applications/Cursor.app/Contents/Resources/app/out/vs/workbench/workbench.desktop.main.{css,js}`.
2. Rebuild the exact numbers in Kepler's own CSS (`src/renderer/src/design/antigravity.css`,
   `type.css`, `motion.css`); never copy their code.
3. Rewrite any rule or test that blocks it (deliberately, with a K29/K30 note), never weaken a
   behavioural check.
4. Capture (`npx electron scripts/capture-surface.mjs <dir> <scenes>`), look at every frame, fix.
5. `pnpm gate`, commit with the Claude trailer, `git push origin HEAD:backup/main`. One item per wake.

Rules: prefix commands with `export PATH=$HOME/.nvm/versions/node/v24.15.0/bin:$PATH`. Flaky timing
tests (mujoco-worker timeout, hub resume, episode-budget) pass alone; rerun the gate when only they
fail. Never sign in to anything, never spend money, never change the reference apps' settings.

## Backlog, in order (tick when done, add what you find)
- [x] First-launch page ("What is already here"): Antigravity onboarding look — left column, no amber
      box, sans paths, sentence case, one primary action.
- [x] Code station, Cursor-exact: explorer rows 22 px / 13 px, tab bar, breadcrumbs, the right
      column as a collapsible panel; Published models list tidied (no "74 unknowns" disclosures).
- [x] Settings: Cursor's General / Agents grouping read from its code; add Connectors (MCP presets:
      Hugging Face, GitHub, local filesystem) and a Skills gallery; keep the sheet the owner likes.
- [x] Evaluate (template is fine: the column is narrower beside the inspector) (title sits at the left, not in the 896 column; check `.station.evaluate`'s wrapper), then with data (pusht-evaluate scene): verdict as a big number card + list, Antigravity rows.
- [x] Record connected state and Deploy: page template, step list polish.
- [x] Visualise: header row with Filter pill on the right; 3D panel chrome (chips on the canvas).
- [x] Inspector: Antigravity right-panel look (section labels 12/450, rows 14/20, no boxes).
- [x] Command palette ⌘⇧P and ⌘K actions: Antigravity search pill look, grouped results, keys right.
- [x] Agent thread: tool-call rows like Cursor's ("Read file", "Ran command") with icons, folded.
- [x] Onboarding (name asked on the first launch; folder and robot already there): a 3-step welcome (name, folder, robot) setting `appearance.name`.
- [x] Light theme pass on every page (Train, Evaluate, Code, Data, Settings checked; holds).
- [x] Security (sender validation on every IPC channel; Filesystem connector needs an open project; CSP strict): review new IPC (`kepler:experiment:cancel`) and settings writes; CSP check.
- [x] Performance: episode table holds its frame budget alone (3/3); the gate now runs the three timing tests serially after the parallel suite, so they measure Kepler and not the machine's load.
- [x] Docs: update DESIGN.md and sota-gaps.md with what changed; before/after sheet at the end.

- [x] Slash skills: `/` in Home's composer lists the saved skills (Cursor's suggest values) and asks the agent to run the chosen one through `run_skill`.
- [x] Skills gallery in Settings (Antigravity's Customizations: featured card, two-column rows with an add).
- [x] Record covers the window (no ghost of the page beneath at its sides); page titles share the column's left edge.
- [x] Train's Fit page as sections (no cards): hypothesis and run side by side, checkpoints and metrics under a full-width hairline.
- [x] Ask thread at Antigravity's running values (read live from a real answer): question bubble, plain answer, no label, copy under it, stop square in the composer.
- [x] Record with a fake robot connected (no hardware): a simulated rig so the connected state can be built and captured.

## Log
(append one line per wake: time, item, commit)
- 00:30 first launch in Antigravity's manner (template, glow, pill notice, borderless rows, pill actions)
- 00:45 Code after Cursor's workbench values (22 px rows, 35 px tabs and titles, hover guides, model list rows with hover acts)
- 01:00 Connectors: GitHub and a project-scoped Filesystem beside Hugging Face, each with one line, outline Add; capture scene settings-connectors
- 01:30 Evaluate verdict as Antigravity's featured card (delta large, facts in one row, status pill), Suites flattened
- 01:50 Inspector as Antigravity's side panel (no single-tab strip, 12/450 labels, rows without rules, one ground)
- 02:20 Palette at Cursor's quick-input numbers (580, 8 px, ring and layered shadow, 32 px rows); ⌘K actions filled current row, ⌘K glyph
- 03:00 Agent thread tool calls as Cursor's lines (icon, verb, target, time; output folded; blocked in red)
- 03:30 First launch asks what Kepler should call you; Home greets by it
- 04:00 Light theme checked on five pages (holds); Train's side note unboxed; Vocabulary lines in sentence case
- 04:30 Security: every IPC channel answers only Kepler's own page (guardedIpc at the one registrar); Filesystem connector refuses without a project
- 05:00 Visualise: Filter pill in the header row, opening as a floating panel
- 05:20 Gate: timing tests (episode budget, MuJoCo timeout, hub resume) run serially after the suite; same 3,100 tests, no flakes
- 06:00 Deploy sits in Train's column under the Fit | Deploy switch (no second title or inset); Record with no robot is a left-aligned empty state on the page ground
- 06:20 Docs: DESIGN.md gains the Cursor layer and K30 page rules; sota-gaps.md the K30 round and an honest not-done list; before/after sheet of 14 pages (before-after-k30.jpg)
- 07:00 Slash skills in Home's composer: `/` opens the skill list above the box, arrows and Enter pick, sending runs it through the agent's run_skill; capture scene slash-skills
- 07:30 Skills in Settings as Antigravity's Customizations gallery: two columns, tile, name and source, one line, a round + that puts /id in Home's composer; capture scene settings-skills
- 08:00 Record's layer covers the whole window with its content in the 896 column (the page beneath no longer ghosts at the sides); titles lose their 4 px inset and share one edge with the content
- 08:30 Train's Fit page as Antigravity's sections: the four cards gone, Run's heading at Hypothesis's size, notes on the column edge, Checkpoints and Metrics under full-width hairlines
- 09:10 Ask thread after Antigravity's live thread (one read-only question sent with the owner's OK): #131317 bubble r20, answer 14/22.75 unlabelled, copy row, the stop square in the composer while it answers; frames antigravity/thread-*.jpg
- 09:05 Record: a refusal the rig process prints before exiting is now the sentence shown (was "exited (2)"); it reads as one caption line under "No robot connected"; capture scene record-connected (simulator via KEPLER_RIG_PYTHON; still needs gym-pusht in .venv)
- 09:30 Record connected, built on the simulated rig (gym-pusht 0.1.8 + gymnasium 1.0.0 added to .venv with the owner's OK; numpy left at 2.5.5): no card, verdict as headline, rig line left and actions right, nine checks as rows without rules; capture uses .venv automatically

- 10:00 Final sweep of 24 frames (r20): Evaluate suites and empty states on the column edge, Inspector lines on one inset, the switch highlight re-reads its colour on a theme change, Audit and Run findings unboxed, Train's preview drops the duplicate line and 'in .'; docs and the before/after sheet refreshed
