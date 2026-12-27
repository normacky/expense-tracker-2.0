/**
 * THE DAY'S RATE, FOR A SCREEN
 *
 * A screen calls `useDayRate('JPY', '2026-12-24', 0, true)` and gets the
 * rate once it has arrived. Until then, and whenever there is no internet,
 * it gets null and carries on without one.
 *
 * `wanted` lets the screen switch the lookup off, for example when you have
 * already typed the S$ cost yourself.
 */

import { useEffect, useState } from 'react';

import { lookUpRate, type DayRate } from './rates';

export interface DayRateState {
  /** The rate, once found. */
  found: DayRate | null;
  /** True when the lookup was tried and gave nothing: no internet, or no rate for that currency. */
  failed: boolean;
}

export function useDayRate(code: string | null, date: string, decimals: 0 | 2, wanted: boolean): DayRateState {
  // The answer is kept with the question it belongs to. An answer to an
  // earlier question (another currency, another day) is never shown.
  const [answer, setAnswer] = useState<{ asked: string; found: DayRate | null } | null>(null);
  const asking = code && wanted ? `${code}|${date}` : null;

  useEffect(() => {
    if (!code || !asking) return;
    let dropped = false;
    lookUpRate(code, date, decimals).then((found) => {
      if (!dropped) setAnswer({ asked: asking, found });
    });
    return () => {
      dropped = true;
    };
  }, [code, date, decimals, asking]);

  const mine = answer && answer.asked === asking ? answer : null;
  return { found: mine?.found ?? null, failed: mine !== null && mine.found === null };
}
