"""The sequential stop, inside a Kaggle job (K31, ENG-D2).

A port of `sidecar/src/seq.rs` (hedged capital betting confidence sequence, after Waudby-Smith and
Ramdas 2023): the same hedges, the same grid and the same boundary, so a job that stops itself
early stops exactly where Kepler's own sidecar would have said to. `tests/model-test-seq.test.ts`
runs both on the same win/loss counts and requires the same answer.

A "win" is a paired episode the second model solved and the first did not; a "loss" the reverse;
episodes both solved or both failed are ties and are not evidence either way. The comparison is
decided when the boundary around the win rate excludes one half.

    python kepler_seq.py <wins> <losses> [confidence]   # prints the reading as JSON
"""

import json
import math
import sys

HEDGES = (-0.9, -0.7, -0.5, -0.3, -0.15, -0.05, 0.05, 0.15, 0.3, 0.5, 0.7, 0.9)
BOUNDARY_STEPS = 2000


def log_capital(wins, losses, mu):
    scale = max(mu, 1.0 - mu)
    terms = []
    for hedge in HEDGES:
        lam = hedge / scale
        up = math.log(1.0 + lam * (1.0 - mu))
        down = math.log(1.0 - lam * mu)
        terms.append(wins * up + losses * down)
    largest = max(terms)
    summed = sum(math.exp(term - largest) for term in terms)
    return largest + math.log(summed) - math.log(len(HEDGES))


def rejects(wins, losses, mu, alpha):
    return log_capital(wins, losses, mu) >= math.log(1.0 / alpha)


def boundary(wins, losses, confidence=0.95):
    pairs = wins + losses
    if pairs == 0:
        return 0.0, 1.0
    alpha = 1.0 - confidence
    step = 1.0 / BOUNDARY_STEPS
    rate = wins / pairs
    start = min(int(_round_half_away(rate / step)), BOUNDARY_STEPS)

    def accepted(index):
        return not rejects(wins, losses, index * step, alpha)

    low = 0.0
    index = start
    while index > 0 and accepted(index):
        index -= 1
        low = index * step
    high = 1.0
    index = start
    while index < BOUNDARY_STEPS and accepted(index):
        index += 1
        high = index * step
    return low, high


def _round_half_away(value):
    """Rust's f64::round: halves away from zero (Python's round() goes to even)."""
    return math.floor(value + 0.5) if value >= 0 else -math.floor(-value + 0.5)


def read(wins, losses, confidence=0.95):
    """The reading at these counts: the boundary and which way, if any, it has decided."""
    low, high = boundary(wins, losses, confidence)
    side = "ahead" if low > 0.5 else "behind" if high < 0.5 else None
    return {"wins": wins, "losses": losses, "low": low, "high": high, "decided": side is not None, "side": side}


if __name__ == "__main__":
    confidence = float(sys.argv[3]) if len(sys.argv) > 3 else 0.95
    print(json.dumps(read(int(sys.argv[1]), int(sys.argv[2]), confidence)))
