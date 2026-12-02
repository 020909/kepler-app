# FAQ

**Is Kepler free?** The beta is $0 and runs locally. Training uses a free Kaggle quota.

**Does it drive my robot?** No. This beta is simulation only; deployment is simulated and the capability matrix says so.

**Why MuJoCo and not Isaac?** Isaac needs an NVIDIA GPU; this machine has none. The pin and the reason are in `docs/probes.md`.

**Why is the second engine a solver variant?** PyBullet cannot install on Intel macOS (no `cp311` wheel, and the source build fails). The honest comparison available is one model under two numerical configurations, labelled as such, and the panel says beside the label that the second engine is **coming soon** with the same reason.

**Can I chat with a cloud model?** Not yet: cloud models are **coming soon**. The picker names Anthropic, an OpenAI-compatible gateway and NVIDIA NIM, and all three are disabled with the label, because this beta ships no cloud key. The agent pane runs a script and says so until a model on this machine answers.

**Is a signature proof the physics is right?** No. It proves which bytes were vouched for, not that the model matches reality. `docs/claims.md` says what it does and does not prove.

**Can I use any robot?** Four domains import and simulate from published models. Anything wider is not claimed; the matrix names each cell.

**Where is my data?** In the project folder and the app-data directory. Nothing is uploaded unless you start a Kaggle job or send a feedback bundle.

**Why does the app warn on launch?** It is unsigned. Apple signing is an owner decision and is not in this beta.

**What happens if a comparison is not fair?** The gate refuses it by name and a claim cannot be filed over it.

**How do I report a problem?** Help → Send feedback builds a redacted bundle you can read before sending.