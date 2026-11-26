//! The sequential stop: a hedged capital betting confidence sequence, after
//! Waudby-Smith and Ramdas (2023), the construction `confseq` ships as `betting_cs`.
//!
//! A sweep is a person at a desk watching pairs accumulate and wanting to stop the
//! moment the answer is clear. Stopping at the first pair count where a fixed horizon
//! interval excludes one half is not a test with a five percent error rate: the
//! interval was calibrated for one look, a person takes many, and the published
//! inflation for that habit is 16.5 percent. A confidence sequence is the object whose
//! boundary is correct at every stopping point at once, so a stopped run is not
//! invalidated by having been stopped.
//!
//! The construction: for a hypothesised success rate `mu`, each past pair contributes a
//! factor `1 + lambda * (X - mu)`, a bet on the observed pair placed with a signed
//! fraction `lambda` of the capital. A hedge is one such `lambda`, held at
//! `f / max(mu, 1 - mu)` so both factors stay positive for every pair outcome, which
//! makes the capital nonnegative and a martingale under `mu`. The mixture over a grid of
//! hedges is a martingale too, so Ville's inequality gives
//! `P(any pair count puts the boundary above 1/alpha) <= alpha` — the anytime guarantee,
//! with no correction and no peeking budget.
//!
//! The boundary is the set of `mu` the capital has not rejected, and it narrows as pairs
//! accumulate because every fresh pair multiplies it by a factor below one at the
//! running rate. A sweep that has stopped has crossed at a pair count and that decision
//! is latched: later pairs are a different experiment, and a stopped run is not
//! re-decided by data the person never waited for.
//!
//! The fixed horizon interval the sweep used to imply is computed here as well, for one
//! reason only: the simulation reports both, so the claim that the naive rule decides on
//! noise sooner is a number out of this file rather than a sentence in a document.

pub const METHOD: &str = "hedged-capital-betting-sequence";

/// The hedges each capital process is mixed over. Both signs, because the claim is
/// two sided: a run can be better than its baseline or worse, and the boundary has to
/// reach both. The magnitude cap of 0.95 keeps every factor positive on both signs.
const HEDGES: [f64; 12] = [-0.9, -0.7, -0.5, -0.3, -0.15, -0.05, 0.05, 0.15, 0.3, 0.5, 0.7, 0.9];

/// The grid the boundary is read off. A half thousandth of a rate is finer than any
/// pair count a sweep can afford can distinguish, and the grid is scanned once per run.
const BOUNDARY_STEPS: usize = 2000;

/// The pairs a boundary will look ahead for, so a hang on an unreachable crossing is a
/// refusal rather than a scan that never ends.
const MAX_PROJECTION: u32 = 4000;

pub struct Boundary {
    pub low: f64,
    pub high: f64,
}

/// The hedged capital, in log space, mixed over every hedge.
fn log_capital(wins: f64, losses: f64, mu: f64) -> f64 {
    let scale = mu.max(1.0 - mu);
    let mut terms = [0.0_f64; HEDGES.len()];
    for (index, hedge) in HEDGES.iter().enumerate() {
        let lambda = hedge / scale;
        let up = (1.0 + lambda * (1.0 - mu)).ln();
        let down = (1.0 - lambda * mu).ln();
        terms[index] = wins * up + losses * down;
    }
    let largest = terms.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let summed: f64 = terms.iter().map(|term| (term - largest).exp()).sum();
    largest + summed.ln() - (HEDGES.len() as f64).ln()
}

/// Whether the capital rejects `mu` at this confidence.
fn rejects(wins: f64, losses: f64, mu: f64, alpha: f64) -> bool {
    log_capital(wins, losses, mu) >= (1.0 / alpha).ln()
}

/// The set of rates the capital has not rejected, as the interval around the running
/// rate. With no pairs the capital is one everywhere and the boundary is the whole of
/// zero to one, which is the honest statement rather than an empty bar.
pub fn boundary(wins: u32, losses: u32, confidence: f64) -> Boundary {
    let pairs = wins + losses;
    if pairs == 0 {
        return Boundary { low: 0.0, high: 1.0 };
    }
    let alpha = 1.0 - confidence;
    let step = 1.0 / (BOUNDARY_STEPS as f64);
    let rate = (wins as f64) / (pairs as f64);
    let start = ((rate / step).round() as usize).min(BOUNDARY_STEPS);

    let accepted = |index: usize| !rejects(wins as f64, losses as f64, index as f64 * step, alpha);

    let mut low = 0.0;
    let mut index = start;
    while index > 0 && accepted(index) {
        index -= 1;
        low = index as f64 * step;
    }
    let mut high = 1.0;
    let mut index = start;
    while index < BOUNDARY_STEPS && accepted(index) {
        index += 1;
        high = index as f64 * step;
    }
    Boundary { low, high }
}

/// One reading of the boundary at a pair count, which is what a sweep's record keeps.
pub struct Reading {
    pub pairs: u32,
    pub wins: u32,
    pub losses: u32,
    pub rate: f64,
    pub low: f64,
    pub high: f64,
    pub decided: bool,
    /// Which way the boundary excludes the null, when it does.
    pub side: Option<&'static str>,
    pub crossed_at: Option<u32>,
    /// The pair count at which a sweep continuing at the observed rate would cross.
    pub resolves_at: Option<u32>,
}

