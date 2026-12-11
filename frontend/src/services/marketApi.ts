import { api } from './api';

export interface CottonMarketSeries {
  district: string;
  market: string;
  variety: string;
  latestDate: string;
  observations: number;
  latestPrice: number;
  source: 'archive' | 'recent' | 'official';
}

export interface CottonMarketPrediction {
  horizon_days: number;
  target_date: string;
  predicted_price: number;
  range_80_low: number;
  range_80_high: number;
  latest_price: number;
  latest_price_date: string;
  data_age_days: number;
  input_status: 'current' | 'stale_fallback';
  confidence: 'normal' | 'reduced' | 'low';
  validation_mape: number | null;
  anchor_only: boolean;
  warning: string | null;
  market_pattern?: { sample_count: number; median_change_pct: number } | null;
}

export async function loadMarketCatalog() {
  return api<{ series: CottonMarketSeries[]; trainedThrough: string }>('/market/prices');
}

export async function loadMarketForecast(selection: Pick<CottonMarketSeries, 'district' | 'market' | 'variety'>) {
  const query = new URLSearchParams({ district: selection.district, market: selection.market, variety: selection.variety });
  return api<{ predictions: CottonMarketPrediction[]; trainedThrough: string }>(`/market/forecast?${query}`);
}
