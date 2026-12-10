import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPriceQuestion } from './priceAgent';
import { latestCottonPrices, predictCotton } from './cottonForecast';

vi.mock('./cottonForecast', () => ({
  latestCottonPrices: vi.fn(),
  predictCotton: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(latestCottonPrices).mockResolvedValue([
    { district: 'Akola', market: 'APMC Akola', variety: 'Desi', latestDate: '2026-10-02', observations: 50, modalPrice: 7200 },
    { district: 'Akola', market: 'APMC Balapur', variety: 'LRA', latestDate: '2026-10-02', observations: 30, modalPrice: 7500 },
  ]);
  vi.mocked(predictCotton).mockRejectedValue(new Error('Too old'));
});

describe('Price Agent grounded replies', () => {
  it('responds in Marathi with the observation date and district prices', async () => {
    const answer = await answerPriceQuestion('अकोला कापसाचा भाव', null, null, 'en');
    expect(answer.language).toBe('mr');
    expect(answer.text).toContain('₹7,500');
    expect(answer.text).toContain('₹7,200');
    expect(answer.text).toContain('२०२६');
  });

  it('does not invent a forecast when the model rejects stale data', async () => {
    const answer = await answerPriceQuestion('7 day forecast Akola', null, null, 'en');
    expect(answer.text).toContain('cannot give a reliable current forecast');
    expect(answer.text).toContain('2026');
  });

  it('does not give cotton prices for another crop', async () => {
    const answer = await answerPriceQuestion('Soybean price in Akola', null, null, 'en');
    expect(answer.text).toContain('cotton only');
    expect(predictCotton).not.toHaveBeenCalled();
  });
});
