import { marketRuntime, predictMarket } from './cotton-market.mjs';

const aliases = {
  Akola: ['अकोला'], Amravati: ['अमरावती'], Buldhana: ['बुलढाणा'], Jalgaon: ['जळगाव'],
  Yavatmal: ['यवतमाळ'], Wardha: ['वर्धा'], Washim: ['वाशीम'], Nagpur: ['नागपूर'],
  Nashik: ['नाशिक'], Pune: ['पुणे'], Nanded: ['नांदेड'], Jalna: ['जालना'], Beed: ['बीड'],
};
const normalize = value => String(value || '').toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const contains = (text, phrase) => ` ${normalize(text)} `.includes(` ${normalize(phrase)} `);
const money = value => `₹${Math.round(value).toLocaleString('en-IN')}`;
const isMarathi = text => /[\u0900-\u097f]/.test(text);
const marketMentioned = (question, name, district) => contains(question, name) ||
  (name.startsWith('APMC ') && normalize(name.slice(5)) !== normalize(district) && contains(question, name.slice(5)));
const findNamedMarket = (question, rows) => rows.find(row => contains(question, row.market))
  || rows.find(row => marketMentioned(question, row.market, row.district));

export function isPriceQuestion(question) {
  // Farm input application rates belong to the general advisor, not the
  // cotton market dataset.
  if (/\b(fertilizer|pesticide|spray|dose|dosage|seed rate)\b|खताचा दर|फवारणीचा दर|औषधाचा दर|बियाण्याचा दर/i.test(question)) return false;
  const rateWord = /\b(rate|price|market|apmc)\b|भाव|बाजार|दर|किंमत/i.test(question);
  const forecastWord = /\b(forecast|predict|prediction)\b|अंदाज|पुढील|पुढचे|पुढच्या/i.test(question);
  const cottonWord = /\b(cotton|kapas)\b|कापूस|कापसा/i.test(question);
  return rateWord || (forecastWord && cottonWord);
}

