/**
 * Reading an account's total out of a broker's report.
 *
 * Every report here is MADE UP. The names, the account number and all the
 * amounts are invented. Only the layout copies a real IBKR Activity
 * statement saved as CSV.
 */
import { exactNumber, readBrokerReport, readPeriod } from '../broker-report';
import { parseCsv } from '../csv';

/** A made-up daily statement. `change` swaps or drops lines to try other cases. */
function statement(change: (lines: string[]) => string[] = (lines) => lines): string[][] {
  const lines = [
    'Statement,Header,Field Name,Field Value',
    'Statement,Data,BrokerName,Interactive Brokers LLC',
    'Statement,Data,BrokerAddress,"1 Sample Plaza, Sampleton, ZZ 00000"',
    'Statement,Data,Title,Activity Statement',
    'Statement,Data,Period,"December 24, 2026"',
    'Statement,Data,WhenGenerated,"2026-12-25, 04:10:11 EST"',
    'Account Information,Header,Field Name,Field Value',
    'Account Information,Data,Name,Sample Person',
    'Account Information,Data,Account,U0000000',
    'Account Information,Data,Account Type,Individual',
    'Account Information,Data,Base Currency,USD',
    'Net Asset Value,Header,Asset Class,Prior Total,Current Long,Current Short,Current Total,Change',
    'Net Asset Value,Data,Cash ,1500.00,2000.12,0,2000.12,500.12',
    'Net Asset Value,Data,Stock,9000.00,10300.25,0,10300.25,1300.25',
    'Net Asset Value,Data,Dividend Accruals,45.00,45.30,0,45.30,0.30',
    'Net Asset Value,Data,Total,10545.00,12345.67,0,12345.67,1800.67',
    'Net Asset Value,Header,Time Weighted Rate of Return',
    'Net Asset Value,Data,1.234567890%',
    'Change in NAV,Header,Field Name,Field Value',
    'Change in NAV,Data,Starting Value,10545.00',
    'Change in NAV,Data,Mark-to-Market,1300.67',
    'Change in NAV,Data,Deposits & Withdrawals,500.00',
    'Change in NAV,Data,Ending Value,12345.67',
    'Open Positions,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity,Mult,Cost Price,Cost Basis,Close Price,Value,Unrealized P/L,Code',
    'Open Positions,Data,Summary,Stocks,USD,SMPL,50,1,180,9000,206.005,10300.25,1300.25,',
    'Open Positions,Total,,Stocks,USD,,,,,9000,,10300.25,1300.25,',
  ];
  return parseCsv(change(lines).join('\n'));
}
const swap = (start: string, line: string | null) => (lines: string[]) =>
  lines.flatMap((old) => (old.startsWith(start) ? (line === null ? [] : [line]) : [old]));

describe('readBrokerReport: a plain daily statement', () => {
  it('finds the day, the currency and the total', () => {
    expect(readBrokerReport(statement())).toEqual({
      broker: 'Interactive Brokers',
      date: '2026-12-24',
      from: null,
      currency: 'USD',
      totalHundredths: 1234567,
      totalUnits: 12346,
      partsAddUp: true,
      endingAgrees: true,
    });
  });

  it('takes the total from the Current Total column, not the prior day’s', () => {
    // 10545.00 is the day before. It must never be the answer.
    const report = readBrokerReport(statement());
    expect('problem' in report ? null : report.totalHundredths).not.toBe(1054500);
  });

  it('finds the column by its name, so an extra column does not shift it', () => {
    const wider = statement((lines) =>
      lines.map((line) =>
        line.startsWith('Net Asset Value,Header,Asset Class')
          ? 'Net Asset Value,Header,Asset Class,Note,Prior Total,Current Long,Current Short,Current Total,Change'
          : /^Net Asset Value,Data,(Cash |Stock|Dividend Accruals|Total),/.test(line)
            ? line.replace(/^(Net Asset Value,Data,[^,]+,)/, '$1x,')
            : line
      )
    );
    expect(readBrokerReport(wider)).toMatchObject({ totalHundredths: 1234567, partsAddUp: true });
  });

  it('reads a statement that covers several days as the value on its LAST day', () => {
    const month = statement(swap('Statement,Data,Period', 'Statement,Data,Period,"December 1, 2026 - December 24, 2026"'));
    expect(readBrokerReport(month)).toMatchObject({ date: '2026-12-24', from: '2026-12-01' });
  });

  it('reads an account kept in S$', () => {
    const sgd = statement(swap('Account Information,Data,Base Currency', 'Account Information,Data,Base Currency,SGD'));
    expect(readBrokerReport(sgd)).toMatchObject({ currency: 'SGD', totalHundredths: 1234567 });
  });

  it('rounds a total with more than two digits after the dot to the nearest cent', () => {
    const fine = statement((lines) =>
      lines.map((line) =>
        line
          .replace('Net Asset Value,Data,Total,10545.00,12345.67,0,12345.67,1800.67', 'Net Asset Value,Data,Total,10545.00,12345.675,0,12345.675,1800.675')
          .replace('Change in NAV,Data,Ending Value,12345.67', 'Change in NAV,Data,Ending Value,12345.675')
      )
    );
    // 12345.675 rounds up to 12345.68. The parts (12345.67) are within a cent each of it.
    expect(readBrokerReport(fine)).toMatchObject({ totalHundredths: 1234568, partsAddUp: true, endingAgrees: true });
  });

  it('does not name a broker the file does not name', () => {
    expect(readBrokerReport(statement(swap('Statement,Data,BrokerName', null)))).toMatchObject({ broker: null, totalHundredths: 1234567 });
  });
});