/// Read the boundary at `wins` and `losses`.
///
/// `crossed_at` is the latch: a sweep that has already stopped crossed at a pair count,
/// and later readings carry that count rather than revisiting the decision.
pub fn read(
    wins: u32,
    losses: u32,
    confidence: f64,
    budget: u32,
    crossed_at: Option<u32>,
) -> Reading {
    let pairs = wins + losses;
    let interval = boundary(wins, losses, confidence);
    let rate = if pairs == 0 { 0.0 } else { (wins as f64) / (pairs as f64) };
    let ahead = interval.low > 0.5;
    let behind = interval.high < 0.5;
    let decided = crossed_at.is_some() || ahead || behind;
    let side = if ahead {
        Some("ahead")
    } else if behind {
        Some("behind")
    } else {
        None
    };
    let latched = crossed_at.or(if ahead || behind { Some(pairs) } else { None });

    let resolves_at = if decided || pairs == 0 {
        None
    } else {
        project(wins, losses, rate, budget.saturating_sub(pairs).min(MAX_PROJECTION), confidence)
            .map(|additional| pairs + additional)
    };

    Reading {
        pairs,
        wins,
        losses,
        rate,
        low: interval.low,
        high: interval.high,
        decided,
        side,
        crossed_at: latched,
        resolves_at,
    }
}

/// How many further pairs at the observed rate would cross the boundary.
///
/// This is a projection and the surface says so: it assumes the next pairs arrive at the
/// rate the last ones did, which is what a person deciding whether to keep waiting is
/// asking about, and it is not a promise about what the next pairs will do.
fn project(wins: u32, losses: u32, rate: f64, horizon: u32, confidence: f64) -> Option<u32> {
    let alpha = 1.0 - confidence;
    for additional in 1..=horizon {
        let ahead = (additional as f64) * rate;
        let behind = (additional as f64) * (1.0 - rate);
        let either = rejects(wins as f64 + ahead, losses as f64 + behind, 0.5, alpha)
            || rejects(wins as f64 + behind, losses as f64 + ahead, 0.5, alpha);
        if either {
            return Some(additional);
        }
    }
    None
}

/// The fixed horizon interval, for the comparison the simulation prints and nothing else.
fn fixed_horizon_decides(wins: u32, losses: u32, z: f64) -> bool {
    let pairs = wins + losses;
    if pairs == 0 {
        return false;
    }
    let centre = ((wins as f64) + 0.5 * z * z) / ((pairs as f64) + z * z);
    let spread = (z / ((pairs as f64) + z * z))
        * (wins as f64 * losses as f64 / (pairs as f64) + 0.25 * z * z).sqrt();
    centre - spread > 0.5 || centre + spread < 0.5
}

pub struct Simulation {
    pub runs: u32,
    pub max_pairs: u32,
    pub sequence_decisions: u32,
    pub naive_decisions: u32,
    pub sequence_median_pairs: f64,
    pub naive_median_pairs: f64,
}

/// The splitmix64 generator, so the validation is the same arithmetic on every machine
/// and every run: a simulation whose answer moves with its seed proves nothing.
struct Random(u64);

