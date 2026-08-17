import init, { simulate_json } from "./pkg/episim.js";

const STEPS_PER_DAY = 4;

const PRESETS = {
  flu:     { beta: 0.43,  gamma: 0.33,  days: 180, population: 10000, initial: 10, vaccination: 0 },
  covid:   { beta: 0.56,  gamma: 0.20,  days: 300, population: 10000, initial: 10, vaccination: 0 },
  measles: { beta: 1.75,  gamma: 0.125, days: 150, population: 10000, initial: 10, vaccination: 0 },
};

const THEME_KEYS = ["natural", "ocean", "dusk", "light"];

// Read a CSS custom property so the chart follows the active color theme.
const themeVar = (name, fallback) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const $ = (id) => document.getElementById(id);
const els = {
  preset: $("preset"),
  population: $("population"),
  beta: $("beta"),
  gamma: $("gamma"),
  initial: $("initial"),
  vaccination: $("vaccination"),
  days: $("days"),
  canvas: $("chart"),
  tooltip: $("tooltip"),
};

const outs = {
  population: $("population-out"),
  beta: $("beta-out"),
  gamma: $("gamma-out"),
  initial: $("initial-out"),
  vaccination: $("vaccination-out"),
  days: $("days-out"),
};

let result = null;
let hoverIndex = -1;

const fmt = (n, digits = 0) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const fmtPct = (n) => (n * 100).toFixed(1) + "%";

function readParams() {
  return {
    beta: parseFloat(els.beta.value),
    gamma: parseFloat(els.gamma.value),
    population: parseFloat(els.population.value),
    initialInfected: parseFloat(els.initial.value),
    vaccinatedPct: parseFloat(els.vaccination.value),
    days: parseFloat(els.days.value),
  };
}

function updateOutputs(p) {
  outs.population.textContent = fmt(p.population);
  outs.beta.textContent = p.beta.toFixed(2);
  outs.gamma.textContent = p.gamma.toFixed(2);
  outs.initial.textContent = fmt(p.initialInfected);
  outs.vaccination.textContent = fmt(p.vaccinatedPct) + "%";
  outs.days.textContent = fmt(p.days);
}

function applyPreset() {
  const key = els.preset.value;
  if (!PRESETS[key]) return;
  const p = PRESETS[key];
  els.beta.value = p.beta;
  els.gamma.value = p.gamma;
  els.days.value = p.days;
  els.population.value = p.population;
  els.initial.value = p.initial;
  els.vaccination.value = p.vaccination;
}

function run() {
  const p = readParams();
  updateOutputs(p);

  const json = simulate_json(
    p.beta,
    p.gamma,
    p.population,
    p.initialInfected,
    p.vaccinatedPct,
    p.days,
    STEPS_PER_DAY
  );
  result = JSON.parse(json);
  renderReadouts();
  draw();
}

function renderReadouts() {
  if (!result) return;
  $("r0").textContent = result.r0.toFixed(2);
  $("eff-r0").textContent = result.effective_r0.toFixed(2);
  $("herd").textContent = fmtPct(result.herd_immunity_threshold);
  $("peak").textContent = fmt(result.peak_infected) + "  (day " + Math.round(result.peak_day) + ")";
  $("recovered").textContent = fmt(result.total_recovered);

  const v = $("verdict");
  if (result.is_epidemic) {
    v.textContent = "⚠️ Epidemic — the outbreak grows exponentially";
    v.className = "verdict epidemic";
  } else {
    v.textContent = "✅ Contained — the outbreak dies out";
    v.className = "verdict contained";
  }
}

