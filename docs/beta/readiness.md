# Is Kepler ready for the private beta? (6 Dec 2026)

**Builds on disk (6 Dec):** both dmgs are rebuilt from `9a4562ede` on a clean tree — Apple Silicon 183,220,294 bytes, Intel 191,603,554 bytes — and `site/index.html` quotes each one's SHA-256. The hashes are written on that page and nowhere else, so there is one place to correct them; the sizes above are those files' own. `docs/beta/README.md` names the build a tester should quote.

**Packaged check (6 Dec):** the Intel dmg's About reads Version `0.9.0-beta.1`, Commit `9a4562ede`, no uncommitted-changes line, through the hidden-window probe in `scripts/probe-about.mjs`. This host is Intel, so the Apple Silicon binary was built but not launched; running it here answers `Bad CPU type in executable`, which is the host's limit rather than the app's. The arm64 build also pins `mujoco==4.0.1` rather than the x64 `3.4.0`, so its physics stack is a different wheel and stays unexercised until an Apple Silicon host runs this smoke. The packaged smoke (`node scripts/smoke-packaged.mjs --no-package --dmg dist/Kepler-x64.dmg`) passed **38 of 38** checks on this dmg: the loop measured both worlds on a first launch (kinematic 15,582 ms, physics 186,557 ms, then a budget of 8 × 186.6 s), the physics run finished in 233.6 s naming MuJoCo and stepping `scene.mjcf`, and the unsigned-claim and signer tail passed. The previous build (`cfa4089cb`) failed the six physics/signature checks: two callers asked for `sim-venv` before its first build finished (the loop asks for both worlds as it mounts, and a remount during the first-launch overlay can ask again), the two builds shared one staging venv, one removed the other's `ensurepip`, and physics refused with `none ms (disabled)`. `649aa84b4` asks once per mode and `4aace3b08` makes the builder share one in-flight build; the follow-up makes `sim-venv` one spec that always includes the platform's pinned simulator, so an ALOHA environment build cannot hand physics a venv without MuJoCo. The 38/38 run above is from a fresh profile of this dmg's build, with no `KEPLER_PYTHON` named, so it built `sim-venv` from the Python it found and measured physics on its first attempt. The smoke needs a machine quieter than its cores: above that it withholds four timing checks and reports them as `not judged` rather than asserting them, and on that same build an earlier attempt reached row 5 of 9 and then sat with a `du` sweep of the stale `kepler-*` scratch folders that earlier runs had left in `/tmp` running beside it; with those folders removed a retry finished in 242.8 s. The physics run is the flaky part of this check, not the build: two attempts, on this dmg and on the previous one, sat at row 5 of 9 for minutes with the renderer saturated and never reached their ceiling, and a run on the same dmg at a load of 8.45 finished every functional check including physics (243.1 s) but withheld the four timing checks, printing 34 of 34; a fresh attempt on the quiet machine passed 38 of 38. A tester who sees row 5 stop moving should quit and run it again rather than read it as a build fault.

**Residual limitation (6 Dec):** the dmg carries no Python interpreter. Physics builds `sim-venv` on first use from an installed Python 3.10–3.13, found in Homebrew or python.org locations; a Mac with only Apple's `/usr/bin/python3` 3.9 refuses physics by name and keeps the rest of the app usable. The arm64 build's MuJoCo pin is `4.0.1` rather than the exercised x64 `3.4.0`, so its physics remains unproven until an Apple Silicon host runs the smoke.

**Visual pass (6 Dec, `cfa4089cb`):** 36 frames — every station at 1280×800 and 1440×900, dark and light — are in `docs/captures/beta-*-empty-*`. Each probe names its own station, reports 0 console errors and 0 horizontal overflow. All 36 were read against the build that shipped them; `649aa84b4` and `4aace3b08` add only the cost-request guard and the shared environment build, so no markup or style changed and no frames were recaptured. The 1440 frames leave deliberate empty-state space, not clipped controls.

**Final pass (6 Dec, `9a4562ede`):** twelve new frames — Data quality (score, sort, reasons), the Inspect dialog and the Ollama card, each at 1280×800 and 1440×900 in dark and light — are in `docs/captures/final-*`, each with its probe beside it. All twelve were read against this build. The 200 % walk (`scripts/zoom-audit.mjs`) is **36 of 37**: every station has no horizontal overflow and no overlapping text, Tab reaches 15–16 controls on eight stations, and the one finding is Code/Monaco keeping Tab for indentation. That coverage is written into `docs/launch-gate.md` beside row 13, which stays unticked because this walk is not the packaged, human one the row asks for.

