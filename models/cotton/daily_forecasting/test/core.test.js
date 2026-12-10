"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path");
const { parseDate, prepareSourceRows, aggregateDaily, loadPrepared, forecast } = require("../src/core");
test("dates are parsed without day/month ambiguity", () => { assert.equal(parseDate("10/2/2026").toISOString().slice(0,10), "2026-10-02"); assert.equal(parseDate("2026-10-02").toISOString().slice(0,10), "2026-10-02"); });
test("invalid and inconsistent prices are rejected", () => { const result=prepareSourceRows([{date:"2026-10-20",district:"Akola",market:"APMC Akola",variety:"Desi",min_price:8000,max_price:9000,modal_price:7000}]); assert.equal(result.accepted.length,0); assert.match(result.rejected[0].reason,/price order/); });
test("same-day records aggregate using arrivals weights", () => { const base={date:"2026-10-20",dateMs:parseDate("2026-10-20").getTime(),district:"Akola",market:"APMC Akola",variety:"Desi",min_price:7000,max_price:9000,actual_rain_mm:0,source:"test",verified:"1"}; const rows=aggregateDaily([{...base,modal_price:8000,arrivals_tonnes:1},{...base,modal_price:9000,arrivals_tonnes:3}]); assert.equal(rows.length,1); assert.equal(rows[0].modal_price,8750); });
test("seven-day forecast includes market evidence and rejects stale input", () => {
  const data = loadPrepared(path.join(__dirname, "../data/daily_market_prices.csv"));
  const model = JSON.parse(fs.readFileSync(path.join(__dirname, "../artifacts/cotton_daily_forecast_model.json"), "utf8"));
  const selection = { district: "Buldhana", market: "Acf Agro Marketing, Malkapur, Dist Buldhana", variety: "Other" };
  const result = forecast(model, data, { ...selection, as_of: "2026-10-02" }).find(row => row.horizon_days === 7);
  assert.equal(result.target_date, "2026-10-09");
  assert.ok(result.market_pattern.sample_count >= 12);
  assert.ok(result.conservative_range_low < result.predicted_price && result.conservative_range_high > result.predicted_price);
  assert.throws(() => forecast(model, data, { ...selection, as_of: "2026-12-10" }), /requires an observation from the last 30 days/);
});
