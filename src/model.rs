//! Pure-Rust SIR (Susceptible–Infected–Recovered) epidemic model.
//!
//! This module has **no WebAssembly or JS dependencies** on purpose:
//! it can be reused as-is by a native Rust frontend (Yew / Leptos / egui)
//! or a server-side CLI without changes.

use serde::Serialize;

/// Parameters for one simulation run.
#[derive(Clone, Copy, Debug)]
pub struct Params {
    /// Transmission rate: probability of infection per contact per day.
    pub beta: f64,
    /// Recovery rate: fraction of infected that recover per day (1 / infectious period).
    pub gamma: f64,
    /// Total population size.
    pub population: f64,
    /// Number of initially infected individuals.
    pub initial_infected: f64,
    /// Fraction of the population vaccinated at t=0 (moved straight S -> R).
    pub vaccinated_fraction: f64,
    /// Total number of days to simulate.
    pub days: f64,
    /// RK4 sub-steps per simulated day (higher = smoother curves).
    pub steps_per_day: usize,
}

/// One point of the daily time series.
#[derive(Serialize, Clone, Copy, Debug)]
pub struct DayPoint {
    pub day: f64,
    pub susceptible: f64,
    pub infected: f64,
    pub recovered: f64,
}

/// Aggregated output of a simulation run.
#[derive(Serialize, Debug)]
pub struct SimulationResult {
    pub series: Vec<DayPoint>,
    /// Basic reproduction number R0 = beta / gamma.
    pub r0: f64,
    /// Effective reproduction number at t=0: R0 * S(0) / N.
    pub effective_r0: f64,
    /// Fraction of the population that must be immune to stop spread (1 - 1/R0).
    pub herd_immunity_threshold: f64,
    pub peak_infected: f64,
    pub peak_day: f64,
    pub total_recovered: f64,
    /// True when the outbreak grows initially (effective R0 > 1).
    pub is_epidemic: bool,
}

/// Derivatives of the SIR system at a single point in time.
#[inline]
fn deriv(s: f64, i: f64, beta: f64, gamma: f64, n: f64) -> (f64, f64, f64) {
    let new_infections = beta * s * i / n;
    let recoveries = gamma * i;
    // dS/dt, dI/dt, dR/dt
    (-new_infections, new_infections - recoveries, recoveries)
}

/// One 4th-order Runge–Kutta integration step (much more accurate than Euler).
fn rk4_step(
    s: f64,
    i: f64,
    r: f64,
    beta: f64,
    gamma: f64,
    n: f64,
    dt: f64,
) -> (f64, f64, f64) {
    let (k1s, k1i, k1r) = deriv(s, i, beta, gamma, n);
    let (k2s, k2i, k2r) = deriv(s + 0.5 * dt * k1s, i + 0.5 * dt * k1i, beta, gamma, n);
    let (k3s, k3i, k3r) = deriv(s + 0.5 * dt * k2s, i + 0.5 * dt * k2i, beta, gamma, n);
    let (k4s, k4i, k4r) = deriv(s + dt * k3s, i + dt * k3i, beta, gamma, n);

    (
        s + dt / 6.0 * (k1s + 2.0 * k2s + 2.0 * k3s + k4s),
        i + dt / 6.0 * (k1i + 2.0 * k2i + 2.0 * k3i + k4i),
        r + dt / 6.0 * (k1r + 2.0 * k2r + 2.0 * k3r + k4r),
    )
}

/// Run the simulation and return the full daily time series plus summary stats.
pub fn simulate(p: Params) -> SimulationResult {
    let n = p.population.max(1.0);
    let gamma = p.gamma.max(1e-9); // avoid division by zero
    let beta = p.beta.max(0.0);

    let initial_infected = p.initial_infected.clamp(0.0, n);
    let vaccinated = p.vaccinated_fraction.clamp(0.0, 1.0) * n;

    let s0 = (n - initial_infected - vaccinated).max(0.0);
    let mut s = s0;
    let mut i = initial_infected;
    let mut r = vaccinated;

    let steps_per_day = p.steps_per_day.max(1);
    let total_steps = (p.days.max(1.0) * steps_per_day as f64) as usize;
    let dt = 1.0 / steps_per_day as f64;

    let mut series = Vec::with_capacity(p.days.max(1.0) as usize + 1);
    series.push(DayPoint {
        day: 0.0,
        susceptible: s,
        infected: i,
        recovered: r,
    });

    let mut peak_infected = i;
    let mut peak_day = 0.0;

    for step in 1..=total_steps {
        let (ns, ni, nr) = rk4_step(s, i, r, beta, gamma, n, dt);
        // Clamp to avoid tiny negative drift from floating-point error.
        s = ns.max(0.0);
        i = ni.max(0.0);
        r = nr.max(0.0);

        if i > peak_infected {
            peak_infected = i;
            peak_day = step as f64 * dt;
        }

        // Record one point per day.
        if step % steps_per_day == 0 {
            series.push(DayPoint {
                day: step as f64 * dt,
                susceptible: s,
                infected: i,
                recovered: r,
            });
        }
    }

    let r0 = beta / gamma;
    let effective_r0 = r0 * s0 / n;
    let herd_immunity_threshold = if r0 > 1.0 { 1.0 - 1.0 / r0 } else { 0.0 };

    SimulationResult {
        series,
        r0,
        effective_r0,
        herd_immunity_threshold,
        peak_infected,
        peak_day,
        total_recovered: r,
        is_epidemic: effective_r0 > 1.0 && initial_infected > 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_params() -> Params {
        Params {
            beta: 0.56,
            gamma: 0.2,
            population: 10_000.0,
            initial_infected: 10.0,
            vaccinated_fraction: 0.0,
            days: 300.0,
            steps_per_day: 4,
        }
    }

    #[test]
    fn conservation_of_population() {
        let res = simulate(base_params());
        for pt in &res.series {
            let total = pt.susceptible + pt.infected + pt.recovered;
            assert!((total - 10_000.0).abs() < 1.0, "population drifted: {total}");
        }
    }

    #[test]
    fn epidemic_grows_when_r0_above_one() {
        let res = simulate(base_params());
        assert!(res.is_epidemic);
        assert!(res.peak_infected > 10.0, "outbreak should grow");
    }

    #[test]
    fn full_vaccination_prevents_epidemic() {
        let mut p = base_params();
        p.vaccinated_fraction = 1.0;
        let res = simulate(p);
        assert!(!res.is_epidemic);
    }

    #[test]
    fn r0_matches_formula() {
        let res = simulate(base_params());
        assert!((res.r0 - 2.8).abs() < 1e-9);
    }
}
