//! Wilson's score interval, Newcombe's hybrid score interval for the difference
//! between two independent proportions (method 10 of Newcombe 1998), Tango's score
//! interval for the difference between two paired proportions, and the
//! cluster-robust interval for a rate whose observations are nested.
//!
//! The cluster-robust interval exists because Wilson and McNemar both assume
//! independent observations, and a robot corpus almost never has them: two hundred
//! episodes driven in one scene are not two hundred independent trials, and thirty
//! frames of one object are not thirty. The unit of replication changes at every
//! layer, and computing the interval over the wrong one is how a robot number
//! inflates. This one is computed over the clusters the caller names — the scene, the
//! run, the frame cluster — and it says which unit it used rather than leaving a
//! reader to assume.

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

/// Tango's score interval for the difference between two **paired** proportions
/// (Tango 1998, Statistics in Medicine 17:891).
///
/// Newcombe's interval above assumes the two proportions are independent. When both
/// arms ran on the same seeds they are not: each episode is a pair, and only the
/// discordant pairs carry information about the difference. Tango inverts the score
/// test for `delta = p_b - p_a` using the constrained maximum likelihood estimate of the
/// discordant cell, which keeps the interval inside [-1, 1] and gives it close to
/// nominal coverage even with few discordant pairs.
///
/// `b_only` counts pairs the second arm solved and the first did not, `a_only` the
/// reverse, `pairs` all pairs including ties.
pub fn tango(a_only: f64, b_only: f64, pairs: f64, confidence: f64) -> Difference {
    if pairs <= 0.0 {
        return Difference { difference: 0.0, low: -1.0, high: 1.0 };
    }
    let z = z_for(confidence);
    let n = pairs;
    let n12 = b_only;
    let n21 = a_only;
    let difference = (n12 - n21) / n;
    // The score statistic at a hypothesised difference; it falls as delta rises.
    let score = |delta: f64| -> f64 {
        let w = -n12 - n21 + (2.0 * n - n12 + n21) * delta;
        let p21 = ((w * w + 8.0 * n * n21 * delta * (1.0 - delta)).max(0.0).sqrt() - w) / (4.0 * n);
        let variance = n * (2.0 * p21 + delta * (1.0 - delta));
        let numerator = n12 - n21 - n * delta;
        if variance <= 0.0 {
            if numerator.abs() < 1e-12 { 0.0 } else { numerator.signum() * f64::INFINITY }
        } else {
            numerator / variance.sqrt()
        }
    };
    // Each bound is where the score crosses its critical value, found by bisection
    // between the observed difference and the edge of [-1, 1].
    let solve = |target: f64, mut inside: f64, mut outside: f64| -> f64 {
        if (score(outside) - target) * (score(inside) - target) > 0.0 {
            return outside;
        }
        for _ in 0..200 {
            let middle = 0.5 * (inside + outside);
            if (score(middle) - target) * (score(inside) - target) > 0.0 {
                inside = middle;
            } else {
                outside = middle;
            }
        }
        0.5 * (inside + outside)
    };
    let low = solve(z, difference, -1.0);
    let high = solve(-z, difference, 1.0);
    Difference { difference, low: low.max(-1.0), high: high.min(1.0) }
}

/// The fewest clusters a between-cluster variance can be estimated from.
///
/// Two clusters give one degree of freedom and a variance that is mostly the
/// difference between two numbers; three gives two. Four is where the estimate
/// stops being a restatement of the corpus it came from, and it is a floor rather
/// than a comfort: the count is printed in the sentence a person reads, so a thin
/// corpus is visible beside its interval instead of hidden by it.
pub const MIN_CLUSTERS: usize = 4;

/// One cluster: the observations inside it summed, because the variance is computed
/// between clusters and the counts inside one are not independent of each other.
pub struct Cluster {
    pub successes: f64,
    pub trials: f64,
}

pub struct ClusterRefusal {
    pub message: String,
    /// How many clusters the interval would need, so the refusal names the count.
    pub needed: Option<usize>,
}

pub struct ClusterInterval {
    pub point: f64,
    pub low: f64,
    pub high: f64,
    /// The effective sample size the interval was computed at.
    pub effective: f64,
    /// The robust variance over the independent (iid) variance. One or more means the
    /// clustering costs information; below one the corpus is more even than chance.
    pub design_effect: f64,
    /// The intra-cluster correlation implied by the design effect, clamped to [0, 1].
    pub icc: f64,
    pub clusters: usize,
    pub episodes: f64,
}