describe('readBrokerReport: what backs the total up', () => {
  it('says so when the report lists no parts and no ending value', () => {
    const bare = statement((lines) =>
      lines.filter((line) => !/^Net Asset Value,Data,(Cash |Stock|Dividend Accruals),/.test(line) && !line.startsWith('Change in NAV'))
    );
    expect(readBrokerReport(bare)).toMatchObject({ totalHundredths: 1234567, partsAddUp: null, endingAgrees: null });
  });

  it('turns the report down when its parts do not add up and nothing else confirms the total', () => {
    const off = statement((lines) =>
      swap('Net Asset Value,Data,Stock', 'Net Asset Value,Data,Stock,9000.00,10900.25,0,10900.25,1900.25')(lines).filter((line) => !line.startsWith('Change in NAV'))
    );
    expect(readBrokerReport(off)).toEqual({ problem: 'does-not-agree' });
  });

  it('keeps the total when the ending value agrees, but does not claim the parts add up when they do not', () => {
    // A layout this reader has not met could list an extra line among the parts.
    const extra = statement((lines) => lines.flatMap((line) => (line.startsWith('Net Asset Value,Data,Stock') ? [line, 'Net Asset Value,Data,Held Elsewhere,0,700.00,0,700.00,700.00'] : [line])));
    expect(readBrokerReport(extra)).toMatchObject({ totalHundredths: 1234567, partsAddUp: null, endingAgrees: true });
  });

  it('turns the report down when its ending value differs from its total', () => {
    const off = statement(swap('Change in NAV,Data,Ending Value', 'Change in NAV,Data,Ending Value,12845.67'));
    expect(readBrokerReport(off)).toEqual({ problem: 'does-not-agree' });
  });

  it('allows the parts to miss by a cent each, because the broker rounds each one', () => {
    // Three parts. They add up to 12345.65, two cents under the total.
    const near = statement(swap('Net Asset Value,Data,Stock', 'Net Asset Value,Data,Stock,9000.00,10300.23,0,10300.23,1300.23'));
    expect(readBrokerReport(near)).toMatchObject({ partsAddUp: true });
    // Four cents under is more than rounding can explain, so it is not claimed.
    const far = statement(swap('Net Asset Value,Data,Stock', 'Net Asset Value,Data,Stock,9000.00,10300.21,0,10300.21,1300.21'));
    expect(readBrokerReport(far)).toMatchObject({ partsAddUp: null, endingAgrees: true });
  });

  it('skips the parts check, without failing, when a part is not a plain number', () => {
    const odd = statement(swap('Net Asset Value,Data,Dividend Accruals', 'Net Asset Value,Data,Dividend Accruals,--,--,--,--,--'));
    expect(readBrokerReport(odd)).toMatchObject({ totalHundredths: 1234567, partsAddUp: null, endingAgrees: true });
  });
});

