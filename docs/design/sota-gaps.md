# SOTA gaps: Cursor, Devin, Antigravity against Kepler (K29, 3 Dec 2026)

Frames: `docs/design/sota-frames/<app>/`. Taken live with computer use on this Mac, nothing signed
into, no prompt sent, no setting changed. Kepler's frames come from `scripts/capture-surface.mjs`
(`kepler/before/`, `kepler/after/`).

## What could and could not be captured

| App | Captured | Not captured, and why |
| --- | --- | --- |
| Cursor agents window (now branded "Grok Build Agents") | empty home with a draft, sidebar of repos → agents, finished run, work log open, error card, files-changed card, review diff pane, sidebar collapsed, settings, Agents settings | **typing / running**: starting a run spends money; the composer is click-only for this session |
| Devin agents view (`Agents view` in the top-left switch; the IDE view is the other one) | home composer, session list, row hover action, sidebar collapsed, settings, keyboard shortcuts | **a session thread**: the listed sessions are claude-acp sessions and need the folder trusted, which is a security setting and was declined; **running**: costs money |
| Antigravity (app) | home, finished thread with artifacts and subagents panel, missing-folder error card, review list, settings | **running**: costs money |
| Antigravity IDE | empty window with the Agent side panel (composer, history, model picker, "AI may make mistakes" foot) | history opened nothing with no folder; no folder was opened, since that would change its recent list |
| JetBrains Air | the "version expired" dialog only | the build is past its 60-day life and quits on Close; updating it would change the app |

## 1. Sidebar: what lives there

| Thing | Cursor | Devin | Antigravity | Kepler before | Gap | Fix (this round) |
| --- | --- | --- | --- | --- | --- | --- |
| Main list | Repos, each folding open to its **agents** | **Sessions**, newest first, two lines (title, relative time) | **Conversations** grouped under projects | Stations (Project, Code, Record…) and one "Recent runs" row | The agent's own work is not in the sidebar. Asking a task leaves no row. | **Tasks** list: every task asked is a row (status, title, time), click to reopen |
| Status on a row | red dot = error, cloud glyph, time | sparkle glyph per agent kind | blue unread dot | none | You cannot see from any page that a run is working or failed | Spinner while running, green done, red failed, amber refused |
| Row hover | actions appear (archive) | `···` appears | archive, pin, more appear | nothing | No row actions | Hover shows **Remove** (×) |
| Long titles | fade mask | ellipsis | ellipsis | ellipsis | — | fade mask on task titles |
| New | "New Chat" row at top | "New session" ⌘N | "New Conversation" | "New task" button, no shortcut | No accelerator | ⌘N |
| Back / forward | ← → in the title bar | ← → and ⌘[ ⌘] | ← → | none | Nothing to undo a jump between pages | ← → in the sidebar head, ⌘[ ⌘] |
| Next / previous | — | ⌥↑ ⌥↓ | — | none | — | ⌥↑ ⌥↓ step through tasks |
| Collapse | ⌘B / icon | icon | icon | ⌘B (K27) | — | already done |

## 2. Composer

| Thing | Cursor | Devin | Antigravity | Kepler before | Gap | Fix |
| --- | --- | --- | --- | --- | --- | --- |
| Above it | repo + machine pickers | Cloud / Local switch | project picker | mode pills inside | fine | — |
| While a run works | stays live: "Send follow-up"; Agents settings make it **Steer** or **Queue** | — | settings: **Queue** or Send immediately | the send button turns into a spinner and is disabled; nothing can be typed in for later | Blocks the person while the machine works | Type while running: the next task is **queued** ("Queued · starts next" chip with remove), and starts when the run ends |
| Stop | send becomes ■ | ■ | ■ | none | Cannot stop a run | Needs `cancelExperiment` from main (Capy); asked in `CAPY-UI-REQUESTS.md`. Not faked. |
| Hint line | "Use /review to…" under it | tip as placeholder | "Ask anything, @ to mention, / for actions" | none | — | none (owner: no explainers) |

## 3. The run as it streams

| Thing | Cursor | Antigravity | Kepler before | Gap | Fix |
| --- | --- | --- | --- | --- | --- |
| Header | "Worked for 16m 46s ›" folded | thinking folded | "Working 2/9 steps" open | — | keep |
| Future steps | never listed: rows appear as work happens | same | all nine listed up front, seven saying "waiting" | Reads as a form to fill, not work happening | While running, only done steps and the one in flight are listed; the count keeps "2 of 9" |
| Done steps | one summary line per group ("Edited 51 files, explored 21 files…  +534 −288") | same | name + full sentence | — | keep (sentence on hover already) |
| Fold on finish | folds | folds | folds (K26) | — | — |

