/**
 * The exchange rate lookup. No test here goes online: a stand-in plays the
 * part of the service.
 *
 * @jest-environment node
 */
import { convertToHome } from '../../engine/currency';
import { forgetLookedUpRates, lookUpRate, rateRequestUrl, readRateAnswer, type Fetcher } from '../rates';

beforeEach(forgetLookedUpRates);

describe('rateRequestUrl: what is sent', () => {
  it('holds the two currency codes and the date, and nothing else', () => {
    expect(rateRequestUrl('JPY', '2026-12-24')).toBe(
      'https://api.frankfurter.dev/v2/rates?base=SGD&quotes=JPY&date=2026-12-24'
    );
  });

  it('refuses anything that is not a three-letter code and a real day', () => {
    expect(rateRequestUrl('jpy', '2026-12-24')).toBeNull();
    expect(rateRequestUrl('JPY&x=1', '2026-12-24')).toBeNull();
    expect(rateRequestUrl('JP', '2026-12-24')).toBeNull();
    expect(rateRequestUrl('JPY', '2026-02-30')).toBeNull();
    expect(rateRequestUrl('JPY', '24/12/2026')).toBeNull();
    expect(rateRequestUrl('JPY', '2026-12-24&amount=3200')).toBeNull();
    // The home currency needs no rate.
    expect(rateRequestUrl('SGD', '2026-12-24')).toBeNull();
  });
});

describe('readRateAnswer: what comes back is checked', () => {
  const answer = (over: Record<string, unknown> = {}) => [{ date: '2026-12-24', base: 'SGD', quote: 'JPY', rate: 112.43, ...over }];

  it('reads a good answer into whole numbers, and S$ comes out to the cent', () => {
    const read = readRateAnswer(answer(), 'JPY', '2026-12-24', 0);
    expect(read?.date).toBe('2026-12-24');
    // 3,200 yen at S$1 = 112.43 yen is S$28.46.
    expect(convertToHome(3200, read?.rate ?? null)).toBe(2846);
  });

  it('works for a currency with cents, and for a rate below one', () => {
    const read = readRateAnswer([{ date: '2026-12-24', base: 'SGD', quote: 'GBP', rate: 0.58123 }], 'GBP', '2026-12-24', 2);
    // GBP 10.00 at S$1 = GBP 0.58123 is S$17.20.
    expect(convertToHome(1000, read?.rate ?? null)).toBe(1720);
  });

  it('works for a rate in the thousands', () => {
    const read = readRateAnswer([{ date: '2026-12-24', base: 'SGD', quote: 'VND', rate: 19650 }], 'VND', '2026-12-24', 0);
    // 500,000 dong at S$1 = 19,650 dong is S$25.45.
    expect(convertToHome(500000, read?.rate ?? null)).toBe(2545);
  });

  it('accepts the last working day when the day asked for is a weekend', () => {
    // Sunday 27 Dec is asked for. Thursday 24 Dec comes back.
    expect(readRateAnswer(answer(), 'JPY', '2026-12-27', 0)?.date).toBe('2026-12-24');
  });

  it('picks the right line out of several', () => {
    const several = [
      { date: '2026-12-24', base: 'SGD', quote: 'USD', rate: 0.74 },
      { date: '2026-12-24', base: 'SGD', quote: 'JPY', rate: 112.43 },
    ];
    expect(convertToHome(3200, readRateAnswer(several, 'JPY', '2026-12-24', 0)?.rate ?? null)).toBe(2846);
  });

  it('refuses a rate for another currency, or measured from another currency', () => {
    expect(readRateAnswer(answer({ quote: 'USD' }), 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer(answer({ base: 'EUR' }), 'JPY', '2026-12-24', 0)).toBeNull();
  });

  it('refuses a rate dated after the day asked for, or one that is stale', () => {
    expect(readRateAnswer(answer({ date: '2026-12-28' }), 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer(answer({ date: '2026-12-01' }), 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer(answer({ date: 'yesterday' }), 'JPY', '2026-12-24', 0)).toBeNull();
  });

  it('refuses a rate that is not a plain number above zero', () => {
    for (const rate of [0, -112.43, '112.43', null, Number.NaN, Number.POSITIVE_INFINITY, 0.0000001, 12345678]) {
      expect(readRateAnswer(answer({ rate }), 'JPY', '2026-12-24', 0)).toBeNull();
    }
  });

  it('refuses anything that is not a list of rates', () => {
    expect(readRateAnswer(null, 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer({ status: 422, message: 'invalid currency: ABC' }, 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer('112.43', 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer([], 'JPY', '2026-12-24', 0)).toBeNull();
    expect(readRateAnswer([null, 5, 'x'], 'JPY', '2026-12-24', 0)).toBeNull();
  });
});

describe('lookUpRate: asking, and never getting in the way', () => {
  const good = [{ date: '2026-12-24', base: 'SGD', quote: 'JPY', rate: 112.43 }];
  const service = (body: unknown, ok = true) => {
    const asked: string[] = [];
    const fetcher: Fetcher = async (url) => {
      asked.push(url);
      return { ok, json: async () => body };
    };
    return { asked, fetcher };
  };

  it('asks once for a day, then remembers the answer', async () => {
    const { asked, fetcher } = service(good);
    expect((await lookUpRate('JPY', '2026-12-24', 0, fetcher))?.date).toBe('2026-12-24');
    expect((await lookUpRate('JPY', '2026-12-24', 0, fetcher))?.date).toBe('2026-12-24');
    expect(asked).toEqual(['https://api.frankfurter.dev/v2/rates?base=SGD&quotes=JPY&date=2026-12-24']);
  });

  it('gives nothing, quietly, when there is no internet', async () => {
    const offline: Fetcher = async () => {
      throw new TypeError('Network request failed');
    };
    await expect(lookUpRate('JPY', '2026-12-24', 0, offline)).resolves.toBeNull();
  });

  it('gives nothing when the service answers with an error, and tries again next time', async () => {
    const broken = service({ status: 500 }, false);
    expect(await lookUpRate('JPY', '2026-12-24', 0, broken.fetcher)).toBeNull();
    const back = service(good);
    expect(await lookUpRate('JPY', '2026-12-24', 0, back.fetcher)).not.toBeNull();
    expect(back.asked).toHaveLength(1);
  });

  it('gives nothing when the answer is not valid JSON', async () => {
    const garbled: Fetcher = async () => ({
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });
    await expect(lookUpRate('JPY', '2026-12-24', 0, garbled)).resolves.toBeNull();
  });

  it('does not go online at all for a code or a date it would not send', async () => {
    const { asked, fetcher } = service(good);
    expect(await lookUpRate('JPY&x=1', '2026-12-24', 0, fetcher)).toBeNull();
    expect(await lookUpRate('JPY', 'not-a-date', 0, fetcher)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('stops waiting when the service is too slow', async () => {
    jest.useFakeTimers();
    const slow: Fetcher = (_url, { signal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))));
    const waiting = lookUpRate('JPY', '2026-12-24', 0, slow);
    jest.advanceTimersByTime(8001);
    await expect(waiting).resolves.toBeNull();
    jest.useRealTimers();
  });
});
