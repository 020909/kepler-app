# Kepler

The IDE for physical AI. One desktop application where a robot learning engineer writes the policy, records the demonstrations, runs the fit, watches the rollout, replays the episode and defends the number.

It is framework-neutral: it reads ROS 2 bags (MCAP), HDF5, RLDS and LeRobot data; tests models served over openpi or GR00T, checkpoints on disk, or your own eval script, on Kaggle, your own GPU box or a Slurm cluster; imports Isaac Lab-Arena and Inspect Robots results; and scores real-robot trials. What it reads, runs and decides, in plain words: [docs/kepler-for-robotics-teams.md](docs/kepler-for-robotics-teams.md).

The status page every agent reads is [KEPLER_CONTEXT.md](KEPLER_CONTEXT.md).

## Requirements

- Node 20.19 or newer, and pnpm 12.14.0 (`corepack enable`)
- macOS on Intel for the packaged beta: the MuJoCo pin is `darwin-x64`. Nothing is paid and no dependency needs a licence.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install dependencies, including the Electron binary |
| `pnpm dev` | Run the app against the Vite dev server |
| `pnpm build` | Check the token stylesheet against the registry, then build main, preload and renderer into `out/` |
| `pnpm start` | Run the built application |
| `pnpm test` | Run the test suite |
| `pnpm test:safe` | The suite without the two load-sensitive files, with their measured reasons in `tests/README.md` |
| `pnpm gate` | Typecheck, tokens, pages, the safe suite and the two document guards |
| `pnpm launch:gate` | The 20 release checks, red until each is signed |
| `pnpm robots:import` | The four published models through the MJCF parser |
| `pnpm links:check` | Resolve the links in the landscape note |
| `pnpm typecheck` | Typecheck main, preload and renderer in strict mode |
| `pnpm tokens:emit` | Regenerate `src/renderer/src/design/tokens.generated.css` after editing the registry |
| `pnpm capture` | Render the built app at 1280x800 and 2560x1440 into `renders/`, from a hidden window |
| `pnpm verify:datasets [root]` | Recompute every total each LeRobot v3 dataset under the root states, from its metadata and its chunks |
| `pnpm fossil:ingest <dir>` | Read a lab's `outputs/train` and `outputs/eval` history into one SQLite index |
| `pnpm measure:hash <dir>` | Hash a real directory and print the rate beside the machine's load |
| `node --experimental-strip-types bin/kepler-gate.mjs <baseline> <candidate>` | Fail a CI build only when a checkpoint is shown to be worse on the same starts ([docs/ci-gate.md](docs/ci-gate.md)) |
| `node --experimental-strip-types bin/kepler-mcp.mjs` | Kepler as an MCP server for Claude Code, Cursor and other agents |

## Layout

Eight stations on the rail, in the order the product argues them: Project, Code, Record, Train,
Visualise, Replay, Evaluate, and Loop. Loop is where a run starts; the others are what a person reads
while they work.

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

The design system is [`DESIGN.md`](DESIGN.md): one warm dark theme, Geist, few words, monospace only for code, and signal orange `#FF6A3D` for the one main action. Green, amber and red are verdicts and never appear on chrome; a test fails the build if one does.

A human judgement is a 4 pixel hollow ring, achromatic so it can never be read as a verdict. It is the only token in the registry whose role names a person, and a test holds that too.

## Licence

Kepler is open source under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attributions. Every dependency is permissive and the licence ledger is Part 5 of the build spec. Geist and Geist Mono ship inside the application under the SIL Open Font License 1.1.