const forecastWords = /\b(forecast|predict|prediction|tomorrow|next|future|week)\b|\b7\s*days?\b|अंदाज|पुढील|पुढचे|पुढच्या|उद्या|भविष्यात|७\s*दिवस|आठवड/i;
function forecastAnswer(query, district, records, mr, asOf) {
  const districtRows = records.filter(row => row.district === district);
  const newestDistrictDate = districtRows.reduce((date, row) => row.date > date ? row.date : date, '');
  const districtAge = Math.max(0, Math.floor((Date.parse(asOf + 'T00:00:00Z') - Date.parse(newestDistrictDate + 'T00:00:00Z')) / 86400000));
  const markets = [...new Set(districtRows.map(row => row.market))];
  let market = markets.find(name => contains(query, name)) || markets.find(name => marketMentioned(query, name, district));
  if (!market && /\b(apmc|market|mandi)\b|बाजार समिती/i.test(query) && !/\bdistrict\b|जिल्हा/i.test(query)) {
    const shortMatches = markets.filter(name => name.startsWith('APMC ') && contains(query, name.slice(5)));
    if (shortMatches.length === 1) market = shortMatches[0];
  }
  if (!market && markets.length === 1) market = markets[0];
  if (!market && districtAge > 30) return { text: mr
    ? district + ' जिल्ह्यातील शेवटचा पडताळलेला कापूस भाव ' + newestDistrictDate + ' चा आहे. डेटा ' + districtAge + ' दिवस जुना असल्याने पुढील ७ दिवसांचा विश्वासार्ह अंदाज देता येत नाही. नवीन पडताळलेले बाजारभाव आवश्यक आहेत.'
    : 'The latest verified cotton price in ' + district + ' is from ' + newestDistrictDate + '. The data is ' + districtAge + ' days old, so a reliable next-7-day forecast needs new verified market prices.', source: 'cotton-model', observationDate: newestDistrictDate };
  if (!market) {
    const recent = markets.map(name => ({ name, date: districtRows.filter(row => row.market === name).reduce((best, row) => row.date > best ? row.date : best, '') }))
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 4).map(item => item.name + ' (' + item.date + ')').join(', ');
    return { text: mr
      ? district + ' जिल्ह्यातील पुढील ७ दिवसांचा अंदाज कोणत्या बाजारासाठी हवा? बाजाराचे नाव आणि कापसाची जात लिहा. उपलब्ध बाजार: ' + recent
      : 'Which market and cotton variety in ' + district + ' do you mean for the next 7 days? Recent markets: ' + recent, source: 'cotton-model' };
  }
  const marketRows = districtRows.filter(row => row.market === market);
  const varieties = [...new Set(marketRows.map(row => row.variety))];
  let variety = varieties.find(name => contains(query, name));
  if (!variety && varieties.length === 1) variety = varieties[0];
  if (!variety) return { text: mr
    ? market + ' बाजारासाठी कोणती कापसाची जात? उपलब्ध जाती: ' + varieties.join(', ')
    : 'Which cotton variety at ' + market + '? Available varieties: ' + varieties.join(', '), source: 'cotton-model' };
  const series = marketRows.filter(row => row.variety === variety).sort((a, b) => a.date.localeCompare(b.date));
  const latest = series.at(-1);
  if (!latest || series.length < 2) return { text: mr ? 'या बाजार व जातीचा अंदाज देण्यासाठी पुरेसे पडताळलेले भाव नाहीत.' : 'This market and variety need at least two verified observations for a forecast.', source: 'cotton-model' };
  const ageDays = Math.max(0, Math.floor((Date.parse(asOf + 'T00:00:00Z') - latest.dateMs) / 86400000));
  if (ageDays > 30) return { text: mr
    ? market + ' (' + variety + ') येथे शेवटचा पडताळलेला भाव ' + latest.date + ' रोजी ' + money(latest.modal_price) + ' प्रति क्विंटल होता. हा डेटा ' + ageDays + ' दिवस जुना आहे. नवीन पडताळलेला बाजारभाव मिळेपर्यंत पुढील ७ दिवसांचा विश्वासार्ह अंदाज देता येत नाही.'
    : 'The last verified price for ' + market + ' (' + variety + ') was ' + money(latest.modal_price) + ' per quintal on ' + latest.date + '. That is ' + ageDays + ' days old, so a reliable next-7-day forecast needs a newer verified market observation.', source: 'cotton-model', observationDate: latest.date };
  const horizon = /\b(30|month)\b|३०|महिना/.test(query) ? 30 : /\b(1|tomorrow)\b|१|उद्या/.test(query) ? 1 : 7;
  let prediction;
  try { prediction = predictMarket(records, { district, market, variety }, asOf).find(row => row.horizon_days === horizon); }
  catch { /* Report the lack of a usable forecast without guessing. */ }
  if (!prediction) return { text: mr ? 'या बाजारासाठी सध्या अंदाज तयार करता आला नाही.' : 'A forecast could not be computed for this market.', source: 'cotton-model' };
  const low = prediction.range_80_low;
  const high = prediction.range_80_high;
  const freshness = prediction.data_age_days ? (mr ? ` हा भाव ${prediction.data_age_days} दिवस जुना आहे.` : ` This observation is ${prediction.data_age_days} day${prediction.data_age_days === 1 ? '' : 's'} old.`) : '';
  const source = latest.source === 'official' ? (mr ? 'अधिकृत AGMARKNET अहवाल' : 'official AGMARKNET report')
    : latest.source === 'recent' ? (mr ? 'AGMARKNET बाजार अहवाल' : 'AGMARKNET market report')
    : (mr ? 'पडताळलेला संग्रह' : 'verified archive');
  const anchor = prediction.anchor_only ? (mr ? ' या अंदाजासाठी ताजा भाव आधार म्हणून वापरला आहे; मॉडेलची पडताळणी चूक लागू होत नाही.'
    : ' The recent price is used as an anchor; model validation error does not apply.') : '';
  const validation = prediction.validation_mape == null ? '' : (mr ? ` पडताळणीतील सरासरी चूक: ${prediction.validation_mape.toFixed(1)}%.`
    : ` Overall validation mean error: ${prediction.validation_mape.toFixed(1)}%.`);
  return { text: mr
    ? 'बाजार: ' + market + ' (' + variety + '), ' + district + '\n' + horizon + ' दिवसांनंतरची तारीख: ' + prediction.target_date + '\nअंदाज: ' + money(prediction.predicted_price) + ' प्रति क्विंटल\n८०% संभाव्य पट्टा: ' + money(low) + '–' + money(high) + '\nआधार: ' + prediction.latest_price_date + ' रोजी ' + money(prediction.latest_price) + ' (' + source + ').' + freshness + anchor + validation + ' हा हमीभाव नाही.'
    : 'Market: ' + market + ' (' + variety + '), ' + district + '\n' + horizon + '-day target date: ' + prediction.target_date + '\nEstimate: ' + money(prediction.predicted_price) + ' per quintal\n80% estimated range: ' + money(low) + '–' + money(high) + '\nLatest input: ' + money(prediction.latest_price) + ' on ' + prediction.latest_price_date + ' (' + source + ').' + freshness + anchor + validation + ' This is not a guaranteed price.',
    source: 'cotton-model', observationDate: prediction.latest_price_date, targetDate: prediction.target_date };
}

