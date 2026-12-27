/**
 * WHAT AN INVESTMENT IS WORTH  (opened as /value/<account id>)
 *
 * The app keeps a value as "on this day it was worth this much". Net worth
 * and its history are then worked out from these values (see
 * engine/worth.ts). There are two ways to give one:
 *
 * 1. TYPE IT. Look up the total in your broker's or fund's app and type it
 *    here. This works for every kind of investment.
 * 2. OPEN A REPORT. Download an Activity statement from IBKR as a CSV file
 *    and open it here, whenever you have one. The app reads the account's
 *    total and the day it is for (see engine/broker-report.ts) and fills
 *    them in. You check them and tap Save. Nothing is saved before that.
 *
 * The app does not fetch prices by itself. The report is read on the phone
 * and is not kept. Only the value you save stays.
 *
 * AN OLD REPORT CANNOT PASS AS TODAY'S VALUE. A report's value is saved for
 * the report's own day, and the day cannot be changed while the report is
 * in use.
 *
 * A REPORT IN ANOTHER CURRENCY (say US dollars) needs an S$ value. The app
 * looks up that day's exchange rate, shows the result and where the rate
 * came from, and you can type over it. What you type wins.
 *
 * A value never touches the budget. Only money you MOVE into the account
 * counts there.
 */

import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Divider, Field, Label, Notice, Page, Scroll, TopBar, useBusy } from '@/components/ui';
import { readBrokerReport, type BrokerReport, type ReportProblem } from '@/engine/broker-report';
import { parseCsv } from '@/engine/csv';
import { convertToHome, currencyOf, formatForeign, rateLabel } from '@/engine/currency';
import { addDays, dateLabel, dayLabel, daysBetween } from '@/engine/dates';
import { HOME_CURRENCY, centsToInput, formatCents, parseCents } from '@/engine/money';
import { isInBudget, isPerson } from '@/engine/types';
import { accountWorthOn, putInOn, valuationOn } from '@/engine/worth';
import { RATE_SOURCE } from '@/online/rates';
import { useDayRate } from '@/online/use-day-rate';
import { useStore } from '@/store/store';
import { colors } from '@/theme/colors';
import { font, radius, space, type } from '@/theme/type';

/** The largest report taken on: 10 MB of text. A year's statement with many trades is a few MB. */
const MAX_REPORT_LENGTH = 10_000_000;

const HOW_TO_GET_ONE =
  'In IBKR’s Client Portal, open Performance & Reports, then Statements. Run an Activity statement and choose CSV as the format.';

/** Why a file was not used, in plain words. */
const WORDS: Record<ReportProblem | 'wrong-kind' | 'not-opened', string> = {
  'not-a-report': `That file is not an IBKR Activity statement saved as CSV. ${HOW_TO_GET_ONE}`,
  'no-total': 'I couldn’t find the account’s total in that report. Type the value instead.',
  'no-date': 'I couldn’t tell which day that report is for, so I did not use it. Type the value instead.',
  'no-currency': 'That report does not say which currency its total is in, so I did not use it. Type the value instead.',
  'several-accounts': 'That file holds more than one account. Download a statement for one account at a time.',
  'does-not-agree':
    'That report’s own numbers do not agree with each other, so I took no value from it. Type the value instead.',
  negative: 'That report’s total is below zero. The app can’t keep that as a value.',
  'too-large': 'That report’s total is larger than the app can keep.',
  'wrong-kind': `That kind of file can’t be read here. Choose the CSV file. ${HOW_TO_GET_ONE}`,
  'not-opened': 'That file could not be opened. Try again, or type the value instead.',
};

