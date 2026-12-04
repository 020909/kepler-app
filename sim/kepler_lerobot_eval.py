"""Kepler's driver around LeRobot's own evaluator (K31, M1).

    KEPLER_ROWS=rows.jsonl KEPLER_LABEL=a KEPLER_EPISODE_OFFSET=0 \
        python kepler_lerobot_eval.py <the same arguments lerobot-eval takes>

It runs `lerobot.scripts.lerobot_eval.main()` unchanged and adds only what LeRobot 0.7.0 drops:

1. **One row per episode, with its seed and task.** 0.7.0's `eval_info.json` keeps per-task lists
   of successes but no seeds, so two runs cannot be paired episode by episode. The driver wraps
   `eval_policy` (which does return `per_episode` with seeds) and `run_one` (which knows the task),
   and appends `{label, task_group, task_id, episode, seed, success, sum_reward, max_reward, video}`
   to `KEPLER_ROWS` as JSON lines. LeRobot's own `eval_info.json` is still written beside it, so
   anyone can check Kepler's rows against LeRobot's counts.
2. **Every episode on video.** `eval_main` renders only the first 10 per task; the driver renders all
   of them so the failures can be kept. The kernel later deletes all but the failures and a few
   successes.
3. **PushT's simulator audit** when `KEPLER_AUDIT_DIR` is set: `kepler_audit_pusht.install` logs the
   T and the agent every step, so Kepler can separate the simulator's faults from the policy's.
4. **An episode offset for LIBERO.** LIBERO starts sub-environment `i` from its stored initial state
   `i` (`episode_index`), whatever the seed. A comparison runs in rounds, one process per round, and
   without an offset every round would replay initial states 0..n-1. With `KEPLER_EPISODE_OFFSET=k`
   the episode with seed `base + k + j` starts from initial state `k + j`, exactly as it would have
   in one long run, so an episode's identity is the same however the run was split.

Pinned to LeRobot 0.7.0: the names it wraps (`eval_policy`, `run_one`, `LiberoEnv`) are that
release's, and the driver refuses to run on any other.
"""

import json
import os
import sys
import threading

PIN = "0.7.0"


def _rows_path():
    path = os.environ.get("KEPLER_ROWS")
    if not path:
        raise SystemExit("kepler driver: KEPLER_ROWS names no file, so the episodes would be lost")
    return path


def install(evaluator, offset, label, rows_path, libero_env_class=None):
    """Wrap the evaluator module's two functions (and LIBERO's env) in place. Returns nothing."""
    context = threading.local()
    lock = threading.Lock()
    original_run_one = evaluator.run_one
    original_eval_policy = evaluator.eval_policy

    def run_one(task_group, task_id, env, *args, **kwargs):
        context.task = (task_group, task_id)
        try:
            return original_run_one(task_group, task_id, env, *args, **kwargs)
        finally:
            context.task = None

    def eval_policy(*args, **kwargs):
        n_episodes = kwargs.get("n_episodes")
        if kwargs.get("videos_dir") is not None and isinstance(n_episodes, int):
            kwargs["max_episodes_rendered"] = n_episodes
        info = original_eval_policy(*args, **kwargs)
        task = getattr(context, "task", None) or (None, None)
        videos = list(info.get("video_paths") or [])
        rows = []
        for episode in info.get("per_episode", []):
            index = int(episode["episode_ix"])
            rows.append(
                {
                    "label": label,
                    "task_group": task[0],
                    "task_id": task[1],
                    "episode": offset + index,
                    "seed": episode.get("seed"),
                    "success": bool(episode.get("success")),
                    "sum_reward": float(episode.get("sum_reward", 0.0)),
                    "max_reward": float(episode.get("max_reward", 0.0)),
                    "video": videos[index] if index < len(videos) else None,
                }
            )
        with lock, open(rows_path, "a") as handle:
            for row in rows:
                handle.write(json.dumps(row) + "\n")
        return info

    evaluator.run_one = run_one
    evaluator.eval_policy = eval_policy

    if libero_env_class is not None and offset:
        original_init = libero_env_class.__init__

        def libero_init(self, *args, **kwargs):
            kwargs["episode_index"] = int(kwargs.get("episode_index", 0)) + offset
            original_init(self, *args, **kwargs)

        libero_env_class.__init__ = libero_init


def main():
    import lerobot
    from lerobot.scripts import lerobot_eval as evaluator

    version = getattr(lerobot, "__version__", None)
    if version != PIN:
        raise SystemExit(f"kepler driver: LeRobot {version} is installed and this driver is written for {PIN}")
    try:
        from lerobot.sim.integrations.libero import LiberoEnv
    except Exception:  # LIBERO is an extra; a PushT run does not have it
        LiberoEnv = None
    audit_dir = os.environ.get("KEPLER_AUDIT_DIR")
    if audit_dir:
        # PushT's simulator audit (Task 1.6) sits beside this file in the job's work folder.
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        import kepler_audit_pusht

        kepler_audit_pusht.install(audit_dir)
    install(
        evaluator,
        offset=int(os.environ.get("KEPLER_EPISODE_OFFSET", "0")),
        label=os.environ.get("KEPLER_LABEL", "a"),
        rows_path=_rows_path(),
        libero_env_class=LiberoEnv,
    )
    evaluator.main()


if __name__ == "__main__":
    sys.exit(main())
