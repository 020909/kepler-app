# Launch gate

Twenty checks the beta must pass before `0.9.0-beta.1` is tagged. `pnpm launch:gate` prints them and exits 1 while any is unchecked. A checked row names the evidence; a waived row names the reason and the owner. This is a checklist a person signs, not a badge.

- [ ] 1. `pnpm gate` is green on the tagged commit, with the two excluded files printed in the release note. Evidence: the release note. Chunk K0, K20.
- [ ] 2. Four domains import from the pinned cache with zero silent drops. Evidence: `docs/robots.json`. Chunk K1, K3.
- [ ] 3. Four domains simulate ten seconds with no NaN and a deterministic hash. Evidence: `docs/robots.json`. Chunk K2, K3.
- [ ] 4. The physics lie corpus is caught 12 of 12 with zero false positives on healthy controls. Evidence: `docs/lies.json`. Chunk K4.
- [ ] 5. A planted lie is found and fixed with an undo from a clean folder. Evidence: `docs/demo-lies.md`. Chunk K5.
- [ ] 6. The sealed A/B reproduces its interval and p from an exported bundle. Evidence: `docs/ab.json`. Chunk K6.
- [ ] 7. All five rigged comparisons are refused by name. Evidence: `docs/ab.json`. Chunk K6.
- [ ] 8. The Evaluate screen shows the verdict and the refusal without a fixture. Evidence: the K7 capture. Chunk K7.
- [ ] 9. Agent edits are reviewable, smoke-tested and reversible, and a predicate change is refused. Evidence: the K12 fixtures. Chunk K12.
- [ ] 10. A dataset has an identity, a split and a leakage refusal. Evidence: the K11 fixture. Chunk K11.
- [ ] 11. A policy exports, runs against the mock target and halts under 50 ms. Evidence: the K13 timing. Chunk K13.
- [ ] 12. Every surface has an empty, error and loading state in `docs/states.md`. Evidence: the K15 tests. Chunk K15.
- [ ] 13. The keyboard path reaches every action at 1280x800 and 200% zoom. Evidence: the K17 transcript. Chunk K17.
- [ ] 14. Accessibility has zero serious axe findings and every icon-only control has a name. Evidence: the K17 report. Chunk K17.
- [ ] 15. The dmg installs on three fresh accounts, one offline, and opens. Evidence: the K20 install notes. Chunk K18, K20.
- [ ] 16. Main, renderer and worker kills each recover to a sentence. Evidence: the K18 drills. Chunk K18.
- [ ] 17. A tampered update manifest and a tampered download are both refused. Evidence: the K18 fixtures. Chunk K18.
- [ ] 18. The claim bundle verifies offline on a machine with no Kepler. Evidence: the K20 verifier line. Chunk K20.
- [ ] 19. Docs, landing page and release notes pass the claims guard and the link check. Evidence: `pnpm gate` and `scripts/check-links.mjs`. Chunk K19.
- [ ] 20. The limitations are public: simulation only, no hardware, unsigned, Kaggle only. Evidence: `docs/limitations.md` and the landing page. Chunk K19.

**Cut-line rows.** Rows 2 to 4 are unaffected by K8. If K8 lands, add: the same URDF disagrees at a named link and millisecond, and the report separates engine from model, evidence `docs/cross-sim.md`. If it does not land, the release note says `second engine unavailable` and this paragraph is the waiver.