## 4. Finished, review, error

| Thing | Cursor | Antigravity | Kepler before | Gap | Fix |
| --- | --- | --- | --- | --- | --- |
| Under the answer | 👍 👎 copy · "1mo ago" | copy 👍 👎 · "1mo ago" | "Last run 6s · sentence" foot line at the page bottom | No actions on the answer | Action row: **Copy**, **Review**, relative time |
| What changed | "55 Files Changed … Review" card, file rows with +/− | "12 files changed +28 −105 › Review" + Walkthrough artifact card | result card (rate, interval), failures, claim | No way from the answer to the evidence | **Review** opens the run in Evaluate; artifacts stay in the cards |
| Review surface | right pane: Changes / Desktop / Browser tabs, unified diff with folded unmodified lines | right pane: file list with +/−, spinner per file while loading | Code › Change (K28) diff; Evaluate for a run | fine for code | — |
| Error | card **above the composer**: title, one line, **Retry**, × | card above the composer: "Missing Folder", one line, × | red sentence inside the thread | No retry; the failure scrolls away | Error card pinned above the composer: title, one line (full on hover), **Retry**, × |

## 5. Settings

| Thing | Cursor | Devin | Antigravity | Kepler | Gap |
| --- | --- | --- | --- | --- | --- |
| Frame | full page, Back, searchable list | full page, breadcrumb, ⌘F search | sheet over the app | sheet, grouped list (owner's favourite) | Kepler has no search field: small, next round |
| Agent behaviour rows | Submit with ⌘↵, New messages (Steer), Queue, Usage summary, Auto-approve mode transitions | — | Permission preset, Plan review policy, Queued messages (Queue / Send immediately) | Models, MCP, Skills | No "while a run works" row: the queue above is default-on; a row can follow |
| Shortcuts page | — | full list, searchable, rebinding | Shortcuts page | none | next round |

## 6. Approvals

Cursor: "Auto-approve mode transitions" off → asks, skips if unanswered in 15 s. Antigravity: permission
preset (Turbo), plan review policy "Always ask". Devin: folder-trust dialog (Yes/No) before a session
can touch files. Kepler: consent sheet (⌘⇧E) and the agent's per-call rows. No change this round.

## 7. Every page, not only Home

| Page | What the SOTA apps would do there | Change this round |
| --- | --- | --- |
| All stations | the run's status is always visible in the sidebar | Tasks list is in the sidebar on every page, so a running or failed task shows from Code, Data, Train… |
| All stations | ← → history between pages | sidebar ← → and ⌘[ ⌘] |
| Data / Train / Code empty | one line, one action (K28) | unchanged |
| Project | rows carry their own action on hover; no second nav | capability rows open their station on hover; the duplicate station-button row is gone; import folded behind one button |
| Settings | search field | search over every row and section, ⌘F |

## K30 (overnight, 4 Dec 2026)

Each page was taken to whichever reference fits it: Cursor for Code and the palette (an editor), Antigravity for everything else (an agent manager). Done: first launch, Code, Connectors, Evaluate, Inspector, palette and ⌘K, agent tool-call rows, the name greeting, a light theme check, IPC sender validation, gate timing, Visualise header, Deploy and Record. Sheet: `sota-frames/kepler/before-after-k30.jpg`.

## K30 morning (4 Dec 2026, with the owner awake)

- Antigravity's running thread was read live (one read-only question, the owner's OK): Ask's thread now uses its values, and the stop square sits in the composer while the agent answers.
- A simulated robot (gym-pusht 0.1.8 in the repo's .venv) stands in for an arm: Record's connected state is built and captured; Record now names the real reason a connect fails.
- Final sweep of 24 frames (`sota-frames/kepler/r20`): Evaluate and Inspector insets, empty states at the column's edge, light-theme switch highlight, Data's Audit and Project's Run findings unboxed, Train's run preview without duplicates.

## Not done, honestly

- Nothing from the backlog is open. What a frame cannot show: Cursor's running screens were not captured (the owner chose Antigravity only), and a real arm on Record has not been tried.
- Air and Devin: dropped by the owner's call.
