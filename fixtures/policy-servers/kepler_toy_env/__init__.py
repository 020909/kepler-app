"""A tiny reach task for testing Kepler's served-policy driver: move a point to a goal.

Observation {"agent_pos": (2,), "goal": (2,)}; action (2,) velocity, clipped to 0.1 per step;
`is_success` when within 0.05 of the goal (the gymnasium-robotics convention).
"""
import gymnasium as gym
import numpy as np


class Reach(gym.Env):
    def __init__(self):
        self.observation_space = gym.spaces.Dict({
            "agent_pos": gym.spaces.Box(-1, 1, (2,), np.float32),
            "goal": gym.spaces.Box(-1, 1, (2,), np.float32),
        })
        self.action_space = gym.spaces.Box(-1, 1, (2,), np.float32)

    def _obs(self):
        return {"agent_pos": self.pos.astype(np.float32), "goal": self.goal.astype(np.float32)}

    def reset(self, seed=None, options=None):
        super().reset(seed=seed)
        self.pos = self.np_random.uniform(-0.8, 0.8, 2)
        self.goal = self.np_random.uniform(-0.8, 0.8, 2)
        return self._obs(), {"is_success": False}

    def step(self, action):
        self.pos = np.clip(self.pos + np.clip(np.asarray(action, dtype=np.float64), -0.1, 0.1), -1, 1)
        distance = float(np.linalg.norm(self.pos - self.goal))
        done = distance < 0.05
        return self._obs(), -distance, done, False, {"is_success": done}


gym.register(id="KeplerReach-v0", entry_point=Reach, max_episode_steps=60)
