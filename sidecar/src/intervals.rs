//! Wilson's score interval, Newcombe's hybrid score interval for the difference
//! between two independent proportions (method 10 of Newcombe 1998), and the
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
