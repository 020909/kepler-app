#!/usr/bin/env python3
"""The approved executable-load worker.

This is the one path in discovery that may execute a project file: an explicitly approved request
loads one MJCF with MuJoCo, or expands one Xacro, in this subprocess. The desktop never imports
MuJoCo or Xacro; it writes one JSON line and reads one answer, with a timeout it enforces itself.

Protocol, version 1:

    {"version": 1, "id": 7, "op": "load-mjcf", "path": "/abs/scene.mjcf", "timeout_ms": 15000}
    {"version": 1, "id": 8, "op": "expand-xacro", "path": "/abs/robot.xacro", "timeout_ms": 15000}

A success carries the same version and id and `kind: loaded` or `kind: expanded`. A refusal carries
`kind: refused`, a closed `code` and a sentence. The process answers one request per line and exits
when stdin closes; the caller kills it on timeout or cancellation.
"""
from __future__ import annotations

import hashlib
import json
import signal
import sys
from typing import Any

PROTOCOL_VERSION = 1
MAX_XACRO_BYTES = 1_048_576


def emit(payload: dict) -> None:
    payload.setdefault("version", PROTOCOL_VERSION)
    sys.stdout.write(json.dumps(payload, default=float) + "\n")
    sys.stdout.flush()


def refuse(identifier: object, code: str, reason: str) -> None:
    emit({"id": identifier, "kind": "refused", "code": code, "reason": reason})


class Timeout(Exception):
    pass


def _alarm(_signum: int, _frame: Any) -> None:
    raise Timeout()


def load_mjcf(path: str) -> dict:
    import mujoco

    model = mujoco.MjModel.from_xml_path(path)
    return {
        "kind": "loaded",
        "simulator": "MuJoCo",
        "simulator_version": str(getattr(mujoco, "__version__", "unknown")),
        "bodies": int(model.nbody),
        "joints": int(model.njnt),
        "nq": int(model.nq),
        "nu": int(model.nu),
    }


def expand_xacro(path: str) -> dict:
    import xacro

    document = xacro.process_file(path)
    xml = document.toxml()
    encoded = xml.encode("utf-8")
    return {
        "kind": "expanded",
        "bytes": len(encoded),
        "sha256": hashlib.sha256(encoded).hexdigest(),
        "truncated": len(encoded) > MAX_XACRO_BYTES,
        "xml": xml[:MAX_XACRO_BYTES],
    }


def main() -> int:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError as error:
            refuse(None, "BAD_REQUEST", f"not a JSON request: {error}")
            continue
        identifier = request.get("id")
        if request.get("version") != PROTOCOL_VERSION:
            refuse(identifier, "BAD_REQUEST", f"protocol version {request.get('version')!r} is not {PROTOCOL_VERSION}")
            continue
        operation = request.get("op")
        path = request.get("path")
        if operation not in ("load-mjcf", "expand-xacro"):
            refuse(identifier, "UNKNOWN_OP", f"unknown operation {operation!r}")
            continue
        if not isinstance(path, str) or path.strip() == "":
            refuse(identifier, "BAD_REQUEST", "the request names no path")
            continue
        timeout_ms = request.get("timeout_ms")
        if not isinstance(timeout_ms, (int, float)) or timeout_ms <= 0:
            refuse(identifier, "BAD_REQUEST", "the request names no positive timeout_ms")
            continue
        signal.signal(signal.SIGALRM, _alarm)
        signal.setitimer(signal.ITIMER_REAL, float(timeout_ms) / 1000.0)
        try:
            answer = load_mjcf(path) if operation == "load-mjcf" else expand_xacro(path)
            emit({"id": identifier, **answer})
        except Timeout:
            refuse(identifier, "LOAD_TIMEOUT", f"the load did not finish within {timeout_ms} ms")
        except FileNotFoundError as error:
            refuse(identifier, "MJCF_MISSING", f"the file is not there: {error}")
        except ImportError as error:
            refuse(identifier, "DEPENDENCY_MISSING", f"the worker cannot import what this load needs: {error}")
        except Exception as error:  # noqa: BLE001 - the refusal is the product
            code = "MJCF_PARSE_ERROR" if operation == "load-mjcf" else "XACRO_FAILED"
            refuse(identifier, code, f"{type(error).__name__}: {error}")
        finally:
            signal.setitimer(signal.ITIMER_REAL, 0)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
