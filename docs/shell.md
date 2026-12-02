# The shell

The frame that holds every station: what its regions are, how wide they are, when they collapse,
where the keyboard goes and what each surface promises when it has nothing to show. Every rule
below names the test that holds it, because a layout document with no test behind it is a
description of a window somebody once saw.

## Regions and their measurements

| Region | Width or height | Where it is declared | Test |
| --- | --- | --- | --- |
| Sidebar | 232 px, 56 px collapsed | `design/metrics.ts`, `shell.css` | `tests/shell-metrics.test.ts` |
| Top bar (iteration strip) | 48 px | `shell.css` `.strip` | `tests/shell-metrics.test.ts` |
| Inspector column | 320 px, draggable 260–520 | `design/metrics.ts`, `design/layout.ts` | `tests/shell-metrics.test.ts`, `tests/layout-presets.test.tsx` |
| Agent column | 420 px plus an 8 px gutter | `design/metrics.ts` | `tests/shell-metrics.test.ts` |
| Bottom dock tabs | 30 px closed | `shell.css` `.dock-tabs` | `tests/shell-chrome.test.tsx` |
| Border | 1 px, everywhere | `design/metrics.ts` | `tests/shell-metrics.test.ts` |

The measurements live in `design/metrics.ts` and the stylesheet draws them. The registry's
`--rail-width` and `--inspector-width` are icon-strip tokens and are not the frame's widths; the
test asserts the two never collapse into one another.

## When the frame rearranges

- **Below 1100 px the sidebar keeps its glyphs and loses its labels.** Every control keeps its
  accessible name and a tooltip, and the tab order is unchanged, so a collapsed rail is still
  navigable: `tests/rail-collapse.test.tsx`.
- **Below 1180 px the inspector collapses and the editor keeps its 520 px floor.** The frame gives
  up detail before it gives up the thing a person is reading: `tests/shell-metrics.test.ts`
  (`editorWidthOf` at 1280, 1440 and 1920 for both modes).
- **Below 860 px of height the vertical rhythm tightens** — station padding and the strip's height —
  before anything is dropped: `tests/shell-metrics.test.ts` reads the media query.
- **The smallest supported window is 1280×800.** At that size the inspector fits at 728 px of
  editor and the agent at 620, both above the floor.

## The context bar

Five facts, each a picker: project, embodiment, world, run pair and target. Each is stored under
the project's own key, so reopening a folder restores its answers and a second folder starts from
its own. The target is derived from whether a remote runner or a hardware bridge is attached, and
`Simulation only` is printed beside it regardless: `tests/context-facts.test.tsx`.

## Selection

One object — a link, a joint, a run, an episode or a frame — is selected once and read three ways:
the tree's path, the inspector's rows and the agent's sentence. The store and the fan-out are in
`design/object-selection.ts`; the test renders two consumers and asserts one click updates both:
`tests/shell-selection.test.tsx`.

Addresses are `kepler://run/<id>`, `kepler://episode/<index>` and `kepler://finding/<id>`; an
address that cannot be read whole is refused rather than half-opened:
`tests/shell-selection.test.tsx`.

## Keyboard and focus

- **One visible ring.** `:focus-visible` in `shell.css` is the only outline in the product. No
  stylesheet in this lane removes it: `tests/motion.test.ts`.
- **No trap.** A surface that opens over the window remembers what had focus and returns it on
  close (`design/focus.ts`, `createFocusReturn`), and the palette does the same:
  `tests/shell-selection.test.tsx`, `tests/palette.test.tsx`.
- **Tab order is document order.** The rail's stops are read in the order a person reads them:
  `tests/rail-collapse.test.tsx`.
- **One listener per surface.** The palette and the context bar install their keydown listener
  once and dispatch through a ref, so two keys inside one render cannot reach a stale handler. The
  palette's test counts listeners, because a two-key test passes against the broken code:
  `tests/palette.test.tsx`.

## Memory

Panel scroll offsets are stored per project, station and panel and restored before paint:
`tests/shell-selection.test.tsx`. The layout — preset, inspector width and tab order — is stored
per project; reset asks once: `tests/layout-presets.test.tsx`.

## Motion

Two durations, both from the registry: 120 ms for hover and colour, 140 ms for a panel. A literal
duration in a stylesheet this lane owns fails `tests/motion.test.ts`; zero is exempt because it is
a decision that something does not animate.

## Performance

The shell with 2,000 runs and 1,000 files: 3,000 palette items build and a 10,000 row list renders
37 rows. The counts are asserted; the wall-clock numbers printed **not judged** on 2 December 2026
because the machine was at 13.86 load per core while five lanes ran (`tests/shell-load.test.ts`).
A frame-time budget is not claimed here until it is measured on a quiet machine.

## What is not built

- The palette, the layout controls and the right dock are components with tests; mounting them in
  `App.tsx` is a diff for the shell's file owner, reported with the step.
- Screenshots of the shell at three widths are not part of this pass; see the lane report.
