//! Kepler's statistics sidecar.
//!
//! One request on standard input, one response on standard output, both JSON. The
//! process is short lived: statistics are computed when a number is read, not while
//! it is being scrubbed.
mod exact;
mod intervals;
mod normal;
mod power;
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
}
