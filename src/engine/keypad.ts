/**
 * THE NUMBER PAD'S TYPING RULES
 *
 * The app's own number pad builds an amount as text, one key at a time.
 * This function decides what the text becomes after each key, so that the
 * text is always something `parseCents` can read.
 */

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | 'back';

/**
 * `current` is what has been typed so far ("" means nothing yet). Returns the new text.
 *
 * `decimals` is how many digits the currency has after the dot. It is 2 for
 * S$ and most others. It is 0 for yen, won and dong, which have no cents, so
 * the dot key does nothing for them.
 */
export function pressKey(current: string, key: PadKey, decimals: 0 | 2 = 2): string {
  if (key === 'back') return current.slice(0, -1);

  if (key === '.') {
    if (decimals === 0) return current; // this currency has no cents
    if (current.includes('.')) return current; // one dot only
    return current === '' ? '0.' : `${current}.`;
  }

  const [dollars, cents] = current.split('.');
  if (cents !== undefined) {
    return cents.length >= 2 ? current : current + key; // two cents digits at most
  }
  if (dollars === '0') return key; // "0" then "5" is "5", not "05"
  // The app's upper limit. A currency with no cents gets the two spare digits.
  if (dollars.length >= (decimals === 0 ? 11 : 9)) return current;
  return current + key;
}
