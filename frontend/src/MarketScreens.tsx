import { useEffect, useMemo, useState } from 'react';
import type { CottonMarketPrediction, CottonMarketSeries } from './services/marketApi';
import { loadMarketCatalog, loadMarketForecast } from './services/marketApi';
import type { SummaryData } from './ReferenceScreens';
import './market-screens.css';

type NavProps = { me: SummaryData | null; onCrops: () => void; onMarket: () => void; onAdvisor: () => void; onAccount: () => void };
type MarketProps = NavProps & { onForecast: (series: CottonMarketSeries) => void };
type ForecastProps = NavProps & { initialSeries: CottonMarketSeries | null };
const SELECTION_KEY = 'shetkarihit.cotton-series';
const PAGE_SIZE = 12;
const seriesKey = (item: Pick<CottonMarketSeries, 'district' | 'market' | 'variety'>) => `${item.district}|${item.market}|${item.variety}`;
const dateLabel = (value: string, marathi: boolean) => new Intl.DateTimeFormat(marathi ? 'mr-IN' : 'en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${value}T00:00:00Z`));
const money = (value: number, marathi: boolean) => `₹${Math.round(value).toLocaleString(marathi ? 'mr-IN' : 'en-IN')}`;

function BrandHeader({ me, onAccount }: Pick<NavProps, 'me' | 'onAccount'>) {
  const name = me?.profile?.full_name || me?.profile?.first_name || 'शेतकरी';
  return <header className="summary-app-header market-brand-header"><div className="summary-brand"><span className="summary-brand-icon"><span className="material-symbols-outlined" aria-hidden="true">agriculture</span></span><div><strong>शेतकरी हित</strong><small>महाराष्ट्र डिजिटल कृषी सेवा</small></div></div><button type="button" className="summary-profile-button" onClick={onAccount} aria-label="माझे खाते पाहा">{name.trim().slice(0, 1)}</button></header>;
}

function BottomNav({ onCrops, onMarket, onAdvisor, onAccount, active }: Omit<NavProps, 'me'> & { active: 'market' | 'forecast' }) {
  return <nav className="summary-bottom-nav" aria-label="मुख्य नेव्हिगेशन"><div className="summary-nav-status"><span className="material-symbols-outlined" aria-hidden="true">verified</span> शेतकरी हित डिजिटल कृषी सेवा</div><div className="summary-nav-items"><button onClick={onCrops}><span className="material-symbols-outlined">potted_plant</span><small>पिके</small></button><button className={active === 'market' || active === 'forecast' ? 'active' : ''} aria-current="page" onClick={onMarket}><span className="material-symbols-outlined">monitoring</span><small>बाजार भाव</small></button><button onClick={onAdvisor}><span className="material-symbols-outlined">support_agent</span><small>सल्लागार</small></button><button onClick={onAccount}><span className="material-symbols-outlined">badge</span><small>माझे खाते</small></button></div></nav>;
}

export function MarketBhavScreen({ me, onCrops, onMarket, onAdvisor, onAccount, onForecast }: MarketProps) {
  const marathi = me?.profile?.preferred_language !== 'en';
  const [rows, setRows] = useState<CottonMarketSeries[]>([]);
  const [district, setDistrict] = useState(me?.profile?.district || '');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadMarketCatalog().then(({ series }) => { if (active) setRows(series); })
      .catch(() => { if (active) setError(marathi ? 'बाजारभाव डेटा उघडता आला नाही.' : 'Market price data could not be loaded.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [marathi]);

  const districts = useMemo(() => [...new Set(rows.map((row) => row.district))].sort(), [rows]);
  const filtered = useMemo(() => rows.filter((row) => (!district || row.district === district)
    && `${row.market} ${row.variety} ${row.district}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())), [rows, district, query]);
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return <section className="market-screen">
    <BrandHeader me={me} onAccount={onAccount} />
    <div className="market-page-content">
      <header className="market-page-title"><div><span className="market-eyebrow">{marathi ? 'कापूस बाजार' : 'COTTON MARKETS'}</span><h1>{marathi ? 'बाजार भाव' : 'Market prices'}</h1><p>{marathi ? 'बाजार, जात आणि जिल्ह्यानुसार पडताळलेले दर पहा.' : 'Browse observed prices by market, variety and district.'}</p></div><span className="market-title-icon material-symbols-outlined" aria-hidden="true">monitoring</span></header>
      <section className="market-filter-card"><label><span>{marathi ? 'जिल्हा' : 'District'}</span><select value={district} onChange={(event) => { setDistrict(event.target.value); setPage(0); }}><option value="">{marathi ? 'सर्व जिल्हे' : 'All districts'}</option>{districts.map((name) => <option key={name}>{name}</option>)}</select></label><label><span>{marathi ? 'बाजार किंवा जात शोधा' : 'Search market or variety'}</span><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder={marathi ? 'उदा. अकोला, H-4' : 'e.g. Akola, H-4'} /></label></section>
      <p className="market-data-note"><span className="material-symbols-outlined" aria-hidden="true">info</span>{marathi ? 'दर उपलब्ध पडताळलेल्या नोंदींवर आधारित आहेत; हा थेट लाईव्ह भाव नाही.' : 'Prices come from the available verified dataset; they are not live quotes.'}</p>
      {error && <div className="market-error" role="alert">{error}<button onClick={() => { setError(''); setLoading(true); loadMarketCatalog().then(({ series }) => setRows(series)).catch(() => setError(marathi ? 'पुन्हा प्रयत्न करा.' : 'Please try again.')).finally(() => setLoading(false)); }}>{marathi ? 'पुन्हा प्रयत्न करा' : 'Retry'}</button></div>}
      {loading && <div className="market-loading" role="status">{marathi ? 'बाजारभाव लोड होत आहेत…' : 'Loading market prices…'}</div>}
      {!loading && !error && visible.length === 0 && <div className="market-empty">{marathi ? 'या शोधासाठी बाजारभाव उपलब्ध नाहीत.' : 'No market prices match this search.'}</div>}
      {visible.length > 0 && <section className="market-list-card"><div className="market-list-head"><strong>{marathi ? 'बाजार व भाव' : 'Market and price'}</strong><span>{filtered.length.toLocaleString(marathi ? 'mr-IN' : 'en-IN')} {marathi ? 'नोंदी' : 'markets'}</span></div>{visible.map((row) => <article className="market-row" key={seriesKey(row)}><div className="market-row-main"><span className="market-row-icon material-symbols-outlined" aria-hidden="true">agriculture</span><div className="market-row-place"><strong>{row.market}</strong><small>{row.district} · {row.variety}</small></div><div className="market-row-price"><strong>{money(row.latestPrice, marathi)}</strong><small>{marathi ? 'प्रति क्विंटल' : 'per quintal'}</small></div></div><div className="market-row-detail"><span>{marathi ? 'शेवटची नोंद' : 'Last observed'}: {dateLabel(row.latestDate, marathi)}</span><button onClick={() => { localStorage.setItem(SELECTION_KEY, JSON.stringify(row)); onForecast(row); }}>{marathi ? 'अंदाज पहा' : 'View forecast'}<span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button></div></article>)}<div className="market-pagination"><button disabled={page === 0} onClick={() => setPage((value) => value - 1)}>{marathi ? 'मागे' : 'Previous'}</button><span>{page * PAGE_SIZE + 1}–{page * PAGE_SIZE + visible.length} / {filtered.length}</span><button disabled={(page + 1) * PAGE_SIZE >= filtered.length} onClick={() => setPage((value) => value + 1)}>{marathi ? 'पुढे' : 'Next'}</button></div></section>}
      <button className="market-forecast-cta" onClick={() => { const target = visible[0] || rows[0]; if (target) onForecast(target); }} disabled={!rows.length}><span className="material-symbols-outlined">query_stats</span><span><strong>{marathi ? 'कापूस भावाचा अंदाज' : 'Cotton price forecast'}</strong><small>{marathi ? 'बाजारनिहाय पुढील ७ दिवसांचा अंदाज पहा' : 'View the next 7 day estimate for a market'}</small></span><span className="material-symbols-outlined">arrow_forward</span></button>
    </div>
    <BottomNav onCrops={onCrops} onMarket={onMarket} onAdvisor={onAdvisor} onAccount={onAccount} active="market" />
  </section>;
}

export function CottonForecastScreen({ me, initialSeries, onCrops, onMarket, onAdvisor, onAccount }: ForecastProps) {
  const marathi = me?.profile?.preferred_language !== 'en';
  const [series, setSeries] = useState<CottonMarketSeries[]>([]);
  const [selection, setSelection] = useState<CottonMarketSeries | null>(initialSeries);
  const [predictions, setPredictions] = useState<CottonMarketPrediction[]>([]);
  const [activeHorizon, setActiveHorizon] = useState(7);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    loadMarketCatalog().then(({ series: data }) => {
      if (!active) return;
      const available = data.filter((item) => item.observations > 1);
      setSeries(available);
      const initialKey = initialSeries ? seriesKey(initialSeries) : '';
      const stored = (() => { try { return JSON.parse(localStorage.getItem(SELECTION_KEY) || 'null') as CottonMarketSeries | null; } catch { return null; } })();
      const preferredKey = initialKey || (stored ? seriesKey(stored) : '');
      const chosen = available.find((item) => seriesKey(item) === preferredKey)
        || available.find((item) => item.district.toLowerCase() === me?.profile?.district?.toLowerCase())
        || available[0] || null;
      setSelection(chosen);
      setLoading(false);
    }).catch(() => { if (active) { setError(marathi ? 'अंदाजासाठीचा डेटा लोड करता आला नाही.' : 'Forecast data could not be loaded.'); setLoading(false); } });
    return () => { active = false; };
  }, [initialSeries, me?.profile?.district, marathi]);

  useEffect(() => {
    if (!selection) return;
    let active = true;
    setLoading(true); setError(''); setPredictions([]);
    localStorage.setItem(SELECTION_KEY, JSON.stringify(selection));
    loadMarketForecast(selection).then(({ predictions: data }) => { if (active) setPredictions(data); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : (marathi ? 'अंदाज तयार करता आला नाही.' : 'Forecast could not be calculated.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selection, marathi]);

  const districts = useMemo(() => [...new Set(series.map((item) => item.district))].sort(), [series]);
  const marketSeries = useMemo(() => series.filter((item) => item.district === selection?.district), [series, selection]);
  const active = predictions.find((item) => item.horizon_days === activeHorizon) || predictions[0];
  const locale = marathi ? 'mr-IN' : 'en-IN';
  function choose(item: CottonMarketSeries | undefined) { if (item) { setSelection(item); setActiveHorizon(7); } }

  return <section className="market-screen">
    <BrandHeader me={me} onAccount={onAccount} />
    <div className="market-page-content forecast-content">
      <header className="market-page-title"><div><span className="market-eyebrow">{marathi ? 'कापूस बाजार' : 'COTTON MARKETS'}</span><h1>{marathi ? 'भावाचा अंदाज' : 'Price forecast'}</h1><p>{marathi ? 'बाजाराच्या ऐतिहासिक नोंदींवर आधारित अंदाज आणि संभाव्य मर्यादा.' : 'Market specific estimate based on historical observations and an uncertainty range.'}</p></div><span className="market-title-icon material-symbols-outlined" aria-hidden="true">query_stats</span></header>
      <section className="market-filter-card"><label><span>{marathi ? 'जिल्हा' : 'District'}</span><select value={selection?.district || ''} onChange={(event) => choose(series.find((item) => item.district === event.target.value))}><option value="" disabled>{marathi ? 'जिल्हा निवडा' : 'Select district'}</option>{districts.map((name) => <option key={name}>{name}</option>)}</select></label><label><span>{marathi ? 'बाजार आणि जात' : 'Market and variety'}</span><select value={selection ? seriesKey(selection) : ''} onChange={(event) => choose(marketSeries.find((item) => seriesKey(item) === event.target.value))}>{marketSeries.map((item) => <option key={seriesKey(item)} value={seriesKey(item)}>{item.market} · {item.variety}</option>)}</select></label></section>
      {selection && <p className="market-data-note"><span className="material-symbols-outlined" aria-hidden="true">event</span>{marathi ? 'शेवटची पडताळलेली नोंद' : 'Latest available observation'}: {dateLabel(selection.latestDate, marathi)} · {selection.observations.toLocaleString(locale)} {marathi ? 'ऐतिहासिक नोंदी' : 'historical observations'}</p>}
      {loading && <div className="market-loading" role="status">{marathi ? 'अंदाज तयार होत आहे…' : 'Preparing forecast…'}</div>}
      {!loading && error && <div className="market-error" role="alert"><strong>{marathi ? 'या निवडीसाठी अंदाज उपलब्ध नाही' : 'Forecast unavailable for this selection'}</strong><p>{error}</p></div>}
      {!loading && !error && active && <>
        <section className="market-forecast-card" aria-live="polite"><div className="market-forecast-heading"><div><small>{active.horizon_days} {marathi ? 'दिवसांचा अंदाज' : 'day estimate'}</small><h2>{money(active.predicted_price, marathi)} <span>{marathi ? '/ क्विंटल' : '/ quintal'}</span></h2></div><span className={`market-confidence market-confidence-${active.confidence}`}>{marathi ? ({ normal: 'सामान्य', reduced: 'कमी', low: 'मर्यादित' }[active.confidence]) : active.confidence}</span></div><div className="market-range"><span /><i /></div><div className="market-range-labels"><strong>{money(active.range_80_low, marathi)}</strong><span>{marathi ? 'ऐतिहासिक ८०% संभाव्य पट्टा' : 'Historical 80% estimate range'}</span><strong>{money(active.range_80_high, marathi)}</strong></div><div className="market-forecast-meta"><div><small>{marathi ? 'आधार भाव' : 'Latest price'}</small><strong>{money(active.latest_price, marathi)}</strong></div><div><small>{marathi ? 'अंदाजाची तारीख' : 'Target date'}</small><strong>{dateLabel(active.target_date, marathi)}</strong></div><div><small>{marathi ? 'नोंदीची तारीख' : 'Observed on'}</small><strong>{dateLabel(active.latest_price_date, marathi)}</strong></div>{active.validation_mape != null && <div><small>{marathi ? 'मॉडेल त्रुटी (MAPE)' : 'Validation error (MAPE)'}</small><strong>{active.validation_mape.toLocaleString(locale, { maximumFractionDigits: 1 })}%</strong></div>}</div></section>
        <div className="market-horizons" role="group" aria-label={marathi ? 'अंदाजाचा कालावधी' : 'Forecast horizon'}>{predictions.map((prediction) => <button key={prediction.horizon_days} className={activeHorizon === prediction.horizon_days ? 'active' : ''} onClick={() => setActiveHorizon(prediction.horizon_days)}><small>{prediction.horizon_days} {marathi ? 'दिवस' : prediction.horizon_days === 1 ? 'day' : 'days'}</small><strong>{money(prediction.predicted_price, marathi)}</strong></button>)}</div>
        {active.market_pattern && <section className="market-pattern-card"><strong>{marathi ? 'या बाजाराचा ऐतिहासिक कल' : 'Historical pattern for this market'}</strong><p>{marathi ? `${active.market_pattern.sample_count} तुलनात्मक नोंदींमध्ये मध्यम बदल ${active.market_pattern.median_change_pct.toFixed(1)}% होता.` : `Across ${active.market_pattern.sample_count} comparable periods, the median change was ${active.market_pattern.median_change_pct.toFixed(1)}%.`}</p></section>}
        <section className="market-method-card"><strong>{marathi ? 'हा अंदाज कसा वाचावा' : 'How to read this estimate'}</strong><p>{marathi ? 'हा निवडलेल्या बाजार आणि कापसाच्या जातीच्या ऐतिहासिक डेटावर प्रशिक्षित मॉडेलचा अंदाज आहे. प्रत्यक्ष भाव या पट्ट्याबाहेर जाऊ शकतो; हा हमीभाव नाही.' : 'This model estimate uses historical data for the selected market and cotton variety. Actual prices may fall outside the range; this is not a guaranteed price.'}</p>{active.warning && <p className="market-warning">{active.warning}</p>}</section>
      </>}
      {!loading && !error && !selection && <div className="market-empty">{marathi ? 'अंदाजासाठी पुरेसा बाजार डेटा उपलब्ध नाही.' : 'There is not enough market history for a forecast.'}</div>}
      <button className="market-forecast-cta" onClick={onMarket}><span className="material-symbols-outlined">monitoring</span><span><strong>{marathi ? 'बाजारभावांची यादी' : 'Market price directory'}</strong><small>{marathi ? 'इतर बाजार आणि जाती निवडा' : 'Choose another market or variety'}</small></span><span className="material-symbols-outlined">arrow_forward</span></button>
    </div>
    <BottomNav onCrops={onCrops} onMarket={onMarket} onAdvisor={onAdvisor} onAccount={onAccount} active="forecast" />
  </section>;
}
