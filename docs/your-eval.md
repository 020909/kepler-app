# Your own eval, judged by Kepler

Kepler judges any evaluation that writes one line per episode to `kepler_rows.jsonl`:

```json
{"task": "pick_cube", "episode": 0, "seed": 1000, "success": true}
```

Copy `sim/kepler_rows.py` (no dependencies) next to your eval script and write the rows as episodes finish. Use **the same seeds for every checkpoint**. That is what lets Kepler compare two checkpoints episode by episode, which detects a difference with far fewer episodes than two separate success rates.

## Isaac Lab (rsl_rl `play.py`)

Isaac Lab runs many environments at once. Record each one's outcome when it resets:

```python
from kepler_rows import KeplerRows

with KeplerRows(args.out) as rows:
    episode = 0
    obs, _ = env.reset(seed=args.seed)
    while episode < args.episodes:
        obs, _, terminated, truncated, extras = env.step(policy(obs))
        done = (terminated | truncated).nonzero().flatten().tolist()
        for env_id in done:
            success = bool(extras["log"].get("Episode_Termination/success", terminated)[env_id]) if "log" in extras else bool(terminated[env_id])
            rows.add(task=args.task, episode=episode, seed=args.seed * 10_000 + env_id * 100 + episode, success=success)
            episode += 1
```

If you run Isaac Lab-Arena instead, skip this: Kepler reads Arena's `episode_results*.jsonl` directly (Evaluate › Import results…).

## ManiSkill

```python
with KeplerRows(args.out) as rows:
    for i, seed in enumerate(range(args.seed, args.seed + args.episodes)):
        obs, _ = env.reset(seed=seed)
        done = False
        while not done:
            obs, _, terminated, truncated, info = env.step(policy(obs))
            done = bool(terminated or truncated)
        rows.add(task=args.env_id, episode=i, seed=seed, success=bool(info["success"]))
```

## Any gymnasium environment

The same loop. The success flag is whatever your environment reports (`info["is_success"]`, a reward threshold, or an operator's call).

## Then

- **Train › Watch a run**: use your eval as the command, `python eval.py --ckpt {checkpoint} --out {out} --episodes {episodes} --seed {seed}`. Each new checkpoint is judged against the last on the same episodes, with your training loss beside it.
- **Evaluate › Import results…**: pick the folder holding `kepler_rows.jsonl`. Results with the same eval name compare episode by episode.
- **CI**: `node --experimental-strip-types bin/kepler-gate.mjs results/main results/pr` fails the build only when the candidate is shown to be worse ([ci-gate.md](ci-gate.md)).
