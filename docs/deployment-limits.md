# What this deployment path will not do

This page is the text the landing copy may quote, and it is written to be quoted without a footnote.
Every sentence is a boundary rather than a capability.

**There is no robot.** The deployment path in this beta runs against a mock controller on the same
machine as the application. No command it computes leaves the process, no actuator receives a value,
and nothing here has been run on hardware. The word `simulated` appears on the Deploy station, in its
dry run, and in the capability matrix for that reason.

**The stop has been timed, not certified.** A hundred halts were measured on this laptop with a
fifty-millisecond watchdog; the numbers are in `docs/notes/K13.md` with the load they were measured
at. A motor amplifier's own stop, an emergency stop circuit, and a watchdog in a safety-rated
controller are three different things this build has never touched.

**The export is checked against itself.** An ONNX graph is compared with the checkpoint it came from
on twenty fixed observations at a tolerance of 1e-4. That proves the export did not transpose a
matrix. It does not prove the policy is any good, and it is not a parity check against a vendor's
runtime on a device.

**Nothing here is a safety case.** The envelope refuses to be wider than the model's own limits, the
watchdog latches a stop and the geofence clamps a command. Those are the behaviours this build can
test. They are not a risk assessment, an ISO 10218 claim, or a statement that a cell is safe to enter.

The rest of the boundaries are in `docs/limitations.md`, and the phrases this product will not use are
in `docs/claims.md`.