export function answerPrice(question, profileDistrict, history = [], asOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())) {
  const { records, districts } = marketRuntime(asOf);
  const mr = isMarathi(question);
  const previous = [...history].reverse().find(message => message.role === 'user')?.text || '';
  const followUp = forecastWords.test(previous) && !forecastWords.test(question) && !/\b(today|rate|price)\b|आज|भाव|किंमत|दर/i.test(question);
  const query = followUp ? previous + ' ' + question : question;
  const wantsForecast = forecastWords.test(query);
  if (!isPriceQuestion(query) && !wantsForecast && !districts.some(name => [name, ...(aliases[name] || [])].some(alias => contains(query, alias)))) {
    return { text: mr ? 'किंमत माहितीमध्ये फक्त कापसाचे बाजारभाव व अंदाज उपलब्ध आहेत. शेतीविषयक इतर प्रश्नांसाठी “इतर माहिती” निवडा.' : 'Price information covers cotton market rates and forecasts only. Select Other information for farming advice.', source: 'cotton-model' };
  }
  if (/\b(soybean|onion|wheat|tur|maize)\b|सोयाबीन|कांदा|गहू|तूर|मका/i.test(question)) {
    return { text: mr ? 'या मॉडेलमध्ये फक्त कापसाचे पडताळलेले बाजारभाव आहेत. त्या पिकाचा दर उपलब्ध नाही.' : 'This model has verified cotton observations only. It cannot give a rate for that crop.', source: 'cotton-model' };
  }
  const fullMarket = records.find(row => contains(query, row.market));
  const marketDistricts = fullMarket ? [fullMarket.district] : [...new Set(records.filter(row => marketMentioned(query, row.market, row.district)).map(row => row.district))];
  const district = districts.find(name => [name, ...(aliases[name] || [])].some(alias => contains(query, alias)))
    || (marketDistricts.length === 1 ? marketDistricts[0] : null)
    || districts.find(name => normalize(name) === normalize(profileDistrict));
  if (!district) {
    return { text: mr ? 'कापसाचा भाव कोणत्या जिल्ह्यासाठी हवा? जिल्ह्याचे नाव लिहा.' : 'Which district do you mean for cotton prices? Please name a district.', source: 'cotton-model' };
  }
  if (wantsForecast) return forecastAnswer(query, district, records, mr, asOf);
  const districtRows = records.filter(row => row.district === district);
  const namedMarket = findNamedMarket(query, districtRows);
  const rows = namedMarket ? districtRows.filter(row => row.market === namedMarket.market) : districtRows;
  const latestBySeries = new Map();
  for (const row of rows) {
    const key = row.market + '|' + row.variety;
    if (!latestBySeries.has(key) || row.date > latestBySeries.get(key).date) latestBySeries.set(key, row);
  }
  const latest = [...latestBySeries.values()].sort((a, b) => b.date.localeCompare(a.date) || b.modal_price - a.modal_price).slice(0, 3);
  if (!latest.length) return { text: mr ? 'या जिल्ह्याचा पडताळलेला भाव उपलब्ध नाही.' : 'No verified observation is available for this district.', source: 'cotton-model' };
  const latestDate = latest[0].date;
  const examples = latest.map(row => row.market + ' (' + row.variety + ', ' + row.date + '): ' + money(row.modal_price)
    + ' [' + (row.source === 'official' ? 'AGMARKNET official' : row.source === 'recent' ? 'AGMARKNET report' : 'verified archive') + ']').join('\n');
  return { text: mr
    ? district + ' जिल्ह्यातील शेवटचे पडताळलेले कापूस भाव:\n' + examples + '\nप्रति क्विंटल. हे आजचे थेट दर नाहीत.'
    : 'Latest verified cotton observations in ' + district + ':\n' + examples + '\nPer quintal. These are historical observations, not live rates.', source: 'cotton-model', observationDate: latestDate };
}
