#!/usr/bin/env python3
"""The mock target's safety supervisor, as a decision rather than a promise.

It is deliberately small and pure: a heartbeat age past the watchdog latches a stop, a command
outside its limits is clamped, and an acknowledge is the only thing that clears the latch. The
process reads JSON lines so a test can hold it to the same decisions the TypeScript gate describes.
"""
from __future__ import annotations

import json
import sys


class Supervisor:
    def __init__(self) -> None:
        self.halted = False
        self.reason = "running"

    def step(self, heartbeat_age_ms: float, watchdog_ms: float, value: float, lower: float, upper: float) -> dict:
        if heartbeat_age_ms > watchdog_ms:
            self.halted = True
            self.reason = f"no heartbeat for {heartbeat_age_ms} ms, past the {watchdog_ms} ms watchdog"
        if self.halted:
            return {"halted": True, "value": 0.0, "clamped": False, "sentence": self.reason}
        clamped = False
        if value < lower:
            value = lower
            clamped = True
        elif value > upper:
            value = upper
            clamped = True
        return {"halted": False, "value": value, "clamped": clamped, "sentence": f"command {value} is inside {lower}..{upper}"}

    def acknowledge(self) -> dict:
        self.halted = False
        self.reason = "running"
        return {"acknowledged": True, "sentence": "the soft stop is cleared for a new command"}


def main() -> int:
    supervisor = Supervisor()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request = json.loads(line)
        if request.get("op") == "ack":
            answer = supervisor.acknowledge()
        else:
            answer = supervisor.step(
                float(request.get("heartbeat_age_ms", 0)),
                float(request.get("watchdog_ms", 50)),
                float(request.get("value", 0)),
                float(request.get("lower", -1)),
                float(request.get("upper", 1)),
            )
        answer["id"] = request.get("id")
        sys.stdout.write(json.dumps(answer) + "\n")
        sys.stdout.flush()
    return 0


if __name__ == "__main__":
    sys.exit(main())
