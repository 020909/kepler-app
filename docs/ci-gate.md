# Kepler as a CI gate

`bin/kepler-gate.mjs` compares a candidate checkpoint with the baseline on the same starts and fails the build only when the statistics say the candidate is worse. One noisy number never fails a build.

## What it reads

Use whatever your eval already writes, for either side:

- **Kepler result folder:** contains `run.json` and `kepler_episodes.json`.
- **Isaac Lab-Arena experiment folder:** contains its `episode_results*.jsonl`.
- **`kepler_rows.jsonl`:** one JSON object per line, `{"task": "pick", "episode": 0, "seed": 0, "success": true}`. You can pass the file or a folder that holds it.
- **Inspect Robots log:** a `.json` file.

Both sides must cover the same starts (task and seed). Episodes are paired one to one, which is what makes a small difference detectable.

## Rules

| Rule | Fails when |
|---|---|
| default | the candidate is worse with 95% confidence |
| `--non-inferior 5` | Kepler cannot show the candidate is within 5 points of the baseline |

Exit codes: 0 passed, 1 failed, 3 could not compare (different starts, benchmarks or seeds, or not a result).

## GitHub Actions

```yaml
- name: Evaluate the candidate
  run: python eval.py --checkpoint outputs/candidate --out results/candidate   # writes kepler_rows.jsonl
- name: Kepler gate
  run: |
    cargo build --release --manifest-path kepler/sidecar/Cargo.toml
    node --experimental-strip-types kepler/bin/kepler-gate.mjs results/baseline results/candidate --non-inferior 3
```

The report (verdict, both models with intervals, per-task counts, how to check it) is appended to the job summary through `$GITHUB_STEP_SUMMARY`. `--markdown report.md` also writes it to a file for a PR comment.

The statistics run in Kepler's Rust sidecar, so the gate needs it built once (`cargo build --release` in `sidecar/`, or `pnpm stats:build`).
