//! The two exact tests the product needs: McNemar's on paired discordant pairs,
//! and Fisher's on two independent proportions. Both are arithmetic over small
//! integers, which is why they are here and not behind a licence question.

fn log_factorial_table(max: usize) -> Vec<f64> {
    let mut table = Vec::with_capacity(max + 1);
    table.push(0.0);
    for n in 1..=max {
        table.push(table[n - 1] + (n as f64).ln());
    }
    table
}

fn log_choose(table: &[f64], n: usize, k: usize) -> f64 {
    if k > n {
        return f64::NEG_INFINITY;
    }
    table[n] - table[k] - table[n - k]
}

/// McNemar's exact test, two sided, on the two discordant cells.
pub fn mcnemar_exact(only1: u64, only2: u64) -> f64 {
    let discordant = only1 + only2;
    if discordant == 0 {
        return 1.0;
    }
    let table = log_factorial_table(discordant as usize);
    let smaller = only1.min(only2);
    let mut tail = 0.0;
    for k in 0..=smaller {
        tail += (log_choose(&table, discordant as usize, k as usize)
            - (discordant as f64) * std::f64::consts::LN_2)
            .exp();
    }
    (2.0 * tail).min(1.0)
}

/// Fisher's exact test, two sided, on two independent proportions given as counts.
pub fn fisher_two_sided(successes1: u64, trials1: u64, successes2: u64, trials2: u64) -> f64 {
    if trials1 == 0 || trials2 == 0 {
        return 1.0;
    }
    let total = trials1 + trials2;
    let table = log_factorial_table(total as usize);
    let row1 = trials1;
    let successes_total = successes1 + successes2;

    let log_prob = |a: u64| -> f64 {
        let b = row1 as i64 - a as i64;
        if b < 0 {
            return f64::NEG_INFINITY;
        }
        let c = successes_total as i64 - a as i64;
        let d = trials2 as i64 - c;
        if c < 0 || d < 0 {
            return f64::NEG_INFINITY;
        }
        log_choose(&table, row1 as usize, a as usize)
            + log_choose(&table, trials2 as usize, c as usize)
            - log_choose(&table, total as usize, successes_total as usize)
    };

    let observed = log_prob(successes1);
    let low = successes_total.saturating_sub(trials2).max(0);
    let high = row1.min(successes_total);
    let mut p = 0.0;
    for a in low..=high {
        let value = log_prob(a);
        if value <= observed + 1e-7 {
            p += value.exp();
        }
    }
    p.min(1.0)
}
