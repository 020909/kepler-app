#!/usr/bin/env python3
"""The exported graph against the policy it came from, on fixed observations.

An export is a second implementation of an arithmetic, and the only thing that makes it trustworthy
is that both implementations answer the same on inputs nobody tuned for. So this computes the
checkpoint's own forward pass in numpy, runs the ONNX graph through ONNX Runtime, and reports the
largest difference over a fixed set of observations.

A mismatch is a finding, not a flake: `--perturb` moves one weight in the **reference** on purpose, so
the check can be shown to fail on the code that is wrong rather than only to pass on the code that is
right. The tolerance is 1e-4 in the policy's own units, which for this build means radians.

    python sim/onnx_parity.py --checkpoint checkpoint.json --onnx policy.onnx --samples 20 [--perturb]
"""
from __future__ import annotations

import argparse
import json
import sys

TOLERANCE = 1e-4


def reference(record: dict, observation: list[float]) -> list[float]:
    import numpy as np

    shapes = [np.asarray(shape, dtype=int).tolist() for shape in record["shapes"]]
    blocks = [np.asarray(block, dtype=np.float64).reshape(shape) for block, shape in zip(record["weights"], shapes)]
    w1, b1, w2, b2 = blocks
    scale = float(record.get("scale", 1.0) or 1.0)
    x = np.asarray(observation, dtype=np.float64) / scale
    hidden = np.maximum(0.0, x @ w1 + b1)
    return [float(value) for value in (hidden @ w2 + b2) * scale]


def observations(width: int, count: int) -> list[list[float]]:
    """A fixed, seeded set: the same twenty rows every run, so two runs are comparable."""
    import numpy as np

    rng = np.random.default_rng(20261201)
    return [[float(value) for value in row] for row in rng.uniform(-1.0, 1.0, size=(count, width))]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Compare an ONNX export with its checkpoint.")
    parser.add_argument("--checkpoint", required=True)
    parser.add_argument("--onnx", required=True)
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--tolerance", type=float, default=TOLERANCE)
    parser.add_argument("--perturb", action="store_true", help="move one weight in the reference, so the check is shown to fail")
    args = parser.parse_args(argv)

    import numpy as np
    import onnx
    import onnxruntime as ort

    with open(args.checkpoint, encoding="utf-8") as handle:
        record = json.load(handle)
    model = onnx.load(args.onnx)
    onnx.checker.check_model(model)
    session = ort.InferenceSession(args.onnx, providers=["CPUExecutionProvider"])

    if args.perturb:
        """The failure this test exists to catch: a graph that does not match its weights."""
        first = np.asarray(record["weights"][0], dtype=np.float64).reshape(-1)
        first[0] = first[0] + 1e-2
        record["weights"][0] = first.tolist()

    width = int(np.asarray(record["shapes"][0]).tolist()[0])
    rows = observations(width, args.samples)
    differences = []
    for row in rows:
        want = reference(record, row)
        got = session.run(None, {"observation": np.asarray([row], dtype=np.float32)})[0][0].tolist()
        differences.append(max(abs(a - b) for a, b in zip(want, got)))

    largest = max(differences) if differences else 0.0
    ok = largest <= args.tolerance
    sys.stdout.write(
        json.dumps(
            {
                "kind": "onnx-parity",
                "samples": len(rows),
                "tolerance": args.tolerance,
                "largest": largest,
                "checked": True,
                "ok": ok,
                "sentence": (
                    f"{len(rows)} observations agree within {largest:.2e}"
                    if ok
                    else f"the graph and its checkpoint differ by {largest:.2e}, past the {args.tolerance:.0e} tolerance"
                ),
            }
        )
        + "\n"
    )
    return 0 if ok else 3


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
