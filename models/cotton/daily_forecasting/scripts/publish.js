"use strict";
const fs = require("fs"), path = require("path");
const { loadPrepared, sha256 } = require("../src/core");
const base = path.resolve(__dirname, "..");
const data = path.join(base, "data", "daily_market_prices.csv");
const model = path.join(base, "artifacts", "cotton_daily_forecast_model.json");
const target = path.resolve(base, "../../../frontend/public/models/cotton");
const bundle = JSON.parse(fs.readFileSync(model, "utf8"));
const newest = loadPrepared(data).reduce((date, row) => row.date > date ? row.date : date, "");
if (bundle.data_sha256 !== sha256(data) || bundle.trained_through !== newest) {
  throw new Error("Model and verified data do not match. Run train and verify before publishing.");
}
fs.mkdirSync(target, { recursive: true });
fs.copyFileSync(data, path.join(target, "daily_market_prices.csv"));
fs.copyFileSync(model, path.join(target, "cotton_daily_forecast_model.json"));
console.log(`Published verified cotton data and model through ${newest} to frontend/public/models/cotton.`);
