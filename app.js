"use strict";

const palette = {
  navy: "#1B365D", blue: "#2B6CB0", amber: "#D97706", red: "#DC2626", ink: "#2D3748",
};
const controls = Object.fromEntries(
  ["sleeve", "weight", "start", "confidence", "window"].map(id => [id, document.getElementById(id)])
);
const chart = document.getElementById("risk-chart");
const analysis = document.querySelector(".analysis");
const presets = [...document.querySelectorAll(".presets button")];
let endYear = "";
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

function quantile(values, probability) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * probability;
  const low = Math.floor(index);
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
}

function calculate(rows, sleeve, weight, confidence, lookback, priorRows) {
  const dates = rows.map(row => row.date);
  const previousMonthEnd = new Date(Date.parse(dates[0].slice(0, 7) + "-01") - 86400000).toISOString().slice(0, 10);
  const cumulative = [0];
  const drawdown = [0];
  const benchmarkCumulative = [0];
  const benchmarkDrawdown = [0];
  const valueAtRisk = [null];
  const portfolioReturn = row => (1 - weight) * row.ACWI + weight * row[sleeve];
  const recentReturns = priorRows.map(portfolioReturn);
  let wealth = 1;
  let peak = 1;
  let benchmarkWealth = 1;
  let benchmarkPeak = 1;
  for (const row of rows) {
    const change = portfolioReturn(row);
    wealth *= 1 + change;
    peak = Math.max(wealth, peak);
    cumulative.push(wealth - 1);
    drawdown.push(wealth / peak - 1);
    benchmarkWealth *= 1 + row.ACWI;
    benchmarkPeak = Math.max(benchmarkPeak, benchmarkWealth);
    benchmarkCumulative.push(benchmarkWealth - 1);
    benchmarkDrawdown.push(benchmarkWealth / benchmarkPeak - 1);
    recentReturns.push(change);
    if (recentReturns.length > lookback) recentReturns.shift();
    valueAtRisk.push(recentReturns.length === lookback
      ? Math.max(0, -quantile(recentReturns, 1 - confidence)) : null);
  }
  return { dates: [previousMonthEnd, ...dates], cumulative, drawdown, valueAtRisk,
    benchmarkCumulative, benchmarkDrawdown };
}

function trace(name, values, dates, index, color, fillColor) {
  const axis = index === 1 ? "" : String(index);
  return {
    name, x: dates, y: values, type: "scatter", mode: "lines",
    xaxis: `x${axis}`, yaxis: `y${axis}`, line: { color, width: 2.2 },
    fill: "tozeroy", fillcolor: fillColor, connectgaps: false,
    hovertemplate: "%{x|%b %Y}<br>%{y:.2%}<extra>%{fullData.name}</extra>",
  };
}

const gridAxis = {
  showgrid: true, zerolinecolor: "#bcc7d5", gridcolor: "#e4e9ef", fixedrange: true,
  tickfont: { color: palette.ink, size: 11 }, tickformat: ".0%", nticks: 4, ticks: "",
};

function setText(id, text) {
  document.getElementById(id).textContent = text;
}

function displayMonth(date) {
  return month.format(new Date(date));
}

