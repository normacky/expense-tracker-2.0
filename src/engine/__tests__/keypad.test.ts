import { pressKey, type PadKey } from '../keypad';
import { parseCents } from '../money';

const type = (keys: string) =>
  keys.split('').reduce((text, key) => pressKey(text, (key === '<' ? 'back' : key) as PadKey), '');

describe('pressKey', () => {
  it('builds ordinary amounts', () => {
    expect(type('12.50')).toBe('12.50');
    expect(type('7')).toBe('7');
  });

  it('starts a bare dot with a zero', () => {
    expect(type('.5')).toBe('0.5');
  });

  it('allows one dot and two cents digits only', () => {
    expect(type('1.2.3')).toBe('1.23');
    expect(type('1.234')).toBe('1.23');
  });

  it('does not pile up leading zeros', () => {
    expect(type('005')).toBe('5');
    expect(type('0.05')).toBe('0.05');
  });

  it('stops at nine dollar digits', () => {
    expect(type('1234567890')).toBe('123456789');
  });

  it('backspace removes one character and is safe on empty text', () => {
    expect(type('12.5<')).toBe('12.');
    expect(type('12.5<<')).toBe('12');
    expect(type('<')).toBe('');
  });

  it('always leaves text the money reader understands', () => {
    for (const keys of ['12.50', '.5', '1.', '999999999.99', '0', '10<']) {
      const text = type(keys);
      expect(text === '' || parseCents(text) !== null).toBe(true);
    }
  });
});