/// A cluster-robust Wilson interval over clusters the caller declared.
///
/// The variance is the ratio (linearization) estimator over independent clusters,
/// `k/(k-1) * sum((s_i - p n_i)^2) / N^2`, which is the cluster-robust standard
/// error without a model for the clustering. It is turned into an interval by
/// effective sample size, Korn and Graubard's form: `n_eff = p(1-p) / var`, and the
/// Wilson interval at `n_eff`. That is deliberately the *same* Wilson function the
/// independent interval uses — one arithmetic, read at two sample sizes — rather
/// than a second interval implementation with its own edges.
///
/// The effective count is capped at the episode count. An estimated variance below
/// the iid one would otherwise buy more information than the corpus contains, and a
/// noisy variance estimated from few clusters is exactly where that would happen.
pub fn cluster_wilson(clusters: &[Cluster], z: f64) -> Result<ClusterInterval, ClusterRefusal> {
    let count = clusters.len();
    if count < MIN_CLUSTERS {
        return Err(ClusterRefusal {
            message: format!(
                "a cluster-robust interval needs at least {MIN_CLUSTERS} clusters to estimate a \
                 between-cluster variance, and this corpus has {count}: report the plain interval \
                 and say the clusters are too few rather than a robust one that is not robust"
            ),
            needed: Some(MIN_CLUSTERS),
        });
    }

    let episodes: f64 = clusters.iter().map(|cluster| cluster.trials).sum();
    if episodes <= 0.0 {
        return Err(ClusterRefusal {
            message: "the clusters hold no observations, so there is no rate to put an interval on".to_string(),
            needed: None,
        });
    }
    let successes: f64 = clusters.iter().map(|cluster| cluster.successes).sum();
    let point = successes / episodes;

    let spread: f64 = clusters
        .iter()
        .map(|cluster| {
            let residual = cluster.successes - point * cluster.trials;
            residual * residual
        })
        .sum();
    let k = count as f64;
    let robust = k / (k - 1.0) * spread / (episodes * episodes);

    let (effective, design_effect, icc) = if point <= 0.0 || point >= 1.0 || robust <= 0.0 {
        // A corpus where every observation agrees has no variance to correct; the
        // interval is the plain one at the whole corpus, and the design effect is
        // reported as zero rather than as a ratio nobody could compute.
        (episodes, 0.0, 0.0)
    } else {
        let iid = point * (1.0 - point) / episodes;
        let design_effect = robust / iid;
        let effective = (point * (1.0 - point) / robust).min(episodes);
        let mean_size = episodes / k;
        let icc = if mean_size > 1.0 {
            ((design_effect - 1.0) / (mean_size - 1.0)).clamp(0.0, 1.0)
        } else {
            0.0
        };
        (effective, design_effect, icc)
    };

    let interval = wilson(point * effective, effective, z);
    Ok(ClusterInterval {
        point,
        low: interval.low,
        high: interval.high,
        effective,
        design_effect,
        icc,
        clusters: count,
        episodes,
    })
}

#[cfg(test)]
mod tango_tests {
    use super::*;

    #[test]
    fn holds_the_observed_difference_and_stays_in_range() {
        for &(a, b, n) in &[(4.0, 10.0, 50.0), (0.0, 7.0, 20.0), (12.0, 0.0, 12.0), (3.0, 3.0, 100.0), (0.0, 1.0, 1.0)] {
            let d = tango(a, b, n, 0.95);
            assert!((d.difference - (b - a) / n).abs() < 1e-12);
            assert!(d.low <= d.difference + 1e-9 && d.difference <= d.high + 1e-9, "{a} {b} {n}");
            assert!(d.low >= -1.0 && d.high <= 1.0);
        }
    }

    #[test]
    fn is_symmetric_when_the_discordant_pairs_are_balanced() {
        let d = tango(6.0, 6.0, 40.0, 0.95);
        assert!(d.difference.abs() < 1e-12);
        assert!((d.low + d.high).abs() < 1e-6, "{} {}", d.low, d.high);
    }

    #[test]
    fn mirrors_when_the_arms_swap() {
        let one = tango(4.0, 10.0, 50.0, 0.95);
        let two = tango(10.0, 4.0, 50.0, 0.95);
        assert!((one.low + two.high).abs() < 1e-6 && (one.high + two.low).abs() < 1e-6);
    }

    #[test]
    fn narrows_with_more_pairs_and_widens_with_more_confidence() {
        let small = tango(2.0, 5.0, 20.0, 0.95);
        let large = tango(20.0, 50.0, 200.0, 0.95);
        assert!(large.high - large.low < small.high - small.low);
        let wider = tango(2.0, 5.0, 20.0, 0.99);
        assert!(wider.high - wider.low > small.high - small.low);
    }

    #[test]
    fn excludes_zero_on_a_lopsided_record_and_not_on_an_even_one() {
        assert!(tango(0.0, 14.0, 50.0, 0.95).low > 0.0);
        let even = tango(5.0, 5.0, 50.0, 0.95);
        assert!(even.low < 0.0 && even.high > 0.0);
    }

    #[test]
    fn is_narrower_than_the_unpaired_interval_when_most_pairs_agree() {
        // 50 pairs, 40 ties: the arms agree on most seeds, which Newcombe cannot use.
        let paired = tango(2.0, 8.0, 50.0, 0.95);
        let unpaired = newcombe(30.0, 50.0, 24.0, 50.0, 0.95);
        assert!(paired.high - paired.low < unpaired.high - unpaired.low);
    }
}