/** "today", "yesterday" or "3 days ago". */
function ageWords(days: number): string {
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

export default function ValueScreen() {
  const { accountId } = useLocalSearchParams<{ accountId: string }>();
  const { ledger, today, saveValuation, removeValuation } = useStore();
  const account = ledger.accounts.find((a) => a.id === accountId);

  const [text, setText] = useState('');
  const [date, setDate] = useState(today);
  const [problem, setProblem] = useState<string | null>(null);
  // Removing takes two taps. This holds the value whose first tap has happened.
  const [armedId, setArmedId] = useState<string | null>(null);
  // A report that was opened and read, until it is saved or cleared.
  const [report, setReport] = useState<BrokerReport | null>(null);
  // True once you type over the value the report filled in. What you type wins.
  const [typedOver, setTypedOver] = useState(false);
  const { busy, run } = useBusy();

  // A report in another currency needs that day's exchange rate. It is only
  // looked up for a currency the app knows, and not once you have typed the
  // S$ value yourself. Only the currency code and the day are sent.
  const reportInHome = report?.currency === HOME_CURRENCY.code;
  const reportCurrency = report && !reportInHome ? currencyOf(report.currency) : undefined;
  const dayRate = useDayRate(
    reportCurrency ? reportCurrency.code : null,
    report?.date ?? today,
    reportCurrency?.decimals ?? 2,
    report !== null && !typedOver
  );

  if (!account || isPerson(account) || isInBudget(account)) {
    return (
      <Page bottomInset>
        <TopBar title="What it is worth" onClose={() => router.back()} />
        <Scroll>
          <Notice>Only an investment account has a value to update.</Notice>
        </Scroll>
      </Page>
    );
  }

  const worth = accountWorthOn(ledger, account);
  const putIn = putInOn(ledger, account);
  const gain = worth - putIn;
  const newest = valuationOn(ledger, account.id);
  const typed = ledger.valuations
    .filter((v) => v.accountId === account.id)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  const sameDay = typed.find((v) => v.date === date);

  // ---- What the report says, and what it comes to in S$ ----
  // The report's total in its own currency's smallest unit: cents, or whole yen.
  const reportMinor = report ? (reportCurrency?.decimals === 0 ? report.totalUnits : report.totalHundredths) : 0;
  const reportInSgd: number | null = !report
    ? null
    : reportInHome
      ? report.totalHundredths
      : reportMinor === 0
        ? 0
        : convertToHome(reportMinor, dayRate.found?.rate ?? null);
  // The amount box shows the report's value until you type over it.
  const shownText = report && !typedOver ? (reportInSgd !== null ? centsToInput(reportInSgd) : '') : text;
  const reportAge = report ? daysBetween(report.date, today) : 0;

  // These are read here, after the check above, so the code below knows the account exists.
  const investmentId = account.id;
  const startDay = account.openingDate;

  function clearReport() {
    // The report had set the day. Without it, the day goes back to today.
    if (report) setDate(today);
    setReport(null);
    setTypedOver(false);
    setText('');
  }

  async function save() {
    const cents = shownText.trim() === '' ? null : parseCents(shownText);
    if (cents === null) return setProblem('Enter what it is worth as a number, such as 15400 or 15400.50.');
    const refusal = await saveValuation(investmentId, date, cents);
    if (refusal) return setProblem(refusal);
    setProblem(null);
    clearReport();
  }

  /** Lets you choose a file, reads it, and shows what it found. It saves nothing. */
  async function openReport() {
    setProblem(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return; // you backed out, so nothing changes
      const asset = result.assets[0];
      // A new file was chosen, so the last report goes, whether or not this one can be read.
      clearReport();
      if (/\.(pdf|xlsx?|numbers|html?|png|jpe?g|heic|zip)$/i.test(asset.name)) return setProblem(WORDS['wrong-kind']);
      if ((asset.size ?? 0) > MAX_REPORT_LENGTH) return setProblem(WORDS['wrong-kind']);
      let content: string;
      if (asset.file) {
        // In a web browser the picker hands over the file itself.
        content = await asset.file.text();
      } else {
        // On a phone it gives the location of a copy made for the app.
        const copy = new File(asset.uri);
        content = await copy.text();
        // That copy is removed at once. A statement holds far more than the one number the app needs.
        try {
          copy.delete();
        } catch {
          // Nothing depends on this. The phone clears such copies by itself in time.
        }
      }
      // A file that is not plain text is full of unreadable characters.
      if (content.length > MAX_REPORT_LENGTH || content.includes('\u0000')) return setProblem(WORDS['wrong-kind']);
      const found = readBrokerReport(parseCsv(content));
      if ('problem' in found) return setProblem(WORDS[found.problem]);
      if (found.date > today) {
        return setProblem(`That report is for ${dateLabel(found.date)}, which is after today on this phone. I did not use it.`);
      }
      if (found.date < startDay) {
        return setProblem(
          `That report is for ${dateLabel(found.date)}. This account starts on ${dateLabel(startDay)} in the app, so a value before that can’t be kept.`
        );
      }
      setReport(found);
      // The value is for the report's own day, never for today by default.
      setDate(found.date);
      setArmedId(null);
    } catch {
      setProblem(WORDS['not-opened']);
    }
  }

  // What backs the report's total up, in words.
  const proof = !report
    ? ''
    : report.partsAddUp && report.endingAgrees
      ? 'Its parts add up to this total, and its ending value agrees.'
      : report.partsAddUp
        ? 'Its parts add up to this total.'
        : report.endingAgrees
          ? 'Its ending value agrees with this total.'
          : 'Nothing else in the report confirms this total, so check it.';
  // For a report in another currency: how the S$ value was reached.
  const homeLine = !report || reportInHome
    ? ''
    : typedOver
      ? `You typed the ${HOME_CURRENCY.symbol} value yourself. That is what will be saved.`
      : !reportCurrency
        ? `The app has no exchange rate for ${report.currency}. Type what it is worth in ${HOME_CURRENCY.symbol}.`
        : dayRate.found && reportInSgd !== null
          ? `That is ${formatCents(reportInSgd)} at ${rateLabel(dayRate.found.rate, report.currency)} (${RATE_SOURCE}, ${dateLabel(dayRate.found.date)}). Type over it if your broker’s ${HOME_CURRENCY.symbol} value differs.`
          : dayRate.failed
            ? `No exchange rate could be looked up. Type what it is worth in ${HOME_CURRENCY.symbol}.`
            : 'Looking up the exchange rate for that day…';
  const newerValue = report && newest && newest.date > report.date ? newest : null;

  return (
    <Page bottomInset>
      <TopBar title="What it is worth" onClose={() => router.back()} />
      <Scroll>
        <Card>
          <Text style={type.label}>{account.name} is worth</Text>
          <Text style={type.hero} adjustsFontSizeToFit numberOfLines={1}>
            {formatCents(worth)}
          </Text>
          <Text style={type.small}>
            {newest
              ? `From the value saved for ${dateLabel(newest.date)}${worth !== newest.valueCents ? ', and money moved since' : ''}.`
              : 'No value saved yet, so this is what you have put in.'}
          </Text>
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Text style={type.label}>You put in</Text>
              <Text style={type.amount}>{formatCents(putIn)}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={type.label}>{gain < 0 ? 'Down by' : 'Up by'}</Text>
              <Text style={[type.amount, { color: gain < 0 ? colors.red : gain > 0 ? colors.green : colors.ink }]}>
                {formatCents(Math.abs(gain))}
              </Text>
            </View>
          </View>
        </Card>

        {account.archived ? (
          <Notice>This account is closed. Reopen it to update what it is worth.</Notice>
        ) : (
          <>
            {report ? (
              <Card style={styles.report}>
                <View style={styles.reportTop}>
                  <Text style={type.label}>From your report</Text>
                  <Pressable onPress={clearReport} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear the report">
                    <Text style={styles.clearText}>Clear</Text>
                  </Pressable>
                </View>
                <Text style={type.body}>
                  {report.broker ? `${report.broker}, for ` : 'For '}
                  {dateLabel(report.date)} ({ageWords(reportAge)}).
                </Text>
                {report.from ? (
                  <Text style={type.small}>
                    It covers {dateLabel(report.from)} to {dateLabel(report.date)}. The total is the value at the end
                    of the last day.
                  </Text>
                ) : null}
                <View style={styles.reportTotal}>
                  <Text style={type.small}>Total in the report</Text>
                  <Text style={type.amount}>
                    {reportInHome ? formatCents(report.totalHundredths) : formatForeign(reportMinor, report.currency)}
                  </Text>
                </View>
                <Text style={type.small}>{proof}</Text>
                {/* Always the same height, so Save does not move when the rate arrives. */}
                {reportInHome ? null : <Text style={[type.small, styles.homeLine]}>{homeLine}</Text>}
                {reportAge > 7 ? (
                  <Notice>
                    This report is {reportAge} days old. It is saved as the value for {dateLabel(report.date)}, not
                    for today.
                  </Notice>
                ) : null}
                {newerValue ? (
                  <Text style={type.small}>
                    You already have a newer value, for {dateLabel(newerValue.date)}. This one fills in the past.
                  </Text>
                ) : null}
              </Card>
            ) : null}

            <Field
              label="What is it worth, in S$?"
              value={shownText}
              onChangeText={(value) => {
                setText(value);
                // Typing over a report's value makes it yours. What you type wins.
                if (report) setTypedOver(true);
                setProblem(null);
              }}
              placeholder="0.00"
              keyboardType="decimal-pad"
              returnKeyType="done"
            />

            <View>
              <Label>On which day?</Label>
              <View style={styles.dateBox}>
                {/* While a report is in use the day is the report's own, so the arrows are off. */}
                <Pressable
                  onPress={() => setDate(addDays(date, -1))}
                  disabled={report !== null || date <= account.openingDate}
                  hitSlop={8}
                  accessibilityLabel="Earlier day">
                  <Ionicons
                    name="chevron-back"
                    size={18}
                    color={report !== null || date <= account.openingDate ? colors.line : colors.ink}
                  />
                </Pressable>
                <Text style={styles.dateText}>{dayLabel(date, today)}</Text>
                <Pressable
                  onPress={() => setDate(addDays(date, 1))}
                  disabled={report !== null || date >= today}
                  hitSlop={8}
                  accessibilityLabel="Later day">
                  <Ionicons
                    name="chevron-forward"
                    size={18}
                    color={report !== null || date >= today ? colors.line : colors.ink}
                  />
                </Pressable>
              </View>
              {/* One line, always there, so the Save button never moves when the day changes. */}
              <Text style={[type.small, styles.help]} numberOfLines={1}>
                {sameDay
                  ? `${formatCents(sameDay.valueCents)} is saved for this day. Saving replaces it.`
                  : report
                    ? 'The report’s own day. Clear the report to pick another.'
                    : 'The value at the end of this day.'}
              </Text>
            </View>

            {problem ? <Notice tone="bad">{problem}</Notice> : null}
            <Button label="Save this value" onPress={() => run(save)} disabled={busy} />
            <Button kind="quiet" label="Open a report from IBKR" onPress={() => run(openReport)} disabled={busy} />
            <Text style={type.small}>
              Look up the total in your broker’s or fund’s app and type it here in S$. Or open an Activity statement
              you downloaded from IBKR as a CSV file, and the app reads the total and its day for you to check. To
              fill in the past, pick an earlier day. This never changes your budget.
            </Text>
          </>
        )}

        {typed.length > 0 ? (
          <View>
            <Label>Values you saved</Label>
            <Card style={styles.list}>
              {typed.map((valuation, index) => (
                <View key={valuation.id}>
                  {index > 0 ? <Divider /> : null}
                  <View style={styles.row}>
                    <Text style={[type.body, styles.rowDate]}>{dateLabel(valuation.date)}</Text>
                    <Text style={type.amount}>{formatCents(valuation.valueCents)}</Text>
                    {account.archived ? null : (
                      <Pressable
                        accessibilityRole="button"
                        hitSlop={8}
                        disabled={busy}
                        onPress={() => {
                          // First tap arms it. Second tap removes it.
                          if (armedId !== valuation.id) return setArmedId(valuation.id);
                          setArmedId(null);
                          run(async () => {
                            const refusal = await removeValuation(valuation.id);
                            if (refusal) setProblem(refusal);
                          });
                        }}
                        style={styles.removeButton}>
                        <Text style={styles.removeText}>{armedId === valuation.id ? 'Tap again' : 'Remove'}</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}
            </Card>
          </View>
        ) : null}
      </Scroll>
    </Page>
  );
}

const styles = StyleSheet.create({
  report: { gap: space.sm },
  reportTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  clearText: { fontFamily: font.medium, fontSize: 13, color: colors.green },
  reportTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  // Room for four lines of small text, so the line can change without anything below it moving.
  homeLine: { minHeight: 72 },
  stats: { flexDirection: 'row', marginTop: space.lg, gap: space.md },
  stat: { flex: 1, gap: 2 },
  // The same look as the day picker on the Add screen.
  dateBox: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, height: 46,
    paddingHorizontal: space.sm, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.card,
  },
  dateText: { fontFamily: font.medium, fontSize: 14, color: colors.ink, minWidth: 96, textAlign: 'center' },
  help: { paddingTop: space.sm },
  list: { paddingVertical: space.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md },
  rowDate: { flex: 1 },
  // A fixed width, so the amounts stay lined up when the words change to "Tap again".
  removeButton: { width: 76, alignItems: 'flex-end' },
  removeText: { fontFamily: font.medium, fontSize: 13, color: colors.red },
});
