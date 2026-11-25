//! Wilson's score interval, and Newcombe's hybrid score interval for the
//! difference between two independent proportions: method 10 of Newcombe 1998,
//! which combines two Wilson intervals and performs well across the small counts
//! a robot lab actually runs.

use crate::normal::z_for;

pub struct Interval {
    pub low: f64,
    pub high: f64,
}

/// Wilson's score interval. `z` is the two sided normal quantile.
pub fn wilson(successes: f64, trials: f64, z: f64) -> Interval {
    if trials <= 0.0 {
        return Interval { low: 0.0, high: 1.0 };
    }
    let p = successes / trials;
    let n = trials;
    let denom = 1.0 + z * z / n;
    let centre = (p + z * z / (2.0 * n)) / denom;
    let width = (z / denom) * (p * (1.0 - p) / n + z * z / (4.0 * n * n)).sqrt();
    Interval {
        low: (centre - width).max(0.0),
        high: (centre + width).min(1.0),
    }
}

pub struct Difference {
    pub difference: f64,
    pub low: f64,
    pub high: f64,
}

/// Newcombe's hybrid score interval for p1 - p2.
pub fn newcombe(
    successes1: f64,
    trials1: f64,
    successes2: f64,
    trials2: f64,
    confidence: f64,
) -> Difference {
    let z = z_for(confidence);
    let first = wilson(successes1, trials1, z);
    let second = wilson(successes2, trials2, z);
    let p1 = if trials1 > 0.0 { successes1 / trials1 } else { 0.0 };
    let p2 = if trials2 > 0.0 { successes2 / trials2 } else { 0.0 };
    let difference = p1 - p2;
    let lower = difference - ((p1 - first.low).powi(2) + (second.high - p2).powi(2)).sqrt();
    let upper = difference + ((first.high - p1).powi(2) + (p2 - second.low).powi(2)).sqrt();
    Difference {
        difference,
        low: lower.max(-1.0),
        high: upper.min(1.0),
    }
}
