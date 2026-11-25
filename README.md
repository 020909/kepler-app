# Kepler

The IDE for physical AI. One desktop application where a robot learning engineer writes the policy, records the demonstrations, runs the fit, watches the rollout, replays the episode and defends the number.

The status page every agent reads is [KEPLER_CONTEXT.md](KEPLER_CONTEXT.md).

## Requirements

- Node 20.19 or newer, and pnpm 12.14.0 (`corepack enable`)
- macOS, Windows or Linux. Nothing is paid and no dependency needs a licence.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install dependencies, including the Electron binary |
| `pnpm dev` | Run the app against the Vite dev server |
| `pnpm build` | Check the token stylesheet against the registry, then build main, preload and renderer into `out/` |
| `pnpm start` | Run the built application |
| `pnpm test` | Run the test suite |
| `pnpm typecheck` | Typecheck main, preload and renderer in strict mode |
| `pnpm tokens:emit` | Regenerate `src/renderer/src/design/tokens.generated.css` after editing the registry |
| `pnpm capture` | Render the built app at 1280x800 and 2560x1440 in dark and light into `renders/` |
| `pnpm verify:datasets [root]` | Recompute every total each LeRobot v3 dataset under the root states, from its metadata and its chunks |

## Layout

```
src/main       the Electron main process
src/preload    the context bridge, which is the renderer's only door out
src/shared     types both sides read
src/renderer   the interface
  src/design   the token registry, the sole source of every colour and measurement
  src/components  the shell regions and the stations
tests          vitest, run against the renderer without a browser
scripts        the token emitter and the capture harness
```

## The token layer

`src/renderer/src/design/tokens.ts` is the registry. No component may introduce a colour, type size, spacing step, radius or motion duration outside it. `scripts/emit-tokens.mjs` writes the stylesheet from the registry, `pnpm build` fails if the two disagree, and a test does the same, because a design system that is a document rather than a check stops being one in about three weeks.

Violet is reserved for a human judgement and nothing else. The registry marks it `humanOnly` and a test holds that line.

## Licence

Kepler is not open source. Every dependency is permissive and the licence ledger is Part 5 of the build spec. Inter and JetBrains Mono ship inside the application under the SIL Open Font License 1.1.
