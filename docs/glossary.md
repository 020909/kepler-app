# Glossary

Nine words the UI uses. Each one has a meaning in this product and a meaning it must not drift into, so the
same word on a panel, in a doc and in a receipt says the same thing. Keep the table in this order; K0.12's
guard test reads it.

| Term | What it means here | What it does not mean |
| --- | --- | --- |
| workspace | The project folder the user opened, plus the report discovery wrote about it: robots, datasets, worlds, unknowns and diagnostics, each with evidence and a reason. | A copy of the project, a second project store, or anything written into the folder without the user asking for it. |
| embodiment | The typed robot description Kepler builds from one MJCF or URDF file: links, joints, limits, actuators, sensors, conventions and per-field provenance. One file, one embodiment. | A simulator, a scene, or a claim that the robot is physically correct. |
| world | The scene an embodiment is placed in, as a reference to the source file plus a content hash. | A run, or a simulation result. |
| suite | A locked set of initial states and the predicate a comparison is scored against, identified by a hash. | Any list of episodes, or a set the user can quietly edit and keep claiming on. |
| run | One execution of a policy in a world from a seed, producing a log, a state hash and an outcome. | A chunk of work, a training job, or a comparison on its own. |
| policy | The controller under test, scripted or learned, with its checkpoint digest when there is one. | The training job that produced it, or a promise about how it behaves. |
| target | Where a run or an export is going: this machine, Kaggle, or a simulated deployment destination. | The robot itself, or hardware that has not been approved. |
| claim | A statement recorded only when the evidence supports it, carrying the suite, seeds, engine and interval that make it checkable. | A signature, a badge, or a statement that the physics is verified. |
| receipt | The identifiers behind a number on screen: git sha, dirty-diff hash, embodiment hash, suite hash, seed list, engine version, per-episode outcomes and the verifier line. | A log file, a screenshot, or proof of correctness. |

## Why these nine

They are the nouns a person uses when they try to say what happened. A word that can mean both "the robot"
and "the simulation of the robot" is how a simulation result becomes a hardware claim, so each row above
closes that gap rather than adding a synonym.
