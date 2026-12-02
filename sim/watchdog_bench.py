#!/usr/bin/env python3
"""How long the watchdog takes to notice a heartbeat that stopped, measured rather than promised.

The 50 ms watchdog is a number in the envelope, and a number in an envelope is not a stop. What this
measures is the interval between the last heartbeat a supervisor will ever receive and the instant it
latches its halt, over a hundred iterations, at the tick rate the control loop actually runs at.

It prints every sample, the three quantiles, and the machine's own load average with its core count —
because a laptop running five other jobs can make a correct loop late, and a number reported without
the load beside it is a number somebody will compare across machines.

    python sim/watchdog_bench.py --iterations 100 --tick-ms 1 --watchdog-ms 50
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from supervisor import Supervisor  # noqa: E402 - the decision under test is the shipped one


def one(iteration: int, tick_ms: float, watchdog_ms: float) -> dict:
    """One stop: heartbeats arrive at the tick rate, then stop, and the halt is timed from the last."""
    supervisor = Supervisor()
    heartbeat_at = time.perf_counter()
    last_beat = heartbeat_at
    halt_at = None
    steps = 0
    while time.perf_counter() - heartbeat_at < watchdog_ms / 1000.0 * 4:
        now = time.perf_counter()
        age_ms = (now - last_beat) * 1000.0
        answer = supervisor.step(age_ms, watchdog_ms, 0.25, -1.0, 1.0)
        steps += 1
        if answer["halted"] and halt_at is None:
            halt_at = now
            break
        if age_ms < tick_ms:
            """A heartbeat arrives every tick until it does not."""
            last_beat = now
        time.sleep(tick_ms / 1000.0)
    return {
        "iteration": iteration,
        "haltMs": None if halt_at is None else round((halt_at - last_beat) * 1000.0, 3),
        "steps": steps,
        "latched": halt_at is not None,
    }


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Time the watchdog halt over many iterations.")
    parser.add_argument("--iterations", type=int, default=100)
    parser.add_argument("--tick-ms", type=float, default=1.0)
    parser.add_argument("--watchdog-ms", type=float, default=50.0)
    args = parser.parse_args(argv)

    samples = [one(index, args.tick_ms, args.watchdog_ms) for index in range(args.iterations)]
    latched = [sample for sample in samples if sample["latched"]]
    halts = [float(sample["haltMs"]) for sample in latched if sample["haltMs"] is not None]
    """
    The number that is about the code rather than about the machine: how far past the watchdog the
    halt landed. The threshold is a decision that fires at the first tick whose heartbeat is stale, so
    the absolute latency is the watchdog plus one tick, and the overshoot is what scheduling cost.
    """
    overshoot = [round(value - args.watchdog_ms, 3) for value in halts]
    ordered = sorted(halts)
    ordered_overshoot = sorted(overshoot)
    at = lambda fraction: ordered[min(len(ordered) - 1, int(fraction * len(ordered)))] if ordered else None  # noqa: E731
    try:
        load = os.getloadavg()
    except OSError:
        load = (0.0, 0.0, 0.0)
    report = {
        "kind": "watchdog-bench",
        "iterations": args.iterations,
        "tickMs": args.tick_ms,
        "watchdogMs": args.watchdog_ms,
        "latched": len(latched),
        "unlatched": args.iterations - len(latched),
        "haltMs": {
            "min": min(halts) if halts else None,
            "p50": at(0.5),
            "p95": at(0.95),
            "max": max(halts) if halts else None,
            "mean": round(statistics.fmean(halts), 3) if halts else None,
        },
        "allUnderWatchdog": bool(halts) and all(value < args.watchdog_ms for value in halts),
        "overshootMs": {
            "min": min(overshoot) if overshoot else None,
            "p50": ordered_overshoot[len(ordered_overshoot) // 2] if overshoot else None,
            "p95": ordered_overshoot[min(len(ordered_overshoot) - 1, int(0.95 * len(ordered_overshoot)))] if overshoot else None,
            "max": max(overshoot) if overshoot else None,
        },
        "samples": halts,
        "load": {"one": round(load[0], 2), "five": round(load[1], 2), "fifteen": round(load[2], 2), "cores": os.cpu_count()},
    }
    sys.stdout.write(json.dumps(report) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
