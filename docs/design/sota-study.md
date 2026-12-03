# SOTA study: Cursor, Devin, Antigravity (3 Dec 2026)

Read from the installed apps' own shipped stylesheets (counts of each value across the whole sheet).
Inspection for measurements and patterns only: no proprietary code is copied into Kepler.

| | Cursor agents window (`workbench.glass.main.css`) | Devin sessions (`sessions.desktop.main.css`) | Antigravity IDE | Kepler now |
|---|---|---|---|---|
| Most used text size | 12px (246), 11px, 13px | 12px (193), 11px, 13px | 12px (126), 11px, 13px | 14px body, 13 caption |
| Most used radius | 4px (117), 6px, 2px | 4px (105), 3px, 6px | 4px (107), 2px, 3px | 8 buttons, 12 cards, 14 composer |
| Control heights | 16–24px | — | — | 32px rows and buttons |

**The gap in one line:** the SOTA apps are a size denser and squarer. Kepler is 14px / 32px / 8–12px radii,
which reads as a web dashboard; they are 12px / 22–28px / 4–6px, which reads as a tool.

Cursor patterns worth taking (as ideas, rebuilt in Kepler's own CSS):
- Sidebar row: 6px radius, `6px 8px` padding, 14px icon, 6px gap; the icon swaps to an action on hover; row actions appear only on hover.
- Long titles fade out with a 16px gradient mask instead of an ellipsis.
- Sidebar has a show/hide toggle in the title area (`unifiedsidebarhidden/visible`), and the sidebar border is ink at ~5% alpha.
- Sidebar footer 38px high, `2px 12px 12px` padding.
- Composer has a usage status bar under it, and nothing else on the empty screen.
