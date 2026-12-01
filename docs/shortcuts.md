# Keyboard shortcuts

| Keys | What it does |
| --- | --- |
| 1-8 | Project, Code, Record, Train, Visualise, Replay, Evaluate, Loop |
| Cmd/Ctrl+K | Command palette |
| Cmd/Ctrl+J | Toggle the bottom dock |
| F8 / Shift+F8 | Next / previous physical finding |
| Esc | Halt the mock target while Deploy is armed |

Esc is reserved for the halt and nothing else may claim it. The map is data in
`src/renderer/src/design/shortcuts.ts`; `tests/shortcuts.test.ts` refuses a duplicate before it
reaches the window.