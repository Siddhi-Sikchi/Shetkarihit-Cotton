import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const core = require('../../models/cotton/daily_forecasting/src/core.js');
const dataFile = fileURLToPath(new URL('../../frontend/public/models/cotton/daily_market_prices.csv', import.meta.url));
const modelFile = fileURLToPath(new URL('../../frontend/public/models/cotton/cotton_daily_forecast_model.json', import.meta.url));
let cached;

function runtime() {
  if (!cached) {
    const records = core.loadPrepared(dataFile).filter(row => String(row.verified) === '1');
    const model = JSON.parse(readFileSync(modelFile, 'utf8'));
    cached = { records, model, districts: [...new Set(records.map(row => row.district))] };
  }
  return cached;
}

const aliases = {
  Akola: ['अकोला'], Amravati: ['अमरावती'], Buldhana: ['बुलढाणा'], Jalgaon: ['जळगाव'],
  Yavatmal: ['यवतमाळ'], Wardha: ['वर्धा'], Washim: ['वाशीम'], Nagpur: ['नागपूर'],
  Nashik: ['नाशिक'], Pune: ['पुणे'], Nanded: ['नांदेड'], Jalna: ['जालना'], Beed: ['बीड'],
};
const normalize = value => String(value || '').toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const contains = (text, phrase) => ` ${normalize(text)} `.includes(` ${normalize(phrase)} `);
const money = value => `₹${Math.round(value).toLocaleString('en-IN')}`;
const isMarathi = text => /[\u0900-\u097f]/.test(text);

export function isPriceQuestion(question) {
  // Farm input application rates belong to the general advisor, not the
  // cotton market dataset.
  if (/\b(fertilizer|pesticide|spray|dose|dosage|seed rate)\b|खताचा दर|फवारणीचा दर|औषधाचा दर|बियाण्याचा दर/i.test(question)) return false;
  const rateWord = /\b(rate|price|market|apmc)\b|भाव|बाजार|दर|किंमत/i.test(question);
  const forecastWord = /\b(forecast|predict)\b|अंदाज/i.test(question);
  const cottonWord = /\b(cotton|kapas)\b|कापूस|कापसा/i.test(question);
  return rateWord || (forecastWord && cottonWord);
}

export function answerPrice(question, profileDistrict) {
  const { records, model, districts } = runtime();
  const mr = isMarathi(question);
  if (/\b(soybean|onion|wheat|tur|maize)\b|सोयाबीन|कांदा|गहू|तूर|मका/i.test(question)) {
    return { text: mr ? 'या मॉडेलमध्ये फक्त कापसाचे पडताळलेले बाजारभाव आहेत. त्या पिकाचा दर उपलब्ध नाही.' : 'This model has verified cotton observations only. It cannot give a rate for that crop.', source: 'cotton-model' };
  }
  const district = districts.find(name => [name, ...(aliases[name] || [])].some(alias => contains(question, alias)))
    || districts.find(name => normalize(name) === normalize(profileDistrict));
  if (!district) {
    return { text: mr ? 'कापसाचा भाव कोणत्या जिल्ह्यासाठी हवा? जिल्ह्याचे नाव लिहा.' : 'Which district do you mean for cotton prices? Please name a district.', source: 'cotton-model' };
  }
  const districtRows = records.filter(row => row.district === district);
  const namedMarket = districtRows.find(row => contains(question, row.market));
  const rows = namedMarket ? districtRows.filter(row => row.market === namedMarket.market) : districtRows;
  const latestDate = rows.reduce((latest, row) => row.date > latest ? row.date : latest, '');
  const latest = rows.filter(row => row.date === latestDate).sort((a, b) => b.modal_price - a.modal_price);
  if (!latest.length) return { text: mr ? 'या जिल्ह्याचा पडताळलेला भाव उपलब्ध नाही.' : 'No verified observation is available for this district.', source: 'cotton-model' };
  const ageDays = Math.max(0, Math.floor((Date.now() - Date.parse(`${latestDate}T00:00:00Z`)) / 86400000));
  const wantsForecast = /\b(forecast|predict|tomorrow|next|future)\b|अंदाज|पुढील|उद्या|भविष्यात/i.test(question);
  const examples = latest.slice(0, 3).map(row => `${row.market} (${row.variety}): ${money(row.modal_price)}`).join('\n');
  if (wantsForecast && ageDays <= 30) {
    const chosen = latest[0];
    const horizon = /\b(30|month)\b|३०|महिना/.test(question) ? 30 : /\b(1|tomorrow)\b|१|उद्या/.test(question) ? 1 : 7;
    try {
      const prediction = core.forecast(model, records, { district, market: chosen.market, variety: chosen.variety, as_of: new Date().toISOString().slice(0, 10) }).find(row => row.horizon_days === horizon);
      if (prediction) {
        return { text: mr
          ? `${district} मधील ${chosen.market} येथे कापसाचा ${horizon} दिवसांचा मॉडेल अंदाज ${money(prediction.predicted_price)} प्रति क्विंटल आहे (८०% मर्यादा ${money(prediction.range_80_low)}–${money(prediction.range_80_high)}). शेवटचा पडताळलेला भाव ${prediction.latest_price_date} रोजी ${money(prediction.latest_price)} होता. हा हमीभाव नाही.`
          : `${horizon}-day cotton model estimate for ${chosen.market}, ${district}: ${money(prediction.predicted_price)} per quintal (80% range ${money(prediction.range_80_low)}–${money(prediction.range_80_high)}). Last verified input: ${money(prediction.latest_price)} on ${prediction.latest_price_date}. This is not a guaranteed price.`, source: 'cotton-model', observationDate: latestDate };
      }
    } catch { /* Fall through to dated observations. */ }
  }
  const stale = wantsForecast && ageDays > 30;
  return { text: mr
    ? `${stale ? `सध्याचा विश्वासार्ह अंदाज देता येत नाही; डेटा ${ageDays} दिवस जुना आहे.\n` : ''}${district} जिल्ह्यातील शेवटचे पडताळलेले कापूस भाव (${latestDate}):\n${examples}\nप्रति क्विंटल. हे आजचे थेट दर नाहीत.`
    : `${stale ? `A current forecast is unavailable: the data is ${ageDays} days old.\n` : ''}Latest verified cotton observations in ${district} (${latestDate}):\n${examples}\nPer quintal. These are historical observations, not live rates.`, source: 'cotton-model', observationDate: latestDate };
}
