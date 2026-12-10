"use strict";
const path = require("path");
const { loadPrepared } = require("../src/core");

const records = loadPrepared(path.join(__dirname, "../data/daily_market_prices.csv")).filter(row => row.verified === "1");
const groups = new Map();
for (const row of records) {
  const key = [row.district, row.market, row.variety].join("|");
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(row);
}
const day = 86400000;
const examples = [];
for (const [key, rows] of groups) {
  rows.sort((a, b) => a.dateMs - b.dateMs);
  for (let i = 1; i < rows.length; i++) {
    const current = rows[i];
    const target = rows.find((row, j) => j > i && row.dateMs >= current.dateMs + 7 * day);
    if (!target || target.dateMs > current.dateMs + 11 * day) continue;
    const prior = days => {
      for (let j = i - 1; j >= 0; j--) if (rows[j].dateMs <= current.dateMs - days * day) return rows[j];
      return null;
    };
    const old7 = prior(7), old30 = prior(30);
    examples.push({ key, date: current.date, price: current.modal_price, actual: target.modal_price,
      r7: old7 ? Math.log(current.modal_price / old7.modal_price) : 0,
      r30: old30 ? Math.log(current.modal_price / old30.modal_price) : 0 });
  }
}
const split = { tune: examples.filter(e => e.date >= "2025-10-02" && e.date < "2026-04-02"), test: examples.filter(e => e.date >= "2026-04-02") };
const candidates = [
  ["last_price", () => 0],
  ...[-0.5, -0.25, -0.1, 0.1, 0.25, 0.5].flatMap(alpha => [["market_7d_" + alpha, e => alpha * e.r7], ["market_30d_" + alpha, e => alpha * e.r30]]),
];
const mape = (data, change) => data.reduce((sum, e) => sum + Math.abs(e.price * Math.exp(Math.max(-0.1, Math.min(0.1, change(e)))) / e.actual - 1), 0) / data.length * 100;
const scored = candidates.map(([name, change]) => ({ name, tune_mape: mape(split.tune, change), test_mape: mape(split.test, change) }));
const baseline = scored[0];
const bestTune = [...scored].sort((a, b) => a.tune_mape - b.tune_mape)[0];
const tuneGroups = new Map();
for (const example of split.tune) {
  if (!tuneGroups.has(example.key)) tuneGroups.set(example.key, []);
  tuneGroups.get(example.key).push(example);
}
const marketCandidates = [];
for (const minimum of [20, 50, 100]) for (const shrink of [0.5, 1]) {
  const chosen = new Map();
  for (const [key, rows] of tuneGroups) {
    if (rows.length < minimum) continue;
    const local = [...candidates].sort((a, b) => mape(rows, a[1]) - mape(rows, b[1]));
    if (local[0][0] !== "last_price" && mape(rows, local[0][1]) < mape(rows, () => 0) - 0.1) chosen.set(key, local[0][1]);
  }
  marketCandidates.push({ minimum, shrink, selected_markets: chosen.size,
    test_mape: mape(split.test, e => (chosen.get(e.key)?.(e) || 0) * shrink) });
}
const q80 = values => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(0.8 * (sorted.length - 1))]; };
const globalRange = q80(split.tune.map(e => Math.abs(e.price / e.actual - 1)));
const marketRanges = new Map([...tuneGroups].map(([key, rows]) => [key, { count: rows.length, range: q80(rows.map(e => Math.abs(e.price / e.actual - 1))) }]));
const intervals = [0, 20, 50, 100].map(shrinkCount => {
  const evaluated = split.test.map(e => {
    const local = marketRanges.get(e.key);
    const range = local && local.count >= 20 ? (local.count * local.range + shrinkCount * globalRange) / (local.count + shrinkCount) : globalRange;
    return { covered: Math.abs(e.price / e.actual - 1) <= range, width: range };
  });
  return { shrinkCount, coverage: evaluated.filter(e => e.covered).length / evaluated.length, meanHalfWidthPct: evaluated.reduce((sum, e) => sum + e.width, 0) / evaluated.length * 100 };
});
const conservativeRanges = [0.8, 0.9, 0.95].map(level => {
  const range = [...split.tune.map(e => Math.abs(e.price / e.actual - 1))].sort((a, b) => a - b)[Math.floor(level * (split.tune.length - 1))];
  return { trainingQuantile: level, halfWidthPct: range * 100, testCoverage: split.test.filter(e => Math.abs(e.price / e.actual - 1) <= range).length / split.test.length };
});
console.log(JSON.stringify({ examples: { tune: split.tune.length, test: split.test.length }, baseline, selected_on_tune: bestTune, marketCandidates, intervals, conservativeRanges }, null, 2));
