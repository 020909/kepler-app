# lerobot/diffusion_pusht on pusht

A real Kepler model test, run on a free Kaggle T4 on 2026-12-05 (LeRobot 0.7.0). Copied from the app's store by `scripts/make-example.mjs`; the only change is the Kaggle account name in `request.json`, whose digest in `artefact.json` was recomputed. When the run was signed by a person, the bundle is in `bundle/a`:

    node bin/kepler-verify.mjs examples/model-tests/diffusion-vs-vqbet-pusht/bundle/a