describe('readBrokerReport: files it turns down, each with its reason', () => {
  it('a file that is not a report', () => {
    expect(readBrokerReport(parseCsv('Date,Description,Amount\n24/12/2026,COFFEE,-4.50'))).toEqual({ problem: 'not-a-report' });
    expect(readBrokerReport([])).toEqual({ problem: 'not-a-report' });
  });

  it('a report with no total line', () => {
    expect(readBrokerReport(statement(swap('Net Asset Value,Data,Total', null)))).toEqual({ problem: 'no-total' });
    // A report with no Net Asset Value section at all.
    expect(readBrokerReport(statement((lines) => lines.filter((line) => !line.startsWith('Net Asset Value'))))).toEqual({ problem: 'no-total' });
  });

  it('a total that is not a number', () => {
    const blank = statement(swap('Net Asset Value,Data,Total', 'Net Asset Value,Data,Total,10545.00,--,--,--,--'));
    expect(readBrokerReport(blank)).toEqual({ problem: 'no-total' });
  });

  it('a report that does not say which day it is for', () => {
    expect(readBrokerReport(statement(swap('Statement,Data,Period', null)))).toEqual({ problem: 'no-date' });
    // A date in numbers with slashes can be read two ways, so it is not read at all.
    expect(readBrokerReport(statement(swap('Statement,Data,Period', 'Statement,Data,Period,03/04/2026')))).toEqual({ problem: 'no-date' });
  });

  it('a report that does not say its currency', () => {
    expect(readBrokerReport(statement(swap('Account Information,Data,Base Currency', null)))).toEqual({ problem: 'no-currency' });
    expect(readBrokerReport(statement(swap('Account Information,Data,Base Currency', 'Account Information,Data,Base Currency,Dollars')))).toEqual({ problem: 'no-currency' });
  });

  it('a file that holds two accounts', () => {
    const two = statement((lines) => [...lines, ...lines.map((line) => line.replace('12345.67', '500.00').replace('U0000000', 'U0000001'))]);
    expect(readBrokerReport(two)).toEqual({ problem: 'several-accounts' });
    const twoCurrencies = statement((lines) => [...lines, 'Account Information,Data,Base Currency,SGD']);
    expect(readBrokerReport(twoCurrencies)).toEqual({ problem: 'several-accounts' });
  });

  it('a total below zero', () => {
    const under = statement((lines) =>
      lines
        .filter((line) => !/^Net Asset Value,Data,(Cash |Stock|Dividend Accruals),/.test(line))
        .map((line) => line.replace('Net Asset Value,Data,Total,10545.00,12345.67,0,12345.67,1800.67', 'Net Asset Value,Data,Total,10.00,0,-250.00,-250.00,-260.00').replace('Ending Value,12345.67', 'Ending Value,-250.00'))
    );
    expect(readBrokerReport(under)).toEqual({ problem: 'negative' });
  });

  it('a total too large for the app', () => {
    const huge = statement((lines) =>
      lines
        .filter((line) => !/^Net Asset Value,Data,(Cash |Stock|Dividend Accruals),/.test(line) && !line.startsWith('Change in NAV'))
        .map((line) => line.replace('Net Asset Value,Data,Total,10545.00,12345.67,0,12345.67,1800.67', 'Net Asset Value,Data,Total,1,1000000000.00,0,1000000000.00,1'))
    );
    expect(readBrokerReport(huge)).toEqual({ problem: 'too-large' });
  });
});

describe('readPeriod', () => {
  it('reads one day, in the ways IBKR writes it', () => {
    expect(readPeriod('December 24, 2026')).toEqual({ from: null, to: '2026-12-24' });
    expect(readPeriod('Dec 4, 2026')).toEqual({ from: null, to: '2026-12-04' });
    expect(readPeriod('2026-12-24')).toEqual({ from: null, to: '2026-12-24' });
    expect(readPeriod('20261224')).toEqual({ from: null, to: '2026-12-24' });
  });

  it('reads a stretch of days', () => {
    expect(readPeriod('January 1, 2026 - December 24, 2026')).toEqual({ from: '2026-01-01', to: '2026-12-24' });
    expect(readPeriod('2026-12-01 - 2026-12-24')).toEqual({ from: '2026-12-01', to: '2026-12-24' });
    expect(readPeriod('December 24, 2026 - December 24, 2026')).toEqual({ from: null, to: '2026-12-24' });
  });

  it('refuses what is not a clear day', () => {
    for (const text of ['', 'December 2026', 'February 30, 2026', 'Decor 24, 2026', 'Decem 24, 2026', '24/12/2026', '03/04/2026', 'December 24, 2026 - December 1, 2026', 'yesterday']) {
      expect(readPeriod(text)).toBeNull();
    }
  });
});

describe('exactNumber', () => {
  const unit = BigInt(10_000_000_000);
  it('keeps every digit, with no rounding', () => {
    expect(exactNumber('12345.67')).toBe(BigInt(1234567) * (unit / BigInt(100)));
    expect(exactNumber('0.1')).toBe(unit / BigInt(10));
    expect(exactNumber('1,234,567.89')).toBe(BigInt(123456789) * (unit / BigInt(100)));
    expect(exactNumber('0.0000000001')).toBe(BigInt(1));
    expect(exactNumber('7')).toBe(BigInt(7) * unit);
  });

  it('reads both ways of writing a negative number', () => {
    expect(exactNumber('-250.00')).toBe(BigInt(-250) * unit);
    expect(exactNumber('(250.00)')).toBe(BigInt(-250) * unit);
  });

  it('refuses anything that is not a plain number', () => {
    for (const text of ['', '--', '1.2.3', '12a', '1e5', '.5', '1,23', '$5', '12345678901234567', '1.12345678901']) {
      expect(exactNumber(text)).toBeNull();
    }
  });
});
