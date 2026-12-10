import { latestCottonPrices, predictCotton, type CottonMarketPrice } from './cottonForecast';

export interface PriceAnswer { text: string; district: string | null; language: 'mr' | 'en' }

const districtNames: Record<string, string[]> = {
  Akola: ['अकोला'], Amravati: ['अमरावती'], Beed: ['बीड'], Buldhana: ['बुलढाणा'],
  Jalgaon: ['जळगाव'], Jalna: ['जालना'], Nagpur: ['नागपूर'], Nashik: ['नाशिक'],
  Yavatmal: ['यवतमाळ'], Wardha: ['वर्धा'], Washim: ['वाशिम'],
  Nanded: ['नांदेड'], Hingoli: ['हिंगोली'], Parbhani: ['परभणी'],
  Aurangabad: ['औरंगाबाद', 'छत्रपती संभाजीनगर'], Pune: ['पुणे'],
};

function normalize(value: string): string {
  return value.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function hasPhrase(text: string, phrase: string): boolean {
  return ` ${text} `.includes(` ${normalize(phrase)} `);
}

function findDistrict(question: string, prices: CottonMarketPrice[]): string | null {
  const districts = [...new Set(prices.map((p) => p.district))];
  return districts.find((district) =>
    [district, ...(districtNames[district] ?? [])].some((name) => hasPhrase(question, name))) ?? null;
}

function dateLabel(date: string, language: 'mr' | 'en'): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString(language === 'mr' ? 'mr-IN' : 'en-IN',
    { day: 'numeric', month: 'short', year: 'numeric' });
}

function money(value: number): string { return `₹${Math.round(value).toLocaleString('en-IN')}`; }

export async function answerPriceQuestion(
  question: string, contextDistrict: string | null, profileDistrict: string | null, _preferredLanguage: string,
): Promise<PriceAnswer> {
  const language = /[\u0900-\u097F]/.test(question) ? 'mr' : 'en';
  const q = normalize(question);
  const mr = language === 'mr';
  const prices = await latestCottonPrices();
  const district = findDistrict(q, prices) || contextDistrict
    || prices.find((p) => normalize(p.district) === normalize(profileDistrict ?? ''))?.district || null;

  if (/soybean|सोयाबीन|onion|कांदा|wheat|गहू/.test(q)) {
    return { district, language, text: mr
      ? 'सध्या माझ्याकडे फक्त कापसाचे पडताळलेले बाजार भाव आहेत. या पिकाचा भाव सांगण्यासाठी डेटा उपलब्ध नाही.'
      : 'I have verified market observations for cotton only. I cannot give a price for that crop yet.' };
  }
  if (!district) {
    const available = [...new Set(prices.map((p) => p.district))].sort().slice(0, 12).join(', ');
    return { district: null, language, text: mr
      ? `कापसाचा भाव कोणत्या जिल्ह्यासाठी हवा? उपलब्ध जिल्हे: ${available}.`
      : `Which district do you mean for cotton? Available districts include ${available}.` };
  }

  const districtPrices = prices.filter((p) => p.district === district);
  const namedMarket = districtPrices.find((p) => hasPhrase(q, p.market) ||
    normalize(p.market).split(' ').filter((part) => part.length > 4 && part !== normalize(district) &&
      !['market', 'agro', 'produce', 'private', 'limited', 'apmc'].includes(part)).some((part) => hasPhrase(q, part)));
  const matches = namedMarket ? districtPrices.filter((p) => p.market === namedMarket.market) : districtPrices;
  const latestDate = matches.reduce((latest, p) => p.latestDate > latest ? p.latestDate : latest, '');
  const latest = matches.filter((p) => p.latestDate === latestDate).sort((a, b) => b.modalPrice - a.modalPrice);
  if (!latest.length) return { district, language, text: mr ? 'या जिल्ह्याचा भाव उपलब्ध नाही.' : 'No price observation is available for this district.' };

  const asksForecast = /forecast|predict|prediction|future|next|आंदाज|भविष्यात|पुढील/.test(q);
  if (asksForecast) {
    const days = /(?:\b30\b|३०|month|महिना)/.test(q) ? 30
      : /(?:\b1\b|१|tomorrow|उद्या)/.test(q) ? 1 : 7;
    try {
      const prediction = (await predictCotton(latest[0])).find((p) => p.horizon_days === days);
      if (prediction) return { district, language, text: mr
        ? `${district} मधील ${latest[0].market} येथे ${days} दिवसांचा कापूस अंदाज ${money(prediction.predicted_price)} प्रति क्विंटल आहे. संभाव्य मर्यादा ${money(prediction.range_80_low)} ते ${money(prediction.range_80_high)}. शेवटचा पडताळलेला भाव ${dateLabel(prediction.latest_price_date, language)} रोजीचा आहे; हा हमीभाव नाही.`
        : `The ${days}-day cotton estimate for ${latest[0].market}, ${district} is ${money(prediction.predicted_price)} per quintal. The typical range is ${money(prediction.range_80_low)}–${money(prediction.range_80_high)}. Latest verified input: ${dateLabel(prediction.latest_price_date, language)}. This is not a guaranteed selling price.` };
    } catch { /* Old observations must not be presented as a current forecast. */ }
    return { district, language, text: mr
      ? `${district} साठी विश्वासार्ह सध्याचा अंदाज देता येत नाही. शेवटचा पडताळलेला डेटा ${dateLabel(latestDate, language)} रोजीचा आहे.`
      : `I cannot give a reliable current forecast for ${district}. The latest verified observation is from ${dateLabel(latestDate, language)}.` };
  }

  const examples = latest.slice(0, 3).map((p) => `${p.market} (${p.variety}): ${money(p.modalPrice)}`).join('\n');
  return { district, language, text: mr
    ? `${district} मधील कापसाचा शेवटचा पडताळलेला बाजार भाव (${dateLabel(latestDate, language)}):\n${examples}\nप्रति क्विंटल. हा आजचा थेट भाव नाही.`
    : `Latest verified cotton observations in ${district} (${dateLabel(latestDate, language)}):\n${examples}\nPer quintal. These are historical observations, not live prices.` };
}