async function render(dataset) {
  const rows = dataset.rows.filter(row => row.date >= `${controls.start.value}-01-01`
    && (!endYear || row.date <= `${endYear}-12-31`));
  const sleeve = controls.sleeve.value;
  const weight = Number(controls.weight.value) / 100;
  const confidence = Number(controls.confidence.value);
  controls.window.max = endYear ? 48 : Math.min(48, rows.length);
  const lookback = Number(controls.window.value);
  const priorRows = endYear
    ? dataset.rows.filter(row => row.date < rows[0].date).slice(1 - lookback) : [];
  const result = calculate(rows, sleeve, weight, confidence, lookback, priorRows);
  const labels = [
    ["Cumulative return", result.cumulative, palette.blue, "rgba(43,108,176,0.13)"],
    ["Monthly historical VaR", result.valueAtRisk, palette.amber, "rgba(217,119,6,0.14)"],
    ["Drawdown", result.drawdown, palette.red, "rgba(220,38,38,0.10)"],
  ];
  const domains = [[0.74, 0.93], [0.39, 0.58], [0.04, 0.23]];
  setText("weight-value", `${Math.round(weight * 100)}%`);
  setText("core-share", `${Math.round((1 - weight) * 100)}% allocated to ACWI`);
  setText("window-value", `${lookback} months`);
  setText("window-max", `${controls.window.max} months`);
  setText("total-return", percent.format(result.cumulative.at(-1)));
  setText("latest-var", percent.format(result.valueAtRisk.at(-1)));
  setText("max-drawdown", percent.format(Math.min(...result.drawdown)));
  setText("return-meta", `${rows.length} months · compounded`);
  setText("var-meta", `${Math.round(confidence * 100)}% confidence · ${lookback} months`);
  setText("chart-range", `${displayMonth(rows[0].date)} – ${displayMonth(rows.at(-1).date)}`);
  for (const button of presets) {
    const active = button.dataset.start === controls.start.value && (button.dataset.end || "") === endYear;
    button.setAttribute("aria-pressed", String(active));
  }

  const axisTime = {
    type: "date", domain: [0, 1], showgrid: false, fixedrange: true,
    tickfont: { color: palette.ink, size: 11 }, tickformat: endYear ? "%b %y" : "%Y",
    nticks: chart.clientWidth < 500 ? 5 : 8,
    range: [result.dates[0], result.dates.at(-1)],
  };
  const layout = {
    margin: { l: 56, r: 23, t: 17, b: 29 },
    font: { family: "Arial, Calibri, sans-serif", color: palette.ink },
    paper_bgcolor: "white", plot_bgcolor: "white", showlegend: false,
    hovermode: "closest", hoverlabel: { bgcolor: "white", bordercolor: palette.navy },
    xaxis: { ...axisTime, anchor: "y", showticklabels: false },
    xaxis2: { ...axisTime, anchor: "y2", showticklabels: false },
    xaxis3: { ...axisTime, anchor: "y3" },
    yaxis: { ...gridAxis, anchor: "x", domain: domains[0], rangemode: "tozero" },
    yaxis2: { ...gridAxis, anchor: "x2", domain: domains[1], rangemode: "tozero", tickformat: ".1%" },
    yaxis3: { ...gridAxis, anchor: "x3", domain: domains[2], rangemode: "tozero" },
    annotations: labels.map(([name], index) => ({
      text: `<b>${name}</b>`, x: 0, y: domains[index][1] + 0.070, xref: "paper", yref: "paper",
      xanchor: "left", yanchor: "top", showarrow: false, font: { color: palette.navy, size: 13 },
    })),
  };
  const series = labels.map(([name, values, color, fill], index) =>
    trace(name, values, result.dates, index + 1, color, fill));
  if (result.valueAtRisk.filter(value => value !== null).length === 1) {
    series[1].mode = "markers";
    series[1].marker = { color: palette.amber, size: 7 };
    series[1].fill = "none";
  }
  for (const [values, axis] of [[result.benchmarkCumulative, 1], [result.benchmarkDrawdown, 3]]) {
    const benchmark = trace("100% ACWI Benchmark", values, result.dates, axis, palette.ink);
    benchmark.line.dash = "dash";
    benchmark.fill = "none";
    series.push(benchmark);
  }
  await Plotly.react(chart, series,
    layout, { responsive: true, displayModeBar: false, showTips: false }
  );
  analysis.setAttribute("aria-busy", "false");
}

async function start() {
  const response = await fetch("market_returns.json");
  if (!response.ok) throw new Error("Market data could not be loaded.");
  const dataset = await response.json();
  if (!dataset.rows?.length || typeof Plotly === "undefined") {
    throw new Error("The chart library or market data is unavailable.");
  }
  let frame;
  const queueRender = () => {
    analysis.setAttribute("aria-busy", "true");
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => render(dataset).catch(showError));
  };
  for (const control of Object.values(controls)) {
    control.addEventListener("input", () => {
      if (control === controls.start) endYear = "";
      queueRender();
    });
  }
  for (const button of presets) {
    button.addEventListener("click", () => {
      controls.start.value = button.dataset.start;
      endYear = button.dataset.end || "";
      queueRender();
    });
  }
  await render(dataset);
}

function showError(error) {
  const status = document.getElementById("status");
  status.hidden = false;
  status.textContent = error.message;
  analysis.setAttribute("aria-busy", "false");
}

start().catch(showError);
