# Reference apps, run from source and compared per surface

Each app was installed from its own repository in `~/Desktop/kepler-refs` and run locally; the notes
below are from the running app and the file that draws each surface. Licences are checked in each
repo: T3 Code MIT, OpenHands MIT, OpenWork MIT outside `/ee`, Traycer MIT, DeepSeek Harness MIT,
ROBOTIS physical_ai_tools Apache 2.0. Cursor is closed: studied from the installed app, never copied.

## OpenHands (`npm run dev:mock`, MSW mock backend, usage data declined)

Run: 2 December 2026, port 3101. Mock conversations do not stream messages (they need the agent
server's websocket), so the thread view is read from code, not from a frame.

| Surface | What it does | File |
| --- | --- | --- |
| Sidebar | Search commands ⌘K at the top; New Chat, Customize, Automate, Projects; conversations with a status dot, a project tag and a relative time on the right; a collapsible **Getting started** checklist with progress ("3 complete"); the backend's status dot and a settings button at the foot | `src/components/features/sidebar/` |
| Home | A setup banner with its own action ("Set up LLM"); the question; one line under it; a **Code / Automate** mode switch above the composer; the composer with `+`, a model picker, mic and send; launcher chips under it (Open Workspace, Plugins); a 220 px **Recommended** card rail | `src/components/features/home/home-chat-launcher.tsx` |
| Settings | A full page, not a dialog: a section list with icons (Agent, LLM, Model Router, Agent Context, Verification, Runtime, Application, Secrets, Experimental) and a version card under it; each page a title, one line, then lists with their actions on the right and a dashed empty box | `src/components/features/settings/`, `src/routes/settings*` |

Strongest here: **home** (mode switch, launchers, recommended rail, setup banner) and the **sidebar's
getting-started checklist and status foot**.

## T3 Code (`vp run dev --home-dir <refs>/t3-home --no-seed`, local pairing URL, Replay (dev) provider)

Run: 2 December 2026, web on 5733, server on 13773. The thread is a real turn from T3's own `Replay
(dev)` provider ("Showcase" scenario), which streams a recorded transcript and calls no paid model.
T3's MIT licence covers the code only; its name, logo and "visual trade dress" are reserved
(`TRADEMARK.md`), so Kepler takes components and patterns and keeps its own look and mark.

| Surface | What it does | File |
| --- | --- | --- |
| Sidebar | Search with folder and new-thread icons; threads with the project chip, the title, the machine and a relative time; a "Settled" fold at the foot with a count; settings, source control, history and usage icons in a footer row | `apps/web/src/components/Sidebar.tsx` |
| Thread | The person's message as a right-aligned bubble; **"Worked for 5.9s ›"** folded above the answer, opening to one-line rows with an icon each (a thought, "Tasks 3/3", "Read server/package.json", "Changed 1 file and ran 1 command"), each with a chevron to open; **no per-step time**, one timestamp for the turn; the answer as markdown — a heading, bullets, a code block with its own toolbar, a table — and a copy button | `apps/web/src/components/chat/TimelineWorkGroupRows.tsx`, `ThreadTimeline.tsx`, `MessagesTimeline.tsx` |
| Right panel | A floating card: the machine, "Open in Cursor", project scripts, the branch, Commit, and "Changes vs origin/main +0 −0" | `apps/web/src/components/chat/ThreadDetailsPanel.tsx` |
| Composer | "Ask anything. @ files, $ skills, / commands"; attach on the left; the model chip, mic and a round send on the right | `apps/web/src/components/chat/ChatComposer.tsx` |
| Model picker | A provider icon column on the left (favourites first), a search, the model list with a star per row, and an **Effort** panel on the right | `apps/web/src/components/chat/ModelPickerContent.tsx`, `ModelPickerSidebar.tsx` |
| Settings | A large sheet over the app: a searchable section list (`/` to focus) grouped under Agents, Code and Connections; a "Settings / General" breadcrumb with "Restore device defaults" and close; grouped cards of rows, each a title, one line, and a switch or select on the right | `apps/web/src/components/settings/` |

Strongest here: **thread** (the folded work log with one-line steps and no step times), **model
picker**, and **settings**.

## OpenWork (desktop release v0.18.75, `openwork-mac-x64-0.18.75.dmg`, notarized by Different AI inc.)

The web UI on its own stops at "Starting OpenWork" without its Electron host, so the official signed
release was run and driven over Chrome DevTools (`--remote-debugging-port`). Nothing was signed into
and no setting was changed; the providers seen were already configured on this machine.

| Surface | What it does | File |
| --- | --- | --- |
| Frame | The main content in an **inset rounded panel** inside the window frame; the sidebar and top bar sit on the frame | `apps/app/src/react-app/` |
| Sidebar | Brand, search and notifications; New session ⌘N, Artifacts, Automations, Library; a Workspaces / Feed switch; workspaces with a colour dot; Sign in at the foot | `apps/app/src/react-app/shell/` |
| Home | "What do you need done?"; the composer with `+`, "Select model", mic and a round send; a **2 × 2 grid of task buttons** under it | `apps/app/src/react-app/` |
| Settings overview | A page of **cards** — icon tile, title, one line, an arrow — grouped Workspace / Global / Help, with a feedback card | `apps/app/src/react-app/settings/` |
| AI Providers | A title, one line and **"Connect a provider"** top right; "On this device" as one card of rows: a logo tile, the name with a **status dot** ("Ready to use" green, "Not checked yet" grey), the id in mono and a line, and one action on the right ("Turn off", "Disconnect"); "From your organization" as an empty card with an action | same |

Strongest here: **settings overview** and **the provider list** (the shape Kepler's Models page needs),
and the **inset content panel**.

## Verdict so far, per surface

| Surface | Best source | Why |
| --- | --- | --- |
| Home | OpenHands | Mode switch, launchers, recommended rail, setup banner with an action |
| Agent thread | T3 Code | Folded "Worked for" log, one-line steps with icons, no step times, markdown answer |
| Model picker | T3 Code | Provider column, search, favourites, effort panel |
| Settings frame | T3 Code | Searchable grouped nav, breadcrumb, restore defaults, rows with switches |
| Settings overview and Models | OpenWork | Card overview; provider rows with status dots and one action each |
| Sidebar | OpenHands + T3 | Getting-started checklist and status foot (OpenHands); thread rows and a settled fold (T3) |
| Window frame | OpenWork | Inset rounded content panel |

## Traycer (desktop release desktop-v1.5.4, `traycer-desktop-macos-x64.dmg`, notarized by Traycer AI, Inc.)

The release runs, but it refuses Electron's debugging switch, its GUI package (`clients/gui-app`)
has no standalone dev server, and this session has no screen-recording permission for native
windows — so no frame was taken. Read from code only; nothing here is a verdict from pixels.

## DeepSeek Harness (`pnpm run build`, then `pnpm dsh web --port 3302`)

Built and served locally (the build's own gates passed, 10 of 10), but the server answers 401
without the access link it prints on first run, and the link was not written where this session
could read it. Not captured. Its client is split into small UI packages
(`packages/client/ui-chat`, `ui-approval`, `ui-action-cards`, `ui-agent-team`, `ui-commands`,
`ui-conversation`, …): **approval cards and action cards as their own packages** is the idea worth
taking, as a design reference only (its plugin runtime, Cordis, is not copied).

## ROBOTIS physical_ai_tools — excluded

Run once (`react-scripts start` on 3401). Excluded by the owner on 2 December 2026: its UI is not a
reference for Kepler, and nothing from it is used, visual or structural.

## Cursor (installed at /Applications/Cursor.app)

Its release build refuses `--remote-debugging-port` ("debugger switches work only in development
builds") and this session cannot capture native windows. Not captured. Launched once with a
separate, empty profile under `~/Desktop/kepler-refs/cursor-profile`, so the owner's own Cursor
settings, projects and sign-in were not touched.
