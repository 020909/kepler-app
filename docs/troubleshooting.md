# Troubleshooting

| What you see | What it means | What to do |
| --- | --- | --- |
| “Kepler can’t be opened because Apple cannot check it” | unsigned dmg | right-click **Open**, or System Settings → Privacy & Security → Open Anyway |
| “No published models at …” | the Menagerie cache is absent | run `pnpm conformance`, or set `KEPLER_MENAGERIE` to the cache |
| “no interpreter with MuJoCo” | no environment built and no `KEPLER_PYTHON` | build the environment in Settings or set `KEPLER_PYTHON` |
| “no GPU hours remain this week” | Kaggle quota exhausted | wait for the reset; the app does not reset the quota |
| “weights-only checkpoint” | optimizer or training state missing | resume from a checkpoint that carries both, or start a new fit |
| “the worker died” | the simulator process exited | the next run starts a new one; the crash line names the last stderr |
| “not claim-eligible” | suite, seeds, engine, rig, predicate or policy differ | read the code list; fix the one named, then re-run |
| “no overlapping frames” | the two runs do not share a clock | re-export both on the same run clock |
| “The model list could not be read” | the cache path is unreadable | check the path in Settings → Simulation |
| “this suite has no seal” | an old suite has no engine, predicate, seeds or world hash | seal it before comparing |

`docs/limitations.md` has the limits that are not failures.