//! Kepler's statistics sidecar.
//!
//! One request on standard input, one response on standard output, both JSON. The
//! process is short lived: statistics are computed when a number is read, not while
//! it is being scrubbed.
mod exact;
mod intervals;
mod multiplicity;
mod normal;
mod power;
mod ppi;
mod seq;

use serde::Serialize;
use serde_json::{json, Value};

#[derive(Serialize)]
struct Response {
    method: &'static str,
    #[serde(flatten)]
    values: Value,
    ok: bool,
}

fn number(request: &Value, key: &str) -> Result<f64, String> {
    request
        .get(key)
        .and_then(Value::as_f64)
        .ok_or_else(|| format!("the request needs a number called {key}"))
}

fn confidence_of(request: &Value) -> Result<f64, String> {
    match request.get("confidence") {
        None => Ok(0.95),
        Some(value) => value
            .as_f64()
            .filter(|value| *value > 0.0 && *value < 1.0)
            .ok_or_else(|| "confidence must be between zero and one".to_string()),
    }
}

fn handle(request: &Value) -> Result<Response, String> {
    let method = request
        .get("method")
        .and_then(Value::as_str)
        .ok_or_else(|| "the request needs a method".to_string())?;

    match method {
        "wilson" => {
            let successes = number(request, "successes")?;
            let trials = number(request, "trials")?;
            let confidence = confidence_of(request)?;
            let z = normal::z_for(confidence);
            let interval = intervals::wilson(successes, trials, z);
            Ok(Response {
                method: "wilson-score",
                values: json!({
                    "confidence": confidence,
                    "point": if trials > 0.0 { successes / trials } else { 0.0 },
                    "low": interval.low,
                    "high": interval.high,
                    "successes": successes,
                    "trials": trials,
                }),
                ok: true,
            })
        }
        "newcombe" => {
            let successes1 = number(request, "successes1")?;
            let trials1 = number(request, "trials1")?;
            let successes2 = number(request, "successes2")?;
            let trials2 = number(request, "trials2")?;
            let confidence = confidence_of(request)?;
            let result = intervals::newcombe(successes1, trials1, successes2, trials2, confidence);
            Ok(Response {
                method: "newcombe-hybrid-score",
                values: json!({
                    "confidence": confidence,
                    "difference": result.difference,
                    "low": result.low,
                    "high": result.high,
                }),
                ok: true,
            })
        }
        "tango" => {
            let a_only = number(request, "aOnly")?;
            let b_only = number(request, "bOnly")?;
            let pairs = number(request, "pairs")?;
            let confidence = confidence_of(request)?;
            if a_only < 0.0 || b_only < 0.0 || a_only + b_only > pairs {
                return Err("tango needs aOnly + bOnly <= pairs, all at least zero".to_string());
            }
            let result = intervals::tango(a_only, b_only, pairs, confidence);
            Ok(Response {
                method: "tango-paired-score",
                values: json!({
                    "confidence": confidence,
                    "difference": result.difference,
                    "low": result.low,
                    "high": result.high,
                }),
                ok: true,
            })
        }
        "ppi" => {
            // K31: a real success rate tightened by simulation on the same seeds.
            let list = |key: &str| -> Result<Vec<f64>, String> {
                request
                    .get(key)
                    .and_then(Value::as_array)
                    .ok_or_else(|| format!("the request needs a list called {key}"))?
                    .iter()
                    .map(|v| v.as_f64().filter(|x| (0.0..=1.0).contains(x)).ok_or_else(|| format!("{key} holds outcomes from 0 to 1")))
                    .collect()
            };
            let real = list("real")?;
            let paired = list("pairedSim")?;
            let unlabeled = list("unlabeledSim")?;
            let confidence = confidence_of(request)?;
            if real.len() < 2 || real.len() != paired.len() {
                return Err("ppi needs at least two real trials, each with its simulation outcome on the same seed".to_string());
            }
            let result = ppi::ppi(&real, &paired, &unlabeled, confidence);
            Ok(Response {
                method: "prediction-powered-inference-ppi++",
                values: json!({
                    "confidence": confidence,
                    "estimate": result.estimate,
                    "low": result.low,
                    "high": result.high,
                    "lambda": result.lambda,
                    "gain": result.gain,
                    "realOnlyLow": result.real_only_low,
                    "realOnlyHigh": result.real_only_high,
                }),
                ok: true,
            })
        }
        "mcnemar" => {
            let only1 = number(request, "only1")? as u64;
            let only2 = number(request, "only2")? as u64;
            let p = exact::mcnemar_exact(only1, only2);
            Ok(Response {
                method: "mcnemar-exact",
                values: json!({ "only1": only1, "only2": only2, "p": p }),
                ok: true,
            })
        }
        "fisher" => {
            let successes1 = number(request, "successes1")? as u64;
            let trials1 = number(request, "trials1")? as u64;
            let successes2 = number(request, "successes2")? as u64;
            let trials2 = number(request, "trials2")? as u64;
            if successes1 > trials1 || successes2 > trials2 {
                return Err("successes cannot exceed trials".to_string());
            }
            let p = exact::fisher_two_sided(successes1, trials1, successes2, trials2);
            Ok(Response {
                method: "fisher-exact-two-sided",
                values: json!({
                    "successes1": successes1, "trials1": trials1,
                    "successes2": successes2, "trials2": trials2,
                    "p": p,
                }),
                ok: true,
            })
        }
        "power" => {
            let p1 = number(request, "p1")?;
            let p2 = number(request, "p2")?;
            let n = number(request, "n")?;
            let confidence = confidence_of(request)?;
            let result = power::power_two_proportions(p1, p2, n, confidence);
            Ok(Response {
                method: result.method,
                values: json!({ "p1": p1, "p2": p2, "n": n, "power": result.power }),
                ok: true,
            })
        }
        "sampleSize" => {
            let p1 = number(request, "p1")?;
            let p2 = number(request, "p2")?;
            let confidence = confidence_of(request)?;
            let desired = match request.get("power") {
                None => 0.8,
                Some(value) => value
                    .as_f64()
                    .filter(|value| *value > 0.5 && *value < 1.0)
                    .ok_or_else(|| "power must be above one half and below one".to_string())?,
            };
            let design = request.get("design").and_then(Value::as_str).unwrap_or("unpaired");
            let result = if design == "paired" {
                let discordant = number(request, "discordantShare")?;
                power::sample_size_mcnemar(p1, p2, discordant, desired, confidence)
            } else {
                power::sample_size_two_proportions(p1, p2, desired, confidence)
            };
            Ok(Response {
                method: result.method,
                values: json!({
                    "design": design,
                    "perArm": if result.resolvable { Value::from(result.per_arm) } else { Value::Null },
                    "resolvable": result.resolvable,
                    "reason": result.reason,
                    "power": desired,
                    "confidence": confidence,
                }),
                ok: true,
            })
        }
        "sequence" => {
            let wins = number(request, "wins")? as u32;
            let losses = number(request, "losses")? as u32;
            let confidence = confidence_of(request)?;
            let budget = match request.get("budget") {
                None => wins + losses,
                Some(value) => value
                    .as_f64()
                    .filter(|value| *value >= 0.0)
                    .ok_or_else(|| "budget must be a count of pairs at or above zero".to_string())?
                    as u32,
            };
            let ties = match request.get("ties") {
                None => 0,
                Some(value) => value.as_f64().unwrap_or(0.0) as u32,
            };
            let crossed_at = request.get("crossedAt").and_then(Value::as_u64).map(|value| value as u32);
            let reading = seq::read(wins, losses, confidence, budget, crossed_at);
            Ok(Response {
                method: seq::METHOD,
                values: json!({
                    "confidence": confidence,
                    "budget": budget,
                    "ties": ties,
                    "pairs": reading.pairs,
                    "wins": reading.wins,
                    "losses": reading.losses,
                    "rate": reading.rate,
                    "low": reading.low,
                    "high": reading.high,
                    "decided": reading.decided,
                    "side": reading.side,
                    "crossedAt": reading.crossed_at,
                    "resolvesAt": reading.resolves_at,
                }),
                ok: true,
            })
        }
        "sequenceSimulation" => {
            let runs = number(request, "runs")? as u32;
            let max_pairs = number(request, "maxPairs")? as u32;
            let confidence = confidence_of(request)?;
            let seed = match request.get("seed") {
                None => 1,
                Some(value) => value
                    .as_u64()
                    .ok_or_else(|| "seed must be a whole number".to_string())?,
            };
            if runs == 0 || max_pairs == 0 {
                return Err("a simulation needs at least one run of at least one pair".to_string());
            }
            let result = seq::simulate(runs, max_pairs, confidence, seed);
            let rate = |decisions: u32| f64::from(decisions) / f64::from(result.runs);
            Ok(Response {
                method: seq::METHOD,
                values: json!({
                    "confidence": confidence,
                    "runs": result.runs,
                    "maxPairs": result.max_pairs,
                    "seed": seed,
                    "sequence": {
                        "decisions": result.sequence_decisions,
                        "rate": rate(result.sequence_decisions),
                        "medianPairs": result.sequence_median_pairs,
                    },
                    "naive": {
                        "decisions": result.naive_decisions,
                        "rate": rate(result.naive_decisions),
                        "medianPairs": result.naive_median_pairs,
                    },
                }),
                ok: true,
            })
        }
        "holm" => {
            let family = request
                .get("family")
                .and_then(Value::as_str)
                .map(str::trim)
                .unwrap_or("");
            if family.is_empty() {
                return Err(
                    "the request needs a family name: an adjusted p-value whose family is invisible \
                     is worse than a raw one"
                        .to_string(),
                );
            }
            let alpha = match request.get("alpha") {
                None => 0.05,
                Some(value) => value
                    .as_f64()
                    .filter(|value| *value > 0.0 && *value < 1.0)
                    .ok_or_else(|| "alpha must be between zero and one".to_string())?,
            };
            let tests = request
                .get("tests")
                .and_then(Value::as_array)
                .ok_or_else(|| "the request needs a list of tests, each with a label and a raw p".to_string())?;
            if tests.is_empty() {
                return Err("the family is empty: a correction over no comparison is not a correction, and a family has to be declared before the run".to_string());
            }
            let mut labels: Vec<String> = Vec::with_capacity(tests.len());
            let mut raws: Vec<f64> = Vec::with_capacity(tests.len());
            for (at, test) in tests.iter().enumerate() {
                let label = test.get("label").and_then(Value::as_str).map(str::trim).unwrap_or("");
                if label.is_empty() {
                    return Err(format!(
                        "test {at} has no label: a comparison a reader cannot name is one they cannot check"
                    ));
                }
                let p = test
                    .get("p")
                    .and_then(Value::as_f64)
                    .filter(|value| value.is_finite() && *value >= 0.0 && *value <= 1.0)
                    .ok_or_else(|| format!("test {label} needs a p between zero and one"))?;
                labels.push(label.to_string());
                raws.push(p);
            }
            let result = multiplicity::holm(&raws, alpha);
            let corrected: Vec<Value> = (0..labels.len())
                .map(|at| {
                    let entry = &result.corrected[at];
                    json!({
                        "label": labels[at],
                        "raw": raws[at],
                        "adjusted": if result.applicable { Value::from(entry.adjusted) } else { Value::Null },
                        "rank": entry.rank,
                        "rejected": entry.rejected,
                    })
                })
                .collect();
            let survivors = match result.survivors {
                Some(count) => Value::from(count),
                None => Value::Null,
            };
            Ok(Response {
                method: "holm-bonferroni",
                values: json!({
                    "family": family,
                    "alpha": alpha,
                    "count": result.count,
                    "applicable": result.applicable,
                    "refusal": result.refusal,
                    "survivors": survivors,
                    "tests": corrected,
                }),
                ok: true,
            })
        }
        "clusterWilson" => {
            let unit = request.get("unit").and_then(Value::as_str).map(str::trim).unwrap_or("");
            let nesting = request.get("nesting").and_then(Value::as_str).map(str::trim).unwrap_or("");
            if unit.is_empty() || nesting.is_empty() {
                return Err(
                    "the request needs the unit and what it is nested in: a cluster-robust interval \
                     that does not say which cluster it used is a number a reader cannot check"
                        .to_string(),
                );
            }
            let confidence = confidence_of(request)?;
            let list = request
                .get("clusters")
                .and_then(Value::as_array)
                .ok_or_else(|| "the request needs a list of clusters, each with successes and trials".to_string())?;
            if list.is_empty() {
                return Err("the request carries no clusters: an interval over a unit nobody counted is not an interval".to_string());
            }
            let mut clusters: Vec<intervals::Cluster> = Vec::with_capacity(list.len());
            let mut episodes = 0.0;
            for (at, entry) in list.iter().enumerate() {
                let label = entry
                    .get("label")
                    .and_then(Value::as_str)
                    .map(|value| value.trim().to_string())
                    .unwrap_or_else(|| format!("cluster {at}"));
                let successes = entry
                    .get("successes")
                    .and_then(Value::as_f64)
                    .ok_or_else(|| format!("{label} has no count of successes"))?;
                let trials = entry
                    .get("trials")
                    .and_then(Value::as_f64)
                    .ok_or_else(|| format!("{label} has no count of trials"))?;
                if successes < 0.0 || trials <= 0.0 || successes > trials {
                    return Err(format!(
                        "{label} reports {successes} successes in {trials} trials, which is not a count of episodes"
                    ));
                }
                episodes += trials;
                clusters.push(intervals::Cluster { successes, trials });
            }
            let z = normal::z_for(confidence);
            match intervals::cluster_wilson(&clusters, z) {
                Ok(answer) => Ok(Response {
                    method: "cluster-robust-wilson",
                    values: json!({
                        "confidence": confidence,
                        "unit": unit,
                        "nesting": nesting,
                        "clusters": answer.clusters,
                        "episodes": answer.episodes,
                        "point": answer.point,
                        "low": answer.low,
                        "high": answer.high,
                        "effective": answer.effective,
                        "designEffect": answer.design_effect,
                        "icc": answer.icc,
                        "refusal": Value::Null,
                        "needed": Value::Null,
                    }),
                    ok: true,
                }),
                Err(refusal) => Ok(Response {
                    method: "cluster-robust-wilson",
                    values: json!({
                        "confidence": confidence,
                        "unit": unit,
                        "nesting": nesting,
                        "clusters": clusters.len(),
                        "episodes": episodes,
                        "point": Value::Null,
                        "low": Value::Null,
                        "high": Value::Null,
                        "effective": Value::Null,
                        "designEffect": Value::Null,
                        "icc": Value::Null,
                        "refusal": refusal.message,
                        "needed": refusal.needed,
                    }),
                    ok: true,
                }),
            }
        }
        other => Err(format!("there is no method called {other}")),
    }
}

