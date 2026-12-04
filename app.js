"use strict";

const colors = { navy: "#1B365D", blue: "#2B6CB0", amber: "#D97706", red: "#DC2626", ink: "#2D3748" };
const assets = ["ACWI", "ICLN", "XLE", "XLU", "GLD", "SPY"];
const assetShapes = ["circle", "triangle-up", "square", "diamond", "triangle-down", "pentagon"];
const assetGlyphs = ["●", "▲", "■", "◆", "▼", "⬟"];
const byId = id => document.getElementById(id);
const assetNames = Object.fromEntries([...byId("sleeve").options].map(option => [option.value, option.text]));
const benchmarkName = assetNames.ACWI;
const analysis = document.querySelector(".analysis");
const presets = [...document.querySelectorAll(".presets button")];
const percent = new Intl.NumberFormat("en-US", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
const formatMonth = date => month.format(new Date(date));
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const covariance = (left, right) => {
  const a = mean(left);
  const b = mean(right);
  return left.reduce((sum, value, i) => sum + (value - a) * (right[i] - b), 0) / (left.length - 1);
};

function performance(returns) {
  let balance = 1;
  let peak = 1;
  const cumulative = [0];
  const drawdown = [0];
  for (const change of returns) {
    balance *= 1 + change;
    peak = Math.max(peak, balance);
    cumulative.push(balance - 1);
    drawdown.push(balance / peak - 1);
  }
  return { cumulative, drawdown, worst: Math.min(...drawdown) };
}

function historicalTail(returns, confidence) {
  const sorted = [...returns].sort((a, b) => a - b);
  const position = (1 - confidence) * (sorted.length - 1);
  const lo = Math.floor(position);
  const quantile = sorted[lo] + (sorted[Math.ceil(position)] - sorted[lo]) * (position - lo);
  const tailMass = sorted.length * (1 - confidence);
  const whole = Math.floor(tailMass);
  const tailSum = sorted.slice(0, whole).reduce((sum, value) => sum + value, 0)
    + sorted[whole] * (tailMass - whole);
  return { quantile, expectedShortfall: tailSum / tailMass };
}

function weightGrid(remaining, count) {
  if (count === 1) return [[remaining / 8]];
  return Array.from({ length: remaining + 1 }, (_, units) =>
    weightGrid(remaining - units, count - 1).map(rest => [units / 8, ...rest])).flat();
}

const grid = weightGrid(8, assets.length);
const axes = { gridcolor: "#e5ebf3", zerolinecolor: "#c3cedc", fixedrange: true, tickfont: { size: 11 } };
const pctAxis = { ...axes, tickformat: ".0%" };
const config = { responsive: true, displayModeBar: false, showTips: false };

function layout(extra) {
  return {
    margin: { l: 59, r: 24, t: 17, b: 48 }, paper_bgcolor: "white", plot_bgcolor: "white",
    font: { family: "Arial, Calibri, sans-serif", size: 12, color: colors.ink },
    hoverlabel: { bgcolor: "white", bordercolor: colors.navy }, showlegend: false, ...extra,
  };
}

function drawFrontier(rows, portfolio) {
  const samples = assets.map(asset => rows.map(row => row[asset]));
  const averages = samples.map(mean);
  const cov = samples.map(left => samples.map(right => covariance(left, right)));
  const simulate = weights => ({
    x: Math.sqrt(12 * weights.reduce((sum, wi, i) =>
      sum + wi * weights.reduce((inner, wj, j) => inner + wj * cov[i][j], 0), 0)),
    y: 12 * weights.reduce((sum, weight, i) => sum + weight * averages[i], 0),
  });
  const allocations = grid.map(simulate).sort((a, b) => a.x - b.x || b.y - a.y);
  const efficient = [];
  for (const p of allocations) {
    if (!efficient.length || p.y > efficient.at(-1).y) efficient.push(p);
  }
  const points = assets.map((asset, i) => {
    const series = samples[i];
    return { asset, x: Math.sqrt(cov[i][i] * 12), y: averages[i] * 12, dd: -performance(series).worst };
  });
  const brent = rows.map(row => row.brent);
  const brentVariance = covariance(brent, brent);
  const beta = samples.map(sample => covariance(sample, brent) / brentVariance);
  const bound = Math.max(0.05, ...beta.map(Math.abs));
  const xMax = Math.max(...points.map(p => p.x)) * 1.10;
  const ys = points.map(p => p.y);
  const margin = (Math.max(...ys, 0) - Math.min(...ys, 0)) * 0.26;
  const yRange = [Math.min(...ys, 0) - margin, Math.max(...ys, 0) + margin];
  const rays = [-1, -0.5, 0, 0.5, 1, 1.5].map(ratio => ({
    x: [0, xMax], y: [0, xMax * ratio], mode: "lines", name: `Sharpe ${ratio}`, hoverinfo: "skip",
    line: { color: "#aab9c9", dash: "dot", width: 1 },
  }));
  return Plotly.react("frontier", [
    ...rays,
    { name: "Long-only grid", x: allocations.map(p => p.x), y: allocations.map(p => p.y),
      mode: "markers", marker: { color: "#b3c7df", size: 4, opacity: 0.44 }, hoverinfo: "skip" },
    { name: "Grid frontier", x: efficient.map(p => p.x), y: efficient.map(p => p.y),
      mode: "lines", line: { color: colors.navy, width: 2.5 },
      hovertemplate: "%{x:.1%} volatility<br>%{y:.1%} return<extra>Grid frontier</extra>" },
    { name: "ETFs", x: points.map(p => p.x), y: points.map(p => p.y),
      mode: "markers", text: assets.map(asset => assetNames[asset]),
      customdata: points.map((p, i) => [p.asset, p.dd, beta[i]]),
      marker: { symbol: assetShapes, size: points.map(p => Math.sqrt(p.dd) * 30), sizemin: 7, opacity: 0.97,
        color: beta, cmin: -bound, cmax: bound, showscale: true,
        colorbar: { title: { text: "Brent β", side: "right" }, thickness: 9, len: 0.66, tickformat: ".2f" },
        colorscale: [[0, colors.blue], [0.5, "#e4ebf3"], [1, colors.amber]],
        line: { color: colors.navy, width: 1 } },
      hovertemplate: "%{text}<br>%{y:.1%} return<br>%{x:.1%} volatility<br>%{customdata[1]:.1%} maximum drawdown<br>Brent β %{customdata[2]:.2f}<extra></extra>" },
    { name: "Live portfolio", x: [portfolio.x], y: [portfolio.y], mode: "markers",
      marker: { symbol: "star", size: 14, color: colors.red, line: { color: "white", width: 1.4 } },
      hovertemplate: "%{x:.1%} volatility<br>%{y:.1%} return<extra>Live portfolio</extra>" },
  ], layout({
    margin: { l: 62, r: 15, t: 14, b: 49 }, xaxis: { ...pctAxis, range: [0, xMax], title: { text: "Annualized volatility", standoff: 7, font: { size: 11 } } },
    yaxis: { ...pctAxis, range: yRange, title: { text: "Annualized mean return", standoff: 7, font: { size: 11 } } },
    annotations: [{ xref: "paper", yref: "paper", x: 0.01, y: 0.99, showarrow: false,
      xanchor: "left", yanchor: "top", text: "◆ Live portfolio", font: { color: colors.red, size: 11 } }],
  }), config);
}

function drawDistribution(rows, changes, tail) {
  const worst = Math.min(...changes);
  const anchor = formatMonth(rows[changes.indexOf(worst)].date);
  const step = Math.max(0.006, (Math.max(...changes) - worst) / 17);
  const left = worst - step / 3;
  const right = Math.max(...changes) + step / 3;
  const edges = [left, right, tail.quantile, tail.expectedShortfall];
  for (let edge = left + step; edge < right; edge += step) edges.push(edge);
  // Merge numerically equal edges, such as CVaR and the minimum in short windows.
  const limits = edges.sort((a, b) => a - b).filter((edge, i) => !i || edge - edges[i - 1] > 1e-12);
  const bins = limits.slice(1).map((end, i) => {
    const start = limits[i];
    const width = end - start;
    const count = changes.filter(value => start <= value && value < end).length;
    return { center: start + width / 2, width, count };
  });
  const peak = Math.max(...bins.map(bin => bin.count / (changes.length * bin.width)));
  const shape = (x, color) => ({ type: "line", x0: x, x1: x, y0: 0, y1: 0.96, yref: "paper",
    line: { color, dash: "dash", width: 1.5 } });
  const shade = (x0, x1, fillcolor) => ({ type: "rect", x0, x1, y0: 0, y1: 1, yref: "paper",
    fillcolor, line: { width: 0 }, layer: "below" });
  byId("tail-summary").textContent = `Red marks returns below CVaR. Amber extends to VaR. Worst month ${anchor} (${percent.format(worst)}).`;
  return Plotly.react("distribution", [
    { type: "bar", x: bins.map(bin => bin.center), width: bins.map(bin => bin.width),
      y: bins.map(bin => bin.count / (changes.length * bin.width)),
      customdata: bins.map(bin => [bin.count, bin.center - bin.width / 2, bin.center + bin.width / 2]),
      marker: { color: bins.map(bin => bin.center < tail.expectedShortfall ? colors.red
        : bin.center < tail.quantile ? colors.amber : colors.blue), line: { color: "white", width: 0.65 } },
      hovertemplate: "%{customdata[1]:.2%} to %{customdata[2]:.2%}<br>%{customdata[0]} months<extra></extra>" },
    { type: "scatter", mode: "markers", x: [worst], y: [0], marker: { color: colors.red, size: 8 },
      hovertemplate: `${anchor}<br>%{x:.2%}<extra>Worst month</extra>` },
  ], layout({
    margin: { l: 59, r: 24, t: 62, b: 48 },
    xaxis: { ...pctAxis, title: { text: "Monthly return", standoff: 7, font: { size: 11 } } }, yaxis: { ...axes, title: { text: "Probability density", standoff: 7, font: { size: 11 } }, range: [0, peak * 1.21] },
    shapes: [shade(left, tail.expectedShortfall, "rgba(220,38,38,.09)"),
      shade(tail.expectedShortfall, tail.quantile, "rgba(217,119,6,.13)"),
      shape(tail.expectedShortfall, colors.red), shape(tail.quantile, colors.amber)],
    annotations: [{ x: worst, y: 1, yref: "paper", text: "Worst month", showarrow: true, ax: 12, ay: -36,
      xanchor: "left", yanchor: "bottom",
      arrowcolor: colors.red, font: { color: colors.red, size: 11 } }],
  }), config);
}

function plotLine(name, x, y, color, dash = "solid", axis = "") {
  return { name, x, y, mode: "lines", xaxis: `x${axis}`, yaxis: `y${axis}`,
    line: { color, width: 2, dash }, hovertemplate: "%{x|%b %Y}<br>%{y:.2%}<extra>%{fullData.name}</extra>" };
}

function relativeAreas(dates, portfolio, benchmark) {
  const x = [dates[0]];
  const p = [portfolio[0]];
  const b = [benchmark[0]];
  for (let i = 1; i < dates.length; i++) {
    const before = portfolio[i - 1] - benchmark[i - 1];
    const after = portfolio[i] - benchmark[i];
    if (before * after < 0) {
      const fraction = before / (before - after);
      const time = Date.parse(dates[i - 1]) + fraction * (Date.parse(dates[i]) - Date.parse(dates[i - 1]));
      const crossing = benchmark[i - 1] + fraction * (benchmark[i] - benchmark[i - 1]);
      x.push(new Date(time).toISOString());
      p.push(crossing);
      b.push(crossing);
    }
    x.push(dates[i]);
    p.push(portfolio[i]);
    b.push(benchmark[i]);
  }
  return [[Math.max, "rgba(43,108,176,.24)"], [Math.min, "rgba(217,119,6,.25)"]].flatMap(([compare, fillcolor]) => [
    { x, y: b, mode: "lines", line: { width: 0 }, hoverinfo: "skip", showlegend: false },
    { x, y: p.map((value, i) => compare(value, b[i])), mode: "lines", line: { width: 0 },
      fill: "tonexty", fillcolor, hoverinfo: "skip", showlegend: false },
  ]);
}

function drawPerformance(rows, portfolio, benchmark) {
  const start = new Date(Date.parse(rows[0].date.slice(0, 7) + "-01") - 86400000).toISOString().slice(0, 10);
  const dates = [start, ...rows.map(row => row.date)];
  const dateAxis = { ...axes, type: "date", nticks: 8, showgrid: false, range: [dates[0], dates.at(-1)] };
  return Plotly.react("performance", [
    ...relativeAreas(dates, portfolio.cumulative, benchmark.cumulative),
    plotLine("Portfolio", dates, portfolio.cumulative, colors.blue),
    plotLine(benchmarkName, dates, benchmark.cumulative, colors.ink, "dash"),
    { ...plotLine("Portfolio drawdown", dates, portfolio.drawdown, colors.red, "solid", "2"),
      fill: "tozeroy", fillcolor: "rgba(220,38,38,.12)", showlegend: false },
    { ...plotLine(`${benchmarkName} drawdown`, dates, benchmark.drawdown, colors.ink, "dash", "2"), showlegend: false },
  ], layout({
    showlegend: true, legend: { orientation: "h", y: 1.12, x: 0.99, xanchor: "right", font: { size: 11 } },
    margin: { l: 64, r: 22, t: 36, b: 29 }, hovermode: "x unified",
    xaxis: { ...dateAxis, anchor: "y", showticklabels: false, matches: "x2" },
    xaxis2: { ...dateAxis, anchor: "y2" },
    yaxis: { ...pctAxis, domain: [0.53, 0.99], title: { text: "Cumulative return", standoff: 7, font: { size: 11 } } },
    yaxis2: { ...pctAxis, domain: [0, 0.40], title: { text: "Drawdown", standoff: 7, font: { size: 11 } } },
  }), config);
}

async function render(data, regime) {
  const rows = data.filter(row => row.date.slice(0, 7) >= regime.start
    && (!regime.end || row.date.slice(0, 7) <= regime.end));
  const sleeve = byId("sleeve").value;
  const confidence = Number(byId("confidence").value);
  const weight = Number(byId("weight").value) / 100;
  const changes = rows.map(row => (1 - weight) * row.ACWI + weight * row[sleeve]);
  const portfolio = performance(changes);
  const benchmark = performance(rows.map(row => row.ACWI));
  const tail = historicalTail(changes, confidence);
  for (const button of byId("asset-key").children) {
    button.setAttribute("aria-pressed", String(button.value === sleeve));
  }
  byId("weight-value").textContent = percent.format(weight);
  byId("core-share").textContent = `${percent.format(1 - weight)} allocated to ${benchmarkName}`;
  byId("total-return").textContent = percent.format(portfolio.cumulative.at(-1));
  byId("return-meta").textContent = `${percent.format(benchmark.cumulative.at(-1))} for ${benchmarkName}`;
  byId("tail-risk").textContent = `${percent.format(-tail.quantile)} / ${percent.format(-tail.expectedShortfall)}`;
  byId("max-drawdown").textContent = percent.format(portfolio.worst);
  byId("var-meta").textContent = `${Math.round(confidence * 100)}% confidence · ${rows.length} months`;
  byId("chart-range").textContent = `${formatMonth(rows[0].date)} – ${formatMonth(rows.at(-1).date)}`;
  await Promise.all([
    drawFrontier(rows, { x: Math.sqrt(12 * covariance(changes, changes)), y: 12 * mean(changes) }),
    drawDistribution(rows, changes, tail),
    drawPerformance(rows, portfolio, benchmark),
  ]);
}

function showError(error) {
  byId("status").hidden = false;
  byId("status").textContent = error.message;
  analysis.setAttribute("aria-busy", "false");
  console.error(error);
}

async function start() {
  const response = await fetch("market_returns.json");
  if (!response.ok) throw new Error("Market data could not be loaded.");
  const dataset = await response.json();
  let regime = presets[0].dataset;
  let pending = false;
  let drawing = false;
  async function refresh() {
    pending = true;
    if (drawing) return;
    drawing = true;
    analysis.setAttribute("aria-busy", "true");
    try {
      while (pending) {
        pending = false;
        await render(dataset.rows, regime);
      }
    } catch (error) {
      showError(error);
    } finally {
      drawing = false;
      analysis.setAttribute("aria-busy", "false");
    }
  }
  for (const id of ["sleeve", "weight", "confidence"]) byId(id).addEventListener("input", refresh);
  for (const preset of presets) {
    preset.addEventListener("click", () => {
      regime = preset.dataset;
      for (const button of presets) button.setAttribute("aria-pressed", String(button === preset));
      refresh();
    });
  }
  function selectAsset(asset) {
    if (!assets.includes(asset)) return;
    byId("sleeve").value = asset;
    refresh();
  }
  for (const [index, asset] of assets.entries()) {
    const button = document.createElement("button");
    const symbol = document.createElement("span");
    button.type = "button";
    button.value = asset;
    symbol.textContent = assetGlyphs[index];
    symbol.setAttribute("aria-hidden", "true");
    button.append(symbol, assetNames[asset]);
    button.addEventListener("click", () => selectAsset(asset));
    byId("asset-key").append(button);
  }
  await refresh();
  byId("frontier").on("plotly_click", event => selectAsset(event.points[0].customdata?.[0]));
}

start().catch(showError);
