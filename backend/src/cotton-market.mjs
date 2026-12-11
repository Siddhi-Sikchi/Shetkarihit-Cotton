import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('./cotton-core.cjs');
const file = name => fileURLToPath(new URL(`../data/${name}`, import.meta.url));
const archiveFile = fileURLToPath(new URL('../../frontend/public/models/cotton/daily_market_prices.csv', import.meta.url));
const model = JSON.parse(readFileSync(file('cotton_daily_forecast_model.json'), 'utf8'));
const archive = core.loadPrepared(archiveFile).filter(row => String(row.verified) === '1')
  .map(row => ({ ...row, source: 'archive' }));
const snapshot = JSON.parse(readFileSync(file('recent_market_prices.json'), 'utf8')).records;
const corrections = JSON.parse(readFileSync(file('agmarknet_report_corrections.json'), 'utf8'));
const LIVE_URL = 'https://api.dharun.dev/v1/mandi?commodity=Cotton&state=Maharashtra&limit=1000';
const dayMs = 86_400_000;
let live = [];
let refreshAt = 0;
let refreshing;

const key = row => [row.district, row.market, row.variety].join('\u001f').toLowerCase();
const dayKey = row => key(row) + '\u001f' + row.date;
const validDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date + 'T00:00:00Z')) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function parseReports(rows, source, asOf) {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(row => {
    if (row?.state !== 'Maharashtra' || row.commodity !== 'Cotton' || !validDate(row.date) || row.date > asOf ||
      typeof row.district !== 'string' || typeof row.market !== 'string' || typeof row.variety !== 'string' ||
      ![row.min_price, row.modal_price, row.max_price].every(value => typeof value === 'number' && Number.isFinite(value)) ||
      row.min_price <= 0 || row.min_price > row.modal_price || row.modal_price > row.max_price) return [];
    const district = core.normalizeDistrict(row.district);
    const market = core.normalizeText(row.market);
    const variety = core.normalizeText(row.variety);
    if (!district || !market || !variety) return [];
    return [{ date: row.date, dateMs: Date.parse(row.date + 'T00:00:00Z'), district, market, variety,
      modal_price: row.modal_price, arrivals_tonnes: NaN, actual_rain_mm: NaN, source }];
  });
}

function merge(records, feeds) {
  const names = new Map(records.map(row => [key(row), row]));
  const merged = new Map(records.map(row => [dayKey(row), row]));
  for (const feed of feeds) {
    const report = new Map();
    for (const row of feed) {
      const id = dayKey(row), prior = report.get(id);
      report.set(id, prior === undefined || prior?.modal_price === row.modal_price ? row : null);
    }
    for (const [id, row] of report) {
      if (merged.get(id)?.source === 'archive') continue;
      if (!row) { merged.delete(id); continue; }
      const name = names.get(key(row)) || row;
      names.set(key(row), name);
      merged.set(id, { ...row, district: name.district, market: name.market, variety: name.variety });
    }
  }
  return [...merged.values()];
}

export function marketRuntime(asOf = today()) {
  const records = merge(archive.filter(row => row.date <= asOf), [
    parseReports(snapshot, 'recent', asOf), parseReports(live, 'recent', asOf), parseReports(corrections, 'official', asOf),
  ]);
  return { records, model, districts: [...new Set(records.map(row => row.district))] };
}

export function listCottonMarketPrices(asOf = today()) {
  const { records, model } = marketRuntime(asOf);
  const groups = new Map();
  for (const row of records) {
    const id = key(row);
    const prior = groups.get(id);
    if (!prior) groups.set(id, { district: row.district, market: row.market, variety: row.variety, latestDate: row.date,
      observations: 1, latestPrice: row.modal_price, source: row.source });
    else {
      prior.observations += 1;
      if (row.date > prior.latestDate) Object.assign(prior, { latestDate: row.date, latestPrice: row.modal_price, source: row.source });
    }
  }
  return { series: [...groups.values()].sort((a, b) => b.latestDate.localeCompare(a.latestDate) || a.market.localeCompare(b.market)),
    trainedThrough: model.trained_through };
}

export function forecastCottonMarket(selection, asOf = today()) {
  const { records, model } = marketRuntime(asOf);
  return { predictions: predictMarket(records, selection, asOf), trainedThrough: model.trained_through };
}

export async function refreshCottonMarket() {
  if (Date.now() < refreshAt) return;
  if (refreshing) return refreshing;
  refreshing = (async () => {
    refreshAt = Date.now() + 30 * 60_000;
    try {
      const response = await fetch(LIVE_URL, { signal: AbortSignal.timeout(4000) });
      if (response.ok) {
        const payload = await response.json();
        if (Array.isArray(payload?.data) && payload.data.length < 1000 && !(payload.meta?.total > payload.data.length)) live = payload.data;
      }
    } catch { /* Bundled reports remain available offline. */ }
    finally { refreshing = undefined; }
  })();
  return refreshing;
}

export function predictMarket(records, selection, asOf) {
  const rows = records.filter(row => key(row) === key(selection) && row.date <= asOf).sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length < 2 || !validDate(asOf)) throw new Error('Insufficient market history.');
  const current = rows.at(-1);
  const age = Math.floor((Date.parse(asOf + 'T00:00:00Z') - current.dateMs) / dayMs);
  if (age < 0 || age > 30) throw new Error('Market observation is too old.');
  if (current.source === 'archive') return core.forecast(model, archive, { ...selection, as_of: asOf })
    .map(row => ({ ...row, anchor_only: false }));
  return model.models.map(h => {
    let point = current.modal_price;
    if (h.prediction_strategy !== 'persistence' && h.prediction_strategy !== 'ridge_blend') {
      const month = String(new Date(current.dateMs).getUTCMonth() + 1);
      const monthly = h.drift.month[month] || h.drift.overall;
      const drift = h.prediction_strategy === 'global_mean' ? h.drift.overall.mean
        : h.prediction_strategy === 'global_median' ? h.drift.overall.median
        : h.prediction_strategy === 'seasonal_mean' ? monthly.mean : monthly.median;
      point *= Math.exp(drift);
    }
    if (age && point > 0) point = current.modal_price * Math.exp(Math.log(point / current.modal_price) * (h.horizon_days + age) / h.horizon_days);
    const uncertainty = Math.min(0.35, h.interval_80_pct * Math.sqrt((h.horizon_days + age) / h.horizon_days) + age * 0.0025);
    const round = value => +value.toFixed(2);
    return { horizon_days: h.horizon_days, target_date: new Date(Date.parse(asOf + 'T00:00:00Z') + h.horizon_days * dayMs).toISOString().slice(0, 10),
      predicted_price: round(point), range_80_low: round(point * (1 - uncertainty)), range_80_high: round(point * (1 + uncertainty)),
      latest_price: current.modal_price, latest_price_date: current.date, data_age_days: age,
      input_status: age ? 'stale_fallback' : 'current', confidence: age <= 3 ? 'reduced' : 'low',
      validation_mape: h.prediction_strategy === 'ridge_blend' ? null : h.validation.model.mape,
      anchor_only: h.prediction_strategy === 'ridge_blend', warning: age ? `Prediction uses the latest reported price from ${current.date}.` : null };
  });
}
