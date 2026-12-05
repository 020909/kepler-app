//! Prediction-powered inference for a robot's real success rate (K31).
//!
//! Simulation is cheap and biased; the real robot is honest and expensive. With a few real trials
//! that also ran in simulation on the same seeds (the paired set) and many simulation-only trials
//! (the unlabeled set), the real rate is estimated as
//!
//!   theta = lambda * mean(sim, unlabeled) + mean(real - lambda * sim, paired)
//!
//! which stays unbiased however wrong the simulator is: the paired set measures and removes its
//! bias. Lambda is PPI++'s power tuning (Angelopoulos, Duchi, Zrnic 2023), the variance-minimising
//! weight clipped to [0, 1]; lambda = 0 is the real trials alone, so tuning never does worse than
//! ignoring the simulator. The interval is the normal one on that estimate, clipped to [0, 1], as
//! in "Reliable and Scalable Robot Policy Evaluation with Imperfect Simulators" (arXiv 2510.04354).

use crate::normal::z_for;

pub struct Ppi {
    pub estimate: f64,
    pub low: f64,
    pub high: f64,
    pub lambda: f64,
    /// The real-only interval half-width over this one's: how many real trials the simulator was worth.
    pub gain: f64,
    pub real_only_low: f64,
    pub real_only_high: f64,
}

fn mean(values: &[f64]) -> f64 {
    values.iter().sum::<f64>() / values.len() as f64
}

fn variance(values: &[f64]) -> f64 {
    if values.len() < 2 {
        return 0.0;
    }
    let m = mean(values);
    values.iter().map(|v| (v - m).powi(2)).sum::<f64>() / (values.len() as f64 - 1.0)
}

fn covariance(a: &[f64], b: &[f64]) -> f64 {
    if a.len() < 2 {
        return 0.0;
    }
    let (ma, mb) = (mean(a), mean(b));
    a.iter().zip(b).map(|(x, y)| (x - ma) * (y - mb)).sum::<f64>() / (a.len() as f64 - 1.0)
}

pub fn ppi(real: &[f64], paired_sim: &[f64], unlabeled_sim: &[f64], confidence: f64) -> Ppi {
    let z = z_for(confidence);
    let n = real.len() as f64;
    let big_n = unlabeled_sim.len() as f64;
    let real_mean = mean(real);
    let real_half = z * (variance(real) / n).sqrt();
    let clip = |v: f64| v.clamp(0.0, 1.0);
    let var_f = variance(&[paired_sim, unlabeled_sim].concat());
    let lambda = if big_n == 0.0 || var_f <= 0.0 { 0.0 } else { (covariance(real, paired_sim) / ((1.0 + n / big_n) * var_f)).clamp(0.0, 1.0) };
    let residual: Vec<f64> = real.iter().zip(paired_sim).map(|(y, f)| y - lambda * f).collect();
    let estimate = if big_n == 0.0 { real_mean } else { lambda * mean(unlabeled_sim) + mean(&residual) };
    let var = if big_n == 0.0 { variance(real) / n } else { lambda * lambda * variance(unlabeled_sim) / big_n + variance(&residual) / n };
    let half = z * var.sqrt();
    Ppi {
        estimate: clip(estimate),
        low: clip(estimate - half),
        high: clip(estimate + half),
        lambda,
        gain: if half > 0.0 { real_half / half } else { 1.0 },
        real_only_low: clip(real_mean - real_half),
        real_only_high: clip(real_mean + real_half),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lcg(seed: &mut u64) -> f64 {
        *seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((*seed >> 33) as f64) / (1u64 << 31) as f64
    }

    #[test]
    fn a_faithful_simulator_narrows_the_interval() {
        // Real success is the simulator's outcome, flipped 10% of the time.
        let mut seed = 7u64;
        let mut real = vec![];
        let mut paired = vec![];
        for _ in 0..40 {
            let sim = if lcg(&mut seed) < 0.6 { 1.0 } else { 0.0 };
            let flip = lcg(&mut seed) < 0.1;
            paired.push(sim);
            real.push(if flip { 1.0 - sim } else { sim });
        }
        let unlabeled: Vec<f64> = (0..2000).map(|_| if lcg(&mut seed) < 0.6 { 1.0 } else { 0.0 }).collect();
        let answer = ppi(&real, &paired, &unlabeled, 0.95);
        assert!(answer.gain > 1.3, "gain {}", answer.gain);
        assert!(answer.lambda > 0.5);
        assert!(answer.low <= answer.estimate && answer.estimate <= answer.high);
    }

    #[test]
    fn a_biased_simulator_is_corrected_not_believed() {
        // The simulator says 90%; the real robot succeeds 50% of the time, independently.
        let mut seed = 11u64;
        let paired: Vec<f64> = (0..60).map(|_| if lcg(&mut seed) < 0.9 { 1.0 } else { 0.0 }).collect();
        let real: Vec<f64> = (0..60).map(|_| if lcg(&mut seed) < 0.5 { 1.0 } else { 0.0 }).collect();
        let unlabeled: Vec<f64> = (0..3000).map(|_| if lcg(&mut seed) < 0.9 { 1.0 } else { 0.0 }).collect();
        let answer = ppi(&real, &paired, &unlabeled, 0.95);
        assert!(answer.lambda < 0.3, "lambda {}", answer.lambda);
        assert!(answer.low < 0.6 && answer.high > 0.4, "{} to {}", answer.low, answer.high);
        assert!(answer.gain <= 1.2);
    }

    #[test]
    fn without_simulation_it_is_the_real_trials_alone() {
        let real = [1.0, 0.0, 1.0, 1.0];
        let answer = ppi(&real, &[1.0, 0.0, 1.0, 1.0], &[], 0.95);
        assert_eq!(answer.lambda, 0.0);
        assert!((answer.estimate - 0.75).abs() < 1e-12);
        assert!((answer.low - answer.real_only_low).abs() < 1e-12);
    }
}