**Launch checklist (6 Dec):** `node scripts/launch-gate.mjs` reports 17 of 20. Row 11 is waived with its arithmetic (the watchdog's 1 ms tick cannot hold a 50 ms bound); rows 13 and 15 are blocked on a person, not on code — the 200 % keyboard walk on the packaged build, and an install on three fresh accounts with one offline. They are recorded and un-ticked in `docs/launch-gate.md`.

**Verdict:** ready for 2–3 friendly labs this week. It is not yet the S-tier, post-it-on-X product, and inviting 10 people now would spend first impressions on rough edges that are listed below. Plan: first wave of 2–3 → fix what they hit → second wave of 5–7 with the shareable pieces in place.

## Night update: the launch moments (docs/plans/2026-12-05-launch-magic-plan.md)

Built after Reddit research on what robot-learning people complain about: first launch asks what you work with and Home follows it (no LeRobot face for ROS 2 or Isaac teams); bad episodes open at the exact second; comparisons show where two models part, same starts side by side; Watch a run draws loss against task success; any result saves as an image to post. Frames: `docs/design/sota-frames/kepler/launch/`.

## What is proven, and how

| Level | Features |
|---|---|
| **Run for real, on real data or real hardware** | Data on 8 public datasets in every format (`datasets.md`); Evaluate › Test a model on a free Kaggle T4 (diffusion_pusht verified against its card; smolvla on LIBERO; pi0 through a real openpi server); Compare with; Copy report; a clean clone installs and runs; Report a problem; security review fixes; accessibility (axe: 0 serious across 20 surfaces); full test suite (3,380). |
| **Fine-tune, run for real tonight** | diffusion_pusht fine-tuned on `lerobot/pusht` (2,000 steps, a free Kaggle T4, queued 33 min, about 14 GPU minutes), then base and fine-tuned on the same 50 PushT starts: base 29/50 (58%, 44–71), fine-tuned 20/50 (40%, 28–54). Kepler's verdict: no clear difference yet (−18 points, paired 95% −37 to +2, McNemar p 0.12). The flow works end to end, the loss curve came back, and the comparison refused to call a 50-episode gap a regression. |
| **Built and tested against stand-ins only** | SSH runner and Slurm (a fake `ssh` that plays Slurm), GR00T (a stand-in server), real-robot trials (no robot), Record (a simulated arm), team results folder, Isaac Lab-Arena import (format read from its source), CI gate (fixtures). A tester who uses one of these is the first real user of it. |

## Found and fixed today

- **Security (static /cso review, partial: scanners need Docker):** links left the app with any URL scheme (a `file://…app` link in the code editor would launch it); no navigation guard; the media scheme served any file on disk with CORS open. All three fixed with tests. Slurm/SSH command building checked: every field is validated.
- **Dependencies:** DOMPurify (high, via Monaco) and yaml (moderate) patched; `pnpm audit`: no known vulnerabilities; Rust sidecar advisories clean.
- **Accessibility:** two contrast failures (Record's dimmed totals, Home's run estimate) fixed.
- **Half-working controls:** the checkpoint shelf's Export and Delete said "not wired in this build" (now Finder and Trash); the agent said "Cloud models are coming soon" though a tester's own key or a local model works (now says so).
- **Earlier today:** 7 real-data bugs (Zarr, MCAP raw cameras, RLDS speed and memory, false quality flags), clean-install failure, UI leftovers from the old demo.

## What still keeps it from S-tier, ranked

**Before the first invite (owner):**
1. Fill the repository link and the reports address in `README.md`; add the first testers to the private GitHub repository.

**During the first wave (me):**
2. Label stand-in-only features "Unverified" in the app, as model tests already are, so nobody mistakes a fake-tested path for a proven one.
3. LeRobot v3 video controls show the whole shared mp4 (42:45) though playback stays in the episode.
4. Home's "so101" chip and Train's Deploy tab (a simulated SO-101 target) still lean LeRobot.
5. The agent needs a model the tester supplies; **done in this pass** — the Ollama card detects a local server, lists its tags, and sets the provider in one press, with the onboarding copy following it. A cloud key is still the tester's own.

**For the second wave and a public moment:**
6. **Something to post.** People share what the product made, not the product. A result card (model, benchmark, success with interval, a strip of frames) saved as a 2400×1350 image is **done in this pass** from the model test; Compare still has no card button, which is recorded rather than implied.
7. **A public page and a 60-second video** (the repository has `site/`; Vercel hosts it free): what Kepler decides, the real numbers, a waitlist.
8. **Invite-only with a few invites each.** The access constraint is real (GPU time is the tester's own Kaggle quota), so scarcity is honest, and each tester can bring their labmates.
9. **Seed with credible people.** 5–10 robot-learning researchers who post about LeRobot, openpi or datasets, each with a real use, before any public post.
10. Signing (needs the $99 account, owner's call) and a native checksum for very large RLDS; both dmgs exist and are ad-hoc signed.

## What the research says (sources at the end)

- Launches that spread had **a real constraint plus a product people want to show**: invite-only with a handful of invites each turned users into the distribution.
- **Users posting their own results** carried the products that spread (each post lands in that user's network). Kepler's version: post a model's success rate with its interval.
- On X, launches that worked had **10–30 developer voices** post in their own words and the team answered technical replies for two days; on Reddit, **weeks of genuine participation** came before any mention of the tool. These are practitioner reports, not measured studies.
- What robotics users complain about in today's tools: the **task instruction is missing next to the video** (now shown in Visualise), custom columns are hidden, v3 datasets broke drag-and-drop in Rerun, and viewers run out of memory. Kepler's measured strengths answer the last two.

Sources: [viral AI product launch components](https://knowledge.gtmstrategist.com/p/viral-ai-product-launch), [launching a developer tool on X](https://www.infrasity.com/blog/x-twitter-product-launch-developer-tool), [channel playbook for developer marketing](https://business.daily.dev/resources/ai-tool-marketing-developers-channel-by-channel-playbook/), [viral launch lessons](https://www.volanea.com/blog/viral-product-launch-lessons), [LeRobot: task text missing in the Rerun viewer](https://github.com/huggingface/lerobot/issues/4321), [LeRobot: custom columns in Rerun](https://github.com/huggingface/lerobot/pull/5126), [Rerun: can't load LeRobot v3](https://github.com/rerun-io/rerun/issues/11678), [LeRobot viz memory](https://github.com/huggingface/lerobot/issues/3054).
