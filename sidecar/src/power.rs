//! How many rollouts a question needs, and the refusal when no number is enough.
//!
//! The arithmetic is the normal approximation to two proportions and to McNemar's
//! discordant pairs. It is an approximation and it says so in the method name,
//! because a solver that presents an estimate as exact is the same defect as a
//! rate without its interval.

use crate::normal::z_for;

pub struct Power {
    pub power: f64,
    pub method: &'static str,
}

pub fn power_two_proportions(p1: f64, p2: f64, n: f64, confidence: f64) -> Power {
    let z = z_for(confidence);
    let delta = (p1 - p2).abs();
    if delta == 0.0 || n <= 0.0 {
        return Power { power: 1.0 - confidence, method: "normal-approximation" };
    }
    let pooled = (p1 + p2) / 2.0;
    let se_null = (2.0 * pooled * (1.0 - pooled) / n).sqrt();
    let se_alt = ((p1 * (1.0 - p1) + p2 * (1.0 - p2)) / n).sqrt();
    let z_beta = (delta - z * se_null) / se_alt;
    Power {
        power: standard_cumulative(z_beta),
        method: "normal-approximation",
    }
}

fn standard_cumulative(x: f64) -> f64 {
    0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2))
}

pub fn erf(x: f64) -> f64 {
    if x >= 0.0 {
        1.0 - crate::normal::erfc(x)
    } else {
        crate::normal::erfc(-x) - 1.0
    }
}

/// Rollouts per arm for an unpaired comparison, and an honest refusal when the
/// effect is too small for any plausible sample to resolve.
pub struct SampleSize {
    pub per_arm: f64,
    pub resolvable: bool,
    pub reason: Option<&'static str>,
    pub method: &'static str,
}

pub fn sample_size_two_proportions(
    p1: f64,
    p2: f64,
    desired_power: f64,
    confidence: f64,
) -> SampleSize {
    let delta = (p1 - p2).abs();
    if delta < 1e-4 {
        return SampleSize {
            per_arm: f64::INFINITY,
            resolvable: false,
            reason: Some("the two rates are the same number, so no sample resolves the difference"),
            method: "normal-approximation",
        };
    }
    let z_alpha = z_for(confidence);
    let z_beta = z_for(2.0 * desired_power - 1.0).max(0.0);
    let pooled = (p1 + p2) / 2.0;
    let term = z_alpha * (2.0 * pooled * (1.0 - pooled)).sqrt()
        + z_beta * (p1 * (1.0 - p1) + p2 * (1.0 - p2)).sqrt();
    let n = (term / delta).powi(2);
    let per_arm = n.ceil();

    if per_arm > 1.0e6 {
        return SampleSize {
            per_arm,
            resolvable: false,
            reason: Some(
                "resolving an effect this small needs more than a million rollouts an arm, which is not a measurement anyone will run",
            ),
            method: "normal-approximation",
        };
    }
    SampleSize { per_arm, resolvable: true, reason: None, method: "normal-approximation" }
}

/// Rollouts per arm for a paired comparison, given the share of pairs expected to
/// disagree. Paired designs pay for the discordant pairs rather than the arms,
/// which is why the number is a fraction of the unpaired one.
pub fn sample_size_mcnemar(
    p1: f64,
    p2: f64,
    discordant_share: f64,
    desired_power: f64,
    confidence: f64,
) -> SampleSize {
    let delta = (p1 - p2).abs();
    if delta < 1e-4 {
        return SampleSize {
            per_arm: f64::INFINITY,
            resolvable: false,
            reason: Some("the two rates are the same number, so no sample resolves the difference"),
            method: "mcnemar-normal-approximation",
        };
    }
    if !(0.0 < discordant_share && discordant_share <= 1.0) {
        return SampleSize {
            per_arm: f64::INFINITY,
            resolvable: false,
            reason: Some("the discordant share must be between zero and one, and it is the one thing a paired design must state"),
            method: "mcnemar-normal-approximation",
        };
    }
    let z_alpha = z_for(confidence);
    let z_beta = z_for(2.0 * desired_power - 1.0).max(0.0);
    // Under the alternative the discordant pair splits into the part explained by
    // the effect and the part that is noise.
    let disagreement = delta / discordant_share;
    let explained = (disagreement * discordant_share - discordant_share.powi(2)).max(0.0).sqrt();
    let term = z_alpha * discordant_share.sqrt() + z_beta * explained;
    if term == 0.0 {
        return SampleSize {
            per_arm: f64::INFINITY,
            resolvable: false,
            reason: Some("the discordant pairs carry no signal at this effect size"),
            method: "mcnemar-normal-approximation",
        };
    }
    let per_pair = (term / delta).powi(2);
    let per_arm = per_pair.ceil().max(1.0);
    if per_arm > 1.0e6 {
        return SampleSize {
            per_arm,
            resolvable: false,
            reason: Some(
                "resolving an effect this small needs more than a million pairs, which is not a measurement anyone will run",
            ),
            method: "mcnemar-normal-approximation",
        };
    }
    let _ = p1;
    let _ = p2;
    SampleSize { per_arm, resolvable: true, reason: None, method: "mcnemar-normal-approximation" }
}