impl Random {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut mixed = self.0;
        mixed = (mixed ^ (mixed >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        mixed ^ (mixed >> 31)
    }

    fn uniform(&mut self) -> f64 {
        (self.next() >> 11) as f64 / ((1_u64 << 53) as f64)
    }
}

/// A confidence sequence's whole reason for existing, measured: run trials under the null
/// — a true paired rate of one half, so any decision is a false positive — stop at the
/// first pair count that decides, and report how often that happened. The fixed horizon
/// rule is run over the same streams, so the two rates in the response are the same data
/// read two ways.
pub fn simulate(runs: u32, max_pairs: u32, confidence: f64, seed: u64) -> Simulation {
    let alpha = 1.0 - confidence;
    let z = 1.959_963_984_540_054;
    let mut random = Random(seed);
    let mut sequence_decisions = 0_u32;
    let mut naive_decisions = 0_u32;
    let mut sequence_at: Vec<u32> = Vec::new();
    let mut naive_at: Vec<u32> = Vec::new();

    for _ in 0..runs {
        let mut wins = 0_u32;
        let mut losses = 0_u32;
        let mut sequence_crossed = false;
        let mut naive_crossed = false;
        for pair in 1..=max_pairs {
            if random.uniform() < 0.5 {
                wins += 1;
            } else {
                losses += 1;
            }
            if !sequence_crossed && rejects(wins as f64, losses as f64, 0.5, alpha) {
                sequence_crossed = true;
                sequence_decisions += 1;
                sequence_at.push(pair);
            }
            if !naive_crossed && fixed_horizon_decides(wins, losses, z) {
                naive_crossed = true;
                naive_decisions += 1;
                naive_at.push(pair);
            }
        }
    }

    Simulation {
        runs,
        max_pairs,
        sequence_decisions,
        naive_decisions,
        sequence_median_pairs: median(&mut sequence_at),
        naive_median_pairs: median(&mut naive_at),
    }
}

fn median(values: &mut Vec<u32>) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    values.sort_unstable();
    let middle = values.len() / 2;
    if values.len() % 2 == 0 {
        (values[middle - 1] as f64 + values[middle] as f64) / 2.0
    } else {
        values[middle] as f64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(actual: f64, expected: f64, tolerance: f64) {
        assert!(
            (actual - expected).abs() <= tolerance,
            "expected {expected}, got {actual}"
        );
    }

    #[test]
    fn no_pairs_is_the_whole_interval_rather_than_a_claim() {
        let reading = read(0, 0, 0.95, 120, None);
        close(reading.low, 0.0, 1e-12);
        close(reading.high, 1.0, 1e-12);
        assert!(!reading.decided);
        assert_eq!(reading.resolves_at, None);
    }

    #[test]
    fn the_validation_is_two_thousand_null_trials_and_the_false_positive_rate_is_under_six_percent() {
        let result = simulate(2000, 400, 0.95, 20_261_125);
        let sequence_rate = f64::from(result.sequence_decisions) / f64::from(result.runs);
        let naive_rate = f64::from(result.naive_decisions) / f64::from(result.runs);
        assert!(
            sequence_rate < 0.06,
            "the sequence decided {sequence_rate} of the time under the null"
        );
        assert!(
            naive_rate > 0.10,
            "the naive interval only decided {naive_rate} of the time, so this run proves nothing"
        );
        assert!(
            result.naive_median_pairs < result.sequence_median_pairs,
            "naive median {} against sequence median {}",
            result.naive_median_pairs,
            result.sequence_median_pairs
        );
    }

    #[test]
    fn the_same_seed_gives_the_same_validation() {
        let first = simulate(200, 200, 0.95, 7);
        let second = simulate(200, 200, 0.95, 7);
        assert_eq!(first.sequence_decisions, second.sequence_decisions);
        assert_eq!(first.naive_decisions, second.naive_decisions);
    }

    #[test]
    fn the_boundary_never_widens_as_pairs_accumulate_at_one_rate() {
        let mut previous = f64::INFINITY;
        for pairs in (20..=400).step_by(20) {
            let wins = (pairs * 6) / 10;
            let interval = boundary(wins, pairs - wins, 0.95);
            let width = interval.high - interval.low;
            assert!(
                width <= previous + 1e-9,
                "the boundary widened at {pairs} pairs: {width} against {previous}"
            );
            previous = width;
        }
    }

    #[test]
    fn a_rate_exactly_at_the_truth_is_never_decided() {
        for pairs in (2..=400).step_by(2) {
            let reading = read(pairs / 2, pairs / 2, 0.95, 120, None);
            assert!(!reading.decided, "decided at {pairs} pairs of pure noise");
        }
    }

    #[test]
    fn a_crossed_boundary_stays_crossed() {
        let crossed = read(40, 10, 0.95, 200, None);
        assert!(crossed.decided);
        assert_eq!(crossed.crossed_at, Some(50));
        let later = read(40, 30, 0.95, 200, crossed.crossed_at);
        assert!(later.decided);
        assert_eq!(later.crossed_at, Some(50));
        assert_eq!(later.side, None);
    }

    #[test]
    fn the_naive_interval_claims_a_difference_before_the_sequence_does() {
        let z = 1.959_963_984_540_054;
        let mut naive = None;
        let mut sequence = None;
        let mut wins = 0_u32;
        let mut losses = 0_u32;
        for pair in 1..=400_u32 {
            if pair % 10 < 6 {
                wins += 1;
            } else {
                losses += 1;
            }
            if naive.is_none() && fixed_horizon_decides(wins, losses, z) {
                naive = Some(pair);
            }
            if sequence.is_none() && rejects(wins as f64, losses as f64, 0.5, 0.05) {
                sequence = Some(pair);
            }
        }
        let naive_at = naive.expect("the naive interval should decide on this stream");
        let sequence_at = sequence.expect("the sequence should decide on this stream");
        assert!(
            naive_at < sequence_at,
            "naive decided at {naive_at} and the sequence at {sequence_at}"
        );
    }

    #[test]
    fn the_projection_names_the_first_pair_count_that_resolves() {
        let (wins, losses) = (41_u32, 19_u32);
        let reading = read(wins, losses, 0.95, 200, None);
        assert!(!reading.decided);
        let at = reading.resolves_at.expect("41 wins of 60 should resolve within 200 pairs");
        assert!(at > reading.pairs);
        let additional = at - reading.pairs;
        let rate = f64::from(wins) / f64::from(wins + losses);
        let alpha = 0.05;
        let ahead = |extra: u32| {
            rejects(
                f64::from(wins) + f64::from(extra) * rate,
                f64::from(losses) + f64::from(extra) * (1.0 - rate),
                0.5,
                alpha,
            )
        };
        assert!(ahead(additional), "the projected pair count did not decide");
        assert!(!ahead(additional - 1), "the projection named a pair count later than the first one");
    }
}