fn main() {
    let mut input = String::new();
    if std::io::Read::read_to_string(&mut std::io::stdin(), &mut input).is_err() {
        println!("{}", json!({ "ok": false, "error": "standard input could not be read" }));
        return;
    }
    let request: Value = match serde_json::from_str(&input) {
        Ok(value) => value,
        Err(error) => {
            println!("{}", json!({ "ok": false, "error": format!("the request is not JSON: {error}") }));
            return;
        }
    };
    match handle(&request) {
        Ok(response) => println!("{}", serde_json::to_string(&response).unwrap_or_default()),
        Err(error) => println!("{}", json!({ "ok": false, "error": error })),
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
    fn wilson_of_nine_out_of_ten_is_the_published_interval() {
        let interval = intervals::wilson(9.0, 10.0, normal::z_for(0.95));
        close(interval.low, 0.596, 0.001);
        close(interval.high, 0.982, 0.001);
    }

    #[test]
    fn wilson_over_the_published_fixture_matches_lerobot() {
        let five_hundred = intervals::wilson(327.0, 500.0, normal::z_for(0.95));
        close(five_hundred.low * 100.0, 61.1, 0.06);
        close(five_hundred.high * 100.0, 69.4, 0.06);

        let first_fifty = intervals::wilson(37.0, 50.0, normal::z_for(0.95));
        close(first_fifty.low * 100.0, 60.4, 0.06);
        close(first_fifty.high * 100.0, 84.1, 0.06);
    }

    #[test]
    fn fisher_matches_the_published_value() {
        close(exact::fisher_two_sided(9, 10, 5, 10), 0.141, 0.001);
    }

    #[test]
    fn newcombe_reproduces_his_four_published_table_two_rows() {
        // Newcombe 1998, Statistics in Medicine 17:873, Table II, method 10.
        let (a, b, c, d) = (0.0524, 0.3339, 0.1705, 0.8090);
        let first = intervals::newcombe(56.0, 70.0, 48.0, 80.0, 0.95);
        close(first.low, a, 0.0001);
        close(first.high, b, 0.0001);

        let second = intervals::newcombe(9.0, 10.0, 3.0, 10.0, 0.95);
        close(second.low, c, 0.0001);
        close(second.high, d, 0.0001);

        let third = intervals::newcombe(6.0, 7.0, 2.0, 7.0, 0.95);
        close(third.low, 0.0582, 0.0001);
        close(third.high, 0.8062, 0.0001);

        let fourth = intervals::newcombe(5.0, 56.0, 0.0, 29.0, 0.95);
        close(fourth.low.abs(), 0.0381, 0.0001);
        close(fourth.high, 0.1926, 0.0001);
    }

    #[test]
    fn mcnemar_is_symmetric_and_exact_on_no_disagreement() {
        close(exact::mcnemar_exact(5, 12), exact::mcnemar_exact(12, 5), 1e-12);
        close(exact::mcnemar_exact(0, 0), 1.0, 1e-12);
        close(exact::mcnemar_exact(5, 12), 0.1435, 0.0001);
    }

    #[test]
    fn the_solver_says_what_five_points_costs() {
        let size = power::sample_size_two_proportions(0.65, 0.70, 0.8, 0.95);
        assert!(size.resolvable);
        assert!((size.per_arm - 1377.0).abs() < 20.0, "got {}", size.per_arm);
    }

    #[test]
    fn the_solver_refuses_an_effect_no_sample_resolves() {
        let same = power::sample_size_two_proportions(0.65, 0.65, 0.8, 0.95);
        assert!(!same.resolvable);
        assert!(same.reason.unwrap().contains("same number"));

        let tiny = power::sample_size_two_proportions(0.65, 0.6502, 0.8, 0.95);
        assert!(!tiny.resolvable);
        assert!(tiny.reason.unwrap().contains("million"));
    }

    #[test]
    fn the_paired_solver_pays_for_discordant_pairs() {
        let unpaired = power::sample_size_two_proportions(0.65, 0.70, 0.8, 0.95);
        let paired = power::sample_size_mcnemar(0.65, 0.70, 0.15, 0.8, 0.95);
        assert!(paired.resolvable);
        assert!(paired.per_arm < unpaired.per_arm / 3.0);
    }

    #[test]
    fn holm_reproduces_the_published_adjusted_values() {
        // The worked example carried beside Holm 1979 in every reference that reproduces it:
        // p = 0.01, 0.04, 0.03, 0.005 at a family of four gives adjusted 0.03, 0.06, 0.06, 0.02
        // in the input order, and two rejections at five percent.
        let result = multiplicity::holm(&[0.01, 0.04, 0.03, 0.005], 0.05);
        assert!(result.applicable);
        let adjusted: Vec<f64> = result.corrected.iter().map(|entry| entry.adjusted).collect();
        close(adjusted[0], 0.03, 1e-12);
        close(adjusted[1], 0.06, 1e-12);
        close(adjusted[2], 0.06, 1e-12);
        close(adjusted[3], 0.02, 1e-12);
        let ranks: Vec<usize> = result.corrected.iter().map(|entry| entry.rank).collect();
        assert_eq!(ranks, vec![2, 4, 3, 1]);
        assert_eq!(result.survivors, Some(2));
    }

    #[test]
    fn holm_changes_a_verdict_the_raw_values_would_call() {
        // Three raw p-values below five percent, and one survives the correction. This is the
        // case the product exists to stop printing: three findings that are one.
        let raw = [0.01, 0.03, 0.04];
        assert!(raw.iter().all(|p| *p < 0.05));
        let result = multiplicity::holm(&raw, 0.05);
        assert_eq!(result.survivors, Some(1));
        let adjusted: Vec<f64> = result.corrected.iter().map(|entry| entry.adjusted).collect();
        close(adjusted[0], 0.03, 1e-12);
        close(adjusted[1], 0.06, 1e-12);
        close(adjusted[2], 0.06, 1e-12);
        assert!(result.corrected[0].rejected);
        assert!(!result.corrected[1].rejected);
        assert!(!result.corrected[2].rejected);
    }

    #[test]
    fn a_family_of_one_is_refused_rather_than_adjusted() {
        let result = multiplicity::holm(&[0.02], 0.05);
        assert!(!result.applicable);
        assert!(result.refusal.unwrap().contains("nothing to correct"));
        assert!(result.corrected.iter().all(|entry| entry.adjusted.is_nan()));
        assert_eq!(result.survivors, None);
    }

    #[test]
    fn holm_is_monotone_and_never_below_its_raw_value() {
        let raw = [0.001, 0.004, 0.009, 0.02, 0.035, 0.04, 0.049, 0.2];
        let result = multiplicity::holm(&raw, 0.05);
        for (at, entry) in result.corrected.iter().enumerate() {
            assert!(entry.adjusted >= raw[at], "adjusted {} below raw {}", entry.adjusted, raw[at]);
            assert!(entry.adjusted <= 1.0);
        }
        let mut by_rank: Vec<&multiplicity::Corrected> = result.corrected.iter().collect();
        by_rank.sort_by_key(|entry| entry.rank);
        for pair in by_rank.windows(2) {
            assert!(pair[0].adjusted <= pair[1].adjusted, "adjusted values fell with the rank");
        }
        assert_eq!(result.survivors, Some(2));
    }

    fn clustered(rows: &[(f64, f64)]) -> Vec<intervals::Cluster> {
        rows.iter()
            .map(|(successes, trials)| intervals::Cluster {
                successes: *successes,
                trials: *trials,
            })
            .collect()
    }

    #[test]
    fn a_clustered_corpus_widens_the_interval_it_earned() {
        // Four scenes that all succeed and four that all fail: every episode inside a scene agrees
        // with its neighbours, which is the corpus a Wilson interval reads as 96 independent trials.
        let rows: Vec<(f64, f64)> = (0..8)
            .map(|scene| if scene % 2 == 0 { (12.0, 12.0) } else { (0.0, 12.0) })
            .collect();
        let answer = intervals::cluster_wilson(&clustered(&rows), normal::z_for(0.95)).ok().unwrap();
        close(answer.point, 0.5, 1e-12);
        assert!(answer.design_effect > 10.0, "design effect {}", answer.design_effect);
        close(answer.icc, 1.0, 1e-12);
        close(answer.effective, 7.0, 1e-9);
        let iid = intervals::wilson(48.0, 96.0, normal::z_for(0.95));
        let robust_width = answer.high - answer.low;
        let iid_width = iid.high - iid.low;
        assert!(robust_width > 2.0 * iid_width, "robust {robust_width} vs iid {iid_width}");
        assert!(answer.low < 0.21 && answer.high > 0.79);
    }

    #[test]
    fn an_even_corpus_is_not_narrowed_by_clustering() {
        // Eight scenes whose counts differ only slightly: the clustering carries no information,
        // and the effective count is capped at the episodes rather than inflated by a noisy ratio.
        let rows: Vec<(f64, f64)> = [5.0, 7.0, 6.0, 4.0, 8.0, 6.0, 5.0, 7.0]
            .iter()
            .map(|successes| (*successes, 12.0))
            .collect();
        let answer = intervals::cluster_wilson(&clustered(&rows), normal::z_for(0.95)).ok().unwrap();
        assert!(answer.design_effect < 1.0, "design effect {}", answer.design_effect);
        close(answer.effective, 96.0, 1e-12);
        let iid = intervals::wilson(48.0, 96.0, normal::z_for(0.95));
        close(answer.low, iid.low, 1e-12);
        close(answer.high, iid.high, 1e-12);
        close(answer.icc, 0.0, 1e-12);
    }

    #[test]
    fn too_few_clusters_are_refused_with_the_count_needed() {
        let rows: Vec<(f64, f64)> = vec![(3.0, 10.0), (4.0, 10.0), (2.0, 10.0)];
        let refusal = intervals::cluster_wilson(&clustered(&rows), normal::z_for(0.95)).err().unwrap();
        assert_eq!(refusal.needed, Some(intervals::MIN_CLUSTERS));
        assert!(refusal.message.contains("at least 4"));
        assert!(refusal.message.contains("has 3"));
    }

    #[test]
    fn the_handlers_name_the_family_and_the_unit_on_their_output() {
        let holm = handle(&json!({
            "method": "holm",
            "family": "LIBERO-4 suites x 4 policies",
            "tests": [
                { "label": "object / B", "p": 0.003 },
                { "label": "goal / B", "p": 0.02 },
                { "label": "spatial / B", "p": 0.2 },
            ],
        }))
        .ok()
        .unwrap();
        assert_eq!(holm.method, "holm-bonferroni");
        let values = holm.values;
        assert_eq!(values["family"], "LIBERO-4 suites x 4 policies");
        assert_eq!(values["applicable"], true);
        assert_eq!(values["count"], 3);
        close(values["tests"][0]["raw"].as_f64().unwrap(), 0.003, 1e-12);
        close(values["tests"][0]["adjusted"].as_f64().unwrap(), 0.009, 1e-12);

        let cluster = handle(&json!({
            "method": "clusterWilson",
            "unit": "episode",
            "nesting": "scene",
            "clusters": [
                { "label": "scene 1", "successes": 9, "trials": 10 },
                { "label": "scene 2", "successes": 4, "trials": 10 },
                { "label": "scene 3", "successes": 8, "trials": 10 },
                { "label": "scene 4", "successes": 6, "trials": 10 },
            ],
        }))
        .ok()
        .unwrap();
        assert_eq!(cluster.method, "cluster-robust-wilson");
        assert_eq!(cluster.values["unit"], "episode");
        assert_eq!(cluster.values["nesting"], "scene");
        assert_eq!(cluster.values["clusters"], 4);
        assert!(cluster.values["low"].as_f64().unwrap() < cluster.values["point"].as_f64().unwrap());
    }

    #[test]
    fn a_family_with_no_name_and_a_cluster_interval_with_no_unit_are_refused() {
        let unnamed = handle(&json!({ "method": "holm", "tests": [{ "label": "a", "p": 0.1 }] }));
        assert!(unnamed.err().unwrap().contains("family name"));

        let empty = handle(&json!({ "method": "holm", "family": "x", "tests": [] }));
        assert!(empty.err().unwrap().contains("declared before the run"));

        let unlabelled = handle(&json!({ "method": "clusterWilson", "nesting": "scene", "clusters": [] }));
        assert!(unlabelled.err().unwrap().contains("unit and what it is nested in"));
    }
}
