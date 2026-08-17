//! WebAssembly entry point for the EpiSim SIR simulator.
//!
//! This is a thin JS-facing layer. All real computation lives in [`model`],
//! which stays free of WebAssembly bindings so it can be reused elsewhere.

mod model;

use model::{simulate, Params};
use wasm_bindgen::prelude::*;

/// Basic reproduction number R0 for a given transmission/recovery rate.
/// Returns `NaN` when `gamma` is zero.
#[wasm_bindgen]
pub fn basic_reproduction_number(beta: f64, gamma: f64) -> f64 {
    if gamma <= 0.0 {
        f64::NAN
    } else {
        beta / gamma
    }
}

/// Run a full SIR simulation and return the result as a JSON string.
///
/// The JS side calls `JSON.parse(...)` on the returned string.
///
/// * `beta` – transmission rate (per day)
/// * `gamma` – recovery rate (per day)
/// * `population` – total population
/// * `initial_infected` – infected at t=0
/// * `vaccinated_pct` – percent vaccinated at t=0 (0..100)
/// * `days` – number of days to simulate
/// * `steps_per_day` – RK4 sub-steps per day
#[wasm_bindgen]
pub fn simulate_json(
    beta: f64,
    gamma: f64,
    population: f64,
    initial_infected: f64,
    vaccinated_pct: f64,
    days: f64,
    steps_per_day: usize,
) -> String {
    let n = population.max(1.0);
    let p = Params {
        beta: beta.max(0.0),
        gamma,
        population: n,
        initial_infected: initial_infected.max(0.0).min(n),
        vaccinated_fraction: (vaccinated_pct / 100.0).clamp(0.0, 1.0),
        days: days.max(1.0),
        steps_per_day: steps_per_day.clamp(1, 1_000),
    };

    serde_json::to_string(&simulate(p)).unwrap_or_else(|_| "{}".to_string())
}
