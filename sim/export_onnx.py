#!/usr/bin/env python3
"""A checkpoint as an ONNX graph, built from the weights rather than from a framework.

The policy this build trains is a two layer net with a measured scale on either side of it, and the
export is that arithmetic written down: MatMul, Add, Relu, MatMul, Add, Mul. It is built with
`onnx.helper` on purpose — a torch exporter would drag a multi-gigabyte framework onto this machine
to describe a 300-parameter multiply, and the file it produced would still be checked by the same
`onnx.checker` this one is.

The file travels with a sidecar that says what it is: the input width, the output width, the scale,
the digest of the checkpoint it came from, and whether the checker accepted it. A consumer that finds
an `.onnx` and no sidecar has a graph whose scale it would have to guess, and a policy fed values at
the wrong scale produces plausible garbage.

    python sim/export_onnx.py --checkpoint checkpoint.json --out policy.onnx
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys

OPSET = 17
IR_VERSION = 8


def fail(reason: str, code: int = 2) -> None:
    sys.stdout.write(json.dumps({"kind": "refused", "reason": reason}) + "\n")
    raise SystemExit(code)


def blocks_of(record: dict) -> list:
    """The four weight blocks as matrices, in the convention the checkpoint records.

    A block is either the matrix itself or flattened with its shape beside it, and both are the same
    weights; the count check is what tells them apart from a lie about the shape.
    """
    shapes = record.get("shapes")
    weights = record.get("weights")
    if not isinstance(shapes, list) or not isinstance(weights, list) or len(shapes) != len(weights):
        fail("the checkpoint records shapes and weight blocks that cannot be paired")
    import numpy as np

    blocks = []
    for block, shape in zip(weights, shapes):
        matrix = np.asarray(block, dtype=np.float64)
        if matrix.size != int(np.prod(shape)):
            fail(f"the checkpoint records shape {shape} for a block holding {matrix.size} numbers")
        blocks.append(matrix.reshape([int(side) for side in shape]))
    if len(blocks) != 4:
        fail(f"the checkpoint holds {len(blocks)} weight blocks and this exporter writes a two-layer net of four")
    return blocks


def build(checkpoint_path: str, output_path: str) -> dict:
    import numpy as np
    import onnx
    from onnx import TensorProto, helper, numpy_helper

    with open(checkpoint_path, encoding="utf-8") as handle:
        text = handle.read()
        record = json.loads(text)
    if record.get("kind") != "kepler-checkpoint":
        fail(f"{checkpoint_path} is not a Kepler checkpoint: it says kind {record.get('kind')!r}", 2)
    w1, b1, w2, b2 = blocks_of(record)
    scale = float(record.get("scale", 1.0) or 1.0)
    inputs = int(w1.shape[0])
    hidden = int(w1.shape[1])
    outputs = int(w2.shape[1])

    constants = [
        numpy_helper.from_array(w1.astype(np.float32), "w1"),
        numpy_helper.from_array(b1.reshape(-1).astype(np.float32), "b1"),
        numpy_helper.from_array(w2.astype(np.float32), "w2"),
        numpy_helper.from_array(b2.reshape(-1).astype(np.float32), "b2"),
        numpy_helper.from_array(np.asarray([scale], dtype=np.float32), "scale"),
    ]
    """Every running dimension is declared; nothing here leaves a symbolic width a driver must guess."""
    counted = numpy_helper.from_array(np.asarray([1.0 / scale], dtype=np.float32), "invScale")
    nodes = [
        helper.make_node("Mul", ["observation", "invScale"], ["scaled"], name="divide_by_scale"),
        helper.make_node("MatMul", ["scaled", "w1"], ["hidden_pre"], name="layer1_matmul"),
        helper.make_node("Add", ["hidden_pre", "b1"], ["hidden_bias"], name="layer1_bias"),
        helper.make_node("Relu", ["hidden_bias"], ["hidden"], name="layer1_relu"),
        helper.make_node("MatMul", ["hidden", "w2"], ["out_pre"], name="layer2_matmul"),
        helper.make_node("Add", ["out_pre", "b2"], ["out_bias"], name="layer2_bias"),
        helper.make_node("Mul", ["out_bias", "scale"], ["action"], name="multiply_by_scale"),
    ]
    graph = helper.make_graph(
        nodes,
        "kepler-policy",
        [
            helper.make_tensor_value_info("observation", TensorProto.FLOAT, [1, inputs]),
        ],
        [helper.make_tensor_value_info("action", TensorProto.FLOAT, [1, outputs])],
        initializer=[*constants, counted],
    )
    model = helper.make_model(graph, producer_name="kepler", opset_imports=[helper.make_opsetid("", OPSET)])
    model.ir_version = IR_VERSION
    onnx.checker.check_model(model)
    onnx.save(model, output_path)

    sidecar = {
        "kind": "kepler-onnx",
        "version": 1,
        "graph": os.path.basename(output_path),
        "opset": OPSET,
        "inputs": inputs,
        "outputs": outputs,
        "hidden": hidden,
        "scale": scale,
        "checkpointDigest": f"sha256:{hashlib.sha256(text.encode()).hexdigest()}",
        "checked": True,
        "observation": record.get("observation"),
    }
    with open(f"{output_path}.json", "w", encoding="utf-8") as handle:
        json.dump(sidecar, handle, indent=2)
        handle.write("\n")
    return sidecar


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Export a Kepler checkpoint as an ONNX graph.")
    parser.add_argument("--checkpoint", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    sidecar = build(args.checkpoint, args.out)
    sys.stdout.write(json.dumps({"kind": "exported", "path": args.out, **sidecar}) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