function draw() {
  const canvas = els.canvas;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const W = rect.width;
  const H = rect.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.clearRect(0, 0, W, H);

  if (!result || !result.series.length) return;

  const pad = { l: 56, r: 18, t: 18, b: 40 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const pop = readParams().population;
  const maxDay = result.series[result.series.length - 1].day;

  const x = (d) => pad.l + (d / maxDay) * plotW;
  const y = (v) => pad.t + (1 - v / pop) * plotH;

  // Grid + axis labels
  const labelColor = themeVar("--chart-label", "#a3b2a5");
  const gridColor = themeVar("--chart-grid", "rgba(255,255,255,0.06)");
  const hoverColor = themeVar("--hover-line", "rgba(255,255,255,0.25)");
  const seriesColors = {
    susceptible: themeVar("--s", "#6ba3c7"),
    infected: themeVar("--i", "#d67b50"),
    recovered: themeVar("--r", "#8aa86b"),
  };
  const glowTop = themeVar("--i-glow-top", "rgba(214,123,80,0.30)");
  const glowBottom = themeVar("--i-glow-bottom", "rgba(214,123,80,0.02)");

  ctx.font = "12px -apple-system, Segoe UI, sans-serif";
  ctx.fillStyle = labelColor;
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;

  const yTicks = 5;
  for (let t = 0; t <= yTicks; t++) {
    const val = (pop / yTicks) * t;
    const py = y(val);
    ctx.beginPath();
    ctx.moveTo(pad.l, py);
    ctx.lineTo(W - pad.r, py);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(fmt(val), pad.l - 10, py);
  }

  const xTicks = 6;
  for (let t = 0; t <= xTicks; t++) {
    const day = Math.round((maxDay / xTicks) * t);
    const px = x(day);
    ctx.beginPath();
    ctx.moveTo(px, pad.t);
    ctx.lineTo(px, H - pad.b);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(day, px, H - pad.b + 8);
  }

  ctx.textAlign = "center";
  ctx.fillText("Day", pad.l + plotW / 2, H - 6);
  ctx.save();
  ctx.translate(14, pad.t + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("Population", 0, 0);
  ctx.restore();

  // Series
  const drawSeries = (key, fill = false) => {
    const color = seriesColors[key];
    ctx.beginPath();
    result.series.forEach((pt, i) => {
      const px = x(pt.day);
      const py = y(pt[key]);
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    });
    if (fill) {
      const last = result.series[result.series.length - 1];
      ctx.lineTo(x(last.day), y(0));
      ctx.lineTo(x(0), y(0));
      ctx.closePath();
      const g = ctx.createLinearGradient(0, pad.t, 0, H - pad.b);
      g.addColorStop(0, glowTop);
      g.addColorStop(1, glowBottom);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      result.series.forEach((pt, i) => {
        const px = x(pt.day);
        const py = y(pt[key]);
        i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      });
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.stroke();
  };

  drawSeries("recovered");
  drawSeries("susceptible");
  drawSeries("infected", true);

  // Hover marker
  if (hoverIndex >= 0 && hoverIndex < result.series.length) {
    const pt = result.series[hoverIndex];
    const px = x(pt.day);
    ctx.strokeStyle = hoverColor;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(px, pad.t);
    ctx.lineTo(px, H - pad.b);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function onHover(e) {
  if (!result || !result.series.length) return;
  const rect = els.canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const padL = 56, padR = 18;
  const plotW = rect.width - padL - padR;
  if (px < padL || px > rect.width - padR) { hideTooltip(); return; }
  const maxDay = result.series[result.series.length - 1].day;
  const day = ((px - padL) / plotW) * maxDay;
  let idx = Math.round(day);
  idx = Math.max(0, Math.min(result.series.length - 1, idx));
  hoverIndex = idx;
  const pt = result.series[idx];
  const t = els.tooltip;
  t.hidden = false;
  t.style.left = (padL + ((pt.day / maxDay) * plotW)) + "px";
  t.innerHTML =
    `<div class="t-day">Day ${Math.round(pt.day)}</div>` +
    `<div class="t-s">Susceptible: ${fmt(pt.susceptible)}</div>` +
    `<div class="t-i">Infected: ${fmt(pt.infected)}</div>` +
    `<div class="t-r">Recovered: ${fmt(pt.recovered)}</div>`;
  draw();
}

function hideTooltip() {
  if (hoverIndex !== -1) { hoverIndex = -1; draw(); }
  els.tooltip.hidden = true;
}

function resize() { draw(); }

async function main() {
  await init();
  applyPreset();
  run();

  els.preset.addEventListener("change", () => { applyPreset(); run(); });
  ["population", "beta", "gamma", "initial", "vaccination", "days"].forEach((id) => {
    els[id].addEventListener("input", run);
  });
  els.canvas.addEventListener("pointermove", onHover);
  els.canvas.addEventListener("pointerdown", onHover);
  els.canvas.addEventListener("pointerleave", hideTooltip);
  window.addEventListener("resize", resize);
  initTheme();
}

function initTheme() {
  const root = document.documentElement;
  const swatches = document.querySelectorAll(".swatch");
  const apply = (name) => {
    root.dataset.theme = name;
    swatches.forEach((s) => s.classList.toggle("active", s.dataset.theme === name));
    draw();
  };
  const saved = localStorage.getItem("episim-theme");
  apply(THEME_KEYS.includes(saved) ? saved : "ocean");
  swatches.forEach((s) =>
    s.addEventListener("click", () => {
      apply(s.dataset.theme);
      try { localStorage.setItem("episim-theme", s.dataset.theme); } catch (e) {}
    })
  );
}

main();
