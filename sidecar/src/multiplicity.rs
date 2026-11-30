//! Holm's step-down correction over a family of comparisons the caller declared.
//!
//! A family is the set of tests a reader would treat as one search: four suites against four
//! policies is twelve tests under one heading, and twelve uncorrected p-values are not twelve
//! findings. Holm's step-down is what the most careful published work in this field applies, and
//! it dominates Bonferroni at every family size, so there is no argument for the simpler one.
//!
//! Two rules are the reason this is a module rather than three lines in the request handler.
//!
//! **The family is declared by the caller and never guessed.** The name travels with the
//! adjusted values because an adjusted number whose family is invisible is worse than a raw one:
//! a reader cannot tell `p = 0.03` corrected over four tests from `p = 0.03` corrected over forty.
//!
//! **A family of one is not corrected, and it is not a p of 1.** Holm is defined over two or more
//! tests; below that the honest output is that no correction applies, and the caller prints that
//! sentence rather than a number a reader could mistake for a test that ran.

/// The smallest family a correction is defined over.
pub const MIN_FAMILY: usize = 2;

/// One comparison's place in its family, alongside the raw p the caller supplied.
pub struct Corrected {
    /// The input position, so the caller can pair these back without re-sorting.
    pub adjusted: f64,
    /// One for the smallest raw p, up to the family size.
    pub rank: usize,
    pub rejected: bool,
}

pub struct Holm {
    pub count: usize,
    pub applicable: bool,
    /// Why no correction applies, when it does not.
    pub refusal: Option<String>,
    /// How many comparisons survive at `alpha`, or None when no correction was computed.
    pub survivors: Option<usize>,
    /// Aligned to the input order.
    pub corrected: Vec<Corrected>,
}

/// Holm–Bonferroni over the raw p-values, in the order the caller supplied them.
///
/// The adjusted value at rank `i` is the running maximum of `(m - i) * p(i)`, which is what makes
/// the sequence monotone: a p-value can never be less significant after correction than a smaller
/// one beside it, and no adjusted value exceeds one.
pub fn holm(raw: &[f64], alpha: f64) -> Holm {
    let count = raw.len();
    if count < MIN_FAMILY {
        let what = if count == 1 { "one comparison".to_string() } else { format!("{count} comparisons") };
        return Holm {
            count,
            applicable: false,
            refusal: Some(format!(
                "a family of {what} has nothing to correct: Holm-Bonferroni is defined over two or \
                 more, and an adjusted value here would name a correction that never ran"
            )),
            survivors: None,
            corrected: raw
                .iter()
                .map(|_| Corrected {
                    adjusted: f64::NAN,
                    rank: 1,
                    rejected: false,
                })
                .collect(),
        };
    }

    let mut order: Vec<usize> = (0..count).collect();
    order.sort_by(|left, right| raw[*left].partial_cmp(&raw[*right]).unwrap_or(std::cmp::Ordering::Equal));

    let mut corrected: Vec<Corrected> = raw
        .iter()
        .map(|_| Corrected {
            adjusted: 0.0,
            rank: 0,
            rejected: false,
        })
        .collect();

    let mut running = 0.0_f64;
    for (at, index) in order.iter().enumerate() {
        let multiplier = (count - at) as f64;
        let candidate = (multiplier * raw[*index]).min(1.0);
        running = running.max(candidate);
        corrected[*index] = Corrected {
            adjusted: running,
            rank: at + 1,
            rejected: running <= alpha,
        };
    }

    let survivors = corrected.iter().filter(|entry| entry.rejected).count();
    Holm {
        count,
        applicable: true,
        refusal: None,
        survivors: Some(survivors),
        corrected,
    }
}
