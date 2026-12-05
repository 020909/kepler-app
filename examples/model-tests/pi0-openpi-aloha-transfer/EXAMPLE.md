# pi0 through a real openpi server

A real run on a free Kaggle T4 on 2026-12-05: openpi's own policy server (`scripts/serve_policy.py --env ALOHA_SIM`,
checkpoint `gs://openpi-assets/checkpoints/pi0_aloha_sim`) served pi0 over its WebSocket, and Kepler's served-model
client (`sim/kepler_policy_eval.py`) ran 10 episodes of `gym_aloha/AlohaTransferCube-v0` against it, shaping
the camera as openpi's ALOHA example does (resize with pad to 224, uint8, channels first) and re-planning every
10 steps. 2 of 10 succeeded; most failures grasped the cube (reward 2 of 4).

It is unverified: openpi publishes no success rate for this exact setup, so the number is what this run measured,
not a match to a reference. The server came up in 136.4 s; the eval took
1317.6 s. Every original file is in `source/`.
Made with `scripts/make-openpi-example.py`.
