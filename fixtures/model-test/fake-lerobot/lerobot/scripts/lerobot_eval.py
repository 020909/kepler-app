"""The shape of LeRobot 0.7.0's evaluator: eval_main -> run_one(task) -> eval_policy(n_episodes)."""
import json
import os
import sys
from functools import partial
from pathlib import Path

from lerobot.sim.integrations.libero import LiberoEnv


def _arg(name, default):
    for value in sys.argv[1:]:
        if value.startswith(f"--{name}="):
            return value.split("=", 1)[1]
    return default


def _skill():
    """How often the stand-in policy fails: every Nth starting scene, N from its name's env var."""
    name = _arg("policy.path", "x/y").split("/")[-1]
    return int(os.environ.get(f"FAKE_SKILL_{name}", "3"))


def eval_policy(env, policy=None, n_episodes=1, max_episodes_rendered=0, videos_dir=None, start_seed=None, **kwargs):
    envs = [LiberoEnv(episode_index=i) for i in range(n_episodes)]
    per_episode = []
    for i, sub in enumerate(envs):
        seed = None if start_seed is None else start_seed + i
        per_episode.append({
            "episode_ix": i,
            "sum_reward": float(sub.init_state_id),
            "max_reward": 1.0,
            "success": sub.init_state_id % _skill() != 0,
            "seed": seed,
        })
    info = {"per_episode": per_episode, "aggregated": {}}
    if max_episodes_rendered > 0:
        Path(videos_dir).mkdir(parents=True, exist_ok=True)
        paths = [Path(videos_dir) / f"eval_episode_{i}.mp4" for i in range(min(max_episodes_rendered, n_episodes))]
        for path in paths:
            path.write_bytes(b"fake mp4")
        info["video_paths"] = [str(path) for path in paths]
    return info


def run_one(task_group, task_id, env, *, n_episodes, max_episodes_rendered, videos_dir, start_seed, **kwargs):
    # LeRobot 0.7.0 gives each task its own video folder, <videos>/<group>_<id>.
    task_videos_dir = None if videos_dir is None else Path(videos_dir) / f"{task_group}_{task_id}"
    info = eval_policy(env, n_episodes=n_episodes, max_episodes_rendered=max_episodes_rendered, videos_dir=task_videos_dir, start_seed=start_seed)
    return task_group, task_id, {"successes": [e["success"] for e in info["per_episode"]]}


def eval_main():
    out = Path(_arg("output_dir", "out"))
    out.mkdir(parents=True, exist_ok=True)
    n = int(_arg("eval.n_episodes", "1"))
    seed = int(_arg("seed", "1000"))
    runner = partial(run_one, n_episodes=n, max_episodes_rendered=10, videos_dir=out / "videos", start_seed=seed)
    per_task = []
    successes = []
    for task_id in range(int(os.environ.get("FAKE_TASKS", "2"))):
        tg, tid, metrics = runner("libero_spatial", task_id, None)
        per_task.append({"task_group": tg, "task_id": tid, "metrics": metrics})
        successes += metrics["successes"]
    # LeRobot 0.7.0's shape: per_task, per_group and overall with its own counts.
    overall = {"n_episodes": len(successes), "n_success": sum(successes), "pc_success": 100.0 * sum(successes) / max(1, len(successes))}
    (out / "eval_info.json").write_text(json.dumps({"per_task": per_task, "per_group": {"libero_spatial": overall}, "overall": overall}))


def main():
    eval_main()
